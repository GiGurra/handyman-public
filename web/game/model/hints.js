// Hints: the next move towards the level's own solution. A level's puzzle pieces are the
// solution partition of the hole, so a piece the player holds either matches an open
// puzzle piece (place it there) or one cut away from the piece matches one (saw it).

import { mul, translation, rotation, normPm180 } from './geom.js';

const EPS = 1e-3;

/** Outline in world space, collinear points dropped, clockwise (y-up). */
function outline(shape) {
  let pts = shape.vertices;
  const n0 = pts.length;
  pts = pts.filter((p, i) => {
    const a = pts[(i + n0 - 1) % n0], b = pts[(i + 1) % n0];
    const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
    return Math.abs(cross) > EPS * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  });
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    s += (q.x - p.x) * (q.y + p.y);
  }
  return s > 0 ? pts : pts.slice().reverse();
}

/**
 * The rigid motion (rotation + translation, no mirroring) that lays shape a exactly
 * onto shape b, or null. Of several (symmetric shapes) the one turning the least.
 * Returns { T, degrees } with T a 4x4 matrix to apply on top of a's transform.
 */
export function congruence(a, b, eps = EPS * 10) {
  const A = outline(a), B = outline(b);
  const n = A.length;
  if (n !== B.length || n < 3) return null;
  let best = null;
  const a0 = A[0], a1 = A[1];
  const angA = Math.atan2(a1.y - a0.y, a1.x - a0.x);
  for (let k = 0; k < n; k++) {
    const b0 = B[k], b1 = B[(k + 1) % n];
    if (Math.abs(Math.hypot(b1.x - b0.x, b1.y - b0.y) - Math.hypot(a1.x - a0.x, a1.y - a0.y)) > eps) continue;
    const deg = normPm180((Math.atan2(b1.y - b0.y, b1.x - b0.x) - angA) * 180 / Math.PI);
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    const rot = (p) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y });
    const ra0 = rot(a0);
    const t = { x: b0.x - ra0.x, y: b0.y - ra0.y };
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      const p = rot(A[i]), q = B[(k + i) % n];
      ok = Math.hypot(p.x + t.x - q.x, p.y + t.y - q.y) < eps;
    }
    if (ok && (!best || Math.abs(deg) < Math.abs(best.degrees))) {
      best = { T: mul(translation(t.x, t.y), rotation(deg)), degrees: deg, shift: Math.hypot(t.x, t.y) };
    }
  }
  return best;
}

/** True when the piece lies exactly on the puzzle piece. */
export function inPlace(piece, slot) {
  const m = congruence(piece, slot);
  return !!m && Math.abs(m.degrees) < 0.5 && slotDistance(piece, slot) < 0.02;
}
const slotDistance = (a, b) => Math.hypot(a.cg.x - b.cg.x, a.cg.y - b.cg.y);

/**
 * The next step towards the solution:
 *   { type: 'place', id, target: Shape, degrees }  move (and turn) piece id onto target
 *   { type: 'cut', id, from, to }                  saw piece id between trigger points
 *   { type: 'undo' }                               no piece fits the solution any more
 *   null                                           solved
 */
export function nextHint(level) {
  budget = BUDGET;
  try {
    return fullHint(level);
  } catch (e) {
    if (e !== OUT_OF_BUDGET) throw e;
    return quickHint(level);
  }
}

/** Without the solvability check: a piece that fits an open slot as it is, else a cut
 * with a half that does. { type: 'none' } when neither (the player is on their own). */
function quickHint(level) {
  const pieces = [...level.shapes.values()];
  const slots = level.puzzleSource;
  const open = slots.filter((slot) => !pieces.some((p) => inPlace(p, slot)));
  const loose = pieces.filter((p) => !slots.some((slot) => inPlace(p, slot)));
  let best = null;
  for (const p of loose) {
    for (const slot of open) {
      const m = congruence(p, slot);
      if (m && (!best || Math.abs(m.degrees) < Math.abs(best.degrees))) best = { type: 'place', id: p.id, target: p.transformBy(m.T), degrees: m.degrees };
    }
  }
  if (best) return best;
  for (const p of loose.slice().sort((x, y) => y.area - x.area)) {
    const n = p.triggerPoints.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (!p.canSlice(i, j)) continue;
        let halves;
        try { halves = p.slice(i, j); } catch { continue; }
        if (halves.some((h) => open.some((slot) => congruence(h, slot)))) return { type: 'cut', id: p.id, from: i, to: j };
      }
    }
  }
  return { type: 'none' };
}

function fullHint(level) {
  if (level.completed) return null;
  const pieces = [...level.shapes.values()];
  const slots = level.puzzleSource.slice();
  const open = slots.filter((slot) => !pieces.some((p) => inPlace(p, slot)));
  const loose = pieces.filter((p) => !slots.some((slot) => inPlace(p, slot)));
  if (!loose.length) return null;
  // Every hint must keep the whole level solvable: after it, all loose pieces together
  // can still be sawn (with the cuts left: one per missing piece) into the open slots.
  const tol = AREA_EPS * Math.max(1, level.puzzleMerged.area);
  const cutsLeft = Math.max(0, open.length - loose.length);
  // Place: a loose piece congruent to an open slot. Prefer the least turning.
  const places = [];
  for (const p of loose) {
    for (const slot of open) {
      const m = congruence(p, slot);
      if (m) places.push({ p, slot, m });
    }
  }
  places.sort((x, y) => Math.abs(x.m.degrees) - Math.abs(y.m.degrees));
  for (const { p, slot, m } of places) {
    if (tiles(loose.filter((q) => q !== p), open.filter((q) => q !== slot), cutsLeft, tol)) {
      return { type: 'place', id: p.id, target: p.transformBy(m.T), degrees: m.degrees };
    }
  }
  // Cut: a clean slice after which all the loose pieces can still fill the open slots.
  if (cutsLeft > 0) {
    for (const p of loose.slice().sort((x, y) => y.area - x.area)) {
      const others = loose.filter((q) => q !== p);
      const n = p.triggerPoints.length;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (!p.canSlice(i, j)) continue;
          let halves;
          try { halves = p.slice(i, j); } catch { continue; }
          if (tiles([...halves, ...others], open, cutsLeft - 1, tol)) return { type: 'cut', id: p.id, from: i, to: j };
        }
      }
    }
  }
  return { type: 'undo' };
}

const AREA_EPS = 1e-3;

// The full search is exponential in the cuts left; big home-made floors could take
// seconds. It gets a step budget, and past it a quicker, greedier hint is given.
const BUDGET = 25000;
let budget = BUDGET;
const OUT_OF_BUDGET = new Error('hint search budget');

/** Can the pieces be tiled by disjoint subsets of slots, with at most depth more cuts? */
function tiles(pieces, slots, depth, tol) {
  if (--budget < 0) throw OUT_OF_BUDGET;
  if (!pieces.length) return true;
  const [p, ...rest] = pieces;
  // Subsets of slots whose area matches p.
  const k = slots.length;
  for (let mask = 1; mask < (1 << k); mask++) {
    let area = 0;
    for (let b = 0; b < k; b++) if (mask & (1 << b)) area += slots[b].area;
    if (Math.abs(area - p.area) > tol) continue;
    const used = slots.filter((_, b) => mask & (1 << b));
    const left = slots.filter((_, b) => !(mask & (1 << b)));
    if (used.length === 1) {
      if (congruence(p, used[0]) && tiles(rest, left, depth, tol)) return true;
    } else if (depth > 0) {
      const n = p.triggerPoints.length;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (!p.canSlice(i, j)) continue;
          let halves;
          try { halves = p.slice(i, j); } catch { continue; }
          if (tiles(halves, used, depth - 1, tol) && tiles(rest, left, depth, tol)) return true;
        }
      }
    }
  }
  return false;
}
