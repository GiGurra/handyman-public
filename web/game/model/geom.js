// Geometry primitives, translated from the legacy glasciia gmath + game mathutil.
// Points are plain {x, y}; angles are in degrees; the world is y-up.
//
// Transforms are 16-element column-major 4x4 matrices (libGDX Matrix4 layout), the
// format the level JSON stores. Only the 2D affine part is ever non-identity:
//   x' = m[0]*x + m[4]*y + m[12]
//   y' = m[1]*x + m[5]*y + m[13]

export const vec = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a, k) => ({ x: a.x * k, y: a.y * k });
export const neg = (a) => ({ x: -a.x, y: -a.y });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const norm = (a) => Math.hypot(a.x, a.y);
export const eq = (a, b) => a.x === b.x && a.y === b.y;
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export const toDeg = (r) => (r * 180) / Math.PI;
export const toRad = (d) => (d * Math.PI) / 180;
export const vecAngle = (v) => toDeg(Math.atan2(v.y, v.x));

/** Angle in (-180, 180]. */
export function normPm180(a) {
  a = ((a % 360) + 360) % 360;
  return a > 180 ? a - 360 : a;
}
/** Angle in [0, 360). */
export const norm0360 = (a) => ((a % 360) + 360) % 360;

/** Angle (degrees) of the line from -> to. */
export const lineAngle = (from, to) => toDeg(Math.atan2(to.y - from.y, to.x - from.x));

/** r lies on the segment p1-p2 (within a relative epsilon). */
export function pointWithinLine(p1, p2, r) {
  const total = distance(p1, p2);
  return Math.abs(distance(r, p1) + distance(r, p2) - total) < 1e-5 * total;
}

/** Distance from point to the infinite line through a, b. */
export function shortestDistanceToLine(p, a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / len;
}

/** Every point lies on the line through ref1, ref2 (angle tolerance in degrees). */
export function pointsOnLine(ref1, ref2, points, maxAngle = 0.01) {
  const refAngle = lineAngle(ref1, ref2);
  const ok = (ref, pt) => {
    let d = normPm180(lineAngle(ref, pt) - refAngle);
    if (d > 90) d -= 180;
    else if (d < -90) d += 180;
    return Math.abs(d) < maxAngle;
  };
  return points.every((pt) => ok(ref1, pt) || ok(ref2, pt));
}

/** Intersections of the infinite line a-b with a circle. */
export function lineCircleIntersect(a, b, center, radius) {
  const baX = b.x - a.x, baY = b.y - a.y;
  const caX = center.x - a.x, caY = center.y - a.y;
  const A = baX * baX + baY * baY;
  const bBy2 = baX * caX + baY * caY;
  const c = caX * caX + caY * caY - radius * radius;
  const pBy2 = bBy2 / A, q = c / A;
  const disc = pBy2 * pBy2 - q;
  if (disc < 0) return [];
  const s = Math.sqrt(disc);
  const p1 = { x: a.x - baX * (-pBy2 + s), y: a.y - baY * (-pBy2 + s) };
  if (disc === 0) return [p1];
  return [p1, { x: a.x - baX * (-pBy2 - s), y: a.y - baY * (-pBy2 - s) }];
}

function relativeCCW(x1, y1, x2, y2, px, py) {
  x2 -= x1; y2 -= y1; px -= x1; py -= y1;
  let ccw = px * y2 - py * x2;
  if (ccw === 0) {
    ccw = px * x2 + py * y2;
    if (ccw > 0) {
      px -= x2; py -= y2;
      ccw = px * x2 + py * y2;
      if (ccw < 0) ccw = 0;
    }
  }
  return ccw < 0 ? -1 : ccw > 0 ? 1 : 0;
}

/** Segments a1-a2 and b1-b2 intersect (touching counts), from java.awt Line2D. */
export function linesIntersect(a1, a2, b1, b2) {
  return (
    relativeCCW(a1.x, a1.y, a2.x, a2.y, b1.x, b1.y) * relativeCCW(a1.x, a1.y, a2.x, a2.y, b2.x, b2.y) <= 0 &&
    relativeCCW(b1.x, b1.y, b2.x, b2.y, a1.x, a1.y) * relativeCCW(b1.x, b1.y, b2.x, b2.y, a2.x, a2.y) <= 0
  );
}

/** Segments a1-a2 and b1-b2 properly cross: each straddles the other's line by more
 * than eps. Touching, end-to-end and (near-)collinear segments do not count. */
export function segmentsCross(a1, a2, b1, b2, eps = 1e-6) {
  const side = (p, q, r) => {
    const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
    return ((r.x - p.x) * dy - (r.y - p.y) * dx) / L; // signed distance of r from line p-q
  };
  const d1 = side(a1, a2, b1), d2 = side(a1, a2, b2), d3 = side(b1, b2, a1), d4 = side(b1, b2, a2);
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

/** Intersection of two infinite lines (point + direction each); null when parallel. */
export function linesIntersectionPoint(p1, d1, p2, d2) {
  const diff = Math.abs(dot(d1, d2)) - norm(d1) * norm(d2);
  if (Math.abs(diff) < 1e-9 * Math.max(1, norm(d1) * norm(d2))) return null;
  const c = sub(p1, p2);
  const t1 = (c.x * d2.y - c.y * d2.x) / (d1.y * d2.x - d1.x * d2.y);
  return add(p1, scale(d1, t1));
}

// ---- Transforms (column-major 4x4) ----

export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** a * b */
export function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

export function translation(x, y) {
  const m = IDENTITY.slice();
  m[12] = x; m[13] = y;
  return m;
}

export function rotation(deg) {
  const r = toRad(deg), c = Math.cos(r), s = Math.sin(r);
  const m = IDENTITY.slice();
  m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
  return m;
}

export function scaling(sx, sy) {
  const m = IDENTITY.slice();
  m[0] = sx; m[5] = sy;
  return m;
}

/** Rotation by deg around the point j: T(j) R T(-j). */
export const rotationAround = (deg, j) => mul(mul(translation(j.x, j.y), rotation(deg)), translation(-j.x, -j.y));

export const apply = (m, p) => ({ x: p.x * m[0] + p.y * m[4] + m[12], y: p.x * m[1] + p.y * m[5] + m[13] });

/** Inverse of the 2D affine part (the rest stays identity). */
export function inverse(m) {
  const a = m[0], b = m[1], c = m[4], d = m[5], tx = m[12], ty = m[13];
  const det = a * d - b * c;
  const o = IDENTITY.slice();
  o[0] = d / det; o[1] = -b / det; o[4] = -c / det; o[5] = a / det;
  o[12] = -(o[0] * tx + o[4] * ty);
  o[13] = -(o[1] * tx + o[5] * ty);
  return o;
}

export const scaleX = (m) => Math.hypot(m[0], m[4]);
export const scaleY = (m) => Math.hypot(m[1], m[5]);
/** Rotation of the transform in degrees. */
export const rotationOf = (m) => toDeg(Math.atan2(m[1], m[0]));

export function lerpMatrix(a, b, t) {
  const o = new Array(16);
  for (let i = 0; i < 16; i++) o[i] = a[i] * (1 - t) + b[i] * t;
  return o;
}

export const avgMatrix = (a, b) => lerpMatrix(a, b, 0.5);

// libGDX Interpolation.swingOut (scale 2): overshoots a little, then settles.
export function swingOut(a, s = 2) {
  a -= 1;
  return a * a * ((s + 1) * a + s) + 1;
}
