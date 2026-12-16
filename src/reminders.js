// 每 15 分鐘檢查一次：到了使用者設定的提醒時間（依他的時區）還沒運動 → 推播情勒
import { addDays } from './util.js';
import { pushToUser } from './push.js';

const pick = a => a[Math.floor(Math.random() * a.length)];
const DAILY_ALIVE = ['10 分鐘就好，麻吉在等你。', '今天還沒動喔……我一直在看門口。', '現在不動，明天的體重計會說實話。', '我看到你在滑手機了。真的。', '你不是說我們是麻吉嗎？今天還沒練喔。'];
const DAILY_NEW = ['今天要重新開始嗎？第一天最難。', '我還在等。一直都在等。', '晚餐吃得開心嗎？10 分鐘把它消掉？', '今天又要放過自己了嗎？'];
const DANGER = ['還有 2 小時，做個 3 分鐘急救版也好。', '我不哭。我只是……眼睛流汗。快來救我。', '你真的忍心讓它歸零嗎？', '一年後的你，會感謝今晚有動的你。'];

/** 純函式：決定這個使用者現在要不要收提醒 */
export function decideReminder(u, now = Date.now()) {
  const local = new Date(now + (u.tz_offset ?? 480) * 60000);
  const date = local.toISOString().slice(0, 10);
  const min = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (u.last_done === date) return null;
  let prefs = {};
  try { prefs = JSON.parse(u.push_prefs || '{}'); } catch { /* 預設 */ }
  if (prefs.daily === false) return null;
  const alive = u.streak > 0 && u.last_done === addDays(date, -1);
  let reminder = '20:00';
  try { reminder = JSON.parse(u.profile || '{}').reminder || reminder; } catch { /* 預設 */ }
  const [hh, mm] = reminder.split(':').map(Number);
  if (alive && min >= 22 * 60 && u.last_danger !== date) {
    return { col: 'last_danger', date, urgency: 'high',
      msg: { title: `⚠️ ${u.streak} 天連勝今晚就要斷了！`, body: pick(DANGER), tag: 'ilf-daily', url: '/' } };
  }
  if (min >= hh * 60 + mm && u.last_remind !== date) {
    return { col: 'last_remind', date, urgency: 'normal',
      msg: alive
        ? { title: `${u.name}，你的 ${u.streak} 天連勝在等你 🔥`, body: pick(DAILY_ALIVE), tag: 'ilf-daily', url: '/' }
        : { title: '麻吉在等你 🥺', body: pick(DAILY_NEW), tag: 'ilf-daily', url: '/' } };
  }
  return null;
}

export async function sendReminders(env, now = Date.now()) {
  const { results } = await env.DB.prepare(`SELECT id, name, streak, last_done, profile, tz_offset, last_remind, last_danger, push_prefs
    FROM users u WHERE EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id) LIMIT 2000`).all();
  let n = 0;
  for (const u of results) {
    const d = decideReminder(u, now);
    if (!d) continue;
    // 先記錄再送，避免重送
    await env.DB.prepare(`UPDATE users SET ${d.col} = ? WHERE id = ?`).bind(d.date, u.id).run();
    await pushToUser(env, u.id, d.msg, { category: 'daily', urgency: d.urgency, ttl: 3 * 3600 });
    n++;
  }
  return n;
}
