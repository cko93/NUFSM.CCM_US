import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domains } from '../src/lib/logbook/domains.ts';
import { FRAMEWORK, computeStats, domainSignedOff, effScans } from '../src/lib/registry/framework.ts';
import {
  API_URL_KEY, CODE_KEY, FELLOW_CODE_MESSAGE, createRegistryStore, resolveApiBase,
} from '../src/lib/registry/store.ts';
import { buildCsv, buildJson, exportFilename, parseLegacyImport } from '../src/lib/registry/transfer.ts';

const API = 'http://localhost:8743/api';
const FACULTY = 'FACULTY-CODE-1';
const FELLOW = 'CODE-A-123456';

class MemoryStorage {
  constructor(seed = {}) { this.map = new Map(Object.entries(seed)); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * A fake Worker /api. Like the real one, a fellow PUT reads the row when it arrives and rewrites
 * the whole row when it finishes, so overlapping PUTs would lose data here too.
 */
function fakeWorker() {
  const row = (id, name, code) => ({
    id, name, cohort: 'CCM-1', code, logCounts: {},
    assessment: { levels: {}, scans: {}, milestones: {}, notes: '' },
  });
  const server = {
    fellows: new Map([['f1', row('f1', 'Fellow One', FELLOW)], ['f2', row('f2', 'Fellow Two', 'CODE-B-123456')]]),
    requests: [],
    gates: [],
    faults: [],
    online: true,
    revoked: false,
    inFlight: new Map(),
    maxInFlight: 0,
    nextId: 3,
  };
  server.puts = (id) => server.requests.filter((r) => r.method === 'PUT' && r.path === `/fellows/${id}`);
  server.hold = (method, path) => {
    let release;
    const gate = { method, path, promise: new Promise((resolve) => { release = resolve; }), used: false };
    server.gates.push(gate);
    return release;
  };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  server.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = new URL(url).pathname.replace(/^\/api/, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    const code = init.headers?.Authorization?.slice(7);
    if (!server.online) throw new TypeError('Failed to fetch');
    server.requests.push({ method, path, body });
    const id = path.split('/')[2];
    const isPut = method === 'PUT';
    if (isPut) {
      server.inFlight.set(id, (server.inFlight.get(id) ?? 0) + 1);
      server.maxInFlight = Math.max(server.maxInFlight, server.inFlight.get(id));
    }
    try {
      const before = isPut ? structuredClone(server.fellows.get(id)) : undefined;
      // A GET answers with what existed when it arrived.
      const early = method === 'GET' && path === '/fellows' ? structuredClone([...server.fellows.values()]) : undefined;
      const gate = server.gates.find((g) => !g.used && g.method === method && g.path === path);
      if (gate) { gate.used = true; await gate.promise; }
      const fault = server.faults.findIndex((f) => f.method === method && f.path === path);
      if (fault !== -1) return reply({ error: 'injected' }, server.faults.splice(fault, 1)[0].status);
      const role = server.revoked ? null : code === FACULTY ? 'faculty'
        : [...server.fellows.values()].some((f) => f.code === code) ? 'fellow' : null;
      if (!role) return reply({ error: 'invalid or missing access code' }, 401);
      if (path === '/me') return reply({ role });
      if (role !== 'faculty') return reply({ error: 'faculty access code required' }, 403);
      if (method === 'GET') return reply({ fellows: early });
      if (method === 'POST') {
        const fid = `f${server.nextId++}`;
        const fellow = { ...row(fid, body.name, `NEW-CODE-${fid}-000`), cohort: body.cohort };
        if (body.assessment) fellow.assessment = body.assessment;
        server.fellows.set(fid, fellow);
        return reply({ fellow });
      }
      if (method === 'DELETE') { server.fellows.delete(id); return reply({ ok: true }); }
      if (!before) return reply({ error: 'fellow not found' }, 404);
      let next = before.code;
      if (body.regenerateCode) next = `REGEN-CODE-${server.nextId++}`;
      else if (body.code !== undefined) {
        if (body.code === FACULTY) return reply({ error: 'that code is reserved' }, 400);
        if ([...server.fellows.values()].some((f) => f.id !== id && f.code === body.code)) {
          return reply({ error: 'that code is already assigned to another fellow' }, 409);
        }
        next = body.code;
      }
      const saved = { ...before, code: next, assessment: body.assessment ?? before.assessment };
      if (server.fellows.has(id)) server.fellows.set(id, saved);
      return reply({ fellow: saved });
    } finally {
      if (isPut) server.inFlight.set(id, server.inFlight.get(id) - 1);
    }
  };
  return server;
}

function setup({ server = fakeWorker(), storage = new MemoryStorage() } = {}) {
  const timers = new Map();
  let handle = 0;
  const store = createRegistryStore({
    storage,
    apiBase: API,
    fetch: server.fetch,
    setTimer: (callback, ms) => { timers.set(++handle, { callback, ms }); return handle; },
    clearTimer: (id) => timers.delete(id),
  });
  /** Fires the pending save debounce timers (never the request timeouts). */
  const debounce = async () => {
    for (const [id, timer] of [...timers]) {
      if (timer.ms !== 600) continue;
      timers.delete(id);
      timer.callback();
    }
    await tick();
  };
  const fellow = (id = 'f1') => store.getSnapshot().fellows.find((f) => f.id === id);
  const save = (id = 'f1') => store.getSnapshot().saves[id]?.status;
  return { server, storage, store, debounce, fellow, save, timers };
}

async function signedIn(options) {
  const context = setup(options);
  await context.store.start();
  await context.store.signIn(FACULTY);
  assert.equal(context.store.getSnapshot().phase, 'ready');
  return context;
}

test('faculty sign-in stores the code under the legacy key and loads the roster', async () => {
  const { store, storage } = await signedIn();
  assert.equal(storage.getItem(CODE_KEY), FACULTY);
  assert.equal(CODE_KEY, 'nufsm-faculty-code');
  assert.equal(store.getSnapshot().fellows.length, 2);

  const again = setup({ storage });
  await again.store.start();
  assert.equal(again.store.getSnapshot().phase, 'ready');
  again.store.signOut();
  assert.equal(storage.getItem(CODE_KEY), null);
  assert.deepEqual(again.store.getSnapshot().fellows, []);
});

test('a fellow code is rejected and never stored', async () => {
  const { store, storage, server } = setup();
  await store.start();
  await store.signIn(FELLOW);
  assert.equal(store.getSnapshot().phase, 'signed-out');
  assert.equal(store.getSnapshot().signInError, FELLOW_CODE_MESSAGE);
  assert.equal(storage.getItem(CODE_KEY), null);
  assert.ok(!server.requests.some((r) => r.path === '/fellows'));
  await store.signIn('nonsense');
  assert.equal(store.getSnapshot().signInError, 'Code not recognized.');
});

test('a revoked code during a save expires the session and can be recovered', async () => {
  const { store, storage, server, debounce } = await signedIn();
  server.revoked = true;
  store.setNotes('f1', 'x');
  await debounce();
  await store.idle();
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.phase, 'signed-out');
  assert.match(snapshot.signInError, /expired/);
  assert.match(snapshot.signInError, /held on this page/);
  assert.equal(storage.getItem(CODE_KEY), null);
  assert.deepEqual(snapshot.fellows, []);
  server.revoked = false;
  await store.signIn(FACULTY);
  assert.equal(store.getSnapshot().phase, 'ready');
});

test('a 403 on refresh expires the session', async () => {
  const { store, server } = await signedIn();
  server.faults.push({ method: 'GET', path: '/fellows', status: 403 });
  await store.refresh();
  assert.equal(store.getSnapshot().phase, 'signed-out');
});

test('late responses from an ended session are discarded', async () => {
  const { store, server } = await signedIn();
  const release = server.hold('GET', '/fellows');
  const pending = store.refresh();
  await tick();
  store.signOut();
  release();
  await pending;
  assert.equal(store.getSnapshot().phase, 'signed-out');
  assert.deepEqual(store.getSnapshot().fellows, []);
});

test('an unreachable server keeps the saved code; blocked storage still signs in', async () => {
  const server = fakeWorker();
  server.online = false;
  const offline = setup({ server, storage: new MemoryStorage({ [CODE_KEY]: FACULTY }) });
  await offline.store.start();
  assert.equal(offline.store.getSnapshot().hasSavedCode, true);
  assert.equal(offline.storage.getItem(CODE_KEY), FACULTY);
  server.online = true;
  await offline.store.start();
  assert.equal(offline.store.getSnapshot().phase, 'ready');

  const blocked = await signedIn({ storage: null });
  assert.equal(blocked.store.getSnapshot().storageBlocked, true);

  const throwing = new MemoryStorage();
  throwing.setItem = () => { throw new Error('quota'); };
  const quota = await signedIn({ storage: throwing });
  assert.equal(quota.store.getSnapshot().storageBlocked, true);
});

test('the API override accepts only https or loopback', () => {
  const base = (value) => resolveApiBase(new MemoryStorage({ [API_URL_KEY]: value }), 'default');
  assert.equal(base('http://127.0.0.1:8743/api'), 'http://127.0.0.1:8743/api');
  assert.equal(base('http://example.com/api'), 'default');
  assert.equal(base('not a url'), 'default');
  assert.equal(resolveApiBase(null, 'default'), 'default');
});

test('a delayed autosave overlapping regeneration keeps both the assessment and the new code', async () => {
  const { store, server, debounce, fellow } = await signedIn();
  const release = server.hold('PUT', '/fellows/f1');
  store.setLevel('f1', 'echo.plax', 2);
  await debounce();
  const rotation = store.regenerateCode('f1');
  await tick();
  assert.equal(server.puts('f1').length, 1);
  release();
  const result = await rotation;
  await store.idle();
  assert.equal(result.ok, true);
  assert.equal(server.maxInFlight, 1);
  assert.equal(server.fellows.get('f1').code, result.code);
  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 2);
  assert.equal(fellow().code, result.code);
});

test('regeneration in flight overlapping new edits keeps both', async () => {
  const { store, server, debounce, fellow, save } = await signedIn();
  const release = server.hold('PUT', '/fellows/f1');
  const rotation = store.regenerateCode('f1');
  await tick();
  store.setNotes('f1', 'during rotation');
  await debounce();
  assert.equal(server.puts('f1').length, 1);
  release();
  const result = await rotation;
  await store.idle();
  assert.equal(server.maxInFlight, 1);
  assert.equal(server.fellows.get('f1').code, result.code);
  assert.equal(server.fellows.get('f1').assessment.notes, 'during rotation');
  assert.equal(fellow().notes, 'during rotation');
  assert.equal(save(), 'saved');
});

test('a code change cancels the debounce and sends the waiting edit right after', async () => {
  const { store, server } = await signedIn();
  store.setNotes('f1', 'waiting');
  const result = await store.regenerateCode('f1');
  await store.idle();
  const bodies = server.puts('f1').map((r) => Object.keys(r.body)[0]);
  assert.deepEqual(bodies, ['regenerateCode', 'assessment']);
  assert.equal(server.fellows.get('f1').assessment.notes, 'waiting');
  assert.equal(server.fellows.get('f1').code, result.code);
});

for (const [label, code, ok] of [
  ['succeeds', 'CUSTOM-CODE-2026', true],
  ['fails with 409', 'CODE-B-123456', false],
  ['fails with 400 (reserved code)', FACULTY, false],
]) {
  test(`autosave overlapping a custom code edit that ${label} still persists the assessment`, async () => {
    const { store, server, debounce, fellow } = await signedIn();
    const release = server.hold('PUT', '/fellows/f1');
    store.setNotes('f1', 'first');
    await debounce();
    const change = store.setCustomCode('f1', code);
    store.setLevel('f1', 'lung.ptx', 3);
    release();
    assert.equal((await change).ok, ok);
    await store.idle();
    await debounce();
    await store.idle();
    assert.equal(server.maxInFlight, 1);
    assert.equal(server.fellows.get('f1').assessment.levels['lung.ptx'], 3);
    assert.equal(server.fellows.get('f1').assessment.notes, 'first');
    assert.equal(server.fellows.get('f1').code, ok ? code : FELLOW);
    assert.equal(fellow().code, ok ? code : FELLOW);
  });
}

test('a short custom code is refused without a request', async () => {
  const { store, server } = await signedIn();
  const result = await store.setCustomCode('f1', 'short');
  assert.equal(result.ok, false);
  assert.equal(server.puts('f1').length, 0);
});

test('rapid edits during a PUT coalesce into one follow-up with the latest values', async () => {
  const { store, server, debounce, save } = await signedIn();
  const release = server.hold('PUT', '/fellows/f1');
  store.setLevel('f1', 'echo.plax', 1);
  await debounce();
  assert.equal(save(), 'saving');
  for (const level of [2, 3, 4]) {
    store.setLevel('f1', 'echo.plax', level);
    await debounce();
  }
  store.setNotes('f1', 'latest');
  await debounce();
  assert.equal(server.puts('f1').length, 1);
  release();
  await store.idle();
  assert.equal(server.puts('f1').length, 2);
  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 4);
  assert.equal(server.fellows.get('f1').assessment.notes, 'latest');
  assert.equal(save(), 'saved');
});

test('independent fellows save concurrently', async () => {
  const { store, server, debounce, save } = await signedIn();
  const release = server.hold('PUT', '/fellows/f1');
  store.setNotes('f1', 'slow');
  store.setNotes('f2', 'fast');
  await debounce();
  await tick();
  assert.equal(save('f1'), 'saving');
  assert.equal(save('f2'), 'saved');
  assert.equal(server.fellows.get('f2').assessment.notes, 'fast');
  release();
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.notes, 'slow');
});

test('a failed save keeps local edits and recovers on retry', async () => {
  const { store, server, debounce, fellow, save } = await signedIn();
  server.faults.push({ method: 'PUT', path: '/fellows/f1', status: 500 });
  store.setNotes('f1', 'keep me');
  await debounce();
  await store.idle();
  assert.equal(save(), 'error');
  assert.equal(store.getSnapshot().summary.status, 'error');
  assert.deepEqual(store.getSnapshot().summary.failed, ['f1']);
  assert.equal(fellow().notes, 'keep me');
  assert.equal(server.puts('f1').length, 1);

  await store.refresh();
  assert.equal(fellow().notes, 'keep me', 'refresh must not overwrite an unsaved edit');

  store.retrySave();
  await store.idle();
  assert.equal(save(), 'saved');
  assert.equal(server.fellows.get('f1').assessment.notes, 'keep me');
});

test('refresh preserves unsaved and in-flight edits while merging fresh server data', async () => {
  const { store, server, debounce, fellow } = await signedIn();
  server.fellows.get('f1').logCounts = { echo: 7 };
  server.fellows.get('f2').assessment.notes = 'from another device';
  const releaseGet = server.hold('GET', '/fellows');
  const refreshing = store.refresh();
  await tick();
  // Edited and fully saved while the older GET response is still on the wire.
  store.setNotes('f1', 'mine');
  await debounce();
  await store.idle();
  releaseGet();
  await refreshing;
  assert.equal(fellow().notes, 'mine');
  assert.equal(fellow().logCounts.echo, 7);
  assert.equal(fellow('f2').notes, 'from another device');
});

test('scan counts floor at the logbook count, allow upward overrides and keep logCounts', async () => {
  const server = fakeWorker();
  server.fellows.get('f1').logCounts = { echo: 5 };
  const { store, debounce, fellow } = await signedIn({ server });
  assert.equal(effScans(fellow(), 'echo'), 5);
  store.setScans('f1', 'echo', 2);
  assert.equal(effScans(fellow(), 'echo'), 5);
  assert.match(store.getSnapshot().notice.text, /5 of these come from/);
  store.setScans('f1', 'echo', 12);
  await debounce();
  await store.idle();
  assert.equal(effScans(fellow(), 'echo'), 12);
  assert.equal(server.fellows.get('f1').assessment.scans.echo, 12);
  assert.deepEqual(fellow().logCounts, { echo: 5 });
});

test('sign-off needs every item at 3 and the scan target', () => {
  const domain = FRAMEWORK.find((d) => d.id === 'abd');
  const levels = Object.fromEntries(domain.items.map((item) => [`abd.${item.id}`, 3]));
  const fellow = { levels, scans: { abd: 24 }, logCounts: {}, milestones: {} };
  assert.equal(domainSignedOff(fellow, domain), false);
  fellow.logCounts = { abd: 25 };
  assert.equal(domainSignedOff(fellow, domain), true);
  assert.deepEqual(computeStats([fellow]), {
    fellowCount: 1, competentPct: 11, scansLogged: 25, signedOff: 1, signOffTotal: 5,
  });
  assert.deepEqual(FRAMEWORK.map((d) => [d.id, d.scanTarget]), [['echo', 30], ['lung', 25], ['abd', 25], ['vasc', 25], ['proc', 10]]);
});

test('add and remove fellows; removal cancels the pending save', async () => {
  const { store, server, debounce, timers } = await signedIn();
  const added = await store.addFellow('  New Person ', 'PCCM-2');
  assert.equal(added.ok, true);
  assert.equal(added.fellow.name, 'New Person');
  assert.equal(store.getSnapshot().fellows.length, 3);

  store.setNotes('f1', 'never sent');
  assert.equal(await store.removeFellow('f1'), true);
  await debounce();
  assert.equal(server.puts('f1').length, 0);
  assert.equal([...timers.values()].filter((t) => t.ms === 600).length, 0);
  assert.deepEqual(store.getSnapshot().fellows.map((f) => f.id), ['f2', added.fellow.id]);
});

test('removal waits for the write on the wire, and a failed delete restores saving', async () => {
  const { store, server, debounce, fellow } = await signedIn();
  const release = server.hold('PUT', '/fellows/f1');
  store.setNotes('f1', 'in flight');
  await debounce();
  const removal = store.removeFellow('f1');
  await tick();
  assert.ok(!server.requests.some((r) => r.method === 'DELETE'));
  server.faults.push({ method: 'DELETE', path: '/fellows/f1', status: 500 });
  release();
  assert.equal(await removal, false);
  assert.ok(fellow());
  store.setNotes('f1', 'after');
  await debounce();
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.notes, 'after');
});

test('legacy import dedupes by normalized name and creates the rest', async () => {
  const { store, server } = await signedIn();
  const text = JSON.stringify({ fellows: [
    { name: ' fellow one ' },
    { name: 'Imported', year: 'PCCM-1', levels: { 'echo.plax': 3 }, notes: 'old' },
    { name: 'IMPORTED' },
    { name: '' },
  ] });
  const parsed = parseLegacyImport(text, store.getSnapshot().fellows);
  assert.equal(parsed.skipped, 2);
  assert.deepEqual(await store.importFellows(parsed.fellows), { added: 1, skipped: 0 });
  const created = [...server.fellows.values()].at(-1);
  assert.equal(created.cohort, 'PCCM-1');
  assert.equal(created.assessment.levels['echo.plax'], 3);
  assert.deepEqual(await store.importFellows(parsed.fellows), { added: 0, skipped: 1 });
  assert.throws(() => parseLegacyImport('{"entries":[]}', []), /not a registry backup/);
  assert.throws(() => parseLegacyImport('nope', []));
});

test('registry and logbook agree on domain IDs and scan targets', () => {
  const pairs = (list) => list.map((d) => [d.id, d.scanTarget]);
  assert.deepEqual(pairs(FRAMEWORK), pairs(domains));
});

test('import is refused until the roster has loaded', async () => {
  const server = fakeWorker();
  server.faults.push({ method: 'GET', path: '/fellows', status: 500 });
  const { store } = await signedIn({ server });
  assert.ok(store.getSnapshot().loadError);
  const result = await store.importFellows([{ name: 'Fellow One', cohort: 'CCM-1', assessment: {} }]);
  assert.match(result.error, /not loaded/);
  assert.ok(!server.requests.some((r) => r.method === 'POST'));
});

test('exports use the generic prefix, guard formulas and leave access codes out', async () => {
  const { store } = await signedIn();
  const day = new Date(2026, 0, 5);
  assert.equal(exportFilename('csv', day), 'pocus-registry-2026-01-05.csv');
  assert.equal(exportFilename('json', day), 'pocus-registry-2026-01-05.json');

  const fellows = store.getSnapshot().fellows.map((f, i) => i ? f : { ...f, name: '=HYPERLINK("x")', cohort: '@cmd' });
  const csv = buildCsv(fellows);
  assert.ok(csv.startsWith('"Fellow","Cohort","Domain","Category","Competency","Level (0–4)"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""x"")","\'@cmd"'));
  const items = FRAMEWORK.reduce((sum, d) => sum + d.items.length, 0);
  assert.equal(csv.split('\r\n').length, 1 + 2 * (items + FRAMEWORK.length + 4));

  const json = buildJson(store.getSnapshot().fellows);
  assert.ok(!json.includes(FELLOW));
  const backup = JSON.parse(json);
  assert.equal(backup.fellows[0].year, 'CCM-1');
  assert.equal(parseLegacyImport(json, []).fellows.length, 2);
});

test('signing out and back in waits for the prior PUT so roster and follow-up edits preserve it', async () => {
  const { server, store, debounce } = await signedIn();
  const releaseOldPut = server.hold('PUT', '/fellows/f1');
  store.setLevel('f1', 'echo.plax', 3);
  await debounce();
  assert.equal(server.puts('f1').length, 1);

  // Sign out and back in while the old session's PUT is still on the wire.
  store.signOut();
  const signInPromise = store.signIn(FACULTY);
  await tick();
  // Roster fetch waits for the prior session's PUT to settle.
  releaseOldPut();
  await signInPromise;

  // Editing notes in the new session must keep the level change from the previous session.
  store.setNotes('f1', 'Follow up next week');
  await debounce();
  const regen = await store.regenerateCode('f1');
  await store.idle();
  assert.equal(regen.ok, true);
  assert.equal(server.maxInFlight, 1);
  assert.equal(server.fellows.get('f1').code, regen.code);
  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 3);
  assert.equal(server.fellows.get('f1').assessment.notes, 'Follow up next week');
});

test('a timed-out code rotation PUT cannot overwrite a newer assessment save and retry/delete time out cleanly', async () => {
  const { server, store, debounce, timers } = await signedIn();
  const releaseTimedOut = server.hold('PUT', '/fellows/f1');
  const regenPromise = store.regenerateCode('f1');
  await tick();
  assert.equal(server.puts('f1').length, 1);

  const fireTimeouts = () => {
    for (const [id, timer] of [...timers]) {
      if (timer.ms === 30000) {
        timers.delete(id);
        timer.callback();
      }
    }
  };

  // Fire the 30s request timeout so the caller sees a timeout while the Worker still holds the PUT.
  fireTimeouts();
  const regenResult = await regenPromise;
  assert.equal(regenResult.ok, false);
  assert.match(regenResult.error, /timed out/);

  // A delete attempted while the prior PUT is still stalled times out instead of hanging forever.
  const delPromise = store.removeFellow('f1');
  await tick();
  fireTimeouts();
  assert.equal(await delPromise, false);

  // Queue a newer assessment save while the timed-out rotation is still running on the Worker.
  store.setLevel('f1', 'echo.psax', 4);
  await debounce();
  // Because the rotation timed out, autosave stays paused until the user retries.
  assert.equal(store.getSnapshot().saves.f1?.status, 'error');
  store.retrySave('f1');
  await tick();
  // The retried assessment PUT must still wait for the timed-out PUT to finish on the wire.
  assert.equal(server.puts('f1').length, 1);

  releaseTimedOut();
  await store.idle();
  assert.equal(server.maxInFlight, 1);
  assert.equal(server.puts('f1').length, 2);
  // Both the rotated code from the timed-out PUT and the newer assessment survive.
  assert.notEqual(server.fellows.get('f1').code, FELLOW);
  assert.equal(server.fellows.get('f1').assessment.levels['echo.psax'], 4);
});

test('a connection failure on code rotation pauses automatic assessment flush until retry', async () => {
  const { server, store } = await signedIn();
  store.setNotes('f1', 'Unsaved note');
  server.online = false;
  const regen = await store.regenerateCode('f1');
  assert.equal(regen.ok, false);
  await store.idle();
  // Because the connection dropped, assessment flush pauses in error state instead of firing blindly.
  assert.equal(store.getSnapshot().saves.f1?.status, 'error');
  server.online = true;
  store.retrySave('f1');
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.notes, 'Unsaved note');
});

test('mid-session 401 expiry merges only locally edited fields on recovery without erasing server changes', async () => {
  const { server, store } = await signedIn();
  // Edit notes locally without waiting for debounce.
  store.setNotes('f1', 'Local note');
  assert.equal(server.fellows.get('f1').assessment.notes, '');

  // Refresh hits 401 (e.g. faculty code rotated).
  server.faults.push({ method: 'GET', path: '/fellows', status: 401 });
  await store.refresh();
  assert.equal(store.getSnapshot().phase, 'signed-out');
  assert.match(store.getSnapshot().signInError, /held on this page/);

  // Another faculty member updates echo.plax while this user is signed out.
  server.fellows.get('f1').assessment.levels['echo.plax'] = 4;

  // Sign back in: only the locally edited notes field merges onto the fresh server assessment.
  await store.signIn(FACULTY);
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 4);
  assert.equal(server.fellows.get('f1').assessment.notes, 'Local note');
});

test('concurrent refresh and external delete during import do not duplicate or resurrect a fellow', async () => {
  const server = fakeWorker();
  let releasePost;
  const origFetch = server.fetch;
  // Delay only the POST response AFTER the server has already inserted the row.
  server.fetch = async (url, init = {}) => {
    const res = await origFetch(url, init);
    if ((init.method ?? 'GET') === 'POST' && new URL(url).pathname.endsWith('/fellows')) {
      await new Promise((resolve) => { releasePost = resolve; });
    }
    return res;
  };
  const { store } = await signedIn({ server });

  const importPromise = store.importFellows([{ name: 'Fellow Three', cohort: 'CCM-2', assessment: {} }]);
  await tick();
  // Refresh #1 discovers the newly inserted row f3.
  await store.refresh();
  assert.equal(store.getSnapshot().fellows.filter((f) => f.name === 'Fellow Three').length, 1);

  // Another client deletes f3, and Refresh #2 removes it from the UI.
  const created = [...server.fellows.values()].find((f) => f.name === 'Fellow Three');
  server.fellows.delete(created.id);
  await store.refresh();
  assert.equal(store.getSnapshot().fellows.filter((f) => f.name === 'Fellow Three').length, 0);

  // Delayed POST response arrives: must NOT resurrect f3 in the UI.
  releasePost();
  await importPromise;
  assert.equal(store.getSnapshot().fellows.filter((f) => f.name === 'Fellow Three').length, 0);
});

test('import bound to a previous session does not create fellows after sign-out and re-sign-in', async () => {
  const { server, store } = await signedIn();
  const oldSession = store.getSnapshot().sessionId;
  store.signOut();
  await store.signIn(FACULTY);
  assert.notEqual(store.getSnapshot().sessionId, oldSession);

  const result = await store.importFellows(
    [{ name: 'Stale Import', cohort: 'CCM-1', assessment: {} }],
    oldSession,
  );
  assert.equal(result.added, 0);
  assert.ok(result.error);
  assert.ok(!server.requests.some((r) => r.method === 'POST'));
});

test('re-sign-in after bounded wire wait expires re-syncs before saving so prior level is not erased', async () => {
  const { server, store, debounce, timers } = await signedIn();
  const releaseOldPut = server.hold('PUT', '/fellows/f1');
  store.setLevel('f1', 'echo.plax', 3);
  await debounce();
  assert.equal(server.puts('f1').length, 1);

  store.signOut();
  const signInPromise = store.signIn(FACULTY);
  await tick();
  // Expire the bounded wire wait in verify() so the roster loads before the old PUT commits.
  for (const [id, timer] of [...timers]) {
    if (timer.ms === 30000) {
      timers.delete(id);
      timer.callback();
    }
  }
  await signInPromise;
  // Now the old PUT commits on the server.
  releaseOldPut();
  await tick();

  // Edit notes in the new session: sendAssessment must re-sync before PUT so echo.plax=3 survives.
  store.setNotes('f1', 'New session note');
  await debounce();
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 3);
  assert.equal(server.fellows.get('f1').assessment.notes, 'New session note');
});

test('a new edit after an uncertain code rotation failure keeps autosave paused until retry', async () => {
  const { server, store, debounce } = await signedIn();
  server.online = false;
  const regen = await store.regenerateCode('f1');
  assert.equal(regen.ok, false);

  server.online = true;
  store.setNotes('f1', 'Edited after drop');
  await debounce();
  // Must stay paused in error state rather than firing an automatic PUT.
  assert.equal(server.puts('f1').length, 0);
  assert.equal(store.getSnapshot().saves.f1?.status, 'error');

  store.retrySave('f1');
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.notes, 'Edited after drop');
});

test('a stalled PUT response body times out cleanly instead of blocking deletion indefinitely', async () => {
  const server = fakeWorker();
  const origFetch = server.fetch;
  let releaseBody;
  server.fetch = async (url, init = {}) => {
    const res = await origFetch(url, init);
    if ((init.method ?? 'GET') === 'PUT') {
      return {
        ok: res.ok,
        status: res.status,
        json: () => new Promise((resolve) => { releaseBody = () => resolve(res.json()); }),
      };
    }
    return res;
  };
  const { store, debounce, timers } = await signedIn({ server });
  store.setNotes('f1', 'Stalled body');
  await debounce();
  assert.equal(store.getSnapshot().saves.f1?.status, 'saving');

  // Fire the 30s timeout while response.json() is stalled.
  for (const [id, timer] of [...timers]) {
    if (timer.ms === 30000) {
      timers.delete(id);
      timer.callback();
    }
  }
  await store.idle();
  assert.equal(store.getSnapshot().saves.f1?.status, 'error');
  assert.match(store.getSnapshot().saves.f1?.error ?? '', /timed out/);
  releaseBody();
});

test('a roster GET started while a prior PUT is still active does not clear needsRefresh', async () => {
  const { server, store, debounce, timers } = await signedIn();
  const releaseOldPut = server.hold('PUT', '/fellows/f1');
  store.setLevel('f1', 'echo.plax', 3);
  await debounce();

  store.signOut();
  const releaseGet = server.hold('GET', '/fellows');
  const signInPromise = store.signIn(FACULTY);
  await tick();
  // Expire the bounded wire wait so GET /fellows starts while the old PUT is still active.
  for (const [id, timer] of [...timers]) {
    if (timer.ms === 30000) {
      timers.delete(id);
      timer.callback();
    }
  }
  await tick();
  // Now the old PUT commits AFTER GET /fellows captured its stale snapshot, then GET finishes.
  releaseOldPut();
  await tick();
  releaseGet();
  await signInPromise;

  // Editing notes must still re-sync before PUT so echo.plax=3 is preserved.
  store.setNotes('f1', 'After stale GET');
  await debounce();
  await store.idle();
  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 3);
  assert.equal(server.fellows.get('f1').assessment.notes, 'After stale GET');
});

test('edits made during re-sync GET inside sendAssessment are preserved in the follow-up PUT', async () => {
  const { server, store, debounce, timers } = await signedIn();
  const releaseOldPut = server.hold('PUT', '/fellows/f1');
  store.setLevel('f1', 'echo.plax', 3);
  await debounce();

  store.signOut();
  const signInPromise = store.signIn(FACULTY);
  await tick();
  for (const [id, timer] of [...timers]) {
    if (timer.ms === 30000) {
      timers.delete(id);
      timer.callback();
    }
  }
  await signInPromise;
  releaseOldPut();
  await tick();

  // Hold the re-sync GET inside sendAssessment, then make another edit while it is in flight.
  const releaseResyncGet = server.hold('GET', '/fellows');
  store.setNotes('f1', 'First edit');
  await debounce();
  store.setLevel('f1', 'echo.psax', 4);
  releaseResyncGet();
  await debounce();
  await store.idle();

  assert.equal(server.fellows.get('f1').assessment.levels['echo.plax'], 3);
  assert.equal(server.fellows.get('f1').assessment.levels['echo.psax'], 4);
  assert.equal(server.fellows.get('f1').assessment.notes, 'First edit');
});
