// 成就徽章：定義與判定（前端訪客模式和 Worker 共用，純函式、沒有副作用）
// 每個徽章有好幾階（銅→銀→金→白金→鑽石），統計數字到門檻就解鎖，id 形如 "streak:7"。

export const TIER_NAMES = ['銅', '銀', '金', '白金', '鑽石'];
export const TIER_GEMS = [10, 20, 40, 80, 150];

const n = v => v.toLocaleString('en-US');
const LEAGUE = ['青銅', '白銀', '黃金', '藍寶石', '紅寶石', '翡翠', '紫水晶', '珍珠', '黑曜石', '鑽石'];

export const BADGES = [
  { id: 'streak', ico: '🔥', name: '不斷電', stat: 'bestStreak', goals: [3, 7, 30, 100, 365], desc: g => `連續運動 ${g} 天` },
  { id: 'workouts', ico: '🏋️', name: '勤勞的肌肉', stat: 'workouts', goals: [1, 10, 50, 100, 365], desc: g => `完成 ${g} 次訓練` },
  { id: 'reps', ico: '💯', name: '次數狂人', stat: 'reps', goals: [100, 1000, 5000, 10000, 50000], desc: g => `累積 ${n(g)} 下（秒）` },
  { id: 'squat', ico: '🦵', name: '深蹲之王', stat: 'squat', goals: [100, 500, 2000, 5000], desc: g => `累積深蹲 ${n(g)} 下` },
  { id: 'pushup', ico: '💪', name: '伏地挺身', stat: 'pushup', goals: [50, 300, 1000, 3000], desc: g => `累積伏地挺身 ${n(g)} 下` },
  { id: 'plank', ico: '🧱', name: '鋼鐵核心', stat: 'plank', goals: [300, 1800, 7200], desc: g => `棒式累積 ${g / 60} 分鐘` },
  { id: 'early', ico: '🌅', name: '早鳥', stat: 'early', goals: [1, 10, 50], desc: g => `早上 8 點前完成訓練 ${g} 次` },
  { id: 'night', ico: '🦉', name: '深夜救援', stat: 'night', goals: [1, 10, 30], desc: g => `晚上 10 點後才完成訓練 ${g} 次` },
  { id: 'mini', ico: '🚑', name: '急救專家', stat: 'mini', goals: [1, 10], desc: g => `用急救版保住連勝 ${g} 次` },
  { id: 'level', ico: '⭐', name: '等級', stat: 'level', goals: [5, 10, 20, 30], desc: g => `升到 Lv.${g}` },
  { id: 'checkin', ico: '📅', name: '全勤', stat: 'checkinWeeks', goals: [1, 4, 12], desc: g => `完成 ${g} 輪 7 天簽到`, online: true },
  { id: 'chest', ico: '🎁', name: '寶箱獵人', stat: 'chests', goals: [1, 10, 50], desc: g => `開 ${g} 次每日寶箱`, online: true },
  { id: 'friends', ico: '🤝', name: '揪團', stat: 'friends', goals: [1, 5, 10], desc: g => `交到 ${g} 個好友`, online: true },
  { id: 'nudge', ico: '👉', name: '監督者', stat: 'nudges', goals: [1, 20, 100], desc: g => `戳好友 ${g} 次`, online: true },
  { id: 'cheer', ico: '👏', name: '啦啦隊', stat: 'cheers', goals: [1, 20, 100], desc: g => `幫好友加油 ${g} 次`, online: true },
  { id: 'buddy', ico: '💞', name: '神隊友', stat: 'buddyStreak', goals: [3, 7, 30], desc: g => `好友連勝 ${g} 天`, online: true },
  { id: 'league', ico: '🏆', name: '聯賽', stat: 'leagueTier', goals: [1, 3, 5, 9], desc: g => `升上${LEAGUE[g]}聯賽`, online: true },
  { id: 'champion', ico: '👑', name: '週冠軍', stat: 'leagueWins', goals: [1, 5, 20], desc: g => `拿下 ${g} 次聯賽第一名`, online: true },
  { id: 'loss', ico: '⚖️', name: '減重', stat: 'lostKg', goals: [1, 3, 5, 10, 20], desc: g => `比第一次記錄少 ${g} 公斤` },
  { id: 'weigh', ico: '📏', name: '面對現實', stat: 'weighDays', goals: [1, 7, 30, 100], desc: g => `記錄體重 ${g} 天` },
  { id: 'health', ico: '🍎', name: '健康連線', stat: 'healthDays', goals: [1, 30], desc: g => (g === 1 ? '從 iPhone 健康 App 匯入體重' : `從健康 App 自動同步 ${g} 天`), online: true },
];

/** 某一階的徽章資訊 */
export function badgeInfo(key) {
  const [id, goal] = String(key).split(':');
  const b = BADGES.find(x => x.id === id);
  const tier = b ? b.goals.indexOf(+goal) : -1;
  if (tier < 0) return null;
  const top = b.goals.length - 1;
  // 階數少的徽章，最後一階直接給金色以上的顏色
  const color = tier === top && top < 4 ? Math.max(tier, 2 + (top >= 3)) : tier;
  return { key, id, ico: b.ico, name: b.name, tier, color, tierName: TIER_NAMES[color], desc: b.desc(+goal), gems: TIER_GEMS[color] };
}

/** 回傳這份統計新解鎖的徽章（已經有的不算） */
export function evaluate(stats, unlocked = []) {
  const have = new Set(unlocked);
  const out = [];
  for (const b of BADGES) {
    const v = +stats[b.stat] || 0;
    for (const g of b.goals) if (v >= g && !have.has(`${b.id}:${g}`)) out.push(badgeInfo(`${b.id}:${g}`));
  }
  return out;
}

/** 給「我的」頁面用：每個徽章目前到第幾階、下一階進度 */
export function progress(stats, unlocked = [], { online = true } = {}) {
  const have = new Set(unlocked);
  return BADGES.filter(b => online || !b.online).map(b => {
    const v = +stats[b.stat] || 0;
    const got = b.goals.filter(g => have.has(`${b.id}:${g}`) || v >= g);
    const next = b.goals.find(g => !got.includes(g));
    const cur = got.length ? badgeInfo(`${b.id}:${got.at(-1)}`) : null;
    return {
      id: b.id, ico: b.ico, name: b.name, value: v, level: got.length, levels: b.goals.length,
      color: cur ? cur.color : -1, tierName: cur?.tierName || '', desc: cur ? cur.desc : b.desc(b.goals[0]),
      next: next ?? null, nextDesc: next != null ? b.desc(next) : '', frac: next != null ? Math.min(1, v / next) : 1,
    };
  });
}
