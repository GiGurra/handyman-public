// Moving progress between devices or sites, with no server: everything the game keeps is
// in localStorage under "handyman.*", and a progress code is those entries, packed.
//
//   exportCode(storage)          -> "HM1.<base64url JSON>"
//   importCode(code, storage)    merges it in; never lowers what is already there
//   a link ending in #import=<code> imports on start (the part after # never reaches
//   any server), so an old site can hand players over to a new one.

const PREFIX = 'HM1.';
const MAX_CODE = 400_000;

// What a code may carry, and how each entry merges with what this device already has.
const BEST = 'handyman.progress', DAILY = 'handyman.daily', COUNTS = 'handyman.counts', MINE = 'handyman.myFloors',
  SHIFT = 'handyman.shift', OLD_DONE = 'handyman.done', IN_PROGRESS = 'handyman.inProgress';
const SETTINGS = ['handyman.boldDots', 'handyman.haptics', 'handyman.heldOpacity', 'handyman.holeOutline', 'handyman.music', 'handyman.musicVolume', 'handyman.muted',
  'handyman.reduceMotion', 'handyman.sfxVolume', 'handyman.wood'];
const KEYS = [BEST, DAILY, COUNTS, MINE, SHIFT, OLD_DONE, IN_PROGRESS, ...SETTINGS];

const b64url = {
  enc: (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => { const b = s.replace(/-/g, '+').replace(/_/g, '/'); return decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))); },
};
const parse = (s, fallback) => { try { return s == null ? fallback : JSON.parse(s) ?? fallback; } catch { return fallback; } };
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** This device's progress as a code. */
export function exportCode(storage = globalThis.localStorage) {
  const data = {};
  for (const k of KEYS) {
    const v = storage?.getItem(k);
    if (v != null) data[k] = v;
  }
  return PREFIX + b64url.enc(JSON.stringify({ v: 1, data }));
}

/** The entries in a code; throws Error with a message for the player on anything wrong. */
export function decodeCode(code) {
  const s = String(code ?? '').trim().replace(/^.*#import=/, '').replace(/\s+/g, '');
  if (!s.startsWith(PREFIX) || s.length > MAX_CODE) throw new Error('That is not a Handyman progress code.');
  let j;
  try { j = JSON.parse(b64url.dec(s.slice(PREFIX.length))); } catch { throw new Error('That progress code is damaged (copied only part of it?).'); }
  if (!isObj(j) || j.v !== 1 || !isObj(j.data)) throw new Error('That progress code is from a newer or unknown version.');
  const data = {};
  for (const [k, v] of Object.entries(j.data)) if (KEYS.includes(k) && typeof v === 'string') data[k] = v;
  return data;
}

// The better of two daily results (as Daily.record ranks them); a result played on its day
// (not late) wins a tie.
function betterDaily(a, b) {
  if (!isObj(a)) return b; if (!isObj(b)) return a;
  const key = (r) => [-(r.stars ?? 0), r.cuts ?? 99, r.time ?? Infinity, r.late ? 1 : 0];
  const ka = key(a), kb = key(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? a : b;
  return a;
}

/** Merge one entry: mine (this device, may be null) with theirs (from the code). */
export function mergeEntry(key, mine, theirs) {
  switch (key) {
    case BEST: {
      const a = parse(mine, {}), b = parse(theirs, {}), best = { ...(a.best ?? {}) };
      for (const [f, s] of Object.entries(b.best ?? {})) if (Number.isFinite(s)) best[f] = Math.max(best[f] ?? 0, Math.min(3, s));
      return JSON.stringify({ best, unlockAll: !!(a.unlockAll || b.unlockAll) });
    }
    case DAILY: {
      const a = parse(mine, {}), b = parse(theirs, {}), out = { ...a };
      for (const [d, r] of Object.entries(b)) out[d] = betterDaily(out[d], r);
      return JSON.stringify(out);
    }
    case COUNTS: {
      const a = parse(mine, {}), b = parse(theirs, {}), out = { ...a };
      for (const [k, n] of Object.entries(b)) if (Number.isFinite(n)) out[k] = Math.max(out[k] ?? 0, n);
      return JSON.stringify(out);
    }
    case MINE: {
      const a = parse(mine, []), b = parse(theirs, []);
      return JSON.stringify([...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])].filter((c) => typeof c === 'string').slice(0, 40));
    }
    case SHIFT: {
      const a = parse(mine, {}), b = parse(theirs, {});
      const bests = [a.best, b.best].filter(Number.isFinite);
      const out = { ...a };
      if (bests.length) out.best = Math.min(...bests);
      return JSON.stringify(out);
    }
    case OLD_DONE: {
      const a = parse(mine, []), b = parse(theirs, []);
      return JSON.stringify([...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])]);
    }
    default: // settings and the half-done level: only where this device has none yet
      return mine ?? theirs;
  }
}

/** Merge a code into storage. Returns a short summary for the player. */
export function importCode(code, storage = globalThis.localStorage) {
  const data = decodeCode(code);
  // A code from before stars existed carries only the done list: count those as one star.
  if (data[OLD_DONE] && !data[BEST]) {
    const best = {};
    for (const f of parse(data[OLD_DONE], [])) if (typeof f === 'string') best[f] = 1;
    data[BEST] = JSON.stringify({ best });
  }
  for (const [k, v] of Object.entries(data)) {
    const merged = mergeEntry(k, storage.getItem(k), v);
    if (merged != null) storage.setItem(k, merged);
  }
  const best = parse(data[BEST], {}).best ?? {};
  const floors = Object.values(best).filter((s) => s > 0).length;
  const stars = Object.values(best).reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
  const dailies = Object.keys(parse(data[DAILY], {})).length;
  return { floors, stars, dailies };
}

/** On start: a link ending in #import=<code> imports it (then the code leaves the address). */
export function importFromLink(storage = globalThis.localStorage) {
  const m = /#import=([^&]+)/.exec(globalThis.location?.hash ?? '');
  if (!m) return null;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* */ }
  try { return { ok: true, ...importCode(m[1], storage) }; } catch (e) { return { ok: false, error: e.message }; }
}

// Runs as this module loads, before the game reads storage (main.js imports it first).
export const linkImport = importFromLink();
