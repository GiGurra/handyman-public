// Progress: best stars per level, chapter unlocking. Stored in localStorage.
//
// Par is the number of cuts the level's own solution takes. Three stars: par or better,
// without a hint. Two: one cut over par, or par with a hint. One: solved.

const KEY = 'handyman.progress';
const OLD_DONE_KEY = 'handyman.done';

export const par = (level) => Math.max(0, level.puzzleSource.length - level.originalShapes.length);

export function starsFor(cuts, parCuts, hinted) {
  if (cuts <= parCuts && !hinted) return 3;
  if (cuts <= parCuts + 1) return 2;
  return 1;
}

export class Progress {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.best = {}; // file -> stars
    this.unlockAll = false;
    try {
      const j = JSON.parse(storage?.getItem(KEY) || 'null');
      if (j) { this.best = j.best ?? {}; this.unlockAll = !!j.unlockAll; }
      else {
        // Before stars there was only a done list: count those as one star.
        for (const f of JSON.parse(storage?.getItem(OLD_DONE_KEY) || '[]')) this.best[f] = 1;
      }
    } catch { /* no storage */ }
  }

  save() {
    try { this.storage?.setItem(KEY, JSON.stringify({ best: this.best, unlockAll: this.unlockAll })); } catch { /* private mode */ }
  }

  stars(file) { return this.best[file] ?? 0; }
  done(file) { return this.stars(file) > 0; }

  /** Records a result; returns { stars, previous, improved }. */
  record(file, stars) {
    const previous = this.stars(file);
    if (stars > previous) { this.best[file] = stars; this.save(); }
    return { stars, previous, improved: stars > previous };
  }

  total(files) { return files.reduce((s, f) => s + this.stars(f), 0); }
  count(files) { return files.filter((f) => this.done(f)).length; }

  /** A chapter opens when the one before it is at least half solved (the tutorial: all).
   *  It never closes again: one with a solved floor stays open, so reordering the chapters
   *  (or moving floors between them) locks no one out of where they have been. */
  unlocked(groups, id) {
    if (this.unlockAll) return true;
    const i = groups.findIndex((g) => g.id === id);
    if (i <= 0 || groups[i].always || this.count(groups[i].levels) > 0) return true;
    const prev = groups[i - 1];
    if (!this.unlocked(groups, prev.id)) return false;
    const need = prev.id === 'tutorials' ? prev.levels.length : Math.ceil(prev.levels.length / 2);
    return this.count(prev.levels) >= need;
  }

  /** How many more levels of the previous chapter open this one. */
  missing(groups, id) {
    const i = groups.findIndex((g) => g.id === id);
    if (i <= 0 || this.count(groups[i].levels) > 0) return 0;
    const prev = groups[i - 1];
    const need = prev.id === 'tutorials' ? prev.levels.length : Math.ceil(prev.levels.length / 2);
    return Math.max(0, need - this.count(prev.levels));
  }

  setUnlockAll(v) { this.unlockAll = v; this.save(); }

  reset() { this.best = {}; this.save(); }
}
