// Every level played with one finger through the touch handler: swipes to saw, the
// turn handle to turn, a drag to place. The moves come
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

/** One finger only: tap the piece (it gets its turn handle), drag the handle round, then
 * drag the piece into place. */
function place(input, level, h) {
  const ang = (q) => Math.atan2(q.transform[1], q.transform[0]) * 180 / Math.PI;
  let s = level.get(h.id);
  // Turn with the handle; near the hole a corner may catch the piece part way (snapping
  // lines up a piece with the hole's edge, as in the original game): turn again.
  for (let attempt = 0; attempt < 4; attempt++) {
    const deg = ((ang(h.target) - ang(s)) % 360 + 540) % 360 - 180;
    if (Math.abs(deg) < 0.5) break;
    const g = grip(s);
    input.down(1, g); input.up(1, g); level.settle(); // a tap selects it (and may snap it)
    s = level.get(h.id);
    const hd = input.handle();
    if (!hd) {
      // In the hole there is no handle (a tap may have snapped it in, turned wrong): drag
      // it back out to where it came from, and turn it there.
      const home = s.with({ transform: level.homeTransform(s).slice() }).cg, from = grip(s);
      input.down(1, from);
      for (let k = 1; k <= 12; k++) input.move(1, lerp(from, { x: from.x + home.x - s.cg.x, y: from.y + home.y - s.cg.y }, k / 12));
      input.up(1); level.settle();
      s = level.get(h.id);
      continue;
    }
    input.down(1, hd.pos);
    assert.equal(input.action.type, 'turning', `the handle turns (got ${input.action.type})`);
    const c = hd.center, r0 = Math.atan2(hd.pos.y - c.y, hd.pos.x - c.x), R = distance(c, hd.pos);
    const steps = Math.max(1, Math.ceil(Math.abs(deg) / 10));
    for (let k = 1; k <= steps; k++) {
      const a = r0 + (deg * k / steps) * Math.PI / 180;
      input.move(1, { x: c.x + R * Math.cos(a), y: c.y + R * Math.sin(a) });
    }
    input.up(1);
    level.settle();
    s = level.get(h.id);
  }
  // Press where it grabs this piece (a neighbour lying over it, or its dot, may be under
  // the best point): like a player, try another spot.
  s = level.get(h.id);
  const b = s.bounds, spots = [grip(s)];
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) spots.push({ x: b.x + b.width * i / 12, y: b.y + b.height * j / 12 });
  let g = null;
  for (const p of spots) {
    if (!p || !s.contains(p)) continue;
    input.down(1, p);
    if (input.action.type === 'moving' && input.action.shapeId === h.id) { g = p; break; }
    input.up(1, p); level.settle();
    s = level.get(h.id);
  }
  assert.ok(g, 'somewhere on the piece grabs it');
  const goal = apply(h.target.transform, apply(s.transformInverse, g));
  for (let k = 1; k <= 12; k++) input.move(1, lerp(g, goal, k / 12));
  input.up(1, goal);
}

for (const { file } of allLevels) {
  test(`one-finger playthrough: ${file}`, () => {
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
