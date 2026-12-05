import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BADGES, Counts, earned } from './badges.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const none = { quick: 0, fixed: 0, three: 0, total: 87, tutorialDone: false, chaptersDone: 0, underPar: 0, bestStreak: 0, randoms: 0, made: 0 };

test('badges: nothing at the start, the right ones as facts grow', () => {
  assert.deepEqual(earned(none), []);
  assert.deepEqual(earned({ ...none, total: 0 }), [], 'nothing before the levels load');
  assert.deepEqual(earned({ ...none, fixed: 1 }), ['first']);
  assert.ok(earned({ ...none, fixed: 87, three: 87 }).includes('master'));
  assert.equal(new Set(BADGES.map((b) => b.id)).size, BADGES.length);
});

test('counts persist', () => {
  const s = mem();
  new Counts(s).add('made');
  const c = new Counts(s);
  c.add('made', 2);
  assert.equal(new Counts(s).get('made'), 3);
});
