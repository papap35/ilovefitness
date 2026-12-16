// Web Push：RFC 8291（aes128gcm 加密）＋ RFC 8292（VAPID），只用 WebCrypto
import { b64url, b64urlDecode } from './util.js';

const enc = new TextEncoder();
const concat = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};

// 只允許送到已知的推播服務，避免被拿來打任意網址
const PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;
export const isPushEndpoint = url => typeof url === 'string' && url.length < 1024 && PUSH_HOSTS.test(url);

/* ---------- VAPID 金鑰：環境變數優先，沒有就自動產生並存在 D1 ---------- */
let vapidCache = null;
async function importVapid(jwk) {
  const privateKey = await crypto.subtle.importKey('jwk', { ...jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const publicKey = b64url(concat(new Uint8Array([4]), b64urlDecode(jwk.x), b64urlDecode(jwk.y)));
  return { privateKey, publicKey };
}
export async function getVapid(env) {
  if (vapidCache) return vapidCache;
  let jwk = env.VAPID_PRIVATE_JWK ? JSON.parse(env.VAPID_PRIVATE_JWK) : null;
  if (!jwk) {
    const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'vapid'`).first();
    if (row) jwk = JSON.parse(row.value);
    else {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const gen = await crypto.subtle.exportKey('jwk', kp.privateKey);
      await env.DB.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES ('vapid', ?)`).bind(JSON.stringify({ kty: gen.kty, crv: gen.crv, x: gen.x, y: gen.y, d: gen.d })).run();
      jwk = JSON.parse((await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'vapid'`).first()).value); // 同時產生時以先寫入的為準
    }
  }
  return (vapidCache = await importVapid(jwk));
}
async function getSubject(env) {
  if (env.VAPID_SUBJECT) return env.VAPID_SUBJECT;
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'origin'`).first();
  return row?.value || 'https://ilovefitness.workers.dev';
}
export async function rememberOrigin(env, origin) {
  if (/^https:\/\//.test(origin)) await env.DB.prepare(`INSERT OR REPLACE INTO app_settings (key, value) VALUES ('origin', ?)`).bind(origin).run();
}

/* ---------- 加密 ---------- */
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}
export async function encryptPayload(payload, p256dh, auth, { salt = crypto.getRandomValues(new Uint8Array(16)), asKeys } = {}) {
  const uaPublic = b64urlDecode(p256dh), authSecret = b64urlDecode(auth);
  const as = asKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, ct);
}

export async function vapidHeader(endpoint, vapid, subject, now = Date.now()) {
  const h = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const p = b64url(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapid.privateKey, enc.encode(`${h}.${p}`)));
  return `vapid t=${h}.${p}.${b64url(sig)}, k=${vapid.publicKey}`;
}

async function sendOne(sub, data, vapid, subject, { ttl = 86400, urgency = 'normal' } = {}) {
  const body = await encryptPayload(JSON.stringify(data), sub.p256dh, sub.auth);
  const r = await fetch(sub.endpoint, {
    method: 'POST', body,
    headers: {
      Authorization: await vapidHeader(sub.endpoint, vapid, subject),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: String(ttl), Urgency: urgency,
    },
  });
  return r.status;
}

/**
 * 推播給某個使用者的所有裝置。
 * category: 'social' | 'daily' | 'system'，依使用者偏好過濾
 */
export async function pushToUser(env, userId, data, { category = 'system', ...opts } = {}) {
  const db = env.DB;
  const { results } = await db.prepare(`SELECT p.endpoint, p.p256dh, p.auth, u.push_prefs FROM push_subscriptions p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?`).bind(userId).all();
  if (!results.length) return { sent: 0, failed: 0 };
  const prefs = JSON.parse(results[0].push_prefs || '{}');
  if (category !== 'system' && prefs[category] === false) return { sent: 0, failed: 0, muted: true };
  const vapid = await getVapid(env), subject = await getSubject(env);
  let sent = 0, failed = 0;
  await Promise.all(results.map(async s => {
    try {
      const status = await sendOne(s, data, vapid, subject, opts);
      if (status >= 200 && status < 300) sent++;
      else {
        failed++;
        if (status === 404 || status === 410) await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
        else console.warn(`push ${status} ${new URL(s.endpoint).host}`);
      }
    } catch (e) { failed++; console.error('push error', e); }
  }));
  return { sent, failed };
}
