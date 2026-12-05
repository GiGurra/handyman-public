import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Playlist, shuffle, loadMusicEnabled, saveMusicEnabled, TRACKS, Mp3Track, trackTitle, trackFiles } from './music.js';
import { rng } from './model/puzzlegen.js';
import { readdirSync } from 'node:fs';

test('shuffle is a permutation and repeatable for a seed', () => {
  const items = [1, 2, 3, 4, 5];
  const a = shuffle(items, rng(7));
  assert.deepEqual([...a].sort(), items);
  assert.deepEqual(shuffle(items, rng(7)), a);
  assert.deepEqual(items, [1, 2, 3, 4, 5], 'input untouched');
});

for (const n of [2, 3, 5]) {
  test(`playlist of ${n}: every round plays each once, never the same twice in a row`, () => {
    const items = Array.from({ length: n }, (_, i) => i);
    for (let seed = 1; seed <= 50; seed++) {
      const p = new Playlist(items, rng(seed));
      let prev = null;
      for (let round = 0; round < 6; round++) {
        const seen = new Set();
        for (let i = 0; i < n; i++) {
          const x = p.next();
          assert.notEqual(x, prev, `seed ${seed}: repeat`);
          seen.add(x);
          prev = x;
        }
        assert.equal(seen.size, n, `seed ${seed}: round ${round} played each once`);
      }
    }
  });
}

test('playlist of one repeats it; empty gives null', () => {
  const p = new Playlist(['a']);
  assert.equal(p.next(), 'a');
  assert.equal(p.next(), 'a');
  assert.equal(new Playlist([]).next(), null);
});

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}

test('music toggle: on by default, persisted under handyman.music', () => {
  const s = memStorage();
  assert.equal(loadMusicEnabled(s), true);
  saveMusicEnabled(false, s);
  assert.equal(s.m.get('handyman.music'), '0');
  assert.equal(loadMusicEnabled(s), false);
  saveMusicEnabled(true, s);
  assert.equal(loadMusicEnabled(s), true);
});

test('music toggle survives storage that throws', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(loadMusicEnabled(bad), true);
  saveMusicEnabled(false, bad);
});

test('the playlist is the tracks the page lists, titled from their file names', () => {
  assert.deepEqual(TRACKS, []); // no page here: no tracks, no music
  assert.equal(trackTitle('on-the-prowl.mp3'), 'On The Prowl');
  globalThis.document = { querySelector: () => ({ content: '["duck-soup.mp3","../x.mp3","bad name.mp3",3]' }) };
  try { assert.deepEqual(trackFiles(), ['duck-soup.mp3']); } finally { delete globalThis.document; }
  const t = new Mp3Track(trackTitle('duck-soup.mp3'), 'music/duck-soup.mp3');
  for (const m of ['start', 'pause', 'resume', 'stop']) assert.equal(typeof t[m], 'function');
});

test('every MP3 in web/music is a valid track name', () => {
  for (const f of readdirSync(new URL('../music/', import.meta.url)).filter((f) => f.endsWith('.mp3'))) assert.match(f, /^[\w.-]+\.mp3$/);
});
