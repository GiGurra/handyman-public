// Level, from legacy model/Level.scala: the pieces, the hole (puzzle), history, timed
// transitions (activities) and events.
//
// Time is driven from outside: update(dtMs). Nothing reads a clock, so tests step it.
// Events are pushed to level.events (strings, as legacy Level.Event names) and the
// consumer (audio, UI) drains them each frame with takeEvents().

import { C } from './constants.js';
import { distance, swingOut, lerpPt } from './geom.js';
import { Polygon } from './polygon.js';
import { mergeAll } from './shape.js';
import { History, Ev, reversed } from './history.js';
import { Snapper } from './snapper.js';

/** A synchronous task: then(cb) runs cb when done; cb may return another Task to chain. */
export class Task {
  constructor() { this.done = false; this.cbs = []; }
  static resolved() { const t = new Task(); t.done = true; return t; }
  resolve() {
    if (this.done) return;
    this.done = true;
    for (const cb of this.cbs.splice(0)) cb();
  }
  then(cb) {
    const out = new Task();
    const run = () => {
      const r = cb?.();
      if (r instanceof Task) r.then(() => out.resolve());
      else out.resolve();
    };
    if (this.done) run();
    else this.cbs.push(run);
    return out;
  }
}

/** A timed transition. modal: blocks input while running. */
export class Activity extends Task {
  constructor(kind, durationMs, { modal = true, update, end } = {}) {
    super();
    this.kind = kind;
    this.duration = Math.max(0, durationMs);
    this.elapsed = 0;
    this.modal = modal;
    this._update = update;
    this._end = end;
  }
  get progress() { return this.duration > 0 ? Math.min(1, this.elapsed / this.duration) : 1; }
  step(dt) {
    this.elapsed += dt;
    this._update?.(this.progress, this);
    if (this.elapsed >= this.duration) {
      this._end?.(this);
      this.resolve();
      return true;
    }
    return false;
  }
}

/** p lies within d of the outline's edges (segments, not their lines). */
function nearEdge(v, p, d) {
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
    if (Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) < d) return true;
  }
  return false;
}

export class Level {
  /** shapes, puzzle: [Shape]; floorMaterial: the JSON material object. */
  constructor(id, shapes, puzzle, floorMaterial) {
    if (!puzzle.length) throw new Error('Puzzle is empty');
    this.id = id;
    this.shapes = new Map(shapes.map((s) => [s.id, s])); // insertion order: last is on top
    this.originalShapes = shapes.slice();
    this.puzzleSource = puzzle;
    this.floorMaterial = floorMaterial;
    this.puzzleMerged = mergeAll(puzzle).trimmed();
    this.puzzleGrown = this.puzzleMerged.pad(C.PUZZLE_GROW_INSIDE_TEST_PADDING);
    const all = [...shapes.flatMap((s) => s.vertices), ...this.puzzleMerged.vertices];
    this.bounds = new Polygon(all.length >= 3 ? all : [...all, ...all, ...all]).bounds;
    this.history = new History();
    this.snapper = new Snapper(this);
    this.activities = [];
    this.events = [];
    this.completed = false;
  }

  get center() { return { x: this.bounds.x + this.bounds.width / 2, y: this.bounds.y + this.bounds.height / 2 }; }
  get numSlices() { return this.history.nSlices + (this.earlierSlices ?? 0); }
  get canUndo() { return this.history.canUndo; }
  get canRedo() { return this.history.canRedo; }
  get canUndoSlice() { return this.history.canUndoSlice; }
  get isModal() { return this.activities.some((a) => a.modal); }
  get busy() { return this.activities.length > 0; }

  emit(e) { this.events.push(e); }
  takeEvents() { return this.events.splice(0); }

  update(dtMs) {
    // Activities added while stepping start next frame.
    const running = this.activities.slice();
    for (const a of running) {
      if (a.step(dtMs)) this.activities.splice(this.activities.indexOf(a), 1);
    }
  }

  /** Runs every activity to its end (tests, skip). */
  settle(maxSteps = 10000) {
    for (let i = 0; i < maxSteps && this.activities.length; i++) this.update(1000);
  }

  execute(a) {
    this.activities.push(a);
    return a;
  }

  reset() {
    this.earlierSlices = 0;
    this.shapes = new Map(this.originalShapes.map((s) => [s.id, s]));
    this.activities = [];
    this.history.reset();
    this.completed = false;
    this.emit('Reset');
  }

  // ---- shape table ----

  get(id) { return id === this.puzzleMerged.id ? this.puzzleMerged : this.shapes.get(id) ?? null; }
  add(shape) { this.shapes.delete(shape.id); this.shapes.set(shape.id, shape); }
  remove(id) {
    const s = this.shapes.get(id) ?? null;
    this.shapes.delete(id);
    return s;
  }
  /** Replaces a shape in place (keeps its stacking order). */
  replace(shape) {
    if (this.shapes.has(shape.id)) this.shapes.set(shape.id, shape);
  }
  moveToTop(id) { const s = this.remove(id); if (s) this.add(s); }
  startMove(id) { this.moveToTop(id); this.emit('MoveStarted'); }

  moveShape(id, pos) { const s = this.shapes.get(id); if (s) this.replace(s.move(pos)); }
  setShapeTransform(id, t) { const s = this.shapes.get(id); if (s) this.replace(s.with({ transform: t })); }
  rotateShape(id, degrees, joint) { const s = this.shapes.get(id); if (s) this.replace(s.rotate(degrees, joint)); }

  // ---- rules ----

  insidePuzzle(shape) { return this.puzzleGrown.containsShape(shape); }

  /** All pieces inside the hole and none overlapping (legacy levelComplete). */
  isComplete(shapes = [...this.shapes.values()]) {
    const shrunk = shapes.map((s) => s.pad(-C.COMPLETE_SHRINK));
    if (!shapes.every((s) => this.insidePuzzle(s))) return false;
    for (let i = 0; i < shrunk.length; i++) {
      for (let j = i + 1; j < shrunk.length; j++) if (shrunk[i].overlapsStrictly(shrunk[j])) return false;
    }
    return this.covered(shapes);
  }

  /** Every bit of the hole lies under some piece (sampled on a fine grid, a hair inside
   * the hole's edge). Overlapping pieces always leave a gap somewhere, since the pieces
   * add up to the hole's area, so this catches overlaps the edge tests cannot see
   * (pieces stacked along a shared line). */
  covered(shapes) {
    const hole = this.puzzleMerged, b = hole.bounds;
    const inner = (this._innerHole ??= hole.pad(-0.03));
    const step = Math.max(0.08, Math.sqrt(hole.area) / 60);
    for (let y = b.y + step / 2; y < b.y + b.height; y += step) {
      for (let x = b.x + step / 2; x < b.x + b.width; x += step) {
        const p = { x, y };
        // (a point right on a seam between two pieces counts as covered)
        if (inner.contains(p) && !shapes.some((s) => s.contains(p) || nearEdge(s.vertices, p, 0.01))) return false;
      }
    }
    return true;
  }

  checkComplete() {
    if (!this.completed && this.isComplete()) {
      this.completed = true;
      this.emit('Completed');
    }
  }

  samePositions(a, b) {
    const eps = Math.max(this.puzzleMerged.bounds.width, this.puzzleMerged.bounds.height) * C.NON_ZERO_DISTANCE;
    const ta = a.triggerPoints, tb = b.triggerPoints;
    return ta.length === tb.length && ta.every((p, i) => distance(p, tb[i]) < eps);
  }

  movingShapes(pairs, ms, kind = 'move') {
    return new Activity(kind, ms, {
      update: (p) => {
        const k = swingOut(p);
        for (const [from, to] of pairs) this.replace(from.interpolate(k, to.transform));
      },
      end: () => { for (const [, to] of pairs) this.replace(to); },
    });
  }

  // ---- actions ----

  findSnap(id) { return this.snapper.findSnap(id); }

  /** A drag/rotate ended: snap (animated), record history, check completion. */
  finishTransform(snap, originalShape) {
    const id = originalShape.id;
    let result = this.get(id);
    let task = Task.resolved();
    const source = snap && this.get(snap.sourceShape);
    const target = snap && this.get(snap.targetShape);
    if (source && target) {
      const snapped = this.snapper.calcSnappedShape(snap, source, target);
      const before = source.triggerPoints[snap.sourcePoint];
      const after = snapped.triggerPoints[snap.sourcePoint];
      const actually = !!snap.rotation || distance(before, after) > C.SNAP_DETECT_EPSILON;
      task = this.execute(this.movingShapes([[source, snapped]], C.SNAP_ANIMATION_MS, 'snap')).then(() => {
        if (actually) this.emit('Snapped');
        this.checkComplete();
      });
      result = snapped;
    } else if (result && this.mostlyOffScreen(result)) {
      // Dropped (nearly) off screen: it glides back to its place in the starting plank.
      const home = result.with({ transform: this.homeTransform(result).slice() });
      task = this.execute(this.movingShapes([[result, home]], C.RETURN_ANIMATION_MS, 'return')).then(() => {
        this.emit('Returned');
      });
      result = home;
    } else {
      this.emit('MoveEnded');
      this.checkComplete();
    }
    if (result && !this.samePositions(result, originalShape)) this.history.add(Ev.transform(originalShape, result));
    return task;
  }

  /** Less than RETURN_VISIBLE_FRACTION of the piece lies in playArea (set by the view). */
  mostlyOffScreen(shape) {
    if (!this.playArea) return false;
    return visibleFraction(shape.vertices, this.playArea) < C.RETURN_VISIBLE_FRACTION;
  }

  /** Where a piece sat in the starting plank. Every piece keeps its plank's local
   * coordinates (slicing never changes them), so the plank's transform puts it back. */
  homeTransform(shape) {
    const c = shape.woe.cg;
    const plank = this.originalShapes.find((o) => o.woe.contains(c)) ?? this.originalShapes[0];
    return plank.transform;
  }

  /** Slices piece id from trigger point i1 to i2: the saw runs, then the halves spread. */
  slice(id, i1, i2) {
    const original = this.shapes.get(id);
    if (!original) throw new Error(`no shape ${id}`);
    const [left, right] = original.slice(i1, i2);
    const spread = (s, from) => {
      const d = { x: (s.cg.x - from.cg.x) * C.SLICE_SPREAD_FACTOR, y: (s.cg.y - from.cg.y) * C.SLICE_SPREAD_FACTOR };
      return s.translate(d);
    };
    const leftFinish = this.insidePuzzle(left) ? left : spread(left, right);
    const rightFinish = this.insidePuzzle(right) ? right : spread(right, left);
    const from = original.triggerPoints[i1], to = original.triggerPoints[i2];
    this.emit('Sliced');
    const saw = new Activity('slicing', distance(from, to) * C.SLICING_MS_PER_UNIT, {
      update: (p, a) => { a.pos = lerpPt(from, to, p); },
    });
    Object.assign(saw, { shapeId: id, from, to, pos: from });
    return this.execute(saw).then(() => {
      this.remove(id);
      this.add(left);
      this.add(right);
      return this.execute(this.movingShapes([[left, leftFinish], [right, rightFinish]], C.SLICE_SPREAD_ANIMATION_MS, 'spread'));
    }).then(() => {
      this.history.add(Ev.slice(original, leftFinish, rightFinish));
      this.emit('EndSlice');
      this.checkComplete();
    });
  }

  /** Reverts one event, animated: pieces glide back, then are swapped for the old ones. */
  animateRevert(e, done) {
    const target = e.type === 'slice' ? e.original.transform : e.prevShapes[0].transform;
    const pairs = e.newShapes.map((s) => this.get(s.id)).filter(Boolean).map((s) => [s, s.with({ transform: target })]);
    return this.execute(this.movingShapes(pairs, C.UNDO_REDO_ANIMATION_MS, 'undo')).then(() => {
      for (const s of e.newShapes) this.remove(s.id);
      for (const s of e.prevShapes) this.add(s);
      this.completed = false;
      this.emit(done);
    });
  }

  /** Instantly applies an event's reversal (rewinding through moves). */
  revertNow(e) {
    for (const s of e.newShapes) this.remove(s.id);
    for (const s of e.prevShapes) this.add(s);
  }

  undo() {
    if (this.isModal) return Task.resolved();
    const e = this.history.undoLast();
    if (!e) return Task.resolved();
    this.emit(e.type === 'slice' ? 'UndoSliceStarted' : 'UndoStarted');
    return this.animateRevert(e, e.type === 'slice' ? 'UndoSliceEnded' : 'UndoEnded');
  }

  /**
   * Undoes only the last cut: its two halves rejoin where the bigger half lies now (the
   * smaller one glides over to it). Every other move stays, and stays undoable.
   */
  undoSlice() {
    if (this.isModal) return Task.resolved();
    const s = this.history.takeLastSlice();
    if (!s) return Task.resolved();
    const l = this.get(s.left.id), r = this.get(s.right.id);
    // Both halves live in the original's local space, so the original placed with the
    // bigger half's transform lines up with that half exactly.
    const keep = l.area >= r.area ? l : r;
    const rejoined = s.original.with({ transform: keep.transform.slice() });
    this.history.pushRedo(Ev.merge(rejoined, l, r)); // redo: remove rejoined, add l and r back
    this.emit('UndoSliceStarted');
    const pairs = [l, r].map((x) => [x, x.with({ transform: rejoined.transform })]);
    return this.execute(this.movingShapes(pairs, C.UNDO_REDO_ANIMATION_MS, 'undo')).then(() => {
      this.remove(l.id);
      this.remove(r.id);
      this.add(rejoined);
      this.completed = false;
      this.emit('UndoSliceEnded');
    });
  }

  redo() {
    if (this.isModal) return Task.resolved();
    const e = this.history.redoLast();
    if (!e) return Task.resolved();
    // The redo stack holds the reversal of what was undone: its newShapes are on the
    // board now and leave; its prevShapes come back, gliding from where those were.
    const start = e.type === 'merge' ? e.original.transform : e.newShapes[0].transform;
    for (const s of e.newShapes) this.remove(s.id);
    const pairs = e.prevShapes.map((s) => {
      const from = s.with({ transform: start });
      this.add(from);
      return [from, s];
    });
    this.emit('RedoStarted');
    return this.execute(this.movingShapes(pairs, C.UNDO_REDO_ANIMATION_MS, 'redo')).then(() => {
      this.emit('RedoEnded');
      this.checkComplete();
    });
  }
}

export { reversed };

/** Fraction of a polygon's area inside an axis-aligned rect {x, y, width, height}. */
export function visibleFraction(pts, r) {
  const area = (p) => {
    let s = 0;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; }
    return Math.abs(s) / 2;
  };
  const total = area(pts);
  if (total === 0) return 1;
  // Sutherland-Hodgman against the four sides.
  const clip = (poly, inside, cut) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    return out;
  };
  const atX = (x) => (a, b) => ({ x, y: a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) });
  const atY = (y) => (a, b) => ({ x: a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y), y });
  let p = pts;
  p = clip(p, (q) => q.x >= r.x, atX(r.x));
  if (p.length) p = clip(p, (q) => q.x <= r.x + r.width, atX(r.x + r.width));
  if (p.length) p = clip(p, (q) => q.y >= r.y, atY(r.y));
  if (p.length) p = clip(p, (q) => q.y <= r.y + r.height, atY(r.y + r.height));
  return p.length < 3 ? 0 : area(p) / total;
}
