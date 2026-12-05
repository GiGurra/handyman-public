// Input handlers, from legacy input/InputHandler.scala, MobileInputHandler.scala and
// DesktopInputHandler.scala. Both take world-space positions (the page converts from
// screen space), so scripted input drives them headless.
//
// Mobile (touch, faithful to the legacy):
//  - one finger on a piece: drag it; release: snap + history
//  - finger on a trigger point (or dragged from outside into a piece): slice; the cut
//    aims at the trigger point best matching the swipe direction; release to cut
//  - a second finger while moving/slicing: the first finger pivots, the second sweeps
//    (rotate + move); lifting one goes back to moving with the other
// Desktop (mouse):
//  - left-drag a piece: move (snap preview); left-drag from a trigger point or from
//    empty floor across a piece: slice
//  - right-drag a piece: rotate around its centre (or the corner it is snapped to);
//    wheel over a piece: rotate in 15° steps
//  - Ctrl+Z undo, Ctrl+Shift+Z / Ctrl+Y redo
// Both (not in the legacy): the piece last touched (with a mouse: or pointed at) shows a turn handle, a knob beside it;
// dragging the knob turns the piece around its centre with one finger.

import { C } from '../model/constants.js';
import {
  sub, add, distance, lineAngle, normPm180, mul, translation, rotationAround,
} from '../model/geom.js';

const Idle = { type: 'idle' };

/** The turn handle of a piece: a knob `gap` beyond its farthest corner, on the side that
 * stays inside area (the visible world rect), else above. */
export function handleFor(shape, gap, area = null) {
  const c = shape.cg;
  const R = Math.max(...shape.vertices.map((v) => distance(v, c))) + gap;
  const dirs = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }];
  const inside = (p) => !area || (p.x > area.x + gap && p.x < area.x + area.width - gap && p.y > area.y + gap && p.y < area.y + area.height - gap);
  const d = dirs.find((q) => inside({ x: c.x + q.x * R, y: c.y + q.y * R })) ?? dirs[0];
  return { center: c, pos: { x: c.x + d.x * R, y: c.y + d.y * R } };
}

class BaseInput {
  /** opts.tpRadius(): trigger point grab radius in world units (grows on small screens). */
  constructor(level, opts = {}) {
    this.level = level;
    this.opts = opts;
    this.action = Idle;
    this.pointers = new Map(); // pointer id -> world pos
  }

  setLevel(level) { this.level = level; this.reset(); this.selected = null; }
  reset() { this.action = Idle; this.pointers.clear(); }

  // ---- turn handle ----
  handleGap() { return Math.max(0.5, this.tpRadius(C.TRIGGER_POINT_RADIUS) * 1.15); }
  handle() {
    const s = this.selected ? this.level.get(this.selected) : null;
    // None once the piece lies in the hole: there it would only get in the way.
    if (!s || this.level.completed || this.level.insidePuzzle(s)) return null;
    return handleFor(s, this.handleGap(), this.level.playArea);
  }
  hitHandle(p) {
    const h = this.handle();
    return h && distance(p, h.pos) <= Math.max(0.45, this.tpRadius(C.TRIGGER_POINT_RADIUS) * 1.1) ? h : null;
  }
  startTurning(pointer, p, h) {
    const s = this.level.get(this.selected);
    this.level.startMove(s.id);
    this.action = { type: 'turning', pointer, shapeId: s.id, center: h.center, startAngle: lineAngle(h.center, p), intermediate: s, undoOriginal: s, snap: null, at: p, turned: false };
  }
  moveTurning(a, p) {
    const angle = normPm180(lineAngle(a.center, p) - a.startAngle);
    this.level.setShapeTransform(a.shapeId, mul(rotationAround(angle, a.center), a.intermediate.transform));
    this.action = { ...a, snap: this.level.findSnap(a.shapeId), turned: a.turned || Math.abs(angle) > 2 };
  }

  /** Let go of a piece (drag, move or turn): it snaps where it was aimed. A press let go
   * (almost) where it started is a click to select it: the piece stays put, no snap. */
  release(a) {
    const s = this.level.get(a.shapeId), o = a.undoOriginal;
    const still = s && o && distance(s.cg, o.cg) < 0.12 && Math.abs(s.transform[0] - o.transform[0]) < 1e-6 && Math.abs(s.transform[1] - o.transform[1]) < 1e-6;
    if (still) { this.level.setShapeTransform(a.shapeId, o.transform); this.level.finishTransform(null, o); }
    else this.level.finishTransform(this.level.findSnap(a.shapeId), o);
  }

  /** A press on the handle let go without turning is a click: when the handle lies over
   * another piece, that piece is the one meant. True when it selected it. */
  handleClickThrough(a) {
    if (a.type !== 'turning' || a.turned) return false;
    const hit = this.shapeAt(a.at);
    if (!hit || hit.shape.id === a.shapeId) return false;
    this.level.finishTransform(null, a.undoOriginal);
    this.level.moveToTop(hit.shape.id);
    this.selected = hit.shape.id;
    return true;
  }

  tpRadius(base) { return Math.max(base, this.opts.tpRadius?.() ?? 0); }

  /** Topmost piece containing p: {shape, offset}. */
  shapeAt(p) {
    const shapes = [...this.level.shapes.values()].reverse();
    const s = shapes.find((sh) => sh.contains(p));
    return s ? { shape: s, offset: sub(p, s.position) } : null;
  }

  /** Nearest trigger point to p within maxDist: {shape, index, pt, dist}. */
  findTriggerPoint(p, maxDist, { shapeId = null, requireCanSliceFrom = true } = {}) {
    let best = null;
    const shapes = shapeId ? [this.level.get(shapeId)].filter(Boolean) : [...this.level.shapes.values()];
    for (const shape of shapes) {
      shape.triggerPoints.forEach((pt, index) => {
        const d = distance(pt, p);
        if (d <= maxDist && (!best || d < best.dist) && (!requireCanSliceFrom || shape.canSliceFrom(index))) {
          best = { shape, index, pt, dist: d };
        }
      });
    }
    return best;
  }

  /** The end point for a slice from `start` aimed at p (legacy findSecondSlicePoint). */
  findSecondSlicePoint(shapeId, startIndex, p) {
    const shape = this.level.get(shapeId);
    if (!shape) return null;
    let out = null, prev = 400;
    const from = shape.triggerPoints[startIndex];
    for (const ti of shape.sliceableFrom(startIndex)) {
      const to = shape.triggerPoints[ti];
      const diff = Math.abs(normPm180(lineAngle(from, p) - lineAngle(from, to)));
      const through = distance(from, p) / distance(from, to);
      if (ti !== startIndex && diff < C.SLICE_SNAP_MAX_ANGLE && diff < prev && through > C.SLICE_MIN_SLICE_THROUGH_FACTOR) {
        prev = diff;
        out = { shape, index: ti, pt: to };
      }
    }
    return out;
  }

  finishSlicing(a) {
    if (!a.from || !a.to) return;
    const shape = this.level.get(a.from.shape.id);
    if (shape && shape.canSlice(a.from.index, a.to.index)) this.level.slice(shape.id, a.from.index, a.to.index);
  }

  /** What the renderer highlights. */
  get view() {
    const a = this.action;
    switch (a.type) {
      case 'slicing':
        return { slicing: { shapeId: a.from?.shape.id, from: a.from?.index, to: a.to?.index ?? null, finger: a.finger }, active: a.from?.shape.id };
      case 'turning': {
        const h = this.handle();
        return { active: a.shapeId, lifted: a.shapeId, snap: a.snap ?? null, handle: h && { ...h, pos: this.pointers.get(a.pointer) ?? h.pos, active: true } };
      }
      case 'moving': case 'rotating': case 'dragging':
        return { active: a.shapeId, lifted: a.shapeId, snap: a.snap ?? null };
      default: {
        const h = this.handle();
        return h ? { handle: h } : {};
      }
    }
  }
}

export class MobileInput extends BaseInput {
  /** Pointer order: legacy ptr 0 is the first finger down, ptr 1 the second. */
  ptrIndex(id) { return [...this.pointers.keys()].indexOf(id); }

  down(id, p) {
    this.pointers.set(id, p);
    if (this.level.isModal) return;
    const a = this.action;
    const idx = this.ptrIndex(id);
    if (a.type === 'idle') {
      const h = idx === 0 && this.hitHandle(p);
      if (h) { this.startTurning(id, p, h); return; }
      const hit = this.shapeAt(p);
      if (!hit) { if (idx === 0) this.selected = null; return; }
      // Small pieces would be all grab zone: cap the radius by the piece size so a
      // finger in the middle drags it (the legacy radius made small pieces undraggable).
      const r = Math.min(this.tpRadius(C.TRIGGER_POINT_RADIUS), 0.2 * Math.sqrt(hit.shape.area));
      const tp = this.findTriggerPoint(p, r, { shapeId: hit.shape.id });
      if (tp) this.startSlicing(id, tp);
      else if (idx === 0) this.startMoving(id, p, hit.shape);
      else if (idx === 1) {
        const other = [...this.pointers.keys()].find((k) => k !== id);
        this.startRotating(id, other, hit.shape, hit.shape);
      }
    } else if (a.type === 'moving' && id !== a.pointer) {
      const cur = this.level.get(a.shapeId);
      if (cur) this.startRotating(a.pointer, id, cur, a.undoOriginal);
    } else if (a.type === 'slicing' && id !== a.pointer && a.from) {
      const cur = this.level.get(a.from.shape.id);
      if (cur) this.startRotating(a.pointer, id, cur, cur);
    }
  }

  move(id, p) {
    if (!this.pointers.has(id)) return;
    this.pointers.set(id, p);
    const a = this.action;
    if (this.level.isModal && a.type === 'idle') return;
    switch (a.type) {
      case 'idle': {
        if (this.ptrIndex(id) !== 0) return;
        const hit = this.shapeAt(p);
        const tp = hit
          ? this.findTriggerPoint(p, 12 * C.UNIT, { shapeId: hit.shape.id })
          : this.findTriggerPoint(p, this.tpRadius(C.TRIGGER_POINT_RADIUS));
        if (tp) this.startSlicing(id, tp);
        return;
      }
      case 'turning':
        if (id === a.pointer) this.moveTurning(a, p);
        return;
      case 'moving':
        if (id !== a.pointer) return;
        this.level.moveShape(a.shapeId, add(a.initialShapePos, sub(p, a.initialTouchPos)));
        this.action = { ...a, snap: this.level.findSnap(a.shapeId) }; // preview where it would land
        return;
      case 'rotating': {
        if (!a.pointers.includes(id)) return;
        const [oldA, oldB] = a.positions;
        const newA = this.pointers.get(a.pointers[0]), newB = this.pointers.get(a.pointers[1]);
        const angle = normPm180(lineAngle(newA, newB) - lineAngle(oldA, oldB));
        const d = sub(newA, oldA);
        const t = mul(mul(translation(d.x, d.y), rotationAround(angle, oldA)), a.intermediate.transform);
        this.level.setShapeTransform(a.shapeId, t);
        this.action = { ...a, snap: this.level.findSnap(a.shapeId) };
        return;
      }
      case 'slicing': {
        if (id !== a.pointer) return;
        const to = this.findSecondSlicePoint(a.from.shape.id, a.from.index, p);
        const prevTo = a.to;
        this.action = { ...a, to, finger: p };
        if (!to && !prevTo) {
          const hit = this.shapeAt(p);
          if (hit && hit.shape.id === a.from.shape.id) return; // still on the same piece
          const tp = this.findTriggerPoint(p, this.tpRadius(C.TRIGGER_POINT_RADIUS), { shapeId: hit?.shape.id ?? null });
          if (tp) this.startSlicing(id, tp);
        }
        return;
      }
    }
  }

  up(id, p) {
    if (p) this.pointers.set(id, p);
    const a = this.action;
    try {
      switch (a.type) {
        case 'moving': case 'turning':
          if (id === a.pointer) {
            this.action = Idle;
            if (this.handleClickThrough(a)) return;
            this.selected = a.shapeId;
            this.release(a);
          }
          return;
        case 'rotating': {
          if (!a.pointers.includes(id)) return;
          const shape = this.level.get(a.shapeId);
          const other = a.pointers.find((k) => k !== id);
          if (!shape || !this.pointers.has(other)) {
            this.action = Idle;
            if (shape) this.level.finishTransform(this.level.findSnap(a.shapeId), a.undoOriginal);
            return;
          }
          const op = this.pointers.get(other);
          this.action = {
            type: 'moving', pointer: other, shapeId: a.shapeId, initialTouchPos: op,
            initialShapePos: shape.position, undoOriginal: a.undoOriginal,
          };
          return;
        }
        case 'slicing':
          if (id === a.pointer) {
            this.action = Idle;
            this.finishSlicing(a);
          }
          return;
      }
    } finally {
      this.pointers.delete(id);
    }
  }

  cancel(id) { this.up(id); }

  startSlicing(pointer, tp) {
    this.selected = null;
    this.level.moveToTop(tp.shape.id);
    this.action = { type: 'slicing', pointer, from: { shape: this.level.get(tp.shape.id), index: tp.index }, to: null, finger: tp.pt };
  }

  startMoving(pointer, p, shape) {
    this.level.startMove(shape.id);
    this.action = {
      type: 'moving', pointer, shapeId: shape.id, initialTouchPos: p,
      initialShapePos: shape.position, undoOriginal: shape,
    };
  }

  /** pivot finger first, sweeping finger second. */
  startRotating(pivot, sweep, current, undoOriginal) {
    this.level.moveToTop(current.id);
    this.action = {
      type: 'rotating', pointers: [pivot, sweep], shapeId: current.id, intermediate: current, undoOriginal,
      positions: [this.pointers.get(pivot), this.pointers.get(sweep)],
    };
  }
}

export class DesktopInput extends BaseInput {
  down(id, p, button = 0) {
    this.pointers.set(id, p);
    if (this.level.isModal || this.action.type !== 'idle') return;
    if (button === 0) {
      const h = this.hitHandle(p);
      if (h) { this.startTurning(id, p, h); return; }
      // On a small piece the dots' radius would cover it all: cap it by the piece size (as
      // touch does), so pressing inside a small piece still drags it.
      const under = this.shapeAt(p);
      const R = this.tpRadius(C.TRIGGER_POINT_RADIUS_DESKTOP);
      // (a press right on a neighbour's dot, just across the edge, still cuts from it)
      const tp = this.findTriggerPoint(p, under ? Math.min(R, 0.2 * Math.sqrt(under.shape.area)) : R, { shapeId: under?.shape.id ?? null })
        ?? (under ? this.neighbourDot(p, R * 0.6, under.shape) : null);
      if (tp) this.selected = null;
      if (tp) {
        this.level.moveToTop(tp.shape.id);
        this.action = { type: 'slicing', pointer: id, from: { shape: tp.shape, index: tp.index }, to: null, finger: p };
        return;
      }
      const hit = this.shapeAt(p);
      if (hit) {
        this.level.startMove(hit.shape.id);
        this.action = { type: 'dragging', pointer: id, shapeId: hit.shape.id, offset: hit.offset, undoOriginal: hit.shape, snap: null };
      } else {
        this.selected = null;
        this.action = { type: 'slicing', pointer: id, from: null, to: null, finger: p };
      }
    } else if (button === 2) {
      const hit = this.shapeAt(p);
      if (!hit) return;
      this.level.startMove(hit.shape.id);
      const center = this.rotationCenter(hit.shape, p);
      this.action = {
        type: 'rotating', pointer: id, shapeId: hit.shape.id, center, startAngle: lineAngle(center, p),
        intermediate: hit.shape, undoOriginal: hit.shape, snap: null,
      };
    }
  }

  /** Legacy findRotationJoint: the piece's point resting on a hole corner farthest from the
   * grab point, else the centre of gravity. */
  rotationCenter(shape, grab) {
    const pv = this.level.puzzleMerged.vertices;
    let best = null;
    for (const tp of shape.triggerPoints) {
      if (pv.some((v) => distance(v, tp) < C.TRIGGER_ATTACHED_EPSILON) && (!best || distance(tp, grab) > distance(best, grab))) best = tp;
    }
    return best && distance(best, grab) > C.UNIT * 0.5 ? best : shape.cg;
  }

  /** Another piece's dot within r of p that lies on (or outside) the pressed piece's
   * outline: a dot hidden under the pressed piece does not count. */
  neighbourDot(p, r, shape) {
    const tp = this.findTriggerPoint(p, r);
    if (!tp || tp.shape.id === shape.id) return null;
    const d = tp.shape.triggerPoints[tp.index];
    if (!shape.contains(d)) return tp;
    const v = shape.vertices;
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length], dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((d.x - a.x) * dx + (d.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(a.x + dx * t - d.x, a.y + dy * t - d.y) < 0.02) return tp;
    }
    return null;
  }

  /** Mouse moving with no button down: what is under it (for the cursor and highlight). */
  hover(p) {
    this.hoverPos = p;
    if (this.action.type !== 'idle' || this.level.isModal) { this.hovered = null; return; }
    if (this.hitHandle(p)) { this.hovered = { handle: true }; return; }
    const under = this.shapeAt(p), R = this.tpRadius(C.TRIGGER_POINT_RADIUS_DESKTOP);
    const tp = this.findTriggerPoint(p, under ? Math.min(R, 0.2 * Math.sqrt(under.shape.area)) : R, { shapeId: under?.shape.id ?? null })
      ?? (under ? this.neighbourDot(p, R * 0.6, under.shape) : null);
    const hit = tp ? null : under;
    this.hovered = tp ? { tp: { shapeId: tp.shape.id, index: tp.index } } : hit ? { shapeId: hit.shape.id } : null;
    // With a mouse the turn handle follows the piece last pointed at, not only the last one
    // moved, so it shows up before anything is dragged. (A piece in the hole keeps it where it was.)
    const s = under?.shape ?? tp?.shape;
    if (s && !this.level.completed && !this.level.insidePuzzle(s)) this.selected = s.id;
  }

  /** CSS cursor for the canvas. */
  get cursor() {
    const a = this.action;
    if (a.type === 'dragging' || a.type === 'rotating' || a.type === 'turning') return 'grabbing';
    if (this.hovered?.handle) return 'grab';
    if (a.type === 'slicing') return 'crosshair';
    if (this.hovered?.tp) return 'crosshair';
    if (this.hovered?.shapeId) return 'grab';
    return 'default';
  }

  get view() {
    const v = super.view;
    if (this.action.type === 'idle' && this.hovered) return { ...v, hover: this.hovered };
    return v;
  }

  move(id, p) {
    if (!this.pointers.has(id)) { this.hover(p); return; }
    this.pointers.set(id, p);
    const a = this.action;
    if (id !== a.pointer) return;
    switch (a.type) {
      case 'turning':
        this.moveTurning(a, p);
        return;
      case 'dragging':
        this.level.moveShape(a.shapeId, sub(p, a.offset));
        this.action = { ...a, snap: this.level.findSnap(a.shapeId) };
        return;
      case 'rotating': {
        const angle = normPm180(lineAngle(a.center, p) - a.startAngle);
        this.level.setShapeTransform(a.shapeId, mul(rotationAround(angle, a.center), a.intermediate.transform));
        this.action = { ...a, snap: this.level.findSnap(a.shapeId) };
        return;
      }
      case 'slicing': {
        if (!a.from) {
          const tp = this.findTriggerPoint(p, this.tpRadius(C.SLICE_SNAP_RADIUS));
          this.action = { ...a, finger: p, from: tp ? { shape: tp.shape, index: tp.index } : null };
          return;
        }
        let from = a.from;
        const shape = this.level.get(from.shape.id);
        if (!shape) return;
        // Off the piece with no cut aimed yet: start over from the dot there. (A cut already
        // aimed stays: ending the drag on, or just past, the far dot is the normal case.)
        const aimed = this.findSecondSlicePoint(from.shape.id, from.index, p);
        if (!aimed && !shape.contains(p)) {
          const tp = this.findTriggerPoint(p, this.tpRadius(C.SLICE_SNAP_RADIUS));
          if (tp) from = { shape: tp.shape, index: tp.index };
        }
        this.action = { ...a, finger: p, from, to: this.findSecondSlicePoint(from.shape.id, from.index, p) };
        return;
      }
    }
  }

  up(id, p) {
    if (p) this.pointers.set(id, p);
    const a = this.action;
    this.pointers.delete(id);
    if (id !== a.pointer) return;
    this.action = Idle;
    if (this.handleClickThrough(a)) return;
    switch (a.type) {
      case 'dragging':
      case 'rotating':
      case 'turning':
        this.selected = a.shapeId;
        this.release(a);
        return;
      case 'slicing':
        this.finishSlicing(a);
    }
  }

  cancel(id) { this.up(id); }

  /** Wheel over a piece: rotate a step around its centre (sign: +1 ccw, -1 cw). While
   * dragging, the dragged piece turns around the mouse. */
  wheel(p, sign, stepDeg = 15) {
    const a = this.action;
    if (a.type === 'dragging') {
      const shape = this.level.get(a.shapeId);
      if (!shape) return;
      const at = this.pointers.get(a.pointer) ?? p;
      this.level.rotateShape(a.shapeId, sign * stepDeg, at);
      const turned = this.level.get(a.shapeId);
      this.action = { ...a, offset: sub(at, turned.position), snap: this.level.findSnap(a.shapeId) };
      return;
    }
    if (this.level.isModal || a.type !== 'idle') return;
    const hit = this.shapeAt(p);
    if (!hit) return;
    this.level.moveToTop(hit.shape.id);
    this.level.rotateShape(hit.shape.id, sign * stepDeg, hit.shape.cg);
    this.level.finishTransform(null, hit.shape);
  }

  /** Keyboard: returns true when handled. */
  key(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    const a = this.action;
    if (e.key === 'Escape' && a.type !== 'idle') {
      // Put back what is in hand: the piece where it was picked up, or no cut.
      if (a.type === 'dragging' || a.type === 'rotating' || a.type === 'turning') {
        this.level.setShapeTransform(a.shapeId, a.undoOriginal.transform);
        this.level.emit('MoveEnded');
      }
      this.action = Idle;
      this.pointers.clear();
      return true;
    }
    if (!ctrl && (e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E') && this.hoverPos) {
      this.wheel(this.pointers.get(this.action.pointer) ?? this.hoverPos, e.key.toLowerCase() === 'q' ? 1 : -1);
      return true;
    }
    if (ctrl && (e.key === 'z' || e.key === 'Z') && e.shiftKey) { this.level.redo(); return true; }
    if (ctrl && (e.key === 'z' || e.key === 'Z')) { this.level.undo(); return true; }
    if (ctrl && (e.key === 'y' || e.key === 'Y')) { this.level.redo(); return true; }
    return false;
  }
}
