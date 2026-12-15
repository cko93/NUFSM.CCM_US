// Lightweight browser-native IntlMessageFormat for Astryx 0.7.16's English catalog.
// Avoids bundling @formatjs/icu-skeleton-parser's multi-locale CLDR tables (~14 KiB gzip)
// while supporting every ICU construct in Astryx's catalog: {var}, {var, number},
// {var, number, ::...} skeletons (group-off, fraction precision), {var, plural, ...},
// and {var, select, ...}. Verified against intl-messageformat in scripts/chat.test.mjs.

type FormatValues = Record<string, string | number | boolean | null | undefined>;

function findClosingBrace(source: string, openIndex: number): number {
  let depth = 0;
  let inQuote = false;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === "'") {
      if (source[i + 1] === "'") {
        i++;
      } else if (inQuote || /['{}#]/.test(source[i + 1] ?? '')) {
        inQuote = !inQuote;
      }
      continue;
    }
    if (inQuote) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseBranches(body: string): Map<string, string> {
  const branches = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++;
    const keyStart = i;
    while (i < body.length && !/[\s{]/.test(body[i])) i++;
    const key = body.slice(keyStart, i);
    while (i < body.length && /\s/.test(body[i])) i++;
    if (!key || body[i] !== '{') break;
    const end = findClosingBrace(body, i);
    if (end === -1) break;
    branches.set(key, body.slice(i + 1, end));
    i = end + 1;
  }
  return branches;
}

function parseNumberOptions(style: string): Intl.NumberFormatOptions {
  const options: Intl.NumberFormatOptions = {};
  const skeleton = style.trim().replace(/^::\s*/, '');
  for (const token of skeleton.split(/\s+/).filter(Boolean)) {
    if (token === 'group-off') {
      options.useGrouping = false;
    } else if (/^\.0*#*$/.test(token)) {
      const frac = token.slice(1);
      options.minimumFractionDigits = (frac.match(/0/g) ?? []).length;
      options.maximumFractionDigits = frac.length;
    }
  }
  return options;
}

function formatMessage(
  pattern: string,
  locale: string,
  values: FormatValues,
  poundValue?: string,
): string {
  let out = '';
  let i = 0;
  let inQuote = false;

  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "'") {
      if (pattern[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      if (inQuote || /['{}#]/.test(pattern[i + 1] ?? '')) {
        inQuote = !inQuote;
        i += 1;
        continue;
      }
    }
    if (inQuote) {
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '#' && poundValue !== undefined) {
      out += poundValue;
      i += 1;
      continue;
    }
    if (ch !== '{') {
      out += ch;
      i += 1;
      continue;
    }

    const end = findClosingBrace(pattern, i);
    if (end === -1) {
      out += pattern.slice(i);
      break;
    }

    const expr = pattern.slice(i + 1, end);
    i = end + 1;

    const firstComma = expr.indexOf(',');
    if (firstComma === -1) {
      const value = values[expr.trim()];
      out += value == null ? '' : String(value);
      continue;
    }

    const name = expr.slice(0, firstComma).trim();
    const rest = expr.slice(firstComma + 1);
    const secondComma = rest.indexOf(',');
    const kind = (secondComma === -1 ? rest : rest.slice(0, secondComma)).trim();
    const style = secondComma === -1 ? '' : rest.slice(secondComma + 1);
    const raw = values[name];

    if (kind === 'number') {
      const num = typeof raw === 'number' ? raw : Number(raw);
      const opts = style.trim().startsWith('::') ? parseNumberOptions(style) : undefined;
      out += Number.isFinite(num) ? new Intl.NumberFormat(locale, opts).format(num) : String(raw ?? '');
      continue;
    }

    if (kind === 'plural' && secondComma !== -1) {
      const branches = parseBranches(style);
      const num = typeof raw === 'number' ? raw : Number(raw);
      const formattedNum = Number.isFinite(num) ? new Intl.NumberFormat(locale).format(num) : String(raw ?? '');
      const category = Number.isFinite(num) ? new Intl.PluralRules(locale).select(num) : 'other';
      const chosen = branches.get(`=${num}`) ?? branches.get(category) ?? branches.get('other') ?? '';
      out += formatMessage(chosen, locale, values, formattedNum);
      continue;
    }

    if (kind === 'select' && secondComma !== -1) {
      const branches = parseBranches(style);
      const key = String(raw ?? '');
      const chosen = branches.get(key) ?? branches.get('other') ?? '';
      out += formatMessage(chosen, locale, values, poundValue);
      continue;
    }

    out += raw == null ? '' : String(raw);
  }

  return out;
}

export class IntlMessageFormat {
  private readonly message: string;
  private readonly locale: string;

  constructor(message: string, locales: string | string[] = 'en') {
    this.message = message;
    this.locale = Array.isArray(locales) ? (locales[0] ?? 'en') : locales;
  }

  format(values: FormatValues = {}): string {
    return formatMessage(this.message, this.locale, values);
  }
}

export default IntlMessageFormat;
