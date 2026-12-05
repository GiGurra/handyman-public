// Badges: small goals beside the levels. Most are read straight from progress; a few
// counters (random floors, floors made, floors beaten under par) live in localStorage.

const KEY = 'handyman.counts';

export const BADGES = [
  { id: 'first', name: 'First floor', note: 'Fix a floor', test: (f) => f.fixed >= 1 },
  { id: 'apprentice', name: 'Apprentice', note: 'Finish the tutorial', test: (f) => f.tutorialDone },
  { id: 'ten', name: 'Ten floors', note: 'Fix 10 floors', test: (f) => f.fixed >= 10 },
  { id: 'clean', name: 'Clean cuts', note: '10 floors with three stars', test: (f) => f.three >= 10 },
  { id: 'chapter', name: 'Whole chapter', note: 'Fix every floor of a chapter', test: (f) => f.chaptersDone >= 1 },
  { id: 'thrifty', name: 'Thrifty', note: 'Beat a par', test: (f) => f.underPar >= 1 },
  { id: 'quick', name: 'Quick hands', note: 'Fix a floor in under 30 seconds', test: (f) => f.quick >= 1 },
  { id: 'daily3', name: 'Regular', note: 'Daily floors 3 days in a row', test: (f) => f.bestStreak >= 3 },
  { id: 'daily7', name: 'Every day', note: 'Daily floors 7 days in a row', test: (f) => f.bestStreak >= 7 },
  { id: 'random', name: 'Odd jobs', note: 'Fix 5 random floors', test: (f) => f.randoms >= 5 },
  { id: 'maker', name: 'Floor maker', note: 'Make a floor of your own', test: (f) => f.made >= 1 },
  { id: 'fifty', name: 'Fifty floors', note: 'Fix 50 floors', test: (f) => f.fixed >= 50 },
  { id: 'master', name: 'Master', note: 'Every level with three stars', test: (f) => f.total > 0 && f.three >= f.total },
];

export class Counts {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.c = {};
    try { this.c = JSON.parse(storage?.getItem(KEY) || '{}') ?? {}; } catch { /* none */ }
  }
  get(k) { return this.c[k] ?? 0; }
  add(k, n = 1) {
    this.c[k] = this.get(k) + n;
    try { this.storage?.setItem(KEY, JSON.stringify(this.c)); } catch { /* private mode */ }
  }
}

/** Ids of the badges these facts earn. */
export const earned = (facts) => BADGES.filter((b) => b.test(facts)).map((b) => b.id);
