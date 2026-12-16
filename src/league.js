// 每週聯賽：同段位 30 人一組，週一 00:00（台灣時間）結算
import { weekKey, weekEndsAt } from './util.js';
import { LEAGUE, TIERS, TIER_ICONS, settleGroup } from './game.js';

export async function addLeagueXp(db, user, xp, now, off) {
  if (xp <= 0) return;
  const week = weekKey(now, off);
  let m = await db.prepare('SELECT group_id FROM league_members WHERE week = ? AND user_id = ?').bind(week, user.id).first();
  if (!m) {
    let g = await db.prepare('SELECT id FROM league_groups WHERE week = ? AND tier = ? AND size < ? ORDER BY id LIMIT 1')
      .bind(week, user.league_tier, LEAGUE.groupSize).first();
    if (!g) {
      const r = await db.prepare('INSERT INTO league_groups (week, tier, size) VALUES (?, ?, 0)').bind(week, user.league_tier).run();
      g = { id: r.meta.last_row_id };
    }
    const ins = await db.prepare('INSERT OR IGNORE INTO league_members (week, user_id, group_id, xp) VALUES (?, ?, ?, 0)')
      .bind(week, user.id, g.id).run();
    if (ins.meta.changes) await db.prepare('UPDATE league_groups SET size = size + 1 WHERE id = ?').bind(g.id).run();
  }
  await db.prepare('UPDATE league_members SET xp = xp + ? WHERE week = ? AND user_id = ?').bind(xp, week, user.id).run();
}

/** 結算所有已經結束、還沒結算的組（cron 會跑，讀取聯賽時也會順便跑一次） */
export async function settleDue(db, now, off, onMessage) {
  const week = weekKey(now, off);
  const groups = await db.prepare('SELECT id, week, tier FROM league_groups WHERE week < ? AND settled = 0 LIMIT 50').bind(week).all();
  let n = 0;
  for (const g of groups.results) {
    const claim = await db.prepare('UPDATE league_groups SET settled = 1 WHERE id = ? AND settled = 0').bind(g.id).run();
    if (!claim.meta.changes) continue; // 別人在結算
    const { results: members } = await db.prepare('SELECT user_id, xp FROM league_members WHERE group_id = ?').bind(g.id).all();
    const out = settleGroup(g.tier, members);
    const stmts = [];
    const t = Date.now();
    for (const r of out) {
      stmts.push(db.prepare('UPDATE users SET league_tier = ?, gems = gems + ? WHERE id = ?').bind(r.newTier, r.gems, r.user_id));
      if (r.gems) stmts.push(db.prepare('INSERT INTO gem_ledger (user_id, delta, reason, created_at) VALUES (?, ?, ?, ?)').bind(r.user_id, r.gems, `league:${g.week}:#${r.rank}`, t));
      const msg = r.result === 'up' ? `🎉 上週${TIERS[g.tier]}聯賽第 ${r.rank} 名，升級到${TIERS[r.newTier]}聯賽！`
        : r.result === 'down' ? `😢 上週${TIERS[g.tier]}聯賽第 ${r.rank} 名，降到${TIERS[r.newTier]}聯賽了……這週要討回來！`
        : `上週${TIERS[g.tier]}聯賽第 ${r.rank} 名，保級成功。`;
      stmts.push(db.prepare('INSERT INTO inbox (user_id, kind, body, created_at) VALUES (?, ?, ?, ?)')
        .bind(r.user_id, 'league', msg + (r.gems ? ` 獎勵 💎 ${r.gems}` : ''), t));
    }
    if (stmts.length) await db.batch(stmts);
    if (onMessage) for (const r of out) await onMessage(r.user_id, r.result === 'up' ? `升級到${TIERS[r.newTier]}聯賽了！${r.gems ? `獎勵 💎 ${r.gems}` : ''}`
      : r.result === 'down' ? `掉到${TIERS[r.newTier]}聯賽了……這週要討回來！` : `上週第 ${r.rank} 名，保級成功${r.gems ? `，獎勵 💎 ${r.gems}` : ''}。`);
    n++;
  }
  return n;
}

export async function getLeague(db, user, now, off) {
  await settleDue(db, now, off);
  const fresh = await db.prepare('SELECT league_tier FROM users WHERE id = ?').bind(user.id).first();
  const tier = fresh.league_tier;
  const week = weekKey(now, off);
  const base = { tier, tierName: TIERS[tier], tierIcon: TIER_ICONS[tier], tiers: TIERS.map((n, i) => ({ name: n, icon: TIER_ICONS[i] })),
    endsAt: weekEndsAt(week, off), promote: LEAGUE.promote, demote: LEAGUE.demote, rewards: LEAGUE.rewards };
  const m = await db.prepare('SELECT group_id FROM league_members WHERE week = ? AND user_id = ?').bind(week, user.id).first();
  if (!m) return { ...base, joined: false, members: [] };
  const { results } = await db.prepare(`SELECT lm.user_id AS id, lm.xp, u.name, u.avatar, u.cosmetics, u.streak
      FROM league_members lm JOIN users u ON u.id = lm.user_id WHERE lm.group_id = ? ORDER BY lm.xp DESC, lm.user_id`).bind(m.group_id).all();
  const size = results.length;
  return {
    ...base, joined: true,
    demoteEnabled: size >= LEAGUE.minSizeToDemote && tier > 0,
    members: results.map((r, i) => ({ ...r, cosmetics: JSON.parse(r.cosmetics || '{}'), rank: i + 1, me: r.id === user.id })),
  };
}
