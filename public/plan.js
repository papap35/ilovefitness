// 今天要練什麼：動作資料、5 個難度、課表產生與時間估算（純函式，前端和單元測試共用）
//
// 一次完整訓練 = 暖身 → 肌力循環（每天輪替的動作 × 組數）→ 衝刺間歇（拉心跳）→ 收操伸展
// 「普通」對齊教育部體育署的運動 333：每次 30 分鐘、心跳約 130（靠衝刺間歇拉上去）

// mode: motion=口袋偵測上下動作, tilt=手機貼胸口偵測傾角, touch=鼻子碰螢幕, timer=計時
// sec = 做一下大約幾秒（估時間用）；free = 計時但不偵測晃動（暖身、間歇、收操）
export const EX = {
  squat: { name: '深蹲', ico: '🦵', mode: 'motion', base: 10, sec: 2.5, gap: 900, thr: 1.6,
    how: '手機放褲子前口袋，或雙手握在胸前', form: '屁股往後坐、背打直，蹲到大腿和地面平行再站起來' },
  jack: { name: '開合跳', ico: '⭐', mode: 'motion', base: 16, sec: 1.1, gap: 420, thr: 3.2,
    how: '手機放口袋或握在手上', form: '跳開時手舉過頭，跳回時手放下。膝蓋不舒服就改成不跳、左右腳輪流踏出去' },
  lunge: { name: '弓箭步', ico: '🚶', mode: 'motion', base: 8, sec: 2.4, gap: 1000, thr: 1.4,
    how: '手機放褲子口袋，左右腳各算一下', form: '前腳膝蓋 90 度，後腳膝蓋接近地面' },
  knee: { name: '原地高抬腿', ico: '🏃', mode: 'motion', base: 20, sec: 0.7, gap: 260, thr: 2.6,
    how: '手機放褲子口袋，每抬一腳算一下', form: '膝蓋抬到腰的高度，手跟著擺' },
  situp: { name: '捲腹', ico: '🧘', mode: 'tilt', base: 10, sec: 2.2, gap: 700,
    how: '躺下，手機螢幕朝上平貼在胸口抱好', form: '用腹部力量把上背捲起來，不要用脖子拉' },
  pushup: { name: '伏地挺身', ico: '💪', mode: 'touch', base: 5, sec: 2.6, gap: 450,
    how: '手機放在地上、臉的正下方，每次下去用鼻子或下巴碰一下螢幕', form: '身體一直線，太難就跪姿也可以' },
  plank: { name: '棒式', ico: '🧱', mode: 'timer', base: 20, unit: '秒',
    how: '手機放在地上看得到的地方，身體晃太大麻吉會發現', form: '手肘在肩膀正下方，肚子收緊，屁股不要翹' },
  warm: { name: '暖身', ico: '🔥', mode: 'timer', unit: '秒', free: true,
    how: '原地踏步、繞手臂、轉腰、輕輕半蹲，讓身體熱起來', form: '慢慢來，不用喘，關節都動一動' },
  hiit: { name: '衝刺間歇', ico: '⚡', mode: 'timer', unit: '秒', free: true,
    how: '開合跳或高抬腿全力衝，喊停就休息', form: '這段是要把心跳拉上來（會喘、講話斷斷續續）。膝蓋不舒服就改原地快走踏步，不要跳' },
  cool: { name: '收操伸展', ico: '🧘', mode: 'timer', unit: '秒', free: true,
    how: '大腿前後側、小腿、胸、肩膀各伸展 20～30 秒', form: '慢慢呼吸，伸展到有點緊就好，不要彈' },
};
export const STRENGTH = ['squat', 'jack', 'lunge', 'knee', 'situp', 'pushup', 'plank'];

// 每天輪替：前 3 個是當天主角，難度高的再往下多拿幾個（盡量腿、上半身、核心都有）
const ROT = [
  ['squat', 'pushup', 'plank', 'jack', 'situp', 'lunge'],
  ['jack', 'situp', 'lunge', 'pushup', 'squat', 'plank'],
  ['squat', 'knee', 'situp', 'pushup', 'lunge', 'plank'],
  ['lunge', 'pushup', 'plank', 'knee', 'situp', 'squat'],
  ['jack', 'squat', 'situp', 'pushup', 'plank', 'lunge'],
  ['knee', 'pushup', 'lunge', 'situp', 'squat', 'plank'],
  ['squat', 'situp', 'plank', 'pushup', 'jack', 'lunge'],
];

/**
 * 5 個難度。id 是存在使用者資料裡的值，為了相容舊資料不能改：1 輕鬆、2 普通、3 地獄；4、5 是後來加的
 * rank 是由易到難的順序。各難度大約的長度（Lv1）：15 → 30 → 40 → 50 → 60 分鐘
 *  warm/cool 暖身、收操秒數；ex 幾個肌力動作 × sets 組、組間休息 rest 秒；
 *  hiit [回合, 衝幾秒, 休幾秒]；reps 每組次數的倍率
 */
export const LEVELS = {
  1: { rank: 1, name: '輕鬆', ico: '🙂', warm: 180, ex: 3, sets: 2, rest: 45, hiit: null, cool: 180, reps: 1,
    desc: '約 15 分鐘・剛開始運動、先養成習慣' },
  2: { rank: 2, name: '普通', ico: '😤', warm: 300, ex: 4, sets: 3, rest: 40, hiit: [10, 20, 20], cool: 300, reps: 1.3,
    desc: '約 30 分鐘・達到運動 333（每次 30 分、心跳 130）' },
  4: { rank: 3, name: '認真', ico: '💪', warm: 240, ex: 5, sets: 4, rest: 35, hiit: [10, 30, 20], cool: 240, reps: 1.4,
    desc: '約 40 分鐘・333 做得很輕鬆了，想再進步' },
  3: { rank: 4, name: '地獄', ico: '🔥', warm: 300, ex: 6, sets: 4, rest: 35, hiit: [12, 30, 15], cool: 300, reps: 1.6,
    desc: '約 50 分鐘・有運動習慣、體力不錯' },
  5: { rank: 5, name: '魔王', ico: '👹', warm: 300, ex: 6, sets: 5, rest: 30, hiit: [14, 40, 20], cool: 300, reps: 1.8,
    desc: '約 60 分鐘・給真的很硬的人' },
};
export const LEVEL_ORDER = Object.keys(LEVELS).map(Number).sort((a, b) => LEVELS[a].rank - LEVELS[b].rank);
export const levelInfo = id => LEVELS[id] || LEVELS[1];

const COUNTDOWN = { pocket: 7, normal: 4, quick: 3 };
const dayIndex = date => ((Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse('2026-01-04T00:00:00Z')) / 864e5) % 7) + 7) % 7;

/** 每組次數：動作基本量 × 難度倍率 × 等級成長（每級 +2%，最多 +50%，免得高等級一次練太久） */
export function repsFor(id, level, xpLevel) {
  const grow = 1 + 0.02 * Math.min(Math.max(xpLevel, 1) - 1, 25);
  return Math.max(3, Math.round(EX[id].base * levelInfo(level).reps * grow));
}

/**
 * 今天的課表：[{id, kind: warm|main|hiit|cool, sets, target, rest}]
 *  target 是每組次數（計時的是秒數），rest 是每組做完休息幾秒
 */
export function planFor(date, level = 1, xpLevel = 1, mini = false) {
  const L = levelInfo(level), ids = ROT[dayIndex(date)];
  if (mini) return ids.slice(0, 2).map(id => ({ id, kind: 'main', sets: 1, target: Math.max(3, Math.round(repsFor(id, 1, xpLevel) * 0.6)), rest: 20 }));
  const plan = [{ id: 'warm', kind: 'warm', sets: 1, target: L.warm, rest: 10 }];
  for (const id of ids.slice(0, L.ex)) plan.push({ id, kind: 'main', sets: L.sets, target: repsFor(id, level, xpLevel), rest: L.rest });
  if (L.hiit) { const [rounds, on, off] = L.hiit; plan.push({ id: 'hiit', kind: 'hiit', sets: rounds, target: on, rest: off }); }
  plan.push({ id: 'cool', kind: 'cool', sets: 1, target: L.cool, rest: 0 });
  return plan;
}

/** 每組開始前的倒數秒數（口袋模式要時間把手機放好；間歇第 2 回合起只倒數 3 秒） */
export function countdownFor(p, set) {
  if (p.kind === 'hiit' && set > 1) return COUNTDOWN.quick;
  return ['motion', 'tilt'].includes(EX[p.id].mode) ? COUNTDOWN.pocket : COUNTDOWN.normal;
}

/** 估計總秒數：倒數 + 動作 + 組間休息（最後一組後面不休息） */
export function estSeconds(plan) {
  const steps = plan.flatMap(p => Array.from({ length: p.sets }, (_, i) => ({ p, set: i + 1 })));
  return steps.reduce((s, { p, set }, i) => {
    const work = EX[p.id].mode === 'timer' ? p.target : p.target * EX[p.id].sec;
    return s + countdownFor(p, set) + work + (i < steps.length - 1 ? p.rest : 0);
  }, 0);
}
/** 真正在動的秒數（暖身、收操不算） */
export function activeSeconds(plan) {
  return plan.filter(p => p.kind === 'main' || p.kind === 'hiit')
    .reduce((s, p) => s + p.sets * (EX[p.id].mode === 'timer' ? p.target : p.target * EX[p.id].sec), 0);
}
