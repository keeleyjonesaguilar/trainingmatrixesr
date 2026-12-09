// The second half of closing a session, shared by the trainer's close-out (routes/publicSessions.js)
// and the office close-out (routes/trainingSessions.js, Keeley's request, 2026-12-09): once the
// session row is marked closed, generate each attendee's certificate, write their training records,
// rebuild the rosters, email the completed forms and ring the office's bell.
const path = require('path');
const { dbGet, dbAll, dbRun } = require('../db');
const { generateCertificate } = require('./pdfGen');
const { processAttendee, processAttendeeAdditionalTraining } = require('./sessionRecords');
const { buildCertificateFilename } = require('./certificateFilename');
const { DATA_DIR } = require('./paths');
const { notifyAllUsers } = require('./notifications');
const { regenerateRosters, sendCompletedFormsEmail } = require('./sessionCloseOut');
const { fitTestBlock, markFitNotPassed } = require('./fitTest');
const { withDayTrainers } = require('./sessionDays');
const { isMultiDay, isMultiTrainingDay } = require('./sessionParts');
const { certifyTrainingParts } = require('./lateAttendees');

// `trainerProfileEmail`: the closing trainer's profile email, read before close-out filled it in -
// the forms go to it as well when it differs from the sign-off email. `afterAttendees` runs once
// every attendee is processed, before the rosters (the trainer route posts its notes there).
async function finishCloseOut(session, { trainerProfileEmail = null, afterAttendees = null } = {}) {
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
  if (afterAttendees) await afterAttendees(updatedSession);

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

  return { attendee_count: attendees.length };
}

module.exports = { finishCloseOut };
