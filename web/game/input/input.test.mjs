// Scripted input -> state: the tutorial played through the mobile and desktop handlers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { levelFromJSON } from '../model/loader.js';
import { MobileInput, DesktopInput } from './input.js';
import { apply, distance, rotationOf } from '../model/geom.js';

const here = dirname(fileURLToPath(import.meta.url));
const tutorialJSON = JSON.parse(readFileSync(join(here, '..', '..', 'levels', 'tutorials', 'tutorial.level.json'), 'utf8'));
const tutorial = () => levelFromJSON('tutorial', tutorialJSON);
const P = (x, y) => ({ x, y });
const pieces = (level) => [...level.shapes.values()];
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

/** Tutorial plank: 4x4 at (1,1). Trigger points (world): 0 (1,1) 1 (1,3) 2 (1,5) 3 (3,5)
 * 4 (5,5) 5 (5,3) 6 (5,1) 7 (3,1). The hole is the plank with its corner 7-6-5 cut off
 * at (5.5,1) plus that triangle elsewhere, rotated. */
function sliceCorner(input, level) {
  input.down(1, P(3, 1.1)); // on trigger point 7, just inside
  assert.equal(input.action.type, 'slicing');
  input.move(1, P(4, 2));
  input.move(1, P(4.9, 2.9)); // towards trigger point 5
  assert.equal(input.action.to?.index, 5);
  input.up(1, P(4.9, 2.9));
  assert.equal(level.activities[0]?.kind, 'slicing');
  level.settle();
  const ps = pieces(level).sort((a, b) => a.area - b.area);
  assert.equal(ps.length, 2);
  near(ps[0].area, 2);
  near(ps[1].area, 14);
  return ps;
}

test('mobile: swipe between trigger points slices; undo/redo', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  const original = pieces(level)[0];
  sliceCorner(input, level);
  const ev = level.takeEvents();
  assert.ok(ev.includes('Sliced') && ev.includes('EndSlice'), ev.join());
  assert.equal(level.numSlices, 1);

  level.undo();
  level.settle();
  assert.equal(pieces(level).length, 1);
  assert.equal(pieces(level)[0].id, original.id);
  assert.equal(level.numSlices, 0);
  level.redo();
  level.settle();
  assert.equal(pieces(level).length, 2);
  assert.equal(level.numSlices, 1);
});

test('mobile: a short swipe (under a third of the way) does not slice', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  input.down(1, P(3, 1.1));
  input.move(1, P(3.3, 1.4));
  input.up(1, P(3.3, 1.4));
  level.settle();
  assert.equal(pieces(level).length, 1);
});

test('mobile: swiping in from the floor starts a slice at the nearest edge point', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  input.down(1, P(3, 0.3)); // floor, below trigger point 7
  assert.equal(input.action.type, 'idle');
  input.move(1, P(3, 0.8)); // within the grab radius of (3,1)
  assert.equal(input.action.type, 'slicing');
  assert.equal(input.action.from.index, 7);
});

test('mobile: drag + snap places the big piece in the hole; triangle by two-finger rotate completes', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  const [tri, big] = sliceCorner(input, level);
  level.takeEvents();

  // Big piece: its local outline equals the hole's pentagon, which sits 4.5 to the right.
  // Drag it there, a little off; release snaps it exactly.
  input.down(1, P(2, 3));
  assert.equal(input.action.type, 'moving');
  input.move(1, P(6.3, 3.2));
  input.up(1, P(6.3, 3.2));
  level.settle();
  const placed = level.get(big.id);
  assert.ok(level.insidePuzzle(placed), 'big piece inside the hole');
  near(placed.position.x, 5.5, 1e-5); // the hole comes from float32 level data
  near(placed.position.y, 1, 1e-5);
  assert.ok(level.takeEvents().includes('Snapped'));
  assert.equal(level.completed, false);

  // Triangle: the hole's triangle is the same triangle turned 135°. Pivot finger on one
  // corner, sweep the second to turn it, then drag it in and let go.
  const target = level.puzzleSource[1];
  const t = level.get(tri.id);
  const pivot = apply(t.transform, P(3.6, 0.4)); // away from its trigger points (all within 0.5 of the cg)
  input.down(1, pivot);
  assert.equal(input.action.type, 'moving');
  input.down(2, P(pivot.x + 1, pivot.y));
  assert.equal(input.action.type, 'rotating');
  const want = rotationOf(target.transform) - rotationOf(t.transform);
  const r = (want * Math.PI) / 180;
  input.move(2, P(pivot.x + Math.cos(r), pivot.y + Math.sin(r)));
  near(rotationOf(level.get(tri.id).transform), rotationOf(target.transform), 1e-6);
  input.up(2);
  assert.equal(input.action.type, 'moving', 'lifting the sweep finger goes back to moving');
  // Now drag so its cg lands on the hole triangle's cg (slightly off), release.
  const cur = level.get(tri.id);
  const off = { x: target.cg.x - cur.cg.x + 0.2, y: target.cg.y - cur.cg.y - 0.15 };
  input.move(1, P(pivot.x + off.x, pivot.y + off.y));
  input.up(1);
  level.settle();
  assert.equal(level.completed, true);
  assert.ok(level.takeEvents().includes('Completed'));
});

test('desktop: drag from empty floor across the plank slices; drag moves; ctrl+z undoes the move', () => {
  const level = tutorial();
  const input = new DesktopInput(level);
  input.down(1, P(3, 0.2), 0); // empty floor below trigger point 7
  input.move(1, P(3, 0.9)); // within the slice snap radius: start at 7
  assert.equal(input.action.from?.index, 7);
  input.move(1, P(4.5, 2.5));
  input.move(1, P(4.9, 2.9));
  assert.equal(input.action.to?.index, 5);
  input.up(1, P(4.9, 2.9));
  level.settle();
  assert.equal(pieces(level).length, 2);

  const big = pieces(level).find((p) => p.area > 10);
  const before = big.position;
  input.down(1, P(2, 3), 0);
  assert.equal(input.action.type, 'dragging');
  input.move(1, P(2, 9));
  input.up(1, P(2, 9));
  level.settle();
  assert.ok(distance(level.get(big.id).position, before) > 5);
  assert.equal(input.key({ key: 'z', ctrlKey: true }), true);
  level.settle();
  assert.deepEqual(level.get(big.id).position, before);
  input.key({ key: 'Z', ctrlKey: true, shiftKey: true });
  level.settle();
  assert.ok(distance(level.get(big.id).position, before) > 5);
});

test('desktop: right-drag rotates around the centre; wheel rotates a step with history', () => {
  const level = tutorial();
  const input = new DesktopInput(level);
  const plank = pieces(level)[0];
  input.down(1, P(4.9, 3), 2); // cg (3,3); grab at angle 0
  input.move(1, P(3, 6)); // to angle 90
  near(rotationOf(level.get(plank.id).transform), 90, 1e-9);
  near(level.get(plank.id).cg.x, 3, 1e-9);
  input.up(1, P(3, 6));
  level.settle();
  assert.equal(level.canUndo, true);
  input.wheel(P(3, 3), -1);
  near(rotationOf(level.get(plank.id).transform), 75, 1e-9);
  assert.equal(level.history.undoStack.length, 2);
});

test('input is ignored while a transition runs', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  input.down(1, P(3, 1.1));
  input.move(1, P(4.9, 2.9));
  input.up(1);
  assert.ok(level.isModal);
  input.down(2, P(2, 3));
  assert.equal(input.action.type, 'idle');
  input.up(2);
});

test('mobile: a small piece can be dragged from its middle (grab zones shrink with size)', () => {
  const level = tutorial();
  const input = new MobileInput(level, { tpRadius: () => 0.5 });
  const [tri] = sliceCorner(input, level);
  const t = level.get(tri.id);
  input.down(1, t.cg);
  assert.equal(input.action.type, 'moving');
});

test('undo cut rejoins the halves where the bigger one lies; other moves stay undoable', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  const original = pieces(level)[0];
  const [tri, big] = sliceCorner(input, level);
  // Move the big half up by 5.
  const from = level.get(big.id).cg;
  input.down(1, from);
  input.move(1, P(from.x, from.y + 5));
  input.up(1);
  level.settle();
  const bigNow = level.get(big.id);
  level.undoSlice(); // undoes the last cut only: the corner cut
  level.settle();
  assert.equal(pieces(level).length, 1);
  const p = pieces(level)[0];
  assert.equal(p.id, original.id);
  assert.deepEqual(p.transform, bigNow.transform, 'rejoined where the big half was, not back at the start');
  near(p.area, 16);
  assert.equal(level.canUndo, false, 'the big half’s move went with the cut');
  // Redo splits it again in place.
  level.redo(); level.settle();
  assert.equal(pieces(level).length, 2);
  assert.deepEqual(level.get(big.id).transform, bigNow.transform);
});

test('undo cut keeps moves of other pieces, and plain undo steps through moves one by one', () => {
  const level = tutorial();
  const input = new MobileInput(level);
  const [tri, big] = sliceCorner(input, level);
  const drag = (id, dx, dy) => {
    const c = level.get(id).cg;
    input.down(1, c); input.move(1, P(c.x + dx, c.y + dy)); input.up(1); level.settle();
  };
  drag(tri.id, 0, -4); // move the triangle away
  const triMoved = level.get(tri.id).transform;
  // Second cut: the big piece in half (trigger points 0..: pick a clean slice).
  const b = level.get(big.id);
  let ij = null;
  for (let i = 0; i < b.triggerPoints.length && !ij; i++) for (const j of b.sliceableFrom(i)) { ij = [i, j]; break; }
  level.slice(big.id, ij[0], ij[1]);
  level.settle();
  const halves = pieces(level).filter((x) => x.id !== tri.id);
  assert.equal(halves.length, 2);
  drag(halves[0].id, 0, 6);
  level.undoSlice();
  level.settle();
  assert.equal(pieces(level).length, 2, 'big piece rejoined, triangle untouched');
  assert.deepEqual(level.get(tri.id).transform, triMoved, 'the triangle keeps its move');
  // Plain undo now steps back: the triangle's move, then the first cut.
  level.undo(); level.settle();
  assert.notDeepEqual(level.get(tri.id).transform, triMoved);
  level.undo(); level.settle();
  assert.equal(pieces(level).length, 1);
});

test('a piece dropped mostly off screen glides back to its place in the starting plank', () => {
  const level = tutorial();
  level.playArea = { x: -1, y: -1, width: 14, height: 8 }; // what the view reports
  const input = new MobileInput(level);
  const plank = pieces(level)[0];
  const [tri, big] = sliceCorner(input, level);
  // Rotate the triangle a bit and drag it far off the right edge: 3/4+ outside.
  level.rotateShape(tri.id, 30, level.get(tri.id).cg);
  const c = level.get(tri.id).cg;
  input.down(1, c);
  input.move(1, P(14.2, c.y));
  input.up(1);
  level.settle();
  assert.ok(level.takeEvents().includes('Returned'));
  assert.deepEqual(level.get(tri.id).transform, plank.transform, 'back where it was cut from');
  // Just partly off screen (half visible): it stays.
  const b = level.get(big.id).cg;
  input.down(1, b);
  input.move(1, P(b.x, b.y + 3));
  input.up(1);
  level.settle();
  assert.ok(!level.takeEvents().includes('Returned'));
  // The return is one undo step.
  level.undo(); level.settle();
  level.undo(); level.settle();
  assert.notDeepEqual(level.get(tri.id).transform, plank.transform);
});

test('visibleFraction', async () => {
  const { visibleFraction } = await import('../model/level.js');
  const sq = [P(0, 0), P(0, 2), P(2, 2), P(2, 0)];
  near(visibleFraction(sq, { x: 1, y: -5, width: 10, height: 10 }), 0.5);
  near(visibleFraction(sq, { x: 5, y: 5, width: 1, height: 1 }), 0);
  near(visibleFraction(sq, { x: -1, y: -1, width: 4, height: 4 }), 1);
});

test('desktop: hover shows a dot or a piece; wheel turns the dragged piece; Escape puts it back', () => {
  const level = tutorial();
  const input = new DesktopInput(level);
  input.move(9, P(3, 1.05));
  assert.deepEqual(input.view.hover?.tp?.index, 7);
  assert.equal(input.cursor, 'crosshair');
  input.move(9, P(3, 3));
  assert.ok(input.view.hover?.shapeId);
  assert.equal(input.cursor, 'grab');
  const before = pieces(level)[0];
  input.down(1, P(3, 3), 0);
  input.move(1, P(8, 3));
  input.wheel(P(8, 3), 1);
  const turned = pieces(level).at(-1);
  near(rotationOf(turned.transform), 15, 1e-6);
  assert.ok(turned.contains(P(8, 3)), 'turned around the mouse');
  assert.equal(input.key({ key: 'Escape' }), true);
  assert.equal(input.action.type, 'idle');
  assert.deepEqual(level.get(before.id).transform, before.transform);
});

test('desktop: a drag that ends right on the far dot (on the edge) still saws', () => {
  const level = tutorial();
  const input = new DesktopInput(level);
  input.down(1, P(1, 1), 0); // corner dot 0
  for (let k = 1; k <= 10; k++) input.move(1, P(1 + 2 * k / 10, 1 + 4 * k / 10)); // to dot 3 (3,5), on the edge
  assert.equal(input.action.to?.index, 3);
  input.up(1, P(3, 5));
  level.settle();
  assert.equal(level.numSlices, 1);
});

test('a click on the turn handle where it lies over another piece selects that piece', async () => {
  const { levelFromJSON } = await import('../model/loader.js');
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { levelsDir } = await import('../model/testlevels.mjs');
  const { DesktopInput } = await import('./input.js');
  const L = levelFromJSON('easy/level-2017-01-06_23-54-07.level.json', JSON.parse(readFileSync(join(levelsDir, 'easy/level-2017-01-06_23-54-07.level.json'), 'utf8')));
  const [plank] = [...L.shapes.values()];
  const D = new DesktopInput(L);
  D.selected = plank.id;
  const h = D.handle();
  assert.ok(h, 'a handle');
  // another piece right under the handle
  const other = plank.translate({ x: h.pos.x - plank.cg.x, y: h.pos.y - plank.cg.y });
  const o2 = other.with({ id: 'other' });
  L.add(o2);
  D.down(1, h.pos, 0);
  assert.equal(D.action.type, 'turning');
  D.up(1, h.pos);
  assert.equal(D.selected, 'other');
  // a real turn still turns the first piece
  D.selected = plank.id;
  const h2 = D.handle(), c = h2.center, R = Math.hypot(h2.pos.x - c.x, h2.pos.y - c.y), a0 = Math.atan2(h2.pos.y - c.y, h2.pos.x - c.x);
  D.down(2, h2.pos, 0);
  const q = { x: c.x + R * Math.cos(a0 + 0.6), y: c.y + R * Math.sin(a0 + 0.6) };
  D.move(2, q); D.up(2, q);
  assert.equal(D.selected, plank.id);
});

test('a click on a piece (no drag) selects it and leaves it exactly where it was', async () => {
  const { levelFromJSON } = await import('../model/loader.js');
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { levelsDir } = await import('../model/testlevels.mjs');
  const { DesktopInput, MobileInput } = await import('./input.js');
  for (const Input of [DesktopInput, MobileInput]) {
    const L = levelFromJSON('master/06.level.json', JSON.parse(readFileSync(join(levelsDir, 'master/06.level.json'), 'utf8')));
    const [plank] = [...L.shapes.values()];
    // put the plank right beside the hole, where a drop would snap it in
    const hole = L.puzzleMerged.bounds, pb = plank.bounds;
    L.setShapeTransform(plank.id, plank.translate({ x: hole.x - pb.x - pb.width - 0.3, y: hole.y - pb.y }).transform);
    L.settle?.();
    const before = L.get(plank.id).transform.join(',');
    const I = new Input(L), p = L.get(plank.id).cg;
    I.down(1, p, 0); I.up(1, p); L.settle?.();
    assert.equal(L.get(plank.id).transform.join(','), before, `${Input.name}: the click left it in place`);
    assert.equal(I.selected, plank.id);
  }
});
