// How hard is each floor? Measures every level in web/levels/index.json and summarises
// each chapter, to help order and name the chapters.
//
// Run: node tools/difficulty.mjs [--levels] [--json] [chapter ...]
//
// Two kinds of difficulty:
//
//  Sawing: which cuts? The main measure. Picture a player who cuts at random: among all
//    the clean cuts open at each moment (any piece, any dot to any dot), they pick one,
//    par times. `bits` is how unlikely that player is to end with the right pieces:
//    -log2(chance). +1 bit = twice as hard to find by trying. It is exact (every cut
//    sequence is followed, with the same piece sets merged, and sets whose areas can no
//    longer make up the hole's pieces dropped). The right pieces are the level's own
//    solution; another set that also fills the hole would make a floor easier than
//    measured (rare; never harder).
//
//  Fitting: where do they go? pieces to place, how many must be turned (and by odd
//    angles, not a multiple of 90), and the hole's corners.
//
// `score` mixes them into one number for sorting (weights below; tune them against how
// the floors feel to play). Per chapter: the median and range of the score, and `rises`,
// how steadily the chapter gets harder from its first floor to its last (1 = always).

import { readFileSync } from 'node:fs';
import { levelFromJSON } from '../web/game/model/loader.js';
import { congruence, nextHint } from '../web/game/model/hints.js';

const WEIGHTS = { bits: 1, par: 1.5, turns: 0.6, oddTurns: 0.8, pieces: 0.3, holeCorners: 0.15 };
const AREA_EPS = 1e-3;
const NODE_LIMIT = 400_000;

const args = process.argv.slice(2);
const showLevels = args.includes('--levels'), asJSON = args.includes('--json');
const only = args.filter((a) => !a.startsWith('--'));
const root = new URL('../web/levels/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', root), 'utf8'));

// ---- the search ----

/** A shape's outline with its dots, the same however it lies (turned or moved): edge
 *  lengths and turn angles, from the start that reads smallest. Mirror images differ. */
function signature(shape) {
  const p = shape.triggerPoints, n = p.length, parts = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const t = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    const turn = Math.round((((t * 180 / Math.PI) % 360) + 540) % 360 - 180);
    parts.push(`${Math.round(Math.hypot(c.x - b.x, c.y - b.y) * 100)}/${turn}`);
  }
  let best = null;
  for (let k = 0; k < n; k++) {
    const s = [...parts.slice(k), ...parts.slice(0, k)].join(',');
    if (best === null || s < best) best = s;
  }
  return best;
}

/** Can these piece areas be made of the target areas, each target used once? */
function partitions(areas, targets) {
  const used = new Array(targets.length).fill(false);
  const sorted = areas.slice().sort((a, b) => b - a);
  const fill = (i, left, start) => {
    if (left < -AREA_EPS) return false;
    if (Math.abs(left) <= AREA_EPS) return i + 1 >= sorted.length ? used.every(Boolean) : fill(i + 1, sorted[i + 1], 0);
    for (let k = start; k < targets.length; k++) {
      if (used[k] || targets[k] > left + AREA_EPS) continue;
      used[k] = true;
      if (fill(i, left - targets[k], k + 1)) return true;
      used[k] = false;
    }
    return false;
  };
  return sorted.length ? fill(0, sorted[0], 0) : targets.length === 0;
}

/** Every piece congruent to a different solution piece. */
function isSolution(pieces, solution) {
  const used = new Array(solution.length).fill(false);
  const match = (i) => {
    if (i === pieces.length) return true;
    for (let k = 0; k < solution.length; k++) {
      if (used[k] || Math.abs(pieces[i].area - solution[k].area) > AREA_EPS || !congruence(pieces[i], solution[k])) continue;
      used[k] = true;
      if (match(i + 1)) return true;
      used[k] = false;
    }
    return false;
  };
  return pieces.length === solution.length && match(0);
}

function cutsOf(shape) {
  const out = [], n = shape.triggerPoints.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (shape.canSlice(i, j)) out.push([i, j]);
  return out;
}

/** The random sawyer's chance of the right pieces in `par` cuts, and search stats. */
function sawing(L, par) {
  const solution = L.puzzleSource, targets = solution.map((s) => s.area);
  const memo = new Map(), cutMemo = new Map();
  let nodes = 0, solutions = 0;
  const firstCuts = L.originalShapes.reduce((n, s) => n + cutsOf(s).length, 0);
  const keyOf = (pieces) => pieces.map(signature).sort().join('|');
  const chance = (pieces, left) => {
    const key = left + ':' + keyOf(pieces);
    if (memo.has(key)) return memo.get(key);
    if (++nodes > NODE_LIMIT) throw new Error('too big to search');
    let p = 0;
    if (left === 0) {
      p = isSolution(pieces, solution) ? 1 : 0;
      solutions += p;
    } else if (partitions(pieces.map((s) => s.area), targets)) {
      const moves = [];
      pieces.forEach((s, i) => {
        const sig = signature(s);
        if (!cutMemo.has(sig)) cutMemo.set(sig, cutsOf(s).length);
        for (const [a, b] of cutsOf(s)) moves.push([i, a, b]);
      });
      for (const [i, a, b] of moves) {
        const next = pieces.slice();
        next.splice(i, 1, ...pieces[i].slice(a, b));
        p += chance(next, left - 1);
      }
      p = moves.length ? p / moves.length : 0;
    }
    memo.set(key, p);
    return p;
  };
  const p = chance(L.originalShapes.slice(), par);
  return { chance: p, bits: p > 0 ? -Math.log2(p) : Infinity, firstCuts, states: nodes, solutionSets: solutions };
}

/** Pieces to place and how much they turn, from the hints' own solve. */
function fitting(L, json) {
  let turns = 0, oddTurns = 0, placed = 0;
  for (let k = 0; k < 60; k++) {
    const h = nextHint(L);
    if (!h) break;
    if (h.type === 'cut') { L.slice(h.id, h.from, h.to); L.settle(); }
    else if (h.type === 'place') {
      placed++;
      const d = (((h.degrees ?? 0) % 360) + 360) % 360, turn = Math.min(d, 360 - d);
      if (turn > 8) turns++;
      if (turn > 8 && Math.abs(turn - 90) > 8 && Math.abs(turn - 180) > 8) oddTurns++;
      L.setShapeTransform(h.id, h.target.transform);
    } else break;
    if (L.isComplete()) break;
  }
  const holeCorners = levelFromJSON('x', json).puzzleMerged.vertices.length;
  return { pieces: placed, turns, oddTurns, holeCorners, solved: L.isComplete() };
}

// ---- run ----

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '∞');
const results = [];
for (const g of index.groups) {
  if (only.length && !only.includes(g.id)) continue;
  for (const [i, file] of g.levels.entries()) {
    const json = JSON.parse(readFileSync(new URL(file, root), 'utf8'));
    const par = json.puzzle.length - json.shapes.length;
    const r = { chapter: g.id, title: g.title, n: i + 1, file, par, planks: json.shapes.length };
    try { Object.assign(r, sawing(levelFromJSON(file, json), par)); } catch (e) { r.bits = NaN; r.note = e.message; }
    Object.assign(r, fitting(levelFromJSON(file, json), json));
    r.score = Object.entries(WEIGHTS).reduce((s, [k, w]) => s + w * (Number.isFinite(r[k]) ? r[k] : 0), 0);
    results.push(r);
    if (showLevels && !asJSON) {
      console.log(`${g.id.padEnd(11)}${String(r.n).padStart(3)}  score ${f1(r.score).padStart(5)}  bits ${f1(r.bits).padStart(5)}  par ${par}  first cuts ${String(r.firstCuts ?? '-').padStart(3)}  pieces ${r.pieces}  turns ${r.turns} (odd ${r.oddTurns})  corners ${r.holeCorners}${r.solutionSets > 1 ? `  (${r.solutionSets} ways)` : ''}${r.note ? '  ' + r.note : ''}`);
    }
  }
}
if (asJSON) { console.log(JSON.stringify(results, null, 1)); process.exit(0); }

const chapters = index.groups.filter((g) => !only.length || only.includes(g.id)).map((g) => {
  const rs = results.filter((r) => r.chapter === g.id);
  const col = (k) => rs.map((r) => r[k]).filter(Number.isFinite);
  // Does the chapter get harder as it goes? Rank correlation of position and score (1: it rises throughout).
  const rank = (xs) => xs.map((x) => xs.filter((y) => y < x).length + (xs.filter((y) => y === x).length - 1) / 2);
  const rp = rank(rs.map((r) => r.n)), rsc = rank(rs.map((r) => r.score)), m = (rs.length - 1) / 2;
  const cov = rp.reduce((t, x, i) => t + (x - m) * (rsc[i] - m), 0);
  const rises = cov / Math.sqrt(rp.reduce((t, x) => t + (x - m) ** 2, 0) * rsc.reduce((t, x) => t + (x - m) ** 2, 0) || 1);
  return {
    id: g.id, title: g.title, levels: rs.length, rises,
    score: median(col('score')), lo: Math.min(...col('score')), hi: Math.max(...col('score')),
    bits: median(col('bits')), par: median(col('par')), firstCuts: median(col('firstCuts')),
    turns: median(col('turns')), oddTurns: median(col('oddTurns')), pieces: median(col('pieces')), corners: median(col('holeCorners')),
  };
});
console.log(`\n${'chapter (now in this order)'.padEnd(28)}score  (range)        bits   par  1st cuts  pieces  turns  odd  corners  rises`);
for (const c of chapters) {
  console.log(`${(c.title + ' [' + c.levels + ']').padEnd(28)}${f1(c.score).padStart(5)}  (${f1(c.lo)}–${f1(c.hi)})`.padEnd(50)
    + `${f1(c.bits).padStart(5)}  ${f1(c.par).padStart(4)}  ${f1(c.firstCuts).padStart(8)}  ${f1(c.pieces).padStart(6)}  ${f1(c.turns).padStart(5)}  ${f1(c.oddTurns).padStart(3)}  ${f1(c.corners).padStart(7)}  ${c.rises.toFixed(2).padStart(5)}`);
}
console.log(`\nBy median score: ${chapters.slice().sort((a, b) => a.score - b.score).map((c) => c.title).join(' < ')}`);
