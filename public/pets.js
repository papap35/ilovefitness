// 養麻吉：品種、成長、飽足度、進化、掉落（前端訪客模式和 Worker 共用，純函式）
//
// 一隻麻吉：{ id, species, name, xp, full, at, reps: {leg, chest, core}, born }
//   xp   成長值，決定階段（蛋 → 寶寶 → 幼幼 → 少年 → 成年）
//   full 上次記錄時的飽足度（0~100），at 是那天的日期；每天會餓 FULL_DECAY
//   reps 這隻麻吉出戰時你練的次數，成年時決定往哪個方向進化
// 不會死掉：餓到 0 會睡著，太久沒運動會「離家出走」，練一次就回來。

export const SPECIES = {
  jiji: { name: '柳丁麻吉', body: '#ff9f1c', belly: '#ffd08a', arm: '#e08600', rare: 0 },
  mochi: { name: '草莓麻吉', body: '#ffb3c7', belly: '#fff0f4', arm: '#f28aa8', rare: 1 },
  tofu: { name: '豆腐麻吉', body: '#efe8d6', belly: '#ffffff', arm: '#cfc4a8', rare: 1 },
  matcha: { name: '抹茶麻吉', body: '#8bc34a', belly: '#dcedc8', arm: '#689f38', rare: 2 },
  boba: { name: '珍奶麻吉', body: '#c69c6d', belly: '#f1dcc0', arm: '#9c7246', rare: 2 },
  mango: { name: '芒果冰麻吉', body: '#ffd54f', belly: '#fff8d6', arm: '#f9a825', rare: 3 },
};
export const RARITY = ['普通', '少見', '稀有', '傳說'];

export const STAGES = [
  { id: 'egg', name: '蛋', xp: 0, scale: 0.7 },
  { id: 'baby', name: '寶寶', xp: 20, scale: 0.72 },
  { id: 'kid', name: '幼幼', xp: 120, scale: 0.84 },
  { id: 'teen', name: '少年', xp: 350, scale: 0.93 },
  { id: 'adult', name: '成年', xp: 800, scale: 1 },
];
// 成年後依你練最多的部位進化
export const BRANCHES = {
  leg: { name: '飛毛腿', ico: '👟', desc: '深蹲、弓箭步、開合跳、高抬腿練最多' },
  chest: { name: '大力士', ico: '🦸', desc: '伏地挺身練最多' },
  core: { name: '鐵肚皮', ico: '🥇', desc: '捲腹、棒式練最多' },
};
const PART = { squat: 'leg', lunge: 'leg', jack: 'leg', knee: 'leg', pushup: 'chest', situp: 'core', plank: 'core' };

export const FOODS = {
  kibble: { ico: '🍙', name: '能量飯糰', full: 25, xp: 12, desc: '訓練掉落' },
  protein: { ico: '🥤', name: '高蛋白奶昔', full: 50, xp: 35, desc: '商店 💎 40' },
};
export const SHARD = { ico: '🧩', name: '蛋碎片' };
export const SHARDS_PER_EGG = 10;
export const FULL_DECAY = 30;     // 每天掉多少飽足度
export const AWAY_DAYS = 3;       // 幾天沒運動、又餓到 0 會離家出走
export const MAX_PETS = 12;

const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

export function stageOf(xp) {
  let i = 0;
  while (i + 1 < STAGES.length && xp >= STAGES[i + 1].xp) i++;
  return i;
}
export function branchOf(reps = {}) {
  const r = { leg: 0, chest: 0, core: 0, ...reps };
  // 胸和核心的次數本來就比較少，乘上權重才公平
  const score = { leg: r.leg, chest: r.chest * 2.5, core: r.core * 1.5 };
  return Object.keys(score).sort((a, b) => score[b] - score[a])[0];
}

/** 現在的狀態（不修改原本的物件） */
export function petStatus(pet, today, lastWorkout) {
  const full = Math.max(0, (pet.full ?? 60) - FULL_DECAY * Math.max(0, days(pet.at || today, today)));
  const idle = lastWorkout ? days(lastWorkout, today) : Infinity;
  const stage = stageOf(pet.xp || 0);
  const mood = full === 0 && idle >= AWAY_DAYS && stage > 0 ? 'away'
    : full === 0 ? 'asleep' : full < 30 ? 'hungry' : full < 70 ? 'normal' : 'happy';
  const next = STAGES[stage + 1];
  return {
    full, mood, stage, stageName: STAGES[stage].name, scale: STAGES[stage].scale,
    next: next ? next.xp : null, frac: next ? (pet.xp - STAGES[stage].xp) / (next.xp - STAGES[stage].xp) : 1,
    branch: stage === STAGES.length - 1 ? (pet.branch || branchOf(pet.reps)) : null,
  };
}

/** 外觀：給畫麻吉的函式用，也存在 cosmetics.pet 讓好友看得到 */
export function petLook(pet, today, lastWorkout) {
  if (!pet) return null;
  const st = petStatus(pet, today, lastWorkout);
  return { species: pet.species, stage: st.stage, branch: st.branch, mood: st.mood };
}

export function newPet(species, id, today, opts = {}) {
  return { id, species, name: opts.name || SPECIES[species].name, xp: opts.xp ?? 0, full: opts.full ?? 60, at: today, reps: { leg: 0, chest: 0, core: 0 }, born: today };
}

/** 餵食：回傳新的麻吉；不能餵回傳錯誤字串 */
export function feed(pet, food, today, lastWorkout) {
  const f = FOODS[food];
  if (!f) return { error: '沒有這種食物' };
  const st = petStatus(pet, today, lastWorkout);
  if (st.mood === 'away') return { error: '麻吉離家出走了……先去練一次把牠找回來' };
  if (st.full >= 100) return { error: '麻吉吃飽了，等一下再餵' };
  const before = st.stage;
  const next = { ...pet, full: Math.min(100, st.full + f.full), at: today, xp: (pet.xp || 0) + f.xp };
  const after = stageOf(next.xp);
  if (after === STAGES.length - 1 && !next.branch) next.branch = branchOf(next.reps); // 成年那一刻定下進化方向
  return { pet: next, grew: after > before, stage: after };
}

/** 練完：出戰中的麻吉記下你練了哪些部位；離家出走的會回來 */
export function onWorkout(pet, reps, today, lastWorkout) {
  if (!pet) return { pet };
  const st = petStatus(pet, today, lastWorkout);
  const r = { leg: 0, chest: 0, core: 0, ...pet.reps };
  for (const [k, v] of Object.entries(reps || {})) if (PART[k]) r[PART[k]] += Math.max(0, +v || 0);
  const back = st.mood === 'away';
  return { pet: { ...pet, reps: r, full: Math.max(st.full, back ? 30 : 0), at: today }, back };
}

/** 掉落物；rng 傳進來方便測試，伺服器用 crypto */
export function dropsFor(kind, rng = Math.random) {
  const d = { kibble: 0, protein: 0, shard: 0 };
  if (kind === 'workout') { d.kibble = 2 + (rng() < 0.5 ? 1 : 0); d.shard = rng() < 0.35 ? 1 : 0; if (rng() < 0.1) d.protein = 1; }
  else if (kind === 'mini') d.kibble = 1;
  else if (kind === 'chest') { d.kibble = 2; d.shard = 1; }
  else if (kind === 'checkin7') d.shard = 2;
  else if (kind === 'badge') d.shard = 1;
  return d;
}
export function addItems(inv = {}, d = {}) {
  const out = { kibble: 0, protein: 0, shard: 0, ...inv };
  for (const [k, v] of Object.entries(d)) if (v) out[k] = (out[k] || 0) + v;
  return out;
}

/** 孵蛋：優先孵還沒有的品種，越稀有機率越低 */
export function hatchSpecies(owned = [], rng = Math.random) {
  const have = new Set(owned);
  const pool = Object.keys(SPECIES).filter(k => k !== 'jiji');
  const fresh = pool.filter(k => !have.has(k));
  const list = fresh.length ? fresh : pool;
  const W = { 1: 3, 2: 1.6, 3: 0.6 }; // 少見 / 稀有 / 傳說
  const w = list.map(k => W[SPECIES[k].rare] || 1);
  let x = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { x -= w[i]; if (x < 0) return list[i]; }
  return list[list.length - 1];
}

/** 麻吉說的話（寵物頁面用） */
export const PET_LINES = {
  happy: ['吃飽飽，今天也要一起練喔！', '我感覺自己變強壯了 💪', '你是最棒的飼主！'],
  normal: ['有點餓了……練完記得帶飯糰回來', '今天要練什麼？', '我在等你喔'],
  hungry: ['肚子好餓……咕嚕咕嚕', '可以給我一點飯糰嗎……', '餓到沒力氣長肌肉了'],
  asleep: ['（餓到睡著了……zzz）', '（夢裡在吃飯糰……）'],
  away: ['麻吉離家出走了。留了一張紙條：「你都不運動，我去找會運動的人了」', '麻吉不見了……去練一次，牠聞到汗味就會回來'],
};
