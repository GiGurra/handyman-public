import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, rng } from './puzzlegen.js';

test('rng is seeded and repeatable', () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
  assert.notEqual(rng(1)(), rng(2)());
});

for (const depth of [2, 3, 4]) {
  test(`generated levels (depth ${depth}): playable, solved by their own pieces, repeatable`, () => {
    let made = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const L = generateLevel(seed, depth);
      if (!L) continue;
      made++;
      const plank = [...L.shapes.values()][0];
      assert.ok(Math.abs(plank.area - L.puzzleMerged.area) < 1e-3 * plank.area, `seed ${seed}: area`);
      assert.equal(L.puzzleSource.length, depth + 1, `seed ${seed}: piece count`);
      assert.equal(L.isComplete(L.puzzleSource), true, `seed ${seed}: hole tiled by its pieces`);
      assert.equal(L.isComplete(), false, `seed ${seed}: not solved at start`);
      const again = generateLevel(seed, depth);
      assert.deepEqual(again.puzzleMerged.vertices, L.puzzleMerged.vertices, `seed ${seed}: repeatable`);
    }
    assert.ok(made >= 12, `only ${made}/15 seeds made a level`);
  });
}
