import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcile, award, checkin, questsFor, settleGroup, repair, canRepair } from '../src/game.js';
import { weekKey, checkToday } from '../src/util.js';
import { verifyGoogleIdToken } from '../src/auth.js';

const U = o => ({ xp: 0, gems: 50, freezes: 0, xp_boost: 0, streak: 0, best_streak: 0, last_done: null, lost_streak: 0, lost_on: null, checkin_day: 0, last_checkin: null, ...o });

test('連勝：昨天有做 → 今天 +1', () => {
  const r = award(U({ streak: 4, last_done: '2026-12-15' }), '2026-12-16', { total: 40 });
  assert.equal(r.ch.streak, 5); assert.equal(r.streakUp, true); assert.equal(r.xp, 40 + 30 + 5); assert.equal(r.gems, 15);
});
test('同一天第二次：一半經驗、不加連勝', () => {
  const r = award(U({ streak: 5, last_done: '2026-12-16' }), '2026-12-16', { total: 40, sessionsToday: 1 });
  assert.equal(r.ch.streak, undefined); assert.equal(r.xp, 20); assert.equal(r.gems, 0);
});
test('7 天里程碑送凍結', () => {
  const r = award(U({ streak: 6, last_done: '2026-12-15' }), '2026-12-16', { total: 10 });
  assert.equal(r.ch.freezes, 1); assert.equal(r.gems, 15 + 35);
});
test('雙倍經驗券', () => {
  const r = award(U({ xp_boost: 1 }), '2026-12-16', { total: 20 });
  assert.equal(r.xp, (20 + 30 + 1) * 2); assert.equal(r.ch.xp_boost, 0);
});
test('放棄不算連勝', () => {
  const r = award(U({ streak: 3, last_done: '2026-12-15' }), '2026-12-16', { total: 20, partial: true });
  assert.equal(r.ch.streak, undefined); assert.equal(r.xp, 10);
});
test('漏 2 天、有 2 個凍結 → 保住', () => {
  const { ch, event } = reconcile(U({ streak: 10, last_done: '2026-12-13', freezes: 2 }), '2026-12-16');
  assert.equal(event.type, 'frozen'); assert.equal(ch.freezes, 0); assert.equal(ch.last_done, '2026-12-15');
});
test('漏 2 天、只有 1 個凍結 → 斷掉，可以修復', () => {
  const u = U({ streak: 10, last_done: '2026-12-13', freezes: 1 });
  const { ch, event } = reconcile(u, '2026-12-16');
  assert.equal(event.type, 'broken'); assert.equal(ch.streak, 0); assert.equal(ch.lost_streak, 10);
  const after = { ...u, ...ch };
  assert.ok(canRepair(after, '2026-12-17')); assert.ok(!canRepair(after, '2026-12-19'));
  assert.deepEqual(repair(after, '2026-12-16').streak, 10);
});
test('簽到 7 天循環、斷掉重來', () => {
  let u = U({});
  for (let d = 10; d <= 16; d++) { const r = checkin(u, `2026-12-${d}`); u = { ...u, ...r.ch }; }
  assert.equal(u.checkin_day, 7); assert.equal(u.freezes, 1);
  assert.equal(checkin(u, '2026-12-16'), null);
  assert.equal(checkin(u, '2026-12-18').day, 1);
  assert.equal(checkin(u, '2026-12-17').day, 1); // 7 之後回到 1
});
test('任務：3 個、不重複、第一個固定', () => {
  for (let i = 0; i < 50; i++) {
    const q = questsFor('user' + i, '2026-12-16');
    assert.equal(q.length, 3); assert.equal(q[0].id, 'w1'); assert.equal(new Set(q.map(x => x.id)).size, 3);
  }
});
test('聯賽結算：前 7 升、後 5 降、前三有獎', () => {
  const ms = Array.from({ length: 20 }, (_, i) => ({ user_id: 'u' + i, xp: 1000 - i * 10 }));
  const out = settleGroup(2, ms);
  assert.equal(out.filter(r => r.result === 'up').length, 7);
  assert.equal(out.filter(r => r.result === 'down').length, 5);
  assert.deepEqual(out.slice(0, 3).map(r => r.gems), [100, 60, 40]);
  assert.equal(settleGroup(0, ms).filter(r => r.result === 'down').length, 0); // 青銅不會降
});
test('週次以台灣時間週一為界', () => {
  assert.equal(weekKey(Date.parse('2026-12-20T15:59:00Z')), '2026-12-14'); // 台灣週日 23:59
  assert.equal(weekKey(Date.parse('2026-12-20T16:00:00Z')), '2026-12-21'); // 台灣週一 00:00
});
test('today 必須接近伺服器時間', () => {
  const now = Date.parse('2026-12-16T03:00:00Z');
  assert.equal(checkToday('2026-12-17', now), '2026-12-17');
  assert.throws(() => checkToday('2026-12-19', now));
  assert.throws(() => checkToday('bad', now));
});

// Google ID token：用自己產生的 RSA 金鑰模擬 Google
test('Google ID token 驗證', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sign = async (payload, kid = 'k1') => {
    const data = enc({ alg: 'RS256', kid, typ: 'JWT' }) + '.' + enc(payload);
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(data));
    return data + '.' + Buffer.from(sig).toString('base64url');
  };
  const now = Date.now(), sec = Math.floor(now / 1000);
  const good = { iss: 'https://accounts.google.com', aud: 'cid', sub: '123', exp: sec + 600, iat: sec, email: 'a@b.c' };
  const opts = { getJwks: async () => [jwk], now };
  assert.equal((await verifyGoogleIdToken(await sign(good), 'cid', opts)).sub, '123');
  await assert.rejects(verifyGoogleIdToken(await sign({ ...good, aud: 'other' }), 'cid', opts), /audience/);
  await assert.rejects(verifyGoogleIdToken(await sign({ ...good, exp: sec - 3600 }), 'cid', opts), /過期/);
  await assert.rejects(verifyGoogleIdToken(await sign({ ...good, iss: 'evil.com' }), 'cid', opts), /issuer/);
  const t = await sign(good); const forged = t.split('.'); forged[1] = enc({ ...good, sub: 'hacker' });
  await assert.rejects(verifyGoogleIdToken(forged.join('.'), 'cid', opts), /簽章/);
});

import { splitSql } from '../src/util.js';
import fs from 'node:fs';
test('migration SQL 可以正確切成單一語句', () => {
  const stmts = splitSql(fs.readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  assert.equal(stmts.filter(s => /^CREATE TABLE/.test(s)).length, 11);
  assert.ok(stmts.every(s => !s.includes('--')));
});
