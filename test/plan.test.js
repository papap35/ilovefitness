import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EX, LEVELS, LEVEL_ORDER, planFor, estSeconds, activeSeconds, repsFor, countdownFor } from '../public/plan.js';

const WEEK = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2026, 0, 4 + i)).toISOString().slice(0, 10));
const minutes = (lv, xpLv) => WEEK.map(d => estSeconds(planFor(d, lv, xpLv)) / 60);
// 每個難度在 Lv1 的長度（分鐘），一週 7 天都要落在範圍內
const RANGE = { 1: [12, 17], 2: [30, 34], 4: [38, 44], 3: [48, 54], 5: [58, 64] };

test('5 個難度由易到難：輕鬆 → 普通 → 認真 → 地獄 → 魔王；舊的 id 1/2/3 意思不變', () => {
  assert.deepEqual(LEVEL_ORDER.map(id => LEVELS[id].name), ['輕鬆', '普通', '認真', '地獄', '魔王']);
  assert.equal(LEVELS[1].name, '輕鬆');
  assert.equal(LEVELS[2].name, '普通');
  assert.equal(LEVELS[3].name, '地獄');
});

test('每個難度的長度：普通達到運動 333 的 30 分鐘，級距大約 10 分鐘', () => {
  for (const id of LEVEL_ORDER) {
    const [lo, hi] = RANGE[id];
    for (const m of minutes(id, 1)) assert.ok(m >= lo && m <= hi, `${LEVELS[id].name} Lv1 ${m.toFixed(1)} 分不在 ${lo}~${hi}`);
  }
  // 越難越久、真正在動的時間也越多，等級最高時也一樣
  for (const xpLv of [1, 10, 26]) {
    const avg = LEVEL_ORDER.map(id => minutes(id, xpLv).reduce((a, b) => a + b) / 7);
    const act = LEVEL_ORDER.map(id => WEEK.reduce((s, d) => s + activeSeconds(planFor(d, id, xpLv)), 0));
    for (let i = 1; i < avg.length; i++) { assert.ok(avg[i] > avg[i - 1] + 5, `Lv${xpLv} 第 ${i} 級太接近`); assert.ok(act[i] > act[i - 1]); }
  }
  // 等級成長有上限：魔王練到滿級也不會超過 75 分鐘
  for (const m of minutes(5, 99)) assert.ok(m <= 75, `魔王滿級 ${m}`);
});

test('課表結構：暖身 → 肌力動作 → 衝刺間歇 → 收操', () => {
  for (const id of LEVEL_ORDER) for (const d of WEEK) {
    const p = planFor(d, id, 1), L = LEVELS[id];
    assert.equal(p[0].kind, 'warm');
    assert.equal(p.at(-1).kind, 'cool');
    const main = p.filter(x => x.kind === 'main');
    assert.equal(main.length, L.ex);
    assert.equal(new Set(main.map(x => x.id)).size, main.length, '同一天動作不重複');
    assert.ok(main.every(x => x.sets === L.sets && x.rest === L.rest && !EX[x.id].free));
    assert.ok(main.some(x => ['squat', 'lunge', 'jack', 'knee'].includes(x.id)), '一定有腿');
    assert.equal(p.some(x => x.kind === 'hiit'), !!L.hiit, '輕鬆沒有間歇，其他都有');
  }
  // 從普通開始，間歇是拉心跳的關鍵：至少 3 分鐘的全力衝刺
  for (const id of [2, 4, 3, 5]) { const [n, on] = LEVELS[id].hiit; assert.ok(n * on >= 180, LEVELS[id].name); }
});

test('急救版：2 個動作各 1 組，不暖身', () => {
  const p = planFor(WEEK[0], 5, 26, true);
  assert.equal(p.length, 2);
  assert.ok(p.every(x => x.kind === 'main' && x.sets === 1));
  assert.ok(estSeconds(p) < 5 * 60);
});

test('次數：難度越高越多、等級成長最多 +50%，不超過伺服器的上限', () => {
  for (const id of Object.keys(EX).filter(k => !EX[k].free)) {
    const seq = LEVEL_ORDER.map(lv => repsFor(id, lv, 1));
    for (let i = 1; i < seq.length; i++) assert.ok(seq[i] >= seq[i - 1], id);
    assert.ok(repsFor(id, 1, 99) <= Math.round(EX[id].base * 1.5));
  }
  for (const d of WEEK) {
    const p = planFor(d, 5, 99).filter(x => x.kind === 'main');
    for (const x of p) assert.ok(x.sets * x.target <= 400, `${x.id} 一次 ${x.sets * x.target} 超過 400`);
    assert.ok(p.reduce((s, x) => s + x.sets * x.target, 0) <= 1200);
  }
});

test('倒數：口袋模式 7 秒、間歇第 2 回合起 3 秒', () => {
  assert.equal(countdownFor({ id: 'squat', kind: 'main' }, 1), 7);
  assert.equal(countdownFor({ id: 'pushup', kind: 'main' }, 2), 4);
  assert.equal(countdownFor({ id: 'hiit', kind: 'hiit' }, 1), 4);
  assert.equal(countdownFor({ id: 'hiit', kind: 'hiit' }, 2), 3);
});
