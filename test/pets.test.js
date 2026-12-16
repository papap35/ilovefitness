import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, STAGES, FOODS, FULL_DECAY, AWAY_DAYS, stageOf, branchOf, petStatus, petLook, newPet, feed, onWorkout, dropsFor, addItems, hatchSpecies, PET_LINES } from '../public/pets.js';

const T = '2026-12-16';
const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };

test('成長階段：蛋 → 寶寶 → 小肌 → 少年 → 成年', () => {
  assert.equal(stageOf(0), 0);
  assert.equal(stageOf(19), 0);
  assert.equal(stageOf(20), 1);
  assert.equal(stageOf(119), 1);
  assert.equal(stageOf(120), 2);
  assert.equal(stageOf(800), STAGES.length - 1);
  assert.equal(stageOf(99999), STAGES.length - 1);
});

test('進化方向看練最多的部位，胸和核心有加權', () => {
  assert.equal(branchOf({ leg: 100, chest: 10, core: 10 }), 'leg');
  assert.equal(branchOf({ leg: 100, chest: 41, core: 0 }), 'chest'); // 41×2.5 > 100
  assert.equal(branchOf({ leg: 100, chest: 0, core: 70 }), 'core');  // 70×1.5 > 100
  assert.equal(branchOf({}), 'leg');
});

test('飽足度每天下降，餓到 0 會睡著，太久沒運動會離家出走', () => {
  const p = newPet('jiji', 'a', T, { xp: 120, full: 90 });
  assert.equal(petStatus(p, T, T).full, 90);
  assert.equal(petStatus(p, T, T).mood, 'happy');
  assert.equal(petStatus(p, add(T, 1), T).full, 90 - FULL_DECAY);
  assert.equal(petStatus(p, add(T, 1), T).mood, 'normal');
  assert.equal(petStatus(p, add(T, 2), add(T, 2)).mood, 'normal');   // 剛好 30
  assert.equal(petStatus({ ...p, full: 89 }, add(T, 2), add(T, 2)).mood, 'hungry'); // 29
  assert.equal(petStatus(p, add(T, 3), add(T, 3)).mood, 'asleep');            // 餓扁但昨天有練：只是睡著
  assert.equal(petStatus(p, add(T, 3), add(T, 3 - AWAY_DAYS)).mood, 'away'); // 餓扁又好幾天沒練：離家出走
  assert.equal(petStatus(p, add(T, 30), null).full, 0);                       // 不會變負的
  // 蛋不會離家出走
  assert.equal(petStatus(newPet('mochi', 'e', T, { full: 0 }), add(T, 9), null).mood, 'asleep');
});

test('成長進度條', () => {
  const s = petStatus(newPet('jiji', 'a', T, { xp: 70 }), T, T); // 寶寶 20 → 小肌 120
  assert.equal(s.stageName, '寶寶');
  assert.equal(s.next, 120);
  assert.equal(s.frac, 0.5);
  const adult = petStatus(newPet('jiji', 'a', T, { xp: 900 }), T, T);
  assert.equal(adult.next, null);
  assert.equal(adult.frac, 1);
  assert.ok(adult.branch);
});

test('餵食：加飽足度和成長值，吃飽了、離家出走都不能餵', () => {
  const p = newPet('jiji', 'a', T, { xp: 0, full: 40 });
  const r = feed(p, 'kibble', T, T);
  assert.equal(r.pet.full, 40 + FOODS.kibble.full);
  assert.equal(r.pet.xp, FOODS.kibble.xp);
  assert.equal(p.full, 40, '不改原本的物件');
  assert.match(feed(p, 'cake', T, T).error, /沒有/);
  assert.match(feed({ ...p, full: 100 }, 'kibble', T, T).error, /吃飽/);
  const gone = newPet('jiji', 'a', T, { xp: 200, full: 10 });
  assert.match(feed(gone, 'kibble', add(T, 5), T).error, /離家出走/);
  // 飽足度最多 100，前幾天餓掉的會先結算
  const old = newPet('jiji', 'a', add(T, -1), { full: 90 });
  assert.equal(feed(old, 'protein', T, T).pet.full, 100);
  assert.equal(feed(old, 'kibble', T, T).pet.full, 90 - FULL_DECAY + FOODS.kibble.full);
});

test('餵到孵化、長大會回報 grew，成年那一刻定下進化方向', () => {
  const egg = newPet('mochi', 'e', T, { xp: 10, full: 0 });
  const r = feed(egg, 'kibble', T, T);
  assert.equal(r.grew, true);
  assert.equal(r.stage, 1);
  const teen = { ...newPet('jiji', 'a', T, { xp: 790, full: 0 }), reps: { leg: 0, chest: 50, core: 0 } };
  const a = feed(teen, 'kibble', T, T);
  assert.equal(a.stage, STAGES.length - 1);
  assert.equal(a.pet.branch, 'chest');
  // 之後再怎麼練腿，方向也不會變
  const later = onWorkout(a.pet, { squat: 9999 }, T, T).pet;
  assert.equal(petStatus(later, T, T).branch, 'chest');
  assert.equal(feed(teen, 'kibble', T, T).grew, true);
  assert.equal(feed({ ...teen, xp: 0 }, 'kibble', T, T).grew, false);
});

test('練完：記下部位，離家出走的會回家', () => {
  const p = newPet('jiji', 'a', T, { xp: 200, full: 50 });
  const r = onWorkout(p, { squat: 20, lunge: 10, pushup: 8, situp: 15, plank: 30, bogus: 99, jack: -5 }, T, T);
  assert.deepEqual(r.pet.reps, { leg: 30, chest: 8, core: 45 });
  assert.equal(r.back, false);
  assert.equal(r.pet.full, 50);
  const gone = { ...p, full: 0 };
  const b = onWorkout(gone, { squat: 10 }, add(T, 5), T);
  assert.equal(b.back, true);
  assert.equal(b.pet.full, 30);
  assert.equal(petStatus(b.pet, add(T, 5), add(T, 5)).mood, 'normal');
  assert.deepEqual(onWorkout(null, {}, T, T), { pet: null });
});

test('掉落物', () => {
  assert.deepEqual(dropsFor('workout', seq(0.9, 0.9, 0.9)), { kibble: 2, protein: 0, shard: 0 });
  assert.deepEqual(dropsFor('workout', seq(0.1, 0.1, 0.05)), { kibble: 3, protein: 1, shard: 1 });
  assert.deepEqual(dropsFor('mini', seq(0)), { kibble: 1, protein: 0, shard: 0 });
  assert.equal(dropsFor('chest').shard, 1);
  assert.equal(dropsFor('checkin7').shard, 2);
  assert.equal(dropsFor('badge').shard, 1);
  assert.deepEqual(dropsFor('nothing'), { kibble: 0, protein: 0, shard: 0 });
  assert.deepEqual(addItems({ kibble: 2, hat: 1 }, { kibble: 3, shard: 1, protein: 0 }), { kibble: 5, protein: 0, shard: 1, hat: 1 });
  assert.deepEqual(addItems(undefined, {}), { kibble: 0, protein: 0, shard: 0 });
});

test('孵蛋：先孵沒有的品種，不會孵出柳丁肌肌，稀有的機率比較低', () => {
  const all = Object.keys(SPECIES).filter(k => k !== 'jiji');
  const counts = Object.fromEntries(all.map(k => [k, 0]));
  let x = 0;
  const rng = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 6000; i++) counts[hatchSpecies(['jiji'], rng)]++;
  assert.equal(counts.jiji, undefined);
  assert.ok(counts.mochi > counts.matcha && counts.matcha > counts.mango, JSON.stringify(counts));
  assert.ok(counts.mango > 0);
  // 只差一種沒有，一定孵到那一種
  assert.equal(hatchSpecies(all.filter(k => k !== 'boba'), Math.random), 'boba');
  // 全部都有了就隨便孵（可以重複）
  assert.ok(all.includes(hatchSpecies(['jiji', ...all], () => 0.999)));
});

test('外觀與台詞', () => {
  const p = newPet('matcha', 'm', T, { xp: 900 });
  assert.deepEqual(Object.keys(petLook(p, T, T)).sort(), ['branch', 'mood', 'species', 'stage']);
  assert.equal(petLook(null, T, T), null);
  for (const m of ['happy', 'normal', 'hungry', 'asleep', 'away']) assert.ok(PET_LINES[m]?.length, m);
  for (const s of Object.values(SPECIES)) assert.match(s.body + s.belly + s.arm, /^(#[0-9a-f]{6}){3}$/);
});
