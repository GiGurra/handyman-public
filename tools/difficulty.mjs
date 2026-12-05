// How hard is each floor? Measures every level in web/levels/index.json and summarises
// each chapter, to help order and name the chapters.
//
// Run: node tools/difficulty.mjs [--levels] [--json] [--check] [--fix] [chapter ...]
//   --check: exit 1 if the chapters, or the floors within them, are not in order of score
//            (the tutorial keeps its own order); a test runs this (web/game/levels.test.mjs)
//   --fix:   rewrite web/levels/index.json in that order (level files untouched: progress keeps)
//
// Kinds of difficulty:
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
//  Eye-led: the same, for a player drawn to what looks right: a cut that makes a big piece
//    plainly belonging at the hole's edge (laid into a corner of the hole, flush, half its
//    outline along the edge) is taken 80% of the time when there is one. `led` is that
//    player's bits; `misled` = led - bits. Below 0: the obvious pieces lead the way.
//    Above 0: they are lures (they fit the edge but are not the solution's, or the
//    solution saws them further). `fits`/`lures`: first cuts that make such a piece, and
//    how many of those cannot lead to a par solution.
//
//  Fitting: where do they go? pieces to place, how many must be turned (and by odd
//    angles, not a multiple of 90), and the hole's corners.
//
// `score` mixes them into one number for sorting (weights below; tune them against how
// the floors feel to play). Per chapter: the median and range of the score, and `rises`,
// how steadily the chapter gets harder from its first floor to its last (1 = always).

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { levelFromJSON } from '../web/game/model/loader.js';
import { congruence, nextHint } from '../web/game/model/hints.js';

const WEIGHTS = { bits: 1, misled: 0.5, par: 1.5, turns: 0.6, oddTurns: 0.8, pieces: 0.3, holeCorners: 0.15 };
const AREA_EPS = 1e-3;
const NODE_LIMIT = 800_000;
const LURED_BITS = 25; // the eye-led sawyer never gets there: counted as this hard
const FOLLOWS = 0.8; // how often the eye-led sawyer takes the obvious cut

const root = new URL('../web/levels/', import.meta.url);
const indexURL = new URL('index.json', root);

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
  const start = L.originalShapes.slice();
  const p = chance(start, par);

  // The eye-led sawyer: when a cut would make a piece that plainly belongs at the hole's edge
  // (and does not saw up such a piece), they take one of those, FOLLOWS of the time; else,
  // or otherwise, any cut. A floor whose obvious pieces are the right ones gets
  // easier for this player; one whose obvious pieces are wrong (lures) gets harder.
  const fitMemo = new Map();
  const fitsHole = (s) => { const k = signature(s); if (!fitMemo.has(k)) fitMemo.set(k, fitsAtHoleCorner(L, s)); return fitMemo.get(k); };
  const gmemo = new Map();
  const led = (pieces, left) => {
    const key = left + ':' + keyOf(pieces);
    if (gmemo.has(key)) return gmemo.get(key);
    if (++nodes > NODE_LIMIT) throw new Error('too big to search');
    let g = 0;
    if (left === 0) g = isSolution(pieces, solution) ? 1 : 0;
    else if (partitions(pieces.map((s) => s.area), targets)) {
      const all = [];
      pieces.forEach((s, i) => { for (const [a, b] of cutsOf(s)) all.push([i, a, b]); });
      const made = (m) => pieces[m[0]].slice(m[1], m[2]);
      const go = (m) => { const next = pieces.slice(); next.splice(m[0], 1, ...made(m)); return led(next, left - 1); };
      const mean = (ms) => ms.reduce((t, m) => t + go(m), 0) / ms.length;
      const open = all.filter(([i]) => !fitsHole(pieces[i]));
      const obvious = open.filter((m) => made(m).some(fitsHole));
      if (all.length) g = obvious.length ? FOLLOWS * mean(obvious) + (1 - FOLLOWS) * mean(all) : mean(all);
    }
    gmemo.set(key, g);
    return g;
  };
  const g = par > 0 ? led(start, par) : p;

  // First cut: how many make a piece that fits the hole's edge at once, and how many of those
  // are lures (no way on from there to the right pieces in par cuts).
  let edgeFits = 0, lures = 0;
  if (par > 0) {
    start.forEach((s, i) => {
      for (const [a, b] of cutsOf(s)) {
        const made = s.slice(a, b);
        if (!made.some(fitsHole)) continue;
        edgeFits++;
        const next = start.slice();
        next.splice(i, 1, ...made);
        if (chance(next, par - 1) === 0) lures++;
      }
    });
  }
  return {
    chance: p, bits: p > 0 ? -Math.log2(p) : Infinity, ledBits: g > 0 ? -Math.log2(g) : LURED_BITS,
    edgeFits, lures, firstCuts, states: nodes, solutionSets: solutions,
  };
}

/** Outline corners, counter-clockwise, straight-through points dropped. */
function corners(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p.x * q.y - q.x * p.y; }
  const v = s >= 0 ? pts.slice() : pts.slice().reverse(), n = v.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = v[(i + n - 1) % n], b = v[i], c = v[(i + 1) % n];
    const din = Math.atan2(b.y - a.y, b.x - a.x), dout = Math.atan2(c.y - b.y, c.x - b.x);
    const turn = (((dout - din) * 180 / Math.PI) % 360 + 540) % 360 - 180;
    if (Math.abs(turn) > 0.5) out.push({ p: b, inner: 180 - turn, dir: dout * 180 / Math.PI });
  }
  return out;
}

/** Does the piece stand out as belonging at the hole's edge? Laid into one of the hole's
 *  corners (same angle, both sides flush), wholly inside, with at least OBVIOUS.edge of its
 *  outline along the hole's edge and at least OBVIOUS.area of the hole's area. What a
 *  player sees at a glance (a small piece fits some corner almost anywhere: not that). */
const OBVIOUS = { edge: 0.5, area: 0.2 };
function fitsAtHoleCorner(L, piece) {
  if (piece.area < OBVIOUS.area * L.puzzleMerged.area) return false;
  const holePts = L.puzzleMerged.vertices, hole = corners(holePts), mine = corners(piece.vertices);
  for (const h of hole) for (const c of mine) {
    if (Math.abs(h.inner - c.inner) > 1) continue;
    const laid = piece.rotate(h.dir - c.dir, c.p).translate({ x: h.p.x - c.p.x, y: h.p.y - c.p.y });
    if (!L.insidePuzzle(laid)) continue;
    if (alongEdge(laid.vertices, holePts) >= OBVIOUS.edge) return true;
  }
  return false;
}

/** The share of an outline's length that lies on another outline's sides. */
function alongEdge(pts, other, eps = 1e-3) {
  const onSide = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
    return t > -eps && t < 1 + eps && Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / Math.sqrt(L2) < eps * 10;
  };
  let on = 0, all = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], len = Math.hypot(q.x - p.x, q.y - p.y);
    all += len;
    for (let j = 0; j < other.length; j++) {
      const a = other[j], b = other[(j + 1) % other.length];
      if (onSide(p, a, b) && onSide(q, a, b)) { on += len; break; }
    }
  }
  return all ? on / all : 0;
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

// ---- measuring and ordering ----

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '∞');

/** Every measure of one floor, and its score. */
export function measure(file, json = JSON.parse(readFileSync(new URL(file, root), 'utf8'))) {
  const par = json.puzzle.length - json.shapes.length;
  const r = { file, par, planks: json.shapes.length };
  try { Object.assign(r, sawing(levelFromJSON(file, json), par)); r.misled = r.ledBits - r.bits; } catch (e) { r.bits = NaN; r.note = e.message; }
  Object.assign(r, fitting(levelFromJSON(file, json), json));
  r.score = Object.entries(WEIGHTS).reduce((s, [k, w]) => s + w * (Number.isFinite(r[k]) ? r[k] : 0), 0);
  return r;
}

export const readIndex = () => JSON.parse(readFileSync(indexURL, 'utf8'));
const FIXED = new Set(['tutorials']); // chapters in their own order, first
const TIE = 0.05; // scores this close count as equal

/** The index in order of difficulty: chapters by median score, floors by score (stable). */
export function ordered(index, scoreOf) {
  const groups = index.groups.map((g) => (FIXED.has(g.id) ? g
    : { ...g, levels: g.levels.map((f, i) => [f, i]).sort((a, b) => (scoreOf(a[0]) - scoreOf(b[0])) || (a[1] - b[1])).map(([f]) => f) }));
  const med = (g) => median(g.levels.map(scoreOf));
  const fixed = groups.filter((g) => FIXED.has(g.id)), rest = groups.filter((g) => !FIXED.has(g.id));
  rest.sort((a, b) => (med(a) - med(b)) || (groups.indexOf(a) - groups.indexOf(b)));
  return { ...index, groups: [...fixed, ...rest] };
}

/** What is out of order, as sentences (empty: all in order). Ties within TIE pass. */
export function problems(index, scoreOf) {
  const out = [], med = (g) => median(g.levels.map(scoreOf));
  const gs = index.groups.filter((g) => !FIXED.has(g.id));
  index.groups.forEach((g, i) => { if (FIXED.has(g.id) && gs.length && i > index.groups.indexOf(gs[0])) out.push(`${g.title} should come first`); });
  for (let i = 1; i < gs.length; i++) {
    if (med(gs[i]) < med(gs[i - 1]) - TIE) out.push(`chapter ${gs[i].title} (median ${f1(med(gs[i]))}) is easier than ${gs[i - 1].title} before it (${f1(med(gs[i - 1]))})`);
  }
  for (const g of gs) {
    for (let i = 1; i < g.levels.length; i++) {
      const a = scoreOf(g.levels[i - 1]), b = scoreOf(g.levels[i]);
      if (b < a - TIE) out.push(`${g.title} ${i + 1} (${g.levels[i]}, ${f1(b)}) is easier than ${g.title} ${i} (${f1(a)})`);
    }
  }
  return out;
}

/** index.json as the repo keeps it: one chapter per line. */
export function formatIndex(index) {
  const { groups, ...rest } = index;
  const extra = Object.keys(rest).length ? JSON.stringify(rest).slice(1, -1) + ',' : '';
  return `{${extra}"groups": [\n${groups.map((g) => '  ' + JSON.stringify(g)).join(',\n')}\n]}\n`;
}

// ---- run ----

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const showLevels = args.includes('--levels'), asJSON = args.includes('--json'), check = args.includes('--check'), fix = args.includes('--fix');
  const only = args.filter((a) => !a.startsWith('--'));
  const index = readIndex();
  const results = [];
  for (const g of index.groups) {
    if (only.length && !only.includes(g.id)) continue;
    for (const [i, file] of g.levels.entries()) {
      const r = { chapter: g.id, title: g.title, n: i + 1, ...measure(file) };
      results.push(r);
      if (showLevels && !asJSON) {
        console.log(`${g.id.padEnd(11)}${String(r.n).padStart(3)}  score ${f1(r.score).padStart(5)}  bits ${f1(r.bits).padStart(5)}  led ${f1(r.ledBits).padStart(5)} (${r.misled >= 0 ? '+' : ''}${f1(r.misled)})  fits ${r.edgeFits ?? '-'} lures ${r.lures ?? '-'}  par ${r.par}  first cuts ${String(r.firstCuts ?? '-').padStart(3)}  pieces ${r.pieces}  turns ${r.turns} (odd ${r.oddTurns})  corners ${r.holeCorners}${r.solutionSets > 1 ? `  (${r.solutionSets} ways)` : ''}${r.note ? '  ' + r.note : ''}`);
      }
    }
  }
  if (asJSON) { console.log(JSON.stringify(results, null, 1)); process.exit(0); }
  const scores = new Map(results.map((r) => [r.file, r.score]));
  const scoreOf = (f) => scores.get(f);
  if ((check || fix) && only.length) { console.error('--check and --fix look at every chapter: leave out chapter names'); process.exit(2); }
  if (fix) {
    writeFileSync(indexURL, formatIndex(ordered(index, scoreOf)));
    console.log('web/levels/index.json rewritten in order of difficulty');
    process.exit(0);
  }
  if (check) {
    const p = problems(index, scoreOf);
    if (p.length) { console.error(`Out of order (make difficulty ARGS=--fix puts it right):\n  ${p.join('\n  ')}`); process.exit(1); }
    console.log('Chapters and floors are in order of difficulty.');
    process.exit(0);
  }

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
      bits: median(col('bits')), misled: median(col('misled')), par: median(col('par')), firstCuts: median(col('firstCuts')),
      turns: median(col('turns')), oddTurns: median(col('oddTurns')), pieces: median(col('pieces')), corners: median(col('holeCorners')),
    };
  });
  console.log(`\n${'chapter (now in this order)'.padEnd(28)}score  (range)        bits  misled   par  1st cuts  pieces  turns  odd  corners  rises`);
  for (const c of chapters) {
    console.log(`${(c.title + ' [' + c.levels + ']').padEnd(28)}${f1(c.score).padStart(5)}  (${f1(c.lo)}–${f1(c.hi)})`.padEnd(50)
      + `${f1(c.bits).padStart(5)}  ${((c.misled >= 0 ? '+' : '') + f1(c.misled)).padStart(6)}  ${f1(c.par).padStart(4)}  ${f1(c.firstCuts).padStart(8)}  ${f1(c.pieces).padStart(6)}  ${f1(c.turns).padStart(5)}  ${f1(c.oddTurns).padStart(3)}  ${f1(c.corners).padStart(7)}  ${c.rises.toFixed(2).padStart(5)}`);
  }
  console.log(`\nBy median score: ${chapters.slice().sort((a, b) => a.score - b.score).map((c) => c.title).join(' < ')}`);
}
