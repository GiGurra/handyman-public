// Behind the menus a generated floor fixes itself, move by move (cut, glide, nail),
// then the next one. Its own Level, so the game's level is never touched.

import { generateLevel } from './model/puzzlegen.js';
import { nextHint } from './model/hints.js';
import { Activity } from './model/level.js';
import { FLOORS } from './view/render.js';

export class Attract {
  constructor() { this.cur = null; }

  /** Advances the show; returns the Level to draw (null if none could be made). */
  step(dt, renderer) {
    let A = this.cur;
    if (!A || A.after > 2.6) {
      const L = generateLevel((Math.random() * 2 ** 31) >>> 0, 2 + (Math.random() < 0.5 ? 1 : 0), { plank: 'any' });
      if (!L) return null;
      A = this.cur = { L, wait: 1.4, after: 0 };
      renderer.fadeIn();
      const looks = Object.keys(FLOORS);
      renderer.floorLook = looks[Math.floor(Math.random() * looks.length)];
    }
    const L = A.L;
    if (L.completed) { A.after += dt; return L; }
    if (L.activities.length) return L;
    if ((A.wait -= dt) > 0) return L;
    const h = nextHint(L);
    if (!h || h.type === 'undo' || h.type === 'none') { A.after = 99; return L; }
    if (h.type === 'cut') {
      L.slice(h.id, h.from, h.to);
      A.wait = 0.7;
    } else {
      const from = L.get(h.id), d = { x: h.target.cg.x - from.cg.x, y: h.target.cg.y - from.cg.y };
      L.moveToTop(h.id);
      const glide = new Activity('move', 900, {
        update: (p) => {
          const k = p * p * (3 - 2 * p);
          L.replace(from.rotate(h.degrees * k, from.cg).translate({ x: d.x * k, y: d.y * k }));
        },
        end: () => L.replace(h.target),
      });
      L.execute(glide).then(() => { L.emit('Snapped'); L.checkComplete(); });
      A.wait = 0.45;
    }
    return L;
  }
}
