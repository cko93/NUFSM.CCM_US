import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQuizSubmission, parseFeedback, quizAnswerLimit, quizBodyLimit, quizPair } from '../src/lib/quiz-feedback.ts';

const endpoint = 'http://localhost:8743/quiz';
// The rendered m01-q1 text, including the labels in the two authored slots.
const question = 'Q1. You place the probe at the left parasternal border with the indicator pointing toward the right shoulder. Which window are you in? Name four structures you expect to see.';
const correctAnswer = 'Parasternal long axis (PLAX). Expected structures include: right ventricle (near-field), interventricular septum, left ventricle, anterior and posterior mitral valve leaflets, left atrium, aortic valve, aortic root/LVOT, and the descending thoracic aorta in cross-section posterior to the LA when included at sufficient depth.';
const pair = quizPair(`\n${question}\n`, `\nAnswer\n${correctAnswer}\n`);

function setup(mock, fetcher = () => Response.json({ feedback: 'Good work.' })) {
  const fetch = mock.fn(fetcher);
  const states = [];
  const submit = createQuizSubmission(endpoint, pair, (state) => states.push(state), fetch);
  return { fetch, states, submit };
}

test('posts exactly the three quiz fields with the authored m01-q1 pair and displays feedback as text', async ({ mock }) => {
  const feedback = '**Good work.**\n<b>PLAX</b>';
  const { fetch, states, submit } = setup(mock, () => Response.json({ feedback }));
  await submit('  PLAX.  ');

  assert.equal(fetch.mock.callCount(), 1);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url, endpoint);
  assert.equal(request.method, 'POST');
  assert.deepEqual(request.headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(request.body), { question, correctAnswer, userAnswer: 'PLAX.' });
  assert.deepEqual(states.map(({ status }) => status), ['pending', 'success']);
  assert.deepEqual(states.at(-1), { status: 'success', message: feedback });
});

test('empty and whitespace-only answers never send', async ({ mock }) => {
  const { fetch, states, submit } = setup(mock);
  await submit('');
  await submit(' \n\t ');
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(states.map(({ status }) => status), ['validation', 'validation']);
  assert.match(states.at(-1).message, /enter your answer/i);
});

test('a second submit while pending is ignored', async ({ mock }) => {
  const { promise, resolve } = Promise.withResolvers();
  const { fetch, states, submit } = setup(mock, () => promise);
  const first = submit('First answer');
  await submit('Second answer');
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(states.at(-1).status, 'pending');
  resolve(Response.json({ feedback: 'Done.' }));
  await first;
  assert.deepEqual(states.map(({ status }) => status), ['pending', 'success']);
});

for (const [label, fail, expected, message] of [
  ['HTTP 429', () => new Response(null, { status: 429 }), 'rate-limit', /wait a minute/i],
  ['HTTP 500', () => new Response(null, { status: 500 }), 'unavailable', /unavailable/i],
  ['network failure', () => { throw new TypeError('Failed to fetch'); }, 'network', /check your connection/i],
]) {
  test(`${label} reports its state and Retry resends the same answer once`, async ({ mock }) => {
    const { promise, resolve } = Promise.withResolvers();
    let attempts = 0;
    const { fetch, states, submit } = setup(mock, async () => ++attempts === 1 ? fail() : promise);
    const draft = 'My answer';
    await submit(draft);
    assert.equal(states.at(-1).status, expected);
    assert.match(states.at(-1).message, message);

    const retry = submit(draft);
    await submit(draft);
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(fetch.mock.calls[1].arguments, fetch.mock.calls[0].arguments);
    resolve(Response.json({ feedback: 'Done.' }));
    await retry;
    assert.deepEqual(states.map(({ status }) => status), ['pending', expected, 'pending', 'success']);
  });
}

test('blocks text over the textarea limit before fetch', async ({ mock }) => {
  const { fetch, states, submit } = setup(mock);
  await submit('a'.repeat(quizAnswerLimit + 1));
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(states.at(-1).status, 'validation');
  assert.match(states.at(-1).message, /too large/i);
});

test('the answer cap is 4000 characters', () => assert.equal(quizAnswerLimit, 4000));

test('blocks a serialized body over 32 KiB (multibyte) and accepts exactly 32 KiB, with a short answer', async ({ mock }) => {
  const make = (correct) => {
    const fetch = mock.fn(() => Response.json({ feedback: 'ok' }));
    const states = [];
    return { fetch, states, submit: createQuizSubmission(endpoint, { question, correctAnswer: correct }, (s) => states.push(s), fetch) };
  };
  const userAnswer = 'é'.repeat(100);
  const base = Buffer.byteLength(JSON.stringify({ question, correctAnswer: '', userAnswer }));
  const room = quizBodyLimit - base;
  const exact = '€'.repeat(Math.floor(room / 3)) + 'x'.repeat(room % 3);

  const over = make(exact + 'x');
  await over.submit(userAnswer);
  assert.equal(over.fetch.mock.callCount(), 0);
  assert.equal(over.states.at(-1).status, 'validation');
  assert.match(over.states.at(-1).message, /too large/i);

  const ok = make(exact);
  await ok.submit(userAnswer);
  assert.equal(ok.fetch.mock.callCount(), 1);
  assert.equal(Buffer.byteLength(ok.fetch.mock.calls[0].arguments[1].body), quizBodyLimit);
  assert.equal(ok.states.at(-1).status, 'success');
});

test('parseFeedback bolds **runs** and splits lines', () => {
  assert.deepEqual(parseFeedback('Good **work** here'), [[
    { text: 'Good ', strong: false }, { text: 'work', strong: true }, { text: ' here', strong: false },
  ]]);
  assert.deepEqual(parseFeedback('**A** and **B**\r\nnext'), [
    [{ text: 'A', strong: true }, { text: ' and ', strong: false }, { text: 'B', strong: true }],
    [{ text: 'next', strong: false }],
  ]);
});

test('parseFeedback leaves unmatched ** and markup literal', () => {
  assert.deepEqual(parseFeedback('a **b'), [[{ text: 'a **b', strong: false }]]);
  assert.deepEqual(parseFeedback('**a\nb**'), [[{ text: '**a', strong: false }], [{ text: 'b**', strong: false }]]);
  const html = '<img src=x onerror=alert(1)>';
  assert.deepEqual(parseFeedback(html), [[{ text: html, strong: false }]]);
});
