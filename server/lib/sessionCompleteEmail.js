// The "Training Session Completed" email sent on close-out (Keeley's request, 2026-09-22: the
// first version "looks bland and it isn't clear who it is or what it is") - ESR-branded, with a
// session summary, a list of what's attached, and the completed roster. Email clients ignore
// <style> blocks and modern CSS, so this is table-based with every style inline.
const { stripTrainingIdPrefix } = require('./certificateFilename');

const GREEN = '#026754';
const GOLD = '#c49b0d';
const TEXT = '#1a1d21';
const MUTED = '#62676f';
const BORDER = '#e2e5e9';
const BG = '#f6f7f9';
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// "2026-09-22" -> "September 22, 2026" (anchored to UTC so it can't roll to the adjacent day).
function longDate(d) {
  if (!d) return '';
  const dt = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

function sessionDates(session) {
  const days = session.day_dates ? JSON.parse(session.day_dates) : null;
  if (days && days.length > 1) return `${longDate(days[0])} – ${longDate(days[days.length - 1])} (${days.length} days)`;
  return longDate(session.session_date);
}

function attendeeResult(a, isToolbox = false) {
  if (isToolbox) return { text: 'Attended', color: '#146c3a', bg: '#e3f6ea' };
  // Multi Training Day: a certificate per training they checked in for.
  if (a.trainings_total) {
    if (a.trainings_certified >= a.trainings_total) return { text: 'Certified', color: '#146c3a', bg: '#e3f6ea' };
    if (a.trainings_certified > 0) return { text: `Certified ${a.trainings_certified} of ${a.trainings_total}`, color: '#a15c00', bg: '#fff2df' };
    return { text: 'No certificate', color: '#b3261e', bg: '#fde8e8' };
  }
  if (a.processing_status === 'incomplete_attendance') return { text: 'Incomplete – missed a day', color: '#a15c00', bg: '#fff2df' };
  if (a.processing_status === 'fit_test_not_passed') {
    const text = a.fit_result === 'fail' ? 'Fit test – Fail' : a.fit_result === 'not_performed' ? 'Fit test not performed' : 'No fit test result';
    return { text, color: '#b3261e', bg: '#fde8e8' };
  }
  if (a.certificate_path) return { text: 'Certified', color: '#146c3a', bg: '#e3f6ea' };
  return { text: 'No certificate', color: '#b3261e', bg: '#fde8e8' };
}

function stars(n) {
  const whole = Math.round(Number(n) || 0);
  return `<span style="color:${GOLD};letter-spacing:1px;">${'★'.repeat(whole)}</span><span style="color:#d5d8dc;letter-spacing:1px;">${'★'.repeat(5 - whole)}</span>`;
}

// Trainee feedback (Keeley's request, 2026-09-30) - in both the trainer's copy and the office's.
// `feedback` is lib/sessionFeedback.js sessionFeedbackSummary(): whatever had come in when the
// email was built (the feedback QR is meant to be scanned before the trainer closes out).
function feedbackBlock(feedback, isToolbox) {
  if (!feedback || (isToolbox && !feedback.count)) return '';
  const heading = `<div style="${FONT}font-size:13px;font-weight:700;color:${GREEN};text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">Trainee Feedback</div>`;
  const later = "Feedback is anonymous. Any responses that come in after close-out show on the session page and the trainer's profile.";
  if (!feedback.count) {
    return `
        <tr><td style="padding:16px 28px 4px;">
          ${heading}
          <div style="${FONT}font-size:14px;color:${MUTED};">No feedback responses were received before close-out.</div>
          <div style="${FONT}font-size:12px;color:${MUTED};margin-top:6px;">${later}</div>
        </td></tr>
`;
  }
  const tile = (label, value) => `
                <td width="33%" style="padding:4px;vertical-align:top;">
                  <div style="background:${BG};border-radius:8px;padding:12px 14px;">
                    <div style="${FONT}font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:.05em;">${label}</div>
                    <div style="${FONT}font-size:18px;font-weight:700;color:${TEXT};margin-top:4px;">${value}</div>
                  </div>
                </td>`;
  const tiles = [
    tile('Trainer Rating', `${feedback.avgTrainerRating.toFixed(1)} <span style="font-size:12px;color:${MUTED};font-weight:400;">/ 5</span>`),
    tile('Effectiveness', `${feedback.avgEffectiveness.toFixed(1)} <span style="font-size:12px;color:${MUTED};font-weight:400;">/ 5</span>`),
    tile('Responses', String(feedback.count)),
  ].join('');
  const questionRows = feedback.questions.map((q) => `
              <tr>
                <td style="${FONT}font-size:13px;color:${TEXT};padding:5px 0;">${esc(q.label)}</td>
                <td align="right" style="${FONT}font-size:13px;padding:5px 0;white-space:nowrap;"><span style="color:#146c3a;font-weight:600;">${q.yes} yes</span> <span style="color:${MUTED};">&nbsp;·&nbsp; ${q.no} no</span></td>
              </tr>`).join('');
  // Notes on the training material (2026-11-13) - where trainees ask for more training now.
  const materialNotes = feedback.materialNotes || [];
  const materialNoteRows = materialNotes.map((n) => `
              <tr><td style="padding:6px 0;">
                <div style="border-left:3px solid ${GREEN};background:#f6fbf8;padding:10px 14px;border-radius:0 8px 8px 0;">
                  <div style="${FONT}font-size:14px;line-height:1.5;color:${TEXT};font-style:italic;">&ldquo;${esc(n.text)}&rdquo;</div>
                  <div style="${FONT}font-size:12px;color:${MUTED};margin-top:4px;">Effectiveness ${stars(n.effectiveness)}</div>
                </div>
              </td></tr>`).join('');
  // Each trainer's own average when more than one taught (per-trainer ratings, 2026-10-01).
  const perTrainer = (feedback.trainers || []).length > 1;
  const trainerRows = perTrainer ? feedback.trainers.map((t) => `
              <tr>
                <td style="${FONT}font-size:13px;color:${TEXT};padding:5px 0;font-weight:600;">${esc(t.name)}</td>
                <td align="right" style="${FONT}font-size:13px;padding:5px 0;white-space:nowrap;">${stars(t.avg)} <span style="color:${TEXT};font-weight:600;">${t.avg.toFixed(1)}</span> <span style="color:${MUTED};">(${t.count} rating${t.count === 1 ? '' : 's'})</span></td>
              </tr>`).join('') : '';
  const commentRows = feedback.comments.length
    ? feedback.comments.map((c) => `
              <tr><td style="padding:6px 0;">
                <div style="border-left:3px solid ${GOLD};background:#fffdf5;padding:10px 14px;border-radius:0 8px 8px 0;">
                  <div style="${FONT}font-size:14px;line-height:1.5;color:${TEXT};font-style:italic;">&ldquo;${esc(c.text)}&rdquo;</div>
                  <div style="${FONT}font-size:12px;color:${MUTED};margin-top:4px;">${perTrainer && c.trainerName ? `About ${esc(c.trainerName)} ${stars(c.trainerRating)}` : `Trainer ${stars(c.trainerRating)}`} &nbsp;·&nbsp; Effectiveness ${stars(c.effectiveness)}</div>
                </div>
              </td></tr>`).join('')
    : `
              <tr><td style="${FONT}font-size:13px;color:${MUTED};padding:4px 0;">No written comments.</td></tr>`;
  return `
        <tr><td style="padding:16px 28px 4px;">
          ${heading}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -4px;"><tr>${tiles}
          </tr></table>
          ${perTrainer ? `<div style="${FONT}font-size:12px;font-weight:700;color:${TEXT};text-transform:uppercase;letter-spacing:.05em;margin:14px 0 2px;">Rating by trainer</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${trainerRows}
          </table>` : ''}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${questionRows}
          </table>
          ${materialNotes.length ? `<div style="${FONT}font-size:12px;font-weight:700;color:${TEXT};text-transform:uppercase;letter-spacing:.05em;margin:14px 0 2px;">Training Notes (${materialNotes.length})</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${materialNoteRows}
          </table>` : ''}
          <div style="${FONT}font-size:12px;font-weight:700;color:${TEXT};text-transform:uppercase;letter-spacing:.05em;margin:14px 0 2px;">Comments (${feedback.comments.length})</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${commentRows}
          </table>
          <div style="${FONT}font-size:12px;color:${MUTED};margin-top:8px;">${later}</div>
        </td></tr>
`;
}

// The trainer's notes about the class (Keeley's request, 2026-10-14: "Were there any issues during
// this class?") - in the office's copies.
function notesBlock(notes) {
  if (!notes || !notes.length) return '';
  return `
        <tr><td style="padding:12px 28px 4px;">
          <div style="${FONT}font-size:13px;font-weight:700;color:${GREEN};text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">Trainer Notes</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff8e6;border-radius:10px;border-left:4px solid ${GOLD};">
            <tr><td style="padding:12px 18px;${FONT}font-size:14px;line-height:1.5;color:${TEXT};">
              ${notes.map((n) => `<div style="margin:4px 0;"><strong>${esc(n.label)}:</strong> ${esc(n.text).replace(/\n/g, '<br>')}</div>`).join('')}
            </td></tr>
          </table>
        </td></tr>
`;
}

/**
 * @param session            closed training_sessions row joined with client_name
 * @param trainingLabels     every training the session covered (primary first)
 * @param attendees          final session_attendees rows
 * @param attachmentsSummary [{ kind: 'ZIP'|'PDF', label, detail }] - what's attached, in display order
 * @param recipientIsTrainer true for the trainer's own copy, false for ESR staff copies
 * @param logoUrl            absolute URL (or data: URI for previews) of the ESR logo
 * @param editUrl            the trainer's "Edit close-out details" link - trainer's copy only
 * @param isUpdate           true for the resend after the trainer edits a closed session
 * @param feedback           lib/sessionFeedback.js sessionFeedbackSummary() for the session
 * @param trainerNotes       [{ label, text }] - the trainer's close-out/day notes, office copies only
 */
function buildSessionCompleteEmail({ session, trainingLabels, attendees, attachmentsSummary, recipientIsTrainer, logoUrl, editUrl = null, isUpdate = false, feedback = null, trainerNotes = [] }) {
  const trainingNames = trainingLabels.map(stripTrainingIdPrefix);
  const title = trainingNames.join(' + ');
  const trainerName = session.trainer_signed_name || session.trainer_name || 'the trainer';
  // A multi-day session can have a different trainer each day (lib/sessionDays.js) - every one of
  // them gets this email, so the greeting only names someone when there's a single trainer.
  const allTrainers = session.all_trainer_names || trainerName;
  const greeting = allTrainers.includes(',') ? 'Hi' : `Hi ${esc(trainerName.split(' ')[0])}`;
  const isToolbox = session.session_kind === 'toolbox_talk';
  const certified = attendees.filter((a) => ['Certified', 'Attended'].includes(attendeeResult(a, isToolbox).text)
    || (a.trainings_total && a.trainings_certified > 0)).length;
  const notCertified = attendees.length - certified;

  const kindWord = isToolbox ? 'Toolbox Talk' : 'Training';
  const subject = `${kindWord} ${isUpdate ? 'Updated' : 'Completed'}: ${title} – ${session.client_name} – ${longDate(session.session_date)}`;

  let intro;
  if (isUpdate) {
    intro = recipientIsTrainer
      ? `${greeting}, your changes to this session were saved. The updated paperwork is attached and replaces what was sent before.`
      : `${esc(trainerName)} updated the close-out details for this session. The updated paperwork is attached and replaces what was sent before.`;
  } else {
    intro = recipientIsTrainer
      ? `${greeting}, thank you for leading this session. Your completed paperwork is attached to this email for your records.`
      : `${esc(trainerName)} just closed out this session. The completed paperwork is attached to this email.`;
  }

  // Trainer's copy only (Keeley's request, 2026-09-24): lets them fill in details they didn't have
  // at close-out, or remove a duplicate sign-in. Saving there requires the trainer PIN.
  const editBlock = editUrl ? `
        <tr><td style="padding:8px 28px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${BORDER};border-radius:10px;">
            <tr><td style="padding:14px 18px;">
              <div style="${FONT}font-size:14px;font-weight:700;color:${TEXT};">Need to change something?</div>
              <div style="${FONT}font-size:13px;line-height:1.5;color:${MUTED};margin:4px 0 12px;">Fill in a missing address or other details, or remove a duplicate sign-in. You'll need your trainer PIN to save.</div>
              <a href="${esc(editUrl)}" style="display:inline-block;background:${GREEN};color:#ffffff;${FONT}font-size:14px;font-weight:600;text-decoration:none;padding:10px 18px;border-radius:8px;">Edit Close-Out Details</a>
              <div style="${FONT}font-size:12px;line-height:1.5;color:#a15c00;background:#fff2df;border-radius:6px;padding:8px 10px;margin-top:12px;"><strong>Please note:</strong> changes can only be made within 24 hours of closing out the session. After that this link stops working, because the certificates and roster go out to the client and trainees by the end of the day after training is completed. For anything later, contact the ESR office.</div>
            </td></tr>
          </table>
        </td></tr>
` : '';

  const summaryRows = [
    ['Training', esc(title)],
    ['Client', esc(session.client_name)],
    ['Date', esc(sessionDates(session))],
    [allTrainers.includes(',') ? 'Trainers' : 'Trainer', esc(allTrainers)],
    ...(session.location ? [['Location', esc(session.location)]] : []),
    ['Attendees', `${attendees.length} total &nbsp;·&nbsp; <span style="color:#146c3a;font-weight:600;">${certified} ${isToolbox ? 'attended' : 'certified'}</span>${notCertified ? ` &nbsp;·&nbsp; <span style="color:#a15c00;font-weight:600;">${notCertified} not certified</span>` : ''}`],
  ].map(([k, v]) => `
              <tr>
                <td style="${FONT}font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:.04em;padding:6px 0;width:110px;vertical-align:top;">${k}</td>
                <td style="${FONT}font-size:14px;color:${TEXT};padding:6px 0;">${v}</td>
              </tr>`).join('');

  const attachmentRows = attachmentsSummary.map((a) => `
              <tr>
                <td style="padding:6px 0;width:34px;vertical-align:top;">
                  <div style="width:26px;height:26px;border-radius:6px;background:${GREEN};color:#fff;${FONT}font-size:11px;font-weight:700;line-height:26px;text-align:center;">${esc(a.kind)}</div>
                </td>
                <td style="${FONT}font-size:14px;color:${TEXT};padding:6px 0;"><strong>${esc(a.label)}</strong><br><span style="font-size:12px;color:${MUTED};">${esc(a.detail)}</span></td>
              </tr>`).join('');

  const rosterRows = attendees.map((a, i) => {
    const r = attendeeResult(a, isToolbox);
    return `
              <tr style="background:${i % 2 ? '#fafbfc' : '#ffffff'};">
                <td style="${FONT}font-size:13px;color:${MUTED};padding:9px 10px;border-top:1px solid ${BORDER};">${i + 1}</td>
                <td style="${FONT}font-size:13px;color:${TEXT};padding:9px 10px;border-top:1px solid ${BORDER};font-weight:600;">${esc(a.trainee_name)}</td>
                <td style="${FONT}font-size:13px;color:${MUTED};padding:9px 10px;border-top:1px solid ${BORDER};">${esc(a.trainee_job_title || '—')}</td>
                <td style="${FONT}font-size:12px;padding:9px 10px;border-top:1px solid ${BORDER};white-space:nowrap;"><span style="display:inline-block;padding:3px 9px;border-radius:999px;background:${r.bg};color:${r.color};font-weight:600;">${r.text}</span></td>
              </tr>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${BG};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">

        <tr><td style="padding:22px 28px;border-bottom:4px solid ${GOLD};background:#ffffff;">
          <img src="${esc(logoUrl)}" alt="Evolution Safety Resources" width="170" style="display:block;width:170px;max-width:60%;height:auto;border:0;">
        </td></tr>

        <tr><td style="background:${GREEN};padding:24px 28px;">
          <div style="${FONT}font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${GOLD};">${isToolbox ? 'Toolbox Talk' : 'Training Session'} ${isUpdate ? 'Updated' : 'Completed'}</div>
          <div style="${FONT}font-size:24px;font-weight:700;color:#ffffff;margin-top:6px;line-height:1.25;">${esc(title)}</div>
          <div style="${FONT}font-size:14px;color:#cfe5df;margin-top:6px;">${esc(session.client_name)} &nbsp;·&nbsp; ${esc(sessionDates(session))}</div>
        </td></tr>

        <tr><td style="padding:24px 28px 8px;">
          <p style="${FONT}font-size:15px;line-height:1.55;color:${TEXT};margin:0;">${intro}</p>
        </td></tr>

        <tr><td style="padding:12px 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};border-radius:10px;border-left:4px solid ${GREEN};">
            <tr><td style="padding:14px 18px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${summaryRows}
              </table>
            </td></tr>
          </table>
        </td></tr>
${editBlock}${notesBlock(trainerNotes)}${feedbackBlock(feedback, isToolbox)}
        <tr><td style="padding:16px 28px 4px;">
          <div style="${FONT}font-size:13px;font-weight:700;color:${GREEN};text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;">Attached to this email</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${attachmentRows}
          </table>
        </td></tr>

        <tr><td style="padding:18px 28px 8px;">
          <div style="${FONT}font-size:13px;font-weight:700;color:${GREEN};text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">Completed Roster</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${BORDER};border-radius:8px;border-collapse:separate;overflow:hidden;">
            <tr style="background:${GREEN};">
              <th align="left" style="${FONT}font-size:11px;color:#ffffff;text-transform:uppercase;letter-spacing:.05em;padding:9px 10px;">#</th>
              <th align="left" style="${FONT}font-size:11px;color:#ffffff;text-transform:uppercase;letter-spacing:.05em;padding:9px 10px;">Name</th>
              <th align="left" style="${FONT}font-size:11px;color:#ffffff;text-transform:uppercase;letter-spacing:.05em;padding:9px 10px;">Job Title</th>
              <th align="left" style="${FONT}font-size:11px;color:#ffffff;text-transform:uppercase;letter-spacing:.05em;padding:9px 10px;">Result</th>
            </tr>${rosterRows || `
            <tr><td colspan="4" style="${FONT}font-size:13px;color:${MUTED};padding:12px 10px;">No attendees signed in.</td></tr>`}
          </table>
        </td></tr>

        <tr><td style="padding:22px 28px 26px;">
          <div style="border-top:1px solid ${BORDER};padding-top:16px;${FONT}font-size:12px;line-height:1.6;color:${MUTED};">
            <strong style="color:${GREEN};">Evolution Safety Resources</strong><br>
            Sent automatically by the ESR Safety Training Matrix when this session was ${isUpdate ? 'updated' : 'closed out'}.
            This mailbox isn't monitored – please contact your ESR representative with any questions.
          </div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html };
}

// The look is shared with the certificate emails (lib/certificateEmails.js).
module.exports = {
  buildSessionCompleteEmail, esc, longDate, sessionDates, GREEN, GOLD, TEXT, MUTED, BORDER, BG, FONT,
};
