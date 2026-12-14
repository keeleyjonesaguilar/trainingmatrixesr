// Training Gaps (Keeley, 2026-12-14: "Client training gaps" from the Reports list). For every
// active employee, each training their client has marked Required on the client's Training
// Requirements that they don't have a current completion of - the same status the matrix shows
// (repo.computeCellFromLookups), so the two always agree:
//   Missing  - nothing on file
//   Expired  - their latest completion has expired (a retake that's current is not a gap)
//   No date  - a record with no completion date (matrix "Pending Review")
// Gaps the office ignored on the matrix are left out. Clients with no Required trainings can't
// have gaps, so they're listed separately for the office to set up.
const { dbAll } = require('../db');
const repo = require('./repo');
const { easternToday } = require('./dates');

const GAP_LABELS = { Missing: 'Missing', Expired: 'Expired', 'Pending Review': 'No date on file' };

function gapFilters(q = {}) {
  return {
    clientId: q.client_id || '',
    trainingId: q.training_id || '',
    type: ['missing', 'expired'].includes(q.type) ? q.type : 'all',
  };
}

async function trainingGaps({ clientId = '', trainingId = '', type = 'all' } = {}) {
  const today = easternToday();
  const clientWhere = clientId ? ' AND c.client_id = ?' : '';
  const clientParams = clientId ? [clientId] : [];

  const [requirements, employees, masters] = await Promise.all([
    dbAll(
      `SELECT r.* FROM client_training_requirements r JOIN clients c ON c.client_id = r.client_id
       JOIN master_trainings m ON m.training_id = r.training_id
       WHERE r.requirement_status = 'Required' AND c.is_internal = 0 AND m.active = 1${clientWhere}`,
      clientParams
    ),
    dbAll(
      `SELECT e.employee_id, e.full_name, e.client_id, c.client_name FROM employees e JOIN clients c ON c.client_id = e.client_id
       WHERE e.active = 1 AND c.is_internal = 0${clientWhere} ORDER BY c.client_name, e.full_name`,
      clientParams
    ),
    repo.listMasterTrainings(),
  ]);
  const masterById = new Map(masters.map((m) => [m.training_id, m]));
  const requiredByClient = new Map();
  for (const r of requirements) {
    if (!requiredByClient.has(r.client_id)) requiredByClient.set(r.client_id, []);
    requiredByClient.get(r.client_id).push(r.training_id);
  }

  const covered = employees.filter((e) => requiredByClient.has(e.client_id));
  const { requirementMap, recordMap, ignoredSet } = await repo.loadCellLookups(
    covered.map((e) => e.employee_id), [...requiredByClient.keys()]
  );

  const gaps = [];
  const clients = new Map(); // client_id -> summary
  for (const e of employees) {
    if (!clients.has(e.client_id)) {
      clients.set(e.client_id, {
        client_id: e.client_id, client_name: e.client_name, required: (requiredByClient.get(e.client_id) || []).length,
        employees: 0, employees_complete: 0, missing: 0, expired: 0, no_date: 0,
      });
    }
    const summary = clients.get(e.client_id);
    summary.employees += 1;
    const required = requiredByClient.get(e.client_id);
    if (!required) continue; // eslint-disable-line no-continue
    let personGaps = 0;
    for (const tid of required) {
      const cell = repo.computeCellFromLookups({
        employeeId: e.employee_id, clientId: e.client_id, trainingId: tid, masterTraining: masterById.get(tid),
        requirementMap, recordMap, ignoredSet, today,
      });
      if (!GAP_LABELS[cell.status]) continue; // eslint-disable-line no-continue
      personGaps += 1;
      if (cell.status === 'Missing') summary.missing += 1;
      else if (cell.status === 'Expired') summary.expired += 1;
      else summary.no_date += 1;
      if (trainingId && tid !== trainingId) continue; // eslint-disable-line no-continue
      if (type === 'missing' && cell.status !== 'Missing') continue; // eslint-disable-line no-continue
      if (type === 'expired' && cell.status !== 'Expired') continue; // eslint-disable-line no-continue
      const m = masterById.get(tid);
      gaps.push({
        employee_id: e.employee_id,
        full_name: e.full_name,
        client_id: e.client_id,
        client_name: e.client_name,
        training_id: tid,
        training_name: m ? m.training_name : tid,
        gap: GAP_LABELS[cell.status],
        last_completed: cell.record && cell.record.completion_date ? String(cell.record.completion_date).slice(0, 10) : '',
        expired_on: cell.status === 'Expired' && cell.expirationDate ? String(cell.expirationDate).slice(0, 10) : '',
      });
    }
    if (!personGaps) summary.employees_complete += 1;
  }

  const summaries = [...clients.values()].sort((a, b) => a.client_name.localeCompare(b.client_name));
  return {
    today,
    gaps, // already client A-Z, then employee A-Z (employees query order), then the client's Required order
    clients: summaries.filter((c) => c.required),
    clients_without_requirements: summaries.filter((c) => !c.required).map(({ client_id, client_name, employees: n }) => ({ client_id, client_name, employees: n })),
  };
}

// For the client page's "Suggest from training history": every active training at least one of
// the client's active employees has completed, with how many of them have it.
async function requirementSuggestions(clientId) {
  const rows = await dbAll(
    `WITH emp AS (SELECT employee_id FROM employees WHERE client_id = ? AND active = 1)
     SELECT m.training_id, m.training_name, COUNT(DISTINCT r.employee_id) AS have,
            (SELECT COUNT(*) FROM emp) AS employees
     FROM employee_training_records r
     JOIN emp ON emp.employee_id = r.employee_id
     JOIN master_trainings m ON m.training_id = r.training_id
     WHERE r.is_active_record = 1 AND r.is_inactive = 0 AND r.completion_date IS NOT NULL AND m.active = 1
     GROUP BY m.training_id, m.training_name`,
    [clientId]
  );
  return rows
    .map((r) => ({ ...r, have: Number(r.have), employees: Number(r.employees), pct: r.employees ? Math.round((100 * r.have) / r.employees) : 0 }))
    .sort((a, b) => b.pct - a.pct || a.training_id.localeCompare(b.training_id));
}

module.exports = { gapFilters, trainingGaps, requirementSuggestions };
