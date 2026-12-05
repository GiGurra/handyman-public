import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sawingLevel, makeFloor, encodeFloor, decodeFloor } from './maker.js';
import { PLANKS, SMALL_PLANKS } from './model/puzzlegen.js';
import { nextHint } from './model/hints.js';

function sawSome(L, n) {
  for (let k = 0; k < n; k++) {
    const p = [...L.shapes.values()].sort((a, b) => b.area - a.area)[0];
    const m = p.triggerPoints.length;
    let done = false;
    for (let i = 0; i < m && !done; i++) for (let j = i + 2; j < m && !done; j++) {
      if (p.canSlice(i, j)) { L.slice(p.id, i, j); L.settle(); done = true; }
    }
  }
}

function solve(L) {
  for (let s = 0; s < 40 && !L.isComplete(); s++) {
    const h = nextHint(L);
    assert.ok(h && h.type !== 'undo', `hint ${h?.type}`);
    if (h.type === 'cut') { L.slice(h.id, h.from, h.to); L.settle(); } else L.setShapeTransform(h.id, h.target.transform);
  }
  return L.isComplete();
}

test('maker: saw, lay out a hole, share and load it back, solvable', () => {
  for (const outlines of [[PLANKS[0]], [PLANKS[3]], [SMALL_PLANKS[0], SMALL_PLANKS[3]]]) {
    const L = sawingLevel(outlines);
    assert.equal(L.noHole, true);
    sawSome(L, 2);
    const made = makeFloor(L, 5);
    assert.ok(made, 'a layout');
    const code = encodeFloor(made.level);
    assert.ok(code.length < 1200, `code length ${code.length}`);
    const back = decodeFloor(code);
    assert.equal(back.puzzleSource.length, made.level.puzzleSource.length);
    assert.equal(solve(back), true);
  }
});

test('maker: one piece is no puzzle; malformed codes are refused', () => {
  assert.equal(makeFloor(sawingLevel([PLANKS[0]])), null);
  const halves = sawingLevel([PLANKS[0]]);
  const [sq] = halves.shapes.values();
  halves.slice(sq.id, 1, 5); halves.settle();
  assert.equal(makeFloor(halves).samePlank, true);
  for (const bad of ['', 'xyz', 'e30', btoa('{"v":1,"p":[[0,0,1,1]],"h":[]}'), btoa(JSON.stringify({ v: 1, p: [[0, 0, 0, 1e300, 1e300, 0]], h: [[0, 0, 0, 1e300, 1e300, 0], [0, 0, 0, 1, 1, 0]] }))]) assert.throws(() => decodeFloor(bad));
});

test('maker: the chosen floor look travels in the share code; unknown junk is dropped', () => {
  const S0 = sawingLevel([PLANKS[3]]); sawSome(S0, 3);
  const L = makeFloor(S0, 3).level;
  L.floorLook = 'terracotta';
  assert.equal(decodeFloor(encodeFloor(L)).floorLook, 'terracotta');
  const j = JSON.parse(atob(encodeFloor(L).replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - encodeFloor(L).length % 4) % 4)));
  j.f = '<script>';
  const bad = btoa(JSON.stringify(j)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(decodeFloor(bad).floorLook, undefined);
});
