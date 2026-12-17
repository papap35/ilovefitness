// 每週 333：每週 3 天、每次至少 30 分鐘。前端、Worker、單元測試共用的純函式。
// 日期一律是使用者當地的 'YYYY-MM-DD' 字串，所以時區在送進來之前就決定好了，這裡只做日期運算。

export const GOAL_DAYS = 3;
export const GOAL_MIN = 30;
// 「這次練了幾分鐘」最多只承認課表預估時間的 1.5 倍，避免開著 App 放著不動也算數
export const MAX_MIN_FACTOR = 1.5;
export const MAX_MINUTES = 120;

const DAY = 864e5;
const toDate = s => new Date(s + 'T00:00:00Z');
const toStr = d => d.toISOString().slice(0, 10);
const add = (s, n) => toStr(new Date(toDate(s).getTime() + n * DAY));

// 週一開始（台灣習慣）
export function weekStart(date) {
  const dow = (toDate(date).getUTCDay() + 6) % 7; // 週一 = 0 … 週日 = 6
  return add(date, -dow);
}
export const weekDays = date => Array.from({ length: 7 }, (_, i) => add(weekStart(date), i));

// 實際計時的分鐘數 → 可以算進 333 的分鐘數
export function creditMinutes(elapsedMs, estSec) {
  const raw = Math.max(0, Math.round(elapsedMs / 60000));
  const cap = Math.ceil((estSec || 0) * MAX_MIN_FACTOR / 60);
  return Math.min(raw, cap, MAX_MINUTES);
}

// history: { 'YYYY-MM-DD': { long: 滿 30 分鐘的次數 } }
// 同一天練兩次 30 分鐘只算 1 天（333 要的是一週分散 3 天）
export function weekProgress(history, today) {
  const days = weekDays(today).map(date => ({ date, ok: (history[date]?.long || 0) > 0, today: date === today, future: date > today }));
  const done = days.filter(d => d.ok).length;
  const todayOk = days.find(d => d.today).ok;
  // 包含今天還剩幾天可以練（今天已經算過了就不算今天）
  const left = days.filter(d => d.date > today).length + (todayOk ? 0 : 1);
  const need = Math.max(0, GOAL_DAYS - done);
  const state = need === 0 ? 'done' : need > left ? 'lost' : need === left ? 'must' : need === left - 1 ? 'tight' : 'ok';
  return { days, done, need, left, todayOk, state };
}

// 麻吉看進度說話（情勒等級跟著落後程度升高）
export function weekLine(p) {
  const wk = '日一二三四五六'[(toDate(p.days.find(d => d.today).date).getUTCDay())];
  switch (p.state) {
    case 'done': return p.done > GOAL_DAYS ? `這週已經練了 ${p.done} 天，超標了！麻吉以你為榮 🥹` : '本週 333 達成 🎉 麻吉要去跟大家炫耀了！';
    case 'lost': return `這週只剩 ${p.left} 天，333 來不及了……沒關係，下週一我們重新來過，好不好 🥺`;
    case 'must': return p.left === 1 ? '今天是這週最後機會了！不練的話 333 就沒了 😭' : `還差 ${p.need} 天、只剩 ${p.left} 天，接下來每天都要練喔！麻吉會盯著你 👀`;
    case 'tight': return p.done === 0 ? `週${wk}了還 0 次……麻吉有點擔心 😟` : `還差 ${p.need} 天，時間開始緊了喔 ⏳`;
    default: return p.todayOk ? `今天這次有算到！還差 ${p.need} 天 💪` : p.done === 0 ? '新的一週！先拿下第一次吧 💪' : `已經 ${p.done} 天了，還差 ${p.need} 天，穩穩的 👍`;
  }
}
