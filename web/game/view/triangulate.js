// Ear-clipping triangulation for simple polygons (convex or concave, either winding).
// Returns a flat index list into pts.

const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function inTri(p, a, b, c) {
  const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

export function triangulate(pts) {
  const n = pts.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse(); // work counter-clockwise
  const out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i - 1 + idx.length) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      const cr = cross(a, b, c);
      if (cr <= 1e-12) continue; // reflex or degenerate
      let ear = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inTri(pts[j], a, b, c)) { ear = false; break; }
      }
      if (!ear) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // Degenerate leftovers (collinear points): drop the flattest vertex.
      let best = 0, bestCr = Infinity;
      for (let i = 0; i < idx.length; i++) {
        const cr = Math.abs(cross(pts[idx[(i - 1 + idx.length) % idx.length]], pts[idx[i]], pts[idx[(i + 1) % idx.length]]));
        if (cr < bestCr) { bestCr = cr; best = i; }
      }
      idx.splice(best, 1);
    }
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

const cache = new WeakMap();
/** Cached triangulation of a Polygon's edge. */
export function trianglesOf(polygon) {
  let t = cache.get(polygon);
  if (!t) cache.set(polygon, (t = triangulate(polygon.edge)));
  return t;
}
