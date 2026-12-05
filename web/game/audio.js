// Sound, all synthesized with WebAudio (replaces legacy SliceAudioPlayer + MP3/WAVs).
// Level events -> one-shots; the saw is a loop whose volume follows the cut, fading
// out as the blade reaches the far edge.

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.saw = null;
    this.volume = 1; // sound effects, 0..1 (music has its own)
    try {
      this.muted = localStorage.getItem('handyman.muted') === '1';
      const v = parseFloat(localStorage.getItem('handyman.sfxVolume'));
      if (Number.isFinite(v)) this.volume = Math.min(1, Math.max(0, v));
    } catch { /* no storage */ }
  }

  /** Browsers start audio only from a user gesture: call from pointerdown/keydown. */
  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      // out: everything (the mute switch); master: sound effects (their volume).
      this.out = this.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 1;
      const comp = this.ctx.createDynamicsCompressor();
      this.out.connect(comp).connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8 * this.volume;
      this.master.connect(this.out);
      this.noiseBuf = this.makeNoise(2);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('handyman.muted', m ? '1' : '0'); } catch { /* no storage */ }
    if (this.out) this.out.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  setVolume(v) {
    this.volume = v;
    try { localStorage.setItem('handyman.sfxVolume', String(v)); } catch { /* no storage */ }
    if (this.master) this.master.gain.setTargetAtTime(0.8 * v, this.ctx.currentTime, 0.05);
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b = 0.97 * b + 0.03 * w; // a little pink-ish body
      d[i] = w * 0.6 + b * 2.5;
    }
    return buf;
  }

  noise({ t = 0, dur = 0.2, type = 'bandpass', freq = 1000, q = 1, gain = 0.5, attack = 0.002, sweepTo = null } = {}) {
    const ctx = this.ctx, now = ctx.currentTime + t;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, now);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, now + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(now, Math.random() * 1.5);
    src.stop(now + dur + 0.05);
  }

  tone({ t = 0, freq = 440, dur = 0.3, type = 'sine', gain = 0.3, attack = 0.005, slideTo = null } = {}) {
    const ctx = this.ctx, now = ctx.currentTime + t;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + dur + 0.05);
  }

  /** A wooden knock: a short low sine + a click of filtered noise. */
  knock(pitch = 1, gain = 0.5) {
    this.tone({ freq: 190 * pitch, slideTo: 120 * pitch, dur: 0.12, gain: gain * 0.8 });
    this.tone({ freq: 620 * pitch, dur: 0.05, type: 'triangle', gain: gain * 0.25 });
    this.noise({ freq: 2200 * pitch, q: 2, dur: 0.04, gain: gain * 0.6 });
  }

  startSaw() {
    const ctx = this.ctx;
    this.stopSaw();
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 1.4;
    // The stroke: the blade pushes and pulls ~7 times a second.
    const stroke = ctx.createGain();
    stroke.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.5;
    lfo.connect(lfoGain).connect(stroke.gain);
    const lfo2 = ctx.createOscillator(); // pitch of the stroke wobbles with it
    lfo2.frequency.value = 7;
    const lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 700;
    lfo2.connect(lfo2Gain).connect(bp.frequency);
    const vol = ctx.createGain();
    vol.gain.value = 0;
    vol.gain.setTargetAtTime(0.55, ctx.currentTime, 0.02);
    src.connect(bp).connect(stroke).connect(vol).connect(this.master);
    src.start();
    lfo.start();
    lfo2.start();
    this.saw = { src, lfo, lfo2, vol };
  }

  /** progress 0..1 of the cut: the saw fades over the last 40%. */
  sawProgress(p) {
    if (!this.saw) return;
    const v = p < 0.6 ? 0.55 : 0.55 * Math.max(0, (1 - p) / 0.4);
    this.saw.vol.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  stopSaw() {
    if (!this.saw) return;
    const { src, lfo, lfo2, vol } = this.saw;
    const t = this.ctx.currentTime;
    vol.gain.setTargetAtTime(0, t, 0.03);
    for (const n of [src, lfo, lfo2]) n.stop(t + 0.2);
    this.saw = null;
  }

  chime() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this.tone({ t: i * 0.09, freq: f, dur: 1.1, type: 'triangle', gain: 0.18 });
      this.tone({ t: i * 0.09, freq: f * 2, dur: 0.6, type: 'sine', gain: 0.05 });
    });
  }

  /** Called every frame with the level's events and its running activities. */
  update(level, events) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const e of events) {
      switch (e) {
        case 'Sliced': this.knock(1.3, 0.25); this.startSaw(); break;
        case 'EndSlice': this.knock(0.8, 0.55); break;
        case 'MoveStarted': this.noise({ freq: 1400, q: 1.5, dur: 0.06, gain: 0.12 }); break;
        case 'MoveEnded': this.knock(0.9, 0.25); break;
        case 'Snapped': this.knock(1.0, 0.6); break;
        case 'UndoStarted': case 'UndoSliceStarted':
          this.noise({ type: 'bandpass', freq: 2500, sweepTo: 500, q: 1.2, dur: 0.18, gain: 0.25, attack: 0.03 }); break;
        case 'Returned':
          // a dull low "no" first, then the whoosh home
          this.tone({ freq: 110, slideTo: 70, dur: 0.18, type: 'triangle', gain: 0.22 });
          this.tone({ t: 0.09, freq: 92, slideTo: 60, dur: 0.2, type: 'triangle', gain: 0.16 });
          this.noise({ type: 'bandpass', freq: 400, sweepTo: 1800, q: 0.9, dur: 0.35, gain: 0.22, attack: 0.05 });
          this.knock(0.85, 0.3); break;
        case 'RedoStarted':
          this.noise({ type: 'bandpass', freq: 500, sweepTo: 2500, q: 1.2, dur: 0.18, gain: 0.25, attack: 0.03 }); break;
        case 'Completed': this.chime(); break;
      }
    }
    const saw = level?.activities.find((a) => a.kind === 'slicing');
    if (saw) this.sawProgress(saw.progress);
    else if (this.saw) this.stopSaw();
  }

  /** A nail hammered in: a hard knock with a short metallic ring. i: which nail (pitch walk). */
  nail(i = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const p = 1 + ((i * 7) % 5) * 0.03;
    this.knock(1.15 * p, 0.55);
    this.tone({ freq: 2350 * p, dur: 0.09, type: 'triangle', gain: 0.05 });
    this.tone({ freq: 3710 * p, dur: 0.06, type: 'sine', gain: 0.03 });
  }

  /** Stars popping in on the completed card (timed to the CSS: 0.25 s + i * 0.28 s). */
  stars(n) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const notes = [783.99, 987.77, 1174.66];
    for (let i = 0; i < n; i++) {
      this.tone({ t: 0.25 + i * 0.28, freq: notes[i], dur: 0.5, type: 'triangle', gain: 0.16 });
      this.tone({ t: 0.25 + i * 0.28, freq: notes[i] * 2, dur: 0.3, type: 'sine', gain: 0.05 });
    }
  }

  /** Something unlocked (a badge, a wood, a chapter): a quick rising sparkle after delay s. */
  unlocked(delay = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    [1318.5, 1568, 2093, 2637].forEach((f, i) => {
      this.tone({ t: delay + i * 0.07, freq: f, dur: 0.22, type: 'sine', gain: 0.07 });
    });
    this.tone({ t: delay + 0.28, freq: 1046.5, dur: 0.6, type: 'triangle', gain: 0.06 });
  }

  /** A soft ratchet tick while a piece turns. */
  tick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.noise({ freq: 3200, q: 3, dur: 0.025, gain: 0.07 });
    this.tone({ freq: 1400, dur: 0.02, type: 'triangle', gain: 0.025 });
  }

  /** UI click. */
  click() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.knock(1.6, 0.18);
  }
}
