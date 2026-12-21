// CSV/JSON export and legacy import. Loaded on demand so they stay out of the initial bundle.
import { EXPORT_PREFIX, localDate, sortCases, type CaseEntry, type Identity } from './core.ts';
import { domainById } from './domains.ts';

export function exportFilename(extension: 'csv' | 'json', date: Date = new Date()): string {
  return `${EXPORT_PREFIX}${localDate(date)}.${extension}`;
}

export function buildJson(cases: CaseEntry[]): string {
  return JSON.stringify({ entries: cases }, null, 2);
}

// Spreadsheet apps run cells that start with these characters as formulas.
const formulaStart = /^[=+\-@\t\r]/;

function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (formulaStart.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsv(cases: CaseEntry[], me: Identity | null): string {
  const fellow = me?.role === 'fellow' ? me.fellow : null;
  const rows: unknown[][] = [['Date', 'Fellow', 'Cohort', 'Domain', 'Views', 'Setting', 'Findings', 'Proctored', 'Supervisor']];
  for (const entry of sortCases(cases).reverse()) {
    rows.push([
      entry.date,
      entry.fellow || fellow?.name || '',
      entry.cohort || fellow?.cohort || '',
      domainById(entry.domain)?.name ?? entry.domain,
      (entry.views || []).join('; '),
      entry.setting || '',
      entry.findings || '',
      entry.proctored ? 1 : 0,
      entry.supervisor || '',
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export interface ImportResult {
  entries: CaseEntry[];
  skippedOther: number;
  skippedExisting: number;
}

/** Parses an old logbook backup (`{ entries: [...] }`) for the signed-in fellow. Throws on a bad shape. */
export function parseLegacyImport(text: string, me: Identity, existingIds: Set<string>, now = Date.now()): ImportResult {
  if (me.role !== 'fellow') throw new Error('Only fellows can import cases.');
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.entries)) throw new Error('bad shape');
  const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();
  const mine = norm(me.fellow.name);
  const seen = new Set(existingIds);
  const entries: CaseEntry[] = [];
  let skippedOther = 0;
  let skippedExisting = 0;
  for (const item of data.entries) {
    if (!item || typeof item !== 'object' || !item.id || !item.date || !item.domain) continue;
    if (item.fellowId && item.fellowId !== me.fellow.id) {
      skippedOther++;
      continue;
    }
    if (item.fellow && norm(item.fellow) !== mine) {
      skippedOther++;
      continue;
    }
    const id = String(item.id);
    if (seen.has(id)) {
      skippedExisting++;
      continue;
    }
    seen.add(id);
    entries.push({
      id,
      date: String(item.date),
      domain: String(item.domain),
      views: Array.isArray(item.views) ? item.views.map(String) : [],
      setting: String(item.setting ?? ''),
      findings: String(item.findings ?? ''),
      supervisor: String(item.supervisor ?? ''),
      proctored: Boolean(item.proctored),
      ts: Number(item.ts) || now,
    });
  }
  return { entries, skippedOther, skippedExisting };
}

export function download(name: string, content: string, type: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}
