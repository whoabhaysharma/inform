/**
 * Client-side CSV export.
 *
 * No backend round trip: we export exactly the rows currently visible, after
 * the active search filter and sort, so what you see is what you get.
 */

import { toMillis, formatDateTime } from './format';

/** Byte-order mark, so Excel detects UTF-8 rather than mangling accents. */
const BOM = String.fromCharCode(0xfeff);

/**
 * Cells starting with these characters are treated as formulas by Excel and
 * Sheets. Submission payloads are arbitrary attacker-controlled text, so a
 * cell like `=HYPERLINK("http://evil","click")` would otherwise execute when
 * the owner opens the export. Prefixing with an apostrophe neutralises it.
 */
const FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];

/**
 * CSV cell formatting. Unlike the on-screen table, an absent value becomes an
 * empty cell rather than an em dash: a literal "—" is data pollution in a
 * spreadsheet and breaks numeric parsing. Zero and false are still written out.
 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function escapeCell(value) {
  let text = csvCell(value);

  if (text.length > 0 && FORMULA_PREFIXES.includes(text[0])) {
    text = `'${text}`;
  }

  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function serialiseRow(cells) {
  return cells.map(escapeCell).join(',');
}

/**
 * @param {Array<object>} rows
 * @param {string[]} columns keys of `row.data` to include
 * @param {{includeStatus?: boolean}} [options]
 * @returns {string} CSV text
 */
export function buildCsv(rows, columns, options = {}) {
  const { includeStatus = true } = options;

  const header = ['Submitted At', ...(includeStatus ? ['Status'] : []), ...columns];

  const lines = [serialiseRow(header)];

  for (const row of rows) {
    const cells = [formatDateTime(toMillis(row.timestamp))];
    if (includeStatus) cells.push(row.status || 'queued');
    for (const column of columns) {
      cells.push(row.data ? row.data[column] : null);
    }
    lines.push(serialiseRow(cells));
  }

  return BOM + lines.join('\r\n');
}

export function downloadCsv(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Give the browser a tick to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Strips characters that are awkward in a filename. */
export function safeFilename(name, fallback = 'submissions') {
  const cleaned = String(name || '')
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase();
  return cleaned || fallback;
}
