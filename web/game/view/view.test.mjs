import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from './camera.js';
import { triangulate } from './triangulate.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const triArea = (pts, idx) => {
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]]];
    s += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
  }
  return s;
};

test('triangulate: concave L, both windings, collinear points', () => {
  const L = [[0, 0], [0, 4], [2, 4], [2, 2], [4, 2], [4, 0]].map(([x, y]) => ({ x, y }));
  near(triArea(L, triangulate(L)), 12);
  const R = L.slice().reverse();
  near(triArea(R, triangulate(R)), 12);
  const sq = [[0, 0], [0, 2], [0, 4], [4, 4], [4, 0], [2, 0]].map(([x, y]) => ({ x, y }));
  near(triArea(sq, triangulate(sq)), 16);
});

for (const [name, view] of [['landscape', { width: 800, height: 400 }], ['portrait', { width: 400, height: 800 }]]) {
  test(`camera ${name}: toScreen/toWorld/clipMatrix agree`, () => {
    const cam = new Camera({ x: 0, y: 0, width: 12, height: 5 }, view, { top: 40, bottom: 60, left: 0, right: 0 });
    assert.equal(cam.rotated, name === 'portrait');
    for (const p of [{ x: 0, y: 0 }, { x: 12, y: 5 }, { x: 3, y: 4 }]) {
      const s = cam.toScreen(p);
      const w = cam.toWorld(s);
      near(w.x, p.x); near(w.y, p.y);
      assert.ok(s.x >= 0 && s.x <= view.width && s.y >= 40 && s.y <= view.height - 60, JSON.stringify(s));
      const m = cam.clipMatrix();
      const cx = m[0] * p.x + m[3] * p.y + m[6], cy = m[1] * p.x + m[4] * p.y + m[7];
      near(cx, (s.x / view.width) * 2 - 1);
      near(cy, 1 - (s.y / view.height) * 2);
    }
  });
}
