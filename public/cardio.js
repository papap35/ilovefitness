// 有氧運動紀錄：快走、慢跑、騎車、游泳……手動記分鐘數。前端、Worker、單元測試共用的純函式。
// 算進每週 333（滿 30 分鐘）和連勝（記今天的），經驗值照分鐘算，有每日上限，不能刷。

export const CARDIO = {
  walk: { name: '快走', ico: '🚶', xpm: 1.5 },
  jog: { name: '慢跑', ico: '🏃', xpm: 2.5 },
  bike: { name: '騎車', ico: '🚴', xpm: 2 },
  swim: { name: '游泳', ico: '🏊', xpm: 2.5 },
  other: { name: '其他有氧', ico: '💃', xpm: 2 },
};
export const CARDIO_IDS = Object.keys(CARDIO);
export const MIN_MINUTES = 10;       // 少於 10 分鐘不算一次運動
export const MAX_ENTRY = 180;        // 單筆最多 3 小時
export const DAY_MINUTES = 180;      // 同一天的有氧加起來最多 3 小時
export const DAY_XP = 300;           // 同一天的有氧經驗值上限
export const QUICK = [20, 30, 45, 60];
export const STREAK_GEMS = mins => mins >= 20 ? 15 : 5; // 今天第一次運動是有氧時，連勝 +1 送的鑽石

const DAY = 864e5;
const add = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

/** 可以記哪幾天：今天和昨天（忘了記的補一下），不能更早，也不能記未來 */
export const allowedDates = today => [today, add(today, -1)];

export const cardioXp = (type, minutes) => Math.round((CARDIO[type]?.xpm || 0) * minutes);

/**
 * 檢查一筆紀錄，並套用每日上限。
 * used = { minutes: 那天已經記的有氧分鐘, xp: 那天有氧已經拿的經驗 }
 * 回傳 { ok, error?, minutes（實際記下的）, xp, trimmed }
 */
export function checkEntry({ type, minutes, date }, today, used = { minutes: 0, xp: 0 }) {
  if (!CARDIO[type]) return { ok: false, error: '不認得這種運動' };
  if (!allowedDates(today).includes(date)) return { ok: false, error: '只能記今天或昨天的運動' };
  const m = Math.trunc(+minutes);
  if (!(m >= MIN_MINUTES)) return { ok: false, error: `至少要 ${MIN_MINUTES} 分鐘才算一次運動` };
  if (m > MAX_ENTRY) return { ok: false, error: `一次最多記 ${MAX_ENTRY} 分鐘` };
  const room = DAY_MINUTES - (used.minutes || 0);
  if (room < MIN_MINUTES) return { ok: false, error: '這天的有氧已經記滿 3 小時了，休息一下吧 😮‍💨' };
  const real = Math.min(m, room);
  const xp = Math.max(0, Math.min(cardioXp(type, real), DAY_XP - (used.xp || 0)));
  return { ok: true, minutes: real, xp, trimmed: real < m };
}

/** 掉落物等級：滿 30 分鐘跟一次完整訓練一樣，其他跟急救版一樣 */
export const dropKind = minutes => minutes >= 30 ? 'workout' : 'mini';
