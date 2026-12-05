import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { levelFromJSON } from './loader.js';
import { nextHint, congruence, inPlace } from './hints.js';
import { Shape } from './shape.js';
import { translation, rotationAround } from './geom.js';
import { generateLevel } from './puzzlegen.js';
import { allLevels, levelsDir, readLevel } from './testlevels.mjs';

test('congruence: finds the turn and shift between equal shapes', () => {
  const a = Shape.of([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 3, y: 0 }]);
  const b = a.transformBy(rotationAround(90, { x: 0, y: 0 })).transformBy(translation(5, 2));
  const m = congruence(a, b);
  assert.ok(m);
  assert.ok(Math.abs(m.degrees - 90) < 1e-6);
  assert.equal(congruence(a, Shape.rect(1, 3)), null);
});

/** Follow the hints until solved; returns the number of cuts, or throws. */
export function solveWithHints(level) {
  let cuts = 0;
  for (let step = 0; step < 60; step++) {
    const h = nextHint(level);
    if (!h) return cuts;
    if (h.type === 'cut') { level.slice(h.id, h.from, h.to); level.settle(); cuts++; }
    else if (h.type === 'place') level.setShapeTransform(h.id, h.target.transform);
    else throw new Error(`stuck: ${h.type}`);
    if (level.isComplete()) return cuts;
  }
  throw new Error('no solution in 60 steps');
}

for (const { file } of allLevels) {
  test(`hints solve ${file} in puzzle.length-1 cuts`, () => {
    const json = JSON.parse(readFileSync(join(levelsDir, file), 'utf8'));
    const level = levelFromJSON(file, json);
    const cuts = solveWithHints(level);
    assert.equal(level.isComplete(), true);
    assert.equal(cuts, json.puzzle.length - json.shapes.length);
  });
}

test('hints solve generated floors', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const level = generateLevel(seed, 3 + (seed % 2), { plank: 'any' });
    if (!level) continue;
    solveWithHints(level);
    assert.equal(level.isComplete(), true, `seed ${seed}`);
  }
});

test('hints never dead-end on 4-cut and two-plank generated floors', async () => {
  const { rng, SMALL_PLANKS } = await import('./puzzlegen.js');
  const levels = [];
  for (let s = 1; s <= 30; s++) levels.push(generateLevel(s * 7919, 4, { plank: 'any' }));
  for (let s = 1; s <= 20; s++) { const r = rng(s); levels.push(generateLevel(s, 3, { plank: [0, 1].map(() => SMALL_PLANKS[Math.floor(r() * 4)]), maxSize: 10 })); }
  for (const L of levels.filter(Boolean)) { solveWithHints(L); assert.equal(L.isComplete(), true); }
});

test('near-miss drops snap into place on every level (pieces a little off never block each other)', () => {
  for (const { file } of allLevels) {
    const level = levelFromJSON(file, readLevel(file));
    for (let step = 0; step < 40 && !level.completed; step++) {
      const h = nextHint(level);
      assert.ok(h && h.type !== 'undo', `${file} step ${step}: hint ${h?.type}`);
      if (h.type === 'cut') { level.slice(h.id, h.from, h.to); level.settle(); continue; }
      const near = h.target.translate({ x: 0.1, y: 0.08 }); // dropped a little off
      level.replace(near);
      const snap = level.findSnap(h.id);
      assert.ok(snap, `${file} step ${step}: a near-miss drop snaps`);
      level.finishTransform(snap, near);
      level.settle();
      // A snap to a neighbouring corner (possible in a mostly empty hole, as in the
      // original game): the player puts it right.
      if (!level.completed && !level.puzzleSource.some((q) => inPlace(level.get(h.id), q))) { level.replace(h.target); level.checkComplete(); }
    }
    assert.ok(level.completed, `${file}: completed`);
  }
});
