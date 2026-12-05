// The coach: shows the next move with a ghost finger (and a ghost of the piece).
// Tutorials play it on their own when the player waits; elsewhere the hint button asks
// for it. The move itself comes from model/hints.js.

import { nextHint } from './model/hints.js';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const seg = (t, a, b) => smooth((t - a) / (b - a)); // 0..1 over [a, b]

const AUTO_DELAY = 2.2; // s of waiting before a tutorial shows the move again
const ONCE_LOOPS = 2;

export class Coach {
  constructor() { this.setLevel(null); }

  setLevel(level, { auto = false } = {}) {
    this.level = level;
    this.auto = auto;
    this.hint = undefined; // computed lazily, dropped on every level event
    this.playing = false;
    this.loops = 0;
    this.t = 0;
    this.idle = auto ? AUTO_DELAY - 0.9 : 0;
    this.hintsUsed = 0;
  }

  /** The current next move (cached until something happens in the level). */
  get next() {
    if (this.hint === undefined) this.hint = this.level ? nextHint(this.level) : null;
    return this.hint;
  }

  /** Hint button: play the move a couple of times. */
  showOnce() {
    this.hintsUsed++;
    this.hint = undefined;
    this.playing = !!this.next && this.next.type !== 'undo' && this.next.type !== 'none';
    this.loops = ONCE_LOOPS;
    this.t = 0;
    return this.next;
  }

  /** busy: the player is touching a piece or something is animating. */
  update(dt, events, busy) {
    if (!this.level) return;
    if (events.length) this.hint = undefined;
    if (busy || this.level.completed) {
      this.idle = 0;
      if (this.auto || busy) this.playing = false;
      return;
    }
    this.idle += dt;
    if (!this.playing && this.auto && this.idle > AUTO_DELAY && this.next && (this.next.type === 'place' || this.next.type === 'cut')) {
      this.playing = true;
      this.loops = 1;
      this.t = 0;
    }
    if (!this.playing) return;
    this.t += dt;
    if (this.t >= this.duration) {
      this.t = 0;
      if (--this.loops <= 0) { this.playing = false; this.idle = 0; }
    }
  }

  get duration() {
    const h = this.next;
    if (!h) return 1;
    if (h.type === 'cut') return 2.8;
    return Math.abs(h.degrees) > 8 ? 4.7 : 2.9;
  }

  /** What to draw now: { fingers: [{p, down, a}], piece, target, cut: {from, to}, a } or null. */
  frame(touch = true) {
    const h = this.next, L = this.level;
    if (!this.playing || !h || !L) return null;
    const s = L.get(h.id);
    if (!s) return null;
    const t = this.t;
    const fade = Math.min(seg(t, 0, 0.3), 1 - seg(t, this.duration - 0.6, this.duration - 0.15));
    if (h.type === 'cut') {
      const A = s.triggerPoints[h.from], B = s.triggerPoints[h.to];
      const k = seg(t, 0.55, 1.65);
      const down = t > 0.4 && t < 1.85;
      return { a: fade, fingers: [{ p: lerp(A, B, k), down }], cut: { from: A, to: lerp(A, B, k), full: B } };
    }
    // place: turn first (when needed), then drag onto the target.
    const turn = Math.abs(h.degrees) > 8;
    const turnEnd = turn ? 2.1 : 0.3;
    const cg = s.cg;
    // Turning: touch the piece, then drag its turn handle round (one finger, both devices).
    const kr = turn ? seg(t, 1.0, 1.9) : 1;
    const turned = turn ? s.rotate(h.degrees * kr, cg) : s;
    const fingers = [];
    let handle = null;
    if (turn && t < turnEnd) {
      if (t < 0.75) fingers.push({ p: cg, down: t > 0.35 && t < 0.55 });
      else {
        const h0 = this.handleOf?.(s)?.pos ?? { x: cg.x, y: cg.y + Math.sqrt(s.area) };
        const a = h.degrees * kr * Math.PI / 180, dx = h0.x - cg.x, dy = h0.y - cg.y;
        const hp = { x: cg.x + dx * Math.cos(a) - dy * Math.sin(a), y: cg.y + dx * Math.sin(a) + dy * Math.cos(a) };
        handle = { center: cg, pos: hp };
        fingers.push({ p: t < 0.85 ? lerp(cg, hp, seg(t, 0.75, 0.85)) : hp, down: t > 0.9 && t < 1.95 });
      }
    }
    const t0 = turnEnd + 0.15;
    const km = seg(t, t0 + 0.35, t0 + 1.45);
    const d = { x: h.target.cg.x - cg.x, y: h.target.cg.y - cg.y };
    const piece = turned.translate({ x: d.x * km, y: d.y * km });
    if (t >= turnEnd) fingers.push({ p: lerp(cg, h.target.cg, km), down: t > t0 + 0.2 && t < t0 + 1.65 });
    return { a: fade, fingers, piece, target: h.target, handle };
  }
}
