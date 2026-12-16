// 前端 API 用戶端 + Google 登入
let cfgPromise = null;

/** 伺服器設定；純靜態部署（沒有 Worker）時回傳 {available:false} */
export function config() {
  cfgPromise ||= fetch('/api/config', { headers: { accept: 'application/json' } })
    .then(r => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : Promise.reject()))
    .then(c => ({ ...c, available: true }))
    .catch(() => { cfgPromise = null; return { available: false }; });
  return cfgPromise;
}

export async function api(path, { method = 'GET', body } = {}) {
  const init = { method, credentials: 'same-origin', headers: { accept: 'application/json' } };
  if (method !== 'GET') { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body || {}); }
  let r;
  try { r = await fetch('/api' + path, init); } catch { const e = new Error('網路連不上'); e.status = 0; throw e; }
  let j = {};
  try { j = await r.json(); } catch { /* 非 JSON */ }
  if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
  return j;
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return window.google?.accounts ? res() : setTimeout(res, 500);
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = res; s.onerror = () => rej(new Error('無法載入 Google 登入'));
    document.head.appendChild(s);
  });
}

/** 在 el 裡畫出 Google 登入按鈕，登入成功後呼叫 onDone(result) */
export async function renderGoogleButton(el, onDone, onError) {
  const c = await config();
  if (!c.available) { el.innerHTML = '<p class="small mute">目前是離線/靜態模式，線上功能需要部署到 Cloudflare。</p>'; return; }
  if (!c.googleClientId) { el.innerHTML = '<p class="small mute">伺服器還沒設定 GOOGLE_CLIENT_ID。</p>'; return; }
  try {
    await loadScript('https://accounts.google.com/gsi/client');
    google.accounts.id.initialize({
      client_id: c.googleClientId,
      callback: async resp => {
        try { onDone(await api('/auth/google', { method: 'POST', body: { credential: resp.credential } })); }
        catch (e) { onError?.(e); }
      },
    });
    el.innerHTML = '';
    google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'zh-TW', width: Math.min(el.clientWidth || 300, 360) });
  } catch (e) { el.innerHTML = `<p class="small mute">${e.message}</p>`; }
}
