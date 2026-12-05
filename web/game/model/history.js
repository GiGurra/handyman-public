// Undo/redo, from legacy model/History.scala (+ UndoStack/RedoStack).
//
// Events: {type: 'slice'|'merge'|'transform', prevShapes, newShapes, ...}. Moves and
// slices share one undo stack; undoSlice rewinds through the last slice.

export const Ev = {
  slice: (original, left, right) => ({ type: 'slice', original, left, right, prevShapes: [original], newShapes: [left, right] }),
  merge: (original, left, right) => ({ type: 'merge', original, left, right, prevShapes: [left, right], newShapes: [original] }),
  transform: (original, transformed) => ({ type: 'transform', original, transformed, prevShapes: [original], newShapes: [transformed] }),
};

export function reversed(e) {
  switch (e.type) {
    case 'slice': return Ev.merge(e.original, e.left, e.right);
    case 'merge': return Ev.slice(e.original, e.left, e.right);
    case 'transform': return Ev.transform(e.transformed, e.original);
  }
  throw new Error(`unknown event ${e.type}`);
}

export class History {
  constructor() { this.reset(); }

  reset() {
    this.raw = [];
    this.undoStack = []; // top = last
    this.redoStack = [];
  }

  add(e) {
    this.raw.push(e);
    this.undoStack.push(e);
    this.redoStack.length = 0;
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get canUndoSlice() { return this.undoStack.some((e) => e.type === 'slice'); }
  get nSlices() { return this.undoStack.filter((e) => e.type === 'slice').length; }

  /** The event undone (apply its reversal), or null. */
  undoLast() {
    const e = this.undoStack.pop();
    if (!e) return null;
    this.raw.push(reversed(e));
    this.redoStack.push(reversed(e));
    return e;
  }

  /**
   * Takes the last slice out of the undo stack, keeping every other move: only the moves
   * of its two halves (which the rejoin makes moot) go with it. Returns the slice, or
   * null. The caller rejoins the halves and records the redo with pushRedo().
   */
  takeLastSlice() {
    let k = -1;
    for (let i = this.undoStack.length - 1; i >= 0; i--) if (this.undoStack[i].type === 'slice') { k = i; break; }
    if (k < 0) return null;
    const s = this.undoStack[k];
    const halves = new Set([s.left.id, s.right.id]);
    const touches = (e) => e.newShapes.some((x) => halves.has(x.id)) || e.prevShapes.some((x) => halves.has(x.id));
    this.undoStack = [...this.undoStack.slice(0, k), ...this.undoStack.slice(k + 1).filter((e) => !touches(e))];
    return s;
  }

  /** Records an already-applied undo as redoable (e is what redo applies). */
  pushRedo(e) {
    this.raw.push(e);
    this.redoStack.push(e);
  }

  /** The event to redo (apply it as is), or null. */
  redoLast() {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.raw.push(e);
    this.undoStack.push(reversed(e));
    return e;
  }
}
