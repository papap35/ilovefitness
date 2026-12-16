// iPhone「健康」App 體重匯入（透過 iOS 捷徑）
// 網頁沒辦法直接讀 HealthKit，所以流程是：
//   小米體重計 → Zepp Life / 小米運動健康 → Apple 健康 → 捷徑「尋找健康樣本」→ POST /api/health/import
// 捷徑送來的資料格式很亂（"72.5 kg"、"72,5 公斤"、"160 lb"、0.23、"23%"、各種日期格式），這裡全部吃下來。
import { DATE_RE, addDays } from './util.js';

const LB = 0.45359237;

/** "72.5 kg" / "72,5" / "160 lb" / 72.5 → 公斤（四捨五入到 0.1）；看不懂回傳 null */
export function parseWeight(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return okKg(v);
  const s = String(v).trim().toLowerCase();
  const m = s.match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  let x = parseFloat(m[0].replace(',', '.'));
  if (/\b(lb|lbs|pound)|磅/.test(s)) x *= LB;
  else if (/(^|[^k])g\b|公克/.test(s) && !/kg|公斤/.test(s) && x > 1000) x /= 1000; // 克
  else if (/斤/.test(s) && !/公斤/.test(s)) x *= 0.6; // 台斤
  return okKg(x);
}
const okKg = x => (x > 20 && x < 400 ? Math.round(x * 10) / 10 : null);

/** 體脂率："23 %" / 23 / 0.23（健康 App 內部用比例）→ 23.0；看不懂回傳 null */
export function parseBodyFat(v) {
  if (v == null || v === '') return null;
  const s = String(v);
  const m = s.match(/\d+(?:[.,]\d+)?/);
  if (!m) return null;
  let x = parseFloat(m[0].replace(',', '.'));
  if (!s.includes('%') && x > 0 && x < 1) x *= 100;
  return x >= 2 && x <= 75 ? Math.round(x * 10) / 10 : null;
}

/**
 * 日期 → 使用者當地的 YYYY-MM-DD。
 * 帶時區的 ISO 時間會換算成使用者時區；只有日期的就直接用；沒給就用「今天」。
 */
export function parseDate(v, tzOffsetMin, now = Date.now()) {
  const local = t => new Date(t + tzOffsetMin * 60000).toISOString().slice(0, 10);
  if (v == null || v === '') return local(now);
  if (typeof v === 'number') return local(v < 1e12 ? v * 1000 : v); // unix 秒或毫秒
  const s = String(v).trim();
  if (DATE_RE.test(s)) return s;
  // 2026-12-16T07:30:00+08:00 / 2026-12-15T23:30:00Z
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && /(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const t = Date.parse(s);
    if (Number.isFinite(t)) return local(t);
  }
  // 2026/12/16、2026年12月16日 上午7:30、2026-12-16 07:30
  const m = s.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const t = Date.parse(s.replace(/\s+at\s+/i, ' ')); // "Dec 16, 2026 at 7:30 AM"
  if (Number.isFinite(t)) { // 沒有時區的字串 = 使用者當地時間，直接取年月日
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return null;
}

const list = v => (Array.isArray(v) ? v : v == null ? [] : typeof v === 'string' && v.includes('\n') ? v.split('\n') : [v]);

/**
 * 把捷徑送來的 body 整理成 [{date, kg, bodyFat}]，同一天只留第一筆（捷徑預設最新的排最前面）。
 * 支援：
 *   { weight: "72.5 kg", bodyFat: "23%", date: "2026-12-16" }
 *   { weight: ["72.5 kg", "72.8 kg"], date: ["2026-12-16", "2026-12-15"] }  ← 一次回填很多天
 *   { samples: [{ weight, bodyFat, date }, ...] }
 */
export function normalizeImport(body, tzOffsetMin, now = Date.now()) {
  const today = parseDate(null, tzOffsetMin, now);
  const oldest = addDays(today, -400);
  const rows = [];
  const errors = [];
  const push = (w, f, d) => {
    const kg = parseWeight(w), bodyFat = parseBodyFat(f), date = parseDate(d, tzOffsetMin, now);
    if (w != null && w !== '' && kg == null) return errors.push(`看不懂體重「${String(w).slice(0, 20)}」`);
    if (kg == null && bodyFat == null) return;
    if (!date) return errors.push(`看不懂日期「${String(d).slice(0, 30)}」`);
    if (date > addDays(today, 1) || date < oldest) return errors.push(`日期 ${date} 超出範圍`);
    rows.push({ date, kg, bodyFat });
  };
  if (Array.isArray(body?.samples)) {
    for (const s of body.samples.slice(0, 500)) push(s?.weight ?? s?.kg ?? s?.value, s?.bodyFat ?? s?.fat, s?.date ?? s?.startDate);
  } else if (body && typeof body === 'object') {
    const ws = list(body.weight ?? body.kg ?? body.value), fs = list(body.bodyFat ?? body.fat), ds = list(body.date ?? body.startDate);
    const n = Math.min(500, Math.max(ws.length, fs.length));
    for (let i = 0; i < n; i++) push(ws[i], fs.length === n ? fs[i] : n === 1 ? fs[0] : null, ds.length === n ? ds[i] : n === 1 ? ds[0] : ds[i]);
  }
  // 同一天合併：體重和體脂分開取第一個有值的
  const byDate = new Map();
  for (const r of rows) {
    const cur = byDate.get(r.date) || { date: r.date, kg: null, bodyFat: null };
    if (r.kg != null && cur.kg == null) cur.kg = r.kg;
    if (r.bodyFat != null && cur.bodyFat == null) cur.bodyFat = r.bodyFat;
    byDate.set(r.date, cur);
  }
  return { rows: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), errors, today };
}
