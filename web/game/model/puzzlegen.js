// Puzzle generator, from legacy puzzlegen/PuzzleGen.scala + TestLevel.scala.
//
// Start from the plank, slice the biggest sliceable piece at a random clean slice,
// `depth` times; then lay the pieces out again corner to corner (best corner fit that
// does not collide) into a new outline: that outline is the hole. Every random choice
// comes from a seeded RNG, so a seed always gives the same puzzle. Unlike the legacy,
// a layout that does not merge into one clean outline is rejected and retried.

import { Shape, mergeAll } from './shape.js';
import { Polygon } from './polygon.js';
import { Level } from './level.js';
import { sub, neg, vecAngle, norm0360, norm, distance } from './geom.js';
import { congruence } from './hints.js';
import { HOLE_MATERIAL, DEFAULT_FLOOR_MATERIAL, DEFAULT_SHAPE_MATERIAL } from './constants.js';

/** mulberry32: small, fast, seeded. Returns floats in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Corners of a shape in world space: position, outward angle, (incoming, outgoing) vectors. */
export function corners(shape) {
  const poly = new Polygon(shape.vertices, shape.clockwise, shape.area);
  const vs = poly.vectors, out = poly.outwardAngles, n = vs.length;
  return poly.edge.map((pos, i) => ({ pos, angle: out[i], v1: vs[(i - 1 + n) % n], v2: vs[i] }));
}

/** How well corner a fits into corner b (0 = perfect), or null if it cannot. */
export function cornerFit(a, b) {
  const angleFit = a.angle + b.angle - 360;
  if (angleFit < 0) return null;
  return angleFit + Math.abs(norm(a.v1) - norm(b.v2)) + Math.abs(norm(a.v2) - norm(b.v1));
}

/** Moves the candidate so its corner c sits in the placed corner p. */
function moved(candidate, c, p) {
  const angle = norm0360(vecAngle(neg(p.v2)) - vecAngle(c.v1)); // legacy ccwAngleTo
  return candidate.rotate(angle, c.pos).translate(sub(p.pos, c.pos));
}

function findValidSlicing(shape, rand) {
  const n = shape.lengthWithExtraEdges;
  const pairs = [];
  for (let i = 0; i < n; i++) for (const j of shape.sliceableFrom(i)) if (i < j) pairs.push([i, j]);
  if (!pairs.length) return null;
  return pairs[Math.floor(rand() * pairs.length)];
}

function recursiveSlicing(shapes, depth, rand) {
  shapes = shapes.slice();
  for (let d = depth; d > 0; d--) {
    const sorted = shapes.slice().sort((a, b) => b.area - a.area);
    let sliced = false;
    for (const s of sorted) {
      if (s.lengthWithExtraEdges < 4) continue;
      const ij = findValidSlicing(s, rand);
      if (!ij) continue;
      shapes = shapes.filter((x) => x !== s).concat(s.slice(ij[0], ij[1]));
      sliced = true;
      break;
    }
    if (!sliced) break;
  }
  return shapes;
}

function findBestFit(placed, candidate) {
  const cc = corners(candidate);
  const pc = placed.flatMap(corners);
  const fits = [];
  for (const c of cc) for (const p of pc) {
    const f = cornerFit(c, p);
    if (f !== null) fits.push([f, c, p]);
  }
  fits.sort((a, b) => a[0] - b[0]);
  const shrunk = placed.map((s) => s.resize(0.99));
  for (const [, c, p] of fits) {
    const m = moved(candidate, c, p);
    if (!shrunk.some((s) => m.overlaps(s))) return m;
  }
  return null;
}

/** Pieces of `source` cut `depth` times, laid out into a new outline. null if it failed. */
export function puzzleGen(source, depth, rand) {
  return layout(recursiveSlicing([source].flat(), depth, rand), rand);
}

/** Lays pieces out corner to corner into a new outline (the biggest first). null if stuck. */
export function layout(pieces, rand) {
  // Order: biggest first gives the layout something to fit against; then a seeded shuffle.
  const rest = pieces.slice(1);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const placed = [pieces[0]];
  for (const c of rest) {
    const m = findBestFit(placed, c);
    if (!m) return null;
    placed.push(m);
  }
  return placed;
}

const P = (...xy) => xy.map(([x, y]) => ({ x, y }));
/** Plank outlines a generated level can start from (clockwise, y up). */
export const PLANKS = [
  P([0, 0], [0, 4], [4, 4], [4, 0]), // square
  P([0, 0], [0, 3], [5, 3], [5, 0]), // board
  P([0, 0], [0, 2], [6, 2], [6, 0]), // long board
  P([0, 0], [0, 4], [2, 4], [2, 2], [4, 2], [4, 0]), // L
  P([0, 0], [1, 3], [4, 3], [5, 0]), // trapezoid
  P([0, 0], [0, 4], [4, 4], [4, 2], [2, 0]), // clipped square
];

/** Smaller plank outlines, for levels with two planks. */
export const SMALL_PLANKS = [
  P([0, 0], [0, 2], [4, 2], [4, 0]),
  P([0, 0], [0, 3], [3, 3], [3, 0]),
  P([0, 0], [0, 2], [2, 4], [4, 4], [4, 0]),
  P([0, 0], [2, 3], [4, 0]),
];

/**
 * A playable generated level: one or more planks and the hole built from their pieces.
 * plank: index into PLANKS, 'any' to let the seed pick one, or an array of entries (each an
 * index, 'any' or an outline) for several planks (default: the square).
 */
export function generateLevel(seed, depth = 3, { tries = 60, plank: which = 0, maxSize = 9 } = {}) {
  const rand = rng(seed);
  // An entry is an index into PLANKS, 'any', or an outline (array of points).
  const pick = (w) => (Array.isArray(w) ? w : PLANKS[w === 'any' ? Math.floor(rand() * PLANKS.length) : w]);
  const outlines = (Array.isArray(which) ? which : [which]).map(pick);
  // Planks stacked top to bottom on the left.
  let y = 1;
  const planks = outlines.map((o) => {
    const p = Shape.of(o, { material: DEFAULT_SHAPE_MATERIAL }).move({ x: 1, y });
    y += p.bounds.height + 0.6;
    return p;
  }).reverse();
  const area = planks.reduce((a, p) => a + p.area, 0);
  const pb = new Polygon(planks.flatMap((p) => p.vertices)).bounds;
  for (let t = 0; t < tries; t++) {
    const pieces = puzzleGen(planks.map((p) => p.with({ material: HOLE_MATERIAL })), depth, rand);
    if (!pieces || !validLayout(pieces, area, maxSize)) continue;
    // Place the hole right of the planks, vertically centred (legacy TestLevel.common).
    const b = new Polygon(pieces.flatMap((p) => p.vertices)).bounds;
    const off = { x: pb.x + pb.width - b.x + 1, y: pb.y + pb.height / 2 - (b.y + b.height / 2) };
    const puzzle = pieces.map((p) => p.translate(off));
    try {
      const L = new Level(`random-${seed}-${depth}`, planks, puzzle, DEFAULT_FLOOR_MATERIAL);
      if (planks.some((p) => congruence(L.puzzleMerged, p))) continue; // a plank as it was: no puzzle
      if (L.isComplete(puzzle)) return L; // its own pieces fill the hole: solvable
    } catch { /* not mergeable after all: retry */ }
  }
  return null;
}

/** The layout merges into one outline of the plank's area, without holes or overlaps. */
export function validLayout(pieces, area, maxSize = 9) {
  let merged;
  try { merged = mergeAll(pieces); } catch { return false; }
  if (Math.abs(merged.area - area) > 1e-3 * area) return false;
  // Not a self-touching outline (merging can pinch two pieces at one point).
  const v = merged.vertices;
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) if (distance(v[i], v[j]) < 1e-3) return false;
  // Too wide to play comfortably on a phone.
  const b = merged.bounds;
  return Math.max(b.width, b.height) <= maxSize;
}
