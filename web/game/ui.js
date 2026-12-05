// Screens (Preact + htm): menu, level select, play HUD, completed. Replaces the legacy
// libGDX "PDA" screens. Icons are drawn as inline SVG.

import { h } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';
import { materialKind } from './model/constants.js';
import { clock } from './daily.js';

export const html = htm.bind(h);

const Icon = {
  home: html`<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h5v-6h3v6h5V10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  undo: html`<svg viewBox="0 0 24 24"><path d="M9 7 4 12l5 5M4.5 12H14a6 6 0 0 1 0 12h-2" transform="translate(0,-3)" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  redo: html`<svg viewBox="0 0 24 24"><path d="m15 7 5 5-5 5M19.5 12H10a6 6 0 0 0 0 12h2" transform="translate(0,-3)" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  unslice: html`<svg viewBox="0 0 24 24"><path d="M4 20 20 4" stroke="currentColor" stroke-width="2" stroke-dasharray="2.5 2.5"/><path d="M8 4H4v4M16 20h4v-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M11 8 7 12l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" transform="translate(7,0)"/></svg>`,
  reset: html`<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  sound: html`<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  mute: html`<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m16 9.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  music: html`<svg viewBox="0 0 24 24"><path d="M9 17.5V6l10-2v11.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><ellipse cx="6.5" cy="17.5" rx="2.8" ry="2.3" fill="currentColor"/><ellipse cx="16.5" cy="15.5" rx="2.8" ry="2.3" fill="currentColor"/></svg>`,
  musicOff: html`<svg viewBox="0 0 24 24"><path d="M9 17.5V6l10-2v11.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" opacity="0.55"/><ellipse cx="6.5" cy="17.5" rx="2.8" ry="2.3" fill="currentColor" opacity="0.55"/><ellipse cx="16.5" cy="15.5" rx="2.8" ry="2.3" fill="currentColor" opacity="0.55"/><path d="M3.5 3.5 20.5 20.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  bulb: html`<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  star: html`<svg viewBox="0 0 24 24"><path d="M12 2.8l2.7 5.9 6.4.7-4.8 4.3 1.3 6.4L12 16.9l-5.6 3.2 1.3-6.4-4.8-4.3 6.4-.7z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  unlock: html`<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10.5V7a4 4 0 0 1 7.6-1.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  lock: html`<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>`,
  gear: html`<svg viewBox="0 0 24 24"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.3 3h3.4l.5 2.4 1.7 1 2.3-.8 1.7 2.9-1.8 1.6v2l1.8 1.6-1.7 2.9-2.3-.8-1.7 1-.5 2.4h-3.4l-.5-2.4-1.7-1-2.3.8-1.7-2.9 1.8-1.6v-2L4.1 8.5l1.7-2.9 2.3.8 1.7-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
  back: html`<svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  check: html`<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

/** Small SVG drawing of a level: hole and pieces. */
export function LevelPreview({ level }) {
  if (!level) return html`<div class="preview empty"></div>`;
  const b = level.bounds, pad = 0.4;
  const vb = `${b.x - pad} ${-(b.y + b.height) - pad} ${b.width + 2 * pad} ${b.height + 2 * pad}`;
  const pts = (s) => s.vertices.map((p) => `${p.x},${-p.y}`).join(' ');
  return html`<svg class="preview" viewBox=${vb} preserveAspectRatio="xMidYMid meet">
    <polygon points=${pts(level.puzzleMerged)} class="pv-hole"/>
    ${[...level.shapes.values()].map((s) => html`<polygon points=${pts(s)} class=${materialKind(s.material) === 'hole' ? 'pv-hole' : 'pv-plank'}/>`)}
  </svg>`;
}

const MusicButton = ({ musicOn, onMusic }) => musicOn == null ? null : html`<button class="icon" aria-label=${musicOn ? 'music off' : 'music on'} aria-pressed=${musicOn}
  onClick=${onMusic}>${musicOn ? Icon.music : Icon.musicOff}</button>`;

export const Stars = ({ n, of = 3, cls = 'stars' }) => html`<span class=${cls}>
  ${Array.from({ length: of }, (_, i) => html`<span class=${i < n ? 'star on' : 'star'} style=${`--i:${i}`}>${Icon.star}</span>`)}
</span>`;

export function Menu({ onSettings, onMaker, onPlay, onLevels, onRandom, onDaily, daily, started, playNote, stars, maxStars, muted, onMute, musicOn, onMusic }) {
  return html`<div class="screen menu">
    <div class="title-card">
      <h1><span class="logo-word">Handyman</span><svg class="logo-saw" viewBox="0 0 160 70" aria-hidden="true">
        <path d="M6 52 L104 52 L104 24 L14 40 Z" fill="#c9ced6"/>
        <path d="M6 52 L8 58 L12 52 L16 58 L20 52 L24 58 L28 52 L32 58 L36 52 L40 58 L44 52 L48 58 L52 52 L56 58 L60 52 L64 58 L68 52 L72 58 L76 52 L80 58 L84 52 L88 58 L92 52 L96 58 L100 52 L104 52 Z" fill="#9aa1ab"/>
        <path d="M14 40 L104 24" stroke="#eef1f5" stroke-width="2" opacity="0.7"/>
        <path d="M100 16 h40 a10 10 0 0 1 10 10 v26 a10 10 0 0 1 -10 10 h-40 Z" fill="#8a4f26"/>
        <rect x="114" y="28" width="24" height="20" rx="8" fill="#2a1a10" opacity="0.85"/>
        <circle cx="107" cy="30" r="2.6" fill="#e8c27a"/><circle cx="107" cy="48" r="2.6" fill="#e8c27a"/>
      </svg></h1>
      <p class="tagline">Saw the plank. Fit the pieces. Fix the floor.</p>
    </div>
    <div class="menu-buttons">
      <button class="big primary play-btn" onClick=${onPlay}>${started ? 'Continue' : 'Play'}${started && playNote ? html`<span class="play-note">${playNote}</span>` : null}</button>
      <button class="big daily-btn" onClick=${onDaily}>
        <span>Daily floor <span class="muted">#${daily.number}</span></span>
        ${daily.done ? html`<span class="badge done">${Icon.check}</span>` : html`<span class="badge new">new</span>`}
        ${daily.streak > 1 ? html`<span class="streak" title="days in a row">🔥${daily.streak}</span>` : null}
      </button>
      <button class="big" onClick=${onLevels}>Levels</button>
      <button class="big" onClick=${onRandom}>Random floor</button>
      <button class="big" onClick=${onMaker}>Floor maker</button>
    </div>
    <p class="progress"><span class="star on">${Icon.star}</span> ${stars} / ${maxStars}</p>
    <div class="corner">
      <${MusicButton} musicOn=${musicOn} onMusic=${onMusic}/>
      <button class="icon" aria-label="sound" onClick=${onMute}>${muted ? Icon.mute : Icon.sound}</button>
      <button class="icon" aria-label="settings" onClick=${onSettings}>${Icon.gear}</button>
    </div>
  </div>`;
}

export function RandomPick({ kinds, onPick, onBack, past = [], onPast, shiftBest = null }) {
  return html`<div class="screen menu random-pick">
    <h2>Random floor</h2>
    <p class="tagline">A new floor every time. How tricky?</p>
    <div class="menu-buttons">
      ${kinds.map((k) => html`<button class="big" onClick=${() => onPick(k)}>${k.label} <span class="muted">${k.shift && shiftBest != null ? `best ${clock(Math.round(shiftBest))}` : k.note}</span></button>`)}
      ${past.length ? html`<div class="past">
        <p class="tagline">Missed a daily floor?</p>
        <div class="chips">${past.map((p) => html`<button class="chip" onClick=${() => onPast(p.day)}>#${p.num}${p.stars ? html` <${Stars} n=${p.stars}/>` : null}</button>`)}</div>
      </div>` : null}
      <button class="link" onClick=${onBack}>Back</button>
    </div>
  </div>`;
}

export function MakerHud({ looks = [], look, onLook, planks, plank, made, note, pieces, cuts, canUndoSlice, onBack, onPlank, onUndoSlice, onHole, onAnother, onPlay, onShare }) {
  return html`<div class="hud maker">
    <div class="hud-top">
      <button class="icon" aria-label="back" onClick=${onBack}>${Icon.back}</button>
      <div class="hud-title">Floor maker</div>
      ${made ? null : html`<div class="slices" title="cuts">✂ ${cuts}</div>`}
    </div>
    <div class="hint">
      ${note ?? (made ? 'Your floor. Play it, share it, or ask for another hole.'
        : pieces < 2 ? 'Pick a plank and saw it into pieces, any way you like.'
        : `${pieces} pieces. Saw more, or make the hole.`)}
      ${made ? html`<div class="chips">${looks.map((l) => html`<button class=${l === look ? 'chip on' : 'chip'} onClick=${() => onLook(l)}>${l[0].toUpperCase() + l.slice(1)}</button>`)}</div>` : null}
      ${made ? null : html`<div class="chips">${planks.map((p, i) => html`<button class=${i === plank ? 'chip on' : 'chip'} onClick=${() => onPlank(i)}>${p.label}</button>`)}</div>`}
    </div>
    <div class="hud-bottom">
      ${made ? html`
        <button class="big" onClick=${onAnother}>Another hole</button>
        <button class="big primary" onClick=${onPlay}>Play it</button>
        <button class="big" onClick=${onShare}>Share</button>` : html`
        <button class="icon" aria-label="undo last cut" title="Undo the last cut" disabled=${!canUndoSlice} onClick=${onUndoSlice}>${Icon.unslice}</button>
        <button class="big primary" disabled=${pieces < 2} onClick=${onHole}>Make the hole</button>`}
    </div>
  </div>`;
}

const Toggle = ({ on, onChange, label }) => html`<label class="row">
  <span>${label}</span>
  <button class=${on ? 'switch on' : 'switch'} role="switch" aria-checked=${on} aria-label=${label} onClick=${() => onChange(!on)}><span/></button>
</label>`;

const Slider = ({ value, onChange, label, disabled, min = 0, max = 1, step = 0.05 }) => html`<label class="row">
  <span>${label}</span>
  <input type="range" min=${min} max=${max} step=${step} value=${value} disabled=${disabled}
    onInput=${(e) => onChange(parseFloat(e.currentTarget.value))}/>
</label>`;

/** Move progress to another device or site: a code to copy or a file to save, and back. */
function MoveProgress({ s }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState(null);
  const fileRef = useRef(null);
  const copy = async () => {
    const c = s.exportCode();
    try { await navigator.clipboard.writeText(c); setMsg({ ok: true, text: 'Progress code copied. Paste it in Settings on the other device or site.' }); }
    catch { setCode(c); setOpen(true); setMsg({ ok: true, text: 'Copy this code (select all):' }); }
  };
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([s.exportCode()], { type: 'text/plain' }));
    a.download = `handyman-progress-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const load = (text) => {
    try { s.importCode(text); setMsg({ ok: true, text: 'Imported. Reloading…' }); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
  };
  const readFile = (e) => { const f = e.target.files?.[0]; if (f) f.text().then(load); e.target.value = ''; };
  return html`<details class="section move" open=${open} onToggle=${(e) => setOpen(e.currentTarget.open)}>
    <summary class="row"><span>Move your progress</span><span class="chev">›</span></summary>
    <p class="bnote">Your progress lives only on this device. To take it to another device or site, copy it here and import it there. Importing adds to what is there: it never lowers your stars.</p>
    <div class="move-buttons">
      <button class="small" onClick=${copy}>Copy progress code</button>
      <button class="small" onClick=${save}>Save as file</button>
    </div>
    <textarea class="move-code" rows="3" placeholder="Paste a progress code here" value=${code} onInput=${(e) => setCode(e.currentTarget.value)}></textarea>
    <div class="move-buttons">
      <button class="small" disabled=${!code.trim()} onClick=${() => load(code)}>Import code</button>
      <button class="small" onClick=${() => fileRef.current?.click()}>Import file…</button>
      <input ref=${fileRef} type="file" accept=".txt,text/plain" hidden onChange=${readFile}/>
    </div>
    ${msg ? html`<p class=${msg.ok ? 'bnote' : 'bnote err'}>${msg.text}</p>` : null}
  </details>`;
}

export function Settings({ s, onBack }) {
  const [confirm, setConfirm] = useState(false);
  return html`<div class="screen settings">
    <header>
      <button class="icon" aria-label="back" onClick=${onBack}>${Icon.back}</button>
      <h2>Settings</h2>
    </header>
    <div class="settings-body">
      <section>
        <${Toggle} label="Sound" on=${!s.muted} onChange=${(v) => s.setMuted(!v)}/>
        <${Slider} label="Effects volume" value=${s.sfxVolume} disabled=${s.muted} onChange=${s.setSfxVolume}/>
        ${s.hasMusic ? html`<${Toggle} label="Music" on=${s.musicOn} onChange=${s.setMusic}/>
        <${Slider} label="Music volume" value=${s.musicVolume} disabled=${!s.musicOn || s.muted} onChange=${s.setMusicVolume}/>` : null}
        <${Toggle} label="Clearer dots" on=${s.boldDots} onChange=${s.setBoldDots}/>
        <${Toggle} label="Less motion" on=${s.reduceMotion} onChange=${s.setReduceMotion}/>
        ${s.canVibrate ? html`<${Toggle} label="Vibration" on=${s.haptics} onChange=${s.setHaptics}/>` : null}
      </section>
      <section>
        <div class="row"><span>Plank wood</span><span class="muted"><span class="star on">${Icon.star}</span> ${s.stars}</span></div>
        <div class="woods">
          ${s.woods.map((w) => html`<button class=${w.id === s.wood ? 'wood on' : 'wood'} disabled=${!w.unlocked}
            aria-label=${w.name} onClick=${() => s.setWood(w.id)}>
            <${Swatch} w=${w}/><span>${w.unlocked ? w.name : html`<span class="star on">${Icon.star}</span>${w.stars}`}</span></button>`)}
        </div>
      </section>
      <section>
        <${Toggle} label="Open all chapters" on=${s.unlockAll} onChange=${s.setUnlockAll}/>
        <div class="row">
          <span>Progress</span>
          ${confirm
            ? html`<span class="confirm"><button class="small danger" onClick=${() => { s.resetProgress(); setConfirm(false); }}>Erase all stars</button>
                <button class="small" onClick=${() => setConfirm(false)}>Keep</button></span>`
            : html`<button class="small" onClick=${() => setConfirm(true)}>Reset…</button>`}
        </div>
      </section>
      <section class="trying">
        <div class="row"><span>Try new things</span></div>
        <p class="bnote">New, being tried out. Turn them off here if they get in the way.</p>
        <${Slider} label=${`Held piece opacity (${Math.round(s.heldOpacity * 100)}%)`} value=${s.heldOpacity} min="0.3" max="1" onChange=${s.setHeldOpacity}/>
        <${Toggle} label="Hole edge through held piece" on=${s.holeOutline} onChange=${s.setHoleOutline}/>
      </section>
      <${MoveProgress} s=${s}/>
      ${s.canInstall ? html`<section><div class="row"><span>Play it like an app, offline too</span>
        <button class="small" onClick=${s.install}>Install</button></div></section>` : null}
      <details class="section howto">
        <summary class="row"><span>How to play</span><span class="chev">›</span></summary>
        <dl>
          <dt>Saw</dt><dd>Drag from one dot on a plank to another.</dd>
          <dt>Move</dt><dd>Drag a piece. Near its place it snaps in.</dd>
          <dt>Turn</dt><dd>Touch a piece, then drag the round knob beside it. Or: a second finger, right-drag, the scroll wheel, or Q / E while dragging.</dd>
          <dt>Undo</dt><dd>The big arrow (Ctrl+Z) steps back; the button left of it takes back the last cut. Redo: Ctrl+Y.</dd>
          <dt>Stars</dt><dd>Fix the floor in as few cuts as its par, without a hint, for three.</dd>
          <dt>Escape</dt><dd>Puts back the piece in hand, else goes one screen back.</dd>
        </dl>
      </details>
      <details class="section badges">
        <summary class="row"><span>Badges</span><span><b>${s.badges.filter((b) => b.got).length} / ${s.badges.length}</b> <span class="chev">›</span></span></summary>
        <div class="badge-grid">${s.badges.map((b) => html`<div class=${'badge-cell' + (b.got ? ' got' : '')} title=${b.note}>
          <span class=${'badge-ico' + (b.got ? ' got' : '')}>${b.got ? Icon.star : Icon.lock}</span><span class="bname">${b.name}</span><span class="bnote">${b.note}</span></div>`)}</div>
      </details>
      <section class="stats">
        <div class="row"><span>Floors fixed</span><b>${s.stats.fixed} / ${s.stats.total}</b></div>
        <div class="row"><span>Three-star floors</span><b>${s.stats.three}</b></div>
        <div class="row"><span>Daily floors</span><b>${s.stats.dailies}</b></div>
        <div class="row"><span>Best daily streak</span><b>${s.stats.bestStreak}</b></div>
      </section>
      <section class="about">
        <h3>Handyman</h3>
        <p>Saw the plank, fit the pieces, fix the floor.</p>
        <p>Made by Johan Kjölhede and Gabriel Klappenbach, who first designed and built it together, with Claude Opus 5.5 rebuilding it for the web.</p>
        <p>Graphics and sound effects are generated in code.${s.hasMusic ? ' Music: Purple Planet Music (purple-planet.com), licensed.' : ''}</p>
        <p class="muted">Version ${s.version}</p>
      </section>
    </div>
  </div>`;
}

export function LevelSelect({ groups, previews, progress, onPick, onBack, onRemove }) {
  const open = (g) => progress.unlocked(groups, g.id);
  const [tab, setTab] = useState(() => {
    const firstOpen = groups.filter(open).find((g) => g.levels.some((f) => !progress.done(f)));
    return (firstOpen ?? groups.filter(open).pop() ?? groups[0]).id;
  });
  const tabsRef = useRef(null);
  // One scrolling row on phones: keep the chosen chapter in view.
  useEffect(() => { tabsRef.current?.querySelector('.tab.on')?.scrollIntoView?.({ inline: 'center', block: 'nearest' }); }, [tab]);
  // (the chosen tab can vanish: My floors after its last floor is removed)
  const gi = Math.max(0, groups.findIndex((x) => x.id === tab));
  const g = groups[gi];
  const locked = !open(g);
  const next = g.levels.find((x) => !progress.done(x));
  // Swipe sideways (touch) to the next or previous chapter: the grid follows the finger,
  // then slides out as the next chapter's grid slides in from the other side (or springs back).
  const [slide, setSlide] = useState(null);
  const gridRef = useRef(null);
  const step = (d) => {
    const to = groups[gi + d];
    if (!to || !d) return false;
    setSlide(d > 0 ? 'from-right' : 'from-left');
    setTab(to.id);
    return true;
  };
  const swipe = useRef(null);
  const setX = (x, ms = 0) => {
    const el = gridRef.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms ease-out, opacity ${ms}ms ease-out` : 'none';
    el.style.transform = x ? `translateX(${x}px)` : '';
    el.style.opacity = x ? String(Math.max(0.3, 1 - Math.abs(x) / innerWidth)) : '';
  };
  const onTouchStart = (e) => {
    const t = e.touches[0];
    swipe.current = e.touches.length === 1 && !e.target.closest?.('.tabs') ? { x: t.clientX, y: t.clientY, at: performance.now(), dir: null } : null;
  };
  const onTouchMove = (e) => {
    const s0 = swipe.current, t = e.touches[0];
    if (!s0 || !t) return;
    const dx = t.clientX - s0.x, dy = t.clientY - s0.y;
    if (!s0.dir && Math.hypot(dx, dy) > 10) s0.dir = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (s0.dir !== 'x') return;
    // Past the first or last chapter it only gives a little.
    const edge = (dx > 0 && gi === 0) || (dx < 0 && gi === groups.length - 1);
    setX(edge ? dx * 0.25 : dx);
  };
  const onTouchEnd = (e) => {
    const s0 = swipe.current;
    swipe.current = null;
    const t = e.changedTouches[0];
    if (!s0 || !t || s0.dir !== 'x') return;
    const dx = t.clientX - s0.x;
    const fast = Math.abs(dx) >= 40 && performance.now() - s0.at < 300;
    const d = dx < 0 ? 1 : -1;
    if ((Math.abs(dx) >= innerWidth * 0.25 || fast) && groups[gi + d]) {
      setX(-d * innerWidth, 140);
      setTimeout(() => { setX(0); step(d); }, 140);
    } else setX(0, 180);
  };
  return html`<div class="screen levels" onTouchStart=${onTouchStart} onTouchMove=${onTouchMove} onTouchEnd=${onTouchEnd} onTouchCancel=${() => { swipe.current = null; setX(0, 180); }}>
    <header>
      <button class="icon" aria-label="back" onClick=${onBack}>${Icon.back}</button>
      <h2 class="chapter-title">${g.title}</h2>
      <span class="chapter-step">
        <button class="icon" aria-label="previous chapter" disabled=${gi === 0} onClick=${() => step(-1)}>‹</button>
        <button class="icon" aria-label="next chapter" disabled=${gi === groups.length - 1} onClick=${() => step(1)}>›</button>
      </span>
    </header>
    <nav class="tabs" ref=${tabsRef}>
      ${groups.map((x) => html`<button class=${x.id === groups[gi].id ? 'tab on' : 'tab'} onClick=${() => { setSlide(null); setTab(x.id); }}>
        ${open(x) ? null : html`<span class="lock">${Icon.lock}</span>`}${x.title}
        <span class="count"><span class="star on">${Icon.star}</span>${progress.total(x.levels)}/${3 * x.levels.length}</span></button>`)}
    </nav>
    <nav class="chapter-dots" aria-label="chapters">
      ${groups.map((x, i) => html`<button class=${`dot${i === gi ? ' on' : ''}${open(x) ? '' : ' shut'}`} aria-label=${x.title}
        aria-current=${i === gi ? 'true' : null} onClick=${() => { if (i !== gi) step(i - gi); }}></button>`)}
    </nav>
    ${locked ? html`<div class="locked-note"><span class="lock big">${Icon.lock}</span>
      Fix ${progress.missing(groups, g.id)} more ${progress.missing(groups, g.id) === 1 ? 'floor' : 'floors'} in ${groups[gi - 1].title} to open ${g.title}.</div>` : null}
    <div key=${g.id} ref=${gridRef} class=${`grid${locked ? ' locked' : ''}${slide ? ' slide-' + slide : ''}`}>
      ${g.levels.map((f, i) => html`<div class="tile" key=${f}>
        <button class=${progress.done(f) ? 'level-btn done' : f === next && !locked ? 'level-btn next' : 'level-btn'}
          disabled=${locked} onClick=${() => onPick(f)}>
          <${LevelPreview} level=${previews.get(f)}/>
          <span class="num">${i + 1}</span>
          ${progress.done(f) ? html`<${Stars} n=${progress.stars(f)} cls="stars tile-stars"/>` : null}
        </button>
        ${g.always && onRemove ? html`<button class="tile-remove" aria-label="remove this floor" title="Remove from My floors" onClick=${() => onRemove(f)}>×</button>` : null}
      </div>`)}
    </div>
  </div>`;
}

export function Hud({ title, slices, par, canUndo, canRedo, canUndoSlice, undoHint, hint, onHome, onUndo, onRedo, onUndoSlice, onReset, onHint, muted, onMute, musicOn, onMusic, onSettings }) {
  return html`<div class="hud">
    <div class="hud-top">
      <button class="icon" aria-label="menu" title="Levels" onClick=${onHome}>${Icon.home}</button>
      <div class="hud-title">${title}</div>
      <div class=${par != null && slices > par ? 'slices over' : 'slices'} title=${par != null && slices > par ? 'over par: undo a cut to keep three stars' : 'cuts (par)'}>✂ ${slices}${par != null ? html`<span class="par"> / ${par}</span>` : null}</div>
      <${MusicButton} musicOn=${musicOn} onMusic=${onMusic}/>
      <button class="icon" aria-label="sound" onClick=${onMute}>${muted ? Icon.mute : Icon.sound}</button>
      <button class="icon" aria-label="settings" onClick=${onSettings}>${Icon.gear}</button>
    </div>
    ${hint ? html`<div class="hint" key=${hint}>${hint}</div>` : null}
    <div class="hud-bottom">
      <button class="icon" aria-label="restart level" title="Restart" onClick=${onReset}>${Icon.reset}</button>
      <button class=${undoHint && canUndoSlice ? 'icon pulse' : 'icon'} aria-label="undo last cut" title="Undo the last cut" disabled=${!canUndoSlice} onClick=${onUndoSlice}>${Icon.unslice}</button>
      <button class="icon big-icon" aria-label="undo" title="Undo (Ctrl+Z)" disabled=${!canUndo} onClick=${onUndo}>${Icon.undo}</button>
      <button class="icon" aria-label="redo" title="Redo (Ctrl+Y)" disabled=${!canRedo} onClick=${onRedo}>${Icon.redo}</button>
      ${onHint ? html`<button class="icon" aria-label="hint" title="Hint" onClick=${onHint}>${Icon.bulb}</button>` : null}
    </div>
  </div>`;
}

export function Completed({ shift, time, slices, par, stars, improved, hinted, daily, newWood, newChapter, newBadges, onUseWood, hasNext, nextLabel = 'Next floor', onNext, onLevels, onReplay }) {
  const note = hinted && slices <= par ? 'Solve it without a hint for the third star.'
    : stars < 3 && par != null ? `Par is ${par === 1 ? '1 cut' : `${par} cuts`}: can you do it in ${par}?` : null;
  return html`<div class="overlay completed">
    <div class="card">
      <h2>Floor fixed!</h2>
      ${stars ? html`<${Stars} n=${stars} cls="stars big-stars"/>` : null}
      <p class="cuts-line">${slices === 0 && par == null ? 'No saw needed' : slices === 1 ? '1 cut' : `${slices} cuts`}${par != null ? html` <span class="par">· par ${par}</span>` : null}${time != null ? html` <span class="par">· ${clock(Math.round(time))}</span>` : null}
        ${improved ? html` <span class="best">New best!</span>` : null}</p>
      ${note ? html`<p class="note">${note}</p>` : null}
      ${shift ? html`<p class="shift-line">${shift.last
        ? html`Shift done: <b>${clock(Math.round(shift.total))}</b>${shift.newBest ? html` <span class="best">Best shift!</span>` : shift.best != null ? html` <span class="muted">best ${clock(Math.round(shift.best))}</span>` : null}`
        : html`Shift: floor ${shift.i + 1} of ${shift.n} · ${clock(Math.round(shift.total))} so far`}</p>` : null}
      ${daily ? html`<${DailyShare} daily=${daily}/>` : null}
      ${(newBadges ?? []).map((b) => html`<div class="unlock"><span class="badge-ico got">${Icon.star}</span><span>Badge: <b>${b.name}</b> <span class="muted">${b.note}</span></span></div>`)}
      ${newChapter ? html`<div class="unlock"><span class="lock open">${Icon.unlock}</span><span>New chapter open: <b>${newChapter}</b></span></div>` : null}
      ${newWood ? html`<div class="unlock"><${Swatch} w=${newWood}/><span>New wood: <b>${newWood.name}</b></span>
        ${newWood.used ? html`<span class="muted">in use</span>` : html`<button class="small" onClick=${() => onUseWood(newWood.id)}>Use it</button>`}</div>` : null}
      <div class="card-buttons">
        ${hasNext ? html`<button class="big primary" onClick=${onNext}>${nextLabel}</button>`
          : daily ? html`<p class="note">A new floor in <${Countdown}/>.</p>` : html`<p>That was the last one in this set.</p>`}
        <button class="big" onClick=${onLevels}>Levels</button>
        ${onReplay ? html`<button class="link" onClick=${onReplay}>Play again</button>` : null}
      </div>
    </div>
  </div>`;
}

const rgb = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
export const Swatch = ({ w }) => html`<span class="swatch" style=${`background: repeating-linear-gradient(170deg, ${rgb(w.light)} 0 5px, ${rgb(w.dark)} 5px 8px)`}></span>`;

/** Time left until local midnight, ticking. */
function Countdown() {
  const left = () => {
    const now = new Date(), next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const m = Math.max(0, Math.ceil((next - now) / 60000));
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  };
  const [t, setT] = useState(left);
  useEffect(() => { const id = setInterval(() => setT(left()), 20000); return () => clearInterval(id); }, []);
  return t;
}

function DailyShare({ daily }) {
  const [label, setLabel] = useState('Share');
  return html`<div class="daily-share">
    ${daily.streak > 0 ? html`<p class="streak-line">🔥 ${daily.streak === 1 ? 'Day one of your streak' : `${daily.streak} days in a row`}</p>` : null}
    <button class="big primary" onClick=${async () => { const r = await daily.share(); if (r) setLabel(r); }}>${label}</button>
  </div>`;
}

export { Icon };
