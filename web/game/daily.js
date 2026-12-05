// The daily floor: one generated puzzle per calendar day, the same for everyone.
// Results and the streak live in localStorage.

const KEY = 'handyman.daily';
const EPOCH = Date.UTC(2026, 10, 29); // daily #1 is 2026-11-29

/** Local calendar day number (days since 1970-01-01 in the player's time zone). */
export function dayOf(date = new Date()) {
  return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 864e5);
}
export const dailyNumber = (day) => day - EPOCH / 864e5 + 1;
export const FIRST_DAY = EPOCH / 864e5;

/** Earlier days that can still be played (the last week, newest first). */
export function pastDays(today, n = 7) {
  const out = [];
  for (let d = today - 1; d >= Math.max(FIRST_DAY, today - n); d--) out.push(d);
  return out;
}

/** Weekdays take 3 cuts, weekends 4. */
export function depthFor(day) {
  const weekday = (day + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
  return [4, 3, 3, 3, 3, 3, 4][weekday];
}

/** A well-mixed 32-bit seed for the day. */
export function seedFor(day) {
  let h = (day * 0x9e3779b1) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export const dailyKey = (day) => `daily:${day}`;
export const isDaily = (key) => !!key?.startsWith('daily:');
export const dayFromKey = (key) => +key.split(':')[1];

export class Daily {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.results = {}; // day -> { cuts, stars }
    try { this.results = JSON.parse(storage?.getItem(KEY) || '{}') ?? {}; } catch { /* none */ }
  }

  get(day) { return this.results[day] ?? null; }

  /** late: played on a later day (catching up); it does not count for streaks. */
  record(day, cuts, stars, { late = false, time = null } = {}) {
    const prev = this.get(day);
    const t = time != null ? Math.round(time) : null;
    const better = !prev || stars > prev.stars || (stars === prev.stars && cuts < prev.cuts)
      || (stars === prev.stars && cuts === prev.cuts && t != null && (prev.time == null || t < prev.time));
    if (better) {
      this.results[day] = { cuts, stars, ...(t != null ? { time: t } : {}), ...(late && (!prev || prev.late) ? { late: true } : {}) };
      try { this.storage?.setItem(KEY, JSON.stringify(this.results)); } catch { /* private mode */ }
    }
    return this.get(day);
  }

  /** The longest run of days in a row ever solved. */
  bestStreak() {
    const days = Object.keys(this.results).filter((d) => !this.results[d].late).map(Number).sort((a, b) => a - b);
    let best = 0, run = 0;
    days.forEach((d, i) => { run = i > 0 && d === days[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); });
    return best;
  }

  /** Days in a row solved, ending today (or yesterday, if today is still open). */
  streak(today) {
    const on = (d) => this.get(d) && !this.get(d).late;
    let d = on(today) ? today : today - 1, n = 0;
    while (on(d)) { n++; d--; }
    return n;
  }
}

/** The text a player shares after solving the daily floor. */
/** Seconds as m:ss. */
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function shareText(day, { cuts, stars, time }, par, streak) {
  const st = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  const lines = [`Handyman daily #${dailyNumber(day)}  ${st}`, `🪚 ${cuts} ${cuts === 1 ? 'cut' : 'cuts'} (par ${par})${time != null ? `  ⏱ ${clock(time)}` : ''}`];
  if (streak > 1) lines.push(`🔥 ${streak} days in a row`);
  return lines.join('\n');
}
