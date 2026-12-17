import { useEffect, useRef, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { parseName } from '../lib/names.js';
import { useIsAdmin } from '../authContext.jsx';
import { formatEasternDateTime, sequentialDates, formatShortDate, easternToday, EASTERN_TZ } from '../lib/dates';
import { totalDuration } from '../lib/durations';
import { trainerSummaryProblem } from '../lib/trainerSummary';
import { resizeDays } from '../lib/courseDays';
import { TrainingSearchSelect } from '../components/TrainingSearchSelect.jsx';
import SignaturePad from '../components/SignaturePad.jsx';
import CoTrainersPicker from '../components/CoTrainersPicker.jsx';
import NewTrainerForm from '../components/NewTrainerForm.jsx';
import AttendeeDocumentsUpload from '../components/AttendeeDocumentsUpload.jsx';
import PublicSignupPanel from '../components/PublicSignupPanel.jsx';
import ClassPowerpoints from '../components/ClassPowerpoints.jsx';
import ClassNeeds from '../components/ClassNeeds.jsx';
import EcardsStep from '../components/EcardsStep.jsx';
import { trainerReviewsHref } from '../components/TrainerReviewsReport.jsx';
import FitTestFields, {
  FIT_TEST_TRAINING_ID, fitFieldsFromSaved, fitFieldsPayload, fitFieldsProblem, fitSavedFromSession,
} from '../components/FitTestFields.jsx';
import { EmailEmployeesModal, EmailCompanyModal } from '../components/EmailCertificatesModal.jsx';

import BackButton from '../components/BackButton.jsx';
const FEEDBACK_LABEL_FIELDS = [
  { key: 'could_ask_questions_label', label: 'Could ask questions (Yes/No)' },
  { key: 'understood_material_label', label: 'Understood material (Yes/No)' },
  { key: 'effectiveness_label', label: 'Training effectiveness (star rating)' },
  { key: 'material_notes_label', label: 'Training material notes (free text)' },
  { key: 'trainer_rating_label', label: 'Trainer rating (star rating)' },
  { key: 'comment_label', label: 'Trainer comment (free text)' },
];

// Admin-only editor for the question text shown on EVERY session's feedback form (Keeley's
// request) - deliberately not scoped to this one session, since the underlying settings row
// is shared, so the copy here is explicit that a change applies everywhere, not just here.
function FeedbackQuestionsEditor() {
  const [editing, setEditing] = useState(false);
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => api.getFeedbackSettings().then((s) => { setSettings(s); setForm(s); }).catch((e) => setError(e.message));
  useEffect(() => { if (editing && !settings) load(); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateFeedbackSettings(form);
      setSettings(updated);
      setForm(updated);
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <button type="button" className="link-button" onClick={() => setEditing((o) => !o)}>
        {editing ? 'Hide' : 'Edit'} Feedback Questions
      </button>
      {editing && (
        <div style={{ marginTop: 12 }}>
          <p className="page-subtitle" style={{ marginTop: 0 }}>
            These questions are shared by every session's feedback form - a change here applies everywhere, not just this session.
          </p>
          {error && <div className="error-banner">{error}</div>}
          {!form ? (
            <div className="empty-state">Loading...</div>
          ) : (
            <>
              <div className="toolbar">
                {FEEDBACK_LABEL_FIELDS.map((f) => (
                  <div className="field-row" key={f.key}>
                    <label>{f.label}</label>
                    <input
                      type="text"
                      value={form[f.key]}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                    />
                  </div>
                ))}
              </div>
              <button onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>{' '}
              <button className="secondary" onClick={() => { setForm(settings); setEditing(false); }}>Cancel</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Admin-only editor for the PIN a trainer enters to close out ANY Training Sign-In session
// (Keeley's request, 2026-09-16) - shared across every session, same pattern as
// FeedbackQuestionsEditor above. Defaults to "2026" (set by the 038_trainer_close_pin.sql
// migration) but is editable here in case that ever needs to change.
function TrainerClosePinEditor() {
  const [editing, setEditing] = useState(false);
  const [settings, setSettings] = useState(null);
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => api.getTrainerClosePinSettings().then((s) => { setSettings(s); setPin(s.pin); }).catch((e) => setError(e.message));
  useEffect(() => { if (editing && !settings) load(); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateTrainerClosePinSettings({ pin });
      setSettings(updated);
      setPin(updated.pin);
      setEditing(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <button type="button" className="link-button" onClick={() => setEditing((o) => !o)}>
        {editing ? 'Hide' : 'Edit'} Trainer Close PIN
      </button>
      {editing && (
        <div style={{ marginTop: 12 }}>
          <p className="page-subtitle" style={{ marginTop: 0 }}>
            This PIN is shared by every session - a trainer enters it to close out sign-in and generate certificates. Changing it here applies everywhere, not just this session.
          </p>
          {error && <div className="error-banner">{error}</div>}
          {!settings ? (
            <div className="empty-state">Loading...</div>
          ) : (
            <>
              <div className="field-row" style={{ maxWidth: 200 }}>
                <label>Trainer Close PIN</label>
                <input type="text" value={pin} onChange={(e) => setPin(e.target.value)} />
              </div>
              <button onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>{' '}
              <button className="secondary" onClick={() => { setPin(settings.pin); setEditing(false); }}>Cancel</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Multi Training Day (Keeley's request, 2026-10-05): the session's trainings in check-in order,
// with their own durations - 1 is the session's own training, 2+ the additional ones.
function trainingParts(session) {
  if (!session.multi_training_day) return null;
  return [
    { number: 1, label: session.training_type_label, duration: session.first_training_duration || session.duration },
    ...(session.additional_trainings || []).map((t, i) => ({ number: i + 2, label: t.training_type_label, duration: t.duration, id: t.id })),
  ];
}

function shortTraining(label) {
  return String(label || '').replace(/^TRN-\d+\s*-\s*/, '');
}

// How many of a Multi Training Day's trainings an attendee was certified for after close-out.
function MultiTrainingResult({ attendee, total }) {
  const certified = (attendee.certificate_path ? 1 : 0) + (attendee.additional_certificates || []).filter((c) => c.certificate_path).length;
  const cls = certified >= total ? 'badge-current' : certified > 0 ? 'badge-expiringsoon' : 'badge-expired';
  return <span className={`badge ${cls}`}>{certified >= total ? 'Certified for all' : `Certified ${certified} of ${total}`}</span>;
}

// A trainer's name links to their employee page when they have a profile (Keeley's request, 2026-10-20).
function TrainerLink({ name, employeeId }) {
  if (!name) return '—';
  return employeeId ? <Link to={`/employees/${employeeId}`}>{name}</Link> : name;
}

// A feedback comment the server translated to English shows the trainee's own words under it.
function TranslatedFrom({ original }) {
  if (!original) return null;
  return (
    <span style={{ display: 'block', fontStyle: 'normal', fontSize: 11, color: 'var(--color-text-muted)', marginTop: 2 }}>
      Translated · original: &ldquo;{original}&rdquo;
    </span>
  );
}

function RecordStatusBadge({ status }) {
  const labels = {
    linked: 'Added to employee file',
    no_catalog_match: 'Employee on file (no catalog match)',
    failed: 'Needs attention',
    pending: 'Processing…',
    incomplete_attendance: 'Incomplete (missed a day)',
    fit_test_not_passed: 'No record (fit test not passed)',
  };
  const classes = {
    linked: 'badge-current',
    no_catalog_match: 'badge-pendingreview',
    failed: 'badge-expired',
    pending: 'badge-pendingreview',
    incomplete_attendance: 'badge-expired',
    fit_test_not_passed: 'badge-expired',
  };
  return <span className={`badge ${classes[status] || 'badge-notapplicable'}`}>{labels[status] || status}</span>;
}

// Each person's fit test result on a closed Respiratory Fit Testing session (2026-12-08), with an
// Edit for the office - after the trainer's 24-hour edit link runs out, or for a class closed before
// fit test records existed. Saving re-files everyone's record page, issues the certificate to anyone
// now marked Pass and takes it away from anyone no longer passing.
const FIT_RESULT_TEXT = { pass: 'Pass', fail: 'Fail', not_performed: 'Not performed' };
const FIT_REASON_TEXT = { no_taste: 'no taste', facial_hair: 'facial hair', other: 'other' };

function FitTestResultsCard({ session, isAdmin, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const people = session.attendees.map((a) => ({ key: a.attendee_id, name: a.trainee_name }));
  const recorded = Boolean(Number(session.ft_recorded));

  const start = () => {
    setValue(fitFieldsFromSaved(fitSavedFromSession(session)));
    setError('');
    setMessage('');
    setEditing(true);
  };
  const save = async () => {
    const problem = fitFieldsProblem(value, people);
    if (problem) return setError(problem);
    setSaving(true);
    setError('');
    try {
      const result = await api.saveFitTests(session.session_id, fitFieldsPayload(value, people.map((p) => p.key)));
      setEditing(false);
      setMessage(`Saved.${result.changes?.length ? ` ${result.changes.join('; ')}.` : ''}`);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  const describe = (a) => {
    if (!a.fit_result) return 'No result';
    if (a.fit_result === 'not_performed') {
      const why = a.fit_not_performed_reason === 'other' ? a.fit_not_performed_other || 'other' : FIT_REASON_TEXT[a.fit_not_performed_reason];
      return `Not performed${why ? ` (${why})` : ''}`;
    }
    return [
      FIT_RESULT_TEXT[a.fit_result],
      [a.fit_respirator, a.fit_brand_model].filter(Boolean).join(' '),
      a.fit_size && `size ${a.fit_size}`,
      a.fit_test_type,
      a.fit_taste_threshold && `threshold ${a.fit_taste_threshold}`,
      a.fit_fit_factor && `fit factor ${a.fit_fit_factor}`,
    ].filter(Boolean).join(' · ');
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 14 }}>Fit Test Results</h3>
        {isAdmin && !editing && session.attendees.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={start}>{recorded ? 'Edit' : 'Enter results'}</button>
        )}
      </div>
      {message && <p className="success-banner" style={{ marginBottom: 0 }}>{message}</p>}
      {!editing && !recorded && (
        <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 0 }}>
          This class was closed before fit test records were added, so no results are on file. Entering them fills out each
          person&apos;s Respirator Fit Test Record - and anyone not marked Pass loses this class&apos;s certificate and record.
        </p>
      )}
      {!editing && recorded && (
        <div style={{ marginTop: 8 }}>
          {session.attendees.map((a) => (
            <div key={a.attendee_id} style={{ display: 'flex', gap: 10, padding: '6px 0', borderTop: '1px solid var(--color-border)', fontSize: 13 }}>
              <strong style={{ minWidth: 160 }}>{a.trainee_name}</strong>
              <span style={{ color: a.fit_result === 'pass' ? 'inherit' : 'var(--status-expired-text, #b3261e)' }}>{describe(a)}</span>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <>
          <FitTestFields value={value} onChange={setValue} people={people} />
          {error && <p className="error-banner">{error}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-accent btn-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Fit Test Results'}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}

// Admin-only edit of the session's own metadata (client/trainer/date/outline/location/
// duration) after creation. Client and Training Type are selects here (not free text like the
// create form) so a typo can't silently spawn a new client mid-edit.
// "2026-10-02" -> "Fri, October 2, 2026" for the session header (plain date, no timezone shift).
// "08:30" -> "8:30 AM".
function clockTime(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return hhmm || '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

function formatLongDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!m) return dateStr || '';
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
}

// trainer_name is stored as one combined field - split to seed the two edit inputs. Comma-aware
// (Keeley's report, 2026-09-22: "Hilton, Kasey" was splitting into first "Hilton,"/last "Kasey").
function splitTrainerName(name) {
  return parseName(name);
}

// What the trainer wrote when closing out, and on each day's sign-off (Keeley's request, 2026-10-14:
// "Were there any issues during this class?").
function TrainerNotes({ session }) {
  const notes = [
    ...(session.days || []).filter((d) => d.trainer_notes).map((d) => ({ key: `day-${d.day_number}`, who: `Day ${d.day_number} – ${d.signed_trainer_name || d.assigned_trainer_name}`, text: d.trainer_notes })),
    ...(!(session.days || []).length && session.trainer_close_notes ? [{ key: 'close', who: session.trainer_signed_name || session.trainer_name, text: session.trainer_close_notes }] : []),
  ];
  if (!notes.length) return null;
  return (
    <div className="card" style={{ marginBottom: 20, borderLeft: '4px solid var(--esr-gold)' }}>
      <h3 style={{ marginTop: 0, fontSize: 14 }}>Trainer Notes</h3>
      {notes.map((n) => (
        <p key={n.key} style={{ margin: '6px 0', fontSize: 14, whiteSpace: 'pre-line' }}><strong>{n.who}:</strong> {n.text}</p>
      ))}
    </div>
  );
}

// 15 minutes from now on Eastern time, as the datetime box wants it ("2026-10-14T14:25") - the box
// opens on today so a test send can't land on the wrong day by accident.
function soonEastern() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(Date.now() + 15 * 60 * 1000));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// TEMPORARY (Keeley, 2026-10-14: "we will take it out after I am done") - email the class summary
// to every trainer at a set time. The live site sends it (server/lib/trainerSummaryScheduler.js).
function ScheduleSummary({ sessionId }) {
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState('');
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api.listScheduledSummaries(sessionId).then(setRows).catch((err) => setError(err.message));
  useEffect(() => { load(); }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const schedule = async () => {
    setError('');
    if (!when) return setError('Pick a date and time.');
    setBusy(true);
    try {
      await api.scheduleSummary(sessionId, when);
      setWhen('');
      setOpen(false);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
    return undefined;
  };
  const cancel = async (row) => {
    if (!window.confirm(`Cancel the class summary scheduled for ${formatEasternDateTime(row.send_at)}?`)) return;
    try {
      await api.cancelScheduledSummary(sessionId, row.id);
      load();
    } catch (err) {
      setError(err.message);
    }
  };
  const pending = rows.filter((r) => !r.sent_at && !r.cancelled_at);
  const sent = rows.filter((r) => r.sent_at).slice(0, 3);

  return (
    <div style={{ marginTop: 8, textAlign: 'left' }}>
      {!open ? (
        <button type="button" className="btn btn-secondary btn-sm" style={{ width: '100%', justifyContent: 'center' }} onClick={() => { setWhen(soonEastern()); setOpen(true); }}>
          Schedule Class Summary
        </button>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Send to every trainer at (Eastern time)</label>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-accent btn-sm" disabled={busy} onClick={schedule}>{busy ? 'Saving…' : 'Schedule'}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setOpen(false); setError(''); }}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="error-banner" style={{ marginTop: 6 }}>{error}</p>}
      {pending.map((r) => (
        <div key={r.id} style={{ fontSize: 12, marginTop: 6 }}>
          Scheduled: {formatEasternDateTime(r.send_at)}{' · '}
          <button type="button" className="link-button" style={{ fontSize: 12 }} onClick={() => cancel(r)}>Cancel</button>
        </div>
      ))}
      {sent.map((r) => (
        <div key={r.id} style={{ fontSize: 12, marginTop: 6, color: 'var(--color-text-muted)' }}>
          Sent {formatEasternDateTime(r.sent_at)}{r.result ? ` - ${r.result}` : ''}
        </div>
      ))}
    </div>
  );
}

function EditSessionForm({ session, clients, trainings, onSaved, onCancel, onDeleted }) {
  const { first, last } = splitTrainerName(session.trainer_name);
  const [form, setForm] = useState({
    client_name: session.client_name,
    master_training_id: session.master_training_id || '',
    training_type_label: session.training_type_label,
    trainer_first_name: first,
    trainer_last_name: last,
    trainer_phone: session.trainer_phone || '',
    session_date: session.session_date,
    start_time: session.start_time || '',
    location: session.location || '',
    wetransfer_link: session.wetransfer_link || '',
    // With per-training durations this box is the first training's own (the total is worked out).
    duration: ((session.additional_trainings || []).some((t) => t.duration) ? session.first_training_duration : null) || session.duration || '',
    outline: session.outline || '',
    language: session.language || 'english',
    total_days: session.total_days || '',
    toolbox_topic: session.toolbox_topic || '',
  });
  const isToolbox = session.session_kind === 'toolbox_talk';
  // The actual calendar date scheduled for each day of a multi-day session (Keeley's request,
  // 2026-09-22) - purely informational, editable independently of total_days.
  const [dayDates, setDayDates] = useState(session.day_dates || []);
  // Per-day outline text (Keeley's request, 2026-09-22: "Day 1 has its own outline, day 2 and
  // so on").
  const [dayOutlines, setDayOutlines] = useState(session.day_outlines || []);
  // Who teaches each day (Keeley's request, 2026-09-29) - '' means the session's main trainer.
  const [dayTrainers, setDayTrainers] = useState(
    (session.days || []).map((d) => (d.assigned_trainer_employee_id && d.assigned_trainer_employee_id !== session.trainer_employee_id ? d.assigned_trainer_employee_id : ''))
  );
  // Each day's PowerPoint link (Keeley's request, 2026-10-14).
  // Each day's start time and its own length (2026-10-14).
  const [dayStartTimes, setDayStartTimes] = useState(
    Array.from({ length: session.total_days || 0 }, (_, i) => session.day_start_times?.[i] || (i === 0 ? session.start_time || '' : ''))
  );
  const [dayDurations, setDayDurations] = useState(
    Array.from({ length: session.total_days || 0 }, (_, i) => session.day_durations?.[i] || '')
  );
  const [dayLinks, setDayLinks] = useState(
    Array.from({ length: session.total_days || 0 }, (_, i) => session.day_wetransfer_links?.[i] || '')
  );
  // Per-day WeTransfer boxes - hidden 2026-11-06 unless a class already had links, shown again
  // "for now" 2026-11-13.
  const hasDayLinks = true;
  const [trainerOptions, setTrainerOptions] = useState([]);
  const [addingDayTrainer, setAddingDayTrainer] = useState(null);
  useEffect(() => { api.listTrainers().then(setTrainerOptions).catch(() => {}); }, []);
  // Other trainers teaching alongside the lead (migration 074, 2026-10-01).
  const [coTrainerIds, setCoTrainerIds] = useState((session.co_trainers || []).map((t) => t.trainer_employee_id).filter(Boolean));
  // 2+ trainings: whether attendees check in separately for each one (a Multi Training Day) is a
  // choice (Keeley's request, 2026-10-06) that can change until someone signs in.
  const hasExtras = (session.additional_trainings || []).length > 0;
  const [separateCheckins, setSeparateCheckins] = useState(Boolean(session.multi_training_day));
  const canSwitchCheckins = hasExtras && !isToolbox && session.status === 'open' && (session.attendees || []).length === 0;
  const isMultiTraining = separateCheckins;
  // A multi-day session's date is its Day 1 (Keeley's report, 2026-11-02); the server saves it so.
  const daysSetDate = Boolean(!isMultiTraining && form.total_days && dayDates[0]);
  // Each training's own duration - always on a Multi Training Day; on a one-sign-in session only
  // when it was created with them (older ones have a single duration for the whole day).
  const showTrainingDurations = isMultiTraining || (session.additional_trainings || []).some((t) => t.duration);
  const [extraDurations, setExtraDurations] = useState(
    Object.fromEntries((session.additional_trainings || []).map((t) => [t.id, t.duration || '']))
  );
  // The session total - every training's duration added up (2026-10-07).
  const editTotal = totalDuration([form.duration, ...Object.values(extraDurations)]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    if (isMultiTraining && Object.values(extraDurations).some((d) => !String(d).trim())) {
      setError('Enter a duration for every training.');
      setSaving(false);
      return;
    }
    if (!isMultiTraining && form.total_days && dayDates.some((d) => !d)) {
      setError('Enter a scheduled date for every day.');
      setSaving(false);
      return;
    }
    if (!isMultiTraining && form.total_days && dayOutlines.some((o) => !o.trim())) {
      setError('Enter an outline for every day.');
      setSaving(false);
      return;
    }
    try {
      const { total_days: totalDays, ...rest } = form;
      const checkinFields = hasExtras ? { separate_checkins: separateCheckins } : {};
      const durationFields = showTrainingDurations
        ? {
          additional_training_durations: Object.entries(extraDurations).map(([id, duration]) => ({ id, duration })),
          first_training_duration: form.duration,
          duration: editTotal,
        }
        : {};
      const updated = await api.updateTrainingSession(session.session_id, isMultiTraining
        ? {
          ...rest,
          trainer_name: `${form.trainer_first_name.trim()} ${form.trainer_last_name.trim()}`.trim(),
          co_trainer_ids: coTrainerIds,
          ...checkinFields,
          ...durationFields,
        }
        : {
          ...form,
          total_days: session.multi_training_day ? null : totalDays,
          trainer_name: `${form.trainer_first_name.trim()} ${form.trainer_last_name.trim()}`.trim(),
          day_dates: form.total_days && !session.multi_training_day ? dayDates : null,
          day_outlines: form.total_days && !session.multi_training_day ? dayOutlines : null,
          day_trainers: form.total_days && !session.multi_training_day ? dayTrainers : null,
          day_wetransfer_links: form.total_days && !session.multi_training_day ? dayLinks.map((l) => l.trim()) : null,
          ...(form.total_days && !session.multi_training_day
            ? { day_start_times: dayStartTimes, day_durations: dayDurations.map((x) => x.trim()), start_time: dayStartTimes[0] || '' }
            : {}),
          co_trainer_ids: coTrainerIds,
          ...checkinFields,
          ...durationFields,
        });
      if (updated.translation_warning) {
        window.alert(`Saved, but the Spanish translation couldn't be generated: ${updated.translation_warning}`);
      }
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const deleteSession = async () => {
    if (!window.confirm('Permanently delete this training session? This cannot be undone.')) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteTrainingSession(session.session_id);
      onDeleted();
    } catch (e) {
      setError(e.message);
      setDeleting(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0, fontSize: 14 }}>Edit Session Details</h3>
      {error && <p className="error-banner">{error}</p>}
      <div className="form-grid-2">
        <div className="field">
          <label>Client</label>
          <select value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} required>
            {clients.map((c) => <option key={c.client_id} value={c.client_name}>{c.client_name}</option>)}
          </select>
        </div>
        {isToolbox ? (
          <div className="field">
            <label>Toolbox Talk Topic</label>
            <input value={form.toolbox_topic} onChange={(e) => setForm({ ...form, toolbox_topic: e.target.value })} required />
          </div>
        ) : (
        <div className="field">
          <label>Training Type</label>
          <TrainingSearchSelect
            trainings={trainings}
            value={form.master_training_id}
            onChange={(trainingId) => {
              const t = trainings.find((x) => x.training_id === trainingId);
              setForm({
                ...form,
                master_training_id: trainingId,
                training_type_label: t ? `${t.training_id} - ${t.training_name}` : form.training_type_label,
              });
            }}
          />
        </div>
        )}
        <div className="field">
          <label>Trainer First Name</label>
          <input value={form.trainer_first_name} onChange={(e) => setForm({ ...form, trainer_first_name: e.target.value })} required />
        </div>
        <div className="field">
          <label>Trainer Last Name</label>
          <input value={form.trainer_last_name} onChange={(e) => setForm({ ...form, trainer_last_name: e.target.value })} required />
        </div>
        <div className="field">
          <label>Trainer Employee ID</label>
          <input value={form.trainer_phone} onChange={(e) => setForm({ ...form, trainer_phone: e.target.value })} required />
        </div>
        <div className="field">
          <label>Other trainers</label>
          <CoTrainersPicker trainers={trainerOptions} value={coTrainerIds} onChange={setCoTrainerIds} leadId={session.trainer_employee_id} onTrainerCreated={(t) => setTrainerOptions((prev) => [...prev, t])} />
        </div>
        <div className="field">
          <label>Date</label>
          {/* A multi-day session's date is its Day 1 - change Day 1 below to move it. */}
          {daysSetDate ? (
            <>
              <input type="date" value={dayDates[0]} disabled />
              <span style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Same as Day 1 - change Day 1 below to move it.</span>
            </>
          ) : (
            <input type="date" value={form.session_date} onChange={(e) => setForm({ ...form, session_date: e.target.value })} required />
          )}
        </div>
        {(!form.total_days || isMultiTraining) && (
          <div className="field">
            <label>Start Time</label>
            <input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
          </div>
        )}
        <div className="field">
          <label>Location / Address</label>
          <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="123 Main St, Suite 4" required />
        </div>
        {/* WeTransfer back "for now" (Keeley, 2026-11-13). A multi-day course has a link per day
            (below); this one-link box stays for one that already has it. */}
        {!isToolbox && (!form.total_days || isMultiTraining || session.wetransfer_link) && (
          <div className="field">
            <label>{form.total_days && !isMultiTraining ? 'WeTransfer Link (all days)' : 'WeTransfer Link (optional)'}</label>
            <input value={form.wetransfer_link} onChange={(e) => setForm({ ...form, wetransfer_link: e.target.value })} placeholder="https://we.tl/..." />
          </div>
        )}
        <div className="field">
          <label>{showTrainingDurations ? `Duration – ${shortTraining(session.training_type_label)}` : 'Duration'}</label>
          <input value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} placeholder="e.g. 4 hours, Half day" required />
        </div>
        {showTrainingDurations && (session.additional_trainings || []).map((t) => (
          <div className="field" key={t.id}>
            <label>Duration – {shortTraining(t.training_type_label)}</label>
            <input
              value={extraDurations[t.id] || ''}
              onChange={(e) => setExtraDurations((prev) => ({ ...prev, [t.id]: e.target.value }))}
              placeholder="e.g. 2 hours"
              required
            />
          </div>
        ))}
        {showTrainingDurations && (
          <div className="field">
            <label>Total Duration</label>
            <div style={{ fontSize: 14, paddingTop: 8 }}>{editTotal || '—'}</div>
          </div>
        )}
        {hasExtras && !isToolbox && (
          <div className="field">
            <label>Check-In</label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400 }}>
              <input
                type="checkbox"
                checked={separateCheckins}
                disabled={!canSwitchCheckins}
                onChange={(e) => setSeparateCheckins(e.target.checked)}
              />
              Check in separately for each training
            </label>
            <p className="page-subtitle" style={{ margin: '4px 0 0' }}>
              {canSwitchCheckins
                ? 'Off: one sign-in covers every training.'
                : "Can't be changed once someone has signed in."}
            </p>
          </div>
        )}
        <div className="field">
          <label>Sign-In Language</label>
          <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} required>
            <option value="english">English</option>
            <option value="spanish">Spanish</option>
            <option value="both">Both (English/Spanish)</option>
          </select>
        </div>
        {!isToolbox && !isMultiTraining && (
        <div className="field">
          <label>Total Days (multi-day training)</label>
          <input
            type="number"
            min={2}
            value={form.total_days}
            onChange={(e) => {
              const count = Math.max(0, parseInt(e.target.value, 10) || 0);
              setForm({ ...form, total_days: e.target.value });
              setDayDates((prev) => (
                count <= prev.length
                  ? prev.slice(0, count)
                  : [...prev, ...sequentialDates(form.session_date, count).slice(prev.length, count)]
              ));
              setDayOutlines((prev) => (
                count <= prev.length
                  ? prev.slice(0, count)
                  : [...prev, ...Array.from({ length: count - prev.length }, () => form.outline)]
              ));
              setDayTrainers((prev) => (
                count <= prev.length ? prev.slice(0, count) : [...prev, ...Array.from({ length: count - prev.length }, () => '')]
              ));
              setDayLinks((prev) => resizeDays(prev, count));
              setDayStartTimes((prev) => resizeDays(prev, count, () => prev[0] || ''));
              setDayDurations((prev) => resizeDays(prev, count));
            }}
            placeholder="Leave blank for single-day"
          />
        </div>
        )}
      </div>
      {!isMultiTraining && form.total_days && dayDates.length > 0 && (
        <div className="field">
          <label>Each Day: Date, Start Time, Duration{hasDayLinks ? ', Trainer & WeTransfer Link' : ' & Trainer'}</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {dayDates.map((d, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--color-text-muted)', width: 40 }}>Day {i + 1}</span>
                <input
                  type="date"
                  value={d}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDayDates((prev) => prev.map((x, xi) => (xi === i ? next : x)));
                    if (i === 0 && next) setForm((f) => ({ ...f, session_date: next }));
                  }}
                  style={{ maxWidth: 150 }}
                  required
                />
                <input
                  type="time"
                  value={dayStartTimes[i] || ''}
                  onChange={(e) => setDayStartTimes((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))}
                  aria-label={`Day ${i + 1} start time`}
                  style={{ maxWidth: 130 }}
                />
                <input
                  type="text"
                  value={dayDurations[i] || ''}
                  onChange={(e) => setDayDurations((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))}
                  placeholder="Duration, e.g. 5 hours"
                  aria-label={`Day ${i + 1} duration`}
                  style={{ maxWidth: 170 }}
                />
                <select
                  value={dayTrainers[i] || ''}
                  onChange={(e) => {
                    if (e.target.value === '__new__') { setAddingDayTrainer(i); return; }
                    setDayTrainers((prev) => {
                      const next = [...prev];
                      next[i] = e.target.value;
                      return next;
                    });
                  }}
                  aria-label={`Day ${i + 1} trainer`}
                  style={{ maxWidth: 240 }}
                >
                  <option value="">Main trainer ({`${form.trainer_first_name} ${form.trainer_last_name}`.trim() || 'not set'})</option>
                  {trainerOptions.map((t) => <option key={t.employee_id} value={t.employee_id}>{t.full_name}</option>)}
                  <option value="__new__">+ Add New Trainer</option>
                </select>
                {hasDayLinks && (
                  <input
                    type="text"
                    value={dayLinks[i] || ''}
                    onChange={(e) => setDayLinks((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))}
                    placeholder={`Day ${i + 1} WeTransfer link`}
                    aria-label={`Day ${i + 1} WeTransfer link`}
                    style={{ maxWidth: 260 }}
                  />
                )}
                {addingDayTrainer === i && (
                  <div style={{ flexBasis: '100%' }}>
                    <NewTrainerForm
                      trainers={trainerOptions}
                      onCreated={(t) => {
                        setTrainerOptions((prev) => [...prev, t]);
                        setDayTrainers((prev) => {
                          const next = [...prev];
                          next[i] = t.employee_id;
                          return next;
                        });
                        setAddingDayTrainer(null);
                      }}
                      onCancel={() => setAddingDayTrainer(null)}
                    />
                  </div>
                )}
                {session.days?.[i]?.signed_at && (
                  <span style={{ fontSize: 12, color: 'var(--status-current-text)' }}>Signed off by {session.days[i].signed_trainer_name}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {!isMultiTraining && form.total_days && dayOutlines.length > 0 && (
        <div className="field">
          <label>Outline per Day</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {dayOutlines.map((o, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--color-text-muted)', width: 44, marginTop: 8 }}>Day {i + 1}</span>
                <textarea
                  rows={2}
                  value={o}
                  onChange={(e) => setDayOutlines((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))}
                  style={{ flexGrow: 1 }}
                  required
                />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="field">
        <label>Outline / Topics Covered</label>
        <textarea rows={3} value={form.outline} onChange={(e) => setForm({ ...form, outline: e.target.value })} required />
      </div>
      <button className="btn btn-accent" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save Changes'}</button>{' '}
      <button className="btn btn-secondary" type="button" onClick={onCancel}>Cancel</button>
      <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 10 }}>
        Already-generated roster/certificate PDFs won't be regenerated, and already-processed attendee records
        won't retroactively update — use each attendee's Retry button for that.
      </p>
      <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--color-border)' }}>
        <strong style={{ fontSize: 13 }}>Delete this session</strong>
        <p className="page-subtitle" style={{ margin: '4px 0 8px' }}>
          Made this session by accident? This permanently deletes it and its roster/certificates. This cannot be undone.
        </p>
        <button className="btn btn-danger" type="button" disabled={deleting} onClick={deleteSession}>
          {deleting ? 'Deleting…' : 'Delete Session'}
        </button>
      </div>
    </div>
  );
}

// Manually add a missed attendee to the roster (Keeley's request, 2026-09-22) - works whether
// the session is open or already closed; a closed session's roster used to be permanently
// locked to new entries, only removal was ever allowed. Signature is optional since there's
// often no live signature to capture after the fact.
function AddAttendeeForm({ sessionId, isClosed, onAdded, onCancel }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const sigRef = useRef(null);

  const save = async (e) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) return setError('First and last name are required.');
    setSaving(true);
    setError('');
    try {
      await api.addSessionAttendee(sessionId, {
        trainee_first_name: firstName.trim(),
        trainee_last_name: lastName.trim(),
        trainee_phone: phone.trim() || null,
        trainee_job_title: jobTitle.trim() || null,
        trainee_email: email.trim() || null,
        signature: sigRef.current?.isEmpty() ? null : sigRef.current?.toDataURL(),
      });
      onAdded();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0, fontSize: 14 }}>Add Attendee</h3>
      {isClosed && (
        <p className="page-subtitle" style={{ marginTop: -6 }}>
          This session is already closed - adding someone here generates their certificate/training record and
          updates the roster right away, same as everyone else got at close-out.
        </p>
      )}
      {error && <p className="error-banner">{error}</p>}
      <form onSubmit={save}>
        <div className="form-grid-2">
          <div className="field">
            <label>First Name</label>
            <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
          </div>
          <div className="field">
            <label>Last Name</label>
            <input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
          </div>
          <div className="field">
            <label>Phone (optional)</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 123-4567" />
          </div>
          <div className="field">
            <label>Job Title (optional)</label>
            <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
          </div>
          <div className="field">
            <label>Email (optional)</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" />
          </div>
        </div>
        <div className="field">
          <label>Signature (optional)</label>
          <SignaturePad ref={sigRef} />
        </div>
        <button className="btn btn-accent" type="submit" disabled={saving}>{saving ? 'Adding…' : 'Add Attendee'}</button>{' '}
        <button className="btn btn-secondary" type="button" onClick={onCancel}>Cancel</button>
      </form>
    </div>
  );
}

export default function SessionDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isAdmin = useIsAdmin();
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [retryingId, setRetryingId] = useState(null);
  const [savingEditId, setSavingEditId] = useState(null);
  const [removingId, setRemovingId] = useState(null);
  const [markingDay, setMarkingDay] = useState('');
  const [editingSession, setEditingSession] = useState(false);
  const [clients, setClients] = useState([]);
  const [trainings, setTrainings] = useState([]);
  const [copiedLink, setCopiedLink] = useState('');
  const [savingFulfillment, setSavingFulfillment] = useState('');
  const [showAddAttendee, setShowAddAttendee] = useState(false);
  const [settingUpSignup, setSettingUpSignup] = useState(false);

  const load = () => {
    api.getTrainingSession(id).then(setSession).catch((err) => setError(err.message));
  };

  // Records "copied link" as an activity (Keeley's request, 2026-09-17) - previously this was
  // just plain text for someone to manually select/copy, with no record it ever happened.
  const copyLink = async (url, linkType) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(linkType);
      setTimeout(() => setCopiedLink(''), 2000);
      api.logSessionLinkCopied(id, linkType).catch(() => {});
    } catch {
      /* clipboard access denied/unavailable - the URL is still shown as text below to select manually */
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 8000); // live-ish roster while a session is open
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!isAdmin) return;
    api.listClients().then(setClients).catch(() => {});
    api.listMasterTrainings(true).then(setTrainings).catch(() => {});
  }, [isAdmin]);

  const saveEdit = async (attendeeId) => {
    setSavingEditId(attendeeId);
    try {
      await api.updateSessionAttendee(id, attendeeId, { trainee_name: editName, trainee_phone: editPhone, trainee_email: editEmail });
      setEditingId(null);
      load();
    } finally {
      setSavingEditId(null);
    }
  };

  const removeAttendee = async (attendee) => {
    const message = session.status === 'closed'
      ? `Remove ${attendee.trainee_name} from this closed session?

Their certificate and the training record it added to their employee file will be deleted, and the rosters will be rebuilt without them.`
      : 'Remove this sign-in entry?';
    if (!window.confirm(message)) return;
    setRemovingId(attendee.attendee_id);
    try {
      await api.deleteSessionAttendee(id, attendee.attendee_id);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRemovingId(null);
    }
  };

  // Mark a multi-day attendee present for a day they forgot to sign in for (Keeley's request,
  // 2026-10-01), or undo an office mark. On a closed session, completing their days issues the
  // certificate and training record.
  const partName = (day) => {
    const parts = trainingParts(session);
    return parts ? shortTraining(parts[day - 1]?.label) : `Day ${day}`;
  };
  const markDay = async (attendee, day) => {
    const closedNote = session.status !== 'closed' ? ''
      : session.multi_training_day
        ? '\n\nThe session is closed - their certificate and training record for this training are created now.'
        : '\n\nThe session is closed - if this completes their days, their certificate and training record are created now.';
    if (!window.confirm(`Mark ${attendee.trainee_name} present for ${partName(day)}? This shows as marked by the office (no signature).${closedNote}`)) return;
    setMarkingDay(`${attendee.attendee_id}:${day}`);
    try {
      await api.markAttendanceDay(id, attendee.attendee_id, day);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingDay('');
    }
  };
  const unmarkDay = async (attendee, day) => {
    if (!window.confirm(`Undo the office mark for ${attendee.trainee_name} on ${partName(day)}?`)) return;
    setMarkingDay(`${attendee.attendee_id}:${day}`);
    try {
      await api.unmarkAttendanceDay(id, attendee.attendee_id, day);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingDay('');
    }
  };

  // The trainer's "Edit close-out details" page, same as the link in their close-out email - for
  // sessions closed before that link existed, when the trainer can't find the email, or to see
  // what the trainer sees. Built on this page's own site so it also works on localhost.
  const trainerEditUrl = async () => `${window.location.origin}${(await api.getSessionEditLink(id)).path}`;

  const copyTrainerEditLink = async () => {
    try {
      await navigator.clipboard.writeText(await trainerEditUrl());
      setCopiedLink('trainer-edit');
      setTimeout(() => setCopiedLink(''), 2000);
    } catch (err) {
      setError(err.message);
    }
  };

  // Office close-out (2026-12-09): closes a class its trainer never signed off - no signature is
  // made up; the roster says the office closed it. Same certificates/records/email as normal.
  const [officeClosing, setOfficeClosing] = useState(false);
  const officeClose = async () => {
    const count = (session.attendees || []).length;
    const ok = window.confirm(
      `Close this class from the office, without a trainer signature?\n\n` +
      `This does everything the trainer's close-out does: certificates and training records for the ${count} attendee(s) ` +
      `(dated by the class, not today), the rosters, and the completed-forms email to the trainer and the office.\n\n` +
      `The roster will say it was closed by the office, with no trainer signature. This can't be undone here.`
    );
    if (!ok) return;
    setOfficeClosing(true);
    try {
      await api.officeCloseSession(id);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setOfficeClosing(false);
    }
  };

  const [rebuilding, setRebuilding] = useState(false);
  const [showDocsUpload, setShowDocsUpload] = useState(false);
  const rebuildRosters = async () => {
    if (!window.confirm('Rebuild the roster PDF(s) from what is on file now? Nothing is emailed.')) return;
    setRebuilding(true);
    try {
      await api.rebuildSessionRosters(id);
      window.alert('Roster rebuilt. Download it again to see the update.');
    } catch (err) {
      setError(err.message);
    } finally {
      setRebuilding(false);
    }
  };

  // The class summary to every trainer on the session (2026-10-12) - sent on create; this re-sends
  // it after a change (date, location, files).
  const [sendingSummary, setSendingSummary] = useState(false);
  // Email Certificates to Employees / to Company (2026-10-14) - 'employees' | 'company' | null.
  // The "send to client" alert email's quick link (?send=company) opens the company pop-up straight away.
  const [emailingCerts, setEmailingCerts] = useState(() => (new URLSearchParams(window.location.search).get('send') === 'company' ? 'company' : null));
  const emailTrainerSummary = async () => {
    const lastSent = session.trainer_summary_sent_at ? `\n\nIt was already emailed ${formatEasternDateTime(session.trainer_summary_sent_at)} - this sends it again.` : '';
    if (!window.confirm(`Email the class summary (details, instructions, outline, QR codes, PowerPoint downloads) to every trainer on this session?\n\nOn a multi-day course each day's trainer only gets their own day.${lastSent}`)) return;
    setSendingSummary(true);
    try {
      const result = await api.sendTrainerSummary(id);
      const problem = trainerSummaryProblem(result);
      window.alert(`Class summary emailed to ${result.sent_to.join(', ')}.${problem ? `\n\n${problem}` : ''}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingSummary(false);
    }
  };

  const openTrainerEditPage = async () => {
    // Opened before the request so the browser doesn't treat it as an unrequested pop-up.
    const tab = window.open('', '_blank');
    try {
      tab.location = await trainerEditUrl();
    } catch (err) {
      tab?.close();
      setError(err.message);
    }
  };

  const toggleFulfillment = async (field, value) => {
    setSavingFulfillment(field);
    try {
      const updated = await api.updateSessionFulfillment(id, { [field]: value });
      setSession((prev) => (prev ? { ...prev, ...updated } : prev));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingFulfillment('');
    }
  };

  const [advancingDay, setAdvancingDay] = useState(false);
  const advanceDay = async () => {
    // Warn when the next day isn't scheduled yet (Keeley's request, 2026-09-28): a Day 1 session
    // advanced that morning recorded all of Day 1's sign-ins as Day 2.
    const nextDay = session.current_day + 1;
    const nextDate = session.day_dates?.[session.current_day];
    const today = easternToday();
    if (session.multi_training_day) {
      if (!window.confirm(`Open ${partName(nextDay)} for check-in now?\n\nOnly do this when ${partName(session.current_day)} is over. Anyone who checks in after this is checked in for ${partName(nextDay)}.`)) return;
    } else if (nextDate && nextDate > today) {
      const ok = window.confirm(
        `Day ${nextDay} is scheduled for ${formatShortDate(nextDate)}, but today is ${formatShortDate(today)}.\n\n` +
        `Open Day ${nextDay} now anyway? Everyone who signs in after this is recorded for Day ${nextDay}.`
      );
      if (!ok) return;
    }
    setAdvancingDay(true);
    try {
      await api.advanceSessionDay(id);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setAdvancingDay(false);
    }
  };

  // Undo an early/mistaken advance - sign-ins recorded for the current day move back with it.
  const previousDay = async () => {
    const fromDay = session.current_day;
    const count = session.attendees.filter((a) => (a.days_attended || []).includes(fromDay)).length;
    const ok = window.confirm(
      `Go back to ${partName(fromDay - 1)}?\n\n` +
      (count
        ? `${count} check-in${count === 1 ? '' : 's'} recorded for ${partName(fromDay)} will move back to ${partName(fromDay - 1)}.`
        : `No one has checked in for ${partName(fromDay)} yet.`)
    );
    if (!ok) return;
    setAdvancingDay(true);
    try {
      await api.previousSessionDay(id);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setAdvancingDay(false);
    }
  };

  const retryProcessing = async (attendeeId) => {
    setRetryingId(attendeeId);
    try {
      await api.retryAttendeeProcessing(id, attendeeId);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRetryingId(null);
    }
  };

  if (error) return <p className="error-banner">{error}</p>;
  if (!session) return <p>Loading…</p>;

  return (
    <div>
      <BackButton fallback="/sessions" fallbackLabel="All sessions" style={{ fontSize: 13, color: 'var(--color-text-muted)' }} />
      <h1 className="page-title" style={{ marginTop: 8 }}>
        {session.multi_training_day ? 'Multi Training Day' : (
          <>
            {session.training_type_label}
            {session.additional_trainings?.map((t) => (
              <span key={t.id}> + {t.training_type_label}</span>
            ))}
          </>
        )}
      </h1>
      {/* Labeled details (Keeley's report, 2026-09-22: "I can't see the client" - it was the
          first, unlabeled item in one long grey line). */}
      <div className="session-facts">
        <div className="session-fact">
          <div className="session-fact-label">Client</div>
          <div className="session-fact-value session-fact-client">
            <Link to={`/clients/${session.client_id}`}>{session.client_name}</Link>
          </div>
        </div>
        <div className="session-fact">
          <div className="session-fact-label">Date</div>
          <div className="session-fact-value">{formatLongDate(session.session_date)}</div>
        </div>
        {session.start_time && (
          <div className="session-fact">
            <div className="session-fact-label">Start Time</div>
            <div className="session-fact-value">{clockTime(session.start_time)}{session.total_days && !session.multi_training_day ? ' (Day 1)' : ''}</div>
          </div>
        )}
        {session.multi_training_day ? (
          <div className="session-fact">
            <div className="session-fact-label">Trainings</div>
            <div className="session-fact-value">
              {trainingParts(session).map((t) => (
                <div key={t.number} style={{ fontSize: 13 }}>
                  {t.number}. {t.label}{t.duration && <span style={{ color: 'var(--color-text-muted)' }}> · {t.duration}</span>}
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="session-fact">
          <div className="session-fact-label">{session.co_trainers?.length ? 'Trainers' : 'Trainer'}</div>
          <div className="session-fact-value">
            <TrainerLink name={session.trainer_signed_name || session.trainer_name} employeeId={session.trainer_employee_id} />
            {(session.co_trainers || []).map((t) => (
              <span key={t.trainer_employee_id || t.trainer_name}>, <TrainerLink name={t.trainer_name} employeeId={t.trainer_employee_id} /></span>
            ))}
            {session.trainer_email && <div className="session-fact-sub">{session.trainer_email}</div>}
          </div>
        </div>
        {session.location && (
          <div className="session-fact">
            <div className="session-fact-label">Location</div>
            <div className="session-fact-value">{session.location}</div>
          </div>
        )}
        {session.wetransfer_link && (
          <div className="session-fact">
            <div className="session-fact-label">WeTransfer</div>
            <div className="session-fact-value"><a href={session.wetransfer_link} target="_blank" rel="noopener noreferrer">Open files ↗</a></div>
          </div>
        )}
        {session.duration && (
          <div className="session-fact">
            <div className="session-fact-label">{session.additional_trainings?.length ? 'Total Duration' : 'Duration'}</div>
            <div className="session-fact-value">{session.duration}</div>
          </div>
        )}
      </div>
      <p className="page-subtitle">
        <span className={`badge badge-${session.status}`}>{session.status === 'open' ? 'Open' : 'Closed'}</span>
        {session.status === 'closed' && session.office_closed_by && (
          <>{' '}· Closed by the office ({session.office_closed_by}), no trainer signature</>
        )}
        {session.total_days && (
          <>
            {' '}·{' '}
            <span className="badge badge-noexpiration">
              {session.multi_training_day
                ? `Training ${session.current_day} of ${session.total_days}: ${partName(session.current_day)}`
                : `Day ${session.current_day} of ${session.total_days}`}
              {session.day_dates?.[session.current_day - 1] ? ` (${formatShortDate(session.day_dates[session.current_day - 1])})` : ''}
            </span>
          </>
        )}
        {session.language && session.language !== 'english' && (
          <>{' '}· <span className="badge badge-noexpiration">{session.language === 'both' ? 'English/Spanish' : 'Spanish'}</span></>
        )}
        {isAdmin && !editingSession && (
          <>{' '}· <button type="button" className="link-button" onClick={() => setEditingSession(true)}>Edit session details</button></>
        )}
        {isAdmin && session.status === 'open' && session.session_kind !== 'toolbox_talk' && (
          <>{' '}· <button type="button" className="link-button" disabled={officeClosing} onClick={officeClose}>{officeClosing ? 'Closing…' : 'Close from the office (no signature)'}</button></>
        )}
        {/* Just a link until the class has a public sign-up - the full section shows after that. */}
        {isAdmin && session.session_kind !== 'toolbox_talk' && !session.public_signup_token && !settingUpSignup && (
          <>{' '}· <button type="button" className="link-button" onClick={() => setSettingUpSignup(true)}>Set up public sign-up</button></>
        )}
      </p>

      {/* Close-out steps (Keeley, 2026-11-03) - each shows when and by whom it was done. Saved to
          Server was dropped; emailing certificates ticks these on its own. */}
      {isAdmin && (
        <div className="closeout-steps">
          <div className="closeout-steps-title">Close-out</div>
          {[
            {
              field: 'sent_to_client',
              label: 'Sent to client',
              extra: session.certificates_emailed_to_client_at && `Certificates emailed to ${session.certificates_emailed_to_client}`,
            },
            { field: 'sent_to_trainees', label: 'Sent to trainees' },
          ].map((step, i) => {
            const done = !!session[step.field];
            const at = session[`${step.field}_at`];
            const by = session[`${step.field}_by`];
            return (
              <label key={step.field} className={`closeout-step${done ? ' done' : ''}`}>
                <input
                  type="checkbox"
                  checked={done}
                  disabled={savingFulfillment === step.field}
                  onChange={(e) => toggleFulfillment(step.field, e.target.checked)}
                />
                <span className="closeout-step-mark" aria-hidden="true">{done ? '✓' : i + 1}</span>
                <span className="closeout-step-text">
                  <span className="closeout-step-label">{step.label}</span>
                  <span className="closeout-step-sub">
                    {done ? [at && formatEasternDateTime(at), by && `by ${by}`].filter(Boolean).join(' ') || 'Done' : 'Not yet'}
                  </span>
                  {done && step.extra && <span className="closeout-step-sub">{step.extra}</span>}
                </span>
              </label>
            );
          })}
          {/* Third step on classes whose training issues AHA eCards (Keeley, 2026-12-17). */}
          {!!session.issues_ecards && (
            <EcardsStep session={session} number={3} onSaved={(updated) => setSession((prev) => (prev ? { ...prev, ...updated } : prev))} />
          )}
        </div>
      )}

      {/* What the class needs - AV hookup, roster email, other (Keeley's list, 2026-11-16). */}
      {isAdmin && <ClassNeeds session={session} onSaved={(updated) => setSession((prev) => (prev ? { ...prev, ...updated } : prev))} />}

      {/* The class's PowerPoints (2026-11-06) - what its trainers download. */}
      <ClassPowerpoints session={session} />

      {/* Multi-day training (Keeley's request, 2026-09-21/22) - the day advance is manual
          (never calendar-driven), so it survives a course slipping a day for weather/a holiday
          without misjudging attendance. New sign-ins and "find your name" check-ins always
          attach to whichever day is current at the moment they happen. */}
      {session.total_days && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 14 }}>{session.multi_training_day ? 'Check-In by Training' : 'Attendance by Day'}</h3>
              <p className="page-subtitle" style={{ margin: '2px 0 0' }}>
                {session.multi_training_day
                  ? `One QR code for all ${session.total_days} trainings - attendees check in again at the start of each one, and get a certificate for each training they check in for.`
                  : `One QR code covers all ${session.total_days} days. Certificates only generate for attendees present every day.`}
              </p>
            </div>
            {isAdmin && session.status === 'open' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {session.current_day > 1 && (
                  <button className="btn btn-secondary btn-sm" disabled={advancingDay} onClick={previousDay}>
                    ← Back to {partName(session.current_day - 1)}
                  </button>
                )}
                <button
                  className="btn btn-accent btn-sm"
                  disabled={advancingDay || session.current_day >= session.total_days}
                  onClick={advanceDay}
                >
                  {advancingDay
                    ? 'Updating…'
                    : session.current_day >= session.total_days
                      ? (session.multi_training_day ? 'On the last training' : `On Final Day (${session.total_days})`)
                      : `Open ${partName(session.current_day + 1)} →`}
                </button>
              </div>
            )}
          </div>
          {/* Each day's trainer and sign-off (Keeley's request, 2026-09-29). */}
          {session.days?.length > 0 && (
            <table style={{ marginTop: 12 }}>
              <thead>
                <tr><th>Day</th><th>Trainer</th><th>Sign-Off</th><th>Outline</th>{session.day_wetransfer_links?.some(Boolean) && <th>WeTransfer</th>}</tr>
              </thead>
              <tbody>
                {session.days.map((d) => {
                  const substitute = d.signed_trainer_name && d.assigned_trainer_name
                    && d.signed_trainer_name.toLowerCase() !== d.assigned_trainer_name.toLowerCase();
                  return (
                    <tr key={d.day_number}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <strong>Day {d.day_number}</strong>
                        {d.date && <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{formatShortDate(d.date)}</div>}
                        {(session.day_start_times?.[d.day_number - 1] || (d.day_number === 1 && session.start_time)) && (
                          <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>Starts {clockTime(session.day_start_times?.[d.day_number - 1] || session.start_time)}</div>
                        )}
                        {session.day_durations?.[d.day_number - 1] && (
                          <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{session.day_durations[d.day_number - 1]}</div>
                        )}
                      </td>
                      <td>
                        {d.signed_trainer_name
                          ? <TrainerLink name={d.signed_trainer_name} employeeId={d.signed_trainer_employee_id} />
                          : <TrainerLink name={d.assigned_trainer_name} employeeId={d.assigned_trainer_employee_id} />}
                        {substitute && (
                          <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>Filled in for <TrainerLink name={d.assigned_trainer_name} employeeId={d.assigned_trainer_employee_id} /></div>
                        )}
                      </td>
                      <td>
                        {d.signed_at ? (
                          <span className="badge badge-current">Signed {formatEasternDateTime(d.signed_at)}</span>
                        ) : d.day_number === session.current_day && session.status === 'open' ? (
                          <span className="badge badge-expiringsoon">In progress</span>
                        ) : d.day_number < session.current_day ? (
                          <span className="badge badge-expired">Not signed off</span>
                        ) : (
                          <span style={{ color: 'var(--color-text-muted)' }}>—</span>
                        )}
                      </td>
                      <td style={{ fontSize: 13, color: 'var(--color-text-muted)', whiteSpace: 'pre-line' }}>{session.day_outlines?.[d.day_number - 1] || '—'}</td>
                      {session.day_wetransfer_links?.some(Boolean) && (
                        <td style={{ fontSize: 13 }}>
                          {session.day_wetransfer_links?.[d.day_number - 1]
                            ? <a href={session.day_wetransfer_links[d.day_number - 1]} target="_blank" rel="noopener noreferrer">Open files ↗</a>
                            : <span style={{ color: 'var(--color-text-muted)' }}>—</span>}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <table style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>Employee</th>
                {Array.from({ length: session.total_days }, (_, i) => i + 1).map((d) => (
                  <th key={d} style={{ textAlign: 'center' }}>
                    {partName(d)}
                    {session.multi_training_day && trainingParts(session)[d - 1]?.duration && (
                      <div style={{ fontWeight: 400, fontSize: 11, color: 'var(--color-text-muted)' }}>{trainingParts(session)[d - 1].duration}</div>
                    )}
                    {session.day_dates?.[d - 1] && (
                      <div style={{ fontWeight: 400, fontSize: 11, color: 'var(--color-text-muted)' }}>
                        {formatShortDate(session.day_dates[d - 1])}
                      </div>
                    )}
                  </th>
                ))}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {session.attendees.map((a) => {
                const daysAttended = a.days_attended || [];
                const isComplete = daysAttended.length >= session.total_days;
                return (
                  <tr key={a.attendee_id}>
                    <td>{a.trainee_name}</td>
                    {Array.from({ length: session.total_days }, (_, i) => i + 1).map((d) => {
                      const byOffice = (a.days_marked_by_office || []).includes(d);
                      // Only days that have started: up to the current day while open, any day once closed.
                      const dayStarted = session.status === 'closed' || d <= session.current_day;
                      const busy = markingDay === `${a.attendee_id}:${d}`;
                      return (
                        <td key={d} style={{ textAlign: 'center' }}>
                          {daysAttended.includes(d) ? (
                            <>
                              <span style={{ color: 'var(--status-current-text)', fontWeight: 700 }}>✓</span>
                              {byOffice && (
                                <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                                  Marked by office
                                  {isAdmin && session.status === 'open' && (
                                    <>
                                      {' · '}
                                      <button type="button" className="link-button" style={{ fontSize: 11 }} disabled={busy} onClick={() => unmarkDay(a, d)}>Undo</button>
                                    </>
                                  )}
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              <span style={{ color: 'var(--color-text-muted)' }}>—</span>
                              {isAdmin && dayStarted && (
                                <div>
                                  <button type="button" className="link-button" style={{ fontSize: 11 }} disabled={busy} onClick={() => markDay(a, d)}>
                                    {busy ? 'Saving…' : 'Mark present'}
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </td>
                      );
                    })}
                    <td>
                      {session.status === 'closed' && session.multi_training_day ? (
                        <MultiTrainingResult attendee={a} total={session.total_days} />
                      ) : session.status === 'closed' ? (
                        <RecordStatusBadge status={a.processing_status} />
                      ) : session.multi_training_day ? (
                        <span className="badge badge-noexpiration">
                          Checked in {daysAttended.length} of {session.total_days}
                        </span>
                      ) : (
                        <span className={`badge ${isComplete ? 'badge-current' : 'badge-expired'}`}>
                          {isComplete ? 'On Track' : `Missing ${session.total_days - daysAttended.length} Day(s)`}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {session.attendees.length === 0 && (
                <tr><td colSpan={session.total_days + 2} className="empty-state">No sign-ins yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <TrainerNotes session={session} />

      {editingSession && (
        <EditSessionForm
          session={session}
          clients={clients}
          trainings={trainings}
          onSaved={() => { setEditingSession(false); load(); }}
          onCancel={() => setEditingSession(false)}
          onDeleted={() => navigate('/sessions')}
        />
      )}

      {isAdmin && session.session_kind !== 'toolbox_talk' && (session.public_signup_token || settingUpSignup) && (
        <PublicSignupPanel
          sessionId={id}
          sessionLabel={session.training_type_label}
          onSetUp={() => { setSettingUpSignup(false); load(); }}
          onCancelSetUp={() => setSettingUpSignup(false)}
        />
      )}

      <div className="session-qr-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card" style={{ textAlign: 'center' }}>
            <h3 style={{ marginTop: 0, fontSize: 14 }}>Sign-In QR Code</h3>
            <img
              src={`/api/training-sessions/${id}/qrcode.png`}
              alt="Session QR code"
              style={{ width: '100%', borderRadius: 8 }}
            />
            <a
              href={`/api/training-sessions/${id}/qrcode.png`}
              download
              className="btn btn-secondary btn-sm"
              style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}
            >
              Download QR (PNG)
            </a>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 10, wordBreak: 'break-all' }}>
              {session.public_url}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => copyLink(session.public_url, 'sign-in')}
            >
              {copiedLink === 'sign-in' ? 'Copied!' : 'Copy Link'}
            </button>
            {isAdmin && session.status !== 'closed' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
                disabled={sendingSummary}
                onClick={emailTrainerSummary}
              >
                {sendingSummary ? 'Sending…' : 'Email Class Summary'}
              </button>
            )}
            {isAdmin && session.status !== 'closed' && (
              session.trainer_summary_sent_at ? (
                <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '6px 0 0' }}>
                  Last emailed to the trainer(s) {formatEasternDateTime(session.trainer_summary_sent_at)}
                </p>
              ) : (
                // Nothing goes to the trainers until the office sends it (2026-10-15).
                <p style={{ fontSize: 12, color: 'var(--status-missing-text)', background: 'var(--status-missing-bg)', borderRadius: 6, padding: '6px 8px', margin: '6px 0 0', textAlign: 'left' }}>
                  Not sent to the trainers yet. Press Email Class Summary when the details are ready. The 5 AM day-of email starts after that.
                </p>
              )
            )}
            {isAdmin && session.status !== 'closed' && (
              <ScheduleSummary sessionId={id} />
            )}

            {session.status === 'closed' && (
              <div className="session-file-actions" style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <a href={`/api/training-sessions/${id}/roster.pdf`} className="btn btn-sm" style={{ justifyContent: 'center' }}>
                  Download Roster (PDF)
                </a>
                {session.master_training_id === 'TRN-020' && (
                  <a
                    href={`/api/training-sessions/${id}/aha-roster.pdf`}
                    className="btn btn-accent btn-sm"
                    style={{ justifyContent: 'center' }}
                  >
                    Download AHA Course Roster (PDF)
                  </a>
                )}
                {session.ft_records_pdf_path && (
                  <a
                    href={`/api/training-sessions/${id}/fit-test-records.pdf`}
                    className="btn btn-accent btn-sm"
                    style={{ justifyContent: 'center' }}
                  >
                    Download Fit Test Records (PDF)
                  </a>
                )}
                <a
                  href={`/api/training-sessions/${id}/roster.csv`}
                  className="btn btn-secondary btn-sm"
                  style={{ justifyContent: 'center' }}
                >
                  Export Roster (CSV)
                </a>
                {isAdmin && (
                  <>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ justifyContent: 'center' }} onClick={openTrainerEditPage}>
                      Open Trainer Edit Page
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ justifyContent: 'center' }} onClick={copyTrainerEditLink}>
                      {copiedLink === 'trainer-edit' ? 'Copied!' : 'Copy Trainer Edit Link'}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ justifyContent: 'center' }} disabled={rebuilding} onClick={rebuildRosters}>
                      {rebuilding ? 'Rebuilding…' : 'Rebuild Roster'}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" style={{ justifyContent: 'center' }} onClick={() => setShowDocsUpload(true)}>
                      Upload Attendee Documents
                    </button>
                    {showDocsUpload && <AttendeeDocumentsUpload session={session} onClose={() => setShowDocsUpload(false)} />}
                  </>
                )}
                {/* One ZIP per training (Keeley's request, 2026-09-17) - a session covering just
                    one training (the normal case) gets a single button; 2+ trainings taught
                    together get one button each, since certificates are never mixed types in
                    the same ZIP. Every certificate inside is already named "Training Title_
                    Client_Trainer_Date_Trainee Name.pdf" - nothing to rename by hand. */}
                {/* Emailing certificates by hand (Keeley's request, 2026-10-14) - each employee
                    their own, or the ZIP(s) to the company. Nothing goes out until Send. */}
                {isAdmin && session.session_kind !== 'toolbox_talk' && (
                  <>
                    <button type="button" className="btn btn-accent btn-sm" style={{ justifyContent: 'center' }} onClick={() => setEmailingCerts('employees')}>
                      Email Certificates to Employees
                    </button>
                    <button type="button" className="btn btn-accent btn-sm" style={{ justifyContent: 'center' }} onClick={() => setEmailingCerts('company')}>
                      Email Certificates to Company
                    </button>
                    {emailingCerts === 'employees' && (
                      <EmailEmployeesModal sessionId={id} onClose={() => setEmailingCerts(null)} onSent={load} />
                    )}
                    {emailingCerts === 'company' && (
                      <EmailCompanyModal session={session} onClose={() => setEmailingCerts(null)} onSent={load} />
                    )}
                  </>
                )}
                {session.session_kind !== 'toolbox_talk' && (
                <a
                  href={`/api/training-sessions/${id}/certificates.zip?training=primary`}
                  className="btn btn-secondary btn-sm"
                  style={{ justifyContent: 'center' }}
                >
                  Download {session.additional_trainings?.length ? `"${session.training_type_label}"` : 'All'} Certificates (ZIP)
                </a>
                )}
                {session.additional_trainings?.map((t) => (
                  <a
                    key={t.id}
                    href={`/api/training-sessions/${id}/certificates.zip?training=${t.id}`}
                    className="btn btn-secondary btn-sm"
                    style={{ justifyContent: 'center' }}
                  >
                    Download &quot;{t.training_type_label}&quot; Certificates (ZIP)
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Always available, not gated on the session being closed (Keeley's call,
              2026-08-25) - this is meant to be shown to trainees at the physical end of
              training, right before the trainer does the close-out/sign-off, not after. */}
          <div className="card" style={{ textAlign: 'center' }}>
            <h3 style={{ marginTop: 0, fontSize: 14 }}>Feedback QR Code</h3>
            <img
              src={`/api/training-sessions/${id}/feedback-qrcode.png`}
              alt="Feedback QR code"
              style={{ width: '100%', borderRadius: 8 }}
            />
            <a
              href={`/api/training-sessions/${id}/feedback-qrcode.png`}
              download
              className="btn btn-secondary btn-sm"
              style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}
            >
              Download QR (PNG)
            </a>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 10, wordBreak: 'break-all' }}>
              {session.feedback_url}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => copyLink(session.feedback_url, 'feedback')}
            >
              {copiedLink === 'feedback' ? 'Copied!' : 'Copy Link'}
            </button>
          </div>
        </div>

        <div className="card">
          {session.outline && (
            <div style={{ marginBottom: 16 }}>
              <strong style={{ fontSize: 13 }}>Outline</strong>
              <p style={{ margin: '4px 0 0', color: 'var(--color-text-muted)', whiteSpace: 'pre-line' }}>{session.outline}</p>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ marginTop: 0, fontSize: 14 }}>Roster ({session.attendees.length})</h3>
            {isAdmin && !showAddAttendee && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAddAttendee(true)}>
                + Add Attendee
              </button>
            )}
          </div>
          {isAdmin && showAddAttendee && (
            <AddAttendeeForm
              sessionId={id}
              isClosed={session.status === 'closed'}
              onAdded={() => { setShowAddAttendee(false); load(); }}
              onCancel={() => setShowAddAttendee(false)}
            />
          )}
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Email</th>
                <th>Signed At</th>
                {session.status === 'closed' && session.session_kind !== 'toolbox_talk' && <th>Certificate</th>}
                {session.status === 'closed' && <th>Employee File</th>}
                {session.status === 'open' && isAdmin && <th></th>}
                {session.status === 'closed' && isAdmin && <th></th>}
              </tr>
            </thead>
            <tbody>
              {session.attendees.map((a) => (
                <tr key={a.attendee_id}>
                  {editingId === a.attendee_id ? (
                    <>
                      <td>
                        <input value={editName} onChange={(e) => setEditName(e.target.value)} />
                      </td>
                      <td>
                        <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
                      </td>
                      <td>
                        <input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} type="email" />
                      </td>
                      <td colSpan={2}>
                        <button className="btn btn-sm" disabled={savingEditId === a.attendee_id} onClick={() => saveEdit(a.attendee_id)}>
                          {savingEditId === a.attendee_id ? 'Saving…' : 'Save'}
                        </button>{' '}
                        <button className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>
                        {a.employee_id ? <Link to={`/employees/${a.employee_id}`}>{a.trainee_name}</Link> : a.trainee_name}
                        {a.added_by_admin ? (
                          <span className="badge badge-noexpiration" style={{ marginLeft: 6, fontSize: 10 }}>Added manually</span>
                        ) : null}
                      </td>
                      <td>{a.trainee_phone || '—'}</td>
                      <td>{a.trainee_email || '—'}</td>
                      <td>{formatEasternDateTime(a.signed_at)}</td>
                      {session.status === 'closed' && session.session_kind !== 'toolbox_talk' && (
                        <td>
                          {/* One link per training when the session covers more than one
                              (Keeley's request, 2026-09-17) - each attendee gets a separate
                              certificate per training even though they only signed in once. */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            {a.certificate_path && (
                              <a href={`/api/training-sessions/${id}/attendees/${a.attendee_id}/certificate.pdf`}>
                                {session.additional_trainings?.length ? session.training_type_label : 'Download'}
                              </a>
                            )}
                            {a.additional_certificates?.map((c) => {
                              const training = session.additional_trainings?.find((t) => t.id === c.session_additional_training_id);
                              return c.certificate_path ? (
                                <a
                                  key={c.id}
                                  href={`/api/training-sessions/${id}/attendees/${a.attendee_id}/additional-certificates/${c.id}.pdf`}
                                >
                                  {training?.training_type_label || 'Download'}
                                </a>
                              ) : null;
                            })}
                            {!a.certificate_path && !a.additional_certificates?.some((c) => c.certificate_path) && '—'}
                            {a.certificate_emailed_at && (
                              <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }} title={`Emailed to ${a.certificate_emailed_to}`}>
                                Emailed {formatEasternDateTime(a.certificate_emailed_at)}
                              </span>
                            )}
                          </div>
                        </td>
                      )}
                      {session.status === 'closed' && (
                        <td>
                          {session.multi_training_day
                            ? <MultiTrainingResult attendee={a} total={session.total_days} />
                            : <RecordStatusBadge status={a.processing_status} />}
                        </td>
                      )}
                      {session.status === 'open' && isAdmin && (
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setEditingId(a.attendee_id);
                              setEditName(a.trainee_name);
                              setEditPhone(a.trainee_phone || '');
                              setEditEmail(a.trainee_email || '');
                            }}
                          >
                            Edit
                          </button>{' '}
                          <button className="btn btn-danger btn-sm" disabled={removingId === a.attendee_id} onClick={() => removeAttendee(a)}>
                            {removingId === a.attendee_id ? 'Removing…' : 'Remove'}
                          </button>
                        </td>
                      )}
                      {session.status === 'closed' && isAdmin && (
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {(a.processing_status === 'failed' || a.processing_status === 'no_catalog_match') && (
                            <>
                              <button
                                className="btn btn-secondary btn-sm"
                                disabled={retryingId === a.attendee_id}
                                onClick={() => retryProcessing(a.attendee_id)}
                              >
                                {retryingId === a.attendee_id ? 'Retrying…' : 'Retry'}
                              </button>{' '}
                            </>
                          )}
                          <button className="btn btn-danger btn-sm" disabled={removingId === a.attendee_id} onClick={() => removeAttendee(a)}>
                            {removingId === a.attendee_id ? 'Removing…' : 'Remove'}
                          </button>
                        </td>
                      )}
                    </>
                  )}
                </tr>
              ))}
              {session.attendees.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-state">
                    No sign-ins yet — display the QR code for trainees to scan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {session.status === 'closed' && session.master_training_id === FIT_TEST_TRAINING_ID && !session.multi_training_day && (
        <FitTestResultsCard session={session} isAdmin={isAdmin} onSaved={load} />
      )}

      {/* A collect-only feature with no way to ever see the results isn't useful, so this
          summarizes what's come in so far - only appears once at least one trainee has
          submitted, since there's nothing to show before that. */}
      {session.feedback && session.feedback.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14, flex: 1 }}>Feedback ({session.feedback.length} response{session.feedback.length === 1 ? '' : 's'})</h3>
            {/* This class's trainer reviews, a section per trainer (Keeley, 2026-12-11) - same
                download as Reports > Trainer Reviews for one class. */}
            <a className="btn btn-secondary" href={trainerReviewsHref('pdf', { sessionId: id })} download>Export reviews (PDF)</a>
            <a className="btn btn-secondary" href={trainerReviewsHref('csv', { sessionId: id })} download>CSV</a>
          </div>
          <div style={{ display: 'flex', gap: 32, marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Avg. Effectiveness</div>
              <div style={{ fontSize: 20, fontWeight: 600 }}>
                {(session.feedback.reduce((sum, f) => sum + f.effectiveness_rating, 0) / session.feedback.length).toFixed(1)} / 5
              </div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Avg. Trainer Rating</div>
              <div style={{ fontSize: 20, fontWeight: 600 }}>
                {(session.feedback.reduce((sum, f) => sum + f.trainer_rating, 0) / session.feedback.length).toFixed(1)} / 5
              </div>
            </div>
          </div>
          {/* Every individual response, not just the pooled comment list (Keeley's request,
              2026-09-16) - the averages above are useful for a quick read, but seeing each
              trainee's full answer set together (both yes/no questions and both star ratings,
              not just whichever ones happened to include a comment) is what actually shows
              whether one bad rating is an outlier or several people agree. Feedback has no
              trainee identity by design (session_feedback is anonymous - see migration
              023_session_feedback.sql), so responses are numbered in submission order rather
              than attributed to anyone. */}
          {/* Each trainer's own average when more than one taught (per-trainer ratings, 2026-10-01). */}
          {(() => {
            const byTrainer = new Map();
            for (const f of session.feedback) {
              for (const r of f.trainer_ratings || []) {
                const key = r.trainer_employee_id || r.trainer_name;
                const entry = byTrainer.get(key) || { name: r.trainer_name, total: 0, n: 0 };
                entry.total += r.rating; entry.n += 1;
                byTrainer.set(key, entry);
              }
            }
            if (byTrainer.size < 2) return null;
            return (
              <div style={{ marginBottom: 16 }}>
                <strong style={{ fontSize: 13 }}>Rating by Trainer</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 24px', marginTop: 6, fontSize: 13 }}>
                  {[...byTrainer.values()].map((t) => (
                    <span key={t.name}><strong>{t.name}:</strong> {(t.total / t.n).toFixed(1)} / 5 <span style={{ color: 'var(--color-text-muted)' }}>({t.n})</span></span>
                  ))}
                </div>
              </div>
            );
          })()}
          <strong style={{ fontSize: 13 }}>Individual Responses</strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            {session.feedback.map((f, i) => (
              <div key={f.feedback_id} className="card" style={{ background: 'var(--color-bg, #f7f7f7)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--color-text-muted)', marginBottom: 6 }}>
                  <span>Response {i + 1}</span>
                  <span>{formatEasternDateTime(f.submitted_at)}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, fontSize: 13 }}>
                  <div><strong>Training Effectiveness:</strong> {'★'.repeat(f.effectiveness_rating)}{'☆'.repeat(5 - f.effectiveness_rating)}</div>
                  {(f.trainer_ratings || []).length > 0
                    ? f.trainer_ratings.map((r) => (
                      <div key={r.id}><strong>{r.trainer_name}:</strong> {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</div>
                    ))
                    : <div><strong>Trainer Rating:</strong> {'★'.repeat(f.trainer_rating)}{'☆'.repeat(5 - f.trainer_rating)}</div>}
                  <div><strong>Could Ask Questions:</strong> {f.could_ask_questions ? f.could_ask_questions[0].toUpperCase() + f.could_ask_questions.slice(1) : '—'}</div>
                  <div><strong>Understood Material:</strong> {f.understood_material ? f.understood_material[0].toUpperCase() + f.understood_material.slice(1) : '—'}</div>
                  {/* The Yes/No question was removed 2026-11-13 - shown only on responses from before then. */}
                  {f.needs_additional_training && (
                    <div><strong>Needs Additional Training:</strong> {f.needs_additional_training[0].toUpperCase() + f.needs_additional_training.slice(1)}</div>
                  )}
                </div>
                {f.contact_name && (
                  <p style={{ fontSize: 13, margin: '8px 0 0', color: 'var(--status-expiring-text, #a15c00)' }}>
                    <strong>Asked for additional training:</strong> {f.contact_name}
                  </p>
                )}
                {/* Notes on the training material (2026-11-13). */}
                {f.material_notes && (
                  <p style={{ fontSize: 13, margin: '8px 0 0' }}>
                    <strong>Training notes:</strong> <span style={{ fontStyle: 'italic' }}>&ldquo;{f.material_notes}&rdquo;</span>
                    <TranslatedFrom original={f.material_notes_original} />
                  </p>
                )}
                {(f.trainer_ratings || []).some((r) => r.comment)
                  ? f.trainer_ratings.filter((r) => r.comment).map((r) => (
                    <p key={r.id} style={{ fontSize: 13, margin: '8px 0 0', fontStyle: 'italic' }}>
                      {f.trainer_ratings.length > 1 && <span style={{ fontStyle: 'normal', fontWeight: 600 }}>About {r.trainer_name}: </span>}&ldquo;{r.comment}&rdquo;
                      <TranslatedFrom original={r.comment_original} />
                    </p>
                  ))
                  : f.trainer_comment && (
                    <p style={{ fontSize: 13, margin: '8px 0 0', fontStyle: 'italic' }}>
                      &ldquo;{f.trainer_comment}&rdquo;
                      <TranslatedFrom original={f.trainer_comment_original} />
                    </p>
                  )}
              </div>
            ))}
          </div>
        </div>
      )}

      {isAdmin && <FeedbackQuestionsEditor />}
      {isAdmin && <TrainerClosePinEditor />}
    </div>
  );
}
