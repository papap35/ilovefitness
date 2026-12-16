import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BADGES, evaluate, progress, badgeInfo, TIER_GEMS } from '../public/badges.js';

test('徽章定義：id 不重複、門檻遞增、說明文字都產得出來', () => {
  const ids = new Set();
  for (const b of BADGES) {
    assert.ok(!ids.has(b.id), `重複的 id ${b.id}`); ids.add(b.id);
    assert.ok(b.goals.length >= 1 && b.goals.length <= 5);
    b.goals.forEach((g, i) => { if (i) assert.ok(g > b.goals[i - 1], `${b.id} 門檻沒有遞增`); });
    for (const g of b.goals) assert.ok(b.desc(g).length > 2);
  }
});

test('evaluate：達到門檻才解鎖，已經有的不重複', () => {
  const s = { bestStreak: 7, workouts: 9, reps: 1000 };
  const keys = evaluate(s).map(b => b.key);
  assert.deepEqual(keys.sort(), ['reps:100', 'reps:1000', 'streak:3', 'streak:7', 'workouts:1'].sort());
  assert.deepEqual(evaluate(s, keys), []);
  assert.deepEqual(evaluate({ ...s, workouts: 10 }, keys).map(b => b.key), ['workouts:10']);
});

test('evaluate：沒有資料不會出錯也不會解鎖', () => {
  assert.deepEqual(evaluate({}), []);
  assert.deepEqual(evaluate({ bestStreak: null, workouts: undefined, lostKg: -3 }), []);
});

test('badgeInfo：顏色與鑽石', () => {
  assert.equal(badgeInfo('streak:3').tierName, '銅');
  assert.equal(badgeInfo('streak:365').tierName, '鑽石');
  assert.equal(badgeInfo('streak:365').gems, TIER_GEMS[4]);
  // 只有 3 階的徽章，最後一階是金色
  assert.equal(badgeInfo('early:50').tierName, '金');
  assert.equal(badgeInfo('health:1').tierName, '銅'); // 2 階的第一階
  assert.equal(badgeInfo('health:30').tierName, '金');
  assert.equal(badgeInfo('nope:1'), null);
  assert.equal(badgeInfo('streak:4'), null);
});

test('progress：等級與下一階進度', () => {
  const p = progress({ bestStreak: 10 }, []);
  const st = p.find(x => x.id === 'streak');
  assert.equal(st.level, 2);
  assert.equal(st.next, 30);
  assert.ok(Math.abs(st.frac - 10 / 30) < 1e-9);
  assert.equal(st.tierName, '銀');
  const done = progress({ bestStreak: 999 }).find(x => x.id === 'streak');
  assert.equal(done.next, null); assert.equal(done.frac, 1);
  // 已解鎖的徽章即使數字掉下去（例如體重回升）也算數
  const loss = progress({ lostKg: 0 }, ['loss:1']).find(x => x.id === 'loss');
  assert.equal(loss.level, 1);
  // 訪客模式不顯示需要登入的徽章
  assert.ok(!progress({}, [], { online: false }).some(x => x.id === 'friends'));
});
