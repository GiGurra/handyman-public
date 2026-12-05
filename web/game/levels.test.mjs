// The chapters, and the floors within each, must stay in order of difficulty as
// tools/difficulty.mjs (make difficulty) judges it. This only checks: when it fails,
// `make difficulty ARGS=--fix` rewrites web/levels/index.json in order (progress keeps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure, readIndex, problems, ordered } from '../../tools/difficulty.mjs';

test('levels: chapters and floors are in order of difficulty (make difficulty ARGS=--fix)', () => {
  const index = readIndex();
  const scores = new Map(index.groups.flatMap((g) => g.levels).map((f) => [f, measure(f).score]));
  const p = problems(index, (f) => scores.get(f));
  assert.deepEqual(p, [], `Out of order; make difficulty ARGS=--fix puts it right:\n  ${p.join('\n  ')}`);
});

test('levels: the order check catches a swap, and ordering fixes it', () => {
  const score = { a: 1, b: 2, c: 5, d: 6, t1: 9, t2: 0 };
  const scoreOf = (f) => score[f];
  const good = { groups: [{ id: 'tutorials', title: 'T', levels: ['t1', 't2'] }, { id: 'x', title: 'X', levels: ['a', 'b'] }, { id: 'y', title: 'Y', levels: ['c', 'd'] }] };
  assert.deepEqual(problems(good, scoreOf), []);
  const badFloors = { groups: [good.groups[0], { id: 'x', title: 'X', levels: ['b', 'a'] }, good.groups[2]] };
  assert.equal(problems(badFloors, scoreOf).length, 1);
  const badChapters = { groups: [good.groups[0], good.groups[2], good.groups[1]] };
  assert.equal(problems(badChapters, scoreOf).length, 1);
  assert.deepEqual(ordered(badChapters, scoreOf), good);
  assert.deepEqual(ordered(badFloors, scoreOf), good);
});
