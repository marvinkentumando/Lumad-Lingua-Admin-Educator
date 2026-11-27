/**
 * Neutralizes spreadsheet formula injection (CSV/TSV formula prefixes `=`, `+`, `-`, `@`, `\t`, `\r`)
 * and formats a cell value using RFC 4180 double-quote escaping.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '""';
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `"${String(value)}"`;
  }
  const raw = String(value);
  const safe = /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsvRow(values: readonly unknown[]): string {
  return values.map((val) => sanitizeCsvCell(val)).join(',');
}
