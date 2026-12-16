// 肌肌健身 Service Worker：離線快取 + 背景提醒
const VERSION = 'ilf-v2';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'api.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== VERSION && k !== 'ilf-state').map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});
// 網路優先（拿到新版），離線時用快取
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});

const GUILT = [
  '你的連勝快要斷了……你真的忍心嗎？',
  '我還在等你。一直都在等。',
  '今天還沒動喔，10 分鐘就好，拜託 🥺',
  '我不哭。我只是……眼睛流汗。',
  '體重計明天會說實話喔 👀',
];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function maybeRemind() {
  const c = await caches.open('ilf-state');
  const r = await c.match('state.json');
  if (!r) return;
  const st = await r.json();
  const t = today();
  if (st.lastDone === t || st.notifiedOn === t) return;
  const [hh, mm] = (st.reminder || '20:00').split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < hh * 60 + mm) return;
  st.notifiedOn = t;
  await c.put('state.json', new Response(JSON.stringify(st), { headers: { 'content-type': 'application/json' } }));
  const body = (st.streak ? `${st.streak} 天連勝今晚就要斷了！` : '') + GUILT[Math.floor(Math.random() * GUILT.length)];
  await self.registration.showNotification(`${st.name || ''}，肌肌在等你 🥺`, {
    body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'ilf-daily', renotify: true,
  });
  if (self.navigator.setAppBadge) self.navigator.setAppBadge(1).catch(() => {});
}
self.addEventListener('periodicsync', e => { if (e.tag === 'ilf-reminder') e.waitUntil(maybeRemind()); });

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
