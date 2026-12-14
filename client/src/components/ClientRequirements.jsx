import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api';
import SuggestRequirements from './SuggestRequirements.jsx';
import { matchesSearch } from '../lib/search.js';

// A client's Training Requirements (Keeley, 2026-12-14: "Save was hard to find - can we make UI
// nicer? Also this ALL needs to be mobile friendly"). Was a wide table of every master training with
// a faded Save at the end of each row. Now: the trainings set for this client first (a switch shows
// all), a search, changed rows marked, and one Save bar that stays on screen until they're saved.
// Each save still goes through the same per-training PUT (effective today; past records keep what
// they had), and keeps the row's client training name, which the PUT would otherwise clear.

const REQUIREMENT_OPTIONS = ['Required', 'Not Required', 'Optional', 'Not Applicable'];
const EXPIRATION_OPTIONS = ['None', '1 Year', '2 Years', '3 Years', '4 Years', '5 Years'];

const valuesOf = (row) => ({
  requirement_status: row.requirement_status,
  client_expiration_unit: row.client_expiration_unit || '',
  client_notes: row.client_notes || '',
});
const isSet = (row) => row.requirement_status !== 'Not Required' || Boolean(row.client_expiration_unit) || Boolean(row.client_notes);

export default function ClientRequirements({ clientId, rows, isAdmin, onSaved }) {
  const [edits, setEdits] = useState({}); // training_id -> changed values
  const [view, setView] = useState(null); // 'set' | 'all'; null until rows arrive
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const cardRef = useRef(null);
  const searchRef = useRef(null);
  const location = useLocation();

  const setCount = rows.filter(isSet).length;
  const shownView = view || (setCount ? 'set' : 'all');
  const changed = Object.keys(edits);

  // Training Gaps links here as /clients/<id>#requirements: scroll to this card once it's filled in.
  const jumpTo = location.hash === '#requirements' && rows.length > 0;
  useEffect(() => {
    if (jumpTo) cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [jumpTo]);

  // "+ Add a training" (Keeley, 2026-12-14: couldn't find how to add more once some were set):
  // shows every training and puts the cursor in the search box.
  const startAdding = () => {
    setView('all');
    setTimeout(() => searchRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (!savedNote) return undefined;
    const t = setTimeout(() => setSavedNote(''), 4000);
    return () => clearTimeout(t);
  }, [savedNote]);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!changed.length) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed.length]);

  const shown = useMemo(() => {
    const q = search.trim();
    return rows.filter((r) => (shownView === 'all' || isSet(r) || edits[r.training_id])
      && (!q || matchesSearch(`${r.training_id} ${r.master_training_name}`, q)));
  }, [rows, shownView, search, edits]);

  const change = (row, field, value) => {
    setSavedNote('');
    setEdits((prev) => {
      const next = { ...valuesOf(row), ...prev[row.training_id], [field]: value };
      const copy = { ...prev };
      if (JSON.stringify(next) === JSON.stringify(valuesOf(row))) delete copy[row.training_id];
      else copy[row.training_id] = next;
      return copy;
    });
  };

  const saveAll = async () => {
    const ids = Object.keys(edits);
    const byId = new Map(rows.map((r) => [r.training_id, r]));
    setError('');
    let done = 0;
    try {
      for (const id of ids) {
        setSaving(`Saving ${done + 1} of ${ids.length}...`);
        const e = edits[id];
        // eslint-disable-next-line no-await-in-loop
        await api.setClientRequirement(clientId, id, {
          requirement_status: e.requirement_status,
          client_expiration_unit: e.client_expiration_unit || null,
          client_notes: e.client_notes.trim() || null,
          client_training_name: byId.get(id)?.client_training_name || null,
        });
        done += 1;
        setEdits((prev) => { const copy = { ...prev }; delete copy[id]; return copy; });
      }
      setSavedNote(`Saved ${done} change${done === 1 ? '' : 's'}.`);
    } catch (err) {
      setError(`Saved ${done} of ${ids.length}. The rest weren't saved: ${err.message}`);
    } finally {
      setSaving('');
      onSaved();
    }
  };

  return (
    <div className="card req-card" id="requirements" ref={cardRef}>
      <div className="req-head">
        <h2 style={{ margin: 0 }}>Training Requirements</h2>
        {isAdmin && shownView === 'set' && (
          <button type="button" onClick={startAdding}>+ Add a training</button>
        )}
      </div>
      {isAdmin && <SuggestRequirements clientId={clientId} rows={rows} onSaved={onSaved} />}

      <div className="req-tools">
        <div className="req-switch" role="group" aria-label="Which trainings to show">
          <button type="button" className={shownView === 'set' ? 'on' : ''} aria-pressed={shownView === 'set'} onClick={() => setView('set')}>
            Set for this client ({setCount})
          </button>
          <button type="button" className={shownView === 'all' ? 'on' : ''} aria-pressed={shownView === 'all'} onClick={() => setView('all')}>
            All trainings ({rows.length})
          </button>
        </div>
        <input ref={searchRef} type="search" className="req-search" placeholder="Find a training..." value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a training" />
      </div>

      {error && <div className="error-banner">{error}</div>}

      {shownView === 'set' && !setCount && !search && (
        <div className="empty-state">Nothing is set for this client yet. Use Suggest from training history, or switch to All trainings.</div>
      )}
      {shown.length === 0 && (search || shownView === 'all') && <div className="empty-state">No training matches &ldquo;{search}&rdquo;.</div>}

      <div className="req-list">
        {shown.map((row) => {
          const v = { ...valuesOf(row), ...edits[row.training_id] };
          const dirty = Boolean(edits[row.training_id]);
          return (
            <div key={row.training_id} className={`req-row${dirty ? ' changed' : ''}${v.requirement_status === 'Required' ? ' required' : ''}`}>
              <div className="req-name">
                <span className="req-id">{row.training_id}</span>
                <span>{row.master_training_name}</span>
                {dirty && <span className="req-flag">Not saved</span>}
              </div>
              {isAdmin ? (
                <>
                  <label className="req-field">
                    <span>Requirement</span>
                    <select value={v.requirement_status} disabled={Boolean(saving)} onChange={(e) => change(row, 'requirement_status', e.target.value)}>
                      {REQUIREMENT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </label>
                  <label className="req-field">
                    <span>Expiration</span>
                    <select value={v.client_expiration_unit} disabled={Boolean(saving)} onChange={(e) => change(row, 'client_expiration_unit', e.target.value)}>
                      <option value="">Master default ({row.master_default_expiration})</option>
                      {EXPIRATION_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </label>
                  <label className="req-field">
                    <span>Client notes</span>
                    <input type="text" placeholder="Notes for this client" value={v.client_notes} disabled={Boolean(saving)} onChange={(e) => change(row, 'client_notes', e.target.value)} />
                  </label>
                </>
              ) : (
                <>
                  <div className="req-field"><span>Requirement</span><b>{row.requirement_status}</b></div>
                  <div className="req-field"><span>Expiration</span>{row.client_expiration_unit || `Master default (${row.master_default_expiration})`}</div>
                  <div className="req-field"><span>Client notes</span>{row.client_notes || '—'}</div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {isAdmin && (changed.length > 0 || savedNote) && (
        <div className={`req-savebar${changed.length ? '' : ' done'}`} role="status">
          {changed.length > 0 ? (
            <>
              <span>{saving || `${changed.length} change${changed.length === 1 ? '' : 's'} not saved`}</span>
              <div className="req-savebar-buttons">
                <button type="button" className="secondary" disabled={Boolean(saving)} onClick={() => { setEdits({}); setError(''); }}>Undo</button>
                <button type="button" disabled={Boolean(saving)} onClick={saveAll}>Save changes</button>
              </div>
            </>
          ) : (
            <span>{savedNote}</span>
          )}
        </div>
      )}
    </div>
  );
}
