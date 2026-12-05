// Polygon, translated from glasciia gmath/Polygon.scala. Immutable.
// "clockwise" is as the legacy computed it in a y-up world: sum((x2-x1)*(y2+y1)) > 0.

import { add, sub, scale, eq, linesIntersect, vecAngle, norm0360 } from './geom.js';

export function clockwiseWeight(edge) {
  let sum = 0;
  const n = edge.length;
  for (let i = 0; i < n; i++) {
    const a = edge[i], b = edge[(i + 1) % n];
    sum += (b.x - a.x) * (b.y + a.y);
  }
  return sum;
}

export class Polygon {
  /** edge: [{x,y}], at least 3 points. clockwise/area are computed unless given. */
  constructor(edge, clockwise, area) {
    if (edge.length < 3) throw new Error('Polygon of less than 3 points');
    this.edge = edge;
    if (clockwise === undefined || area === undefined) {
      const w = clockwiseWeight(edge);
      clockwise = w > 0;
      area = Math.abs(w) / 2;
    }
    this.clockwise = clockwise;
    this.area = area;
    this._sliceable = null;
    this._cg = null;
  }

  get length() { return this.edge.length; }

  /** [[a, b], ...] each side, closing side last. */
  get sides() {
    if (!this._sides) {
      const e = this.edge;
      this._sides = e.map((p, i) => [p, e[(i + 1) % e.length]]);
    }
    return this._sides;
  }

  /** side vectors: next - point. */
  get vectors() {
    if (!this._vectors) this._vectors = this.sides.map(([a, b]) => sub(b, a));
    return this._vectors;
  }

  get bounds() {
    if (!this._bounds) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of this.edge) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      this._bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
    return this._bounds;
  }

  /** Outward angle at each vertex (degrees, 0..360). */
  get outwardAngles() {
    const v = this.vectors;
    return v.map((v2, i) => {
      const v1 = v[(i - 1 + v.length) % v.length];
      const m1 = { x: -v1.x, y: -v1.y };
      return this.clockwise ? norm0360(vecAngle(m1) - vecAngle(v2)) : norm0360(vecAngle(v2) - vecAngle(m1));
    });
  }

  /** Centre of gravity. */
  get cg() {
    if (!this._cg) {
      let sum = 0, vx = 0, vy = 0;
      const e = this.edge, n = e.length;
      for (let i = 0; i < n; i++) {
        const a = e[i], b = e[(i + 1) % n];
        const cross = 2 * a.x * b.y - 2 * a.y * b.x;
        sum += cross;
        vx += (a.x + b.x) * cross;
        vy += (a.y + b.y) * cross;
      }
      this._cg = { x: vx / (3 * sum), y: vy / (3 * sum) };
    }
    return this._cg;
  }

  offset(delta) {
    return new Polygon(this.edge.map((p) => add(p, delta)), this.clockwise, this.area);
  }

  reverse() {
    return new Polygon(this.edge.slice().reverse(), !this.clockwise, this.area);
  }

  resizeRelative(k, center = this.cg) {
    return new Polygon(this.edge.map((p) => add(scale(sub(p, center), k), center)));
  }

  isEdgePoint(p) {
    return this.edge.some((e) => eq(e, p));
  }

  /** Point in polygon; exact vertices count as inside when includeEdgePoints. */
  contains(p, includeEdgePoints = true) {
    if (this.isEdgePoint(p)) return includeEdgePoints;
    return this.doContains(p);
  }

  doContains(p) {
    const e = this.edge;
    let inside = false;
    for (let i = 0, j = e.length - 1; i < e.length; j = i++) {
      const a = e[i], b = e[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  /** Map from trigger index -> Set of indices a clean slice can reach. Cached. */
  get sliceableIndices() {
    if (!this._sliceable) {
      const n = this.length;
      const m = new Map();
      for (let i = 0; i < n; i++) {
        const s = new Set();
        for (let j = 0; j < n; j++) if (this.isCleanSlice0(i, j)) s.add(j);
        m.set(i, s);
      }
      this._sliceable = m;
    }
    return this._sliceable;
  }

  /** The slice i1 -> i2 stays inside the polygon (never cuts through air). */
  isCleanSlice(i1, i2) {
    const s = this.sliceableIndices.get(i1);
    return !!s && s.has(i2);
  }

  isCleanSlice0(i1, i2) {
    const n = this.length;
    if (!(i1 >= 0 && i2 >= 0 && i1 < n && i2 < n && i1 !== i2)) return false;
    return i1 > i2 ? this.doIsCleanSlice(i2, i1) : this.doIsCleanSlice(i1, i2);
  }

  doIsCleanSlice(i1, i2) {
    const e = this.edge, n = e.length;
    const fwd = i2 - i1, bwd = fwd - n;
    if (!(fwd >= 2 && bwd <= -2)) return false;
    const seg1 = e.slice(i1, i2 + 1);
    const seg2 = e.concat(e).slice(i2, i2 - bwd + 1);
    const eps = this.area * 1e-5;
    if (!(new Polygon(seg1).area > eps && new Polygon(seg2).area > eps)) return false;
    const o0 = e[i1], e0 = e[i2];
    const v = sub(e0, o0);
    const origin = add(o0, scale(v, 1e-6));
    const end = sub(e0, scale(v, 1e-6));
    if (!this.doContains(origin) || !this.doContains(end)) return false;
    // Through another dot: that is two cuts (a swipe stops at the first dot), and through
    // an inner corner it would leave a bow-tie piece joined at a point.
    const L2 = v.x * v.x + v.y * v.y;
    for (let k = 0; k < n; k++) {
      if (k === i1 || k === i2) continue;
      const w = sub(e[k], o0), t = (w.x * v.x + w.y * v.y) / L2;
      if (t > 1e-6 && t < 1 - 1e-6 && Math.abs(w.x * v.y - w.y * v.x) < 1e-6 * L2) return false;
    }
    return this.sides.every(([a, b]) => !linesIntersect(a, b, origin, end));
  }

  /** Split along i1 -> i2 into [forward piece, backward piece] (swapped when i1 > i2). */
  slice(i1, i2) {
    const n = this.length;
    if (i1 < 0 || i2 < 0 || i1 >= n || i2 >= n || i1 === i2) throw new Error(`bad slice ${i1}->${i2}`);
    if (i1 > i2) {
      const [a, b] = this.doSlice(i2, i1);
      return [b, a];
    }
    return this.doSlice(i1, i2);
  }

  doSlice(i1, i2) {
    const e = this.edge, n = e.length;
    const fwd = i2 - i1, bwd = fwd - n;
    if (fwd < 2 || bwd > -2) throw new Error('slice needs >= 2 points between ends on both sides');
    const fwdPts = [];
    for (let i = 0; i <= i1; i++) fwdPts.push(e[i]);
    for (let i = i2; i < n; i++) fwdPts.push(e[i]);
    const bwdPts = e.slice(i1, i2 + 1);
    return [new Polygon(fwdPts), new Polygon(bwdPts)];
  }
}
