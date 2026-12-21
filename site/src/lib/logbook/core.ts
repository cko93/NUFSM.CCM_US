// Pure logbook helpers. Storage formats here are a compatibility contract with the PR 0
// legacy page (rollback target) and must not change shape: see redesign-plan.md section 2.
import { domains } from './domains.ts';

export const CODE_KEY = 'nufsm-access-code';
export const API_OVERRIDE_KEY = 'nufsm-api-url';
export const HELD_KEY = 'nufsm-lb-held-v3';
export const SESSION_KEY = 'nufsm-lb-session-v3';
export const CACHE_PREFIX = 'nufsm-lb-cache-v3:';
export const LEGACY_ME_KEY = 'nufsm-lb-me-v2';
export const LEGACY_CACHE_KEY = 'nufsm-lb-cache-v2';
export const LEGACY_QUEUE_KEY = 'nufsm-lb-queue-v2';
export const EXPORT_PREFIX = 'pocus-logbook-';

/** Worker limits (cloudflare-worker/worker.js): longer values are silently clipped there. */
export const fieldLimits = { setting: 300, findings: 2000, supervisor: 120, views: 12 } as const;

export interface CaseEntry {
  id: string;
  fellowId?: string;
  date: string;
  domain: string;
  views: string[];
  setting: string;
  findings: string;
  supervisor: string;
  proctored: boolean;
  ts: number;
  fellow?: string;
  cohort?: string;
}

export interface FellowIdentity {
  role: 'fellow';
  fellow: { id: string; name: string; cohort: string };
}
export type Identity = { role: 'faculty' } | FellowIdentity;

export interface Mutation {
  type: 'upsert' | 'delete';
  entry?: CaseEntry;
  id?: string;
  owner: string | null;
  mutationId: string;
}
export interface RejectedMutation extends Mutation {
  status: number;
  reason: string;
}
export interface Held {
  pending: Mutation[];
  rejected: RejectedMutation[];
  migrated: string[];
}

export const emptyHeld = (): Held => ({ pending: [], rejected: [], migrated: [] });

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadJson<T>(storage: StorageLike | null, key: string, fallback: T): T {
  if (!storage) return fallback;
  try {
    const value = JSON.parse(storage.getItem(key) as string);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads nufsm-lb-held-v3 defensively; foreign or corrupt values never throw. */
export function parseHeld(value: unknown): Held {
  if (!isObject(value)) return emptyHeld();
  const list = <T>(items: unknown): T[] =>
    Array.isArray(items) ? items.filter((item) => isObject(item) && typeof item.mutationId === 'string') as T[] : [];
  return {
    pending: list<Mutation>(value.pending),
    rejected: list<RejectedMutation>(value.rejected),
    migrated: Array.isArray(value.migrated) ? value.migrated.filter((id) => typeof id === 'string') : [],
  };
}

export function isIdentity(value: unknown): value is Identity {
  if (!isObject(value)) return false;
  if (value.role === 'faculty') return true;
  return value.role === 'fellow' && isObject(value.fellow) && typeof value.fellow.id === 'string' && value.fellow.id !== '';
}

export function fellowOwner(identity: Identity | null | undefined): string | null {
  return identity?.role === 'fellow' && identity.fellow?.id ? `fellow:${identity.fellow.id}` : null;
}

export function identityKey(identity: Identity | null | undefined): string | null {
  return identity?.role === 'faculty' ? 'faculty' : fellowOwner(identity);
}

export function cacheKey(identity: Identity): string {
  return CACHE_PREFIX + encodeURIComponent(String(identityKey(identity)));
}

export function scopedCases(identity: Identity | null, cases: unknown): CaseEntry[] {
  if (!Array.isArray(cases)) return [];
  const valid = cases.filter((item): item is CaseEntry => isObject(item) && typeof item.id === 'string');
  if (identity?.role === 'faculty') return valid;
  const owner = fellowOwner(identity);
  return owner ? valid.filter((item) => item.fellowId === (identity as FellowIdentity).fellow.id) : [];
}

export function ownOps<T extends Mutation>(identity: Identity | null, ops: T[]): T[] {
  const owner = fellowOwner(identity);
  return owner ? ops.filter((op) => op.owner === owner) : [];
}

/** Server copy with this identity's queued edits applied on top (PR 0 visibleCases()). */
export function visibleCases(identity: Identity | null, serverCases: CaseEntry[], pending: Mutation[]): CaseEntry[] {
  if (!identity) return [];
  const byId = new Map(serverCases.map((item) => [item.id, item]));
  if (identity.role === 'fellow') {
    for (const op of ownOps(identity, pending)) {
      if (op.type === 'upsert' && op.entry) byId.set(op.entry.id, { ...op.entry, fellowId: identity.fellow.id });
      if (op.type === 'delete' && op.id) byId.delete(op.id);
    }
  }
  return [...byId.values()];
}

/** Pending work held on this device that the active identity cannot see or send. */
export function hasForeignPending(identity: Identity | null, held: Held): boolean {
  const owner = fellowOwner(identity);
  return held.pending.some((op) => !op.owner || op.owner !== owner);
}

export function queuedCaseIds(identity: Identity | null, pending: Mutation[]): Set<string> {
  return new Set(ownOps(identity, pending).filter((op) => op.type === 'upsert' && op.entry).map((op) => op.entry!.id));
}

export function newCaseId(now: number, random: () => number = Math.random): string {
  return `c${now}${random().toString(36).slice(2, 7)}`;
}

export function localDate(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export interface EntryDraft {
  date: string;
  domain: string;
  views: string[];
  setting: string;
  findings: string;
  supervisor: string;
  proctored: boolean;
}

export type DraftErrors = Partial<Record<keyof EntryDraft, string>>;

/** True only for a real YYYY-MM-DD calendar day (Date.parse accepts 2026-02-30). */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function validateDraft(draft: EntryDraft, today: string = localDate()): DraftErrors {
  const errors: DraftErrors = {};
  if (!isCalendarDate(draft.date)) {
    errors.date = 'Enter the date of the scan.';
  } else if (draft.date > today) {
    errors.date = 'The scan date can’t be in the future.';
  }
  const domain = domains.find(({ id }) => id === draft.domain);
  if (!domain) errors.domain = 'Choose a domain.';
  if (draft.views.length > fieldLimits.views) errors.views = `Choose at most ${fieldLimits.views} views.`;
  if (draft.setting.trim().length > fieldLimits.setting) {
    errors.setting = `Keep the setting under ${fieldLimits.setting} characters.`;
  }
  if (draft.findings.trim().length > fieldLimits.findings) {
    errors.findings = `Keep findings under ${fieldLimits.findings} characters.`;
  }
  if (draft.supervisor.trim().length > fieldLimits.supervisor) {
    errors.supervisor = `Keep the name under ${fieldLimits.supervisor} characters.`;
  } else if (draft.proctored && !draft.supervisor.trim()) {
    errors.supervisor = 'Proctored scans need the supervising attending’s name.';
  }
  return errors;
}

export function entryFromDraft(draft: EntryDraft, id: string, ts: number): CaseEntry {
  const domain = domains.find(({ id: domainId }) => domainId === draft.domain);
  return {
    id,
    date: draft.date,
    domain: draft.domain,
    // Domain views in their listed order, then any other recorded views (older or imported cases).
    views: [...new Set([
      ...(domain?.views.filter((view) => draft.views.includes(view)) ?? []),
      ...draft.views.filter((view) => !domain?.views.includes(view)),
    ])],
    setting: draft.setting.trim(),
    findings: draft.findings.trim(),
    supervisor: draft.supervisor.trim(),
    proctored: draft.proctored,
    ts,
  };
}

export function draftFromEntry(entry: CaseEntry): EntryDraft {
  return {
    date: entry.date ?? '',
    domain: entry.domain,
    views: Array.isArray(entry.views) ? [...entry.views] : [],
    setting: entry.setting ?? '',
    findings: entry.findings ?? '',
    supervisor: entry.supervisor ?? '',
    proctored: Boolean(entry.proctored),
  };
}

export interface DomainProgress {
  id: string;
  name: string;
  target: number;
  proctored: number;
  independent: number;
  met: boolean;
}

export function domainProgress(cases: CaseEntry[]): DomainProgress[] {
  return domains.map((domain) => {
    const inDomain = cases.filter((item) => item.domain === domain.id);
    const proctored = inDomain.filter((item) => item.proctored).length;
    return {
      id: domain.id,
      name: domain.name,
      target: domain.scanTarget,
      proctored,
      independent: inDomain.length - proctored,
      met: proctored >= domain.scanTarget,
    };
  });
}

export interface HistoryFilters {
  domain: string;
  proctored: '' | '1' | '0';
  fellow: string;
}

export function sortCases(cases: CaseEntry[]): CaseEntry[] {
  return [...cases].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.ts || 0) - (a.ts || 0));
}

export function filterCases(cases: CaseEntry[], filters: HistoryFilters, isFaculty: boolean): CaseEntry[] {
  return sortCases(cases.filter((item) =>
    (!filters.domain || item.domain === filters.domain)
    && (filters.proctored === '' || String(item.proctored ? 1 : 0) === filters.proctored)
    && (!isFaculty || !filters.fellow || item.fellowId === filters.fellow)));
}

export function fellowOptions(cases: CaseEntry[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const item of cases) {
    if (item.fellowId && !seen.has(item.fellowId)) seen.set(item.fellowId, item.fellow || item.fellowId);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The API base: a valid origin-local `nufsm-api-url` override wins over the configured default. */
export function resolveApiBase(storage: StorageLike | null, fallback: string): string {
  let override: string | null = null;
  try {
    override = storage?.getItem(API_OVERRIDE_KEY) ?? null;
  } catch {
    override = null;
  }
  if (!override) return fallback;
  try {
    const url = new URL(override);
    const loopback = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    if (url.protocol === 'https:' || loopback) return override;
  } catch {
    // Ignore a malformed override.
  }
  return fallback;
}
