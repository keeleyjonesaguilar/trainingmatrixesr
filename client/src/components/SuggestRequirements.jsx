import { useState } from 'react';
import { api } from '../api';

// "Suggest from training history" on a client's Training Requirements (Keeley, 2026-12-14: no
// client had any Required trainings, so the new Training Gaps report had nothing to check). Lists
// every training the client's active employees have completed with how many have it, ticks the
// ones most of them have, and marks the ticked ones Required in one go - each through the same
// save as the row's own Save (effective today, so past records keep what they had).
const PRE_TICK_PCT = 60;

export default function SuggestRequirements({ clientId, rows, onSaved }) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const current = new Map(rows.map((r) => [r.training_id, r]));
  const isRequired = (tid) => current.get(tid)?.requirement_status === 'Required';

  const load = async () => {
    setOpen(true);
    setError('');
    setSuggestions(null);
    try {
      const list = await api.getRequirementSuggestions(clientId);
      setSuggestions(list);
      setPicked(new Set(list.filter((s) => s.pct >= PRE_TICK_PCT && !isRequired(s.training_id)).map((s) => s.training_id)));
    } catch (e) {
      setError(e.message);
    }
  };

  const toggle = (tid) => setPicked((p) => {
    const next = new Set(p);
    if (next.has(tid)) next.delete(tid); else next.add(tid);
    return next;
  });

  const save = async () => {
    const list = [...picked];
    setError('');
    try {
      for (let i = 0; i < list.length; i += 1) {
        setSaving(`Saving ${i + 1} of ${list.length}...`);
        const row = current.get(list[i]) || {};
        // eslint-disable-next-line no-await-in-loop
        await api.setClientRequirement(clientId, list[i], {
          requirement_status: 'Required',
          client_expiration_unit: row.client_expiration_unit || null,
          client_training_name: row.client_training_name || null,
          client_notes: row.client_notes || null,
        });
      }
      setOpen(false);
      onSaved();
    } catch (e) {
      setError(e.message);
      onSaved();
    } finally {
      setSaving('');
    }
  };

  if (!open) {
    return (
      <button type="button" className="secondary" onClick={load} style={{ marginBottom: 12 }}>
        Suggest from training history
      </button>
    );
  }

  return (
    <div className="card" style={{ background: 'var(--color-bg)', marginBottom: 12 }}>
      <h3 style={{ marginTop: 0, fontSize: 14 }}>Suggested Required trainings</h3>
      <p className="page-subtitle" style={{ margin: '0 0 10px' }}>
        Trainings this client&rsquo;s active employees have completed, most common first. The ones at least {PRE_TICK_PCT}% of them have are
        ticked - change the ticks, then mark them Required. Required trainings are what the Training Gaps report checks.
      </p>
      {error && <div className="error-banner">{error}</div>}
      {!suggestions && !error && <div className="empty-state">Loading...</div>}
      {suggestions && suggestions.length === 0 && <div className="empty-state">No completed trainings on file for this client&rsquo;s active employees yet.</div>}
      {suggestions && suggestions.length > 0 && (
        <div className="suggest-list">
          {suggestions.map((s) => {
            const already = isRequired(s.training_id);
            return (
              <label key={s.training_id} className={`suggest-row${already || picked.has(s.training_id) ? ' on' : ''}`}>
                <input type="checkbox" checked={already || picked.has(s.training_id)} disabled={already || Boolean(saving)}
                  onChange={() => toggle(s.training_id)} />
                <span className="suggest-name"><b>{s.training_id}</b> {s.training_name}</span>
                <span className="suggest-pct">
                  <span className="suggest-meter" aria-hidden="true"><i style={{ width: `${s.pct}%` }} /></span>
                  {s.have} of {s.employees} ({s.pct}%){already ? ' - already Required' : ''}
                </span>
              </label>
            );
          })}
        </div>
      )}
      <div className="suggest-buttons">
        <button type="button" onClick={save} disabled={!picked.size || Boolean(saving)}>
          {saving || `Mark ${picked.size} as Required`}
        </button>
        <button type="button" className="secondary" onClick={() => setOpen(false)} disabled={Boolean(saving)}>Cancel</button>
      </div>
    </div>
  );
}
