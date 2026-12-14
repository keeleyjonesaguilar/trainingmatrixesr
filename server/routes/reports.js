// Reports (rebuilt 2026-08-18 per Keeley's request): a single, unified report of trainings
// employees have actually completed. The original 5-tab report system (Client Compliance,
// Employee Training, Training Compliance, Expiring Soon, Client Exceptions) is gone, along with
// the Missing/Not Applicable/etc. summary tiles that came with it - this follows the same
// "completion tracking, not compliance framing" philosophy already applied to Matrix.jsx and
// EmployeeDetail.jsx (Phase 6). If a training hasn't been completed, it never shows up here at
// all - there's no "Missing" row to report on.
const express = require('express');
const { dbAll } = require('../db');
const { logActivity } = require('../lib/activityLog');
const { parseTimestamp, easternToday } = require('../lib/dates');
const {
  GREEN, GOLD_INK, NAVY, RED, usDate, startReport, drawTiles, drawSectionHeading, drawTable, finishReport, sendAs, safeFilePart,
} = require('../lib/reportPdf');
const monthly = require('../lib/monthlyClientReport');

const router = express.Router();

// Logs a CSV report download from the client (this page, the Employees Matrix, or a client's
// Compliance Overview) - every one of those builds its CSV entirely client-side from data
// already loaded, so this endpoint has no other purpose than recording that someone did it
// (Keeley's request, 2026-09-18).
router.post('/log-download', async (req, res) => {
  const { report_name, details } = req.body || {};
  if (!report_name) return res.status(400).json({ error: 'report_name is required' });
  logActivity({
    actor: req.user, action: 'report_downloaded', entityType: 'report', entityLabel: report_name, details, req,
  });
  res.json({ ok: true });
});

router.get('/completed-trainings', async (req, res) => {
  const { client_id, employee_id, training_id, status } = req.query;

  // is_active_record = 1 excludes only a record superseded by an old merge from before Keeley
  // asked to stop treating repeat completions as duplicates - every completion made since then
  // is its own row and stays active. completion_date IS NOT NULL is what "completed" means: a
  // record with no completion date
  // on file (e.g. an unresolved "YES" from an import, still Pending Review) isn't a confirmed
  // completion yet, so it's excluded rather than shown as an ambiguous row.
  const clauses = ['r.completion_date IS NOT NULL', 'r.is_active_record = 1', 'r.is_inactive = 0', 'c.is_internal = 0'];
  const params = [];
  if (client_id) { clauses.push('r.client_id = ?'); params.push(client_id); }
  if (employee_id) { clauses.push('r.employee_id = ?'); params.push(employee_id); }
  if (training_id) { clauses.push('r.training_id = ?'); params.push(training_id); }
  // Status filter (Keeley's request, 2026-09-21) - e.g. isolate just Expired trainings for a
  // report. Every completed row already has a status, so this is a plain equality match, same
  // as the Employees/Client Compliance pages' own status filter.
  // An expired record the employee has since retaken shows as "Renewed" (Keeley, 2026-11-05: a
  // client read Advance Concrete's fit-test report and thought 9/16/26 retests were still expired
  // because each person's old 6/6/2025 row said Expired, pages away from the new one). Only the
  // report label changes - the stored status and the matrix (latest record wins) are untouched.
  const statusExpr = `CASE WHEN r.status = 'Expired' AND EXISTS (
      SELECT 1 FROM employee_training_records n
      WHERE n.employee_id = r.employee_id AND n.training_id = r.training_id
        AND n.is_active_record = 1 AND n.is_inactive = 0
        AND n.completion_date > r.completion_date
    ) THEN 'Renewed' ELSE r.status END`;
  if (status) { clauses.push(`(${statusExpr}) = ?`); params.push(status); }

  const rows = await dbAll(
    `SELECT r.record_id, r.employee_id, e.full_name, r.client_id, c.client_name,
            r.training_id, m.training_name, r.completion_date, r.expiration_date, ${statusExpr} AS status,
            r.certificate_filename
     FROM employee_training_records r
     JOIN employees e ON e.employee_id = r.employee_id
     JOIN clients c ON c.client_id = r.client_id
     JOIN master_trainings m ON m.training_id = r.training_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY r.completion_date DESC`,
    params
  );

  res.json({ rows });
});

// Follow-ups (Keeley's request, 2026-11-10: "I need to see those quickly"): trainees' feedback
// notes on the training material (and old "need additional training: Yes" answers), and every note a trainer left when
// closing out a class or signing off a day of a multi-day course. Newest class first; optional
// client and class-date (From/To) filters. Read-only - each row links back to its session.
router.get('/follow-ups', async (req, res) => {
  const { client_id, from, to } = req.query;
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const clauses = [];
  const params = [];
  if (client_id) { clauses.push('ts.client_id = ?'); params.push(client_id); }
  if (isDate(from)) { clauses.push('ts.session_date >= ?'); params.push(from); }
  if (isDate(to)) { clauses.push('ts.session_date <= ?'); params.push(to); }
  const where = clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
  const trainingsSql = `(SELECT STRING_AGG(sat.training_type_label, ', ' ORDER BY sat.training_type_label)
                         FROM session_additional_trainings sat WHERE sat.session_id = ts.session_id)`;

  // Trainees' notes on the training material (2026-11-13: where they ask for more training now),
  // plus the "Yes" answers to the old "need additional training?" question from before it was
  // removed, so those stay findable.
  const requests = await dbAll(
    `SELECT sf.feedback_id, TRIM(COALESCE(sf.contact_name, '')) AS name, sf.submitted_at,
            TRIM(COALESCE(sf.material_notes, '')) AS note, sf.needs_additional_training,
            ts.session_id, ts.session_date, ts.training_type_label, ${trainingsSql} AS more_trainings,
            ts.trainer_name, c.client_id, c.client_name
     FROM session_feedback sf
     JOIN training_sessions ts ON ts.session_id = sf.session_id
     JOIN clients c ON c.client_id = ts.client_id
     WHERE (sf.needs_additional_training = 'yes' OR TRIM(COALESCE(sf.material_notes, '')) <> '')${where}
     ORDER BY ts.session_date DESC, sf.submitted_at DESC`,
    params
  );

  // A one-day class's close-out note, plus each multi-day course day's sign-off note.
  const notes = await dbAll(
    `SELECT * FROM (
       SELECT ts.session_id || ':0' AS note_id, ts.session_id, ts.session_date, ts.session_date AS note_date, 0 AS day_number,
              COALESCE(NULLIF(ts.trainer_signed_name, ''), ts.trainer_name) AS trainer, ts.trainer_close_notes AS note,
              ts.training_type_label, ${trainingsSql} AS more_trainings, c.client_id, c.client_name
       FROM training_sessions ts
       JOIN clients c ON c.client_id = ts.client_id
       WHERE TRIM(COALESCE(ts.trainer_close_notes, '')) <> ''
         AND NOT EXISTS (SELECT 1 FROM session_days d WHERE d.session_id = ts.session_id)${where}
       UNION ALL
       SELECT d.id, ts.session_id, ts.session_date,
              COALESCE(NULLIF(ts.day_dates::jsonb ->> (d.day_number - 1), ''), ts.session_date), d.day_number,
              COALESCE(NULLIF(d.signed_trainer_name, ''), d.assigned_trainer_name, ts.trainer_name), d.trainer_notes,
              ts.training_type_label, ${trainingsSql}, c.client_id, c.client_name
       FROM session_days d
       JOIN training_sessions ts ON ts.session_id = d.session_id
       JOIN clients c ON c.client_id = ts.client_id
       WHERE TRIM(COALESCE(d.trainer_notes, '')) <> ''${where}
     ) n
     ORDER BY n.note_date DESC, n.day_number DESC`,
    [...params, ...params]
  );

  res.json({ requests, notes });
});

// PDF version of a report page's table (Keeley's request, 2026-10-27) - the Reports page, the
// Employees list and a client's Compliance Overview each send the exact rows they'd put in their
// CSV (already filtered on screen), and this lays them out in the ESR report style. With
// group_by set, rows are listed under one heading per value of that field (e.g. per employee).
router.post('/table.pdf', async (req, res) => {
  const { report_name, title, sub_lines, columns, rows, group_by, file_name } = req.body || {};
  if (!title || !Array.isArray(columns) || !columns.length || !Array.isArray(rows)) {
    return res.status(400).json({ error: 'title, columns and rows are required' });
  }
  if (rows.length > 25000) return res.status(400).json({ error: 'Too many rows for one PDF - narrow the filters first' });
  logActivity({
    actor: req.user, action: 'report_downloaded', entityType: 'report', entityLabel: report_name || title, details: `PDF · ${rows.length} row(s)`, req,
  });

  const statuses = rows.map((r) => r.status);
  const tiles = [['Records', rows.length, NAVY]];
  if (rows.some((r) => r.employee)) tiles.push(['Employees', new Set(rows.map((r) => (group_by && r[group_by]) || r.employee)).size, NAVY]);
  if (statuses.some(Boolean)) {
    tiles.push(['Current', statuses.filter((s) => s === 'Current' || s === 'No Expiration').length, GREEN]);
    tiles.push(['Expired', statuses.filter((s) => s === 'Expired').length, RED]);
  }

  // The page sends the same name it gives the CSV (lib/csv.js reportFileName) so both match.
  sendAs(res, `${safeFilePart(file_name) || `${safeFilePart(title)} - ${easternToday()}`}.pdf`, 'application/pdf');
  const ctx = startReport(res, {
    label: 'Training Report', title, subLines: Array.isArray(sub_lines) ? sub_lines.map(String) : [], landscape: columns.length > 6,
  });
  drawTiles(ctx, tiles);
  if (group_by) {
    const shown = columns.filter((c) => c.key !== group_by);
    const groups = new Map();
    for (const r of rows) {
      const key = r[group_by] || '—';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    if (!groups.size) drawTable(ctx, shown, [], { emptyText: 'No records match these filters.' });
    for (const [key, groupRows] of groups) {
      drawSectionHeading(ctx, key);
      drawTable(ctx, shown, groupRows);
    }
  } else {
    drawTable(ctx, columns, rows, { emptyText: 'No records match these filters.' });
  }
  finishReport(ctx, title);
});

// Training Report for one client, for a month or any From/To range (Keeley's requests, 2026-10-27
// and 10-28) - lib/monthlyClientReport.js.
router.get('/monthly-client.:format(csv|pdf)', async (req, res) => {
  const { month, from, to } = req.query;
  const data = await monthly.monthlyReportData(req.query.client_id, { month, from, to });
  if (data.error) return res.status(data.notFound ? 404 : 400).json({ error: data.error });
  logActivity({
    actor: req.user, action: 'report_downloaded', entityType: 'report', entityLabel: `${data.client.client_name} Training Report`,
    details: `${data.periodLabel} · ${req.params.format.toUpperCase()}`, req,
  });
  sendAs(res, `${monthly.fileBase(data)}.${req.params.format}`, req.params.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf');
  if (req.params.format === 'csv') res.send(monthly.toCsv(data));
  else monthly.writePdf(data, res);
});

// Trainer Reviews (Keeley's request, 2026-12-02: "export all reviews for each trainer") - every
// trainee rating and comment, grouped by trainer, from the Reports card or a trainer's profile.
// Query: trainer_id (blank = every trainer), from/to (class date), comments_only=1.
// JSON for the card's table; .csv / .pdf for the downloads.
// by_class=1 splits each trainer's reviews into a section per class they taught; session_id = one
// class; training = one training (label) - Keeley, 2026-12-11: "export trainer reviews by class".
const { trainerReviews, summarizeTrainerReviews, summarizeReviewsByClass } = require('../lib/sessionFeedback');

// submitted_at is stored as zoneless UTC text - show the Eastern calendar date it was left on.
function submittedOn(v) {
  const d = parseTimestamp(v);
  return Number.isNaN(d.getTime()) ? '' : usDate(easternToday(d));
}

function reviewFilters(q) {
  return {
    trainerId: q.trainer_id || '',
    from: q.from || '',
    to: q.to || '',
    sessionId: q.session_id || '',
    training: q.training || '',
    commentsOnly: q.comments_only === '1',
    byClass: q.by_class === '1' || Boolean(q.session_id),
  };
}

function reviewPeriod({ from, to, sessionId, training }) {
  if (sessionId) return 'Every review trainees left for this class';
  const dates = (!from && !to) ? 'All dates' : `Class dates: ${from ? usDate(from) : 'any'} to ${to ? usDate(to) : 'any'}`;
  return training ? `${training}  ·  ${dates}` : dates;
}

// "OSHA 10 - Honeycutt - 12/05/2026", for a class's heading and a one-class file name.
const classLabel = (c) => [c.training_type_label, c.client_name, usDate(c.session_date)].filter(Boolean).join(' - ');

const stars = (v) => (v === null || v === undefined ? '' : `${Number(v).toFixed(v % 1 ? 1 : 0)} / 5`);
const avgText = (v) => (v === null ? '—' : v.toFixed(2));

router.get('/trainer-reviews', async (req, res) => {
  res.json({ rows: await trainerReviews(reviewFilters(req.query)) });
});

router.get('/trainer-reviews.:format(csv|pdf)', async (req, res) => {
  const filters = reviewFilters(req.query);
  const rows = await trainerReviews(filters);
  const groups = summarizeTrainerReviews(rows);
  const oneTrainer = filters.trainerId ? (groups[0]?.trainer_name || 'Trainer') : '';
  const oneClass = filters.sessionId && rows[0] ? classLabel(rows[0]) : '';
  const title = [oneTrainer, oneClass, filters.byClass && !oneClass ? 'Trainer Reviews by Class' : 'Trainer Reviews'].filter(Boolean).join(' - ');
  const period = reviewPeriod(filters);
  logActivity({
    actor: req.user, action: 'report_downloaded', entityType: 'report', entityLabel: title,
    details: `${req.params.format.toUpperCase()} · ${rows.length} review(s) · ${period}${filters.commentsOnly ? ' · comments only' : ''}`, req,
  });
  const fileBase = `${safeFilePart(title)} - ${easternToday()}`;

  if (req.params.format === 'csv') {
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Trainer', 'Class Date', 'Client', 'Training', 'Trainer Rating', 'Training Rating', 'Comment', 'Comment (original language)', 'Submitted'];
    const lines = rows.map((r) => [
      r.trainer_name, usDate(r.session_date), r.client_name, r.training_type_label,
      r.trainer_rating ?? '', r.effectiveness_rating ?? '', r.comment, r.comment_original && r.comment_original !== r.comment ? r.comment_original : '',
      submittedOn(r.submitted_at),
    ].map(escape).join(','));
    sendAs(res, `${fileBase}.csv`, 'text/csv; charset=utf-8');
    // BOM so Excel opens accented names correctly.
    return res.send(`﻿${[header.map(escape).join(','), ...lines].join('\r\n')}`);
  }

  sendAs(res, `${fileBase}.pdf`, 'application/pdf');
  const ctx = startReport(res, {
    label: 'Trainer Reviews',
    title,
    landscape: true,
    subLines: [
      period + (filters.commentsOnly ? '  ·  Reviews with comments only' : ''),
      'Trainee feedback is anonymous. Ratings are out of 5: Trainer = how the trainee rated the trainer, Training = how effective they found the training.',
    ],
  });
  const allRatings = rows.map((r) => r.trainer_rating).filter((v) => v !== null);
  drawTiles(ctx, [
    ...(oneTrainer ? [] : [['Trainers', groups.length, NAVY]]),
    ['Reviews', rows.length, NAVY],
    ['Avg trainer rating', allRatings.length ? (allRatings.reduce((a, b) => a + b, 0) / allRatings.length).toFixed(2) : '—', GREEN],
    ['Comments', rows.filter((r) => r.comment).length, GOLD_INK],
  ]);
  const columns = [
    { key: 'date', label: 'Class Date', weight: 0.85 },
    { key: 'training', label: 'Training', weight: 2.1 },
    { key: 'client', label: 'Client', weight: 1.5 },
    { key: 'rating', label: 'Trainer', weight: 0.6, bold: true },
    { key: 'effectiveness', label: 'Training', weight: 0.6 },
    { key: 'comment', label: 'Comment', weight: 4 },
  ];
  const totals = (g) => `Avg trainer rating ${avgText(g.avg_rating)}  ·  Avg training rating ${avgText(g.avg_effectiveness)}  ·  ${g.comment_count} comment(s)`;
  if (!groups.length) drawTable(ctx, columns, [], { emptyText: 'No reviews match these filters.' });
  if (filters.byClass) {
    // A section per class each trainer taught; the class is in the heading, so the table drops
    // the date/training/client columns and shows when each review was left instead.
    const classColumns = [
      { key: 'rating', label: 'Trainer', weight: 0.6, bold: true },
      { key: 'effectiveness', label: 'Training', weight: 0.6 },
      { key: 'comment', label: 'Comment', weight: 6 },
      { key: 'submitted', label: 'Submitted', weight: 0.85 },
    ];
    for (const g of groups) {
      for (const c of summarizeReviewsByClass(g.rows)) {
        // One class (the class page's export): the class is already the title, so each
        // section is just the trainer.
        let heading = `${g.trainer_name}  ·  ${classLabel(c)}`;
        if (oneClass) heading = g.trainer_name;
        else if (oneTrainer) heading = classLabel(c);
        drawSectionHeading(ctx, heading, `${c.count} review(s)  ·  ${totals(c)}`);
        drawTable(ctx, classColumns, c.rows.map((r) => ({
          rating: stars(r.trainer_rating),
          effectiveness: stars(r.effectiveness_rating),
          comment: r.comment || '',
          submitted: submittedOn(r.submitted_at),
        })));
      }
    }
    return finishReport(ctx, title);
  }
  for (const g of groups) {
    if (!oneTrainer) {
      drawSectionHeading(ctx, g.trainer_name, `${g.count} review(s) over ${g.classes} class(es)  ·  ${totals(g)}`);
    }
    drawTable(ctx, columns, g.rows.map((r) => ({
      date: usDate(r.session_date),
      training: r.training_type_label || '',
      client: r.client_name || '',
      rating: stars(r.trainer_rating),
      effectiveness: stars(r.effectiveness_rating),
      comment: r.comment || '',
    })));
  }
  finishReport(ctx, title);
});

// Expiring & Expired (Keeley, 2026-12-11) - lib/expiringReport.js. Query: client_id,
// training_id, days (30/60/90/180 ahead), show (both/expiring/expired), expired_within (90/365).
const { expiringFilters, expiringTrainings } = require('../lib/expiringReport');

function expiringDescription(f, clientName, trainingLabel) {
  const what = { both: `Expiring in the next ${f.days} days, and expired`, expiring: `Expiring in the next ${f.days} days`, expired: 'Expired' }[f.show];
  const since = f.show !== 'expiring' ? { 90: ' (expired in the last 90 days)', 365: ' (expired in the last year)' }[f.expiredWithin] || '' : '';
  return [clientName ? `Client: ${clientName}` : 'All clients', trainingLabel && `Training: ${trainingLabel}`, `${what}${since}`]
    .filter(Boolean).join('  ·  ');
}

router.get('/expiring', async (req, res) => {
  res.json(await expiringTrainings(expiringFilters(req.query)));
});

router.get('/expiring.:format(csv|pdf)', async (req, res) => {
  const f = expiringFilters(req.query);
  const { rows } = await expiringTrainings(f);
  const clientName = f.clientId ? (rows[0]?.client_name || (await dbAll('SELECT client_name FROM clients WHERE client_id = ?', [f.clientId]))[0]?.client_name || '') : '';
  const training = f.trainingId ? (await dbAll('SELECT training_id, training_name FROM master_trainings WHERE training_id = ?', [f.trainingId]))[0] : null;
  const trainingLabel = training ? `${training.training_id} - ${training.training_name}` : '';
  const reportName = { both: 'Expiring & Expired Trainings', expiring: 'Expiring Trainings', expired: 'Expired Trainings' }[f.show];
  const title = clientName ? `${clientName} - ${reportName}` : reportName;
  const description = expiringDescription(f, clientName, trainingLabel);
  logActivity({
    actor: req.user, action: 'report_downloaded', entityType: 'report', entityLabel: title,
    details: `${req.params.format.toUpperCase()} · ${rows.length} row(s) · ${description}`, req,
  });
  const fileBase = `${safeFilePart(title)} - ${easternToday()}`;

  if (req.params.format === 'csv') {
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Employee', 'Client', 'Training', 'Status', 'Last Completed', 'Expires', 'When', 'Certificate on file'];
    const lines = rows.map((r) => [
      r.full_name, r.client_name, `${r.training_id} - ${r.training_name}`, r.status, usDate(r.completion_date), usDate(r.expiration_date), r.when,
      r.has_certificate ? 'Yes' : 'No',
    ].map(escape).join(','));
    sendAs(res, `${fileBase}.csv`, 'text/csv; charset=utf-8');
    return res.send(`﻿${[header.map(escape).join(','), ...lines].join('\r\n')}`);
  }

  sendAs(res, `${fileBase}.pdf`, 'application/pdf');
  const ctx = startReport(res, {
    label: 'Expiring & Expired', title, landscape: true,
    subLines: [description, 'Each employee\'s most recent completion of each training. Anyone who has retaken a training is not listed. Inactive employees are left out.'],
  });
  const expiredCount = rows.filter((r) => r.status === 'Expired').length;
  drawTiles(ctx, [
    ...(f.show !== 'expired' ? [[`Expiring in ${f.days} days`, rows.length - expiredCount, GOLD_INK]] : []),
    ...(f.show !== 'expiring' ? [['Expired', expiredCount, RED]] : []),
    ['Employees', new Set(rows.map((r) => r.employee_id)).size, NAVY],
  ]);
  const columns = [
    { key: 'employee', label: 'Employee', weight: 1.6, bold: true },
    { key: 'training', label: 'Training', weight: 2.6 },
    { key: 'status', label: 'Status', weight: 1 },
    { key: 'completed', label: 'Last Completed', weight: 1 },
    { key: 'expires', label: 'Expires', weight: 0.9 },
    { key: 'when', label: 'When', weight: 1.3 },
  ];
  const toRow = (r) => ({
    employee: r.full_name, training: `${r.training_id} - ${r.training_name}`, status: r.status,
    completed: usDate(r.completion_date), expires: usDate(r.expiration_date), when: r.when,
  });
  if (!rows.length) drawTable(ctx, columns, [], { emptyText: 'Nothing expiring or expired for these filters.' });
  else if (f.clientId) drawTable(ctx, columns, rows.map(toRow));
  else {
    // All clients: a section per client.
    const byClient = new Map();
    for (const r of rows) {
      if (!byClient.has(r.client_name)) byClient.set(r.client_name, []);
      byClient.get(r.client_name).push(r);
    }
    for (const [name, list] of byClient) {
      const exp = list.filter((r) => r.status === 'Expired').length;
      drawSectionHeading(ctx, name, `${list.length - exp} expiring  ·  ${exp} expired  ·  ${new Set(list.map((r) => r.employee_id)).size} employee(s)`);
      drawTable(ctx, columns, list.map(toRow));
    }
  }
  return finishReport(ctx, title);
});

// Training Gaps (Keeley, 2026-12-14) - lib/trainingGaps.js. Query: client_id, training_id,
// type (all/missing/expired). Built on each client's Required trainings.
const { gapFilters, trainingGaps } = require('../lib/trainingGaps');

router.get('/gaps', async (req, res) => {
  res.json(await trainingGaps(gapFilters(req.query)));
});

router.get('/gaps.:format(csv|pdf)', async (req, res) => {
  const f = gapFilters(req.query);
  const data = await trainingGaps(f);
  const { gaps } = data;
  const clientName = f.clientId ? (data.clients[0]?.client_name || data.clients_without_requirements[0]?.client_name || '') : '';
  const training = f.trainingId ? (await dbAll('SELECT training_id, training_name FROM master_trainings WHERE training_id = ?', [f.trainingId]))[0] : null;
  const reportName = 'Training Gaps';
  const title = clientName ? `${clientName} - ${reportName}` : reportName;
  const description = [
    clientName ? `Client: ${clientName}` : 'All clients',
    training && `Training: ${training.training_id} - ${training.training_name}`,
    { all: 'Missing, expired, and no date on file', missing: 'Missing only', expired: 'Expired only' }[f.type],
  ].filter(Boolean).join('  ·  ');
  logActivity({
    actor: req.user, action: 'report_downloaded', entityType: 'report', entityLabel: title,
    details: `${req.params.format.toUpperCase()} · ${gaps.length} gap(s) · ${description}`, req,
  });
  const fileBase = `${safeFilePart(title)} - ${easternToday()}`;

  if (req.params.format === 'csv') {
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Employee', 'Client', 'Required Training', 'Gap', 'Last Completed', 'Expired On'];
    const lines = gaps.map((g) => [
      g.full_name, g.client_name, `${g.training_id} - ${g.training_name}`, g.gap, usDate(g.last_completed), usDate(g.expired_on),
    ].map(escape).join(','));
    sendAs(res, `${fileBase}.csv`, 'text/csv; charset=utf-8');
    return res.send(`﻿${[header.map(escape).join(','), ...lines].join('\r\n')}`);
  }

  sendAs(res, `${fileBase}.pdf`, 'application/pdf');
  const ctx = startReport(res, {
    label: 'Training Gaps', title, landscape: true,
    subLines: [description, 'Trainings each client has marked Required that an active employee has no current completion of. A training retaken and current again is not a gap.'],
  });
  const clientsWithReqs = data.clients;
  const people = clientsWithReqs.reduce((n, c) => n + c.employees, 0);
  const complete = clientsWithReqs.reduce((n, c) => n + c.employees_complete, 0);
  drawTiles(ctx, [
    ['Gaps', gaps.length, RED],
    ['Employees with gaps', new Set(gaps.map((g) => g.employee_id)).size, GOLD_INK],
    ['Fully up to date', `${complete} of ${people}`, GREEN],
  ]);
  const columns = [
    { key: 'employee', label: 'Employee', weight: 1.7, bold: true },
    { key: 'training', label: 'Required Training', weight: 2.8 },
    { key: 'status', label: 'Gap', weight: 1.1 }, // 'status' key = colored cell (lib/reportPdf.js)
    { key: 'completed', label: 'Last Completed', weight: 1 },
    { key: 'expired', label: 'Expired On', weight: 1 },
  ];
  const toRow = (g) => ({
    employee: g.full_name, training: `${g.training_id} - ${g.training_name}`, status: g.gap,
    completed: usDate(g.last_completed) || '—', expired: usDate(g.expired_on) || '—',
  });
  if (!clientsWithReqs.length) {
    drawTable(ctx, columns, [], { emptyText: 'No Required trainings are set for this client yet - set them on the client page under Training Requirements.' });
  } else if (!gaps.length) {
    drawTable(ctx, columns, [], { emptyText: 'No gaps - everyone is up to date on their required trainings.' });
  } else {
    const byClient = new Map();
    for (const g of gaps) {
      if (!byClient.has(g.client_id)) byClient.set(g.client_id, []);
      byClient.get(g.client_id).push(g);
    }
    for (const c of clientsWithReqs) {
      const list = byClient.get(c.client_id);
      if (!list) continue; // eslint-disable-line no-continue
      if (!f.clientId) {
        drawSectionHeading(ctx, c.client_name,
          `${c.required} required training(s)  ·  ${c.employees_complete} of ${c.employees} employee(s) fully up to date  ·  ${c.missing} missing, ${c.expired} expired${c.no_date ? `, ${c.no_date} no date` : ''}`);
      }
      drawTable(ctx, columns, list.map(toRow));
    }
  }
  return finishReport(ctx, title);
});

module.exports = router;
