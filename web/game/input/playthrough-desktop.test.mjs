// Every level played to the end through the mouse handler: press on a dot and drag to the
// other to saw, right-drag to turn (around the handler's own pivot), left-drag to move.
// The moves come from the hint solver; the mouse has to make them work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { levelFromJSON } from '../model/loader.js';
import { nextHint, inPlace } from '../model/hints.js';
import { apply, distance } from '../model/geom.js';
import { DesktopInput } from './input.js';
import { allLevels, levelsDir } from '../model/testlevels.mjs';

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A point well inside the piece, away from its dots and edges. */
function grip(shape, awayFrom = null) {
  const b = shape.bounds, v = shape.vertices;
  let best = null, bd = -1;
  for (let i = 1; i < 16; i++) {
    for (let j = 1; j < 16; j++) {
      const p = { x: b.x + b.width * i / 16, y: b.y + b.height * j / 16 };
      if (!shape.contains(p)) continue;
      let d = Math.min(...shape.triggerPoints.map((t) => distance(t, p)));
      for (let k = 0; k < v.length; k++) {
        const a = v[k], c = v[(k + 1) % v.length], dx = c.x - a.x, dy = c.y - a.y;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
        d = Math.min(d, Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y));
      }
      if (awayFrom) d = Math.min(d, 0.25) + Math.min(distance(p, awayFrom), 1.5); // inside enough, and off the centre
      if (d > bd) { bd = d; best = p; }
    }
  }
  return best;
}

function saw(input, A, B) {
  input.down(1, A);
  assert.equal(input.action.type, 'slicing', 'press on a dot starts a cut');
  for (let k = 1; k <= 10; k++) input.move(1, lerp(A, B, k / 10));
  input.up(1, B);
}

function drag(input, level, id, to) {
  const s = level.get(id), g = grip(s);
  assert.ok(g, 'a grip point inside the piece');
  input.down(1, g);
  assert.equal(input.action.type, 'dragging', `left press grabs the piece (got ${input.action.type})`);
  const goal = to(s, g);
  for (let k = 1; k <= 12; k++) input.move(1, lerp(g, goal, k / 12));
  input.up(1, goal);
  level.settle();
}

/** Like a player: carry the piece over its place, turn it there, then nudge it in. */
function place(input, level, h) {
  const exact = (s, g) => apply(h.target.transform, apply(s.transformInverse, g));
  if (Math.abs(h.degrees) > 0.5) {
    drag(input, level, h.id, (s, g) => ({ x: g.x + h.target.cg.x - s.cg.x, y: g.y + h.target.cg.y - s.cg.y }));
    const s = level.get(h.id);
    // Press away from the centre: a right-drag turns around a pivot, so it needs a radius.
    const g = grip(s, s.cg);
    input.down(2, g, 2);
    assert.equal(input.action.type, 'rotating', `right-drag turns (got ${input.action.type})`);
    // Turn by what is left (dropping it over the hole may have snapped it round a bit).
    const ang = (q) => Math.atan2(q.transform[1], q.transform[0]) * 180 / Math.PI;
    const deg = ((ang(h.target) - ang(s)) % 360 + 540) % 360 - 180;
    const c = input.action.center, r0 = Math.atan2(g.y - c.y, g.x - c.x), R = distance(c, g);
    const steps = Math.max(1, Math.ceil(Math.abs(deg) / 10));
    for (let k = 1; k <= steps; k++) {
      const a = r0 + (deg * k / steps) * Math.PI / 180;
      input.move(2, { x: c.x + R * Math.cos(a), y: c.y + R * Math.sin(a) });
    }
    input.up(2);
    level.settle();
    if (level.puzzleSource.some((slot) => inPlace(level.get(h.id), slot)) || level.completed) return;
  }
  drag(input, level, h.id, exact);
}

for (const { file } of allLevels) {
  test(`mouse playthrough: ${file}`, () => {
    const level = levelFromJSON(file, JSON.parse(readFileSync(join(levelsDir, file), 'utf8')));
    const input = new DesktopInput(level);
    for (let step = 0; step < 40 && !level.completed; step++) {
      const h = nextHint(level);
      assert.ok(h && h.type !== 'undo', `step ${step}: hint ${h?.type}`);
      const cutsBefore = level.numSlices;
      if (h.type === 'cut') {
        const s = level.get(h.id);
        saw(input, s.triggerPoints[h.from], s.triggerPoints[h.to]);
        level.settle();
        assert.equal(level.numSlices, cutsBefore + 1, `step ${step}: the drag sawed`);
      } else {
        place(input, level, h);
        level.settle();
        assert.ok(level.puzzleSource.some((slot) => inPlace(level.get(h.id), slot)) || level.completed, `step ${step}: piece landed in place`);
      }
    }
    assert.equal(level.completed, true);
    assert.equal(level.numSlices, level.puzzleSource.length - level.originalShapes.length);
  });
}
