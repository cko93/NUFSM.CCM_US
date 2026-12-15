import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearProgress, mark, parseProgress, progressKey, readProgress, resumeTarget, unmark, updateProgress,
} from '../src/lib/progress.ts';

const empty = { completed: [], lastVisited: null };

test('empty or corrupt storage gives an empty state', () => {
  for (const input of [null, '{', 'null', 'false', '[]', '42']) {
    assert.deepEqual(parseProgress(input), empty);
  }
  assert.equal(resumeTarget(empty, new Set()), null);
});

test('only known module IDs and the approved fields survive parsing', () => {
  const raw = JSON.stringify({
    completed: ['06', '06', '10', 'unknown', {}, 3, '09'],
    lastVisited: { moduleId: '08', sectionId: 'common-femoral-vein', timestamp: 123 },
    history: ['01'],
  });
  assert.deepEqual(parseProgress(raw), {
    completed: ['06', '09'],
    lastVisited: { moduleId: '08', sectionId: 'common-femoral-vein' },
  });
  assert.equal(parseProgress('{"lastVisited":{"moduleId":"10","sectionId":"clinical-question"}}').lastVisited, null);
});

test('resume keeps a valid section and falls back to module top for a stale one', () => {
  const progress = { completed: [], lastVisited: { moduleId: '09', sectionId: 'quiz' } };
  assert.deepEqual(resumeTarget(progress, new Set(['quiz'])), progress.lastVisited);
  assert.deepEqual(resumeTarget(progress, new Set(['clinical-question'])), { moduleId: '09', sectionId: null });
});

test('mark is idempotent, undo removes completion and clear removes only progress', () => {
  const data = new Map([['nufsm-theme', 'dark']]);
  const getStorage = () => ({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  });
  assert.deepEqual(updateProgress(getStorage, (progress) => mark(mark(progress, '01'), '01')).completed, ['01']);
  assert.deepEqual(updateProgress(getStorage, (progress) => unmark(progress, '01')), empty);
  assert.deepEqual(readProgress(getStorage), empty);
  assert.equal(clearProgress(getStorage), true);
  assert.equal(data.has(progressKey), false);
  assert.equal(data.get('nufsm-theme'), 'dark');
});

test('storage access, reads, writes and removal may throw', () => {
  const blocked = () => { throw new Error('Storage blocked'); };
  assert.equal(readProgress(blocked), null);
  assert.equal(updateProgress(blocked, (progress) => progress), null);
  assert.equal(clearProgress(blocked), false);
  const readBlocked = () => ({ getItem: blocked });
  assert.equal(readProgress(readBlocked), null);
  const readOnly = () => ({ getItem: () => null, setItem: blocked, removeItem: blocked });
  assert.deepEqual(readProgress(readOnly), empty);
  assert.equal(updateProgress(readOnly, (progress) => mark(progress, '01')), null);
  assert.equal(clearProgress(readOnly), false);
});
