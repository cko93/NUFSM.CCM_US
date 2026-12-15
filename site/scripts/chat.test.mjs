import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import RealIntlMessageFormat from 'intl-messageformat';
import LiteIntlMessageFormat from '../src/lib/intl-messageformat-lite.ts';
import {
  buildChatPayload,
  chatBodyLimit,
  chatMaxMessages,
  chatMessageLimit,
  createChatSession,
  moduleHref,
  parseChatResponse,
  payloadByteLength,
  validateChatMessage,
} from '../src/lib/chat-assistant.ts';

const endpoint = 'http://localhost:8743/';

function setup(mock, fetcher = () => Response.json({ text: 'See [Module 04 — Pericardium](MODULE:04).' })) {
  const fetch = mock.fn(fetcher);
  const states = [];
  const session = createChatSession(endpoint, (state) => states.push(state), fetch);
  return { fetch, states, session };
}

test('sends { messages } to the chat endpoint and appends the reply', async ({ mock }) => {
  const reply = 'Tamponade is covered in [Module 04 — Pericardium](MODULE:04).';
  const { fetch, states, session } = setup(mock, () => Response.json({ text: reply }));

  const result = await session.send('  How do I assess for tamponade?  ');
  assert.deepEqual(result, { accepted: true });
  assert.equal(fetch.mock.callCount(), 1);

  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url, endpoint);
  assert.equal(request.method, 'POST');
  assert.deepEqual(request.headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(request.body), {
    messages: [{ role: 'user', content: 'How do I assess for tamponade?' }],
  });

  assert.deepEqual(states.map((s) => s.status), ['sending', 'response']);
  assert.deepEqual(
    states.at(-1).messages.map(({ role, content }) => ({ role, content })),
    [
      { role: 'user', content: 'How do I assess for tamponade?' },
      { role: 'assistant', content: reply },
    ],
  );
});

test('ignores a concurrent second send while the initial request is pending', async ({ mock }) => {
  const { promise, resolve } = Promise.withResolvers();
  const { fetch, session } = setup(mock, () => promise);

  const first = session.send('First question');
  const second = await session.send('Second question');
  assert.deepEqual(second, { accepted: false });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(session.getState().messages.length, 1);

  resolve(Response.json({ text: 'Reply 1' }));
  assert.deepEqual(await first, { accepted: true });
  assert.equal(session.getState().messages.length, 2);
});

test('empty and whitespace-only messages never send', async ({ mock }) => {
  const { fetch, states, session } = setup(mock);
  const empty = await session.send('');
  const blank = await session.send(' \n\t ');

  assert.equal(empty.accepted, false);
  assert.match(empty.validationError, /enter a pocus question/i);
  assert.equal(blank.accepted, false);
  assert.match(blank.validationError, /enter a pocus question/i);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(states.length, 0);
  assert.equal(session.getState().messages.length, 0);
});

test('blocks an oversized single message before fetch without touching the transcript', async ({ mock }) => {
  const { fetch, states, session } = setup(mock);
  const tooLong = 'a'.repeat(chatMessageLimit + 1);
  const result = await session.send(tooLong);

  assert.equal(result.accepted, false);
  assert.match(result.validationError, /too long/i);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(states.length, 0);
  assert.equal(session.getState().messages.length, 0);

  const byteCheck = validateChatMessage('€'.repeat(11000), 20000, chatBodyLimit);
  assert.equal(byteCheck.ok, false);
  assert.match(byteCheck.message, /too long/i);
});

test('keeps the full transcript on screen while sending at most the last 10 entries', async ({ mock }) => {
  let turn = 0;
  const { fetch, session } = setup(mock, () => Response.json({ text: `Reply ${++turn}` }));

  for (let i = 1; i <= 7; i++) {
    const res = await session.send(`Question ${i}`);
    assert.equal(res.accepted, true);
  }

  assert.equal(session.getState().messages.length, 14);
  assert.equal(session.getState().messages[0].content, 'Question 1');
  assert.equal(session.getState().messages[13].content, 'Reply 7');

  const sentOnTurn7 = JSON.parse(fetch.mock.calls[6].arguments[1].body).messages;
  assert.ok(sentOnTurn7.length <= chatMaxMessages);
  assert.equal(sentOnTurn7[0].role, 'user');
  assert.equal(sentOnTurn7[0].content, 'Question 3');
  assert.equal(sentOnTurn7.at(-1).content, 'Question 7');
  assert.equal(sentOnTurn7.length, 9);
});

test('bounds multibyte transcripts near 32 KiB by dropping oldest entries until they fit', () => {
  const recent = [{ role: 'user', content: 'Latest € question' }];
  const oldest = { role: 'user', content: 'Oldest question' };
  const olderReply = { role: 'assistant', content: 'Oldest reply' };

  const baseBytes = payloadByteLength([oldest, olderReply, ...recent]);
  const room = chatBodyLimit - baseBytes;
  const filler = '€'.repeat(Math.floor(room / 3)) + 'x'.repeat(room % 3);

  const exactHistory = [
    oldest,
    { role: 'assistant', content: olderReply.content + filler },
    ...recent,
  ];
  const exactPayload = buildChatPayload(exactHistory);
  assert.ok(exactPayload);
  assert.equal(exactPayload.byteLength, chatBodyLimit);
  assert.equal(Buffer.byteLength(exactPayload.body, 'utf8'), chatBodyLimit);
  assert.equal(exactPayload.messages.length, 3);

  const overHistory = [
    oldest,
    { role: 'assistant', content: olderReply.content + filler + 'x' },
    ...recent,
  ];
  const trimmedPayload = buildChatPayload(overHistory);
  assert.ok(trimmedPayload);
  assert.ok(trimmedPayload.byteLength <= chatBodyLimit);
  assert.deepEqual(trimmedPayload.messages, recent);

  const impossible = buildChatPayload([{ role: 'user', content: '€'.repeat(12000) }]);
  assert.equal(impossible, null);
});

for (const [label, fail, expectedStatus, pattern] of [
  ['HTTP 429', () => new Response(null, { status: 429 }), 'rate-limit', /wait a minute/i],
  ['network failure', () => { throw new TypeError('Failed to fetch'); }, 'offline', /check your connection/i],
  ['HTTP 500', () => new Response(null, { status: 500 }), 'unavailable', /unavailable/i],
  ['invalid JSON', () => new Response('not json', { status: 200 }), 'unavailable', /unavailable/i],
  ['blank text response', () => Response.json({ text: '   ' }), 'unavailable', /unavailable/i],
]) {
  test(`${label} enters ${expectedStatus} and retry resends without duplicating the turn`, async ({ mock }) => {
    const { promise, resolve } = Promise.withResolvers();
    let attempts = 0;
    const { fetch, states, session } = setup(mock, async () => (++attempts === 1 ? fail() : promise));

    await session.send('How do I scan the IVC?');
    assert.equal(states.at(-1).status, expectedStatus);
    assert.match(states.at(-1).statusMessage, pattern);
    assert.equal(states.at(-1).canRetry, true);
    assert.equal(states.at(-1).messages.length, 1);
    assert.equal(states.at(-1).messages[0].failed, true);

    const retryRun = session.retry();
    assert.equal(await session.retry(), false);
    assert.deepEqual(await session.send('Another question'), { accepted: false });
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(fetch.mock.calls[1].arguments, fetch.mock.calls[0].arguments);

    resolve(Response.json({ text: 'Check [Module 05 — IVC & Volume Status](MODULE:05).' }));
    assert.equal(await retryRun, true);

    assert.deepEqual(states.map((s) => s.status), ['sending', expectedStatus, 'sending', 'response']);
    const finalMessages = session.getState().messages;
    assert.equal(finalMessages.length, 2);
    assert.equal(finalMessages[0].role, 'user');
    assert.equal(finalMessages[0].content, 'How do I scan the IVC?');
    assert.equal(finalMessages[0].failed, false);
    assert.equal(finalMessages[1].role, 'assistant');
  });
}

test('HTTP 413 sets canRetry false and blocks programmatic retry', async ({ mock }) => {
  const { fetch, session } = setup(mock, () => new Response('Payload too large', { status: 413 }));
  await session.send('Question');
  assert.equal(session.getState().status, 'unavailable');
  assert.equal(session.getState().canRetry, false);
  assert.equal(await session.retry(), false);
  assert.equal(fetch.mock.callCount(), 1);
});

test('sending a new question after a failed turn keeps the failed entry on screen but omits it from the next API payload', async ({ mock }) => {
  let call = 0;
  const { fetch, session } = setup(mock, () => {
    call++;
    if (call === 1) return Response.json({ text: 'Answer 1' });
    if (call === 2) return new Response(null, { status: 500 });
    return Response.json({ text: 'Answer 3' });
  });

  await session.send('Question 1');
  await session.send('Question 2 (fails)');
  assert.equal(session.getState().status, 'unavailable');
  await session.send('Question 3');

  const transcript = session.getState().messages;
  assert.equal(transcript.length, 5);
  assert.equal(transcript[2].content, 'Question 2 (fails)');
  assert.equal(transcript[2].failed, true);
  assert.equal(transcript[3].content, 'Question 3');
  assert.equal(transcript[4].content, 'Answer 3');

  const thirdPayload = JSON.parse(fetch.mock.calls[2].arguments[1].body).messages;
  assert.deepEqual(thirdPayload, [
    { role: 'user', content: 'Question 1' },
    { role: 'assistant', content: 'Answer 1' },
    { role: 'user', content: 'Question 3' },
  ]);
});

test('maps MODULE:01 through MODULE:09 through the manifest including 06-09', () => {
  const expected = {
    '01': '/NUFSM.CCM_US/modules/01-windows.html',
    '02': '/NUFSM.CCM_US/modules/02-lv.html',
    '03': '/NUFSM.CCM_US/modules/03-rv.html',
    '04': '/NUFSM.CCM_US/modules/04-pericardium.html',
    '05': '/NUFSM.CCM_US/modules/05-ivc.html',
    '06': '/NUFSM.CCM_US/modules/08-lung.html',
    '07': '/NUFSM.CCM_US/modules/09-abdominal.html',
    '08': '/NUFSM.CCM_US/modules/10-dvt.html',
    '09': '/NUFSM.CCM_US/modules/06-integration.html',
  };

  for (const [number, href] of Object.entries(expected)) {
    assert.equal(moduleHref(number), href);
  }
  assert.equal(moduleHref('06', '/NUFSM.CCM_US/', true), '/NUFSM.CCM_US/modules/08-lung');
  assert.equal(moduleHref('09', '/NUFSM.CCM_US/', true), '/NUFSM.CCM_US/modules/06-integration');

  for (const invalid of ['00', '10', '11', '99', '1', 'abc']) {
    assert.equal(moduleHref(invalid), undefined);
  }
});

test('parseChatResponse renders validated module links, internal bold, retired topics, empty labels and HTML as data', () => {
  const text = [
    'Review **lung sliding** in [Module 06 — Lung Ultrasound](MODULE:06) and **[Module 09 — Integration](MODULE:09)**.',
    'Internal bold: [**Lung**](MODULE:06) and [**Valves**](MODULE:10). Empty label: [   ](MODULE:08).',
    'Valve grading is not covered: [Module 10 — Valves](MODULE:10) and [Module 00](MODULE:00).',
    'Literal markup stays data: <script>alert(1)</script> [evil](https://example.com) [xss](javascript:alert(1))',
  ].join('\r\n');

  const lines = parseChatResponse(text);
  assert.equal(lines.length, 4);

  assert.deepEqual(lines[0], [
    { type: 'text', text: 'Review ', strong: false },
    { type: 'text', text: 'lung sliding', strong: true },
    { type: 'text', text: ' in ', strong: false },
    {
      type: 'link',
      label: 'Module 06 — Lung Ultrasound',
      href: '/NUFSM.CCM_US/modules/08-lung.html',
      moduleNumber: '06',
      strong: false,
    },
    { type: 'text', text: ' and ', strong: false },
    {
      type: 'link',
      label: 'Module 09 — Integration',
      href: '/NUFSM.CCM_US/modules/06-integration.html',
      moduleNumber: '09',
      strong: true,
    },
    { type: 'text', text: '.', strong: false },
  ]);

  assert.deepEqual(lines[1], [
    { type: 'text', text: 'Internal bold: ', strong: false },
    {
      type: 'link',
      label: 'Lung',
      href: '/NUFSM.CCM_US/modules/08-lung.html',
      moduleNumber: '06',
      strong: true,
    },
    { type: 'text', text: ' and ', strong: false },
    { type: 'text', text: 'Valves', strong: true },
    { type: 'text', text: '. Empty label: ', strong: false },
    {
      type: 'link',
      label: 'Module 08 — Vascular / DVT',
      href: '/NUFSM.CCM_US/modules/10-dvt.html',
      moduleNumber: '08',
      strong: false,
    },
    { type: 'text', text: '.', strong: false },
  ]);

  assert.deepEqual(lines[2], [
    { type: 'text', text: 'Valve grading is not covered: ', strong: false },
    { type: 'text', text: 'Module 10 — Valves', strong: false },
    { type: 'text', text: ' and ', strong: false },
    { type: 'text', text: 'Module 00', strong: false },
    { type: 'text', text: '.', strong: false },
  ]);

  assert.deepEqual(lines[3], [
    {
      type: 'text',
      text: 'Literal markup stays data: <script>alert(1)</script> [evil](https://example.com) [xss](javascript:alert(1))',
      strong: false,
    },
  ]);
});

test('intl-messageformat-lite matches intl-messageformat across every parameterized Astryx English catalog entry', async () => {
  const catalogUrl = new URL('../node_modules/@astryxdesign/core/locales/en.json', import.meta.url);
  const catalog = JSON.parse(await readFile(catalogUrl, 'utf8'));
  const sampleSets = [
    { count: 0, step: 1, page: 1, current: 1, total: 10, from: 1, to: 20, size: 1234.567, value: 42, min: 0, max: 100, index: 1, length: 5, percent: 50, remaining: 1, n: 1, seconds: 1, minutes: 1, hours: 1, days: 1, sender: 'POCUS assistant', title: 'Alert', dismiss: 'Dismiss', label: 'Status', field: 'Domain', operator: 'is', name: 'Item', role: 'user', target: 'panel', action: 'Close' },
    { count: 3, step: 5, page: 12, current: 2, total: 1200, from: 21, to: 40, size: 42.1, value: 1000, min: 1, max: 500, index: 4, length: 12, percent: 100, remaining: 5, n: 4, seconds: 30, minutes: 15, hours: 2, days: 7, sender: 'You', title: 'Notice', dismiss: 'Dismiss', label: 'Module', field: 'View', operator: 'contains', name: 'Clip', role: 'assistant', target: 'dialog', action: 'Open' },
  ];

  let checked = 0;
  for (const [key, entry] of Object.entries(catalog)) {
    const pattern = entry.defaultMessage;
    if (!pattern.includes('{')) continue;
    checked++;
    const vars = {};
    for (const match of pattern.matchAll(/\{([a-zA-Z0-9_]+)/g)) {
      const varName = match[1];
      vars[varName] = true;
    }
    for (const base of sampleSets) {
      const values = {};
      for (const name of Object.keys(vars)) {
        values[name] = name in base ? base[name] : (pattern.includes(`{${name}, number`) || pattern.includes(`{${name}, plural`) ? 2 : 'Sample');
      }
      const expected = new RealIntlMessageFormat(pattern, 'en').format(values);
      const actual = new LiteIntlMessageFormat(pattern, 'en').format(values);
      assert.equal(actual, expected, `Mismatch for ${key}: ${pattern}`);
    }
  }
  assert.ok(checked >= 150, `Expected at least 150 parameterized Astryx catalog entries, checked ${checked}`);
});
