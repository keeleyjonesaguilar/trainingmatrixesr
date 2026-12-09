// Respirator Fit Test Record for Respiratory Fit Testing (TRN-084) sessions (Keeley's request,
// 2026-12-08: "make fit testing a special document like CPR/First Aid has"). The AHA roster
// (lib/ahaRoster.js) is one form for a whole class; this is ESR's one-page paper Respirator Fit Test
// Record, one page per person, so each attendee carries their own result (migration 098).
//
// Keeley's calls: the trainer picks the respirator, brand/model and test type once for the class
// at close-out and then sets each person's size, taste threshold and result (anyone different can
// be changed on their own row); only a Pass earns the certificate and the training record - a Fail
// or Not performed still gets a record page, but nothing on the matrix; every page goes out in the
// close-out email as one PDF and is filed on that person's profile Documents.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { v4: uuidv4 } = require('uuid');
const { dbGet, dbAll, dbRun } = require('../db');
const { isMultiTrainingDay } = require('./sessionParts');
const { findOrCreateEmployee } = require('./sessionRecords');
const { inkOnlyPng, isPngDataUrl } = require('./ahaRoster');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

const FIT_TEST_TRAINING_ID = 'TRN-084';

// The choices printed on the paper form - kept in step with client/src/components/FitTestFields.jsx.
const RESPIRATORS = ['N95', 'P100', 'Half face', 'Full face'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'LP', 'N/A'];
const TEST_TYPES = ['Saccharin', 'Bitrex', 'Quantitative'];
const THRESHOLDS = ['10', '20', '30', '>30'];
const RESULTS = ['pass', 'fail', 'not_performed'];
const REASONS = ['no_taste', 'facial_hair', 'other'];
const REASON_LABELS = { no_taste: 'no taste', facial_hair: 'facial hair', other: 'other' };

const ATTENDEE_COLUMNS = [
  'fit_respirator', 'fit_brand_model', 'fit_size', 'fit_test_type', 'fit_taste_threshold', 'fit_fit_factor',
  'fit_result', 'fit_not_performed_reason', 'fit_not_performed_other',
];

// A Multi Training Day keeps its own per-training certificates (lib/lateAttendees.js), so the fit
// test record is only for a Respiratory Fit Testing class of its own.
function isFitTestSession(session) {
  return session?.master_training_id === FIT_TEST_TRAINING_ID && !isMultiTrainingDay(session);
}

const pick = (value, list) => (list.includes(String(value ?? '')) ? String(value) : null);
const text = (value, max) => {
  const s = String(value ?? '').trim();
  return s ? s.slice(0, max) : null;
};

// One person's result as the form sends it -> their session_attendees columns. The page sends every
// field already resolved (the class choice, or the one changed on their row).
function cleanFitResult(raw = {}) {
  const testType = pick(raw.test_type, TEST_TYPES);
  const result = pick(raw.result, RESULTS);
  const reason = result === 'not_performed' ? pick(raw.reason, REASONS) : null;
  return {
    fit_respirator: pick(raw.respirator, RESPIRATORS),
    fit_brand_model: text(raw.brand_model, 200),
    fit_size: pick(raw.size, SIZES),
    fit_test_type: testType,
    fit_taste_threshold: testType && testType !== 'Quantitative' ? pick(raw.taste_threshold, THRESHOLDS) : null,
    fit_fit_factor: testType === 'Quantitative' ? text(raw.fit_factor, 40) : null,
    fit_result: result,
    fit_not_performed_reason: reason,
    fit_not_performed_other: reason === 'other' ? text(raw.reason_other, 200) : null,
  };
}

// What's still missing from one person's result, or null.
function fitResultProblem(cols) {
  if (!cols.fit_result) return 'pick Pass, Fail or Not performed';
  if (cols.fit_result === 'not_performed') return cols.fit_not_performed_reason ? null : 'pick why the test was not performed';
  if (!cols.fit_respirator) return 'pick the respirator tested';
  if (!cols.fit_test_type) return 'pick the type of fit test';
  if (!cols.fit_size) return 'pick a size';
  return null;
}

async function writeFitColumns(attendeeId, cols) {
  await dbRun(
    `UPDATE session_attendees SET ${ATTENDEE_COLUMNS.map((c) => `${c} = ?`).join(', ')} WHERE attendee_id = ?`,
    [...ATTENDEE_COLUMNS.map((c) => cols[c] ?? null), attendeeId]
  );
}

// Saves the class choices and every listed person's result from a close-out/edit request body
// ({ ft_respirator, ft_brand_model, ft_test_type, fit_results: { <attendee_id>: {...} } }).
// Everyone on the session needs a result (except `skipIds`, e.g. sign-ins being removed) - checked
// before anything is written. Returns a problem message, or null once saved.
async function saveFitResults(session, body, { skipIds = [] } = {}) {
  const results = body?.fit_results && typeof body.fit_results === 'object' ? body.fit_results : {};
  const attendees = await dbAll(
    'SELECT attendee_id, trainee_name FROM session_attendees WHERE session_id = ? ORDER BY signed_at',
    [session.session_id]
  );
  const cleaned = [];
  const problems = [];
  for (const a of attendees) {
    if (skipIds.includes(a.attendee_id)) continue; // eslint-disable-line no-continue
    const raw = results[a.attendee_id];
    if (!raw) {
      problems.push(`${a.trainee_name}: no result entered yet (signed in late? tap Refresh list)`);
      continue; // eslint-disable-line no-continue
    }
    const cols = cleanFitResult(raw);
    const problem = fitResultProblem(cols);
    if (problem) problems.push(`${a.trainee_name}: ${problem}`);
    else cleaned.push([a.attendee_id, cols]);
  }
  if (problems.length) return `Fit test results - ${problems.join('; ')}.`;

  await dbRun(
    'UPDATE training_sessions SET ft_recorded = 1, ft_respirator = ?, ft_brand_model = ?, ft_test_type = ? WHERE session_id = ?',
    [pick(body.ft_respirator, RESPIRATORS), text(body.ft_brand_model, 200), pick(body.ft_test_type, TEST_TYPES), session.session_id]
  );
  for (const [attendeeId, cols] of cleaned) {
    await writeFitColumns(attendeeId, cols); // eslint-disable-line no-await-in-loop
  }
  return null;
}

// Why this person gets no certificate or training record from this session, or null when they
// passed (or the session isn't a fit test with results recorded - every session closed before
// 2026-12-08 is left exactly as it was).
function fitTestBlock(session, attendee) {
  if (!isFitTestSession(session) || !Number(session.ft_recorded)) return null;
  if (attendee.fit_result === 'pass') return null;
  if (attendee.fit_result === 'fail') return 'Fit test: Fail - no certificate or training record.';
  if (attendee.fit_result === 'not_performed') {
    const why = attendee.fit_not_performed_reason === 'other'
      ? attendee.fit_not_performed_other || 'other'
      : REASON_LABELS[attendee.fit_not_performed_reason] || 'no reason given';
    return `Fit test not performed (${why}) - no certificate or training record.`;
  }
  return 'No fit test result entered yet - set it under Fit Test Results to issue the certificate.';
}

// A person who didn't pass is still linked to their employee profile (their record page is filed
// there), just with no training record.
async function markFitNotPassed(session, attendee, reason) {
  let employeeId = attendee.employee_id || null;
  if (!employeeId) {
    try {
      employeeId = await findOrCreateEmployee(session.client_id, attendee);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`Could not link fit test attendee ${attendee.attendee_id} to an employee:`, err.message);
    }
  }
  // Best-effort like processAttendee - one person's problem never stops everyone else's close-out.
  try {
    await dbRun(
      `UPDATE session_attendees SET employee_id = COALESCE(?, employee_id), processing_status = 'fit_test_not_passed', processing_error = ?
       WHERE attendee_id = ?`,
      [employeeId, reason, attendee.attendee_id]
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`Could not mark fit test attendee ${attendee.attendee_id}:`, err.message);
  }
}

// After a result changes on a closed session: a new Pass gets the certificate and training record,
// a Pass changed to Fail / Not performed loses them. Returns 'certified', 'removed' or null.
async function syncFitOutcome(session, attendeeId) {
  if (session.status !== 'closed' || !isFitTestSession(session)) return null;
  const attendee = await dbGet('SELECT * FROM session_attendees WHERE attendee_id = ?', [attendeeId]);
  if (!attendee) return null;
  const block = fitTestBlock(session, attendee);
  if (block) {
    const hadRecord = Boolean(attendee.training_record_id || attendee.certificate_path);
    if (hadRecord) {
      const record = attendee.training_record_id
        ? await dbGet('SELECT certificate_path FROM employee_training_records WHERE record_id = ?', [attendee.training_record_id])
        : null;
      await dbRun(
        'UPDATE session_attendees SET training_record_id = NULL, certificate_path = NULL, certificate_filename = NULL WHERE attendee_id = ?',
        [attendeeId]
      );
      if (attendee.training_record_id) await dbRun('DELETE FROM employee_training_records WHERE record_id = ?', [attendee.training_record_id]);
      for (const file of new Set([attendee.certificate_path, record?.certificate_path].filter(Boolean))) fs.unlink(file, () => {});
    }
    await markFitNotPassed(session, attendee, block);
    return hadRecord ? 'removed' : null;
  }
  if (attendee.processing_status === 'fit_test_not_passed') {
    const { certifyAfterClose } = require('./lateAttendees'); // eslint-disable-line global-require
    return (await certifyAfterClose(session, attendeeId, 'Missed a day of this course.')) ? 'certified' : null;
  }
  return null;
}

// ---- The record page ------------------------------------------------------------------------

function formatDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  return m ? `${m[2]}/${m[3]}/${m[1]}` : ymd || '';
}

// An employee number that's really their phone (sign-in profiles store the phone there) isn't an
// Employee ID - the form's line stays blank, as the trainers leave it on paper.
function employeeIdFor(employee) {
  const value = String(employee?.employee_number || '').trim();
  const digits = value.replace(/\D/g, '');
  if (!value || digits.length === 10 || (digits.length === 11 && digits[0] === '1')) return '';
  return value;
}

// Evenly spaced choices across [x0, x1] on the line centered at cy, the chosen one circled - the
// way the trainers mark the paper form.
function drawChoices(doc, choices, x0, x1, cy, selected) {
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#000');
  const widths = choices.map((c) => doc.widthOfString(c.label));
  const gap = (x1 - x0 - widths.reduce((a, b) => a + b, 0)) / (choices.length + 1);
  let x = x0 + gap;
  choices.forEach((c, i) => {
    doc.text(c.label, x, cy - 4, { lineBreak: false });
    if (selected && c.value === selected) {
      doc.save().lineWidth(1.2).ellipse(x + widths[i] / 2, cy + 0.5, widths[i] / 2 + 7, 10).stroke().restore();
    }
    x += widths[i] + gap;
  });
}

const asChoices = (list) => list.map((v) => ({ label: v, value: v }));

function drawRecordPage(doc, d) {
  const L = 72;
  const M = 238;
  const R = 540;
  doc.lineWidth(1).strokeColor('#000').fillColor('#000');
  doc.rect(54, 54, 504, 684).stroke();
  doc.font('Helvetica-Bold').fontSize(14).text('Respirator Fit Test Record', 54, 92, { width: 504, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(13).text(d.clientName || '', 54, 118, { width: 504, align: 'center' });

  let y = 150;
  const row = (label, h, drawValue) => {
    doc.lineWidth(1).rect(L, y, R - L, h).stroke();
    doc.moveTo(M, y).lineTo(M, y + h).stroke();
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000');
    const lh = doc.heightOfString(label, { width: M - L - 12 });
    doc.text(label, L + 6, y + (h - lh) / 2, { width: M - L - 12 });
    drawValue(y, h);
    y += h;
  };
  const value = (str) => (top, h) => {
    doc.font('Helvetica').fontSize(11);
    const s = str || '';
    const th = doc.heightOfString(s || ' ', { width: R - M - 16 });
    doc.text(s, M + 8, top + (h - th) / 2, { width: R - M - 16 });
  };

  row('Date of Test', 24, value(d.date));
  row('Employee Name', 24, value(d.name));
  row('Employee ID', 24, value(d.employeeId));
  row('Respirator Tested', 72, (top, h) => {
    const mid = (M + R) / 2;
    doc.moveTo(mid, top).lineTo(mid, top + h).stroke();
    doc.font('Helvetica-Bold').fontSize(10).text('Disposable', M, top + 14, { width: mid - M, align: 'center' });
    doc.text('Reusable', mid, top + 14, { width: R - mid, align: 'center' });
    drawChoices(doc, asChoices(['N95', 'P100']), M, mid, top + 46, d.respirator);
    drawChoices(doc, asChoices(['Half face', 'Full face']), mid, R, top + 46, d.respirator);
  });
  row('Brand/Model', 44, value(d.brandModel));
  row('Size', 40, (top, h) => drawChoices(doc, asChoices(SIZES), M, R, top + h / 2, d.size));
  row('Type of Fit Test', d.fitFactor ? 52 : 40, (top) => {
    drawChoices(doc, [{ label: 'Saccharin', value: 'Saccharin' }, { label: 'Bitrex', value: 'Bitrex' }, { label: 'Quantitative*', value: 'Quantitative' }], M, R, top + 20, d.testType);
    if (d.fitFactor) doc.font('Helvetica').fontSize(10).text(`Fit factor: ${d.fitFactor}`, M + 8, top + 36, { width: R - M - 16, align: 'right' });
  });
  row('Taste Threshold – if qualitative test', 44, (top, h) => drawChoices(
    doc,
    [{ label: '10', value: '10' }, { label: '20', value: '20' }, { label: '30', value: '30' }, { label: '>30 – cannot taste', value: '>30' }],
    M, R, top + h / 2, d.tasteThreshold
  ));
  row('Pass?', d.reasonOther ? 78 : 64, (top) => {
    const yn = d.result === 'pass' ? 'Y' : d.result === 'fail' ? 'N' : null;
    drawChoices(doc, asChoices(['Y', 'N']), M, M + 100, top + 20, yn);
    doc.font('Helvetica-Bold').fontSize(10).text('Not Performed due to:', M + 112, top + 16, { lineBreak: false });
    drawChoices(
      doc,
      [{ label: 'No Taste', value: 'no_taste' }, { label: 'Facial Hair', value: 'facial_hair' }, { label: 'Other', value: 'other' }],
      M + 90, R, top + 44, d.result === 'not_performed' ? d.reason : null
    );
    if (d.reasonOther) doc.font('Helvetica').fontSize(10).text(`Other: ${d.reasonOther}`, M + 104, top + 60, { width: R - M - 112 });
  });
  row('Person Performing Fit Test', 44, value(d.performedBy));

  doc.font('Helvetica-Bold').fontSize(9.5).text('*If quantitative test performed, attach strip chart or printout of results.', L, y + 18, { width: R - L });
}

function writeRecordsPdf(filePath, pages) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 0, autoFirstPage: false, info: { Title: 'Respirator Fit Test Record' } });
    const stream = fs.createWriteStream(filePath);
    stream.on('finish', () => resolve(filePath));
    stream.on('error', reject);
    doc.pipe(stream);
    for (const page of pages) {
      doc.addPage({ size: 'LETTER', margin: 0 });
      drawRecordPage(doc, page);
    }
    doc.end();
  });
}

function pageData(session, attendee, employee) {
  return {
    clientName: session.client_name,
    date: formatDate(session.session_date),
    name: attendee.trainee_name,
    employeeId: employeeIdFor(employee),
    respirator: attendee.fit_respirator,
    brandModel: attendee.fit_brand_model,
    size: attendee.fit_size,
    testType: attendee.fit_test_type,
    tasteThreshold: attendee.fit_taste_threshold,
    fitFactor: attendee.fit_fit_factor,
    result: attendee.fit_result,
    reason: attendee.fit_not_performed_reason,
    reasonOther: attendee.fit_result === 'not_performed' && attendee.fit_not_performed_reason === 'other' ? attendee.fit_not_performed_other : null,
    performedBy: session.trainer_signed_name || session.trainer_name,
  };
}

// Files (or refreshes) the person's own page on their profile Documents. A Pass is filed under
// Respiratory Fit Testing - like a scanned card, it then shows with that training on their record;
// a Fail / Not performed stays on their Documents only, labelled with the result.
async function fileFitDocument(session, attendee, filePath) {
  if (!attendee.employee_id) return;
  const passedWithRecord = attendee.fit_result === 'pass' && await dbGet(
    'SELECT 1 AS x FROM employee_training_records WHERE employee_id = ? AND training_id = ? LIMIT 1',
    [attendee.employee_id, FIT_TEST_TRAINING_ID]
  );
  const suffix = attendee.fit_result === 'fail' ? ' (Fail)' : attendee.fit_result === 'not_performed' ? ' (Not Performed)' : '';
  const label = `Respirator Fit Test Record${suffix}`;
  const trainingId = passedWithRecord ? FIT_TEST_TRAINING_ID : null;
  const existing = attendee.fit_document_id
    ? await dbGet('SELECT document_id FROM employee_documents WHERE document_id = ?', [attendee.fit_document_id])
    : null;
  if (existing) {
    await dbRun(
      'UPDATE employee_documents SET employee_id = ?, label = ?, file_path = ?, training_id = ? WHERE document_id = ?',
      [attendee.employee_id, label, filePath, trainingId, existing.document_id]
    );
    return;
  }
  const documentId = uuidv4();
  await dbRun(
    `INSERT INTO employee_documents (document_id, employee_id, label, filename, file_path, uploaded_by, training_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [documentId, attendee.employee_id, label, 'Respirator Fit Test Record.pdf', filePath,
      `Trainer: ${session.trainer_signed_name || session.trainer_name}`, trainingId]
  );
  await dbRun('UPDATE session_attendees SET fit_document_id = ? WHERE attendee_id = ?', [documentId, attendee.attendee_id]);
}

// ---- N95 Voluntary Respirator Use Form ---------------------------------------------------------
// Everyone who passes also signs ESR's N95 Voluntary Respirator Use Form (OSHA 1910.134 Appendix D)
// - Keeley's request, 2026-12-09: filled out for them with their own sign-in signature, the
// trainer's close-out signature as Program Administrator, and the date of the test (the paper
// form's dates were pre-printed, so it's drawn fresh here rather than stamped on that file).

const VOLUNTARY_INTRO = 'Respirators are an effective method of protection against designated hazards when properly '
  + 'selected and worn. Respirator use is encouraged, even when exposures are below the exposure limit, to provide an '
  + 'additional level of comfort and protection for workers. However, if a respirator is used improperly or not kept '
  + 'clean, the respirator itself can become a hazard to the worker. Sometimes, workers may wear respirators to avoid '
  + 'exposures to hazards, even if the amount of hazardous substance does not exceed the limits set by OSHA standards. '
  + 'If your employer provides respirators for your voluntary use, or if you provide your own respirator, you need to '
  + 'take certain precautions to be sure that the respirator itself does not present a hazard.';

const VOLUNTARY_STEPS = [
  'Read and heed all instructions provided by the manufacturer on use, maintenance, cleaning and care, and warnings '
    + 'regarding the respirators limitations.',
  'Choose respirators certified for use to protect against the contaminant of concern. NIOSH, the National Institute '
    + 'for Occupational Safety and Health of the U.S. Department of Health and Human Services, certifies respirators. A '
    + 'label or statement of certification should appear on the respirator or respirator packaging. It will tell you '
    + 'what the respirator is designed for and how much it will protect you.',
  'Do not wear your respirator into atmospheres containing contaminants for which your respirator is not designed to '
    + 'protect against. For example, a respirator designed to filter dust particles will not protect you against gases, '
    + 'vapors, or very small solid particles of fumes or smoke.',
  "Keep track of your respirator so that you do not mistakenly use someone else's respirator.",
];

// A captured signature (data URL) cropped to its ink on a see-through background, or null.
function signatureInk(dataUrl) {
  if (!isPngDataUrl(dataUrl)) return null;
  try {
    const ink = inkOnlyPng(Buffer.from(dataUrl.split(',')[1], 'base64'));
    // A speck (a stray tap on the pad) would be blown up into a solid box - leave the line blank.
    if (!ink || ink.readUInt32BE(16) < 6 || ink.readUInt32BE(20) < 6) return null;
    return ink;
  } catch {
    return null;
  }
}

function drawVoluntaryPage(doc, d) {
  const L = 72;
  const W = 468;
  doc.fillColor('#000').strokeColor('#000');
  doc.font('Times-Bold').fontSize(16).text('N95 Voluntary Respirator Use Form', L, 74, { width: W, align: 'center' });
  doc.font('Times-Roman').fontSize(12);
  doc.text('Appendix C & D - Voluntary Use Respirators', L, 124, { width: W });
  doc.moveDown(1);
  doc.text('Information for Employees who voluntarily Use Respirators', { width: W });
  doc.moveDown(1);
  doc.text('SubPart Title: Personal Protective Equipment', { width: W });
  doc.moveDown(1);
  doc.font('Times-Bold').text('APPENDIX D', { continued: true })
    .font('Times-Roman').text(' to Sec. 1910.134 (Mandatory) Information for Employees Using Respirators When Not Required Under the Standard', { width: W });
  doc.moveDown(1);
  doc.text(VOLUNTARY_INTRO, { width: W });
  doc.moveDown(2);
  doc.font('Times-Bold').text('You should do the following:', { width: W });
  doc.moveDown(1);
  doc.font('Times-Roman');
  VOLUNTARY_STEPS.forEach((step, i) => {
    const top = doc.y;
    doc.text(`${i + 1}.`, L + 18, top, { width: 18 });
    doc.text(step, L + 36, top, { width: W - 36 });
  });

  // The two signature lines, where the paper form has them.
  const line = (label, y, signature, printedName) => {
    doc.font('Times-Roman').fontSize(12).text(label, L, y, { lineBreak: false });
    const lineX0 = L + doc.widthOfString(label) + 4;
    const lineX1 = 384;
    doc.lineWidth(0.75).moveTo(lineX0, y + 12).lineTo(lineX1, y + 12).stroke();
    doc.text('Date:', lineX1 + 4, y, { lineBreak: false });
    const dateX0 = lineX1 + 4 + doc.widthOfString('Date:') + 3;
    doc.moveTo(dateX0, y + 12).lineTo(534, y + 12).stroke();
    doc.font('Helvetica').fontSize(11).text(d.date, dateX0 + 4, y - 1, { lineBreak: false });
    const ink = signatureInk(signature);
    if (ink) {
      // Resting on the line, a little taller than the text the way a handwritten one is.
      const box = [lineX1 - lineX0 - 12, 30];
      const img = doc.openImage(ink);
      const scale = Math.min(box[0] / img.width, box[1] / img.height);
      doc.image(img, lineX0 + 8, y + 10 - img.height * scale, { width: img.width * scale, height: img.height * scale });
    }
    if (printedName) {
      doc.font('Helvetica').fontSize(8).fillColor('#444').text(printedName, lineX0 + 8, y + 15, { lineBreak: false });
      doc.fillColor('#000');
    }
  };
  line('Employee Signature:', 657, d.employeeSignature, d.name);
  line('Program Administrator:', 699, d.trainerSignature, d.trainerName ? `${d.trainerName}, Trainer` : '');
}

function writeVoluntaryPdf(filePath, page) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 0, info: { Title: 'N95 Voluntary Respirator Use Form' } });
    const stream = fs.createWriteStream(filePath);
    stream.on('finish', () => resolve(filePath));
    stream.on('error', reject);
    doc.pipe(stream);
    drawVoluntaryPage(doc, page);
    doc.end();
  });
}

// Takes the form back off their profile (their result is no longer a Pass, or they're removed).
async function removeVoluntaryForm(attendee) {
  if (attendee.fit_voluntary_document_id) {
    await dbRun('DELETE FROM employee_documents WHERE document_id = ?', [attendee.fit_voluntary_document_id]);
  }
  if (attendee.fit_voluntary_path) fs.unlink(attendee.fit_voluntary_path, () => {});
  if (attendee.fit_voluntary_document_id || attendee.fit_voluntary_path) {
    await dbRun('UPDATE session_attendees SET fit_voluntary_path = NULL, fit_voluntary_document_id = NULL WHERE attendee_id = ?', [attendee.attendee_id]);
  }
}

// A Pass: write (or rewrite) their signed form and file it under Respiratory Fit Testing on their
// profile Documents. Anything else: make sure there isn't one.
async function syncVoluntaryForm(session, attendee, dir) {
  if (attendee.fit_result !== 'pass' || !attendee.employee_id) {
    await removeVoluntaryForm(attendee);
    return;
  }
  const filePath = await writeVoluntaryPdf(path.join(dir, `${attendee.attendee_id}-n95-voluntary-use.pdf`), {
    date: formatDate(session.session_date).replace(/\//g, ' / '),
    name: attendee.trainee_name,
    employeeSignature: attendee.signature,
    trainerSignature: session.trainer_signature,
    trainerName: session.trainer_signed_name || session.trainer_name,
  });
  const label = 'N95 Voluntary Respirator Use Form';
  const existing = attendee.fit_voluntary_document_id
    ? await dbGet('SELECT document_id FROM employee_documents WHERE document_id = ?', [attendee.fit_voluntary_document_id])
    : null;
  if (existing) {
    await dbRun(
      'UPDATE employee_documents SET employee_id = ?, label = ?, file_path = ?, training_id = ? WHERE document_id = ?',
      [attendee.employee_id, label, filePath, FIT_TEST_TRAINING_ID, existing.document_id]
    );
    await dbRun('UPDATE session_attendees SET fit_voluntary_path = ? WHERE attendee_id = ?', [filePath, attendee.attendee_id]);
    return;
  }
  const documentId = uuidv4();
  await dbRun(
    `INSERT INTO employee_documents (document_id, employee_id, label, filename, file_path, uploaded_by, training_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [documentId, attendee.employee_id, label, `${label}.pdf`, filePath,
      `Trainer: ${session.trainer_signed_name || session.trainer_name}`, FIT_TEST_TRAINING_ID]
  );
  await dbRun(
    'UPDATE session_attendees SET fit_voluntary_path = ?, fit_voluntary_document_id = ? WHERE attendee_id = ?',
    [filePath, documentId, attendee.attendee_id]
  );
}

// Builds every person's page (filing each on their profile) and the combined PDF for the email and
// the session page. Returns the combined PDF's path, or null when there's nothing to print.
async function generateFitRecords(session, attendees) {
  if (!isFitTestSession(session) || !Number(session.ft_recorded)) return null;
  const sortKey = (a) => `${a.trainee_last_name || a.trainee_name || ''} ${a.trainee_name || ''}`.toLowerCase();
  const people = attendees.filter((a) => a.fit_result).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  if (!people.length) return null;
  const dir = path.join(DATA_DIR, 'fit-test-records', session.session_id);
  const pages = [];
  for (const attendee of people) {
    /* eslint-disable no-await-in-loop */
    const employee = attendee.employee_id ? await dbGet('SELECT employee_number FROM employees WHERE employee_id = ?', [attendee.employee_id]) : null;
    const page = pageData(session, attendee, employee);
    pages.push(page);
    try {
      const filePath = await writeRecordsPdf(path.join(dir, `${attendee.attendee_id}.pdf`), [page]);
      await dbRun('UPDATE session_attendees SET fit_record_path = ? WHERE attendee_id = ?', [filePath, attendee.attendee_id]);
      await fileFitDocument(session, attendee, filePath);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`Fit test record failed for attendee ${attendee.attendee_id}:`, err);
    }
    try {
      await syncVoluntaryForm(session, attendee, dir);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`N95 voluntary use form failed for attendee ${attendee.attendee_id}:`, err);
    }
    /* eslint-enable no-await-in-loop */
  }
  const allPath = await writeRecordsPdf(path.join(dir, 'all.pdf'), pages);
  await dbRun('UPDATE training_sessions SET ft_records_pdf_path = ? WHERE session_id = ?', [allPath, session.session_id]);
  return allPath;
}

// The saved choices, as the edit pages show them.
async function fitDetails(session) {
  const attendees = await dbAll(
    `SELECT attendee_id, ${ATTENDEE_COLUMNS.join(', ')} FROM session_attendees WHERE session_id = ?`,
    [session.session_id]
  );
  return {
    defaults: { respirator: session.ft_respirator || '', brand_model: session.ft_brand_model || '', test_type: session.ft_test_type || '' },
    results: Object.fromEntries(attendees.filter((a) => a.fit_result).map((a) => [a.attendee_id, {
      respirator: a.fit_respirator || '',
      brand_model: a.fit_brand_model || '',
      size: a.fit_size || '',
      test_type: a.fit_test_type || '',
      taste_threshold: a.fit_taste_threshold || '',
      fit_factor: a.fit_fit_factor || '',
      result: a.fit_result || '',
      reason: a.fit_not_performed_reason || '',
      reason_other: a.fit_not_performed_other || '',
    }])),
  };
}

module.exports = {
  FIT_TEST_TRAINING_ID,
  isFitTestSession,
  cleanFitResult,
  fitResultProblem,
  writeFitColumns,
  saveFitResults,
  fitTestBlock,
  markFitNotPassed,
  syncFitOutcome,
  generateFitRecords,
  writeRecordsPdf,
  writeVoluntaryPdf,
  fitDetails,
};
