// Shape, translated from legacy model/Shape.scala. Immutable: every operation returns a
// new Shape (keeping the id unless it makes new pieces).
//
// A shape carries two polygons in its own (untransformed) space:
//  - wee ("withExtraEdges"): the trigger points: the vertices plus a midpoint on every
//    edge longer than MIN_LINE_DISTANCE. Slices start and end on these.
//  - woe ("withoutExtraEdges"): the real outline, used for drawing and collision.

import { C, DEFAULT_SHAPE_MATERIAL } from './constants.js';
import {
  add, sub, scale, eq, distance, neg, norm, apply, inverse, mul, translation, rotationAround,
  scaling, scaleX, scaleY, lerpMatrix, linesIntersect, segmentsCross, linesIntersectionPoint, pointWithinLine,
  pointsOnLine, shortestDistanceToLine, IDENTITY, lerpPt,
} from './geom.js';
import { Polygon, clockwiseWeight } from './polygon.js';

let idCounter = 0;
export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `shape-${++idCounter}-${Math.random().toString(16).slice(2)}`;
}

/** Inserts a midpoint on every edge longer than MIN_LINE_DISTANCE. */
export function addExtraEdges(edges) {
  const out = [];
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i], b = edges[(i + 1) % edges.length];
    out.push(a);
    if (distance(a, b) > C.MIN_LINE_DISTANCE) out.push(scale(add(a, b), 0.5));
  }
  return out;
}

export class Shape {
  constructor(wee, woe, transform, material, id) {
    this.wee = wee;
    this.woe = woe;
    this.transform = transform;
    this.material = material;
    this.id = id;
  }

  /** A new shape (new id) from outline points; trigger points are derived. */
  static of(points, { material = DEFAULT_SHAPE_MATERIAL, transform = IDENTITY, id = newId() } = {}) {
    return new Shape(new Polygon(addExtraEdges(points)), new Polygon(points), transform, material, id);
  }

  static rect(w, h, opts) {
    return Shape.of([{ x: 0, y: 0 }, { x: 0, y: h }, { x: w, y: h }, { x: w, y: 0 }], opts);
  }

  with(changes) {
    return new Shape(
      changes.wee ?? this.wee, changes.woe ?? this.woe, changes.transform ?? this.transform,
      changes.material ?? this.material, changes.id ?? this.id,
    );
  }

  get transformInverse() { return (this._inv ??= inverse(this.transform)); }
  get position() { return { x: this.transform[12], y: this.transform[13] }; }
  get cg() { return (this._cg ??= apply(this.transform, this.woe.cg)); }
  get triggerPoints() { return (this._tps ??= this.wee.edge.map((p) => apply(this.transform, p))); }
  get vertices() { return (this._verts ??= this.woe.edge.map((p) => apply(this.transform, p))); }
  get area() { return this.woe.area * scaleX(this.transform) * scaleY(this.transform); }
  get clockwise() { return this.woe.clockwise; }
  get lengthWithExtraEdges() { return this.wee.length; }
  get lengthWithoutExtraEdges() { return this.woe.length; }

  get bounds() {
    if (!this._bounds) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of this.vertices) {
        minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
      }
      this._bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
    return this._bounds;
  }

  sliceableFrom(i) { return this.wee.sliceableIndices.get(i) ?? new Set(); }
  canSliceFrom(i) { return this.sliceableFrom(i).size > 0; }
  canSlice(i1, i2) { return this.wee.isCleanSlice(i1, i2); }

  reverse() { return this.with({ wee: this.wee.reverse(), woe: this.woe.reverse() }); }

  /** Applies t after the current transform (world space). */
  transformBy(t) { return this.with({ transform: mul(t, this.transform) }); }
  translate(d) { return this.transformBy(translation(d.x, d.y)); }
  move(to) { return this.translate(sub(to, this.position)); }
  rotate(degrees, joint = this.cg) { return this.transformBy(rotationAround(degrees, joint)); }
  resize(k) {
    const c = this.cg;
    return this.transformBy(mul(mul(translation(c.x, c.y), scaling(k, k)), translation(-c.x, -c.y)));
  }
  interpolate(t, target) { return this.with({ transform: lerpMatrix(this.transform, target, t) }); }

  distToLine(pt) {
    const p = apply(this.transformInverse, pt);
    return Math.min(...this.woe.sides.map(([a, b]) => shortestDistanceToLine(p, a, b)));
  }

  /** Outline moved outwards by offset (inwards when negative), in shape space. */
  pad(offset) {
    const poly = this.woe;
    const n = poly.length;
    const vs = poly.vectors;
    // The legacy offsets along the left normal, which is outward for clockwise outlines
    // only; a counter-clockwise outline gets the sign flipped so pad always grows.
    const k = poly.clockwise ? offset : -offset;
    const padPoint = (p, v) => {
      const o = { x: -v.y, y: v.x };
      return add(p, scale(o, k / norm(o)));
    };
    const verts = poly.edge.map((p, i) => {
      const v1 = vs[(i - 1 + n) % n], v2 = vs[i];
      const p1 = padPoint(p, v1), p2 = padPoint(p, v2);
      return linesIntersectionPoint(p1, v1, p2, v2) ?? p1; // collinear: just push out
    });
    return this.with({ wee: new Polygon(addExtraEdges(verts)), woe: new Polygon(verts) });
  }

  /** World point inside (vertices count as inside). */
  contains(pt) { return this.woe.contains(apply(this.transformInverse, pt)); }

  /** other lies entirely inside this. */
  containsShape(other) { return this.contains(other.vertices[0]) && !this.crosses(other); }

  crosses(other) {
    const a = this.vertices, b = other.vertices;
    for (let i = 0; i < a.length; i++) {
      const a1 = a[i], a2 = a[(i + 1) % a.length];
      for (let j = 0; j < b.length; j++) {
        if (linesIntersect(a1, a2, b[j], b[(j + 1) % b.length])) return true;
      }
    }
    return false;
  }

  overlaps(other) {
    return this.contains(other.vertices[0]) || other.contains(this.vertices[0]) || this.crosses(other);
  }

  /** Overlap that ignores edges lying on a shared line (floating-point safe): for the
   * completion test, where neighbours shrunk apart can sit end to end on the hole's edge. */
  overlapsStrictly(other, eps = 1e-6) {
    if (this.contains(other.vertices[0]) || other.contains(this.vertices[0])) return true;
    const a = this.vertices, b = other.vertices;
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length], eps)) return true;
      }
    }
    return false;
  }

  /** Cuts along trigger points i1 -> i2 into two new shapes (new ids, same transform). */
  slice(i1, i2) {
    const [p1, p2] = this.wee.slice(i1, i2);
    const from = this.wee.edge[i1], to = this.wee.edge[i2];
    const keep = (pt) => this.woe.isEdgePoint(pt) || eq(pt, from) || eq(pt, to);
    const mk = (p) => Shape.of(unspike(p.edge.filter(keep)), { material: this.material, transform: this.transform });
    return [mk(p1), mk(p2)];
  }

  canMerge(that) { return findMergableSides(this, that) !== null; }

  merge(that) {
    const sides = findMergableSides(this, that);
    if (!sides) throw new Error('Cannot merge shapes');
    return doMerge(this, that, sides[0], sides[1]);
  }

  /** Same shape with its outline moved so its bounds start at the origin. */
  trimmed() {
    const ll = { x: this.woe.bounds.x, y: this.woe.bounds.y };
    return this.with({
      wee: this.wee.offset(neg(ll)),
      woe: this.woe.offset(neg(ll)),
      transform: mul(this.transform, translation(ll.x, ll.y)),
    });
  }
}

/** Two segments lie on one line and overlap (more than touching at an end). */
export function linesAttached(a1, a2, b1, b2) {
  const e = 1e-3;
  const a1i = lerpPt(a1, a2, e), a2i = lerpPt(a1, a2, 1 - e);
  const b1i = lerpPt(b1, b2, e), b2i = lerpPt(b1, b2, 1 - e);
  const touch =
    pointWithinLine(a1, a2, b1i) || pointWithinLine(a1, a2, b2i) ||
    pointWithinLine(b1, b2, a1i) || pointWithinLine(b1, b2, a2i);
  return touch && pointsOnLine(a1, a2, [b1, b2]);
}

function findMergableSides(a, b) {
  const av = a.vertices, bv = b.vertices;
  for (let i = 0; i < av.length; i++) {
    for (let j = 0; j < bv.length; j++) {
      if (linesAttached(av[i], av[(i + 1) % av.length], bv[j], bv[(j + 1) % bv.length])) return [i, j];
    }
  }
  return null;
}

function doMerge(a, b, iA1, iB1) {
  if (!a.clockwise) return doMerge(a.reverse(), b, a.vertices.length - iA1 - 1, iB1);
  if (!b.clockwise) return doMerge(a, b.reverse(), iA1, b.vertices.length - iB1 - 1);
  const na = a.vertices.length, nb = b.vertices.length;
  const iA2 = (iA1 + 1) % na, iB2 = (iB1 + 1) % nb;
  const pts = [];
  for (let i = 0; i < na; i++) pts.push(a.vertices[(i + iA2) % na]);
  for (let i = 0; i < nb; i++) pts.push(b.vertices[(i + iB2) % nb]);
  const redundant = (i) => {
    const ref = Math.abs(clockwiseWeight(pts));
    const without = Math.abs(clockwiseWeight(pts.filter((_, k) => k !== i)));
    return Math.abs(ref - without) < ref * 1e-4;
  };
  for (;;) {
    if (pts.length <= 3) break;
    const i = pts.findIndex((_, k) => redundant(k));
    if (i < 0) break;
    pts.splice(i, 1);
  }
  const inv = a.transformInverse;
  return Shape.of(pts.map((p) => apply(inv, p)), { material: a.material, transform: a.transform });
}

/** Merges a list of shapes that tile one outline (the puzzle hole). */
export function mergeAll(shapes) {
  if (!shapes.length) throw new Error('nothing to merge');
  const out = shapes.slice();
  while (out.length > 1) {
    const left = out[0];
    const iRight = out.findIndex((o, k) => k > 0 && o.canMerge(left));
    if (iRight < 0) throw new Error("Shapes aren't mergable");
    const merged = left.merge(out[iRight]);
    out.splice(iRight, 1);
    out.splice(0, 1);
    out.push(merged);
  }
  return out[0];
}

/** Drops vertices where the outline folds straight back on itself (a zero-area antenna),
 * and repeated points. A cut that runs along an edge for a while (through a corner) leaves
 * those on one half. */
export function unspike(points, eps = 1e-9) {
  let pts = points.slice();
  for (let changed = true; changed && pts.length > 3;) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const n = pts.length, a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
      const u = { x: a.x - b.x, y: a.y - b.y }, w = { x: c.x - b.x, y: c.y - b.y };
      const lu = Math.hypot(u.x, u.y), lw = Math.hypot(w.x, w.y);
      const dup = lu < eps || lw < eps;
      const fold = !dup && Math.abs(u.x * w.y - u.y * w.x) < 1e-7 * lu * lw && u.x * w.x + u.y * w.y > 0;
      if (dup || fold) { pts.splice(i, 1); changed = true; i--; }
    }
  }
  return pts;
}
