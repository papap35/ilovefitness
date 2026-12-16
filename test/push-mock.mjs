// 本機推播整合測試：假的推播服務收下 Worker 送出的推播，驗證 VAPID 簽章並解密內容。
// 先跑：npx wrangler dev --port 8787 --test-scheduled（.dev.vars 要有 DEV_LOGIN=1）
import http from 'node:http';
import nodeCrypto from 'node:crypto';
const BASE = 'http://localhost:8787', PORT = 9999;
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

const devices = {}; // path -> {ecdh, auth}
const inbox = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    if (req.url === '/push/gone') { res.writeHead(410).end(); inbox.push({ path: req.url, gone: true }); return; }
    const dev = devices[req.url];
    const body = Buffer.concat(chunks);
    const m = (req.headers.authorization || '').match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
    const pub = Buffer.from(m[4], 'base64url');
    const key = nodeCrypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
    const sigOk = nodeCrypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'));
    const jwt = JSON.parse(Buffer.from(m[2], 'base64url'));
    // RFC 8291 解密
    const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
    const ecdh = dev.ecdh.computeSecret(asPublic);
    const ikm = Buffer.from(nodeCrypto.hkdfSync('sha256', ecdh, dev.auth, Buffer.concat([Buffer.from('WebPush: info\0'), dev.ecdh.getPublicKey(), asPublic]), 32));
    const cek = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = nodeCrypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(-16));
    const plain = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
    inbox.push({ path: req.url, sigOk, aud: jwt.aud, ttl: req.headers.ttl, urgency: req.headers.urgency, enc: req.headers['content-encoding'], msg: JSON.parse(plain.subarray(0, -1)) });
    res.writeHead(201).end();
  });
});
await new Promise(r => server.listen(PORT, r));

function client(name) {
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${name} ${path} → ${r.status} ${j.error}`);
    return j;
  };
  return { call };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function next(path, ms = 4000) {
  const t = Date.now();
  while (Date.now() - t < ms) { const i = inbox.findIndex(x => x.path === path); if (i >= 0) return inbox.splice(i, 1)[0]; await wait(100); }
  return null;
}
const ok = (c, m) => { if (!c) { console.error('✗', m); process.exitCode = 1; } else console.log('✓', m); };
const tag = Date.now() % 100000;
const A = client('A'), B = client('B'), C = client('C');
await A.call('POST', '/api/auth/dev', { name: '小胖' + tag }); await B.call('POST', '/api/auth/dev', { name: '阿瘦' + tag }); await C.call('POST', '/api/auth/dev', { name: '阿壯' + tag });
const codeA = (await A.call('GET', `/api/friends?today=${today}`)).friendCode;
for (const X of [B, C]) await X.call('POST', '/api/friends/request', { code: codeA });
for (const f of (await A.call('GET', `/api/friends?today=${today}`)).incoming) await A.call('POST', '/api/friends/respond', { id: f.id, accept: true });

// A 的手機訂閱推播
const ecdh = nodeCrypto.createECDH('prime256v1'); ecdh.generateKeys();
const auth = nodeCrypto.randomBytes(16);
devices['/push/A'] = { ecdh, auth };
await A.call('POST', '/api/push/subscribe', { tz: 480, subscription: { endpoint: `http://localhost:${PORT}/push/A`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } });
await A.call('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://evil.example.com/x', keys: { p256dh: 'x', auth: 'y' } } }).then(() => ok(false, '應拒絕非推播服務網址'), () => ok(true, '拒絕非推播服務的網址'));

await A.call('POST', '/api/push/test');
let m = await next('/push/A');
ok(m && m.sigOk && m.enc === 'aes128gcm', `測試推播：VAPID 簽章正確、可解密 → 「${m?.msg.title}」${m?.msg.body}`);

const fB = (await B.call('GET', `/api/friends?today=${today}`)).friends[0];
await B.call('POST', '/api/friends/poke', { id: fB.id, kind: 'nudge', today });
m = await next('/push/A');
ok(m?.msg.title === '👉 你被戳了！', `被戳：「${m?.msg.title}」${m?.msg.body}`);

await B.call('POST', '/api/workouts', { today, hour: 20, reps: { squat: 30 } });
m = await next('/push/A');
ok(m && /練完了/.test(m.msg.title), `好友練完：「${m?.msg.title}」${m?.msg.body}`);

// 關掉社交推播 → C 戳 A 不會推
await A.call('POST', '/api/push/prefs', { social: false });
await C.call('POST', '/api/friends/poke', { id: (await C.call('GET', `/api/friends?today=${today}`)).friends[0].id, kind: 'nudge', today });
ok(!(await next('/push/A', 2000)), '關掉「好友」推播後，被戳不會跳通知（收件匣還是有）');
await A.call('POST', '/api/push/prefs', { social: true });

// 每日提醒（cron）：把提醒時間設成 00:00 → 一定已經過了
await A.call('PATCH', '/api/me', { profile: { reminder: '00:00' } });
await fetch(`${BASE}/__scheduled?cron=*/15+*+*+*+*`);
m = await next('/push/A');
ok(m && m.msg.tag === 'ilf-daily' && m.ttl === '10800', `每日提醒（cron）：「${m?.msg.title}」${m?.msg.body}`);
await fetch(`${BASE}/__scheduled?cron=*/15+*+*+*+*`);
ok(!(await next('/push/A', 2000)), '同一天不會重複提醒');

// 失效的訂閱（410）會被刪掉
devices['/push/gone'] = { ecdh, auth };
await A.call('POST', '/api/push/subscribe', { subscription: { endpoint: `http://localhost:${PORT}/push/gone`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } });
let me = await A.call('GET', `/api/me?today=${today}`);
ok(me.pushDevices === 2, 'A 有 2 個裝置');
const t = await A.call('POST', '/api/push/test');
await next('/push/A'); await next('/push/gone');
me = await A.call('GET', `/api/me?today=${today}`);
ok(t.sent === 1 && t.failed === 1 && me.pushDevices === 1, '推播服務回 410 的裝置自動移除');

server.close();
console.log(process.exitCode ? '\nFAILED' : '\nALL OK');
