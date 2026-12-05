// Writes the hand-made tutorial levels (web/levels/tutorials/*.level.json) in the
// legacy level format. Run: node tools/gen-tutorials.mjs
import { writeFileSync } from 'node:fs';
import { Shape } from '../web/game/model/shape.js';
import { Level } from '../web/game/model/level.js';
import { levelToJSON } from '../web/game/model/loader.js';
import { translation } from '../web/game/model/geom.js';
import { HOLE_MATERIAL, DEFAULT_FLOOR_MATERIAL } from '../web/game/model/constants.js';

const at = (x, y) => ({ transform: translation(x, y) });
const hole = (x, y) => ({ transform: translation(x, y), material: HOLE_MATERIAL });

const levels = {
  'drag': [[Shape.rect(3, 2, at(1, 1.5))], [Shape.rect(3, 2, hole(6.5, 1.5))]],
  'turn': [[Shape.rect(2, 4, at(1, 1))], [Shape.rect(4, 2, hole(5, 2))]],
  'saw': [[Shape.rect(4, 2, at(1, 2))], [Shape.rect(2, 2, hole(7, 1)), Shape.rect(2, 2, hole(8, 3))]],
};
for (const [name, [shapes, puzzle]] of Object.entries(levels)) {
  const L = new Level(name, shapes, puzzle, DEFAULT_FLOOR_MATERIAL);
  const out = new URL(`../web/levels/tutorials/${name}.level.json`, import.meta.url);
  writeFileSync(out, JSON.stringify(levelToJSON(L), null, 1) + '\n');
  console.log('wrote', out.pathname, 'area', shapes[0].area, puzzle.reduce((a, s) => a + s.area, 0));
}
