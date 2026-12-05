// Every level played to the end through the touch handler, the way a player would:
// swipes to saw, one finger to drag, a second finger sweeping to turn. The moves come
// from the hint solver; the fingers have to make them work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { levelFromJSON } from '../model/loader.js';
import { nextHint, inPlace } from '../model/hints.js';
import { apply, distance } from '../model/geom.js';
import { MobileInput } from './input.js';
import { allLevels, levelsDir } from '../model/testlevels.mjs';

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A point well inside the piece, as far from its trigger points as the piece allows. */
function grip(shape) {
  const b = shape.bounds;
  let best = null, bd = -1;
  for (let i = 1; i < 16; i++) {
    for (let j = 1; j < 16; j++) {
      const p = { x: b.x + b.width * i / 16, y: b.y + b.height * j / 16 };
      if (!shape.contains(p)) continue;
      const d = Math.min(...shape.triggerPoints.map((t) => distance(t, p)), ...edgeDistances(shape, p));
      if (d > bd) { bd = d; best = p; }
    }
  }
  return best;
}
function edgeDistances(shape, p) {
  const v = shape.vertices;
  return v.map((a, i) => {
    const c = v[(i + 1) % v.length];
    const dx = c.x - a.x, dy = c.y - a.y, L2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
    return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
  });
}

function swipe(input, a, b, shape) {
  const start = lerp(a, b, 0.02); // on the dot, just inside (along the cut: a concave piece's centre can lie outside it)
  input.down(1, start);
  assert.equal(input.action.type, 'slicing', 'swipe starts a cut');
  for (let k = 1; k <= 10; k++) input.move(1, lerp(start, b, k / 10));
  input.up(1, b);
}

function place(input, level, h) {
  const s = level.get(h.id);
  const g = grip(s);
  assert.ok(g, 'a grip point inside the piece');
  const local = apply(s.transformInverse, g);
  const goal = apply(h.target.transform, local);
  input.down(1, g);
  assert.equal(input.action.type, 'moving', `finger grabs piece (got ${input.action.type})`);
  if (Math.abs(h.degrees) > 0.5) {
    const r = 1.5, steps = Math.ceil(Math.abs(h.degrees) / 10);
    input.down(2, { x: g.x + r, y: g.y });
    assert.equal(input.action.type, 'rotating');
    for (let k = 1; k <= steps; k++) {
      const a = (h.degrees * k / steps) * Math.PI / 180;
      input.move(2, { x: g.x + r * Math.cos(a), y: g.y + r * Math.sin(a) });
    }
    input.up(2);
  }
  for (let k = 1; k <= 12; k++) input.move(1, lerp(g, goal, k / 12));
  input.up(1, goal);
}

for (const { file } of allLevels) {
  test(`touch playthrough: ${file}`, () => {
    const level = levelFromJSON(file, JSON.parse(readFileSync(join(levelsDir, file), 'utf8')));
    const input = new MobileInput(level);
    for (let step = 0; step < 40 && !level.completed; step++) {
      const h = nextHint(level);
      assert.ok(h && h.type !== 'undo', `step ${step}: hint ${h?.type}`);
      const cutsBefore = level.numSlices;
      if (h.type === 'cut') {
        const s = level.get(h.id);
        swipe(input, s.triggerPoints[h.from], s.triggerPoints[h.to], s);
        level.settle();
        assert.equal(level.numSlices, cutsBefore + 1, `step ${step}: the swipe sawed`);
      } else {
        place(input, level, h);
        level.settle();
        const placed = level.get(h.id);
        assert.ok(level.puzzleSource.some((slot) => inPlace(placed, slot)) || level.completed, `step ${step}: piece landed in place`);
      }
    }
    assert.equal(level.completed, true);
    assert.equal(level.numSlices, level.puzzleSource.length - level.originalShapes.length);
  });
}
