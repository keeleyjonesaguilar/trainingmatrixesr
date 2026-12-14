import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import LiveSearchInput from './LiveSearchInput.jsx';
import PhoneFilters from './PhoneFilters.jsx';
import { matchesSearch } from '../lib/search.js';

// Training Gaps (Keeley, 2026-12-14): each active employee's missing or expired trainings among
// the ones their client has marked Required - server/lib/trainingGaps.js, same status as the
// matrix. Clients with nothing Required can't have gaps, so they're listed with a link to set it up.

const usDate = (d) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '—');
const gapClass = { Missing: 'badge-missing', Expired: 'badge-expired', 'No date on file': 'badge-pendingreview' };

export default function GapsReport() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [clients, setClients] = useState([]);
  const [trainings, setTrainings] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const clientId = searchParams.get('client_id') || '';
  const trainingId = searchParams.get('training_id') || '';
  const type = searchParams.get('type') || '';
  const employeeSearch = searchParams.get('employee_search') || '';
  // Kept in the address so Back from a client page comes back with the list still open.
  const showUnset = searchParams.get('unset') === '1';

  useEffect(() => {
    api.listClients().then(setClients).catch((e) => setError(e.message));
    api.listMasterTrainings(true).then(setTrainings).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setData(null);
    setError('');
    api.getGapsReport({ client_id: clientId, training_id: trainingId, type })
      .then(setData)
      .catch((e) => setError(e.message));
  }, [clientId, trainingId, type]);

  // Builds on the address bar as it is right now, so two quick filter changes don't undo each other.
  const updateParam = (key, value) => {
    setSearchParams(() => {
      const next = new URLSearchParams(window.location.search); // the router's copy can be a render behind
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  };

  const gaps = useMemo(
    () => (data && employeeSearch.trim() ? data.gaps.filter((g) => matchesSearch(g.full_name, employeeSearch)) : data?.gaps),
    [data, employeeSearch]
  );
  const qs = new URLSearchParams(Object.fromEntries(Object.entries({ client_id: clientId, training_id: trainingId, type }).filter(([, v]) => v))).toString();
  const hasRows = Boolean(data && data.gaps.length);
  const unset = data?.clients_without_requirements || [];
  const oneClientUnset = clientId && data && !data.clients.length;
  const oneClient = clientId && data ? data.clients.find((c) => c.client_id === clientId) : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Training Gaps</h1>
          <p className="page-subtitle">
            Trainings a client has marked Required that an active employee is missing, or has let expire. A training retaken and current
            again is not a gap. Required trainings are set on each client&rsquo;s page under Training Requirements.
          </p>
        </div>
        <div className="page-header-actions">
          <a className="btn" href={hasRows ? `/api/reports/gaps.pdf${qs ? `?${qs}` : ''}` : undefined} aria-disabled={!hasRows} download>Download PDF</a>
          <a className="btn btn-secondary" href={hasRows ? `/api/reports/gaps.csv${qs ? `?${qs}` : ''}` : undefined} aria-disabled={!hasRows} download>Download CSV</a>
        </div>
      </div>
      {error && <div className="error-banner">{error}</div>}

      <PhoneFilters active={[clientId, trainingId, type, employeeSearch].filter(Boolean).length}>
        <div className="filter-bar">
          <div className="field-row">
            <label>Client</label>
            <select value={clientId} onChange={(e) => updateParam('client_id', e.target.value)}>
              <option value="">All Clients</option>
              {clients.map((c) => <option key={c.client_id} value={c.client_id}>{c.client_name}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label>Training</label>
            <select value={trainingId} onChange={(e) => updateParam('training_id', e.target.value)}>
              <option value="">All Required Trainings</option>
              {trainings.map((t) => <option key={t.training_id} value={t.training_id}>{t.training_id} - {t.training_name}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label>Show</label>
            <select value={type} onChange={(e) => updateParam('type', e.target.value)}>
              <option value="">Missing and expired</option>
              <option value="missing">Missing only</option>
              <option value="expired">Expired only</option>
            </select>
          </div>
          <div className="field-row">
            <label>Employee</label>
            <LiveSearchInput placeholder="Type any part of a name..." value={employeeSearch} onSearch={(v) => updateParam('employee_search', v.trim())} delay={150} />
          </div>
          <button type="button" className="secondary" onClick={() => setSearchParams({}, { replace: true })}>Reset Filters</button>
        </div>
      </PhoneFilters>

      {oneClientUnset && (
        <div className="card">
          <p style={{ margin: 0 }}>
            No Required trainings are set for this client yet, so there&rsquo;s nothing to check.{' '}
            <Link to={`/clients/${clientId}`}>Open the client page</Link> and use <strong>Suggest from training history</strong> under Training Requirements to set them up.
          </p>
        </div>
      )}

      {oneClient && (
        <div className="card gaps-client">
          <div>
            <h2 style={{ margin: 0 }}>{oneClient.client_name}</h2>
            <p className="page-subtitle" style={{ margin: '4px 0 0' }}>
              {oneClient.required} Required training{oneClient.required === 1 ? '' : 's'} &middot; {oneClient.employees} employees &middot;{' '}
              {oneClient.employees_complete} fully up to date &middot; {oneClient.missing} missing &middot; {oneClient.expired} expired
            </p>
          </div>
          <Link className="btn" to={`/clients/${oneClient.client_id}#requirements`}>Edit requirements</Link>
        </div>
      )}

      {data && !oneClientUnset && data.clients.length > 0 && !clientId && (
        <div className="card">
          <h2>By client</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Client</th><th>Required trainings</th><th>Employees</th><th>Fully up to date</th><th>Missing</th><th>Expired</th><th></th></tr>
              </thead>
              <tbody>
                {data.clients.map((c) => (
                  <tr key={c.client_id}>
                    <td><button type="button" className="link-button" onClick={() => updateParam('client_id', c.client_id)}>{c.client_name}</button></td>
                    <td>{c.required}</td>
                    <td>{c.employees}</td>
                    <td>{c.employees_complete} ({c.employees ? Math.round((100 * c.employees_complete) / c.employees) : 0}%)</td>
                    <td>{c.missing}</td>
                    <td>{c.expired}</td>
                    <td><Link to={`/clients/${c.client_id}#requirements`}>Edit requirements</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && !clientId && unset.length > 0 && (
        <div className="card">
          <p style={{ margin: 0 }}>
            <strong>{unset.length} client{unset.length === 1 ? ' has' : 's have'} no Required trainings set</strong>, so they can&rsquo;t show gaps yet.{' '}
            <button type="button" className="link-button" onClick={() => updateParam('unset', showUnset ? '' : '1')}>{showUnset ? 'Hide' : 'Show'} them</button>
          </p>
          {showUnset && (
            <ul className="unset-clients">
              {[...unset].sort((a, b) => b.employees - a.employees).map((c) => (
                <li key={c.client_id}><Link to={`/clients/${c.client_id}`}>{c.client_name}</Link> ({c.employees})</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!oneClientUnset && (
        <div className="card">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  {!clientId && <th>Client</th>}
                  <th>Required Training</th>
                  <th>Gap</th>
                  <th>Last Completed</th>
                  <th>Expired On</th>
                </tr>
              </thead>
              <tbody>
                {(gaps || []).map((g) => (
                  <tr key={`${g.employee_id}:${g.training_id}`}>
                    <td><Link to={`/employees/${g.employee_id}`}>{g.full_name}</Link></td>
                    {!clientId && <td>{g.client_name}</td>}
                    <td>{g.training_id} - {g.training_name}</td>
                    <td><span className={`badge ${gapClass[g.gap] || ''}`}>{g.gap}</span></td>
                    <td>{usDate(g.last_completed)}</td>
                    <td>{usDate(g.expired_on)}</td>
                  </tr>
                ))}
                {gaps && gaps.length === 0 && (
                  <tr><td colSpan={6} className="empty-state">
                    {data.clients.length ? 'No gaps for these filters - everyone is up to date on their required trainings.' : 'No client has Required trainings set yet.'}
                  </td></tr>
                )}
              </tbody>
            </table>
            {!data && !error && <div className="empty-state">Loading...</div>}
          </div>
        </div>
      )}
    </div>
  );
}
