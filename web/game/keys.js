// Level keys. A level is a file under levels/ ("easy/....level.json", "tutorials/..."),
// or generated: "random:<seed>:<depth>[:pairs]", "daily:<day>", "shared:<code>",
// "shift:<seed>:<i>" (floor i of a shift: 8 floors in a row against the clock).

import { generateLevel, rng, SMALL_PLANKS } from './model/puzzlegen.js';
import { isDaily, dayFromKey, depthFor, seedFor } from './daily.js';

export { isDaily };
export const isTutorial = (f) => !!f?.startsWith('tutorials/');
export const isRandom = (key) => !!key?.startsWith('random:');
export const isShared = (key) => !!key?.startsWith('shared:');
export const isShift = (key) => !!key?.startsWith('shift:');
export const isGenerated = (key) => isRandom(key) || isDaily(key) || isShift(key);
export const SHIFT_DEPTHS = [2, 2, 3, 3, 3, 4, 4, 4];
export const shiftKey = (seed, i) => `shift:${seed}:${i}`;
export const shiftPart = (key) => { const [, seed, i] = key.split(':'); return { seed: +seed, i: +i }; };
export const newRandomKey = (depth = 3, kind = '') => `random:${(Math.random() * 2 ** 31) >>> 0}:${depth}${kind ? ':' + kind : ''}`;
export const RANDOM_KINDS = [
  { label: 'Quick', note: '2 cuts', depth: 2 },
  { label: 'Classic', note: '3 cuts', depth: 3 },
  { label: 'Tricky', note: '4 cuts', depth: 4 },
  { label: 'Two planks', note: '3 cuts', depth: 3, kind: 'pairs' },
  { label: 'Shift', note: '8 floors against the clock', shift: true },
];

/** The Level of a random or daily key (always some level: retries other seeds). */
export function generatedLevel(key) {
  let seed, depth, kind;
  if (isDaily(key)) { const d = dayFromKey(key); seed = seedFor(d); depth = depthFor(d); }
  else if (isShift(key)) { const p = shiftPart(key); seed = (Math.imul(p.seed, 31) + p.i * 7919) >>> 0; depth = SHIFT_DEPTHS[p.i] ?? 3; }
  else { const parts = key.split(':'); seed = +parts[1]; depth = +parts[2]; kind = parts[3]; }
  for (let k = 0; k < 8; k++) {
    let plank = 'any';
    if (kind === 'pairs') { const r = rng(seed + k); plank = [0, 1].map(() => SMALL_PLANKS[Math.floor(r() * SMALL_PLANKS.length)]); }
    const L = generateLevel(seed + k, depth, { plank, maxSize: kind === 'pairs' ? 10 : 9 });
    if (L) return L;
  }
  return generateLevel(1, 2);
}
