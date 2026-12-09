// Public, unauthenticated Training Sign-In routes - mounted at /api/public in server/index.js
// WITHOUT requireAuth. Trainees reach these by scanning a session's QR code; they never have
// (or need) a login. Everything else in this app requires a session cookie.
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { dbGet, dbAll, dbRun } = require('../db');
const { nameSearchClause } = require('../lib/search');
const { formatPhoneNumber, isValidPhoneNumber } = require('../lib/phone');
const { generateCertificate } = require('../lib/pdfGen');
const { processAttendee, processAttendeeAdditionalTraining } = require('../lib/sessionRecords');
const { buildCertificateFilename } = require('../lib/certificateFilename');
const { DATA_DIR } = require('../lib/paths');
const path = require('path');
const repo = require('../lib/repo');
const { notifyAllUsers } = require('../lib/notifications');
const { ahaColumnsFromBody, ensureEditToken, regenerateRosters, sendCompletedFormsEmail } = require('../lib/sessionCloseOut');
const { isFitTestSession, saveFitResults, fitTestBlock, markFitNotPassed } = require('../lib/fitTest');
const {
  getSessionDays, recordDaySignoff, resolveTrainerByName, withDayTrainers, sessionTrainers, getCoTrainers,
} = require('../lib/sessionDays');
const { nameKey } = require('../lib/names');
const { isMultiDay, isMultiTrainingDay, trainingParts } = require('../lib/sessionParts');
const { certifyTrainingParts } = require('../lib/lateAttendees');
const { parseName, firstLast } = require('../lib/names');
const { liveRoster } = require('../lib/liveRoster');
const { englishComment } = require('../lib/translate');

// An attendee's name as first/last parts plus the "First Last" trainee_name printed on their
// certificate - separate parts when the form sent them, otherwise split from one combined field.
function attendeeNameParts(body) {
  const first = String(body.trainee_first_name || '').trim();
  const last = String(body.trainee_last_name || '').trim();
  if (first || last) return { first, last, full: firstLast(first, last) };
  const parsed = parseName(body.trainee_name);
  return { first: parsed.first, last: parsed.last, full: String(body.trainee_name || '').trim() };
}

const router = express.Router();

// Same pattern as server/routes/auth.js's EMAIL_PATTERN - duplicated locally rather than
// shared, since these public routes intentionally have no dependency on the authenticated side.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function getSessionByToken(token) {
  return dbGet(
    `SELECT ts.*, c.client_name FROM training_sessions ts JOIN clients c ON c.client_id = ts.client_id WHERE ts.qr_token = ?`,
    [token]
  );
}

function isValidSignature(sig) {
  return typeof sig === 'string' && sig.startsWith('data:image/') && sig.length > 100;
}

// The trainer's optional notes from the close-out / day sign-off form (Keeley's request,
// 2026-10-14: "Were there any issues during this class?").
function trainerNotes(body) {
  return String(body?.trainer_notes || '').trim().slice(0, 4000) || null;
}

// Puts the trainer's notes on the office's bell, so an issue isn't missed.
async function notifyTrainerNotes(session, notes, who, dayLabel = null) {
  if (!notes) return;
  try {
    await notifyAllUsers({
      type: 'trainer_notes',
      title: `${who} left notes on ${session.training_type_label.replace(/^TRN-\d+\s*-\s*/, '')} · ${session.client_name}${dayLabel ? ` (${dayLabel})` : ''}`,
      body: notes.length > 300 ? `${notes.slice(0, 300)}…` : notes,
      link_path: `/sessions/${session.session_id}`,
      email: false,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`Trainer notes notification failed for session ${session.session_id}:`, err.message);
  }
}

// Fetch session context (no auth) so the sign-in page can show
// "You're signing in for: <client> / <training> / <date>" before the form.
router.get('/:token', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  const { n: attendeeCount } = await dbGet('SELECT COUNT(*) AS n FROM session_attendees WHERE session_id = ?', [session.session_id]);
  // Lets the trainer close-out form pre-fill phone/email for a trainer already on file, instead
  // of retyping it every session (Keeley's request, 2026-09-17) - trainer_employee_id is set at
  // session creation time (repo.findOrCreateTrainerEmployee), so it's almost always available.
  // A multi-day session pre-fills today's assigned trainer instead (lib/sessionDays.js) - they're
  // the one signing off this day.
  const days = await getSessionDays(session);
  const today = days[session.current_day - 1];
  const prefillTrainerName = today?.assigned_trainer_name || session.trainer_name;
  const prefillTrainerId = today ? today.assigned_trainer_employee_id : session.trainer_employee_id;
  let trainerPhone = today ? '' : session.trainer_phone || '';
  let trainerEmail = today ? '' : session.trainer_email || '';
  if (prefillTrainerId) {
    const trainerEmployee = await dbGet('SELECT employee_number, email FROM employees WHERE employee_id = ?', [prefillTrainerId]);
    if (trainerEmployee) {
      // employee_number is overloaded (a trainer added via the Trainers page stores their
      // Employee ID there instead of a phone - see server/routes/trainers.js) - only prefill
      // from it when it actually looks like a phone number, never a stray ID.
      if (!trainerPhone && isValidPhoneNumber(trainerEmployee.employee_number)) {
        trainerPhone = formatPhoneNumber(trainerEmployee.employee_number);
      }
      trainerEmail = trainerEmail || trainerEmployee.email || '';
    }
  }
  const additionalTrainings = await dbAll(
    'SELECT * FROM session_additional_trainings WHERE session_id = ? ORDER BY display_order',
    [session.session_id]
  );
  const multiTraining = isMultiTrainingDay(session);
  res.json({
    client_name: session.client_name,
    master_training_id: session.master_training_id,
    session_kind: session.session_kind,
    training_type_label: session.training_type_label,
    training_type_label_es: session.training_type_label_es,
    additional_training_labels: additionalTrainings.map((t) => t.training_type_label),
    trainer_name: prefillTrainerName,
    trainer_phone: trainerPhone,
    trainer_email: trainerEmail,
    // Everyone teaching this session, so whichever trainer is there can close it out (Keeley's
    // call, 2026-10-01). Names only - their contact details stay off this public page.
    trainer_names: (await sessionTrainers(session)).map((t) => t.name),
    session_date: session.session_date,
    outline: session.outline,
    outline_es: session.outline_es,
    language: session.language,
    status: session.status,
    attendee_count: attendeeCount,
    total_days: session.total_days,
    current_day: session.current_day,
    // Multi Training Day (migration 075): the trainings in check-in order with their durations -
    // total_days/current_day then count trainings, not days.
    multi_training_day: multiTraining,
    trainings: multiTraining
      ? (await trainingParts(session, additionalTrainings)).map((t) => ({ number: t.number, label: t.label, duration: t.duration }))
      : null,
    day_dates: session.day_dates ? JSON.parse(session.day_dates) : null,
    day_outlines: session.day_outlines ? JSON.parse(session.day_outlines) : null,
    // Who teaches / signed off each day - no signatures or contact details on this public page.
    days: days.map((d) => ({
      day_number: d.day_number, date: d.date, assigned_trainer_name: d.assigned_trainer_name,
      signed_trainer_name: d.signed_trainer_name, signed_at: d.signed_at,
    })),
  });
});

// Shared by a day's sign-off and the final close-out: the trainer's typed details, checked.
async function validateTrainerSignoff(body) {
  const { trainer_signed_name, trainer_email, trainer_phone, signature, pin } = body || {};
  if (!trainer_signed_name || !trainer_signed_name.trim()) return 'Trainer name is required.';
  if (!trainer_email || !trainer_email.trim()) return 'Trainer email is required.';
  if (!EMAIL_PATTERN.test(trainer_email.trim())) return 'Please enter a valid email address.';
  if (!trainer_phone || !trainer_phone.trim()) return 'Trainer phone number is required.';
  if (!isValidPhoneNumber(trainer_phone)) return 'Please enter a standard 10-digit phone number.';
  if (!isValidSignature(signature)) return 'A trainer signature is required.';
  const pinSetting = await dbGet('SELECT pin FROM trainer_close_pin_settings WHERE id = ?', ['default']);
  if (String(pin || '').trim().toUpperCase() !== String(pinSetting?.pin || '').trim().toUpperCase()) return 'Incorrect PIN.';
  return null;
}

// The trainer profile a day's sign-off belongs to: the day's assigned trainer when the name
// matches, otherwise whoever actually signed (a substitute - Keeley's call, 2026-09-29: allowed,
// and recorded as who really taught the day).
async function signoffTrainerId(day, signedName, phone) {
  if (day?.assigned_trainer_employee_id && nameKey(day.assigned_trainer_name) === nameKey(signedName)) {
    return day.assigned_trainer_employee_id;
  }
  return resolveTrainerByName(signedName, phone);
}

// Fills in a trainer profile's phone/email only where blank (never overwrites) - same rule the
// close-out has always used.
async function fillTrainerProfile(employeeId, phone, email) {
  if (!employeeId) return;
  await dbRun(
    "UPDATE employees SET employee_number = COALESCE(NULLIF(employee_number, ''), ?), email = COALESCE(NULLIF(email, ''), ?) WHERE employee_id = ?",
    [phone, email, employeeId]
  );
}

// A multi-day session's trainer signs off their day (Keeley's request, 2026-09-29) - no
// certificates or emails; that only happens at the final day's close-out below. Signing off also
// opens the next day for sign-ins, so nobody has to remember to advance it.
router.post('/:token/days/:day/signoff', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  if (session.status === 'closed') return res.status(400).json({ error: 'This session is already closed.' });
  if (!isMultiDay(session)) return res.status(400).json({ error: 'This is a single-day session - use Close Session instead.' });
  const dayNumber = Number(req.params.day);
  if (dayNumber !== session.current_day) {
    return res.status(400).json({ error: `This session is on Day ${session.current_day}, so only Day ${session.current_day} can be signed off right now.` });
  }
  if (dayNumber >= session.total_days) {
    return res.status(400).json({ error: `Day ${dayNumber} is the final day - use Close Session to sign it off and generate certificates.` });
  }
  const problem = await validateTrainerSignoff(req.body);
  if (problem) return res.status(400).json({ error: problem });

  const { trainer_signed_name, trainer_email, trainer_phone, signature } = req.body;
  const days = await getSessionDays(session);
  const phone = formatPhoneNumber(trainer_phone);
  const email = trainer_email.trim().toLowerCase();
  const employeeId = await signoffTrainerId(days[dayNumber - 1], trainer_signed_name.trim(), phone);
  await recordDaySignoff(session, dayNumber, { name: trainer_signed_name.trim(), employeeId, email, phone, signature });
  const notes = trainerNotes(req.body);
  await dbRun('UPDATE session_days SET trainer_notes = ? WHERE session_id = ? AND day_number = ?', [notes, session.session_id, dayNumber]);
  await notifyTrainerNotes(session, notes, trainer_signed_name.trim(), `Day ${dayNumber}`);
  await fillTrainerProfile(employeeId, phone, email);
  await dbRun('UPDATE training_sessions SET current_day = ? WHERE session_id = ? AND current_day = ?', [dayNumber + 1, session.session_id, dayNumber]);
  res.json({ ok: true, signed_off_day: dayNumber, current_day: dayNumber + 1, total_days: session.total_days });
});

// Multi Training Day (Keeley's request, 2026-10-05): at the end of one training the trainer taps
// "Start next training" and enters the trainer PIN - no signature - and attendees scan the same QR
// code again to check in for it. `expected` is the training the trainer's page showed as open, so
// a double tap (or two trainers at once) can't skip a training.
router.post('/:token/next-training', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  if (session.status === 'closed') return res.status(400).json({ error: 'This session is already closed.' });
  if (!isMultiTrainingDay(session)) return res.status(400).json({ error: 'This session has only one training.' });
  const pinSetting = await dbGet('SELECT pin FROM trainer_close_pin_settings WHERE id = ?', ['default']);
  if (String(req.body?.pin || '').trim().toUpperCase() !== String(pinSetting?.pin || '').trim().toUpperCase()) {
    return res.status(400).json({ error: 'Incorrect PIN.' });
  }
  const parts = await trainingParts(session);
  const expected = Number(req.body?.expected_current || session.current_day);
  if (expected !== session.current_day || session.current_day >= parts.length) {
    const open = parts[session.current_day - 1];
    return res.status(400).json({
      error: session.current_day >= parts.length
        ? `${open.label} is the last training - close the session when it's done.`
        : `${open.label} is already open for check-in.`,
      current_day: session.current_day,
    });
  }
  const next = session.current_day + 1;
  await dbRun('UPDATE training_sessions SET current_day = ? WHERE session_id = ? AND current_day = ?', [next, session.session_id, session.current_day]);
  res.json({ ok: true, current_day: next, total_days: parts.length, training: parts[next - 1].label });
});

// The trainer's live roster (lib/liveRoster.js). Behind the trainer PIN, since anyone with the
// class QR code can open this page.
router.post('/:token/roster', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  const pinSetting = await dbGet('SELECT pin FROM trainer_close_pin_settings WHERE id = ?', ['default']);
  if (String(req.body?.pin || '').trim().toUpperCase() !== String(pinSetting?.pin || '').trim().toUpperCase()) {
    return res.status(400).json({ error: 'Incorrect PIN.' });
  }
  res.json(await liveRoster(session));
});

// A trainee signs in.
router.post('/:token/attendees', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  if (session.status === 'closed') {
    return res.status(400).json({ error: 'This training session has been closed and can no longer accept sign-ins.' });
  }
  const { trainee_phone, trainee_job_title, trainee_email, signature } = req.body || {};
  const traineeName = attendeeNameParts(req.body || {});
  if (!traineeName.full) {
    return res.status(400).json({ error: 'Name is required.' });
  }
  if (!trainee_phone || !trainee_phone.trim()) {
    return res.status(400).json({ error: 'Phone number is required.' });
  }
  if (!isValidPhoneNumber(trainee_phone)) {
    return res.status(400).json({ error: 'Please enter a standard 10-digit phone number.' });
  }
  if (!trainee_job_title || !trainee_job_title.trim()) {
    return res.status(400).json({ error: 'Job title is required.' });
  }
  if (!trainee_email || !trainee_email.trim()) {
    return res.status(400).json({ error: 'Email address is required.' });
  }
  if (!EMAIL_PATTERN.test(trainee_email.trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!isValidSignature(signature)) {
    return res.status(400).json({ error: 'A signature is required.' });
  }
  // Same name AND same phone already on this session = the same person pressing Sign In again
  // (Keeley, 2026-10-21: people were signing in several times) - don't add a second row. On a
  // multi-day course it still counts them for today if they hadn't been yet.
  const phoneDigits = (value) => String(value || '').replace(/\D/g, '').slice(-10);
  const repeat = (await dbAll('SELECT attendee_id, trainee_name, trainee_phone FROM session_attendees WHERE session_id = ?', [session.session_id]))
    .find((r) => nameKey(r.trainee_name) === nameKey(traineeName.full) && phoneDigits(r.trainee_phone) === phoneDigits(trainee_phone));
  if (repeat) {
    if (session.total_days) {
      const today = await dbGet(
        'SELECT id FROM session_attendance_days WHERE session_id = ? AND attendee_id = ? AND day_number = ?',
        [session.session_id, repeat.attendee_id, session.current_day]
      );
      if (!today) {
        await dbRun(
          `INSERT INTO session_attendance_days (id, session_id, attendee_id, day_number, signature)
           VALUES (?, ?, ?, ?, ?)`,
          [uuidv4(), session.session_id, repeat.attendee_id, session.current_day, signature]
        );
        return res.status(201).json({ ok: true, checked_in: true });
      }
    }
    return res.json({ ok: true, already_signed_in: true });
  }
  const attendee_id = uuidv4();
  await dbRun(
    `INSERT INTO session_attendees (attendee_id, session_id, trainee_name, trainee_first_name, trainee_last_name, trainee_phone, trainee_job_title, trainee_email, signature)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      attendee_id,
      session.session_id,
      traineeName.full,
      traineeName.first || null,
      traineeName.last || null,
      formatPhoneNumber(trainee_phone),
      trainee_job_title.trim(),
      trainee_email.trim().toLowerCase(),
      signature,
    ]
  );
  // Multi-day session (server/migrations/055_multiday_sessions.sql): a brand-new sign-in always
  // counts as attendance for whatever day is currently open, not necessarily "Day 1" - someone
  // signing in for the first time on Day 2 has, correctly, still missed Day 1.
  if (session.total_days) {
    await dbRun(
      `INSERT INTO session_attendance_days (id, session_id, attendee_id, day_number, signature)
       VALUES (?, ?, ?, ?, ?)`,
      [uuidv4(), session.session_id, attendee_id, session.current_day, signature]
    );
  }
  res.status(201).json({ ok: true });
});

// "Find your name" (Keeley's request, 2026-09-21) - a returning attendee on a multi-day session
// looks themselves up instead of re-typing their whole profile every day. Plain substring search
// (not the word-set matching used for import de-duplication) since this is a live type-ahead
// over a small, single-session roster, not a one-shot "is this the same person" judgment call.
router.get('/:token/attendees/search', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  // Any word order (Keeley's request, 2026-10-01) - "Garcia Juan" finds "Juan Garcia".
  const nameMatch = nameSearchClause('trainee_name', q);
  if (!nameMatch) return res.json([]);
  const rows = await dbAll(
    `SELECT attendee_id, trainee_name FROM session_attendees
     WHERE session_id = ? AND ${nameMatch.sql} ORDER BY trainee_name LIMIT 8`,
    [session.session_id, ...nameMatch.params]
  );
  if (rows.length === 0) return res.json([]);
  const days = await dbAll(
    `SELECT attendee_id, day_number FROM session_attendance_days WHERE session_id = ? AND attendee_id = ANY(?)`,
    [session.session_id, rows.map((r) => r.attendee_id)]
  );
  res.json(
    rows.map((r) => {
      const daysAttended = days.filter((d) => d.attendee_id === r.attendee_id).map((d) => d.day_number).sort((a, b) => a - b);
      return {
        attendee_id: r.attendee_id,
        trainee_name: r.trainee_name,
        days_attended: daysAttended,
        already_checked_in_today: daysAttended.includes(session.current_day),
      };
    })
  );
});

// A returning attendee confirms it's them and signs fresh for whichever day is currently open
// (Keeley's call: a new signature every day, not just Day 1).
router.post('/:token/attendees/:attendeeId/checkin', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  if (session.status === 'closed') {
    return res.status(400).json({ error: 'This training session has been closed and can no longer accept sign-ins.' });
  }
  if (!session.total_days) return res.status(400).json({ error: 'This is not a multi-day session.' });
  const attendee = await dbGet('SELECT attendee_id FROM session_attendees WHERE attendee_id = ? AND session_id = ?', [
    req.params.attendeeId,
    session.session_id,
  ]);
  if (!attendee) return res.status(404).json({ error: 'Attendee not found on this session.' });
  const { signature } = req.body || {};
  if (!isValidSignature(signature)) {
    return res.status(400).json({ error: 'A signature is required.' });
  }
  const existing = await dbGet(
    'SELECT id FROM session_attendance_days WHERE session_id = ? AND attendee_id = ? AND day_number = ?',
    [session.session_id, attendee.attendee_id, session.current_day]
  );
  if (existing) {
    const what = isMultiTrainingDay(session) ? (await trainingParts(session))[session.current_day - 1].label : `Day ${session.current_day}`;
    return res.status(400).json({ error: `Already checked in for ${what}.` });
  }
  await dbRun(
    `INSERT INTO session_attendance_days (id, session_id, attendee_id, day_number, signature)
     VALUES (?, ?, ?, ?, ?)`,
    [uuidv4(), session.session_id, attendee.attendee_id, session.current_day, signature]
  );
  res.status(201).json({ ok: true, day_number: session.current_day });
});

// The trainer closes out the session at the end of training: locks the roster, generates a
// certificate per attendee, generates the combined roster PDF, and - now that this is all one
// database - writes each attendee straight into their employee's file (see sessionRecords.js).
router.post('/:token/close', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This sign-in link isn't valid." });
  if (session.status === 'closed') {
    return res.status(400).json({ error: 'This session is already closed.' });
  }
  // A multi-day session can only close from its final day (Keeley's call) - otherwise closing
  // early would judge attendance against a course that hasn't finished yet.
  if (isMultiTrainingDay(session) && session.current_day < session.total_days) {
    const parts = await trainingParts(session);
    return res.status(400).json({
      error: `${parts[session.current_day - 1].label} is still open. Start the last training (${parts[parts.length - 1].label}) before closing the session.`,
    });
  }
  if (session.total_days && session.current_day < session.total_days) {
    return res.status(400).json({
      error: `This is a ${session.total_days}-day session, currently on Day ${session.current_day}. Sign off Day ${session.current_day} first - the session closes on Day ${session.total_days}.`,
    });
  }
  // The AHA Heartsaver Course Roster fields (hs_*, Keeley's request, 2026-09-21) are read by
  // ahaColumnsFromBody below - they only print for First Aid/CPR/AED sessions.
  // Name/email/phone/signature/PIN are all checked in validateTrainerSignoff (the PIN keeps a
  // trainee from closing the session by accident - checked server-side, not just in the form).
  const { trainer_signed_name, trainer_email, trainer_phone, signature } = req.body || {};
  const signoffProblem = await validateTrainerSignoff(req.body);
  if (signoffProblem) return res.status(400).json({ error: signoffProblem });
  // Respiratory Fit Testing: everyone's fit test result is required to close (lib/fitTest.js) -
  // checked and saved before the session is marked closed, so a missing one just sends the
  // trainer back to the form.
  if (isFitTestSession(session)) {
    const fitProblem = await saveFitResults(session, req.body);
    if (fitProblem) return res.status(400).json({ error: fitProblem });
  }

  const formattedTrainerPhone = formatPhoneNumber(trainer_phone);
  const ahaColumns = ahaColumnsFromBody(req.body || {});
  await dbRun(
    `UPDATE training_sessions
     SET status = 'closed', trainer_signed_name = ?, trainer_email = ?, trainer_phone = ?, trainer_signature = ?,
         trainer_signed_at = now_utc_text(), closed_at = now_utc_text(), trainer_close_notes = ?,
         ${Object.keys(ahaColumns).map((col) => `${col} = ?`).join(', ')}
     WHERE session_id = ?`,
    [
      trainer_signed_name.trim(), trainer_email.trim().toLowerCase(), formattedTrainerPhone, signature, trainerNotes(req.body),
      ...Object.values(ahaColumns),
      session.session_id,
    ]
  );
  // The secret behind the trainer's "Edit close-out details" email link (routes/sessionEdit.js).
  await ensureEditToken(session.session_id);

  // Keep the trainer's own profile current from what they just signed off with (Keeley's
  // request, 2026-09-17) - eliminates the need to manually add it on the back end. The session
  // is already linked to a trainer employee almost always (set at creation by
  // repo.findOrCreateTrainerEmployee) - reuse that same link rather than re-resolving one here,
  // since a name/phone typed slightly differently at close-out than at creation would otherwise
  // resolve to a *different* profile than the one this session is actually attached to, leaving
  // a stray duplicate instead of updating the real one. Only fall back to finding/creating a new
  // link for the rare session that somehow has none yet.
  let trainerEmployeeId = session.trainer_employee_id;
  if (isMultiDay(session)) {
    // Multi-day: whoever closes is signing off the final day, possibly a different trainer from
    // the session's main one - record that day's sign-off, and fill in *their* profile instead.
    const finalDay = (await getSessionDays(session))[session.total_days - 1];
    trainerEmployeeId = await signoffTrainerId(finalDay, trainer_signed_name.trim(), formattedTrainerPhone);
    await recordDaySignoff(session, session.total_days, {
      name: trainer_signed_name.trim(), employeeId: trainerEmployeeId, email: trainer_email.trim().toLowerCase(), phone: formattedTrainerPhone, signature,
    });
    await dbRun('UPDATE session_days SET trainer_notes = ? WHERE session_id = ? AND day_number = ?', [trainerNotes(req.body), session.session_id, session.total_days]);
  } else if (!trainerEmployeeId) {
    trainerEmployeeId = await repo.findOrCreateTrainerEmployee(trainer_signed_name.trim(), formattedTrainerPhone);
    if (trainerEmployeeId) {
      await dbRun('UPDATE training_sessions SET trainer_employee_id = ? WHERE session_id = ?', [trainerEmployeeId, session.session_id]);
    }
  }
  // The trainer's profile email, read before the update below - documents go to both this and
  // the sign-off email when they differ (Keeley's call, 2026-09-22).
  let trainerProfileEmail = null;
  if (trainerEmployeeId) {
    trainerProfileEmail = (await dbGet('SELECT email FROM employees WHERE employee_id = ?', [trainerEmployeeId]))?.email || null;
    // employee_number and email only fill in when blank (never overwrite) - employee_number may
    // already hold a real Employee ID entered by an admin via the Trainers page, and email may be
    // one an admin assigned on the trainer's profile (Keeley's request, 2026-09-22).
    await dbRun(
      'UPDATE employees SET employee_number = COALESCE(NULLIF(employee_number, \'\'), ?), email = COALESCE(NULLIF(email, \'\'), ?) WHERE employee_id = ?',
      [formattedTrainerPhone, trainer_email.trim().toLowerCase(), trainerEmployeeId]
    );
  }

  const updatedSession = await dbGet(
    `SELECT ts.*, c.client_name FROM training_sessions ts JOIN clients c ON c.client_id = ts.client_id WHERE ts.session_id = ?`,
    [session.session_id]
  );
  // Certificates for a multi-day session print the trainer who taught the most days (ties go to
  // the final day's) - see lib/sessionDays.js. A single-day session is unchanged.
  const certificateSession = await withDayTrainers(updatedSession);
  const attendees = await dbAll('SELECT * FROM session_attendees WHERE session_id = ? ORDER BY signed_at', [session.session_id]);
  // Extra trainings taught in the same session (server/migrations/045_multi_training_sessions.sql) -
  // empty for the overwhelming majority of (single-training) sessions.
  const additionalTrainings = await dbAll(
    'SELECT * FROM session_additional_trainings WHERE session_id = ? ORDER BY display_order',
    [session.session_id]
  );

  // Multi-day session (server/migrations/055_multiday_sessions.sql, Keeley's request): an
  // attendee only gets certified if they attended every required day. Counted once here rather
  // than per-attendee in the loop below, since it's the same query either way.
  let daysAttendedByAttendee = null;
  if (isMultiDay(updatedSession) && attendees.length) {
    const dayRows = await dbAll(
      'SELECT attendee_id, COUNT(DISTINCT day_number) AS n FROM session_attendance_days WHERE session_id = ? GROUP BY attendee_id',
      [session.session_id]
    );
    daysAttendedByAttendee = Object.fromEntries(dayRows.map((r) => [r.attendee_id, Number(r.n)]));
  }

  // Certificate per attendee for the primary training, then link them into the Matrix
  // (best-effort per attendee so one bad record can't block everyone else's certificate or
  // employee record) - then the same for each additional training, one certificate/record per
  // (attendee, training) pair.
  for (const attendee of attendees) {
    // Multi Training Day: a certificate for each training they checked in for (lib/lateAttendees.js).
    if (isMultiTrainingDay(updatedSession)) {
      await certifyTrainingParts(updatedSession, attendee.attendee_id); // eslint-disable-line no-await-in-loop
      continue; // eslint-disable-line no-continue
    }
    if (daysAttendedByAttendee) {
      const daysAttended = daysAttendedByAttendee[attendee.attendee_id] || 0;
      if (daysAttended < updatedSession.total_days) {
        // eslint-disable-next-line no-await-in-loop
        await dbRun(
          `UPDATE session_attendees SET processing_status = 'incomplete_attendance', processing_error = ? WHERE attendee_id = ?`,
          [`Attended ${daysAttended} of ${updatedSession.total_days} required days - no certificate generated from this session.`, attendee.attendee_id]
        );
        continue; // eslint-disable-line no-continue
      }
    }
    // A fit test that wasn't passed: no certificate or record for it (any other training taught
    // alongside still gets one below).
    const fitBlock = fitTestBlock(updatedSession, attendee);
    if (fitBlock) {
      await markFitNotPassed(updatedSession, attendee, fitBlock); // eslint-disable-line no-await-in-loop
    } else {
      let certPath = null;
      try {
        // A toolbox talk has no certificate - attendance is still recorded on their profile below.
        // eslint-disable-next-line no-await-in-loop
        if (updatedSession.session_kind !== 'toolbox_talk') certPath = await generateCertificate(certificateSession, attendee);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`Certificate generation failed for attendee ${attendee.attendee_id}:`, err);
      }
      // eslint-disable-next-line no-await-in-loop
      await processAttendee(updatedSession, attendee, certPath);
    }

    for (const additionalTraining of additionalTrainings) {
      // A shallow clone with the swapped label is all generateCertificate/buildCertificateFilename
      // read differently per training - date/client/trainer stay the session's own.
      const trainingSession = { ...certificateSession, training_type_label: additionalTraining.training_type_label };
      const outputPath = path.join(
        DATA_DIR, 'certificates', 'sign-in-sessions', session.session_id, `${attendee.attendee_id}-${additionalTraining.id}.pdf`
      );
      let additionalCertPath = null;
      let additionalCertFilename = null;
      try {
        // eslint-disable-next-line no-await-in-loop
        additionalCertPath = await generateCertificate(trainingSession, attendee, outputPath);
        additionalCertFilename = buildCertificateFilename(trainingSession, attendee);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`Certificate generation failed for attendee ${attendee.attendee_id}, training ${additionalTraining.id}:`, err);
      }
      // eslint-disable-next-line no-await-in-loop
      await processAttendeeAdditionalTraining(updatedSession, attendee, additionalTraining, additionalCertPath, additionalCertFilename);
    }
  }

  const attendeesFinal = await dbAll('SELECT * FROM session_attendees WHERE session_id = ? ORDER BY signed_at', [session.session_id]);
  await notifyTrainerNotes(updatedSession, trainerNotes(req.body), trainer_signed_name.trim());

  // Completed forms emailed once close-out finishes (Keeley's request, 2026-09-22): a ZIP of the
  // attendees' certificates, the sign-in roster PDF, and the AHA roster for First Aid/CPR/AED -
  // attached, to the trainer and every app user (see lib/sessionCloseOut.js).
  const { rosterPath, ahaRosterPath, fitRecordsPath } = await regenerateRosters(updatedSession, attendeesFinal, additionalTrainings);
  await sendCompletedFormsEmail({
    session: updatedSession, additionalTrainings, attendees: attendeesFinal, rosterPath, ahaRosterPath, fitRecordsPath, trainerProfileEmail,
  });

  try {
    const allLabels = [updatedSession.training_type_label, ...additionalTrainings.map((t) => t.training_type_label)].join(', ');
    // Bell notification only - the forms email above replaces the old link-only email.
    await notifyAllUsers({
      type: 'session_completed',
      title: `${allLabels} training completed`,
      body: `${updatedSession.client_name} · ${attendeesFinal.length} attendee(s) · ${updatedSession.session_date}`,
      link_path: `/sessions/${updatedSession.session_id}`,
      email: false,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`Notification failed for session ${session.session_id}:`, err);
  }

  res.json({ ok: true, attendee_count: attendees.length });
});

// Each trainer with the days they taught on a multi-day course. A co-trainer who isn't any day's
// trainer teaches every day (`every_day`); one who is also picked for certain days (the 11/03
// Royalwood OSHA 30 had its Day 2-4 trainers added as co-trainers too) only taught those days.
// A lead trainer with no day of their own didn't teach the course and isn't rated.
async function feedbackTrainers(session) {
  const trainers = await sessionTrainers(session);
  const days = await getSessionDays(session);
  const coKeys = new Set((await getCoTrainers(session.session_id)).flatMap((c) => [c.trainer_employee_id, `name:${nameKey(c.trainer_name)}`]).filter(Boolean));
  const list = trainers.map((t) => {
    const taught = days
      .filter((d) => {
        const name = d.signed_trainer_name || d.assigned_trainer_name;
        const id = d.signed_trainer_name ? d.signed_trainer_employee_id : d.assigned_trainer_employee_id;
        return (t.employee_id && id === t.employee_id) || nameKey(name) === nameKey(t.name);
      })
      .map((d) => d.day_number);
    const isCo = coKeys.has(t.employee_id) || coKeys.has(`name:${nameKey(t.name)}`);
    return { key: t.key, name: t.name, employee_id: t.employee_id, days: taught, every_day: days.length > 0 && isCo && !taught.length };
  });
  return days.length ? list.filter((t) => t.days.length || t.every_day) : list;
}

// The trainers a trainee rates for the day(s) they attended (Keeley's request, 2026-11-04: a Day 1
// trainee was asked to rate the Day 2-4 trainers too). `dayNumbers` null = every trainer.
function trainersForDays(trainers, dayNumbers) {
  if (!dayNumbers) return trainers;
  return trainers.filter((t) => t.every_day || t.days.some((d) => dayNumbers.includes(d)));
}

// The feedback form's day picker: each day's date and trainer(s).
function feedbackDays(days, trainers) {
  return days.map((d) => ({
    day_number: d.day_number,
    date: d.date,
    trainer_names: trainersForDays(trainers, [d.day_number]).map((t) => t.name),
  }));
}

// Fetch session context for the feedback page (no auth) - same minimal shape as the sign-in
// context fetch above, just for the second QR code's landing page.
router.get('/:token/feedback', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This feedback link isn't valid." });
  // Question text comes from the admin-editable feedback_form_settings row (Keeley's request)
  // - read here rather than through the authenticated /api/feedback-settings route, since this
  // page has no login to read it with.
  const labels = await dbGet('SELECT * FROM feedback_form_settings WHERE id = ?', ['default']);
  const additionalTrainings = await dbAll(
    'SELECT training_type_label FROM session_additional_trainings WHERE session_id = ? ORDER BY display_order', [session.session_id]
  );
  const trainers = await feedbackTrainers(session);
  res.json({
    client_name: session.client_name,
    training_type_label: session.training_type_label,
    additional_training_labels: additionalTrainings.map((t) => t.training_type_label),
    training_type_label_es: session.training_type_label_es,
    language: session.language,
    trainer_name: session.trainer_name,
    // Each trainer is rated separately (Keeley's request, 2026-10-01) - co-trainers and every
    // day's trainer on a multi-day course.
    // Which days each trainer taught on a multi-day course (e.g. "Days 1-2"), so trainees rate the
    // right person for the right days (Keeley's request, 2026-10-05).
    trainers,
    // A multi-day course asks which day(s) the trainee attended and only shows those days'
    // trainers (2026-11-04). current_day is the form's starting guess when no day is dated today.
    days: feedbackDays(await getSessionDays(session), trainers),
    current_day: session.current_day,
    session_date: session.session_date,
    labels,
  });
});

// A trainee submits post-training feedback - anonymous (no attendee/employee link), so there's
// no login/name field and no identity to attach it to even if we wanted to. Multiple
// submissions per session are expected, one per trainee who fills out the form.
router.post('/:token/feedback', async (req, res) => {
  const session = await getSessionByToken(req.params.token);
  if (!session) return res.status(404).json({ error: "This feedback link isn't valid." });
  const {
    could_ask_questions = null,
    understood_material = null,
    effectiveness_rating,
    trainer_ratings,
  } = req.body || {};
  const effectiveness = Number(effectiveness_rating);
  if (!Number.isInteger(effectiveness) || effectiveness < 1 || effectiveness > 5) {
    return res.status(400).json({ error: 'effectiveness_rating must be a whole number between 1 and 5.' });
  }
  // Optional notes on the training material (2026-11-13) - where a trainee can ask for more
  // training in their own words. It replaced the "need additional training?" Yes/No question and
  // its name box, so needs_additional_training / contact_name are no longer saved (a page loaded
  // before the change may still send them; they're ignored).
  const materialNotes = String(req.body?.material_notes || '').trim().slice(0, 2000);

  // A rating (and optional comment) for each trainer on the session (Keeley's request,
  // 2026-10-01). A page loaded before this change sends one trainer_rating/trainer_comment instead,
  // which goes to the lead trainer. On a multi-day course only the trainers of the day(s) the
  // trainee picked are rated (2026-11-04); a page loaded before that sends no days and rates all.
  let trainers = await sessionTrainers(session);
  if (isMultiDay(session) && Array.isArray(req.body?.days)) {
    const dayNumbers = [...new Set(req.body.days.map(Number))];
    if (!dayNumbers.length || dayNumbers.some((d) => !Number.isInteger(d) || d < 1 || d > session.total_days)) {
      return res.status(400).json({ error: 'Please choose the day(s) you attended.' });
    }
    trainers = trainersForDays(await feedbackTrainers(session), dayNumbers);
  }
  const given = Array.isArray(trainer_ratings)
    ? trainer_ratings
    : [{ key: trainers[0]?.key, rating: req.body?.trainer_rating, comment: req.body?.trainer_comment }];
  const ratings = [];
  for (const trainer of trainers) {
    const entry = given.find((g) => g && g.key === trainer.key);
    if (!entry && Array.isArray(trainer_ratings)) return res.status(400).json({ error: `Please rate ${trainer.name}.` });
    if (!entry) continue; // eslint-disable-line no-continue
    const rating = Number(entry.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: `Please rate ${trainer.name} from 1 to 5 stars.` });
    const comment = entry.comment ? String(entry.comment).trim().slice(0, 2000) : '';
    ratings.push({ trainer, rating, comment: comment || null, original: null });
  }
  if (!ratings.length) return res.status(400).json({ error: 'Please rate the trainer.' });
  // Spanish comments are saved in English, keeping the trainee's own words (lib/translate.js).
  await Promise.all(ratings.map(async (r) => Object.assign(r, await englishComment(r.comment))));
  const notes = await englishComment(materialNotes || null);

  // The session-level columns keep working for anything that reads the session as a whole: the
  // average of the trainers' ratings, and the comment when there's only one trainer.
  const average = Math.round(ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length);
  const feedbackId = uuidv4();
  await dbRun(
    `INSERT INTO session_feedback
       (feedback_id, session_id, could_ask_questions, understood_material, effectiveness_rating, trainer_rating, trainer_comment, trainer_comment_original, material_notes, material_notes_original)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      feedbackId,
      session.session_id,
      could_ask_questions,
      understood_material,
      effectiveness,
      average,
      ratings.length === 1 ? ratings[0].comment : null,
      ratings.length === 1 ? ratings[0].original : null,
      notes.comment,
      notes.original,
    ]
  );
  for (const r of ratings) {
    // eslint-disable-next-line no-await-in-loop
    await dbRun(
      'INSERT INTO session_feedback_trainers (id, feedback_id, trainer_name, trainer_employee_id, rating, comment, comment_original) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuidv4(), feedbackId, r.trainer.name, r.trainer.employee_id, r.rating, r.comment, r.original]
    );
  }
  // A note is flagged on the office's bell so someone can follow up.
  if (notes.comment) {
    const preview = notes.comment.length > 80 ? `${notes.comment.slice(0, 80)}…` : notes.comment;
    try {
      await notifyAllUsers({
        type: 'feedback_needs_training',
        title: `Feedback note: "${preview}"`,
        body: `${session.training_type_label} · ${session.client_name} · ${session.session_date}`,
        link_path: `/sessions/${session.session_id}`,
        email: false,
      });
    } catch (err) {
      console.error(`Notification failed for feedback on session ${session.session_id}:`, err); // eslint-disable-line no-console
    }
  }
  res.status(201).json({ ok: true });
});

module.exports = router;
