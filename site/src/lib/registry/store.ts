// Registry session and save engine, framework-free so it can be tested without a browser.
// The Worker's PUT /fellows/:id reads the row and rewrites all of it, so two overlapping PUTs for
// one fellow can silently undo each other. Every PUT for a fellow therefore goes through that
// fellow's lane, which allows one in flight at a time. Lanes are independent of each other.
import { effScans, clampLevel, type Assessment, type Fellow } from './framework.ts';

export const CODE_KEY = 'nufsm-faculty-code';
export const API_URL_KEY = 'nufsm-api-url';
export const EXPORT_PREFIX = 'pocus-registry-';
export const SAVE_DEBOUNCE_MS = 600;
export const MIN_CODE_LENGTH = 12;
export const FELLOW_CODE_MESSAGE = "That's a fellow code — it works on the Case Logbook page, not here.";

export type Phase = 'booting' | 'signed-out' | 'ready';
export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';
export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export interface SaveState {
  status: SaveStatus;
  error?: string;
}

export interface SaveSummary extends SaveState {
  savedAt: number | null;
  /** Fellows whose latest changes have not reached the server. */
  failed: string[];
}

export interface Snapshot {
  phase: Phase;
  sessionId: number | null;
  /** A faculty code is being verified. */
  checking: boolean;
  /** First roster fetch after sign-in. */
  loading: boolean;
  refreshing: boolean;
  loadError: string | null;
  fellows: Fellow[];
  saves: Record<string, SaveState>;
  summary: SaveSummary;
  signInError: string | null;
  /** A stored code could not be checked because the server was unreachable. */
  hasSavedCode: boolean;
  notice: { id: number; text: string; tone: NoticeTone } | null;
  storageBlocked: boolean;
  lastSyncedAt: number | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface RegistryDeps {
  storage: StorageLike | null;
  fetch: typeof fetch;
  apiBase: string;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  requestTimeoutMs?: number;
}

export interface ImportRecord {
  name: string;
  cohort: string;
  assessment: Assessment;
}

export type CodeResult = { ok: true; code: string } | { ok: false; error: string };
export interface ImportSummary { added: number; skipped: number; error?: string }

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

/** localStorage, or null when the browser blocks it. */
export function probeStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    const probe = 'nufsm-registry-probe';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** The API base: a valid origin-local `nufsm-api-url` override wins over the configured default. */
export function resolveApiBase(storage: StorageLike | null, defaultBase: string): string {
  try {
    const override = storage?.getItem(API_URL_KEY);
    if (override) {
      const url = new URL(override);
      const loopback = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
      if (url.protocol === 'https:' || loopback) return override;
    }
  } catch {
    // Blocked storage or a malformed override: use the default.
  }
  return defaultBase;
}

export const normalizeName = (name: unknown): string => String(name ?? '').trim().toLowerCase();

export function fromServer(raw: any): Fellow {
  const assessment = raw.assessment ?? {};
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    cohort: String(raw.cohort ?? ''),
    code: String(raw.code ?? ''),
    levels: assessment.levels || {},
    scans: assessment.scans || {},
    milestones: assessment.milestones || {},
    notes: assessment.notes || '',
    logCounts: raw.logCounts || {},
  };
}

interface CodeOp {
  body: { regenerateCode: true } | { code: string };
  resolve: (result: CodeResult) => void;
}

interface AssessmentPatch {
  levels: Record<string, number>;
  scans: Record<string, number>;
  milestones: Record<string, boolean>;
  notes?: string;
}

function emptyPatch(): AssessmentPatch {
  return { levels: {}, scans: {}, milestones: {} };
}

function hasPatch(patch: AssessmentPatch): boolean {
  return Object.keys(patch.levels).length > 0
    || Object.keys(patch.scans).length > 0
    || Object.keys(patch.milestones).length > 0
    || patch.notes !== undefined;
}

function mergePatch(into: AssessmentPatch, addition: Partial<Assessment>): void {
  if (addition.levels) Object.assign(into.levels, addition.levels);
  if (addition.scans) Object.assign(into.scans, addition.scans);
  if (addition.milestones) Object.assign(into.milestones, addition.milestones);
  if (addition.notes !== undefined) into.notes = addition.notes;
}

function applyPatch(fellow: Fellow, patch: AssessmentPatch): Partial<Fellow> {
  return {
    levels: { ...fellow.levels, ...patch.levels },
    scans: { ...fellow.scans, ...patch.scans },
    milestones: { ...fellow.milestones, ...patch.milestones },
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
  };
}

interface Lane {
  timer: unknown;
  running: Promise<void> | null;
  /** The request in flight is a code change. */
  runningCode: boolean;
  /** The assessment has changes the server has not accepted. */
  dirty: boolean;
  /** Specific fields edited locally since the last server acknowledgment. */
  dirtyPatch: AssessmentPatch;
  /** Fields currently on the wire in an in-flight assessment PUT. */
  inFlightPatch: AssessmentPatch | null;
  /** Set when a code rotation had an uncertain network/timeout error; pauses auto-save until retry/refresh. */
  codeUncertain: boolean;
  /** Set when this session loaded the roster while a prior session's PUT was still on the wire. */
  needsRefresh: boolean;
  failed: boolean;
  error: string | null;
  savedOnce: boolean;
  removing: boolean;
  codeOps: CodeOp[];
  /** Bumped by every local edit and every completed save; guards refresh merges. */
  version: number;
  codeVersion: number;
}

interface Session {
  id: number;
  code: string;
  lanes: Map<string, Lane>;
  removed: Set<string>;
  refreshing: Promise<void> | null;
  importing: boolean;
}

export type RegistryStore = ReturnType<typeof createRegistryStore>;

export function createRegistryStore(deps: RegistryDeps) {
  const { storage, apiBase } = deps;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const timeoutMs = deps.requestTimeoutMs ?? 30000;
  const listeners = new Set<() => void>();

  let sessionCounter = 0;
  let session: Session | null = null;
  // Tracks the actual network request per fellow across sessions and timeouts so a delayed or
  // timed-out PUT can never land on the Worker after a newer PUT for the same fellow.
  const wireByFellow = new Map<string, Promise<void>>();
  // Unsaved field-level assessment edits preserved across a mid-session 401/403 expiry.
  const stashedEdits = new Map<string, AssessmentPatch>();
  let phase: Phase = 'booting';
  let checking = false;
  let loading = false;
  let loadError: string | null = null;
  let fellows: Fellow[] = [];
  let signInError: string | null = null;
  let hasSavedCode = false;
  let notice: Snapshot['notice'] = null;
  let noticeCounter = 0;
  let lastSyncedAt: number | null = null;
  let savedAt: number | null = null;
  let storageBlocked = !storage;
  let destroyed = false;
  let snapshot = computeSnapshot();

  function readCode(): string {
    try {
      return storage?.getItem(CODE_KEY) ?? '';
    } catch {
      return '';
    }
  }

  function writeCode(code: string | null): void {
    try {
      if (code === null) storage?.removeItem(CODE_KEY);
      else storage?.setItem(CODE_KEY, code);
    } catch {
      storageBlocked = true;
    }
  }

  function laneState(lane: Lane): SaveState {
    if (lane.running) return { status: 'saving' };
    if (lane.failed) return { status: 'error', error: lane.error ?? 'save failed' };
    if (lane.dirty || lane.codeOps.length) return { status: 'pending' };
    return { status: lane.savedOnce ? 'saved' : 'idle' };
  }

  function computeSnapshot(): Snapshot {
    const saves: Record<string, SaveState> = {};
    const failed: string[] = [];
    let error: string | undefined;
    const seen = new Set<SaveStatus>();
    for (const [id, lane] of session?.lanes ?? []) {
      const state = laneState(lane);
      saves[id] = state;
      seen.add(state.status);
      if (lane.failed) {
        failed.push(id);
        error = lane.error ?? undefined;
      }
    }
    // A failure stays visible while other fellows keep saving.
    const status = (['error', 'saving', 'pending', 'saved'] as const).find((item) => seen.has(item)) ?? 'idle';
    return {
      phase,
      sessionId: session?.id ?? null,
      checking,
      loading,
      refreshing: Boolean(session?.refreshing),
      loadError,
      fellows,
      saves,
      summary: { status, error, savedAt, failed },
      signInError,
      hasSavedCode,
      notice,
      storageBlocked,
      lastSyncedAt,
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

  function newSession(code: string): Session {
    return { id: ++sessionCounter, code, lanes: new Map(), removed: new Set(), refreshing: null, importing: false };
  }

  /** A late response belongs to a session that has ended and must be discarded. */
  const isCurrent = (current: Session) => !destroyed && session?.id === current.id;

  function dropLane(lane: Lane, reason: string): void {
    if (lane.timer !== null) clearTimer(lane.timer);
    lane.timer = null;
    for (const op of lane.codeOps.splice(0)) op.resolve({ ok: false, error: reason });
  }

  function endSession(): void {
    for (const lane of session?.lanes.values() ?? []) dropLane(lane, 'You are signed out.');
    session = null;
    sessionCounter++;
    fellows = [];
    checking = false;
    loading = false;
    loadError = null;
    lastSyncedAt = null;
    savedAt = null;
  }

  /** The code stopped working mid-session: forget it, preserve unsaved field edits, and ask again. */
  function expire(): void {
    let unsaved = 0;
    for (const [id, lane] of session?.lanes ?? []) {
      const combined = emptyPatch();
      if (lane.inFlightPatch) mergePatch(combined, lane.inFlightPatch);
      if (lane.dirty || lane.failed || (lane.running && !lane.runningCode)) mergePatch(combined, lane.dirtyPatch);
      if (hasPatch(combined)) {
        const existing = stashedEdits.get(id) ?? emptyPatch();
        mergePatch(existing, combined);
        stashedEdits.set(id, existing);
        unsaved++;
      }
    }
    writeCode(null);
    endSession();
    phase = 'signed-out';
    notice = null;
    signInError = 'Your sign-in expired or the faculty code changed. Sign in again.'
      + (unsaved ? ` Unsaved changes for ${unsaved} fellow${unsaved === 1 ? '' : 's'} are held on this page and will save once you sign back in.` : '');
    emit();
  }

  async function api(
    current: Session,
    path: string,
    options: { method?: string; body?: unknown; fellowWireId?: string } = {},
  ): Promise<any> {
    const requestInit: RequestInit = {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${current.code}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    };

    let timer: unknown = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimer(() => reject(new ApiError('request timed out')), timeoutMs);
    });

    const parseJson = async (response: Response): Promise<any> => {
      if (response.status === 401 || response.status === 403) {
        if (isCurrent(current) && phase === 'ready') expire();
        throw new ApiError('sign-in expired', response.status);
      }
      if (!response.ok) {
        let message = `HTTP ${response.status}`;
        try {
          const errBody = await Promise.race([response.json(), timeoutPromise]);
          message = errBody?.error || message;
        } catch (err) {
          if (err instanceof ApiError) throw err;
        }
        throw new ApiError(message, response.status);
      }
      return await Promise.race([response.json(), timeoutPromise]);
    };

    try {
      if (!options.fellowWireId) {
        const controller = new AbortController();
        const onTimeout = timeoutPromise.catch((err) => {
          controller.abort();
          throw err;
        });
        let response: Response;
        try {
          response = await Promise.race([
            deps.fetch(apiBase + path, { ...requestInit, signal: controller.signal })
              .catch(() => { throw new ApiError(controller.signal.aborted ? 'request timed out' : 'network unavailable'); }),
            onTimeout,
          ]);
        } catch (err) {
          if (err instanceof ApiError) throw err;
          throw new ApiError('network unavailable');
        }
        return await parseJson(response);
      }

      // For per-fellow mutations (PUT/DELETE), do not abort the underlying fetch on timeout:
      // an aborted fetch can still commit on the Worker. Instead, hold the fellow's wire slot
      // until the fetch settles while racing queue wait, headers, AND response body against timeoutMs.
      const wireId = options.fellowWireId;
      const previous = wireByFellow.get(wireId) ?? Promise.resolve();
      await Promise.race([previous, timeoutPromise]);

      if (!isCurrent(current)) {
        throw new ApiError('You are signed out.');
      }

      let releaseWire!: () => void;
      const wireGate = new Promise<void>((resolve) => { releaseWire = resolve; });
      wireByFellow.set(wireId, wireGate);

      let rawFetch: Promise<Response>;
      try {
        rawFetch = deps.fetch(apiBase + path, requestInit);
      } catch {
        releaseWire();
        if (wireByFellow.get(wireId) === wireGate) wireByFellow.delete(wireId);
        throw new ApiError('network unavailable');
      }
      rawFetch.then(
        () => {
          releaseWire();
          if (wireByFellow.get(wireId) === wireGate) wireByFellow.delete(wireId);
        },
        () => {
          releaseWire();
          if (wireByFellow.get(wireId) === wireGate) wireByFellow.delete(wireId);
        },
      );

      const response = await Promise.race([
        rawFetch.catch(() => { throw new ApiError('network unavailable'); }),
        timeoutPromise,
      ]);
      return await parseJson(response);
    } finally {
      if (timer !== null) clearTimer(timer);
    }
  }

  const fellowPath = (id: string) => `/fellows/${encodeURIComponent(id)}`;
  const findFellow = (id: string) => fellows.find((fellow) => fellow.id === id);
  const replaceFellow = (id: string, patch: Partial<Fellow>) => {
    fellows = fellows.map((fellow) => fellow.id === id ? { ...fellow, ...patch } : fellow);
  };

  function laneFor(current: Session, id: string): Lane {
    let lane = current.lanes.get(id);
    if (!lane) {
      lane = {
        timer: null, running: null, runningCode: false, dirty: false, dirtyPatch: emptyPatch(), inFlightPatch: null,
        codeUncertain: false, needsRefresh: false, failed: false, error: null, savedOnce: false, removing: false,
        codeOps: [], version: 0, codeVersion: 0,
      };
      current.lanes.set(id, lane);
    }
    return lane;
  }

  /** Starts the lane's next request if none is in flight. Code changes go before assessment saves. */
  function pump(current: Session, id: string): void {
    const lane = current.lanes.get(id);
    if (!isCurrent(current) || !lane || lane.running || lane.removing) return;
    const op = lane.codeOps.shift();
    const task = op ? () => sendCode(current, id, lane, op)
      : lane.dirty && !lane.failed && lane.timer === null ? () => sendAssessment(current, id, lane)
        : null;
    if (!task) return;
    lane.runningCode = Boolean(op);
    // Deferred a microtask so `running` is set before the request starts.
    lane.running = Promise.resolve().then(task).finally(() => {
      lane.running = null;
      lane.runningCode = false;
      if (!isCurrent(current)) return;
      pump(current, id);
      emit();
    });
    emit();
  }

  async function sendAssessment(current: Session, id: string, lane: Lane): Promise<void> {
    let fellow = findFellow(id);
    if (!isCurrent(current) || !fellow) return;
    const sent = lane.version;
    const sentPatch = lane.dirtyPatch;
    lane.dirty = false;
    lane.dirtyPatch = emptyPatch();
    lane.inFlightPatch = sentPatch;
    try {
      let payloadAssessment: Assessment = {
        levels: fellow.levels,
        scans: fellow.scans,
        milestones: fellow.milestones,
        notes: fellow.notes,
      };
      // If the roster was loaded while a prior session's PUT was still on the wire, wait for that
      // wire write to settle and re-fetch the fellow's committed server state before saving.
      if (lane.needsRefresh) {
        const prior = wireByFellow.get(id);
        if (prior) {
          let waitTimer: unknown = null;
          try {
            await Promise.race([
              prior,
              new Promise<never>((_, reject) => {
                waitTimer = setTimer(() => reject(new ApiError('request timed out')), timeoutMs);
              }),
            ]);
          } finally {
            if (waitTimer !== null) clearTimer(waitTimer);
          }
        }
        if (!isCurrent(current)) return;
        const freshData = await api(current, '/fellows');
        if (!isCurrent(current)) return;
        const freshRaw = (freshData.fellows ?? []).find((item: any) => String(item.id) === id);
        if (freshRaw) {
          const fresh = fromServer(freshRaw);
          const sentMerged = applyPatch(fresh, sentPatch);
          payloadAssessment = {
            levels: sentMerged.levels ?? fresh.levels,
            scans: sentMerged.scans ?? fresh.scans,
            milestones: sentMerged.milestones ?? fresh.milestones,
            notes: sentMerged.notes ?? fresh.notes,
          };
          // Reapply any newer edits made while the GET was in flight so the follow-up PUT keeps them.
          const localMerged = applyPatch({ ...fresh, ...payloadAssessment }, lane.dirtyPatch);
          replaceFellow(id, { ...fresh, ...payloadAssessment, ...localMerged });
        }
        lane.needsRefresh = false;
      }
      await api(current, fellowPath(id), {
        method: 'PUT',
        body: { assessment: payloadAssessment },
        fellowWireId: id,
      });
      if (!isCurrent(current)) return;
      lane.inFlightPatch = null;
      lane.version++;
      lane.savedOnce = true;
      lane.error = null;
      savedAt = lastSyncedAt = now();
    } catch (error) {
      lane.inFlightPatch = null;
      if (!isCurrent(current)) return;
      lane.dirty = true;
      // Re-attach the unacknowledged patch under any newer edits made while the PUT was in flight.
      const combined = emptyPatch();
      mergePatch(combined, sentPatch);
      mergePatch(combined, lane.dirtyPatch);
      lane.dirtyPatch = combined;
      // A newer edit made during the request gets its own attempt.
      if (lane.version === sent) {
        lane.failed = true;
        lane.error = (error as Error).message;
      }
    }
  }

  async function sendCode(current: Session, id: string, lane: Lane, op: CodeOp): Promise<void> {
    let uncertainWireError: string | null = null;
    try {
      const result = await api(current, fellowPath(id), { method: 'PUT', body: op.body, fellowWireId: id });
      if (!isCurrent(current)) return op.resolve({ ok: false, error: 'You are signed out.' });
      const code = String(result.fellow.code);
      // Only the code: the response's assessment may be older than local edits.
      replaceFellow(id, { code });
      lane.codeVersion++;
      savedAt = lastSyncedAt = now();
      op.resolve({ ok: true, code });
    } catch (error) {
      const apiErr = error as ApiError;
      // If the connection dropped or timed out, the Worker may still be processing the rotation:
      // pause automatic assessment follow-up until the user retries or refreshes.
      if (apiErr.status === undefined) uncertainWireError = apiErr.message;
      op.resolve({ ok: false, error: apiErr.message });
    } finally {
      if (uncertainWireError) {
        lane.codeUncertain = true;
        if (lane.dirty) {
          lane.failed = true;
          lane.error = uncertainWireError;
        }
      } else {
        // On success or a definitive HTTP rejection (e.g. 400/409), flush any waiting assessment edits.
        lane.codeUncertain = false;
        lane.failed = false;
        lane.error = null;
      }
    }
  }

  function edit(id: string, change: (fellow: Fellow) => { full: Partial<Fellow>; delta: Partial<Assessment> } | null): void {
    const current = session;
    const fellow = findFellow(id);
    if (!current || phase !== 'ready' || !fellow) return;
    const lane = laneFor(current, id);
    if (lane.removing) return;
    const result = change(fellow);
    if (!result) return;
    replaceFellow(id, result.full);
    mergePatch(lane.dirtyPatch, result.delta);
    lane.version++;
    lane.dirty = true;
    // After an uncertain code-rotation failure, keep autosave paused until the user retries or refreshes.
    if (lane.codeUncertain) {
      lane.failed = true;
      lane.error = lane.error ?? 'Previous code change did not confirm; retry or refresh.';
      emit();
      return;
    }
    lane.failed = false;
    lane.error = null;
    if (lane.timer !== null) clearTimer(lane.timer);
    lane.timer = setTimer(() => {
      lane.timer = null;
      pump(current, id);
    }, SAVE_DEBOUNCE_MS);
    emit();
  }

  function changeCode(id: string, body: CodeOp['body']): Promise<CodeResult> {
    const current = session;
    if (!current || phase !== 'ready' || !findFellow(id)) {
      return Promise.resolve({ ok: false, error: 'Fellow not found.' });
    }
    const lane = laneFor(current, id);
    if (lane.removing) return Promise.resolve({ ok: false, error: 'This fellow is being removed.' });
    // The waiting assessment edit is sent right after the code change instead.
    if (lane.timer !== null) clearTimer(lane.timer);
    lane.timer = null;
    return new Promise((resolve) => {
      lane.codeOps.push({ body, resolve });
      pump(current, id);
      emit();
    });
  }

  function retrySave(fellowId?: string): void {
    const current = session;
    if (!current) return;
    for (const [id, lane] of current.lanes) {
      if ((fellowId && id !== fellowId) || !lane.failed) continue;
      lane.codeUncertain = false;
      lane.failed = false;
      lane.error = null;
      pump(current, id);
    }
    emit();
  }

  function mergeRoster(current: Session, incoming: Fellow[], marks: Map<string, [number, number]>): void {
    const local = new Map(fellows.map((fellow) => [fellow.id, fellow]));
    const merged = incoming.filter((fellow) => !current.removed.has(fellow.id)).map((fresh) => {
      const mine = local.get(fresh.id);
      local.delete(fresh.id);
      const lane = current.lanes.get(fresh.id);
      if (!mine || !lane) return fresh;
      const [version, codeVersion] = marks.get(fresh.id) ?? [0, 0];
      const next = { ...fresh };
      if (lane.dirty || lane.running || lane.version !== version) {
        const { levels, scans, milestones, notes } = mine;
        Object.assign(next, { levels, scans, milestones, notes });
      }
      if (lane.codeOps.length || lane.runningCode || lane.codeVersion !== codeVersion) next.code = mine.code;
      return next;
    });
    for (const [id, fellow] of local) {
      // Added while the request was on the wire: keep it. Otherwise it was removed elsewhere.
      if (!marks.has(id)) merged.push(fellow);
      else {
        current.removed.add(id);
        const lane = current.lanes.get(id);
        if (lane) dropLane(lane, 'This fellow was removed.');
        current.lanes.delete(id);
      }
    }
    fellows = merged;
  }

  function refresh(announce = true): Promise<void> {
    const current = session;
    if (!current || phase !== 'ready') return Promise.resolve();
    if (current.refreshing) return current.refreshing;
    const marks = new Map<string, [number, number]>(fellows.map((fellow) => {
      const lane = current.lanes.get(fellow.id);
      return [fellow.id, [lane?.version ?? 0, lane?.codeVersion ?? 0]];
    }));
    const wireActiveAtStart = new Set(wireByFellow.keys());
    loadError = null;
    current.refreshing = (async () => {
      try {
        const data = await api(current, '/fellows');
        if (!isCurrent(current)) return;
        mergeRoster(current, (data.fellows ?? []).map(fromServer), marks);
        for (const [id, lane] of current.lanes) {
          if (!wireActiveAtStart.has(id) && !wireByFellow.has(id)) lane.needsRefresh = false;
          if (lane.codeUncertain && !lane.running) lane.codeUncertain = false;
        }
        lastSyncedAt = now();
        if (stashedEdits.size) {
          let restored = 0;
          for (const [id, patch] of stashedEdits) {
            const target = findFellow(id);
            if (!target) continue;
            replaceFellow(id, applyPatch(target, patch));
            const lane = laneFor(current, id);
            mergePatch(lane.dirtyPatch, patch);
            lane.version++;
            lane.dirty = true;
            lane.failed = false;
            lane.error = null;
            pump(current, id);
            restored++;
          }
          stashedEdits.clear();
          if (restored) {
            notify(`Restored unsaved changes for ${restored} fellow${restored === 1 ? '' : 's'} and retrying save.`, 'info');
          }
        }
        if (announce) notify('Roster and logbook counts refreshed.', 'success');
      } catch (error) {
        if (!isCurrent(current)) return;
        loadError = (error as Error).message;
        notify(`Couldn’t load the roster: ${loadError}.`, 'error');
      } finally {
        if (isCurrent(current)) {
          current.refreshing = null;
          loading = false;
          emit();
        }
      }
    })();
    emit();
    return current.refreshing;
  }

  async function verify(code: string, fromStorage: boolean): Promise<void> {
    const current = newSession(code);
    session = current;
    checking = true;
    signInError = null;
    hasSavedCode = false;
    notice = null;
    emit();
    try {
      const identity = await api(current, '/me');
      if (!isCurrent(current)) return;
      if (identity?.role !== 'faculty') {
        if (fromStorage) writeCode(null);
        endSession();
        phase = 'signed-out';
        signInError = FELLOW_CODE_MESSAGE;
        emit();
        return;
      }
    } catch (error) {
      if (!isCurrent(current)) return;
      const { status, message } = error as ApiError;
      const rejected = status === 401 || status === 403;
      if (rejected && fromStorage) writeCode(null);
      endSession();
      phase = 'signed-out';
      // An unreachable server says nothing about the code, so a stored one is kept.
      hasSavedCode = fromStorage && !rejected;
      signInError = !rejected ? `Can’t reach the server: ${message}.`
        : fromStorage ? 'Your saved code no longer works. Sign in again.' : 'Code not recognized.';
      emit();
      return;
    }
    if (!fromStorage) writeCode(code);
    checking = false;
    phase = 'ready';
    loading = true;
    // Wait for any in-flight PUTs from a previous session so the initial roster fetch sees them.
    if (wireByFellow.size) {
      let wireTimer: unknown = null;
      await Promise.race([
        Promise.all([...wireByFellow.values()]),
        new Promise<void>((resolve) => { wireTimer = setTimer(resolve, timeoutMs); }),
      ]);
      if (wireTimer !== null) clearTimer(wireTimer);
      if (!isCurrent(current)) return;
      // Any fellow whose prior-session PUT is still on the wire must re-sync before its first new PUT.
      for (const id of wireByFellow.keys()) {
        laneFor(current, id).needsRefresh = true;
      }
    }
    await refresh(false);
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async start(): Promise<void> {
      const code = readCode();
      if (code) return verify(code, true);
      phase = 'signed-out';
      emit();
    },

    async signIn(code: string): Promise<void> {
      const trimmed = code.trim();
      if (checking) return;
      if (!trimmed) {
        signInError = 'Enter the faculty access code.';
        emit();
        return;
      }
      return verify(trimmed, false);
    },

    signOut(): void {
      stashedEdits.clear();
      writeCode(null);
      endSession();
      phase = 'signed-out';
      signInError = null;
      hasSavedCode = false;
      notice = null;
      emit();
    },

    refresh: () => refresh(true),

    setLevel(id: string, key: string, level: number): void {
      edit(id, (fellow) => {
        const next = clampLevel(level);
        return next === (fellow.levels[key] || 0)
          ? null
          : { full: { levels: { ...fellow.levels, [key]: next } }, delta: { levels: { [key]: next } } };
      });
    },

    setScans(id: string, domainId: string, value: number): void {
      if (!Number.isFinite(value)) return;
      const next = Math.max(0, Math.trunc(value));
      edit(id, (fellow) => {
        if (next === effScans(fellow, domainId)) return null;
        const fromLog = fellow.logCounts[domainId] || 0;
        if (next < fromLog) {
          notify(`${fromLog} of these come from the fellow's logbook, so the count stays at ${fromLog}. Edit or delete those cases there instead.`, 'warning');
        }
        return { full: { scans: { ...fellow.scans, [domainId]: next } }, delta: { scans: { [domainId]: next } } };
      });
    },

    setMilestone(id: string, milestoneId: string, done: boolean): void {
      edit(id, (fellow) => ({
        full: { milestones: { ...fellow.milestones, [milestoneId]: done } },
        delta: { milestones: { [milestoneId]: done } },
      }));
    },

    setNotes(id: string, notes: string): void {
      edit(id, (fellow) => notes === fellow.notes ? null : { full: { notes }, delta: { notes } });
    },

    retrySave,

    async addFellow(name: string, cohort: string): Promise<{ ok: true; fellow: Fellow } | { ok: false; error: string }> {
      const current = session;
      const trimmed = name.trim();
      if (!current || phase !== 'ready') return { ok: false, error: 'You are signed out.' };
      if (!trimmed) return { ok: false, error: 'Enter a name.' };
      try {
        const result = await api(current, '/fellows', { method: 'POST', body: { name: trimmed, cohort } });
        if (!isCurrent(current)) return { ok: false, error: 'You are signed out.' };
        const fellow = fromServer(result.fellow);
        if (!current.removed.has(fellow.id) && !findFellow(fellow.id)) fellows = [...fellows, fellow];
        notify(`${fellow.name} added.`, 'success');
        return { ok: true, fellow };
      } catch (error) {
        return { ok: false, error: (error as Error).message };
      }
    },

    async removeFellow(id: string): Promise<boolean> {
      const current = session;
      const fellow = findFellow(id);
      if (!current || phase !== 'ready' || !fellow) return false;
      const lane = laneFor(current, id);
      if (lane.removing) return false;
      lane.removing = true;
      dropLane(lane, 'This fellow is being removed.');
      try {
        // Let a write already on the wire finish so it cannot land after the delete.
        await lane.running;
        if (!isCurrent(current)) return false;
        await api(current, fellowPath(id), { method: 'DELETE', fellowWireId: id });
        if (!isCurrent(current)) return false;
        current.removed.add(id);
        current.lanes.delete(id);
        fellows = fellows.filter((item) => item.id !== id);
        notify(`${fellow.name} removed.`, 'success');
        return true;
      } catch (error) {
        if (!isCurrent(current)) return false;
        lane.removing = false;
        pump(current, id);
        notify(`Couldn’t remove ${fellow.name}: ${(error as Error).message}.`, 'error');
        return false;
      }
    },

    regenerateCode: (id: string) => changeCode(id, { regenerateCode: true }),

    async setCustomCode(id: string, code: string): Promise<CodeResult> {
      const trimmed = code.trim();
      if (trimmed.length < MIN_CODE_LENGTH) {
        return { ok: false, error: `Too short — use at least ${MIN_CODE_LENGTH} characters.` };
      }
      return changeCode(id, { code: trimmed });
    },

    /** Creates each record on the server unless a fellow with the same name already exists. */
    async importFellows(records: ImportRecord[], expectedSessionId?: number): Promise<ImportSummary> {
      const current = session;
      const summary: ImportSummary = { added: 0, skipped: 0 };
      if (!current || phase !== 'ready' || current.importing
          || (expectedSessionId !== undefined && current.id !== expectedSessionId)) {
        return { ...summary, error: 'Import is not available right now.' };
      }
      // Without the roster there is nothing to dedupe against.
      if (lastSyncedAt === null) return { ...summary, error: 'the roster has not loaded yet; refresh first' };
      current.importing = true;
      try {
        for (const record of records) {
          // Checked each time: the roster can change while earlier records are being created.
          const name = normalizeName(record.name);
          if (!name || fellows.some((fellow) => normalizeName(fellow.name) === name)) {
            summary.skipped++;
            continue;
          }
          const result = await api(current, '/fellows', { method: 'POST', body: record });
          if (!isCurrent(current)) return { ...summary, error: 'You are signed out.' };
          const fellow = fromServer(result.fellow);
          if (!current.removed.has(fellow.id) && !findFellow(fellow.id)) {
            fellows = [...fellows, fellow];
          }
          summary.added++;
          emit();
        }
      } catch (error) {
        summary.error = (error as Error).message;
      } finally {
        current.importing = false;
      }
      return summary;
    },

    notify,

    clearNotice(id?: number): void {
      if (!notice || (id !== undefined && notice.id !== id)) return;
      notice = null;
      emit();
    },

    /** Resolves when no save is in flight (tests). */
    async idle(): Promise<void> {
      for (;;) {
        const running = [...(session?.lanes.values() ?? [])].flatMap((lane) => lane.running ? [lane.running] : []);
        if (!running.length) return;
        await Promise.all(running);
      }
    },

    destroy(): void {
      destroyed = true;
      for (const lane of session?.lanes.values() ?? []) dropLane(lane, 'Page closed.');
      listeners.clear();
    },
  };
}
