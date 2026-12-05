// Generates the extra level chapters (web/levels/<chapter>/NN.level.json) from seeded
// puzzles, keeping the most interesting candidates, ordered easy to hard.
// Run: node tools/gen-pack.mjs [chapter ...]   (only the named chapters; default all)
// Level ids are random, so re-running rewrites files even when the floors are the same.
import { mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { generateLevel, SMALL_PLANKS } from '../web/game/model/puzzlegen.js';
import { levelToJSON, levelFromJSON } from '../web/game/model/loader.js';
import { nextHint, congruence } from '../web/game/model/hints.js';

const SMALL = SMALL_PLANKS;

const CHAPTERS = [
  { id: 'odd', title: 'Odd planks', n: 8, avoid: ['workshop'], specs: [
    ...[3, 4, 5, 1, 2].map((p) => ({ plank: p, depth: 2 })) ] },
  { id: 'workshop', title: 'Workshop', n: 12, specs: [
    ...[1, 2, 3, 4, 5].flatMap((p) => [{ plank: p, depth: 2 }, { plank: p, depth: 3 }]) ] },
  { id: 'pairs', title: 'Two planks', n: 10, specs: [
    { plank: [SMALL[0], SMALL[1]], depth: 2 }, { plank: [SMALL[1], SMALL[3]], depth: 2 },
    { plank: [SMALL[2], SMALL[0]], depth: 3 }, { plank: [SMALL[1], SMALL[1]], depth: 3 },
    { plank: [SMALL[3], SMALL[0]], depth: 3 }, { plank: [SMALL[2], SMALL[3]], depth: 3 } ] },
  { id: 'expert', title: 'Challenges', n: 7, avoid: ['master'], specs: [
    ...[3, 4, 5].map((p) => ({ plank: p, depth: 5 })),
    { plank: [SMALL[0], SMALL[2]], depth: 4 }, { plank: [SMALL[1], SMALL[3]], depth: 4 } ] },
  { id: 'master', title: 'Master', n: 10, specs: [
    ...[0, 1, 3, 4, 5].map((p) => ({ plank: p, depth: 4 })), { plank: 3, depth: 5 }, { plank: 1, depth: 5 } ] },
];

/** Solves with the hints; returns stats, or null if the hints fail to reach par. */
function analyse(level, json) {
  const L = levelFromJSON('x', json);
  let cuts = 0, turns = 0, choices = 0;
  for (let k = 0; k < 40; k++) {
    const h = nextHint(L);
    if (!h) break;
    if (h.type === 'cut') {
      const s = L.get(h.id);
      for (let i = 0; i < s.triggerPoints.length; i++) for (let j = i + 1; j < s.triggerPoints.length; j++) if (s.canSlice(i, j)) choices++;
      L.slice(h.id, h.from, h.to); L.settle(); cuts++;
    } else if (h.type === 'place') { if (Math.abs(h.degrees) > 8) turns++; L.setShapeTransform(h.id, h.target.transform); }
    else return null;
    if (L.isComplete()) break;
  }
  if (!L.isComplete()) return null;
  const par = json.puzzle.length - json.shapes.length;
  if (cuts !== par) return null;
  const pieces = level.puzzleSource;
  // No slivers or crumbs: every piece big and thick enough to grab and see on a phone.
  for (const p of pieces) {
    const v = p.vertices;
    let per = 0;
    for (let i = 0; i < v.length; i++) per += Math.hypot(v[(i + 1) % v.length].x - v[i].x, v[(i + 1) % v.length].y - v[i].y);
    if (p.area < 0.9 || 2 * p.area / per < 0.42) return null;
  }
  const distinct = pieces.filter((p, i) => !pieces.slice(0, i).some((q) => congruence(p, q))).length;
  const holeVerts = level.puzzleMerged.vertices.length;
  const b = level.puzzleMerged.bounds;
  const aspect = Math.max(b.width, b.height) / Math.min(b.width, b.height);
  // Interest: turning, distinct pieces, a hole with some character but not a mess.
  const score = turns * 2 + distinct * 1.5 + Math.min(holeVerts, 9) - Math.max(0, holeVerts - 11) * 2 - Math.max(0, aspect - 2.2) * 4;
  return { par, turns, choices, distinct, holeVerts, score, difficulty: par * 10 + turns * 2 + choices / 10 };
}

const only = process.argv.slice(2);
const indexFile = new URL('./pack-index.json', import.meta.url);
const index = only.length && existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : [];
/** Holes of other chapters' levels, so a new chapter does not repeat them. */
function holesOf(id) {
  const dir = new URL(`../web/levels/${id}/`, import.meta.url);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((f) => levelFromJSON(f, JSON.parse(readFileSync(new URL(f, dir), 'utf8'))).puzzleMerged);
}
for (const ch of CHAPTERS) {
  if (only.length && !only.includes(ch.id)) continue;
  const avoid = (ch.avoid ?? []).flatMap(holesOf);
  const cands = [];
  for (const [si, spec] of ch.specs.entries()) {
    for (let seed = 1; seed <= 80; seed++) {
      const level = generateLevel(seed * 7919 + si * 104729 + ch.id.length, spec.depth, { plank: spec.plank, maxSize: 10 });
      if (!level) continue;
      const json = levelToJSON(level);
      const a = analyse(level, json);
      if (!a) continue;
      // The same floor from another seed: keep one.
      const samePieces = (c) => c.si === si && c.level.puzzleSource.length === level.puzzleSource.length
        && level.puzzleSource.every((p) => c.level.puzzleSource.some((q) => congruence(p, q)));
      if (cands.some((c) => congruence(c.level.puzzleMerged, level.puzzleMerged) || samePieces(c))) continue;
      if (avoid.some((h) => congruence(h, level.puzzleMerged))) continue;
      cands.push({ json, a, si, level });
    }
  }
  // Best few per spec (variety), then the best overall to fill the chapter.
  cands.sort((x, y) => y.a.score - x.a.score);
  const per = Math.ceil(ch.n / ch.specs.length);
  const chosen = [];
  for (const [si] of ch.specs.entries()) chosen.push(...cands.filter((c) => c.si === si).slice(0, per));
  const picked = chosen.sort((x, y) => y.a.score - x.a.score).slice(0, ch.n).sort((x, y) => x.a.difficulty - y.a.difficulty);
  rmSync(new URL(`../web/levels/${ch.id}/`, import.meta.url), { recursive: true, force: true });
  mkdirSync(new URL(`../web/levels/${ch.id}/`, import.meta.url), { recursive: true });
  const files = picked.map((c, i) => {
    const f = `${ch.id}/${String(i + 1).padStart(2, '0')}.level.json`;
    writeFileSync(new URL(`../web/levels/${f}`, import.meta.url), JSON.stringify(c.json, null, 1) + '\n');
    console.log(f, JSON.stringify(c.a));
    return f;
  });
  const entry = { id: ch.id, title: ch.title, levels: files };
  const at = index.findIndex((e) => e.id === ch.id);
  if (at >= 0) index[at] = entry; else index.push(entry);
}
writeFileSync(indexFile, JSON.stringify(index, null, 1) + '\n');
