import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekStart, weekDays, weekProgress, weekLine, creditMinutes, GOAL_MIN } from '../public/week.js';

const H = (...dates) => Object.fromEntries(dates.map(d => [d, { long: 1, sessions: 1 }]));

test('週一換週：週一開始、週日結束，跨月跨年也一樣', () => {
  assert.equal(weekStart('2026-12-14'), '2026-12-14'); // 週一
  assert.equal(weekStart('2026-12-20'), '2026-12-14'); // 週日還是同一週
  assert.equal(weekStart('2026-12-21'), '2026-12-21'); // 下週一換新的一週
  assert.equal(weekStart('2027-01-01'), '2026-12-28'); // 跨年
  assert.equal(weekStart('2026-03-01'), '2026-02-23'); // 跨月
  assert.deepEqual(weekDays('2026-12-17'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
});

test('時區：日期是當地的字串，不受執行環境時區影響', () => {
  const tz = process.env.TZ;
  for (const z of ['UTC', 'Asia/Taipei', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    process.env.TZ = z;
    assert.equal(weekStart('2026-12-20'), '2026-12-14', z);
    assert.equal(weekProgress(H('2026-12-14'), '2026-12-20').done, 1, z);
  }
  process.env.TZ = tz;
});

test('只算本週、滿 30 分鐘的「天數」：同一天兩次只算 1 天，上週的不算', () => {
  const h = { ...H('2026-12-13', '2026-12-14', '2026-12-16'), '2026-12-15': { sessions: 2, long: 0 }, '2026-12-16': { long: 2 } };
  const p = weekProgress(h, '2026-12-17');
  assert.equal(p.done, 2);
  assert.equal(p.need, 1);
  assert.deepEqual(p.days.map(d => d.ok), [true, false, true, false, false, false, false]);
});

test('跨午夜：算在按下完成那天（下一週的週一），不會算回上週', () => {
  // 週日 23:50 開始、週一 00:25 完成 → 前端用完成當下的日期寫入
  const p = weekProgress(H('2026-12-21'), '2026-12-21');
  assert.equal(p.done, 1);
  assert.equal(weekProgress(H('2026-12-21'), '2026-12-20').done, 0);
});

test('落後程度：週四 0 次、週六還差 1 次、週日來不及', () => {
  const thu = weekProgress({}, '2026-12-17');
  assert.equal(thu.left, 4); assert.equal(thu.state, 'tight');
  assert.match(weekLine(thu), /週四了還 0 次/);
  const fri = weekProgress({}, '2026-12-18');
  assert.equal(fri.state, 'must');
  const sat = weekProgress(H('2026-12-14', '2026-12-16'), '2026-12-19');
  assert.equal(sat.state, 'tight'); assert.match(weekLine(sat), /還差 1 天/);
  const sun = weekProgress(H('2026-12-14', '2026-12-16'), '2026-12-20');
  assert.equal(sun.state, 'must'); assert.match(weekLine(sun), /最後機會/);
  const lost = weekProgress(H('2026-12-14'), '2026-12-20');
  assert.equal(lost.state, 'lost'); assert.match(weekLine(lost), /下週一/);
  const mon = weekProgress({}, '2026-12-14');
  assert.equal(mon.state, 'ok'); assert.match(weekLine(mon), /新的一週/);
  // 今天已經算過了，剩下的天數不含今天
  const today = weekProgress(H('2026-12-19'), '2026-12-19');
  assert.equal(today.left, 1); assert.equal(today.state, 'lost');
  const done = weekProgress(H('2026-12-14', '2026-12-15', '2026-12-17'), '2026-12-17');
  assert.equal(done.state, 'done'); assert.match(weekLine(done), /達成/);
  for (const d of ['2026-12-14', '2026-12-17', '2026-12-20']) for (const h of [{}, H('2026-12-14')]) assert.ok(weekLine(weekProgress(h, d)).length > 5);
});

test('分鐘數：放著不動不算，最多承認預估時間的 1.5 倍', () => {
  assert.equal(creditMinutes(31 * 60000, 31 * 60), 31);
  assert.equal(creditMinutes(90 * 60000, 31 * 60), 47); // 開著放 90 分鐘
  assert.ok(creditMinutes(60 * 60000, 13 * 60) < GOAL_MIN); // 輕鬆拖很久也到不了 30
  assert.ok(creditMinutes(60 * 60000, 3 * 60) <= 5); // 急救版
  assert.equal(creditMinutes(-5, 600), 0);
  assert.equal(creditMinutes(999 * 60000, 99 * 60), 120);
});
