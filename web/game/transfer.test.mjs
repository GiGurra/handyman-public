import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportCode, importCode, decodeCode } from './transfer.js';

class Mem {
  constructor(o = {}) { this.m = new Map(Object.entries(o)); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  get(k) { return JSON.parse(this.getItem(k)); }
}

test('transfer: a code round-trips onto an empty device', () => {
  const src = new Mem({
    'handyman.progress': JSON.stringify({ best: { 'easy/a': 3, 'easy/b': 1 } }),
    'handyman.daily': JSON.stringify({ 20786: { cuts: 3, stars: 3, time: 40 } }),
    'handyman.counts': JSON.stringify({ made: 2 }),
    'handyman.myFloors': JSON.stringify(['abc']),
    'handyman.wood': 'walnut',
    'unrelated.key': 'x',
  });
  const dst = new Mem();
  const sum = importCode(exportCode(src), dst);
  assert.deepEqual(sum, { floors: 2, stars: 4, dailies: 1 });
  assert.deepEqual(dst.get('handyman.progress').best, { 'easy/a': 3, 'easy/b': 1 });
  assert.equal(dst.getItem('handyman.wood'), 'walnut');
  assert.equal(dst.getItem('unrelated.key'), null);
});

test('transfer: merging never lowers what the device already has', () => {
  const dst = new Mem({
    'handyman.progress': JSON.stringify({ best: { 'easy/a': 3, 'easy/c': 2 } }),
    'handyman.daily': JSON.stringify({ 1: { cuts: 2, stars: 3, time: 30 }, 2: { cuts: 5, stars: 1 } }),
    'handyman.counts': JSON.stringify({ made: 5, quick: 1 }),
    'handyman.myFloors': JSON.stringify(['mine']),
    'handyman.shift': JSON.stringify({ best: 200 }),
    'handyman.wood': 'pine',
  });
  const src = new Mem({
    'handyman.progress': JSON.stringify({ best: { 'easy/a': 1, 'easy/b': 2 } }),
    'handyman.daily': JSON.stringify({ 1: { cuts: 2, stars: 3, time: 50 }, 2: { cuts: 3, stars: 3 } }),
    'handyman.counts': JSON.stringify({ made: 1, randoms: 4 }),
    'handyman.myFloors': JSON.stringify(['theirs', 'mine']),
    'handyman.shift': JSON.stringify({ best: 150 }),
    'handyman.wood': 'cherry',
  });
  importCode(exportCode(src), dst);
  assert.deepEqual(dst.get('handyman.progress').best, { 'easy/a': 3, 'easy/b': 2, 'easy/c': 2 });
  assert.equal(dst.get('handyman.daily')[1].time, 30); // the faster one stays
  assert.equal(dst.get('handyman.daily')[2].stars, 3); // the better one comes in
  assert.deepEqual(dst.get('handyman.counts'), { made: 5, quick: 1, randoms: 4 });
  assert.deepEqual(dst.get('handyman.myFloors'), ['mine', 'theirs']);
  assert.equal(dst.get('handyman.shift').best, 150);
  assert.equal(dst.getItem('handyman.wood'), 'pine'); // a setting this device has stays
});

test('transfer: junk is refused with a message; a pasted link works too', () => {
  assert.throws(() => decodeCode('hello'), /not a Handyman progress code/);
  assert.throws(() => decodeCode('HM1.%%%'), /damaged/);
  const code = exportCode(new Mem({ 'handyman.progress': JSON.stringify({ best: { x: 3 } }) }));
  assert.throws(() => decodeCode(code.slice(0, code.length - 6)), /damaged|unknown/);
  const dst = new Mem();
  importCode(`https://example.org/#import=${code}`, dst);
  assert.equal(dst.get('handyman.progress').best.x, 3);
});
