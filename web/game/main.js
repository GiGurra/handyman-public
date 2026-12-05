// Handyman: boots the page, owns the screen flow and the frame loop.

import { h, render } from 'preact';
// First: a #import=<code> link must land in storage before anything reads it.
import { linkImport, exportCode, importCode } from './transfer.js';
import { levelFromJSON, shapeFromJSON, shapeToJSON } from './model/loader.js';
import { MobileInput, DesktopInput, handleFor } from './input/input.js';
import { Camera } from './view/camera.js';
import { Renderer, WOODS, FLOORS } from './view/render.js';
import { Audio } from './audio.js';
import { Music } from './music.js';
import { Coach } from './coach.js';
import { Attract } from './attract.js';
import { BADGES, Counts, earned } from './badges.js';
import { TUTOR } from './tutor.js';
import { isTutorial, isRandom, isShared, isGenerated, newRandomKey, RANDOM_KINDS, generatedLevel, isShift, shiftKey, shiftPart, SHIFT_DEPTHS } from './keys.js';
import { sawingLevel, makeFloor, encodeFloor, decodeFloor } from './maker.js';
import { PLANKS } from './model/puzzlegen.js';
import { Progress, par, starsFor } from './progress.js';
import { Daily, dayOf, dailyNumber, dailyKey, isDaily, dayFromKey, shareText, pastDays } from './daily.js';
import { html, Menu, LevelSelect, Hud, Completed, Settings, RandomPick, MakerHud } from './ui.js';

const canvas = document.getElementById('view');
const root = document.getElementById('ui');
const audio = new Audio();
const music = new Music(audio);
/** Audio starts only from a user gesture: every gesture handler calls this first. */
const coach = new Coach();
coach.handleOf = (s) => handleFor(s, (S.lastPointer === 'mouse' ? desktop : mobile).handleGap(), S.level?.playArea);
const unlock = () => { audio.unlock(); music.unlock(); };
// Browsers let a page start sound only after the player's first tap, click or key, except
// where they trust the site (Chrome: an app installed on Android, or a site often played on
// desktop). So: try once at start (music begins at once where that's allowed), and let the
// first interaction anywhere start it otherwise, not only on the UI's buttons.
const firstGesture = () => {
  unlock();
  if (audio.ctx?.state === 'running') for (const t of ['pointerdown', 'pointerup', 'keydown', 'touchend']) removeEventListener(t, firstGesture, true);
};
for (const t of ['pointerdown', 'pointerup', 'keydown', 'touchend']) addEventListener(t, firstGesture, true);
// Never in the way: if this fails or the browser says no, the first interaction starts it.
function tryAutoplay() {
  try {
    if (navigator.getAutoplayPolicy?.('audiocontext') === 'disallowed') return;
    audio.unlock(); // the context starts running only where the browser allows sound now
    setTimeout(() => { try { if (audio.ctx?.state === 'running') music.unlock(); } catch { /* the first tap will */ } }, 250);
  } catch { /* the first tap will */ }
}


const S = {
  screen: 'menu', // menu | levels | play
  groups: [],
  order: [], // every level file, in play order
  json: new Map(), // file -> level JSON
  previews: new Map(), // file -> Level (for drawings)
  progress: new Progress(),
  version: '',
  daily: new Daily(),
  result: null, // { stars, previous, improved } of the level just fixed
  file: null,
  level: null,
  showCompleted: false,
  lastPointer: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse',
  hudKey: '',
  dirty: true,
  camKey: '',
  drawnAt: 0,
};

let renderer = null;
let cam = null;
const mobile = new MobileInput(null, { tpRadius: () => (cam ? cam.worldLen(26) : 0) });
const desktop = new DesktopInput(null, { tpRadius: () => (cam ? cam.worldLen(12) : 0) });

async function loadLevels() {
  const index = await (await fetch('levels/index.json')).json();
  S.groups = index.groups;
  S.order = index.groups.flatMap((g) => g.levels);
  await Promise.all(S.order.map(async (f) => {
    const j = await (await fetch(`levels/${f}`)).json();
    S.json.set(f, j);
    try { S.previews.set(f, levelFromJSON(f, j)); } catch (e) { console.error('level', f, e); }
  }));
}

const groupOf = (file) => S.groups.find((g) => g.levels.includes(file));

function levelTitle(file) {
  if (isRandom(file)) return 'Random floor';
  if (isShift(file)) return `Shift ${shiftPart(file).i + 1}/${SHIFT_DEPTHS.length}`;
  if (isShared(file)) return S.maker?.code && file === `shared:${S.maker.code}` ? 'Your floor' : 'Shared floor';
  if (isDaily(file)) return `Daily floor #${dailyNumber(dayFromKey(file))}`;
  const g = S.groups.find((x) => x.levels.includes(file));
  if (!g) return '';
  return g.levels.length === 1 ? g.title : `${g.title} ${g.levels.indexOf(file) + 1}`;
}

// A level left half done comes back as it was (pieces and cut count; not the undo history).
const SAVE_KEY = 'handyman.inProgress';
const loadSaved = () => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; } };
function saveInProgress(L) {
  try {
    if (!L) localStorage.removeItem(SAVE_KEY);
    else if (L.completed || (L.numSlices + L.history.undoStack.length === 0 && !S.resumedWork && !S.timeCarried)) {
      if (loadSaved()?.file === S.file) localStorage.removeItem(SAVE_KEY); // (never another floor's save)
    }
    else localStorage.setItem(SAVE_KEY, JSON.stringify({ file: S.file, startedDay: S.startedDay, time: S.playTime ?? 0, slices: L.numSlices, hints: coach.hintsUsed, shapes: [...L.shapes.values()].map(shapeToJSON) }));
  } catch { /* private mode */ }
}

function startLevel(file, { fresh = false, keepTime = false } = {}) {
  if (!isShift(file) && shiftStore().run) { const { best } = shiftStore(); saveShift(best != null ? { best } : {}); } // (a shift is played in one go)
  S.startedDay = dayOf();
  S.resumedWork = false;
  if (!keepTime) S.playTime = 0; // (a restart keeps the clock running: time on the floor)
  S.timeCarried = keepTime && S.playTime > 0; // (so leaving before a move still keeps that time)
  S.file = file;
  S.level = isShared(file) ? decodeFloor(file.slice(7)) : isGenerated(file) ? generatedLevel(file) : levelFromJSON(file, S.json.get(file));
  const saved = loadSaved();
  let resumed = null;
  if (saved?.file === file && !fresh) {
    try {
      S.level.shapes = new Map(saved.shapes.map((j) => { const sh = shapeFromJSON(j); return [sh.id, sh]; }));
      S.level.earlierSlices = saved.slices;
      resumed = saved;
      S.resumedWork = true;
      S.startedDay = saved.startedDay ?? S.startedDay; // a daily begun before midnight stays on time
      S.playTime = saved.time ?? 0;
    } catch { S.level.reset(); }
  } else if (fresh && saved?.file === file) saveInProgress(null);
  S.showCompleted = false;
  S.hintAsked = false;
  S.hintArmed = 0;
  S.resetArmed = 0;
  if (renderer) {
    renderer.fadeIn();
    renderer.floorLook = isShared(file) ? (Object.hasOwn(FLOORS, S.level.floorLook ?? '') ? S.level.floorLook : 'oak') : isDaily(file) ? 'parquet' : isRandom(file) ? 'oak' : S.groups.find((g) => g.levels.includes(file))?.floor ?? 'oak';
  }
  S.screen = 'play';
  mobile.setLevel(S.level);
  coach.setLevel(S.level, { auto: isTutorial(file) });
  if (resumed) coach.hintsUsed = resumed.hints ?? 0;
  if (hinted().includes(file)) coach.hintsUsed = Math.max(coach.hintsUsed, 1);
  desktop.setLevel(S.level);
  ui();
}

// A shift: 8 generated floors in a row, harder as it goes; the total time is the score.
const SHIFT_KEY = 'handyman.shift'; // { run: {seed, total, upTo}, best }
const shiftStore = () => { try { return JSON.parse(localStorage.getItem(SHIFT_KEY) || '{}') ?? {}; } catch { return {}; } };
const saveShift = (v) => { try { localStorage.setItem(SHIFT_KEY, JSON.stringify(v)); } catch { /* private mode */ } };
function startShift() {
  const seed = (Math.random() * 2 ** 31) >>> 0;
  saveShift({ ...shiftStore(), run: { seed, total: 0, upTo: 0 } });
  startLevel(shiftKey(seed, 0), { fresh: true });
}
/** Adds a finished floor's time to the run; at the end, the best shift. */
function shiftDone(file, time) {
  const p = shiftPart(file), st = shiftStore();
  if (st.run?.seed !== p.seed) return null; // a floor of a finished or other shift: not a run
  const run = st.run;
  if (p.i >= run.upTo) { run.total += time; run.upTo = p.i + 1; } // (a replayed floor counts once)
  const last = p.i + 1 >= SHIFT_DEPTHS.length;
  const out = { i: p.i, n: SHIFT_DEPTHS.length, total: run.total, last };
  if (last) {
    out.best = st.best ?? null;
    out.newBest = st.best == null || run.total < st.best;
    saveShift({ best: out.newBest ? run.total : st.best });
  } else saveShift({ ...st, run });
  return out;
}

function nextLevel() {
  if (isRandom(S.file)) { const [, , d, kind] = S.file.split(':'); return newRandomKey(+d, kind); }
  if (isShift(S.file)) { const p = shiftPart(S.file); return p.i + 1 < SHIFT_DEPTHS.length ? shiftKey(p.seed, p.i + 1) : null; }
  if (isDaily(S.file) || isShared(S.file)) return null;
  const i = S.order.indexOf(S.file);
  const P = S.progress, open = (f) => P.unlocked(S.groups, S.groups.find((g) => g.levels.includes(f))?.id);
  const after = S.order.slice(i + 1);
  // The next one along if its chapter is open, else the first unsolved open one.
  if (after.length && open(after[0])) return after[0];
  return S.order.find((f) => f !== S.file && open(f) && !P.done(f)) ?? null;
}

function hint() {
  const L = S.level;
  if (!L || L.completed) return null;
  const touch = S.lastPointer !== 'mouse' ? 'touch' : 'mouse';
  if (isTutorial(S.file)) {
    const h = coach.next; // tutorials are small: cheap to solve
    const t = TUTOR[S.file];
    if (!t || !h) return null;
    const kind = h.type === 'place' && Math.abs(h.degrees) > 8 && t.turn ? 'turn' : h.type;
    return t[kind]?.[touch] ?? t.place?.[touch] ?? null;
  }
  if (S.resetArmed && performance.now() - S.resetArmed < 4000) return 'Tap restart again to start this floor over.';
  if (S.hintArmed && performance.now() - S.hintArmed < 4000) return 'Tap the bulb again for a hint. With a hint, two stars at most.';
  // Only once a hint was asked for: solving a big level takes a moment.
  if (S.hintAsked && coach.hint?.type === 'none') return 'This floor is too big for hints: you are on your own.';
  // (only the cached hint: asking anew after every move could stall a big floor)
  if (S.hintAsked && coach.hint?.type === 'undo') return 'These pieces no longer fit the hole: undo a cut.';
  return null;
}

function dailyInfo(d, L) {
  // (a day caught up on later is not part of a streak: show none for it)
  const best = S.daily.get(d), streak = best?.late ? 0 : S.daily.streak(dayOf());
  const text = best ? shareText(d, best, par(L), streak) : '';
  return {
    number: dailyNumber(d), streak, text,
    share: async () => {
      try {
        if (navigator.share) { await navigator.share({ text }); return 'Shared'; }
        await navigator.clipboard.writeText(text);
        return 'Copied!';
      } catch { return null; }
    },
  };
}

// Vibration on cuts and snaps (phones that support it).
const canVibrate = typeof navigator.vibrate === 'function';
let haptics = true;
try { haptics = localStorage.getItem('handyman.haptics') !== '0'; } catch { /* no storage */ }
const buzz = (ms) => { if (haptics && canVibrate) try { navigator.vibrate(ms); } catch { /* not allowed */ } };
const SAVE_ON = new Set(['EndSlice', 'MoveEnded', 'Snapped', 'Returned', 'UndoEnded', 'UndoSliceEnded', 'RedoEnded', 'Completed']);
const HAPTICS = { Sliced: 8, EndSlice: 22, Snapped: 14, Completed: [20, 60, 20, 60, 40], Returned: 10 };

// Plank woods unlock with stars (levels and daily floors together).
const allStars = () => S.progress.total(S.order) + Object.values(S.daily.results).reduce((a, r) => a + (r.stars ?? 0), 0);
const woodsUnlocked = (stars = allStars()) => WOODS.filter((w) => w.stars <= stars);
let wood = 'pine';
try { wood = localStorage.getItem('handyman.wood') || 'pine'; } catch { /* no storage */ }
function setWood(id) {
  wood = id;
  try { localStorage.setItem('handyman.wood', id); } catch { /* no storage */ }
  if (renderer) renderer.wood = id;
}

// Levels where a hint was shown, until they are fixed: leaving or restarting a level does
// not wash a hint off its stars.
const HINTED_KEY = 'handyman.hinted';
const hinted = () => { try { return JSON.parse(localStorage.getItem(HINTED_KEY) || '[]'); } catch { return []; } };
function setHinted(file, on) {
  try {
    const xs = hinted().filter((f) => f !== file);
    if (on) xs.push(file);
    localStorage.setItem(HINTED_KEY, JSON.stringify(xs.slice(-50)));
  } catch { /* private mode */ }
}

/** Restart throws away the work on this floor (it cannot be undone), so with any work
 * done it asks twice, like the hint bulb. */
function askReset() {
  const L = S.level;
  const armed = S.resetArmed && performance.now() - S.resetArmed < 4000;
  if (L && (L.numSlices > 0 || L.canUndo || S.resumedWork) && !L.completed && !armed) {
    S.resetArmed = performance.now();
    setTimeout(() => { S.hudKey = ''; }, 4100); // let the note go away
    S.hudKey = '';
    return;
  }
  startLevel(S.file, { fresh: true, keepTime: true });
}

/** The hint bulb: the first hint of a level costs the third star, so it asks twice. */
function askHint() {
  const armed = S.hintArmed && performance.now() - S.hintArmed < 4000;
  if (coach.hintsUsed === 0 && !armed) {
    S.hintArmed = performance.now();
    setTimeout(() => { S.hudKey = ''; }, 4100); // let the note go away
    S.hudKey = '';
    return;
  }
  S.hintArmed = 0;
  S.hintAsked = true;
  coach.showOnce();
  setHinted(S.file, true);
  S.hudKey = '';
}

// ---- floor maker ----
const MAKER_PLANKS = [
  { label: 'Square', outlines: [PLANKS[0]] }, { label: 'Board', outlines: [PLANKS[1]] },
  { label: 'Long', outlines: [PLANKS[2]] }, { label: 'L', outlines: [PLANKS[3]] },
  { label: 'Trapezoid', outlines: [PLANKS[4]] }, { label: 'Clipped', outlines: [PLANKS[5]] },
  { label: 'Two', outlines: [PLANKS[0], PLANKS[4]] },
];
function openMaker(i = S.maker?.plank ?? 0) {
  const L = sawingLevel(MAKER_PLANKS[i].outlines);
  S.maker = { plank: i, level: L, made: null, seed: 1, code: null, note: null };
  renderer?.fadeIn();
  if (renderer) renderer.floorLook = 'concrete';
  mobile.setLevel(L);
  desktop.setLevel(L);
  S.screen = 'maker';
  ui();
}
function makerHole(next = false) {
  const M = S.maker;
  const made = makeFloor(M.level, next && M.made ? M.made.seed : M.seed);
  M.note = made?.level ? null
    : M.level.shapes.size < 2 ? 'Saw the plank first.'
    : made?.samePlank ? 'These pieces only go back together as the plank. Saw a bit more.'
    : 'No hole fits these pieces. Try other cuts.';
  if (made?.level) {
    counts.add('made'); M.made = made;
    made.level.floorLook = M.look ?? 'oak';
    M.code = encodeFloor(made.level); renderer?.fadeIn();
    if (renderer) renderer.floorLook = made.level.floorLook;
  }
  ui();
}
// My floors: floors made in the floor maker (played or shared) and floors opened from a
// link, newest first. They show as their own tab in the level select.
const MINE_KEY = 'handyman.myFloors';
const MINE_MAX = 40;
const myFloors = () => { try { return JSON.parse(localStorage.getItem(MINE_KEY) || '[]'); } catch { return []; } };
function addMyFloor(code) {
  const list = [code, ...myFloors().filter((c) => c !== code)].slice(0, MINE_MAX);
  try { localStorage.setItem(MINE_KEY, JSON.stringify(list)); } catch { /* private mode */ }
}
function removeMyFloor(code) {
  try { localStorage.setItem(MINE_KEY, JSON.stringify(myFloors().filter((c) => c !== code))); } catch { /* private mode */ }
}

/** The level groups with My floors added (when there are any), previews filled in. */
function groupsWithMine() {
  const keys = myFloors().map((c) => `shared:${c}`).filter((k) => {
    if (S.previews.has(k)) return !!S.previews.get(k);
    try { S.previews.set(k, decodeFloor(k.slice(7))); } catch { S.previews.set(k, null); }
    return !!S.previews.get(k);
  });
  return keys.length ? [...S.groups, { id: 'mine', title: 'My floors', levels: keys, always: true }] : S.groups;
}

async function shareFloor() {
  const M = S.maker;
  addMyFloor(M.code);
  const url = `${location.origin}/#floor=${M.code}`;
  try {
    if (navigator.share) await navigator.share({ text: 'Can you fix this floor? (Handyman)', url });
    else { await navigator.clipboard.writeText(url); M.note = 'Link copied.'; ui(); }
  } catch { /* cancelled */ }
}
// Leaving the page (or hiding it) keeps the time on the floor too.
for (const ev of ['pagehide', 'visibilitychange']) window.addEventListener(ev, () => { if (S.screen === 'play' && S.level) saveInProgress(S.level); });

const makerLevel = () => (S.maker?.made ? S.maker.made.level : S.maker?.level);

// Install as an app: the browser hands over its install prompt (Chromium only).
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (S.screen === 'settings') ui(); });
window.addEventListener('appinstalled', () => { installPrompt = null; ui(); });

// Less motion: the system setting, unless the player chose in Settings.
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
let lessMotion = null;
motionQuery.addEventListener?.('change', () => { lessMotion = null; });
function reduceMotion() {
  if (lessMotion !== null) return lessMotion;
  let v = null;
  try { v = localStorage.getItem('handyman.reduceMotion'); } catch { /* */ }
  return (lessMotion = v === null ? motionQuery.matches : v === '1');
}

let boldDots = false;
try { boldDots = localStorage.getItem('handyman.boldDots') === '1'; } catch { /* */ }
// Settings: a see-through held piece, the hole's edge over it.
let heldOpacity = 0.5, holeOutline = true; // the defaults: half see-through, edge shown
try {
  const v = parseFloat(localStorage.getItem('handyman.heldOpacity') ?? '');
  if (Number.isFinite(v)) heldOpacity = Math.min(1, Math.max(0.3, v));
  holeOutline = localStorage.getItem('handyman.holeOutline') !== '0';
} catch { /* */ }
const counts = new Counts();
const finishedHere = new Set(); // floors finished this session
const countedRandoms = new Set();
/** What the badges look at. */
function facts() {
  const P = S.progress, groups = S.groups ?? [];
  return {
    fixed: P.count(S.order), total: S.order.length,
    three: S.order.filter((f) => P.stars(f) === 3).length,
    tutorialDone: groups.some((g) => g.id === 'tutorials') && groups.filter((g) => g.id === 'tutorials').every((g) => P.count(g.levels) === g.levels.length),
    chaptersDone: groups.filter((g) => g.id !== 'tutorials' && P.count(g.levels) === g.levels.length).length,
    bestStreak: S.daily.bestStreak(),
    underPar: counts.get('underPar'), randoms: counts.get('randoms'), made: counts.get('made'), quick: counts.get('quick'),
  };
}

/** A short note at the bottom of the screen. */
function toast(text, ms = 4500) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text; el.setAttribute('role', 'status');
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 600);
}
const importedText = (r) => `Progress imported: ${r.floors} ${r.floors === 1 ? 'floor' : 'floors'}, ${r.stars} ★${r.dailies ? `, ${r.dailies} daily ${r.dailies === 1 ? 'floor' : 'floors'}` : ''}.`;
if (linkImport) setTimeout(() => toast(linkImport.ok ? importedText(linkImport) : `Could not import progress: ${linkImport.error}`), 600);
try {
  const r = JSON.parse(sessionStorage.getItem('handyman.justImported') || 'null');
  if (r) { sessionStorage.removeItem('handyman.justImported'); setTimeout(() => toast(importedText(r)), 600); }
} catch { /* */ }

/** Settings, from the menu or from a floor (back returns to the floor as it was, its clock stopped). */
function openSettings() {
  S.settingsFrom = S.screen === 'play' ? 'play' : 'menu';
  if (S.settingsFrom === 'play') { mobile.reset(); desktop.reset(); saveInProgress(S.level); }
  S.screen = 'settings';
  ui();
}

function settingsModel() {
  return {
    exportCode: () => exportCode(),
    // Merged in, then a reload so every part of the game reads the new progress.
    importCode: (code) => {
      const r = importCode(code);
      try { sessionStorage.setItem('handyman.justImported', JSON.stringify(r)); } catch { /* */ }
      setTimeout(() => location.reload(), 150);
      return r;
    },
    muted: audio.muted, sfxVolume: audio.volume, musicOn: music.enabled, hasMusic: music.available, musicVolume: music.volume,
    canVibrate, haptics, unlockAll: S.progress.unlockAll, version: S.version || 'dev',
    setMuted: (m) => { unlock(); audio.setMuted(m); ui(); },
    setSfxVolume: (v) => { unlock(); audio.setVolume(v); audio.click(); ui(); },
    setMusic: (on) => { music.setEnabled(on); unlock(); ui(); },
    setMusicVolume: (v) => { unlock(); music.setVolume(v); ui(); },
    boldDots,
    setBoldDots: (on) => { boldDots = on; try { localStorage.setItem('handyman.boldDots', on ? '1' : '0'); } catch { /* */ } S.dirty = true; audio.click(); ui(); },
    heldOpacity, holeOutline,
    setHeldOpacity: (v) => { heldOpacity = Math.min(1, Math.max(0.3, v)); try { localStorage.setItem('handyman.heldOpacity', String(heldOpacity)); } catch { /* */ } ui(); },
    setHoleOutline: (on) => { holeOutline = on; try { localStorage.setItem('handyman.holeOutline', on ? '1' : '0'); } catch { /* */ } audio.click(); ui(); },
    reduceMotion: reduceMotion(),
    setReduceMotion: (on) => { try { localStorage.setItem('handyman.reduceMotion', on ? '1' : '0'); } catch { /* */ } lessMotion = on; audio.click(); ui(); },
    setHaptics: (on) => { haptics = on; try { localStorage.setItem('handyman.haptics', on ? '1' : '0'); } catch { /* */ } buzz(20); ui(); },
    setUnlockAll: (on) => { S.progress.setUnlockAll(on); ui(); },
    resetProgress: () => { S.progress.reset(); saveInProgress(null); ui(); },
    stars: allStars(), wood, woods: WOODS.map((w) => ({ ...w, unlocked: w.stars <= allStars() })),
    setWood: (id) => { setWood(id); audio.click(); ui(); },
    canInstall: !!installPrompt,
    stats: {
      fixed: S.progress.count(S.order), total: S.order.length,
      three: S.order.filter((f) => S.progress.stars(f) === 3).length,
      dailies: Object.keys(S.daily.results).length, bestStreak: S.daily.bestStreak(),
    },
    badges: (() => { const e = new Set(earned(facts())); return BADGES.map((b) => ({ ...b, got: e.has(b.id) })); })(),
    install: async () => { const p = installPrompt; installPrompt = null; try { await p?.prompt(); } catch { /* dismissed */ } ui(); },
  };
}

function App() {
  const muted = audio.muted;
  const onMute = () => { unlock(); audio.setMuted(!audio.muted); ui(); };
  const musicOn = music.available ? music.enabled : null; // null: this build has no music
  const onMusic = () => { music.setEnabled(!music.enabled); unlock(); ui(); };
  const click = (fn) => () => { unlock(); audio.click(); fn(); };
  if (S.screen === 'menu') {
    const P = S.progress;
    const openOrder = S.groups.filter((g) => P.unlocked(S.groups, g.id)).flatMap((g) => g.levels);
    const firstOpen = openOrder.find((f) => !P.done(f)) ?? openOrder[0];
    // Continue: a level left half done comes first, else the next unsolved one.
    const run = shiftStore().run, shiftNext = run && run.upTo < SHIFT_DEPTHS.length ? shiftKey(run.seed, run.upTo) : null;
    const saved = loadSaved()?.file ?? shiftNext;
    const playFile = saved && (openOrder.includes(saved) || isGenerated(saved) || isShared(saved)) ? saved : firstOpen;
    return html`<${Menu} onSettings=${click(() => openSettings())} started=${P.count(S.order) > 0 || !!saved} playNote=${playFile ? levelTitle(playFile) : null} stars=${P.total(S.order)} maxStars=${3 * S.order.length} muted=${muted} onMute=${onMute} musicOn=${musicOn} onMusic=${onMusic}
      onPlay=${click(() => playFile && startLevel(playFile))} onLevels=${click(() => { S.screen = 'levels'; ui(); })}
      onRandom=${click(() => { S.screen = 'random'; ui(); })} onMaker=${click(() => openMaker())}
      daily=${{ number: dailyNumber(dayOf()), done: !!S.daily.get(dayOf()), streak: S.daily.streak(dayOf()) }}
      onDaily=${click(() => startLevel(dailyKey(dayOf())))}/>`;
  }
  if (S.screen === 'maker') {
    const M = S.maker, L = M.level;
    return html`<${MakerHud} planks=${MAKER_PLANKS} plank=${M.plank} made=${!!M.made} note=${M.note}
      looks=${Object.keys(FLOORS)} look=${M.made?.level.floorLook}
      onLook=${(name) => { unlock(); audio.click(); M.look = name; M.made.level.floorLook = name; const old = M.code; M.code = encodeFloor(M.made.level); renderer.floorLook = name;
        if (myFloors().includes(old)) { removeMyFloor(old); addMyFloor(M.code); } ui(); }}
      pieces=${L.shapes.size} cuts=${L.numSlices} canUndoSlice=${L.canUndoSlice}
      onBack=${click(() => { if (M.made) { M.made = null; M.note = null; ui(); } else { S.screen = 'menu'; ui(); } })}
      onPlank=${(i) => { unlock(); audio.click(); openMaker(i); }}
      onUndoSlice=${click(() => { mobile.reset(); desktop.reset(); L.undoSlice(); })}
      onHole=${click(() => makerHole(false))} onAnother=${click(() => makerHole(true))}
      onPlay=${click(() => { addMyFloor(M.code); startLevel(`shared:${M.code}`, { fresh: true }); })} onShare=${click(shareFloor)}/>`;
  }
  if (S.screen === 'random') {
    return html`<${RandomPick} kinds=${RANDOM_KINDS} shiftBest=${shiftStore().best ?? null}
      past=${pastDays(dayOf()).map((d) => ({ day: d, num: dailyNumber(d), stars: S.daily.get(d)?.stars ?? 0 }))}
      onPast=${(d) => { audio.click(); startLevel(dailyKey(d)); }} onBack=${click(() => { S.screen = 'menu'; ui(); })}
      onPick=${(k) => { unlock(); audio.click(); if (k.shift) startShift(); else startLevel(newRandomKey(k.depth, k.kind)); }}/>`;
  }
  if (S.screen === 'settings') {
    return html`<${Settings} s=${settingsModel()} onBack=${click(() => { S.screen = S.settingsFrom; ui(); })}/>`;
  }
  if (S.screen === 'levels') {
    return html`<${LevelSelect} groups=${groupsWithMine()} previews=${S.previews} progress=${S.progress}
      onPick=${(f) => { unlock(); audio.click(); startLevel(f); }} onRemove=${(f) => { audio.click(); removeMyFloor(f.slice(7)); ui(); }} onBack=${click(() => { S.screen = 'menu'; ui(); })}/>`;
  }
  const L = S.level;
  const next = nextLevel();
  return html`
    <${Hud} title=${levelTitle(S.file)} slices=${L.numSlices} par=${isTutorial(S.file) ? null : par(L)} canUndo=${L.canUndo && !L.completed} canRedo=${L.canRedo && !L.completed}
      canUndoSlice=${L.canUndoSlice && !L.completed} undoHint=${S.hintAsked && coach.hint?.type === 'undo'} hint=${hint()} muted=${muted} onMute=${onMute} musicOn=${musicOn} onMusic=${onMusic}
      onHome=${click(() => { saveInProgress(S.level); S.screen = 'menu'; ui(); })} onSettings=${click(() => openSettings())}
      onUndo=${click(() => { mobile.reset(); desktop.reset(); L.undo(); })}
      onRedo=${click(() => { mobile.reset(); desktop.reset(); L.redo(); })}
      onUndoSlice=${click(() => { mobile.reset(); desktop.reset(); L.undoSlice(); })}
      onReset=${click(askReset)}
      onHint=${isTutorial(S.file) ? null : click(askHint)}/>
    ${S.showCompleted ? html`<${Completed} time=${S.result?.time} shift=${S.result?.shift} slices=${L.numSlices} hasNext=${!!next || isShift(S.file)}
      par=${isTutorial(S.file) ? null : par(L)} stars=${isTutorial(S.file) ? 0 : S.result?.stars} improved=${S.result?.improved && S.result.previous > 0} hinted=${coach.hintsUsed > 0}
      daily=${S.result?.daily != null ? dailyInfo(S.result.daily, L) : null}
      newWood=${S.result?.newWood} newChapter=${S.result?.newChapter} newBadges=${S.result?.newBadges} onUseWood=${(id) => { setWood(id); S.result.newWood = { ...S.result.newWood, used: true }; ui(); }}
      nextLabel=${isTutorial(S.file) ? (isTutorial(next) ? 'Next lesson' : 'Start playing') : isRandom(S.file) ? 'Another floor'
        : isShift(S.file) ? (next ? `Next floor (${shiftPart(S.file).i + 2}/${SHIFT_DEPTHS.length})` : 'New shift')
        : next && groupOf(next) !== groupOf(S.file) ? `On to ${groupOf(next)?.title ?? 'the next chapter'}` : 'Next floor'}
      onNext=${click(() => next ? startLevel(next) : isShift(S.file) && startShift())}
      onLevels=${click(() => { S.screen = 'levels'; ui(); })}
      onReplay=${isShift(S.file) ? null : click(() => startLevel(S.file, { fresh: true }))}/>` : null}`;
}

function ui() { S.dirty = true; render(h(App), root); syncHistory(); }

/** Re-render the HUD only when what it shows changed. */
function syncHud() {
  const L = S.level;
  const key = L ? [L.numSlices, L.canUndo, L.canRedo, L.canUndoSlice, L.completed, S.showCompleted, hint()].join() : '';
  if (key !== S.hudKey) { S.hudKey = key; ui(); }
}

// ---- input ----

const local = (e) => {
  const r = canvas.getBoundingClientRect();
  return cam.toWorld({ x: e.clientX - r.left, y: e.clientY - r.top });
};
const handlerFor = (e) => (e.pointerType === 'mouse' ? desktop : mobile);
const playing = () => cam && ((S.screen === 'play' && S.level && !S.showCompleted && !S.level.completed) || (S.screen === 'maker' && !S.maker.made));

canvas.addEventListener('pointerdown', (e) => {
  S.dirty = true;
  unlock();
  S.lastPointer = e.pointerType;
  if (!playing()) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
  const hnd = handlerFor(e);
  if (hnd === desktop) hnd.down(e.pointerId, local(e), e.button);
  else hnd.down(e.pointerId, local(e));
});
canvas.addEventListener('pointermove', (e) => {
  S.dirty = true;
  if (!playing()) return;
  const events = e.getCoalescedEvents?.() ?? [];
  const last = events.length ? events[events.length - 1] : e;
  handlerFor(e).move(e.pointerId, local(last));
  if (e.pointerType === 'mouse') canvas.style.cursor = desktop.cursor;
});
const end = (e) => {
  S.dirty = true;
  if (!playing()) return;
  handlerFor(e).up(e.pointerId, local(e));
  if (e.pointerType === 'mouse') { desktop.hover(local(e)); canvas.style.cursor = desktop.cursor; }
};
canvas.addEventListener('pointerup', end);
canvas.addEventListener('pointercancel', (e) => { if (playing()) handlerFor(e).cancel(e.pointerId); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  S.dirty = true;
  e.preventDefault();
  if (playing()) desktop.wheel(local(e), e.deltaY > 0 ? -1 : 1);
}, { passive: false });
window.addEventListener('keydown', (e) => {
  S.dirty = true;
  unlock();
  if (playing() && desktop.key(e)) { mobile.reset(); e.preventDefault(); return; }
  if (e.key === 'Escape' && !e.repeat) { e.preventDefault(); back(); }
});

// Android's back button (and the browser's), the way tclaude does it: every level you go
// into gets a history entry, pushed as you tap (browsers skip entries made without a tap), and
// back walks them, like Escape. From the menu, back leaves.
const depthOf = () => (S.screen === 'menu' ? 0 : (S.screen === 'settings' && S.settingsFrom === 'play') || (S.screen === 'maker' && S.maker?.made) ? 2 : 1);
let histDepth = history.state?.handyman ?? 0, ignorePop = false; // (a reload keeps the entries)
function syncHistory() {
  const want = depthOf();
  try {
    // (entries pushed before any tap, a share link at boot, say, would be skipped by back)
    if (want > histDepth && navigator.userActivation?.hasBeenActive === false) return;
    if (want > histDepth) { for (; histDepth < want; histDepth++) history.pushState({ handyman: histDepth + 1 }, ''); }
    else if (want < histDepth) { ignorePop = true; history.go(want - histDepth); histDepth = want; } // (left by a button)
  } catch { /* */ }
}
// (a share link opened at boot gets its entries on the first tap)
window.addEventListener('pointerdown', () => syncHistory(), true);
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  const d = history.state?.handyman ?? 0;
  if (d > histDepth) { ignorePop = true; history.go(histDepth - d); return; } // Forward: nothing to go forward to
  histDepth = d;
  if (S.screen !== 'menu') back();
});

/** Escape (and Android back): what the top-left button does (a piece in hand is put back first, by the input handler). */
function back() {
  const to = (screen) => { audio.click(); S.screen = screen; ui(); };
  switch (S.screen) {
    case 'play': saveInProgress(S.level); return to('menu'); // as the home button: from the level, or its completed card
    case 'maker':
      if (S.maker?.made) { S.maker.made = null; S.maker.note = null; audio.click(); ui(); return; }
      return to('menu');
    case 'settings': return to(S.settingsFrom ?? 'menu');
    case 'levels': case 'random': return to('menu');
    default: return undefined;
  }
}
for (const t of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault());

// ---- frame loop ----

function insets() {
  const top = root.querySelector('.hint') ?? root.querySelector('.hud-top'), bottom = root.querySelector('.hud-bottom');
  const H = canvas.clientHeight;
  return {
    top: top ? top.getBoundingClientRect().bottom + 6 : 16,
    bottom: bottom ? H - bottom.getBoundingClientRect().top + 6 : 16,
    left: 8, right: 8,
  };
}

const attract = new Attract();

let lastT = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  renderer.resize(W, H, Math.min(2, devicePixelRatio || 1));
  renderer.reducedMotion = reduceMotion();
  renderer.boldDots = boldDots;
  renderer.heldOpacity = heldOpacity;
  renderer.holeOutline = holeOutline;
  // (with less motion the menu background is one still floor)
  const L = S.screen === 'play' ? S.level : S.screen === 'maker' ? makerLevel() : attract.step(renderer.reducedMotion ? 0 : dt, renderer);
  if (L) {
    L.update(dt * 1000);
    cam = new Camera(L.bounds, { width: W, height: H }, S.screen === 'play' || S.screen === 'maker' ? insets() : { top: 40, bottom: 40, left: 20, right: 20 }, { maxPx: 60 });
    {
      // The visible world rect: pieces dropped mostly outside it go back to the plank.
      const cs = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => cam.toWorld({ x, y }));
      const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
      L.playArea = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    }
    // Time on the floor: only while it is on screen and not yet fixed (the frame loop
    // stops while the tab is hidden).
    if (S.screen === 'play' && L === S.level && !L.completed) S.playTime = (S.playTime ?? 0) + dt;
    const events = L.takeEvents();
    const live = S.screen === 'play' || S.screen === 'maker';
    audio.update(live ? L : null, live ? events : []);
    if (S.screen === 'play') for (const e of events) if (HAPTICS[e]) buzz(HAPTICS[e]);
    if (S.screen === 'play' && events.some((e) => SAVE_ON.has(e))) saveInProgress(L);
    renderer.onEvents(L, events, cam);
    if (S.screen === 'play' && events.includes('Completed')) {
      const stars = isTutorial(S.file) ? 3 : starsFor(L.numSlices, par(L), coach.hintsUsed > 0);
      const woodsBefore = woodsUnlocked().length;
      setHinted(S.file, false);
      const badgesBefore = new Set(earned(facts()));
      // (a replay of the same random floor is not another odd job; beating par needs no hint)
      if (isRandom(S.file) && !countedRandoms.has(S.file)) { countedRandoms.add(S.file); counts.add('randoms'); }
      if (!isTutorial(S.file) && coach.hintsUsed === 0 && L.numSlices < par(L)) counts.add('underPar');
      // Quick hands: a floor new to you (not a replay of one you know)
      const knownBefore = finishedHere.has(S.file) || (isDaily(S.file) ? !!S.daily.get(dayFromKey(S.file)) : !isGenerated(S.file) && S.progress.done(S.file)) || S.file === `shared:${S.maker?.code}`; // (your own floor is not new to you)
      finishedHere.add(S.file);
      if (!isTutorial(S.file) && coach.hintsUsed === 0 && S.playTime < 30 && !knownBefore) counts.add('quick');
      const openBefore = new Set(S.groups.filter((g) => S.progress.unlocked(S.groups, g.id)).map((g) => g.id));
      if (isDaily(S.file)) {
        const d = dayFromKey(S.file), prev = S.daily.get(d);
        S.daily.record(d, L.numSlices, stars, { late: d < S.startedDay, time: S.playTime });
        S.result = { stars, previous: prev?.stars ?? 0, improved: !!prev && stars > prev.stars, daily: d };
      } else S.result = isRandom(S.file) || isShift(S.file) ? { stars, previous: 0, improved: false } : S.progress.record(S.file, stars);
      const nowUnlocked = woodsUnlocked();
      S.result.newWood = nowUnlocked.length > woodsBefore ? nowUnlocked.at(-1) : null;
      const open = S.groups.filter((g) => S.progress.unlocked(S.groups, g.id));
      S.result.time = S.playTime;
      if (isShift(S.file)) S.result.shift = shiftDone(S.file, S.playTime);
      S.result.newChapter = open.find((g) => !openBefore.has(g.id))?.title ?? null;
      S.result.newBadges = BADGES.filter((b) => !badgesBefore.has(b.id) && earned(facts()).includes(b.id));
      const wait = Math.min(2400, 900 + (renderer.nails?.length ?? 0) * 120);
      setTimeout(() => {
        if (S.screen === 'play' && S.level === L && L.completed) { S.showCompleted = true; ui(); if (!isTutorial(S.file)) audio.stars(S.result?.stars ?? 0);
          const r = S.result; if (r?.newBadges?.length || r?.newWood || r?.newChapter) audio.unlocked(0.3 + 0.28 * (isTutorial(S.file) ? 0 : r.stars ?? 0)); }
      }, wait);
    }
    const view = S.lastPointer === 'mouse' ? desktop.view : mobile.view;
    // Turning a piece ratchets: a tick every 10 degrees.
    const held = S.screen === 'play' && view.active ? L.get(view.active) : null;
    if (held) {
      const deg = Math.atan2(held.transform[1], held.transform[0]) * 180 / Math.PI;
      if (S.tickId === held.id) {
        const step = Math.floor(deg / 10);
        if (step !== S.tickStep) { audio.tick(); S.tickStep = step; }
      } else { S.tickId = held.id; S.tickStep = Math.floor(deg / 10); }
    } else S.tickId = null;
    const playingNow = S.screen === 'play' && !S.showCompleted;
    if (playingNow) {
      const busy = mobile.action.type !== 'idle' || desktop.action.type !== 'idle' || L.activities.length > 0;
      coach.update(dt, events, busy);
    }
    const touch = S.lastPointer !== 'mouse';
    // Nothing moving and nobody touching: keep the last picture (saves phone batteries).
    const camKey = `${W}x${H}|${Array.from(cam.clipMatrix(), (v) => v.toFixed(5)).join()}|${S.screen}|${L.id}`;
    const still = !S.dirty && camKey === S.camKey && !events.length && !L.activities.length && !renderer.busy
      && !coach.playing && !audio.saw && !view.slicing && (S.screen === 'play' || S.screen === 'maker') && t - S.drawnAt < 1000;
    if (!still) {
      S.dirty = false;
      S.camKey = camKey;
      S.drawnAt = t;
      renderer.frame(L, cam, playing() ? view : {}, dt, { touch, coach: playingNow ? coach.frame(touch) : null });
    }
    if (S.screen === 'play') syncHud();
    if (S.screen === 'maker') {
      const k = `m${L.shapes.size}|${L.numSlices}|${L.canUndoSlice}`;
      if (k !== S.hudKey) { S.hudKey = k; ui(); }
    }
  }
  requestAnimationFrame(frame);
}

async function boot() {
  try {
    renderer = new Renderer(canvas);
  } catch (e) {
    root.innerHTML = `<div class="screen"><p class="error">This game needs WebGL2: ${e.message}</p></div>`;
    throw e;
  }
  renderer.wood = woodsUnlocked().some((w) => w.id === wood) ? wood : 'pine';
  renderer.onNail = (i) => { if (S.screen === 'play') audio.nail(i); };
  ui();
  tryAutoplay();
  fetch('/version').then((r) => r.text()).then((v) => { S.version = v.trim().slice(0, 12); }).catch(() => {});
  await loadLevels();
  ui();
  // A shared floor: #floor=<code> opens it straight away.
  const m = /^#floor=([A-Za-z0-9_-]+)$/.exec(location.hash);
  if (m) {
    history.replaceState(null, '', location.pathname);
    try { startLevel(`shared:${m[1]}`, { fresh: true }); addMyFloor(m[1]); } catch (e) { console.warn('shared floor', e); }
  }
  requestAnimationFrame(frame);
  registerServiceWorker();
}

/** Offline play: register the worker and hand it this build's files (see sw.js). */
function registerServiceWorker() {
  const build = document.querySelector('meta[name="hm-build"]')?.content;
  if (!('serviceWorker' in navigator) || !build || build === 'dev') return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(async () => {
    const reg = await navigator.serviceWorker.ready;
    const urls = performance.getEntriesByType('resource').map((e) => e.name);
    reg.active?.postMessage({ build, urls });
  }).catch((e) => console.warn('service worker', e));
}

boot();

// Debug/test hook (headless checks drive the game through it).
globalThis.handyman = { S, get cam() { return cam; }, mobile, desktop, coach, start: startLevel };
