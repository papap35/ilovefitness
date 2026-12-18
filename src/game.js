// 遊戲規則（純函式，方便測試）
import { addDays, diffDays, clamp, hashStr } from './util.js';
import { STREAK_GEMS } from '../public/cardio.js';

export const TIERS = ['青銅', '白銀', '黃金', '藍寶石', '紅寶石', '翡翠', '紫水晶', '珍珠', '黑曜石', '鑽石'];
export const TIER_ICONS = ['🥉', '🥈', '🥇', '💙', '❤️', '💚', '💜', '🤍', '🖤', '💎'];
export const LEAGUE = { groupSize: 30, promote: 7, demote: 5, minSizeToDemote: 10, rewards: [100, 60, 40] };
export const CHECKIN_REWARDS = [10, 15, 20, 25, 30, 40, 80]; // 第 7 天另送連勝凍結
export const MAX_FREEZES = 2;
export const REPAIR_DAYS = 2;
export const MAX_REPS_PER_WORKOUT = 1200; // 魔王 Lv26 一次大約 1000 下（棒式算秒）
export const MAX_XP_SESSIONS_PER_DAY = 5;
export const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365];

export const SHOP = [
  { id: 'freeze', ico: '🧊', name: '連勝凍結', desc: '漏掉一天自動保住連勝（最多 2 個）', price: 100 },
  { id: 'repair', ico: '🩹', name: '連勝修復', desc: `連勝斷掉 ${REPAIR_DAYS} 天內可以救回來`, price: 350 },
  { id: 'boost', ico: '⚡', name: '雙倍經驗券', desc: '下一次訓練經驗值 ×2，聯賽衝刺用', price: 150 },
  { id: 'band-blue', ico: '💙', name: '藍色頭帶', desc: '麻吉的新造型', price: 200, slot: 'band', value: 'blue' },
  { id: 'band-pink', ico: '💗', name: '粉紅頭帶', desc: '麻吉的新造型', price: 200, slot: 'band', value: 'pink' },
  { id: 'band-gold', ico: '💛', name: '金色頭帶', desc: '有錢人的頭帶', price: 600, slot: 'band', value: 'gold' },
  { id: 'acc-glasses', ico: '🕶️', name: '墨鏡', desc: '健身房最酷的那個', price: 300, slot: 'acc', value: 'glasses' },
  { id: 'acc-cap', ico: '🧢', name: '棒球帽', desc: '晨跑專用', price: 300, slot: 'acc', value: 'cap' },
  { id: 'acc-crown', ico: '👑', name: '皇冠', desc: '只有自律的人配得上', price: 1500, slot: 'acc', value: 'crown' },
  { id: 'protein', ico: '🥤', name: '高蛋白奶昔', desc: '餵麻吉：飽足 +50、成長 +35', price: 40 },
  { id: 'body-tank', ico: '🎽', name: '運動背心', desc: '麻吉的衣服', price: 300, slot: 'body', value: 'tank' },
  { id: 'body-hoodie', ico: '🧥', name: '帽 T', desc: '晨跑穿剛好', price: 450, slot: 'body', value: 'hoodie' },
  { id: 'body-jersey', ico: '👕', name: '球衣 1 號', desc: '隊上的王牌', price: 600, slot: 'body', value: 'jersey' },
  { id: 'scene-gym', ico: '🏋️', name: '健身房', desc: '佈景', price: 250, slot: 'scene', value: 'gym' },
  { id: 'scene-park', ico: '🌳', name: '河濱公園', desc: '佈景', price: 250, slot: 'scene', value: 'park' },
  { id: 'scene-beach', ico: '🏖️', name: '墾丁海灘', desc: '佈景', price: 400, slot: 'scene', value: 'beach' },
  { id: 'scene-market', ico: '🏮', name: '夜市', desc: '佈景', price: 400, slot: 'scene', value: 'market' },
  { id: 'scene-space', ico: '🚀', name: '外太空', desc: '佈景', price: 1000, slot: 'scene', value: 'space' },
];

export const QUEST_POOL = [
  { id: 'w1', ico: '✅', text: '完成今天的訓練', key: 'sessions', goal: 1, gems: 10 },
  { id: 'w2', ico: '🔁', text: '今天完成 2 次訓練', key: 'sessions', goal: 2, gems: 20 },
  { id: 'r60', ico: '💯', text: '今天累計 60 下', key: 'total', goal: 60, gems: 10 },
  { id: 'r120', ico: '🔥', text: '今天累計 120 下', key: 'total', goal: 120, gems: 20 },
  { id: 'early', ico: '🌅', text: '早上 10 點前完成訓練', key: 'early', goal: 1, gems: 15 },
  { id: 'poke', ico: '👉', text: '戳一位好友或幫好友加油', key: 'pokes', goal: 1, gems: 10 },
  { id: 'weigh', ico: '⚖️', text: '記錄今天的體重', key: 'weighed', goal: 1, gems: 5 },
  { id: 'checkin', ico: '📅', text: '完成今日簽到', key: 'checkedIn', goal: 1, gems: 5 },
];
export const CHEST_GEMS = 30;

/** 結算漏掉的天數：先用凍結抵，不夠就斷連勝 */
export function reconcile(u, today) {
  const ch = {};
  let event = null;
  if (!u.last_done || u.streak === 0) return { ch, event };
  const gap = diffDays(u.last_done, today);
  if (gap <= 1) return { ch, event };
  const missed = gap - 1;
  if (u.freezes >= missed) {
    ch.freezes = u.freezes - missed;
    ch.last_done = addDays(today, -1);
    event = { type: 'frozen', n: missed, dates: Array.from({ length: missed }, (_, i) => addDays(u.last_done, i + 1)) };
  } else {
    ch.lost_streak = u.streak;
    ch.lost_on = today;
    ch.streak = 0;
    event = { type: 'broken', lost: u.streak, days: missed };
  }
  return { ch, event };
}

/** 一次訓練的獎勵 */
export function award(u, today, { total, mini = false, partial = false, sessionsToday = 0 }) {
  total = clamp(Math.trunc(total) || 0, 0, MAX_REPS_PER_WORKOUT);
  const ch = {};
  let xp, gems = 0, bonus = null, streakUp = false, boosted = false;
  if (sessionsToday >= MAX_XP_SESSIONS_PER_DAY) xp = 0;
  else if (partial || sessionsToday > 0) xp = Math.round(total * 0.5);
  else xp = total + (mini ? 10 : 30);

  if (!partial) {
    const up = streakUpFor(u, today, mini ? 5 : 15);
    Object.assign(ch, up.ch); xp += up.xp; gems += up.gems; bonus = up.bonus; streakUp = up.streakUp;
  }
  if (!partial && xp > 0 && u.xp_boost > 0) { xp *= 2; ch.xp_boost = u.xp_boost - 1; boosted = true; }
  ch.xp = u.xp + xp;
  ch.gems = u.gems + gems;
  return { ch, xp, gems, streakUp, bonus, boosted };
}

/** 今天第一次運動：連勝 +1、里程碑獎勵（重訓和有氧共用） */
export function streakUpFor(u, today, gemsOnUp) {
  const ch = {};
  if (u.last_done === today) return { ch, xp: 0, gems: 0, bonus: null, streakUp: false };
  const streak = u.last_done === addDays(today, -1) ? u.streak + 1 : 1;
  Object.assign(ch, { streak, last_done: today, best_streak: Math.max(u.best_streak, streak) });
  let gems = gemsOnUp, bonus = null;
  if (MILESTONES.includes(streak)) {
    gems += streak * 5;
    bonus = `🏆 ${streak} 天里程碑！獎勵 💎 ${streak * 5}`;
    if (streak === 7 && u.freezes < MAX_FREEZES) { ch.freezes = u.freezes + 1; bonus += '＋🧊 連勝凍結 1 個'; }
  }
  if (u.lost_streak && streak > u.lost_streak) {
    bonus ||= `你超越了之前斷掉的 ${u.lost_streak} 天連勝！`;
    ch.lost_streak = 0;
  }
  return { ch, xp: Math.min(streak, 30), gems, bonus, streakUp: true };
}

/** 有氧紀錄的獎勵：經驗照分鐘（上限在 cardio.js 先算好），記今天的才算連勝 */
export function cardioAward(u, today, date, { xp, minutes }) {
  const ch = {};
  let gems = 0, bonus = null, streakUp = false, boosted = false;
  if (date === today) {
    const up = streakUpFor(u, today, STREAK_GEMS(minutes));
    Object.assign(ch, up.ch); xp += up.xp; gems += up.gems; bonus = up.bonus; streakUp = up.streakUp;
  }
  if (xp > 0 && u.xp_boost > 0) { xp *= 2; ch.xp_boost = u.xp_boost - 1; boosted = true; }
  ch.xp = u.xp + xp;
  ch.gems = u.gems + gems;
  return { ch, xp, gems, streakUp, bonus, boosted };
}

/** 每日簽到：連續簽到 7 天一輪，斷了從第 1 天開始 */
export function checkin(u, today) {
  if (u.last_checkin === today) return null;
  const day = u.last_checkin === addDays(today, -1) ? (u.checkin_day % 7) + 1 : 1;
  const gems = CHECKIN_REWARDS[day - 1];
  const freeze = day === 7 && u.freezes < MAX_FREEZES ? 1 : 0;
  return { day, gems, freeze, ch: { checkin_day: day, last_checkin: today, gems: u.gems + gems, freezes: u.freezes + freeze } };
}
/** 簽到面板顯示用：今天會是第幾天 */
export function checkinPreview(u, today) {
  if (u.last_checkin === today) return { done: true, day: u.checkin_day };
  return { done: false, day: u.last_checkin === addDays(today, -1) ? (u.checkin_day % 7) + 1 : 1 };
}

/** 每天 3 個任務：第一個固定「完成訓練」，另外兩個依使用者+日期決定 */
export function questsFor(userId, date) {
  const rest = QUEST_POOL.filter(q => q.id !== 'w1');
  const h = hashStr(userId + date);
  const i = h % rest.length;
  let j = (h >>> 8) % (rest.length - 1);
  if (j >= i) j++;
  return [QUEST_POOL[0], rest[i], rest[j]];
}

/** 修復連勝是否可用 */
export function canRepair(u, today) {
  return u.lost_streak > 0 && u.lost_on && diffDays(u.lost_on, today) <= REPAIR_DAYS;
}
export function repair(u, today) {
  // 把斷掉的連勝接回來；今天如果已經做了就再 +現在的連勝
  const done = u.last_done === today;
  return {
    streak: u.lost_streak + (done ? u.streak : 0),
    last_done: done ? today : addDays(today, -1),
    best_streak: Math.max(u.best_streak, u.lost_streak + (done ? u.streak : 0)),
    lost_streak: 0, lost_on: null,
  };
}

export const levelOf = xp => Math.floor(Math.sqrt(xp / 40)) + 1;

/** 週結算：回傳每個成員的新段位與獎勵 */
export function settleGroup(tier, members) {
  const sorted = [...members].sort((a, b) => b.xp - a.xp);
  const n = sorted.length;
  return sorted.map((m, idx) => {
    const rank = idx + 1;
    let newTier = tier, result = 'stay';
    if (rank <= LEAGUE.promote && m.xp > 0 && tier < TIERS.length - 1) { newTier = tier + 1; result = 'up'; }
    else if (n >= LEAGUE.minSizeToDemote && rank > n - LEAGUE.demote && tier > 0) { newTier = tier - 1; result = 'down'; }
    const gems = m.xp > 0 ? (LEAGUE.rewards[idx] || 0) : 0;
    return { user_id: m.user_id, rank, xp: m.xp, newTier, result, gems };
  });
}
