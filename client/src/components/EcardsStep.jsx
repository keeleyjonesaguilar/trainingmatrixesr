import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useAuth } from '../authContext.jsx';
import { easternToday, formatEasternDateTime } from '../lib/dates';
import Modal from './Modal.jsx';

// eCards Ordered close-out step (Keeley, 2026-12-17) - after a First Aid/CPR/AED class the office
// enters it in Enrollware and orders the AHA eCards. Only on sessions whose training issues eCards
// (Training Type setting). Ticking the box opens the order form; once saved the step reads like the
// other two: "eCards ordered 12/17/2026 by KeeleyJones – Order #667847 – $167.31 – Receipt".

// "2026-12-17" -> "12/17/2026"
export function usDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}
export const dollars = (n) => (n === null || n === undefined || n === '' ? '' : `$${Number(n).toFixed(2)}`);

function OrderForm({ session, onClose, onSaved }) {
  const { username } = useAuth();
  const [form, setForm] = useState(() => ({
    ordered: true,
    order_date: session.ecards_order_date || easternToday(),
    class_number: session.ecards_class_number || '',
    order_number: session.ecards_order_number || '',
    order_total: session.ecards_order_total === null || session.ecards_order_total === undefined ? '' : Number(session.ecards_order_total).toFixed(2),
    card_count: session.ecards_card_count ?? (session.attendees?.length || ''),
    notes: session.ecards_notes || '',
  }));
  const [receipt, setReceipt] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const updated = await api.updateSessionEcards(session.session_id, { ...form, ordered: form.ordered ? 1 : 0 }, receipt);
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const orderedBy = session.ecards_ordered ? session.ecards_ordered_by : username;
  return (
    <Modal onClose={saving ? () => {} : onClose} maxWidth={560}>
      <form onSubmit={save}>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose} disabled={saving}>×</button>
        <h2 style={{ paddingRight: 28 }}>eCards Ordered</h2>
        <p className="page-subtitle" style={{ marginTop: 0 }}>
          The Enrollware order for this class&apos;s AHA eCards. Cards have to be ordered within 30 days of the class.
        </p>
        {error && <div className="error-banner">{error}</div>}
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 12 }}>
          <input type="checkbox" checked={form.ordered} onChange={set('ordered')} style={{ width: 'auto' }} />
          eCards ordered
        </label>
        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="ecards-date">Order date</label>
            <input id="ecards-date" type="date" value={form.order_date} onChange={set('order_date')} />
          </div>
          <div className="field">
            <label htmlFor="ecards-by">Ordered by</label>
            <input id="ecards-by" type="text" value={orderedBy || ''} readOnly disabled />
          </div>
          <div className="field">
            <label htmlFor="ecards-class">Enrollware class #</label>
            <input id="ecards-class" type="text" inputMode="numeric" placeholder="e.g. 15252904" value={form.class_number} onChange={set('class_number')} />
          </div>
          <div className="field">
            <label htmlFor="ecards-order">Enrollware order #</label>
            <input id="ecards-order" type="text" inputMode="numeric" placeholder="e.g. 667847" value={form.order_number} onChange={set('order_number')} />
          </div>
          <div className="field">
            <label htmlFor="ecards-total">Order total ($)</label>
            <input id="ecards-total" type="text" inputMode="decimal" placeholder="e.g. 167.31" value={form.order_total} onChange={set('order_total')} />
          </div>
          <div className="field">
            <label htmlFor="ecards-count">Number of cards</label>
            <input id="ecards-count" type="number" min="0" step="1" value={form.card_count} onChange={set('card_count')} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="ecards-receipt">Receipt (PDF or picture)</label>
          {session.ecards_receipt_filename && !receipt && (
            <p className="page-subtitle" style={{ margin: '0 0 6px' }}>
              On file: <a href={api.ecardsReceiptUrl(session.session_id)} target="_blank" rel="noreferrer">{session.ecards_receipt_filename}</a> - choose a file to replace it.
            </p>
          )}
          <input id="ecards-receipt" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setReceipt(e.target.files[0] || null)} />
        </div>
        <div className="field">
          <label htmlFor="ecards-notes">Notes</label>
          <textarea id="ecards-notes" rows={3} value={form.notes} onChange={set('notes')} />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" className="secondary" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

export default function EcardsStep({ session, number, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [unticking, setUnticking] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [error, setError] = useState('');
  const done = !!session.ecards_ordered;
  const log = session.ecards_log || [];
  const receiptUrl = session.ecards_receipt_filename ? api.ecardsReceiptUrl(session.session_id) : '';

  const onBox = async (checked) => {
    if (checked) { setEditing(true); return; }
    if (!window.confirm('Untick eCards ordered? The order details are kept, so you can tick it again later.')) return;
    setUnticking(true);
    setError('');
    try {
      onSaved(await api.updateSessionEcards(session.session_id, { ordered: 0 }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUnticking(false);
    }
  };

  const summary = [
    usDate(session.ecards_order_date),
    session.ecards_ordered_by && `by ${session.ecards_ordered_by}`,
  ].filter(Boolean).join(' ');
  const details = [
    session.ecards_order_number && `Order #${session.ecards_order_number}`,
    dollars(session.ecards_order_total),
    session.ecards_card_count !== null && session.ecards_card_count !== undefined && `${session.ecards_card_count} card${session.ecards_card_count === 1 ? '' : 's'}`,
  ].filter(Boolean);

  return (
    <div className={`closeout-step${done ? ' done' : ''}`}>
      <label htmlFor={`ecards-box-${session.session_id}`} style={{ display: 'contents', cursor: 'pointer' }}>
        <input
          id={`ecards-box-${session.session_id}`}
          type="checkbox"
          checked={done}
          disabled={unticking}
          onChange={(e) => onBox(e.target.checked)}
        />
        <span className="closeout-step-mark" aria-hidden="true">{done ? '✓' : number}</span>
      </label>
      <span className="closeout-step-text">
        <label htmlFor={`ecards-box-${session.session_id}`} className="closeout-step-label" style={{ cursor: 'pointer' }}>eCards ordered</label>
        <span className="closeout-step-sub">
          {done ? (
            <>
              {summary || 'Done'}
              {details.map((d) => <span key={d}> – {d}</span>)}
              {receiptUrl && <> – <a href={receiptUrl} target="_blank" rel="noreferrer">Receipt</a></>}
            </>
          ) : 'Not yet'}
        </span>
        {done && session.ecards_class_number && <span className="closeout-step-sub">Enrollware class #{session.ecards_class_number}</span>}
        {done && session.ecards_notes && <span className="closeout-step-sub" style={{ whiteSpace: 'pre-wrap' }}>{session.ecards_notes}</span>}
        <span className="closeout-step-sub">
          <button type="button" className="link-button" onClick={() => setEditing(true)}>{done ? 'Edit' : 'Enter order'}</button>
          {log.length > 0 && (
            <>{' · '}<button type="button" className="link-button" onClick={() => setShowLog(!showLog)}>{showLog ? 'Hide changes' : `Changes (${log.length})`}</button></>
          )}
        </span>
        {error && <span className="closeout-step-sub" style={{ color: 'var(--status-expired-text)' }}>{error}</span>}
        {showLog && (
          <ul className="closeout-step-sub" style={{ margin: '4px 0 0', paddingLeft: 16 }}>
            {log.map((l, i) => (
              <li key={i}>{formatEasternDateTime(l.changed_at)}{l.changed_by ? ` by ${l.changed_by}` : ''}: {l.details}</li>
            ))}
          </ul>
        )}
      </span>
      {/* Outside the step itself - the close-out step styles hide every input inside a step. */}
      {editing && createPortal(<OrderForm session={session} onClose={() => setEditing(false)} onSaved={onSaved} />, document.body)}
    </div>
  );
}
