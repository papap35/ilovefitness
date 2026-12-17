import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARDIO_IDS, checkEntry, cardioXp, allowedDates, dropKind, DAY_MINUTES, DAY_XP } from '../public/cardio.js';
import { cardioAward, award } from '../src/game.js';

const T = '2026-12-17', Y = '2026-12-16';
const U = (o = {}) => ({ xp: 100, gems: 10, streak: 0, best_streak: 0, last_done: null, freezes: 0, lost_streak: 0, xp_boost: 0, ...o });

test('只能記今天或昨天，不能記更早或未來', () => {
  assert.deepEqual(allowedDates(T), [T, Y]);
  assert.equal(checkEntry({ type: 'walk', minutes: 30, date: T }, T).ok, true);
  assert.equal(checkEntry({ type: 'walk', minutes: 30, date: Y }, T).ok, true);
  assert.match(checkEntry({ type: 'walk', minutes: 30, date: '2026-12-15' }, T).error, /今天或昨天/);
  assert.match(checkEntry({ type: 'walk', minutes: 30, date: '2026-12-18' }, T).error, /今天或昨天/);
  assert.equal(allowedDates('2027-01-01')[1], '2026-12-31'); // 跨年
});

test('分鐘數：至少 10 分鐘、單筆最多 180、不認得的種類不行', () => {
  assert.match(checkEntry({ type: 'walk', minutes: 9, date: T }, T).error, /至少/);
  assert.match(checkEntry({ type: 'walk', minutes: 'abc', date: T }, T).error, /至少/);
  assert.match(checkEntry({ type: 'walk', minutes: 181, date: T }, T).error, /最多/);
  assert.match(checkEntry({ type: 'fly', minutes: 30, date: T }, T).error, /不認得/);
  assert.equal(checkEntry({ type: 'jog', minutes: 30.9, date: T }, T).minutes, 30);
});

test('每日上限：一天最多 3 小時、經驗值最多 300，不能刷', () => {
  let used = { minutes: 0, xp: 0 }, total = 0;
  for (let i = 0; i < 10; i++) {
    const c = checkEntry({ type: 'swim', minutes: 60, date: T }, T, used);
    if (!c.ok) { assert.match(c.error, /記滿/); break; }
    used = { minutes: used.minutes + c.minutes, xp: used.xp + c.xp }; total += c.xp;
  }
  assert.equal(used.minutes, DAY_MINUTES);
  assert.ok(total <= DAY_XP);
  // 剩 20 分鐘時記 60 分鐘 → 只記 20 分鐘並告知
  const c = checkEntry({ type: 'walk', minutes: 60, date: T }, T, { minutes: 160, xp: 0 });
  assert.equal(c.minutes, 20); assert.equal(c.trimmed, true);
  // 昨天的上限分開算
  assert.equal(checkEntry({ type: 'walk', minutes: 60, date: Y }, T, { minutes: 0, xp: 0 }).ok, true);
});

test('經驗照分鐘和強度算；掉落物 30 分鐘以上跟完整訓練一樣', () => {
  for (const id of CARDIO_IDS) assert.ok(cardioXp(id, 30) >= 30);
  assert.ok(cardioXp('jog', 30) > cardioXp('walk', 30));
  assert.equal(dropKind(30), 'workout');
  assert.equal(dropKind(29), 'mini');
});

test('記今天的有氧：連勝 +1、送鑽石；記昨天的只有經驗', () => {
  const r = cardioAward(U({ streak: 2, last_done: Y }), T, T, { xp: 75, minutes: 30 });
  assert.equal(r.streakUp, true);
  assert.equal(r.ch.streak, 3);
  assert.equal(r.xp, 75 + 3);
  assert.equal(r.gems, 15 + 15); // 連勝 +1 的 15 + 3 天里程碑的 15
  const short = cardioAward(U(), T, T, { xp: 15, minutes: 10 });
  assert.equal(short.gems, 5);
  const y = cardioAward(U({ streak: 2, last_done: '2026-12-15' }), T, Y, { xp: 60, minutes: 40 });
  assert.equal(y.streakUp, false); assert.equal(y.ch.streak, undefined); assert.equal(y.gems, 0); assert.equal(y.xp, 60);
  // 今天已經練過了：不再加連勝
  const again = cardioAward(U({ streak: 5, last_done: T }), T, T, { xp: 40, minutes: 20 });
  assert.equal(again.streakUp, false); assert.equal(again.xp, 40);
  // 雙倍經驗券
  const b = cardioAward(U({ xp_boost: 2, last_done: T }), T, T, { xp: 40, minutes: 20 });
  assert.equal(b.xp, 80); assert.equal(b.ch.xp_boost, 1);
});

test('重訓的獎勵在抽出共用的連勝邏輯後不變', () => {
  const r = award(U({ streak: 6, last_done: Y, freezes: 0 }), T, { total: 10 });
  assert.equal(r.ch.streak, 7); assert.equal(r.gems, 15 + 35); assert.equal(r.ch.freezes, 1); assert.equal(r.xp, 10 + 30 + 7);
});
