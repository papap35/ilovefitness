import { test } from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { encryptPayload, vapidHeader, isPushEndpoint } from '../src/push.js';
import { decideReminder } from '../src/reminders.js';

// 用 Node 內建 crypto 獨立實作 RFC 8291 解密（模擬瀏覽器收到推播）
function decrypt(body, uaEcdh, authSecret) {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  const uaPublic = uaEcdh.getPublicKey();
  const ecdh = uaEcdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(nodeCrypto.hkdfSync('sha256', ecdh, authSecret, keyInfo, 32));
  const cek = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = nodeCrypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2, '最後一個 record 的分隔字元要是 0x02');
  return { text: plain.subarray(0, -1).toString('utf8'), rs, idlen };
}

test('推播內容加密後，可以用獨立實作解開（RFC 8291）', async () => {
  const ua = nodeCrypto.createECDH('prime256v1'); ua.generateKeys();
  const auth = nodeCrypto.randomBytes(16);
  const msg = JSON.stringify({ title: '👉 你被戳了！', body: '阿瘦 說：我都在等你了，快去運動！' });
  const body = Buffer.from(await encryptPayload(msg, ua.getPublicKey().toString('base64url'), auth.toString('base64url')));
  const out = decrypt(body, ua, auth);
  assert.equal(out.text, msg); assert.equal(out.rs, 4096); assert.equal(out.idlen, 65);
  // 換一把 auth secret 就解不開
  assert.throws(() => decrypt(body, ua, nodeCrypto.randomBytes(16)));
});

test('VAPID JWT 簽章可以用公鑰驗證（RFC 8292）', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const vapid = { privateKey: kp.privateKey, publicKey: Buffer.from(pubRaw).toString('base64url') };
  const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', vapid, 'https://ilovefitness.example.workers.dev', Date.parse('2026-12-16T00:00:00Z'));
  const m = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  assert.ok(m);
  const payload = JSON.parse(Buffer.from(m[2], 'base64url'));
  assert.equal(payload.aud, 'https://fcm.googleapis.com');
  assert.equal(payload.exp, Date.parse('2026-12-16T12:00:00Z') / 1000);
  assert.equal(m[4], vapid.publicKey);
  // 用 Node 的 crypto 以 JWS（ieee-p1363）格式驗證
  const key = nodeCrypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: Buffer.from(pubRaw.subarray(1, 33)).toString('base64url'), y: Buffer.from(pubRaw.subarray(33)).toString('base64url') }, format: 'jwk' });
  assert.ok(nodeCrypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')));
});

test('只允許送到正規的推播服務', () => {
  assert.ok(isPushEndpoint('https://fcm.googleapis.com/fcm/send/xyz'));
  assert.ok(isPushEndpoint('https://web.push.apple.com/QGx'));
  assert.ok(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'));
  assert.ok(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=1'));
  assert.ok(!isPushEndpoint('https://evil.com/fcm.googleapis.com/'));
  assert.ok(!isPushEndpoint('http://fcm.googleapis.com/x'));
  assert.ok(!isPushEndpoint('https://push.apple.com.evil.com/x'));
});

test('提醒：依使用者時區、提醒時間、連勝狀態決定', () => {
  const base = { name: '小胖', streak: 5, last_done: '2026-12-15', tz_offset: 480, profile: '{"reminder":"20:00"}', push_prefs: '{}' };
  const at = s => Date.parse(s); // UTC
  assert.equal(decideReminder(base, at('2026-12-16T11:00:00Z')), null);                 // 台灣 19:00 還沒到
  const r = decideReminder(base, at('2026-12-16T12:05:00Z'));                           // 台灣 20:05
  assert.equal(r.col, 'last_remind'); assert.match(r.msg.title, /5 天連勝/);
  assert.equal(decideReminder({ ...base, last_remind: '2026-12-16' }, at('2026-12-16T12:30:00Z')), null); // 今天提醒過了
  const d = decideReminder({ ...base, last_remind: '2026-12-16' }, at('2026-12-16T14:00:00Z')); // 台灣 22:00
  assert.equal(d.col, 'last_danger'); assert.equal(d.urgency, 'high');
  assert.equal(decideReminder({ ...base, last_done: '2026-12-16' }, at('2026-12-16T14:00:00Z')), null); // 今天做完了
  assert.equal(decideReminder({ ...base, push_prefs: '{"daily":false}' }, at('2026-12-16T12:05:00Z')), null);
  // 美西（UTC-8）的使用者：UTC 04:05 是前一天 20:05
  const us = decideReminder({ ...base, tz_offset: -480, last_done: '2026-12-14' }, at('2026-12-16T04:05:00Z'));
  assert.equal(us.date, '2026-12-15'); assert.equal(us.col, 'last_remind');
  // 連勝已經斷（前天才練）→ 不會發「快斷了」
  assert.equal(decideReminder({ ...base, last_done: '2026-12-14', last_remind: '2026-12-16' }, at('2026-12-16T14:30:00Z')), null);
});
