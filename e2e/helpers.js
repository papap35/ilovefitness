// E2E 共用工具：建立測試資料、登入、檢查跑版
import { test, expect } from '@playwright/test';

const today = () => {
  const d = new Date(Date.now() + 8 * 3600e3); // 測試瀏覽器固定在台北時區
  return d.toISOString().slice(0, 10);
};
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** 一個練了一陣子的訪客（有連勝、歷史、體重），名字故意取長一點測排版 */
export function guestState(over = {}) {
  const t = today(), history = {}, weights = [];
  for (let i = 1; i <= 9; i++) history[addDays(t, -i)] = { xp: 80, sessions: 1, reps: { squat: 30, pushup: 12, plank: 40 }, early: i % 3 === 0 ? 1 : 0 };
  for (let i = 0; i < 12; i++) weights.push({ date: addDays(t, -11 + i), kg: Math.round((92 - i * 0.35) * 10) / 10 });
  return {
    profile: { name: '超級無敵想變瘦的小胖胖', height: 172, weight: 92, goal: 75, difficulty: 2, reminder: '20:00' },
    xp: 1350, gems: 12345, freezes: 1, streak: 9, bestStreak: 9, lastDone: addDays(t, -1), lostStreak: 0,
    history, weights, badges: [],
    settings: { voice: true, countVoice: false, rate: 1.05, sens: 1, vibrate: false, notify: false },
    ...over,
  };
}

/** 在頁面載入前塞好 localStorage，並擋掉外部資源（Google 登入按鈕） */
export async function prepare(page, state) {
  await page.route(/accounts\.google\.com|gstatic\.com/, r => r.abort());
  await page.addInitScript(s => {
    if (s && !localStorage.getItem('ilf-state-v1')) localStorage.setItem('ilf-state-v1', JSON.stringify(s));
    localStorage.setItem('ilf-hide-push', '1');
    // 不真的出聲，只記下要講的話給測試檢查
    window.__said = [];
    // 不用瀏覽器真的語音引擎（各家內建聲音、行為都不同，Linux WebKit 更是怪），整個換成假的：
    // 沒有系統聲音、speak 只記下要講的話，Chromium 和 iPhone Safari（WebKit）結果一致
    class FakeUtterance { constructor(t = '') { Object.assign(this, { text: t, lang: '', voice: null, pitch: 1, rate: 1, volume: 1 }); } }
    const fake = {
      speaking: false, pending: false, paused: false, onvoiceschanged: null,
      speak: u => { if (u.text.trim()) window.__said.push({ text: u.text, lang: u.lang, pitch: u.pitch, rate: u.rate }); },
      cancel() {}, pause() {}, resume() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {},
    };
    for (const [k, v] of [['speechSynthesis', fake], ['SpeechSynthesisUtterance', FakeUtterance]]) {
      try { Object.defineProperty(window, k, { value: v, configurable: true, writable: true }); } catch { window[k] = v; }
    }
  }, state ?? null);
}

/** 用開發登入建立帳號（API context 和頁面共用 cookie） */
export async function devLogin(request, name) {
  const r = await request.post('/api/auth/dev', { data: { name } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
}
export async function apiCall(request, method, path, data) {
  const r = await request.fetch('/api' + path, { method, data, headers: { 'content-type': 'application/json' } });
  const j = await r.json();
  expect(r.ok(), `${method} ${path}: ${j.error}`).toBeTruthy();
  return j;
}
export { today };
export const spoken = page => page.evaluate(() => window.__said);

/**
 * 跑版檢查：
 *  1. 沒有水平捲軸
 *  2. 看得到的元素沒有超出畫面左右（在可捲動容器裡的除外）
 *  3. 按鈕 / 標籤文字沒有溢出
 *  4. 可以點的東西沒有互相重疊
 *  5. 彈出視窗沒有比螢幕高（不然上面會點不到）
 */
export async function expectNoLayoutBreak(page, label) {
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(250); // 等動畫
  const issues = await page.evaluate(() => {
    const out = [];
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const desc = el => {
      const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
      const act = el.dataset?.act ? `[data-act=${el.dataset.act}]` : '';
      const txt = (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 24);
      return `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls}${act}> "${txt}"`;
    };
    const ignored = el => el.closest('#toast, .confetti, .gbtn, #devlogin-form, iframe, [data-e2e-ignore]');
    const visible = el => {
      if (!el.getClientRects().length) return false;
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
      }
      return true;
    };
    const clipper = el => { // 最近一個會裁切水平方向的祖先
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        if (getComputedStyle(e).overflowX !== 'visible') return e;
      }
      return null;
    };
    const layer = el => { for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return e; return document.body; };

    if (document.documentElement.scrollWidth > vw + 1) out.push(`水平捲軸：頁面寬 ${document.documentElement.scrollWidth} > 畫面 ${vw}`);
    const appEl = document.getElementById('app');
    if (appEl && appEl.scrollWidth > appEl.clientWidth + 1) out.push(`水平捲軸：#app 寬 ${appEl.scrollWidth} > ${appEl.clientWidth}`);

    const all = [...document.querySelectorAll('body *')].filter(el => !ignored(el) && visible(el));
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if ((r.left < -2 || r.right > vw + 2) && !clipper(el)) out.push(`超出畫面：${desc(el)} x=${Math.round(r.left)}..${Math.round(r.right)}，畫面寬 ${vw}`);
      const s = getComputedStyle(el);
      const textual = el.matches('button, .btn, .tag, label, h1, h2, h3, b, span, a') && el.children.length === 0;
      if (textual && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && s.display !== 'inline') {
        out.push(`文字溢出：${desc(el)} 內容寬 ${el.scrollWidth} > 框寬 ${el.clientWidth}`);
      }
    }
    // 按鈕本身（可能有子元素）文字溢出；紅點這類絕對定位的裝飾本來就會凸出去，不算
    const hasDecoration = el => [...el.querySelectorAll('*')].some(c => getComputedStyle(c).position === 'absolute');
    for (const b of all.filter(e => e.matches('button, .btn') && !hasDecoration(e))) {
      if (b.scrollWidth > b.clientWidth + 2) out.push(`按鈕內容溢出：${desc(b)} ${b.scrollWidth} > ${b.clientWidth}`);
    }
    // 互相重疊
    const hits = all.filter(e => e.matches('button, a[href], input:not([type=hidden]), select, textarea, [data-act]') && !e.matches('.mback'));
    const rects = hits.map(e => ({ e, r: e.getBoundingClientRect(), l: layer(e) }));
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const A = rects[i], B = rects[j];
        if (A.l !== B.l || A.e.contains(B.e) || B.e.contains(A.e)) continue;
        const w = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left);
        const h = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
        if (w > 3 && h > 3) out.push(`重疊：${desc(A.e)} 和 ${desc(B.e)}（${Math.round(w)}×${Math.round(h)}）`);
      }
    }
    // 輸入框不能超出所在的卡片（iPhone Safari 的時間欄位常常會）
    for (const el of all.filter(e => e.matches('input:not([type=radio]):not([type=checkbox]):not([type=hidden]), select, textarea'))) {
      const box = el.parentElement.getBoundingClientRect(), ps = getComputedStyle(el.parentElement), r = el.getBoundingClientRect();
      const inner = { l: box.left + parseFloat(ps.paddingLeft) + parseFloat(ps.borderLeftWidth), r: box.right - parseFloat(ps.paddingRight) - parseFloat(ps.borderRightWidth) };
      if (r.left < inner.l - 2 || r.right > inner.r + 2) out.push(`輸入框超出外框：${desc(el)} x=${Math.round(r.left)}..${Math.round(r.right)}，外框 ${Math.round(inner.l)}..${Math.round(inner.r)}`);
      if (el.matches('input:not([type=range]), select') && r.height < 40) out.push(`輸入框太扁：${desc(el)} 高 ${Math.round(r.height)}`);
    }
    // 彈出視窗
    const sheet = document.querySelector('.msheet');
    if (sheet) {
      const r = sheet.getBoundingClientRect();
      if (r.top < -1) out.push(`彈出視窗太高：上緣 ${Math.round(r.top)}，畫面高 ${vh}`);
    }
    return [...new Set(out)];
  });
  // 頁面是在 #app 裡面捲的，截整頁前先暫時改回整頁捲動
  const full = await page.evaluate(() => { const f = !document.getElementById('app')?.classList.contains('full') && !document.querySelector('.mback'); if (f) document.documentElement.classList.add('capture'); return f; });
  const shot = await page.screenshot({ fullPage: full });
  await page.evaluate(() => document.documentElement.classList.remove('capture'));
  await test.info().attach(`${label}.png`, { body: shot, contentType: 'image/png' });
  expect(issues, `「${label}」跑版了：\n${issues.join('\n')}`).toEqual([]);
}
