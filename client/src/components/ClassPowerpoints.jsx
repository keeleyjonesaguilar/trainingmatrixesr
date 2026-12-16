import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useIsAdmin } from '../authContext.jsx';

// A class's PowerPoints on the session page (2026-11-06) - the same downloads its trainers get in
// the class summary email and Training Portal, with the class's Sign-In / Feedback QR slides in
// them. A training with no PowerPoint yet shows here so it's caught before class day.
//
// The office can change them for this class only (Keeley, 2026-12-16: "In TBT and other trainings,
// I need to be able to add or replace powerpoints from that training session"): Replace swaps one
// of the standard PowerPoints, Add puts another after them - an uploaded file (kept with this class,
// not on the Content page) or a deck from the Content page. Toolbox talks have no standard
// PowerPoint, so theirs are all added here. An upload can also be an old .ppt, a PDF or a picture
// (Keeley, 2026-12-16: "a ppt or a pdf or png but not a word doc") - those download as uploaded, with
// no QR slides.
const FILE_NAMES = { ppt: 'Old PowerPoint (.ppt)', pdf: 'PDF', png: 'Picture', jpg: 'Picture' };

export default function ClassPowerpoints({ session }) {
  const isAdmin = useIsAdmin();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  // The open Replace / Add form: { day, replaces, label } (replaces null = Add).
  const [editing, setEditing] = useState(null);
  const [busyChange, setBusyChange] = useState(null);

  useEffect(() => {
    api.getSessionPowerpoints(session.session_id).then(setPlan).catch((e) => setError(e.message));
    // Re-check whenever the session's trainings or days change.
  }, [session.session_id, session.master_training_id, session.total_days, session.multi_training_day, session.additional_trainings?.length]);

  const isToolbox = session.session_kind === 'toolbox_talk';
  const legacyDayLinks = (session.day_wetransfer_links || []).filter(Boolean);
  const hasLegacy = !isToolbox && Boolean(session.wetransfer_link || legacyDayLinks.length);
  let groups = plan ? plan.groups : [];
  // A toolbox talk with none yet still gets a place to add one.
  if (plan && !groups.length && isToolbox) groups = [{ day: null, items: [] }];
  const missingAny = groups.some((g) => g.items.some((it) => !it.available));
  const perDay = Boolean(session.total_days && !session.multi_training_day);

  const saved = (nextPlan, text) => {
    setPlan(nextPlan);
    setEditing(null);
    setError('');
    setMessage(text);
  };

  const undo = async (it) => {
    const what = it.replaced_label ? `Put back the standard PowerPoint (${it.replaced_label}) for this class?` : `Take "${it.label}" off this class?`;
    if (!window.confirm(what)) return;
    setBusyChange(it.change_id);
    setMessage('');
    try {
      saved(await api.removeSessionPowerpoint(session.session_id, it.change_id), it.replaced_label ? `Back to ${it.replaced_label}.` : `${it.label} taken off this class.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyChange(null);
    }
  };

  const changeForm = (g, replaces, replacingLabel) => (
    <ChangeForm
      sessionId={session.session_id}
      day={g.day}
      replaces={replaces}
      replacingLabel={replacingLabel}
      onCancel={() => setEditing(null)}
      onSaved={(nextPlan, deckName) => saved(nextPlan, replaces ? `${replacingLabel} replaced with ${deckName} for this class.` : `${deckName} added to this class.`)}
    />
  );
  const isEditing = (g, replaces) => editing && editing.day === (g.day || null) && editing.replaces === replaces;

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <h3 style={{ margin: 0, fontSize: 14 }}>PowerPoints</h3>
      <p className="page-subtitle" style={{ margin: '2px 0 10px' }}>
        {isToolbox ? (
          "Toolbox talks don't get a class summary email - download the PowerPoint here. This toolbox talk's Sign-In QR slide is added at the start and the Feedback QR slide at the end."
        ) : (
          <>
            What the trainer{perDay ? 's get for each day' : ' gets'} in the class summary email and Training Portal.
            {perDay
              ? " Each day starts with this class's Sign-In QR slide and ends with the Feedback QR slide, so attendees rate that day's trainer."
              : " This class's Sign-In QR slide is added at the start and the Feedback QR slide at the end."}
          </>
        )}
        {isAdmin && ' Replace or Add changes this class only - the Content page and other classes stay the same.'}
      </p>
      {error && <div className="error-banner">{error}</div>}
      {message && <div className="class-ppt-message">{message}</div>}
      {!plan && !error && <p className="page-subtitle" style={{ margin: 0 }}>Loading…</p>}
      {groups.map((g) => (
        <div key={g.day || 0} className="class-ppt-group">
          {g.day && <div className="class-ppt-group-title">Day {g.day}</div>}
          {!g.items.length && (
            <p className="page-subtitle" style={{ margin: '0 0 4px' }}>No PowerPoint for this {isToolbox ? 'toolbox talk' : 'class'} yet.</p>
          )}
          {g.items.map((it) => (
            <div key={it.key}>
              <div className="class-ppt-item">
                {it.available ? (
                  <a className="btn btn-secondary btn-sm" href={it.path || it.url}>Download: {it.label}</a>
                ) : (
                  <span><strong>{it.label}</strong> – <span style={{ color: 'var(--status-expired-text)' }}>{it.missing_reason}</span></span>
                )}
                {it.available && (it.signIn || it.feedback) && (
                  <span className="class-ppt-qr">
                    {[it.signIn && 'Sign-In QR slide first', it.feedback && 'Feedback QR slide last'].filter(Boolean).join(' · ')}
                  </span>
                )}
                {it.available && it.file_type && it.file_type !== 'pptx' && (
                  <span className="class-ppt-qr">{FILE_NAMES[it.file_type]} – downloads as is, no QR slides</span>
                )}
                {it.change_id && (
                  <span className="class-ppt-tag" title={it.class_only ? 'Uploaded on this page - only this class uses it' : 'From the Content page'}>
                    {it.replaced_label ? `This class only · replaces ${it.replaced_label}` : 'Added for this class'}
                  </span>
                )}
                {!it.available && it.fix_path && !it.change_id && (
                  <Link to={it.fix_path} style={{ fontSize: 12 }}>
                    {it.fix_path.startsWith('/training-types/') ? 'Pick it on the Training Type page' : 'Set it up on the Content page'}
                  </Link>
                )}
                {isAdmin && (
                  <span className="class-ppt-actions">
                    {it.slot && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setMessage(''); setEditing({ day: g.day || null, replaces: it.slot }); }}>
                        Replace
                      </button>
                    )}
                    {it.change_id && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busyChange === it.change_id} onClick={() => undo(it)}>
                        {it.replaced_label ? 'Put back standard' : 'Remove'}
                      </button>
                    )}
                  </span>
                )}
              </div>
              {isEditing(g, it.slot) && changeForm(g, it.slot, it.replaced_label || it.label)}
            </div>
          ))}
          {isAdmin && (isEditing(g, null) ? changeForm(g, null, null) : (
            <button type="button" className="btn btn-secondary btn-sm class-ppt-add" onClick={() => { setMessage(''); setEditing({ day: g.day || null, replaces: null }); }}>
              + Add PowerPoint{g.day ? ` to Day ${g.day}` : ''}
            </button>
          ))}
        </div>
      ))}
      {plan && !groups.length && <p className="page-subtitle" style={{ margin: 0 }}>No PowerPoints for this class.</p>}
      {hasLegacy && (
        <p className="page-subtitle" style={{ margin: '10px 0 0' }}>
          This class also has an older WeTransfer link{legacyDayLinks.length > 1 ? 's' : ''}
          {missingAny ? ' - it\'s sent where a PowerPoint isn\'t set up yet.' : ' - no longer needed now that the PowerPoints are set up.'}
        </p>
      )}
    </div>
  );
}

// Upload a .pptx for this class, or pick a Content page deck.
function ChangeForm({ sessionId, day, replaces, replacingLabel, onCancel, onSaved }) {
  const [source, setSource] = useState('upload');
  const [file, setFile] = useState(null);
  const [decks, setDecks] = useState(null);
  const [deckId, setDeckId] = useState('');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (source !== 'library' || decks) return;
    api.listDecks().then((list) => setDecks(list.filter((d) => !d.file_missing))).catch((e) => setError(e.message));
  }, [source, decks]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (source === 'upload' && !file) { setError('Choose a PowerPoint, PDF or picture to upload.'); return; }
    if (source === 'upload' && /\.(docx?|docm|dotx?|rtf|odt)$/i.test(file.name)) {
      setError("Word documents can't be used here. Open it in Word, choose File > Save As > PDF, and upload the PDF.");
      return;
    }
    if (source === 'library' && !deckId) { setError('Pick a PowerPoint.'); return; }
    setProgress(0);
    try {
      const nextPlan = await api.addSessionPowerpoint(
        sessionId,
        { file: source === 'upload' ? file : null, deckId: source === 'library' ? deckId : null, day, replaces },
        setProgress
      );
      const name = source === 'upload' ? file.name.replace(/\.[^.]+$/, '') : (decks.find((d) => d.deck_id === deckId) || {}).name;
      onSaved(nextPlan, name || 'The PowerPoint');
    } catch (err) {
      setError(err.message);
      setProgress(null);
    }
  };

  const working = progress != null;
  return (
    <form className="class-ppt-form" onSubmit={save}>
      <div className="class-ppt-form-title">
        {replaces ? `Replace ${replacingLabel} for this class` : `Add a PowerPoint${day ? ` to Day ${day}` : ''}`}
      </div>
      <label className="class-ppt-choice">
        <input type="radio" name="ppt-source" checked={source === 'upload'} onChange={() => setSource('upload')} disabled={working} />
        Upload a file - PowerPoint, PDF or picture (.pptx, .ppt, .pdf, .png, .jpg) - kept with this class only
      </label>
      {source === 'upload' && (
        <input
          type="file"
          accept=".pptx,.ppt,.pdf,.png,.jpg,.jpeg"
          onChange={(e) => setFile(e.target.files[0] || null)}
          disabled={working}
          style={{ margin: '2px 0 6px 24px' }}
        />
      )}
      <label className="class-ppt-choice">
        <input type="radio" name="ppt-source" checked={source === 'library'} onChange={() => setSource('library')} disabled={working} />
        Pick one from the Content page
      </label>
      {source === 'library' && (
        <select value={deckId} onChange={(e) => setDeckId(e.target.value)} disabled={working || !decks} style={{ margin: '2px 0 6px 24px', maxWidth: 420 }}>
          <option value="">{decks ? 'Choose a PowerPoint…' : 'Loading…'}</option>
          {(decks || []).map((d) => <option key={d.deck_id} value={d.deck_id}>{d.name}</option>)}
        </select>
      )}
      {error && <div className="error-banner" style={{ margin: '6px 0' }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
        <button type="submit" className="btn btn-primary btn-sm" disabled={working}>{replaces ? 'Replace' : 'Add'}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={working}>Cancel</button>
        {working && (
          <span className="class-ppt-qr">
            {source === 'upload' && progress < 100 ? `Uploading ${progress}%…` : 'Saving…'}
          </span>
        )}
      </div>
    </form>
  );
}
