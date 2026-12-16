// 肌肌健身 Cloudflare Worker：靜態檔 + /api
import { HttpError, bad, json, clamp, int, checkToday, addDays, weekKey, DATE_RE } from './util.js';
import { verifyGoogleIdToken, upsertUser, createSession, getUserId, destroySession } from './auth.js';
import {
  reconcile, award, checkin, checkinPreview, questsFor, canRepair, repair, levelOf,
  SHOP, CHEST_GEMS, MAX_FREEZES, TIERS, TIER_ICONS, CHECKIN_REWARDS,
} from './game.js';
import { addLeagueXp, settleDue, getLeague } from './league.js';
import { ensureSchema } from './migrate.js';
import { getVapid, pushToUser, isPushEndpoint, rememberOrigin } from './push.js';
import { sendReminders } from './reminders.js';

// 推播（不等它送完，用 waitUntil 在背景跑）
const notify = (ctx, env, uid, msg, category = 'social') =>
  ctx?.waitUntil(pushToUser(env, uid, msg, { category }).catch(e => console.error('notify', e)));

const EXERCISES = ['squat', 'jack', 'lunge', 'knee', 'situp', 'pushup', 'plank'];
const PARTIAL = 2; // workouts.mini = 2 代表中途放棄
const offset = env => int(env.APP_TZ_OFFSET_MIN, 480);

/* ---------------- 使用者資料 ---------------- */
const USER_FIELDS = ['name', 'xp', 'gems', 'freezes', 'xp_boost', 'streak', 'best_streak', 'last_done', 'lost_streak', 'lost_on',
  'league_tier', 'checkin_day', 'last_checkin', 'imported', 'profile', 'cosmetics', 'tz_offset', 'push_prefs'];

async function loadUser(db, id) {
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!u) throw new HttpError(401, '請重新登入');
  u.profile = JSON.parse(u.profile || '{}');
  u.cosmetics = JSON.parse(u.cosmetics || '{}');
  u.push_prefs = JSON.parse(u.push_prefs || '{}');
  return u;
}

/** 樂觀鎖：xp 和 gems 沒被別的請求改過才寫入 */
function saveStmt(db, u, ch) {
  const keys = Object.keys(ch).filter(k => USER_FIELDS.includes(k));
  if (!keys.length) return null;
  const vals = keys.map(k => (typeof ch[k] === 'object' && ch[k] !== null ? JSON.stringify(ch[k]) : ch[k]));
  return db.prepare(`UPDATE users SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ? AND xp = ? AND gems = ?`)
    .bind(...vals, u.id, u.xp, u.gems);
}
async function saveUser(db, u, ch, extra = []) {
  const s = saveStmt(db, u, ch);
  if (!s) { if (extra.length) await db.batch(extra); return Object.assign(u, ch); }
  const [r] = await db.batch([s, ...extra]);
  if (!r.meta.changes) throw new HttpError(409, '資料剛被更新，請再試一次');
  return Object.assign(u, ch);
}
const ledger = (db, uid, delta, reason) => db.prepare('INSERT INTO gem_ledger (user_id, delta, reason, created_at) VALUES (?, ?, ?, ?)').bind(uid, delta, reason, Date.now());
const inbox = (db, uid, kind, body, from = null) => db.prepare('INSERT INTO inbox (user_id, kind, from_id, body, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid, kind, from, body, Date.now());

function publicUser(u, today) {
  return {
    id: u.id, name: u.name, avatar: u.avatar, email: u.email, friendCode: u.friend_code,
    xp: u.xp, level: levelOf(u.xp), gems: u.gems, freezes: u.freezes, xpBoost: u.xp_boost,
    streak: u.streak, bestStreak: u.best_streak, lastDone: u.last_done,
    lostStreak: u.lost_streak, canRepair: today ? !!canRepair(u, today) : false,
    leagueTier: u.league_tier, tierName: TIERS[u.league_tier], tierIcon: TIER_ICONS[u.league_tier],
    checkin: today ? checkinPreview(u, today) : null, checkinRewards: CHECKIN_REWARDS,
    profile: u.profile, cosmetics: u.cosmetics, imported: !!u.imported,
    pushPrefs: { daily: u.push_prefs?.daily !== false, social: u.push_prefs?.social !== false },
  };
}

/** 每次讀取使用者都先結算漏掉的天數 */
async function loadReconciled(db, uid, today) {
  const u = await loadUser(db, uid);
  const { ch, event } = reconcile(u, today);
  if (Object.keys(ch).length) await saveUser(db, u, ch);
  return { u, event };
}

/* ---------------- 路由 ---------------- */
const routes = [];
const route = (method, path, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler, auth: opts.auth !== false });
};

route('GET', '/api/config', async ({ env }) => ({ googleClientId: env.GOOGLE_CLIENT_ID || '', devLogin: env.DEV_LOGIN === '1' }), { auth: false });

route('POST', '/api/auth/google', async ({ env, req, body }) => {
  const p = await verifyGoogleIdToken(body.credential, env.GOOGLE_CLIENT_ID);
  const { id, created } = await upsertUser(env.DB, { sub: p.sub, email: p.email, name: p.given_name || p.name, picture: p.picture });
  const cookie = await createSession(env.DB, id, req);
  return json({ ok: true, created }, 200, { 'set-cookie': cookie });
}, { auth: false });

// 只在本機開發（.dev.vars 設 DEV_LOGIN=1）可用
route('POST', '/api/auth/dev', async ({ env, req, body }) => {
  if (env.DEV_LOGIN !== '1') throw new HttpError(404, 'not found');
  const name = String(body.name || 'tester').slice(0, 20);
  const { id, created } = await upsertUser(env.DB, { sub: 'dev:' + name, name, email: `${name}@dev.local` });
  return json({ ok: true, created }, 200, { 'set-cookie': await createSession(env.DB, id, req) });
}, { auth: false });

route('POST', '/api/auth/logout', async ({ env, req }) => json({ ok: true }, 200, { 'set-cookie': await destroySession(env.DB, req) }), { auth: false });

route('GET', '/api/me', async ({ env, uid, url }) => {
  const today = checkToday(url.searchParams.get('today'));
  const { u, event } = await loadReconciled(env.DB, uid, today);
  const tz = int(url.searchParams.get('tz'), NaN);
  if (Number.isFinite(tz) && tz >= -720 && tz <= 840 && tz !== u.tz_offset) {
    await env.DB.prepare('UPDATE users SET tz_offset = ? WHERE id = ?').bind(tz, uid).run();
    u.tz_offset = tz;
  }
  const pushDevices = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').bind(uid).first();
  const unread = await env.DB.prepare('SELECT COUNT(*) AS n FROM inbox WHERE user_id = ? AND read = 0').bind(uid).first();
  const pending = await env.DB.prepare(`SELECT COUNT(*) AS n FROM friendships WHERE status = 'pending' AND requested_by != ? AND (a = ? OR b = ?)`).bind(uid, uid, uid).first();
  return { user: publicUser(u, today), event, unread: unread.n, pendingFriends: pending.n, pushDevices: pushDevices.n };
});

route('PATCH', '/api/me', async ({ env, uid, body }) => {
  const u = await loadUser(env.DB, uid);
  const ch = {};
  if (body.name != null) {
    const n = String(body.name).trim().slice(0, 20);
    if (!n) throw bad('名字不能空白');
    ch.name = n;
  }
  if (body.profile && typeof body.profile === 'object') {
    const p = body.profile, cur = { ...u.profile };
    if (p.height != null) cur.height = clamp(+p.height || 0, 0, 260) || null;
    if (p.goal != null) cur.goal = clamp(+p.goal || 0, 0, 400) || null;
    if (p.weight != null) cur.weight = clamp(+p.weight || 0, 0, 400) || null;
    if (p.difficulty != null) cur.difficulty = clamp(int(p.difficulty, 1), 1, 3);
    if (p.reminder != null && /^\d{2}:\d{2}$/.test(p.reminder)) cur.reminder = p.reminder;
    ch.profile = cur;
  }
  await saveUser(env.DB, u, ch);
  return { user: publicUser(u) };
});

// 第一次登入時，把訪客模式累積的進度帶上來（只能一次、而且帳號還沒有訓練紀錄）
route('POST', '/api/me/import', async ({ env, uid, body }) => {
  const today = checkToday(body.today);
  const u = await loadUser(env.DB, uid);
  const has = await env.DB.prepare('SELECT 1 FROM workouts WHERE user_id = ? LIMIT 1').bind(uid).first();
  if (u.imported || has) return { imported: false, user: publicUser(u, today) };
  const s = body.state || {};
  const lastOk = typeof s.lastDone === 'string' && DATE_RE.test(s.lastDone) && s.lastDone <= today && s.lastDone >= addDays(today, -1);
  const streak = lastOk ? clamp(int(s.streak), 0, 365) : 0;
  const ch = {
    imported: 1,
    xp: Math.max(u.xp, clamp(int(s.xp), 0, 20000)),
    gems: Math.max(u.gems, clamp(int(s.gems), 0, 2000)),
    freezes: clamp(int(s.freezes), 0, MAX_FREEZES),
    streak, last_done: streak ? s.lastDone : u.last_done,
    best_streak: Math.max(u.best_streak, clamp(int(s.bestStreak), 0, 365), streak),
  };
  if (s.profile && typeof s.profile === 'object') {
    const p = s.profile;
    ch.profile = { height: +p.height || null, goal: +p.goal || null, weight: +p.weight || null, difficulty: clamp(int(p.difficulty, 1), 1, 3), reminder: /^\d{2}:\d{2}$/.test(p.reminder) ? p.reminder : '20:00' };
    if (p.name && u.name === '健身新手') ch.name = String(p.name).slice(0, 20);
  }
  const extra = [];
  for (const w of (Array.isArray(s.weights) ? s.weights.slice(-400) : [])) {
    if (DATE_RE.test(w.date) && +w.kg > 20 && +w.kg < 400) extra.push(env.DB.prepare('INSERT OR REPLACE INTO weights (user_id, date, kg) VALUES (?, ?, ?)').bind(uid, w.date, +w.kg));
  }
  // 本機歷史 → 只保留日曆用的摘要
  for (const [date, h] of Object.entries(s.history || {}).slice(-120)) {
    if (!DATE_RE.test(date) || !h?.sessions) continue;
    const reps = {}; let total = 0;
    for (const [k, v] of Object.entries(h.reps || {})) if (EXERCISES.includes(k)) { reps[k] = clamp(int(v), 0, 2000); total += reps[k]; }
    extra.push(env.DB.prepare('INSERT INTO workouts (user_id, date, hour, reps, total, mini, xp, created_at) VALUES (?, ?, 12, ?, ?, 0, 0, ?)').bind(uid, date, JSON.stringify(reps), total, Date.now()));
  }
  await saveUser(env.DB, u, ch, extra);
  return { imported: true, user: publicUser(u, today) };
});

route('DELETE', '/api/me', async ({ env, uid }) => {
  const db = env.DB;
  await db.batch([
    db.prepare('DELETE FROM friendships WHERE a = ? OR b = ?').bind(uid, uid),
    db.prepare('DELETE FROM pokes WHERE from_id = ? OR to_id = ?').bind(uid, uid),
    db.prepare('DELETE FROM quest_claims WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM gem_ledger WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM league_members WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM inbox WHERE user_id = ? OR from_id = ?').bind(uid, uid),
    db.prepare('DELETE FROM workouts WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM weights WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').bind(uid),
    db.prepare('DELETE FROM users WHERE id = ?').bind(uid),
  ]);
  return json({ ok: true }, 200, { 'set-cookie': 'ilf_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
});

/* ---------- 訓練 ---------- */
route('POST', '/api/workouts', async ({ env, ctx, uid, body }) => {
  const db = env.DB;
  const today = checkToday(body.today);
  const hour = clamp(int(body.hour, 12), 0, 23);
  const reps = {}; let total = 0;
  for (const [k, v] of Object.entries(body.reps || {})) {
    if (!EXERCISES.includes(k)) continue;
    reps[k] = clamp(int(v), 0, 300); total += reps[k];
  }
  const partial = !!body.partial, mini = !!body.mini;
  const { u, event } = await loadReconciled(db, uid, today);
  const { n: sessionsToday } = await db.prepare('SELECT COUNT(*) AS n FROM workouts WHERE user_id = ? AND date = ? AND mini != ?').bind(uid, today, PARTIAL).first();
  const lastDoneBefore = u.last_done;
  const r = award(u, today, { total, mini, partial, sessionsToday });
  const extra = [db.prepare('INSERT INTO workouts (user_id, date, hour, reps, total, mini, xp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(uid, today, hour, JSON.stringify(reps), total, partial ? PARTIAL : mini ? 1 : 0, r.xp, Date.now())];
  if (r.gems) extra.push(ledger(db, uid, r.gems, r.bonus ? 'workout+milestone' : 'workout'));
  await saveUser(db, u, r.ch, extra);
  await addLeagueXp(db, u, r.xp, Date.now(), offset(env));
  let friendStreaks = [];
  if (r.streakUp) friendStreaks = await onFirstWorkoutOfDay(env, ctx, u, today);
  return { user: publicUser(u, today), event, result: { xp: r.xp, gems: r.gems, streakUp: r.streakUp, bonus: r.bonus, boosted: r.boosted, friendStreaks } };
});

// 好友連勝 + 通知還沒動的好友（社交壓力）
async function onFirstWorkoutOfDay(env, ctx, u, today) {
  const db = env.DB;
  const { results } = await db.prepare(`SELECT f.a, f.b, f.streak, f.last_both, x.id AS fid, x.name AS fname, x.last_done AS fdone
    FROM friendships f JOIN users x ON x.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
    WHERE f.status = 'accepted' AND (f.a = ? OR f.b = ?)`).bind(u.id, u.id, u.id).all();
  const stmts = [], out = [];
  for (const f of results) {
    if (f.fdone === today) {
      if (f.last_both === today) continue;
      const streak = f.last_both === addDays(today, -1) ? f.streak + 1 : 1;
      stmts.push(db.prepare('UPDATE friendships SET streak = ?, last_both = ? WHERE a = ? AND b = ?').bind(streak, today, f.a, f.b));
      out.push({ name: f.fname, streak });
      stmts.push(inbox(db, f.fid, 'friend-streak', `🤝 你和 ${u.name} 的好友連勝來到 ${streak} 天！`, u.id));
      notify(ctx, env, f.fid, { title: `🤝 好友連勝 ${streak} 天`, body: `你和 ${u.name} 今天都練完了，繼續保持！`, tag: 'ilf-friend', url: '/?tab=friends' });
    } else {
      stmts.push(inbox(db, f.fid, 'friend-done', `💪 ${u.name} 已經完成今天的訓練了。你呢？肌肌在看喔 👀`, u.id));
      notify(ctx, env, f.fid, { title: `💪 ${u.name} 已經練完了`, body: f.last_both === addDays(today, -1) ? `你們的 ${f.streak} 天好友連勝就靠你了……` : '你呢？肌肌在看喔 👀', tag: 'ilf-friend', url: '/' });
    }
  }
  if (stmts.length) await db.batch(stmts);
  return out;
}

route('GET', '/api/history', async ({ env, uid, url }) => {
  const today = checkToday(url.searchParams.get('today'));
  const from = addDays(today, -clamp(int(url.searchParams.get('days'), 35), 1, 400));
  const { results } = await env.DB.prepare(`SELECT date, SUM(CASE WHEN mini != ? THEN 1 ELSE 0 END) AS sessions, SUM(total) AS total, SUM(xp) AS xp
    FROM workouts WHERE user_id = ? AND date >= ? GROUP BY date`).bind(PARTIAL, uid, from).all();
  const totals = await env.DB.prepare('SELECT COUNT(*) AS sessions, COALESCE(SUM(total),0) AS reps FROM workouts WHERE user_id = ? AND mini != ?').bind(uid, PARTIAL).first();
  const w = await env.DB.prepare('SELECT date, kg FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT 120').bind(uid).all();
  return { days: Object.fromEntries(results.map(r => [r.date, r])), totals, weights: w.results.reverse() };
});

route('POST', '/api/weights', async ({ env, uid, body }) => {
  const today = checkToday(body.today);
  const kg = +body.kg;
  if (!(kg > 20 && kg < 400)) throw bad('體重數字怪怪的');
  await env.DB.prepare('INSERT OR REPLACE INTO weights (user_id, date, kg) VALUES (?, ?, ?)').bind(uid, today, Math.round(kg * 10) / 10).run();
  return { ok: true };
});

/* ---------- 每日簽到 ---------- */
route('POST', '/api/checkin', async ({ env, uid, body }) => {
  const today = checkToday(body.today);
  const { u } = await loadReconciled(env.DB, uid, today);
  const r = checkin(u, today);
  if (!r) throw new HttpError(409, '今天已經簽到過了');
  await saveUser(env.DB, u, r.ch, [ledger(env.DB, uid, r.gems, `checkin:${r.day}`)]);
  return { user: publicUser(u, today), day: r.day, gems: r.gems, freeze: r.freeze };
});

/* ---------- 每日任務 ---------- */
async function questState(db, uid, u, today) {
  const w = await db.prepare(`SELECT COUNT(CASE WHEN mini != ? THEN 1 END) AS sessions, COALESCE(SUM(total),0) AS total,
      COUNT(CASE WHEN mini != ? AND hour < 10 THEN 1 END) AS early FROM workouts WHERE user_id = ? AND date = ?`).bind(PARTIAL, PARTIAL, uid, today).first();
  const p = await db.prepare('SELECT COUNT(*) AS n FROM pokes WHERE from_id = ? AND date = ?').bind(uid, today).first();
  const wt = await db.prepare('SELECT 1 FROM weights WHERE user_id = ? AND date = ?').bind(uid, today).first();
  const ctx = { sessions: w.sessions, total: w.total, early: w.early, pokes: p.n, weighed: wt ? 1 : 0, checkedIn: u.last_checkin === today ? 1 : 0 };
  const { results } = await db.prepare('SELECT quest_id FROM quest_claims WHERE user_id = ? AND date = ?').bind(uid, today).all();
  const claimed = new Set(results.map(r => r.quest_id));
  const quests = questsFor(uid, today).map(q => ({ ...q, progress: Math.min(q.goal, ctx[q.key] || 0), claimed: claimed.has(q.id) }));
  return { quests, chest: { gems: CHEST_GEMS, ready: quests.every(q => q.claimed), claimed: claimed.has('chest') } };
}
route('GET', '/api/quests', async ({ env, uid, url }) => {
  const today = checkToday(url.searchParams.get('today'));
  const u = await loadUser(env.DB, uid);
  return questState(env.DB, uid, u, today);
});
route('POST', '/api/quests/claim', async ({ env, uid, body }) => {
  const today = checkToday(body.today);
  const u = await loadUser(env.DB, uid);
  const st = await questState(env.DB, uid, u, today);
  let gems;
  if (body.id === 'chest') {
    if (!st.chest.ready || st.chest.claimed) throw bad('寶箱還不能開');
    gems = CHEST_GEMS;
  } else {
    const q = st.quests.find(x => x.id === body.id);
    if (!q) throw bad('沒有這個任務');
    if (q.claimed) throw new HttpError(409, '已經領過了');
    if (q.progress < q.goal) throw bad('任務還沒完成');
    gems = q.gems;
  }
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO quest_claims (user_id, date, quest_id) VALUES (?, ?, ?)').bind(uid, today, body.id).run();
  if (!claim.meta.changes) throw new HttpError(409, '已經領過了');
  await saveUser(env.DB, u, { gems: u.gems + gems }, [ledger(env.DB, uid, gems, `quest:${body.id}`)]);
  return { gems, user: publicUser(u, today), ...(await questState(env.DB, uid, u, today)) };
});

/* ---------- 商店 ---------- */
route('GET', '/api/shop', async ({ env, uid, url }) => {
  const today = checkToday(url.searchParams.get('today'));
  const u = await loadUser(env.DB, uid);
  const owned = u.cosmetics.owned || [];
  return {
    items: SHOP.map(it => ({
      ...it,
      owned: owned.includes(it.id),
      available: it.id === 'freeze' ? u.freezes < MAX_FREEZES : it.id === 'repair' ? !!canRepair(u, today) : it.id === 'boost' ? u.xp_boost < 3 : !owned.includes(it.id),
    })),
    user: publicUser(u, today),
  };
});
route('POST', '/api/shop/buy', async ({ env, uid, body }) => {
  const today = checkToday(body.today);
  const it = SHOP.find(x => x.id === body.item);
  if (!it) throw bad('沒有這個商品');
  const { u } = await loadReconciled(env.DB, uid, today);
  if (u.gems < it.price) throw bad('鑽石不夠，去運動賺吧 💎');
  const ch = { gems: u.gems - it.price };
  if (it.id === 'freeze') { if (u.freezes >= MAX_FREEZES) throw bad(`最多只能有 ${MAX_FREEZES} 個`); ch.freezes = u.freezes + 1; }
  else if (it.id === 'repair') { if (!canRepair(u, today)) throw bad('現在沒有可以修復的連勝'); Object.assign(ch, repair(u, today)); }
  else if (it.id === 'boost') { if (u.xp_boost >= 3) throw bad('最多囤 3 張'); ch.xp_boost = u.xp_boost + 1; }
  else {
    const owned = u.cosmetics.owned || [];
    if (owned.includes(it.id)) throw bad('已經有了');
    ch.cosmetics = { ...u.cosmetics, owned: [...owned, it.id], [it.slot]: it.value };
  }
  await saveUser(env.DB, u, ch, [ledger(env.DB, uid, -it.price, `buy:${it.id}`)]);
  return { user: publicUser(u, today) };
});
route('POST', '/api/cosmetics/equip', async ({ env, uid, body }) => {
  const u = await loadUser(env.DB, uid);
  const owned = u.cosmetics.owned || [];
  const c = { ...u.cosmetics };
  if ('band' in body) {
    const it = SHOP.find(x => x.slot === 'band' && x.value === body.band);
    if (body.band !== 'red' && !(it && owned.includes(it.id))) throw bad('還沒買');
    c.band = body.band;
  }
  if ('acc' in body) {
    const it = SHOP.find(x => x.slot === 'acc' && x.value === body.acc);
    if (body.acc !== null && !(it && owned.includes(it.id))) throw bad('還沒買');
    c.acc = body.acc;
  }
  await saveUser(env.DB, u, { cosmetics: c });
  return { user: publicUser(u) };
});

/* ---------- 好友 ---------- */
const pair = (x, y) => (x < y ? [x, y] : [y, x]);
const NUDGES = [
  '{n} 戳了你一下：你今天還沒動喔 👀',
  '{n} 說：我都在等你了，快去運動！',
  '{n} 正盯著你的連勝……不要讓它斷掉 😏',
  '{n}：肌肌跟我說你今天在偷懶。',
  '{n} 戳了你：10 分鐘而已，你可以的！',
];
const CHEERS = ['{n} 幫你加油：今天的你超讚 🔥', '{n} 給你一個讚 👍 繼續保持！', '{n}：被你激勵到了，我也要去練！'];

route('GET', '/api/friends', async ({ env, uid, url }) => {
  const today = checkToday(url.searchParams.get('today'));
  const db = env.DB;
  const { results } = await db.prepare(`SELECT f.status, f.requested_by, f.streak AS fstreak, f.last_both,
      u.id, u.name, u.avatar, u.streak, u.last_done, u.xp, u.cosmetics, u.league_tier, COALESCE(lm.xp, 0) AS week_xp
    FROM friendships f
    JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
    LEFT JOIN league_members lm ON lm.user_id = u.id AND lm.week = ?
    WHERE f.a = ? OR f.b = ?`).bind(uid, weekKey(Date.now(), offset(env)), uid, uid).all();
  const pk = await db.prepare('SELECT to_id, kind FROM pokes WHERE from_id = ? AND date = ?').bind(uid, today).all();
  const poked = new Set(pk.results.map(p => p.to_id + ':' + p.kind));
  const me = await loadUser(db, uid);
  const friends = [], incoming = [], outgoing = [];
  for (const r of results) {
    const base = { id: r.id, name: r.name, avatar: r.avatar, cosmetics: JSON.parse(r.cosmetics || '{}') };
    if (r.status === 'pending') { (r.requested_by === uid ? outgoing : incoming).push(base); continue; }
    const alive = r.last_both && r.last_both >= addDays(today, -1);
    friends.push({
      ...base, streak: r.last_done && r.last_done >= addDays(today, -1) ? r.streak : 0, doneToday: r.last_done === today,
      level: levelOf(r.xp), weekXp: r.week_xp, tierIcon: TIER_ICONS[r.league_tier], friendStreak: alive ? r.fstreak : 0,
      nudged: poked.has(r.id + ':nudge'), cheered: poked.has(r.id + ':cheer'),
    });
  }
  friends.sort((a, b) => Number(a.doneToday) - Number(b.doneToday) || b.streak - a.streak);
  return { friendCode: me.friend_code, friends, incoming, outgoing };
});

route('POST', '/api/friends/request', async ({ env, ctx, uid, body }) => {
  const code = String(body.code || '').trim().toUpperCase();
  const t = await env.DB.prepare('SELECT id, name FROM users WHERE friend_code = ?').bind(code).first();
  if (!t) throw bad('找不到這個好友代碼');
  if (t.id === uid) throw bad('不能加自己啦 😂');
  const [a, b] = pair(uid, t.id);
  const ex = await env.DB.prepare('SELECT status, requested_by FROM friendships WHERE a = ? AND b = ?').bind(a, b).first();
  const me = await loadUser(env.DB, uid);
  if (ex?.status === 'accepted') return { status: 'accepted', name: t.name };
  if (ex?.status === 'pending' && ex.requested_by !== uid) { // 對方也邀請過我 → 直接成為好友
    await env.DB.batch([
      env.DB.prepare(`UPDATE friendships SET status = 'accepted' WHERE a = ? AND b = ?`).bind(a, b),
      inbox(env.DB, t.id, 'friend', `🤝 ${me.name} 接受了你的好友邀請！`, uid),
    ]);
    notify(ctx, env, t.id, { title: '🤝 好友邀請被接受了', body: `${me.name} 和你成為好友，開始互相監督吧！`, tag: 'ilf-friend', url: '/?tab=friends' });
    return { status: 'accepted', name: t.name };
  }
  if (ex) return { status: 'pending', name: t.name };
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO friendships (a, b, status, requested_by, created_at) VALUES (?, ?, 'pending', ?, ?)`).bind(a, b, uid, Date.now()),
    inbox(env.DB, t.id, 'friend-request', `👋 ${me.name} 想加你好友，一起互相監督！`, uid),
  ]);
  notify(ctx, env, t.id, { title: '👋 新的好友邀請', body: `${me.name} 想加你好友，一起互相監督！`, tag: 'ilf-friend', url: '/?tab=friends' });
  return { status: 'pending', name: t.name };
});

route('POST', '/api/friends/respond', async ({ env, ctx, uid, body }) => {
  const [a, b] = pair(uid, String(body.id));
  const ex = await env.DB.prepare('SELECT status, requested_by FROM friendships WHERE a = ? AND b = ?').bind(a, b).first();
  if (!ex || ex.status !== 'pending' || ex.requested_by === uid) throw bad('沒有這個邀請');
  if (!body.accept) { await env.DB.prepare('DELETE FROM friendships WHERE a = ? AND b = ?').bind(a, b).run(); return { ok: true }; }
  const me = await loadUser(env.DB, uid);
  await env.DB.batch([
    env.DB.prepare(`UPDATE friendships SET status = 'accepted' WHERE a = ? AND b = ?`).bind(a, b),
    inbox(env.DB, ex.requested_by, 'friend', `🤝 ${me.name} 接受了你的好友邀請！`, uid),
  ]);
  notify(ctx, env, ex.requested_by, { title: '🤝 好友邀請被接受了', body: `${me.name} 和你成為好友，開始互相監督吧！`, tag: 'ilf-friend', url: '/?tab=friends' });
  return { ok: true };
});

route('POST', '/api/friends/remove', async ({ env, uid, body }) => {
  const [a, b] = pair(uid, String(body.id));
  await env.DB.prepare('DELETE FROM friendships WHERE a = ? AND b = ?').bind(a, b).run();
  return { ok: true };
});

route('POST', '/api/friends/poke', async ({ env, ctx, uid, body }) => {
  const today = checkToday(body.today);
  const kind = body.kind === 'cheer' ? 'cheer' : 'nudge';
  const fid = String(body.id);
  const [a, b] = pair(uid, fid);
  const f = await env.DB.prepare(`SELECT 1 FROM friendships WHERE a = ? AND b = ? AND status = 'accepted'`).bind(a, b).first();
  if (!f) throw bad('你們還不是好友');
  const target = await env.DB.prepare('SELECT last_done FROM users WHERE id = ?').bind(fid).first();
  if (kind === 'nudge' && target.last_done === today) throw bad('對方今天已經做完了，幫他加油吧！');
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO pokes (from_id, to_id, date, kind) VALUES (?, ?, ?, ?)').bind(uid, fid, today, kind).run();
  if (!ins.meta.changes) throw new HttpError(409, kind === 'nudge' ? '今天已經戳過了' : '今天已經加油過了');
  const me = await loadUser(env.DB, uid);
  const pool = kind === 'nudge' ? NUDGES : CHEERS;
  const text = pool[Math.floor(Math.random() * pool.length)].replace('{n}', me.name);
  await inbox(env.DB, fid, kind, text, uid).run();
  notify(ctx, env, fid, kind === 'nudge'
    ? { title: '👉 你被戳了！', body: text, tag: `ilf-nudge-${uid}`, url: '/' }
    : { title: '👏 有人幫你加油', body: text, tag: `ilf-cheer-${uid}`, url: '/' });
  return { ok: true };
});

route('GET', '/api/leaderboard/friends', async ({ env, uid }) => {
  const now = Date.now();
  const week = weekKey(now, offset(env));
  const { results } = await env.DB.prepare(`SELECT u.id, u.name, u.avatar, u.cosmetics, u.streak, COALESCE(lm.xp, 0) AS xp
    FROM users u LEFT JOIN league_members lm ON lm.user_id = u.id AND lm.week = ?
    WHERE u.id = ? OR u.id IN (SELECT CASE WHEN a = ? THEN b ELSE a END FROM friendships WHERE status = 'accepted' AND (a = ? OR b = ?))
    ORDER BY xp DESC LIMIT 100`).bind(week, uid, uid, uid, uid).all();
  return { members: results.map((r, i) => ({ ...r, cosmetics: JSON.parse(r.cosmetics || '{}'), rank: i + 1, me: r.id === uid })) };
});

/* ---------- 推播 ---------- */
route('GET', '/api/push/key', async ({ env }) => ({ publicKey: (await getVapid(env)).publicKey }), { auth: false });

route('POST', '/api/push/subscribe', async ({ env, uid, url, body }) => {
  const sub = body.subscription || {};
  const p256dh = sub.keys?.p256dh, auth = sub.keys?.auth;
  const devEndpoint = env.DEV_LOGIN === '1' && /^http:\/\/localhost:\d+\//.test(sub.endpoint || ''); // 只給本機測試
  if (!isPushEndpoint(sub.endpoint) && !devEndpoint) throw bad('不支援的推播服務');
  if (typeof p256dh !== 'string' || p256dh.length > 200 || typeof auth !== 'string' || auth.length > 100) throw bad('訂閱資料錯誤');
  const stmts = [env.DB.prepare('INSERT OR REPLACE INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(sub.endpoint, uid, p256dh, auth, Date.now())];
  if (isPushEndpoint(body.oldEndpoint)) stmts.push(env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(body.oldEndpoint, uid));
  const tz = int(body.tz, NaN);
  if (Number.isFinite(tz) && tz >= -720 && tz <= 840) stmts.push(env.DB.prepare('UPDATE users SET tz_offset = ? WHERE id = ?').bind(tz, uid));
  await env.DB.batch(stmts);
  await rememberOrigin(env, url.origin);
  return { ok: true };
});

route('POST', '/api/push/unsubscribe', async ({ env, uid, body }) => {
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(String(body.endpoint || ''), uid).run();
  return { ok: true };
});

route('POST', '/api/push/test', async ({ env, uid }) => {
  const u = await loadUser(env.DB, uid);
  const r = await pushToUser(env, uid, { title: '肌肌來囉 👋', body: `${u.name}，推播開好了！之後偷懶我會直接找上門 😏`, tag: 'ilf-test', url: '/' });
  if (!r.sent && !r.failed) throw bad('這個帳號還沒有裝置開啟推播');
  return r;
});

route('POST', '/api/push/prefs', async ({ env, uid, body }) => {
  const u = await loadUser(env.DB, uid);
  const prefs = { ...u.push_prefs };
  for (const k of ['daily', 'social']) if (typeof body[k] === 'boolean') prefs[k] = body[k];
  await saveUser(env.DB, u, { push_prefs: prefs });
  return { user: publicUser(u) };
});

/* ---------- 聯賽 ---------- */
route('GET', '/api/league', async ({ env, uid }) => {
  const u = await loadUser(env.DB, uid);
  return getLeague(env.DB, u, Date.now(), offset(env));
});

/* ---------- 收件匣 ---------- */
route('GET', '/api/inbox', async ({ env, uid }) => {
  const { results } = await env.DB.prepare(`SELECT i.id, i.kind, i.body, i.created_at, i.read, i.from_id, u.name AS from_name, u.cosmetics AS from_cos
    FROM inbox i LEFT JOIN users u ON u.id = i.from_id WHERE i.user_id = ? ORDER BY i.id DESC LIMIT 40`).bind(uid).all();
  return { messages: results.map(m => ({ ...m, from_cos: m.from_cos ? JSON.parse(m.from_cos) : null })) };
});
route('POST', '/api/inbox/read', async ({ env, uid }) => {
  await env.DB.prepare('UPDATE inbox SET read = 1 WHERE user_id = ? AND read = 0').bind(uid).run();
  return { ok: true };
});

/* ---------------- 進入點 ---------------- */
async function limited(limiter, key) {
  if (!limiter) return false;
  try { return !(await limiter.limit({ key })).success; } catch { return false; }
}
async function handleApi(req, env, ctx) {
  const url = new URL(req.url);
  const r = routes.find(x => x.method === req.method && x.re.test(url.pathname));
  if (!r) throw new HttpError(404, 'not found');
  if (req.method !== 'GET') {
    // 簡單 CSRF 防護：只接受 JSON，且 Origin 要相同
    if (!(req.headers.get('content-type') || '').includes('application/json')) throw new HttpError(415, '需要 JSON');
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) throw new HttpError(403, 'origin 不符');
  }
  const params = {};
  const m = url.pathname.match(r.re);
  r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
  let body = {};
  if (req.method !== 'GET') { try { body = await req.json(); } catch { body = {}; } }
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (url.pathname.startsWith('/api/auth/') && await limited(env.AUTH_LIMITER, ip)) throw new HttpError(429, '登入太頻繁了，等一分鐘再試');
  let uid = null;
  if (r.auth) {
    uid = await getUserId(env.DB, req);
    if (!uid) throw new HttpError(401, '請先登入');
  }
  if (req.method !== 'GET' && await limited(env.WRITE_LIMITER, uid || ip)) throw new HttpError(429, '動作太快了，休息一下再試 🐢');
  const out = await r.handler({ req, env, ctx, url, params, body, uid });
  return out instanceof Response ? out : json(out);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      await ensureSchema(env.DB);
      return await handleApi(req, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: '伺服器出錯了' }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      await ensureSchema(env.DB);
      const now = Date.now();
      const n = await settleDue(env.DB, now, offset(env), (uid, body) =>
        pushToUser(env, uid, { title: '🏆 聯賽結算', body, tag: 'ilf-league', url: '/?tab=league' }).catch(() => {}));
      const r = await sendReminders(env, now);
      if (new Date(now).getUTCMinutes() < 15) await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
      console.log(`cron ${event.cron}: settled ${n} league groups, sent ${r} reminders`);
    })());
  },
};
