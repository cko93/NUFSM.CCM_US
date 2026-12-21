import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  CACHE_PREFIX, CODE_KEY, HELD_KEY, SESSION_KEY, cacheKey, emptyHeld, entryFromDraft, filterCases, localDate,
  parseHeld, resolveApiBase, validateDraft, visibleCases,
} from '../src/lib/logbook/core.ts';
import { parseHints } from '../src/lib/logbook/domains.ts';
import { FLUSH_LOCK, createLogbookStore } from '../src/lib/logbook/store.ts';
import { buildCsv, buildJson, exportFilename, parseLegacyImport } from '../src/lib/logbook/transfer.ts';

const API = 'http://localhost:8743/api';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

class MemoryStorage {
  constructor(seed = {}) { this.map = new Map(Object.entries(seed)); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
  json(key) { return JSON.parse(this.getItem(key)); }
}

/** A fake Worker /api with the same auth, upsert and delete semantics, plus fault injection. */
function fakeWorker() {
  const fellows = new Map([
    ['CODE-A-123456', { id: 'fA', name: 'Fellow A', cohort: 'CCM-1' }],
    ['CODE-B-123456', { id: 'fB', name: 'Fellow B', cohort: 'CCM-2' }],
  ]);
  const server = {
    cases: new Map(),
    requests: [],
    attempts: [],
    faults: [],
    gates: [],
    online: true,
    fellows,
  };
  const reply = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  server.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = new URL(url).pathname.replace(/^\/api/, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    const request = { method, path, body, code: init.headers?.Authorization?.slice(7) };
    server.attempts.push(request);
    const gate = server.gates.find((item) => item.match(request) && !item.used);
    if (gate) {
      gate.used = true;
      await gate.promise;
    }
    if (!server.online) throw new TypeError('Failed to fetch');
    server.requests.push(request);
    const faultIndex = server.faults.findIndex((item) => item.method === method && item.path === path);
    if (faultIndex !== -1) {
      const [fault] = server.faults.splice(faultIndex, 1);
      return reply({ error: 'injected' }, fault.status, fault.headers);
    }
    const code = request.code;
    const who = code === 'FACULTY-CODE-1' ? { role: 'faculty' } : fellows.has(code) ? { role: 'fellow', fellow: fellows.get(code) } : null;
    if (!who) return reply({ error: 'invalid or missing access code' }, 401);
    if (path === '/me') return reply(who);
    if (path === '/cases' && method === 'GET') {
      const all = [...server.cases.values()];
      return reply({ cases: who.role === 'faculty' ? all.map((item) => ({ ...item, fellow: 'x' })) : all.filter((item) => item.fellowId === who.fellow.id) });
    }
    if (path === '/cases' && method === 'POST') {
      if (who.role !== 'fellow') return reply({ error: 'only fellows log cases' }, 403);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date ?? '')) return reply({ error: 'date (YYYY-MM-DD) required' }, 400);
      const existing = server.cases.get(body.id);
      if (existing && existing.fellowId !== who.fellow.id) return reply({ error: 'not your case' }, 403);
      const saved = { ...body, fellowId: who.fellow.id, ts: 1 };
      server.cases.set(body.id, saved);
      return reply({ case: saved });
    }
    if (path.startsWith('/cases/') && method === 'DELETE') {
      server.cases.delete(decodeURIComponent(path.slice(7)));
      return reply({ ok: true });
    }
    return reply({ error: 'not found' }, 404);
  };
  /** Holds the next matching request until release() is called. */
  server.hold = (match) => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    server.gates.push({ match, promise, used: false });
    return release;
  };
  server.posts = () => server.requests.filter((item) => item.method === 'POST' && item.path === '/cases');
  return server;
}

function fakeClock() {
  let time = 1_700_000_000_000;
  const timers = new Map();
  let next = 1;
  return {
    now: () => time,
    setTimer(callback, ms) {
      const id = next++;
      timers.set(id, { callback, ms });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    /** Fires scheduled retries (not request timeouts). Returns the delays fired. */
    fireRetries() {
      const fired = [];
      for (const [id, timer] of [...timers]) {
        if (timer.ms === 999_999) continue;
        timers.delete(id);
        fired.push(timer.ms);
        time += timer.ms;
        timer.callback();
      }
      return fired;
    },
    pendingRetries: () => [...timers.values()].filter((timer) => timer.ms !== 999_999).map((timer) => timer.ms),
  };
}

/** A Web Locks stand-in shared by every "tab" on one origin. */
function sharedLocks() {
  const tails = new Map();
  const log = [];
  return {
    log,
    withLock(name, task) {
      const previous = tails.get(name) ?? Promise.resolve();
      const run = previous.then(() => { log.push(name); return task(); });
      tails.set(name, run.catch(() => undefined));
      return run;
    },
  };
}

let mutationCounter = 0;
function makeStore({ storage = new MemoryStorage(), server = fakeWorker(), clock = fakeClock(), locks } = {}) {
  const store = createLogbookStore({
    storage,
    fetch: server.fetch,
    apiBase: API,
    digest: async (value) => sha256(value),
    mutationId: () => `m${++mutationCounter}`,
    now: clock.now,
    random: Math.random,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    withLock: locks?.withLock,
    requestTimeoutMs: 999_999,
  });
  return { store, storage, server, clock };
}

const draft = (overrides = {}) => ({
  date: '2026-12-01', domain: 'echo', views: ['PLAX'], setting: 'MICU', findings: 'hyperdynamic LV', supervisor: '', proctored: false,
  ...overrides,
});

async function signedIn(code = 'CODE-A-123456', options = {}) {
  const context = makeStore(options);
  await context.store.start();
  await context.store.signIn(code);
  await context.store.idle();
  return context;
}

test('domain and return hints are allowlisted and carry no identity', () => {
  assert.deepEqual(parseHints('?domain=lung&from=08-lung'), {
    domain: 'lung', from: { stem: '08-lung', number: '06', title: 'Lung Ultrasound' },
  });
  assert.deepEqual(parseHints('?domain=<script>&from=../../evil'), { domain: null, from: null });
  assert.deepEqual(parseHints('?domain=ECHO'), { domain: null, from: null });
  assert.deepEqual(parseHints('?code=CODE-A-123456&fellow=fA'), { domain: null, from: null });
  assert.deepEqual(parseHints(''), { domain: null, from: null });
});

test('nufsm-api-url override wins only for HTTPS or loopback HTTP', () => {
  const fallback = 'https://ultrasoundguru.codykoress.workers.dev/api';
  assert.equal(resolveApiBase(new MemoryStorage({ 'nufsm-api-url': API }), fallback), API);
  assert.equal(resolveApiBase(new MemoryStorage({ 'nufsm-api-url': 'https://staging.example/api' }), fallback), 'https://staging.example/api');
  assert.equal(resolveApiBase(new MemoryStorage({ 'nufsm-api-url': 'http://evil.example/api' }), fallback), fallback);
  assert.equal(resolveApiBase(new MemoryStorage({ 'nufsm-api-url': 'not a url' }), fallback), fallback);
  assert.equal(resolveApiBase(null, fallback), fallback);
});

test('draft validation, stable IDs and domain-ordered views', () => {
  assert.deepEqual(validateDraft(draft()), {});
  assert.ok(validateDraft(draft({ date: '' })).date);
  assert.ok(validateDraft(draft({ date: '2026-12-22' }), '2026-12-21').date);
  assert.ok(validateDraft(draft({ date: '2026-02-30' })).date);
  assert.deepEqual(validateDraft(draft({ date: '2024-02-29' })), {});
  assert.deepEqual(validateDraft(draft({ date: '2026-12-21' }), '2026-12-21'), {});
  assert.ok(validateDraft(draft({ domain: 'valves' })).domain);
  assert.ok(validateDraft(draft({ proctored: true, supervisor: '  ' })).supervisor);
  assert.ok(validateDraft(draft({ findings: 'x'.repeat(2001) })).findings);
  const entry = entryFromDraft(draft({ views: ['Legacy view', 'Apical 4C', 'PLAX'], setting: ' MICU ' }), 'c1', 5);
  assert.deepEqual(entry.views, ['PLAX', 'Apical 4C', 'Legacy view']);
  assert.equal(entry.setting, 'MICU');
  assert.match(localDate(new Date(2026, 0, 5)), /^2026-01-05$/);
});

test('fellow logs, edits and deletes a case with a stable ID and per-domain progress', async () => {
  const { store, server } = await signedIn();
  assert.equal(store.getSnapshot().phase, 'ready');
  assert.ok(store.saveCase(draft({ proctored: true, supervisor: 'Dr. Attending' }), null));
  await store.idle();
  const [created] = server.posts();
  assert.match(created.body.id, /^c\d+[a-z0-9]{1,5}$/);
  const id = created.body.id;
  assert.equal(store.getSnapshot().pendingCount, 0);
  assert.equal(store.getSnapshot().cases.length, 1);

  assert.ok(store.saveCase(draft({ findings: 'edited' }), id));
  await store.idle();
  assert.equal(server.posts().at(-1).body.id, id, 'edit keeps the case ID');
  assert.equal(server.cases.size, 1);
  assert.equal(server.cases.get(id).findings, 'edited');

  assert.ok(store.deleteCase(id));
  await store.idle();
  assert.equal(server.cases.size, 0);
  assert.equal(store.getSnapshot().cases.length, 0);
});

test('offline saves queue on the device and replay once after recovery, surviving reload', async () => {
  const storage = new MemoryStorage();
  const server = fakeWorker();
  const first = await signedIn('CODE-A-123456', { storage, server });
  server.online = false;
  first.store.saveCase(draft({ date: '2026-12-02' }), null);
  first.store.saveCase(draft({ date: '2026-12-03' }), null);
  await first.store.idle();
  assert.equal(first.store.getSnapshot().sync, 'offline');
  assert.equal(first.store.getSnapshot().pendingCount, 2);
  assert.equal(storage.json(HELD_KEY).pending.length, 2);
  first.store.destroy();

  // Reload while still offline: the cached identity and queue come back.
  const reloaded = makeStore({ storage, server });
  await reloaded.store.start();
  await reloaded.store.idle();
  const offlineSnapshot = reloaded.store.getSnapshot();
  assert.equal(offlineSnapshot.phase, 'ready');
  assert.equal(offlineSnapshot.me.fellow.id, 'fA');
  assert.equal(offlineSnapshot.pendingCount, 2);
  assert.equal(offlineSnapshot.cases.length, 2);

  server.online = true;
  reloaded.clock.fireRetries();
  await reloaded.store.idle();
  assert.equal(reloaded.store.getSnapshot().pendingCount, 0);
  assert.equal(server.cases.size, 2);
  assert.equal(server.posts().length, 2, 'each queued case is delivered once');
});

test('429 keeps the queue and honors Retry-After; 5xx keeps it with backoff; no duplicates', async () => {
  const { store, server, clock } = await signedIn();
  server.faults.push({ method: 'POST', path: '/cases', status: 429, headers: { 'Retry-After': '30' } });
  store.saveCase(draft(), null);
  await store.idle();
  let snapshot = store.getSnapshot();
  assert.equal(snapshot.sync, 'rate-limited');
  assert.equal(snapshot.pendingCount, 1);
  assert.deepEqual(clock.pendingRetries(), [30_000]);
  store.retry();
  assert.deepEqual(clock.pendingRetries(), [30_000], 'manual retry waits out a rate limit');

  server.faults.push({ method: 'POST', path: '/cases', status: 503 });
  clock.fireRetries();
  await store.idle();
  snapshot = store.getSnapshot();
  assert.equal(snapshot.sync, 'offline');
  assert.equal(snapshot.pendingCount, 1);
  assert.deepEqual(clock.pendingRetries(), [4000]);

  clock.fireRetries();
  await store.idle();
  assert.equal(store.getSnapshot().pendingCount, 0);
  assert.equal(server.cases.size, 1);
});

test('401 keeps queued work, forgets only the code, and replays after the same fellow signs in again', async () => {
  const { store, server, storage } = await signedIn();
  server.faults.push({ method: 'POST', path: '/cases', status: 401 });
  store.saveCase(draft(), null);
  await store.idle();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.phase, 'signed-out');
  assert.match(snapshot.signInError, /isn’t valid or has expired/);
  assert.equal(storage.getItem(CODE_KEY), null);
  assert.equal(storage.getItem(SESSION_KEY), null);
  assert.equal(storage.json(HELD_KEY).pending.length, 1, 'queue survives 401');

  await store.signIn('CODE-A-123456');
  await store.idle();
  assert.equal(store.getSnapshot().pendingCount, 0);
  assert.equal(server.cases.size, 1);
});

test('401 on the startup /me call keeps the queue too', async () => {
  const storage = new MemoryStorage();
  const server = fakeWorker();
  const first = await signedIn('CODE-A-123456', { storage, server });
  server.online = false;
  first.store.saveCase(draft(), null);
  await first.store.idle();
  first.store.destroy();
  server.online = true;
  server.faults.push({ method: 'GET', path: '/me', status: 401 });
  const reloaded = makeStore({ storage, server });
  await reloaded.store.start();
  await reloaded.store.idle();
  assert.equal(reloaded.store.getSnapshot().phase, 'signed-out');
  assert.equal(storage.json(HELD_KEY).pending.length, 1);
  assert.equal(server.posts().length, 0);
});

test('fellow A → fellow B → faculty isolation: held work is never shown, counted, exported or sent', async () => {
  const storage = new MemoryStorage();
  const server = fakeWorker();
  const a = await signedIn('CODE-A-123456', { storage, server });
  server.online = false;
  a.store.saveCase(draft({ findings: 'A only' }), null);
  await a.store.idle();
  a.store.signOut();
  server.online = true;

  await a.store.signIn('CODE-B-123456');
  await a.store.idle();
  let snapshot = a.store.getSnapshot();
  assert.equal(snapshot.me.fellow.id, 'fB');
  assert.equal(snapshot.cases.length, 0);
  assert.equal(snapshot.pendingCount, 0);
  assert.equal(snapshot.foreignPending, true);
  assert.ok(!buildJson(snapshot.cases).includes('A only'));
  assert.equal(server.posts().length, 0);

  a.store.signOut();
  await a.store.signIn('FACULTY-CODE-1');
  await a.store.idle();
  snapshot = a.store.getSnapshot();
  assert.equal(snapshot.me.role, 'faculty');
  assert.equal(snapshot.foreignPending, true);
  assert.equal(a.store.saveCase(draft(), null), false, 'faculty is read-only');
  assert.equal(server.posts().length, 0);

  a.store.signOut();
  await a.store.signIn('CODE-A-123456');
  await a.store.idle();
  assert.equal(a.store.getSnapshot().pendingCount, 0);
  assert.equal([...server.cases.values()][0].findings, 'A only');
  assert.equal(server.cases.size, 1);
});

test('a late /cases response from a previous sign-in is discarded', async () => {
  const { store, server } = await signedIn();
  const release = server.hold((request) => request.method === 'GET' && request.path === '/cases' && request.code === 'CODE-A-123456');
  server.cases.set('cOld', { id: 'cOld', fellowId: 'fA', date: '2026-11-01', domain: 'echo', views: [], ts: 1 });
  store.retry();
  store.signOut();
  await store.signIn('CODE-B-123456');
  release();
  await store.idle();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.me.fellow.id, 'fB');
  assert.equal(snapshot.cases.length, 0);
});

test('a delayed upsert acknowledgment removes only its own mutation, so a newer edit survives', async () => {
  const { store, server, storage } = await signedIn();
  const release = server.hold((request) => request.method === 'POST');
  store.saveCase(draft({ findings: 'first' }), null);
  await new Promise((resolve) => setImmediate(resolve));
  const id = server.attempts.find((item) => item.method === 'POST').body.id;
  store.saveCase(draft({ findings: 'second' }), id);
  assert.equal(storage.json(HELD_KEY).pending.length, 2);
  release();
  await store.idle();
  assert.equal(server.cases.get(id).findings, 'second');
  assert.equal(store.getSnapshot().pendingCount, 0);
});

test('a definitive validation rejection drops the change but keeps a visible copy', async () => {
  const { store, server, storage } = await signedIn();
  store.saveCase(draft({ date: '2026-13-45x' }), null);
  await store.idle();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.pendingCount, 0);
  assert.equal(snapshot.rejected.length, 1);
  assert.equal(snapshot.rejected[0].status, 400);
  assert.equal(storage.json(HELD_KEY).rejected.length, 1);
  assert.equal(server.cases.size, 0);
});

test('seeded old-profile v2 queue migrates idempotently with the PR 0 mutation IDs', async () => {
  const me = { role: 'fellow', fellow: { id: 'fA', name: 'Fellow A', cohort: 'CCM-1' } };
  const upsert = { type: 'upsert', entry: { id: 'cLegacy1', date: '2026-10-01', domain: 'lung', views: [], setting: '', findings: 'old tab', supervisor: '', proctored: false, ts: 3 } };
  const del = { type: 'delete', id: 'cLegacy0' };
  const storage = new MemoryStorage({
    'nufsm-lb-me-v2': JSON.stringify(me),
    'nufsm-lb-cache-v2': JSON.stringify([{ id: 'cLegacy0', fellowId: 'fA', date: '2026-09-01', domain: 'echo', views: [], ts: 1 }]),
    'nufsm-lb-queue-v2': JSON.stringify([upsert, del]),
    [CODE_KEY]: 'CODE-A-123456',
  });
  const server = fakeWorker();
  server.cases.set('cLegacy0', { id: 'cLegacy0', fellowId: 'fA', date: '2026-09-01', domain: 'echo', views: [], ts: 1 });
  server.online = false;
  const { store } = makeStore({ storage, server });
  await store.start();
  await store.idle();
  const held = storage.json(HELD_KEY);
  assert.deepEqual(held.pending.map((op) => op.mutationId), [
    `v2:${sha256(JSON.stringify(upsert))}`, `v2:${sha256(JSON.stringify(del))}`,
  ]);
  assert.ok(held.pending.every((op) => op.owner === 'fellow:fA'));
  assert.equal(held.migrated.length, 2);
  assert.ok(storage.getItem(`${CACHE_PREFIX}${encodeURIComponent('fellow:fA')}`));
  store.destroy();

  // A second page load (or the PR 0 page) must not duplicate the migrated work.
  const again = makeStore({ storage, server });
  server.online = true;
  await again.store.start();
  await again.store.idle();
  assert.equal(server.posts().length, 1);
  assert.equal(server.cases.has('cLegacy1'), true);
  assert.equal(server.cases.has('cLegacy0'), false);
  assert.equal(storage.json(HELD_KEY).pending.length, 0);
  assert.equal(storage.json(HELD_KEY).migrated.length, 2);
  assert.equal(storage.getItem('nufsm-lb-queue-v2') !== null, true, 'v2 keys are left for rollback');
});

test('legacy entries with an uncertain owner are held, not shown or sent', async () => {
  const me = { role: 'fellow', fellow: { id: 'fA', name: 'Fellow A', cohort: 'CCM-1' } };
  const storage = new MemoryStorage({
    'nufsm-lb-me-v2': JSON.stringify(me),
    'nufsm-lb-cache-v2': JSON.stringify([{ id: 'cX', fellowId: 'fZ', date: '2026-09-01', domain: 'echo', ts: 1 }]),
    'nufsm-lb-queue-v2': JSON.stringify([{ type: 'upsert', entry: { id: 'cQ', date: '2026-10-01', domain: 'echo' } }]),
  });
  const { store, server } = makeStore({ storage });
  await store.start();
  await store.signIn('CODE-A-123456');
  await store.idle();
  assert.equal(storage.json(HELD_KEY).pending[0].owner, null);
  assert.equal(store.getSnapshot().cases.length, 0);
  assert.equal(store.getSnapshot().foreignPending, true);
  assert.equal(server.posts().length, 0);
});

test('two tabs queue offline without overwriting each other and flush each change exactly once', async () => {
  const storage = new MemoryStorage();
  const server = fakeWorker();
  const locks = sharedLocks();
  const tab1 = await signedIn('CODE-A-123456', { storage, server, locks });
  const tab2 = await signedIn('CODE-A-123456', { storage, server, locks });
  server.online = false;
  tab1.store.saveCase(draft({ findings: 'tab one' }), null);
  tab2.store.saveCase(draft({ findings: 'tab two', date: '2026-12-04' }), null);
  await Promise.all([tab1.store.idle(), tab2.store.idle()]);
  assert.equal(storage.json(HELD_KEY).pending.length, 2, 're-read-before-write kept both tabs’ work');
  tab1.store.handleStorage(HELD_KEY);
  assert.equal(tab1.store.getSnapshot().pendingCount, 2);

  server.online = true;
  server.requests.length = 0;
  tab1.store.handleOnline();
  tab2.store.handleOnline();
  await Promise.all([tab1.store.idle(), tab2.store.idle()]);
  const posted = server.posts().map((item) => item.body.findings).sort();
  assert.deepEqual(posted, ['tab one', 'tab two']);
  assert.equal(server.cases.size, 2);
  assert.equal(storage.json(HELD_KEY).pending.length, 0);
  assert.ok(locks.log.every((name) => name === FLUSH_LOCK));
});

test('held storage stays in the PR 0 shape and tolerates corrupt values', () => {
  assert.deepEqual(parseHeld(null), emptyHeld());
  assert.deepEqual(parseHeld({ pending: [{ nope: 1 }, { mutationId: 'm', type: 'delete', id: 'c' }], rejected: 'x', migrated: [1, 'v2:a'] }), {
    pending: [{ mutationId: 'm', type: 'delete', id: 'c' }], rejected: [], migrated: ['v2:a'],
  });
  assert.equal(cacheKey({ role: 'faculty' }), 'nufsm-lb-cache-v3:faculty');
  assert.equal(cacheKey({ role: 'fellow', fellow: { id: 'f 1' } }), 'nufsm-lb-cache-v3:fellow%3Af%201');
  const me = { role: 'fellow', fellow: { id: 'fA' } };
  const cases = visibleCases(me, [{ id: 'c1', fellowId: 'fA', date: '2026-01-01' }], [
    { type: 'delete', id: 'c1', owner: 'fellow:fA', mutationId: '1' },
    { type: 'upsert', entry: { id: 'c2', date: '2026-01-02' }, owner: 'fellow:fA', mutationId: '2' },
    { type: 'upsert', entry: { id: 'c3', date: '2026-01-03' }, owner: 'fellow:fB', mutationId: '3' },
  ]);
  assert.deepEqual(cases.map(({ id }) => id), ['c2']);
});

test('history filters: domain, supervision and faculty fellow filter, newest first', () => {
  const cases = [
    { id: 'a', fellowId: 'f1', date: '2026-01-01', domain: 'echo', proctored: true, ts: 1 },
    { id: 'b', fellowId: 'f2', date: '2026-02-01', domain: 'lung', proctored: false, ts: 1 },
    { id: 'c', fellowId: 'f1', date: '2026-02-01', domain: 'echo', proctored: false, ts: 2 },
  ];
  assert.deepEqual(filterCases(cases, { domain: '', proctored: '', fellow: '' }, false).map(({ id }) => id), ['c', 'b', 'a']);
  assert.deepEqual(filterCases(cases, { domain: 'echo', proctored: '1', fellow: '' }, false).map(({ id }) => id), ['a']);
  assert.deepEqual(filterCases(cases, { domain: '', proctored: '', fellow: 'f2' }, true).map(({ id }) => id), ['b']);
  assert.equal(filterCases(cases, { domain: '', proctored: '', fellow: 'f2' }, false).length, 3, 'fellow filter is faculty-only');
});

test('exports use the generic prefix, quote CSV cells and neutralize formulas', () => {
  assert.equal(exportFilename('csv', new Date(2026, 11, 21)), 'pocus-logbook-2026-12-21.csv');
  assert.equal(exportFilename('json', new Date(2026, 11, 21)), 'pocus-logbook-2026-12-21.json');
  const me = { role: 'fellow', fellow: { id: 'fA', name: 'Fellow "A"', cohort: 'CCM-1' } };
  const csv = buildCsv([
    { id: '2', date: '2026-02-01', domain: 'lung', views: ['M-mode'], setting: '=HYPERLINK("x")', findings: 'line1\nline2', supervisor: '', proctored: false },
    { id: '1', date: '2026-01-01', domain: 'echo', views: ['PLAX', 'PSAX'], setting: '', findings: '-small effusion', supervisor: 'Dr. B', proctored: true },
  ], me);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], '"Date","Fellow","Cohort","Domain","Views","Setting","Findings","Proctored","Supervisor"');
  assert.equal(lines[1], '"2026-01-01","Fellow ""A""","CCM-1","Basic Critical Care Echocardiography","PLAX; PSAX","","\'-small effusion","1","Dr. B"');
  assert.ok(lines[2].includes('"\'=HYPERLINK(""x"")"'));
  assert.ok(csv.includes('"line1\nline2"'));
  assert.deepEqual(JSON.parse(buildJson([{ id: 'x' }])), { entries: [{ id: 'x' }] });
});

test('legacy import keeps the fellow’s own new entries only', () => {
  const me = { role: 'fellow', fellow: { id: 'fA', name: 'Fellow A', cohort: 'CCM-1' } };
  const text = JSON.stringify({ entries: [
    { id: 'c1', date: '2026-01-01', domain: 'echo', fellow: ' fellow a ' },
    { id: 'c2', date: '2026-01-02', domain: 'echo', fellowId: 'fB' },
    { id: 'c3', date: '2026-01-03', domain: 'echo', fellow: 'Someone Else' },
    { id: 'c4', date: '2026-01-04', domain: 'lung' },
    { id: 'c1', date: '2026-01-01', domain: 'echo' },
    { date: '2026-01-05', domain: 'echo' },
  ] });
  const result = parseLegacyImport(text, me, new Set(['c4']), 9);
  assert.deepEqual(result.entries.map(({ id }) => id), ['c1']);
  assert.equal(result.skippedOther, 2);
  assert.equal(result.entries[0].ts, 9);
  assert.throws(() => parseLegacyImport('{"nope":1}', me, new Set()));
  assert.throws(() => parseLegacyImport('not json', me, new Set()));
  assert.throws(() => parseLegacyImport('{"entries":[]}', { role: 'faculty' }, new Set()));
});

test('sign-in with an invalid code and an unreachable server leaves the user signed out with a message', async () => {
  const { store, server, storage } = makeStore();
  await store.start();
  assert.equal(store.getSnapshot().phase, 'signed-out');
  await store.signIn('WRONG-CODE');
  await store.idle();
  assert.match(store.getSnapshot().signInError, /isn’t valid or has expired/);
  assert.equal(storage.getItem(CODE_KEY), null);
  server.online = false;
  await store.signIn('CODE-A-123456');
  await store.idle();
  assert.equal(store.getSnapshot().phase, 'signed-out');
  assert.match(store.getSnapshot().signInError, /Can’t reach the server/);
  assert.equal(storage.getItem(CODE_KEY), null, 'an unverified code is never stored');
});

test('without storage the logbook still works in memory and flags it', async () => {
  const server = fakeWorker();
  const store = createLogbookStore({
    storage: null, fetch: server.fetch, apiBase: API, mutationId: () => `n${++mutationCounter}`, requestTimeoutMs: 999_999,
  });
  await store.start();
  await store.signIn('CODE-A-123456');
  await store.idle();
  assert.equal(store.getSnapshot().storageBlocked, true);
  store.saveCase(draft(), null);
  await store.idle();
  assert.equal(server.cases.size, 1);
  store.destroy();
});
