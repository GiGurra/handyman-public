// The floor maker: the player saws planks however they like, the game lays the pieces out
// into a hole (corner to corner, like the generator), and the floor can be played or
// shared as a link. A shared floor is a short code: planks and hole pieces as outlines.

import { Shape } from './model/shape.js';
import { Level } from './model/level.js';
import { Polygon } from './model/polygon.js';
import { layout, validLayout, rng } from './model/puzzlegen.js';
import { congruence } from './model/hints.js';
import { translation } from './model/geom.js';
import { HOLE_MATERIAL, DEFAULT_FLOOR_MATERIAL, DEFAULT_SHAPE_MATERIAL } from './model/constants.js';

const MAX_CODE = 6000;

/** A Level to saw in: the planks, and a stand-in hole far away that is never drawn. */
export function sawingLevel(outlines) {
  let y = 1;
  const planks = outlines.map((o) => {
    const p = Shape.of(o, { material: DEFAULT_SHAPE_MATERIAL }).move({ x: 1, y });
    y += p.bounds.height + 0.8;
    return p;
  }).reverse();
  const away = Shape.rect(1, 1, { material: HOLE_MATERIAL, transform: translation(1000, 1000) });
  const L = new Level('maker', planks, [away], DEFAULT_FLOOR_MATERIAL);
  L.noHole = true;
  const b = new Polygon(planks.flatMap((p) => p.vertices)).bounds;
  L.bounds = { x: b.x - 1, y: b.y - 1, width: b.width + 2, height: b.height + 2 };
  return L;
}

/**
 * The playable floor: the planks as they started, and a hole laid out from the pieces
 * sawn in `sawn` (a sawingLevel). Tries layouts from `seed` on; null if none works.
 */
export function makeFloor(sawn, seed = 1, tries = 40) {
  const planks = sawn.originalShapes;
  const area = planks.reduce((a, p) => a + p.area, 0);
  const pieces = [...sawn.shapes.values()].map((p) => p.with({ material: HOLE_MATERIAL })).sort((a, b) => b.area - a.area);
  if (pieces.length < 2) return null;
  let samePlank = 0;
  const pb = new Polygon(planks.flatMap((p) => p.vertices)).bounds;
  for (let t = 0; t < tries; t++) {
    const rand = rng(seed + t * 7919);
    // Start the layout from a turned biggest piece now and then, for variety.
    const first = pieces[0].rotate(Math.floor(rand() * 4) * 90);
    const laid = layout([first, ...pieces.slice(1)], rand);
    if (!laid || !validLayout(laid, area, 10)) continue;
    const b = new Polygon(laid.flatMap((p) => p.vertices)).bounds;
    const off = { x: pb.x + pb.width - b.x + 1, y: pb.y + pb.height / 2 - (b.y + b.height / 2) };
    const puzzle = laid.map((p) => p.translate(off));
    try {
      const L = new Level('made', planks, puzzle, DEFAULT_FLOOR_MATERIAL);
      if (planks.some((p) => congruence(L.puzzleMerged, p))) { samePlank++; continue; }
      if (L.isComplete(puzzle)) return { level: L, seed: seed + t + 1 };
    } catch { /* not mergeable: next */ }
  }
  return samePlank ? { level: null, samePlank: true } : null;
}

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const flat = (shape) => shape.vertices.flatMap((p) => [r4(p.x), r4(p.y)]);
const pts = (a) => {
  if (!Array.isArray(a) || a.length < 6 || a.length % 2 || a.length > 200 || !a.every((v) => Number.isFinite(v) && Math.abs(v) <= 1000)) throw new Error('bad outline');
  const out = [];
  for (let i = 0; i < a.length; i += 2) out.push({ x: a[i], y: a[i + 1] });
  return out;
};

/** The share code of a made floor (base64url of a small JSON). */
export function encodeFloor(level) {
  const j = JSON.stringify({ v: 1, p: level.originalShapes.map(flat), h: level.puzzleSource.map(flat), ...(level.floorLook ? { f: level.floorLook } : {}) });
  const b = btoa(unescape(encodeURIComponent(j)));
  return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The Level for a share code; throws on anything malformed. */
export function decodeFloor(code, id = 'shared') {
  if (typeof code !== 'string' || code.length > MAX_CODE) throw new Error('bad code');
  const b = code.replace(/-/g, '+').replace(/_/g, '/');
  const j = JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
  if (j.v !== 1 || !Array.isArray(j.p) || !Array.isArray(j.h) || !j.p.length || j.h.length < 2 || j.p.length > 6 || j.h.length > 24) throw new Error('bad floor');
  const planks = j.p.map((a) => Shape.of(pts(a), { material: DEFAULT_SHAPE_MATERIAL }));
  const puzzle = j.h.map((a) => Shape.of(pts(a), { material: HOLE_MATERIAL }));
  const area = (xs) => xs.reduce((s, p) => s + p.area, 0);
  const A = area(planks);
  if (!(A > 0.1 && A < 2000) || !(Math.abs(A - area(puzzle)) <= 1e-2 * A)) throw new Error('areas differ');
  const L = new Level(id, planks, puzzle, DEFAULT_FLOOR_MATERIAL);
  // The floor look its maker chose (a name; the game ignores one it does not know).
  if (typeof j.f === 'string' && /^[a-z]{1,16}$/.test(j.f) && !(j.f in Object.prototype)) L.floorLook = j.f;
  return L;
}
