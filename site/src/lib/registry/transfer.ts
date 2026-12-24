// CSV/JSON export and legacy import. Loaded on demand so they stay out of the initial bundle.
import { FRAMEWORK, MILESTONES, effScans, itemKey, type Fellow } from './framework.ts';
import { EXPORT_PREFIX, normalizeName, type ImportRecord } from './store.ts';

export function exportFilename(extension: 'csv' | 'json', date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${EXPORT_PREFIX}${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.${extension}`;
}

// Spreadsheet apps run cells that start with these characters as formulas.
const formulaStart = /^[=+\-@\t\r]/;

function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (formulaStart.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsv(fellows: readonly Fellow[]): string {
  const rows: unknown[][] = [['Fellow', 'Cohort', 'Domain', 'Category', 'Competency', 'Level (0–4)']];
  for (const fellow of fellows) {
    const who = [fellow.name, fellow.cohort];
    for (const domain of FRAMEWORK) {
      for (const item of domain.items) {
        rows.push([...who, domain.label, item.cat, item.label, fellow.levels[itemKey(domain.id, item.id)] || 0]);
      }
      rows.push([...who, domain.label, 'Scans', `Proctored scan count (target ${domain.scanTarget})`, effScans(fellow, domain.id)]);
    }
    for (const milestone of MILESTONES) {
      rows.push([...who, 'Program milestones', 'Milestone', milestone.label, fellow.milestones[milestone.id] ? 1 : 0]);
    }
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/** Same shape as the legacy backup, so either registry can read it. Access codes are left out. */
export function buildJson(fellows: readonly Fellow[]): string {
  return JSON.stringify({
    fellows: fellows.map(({ id, name, cohort, levels, scans, milestones, notes, logCounts }) =>
      ({ id, name, year: cohort, levels, scans, milestones, notes, logCounts })),
  }, null, 2);
}

/**
 * Parses an old registry backup (`{ fellows: [...] }`), leaving out names that already exist or
 * repeat within the file. Throws on a bad shape.
 */
export function parseLegacyImport(text: string, existingFellows: readonly { name: string }[]): {
  fellows: ImportRecord[];
  skipped: number;
} {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.fellows)) throw new Error('not a registry backup');
  const seen = new Set(existingFellows.map((fellow) => normalizeName(fellow.name)));
  const fellows: ImportRecord[] = [];
  let skipped = 0;
  for (const item of data.fellows) {
    const name = String(item?.name ?? '').trim();
    if (!name) continue;
    if (seen.has(normalizeName(name))) {
      skipped++;
      continue;
    }
    seen.add(normalizeName(name));
    fellows.push({
      name,
      cohort: String(item.year || item.cohort || 'CCM-1'),
      assessment: {
        levels: item.levels || {},
        scans: item.scans || {},
        milestones: item.milestones || {},
        notes: String(item.notes || ''),
      },
    });
  }
  return { fellows, skipped };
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
