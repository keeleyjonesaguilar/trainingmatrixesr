// Shared by every page that offers a "download report" button (Reports.jsx, the Employees
// Matrix, and the per-client Compliance Overview) - pure client-side CSV generation, no server
// round trip needed since the data driving the on-screen table is already loaded.
import { easternToday } from './dates.js';
// One file name for every report download, CSV and PDF alike (Keeley's request, 2026-12-02: "a
// consistent name when exported"): "[Client or person] - Report Name - [Status] - YYYY-MM-DD",
// blank parts dropped, dated the Eastern day it was downloaded. Pass it with no extension to
// downloadReportPdf's file_name, or add ".csv" for downloadCsv.
export function reportFileName(...parts) {
  const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return [...parts.map(safe).filter(Boolean), easternToday()].join(' - ');
}

export function downloadCsv(filename, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
