// 共用小工具
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = msg => new HttpError(400, msg);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const int = (v, d = 0) => (Number.isFinite(+v) ? Math.trunc(+v) : d);

// 日期一律用 YYYY-MM-DD 字串（使用者當地日期）
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const addDays = (s, n) => {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

// 用戶端傳來的「今天」必須在伺服器 UTC 日期 ±1 天內（涵蓋所有時區）
export function checkToday(s, now = Date.now()) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) throw bad('today 格式錯誤');
  const utc = new Date(now).toISOString().slice(0, 10);
  if (Math.abs(diffDays(utc, s)) > 1) throw bad('today 和伺服器時間差太多');
  return s;
}

// 聯賽週次：以 APP 時區（預設台灣 UTC+8）的週一日期當 key
export function weekKey(now, offMin = 480) {
  const d = new Date(now + offMin * 60000);
  const dow = (d.getUTCDay() + 6) % 7; // 週一=0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
export const weekEndsAt = (week, offMin = 480) => Date.parse(week + 'T00:00:00Z') + 7 * 864e5 - offMin * 60000;

export function hashStr(s) { // FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
export async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export function randomCode(len, alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789') {
  const r = crypto.getRandomValues(new Uint8Array(len));
  return [...r].map(x => alphabet[x % alphabet.length]).join('');
}

// 把 migration 檔切成單一 SQL 語句（先去掉註解）
export const splitSql = sql => sql.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(Boolean);
