// Logbook session, queue and sync engine. A framework-free port of the PR 0 page's behavior
// (redesign-plan.md section 2) with cross-tab coordination added (section 10):
// - every queue write re-reads nufsm-lb-held-v3 and merges by mutation ID;
// - flushing is single-flight in this tab and, where Web Locks exist, across tabs;
// - other tabs' writes arrive through the storage event and re-render this tab.
import {
  CODE_KEY, HELD_KEY, LEGACY_CACHE_KEY, LEGACY_ME_KEY, LEGACY_QUEUE_KEY, SESSION_KEY,
  cacheKey, emptyHeld, entryFromDraft, fellowOwner, hasForeignPending, identityKey, isIdentity, loadJson,
  newCaseId, ownOps, parseHeld, queuedCaseIds, scopedCases, visibleCases,
  type CaseEntry, type EntryDraft, type Held, type Identity, type Mutation, type RejectedMutation, type StorageLike,
} from './core.ts';

export type Phase = 'booting' | 'signed-out' | 'checking' | 'ready';
export type SyncState = 'idle' | 'syncing' | 'offline' | 'rate-limited';
export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export interface Notice {
  id: number;
  text: string;
  tone: NoticeTone;
}

export interface Snapshot {
  phase: Phase;
  me: Identity | null;
  /** Server copy plus this identity's queued edits. */
  cases: CaseEntry[];
  queuedIds: Set<string>;
  pendingCount: number;
  rejected: RejectedMutation[];
  foreignPending: boolean;
  sync: SyncState;
  retryAt: number | null;
  lastSyncedAt: number | null;
  signInError: string | null;
  notice: Notice | null;
  storageBlocked: boolean;
}

export interface LogbookDeps {
  storage: StorageLike | null;
  fetch: typeof fetch;
  apiBase: string;
  /** SHA-256 hex; absent where crypto.subtle is unavailable. */
  digest?: (value: string) => Promise<string>;
  mutationId: () => string;
  now?: () => number;
  random?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Cross-tab exclusive lock (navigator.locks.request). Absent means this tab only. */
  withLock?: <T>(name: string, task: () => Promise<T>) => Promise<T>;
  requestTimeoutMs?: number;
}

export const FLUSH_LOCK = 'nufsm-lb-flush-v3';
// Same set as PR 0: a definitive validation rejection drops the change (keeping a visible copy).
const VALIDATION_REJECTIONS = new Set([400, 403, 409, 413, 422]);

interface Session {
  code: string;
  startup: boolean;
  confirmed: boolean;
  failures: number;
  fingerprint?: string;
  retryTimer: unknown;
  syncing: boolean;
  again: boolean;
  rateLimited: boolean;
  retryAt: number | null;
}

export class ApiError extends Error {
  status?: number;
  retryAfter?: number;
  constructor(message: string, status?: number, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export interface LogbookStore {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  start(): Promise<void>;
  signIn(code: string): Promise<void>;
  signOut(): void;
  saveCase(draft: EntryDraft, editingId: string | null): boolean;
  deleteCase(id: string): boolean;
  enqueueImport(entries: CaseEntry[]): boolean;
  retry(): void;
  handleStorage(key: string | null): void;
  handleOnline(): void;
  clearNotice(id?: number): void;
  notify(text: string, tone?: NoticeTone): void;
  /** Resolves when no sync is running (tests). */
  idle(): Promise<void>;
  destroy(): void;
}

export function createLogbookStore(deps: LogbookDeps): LogbookStore {
  const { storage, apiBase } = deps;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const timeoutMs = deps.requestTimeoutMs ?? 30000;
  const listeners = new Set<() => void>();

  let phase: Phase = 'booting';
  let session: Session | null = null;
  let me: Identity | null = null;
  let serverCases: CaseEntry[] = [];
  let memoryHeld: Held = emptyHeld();
  let held: Held = readHeld();
  let offline = false;
  let lastSyncedAt: number | null = null;
  let signInError: string | null = null;
  let notice: Notice | null = null;
  let noticeCounter = 0;
  let flushInFlight: Promise<void> | null = null;
  let activeSync: Promise<void> | null = null;
  let legacyReady: Promise<void> = Promise.resolve();
  let snapshot = computeSnapshot();
  let destroyed = false;

  function readHeld(): Held {
    if (!storage) return memoryHeld;
    return parseHeld(loadJson<unknown>(storage, HELD_KEY, null));
  }

  /** Re-read, change, write: never overwrite another tab's queued work with a stale copy. */
  function updateHeld(change: (current: Held) => Held): void {
    const next = change(readHeld());
    if (storage) storage.setItem(HELD_KEY, JSON.stringify(next));
    else memoryHeld = next;
    held = next;
  }

  function safeSet(key: string, value: string): void {
    try {
      storage?.setItem(key, value);
    } catch {
      // Quota or blocked storage: the in-memory copy still works for this page.
    }
  }

  function safeGet(key: string): string | null {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  function safeRemove(key: string): void {
    try {
      storage?.removeItem(key);
    } catch {
      // Nothing more to do.
    }
  }

  function computeSnapshot(): Snapshot {
    const current = session;
    let sync: SyncState = 'idle';
    if (current?.syncing) sync = 'syncing';
    else if (offline) sync = current?.rateLimited ? 'rate-limited' : 'offline';
    return {
      phase,
      me,
      cases: visibleCases(me, serverCases, held.pending),
      queuedIds: queuedCaseIds(me, held.pending),
      pendingCount: ownOps(me, held.pending).length,
      rejected: ownOps(me, held.rejected),
      foreignPending: hasForeignPending(me, held),
      sync,
      retryAt: current?.retryAt ?? null,
      lastSyncedAt,
      signInError,
      notice,
      storageBlocked: !storage,
    };
  }

  function emit(): void {
    if (destroyed) return;
    snapshot = computeSnapshot();
    for (const listener of listeners) listener();
  }

  function notify(text: string, tone: NoticeTone = 'info'): void {
    notice = { id: ++noticeCounter, text, tone };
    emit();
  }

  function saveCases(cases: unknown): void {
    if (!me) return;
    serverCases = scopedCases(me, cases);
    safeSet(cacheKey(me), JSON.stringify(serverCases));
  }

  function setIdentity(identity: Identity): void {
    const changed = identityKey(me) !== identityKey(identity);
    me = identity;
    if (changed) serverCases = scopedCases(me, loadJson<unknown>(storage, cacheKey(me), []));
  }

  async function api(current: Session, path: string, options: { method?: string; body?: unknown } = {}): Promise<any> {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimer(() => controller?.abort(), timeoutMs);
    let response: Response;
    try {
      response = await deps.fetch(apiBase + path, {
        method: options.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${current.code}`,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller?.signal,
      });
    } catch (error) {
      throw new ApiError(error instanceof Error && error.name === 'AbortError' ? 'request timed out' : 'network unavailable');
    } finally {
      clearTimer(timer);
    }
    if (!response.ok) {
      let message = `HTTP ${response.status}`;
      try {
        message = (await response.json()).error || message;
      } catch {
        // Keep the status text.
      }
      const header = response.headers.get('Retry-After');
      let retryAfter: number | undefined;
      if (header) retryAfter = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now();
      throw new ApiError(message, response.status, Number.isFinite(retryAfter) ? retryAfter : undefined);
    }
    return response.json();
  }

  async function sendQueued(current: Session): Promise<void> {
    while (session === current) {
      // Re-read inside the lock: another tab may have sent or added work meanwhile.
      held = readHeld();
      const [op] = ownOps(me, held.pending);
      if (!op) return;
      let result: { case?: CaseEntry } | undefined;
      let rejection: RejectedMutation | undefined;
      try {
        result = op.type === 'upsert'
          ? await api(current, '/cases', { method: 'POST', body: op.entry })
          : await api(current, `/cases/${encodeURIComponent(String(op.id))}`, { method: 'DELETE' });
      } catch (error) {
        const status = (error as ApiError).status;
        if (status === undefined || !VALIDATION_REJECTIONS.has(status)) throw error;
        rejection = { ...op, status, reason: (error as Error).message };
      }
      if (session !== current) return;
      if (!rejection) {
        const id = op.type === 'upsert' ? op.entry!.id : op.id;
        const cases = serverCases.filter((item) => item.id !== id);
        if (result?.case) cases.push(result.case);
        saveCases(cases);
      }
      updateHeld((fresh) => ({
        ...fresh,
        pending: fresh.pending.filter((item) => item.mutationId !== op.mutationId),
        rejected: rejection && !fresh.rejected.some((item) => item.mutationId === op.mutationId)
          ? fresh.rejected.concat(rejection)
          : fresh.rejected,
      }));
      if (rejection) notify('The server rejected a queued change. A copy is kept below your scan history.', 'error');
      else emit();
    }
  }

  async function flushQueue(current: Session): Promise<void> {
    while (flushInFlight) {
      // A previous sign-in may still have a write on the wire.
      try {
        await flushInFlight;
      } catch {
        // Its own sync handles that failure.
      }
    }
    if (session !== current) return;
    const task = () => sendQueued(current);
    flushInFlight = deps.withLock ? deps.withLock(FLUSH_LOCK, task) : task();
    try {
      await flushInFlight;
    } finally {
      flushInFlight = null;
    }
  }

  function scheduleRetry(current: Session, error: ApiError): void {
    offline = true;
    current.rateLimited = error.status === 429;
    const backoff = Math.min(60000, 2000 * 2 ** current.failures++);
    const delay = Math.min(2147483647, Math.max(backoff, error.retryAfter ?? 0));
    current.retryAt = now() + delay;
    current.retryTimer = setTimer(() => {
      current.retryTimer = null;
      current.retryAt = null;
      if (session === current) void sync();
    }, delay);
  }

  async function runSync(current: Session, manual: boolean): Promise<void> {
    try {
      if (!current.confirmed) {
        const identity = await api(current, '/me');
        if (session !== current) return;
        if (!isIdentity(identity) || !identityKey(identity)) throw new ApiError('Invalid account details');
        setIdentity(identity);
        current.confirmed = true;
        if (!current.startup) safeSet(CODE_KEY, current.code);
        if (current.fingerprint && safeGet(CODE_KEY) === current.code) {
          safeSet(SESSION_KEY, JSON.stringify({ identity, fingerprint: current.fingerprint }));
        }
        phase = 'ready';
        signInError = null;
        if (!current.startup) {
          notify(identity.role === 'fellow' ? `Signed in as ${identity.fellow.name}.` : 'Signed in. Faculty view is read-only.', 'success');
        } else emit();
      }
      do {
        if (ownOps(me, readHeld().pending).length) await flushQueue(current);
        if (session !== current) return;
        const data = await api(current, '/cases');
        if (session !== current) return;
        saveCases(data?.cases ?? []);
        held = readHeld();
      } while (ownOps(me, held.pending).length);
      current.failures = 0;
      current.rateLimited = false;
      offline = false;
      lastSyncedAt = now();
      if (manual) notify('Synced with the server.', 'success');
    } catch (raw) {
      if (session !== current) return;
      const error = raw instanceof ApiError ? raw : new ApiError((raw as Error)?.message ?? 'unexpected error');
      if (error.status === 401) {
        // Keep queued work on the device; only forget the code that stopped working.
        endSession(true);
        signInError = 'That access code isn’t valid or has expired. Ask your program director for a new one.';
        emit();
        return;
      }
      if (!current.confirmed && !current.startup) {
        endSession(false);
        signInError = `Can’t reach the server (${error.message}). Check your connection and try again.`;
        emit();
        return;
      }
      if (!current.confirmed && current.fingerprint) {
        const cached = loadJson<{ identity?: unknown; fingerprint?: string } | null>(storage, SESSION_KEY, null);
        if (cached?.fingerprint === current.fingerprint && isIdentity(cached.identity)) {
          setIdentity(cached.identity);
          phase = 'ready';
        }
      }
      scheduleRetry(current, error);
      if (manual) notify(error.status === 429 ? 'The server is busy. Retrying shortly.' : 'Can’t reach the server. Working offline.', 'warning');
    }
  }

  function sync(manual = false): Promise<void> {
    const current = session;
    if (!current) return Promise.resolve();
    if (current.syncing) {
      current.again = true;
      return activeSync ?? Promise.resolve();
    }
    if (current.retryTimer) {
      if (!manual || current.rateLimited) return Promise.resolve();
      clearTimer(current.retryTimer);
      current.retryTimer = null;
      current.retryAt = null;
    }
    current.syncing = true;
    current.again = false;
    emit();
    const run = runSync(current, manual).finally(() => {
      current.syncing = false;
      if (activeSync === run) activeSync = null;
      if (session !== current) return;
      emit();
      if (current.again && !current.retryTimer) void sync();
    });
    activeSync = run;
    return run;
  }

  function endSession(forgetCode: boolean): void {
    if (session) {
      clearTimer(session.retryTimer);
      session.retryTimer = null;
      if (forgetCode && safeGet(CODE_KEY) === session.code) safeRemove(CODE_KEY);
      if (forgetCode && session.fingerprint
        && loadJson<{ fingerprint?: string } | null>(storage, SESSION_KEY, null)?.fingerprint === session.fingerprint) {
        safeRemove(SESSION_KEY);
      }
    }
    session = null;
    offline = false;
    me = null;
    serverCases = [];
    lastSyncedAt = null;
    notice = null;
    phase = 'signed-out';
  }

  async function startSession(code: string, startup: boolean): Promise<void> {
    endSession(false);
    const current: Session = {
      code, startup, confirmed: false, failures: 0, retryTimer: null, syncing: false, again: false, rateLimited: false, retryAt: null,
    };
    session = current;
    phase = 'checking';
    signInError = null;
    emit();
    await legacyReady;
    if (deps.digest) {
      try {
        current.fingerprint = await deps.digest(JSON.stringify([apiBase, code]));
      } catch {
        // Without a fingerprint the offline identity cache is simply unused.
      }
    }
    if (session === current) await sync();
  }

  async function migrateLegacy(): Promise<void> {
    if (!storage || !deps.digest) return;
    // Capture the old page's values before awaiting anything.
    const previous = loadJson<unknown>(storage, LEGACY_ME_KEY, null);
    const legacyCases = loadJson<unknown>(storage, LEGACY_CACHE_KEY, []);
    const legacyQueue = loadJson<unknown>(storage, LEGACY_QUEUE_KEY, []);
    const prior = isIdentity(previous) ? previous : null;
    const owner = fellowOwner(prior);
    const priorId = prior?.role === 'fellow' ? prior.fellow.id : null;
    const consistentOwner = Boolean(owner) && Array.isArray(legacyCases)
      && legacyCases.every((item) => item?.fellowId == null || item.fellowId === priorId);
    const additions: Mutation[] = [];
    const ids: string[] = [];
    for (const op of Array.isArray(legacyQueue) ? legacyQueue : []) {
      if (op?.type !== 'upsert' && op?.type !== 'delete') continue;
      const id = op.type === 'upsert' ? op.entry?.id : op.id;
      // Same derivation as PR 0, so both pages agree on what is already migrated.
      const mutationId = `v2:${await deps.digest(JSON.stringify(op))}`;
      const entryOwner = op.entry?.fellowId;
      const certain = Boolean(id) && consistentOwner && (entryOwner == null || entryOwner === priorId);
      additions.push({ ...op, mutationId, owner: certain ? owner : null });
      ids.push(mutationId);
    }
    if (additions.length) {
      updateHeld((fresh) => {
        const known = new Set([...fresh.migrated, ...fresh.pending.map((op) => op.mutationId)]);
        const fresher = additions.filter((op) => !known.has(op.mutationId));
        if (!fresher.length) return fresh;
        return {
          ...fresh,
          pending: fresh.pending.concat(fresher),
          migrated: [...new Set([...fresh.migrated, ...ids])],
        };
      });
    }
    if (owner && prior && safeGet(cacheKey(prior)) === null) {
      const cases = scopedCases(prior, legacyCases);
      if (cases.length) safeSet(cacheKey(prior), JSON.stringify(cases));
    }
  }

  function runMigration(): Promise<void> {
    legacyReady = legacyReady.then(migrateLegacy).catch(() => {
      notify('Couldn’t copy older logbook data on this device.', 'warning');
    }).then(() => {
      held = readHeld();
      emit();
    });
    return legacyReady;
  }

  function enqueue(ops: Omit<Mutation, 'owner' | 'mutationId'>[]): boolean {
    const owner = fellowOwner(me);
    if (!owner || !ops.length) return false;
    const mutations: Mutation[] = ops.map((op) => ({ ...op, owner, mutationId: deps.mutationId() }));
    try {
      updateHeld((fresh) => ({ ...fresh, pending: fresh.pending.concat(mutations) }));
    } catch {
      notify('Couldn’t save this change on this device. Free up browser storage and try again.', 'error');
      return false;
    }
    emit();
    void sync();
    return true;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start() {
      held = readHeld();
      const migration = runMigration();
      const code = safeGet(CODE_KEY);
      if (code) await startSession(code, true);
      else {
        phase = 'signed-out';
        emit();
        await migration;
      }
    },
    signIn(code) {
      const trimmed = code.trim();
      if (!trimmed) {
        signInError = 'Enter your access code.';
        emit();
        return Promise.resolve();
      }
      return startSession(trimmed, false);
    },
    signOut() {
      endSession(true);
      notify('Signed out on this device.', 'info');
    },
    saveCase(draft, editingId) {
      if (me?.role !== 'fellow') return false;
      const id = editingId ?? newCaseId(now(), deps.random);
      const ok = enqueue([{ type: 'upsert', entry: entryFromDraft(draft, id, now()) }]);
      if (ok) notify(editingId ? 'Case updated.' : 'Scan logged.', 'success');
      return ok;
    },
    deleteCase(id) {
      if (me?.role !== 'fellow') return false;
      const entry = snapshot.cases.find((item) => item.id === id);
      if (!entry) return false;
      const ok = enqueue([{ type: 'delete', id, entry }]);
      if (ok) notify('Case deleted.', 'info');
      return ok;
    },
    enqueueImport(entries) {
      return enqueue(entries.map((entry) => ({ type: 'upsert' as const, entry })));
    },
    retry() {
      void sync(true);
    },
    handleStorage(key) {
      if (key === null || key === HELD_KEY) {
        held = readHeld();
        emit();
      }
      if (key === null || key === LEGACY_QUEUE_KEY) void runMigration();
      if (me && (key === null || key === cacheKey(me))) {
        serverCases = scopedCases(me, loadJson<unknown>(storage, cacheKey(me), serverCases));
        emit();
      }
    },
    handleOnline() {
      const current = session;
      if (!current || !offline || current.rateLimited) return;
      clearTimer(current.retryTimer);
      current.retryTimer = null;
      current.retryAt = null;
      void sync();
    },
    clearNotice(id) {
      if (!notice || (id !== undefined && notice.id !== id)) return;
      notice = null;
      emit();
    },
    notify,
    async idle() {
      for (;;) {
        await legacyReady;
        const pending = activeSync ?? flushInFlight;
        if (!pending) return;
        await pending.catch(() => undefined);
      }
    },
    destroy() {
      destroyed = true;
      if (session) clearTimer(session.retryTimer);
      session = null;
      listeners.clear();
    },
  };
}

/** Browser dependencies; kept here so the island stays small. */
export function browserDeps(apiBase: string, storage: StorageLike | null): LogbookDeps {
  const subtle = globalThis.crypto?.subtle;
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  return {
    storage,
    fetch: (input, init) => globalThis.fetch(input, init),
    apiBase,
    digest: subtle
      ? async (value) => {
        const hash = await subtle.digest('SHA-256', new TextEncoder().encode(value));
        return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
      }
      : undefined,
    mutationId: () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
    withLock: locks
      ? <T>(name: string, task: () => Promise<T>) => locks.request(name, task) as Promise<T>
      : undefined,
  };
}

/** localStorage, or null when the browser blocks it. */
export function probeStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    const probe = 'nufsm-lb-probe';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}
