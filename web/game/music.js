// Background music: a shuffled playlist, each track playing into the next.
//
// For now the tracks are the 3 legacy MP3s (a stopgap until generated music lands).
// They stream through one shared <audio> element, routed by createMediaElementSource
// into the music gain, then into the audio output: the sound mute mutes music too, and the
// separate music toggle (localStorage "handyman.music") only this.
//
// A track is anything with this interface, so generated (WebAudio-synthesized) tracks
// can join the playlist later by adding a factory to TRACKS:
//   start(out)  begin playing; out = { ctx, bus, player } (bus: the music GainNode)
//   pause() / resume()
//   stop()      end it and free what it holds
//   onEnded     set by the player; the track calls it once when it finishes on its own

const MUSIC_KEY = 'handyman.music';
const VOLUME = 0.3; // of the audio output, at music volume 1

/** Fisher-Yates with an injectable rand (tests use the seeded rng). */
export function shuffle(items, rand = Math.random) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Plays every item once per round in a fresh shuffle; never the same item twice in a row. */
export class Playlist {
  constructor(items, rand = Math.random) {
    this.items = items;
    this.rand = rand;
    this.queue = [];
    this.last = null;
  }

  next() {
    if (!this.items.length) return null;
    if (!this.queue.length) {
      this.queue = shuffle(this.items, this.rand);
      if (this.queue.length > 1 && this.queue[0] === this.last) this.queue.push(this.queue.shift());
    }
    this.last = this.queue.shift();
    return this.last;
  }
}

/** The music toggle, on unless turned off. */
export function loadMusicEnabled(storage = globalThis.localStorage) {
  try { return storage?.getItem(MUSIC_KEY) !== '0'; } catch { return true; }
}

export function saveMusicEnabled(on, storage = globalThis.localStorage) {
  try { storage?.setItem(MUSIC_KEY, on ? '1' : '0'); } catch { /* no storage */ }
}

/**
 * The one <audio> element every MP3 track plays through. One element, not one per
 * track: a media element can be wired into the graph only once, and iOS lets an element
 * keep playing new sources only after it was first played from a gesture.
 */
class MediaPlayer {
  constructor(ctx, bus) {
    this.el = new globalThis.Audio();
    this.el.preload = 'none';
    this.owner = null;
    this.src = ctx.createMediaElementSource(this.el);
    this.src.connect(bus);
    this.el.addEventListener('ended', () => this.owner?.onEnded?.());
    this.el.addEventListener('error', () => this.owner?.onError?.());
    this.el.addEventListener('playing', () => { if (this.owner) this.owner.started = true; });
  }

  play(owner, url) {
    this.owner = owner;
    if (url) {
      this.el.preload = 'auto';
      this.el.src = url;
    }
    // Rejected when not allowed yet (no gesture); Music retries on the next unlock().
    const p = this.el.play();
    p?.catch?.(() => { if (this.owner === owner) owner.blocked = true; });
  }

  pause(owner) { if (this.owner === owner) this.el.pause(); }

  release(owner) {
    if (this.owner !== owner) return;
    this.el.pause();
    this.owner = null;
  }
}

// Keeping the tracks on the device, for music offline. The page gets each track's content
// hash (<meta name="hm-music">, {name: hash}). A track plays from its saved copy when the
// saved hash matches; otherwise it streams, and a full copy is saved in the background
// (tagged with its hash). A new app version with the same files downloads nothing.
const STORE = 'hm-music';
const HASH_HEADER = 'x-hm-hash';
function musicHashes() {
  try { return JSON.parse(globalThis.document?.querySelector('meta[name="hm-music"]')?.content || '{}') ?? {}; } catch { return {}; }
}
const nameOf = (url) => url.split('/').pop();

export const musicStore = {
  hashes: musicHashes(),
  ready: new Map(), // name -> object URL of the saved copy (current hash)
  saving: new Set(),
  usable() { return !!globalThis.caches && Object.keys(this.hashes).length > 0; },
  key(name) { return new URL('/music/' + name, globalThis.location?.href ?? 'http://localhost/').href; },

  /** At startup: the saved copies still current become ready; ones no longer used go. */
  async init() {
    if (!this.usable()) return;
    try {
      const c = await caches.open(STORE);
      for (const req of await c.keys()) {
        const name = nameOf(new URL(req.url).pathname), res = await c.match(req);
        if (!this.hashes[name]) { await c.delete(req); continue; } // a track no longer in the game
        if (res?.headers.get(HASH_HEADER) === this.hashes[name]) this.ready.set(name, URL.createObjectURL(await res.blob()));
      }
    } catch { /* no storage: it just streams */ }
  },

  /** What to play for url: the saved copy, else the stream (and save it meanwhile). */
  source(url) {
    const name = nameOf(url);
    const saved = this.ready.get(name);
    if (saved) return saved;
    this.save(url);
    return url;
  },

  /** Download a full copy and keep it (one at a time per track). */
  async save(url) {
    const name = nameOf(url), want = this.hashes[name];
    if (!this.usable() || !want || this.ready.has(name) || this.saving.has(name)) return;
    this.saving.add(name);
    try {
      const res = await fetch(url);
      if (res.status !== 200) return;
      const blob = await res.blob();
      const c = await caches.open(STORE);
      await c.put(this.key(name), new Response(blob, { headers: { 'Content-Type': 'audio/mpeg', [HASH_HEADER]: want } }));
      this.ready.set(name, URL.createObjectURL(blob));
    } catch { /* offline, or no space: try again another time */ } finally {
      this.saving.delete(name);
    }
  },

  /** Save every track not saved yet, one after another (after the music has started). */
  async saveAll(urls) {
    for (const url of urls) await this.save(url);
  },
};
musicStore.init();

/** An MP3: streamed (relative URL, follows the page's <base>), or played from its saved copy. */
export class Mp3Track {
  constructor(title, url) {
    this.title = title;
    this.url = url;
    this.onEnded = null;
    this.player = null;
    this.blocked = false;
    this.started = false; // set once audio flows
  }

  start(out) {
    this.player = out.player;
    this.blocked = false;
    this.player.play(this, musicStore.source(this.url));
  }

  pause() { this.player?.pause(this); }

  resume() {
    this.blocked = false;
    this.player?.play(this);
  }

  stop() {
    this.player?.release(this);
    this.player = null;
  }

  // A track that fails to load is skipped like one that ended.
  onError() { this.onEnded?.(); }
}

/** "on-the-prowl.mp3" -> "On The Prowl". */
export const trackTitle = (file) => file.replace(/\.mp3$/, '').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** The MP3s this build has (<meta name="hm-tracks">, from web/music). None in a build from
 * the public source: the tracks are licensed for the hosted game only. */
export function trackFiles() {
  try {
    const j = JSON.parse(globalThis.document?.querySelector('meta[name="hm-tracks"]')?.content || '[]');
    return Array.isArray(j) ? j.filter((f) => typeof f === 'string' && /^[\w.-]+\.mp3$/.test(f)) : [];
  } catch { return []; }
}

/** The playlist: factories, so each play gets a fresh track. Add generated tracks here. */
export const TRACKS = trackFiles().map((f) => () => new Mp3Track(trackTitle(f), 'music/' + f));

export class Music {
  constructor(audio, tracks = TRACKS) {
    this.audio = audio;
    this.enabled = loadMusicEnabled();
    this.playlist = new Playlist(tracks);
    this.available = tracks.length > 0; // no tracks in this build: no music controls
    this.track = null;
    this.out = null;
    this.hidden = false;
    this.skips = 0;
    this.volume = 1;
    try {
      const v = parseFloat(globalThis.localStorage?.getItem('handyman.musicVolume'));
      if (Number.isFinite(v)) this.volume = Math.min(1, Math.max(0, v));
    } catch { /* no storage */ }
    globalThis.document?.addEventListener('visibilitychange', () => {
      this.hidden = document.visibilityState === 'hidden';
      if (this.hidden) this.track?.pause();
      else if (this.enabled && this.track) this.track.resume();
    });
  }

  /** Call from the same user gestures as audio.unlock() (after it): starts the music. */
  unlock() {
    const { ctx, out } = this.audio;
    if (!ctx || !this.available) return;
    if (!this.out) {
      const bus = ctx.createGain();
      bus.gain.value = this.enabled ? this.level() : 0;
      bus.connect(out);
      this.out = { ctx, bus, player: new MediaPlayer(ctx, bus) };
    }
    if (!this.enabled || this.hidden) return;
    if (!this.track) this.playNext();
    else if (this.track.blocked) this.track.resume();
  }

  playNext() {
    this.track?.stop();
    // Every track failing (offline, say): give up until the next toggle or reload.
    if (this.skips >= this.playlist.items.length) { this.track = null; return; }
    const make = this.playlist.next();
    const track = make();
    track.onEnded = () => {
      if (this.track !== track) return;
      // A track that ends before it ever played failed to load: count it.
      this.skips = track.started ? 0 : this.skips + 1;
      this.playNext();
    };
    this.track = track;
    track.start(this.out);
    // Once music plays, keep the other tracks on the device too (offline music), quietly.
    if (!this.savingAll) {
      this.savingAll = true;
      setTimeout(() => musicStore.saveAll(TRACKS.map((f) => f()).filter((t) => t.url).map((t) => t.url)), 8000);
    }
  }

  setEnabled(on) {
    this.enabled = on;
    saveMusicEnabled(on);
    if (!this.out) return; // starts on unlock()
    const { ctx, bus } = this.out;
    bus.gain.cancelScheduledValues(ctx.currentTime);
    bus.gain.setTargetAtTime(on ? this.level() : 0, ctx.currentTime, 0.15);
    if (on) {
      this.skips = 0;
      if (!this.track) this.playNext();
      else this.track.resume();
    } else {
      const track = this.track;
      setTimeout(() => { if (!this.enabled && this.track === track) track?.pause(); }, 600);
    }
  }

  level() { return VOLUME * this.volume; }

  setVolume(v) {
    this.volume = v;
    try { localStorage.setItem('handyman.musicVolume', String(v)); } catch { /* no storage */ }
    if (this.out && this.enabled) this.out.bus.gain.setTargetAtTime(this.level(), this.out.ctx.currentTime, 0.1);
  }

}
