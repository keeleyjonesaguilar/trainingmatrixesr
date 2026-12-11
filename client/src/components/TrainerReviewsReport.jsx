import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

// Where a trainer's reviews download from - server/routes/reports.js GET /trainer-reviews.(csv|pdf).
// Blank trainerId = every trainer in one file, a section each. Also used by the trainer profile.
// byClass = a section per class the trainer taught; sessionId = just that one class;
// training = one training label (Keeley, 2026-12-11: "export trainer reviews by class they taught").
export function trainerReviewsHref(format, {
  trainerId = '', from = '', to = '', commentsOnly = false, byClass = false, sessionId = '', training = '',
} = {}) {
  const qs = new URLSearchParams(Object.fromEntries(Object.entries({
    trainer_id: trainerId, session_id: sessionId, training, from, to, comments_only: commentsOnly ? '1' : '', by_class: byClass ? '1' : '',
  }).filter(([, v]) => v))).toString();
  return `/api/reports/trainer-reviews.${format}${qs ? `?${qs}` : ''}`;
}

const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const fmt = (v) => (v === null ? '—' : `★ ${v.toFixed(2)}`);
const usDate = (d) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '');

// One trainer's reviews split by the class they taught, newest class first (rows arrive that way).
function byClass(rows) {
  const classes = new Map();
  for (const r of rows) {
    if (!classes.has(r.session_id)) classes.set(r.session_id, { ...r, rows: [] });
    classes.get(r.session_id).rows.push(r);
  }
  return [...classes.values()].map((c) => ({
    ...c,
    count: c.rows.length,
    avgRating: avg(c.rows.map((r) => r.trainer_rating).filter((v) => v !== null)),
    avgEffectiveness: avg(c.rows.map((r) => r.effectiveness_rating).filter((v) => v !== null)),
    comments: c.rows.filter((r) => r.comment).length,
  }));
}

// Trainer Reviews (Keeley's request, 2026-12-02: "a way to export all reviews for each trainer"):
// every trainee rating and comment, one row per trainer here with their totals, and a PDF or CSV
// of all of them (a section per trainer) or of just one. Feedback is anonymous - no trainee names.
export default function TrainerReviewsReport() {
  const [range, setRange] = useState({ from: '', to: '' });
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [training, setTraining] = useState('');
  const [splitByClass, setSplitByClass] = useState(false);
  const [open, setOpen] = useState(() => new Set()); // trainer keys showing their classes
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setRows(null);
    setError('');
    api.getTrainerReviews({ from: range.from, to: range.to })
      .then((d) => setRows(d.rows))
      .catch((e) => setError(e.message));
  }, [range.from, range.to]);

  const trainings = useMemo(
    () => [...new Set((rows || []).map((r) => r.training_type_label).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows]
  );

  const trainers = useMemo(() => {
    const groups = new Map();
    for (const r of rows || []) {
      if (commentsOnly && !r.comment) continue; // eslint-disable-line no-continue
      if (training && r.training_type_label !== training) continue; // eslint-disable-line no-continue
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
  }, [rows, commentsOnly, training]);

  const opts = (trainerId = '', sessionId = '') => ({
    trainerId, sessionId, training, from: range.from, to: range.to, commentsOnly, byClass: splitByClass,
  });
  const total = trainers.reduce((n, t) => n + t.count, 0);
  const toggle = (key) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  return (
    <div className="card">
      <h2>Trainer Reviews</h2>
      <p className="page-subtitle" style={{ margin: '0 0 12px' }}>
        Every rating and comment trainees left for each trainer on the class feedback form, across all clients. Download everyone in one
        file (a section per trainer) or one trainer at a time. Tick &ldquo;Split by class&rdquo; to break each trainer&rsquo;s file into the
        classes they taught, or open a trainer&rsquo;s Classes to download one class. Feedback is anonymous, so no trainee names are included.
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
        <div className="field-row" style={{ margin: 0 }}>
          <label>Training</label>
          <select value={training} onChange={(e) => setTraining(e.target.value)}>
            <option value="">All trainings</option>
            {trainings.map((t) => <option key={t} value={t}>{t}</option>)}
            {training && !trainings.includes(training) && <option value={training}>{training}</option>}
          </select>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 4px 8px', fontSize: 14 }}>
          <input type="checkbox" checked={commentsOnly} onChange={(e) => setCommentsOnly(e.target.checked)} />
          Only reviews with a comment
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '0 4px 8px', fontSize: 14 }}>
          <input type="checkbox" checked={splitByClass} onChange={(e) => setSplitByClass(e.target.checked)} />
          Split by class (PDF)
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
              <Fragment key={t.key}>
              <tr>
                <td>{t.id ? <Link to={`/employees/${t.id}`}>{t.name}</Link> : t.name}</td>
                <td>{t.count}</td>
                <td>
                  <button type="button" className="link-button" onClick={() => toggle(t.key)} aria-expanded={open.has(t.key)}
                    title="Show the classes this trainer taught, with a download for each">
                    {open.has(t.key) ? '▾' : '▸'} {t.classes}
                  </button>
                </td>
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
              {open.has(t.key) && byClass(t.rows).map((c) => (
                <tr key={`${t.key}:${c.session_id}`} style={{ background: 'var(--color-bg)', fontSize: 13 }}>
                  <td style={{ paddingLeft: 28 }}>
                    <Link to={`/sessions/${c.session_id}`}>{usDate(c.session_date)} · {c.training_type_label}</Link>
                    <div className="page-subtitle" style={{ margin: 0, fontSize: 12 }}>{c.client_name}</div>
                  </td>
                  <td>{c.count}</td>
                  <td />
                  <td>{fmt(c.avgRating)}</td>
                  <td>{fmt(c.avgEffectiveness)}</td>
                  <td>{c.comments}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {t.id && (
                      <>
                        <a href={trainerReviewsHref('pdf', opts(t.id, c.session_id))} download>PDF</a>
                        {' · '}
                        <a href={trainerReviewsHref('csv', opts(t.id, c.session_id))} download>CSV</a>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              </Fragment>
            ))}
            {rows && !trainers.length && <tr><td colSpan={7} className="empty-state">No reviews for these filters.</td></tr>}
          </tbody>
        </table>
        {!rows && !error && <div className="empty-state">Loading...</div>}
      </div>
    </div>
  );
}
