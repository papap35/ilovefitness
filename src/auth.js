// Google 登入（驗證 ID token）與 session
import { HttpError, b64url, b64urlDecode, sha256Hex, randomCode } from './util.js';

const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const SESSION_DAYS = 60;
const COOKIE = 'ilf_sid';

let jwksCache = { at: 0, keys: null };
async function fetchGoogleJwks() {
  if (jwksCache.keys && Date.now() - jwksCache.at < 3600e3) return jwksCache.keys;
  const res = await fetch(GOOGLE_JWKS, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!res.ok) throw new HttpError(502, '無法取得 Google 公鑰');
  const { keys } = await res.json();
  jwksCache = { at: Date.now(), keys };
  return keys;
}

/** 驗證 Google ID token（RS256），回傳 payload */
export async function verifyGoogleIdToken(token, clientId, { getJwks = fetchGoogleJwks, now = Date.now() } = {}) {
  if (!clientId) throw new HttpError(500, '伺服器沒有設定 GOOGLE_CLIENT_ID');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new HttpError(401, 'token 格式錯誤');
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
  } catch { throw new HttpError(401, 'token 無法解析'); }
  if (header.alg !== 'RS256') throw new HttpError(401, '不支援的簽章演算法');
  const keys = await getJwks();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, '找不到對應的公鑰');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new HttpError(401, '簽章錯誤');
  const sec = Math.floor(now / 1000);
  if (!ISSUERS.includes(payload.iss)) throw new HttpError(401, 'issuer 錯誤');
  if (payload.aud !== clientId) throw new HttpError(401, 'audience 錯誤');
  if (typeof payload.exp !== 'number' || payload.exp < sec - 60) throw new HttpError(401, 'token 過期');
  if (payload.iat && payload.iat > sec + 300) throw new HttpError(401, 'token 時間錯誤');
  if (!payload.sub) throw new HttpError(401, '缺少 sub');
  return payload;
}

/** 依 Google 帳號找到或建立使用者 */
export async function upsertUser(db, { sub, email, name, picture }) {
  const found = await db.prepare('SELECT id FROM users WHERE google_sub = ?').bind(sub).first();
  if (found) {
    await db.prepare('UPDATE users SET email = ?, avatar = ? WHERE id = ?').bind(email || null, picture || null, found.id).run();
    return { id: found.id, created: false };
  }
  const id = crypto.randomUUID();
  for (let i = 0; i < 5; i++) {
    try {
      await db.prepare(`INSERT INTO users (id, google_sub, email, name, avatar, friend_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, sub, email || null, (name || '健身新手').slice(0, 20), picture || null, randomCode(6), Date.now()).run();
      return { id, created: true };
    } catch (e) {
      if (!String(e.message).includes('UNIQUE') || String(e.message).includes('google_sub')) throw e;
    }
  }
  throw new HttpError(500, '無法產生好友代碼');
}

export async function createSession(db, userId, req) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + SESSION_DAYS * 864e5;
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), userId, expires).run();
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

function readCookie(req) {
  const c = req.headers.get('cookie') || '';
  const m = c.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}

export async function getUserId(db, req) {
  const token = readCookie(req);
  if (!token) return null;
  const row = await db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).first();
  if (!row || row.expires_at < Date.now()) return null;
  return row.user_id;
}

export async function destroySession(db, req) {
  const token = readCookie(req);
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
