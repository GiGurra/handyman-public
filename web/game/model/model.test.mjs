// Ported from legacy ShapeTest, LevelTest, LinesIntersectSpec, LinesIntersectionPointTest,
// mathutilTest, plus checks over every shipped level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { linesIntersect, linesIntersectionPoint, vec, distance } from './geom.js';
import { Polygon } from './polygon.js';
import { Shape, linesAttached, mergeAll } from './shape.js';
import { Level } from './level.js';
import { levelFromJSON, levelToJSON } from './loader.js';
import { DEFAULT_FLOOR_MATERIAL } from './constants.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b} (±${eps})`);
const pts = (...xy) => xy.map(([x, y]) => ({ x, y }));
const triangle = Shape.of(pts([0, 0], [200, 200], [200, 0]));

test('LinesIntersect', () => {
  const l1 = [vec(1, 0), vec(1, 2)];
  assert.equal(linesIntersect(...l1, vec(0, 1), vec(2, 1)), true);
  assert.equal(linesIntersect(...l1, vec(0, 3), vec(2, 3)), false);
  assert.equal(linesIntersect(...l1, vec(0, -3), vec(2, -3)), false);
  assert.equal(linesIntersect(...l1, vec(2, 1), vec(3, 1)), false);
  assert.equal(linesIntersect(...l1, vec(-2, 1), vec(-3, 1)), false);
});

test('LinesIntersectionPoint', () => {
  assert.deepEqual(linesIntersectionPoint(vec(1, 0), vec(0, 1), vec(4, 4), vec(1, 0)), vec(1, 4));
  assert.equal(linesIntersectionPoint(vec(1, 0), vec(1, 1), vec(-4, -4), vec(-4, -4)), null);
});

test('shape: extra edges inserted mid-edge', () => {
  assert.equal(triangle.triggerPoints.length, 6);
  const p = pts([0, 0], [0, 100], [200, 0]);
  assert.deepEqual(Shape.of(p).vertices, p);
});

test('shape: resize', () => {
  assert.ok(triangle.area > triangle.resize(1 - 0.009).area);
  near(triangle.resize(2).area, triangle.area * 4, 1e-6);
  near(triangle.resize(0.5).area, triangle.area * 0.25, 1e-6);
  const t = triangle.translate(vec(4, 1));
  near(t.resize(1.5).area, t.area * 2.25, 1e-6 * t.area);
});

test('shape: contains', () => {
  assert.ok(triangle.resize(1 - 0.009).triggerPoints.every((p) => triangle.contains(p)));
  const moved = triangle.translate(vec(1, 1));
  const grown = moved.resize(1.0001);
  assert.ok(moved.triggerPoints.every((p) => grown.contains(p)));
});

test('shape: translate/rotate/resize keep area and cg', () => {
  const t = triangle.translate(vec(4, 1));
  assert.equal(t.area, triangle.area);
  const g = t.resize(1.01);
  near(g.cg.x, t.cg.x, 1e-5 * t.cg.x);
  near(g.cg.y, t.cg.y, 1e-5 * t.cg.y);
  const r = triangle.rotate(45);
  near(r.cg.x, triangle.cg.x, 1e-5 * triangle.cg.x);
  near(r.cg.y, triangle.cg.y, 1e-5 * triangle.cg.y);
  assert.deepEqual(t.position, vec(4, 1));
  assert.deepEqual(t.translate(vec(-4, -1)).position, triangle.position);
});

const unit = pts([0, 0], [0, 1], [1, 1], [1, 0]);
const leftSq = Shape.of(unit);
const midSq = leftSq.translate(vec(1, 0));
const rightSq = midSq.translate(vec(1, 0));

test('shape: linesAttached', () => {
  assert.equal(linesAttached(vec(0, 0), vec(1, 0), vec(0, 0), vec(1, 0)), true);
  assert.equal(linesAttached(vec(0, 0), vec(1, 0), vec(1, 0), vec(0, 0)), true);
  assert.equal(linesAttached(vec(0, 0), vec(1, 0), vec(1, 0), vec(2, 0)), false);
  assert.equal(linesAttached(vec(1, 1), vec(1, 0), vec(1, 0), vec(1, 1)), true);
  assert.equal(linesAttached(vec(7.414213, 2.9999995), vec(11.414213, 2.9999995), vec(7.4142137, 3.0), vec(11.414213, 2.9999998)), true);
});

test('shape: merge', () => {
  assert.equal(leftSq.canMerge(midSq), true);
  assert.equal(midSq.canMerge(rightSq), true);
  assert.equal(leftSq.canMerge(rightSq), false);
  const a = Shape.of(pts([7.414213, 2.9999995], [7.414213, 6.9999995], [11.414213, 2.9999995]));
  const b = Shape.of(pts([7.414213, 3.5857859], [6.0, 4.9999995], [7.4142137, 6.4142127]));
  const c = Shape.of(pts([7.4142137, 1.0], [7.4142137, 3.0], [11.414213, 2.9999998], [9.414213, 1.0]));
  assert.equal(a.canMerge(b), true);
  assert.equal(b.canMerge(c), false);
  assert.equal(c.canMerge(a), true);
  assert.doesNotThrow(() => mergeAll([a, b, c]));
  const m = leftSq.merge(midSq);
  assert.deepEqual(m.vertices, mergeAll([leftSq, midSq]).vertices);
  assert.deepEqual(m.vertices, pts([0, 0], [0, 1], [2, 1], [2, 0]));
});

test('shape: slice a 4x4 plank corner to corner', () => {
  const plank = Shape.rect(4, 4); // trigger points: 8 (midpoints on 4-long edges)
  assert.equal(plank.triggerPoints.length, 8);
  // 0=(0,0) 1=(0,2) 2=(0,4) 3=(2,4) 4=(4,4) 5=(4,2) 6=(4,0) 7=(2,0)
  assert.equal(plank.canSlice(0, 4), true);
  assert.equal(plank.canSlice(0, 1), false, 'neighbours cannot be sliced');
  assert.equal(plank.canSlice(0, 2), false, 'along an edge is not a slice');
  const [a, b] = plank.slice(0, 4);
  near(a.area + b.area, 16);
  near(a.area, 8);
  assert.equal(a.vertices.length, 3);
  assert.notEqual(a.id, plank.id);
});

test('shape: slice from mid-edge points keeps the cut ends as vertices', () => {
  const plank = Shape.rect(4, 4);
  const [a, b] = plank.slice(1, 5); // (0,2) -> (4,2): two 4x2 halves
  near(a.area, 8);
  near(b.area, 8);
  assert.equal(a.vertices.length, 4);
  assert.ok(a.triggerPoints.length > 4, 'new midpoints');
});

test('polygon: concave clean slice', () => {
  // L-shape: slicing across the notch would cut through air.
  const L = new Polygon(pts([0, 0], [0, 4], [2, 4], [2, 2], [4, 2], [4, 0]));
  assert.equal(L.isCleanSlice(2, 4), false);
  assert.equal(L.isCleanSlice(0, 3), true);
});

test('shape: pad grows clockwise and counter-clockwise outlines alike', () => {
  const cw = Shape.rect(2, 2);
  assert.ok(cw.clockwise);
  near(cw.pad(0.5).area, 9);
  near(cw.pad(-0.5).area, 1);
  const ccw = cw.reverse();
  near(ccw.pad(0.5).area, 9);
});

// ---- LevelTest ----

const square = pts([0, 0], [0, 10], [10, 10], [10, 0]);
const puzzle = [Shape.of(pts([0, 0], [0, 10], [20, 10], [20, 0])).move(vec(40, 0))];
const lvl = (shapes, pz = puzzle) => new Level('test', shapes, pz, DEFAULT_FLOOR_MATERIAL);

test('level: complete when inside and not overlapping', () => {
  assert.equal(lvl([Shape.of(square).move(vec(40, 0)), Shape.of(square).move(vec(50, 0))]).isComplete(), true);
});
test('level: overlapping is not complete', () => {
  assert.equal(lvl([Shape.of(square).move(vec(49, 0)), Shape.of(square).move(vec(50, 0))]).isComplete(), false);
});
test('level: outside is not complete', () => {
  assert.equal(lvl([Shape.of(square).move(vec(40, 0)), Shape.of(square).move(vec(51, 0))]).isComplete(), false);
});
test('level: lines outside the puzzle make it incomplete', () => {
  const shape = Shape.of(pts([0, 0], [0.1, 0.2], [0.1, 0])).move(vec(0.2, 0.1));
  const pz = Shape.of(pts([0, 0], [0, 0.11], [0.3, 0.1], [0.3, 0.5], [0.5, 0.5], [0.5, 0]));
  assert.equal(lvl([shape], [pz]).isComplete(), false);
});

// ---- every shipped level ----

const here = dirname(fileURLToPath(import.meta.url));
const levelsDir = join(here, '..', '..', 'levels');
const index = JSON.parse(readFileSync(join(levelsDir, 'index.json'), 'utf8'));
const allLevels = index.groups.flatMap((g) => g.levels.map((f) => ({ group: g.id, file: f })));

test('levels/index.json lists every level file', () => {
  const onDisk = readdirSync(levelsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(join(levelsDir, d.name)).filter((f) => f.endsWith('.level.json')).map((f) => `${d.name}/${f}`))
    .sort();
  assert.deepEqual(allLevels.map((l) => l.file).sort(), onDisk);
  assert.equal(allLevels.length, 102);
});

for (const { file } of allLevels) {
  test(`level ${file}: loads, pieces' area equals the hole's, round-trips`, () => {
    const json = JSON.parse(readFileSync(join(levelsDir, file), 'utf8'));
    const level = levelFromJSON(file, json);
    const pieces = [...level.shapes.values()].reduce((s, p) => s + p.area, 0);
    near(pieces, level.puzzleMerged.area, 1e-3 * level.puzzleMerged.area);
    assert.equal(level.isComplete(), false, 'not solved from the start');
    assert.deepEqual(levelToJSON(level), json);
  });
}

test('tutorial: solved by moving the source puzzle pieces into place', () => {
  const json = JSON.parse(readFileSync(join(levelsDir, 'tutorials/tutorial.level.json'), 'utf8'));
  const level = levelFromJSON('t', json);
  // The puzzle's own pieces placed where they are form the hole exactly: complete.
  assert.equal(level.isComplete(level.puzzleSource), true);
});

export { near, pts, allLevels, levelsDir };

test('tutorial saw: one cut through the middle dots, the halves fill the hole', async () => {
  const { translation } = await import('./geom.js');
  const json = JSON.parse(readFileSync(join(levelsDir, 'tutorials/saw.level.json'), 'utf8'));
  const level = levelFromJSON('saw', json);
  const [plank] = level.shapes.values();
  const tp = plank.wee.edge;
  const a = tp.findIndex((p) => p.x === 2 && p.y === 0), b = tp.findIndex((p) => p.x === 2 && p.y === 2);
  level.slice(plank.id, a, b);
  level.settle();
  const [l, r] = [...level.shapes.values()].sort((p, q) => p.woe.bounds.x - q.woe.bounds.x);
  near(l.area, 4); near(r.area, 4);
  level.setShapeTransform(l.id, translation(7, 1));
  level.setShapeTransform(r.id, translation(6, 3));
  assert.equal(level.isComplete(), true);
});

test('slice: a cut running along an edge through a corner leaves no antenna', () => {
  // Pentagon (an L with its notch cut diagonally); cut (0,4)->(4,0) passes the corner (2,2).
  const s = Shape.of(pts([0, 0], [0, 4], [2, 2], [4, 2], [4, 0]));
  const i = s.wee.edge.findIndex((p) => p.x === 0 && p.y === 4), j = s.wee.edge.findIndex((p) => p.x === 4 && p.y === 0);
  const halves = s.slice(i, j).sort((a, b) => a.area - b.area);
  near(halves[0].area, 2);
  assert.equal(halves[0].vertices.length, 3, JSON.stringify(halves[0].vertices));
  near(halves[1].area, 8);
});

test('level: pieces overlapping along a shared line leave a gap, not complete (any turn)', () => {
  const r = (x0, x1) => pts([x0, 0], [x0, 1], [x1, 1], [x1, 0]);
  const A = Shape.of(r(0, 2)), B = Shape.of(r(0, 1.5));
  const level = new Level('t', [A, B], [Shape.of(r(10, 12)), Shape.of(r(12, 13.5))], DEFAULT_FLOOR_MATERIAL);
  const A2 = A.translate({ x: 10, y: 0 }), B2 = B.translate({ x: 11, y: 0 });
  assert.equal(level.isComplete([A2, B2]), false);
  assert.equal(level.isComplete([A2, B2.rotate(180)]), false);
  assert.equal(level.isComplete([A2, B.translate({ x: 12, y: 0 })]), true);
});
