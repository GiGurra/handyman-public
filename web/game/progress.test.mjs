import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Progress, starsFor } from './progress.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m };
};
const groups = [
  { id: 'tutorials', levels: ['t1', 't2'] },
  { id: 'easy', levels: ['e1', 'e2', 'e3', 'e4'] },
  { id: 'medium', levels: ['m1', 'm2'] },
];

test('stars: par without hint is 3, one over or hinted 2, else 1', () => {
  assert.equal(starsFor(2, 2, false), 3);
  assert.equal(starsFor(1, 2, false), 3);
  assert.equal(starsFor(2, 2, true), 2);
  assert.equal(starsFor(3, 2, false), 2);
  assert.equal(starsFor(4, 2, false), 1);
});

test('progress: best kept, persisted, old done list migrates as one star', () => {
  const st = mem({ 'handyman.done': JSON.stringify(['e1']) });
  const p = new Progress(st);
  assert.equal(p.stars('e1'), 1);
  assert.deepEqual(p.record('e1', 3), { stars: 3, previous: 1, improved: true });
  assert.equal(p.record('e1', 2).improved, false);
  assert.equal(new Progress(st).stars('e1'), 3);
});

test('progress: chapters unlock after the tutorial, then half of the previous one', () => {
  const p = new Progress(mem());
  assert.equal(p.unlocked(groups, 'tutorials'), true);
  assert.equal(p.unlocked(groups, 'easy'), false);
  p.record('t1', 3); p.record('t2', 1);
  assert.equal(p.unlocked(groups, 'easy'), true);
  assert.equal(p.unlocked(groups, 'medium'), false);
  assert.equal(p.missing(groups, 'medium'), 2);
  p.record('e1', 1); p.record('e3', 1);
  assert.equal(p.unlocked(groups, 'medium'), true);
  const q = new Progress(mem());
  q.setUnlockAll(true);
  assert.equal(q.unlocked(groups, 'medium'), true);
});

test('progress: an always-open group is open whatever came before', () => {
  const P = new Progress(null);
  const groups = [{ id: 'a', levels: ['x', 'y'] }, { id: 'b', levels: ['z'] }, { id: 'mine', levels: ['s'], always: true }];
  assert.equal(P.unlocked(groups, 'b'), false);
  assert.equal(P.unlocked(groups, 'mine'), true);
});

test('progress: a chapter with a solved floor stays open when the chapters are reordered', () => {
  const p = new Progress(mem());
  const before = [{ id: 'a', levels: ['a1', 'a2'] }, { id: 'b', levels: ['b1', 'b2'] }, { id: 'c', levels: ['c1', 'c2'] }];
  p.record('a1', 3); p.record('b1', 2); p.record('c1', 1);
  assert.equal(p.unlocked(before, 'c'), true);
  // c now comes after a new chapter n, never played: c stays open, n opens as usual (b is half done)
  const after = [{ id: 'a', levels: ['a1', 'a2'] }, { id: 'b', levels: ['b1', 'b2'] }, { id: 'n', levels: ['n1', 'n2', 'n3'] }, { id: 'c', levels: ['c1', 'c2'] }];
  assert.equal(p.unlocked(after, 'n'), true);
  assert.equal(p.unlocked(after, 'c'), true);
  assert.equal(p.missing(after, 'c'), 0);
  // without a solved floor in it, a chapter still waits for the one before it
  const q = new Progress(mem());
  q.record('a1', 3);
  assert.equal(q.unlocked(after, 'n'), false);
  assert.equal(q.unlocked(after, 'c'), false);
});
