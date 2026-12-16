// 成就徽章（伺服器端）：從資料庫算統計 → 判定 → 寫入、發鑽石、放進收件匣
import { evaluate, progress, badgeInfo } from '../public/badges.js';
import { levelOf } from './game.js';

const PARTIAL = 2;

export async function gatherStats(db, u) {
  const id = u.id;
  const [w, p, f, l, wt, first, a] = await db.batch([
    db.prepare(`SELECT COUNT(CASE WHEN mini != ${PARTIAL} THEN 1 END) AS workouts, COALESCE(SUM(total), 0) AS reps,
        COALESCE(SUM(json_extract(reps, '$.squat')), 0) AS squat, COALESCE(SUM(json_extract(reps, '$.pushup')), 0) AS pushup,
        COALESCE(SUM(json_extract(reps, '$.plank')), 0) AS plank,
        COUNT(CASE WHEN mini != ${PARTIAL} AND hour < 8 THEN 1 END) AS early,
        COUNT(CASE WHEN mini != ${PARTIAL} AND hour >= 22 THEN 1 END) AS night,
        COUNT(CASE WHEN mini = 1 THEN 1 END) AS mini
      FROM workouts WHERE user_id = ?`).bind(id),
    db.prepare(`SELECT COUNT(CASE WHEN kind = 'nudge' THEN 1 END) AS nudges, COUNT(CASE WHEN kind = 'cheer' THEN 1 END) AS cheers
      FROM pokes WHERE from_id = ?`).bind(id),
    db.prepare(`SELECT COUNT(CASE WHEN status = 'accepted' THEN 1 END) AS friends, COALESCE(MAX(streak), 0) AS buddyStreak
      FROM friendships WHERE a = ? OR b = ?`).bind(id, id),
    db.prepare(`SELECT COUNT(CASE WHEN reason LIKE 'league:%:#1' THEN 1 END) AS leagueWins,
        COUNT(CASE WHEN reason = 'checkin:7' THEN 1 END) AS checkinWeeks, COUNT(CASE WHEN reason = 'quest:chest' THEN 1 END) AS chests
      FROM gem_ledger WHERE user_id = ?`).bind(id),
    db.prepare(`SELECT COUNT(*) AS weighDays, COUNT(CASE WHEN source = 'health' THEN 1 END) AS healthDays, MIN(kg) AS minKg
      FROM weights WHERE user_id = ?`).bind(id),
    db.prepare('SELECT kg FROM weights WHERE user_id = ? ORDER BY date LIMIT 1').bind(id),
    db.prepare('SELECT badge, unlocked_at FROM achievements WHERE user_id = ?').bind(id),
  ]);
  const W = w.results[0], P = p.results[0], F = f.results[0], L = l.results[0], T = wt.results[0];
  const firstKg = first.results[0]?.kg;
  const stats = {
    ...W, ...P, ...F, ...L,
    weighDays: T.weighDays, healthDays: T.healthDays,
    lostKg: firstKg && T.minKg ? Math.round((firstKg - T.minKg) * 10) / 10 : 0,
    bestStreak: Math.max(u.best_streak, u.streak), level: levelOf(u.xp), leagueTier: u.league_tier,
  };
  return { stats, unlocked: a.results };
}

/**
 * 檢查有沒有新徽章。回傳新解鎖的徽章（含鑽石獎勵），並把鑽石加到 u.gems。
 * 用 INSERT OR IGNORE 防止同時兩個請求重複發獎。
 */
export async function checkAchievements(db, u, now = Date.now()) {
  const { stats, unlocked } = await gatherStats(db, u);
  const fresh = evaluate(stats, unlocked.map(r => r.badge));
  if (!fresh.length) return [];
  const ins = await db.batch(fresh.map(b => db.prepare('INSERT OR IGNORE INTO achievements (user_id, badge, unlocked_at) VALUES (?, ?, ?)').bind(u.id, b.key, now)));
  const got = fresh.filter((_, i) => ins[i].meta.changes);
  if (!got.length) return [];
  const gems = got.reduce((s, b) => s + b.gems, 0);
  // 每個徽章再送 1 片蛋碎片
  const stmts = [db.prepare(`UPDATE users SET gems = gems + ?, inventory = json_set(CASE WHEN json_valid(inventory) THEN inventory ELSE '{}' END,
      '$.shard', COALESCE(json_extract(inventory, '$.shard'), 0) + ?) WHERE id = ?`).bind(gems, got.length, u.id)];
  for (const b of got) {
    stmts.push(db.prepare('INSERT INTO gem_ledger (user_id, delta, reason, created_at) VALUES (?, ?, ?, ?)').bind(u.id, b.gems, `badge:${b.key}`, now));
  }
  const names = got.map(b => `${b.ico}${b.name}・${b.tierName}`).join('、');
  // App 當下會跳慶祝畫面，所以收件匣這則直接標成已讀，只留紀錄
  stmts.push(db.prepare('INSERT INTO inbox (user_id, kind, from_id, body, created_at, read) VALUES (?, ?, NULL, ?, ?, 1)')
    .bind(u.id, 'badge', `🏅 解鎖新徽章：${names}！獲得 💎 ${gems} 和 🧩 ${got.length}`, now));
  await db.batch(stmts);
  u.gems += gems;
  if (u.inventory) u.inventory = { ...u.inventory, shard: (u.inventory.shard || 0) + got.length };
  return got;
}

/** 徽章牆資料 */
export async function badgeWall(db, u) {
  const { stats, unlocked } = await gatherStats(db, u);
  const keys = unlocked.map(r => r.badge);
  const recent = [...unlocked].sort((a, b) => b.unlocked_at - a.unlocked_at).slice(0, 6).map(r => ({ ...badgeInfo(r.badge), at: r.unlocked_at })).filter(b => b.id);
  return { badges: progress(stats, keys), count: keys.length, recent };
}
