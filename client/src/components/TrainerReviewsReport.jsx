import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

// Where a trainer's reviews download from - server/routes/reports.js GET /trainer-reviews.(csv|pdf).
// Blank trainerId = every trainer in one file, a section each. Also used by the trainer profile.
export function trainerReviewsHref(format, { trainerId = '', from = '', to = '', commentsOnly = false } = {}) {
  const qs = new URLSearchParams(Object.fromEntries(Object.entries({
    trainer_id: trainerId, from, to, comments_only: commentsOnly ? '1' : '',
  }).filter(([, v]) => v))).toString();
  return `/api/reports/trainer-reviews.${format}${qs ? `?${qs}` : ''}`;
}

const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const fmt = (v) => (v === null ? '—' : `★ ${v.toFixed(2)}`);

// Trainer Reviews (Keeley's request, 2026-12-02: "a way to export all reviews for each trainer"):
// every trainee rating and comment, one row per trainer here with their totals, and a PDF or CSV
// of all of them (a section per trainer) or of just one. Feedback is anonymous - no trainee names.
export default function TrainerReviewsReport() {
  const [range, setRange] = useState({ from: '', to: '' });
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setRows(null);
    setError('');
    api.getTrainerReviews({ from: range.from, to: range.to })
      .then((d) => setRows(d.rows))
      .catch((e) => setError(e.message));
  }, [range.from, range.to]);

  const trainers = useMemo(() => {
    const groups = new Map();
    for (const r of rows || []) {
      if (commentsOnly && !r.comment) continue; // eslint-disable-line no-continue
      if (!groups.has(r.trainer_key)) groups.set(r.trainer_key, { key: r.trainer_key, id: r.trainer_id, name: r.trainer_name, rows: [] });
      groups.get(r.trainer_key).rows.push(r);
    }
    return [...groups.values()].map((g) => ({
      ...g,
      count: g.rows.length,
      classes: new Set(g.rows.map((r) => r.session_id)).size,
      avgRating: avg(g.rows.map((r) => r.trainer_rating).filter((v) => v !== null)),
      avgEffectiveness: avg(g.rows.map((r) => r.effectiveness_rating).filter((v) => v !== null)),
      comments: g.rows.filter((r) => r.comment).length,
    }));
  }, [rows, commentsOnly]);

  const opts = (trainerId = '') => ({ trainerId, from: range.from, to: range.to, commentsOnly });
  const total = trainers.reduce((n, t) => n + t.count, 0);

  return (
    <div className="card">
      <h2>Trainer Reviews</h2>
      <p className="page-subtitle" style={{ margin: '0 0 12px' }}>
        Every rating and comment trainees left for each trainer on the class feedback form, across all clients. Download everyone in one
        file (a section per trainer) or one trainer at a time. Feedback is anonymous, so no trainee names are included.
      </p>
      {error && <div className="error-banner">{error}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
        <div className="field-row" style={{ margin: 0 }}>
          <label>Class from</label>
          <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
        </div>
        <div className="field-row" style={{ margin: 0 }}>
          <label>To</label>
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
        </div>
        {(range.from || range.to) && (
          <button type="button" className="secondary" onClick={() => setRange({ from: '', to: '' })}>All dates</button>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 4px 8px', fontSize: 14 }}>
          <input type="checkbox" checked={commentsOnly} onChange={(e) => setCommentsOnly(e.target.checked)} />
          Only reviews with a comment
        </label>
        <a className="btn" href={total ? trainerReviewsHref('pdf', opts()) : undefined} aria-disabled={!total} download>Download all (PDF)</a>
        <a className="btn btn-secondary" href={total ? trainerReviewsHref('csv', opts()) : undefined} aria-disabled={!total} download>Download all (CSV)</a>
      </div>
      <div className="table-scroll" style={{ maxHeight: '50vh' }}>
        <table>
          <thead>
            <tr>
              <th>Trainer</th>
              <th>Reviews</th>
              <th>Classes</th>
              <th>Avg Trainer Rating</th>
              <th>Avg Training Rating</th>
              <th>Comments</th>
              <th>Download</th>
            </tr>
          </thead>
          <tbody>
            {trainers.map((t) => (
              <tr key={t.key}>
                <td>{t.id ? <Link to={`/employees/${t.id}`}>{t.name}</Link> : t.name}</td>
                <td>{t.count}</td>
                <td>{t.classes}</td>
                <td>{fmt(t.avgRating)}</td>
                <td>{fmt(t.avgEffectiveness)}</td>
                <td>{t.comments}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {t.id ? (
                    <>
                      <a href={trainerReviewsHref('pdf', opts(t.id))} download>PDF</a>
                      {' · '}
                      <a href={trainerReviewsHref('csv', opts(t.id))} download>CSV</a>
                    </>
                  ) : <span className="page-subtitle" title="This name isn't linked to a trainer profile - it's included in Download all.">In "all" only</span>}
                </td>
              </tr>
            ))}
            {rows && !trainers.length && <tr><td colSpan={7} className="empty-state">No reviews for these filters.</td></tr>}
          </tbody>
        </table>
        {!rows && !error && <div className="empty-state">Loading...</div>}
      </div>
    </div>
  );
}
