import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Daily, dayOf, dailyNumber, depthFor, seedFor, shareText, pastDays, FIRST_DAY } from './daily.js';
import { generateLevel } from './model/puzzlegen.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('daily: day numbers, #3 on 2026-12-01', () => {
  const d = dayOf(new Date(2026, 11, 1, 23, 59));
  assert.equal(dailyNumber(d), 3);
  assert.equal(dayOf(new Date(2026, 11, 2, 0, 1)), d + 1);
  assert.equal(depthFor(d + 5), 4); // 2026-12-06 is a Sunday
});

test('daily: every day of a year generates a level', () => {
  const d0 = dayOf(new Date(2026, 11, 1));
  for (let d = d0; d < d0 + 365; d++) assert.ok(generateLevel(seedFor(d), depthFor(d), { plank: 'any' }), `day ${d}`);
});

test('daily: best result and streak', () => {
  const D = new Daily(mem());
  D.record(100, 3, 2);
  D.record(100, 4, 1);
  assert.deepEqual(D.get(100), { cuts: 3, stars: 2 });
  D.record(99, 3, 3); D.record(98, 3, 3); D.record(96, 3, 3);
  assert.equal(D.streak(100), 3);
  assert.equal(D.streak(101), 3, 'today still open: the streak holds');
  assert.equal(D.streak(102), 0);
  assert.equal(D.bestStreak(), 3);
  assert.match(shareText(100, D.get(100), 3, 3), /★★☆[\s\S]*3 cuts \(par 3\)[\s\S]*3 days/);
  assert.match(shareText(100, { cuts: 3, stars: 3, time: 83 }, 3, 1), /3 cuts \(par 3\)  ⏱ 1:23/);
  D.record(100, 3, 2, { time: 50 }); assert.equal(D.get(100).time, 50, 'same result, faster: kept');
});

test('daily: a missed day played later does not mend the streak', () => {
  const D = new Daily(mem());
  D.record(100, 3, 3); D.record(98, 3, 3);
  D.record(99, 3, 3, { late: true });
  assert.equal(D.streak(100), 1);
  assert.equal(D.bestStreak(), 1);
  D.record(97, 3, 3); D.record(97, 2, 3, { late: true });
  assert.equal(D.get(97).late, undefined, 'an on-time result stays on time');
  assert.deepEqual(pastDays(FIRST_DAY + 2), [FIRST_DAY + 1, FIRST_DAY]);
});
