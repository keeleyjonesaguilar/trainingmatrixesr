// Expiring & Expired (Keeley, 2026-12-11: "even expired trainings for clients employees" - the
// first report of the Reports menu). For each active employee and training, their LATEST record
// (the same one the matrix shows): it's "Expiring Soon" when that record expires within the next
// N days, "Expired" when it already has. Someone who retook a training never shows up, because
// their latest record is the new one (Keeley, same day: "the expired lists need to not include
// past expired things if they have done the same training again and it's valid"). Skips inactive employees, internal clients, inactive
// trainings, and expired gaps the office chose to ignore on the matrix.
const { dbAll } = require('../db');
const { easternToday } = require('./dates');

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (ymd) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / DAY_MS;

const WINDOWS = [30, 60, 90, 180];
const EXPIRED_WITHIN = [90, 365]; // blank = any time

function expiringFilters(q = {}) {
  const days = WINDOWS.includes(Number(q.days)) ? Number(q.days) : 60;
  const show = ['expiring', 'expired'].includes(q.show) ? q.show : 'both';
  const expiredWithin = EXPIRED_WITHIN.includes(Number(q.expired_within)) ? Number(q.expired_within) : null;
  return {
    clientId: q.client_id || '', trainingId: q.training_id || '', days, show, expiredWithin,
  };
}

// "Expires in 12 days" / "Expired today" / "Expired 45 days ago" / "Expired 5 months ago" /
// "Expired 2 years ago" - days only while it's recent enough for days to mean something.
function whenText(daysLeft) {
  // Expired ON its expiration date, same as the matrix (statusEngine: today >= expiration).
  if (daysLeft === 0) return 'Expired today';
  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (daysLeft > 0) return `Expires in ${plural(daysLeft, 'day')}`;
  const ago = -daysLeft;
  if (ago <= 60) return `Expired ${plural(ago, 'day')} ago`;
  if (ago < 730) return `Expired ${plural(Math.round(ago / 30.44), 'month')} ago`;
  return `Expired ${plural(Math.floor(ago / 365.25), 'year')} ago`;
}

async function expiringTrainings(filters) {
  const { clientId, trainingId, days, show, expiredWithin } = filters;
  const today = easternToday();
  const todayN = dayNumber(today);
  const clauses = ['e.active = 1', 'c.is_internal = 0', 'm.active = 1'];
  const params = [];
  if (clientId) { clauses.push('e.client_id = ?'); params.push(clientId); }
  if (trainingId) { clauses.push('r.training_id = ?'); params.push(trainingId); }
  const rows = await dbAll(
    `WITH latest AS (
       SELECT DISTINCT ON (employee_id, training_id) *
       FROM employee_training_records
       WHERE is_active_record = 1 AND is_inactive = 0 AND completion_date IS NOT NULL
       ORDER BY employee_id, training_id, completion_date DESC, insert_seq DESC
     )
     SELECT r.record_id, r.employee_id, e.full_name, e.client_id, c.client_name, r.training_id, m.training_name,
            r.completion_date, r.expiration_date, r.certificate_filename,
            (g.employee_id IS NOT NULL) AS ignored
     FROM latest r
     JOIN employees e ON e.employee_id = r.employee_id
     JOIN clients c ON c.client_id = e.client_id
     JOIN master_trainings m ON m.training_id = r.training_id
     LEFT JOIN ignored_compliance_gaps g ON g.employee_id = r.employee_id AND g.training_id = r.training_id
     WHERE r.expiration_date IS NOT NULL AND ${clauses.join(' AND ')}`,
    params
  );
  const out = [];
  for (const r of rows) {
    const exp = String(r.expiration_date).slice(0, 10);
    const daysLeft = dayNumber(exp) - todayN;
    const expired = daysLeft <= 0;
    if (expired) {
      if (show === 'expiring' || r.ignored) continue; // eslint-disable-line no-continue
      if (expiredWithin && -daysLeft > expiredWithin) continue; // eslint-disable-line no-continue
    } else {
      if (show === 'expired' || daysLeft > days) continue; // eslint-disable-line no-continue
    }
    out.push({
      record_id: r.record_id,
      employee_id: r.employee_id,
      full_name: r.full_name,
      client_id: r.client_id,
      client_name: r.client_name,
      training_id: r.training_id,
      training_name: r.training_name,
      completion_date: String(r.completion_date).slice(0, 10),
      expiration_date: exp,
      has_certificate: Boolean(r.certificate_filename),
      days_left: daysLeft,
      status: expired ? 'Expired' : 'Expiring Soon',
      when: whenText(daysLeft),
    });
  }
  // Client A-Z; within a client, what's about to expire first (soonest at the top), then what
  // has expired (most recent first, so years-old ones sink to the bottom); then name.
  out.sort((a, b) => a.client_name.localeCompare(b.client_name)
    || (a.days_left <= 0) - (b.days_left <= 0)
    || (a.days_left > 0 ? a.days_left - b.days_left : b.days_left - a.days_left)
    || a.full_name.localeCompare(b.full_name));
  return { today, rows: out };
}

module.exports = { expiringFilters, expiringTrainings, WINDOWS };
