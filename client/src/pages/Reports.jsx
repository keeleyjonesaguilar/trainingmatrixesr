import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import LiveSearchInput from '../components/LiveSearchInput.jsx';
import PhoneFilters from '../components/PhoneFilters.jsx';
import TrainingsByClassReport from '../components/TrainingsByClassReport.jsx';
import FollowUpsReport from '../components/FollowUpsReport.jsx';
import TrainerReviewsReport from '../components/TrainerReviewsReport.jsx';
import ExpiringReport from '../components/ExpiringReport.jsx';
import GapsReport from '../components/GapsReport.jsx';
import BackButton from '../components/BackButton.jsx';
import { matchesSearch } from '../lib/search.js';
import { downloadCsv, reportFileName } from '../lib/csv';
import { downloadReportPdf } from '../lib/reportPdf';

// A narrower list than matrixCell.js's full STATUS_OPTIONS - this report only ever shows rows
// that have an actual completion on file (see the page subtitle), so "Missing" and "Not
// Applicable" describe the *absence* of a record and could never match anything here.
// "Renewed" = an expired completion the employee has since retaken (server/routes/reports.js).
const REPORT_STATUS_OPTIONS = ['Current', 'Expired', 'Renewed', 'No Expiration', 'Pending Review', 'Ignored'];

// Sortable column headers (Keeley's request, 2026-08-18): click a header to sort by it,
// click again to reverse. Kept as plain component state rather than URL search params, since
// there's no need for sort order to be bookmarkable/back-button-able the way filters are.
const SORT_ACCESSORS = {
  full_name: (r) => (r.full_name || '').toLowerCase(),
  client_name: (r) => (r.client_name || '').toLowerCase(),
  training_name: (r) => (r.training_name || '').toLowerCase(),
  completion_date: (r) => r.completion_date || '',
};

// Reports (rebuilt 2026-08-18 per Keeley's request): one unified view of trainings employees
// have actually completed - no report-type tabs, no Current/Missing/etc. summary tiles. If a
// training hasn't been completed, it doesn't show up here; there's nothing to "report" on it.
function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;
}

function statusBadgeClass(status) {
  switch (status) {
    case 'Current': return 'badge-current';
    case 'Expired': return 'badge-expired';
    case 'Pending Review': return 'badge-pendingreview';
    case 'No Expiration': return 'badge-noexpiration';
    default: return 'badge-notapplicable';
  }
}

function CompletedTrainings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [clients, setClients] = useState([]);
  const [masterTrainings, setMasterTrainings] = useState([]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [sortField, setSortField] = useState('completion_date');
  const [sortDir, setSortDir] = useState('desc');
  const [pdfBusy, setPdfBusy] = useState(false);

  const clientId = searchParams.get('client_id') || '';
  const trainingId = searchParams.get('training_id') || '';
  const status = searchParams.get('status') || '';
  // Employee search (Keeley's request, 2026-08-19): a free-text box instead of a dropdown -
  // easier to use once there are more than a handful of employees. Matches against the
  // employee name already present on each completed-training row, client-side, so there's
  // no need to look up an employee_id first.
  const employeeSearch = searchParams.get('employee_search') || '';

  useEffect(() => {
    api.listClients().then(setClients).catch((e) => setError(e.message));
    api.listMasterTrainings(true).then(setMasterTrainings).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    api.getCompletedTrainingsReport({ client_id: clientId, training_id: trainingId, status })
      .then((data) => setRows(data.rows))
      .catch((e) => setError(e.message));
  }, [clientId, trainingId, status]);

  // replace: true - filter changes shouldn't pile up separate browser-back-button stops,
  // same fix applied to Matrix.jsx after Keeley reported the back button misbehaving there.
  // Builds on the address bar as it is right now, so two quick filter changes don't undo each other.
  const updateParam = (key, value) => {
    setSearchParams(() => {
      const next = new URLSearchParams(window.location.search); // the router's copy can be a render behind
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  };

  const toggleSort = (field) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const sortIndicator = (field) => (sortField === field ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  // Same rows and order as the table on screen.
  const exportPdf = async () => {
    const clientName = clients.find((c) => c.client_id === clientId)?.client_name;
    const training = masterTrainings.find((mt) => mt.training_id === trainingId);
    const filters = [
      clientName ? `Client: ${clientName}` : 'All clients',
      training && `Training: ${training.training_id} - ${training.training_name}`,
      status && `Status: ${status}`,
      employeeSearch && `Employee: "${employeeSearch}"`,
    ].filter(Boolean).join('  ·  ');
    setPdfBusy(true);
    try {
      await downloadReportPdf({
        report_name: 'Completed Trainings',
        title: clientName ? `${clientName} - Completed Trainings` : 'Completed Trainings',
        file_name: reportFileName(clientName, 'Completed Trainings', status),
        sub_lines: [filters],
        columns: [
          { key: 'employee', label: 'Employee', weight: 1.55, bold: true },
          ...(clientName ? [] : [{ key: 'client', label: 'Client', weight: 1.4 }]),
          { key: 'training', label: 'Training', weight: 2.35 },
          { key: 'status', label: 'Status', weight: 0.9 },
          { key: 'completed', label: 'Completed', weight: 1.05 },
          { key: 'expires', label: 'Expires', weight: 1.05 },
        ],
        rows: sortedRows.map((r) => ({
          employee: r.full_name,
          client: r.client_name,
          training: `${r.training_id} - ${r.training_name}`,
          status: r.status,
          completed: formatDate(r.completion_date),
          expires: r.expiration_date ? formatDate(r.expiration_date) : 'No expiration',
        })),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setPdfBusy(false);
    }
  };

  const sortedRows = useMemo(() => {
    if (!rows) return rows;
    // Any word order, ignoring commas/accents (lib/search.js) - "john smith" finds "Smith, John".
    const filtered = employeeSearch.trim() ? rows.filter((r) => matchesSearch(r.full_name, employeeSearch)) : rows;
    const accessor = SORT_ACCESSORS[sortField];
    const copy = [...filtered];
    copy.sort((a, b) => {
      const av = accessor(a);
      const bv = accessor(b);
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return copy;
  }, [rows, sortField, sortDir, employeeSearch]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Completed Trainings</h1>
          <p className="page-subtitle">Every training an employee has actually completed, across all clients. Filter down as needed and export to CSV or PDF.</p>
        </div>
        {sortedRows && sortedRows.length > 0 && (
          <div className="page-header-actions">
            <button
              className="secondary"
              onClick={() => {
                downloadCsv(
                  `${reportFileName(clients.find((c) => c.client_id === clientId)?.client_name, 'Completed Trainings', status)}.csv`,
                  sortedRows
                );
                api.logReportDownload('Completed Trainings', `${sortedRows.length} row(s)${status ? ` · Status: ${status}` : ''}`).catch(() => {});
              }}
            >
              Export CSV
            </button>
            <button className="secondary" disabled={pdfBusy} onClick={exportPdf}>{pdfBusy ? 'Building PDF…' : 'Export PDF'}</button>
          </div>
        )}
      </div>
      {error && <div className="error-banner">{error}</div>}

      <PhoneFilters active={[clientId, trainingId, status].filter(Boolean).length}>
      <div className="filter-bar">
        <div className="field-row">
          <label>Client</label>
          <select value={clientId} onChange={(e) => updateParam('client_id', e.target.value)}>
            <option value="">All Clients</option>
            {clients.map((c) => <option key={c.client_id} value={c.client_id}>{c.client_name}</option>)}
          </select>
        </div>
        <div className="field-row">
          <label>Employee</label>
          <LiveSearchInput placeholder="Type any part of a name..." value={employeeSearch} onSearch={(v) => updateParam('employee_search', v.trim())} delay={150} />
        </div>
        <div className="field-row">
          <label>Training</label>
          <select value={trainingId} onChange={(e) => updateParam('training_id', e.target.value)}>
            <option value="">All Trainings</option>
            {masterTrainings.map((mt) => <option key={mt.training_id} value={mt.training_id}>{mt.training_id} - {mt.training_name}</option>)}
          </select>
        </div>
        <div className="field-row">
          <label>Status</label>
          <select value={status} onChange={(e) => updateParam('status', e.target.value)}>
            <option value="">Any Status</option>
            {REPORT_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <button type="button" className="secondary" onClick={() => setSearchParams({}, { replace: true })}>Reset Filters</button>
      </div>
      </PhoneFilters>

      <div className="card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th className="sortable" onClick={() => toggleSort('full_name')}>Employee{sortIndicator('full_name')}</th>
                <th className="sortable" onClick={() => toggleSort('client_name')}>Client{sortIndicator('client_name')}</th>
                <th className="sortable" onClick={() => toggleSort('training_name')}>Training{sortIndicator('training_name')}</th>
                <th>Status</th>
                <th className="sortable" onClick={() => toggleSort('completion_date')}>Completed{sortIndicator('completion_date')}</th>
                <th>Expires</th>
                <th>Certificate</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows && sortedRows.map((r) => (
                <tr key={r.record_id}>
                  <td><Link to={`/employees/${r.employee_id}`}>{r.full_name}</Link></td>
                  <td>{r.client_name}</td>
                  <td>{r.training_id} - {r.training_name}</td>
                  <td><span className={`badge ${statusBadgeClass(r.status)}`}>{r.status}</span></td>
                  <td>{formatDate(r.completion_date)}</td>
                  <td>{formatDate(r.expiration_date)}</td>
                  <td>{r.certificate_filename ? <a href={api.getCertificateUrl(r.record_id)} target="_blank" rel="noreferrer">View</a> : '—'}</td>
                </tr>
              ))}
              {sortedRows && sortedRows.length === 0 && (
                <tr><td colSpan={7} className="empty-state">No completed trainings match these filters.</td></tr>
              )}
            </tbody>
          </table>
          {!rows && <div className="empty-state">Loading...</div>}
        </div>
      </div>
    </div>
  );
}

// Follow-ups and Trainings by Class follow a client picker (blank = all clients) - on the old
// one-page Reports they shared the Completed Trainings table's Client filter.
function ClientPickedReport({ Report }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [clients, setClients] = useState([]);
  const clientId = searchParams.get('client_id') || '';
  useEffect(() => { api.listClients().then(setClients).catch(() => {}); }, []);
  return (
    <>
      <div className="filter-bar">
        <div className="field-row">
          <label>Client</label>
          <select value={clientId} onChange={(e) => setSearchParams(e.target.value ? { client_id: e.target.value } : {}, { replace: true })}>
            <option value="">All Clients</option>
            {clients.map((c) => <option key={c.client_id} value={c.client_id}>{c.client_name}</option>)}
          </select>
        </div>
      </div>
      <Report clientId={clientId} clientName={clients.find((c) => c.client_id === clientId)?.client_name || ''} />
    </>
  );
}

// The Reports menu (Keeley, 2026-12-11: "our report page is very limited and not extremely
// useful") - every report is a tile here and opens on its own screen at /reports/<key>, instead of
// all of them stacked on one page with Completed Trainings at the bottom.
const REPORT_GROUPS = [
  {
    title: 'Clients & Employees',
    reports: [
      {
        key: 'expiring', name: 'Expiring & Expired Trainings', element: <ExpiringReport />,
        blurb: 'Who needs retraining: trainings expiring in the next 30-180 days and ones already expired, by client. Retaken trainings are left out.',
      },
      {
        key: 'gaps', name: 'Training Gaps', element: <GapsReport />,
        blurb: 'Employees missing, or out of date on, the trainings their client has marked Required - with a by-client summary.',
      },
      {
        key: 'completed', name: 'Completed Trainings', element: <CompletedTrainings />,
        blurb: 'Every training employees have completed - filter by client, employee, training or status, with certificates.',
      },
      {
        key: 'trainings-by-class', name: 'Trainings by Class', element: <ClientPickedReport Report={TrainingsByClassReport} />,
        blurb: 'Each class held between two dates with its trainees and whether their certificate is on file - the monthly client report.',
      },
    ],
  },
  {
    title: 'Classes & Trainers',
    reports: [
      {
        key: 'trainer-reviews', name: 'Trainer Reviews', element: <TrainerReviewsReport />,
        blurb: 'Every rating and comment trainees left for each trainer, by trainer or by the class they taught.',
      },
      {
        key: 'follow-ups', name: 'Follow-ups', element: <ClientPickedReport Report={FollowUpsReport} />,
        blurb: 'Trainee notes on the training material and notes trainers left when closing out a class.',
      },
    ],
  },
];
const REPORTS = Object.fromEntries(REPORT_GROUPS.flatMap((g) => g.reports).map((r) => [r.key, r]));

function ReportsMenu() {
  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Reports</h1>
          <p className="page-subtitle">Pick a report. Each one has its own filters and downloads as a PDF or CSV.</p>
        </div>
      </div>
      {REPORT_GROUPS.map((g) => (
        <section key={g.title} style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 15, margin: '0 0 10px' }}>{g.title}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {g.reports.map((r) => (
              <Link key={r.key} to={`/reports/${r.key}`} className="card" style={{ margin: 0, display: 'block', textDecoration: 'none', color: 'inherit', borderTop: '3px solid var(--esr-green, #026754)' }}>
                <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--esr-green, #026754)', marginBottom: 6 }}>{r.name}</div>
                <div className="page-subtitle" style={{ margin: 0, fontSize: 13 }}>{r.blurb}</div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function Reports() {
  const { report } = useParams();
  const location = useLocation();
  // Old links (e.g. the client page's "Generate Report" -> /reports?client_id=...) meant the
  // Completed Trainings table, which used to be the whole page.
  if (!report && location.search) return <Navigate to={`/reports/completed${location.search}`} replace />;
  if (!report) return <ReportsMenu />;
  const r = REPORTS[report];
  if (!r) return <Navigate to="/reports" replace />;
  return (
    <div>
      <BackButton fallback="/reports" fallbackLabel="All reports" style={{ display: 'inline-block', marginBottom: 8, fontSize: 13 }} />
      {r.element}
    </div>
  );
}
