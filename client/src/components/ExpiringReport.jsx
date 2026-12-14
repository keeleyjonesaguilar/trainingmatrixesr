import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import LiveSearchInput from './LiveSearchInput.jsx';
import PhoneFilters from './PhoneFilters.jsx';
import { matchesSearch } from '../lib/search.js';

// Expiring & Expired (Keeley, 2026-12-11: "even expired trainings for clients employees"). Each
// active employee's latest completion of each training - expiring in the next N days, or already
// expired. Anyone who retook a training and is current again never shows (server/lib/expiringReport.js).
// Filters live in the URL so a link (e.g. from a client page) opens it already filtered.

const usDate = (d) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '');

export default function ExpiringReport() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [clients, setClients] = useState([]);
  const [trainings, setTrainings] = useState([]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  const clientId = searchParams.get('client_id') || '';
  const trainingId = searchParams.get('training_id') || '';
  const days = searchParams.get('days') || '60';
  const show = searchParams.get('show') || 'both';
  const expiredWithin = searchParams.get('expired_within') || '';
  const employeeSearch = searchParams.get('employee_search') || '';

  useEffect(() => {
    api.listClients().then(setClients).catch((e) => setError(e.message));
    api.listMasterTrainings(true).then(setTrainings).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setRows(null);
    setError('');
    api.getExpiringReport({ client_id: clientId, training_id: trainingId, days, show, expired_within: expiredWithin })
      .then((d) => setRows(d.rows))
      .catch((e) => setError(e.message));
  }, [clientId, trainingId, days, show, expiredWithin]);

  // Builds on the address bar as it is right now, so two quick filter changes don't undo each other.
  const updateParam = (key, value) => {
    setSearchParams(() => {
      const next = new URLSearchParams(window.location.search); // the router's copy can be a render behind
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  };

  const shown = useMemo(
    () => (rows && employeeSearch.trim() ? rows.filter((r) => matchesSearch(r.full_name, employeeSearch)) : rows),
    [rows, employeeSearch]
  );
  const expiredCount = (shown || []).filter((r) => r.status === 'Expired').length;
  const expiringCount = (shown || []).length - expiredCount;
  const people = new Set((shown || []).map((r) => r.employee_id)).size;

  // The downloads are built on the server with the same filters (the employee box is screen-only).
  const qs = new URLSearchParams(Object.fromEntries(Object.entries({
    client_id: clientId, training_id: trainingId, days, show, expired_within: expiredWithin,
  }).filter(([, v]) => v))).toString();
  const hasRows = Boolean(rows && rows.length);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Expiring &amp; Expired Trainings</h1>
          <p className="page-subtitle">
            Each active employee&rsquo;s most recent completion of each training that is about to expire or already has.
            If someone retook a training and it&rsquo;s current again, the old expired one is not listed.
          </p>
        </div>
        <div className="page-header-actions">
          <a className="btn" href={hasRows ? `/api/reports/expiring.pdf?${qs}` : undefined} aria-disabled={!hasRows} download>Download PDF</a>
          <a className="btn btn-secondary" href={hasRows ? `/api/reports/expiring.csv?${qs}` : undefined} aria-disabled={!hasRows} download>Download CSV</a>
        </div>
      </div>
      {error && <div className="error-banner">{error}</div>}

      <PhoneFilters active={[clientId, trainingId, show !== 'both' && show, expiredWithin, employeeSearch].filter(Boolean).length}>
        <div className="filter-bar">
          <div className="field-row">
            <label>Client</label>
            <select value={clientId} onChange={(e) => updateParam('client_id', e.target.value)}>
              <option value="">All Clients</option>
              {clients.filter((c) => !c.is_internal).map((c) => <option key={c.client_id} value={c.client_id}>{c.client_name}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label>Training</label>
            <select value={trainingId} onChange={(e) => updateParam('training_id', e.target.value)}>
              <option value="">All Trainings</option>
              {trainings.map((t) => <option key={t.training_id} value={t.training_id}>{t.training_id} - {t.training_name}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label>Show</label>
            <select value={show} onChange={(e) => updateParam('show', e.target.value === 'both' ? '' : e.target.value)}>
              <option value="both">Expiring soon and expired</option>
              <option value="expiring">Expiring soon only</option>
              <option value="expired">Expired only</option>
            </select>
          </div>
          {show !== 'expired' && (
            <div className="field-row">
              <label>Expiring within</label>
              <select value={days} onChange={(e) => updateParam('days', e.target.value === '60' ? '' : e.target.value)}>
                {[30, 60, 90, 180].map((d) => <option key={d} value={String(d)}>Next {d} days</option>)}
              </select>
            </div>
          )}
          {show !== 'expiring' && (
            <div className="field-row">
              <label>Expired</label>
              <select value={expiredWithin} onChange={(e) => updateParam('expired_within', e.target.value)}>
                <option value="">Any time</option>
                <option value="90">In the last 90 days</option>
                <option value="365">In the last year</option>
              </select>
            </div>
          )}
          <div className="field-row">
            <label>Employee</label>
            <LiveSearchInput placeholder="Type any part of a name..." value={employeeSearch} onSearch={(v) => updateParam('employee_search', v.trim())} delay={150} />
          </div>
          <button type="button" className="secondary" onClick={() => setSearchParams({}, { replace: true })}>Reset Filters</button>
        </div>
      </PhoneFilters>

      {shown && (
        <div className="stat-grid" style={{ marginBottom: 16 }}>
          {show !== 'expired' && (
            <div className="stat-tile">
              <div className="stat-label">Expiring in {days} days</div>
              <div className="value">{expiringCount}</div>
            </div>
          )}
          {show !== 'expiring' && (
            <div className="stat-tile">
              <div className="stat-label">Expired</div>
              <div className="value">{expiredCount}</div>
            </div>
          )}
          <div className="stat-tile">
            <div className="stat-label">Employees</div>
            <div className="value">{people}</div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                {!clientId && <th>Client</th>}
                <th>Training</th>
                <th>Status</th>
                <th>Last Completed</th>
                <th>Expires</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {(shown || []).map((r) => (
                <tr key={r.record_id}>
                  <td><Link to={`/employees/${r.employee_id}`}>{r.full_name}</Link></td>
                  {!clientId && <td>{r.client_name}</td>}
                  <td>{r.training_id} - {r.training_name}</td>
                  <td><span className={`badge ${r.status === 'Expired' ? 'badge-expired' : 'badge-expiringsoon'}`}>{r.status}</span></td>
                  <td>{usDate(r.completion_date)}</td>
                  <td>{usDate(r.expiration_date)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.when}</td>
                </tr>
              ))}
              {shown && shown.length === 0 && (
                <tr><td colSpan={7} className="empty-state">Nothing expiring or expired for these filters.</td></tr>
              )}
            </tbody>
          </table>
          {!rows && !error && <div className="empty-state">Loading...</div>}
        </div>
      </div>
    </div>
  );
}
