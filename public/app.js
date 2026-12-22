// 麻吉健身 — 會情勒、會數次數、會講話的健身 PWA
// 純前端、無建置步驟。訪客資料存在 localStorage；登入後以 Cloudflare 上的伺服器為準。
import { api, config, renderGoogleButton } from './api.js';
import { evaluate, progress, badgeInfo, BADGES, TIER_NAMES } from './badges.js';
import { SPECIES, RARITY, STAGES, BRANCHES, FOODS, SHARD, SHARDS_PER_EGG, MAX_PETS, PET_LINES, newPet, feed, onWorkout, dropsFor, addItems, hatchSpecies, petStatus, petLook } from './pets.js';
import { EX, LEVELS, LEVEL_ORDER, levelInfo, planFor, estSeconds, countdownFor } from './plan.js';
import { CARDIO, CARDIO_IDS, QUICK, MIN_MINUTES, DAY_MINUTES, checkEntry, STREAK_GEMS, dropKind } from './cardio.js';
import { GOAL_DAYS, GOAL_MIN, creditMinutes, weekProgress, weekLine } from './week.js';
import { LANGS, PERSONAS, coachLine, exName, unitOf, langOf, pickVoice, voicesFor, voiceQuality } from './coach.js';

/* ================= 工具 ================= */
const $ = (s, r = document) => r.querySelector(s);
const z = n => String(n).padStart(2, '0');
const dstr = (d = new Date()) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return dstr(d); };
const diffDays = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const pick = a => a[Math.floor(Math.random() * a.length)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

/* ================= 保險：舊的 index.html ＋ 新的 app.js ================= */
// 手機有時會拿到快取的舊 HTML（沒有 #shell、#navbar），新程式找不到就整個當掉、按鈕全部按不了。
// 缺什麼就自己補上，舊 HTML 也能正常運作。
(function ensureShell() {
  let shell = document.getElementById('shell');
  if (!shell) {
    shell = document.createElement('div'); shell.id = 'shell';
    document.body.prepend(shell);
  }
  for (const id of ['app', 'navbar', 'modal', 'toast']) {
    const el = document.getElementById(id) || Object.assign(document.createElement('div'), { id });
    if (el.parentElement !== shell) shell.appendChild(el);
  }
})();

// 真的出錯時不要默默按不動：顯示錯誤和重新載入按鈕（截圖給開發者看）
function showCrash(msg) {
  if (document.getElementById('crash')) return;
  const d = document.createElement('div');
  d.id = 'crash';
  d.innerHTML = `<b>😵 麻吉當機了</b><div class="small">${String(msg).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).slice(0, 200)}</div>`;
  const b = document.createElement('button');
  b.className = 'btn small'; b.textContent = '重新載入';
  b.onclick = async () => {
    try { for (const r of await navigator.serviceWorker?.getRegistrations?.() || []) await r.update(); } catch { /* 不支援 */ }
    location.reload();
  };
  d.appendChild(b);
  document.body.appendChild(d);
}
addEventListener('error', e => { if (!e.filename || !e.filename.startsWith(location.origin)) return; /* 別人的程式（Google 登入）不算 */ showCrash(e.message || e.error); });
addEventListener('unhandledrejection', e => { if (e.reason?.status !== undefined) return; /* API 錯誤自己會處理 */ console.error(e.reason); });

/* ================= 狀態 ================= */
const KEY = 'ilf-state-v1';
const DEFAULTS = {
  profile: null,          // {name, height, weight, goal, difficulty, reminder}
  xp: 0, gems: 50, freezes: 0,
  streak: 0, bestStreak: 0, lastDone: null, lostStreak: 0,
  history: {},            // 'YYYY-MM-DD': {xp, reps:{id:n}, sessions, frozen, long（滿 30 分鐘的次數）, minutes}
  weights: [],            // [{date, kg}]
  notifiedOn: null,
  account: null,           // 登入後伺服器回傳的使用者
  outbox: [],              // 離線時還沒送出的訓練（有氧是 {path:'/cardio', body}）
  cardio: [],              // 最近的有氧紀錄 [{cid, date, type, minutes, xp}]
  unread: 0, pendingFriends: 0,
  badges: [],              // 訪客模式解鎖的徽章 key
  records: {},             // 每個動作一組的最佳紀錄 {squat: {best, last}}
  settings: { voice: true, countVoice: true, rate: 1.05, sens: 1, vibrate: true, notify: false, voiceLocale: 'zh-TW', voiceURI: '', persona: 'cute' },
};
let S = load();
let event = null;         // 開 App 時發生的事：{type:'broken'|'frozen', ...}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s) return { ...structuredClone(DEFAULTS), ...s, settings: { ...DEFAULTS.settings, ...(s.settings || {}) } };
  } catch { /* 壞掉就重來 */ }
  return structuredClone(DEFAULTS);
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(S));
  syncForSW();
  updateBadge();
}
const doneToday = () => S.lastDone === dstr();
const levelOf = xp => Math.floor(Math.sqrt(xp / 40)) + 1;
const xpForLevel = l => 40 * (l - 1) ** 2;

// 開 App 時結算連勝：漏掉的天數先用凍結抵，抵不了就斷
function reconcile() {
  if (!S.lastDone || S.streak === 0) return;
  const today = dstr();
  const gap = diffDays(S.lastDone, today);
  if (gap <= 1) return;
  const missed = gap - 1;
  if (S.freezes >= missed) {
    S.freezes -= missed;
    for (let i = 1; i <= missed; i++) {
      const d = addDays(S.lastDone, i);
      S.history[d] = { ...(S.history[d] || {}), frozen: true };
    }
    S.lastDone = addDays(today, -1);
    event = { type: 'frozen', n: missed };
  } else {
    S.lostStreak = S.streak;
    event = { type: 'broken', lost: S.streak, days: missed };
    S.streak = 0;
  }
  save();
}

/* ================= 課表 ================= */
// 動作資料、5 個難度、課表產生都在 plan.js
const todayPlan = (date = dstr(), mini = false) => planFor(date, S.profile?.difficulty || 1, levelOf(S.xp), mini);

/* ================= 情勒文案 ================= */
const LINES = {
  newbie: ['嗨 {name}！我是麻吉 🧡 從今天開始我會每天盯著你。', '第一天最難。做完今天的，我就不吵你（才怪）。', '我們來打賭：你連三天都做不到。證明我錯吧。'],
  done: ['今天做完了！我就知道你不會丟下我 🥹', '{streak} 天連勝！你的脂肪正在發抖。', '你今天閃閃發亮 ✨ 明天也要來喔，我會等你。', '做得好！明天同一時間，不見不散。'],
  morning: ['早安 {name}！今天的運動還沒做喔，10 分鐘就好。', '早上動一動，整天都是你的 💪', '今天還沒動。沒關係，我很有耐心……暫時。'],
  noon: ['{name}，我已經等你一個早上了……', '午休滑手機滑得很開心嘛？順便動一下？', '我不是在催你，我只是每五分鐘看一次門口。'],
  evening: ['你的 {streak} 天連勝今晚就要斷了……你真的忍心嗎？', '我看到你在滑 IG 了。真的。', '現在不動，明天的體重計會說實話喔。', '今天的你，還打算讓昨天的你失望嗎？'],
  evening0: ['今天又要放過自己了嗎？那肚子也會放過你嗎？', '晚餐吃得很開心喔？那要不要 10 分鐘把它消掉？', '我還在等。一直都在等。'],
  night: ['已經這麼晚了……你是不是忘記我了 😢', '我不哭。我只是……眼睛流汗。', '只剩 {hoursLeft} 小時，連勝就要歸零了。', '做個 3 分鐘急救版也好，拜託。'],
  broken: ['你消失了 {days} 天。{lost} 天的連勝……沒了。我沒有怪你，我只是一個人在這裡數日子。', '我還以為你只是忙……{lost} 天的努力就這樣 🥲 今天重新開始好嗎？', '{lost} 天連勝歸零了。但我還在。你還在嗎？'],
  frozen: ['你偷懶了 {n} 天，我幫你用了連勝凍結……這次就原諒你。下次不要讓我擔心了。'],
  quit: ['你確定？麻吉已經幫你暖好身了……', '放棄的話，今天的你會贏過明天的你嗎？', '就差一點點了，你真的要走嗎？', '好啊，走啊。我不會難過的。（轉過身去）'],
  idle: ['還在嗎？麻吉在看你喔', '不要偷懶，動起來！', '我知道你可以的，再一下！', '停太久了，肌肉要冷掉囉'],
};
function fill(t, extra = {}) {
  const now = new Date();
  const v = { name: S.profile?.name || '你', streak: S.streak, hoursLeft: 24 - now.getHours(), ...extra };
  return t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
}
let moodCache = null;
/** 開 App 時講的話：中文直接念對話框；其他語言念對應的翻譯 */
function sayMood(key, zhText, vars = {}) {
  if (vLang() === 'zh') return Voice.say(zhText);
  coach('mood_' + key, { streak: S.streak, ...vars });
}
function currentMood() {
  if (moodCache && moodCache.at === dstr() + new Date().getHours() + (doneToday() ? 'd' : '')) return moodCache;
  const h = new Date().getHours();
  let m;
  const mk = (key, mood, cls, vars) => ({ key, mood, cls, vars, text: fill(pick(LINES[key]), vars) });
  if (doneToday()) m = mk('done', 'happy', '');
  else if (event?.type === 'broken') m = mk('broken', 'cry', 'sad', event);
  else if (event?.type === 'frozen') m = mk('frozen', 'worried', 'warn', event);
  else if (!S.lastDone) m = mk('newbie', 'normal', '');
  else if (h < 12) m = mk('morning', 'normal', '');
  else if (h < 18) m = mk('noon', 'worried', 'warn');
  else if (h < 21) m = mk(S.streak ? 'evening' : 'evening0', S.streak ? 'sad' : 'angry', 'warn');
  else m = mk('night', 'cry', 'sad');
  m.at = dstr() + h + (doneToday() ? 'd' : '');
  return (moodCache = m);
}

/* ================= 吉祥物 SVG ================= */
const BAND = { red: '#ff4b4b', blue: '#1cb0f6', pink: '#ff86c8', gold: '#ffc800' };
const ACC = {
  glasses: `<g><rect x="54" y="80" width="40" height="24" rx="9" fill="#222"/><rect x="106" y="80" width="40" height="24" rx="9" fill="#222"/><path d="M94 88 h12" stroke="#222" stroke-width="5"/><path d="M62 86 l10 0" stroke="#fff" stroke-width="3" opacity=".5"/></g>`,
  cap: `<path d="M44 74 Q100 4 156 74 Q100 58 44 74z" fill="#1cb0f6"/><path d="M146 70 q34 -4 46 10 q-24 6 -50 0z" fill="#1899d6"/><circle cx="100" cy="26" r="5" fill="#1899d6"/>`,
  crown: `<path d="M66 44 L72 12 L88 30 L100 4 L112 30 L128 12 L134 44 Z" fill="#ffc800" stroke="#e0a800" stroke-width="3" stroke-linejoin="round"/><circle cx="100" cy="32" r="5" fill="#ff4b4b"/><circle cx="80" cy="36" r="3.5" fill="#1cb0f6"/><circle cx="120" cy="36" r="3.5" fill="#58cc02"/>`,
};
// 出戰中的麻吉外觀：登入後用伺服器存的，訪客用手機上的
function activeLook() {
  if (S.account) return S.account.cosmetics?.pet || null;
  const P = localPets();
  return petLook(P.list.find(p => p.id === P.active), dstr(), S.lastDone);
}
const EGG_SPOTS = '<circle cx="80" cy="80" r="10"/><circle cx="122" cy="104" r="13"/><circle cx="88" cy="136" r="8"/><circle cx="128" cy="62" r="6"/>';
function eggSVG(sp, crack = 0) {
  return `<svg viewBox="0 0 200 190" aria-label="麻吉蛋"><ellipse cx="100" cy="182" rx="46" ry="6" fill="#000" opacity=".08"/>
    <path d="M100 22 C140 22 158 90 158 120 C158 156 132 178 100 178 C68 178 42 156 42 120 C42 90 60 22 100 22z" fill="#fffaf0" stroke="${sp.arm}" stroke-width="4"/>
    <g fill="${sp.body}" opacity=".85">${EGG_SPOTS}</g>
    ${crack ? `<path d="M64 108 l12 -10 10 12 12 -12 10 12 12 -10 12 10" fill="none" stroke="#3c3c3c" stroke-width="4" stroke-linejoin="round"/>` : ''}
  </svg>`;
}
const BODY = 'M100 44 C156 44 180 80 180 118 C180 158 146 180 100 180 C54 180 20 158 20 118 C20 80 44 44 100 44z';
const CLOTHES = {
  tank: () => `<path d="M20 152 Q100 140 180 152 V190 H20z" fill="#1cb0f6"/><path d="M66 150 l-6 -14 M134 150 l6 -14" stroke="#1cb0f6" stroke-width="8" stroke-linecap="round"/>`,
  hoodie: () => `<path d="M20 148 Q100 134 180 148 V190 H20z" fill="#8e7cc3"/><path d="M84 149 q16 10 32 0" fill="none" stroke="#fff" stroke-width="4"/><rect x="80" y="160" width="40" height="12" rx="6" fill="#7a68b0"/>`,
  jersey: () => `<path d="M20 150 Q100 138 180 150 V190 H20z" fill="#ff4b4b"/><text x="100" y="174" text-anchor="middle" font-size="22" font-weight="900" fill="#fff" font-family="sans-serif">1</text>`,
};
const FEAT = {
  matcha: '<path d="M100 32 q-4 -22 18 -26 q-2 22 -18 26z" fill="#4caf50"/>',
  boba: '<rect x="118" y="6" width="8" height="34" rx="3" fill="#ff86c8" transform="rotate(18 122 23)"/>',
  mango: '<circle cx="104" cy="22" r="9" fill="#e53935"/><path d="M104 14 q6 -10 14 -8" stroke="#558b2f" stroke-width="3" fill="none"/>',
  mochi: '<path d="M100 44 c-14 -2 -18 -18 -10 -26 c4 -4 16 -4 20 0 c8 8 4 24 -10 26z" fill="#ff4b6e"/><g fill="#ffe08a"><circle cx="96" cy="26" r="1.6"/><circle cx="104" cy="30" r="1.6"/><circle cx="98" cy="36" r="1.6"/></g><path d="M92 19 q8 -10 16 0 q-8 4 -16 0z" fill="#4caf50"/>',
};
// 成年後的樣子：用道具表現，不畫身體部位
const BRANCH_ART = {
  // 飛毛腿：白色跑鞋＋速度線（畫在腳的位置）
  leg: () => `<g><path d="M50 172 q0 -12 16 -12 h12 q10 0 12 12 z" fill="#fff" stroke="#3c3c3c" stroke-width="3"/><path d="M56 168 h26" stroke="#1cb0f6" stroke-width="4"/>
    <path d="M110 172 q2 -12 12 -12 h12 q16 0 16 12 z" fill="#fff" stroke="#3c3c3c" stroke-width="3"/><path d="M118 168 h26" stroke="#1cb0f6" stroke-width="4"/>
    <path d="M14 150 h14 M8 160 h16 M176 150 h-14 M186 160 h-16" stroke="#9ad7f5" stroke-width="4" stroke-linecap="round"/></g>`,
  // 大力士：英雄披風（畫在身體後面）
  chest: () => `<path d="M46 92 Q100 84 154 92 L176 178 Q100 192 24 178z" fill="#ff4b4b"/>`,
  // 鐵肚皮：冠軍腰帶
  core: () => `<g><path d="M20 140 Q100 156 180 140 V158 Q100 174 20 158z" fill="#3c3c3c"/><rect x="82" y="138" width="36" height="28" rx="8" fill="#ffc800" stroke="#e0a800" stroke-width="3"/><path d="M100 144 l3 7 h7 l-6 4 2 7 -6 -4 -6 4 2 -7 -6 -4 h7z" fill="#fff"/></g>`,
};
const feet = (a, br) => br === 'leg' ? '' : `<ellipse cx="70" cy="176" rx="17" ry="7" fill="${a}"/><ellipse cx="130" cy="176" rx="17" ry="7" fill="${a}"/>`;
const ears = (sp) => `<circle cx="50" cy="58" r="18" fill="${sp.body}"/><circle cx="150" cy="58" r="18" fill="${sp.body}"/><circle cx="50" cy="58" r="9" fill="${sp.belly}"/><circle cx="150" cy="58" r="9" fill="${sp.belly}"/>`;

function mascot(mood = 'normal', cos = S.account?.cosmetics, look = cos === S.account?.cosmetics || cos === undefined ? activeLook() : cos?.pet) {
  const sp = SPECIES[look?.species] || SPECIES.jiji;
  if (look?.stage === 0) return eggSVG(sp, mood === 'happy');
  const eyes = {
    happy: `<path d="M62 92 q12 -14 24 0" /><path d="M114 92 q12 -14 24 0" />`,
    normal: `<circle cx="74" cy="92" r="13" fill="#fff" stroke="none"/><circle cx="126" cy="92" r="13" fill="#fff" stroke="none"/>
             <circle cx="77" cy="94" r="7" fill="#3c3c3c" stroke="none"/><circle cx="129" cy="94" r="7" fill="#3c3c3c" stroke="none"/>
             <circle cx="79" cy="91" r="2.5" fill="#fff" stroke="none"/><circle cx="131" cy="91" r="2.5" fill="#fff" stroke="none"/>`,
    worried: `<circle cx="74" cy="94" r="13" fill="#fff" stroke="none"/><circle cx="126" cy="94" r="13" fill="#fff" stroke="none"/>
             <circle cx="74" cy="98" r="7" fill="#3c3c3c" stroke="none"/><circle cx="126" cy="98" r="7" fill="#3c3c3c" stroke="none"/>
             <path d="M60 76 l24 -6" /><path d="M140 76 l-24 -6" />`,
    sad: `<circle cx="74" cy="96" r="12" fill="#fff" stroke="none"/><circle cx="126" cy="96" r="12" fill="#fff" stroke="none"/>
          <circle cx="74" cy="101" r="6.5" fill="#3c3c3c" stroke="none"/><circle cx="126" cy="101" r="6.5" fill="#3c3c3c" stroke="none"/>
          <path d="M60 82 l24 -10" /><path d="M140 82 l-24 -10" />`,
    cry: `<path d="M62 96 q12 8 24 0" /><path d="M114 96 q12 8 24 0" /><path d="M60 80 l24 -8" /><path d="M140 80 l-24 -8" />
          <path class="tear" d="M70 104 q-5 10 0 13 q5 -3 0 -13z" fill="#4fc3f7" stroke="none"/>
          <path class="tear b" d="M130 104 q-5 10 0 13 q5 -3 0 -13z" fill="#4fc3f7" stroke="none"/>`,
    angry: `<circle cx="74" cy="96" r="12" fill="#fff" stroke="none"/><circle cx="126" cy="96" r="12" fill="#fff" stroke="none"/>
            <circle cx="76" cy="98" r="6.5" fill="#3c3c3c" stroke="none"/><circle cx="124" cy="98" r="6.5" fill="#3c3c3c" stroke="none"/>
            <path d="M58 76 l28 10" stroke-width="7"/><path d="M142 76 l-28 10" stroke-width="7"/>`,
  }[mood];
  const mouth = {
    happy: `<path d="M84 120 q16 20 32 0 z" fill="#c0392b" />`,
    normal: `<path d="M88 122 q12 10 24 0" />`,
    worried: `<path d="M88 126 q6 -5 12 0 q6 5 12 0" />`,
    sad: `<path d="M88 130 q12 -12 24 0" />`,
    cry: `<path d="M86 132 q14 -18 28 0 z" fill="#c0392b" />`,
    angry: `<path d="M86 128 h28" />`,
  }[mood];
  const arms = mood === 'happy'
    ? `<path d="M28 112 q-18 -18 -12 -42" stroke="#e08600" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M172 112 q18 -18 12 -42" stroke="#e08600" stroke-width="12" stroke-linecap="round" fill="none"/>
       <rect x="3" y="60" width="24" height="9" rx="4" fill="#555"/><rect x="173" y="60" width="24" height="9" rx="4" fill="#555"/>`
    : `<ellipse cx="22" cy="130" rx="10" ry="15" fill="#e08600" transform="rotate(20 22 130)"/><ellipse cx="178" cy="130" rx="10" ry="15" fill="#e08600" transform="rotate(-20 178 130)"/>`;
  const face = mood === 'angry' ? '#ff7a5c' : sp.body;
  return `<svg viewBox="0 0 200 190" aria-label="麻吉">
    <ellipse cx="100" cy="182" rx="56" ry="6" fill="#000" opacity=".08"/>
    ${look?.branch === 'chest' ? BRANCH_ART.chest() : ''}
    ${arms.replaceAll('#e08600', sp.arm)}
    ${ears(sp)}
    <path d="${BODY}" fill="${face}"/>
    <g transform="translate(0 12)">${FEAT[look?.species] || ''}</g>
    <ellipse cx="100" cy="146" rx="40" ry="26" fill="${sp.belly}"/>
    ${cos?.body && CLOTHES[cos.body] ? `<clipPath id="jjbody"><path d="${BODY}"/></clipPath><g clip-path="url(#jjbody)">${CLOTHES[cos.body]()}</g>` : ''}
    ${look?.branch === 'core' ? `<g clip-path="url(#jjbody2)"><clipPath id="jjbody2"><path d="${BODY}"/></clipPath>${BRANCH_ART.core()}</g>` : ''}
    ${feet(sp.arm, look?.branch)}${look?.branch === 'leg' ? BRANCH_ART.leg() : ''}
    <path d="M36 72 Q100 46 164 72 L166 86 Q100 60 34 86z" fill="${BAND[cos?.band] || BAND.red}"/>
    <path d="M160 74 l22 -8 -4 14z M160 80 l20 6 -10 8z" fill="${BAND[cos?.band] || BAND.red}"/>
    <circle cx="56" cy="114" r="9" fill="#ff6b6b" opacity=".35"/><circle cx="144" cy="114" r="9" fill="#ff6b6b" opacity=".35"/>
    <g fill="none" stroke="#3c3c3c" stroke-width="5" stroke-linecap="round">${eyes}${mouth}</g>
    ${ACC[cos?.acc] || ''}
  </svg>`;
}
const moodAnim = { happy: 'bounce', normal: 'bounce', worried: 'shake', sad: 'droop', cry: 'droop', angry: 'shake' };

/* ================= 語音 / 音效 / 震動 ================= */
const Voice = {
  v: null,
  voices: [],
  init() {
    if (!('speechSynthesis' in window)) return;
    const load = () => {
      this.voices = speechSynthesis.getVoices();
      this.choose();
      if (view === 'me' && !['SELECT', 'INPUT'].includes(document.activeElement?.tagName)) render();
    };
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  },
  choose() { this.v = pickVoice(this.voices, S.settings.voiceLocale, S.settings.voiceURI); },
  /** excite：0 平常、1 興奮（最後幾下、破紀錄），-1 低落（放棄） */
  say(text, flush = false, excite = 0) {
    if (!text || !S.settings.voice || !('speechSynthesis' in window)) return;
    if (flush) speechSynthesis.cancel();
    const p = PERSONAS[S.settings.persona] || PERSONAS.cute;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = this.v?.lang || S.settings.voiceLocale || 'zh-TW';
    if (this.v) u.voice = this.v;
    u.rate = clamp(S.settings.rate * p.rate * (1 + excite * 0.08), 0.5, 2);
    u.pitch = clamp(p.pitch + excite * 0.15, 0.5, 2);
    speechSynthesis.speak(u);
  },
  unlock() { // iOS 需要在使用者手勢裡先講一次
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
  },
};
const vLang = () => langOf(S.settings.voiceLocale);
/** 用目前的語言和教練個性講一句；回傳講的內容 */
function coach(event, vars = {}, flush = false, excite = 0) {
  const text = coachLine(vLang(), S.settings.persona || 'cute', event, { name: S.profile?.name || '', ...vars });
  Voice.say(text, flush, excite);
  return text;
}
const exVars = (id, target) => ({ ex: exName(vLang(), id), target, unit: unitOf(vLang(), EX[id].mode === 'timer' ? 'sec' : 'rep') });

let actx = null;
function beep(freq = 880, ms = 90, vol = 0.25, type = 'sine') {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + ms / 1000 + 0.02);
  } catch { /* 無音效也沒關係 */ }
}
const buzz = p => { if (S.settings.vibrate && navigator.vibrate) navigator.vibrate(p); };
const fanfare = () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 160, 0.25, 'triangle'), i * 120));

/* ================= 感測器：偵測做完一下 ================= */
async function askMotionPermission() {
  if (typeof DeviceMotionEvent === 'undefined') return false;
  if (typeof DeviceMotionEvent.requestPermission === 'function') {
    try { return (await DeviceMotionEvent.requestPermission()) !== 'denied'; } catch { return false; }
  }
  return true;
}

class RepDetector {
  constructor(ex, onRep, onLevel, onShake) {
    Object.assign(this, { ex, onRep, onLevel, onShake });
    this.g = null; this.sm = 0; this.state = 0; this.last = 0; this.t1 = 0; this.gotData = false;
    this.h = e => this.handle(e);
  }
  start() { window.addEventListener('devicemotion', this.h); }
  stop() { window.removeEventListener('devicemotion', this.h); }
  handle(e) {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    this.gotData = true;
    const now = performance.now();
    const sens = S.settings.sens;
    const v = [a.x, a.y, a.z];
    // 低通濾波估計重力方向（以時間常數計算，不受感測器頻率影響）
    const dt = this.tPrev ? clamp((now - this.tPrev) / 1000, 0.005, 0.2) : 0.016;
    this.tPrev = now;
    const tau = this.ex.mode === 'tilt' ? 0.25 : 1.2;
    const k = Math.exp(-dt / tau);
    this.g = this.g ? this.g.map((g, i) => g * k + v[i] * (1 - k)) : v.slice();
    const ks = Math.exp(-dt / 0.06); // 去掉高頻抖動
    const gm = Math.hypot(...this.g) || 9.81;
    const lin = v.map((x, i) => x - this.g[i]);

    if (this.ex.mode === 'motion') {
      // 沿重力方向的線性加速度（上下動作）
      const vert = (lin[0] * this.g[0] + lin[1] * this.g[1] + lin[2] * this.g[2]) / gm;
      this.sm = this.sm * ks + vert * (1 - ks);
      const thr = this.ex.thr / sens;
      this.onLevel?.(clamp(Math.abs(this.sm) / (thr * 2), 0, 1));
      if (this.state === 0 && this.sm > thr) { this.state = 1; this.t1 = now; }
      else if (this.state === 1 && this.sm < -thr * 0.6) {
        this.state = 0;
        if (now - this.last > this.ex.gap) { this.last = now; this.onRep(); }
      } else if (this.state === 1 && now - this.t1 > 2500) this.state = 0;
    } else if (this.ex.mode === 'tilt') {
      // 手機在胸口：躺平時重力在 z 軸；坐起來時傾角變大
      const ang = Math.acos(clamp(Math.abs(this.g[2]) / gm, 0, 1)) * 180 / Math.PI;
      const hi = 32 / sens, lo = 14;
      this.onLevel?.(clamp(ang / (hi * 1.3), 0, 1));
      if (this.state === 0 && ang > hi) this.state = 1;
      else if (this.state === 1 && ang < lo) {
        this.state = 0;
        if (now - this.last > this.ex.gap) { this.last = now; this.onRep(); }
      }
    } else if (this.ex.mode === 'timer') {
      const j = Math.hypot(...lin);
      this.onLevel?.(clamp(j / 6, 0, 1));
      if (j > 5 / sens && now - this.last > 4000) { this.last = now; this.onShake?.(); }
    }
  }
}

/* ================= 螢幕常亮 ================= */
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* 不支援 */ }
}

/* ================= 直立畫面 ================= */
// Android 安裝後靠 manifest 的 orientation 鎖住；iPhone 不能鎖，就在手機橫過來時把整個畫面轉回直的
function keepPortrait() {
  const H = document.documentElement;
  const a = ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600;
  const land = innerWidth > innerHeight;
  const rot = phone && land ? (a === 270 ? 90 : -90) : 0; // 逆時針轉 90° 的手機（angle 90）內容要轉 -90°
  H.classList.toggle('rot', !!rot);
  H.classList.toggle('rl', rot === -90);
  H.classList.toggle('rr', rot === 90);
  H.style.setProperty('--rot', rot + 'deg');
  H.style.setProperty('--sw', innerHeight + 'px');
  H.style.setProperty('--sh', innerWidth + 'px');
}
function lockPortrait() { try { screen.orientation?.lock?.('portrait').catch(() => {}); } catch { /* 不支援 */ } }
addEventListener('resize', keepPortrait);
screen.orientation?.addEventListener?.('change', keepPortrait);
addEventListener('orientationchange', () => setTimeout(keepPortrait, 50));
keepPortrait();

/* ================= UI 基礎 ================= */
let view = S.profile ? 'home' : 'onboard';
const app = $('#app');
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}
function modal(html) { $('#modal').innerHTML = html ? `<div class="mback" data-act="mclose-bg"><div class="msheet">${html}</div></div>` : ''; }
function confetti(n = 40) {
  const set = ['🎉', '✨', '💪', '🔥', '⭐', '🧡'];
  for (let i = 0; i < n; i++) {
    const el = document.createElement('div');
    el.className = 'confetti'; el.textContent = pick(set);
    el.style.left = Math.random() * 100 + 'vw';
    el.style.animationDuration = 1.8 + Math.random() * 1.8 + 's';
    el.style.animationDelay = Math.random() * 0.6 + 's';
    $('#shell').appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }
}

let shownView = null;
function render() {
  app.classList.toggle('full', view === 'workout');
  // 底部選單放在捲動區外面：iOS 上捲動容器裡的 fixed 元素，點擊位置會對不準、要點兩下
  $('#navbar').innerHTML = TABS.some(t => t[0] === view) ? tabs() : '';
  if (view !== shownView) { shownView = view; app.scrollTop = 0; } // 換頁從最上面開始
  if (view === 'workout') return renderWorkout();
  const v = { onboard: vOnboard, home: vHome, pet: vPet, league: vLeague, friends: vFriends, shop: vShop, me: vMe, finish: vFinish }[view] || vHome;
  app.innerHTML = v();
  afterRender[view]?.();
}
const TABS = [['home', '🏠', '今天'], ['pet', '🐣', '麻吉'], ['league', '🏆', '聯賽'], ['friends', '👥', '好友'], ['shop', '💎', '商店'], ['me', '👤', '我的']];
function tabs() {
  const badge = { friends: S.pendingFriends };
  return `<nav class="tabs">${TABS.map(([k, i, n]) => `<button data-act="tab" data-v="${k}" class="${view === k ? 'on' : ''}"><i>${i}${badge[k] ? `<em class="dot">${badge[k]}</em>` : ''}</i>${n}</button>`).join('')}</nav>`;
}
function topbar() {
  const lv = levelOf(S.xp);
  return `<div class="topbar">
    <span class="fire ${doneToday() ? '' : 'off'}">🔥 ${S.streak}</span>
    <span class="gem">💎 ${S.gems}</span>
    <span class="ice">🧊 ${S.freezes}</span>
    <span class="lv">Lv.${lv}</span>
    ${S.account ? `<button class="bell" data-act="inbox">🔔${S.unread ? `<em class="dot">${S.unread}</em>` : ''}</button>` : ''}
  </div>`;
}

/* ---------- 開始設定 ---------- */
function vOnboard() {
  return `<div class="hero"><div class="mascot bounce">${mascot('normal')}</div>
    <div class="bubble">嗨！我是麻吉 🧡<br>從今天開始，我會每天提醒你運動。<br>不來的話……我會很難過喔。</div></div>
  <form id="onb" class="card">
    <h2>先認識一下你</h2>
    <label class="f">怎麼稱呼你？</label><input name="name" required maxlength="12" placeholder="例如：小明">
    <div class="row"><div class="grow"><label class="f">身高 (cm)</label><input name="height" type="number" inputmode="decimal" min="100" max="250" placeholder="170"></div>
    <div class="grow"><label class="f">體重 (kg)</label><input name="weight" type="number" inputmode="decimal" step="0.1" min="30" max="300" placeholder="85"></div></div>
    <label class="f">目標體重 (kg)</label><input name="goal" type="number" inputmode="decimal" step="0.1" min="30" max="300" placeholder="70">
    <label class="f">強度</label>
    <div class="seg levels">${LEVEL_ORDER.map(d => `<label><input type="radio" name="difficulty" value="${d}" ${1 == d ? 'checked' : ''}><i>${LEVELS[d].ico}</i>${LEVELS[d].name}</label>`).join('')}</div>
    <p class="small mute" id="lvnote">${esc(levelInfo(1).desc)}</p>
    <label class="f">每天幾點提醒你？</label><input name="reminder" type="time" value="20:00">
    <p class="small mute">輕鬆約 15 分鐘，普通約 30 分鐘（運動 333），之後隨時可以改。手機帶在身上，麻吉會自己幫你數次數、用語音陪你練。</p>
    <button class="btn">開始被麻吉盯</button>
  </form>
  <div class="card center"><p class="small mute">已經有帳號？換手機也能接著練</p><div class="gbtn" id="gbtn-onb"></div></div>`;
}

/* ---------- 首頁 ---------- */
function vHome() {
  const m = currentMood();
  const plan = todayPlan();
  const today = dstr();
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const lv = levelOf(S.xp), cur = xpForLevel(lv), nxt = xpForLevel(lv + 1);
  return `${topbar()}
  <div class="hero"><div class="mascot ${moodAnim[m.mood]}">${mascot(m.mood)}</div><div class="bubble ${m.cls}">${esc(m.text)}</div></div>
  ${installBanner()}
  <div id="pethome">${petHomeCard()}</div>
  ${onlineHomeTop()}
  <div class="card ${doneToday() ? '' : 'hot'}">
    <div class="row between"><h2>今日訓練</h2>${doneToday() ? '<span class="tag g">✅ 已完成</span>' : `<span class="tag o">約 ${estMinutes(plan)} 分鐘</span>`}</div>
    <ul class="plan">${plan.map(p => { const e = EX[p.id]; return `<li class="${p.kind}"><span class="ico">${e.ico}</span>
      <div class="grow">${e.name}<div class="how">${e.free ? esc(e.how) : modeLabel(e)}</div></div>
      <span>${p.kind === 'hiit' ? `${p.sets} 回合 × ${p.target}秒` : e.free ? `${Math.round(p.target / 60)} 分鐘` : `${p.sets} × ${p.target}${e.unit || ''}`}</span></li>`; }).join('')}</ul>
    <button class="btn ${doneToday() ? 'blue' : ''}" data-act="start">${doneToday() ? '再練一次（多拿經驗）' : '開始今天的訓練'}</button>
    ${doneToday() ? '' : `<div class="center"><button class="link" data-act="start-mini">今天真的沒力？做 3 分鐘急救版保住連勝</button></div>`}
  </div>
  ${cardioCard(today)}
  ${card333(today)}
  ${onlineHomeBottom()}
  <div class="card">
    <div class="row between"><h3>這週</h3><span class="small mute">最佳連勝 ${S.bestStreak} 天</span></div>
    <div class="week">${week.map(d => { const h = S.history[d] || {}; const dn = h.sessions > 0, fr = h.frozen && !dn;
      return `<div class="${dn ? 'done' : ''} ${fr ? 'frozen' : ''} ${d === today ? 'today' : ''}">${WEEK[new Date(d + 'T12:00').getDay()]}<b>${dn ? '🔥' : fr ? '🧊' : ''}</b></div>`; }).join('')}</div>
  </div>
  <div class="card">
    <div class="row between"><h3>Lv.${lv}</h3><span class="small mute">${S.xp - cur} / ${nxt - cur} XP</span></div>
    <div class="prog"><i style="width:${((S.xp - cur) / (nxt - cur)) * 100}%"></i></div>
  </div>
  <div class="card">
    <div class="row"><div style="font-size:40px">🧊</div><div class="grow"><b>連勝凍結</b><div class="small mute">哪天真的沒辦法，自動幫你保住連勝（最多 2 個）</div></div>
    <button class="btn small blue" data-act="buy-freeze" ${S.freezes >= 2 ? 'disabled' : ''}>💎 100</button></div>
  </div>`;
}
/* ---------- 有氧紀錄 ---------- */
const cardioUsed = date => S.cardio.filter(e => e.date === date).reduce((a, e) => ({ minutes: a.minutes + e.minutes, xp: a.xp + e.xp }), { minutes: 0, xp: 0 });
const cardioLabel = e => `${CARDIO[e.type]?.ico || '🏃'} ${CARDIO[e.type]?.name || e.type} ${e.minutes} 分鐘`;
function cardioCard(today) {
  const list = S.cardio.filter(e => e.date === today);
  return `<div class="card" id="cardiocard">
    <div class="row"><div style="font-size:34px">🏃</div>
      <div class="grow"><b>做了別的運動？</b><div class="small mute">${list.length ? `今天：${list.map(cardioLabel).map(esc).join('、')}` : '快走、慢跑、騎車、游泳也算連勝和 333'}</div></div>
      <button class="btn small blue" data-act="cardio-open">記錄有氧</button></div>
  </div>`;
}
function cardioSheet(sel = {}) {
  const today = dstr(), yest = addDays(today, -1);
  const type = sel.type || S.cardioLast || 'walk', minutes = sel.minutes ?? 30, date = sel.date || today;
  const recent = S.cardio.slice(0, 4);
  return `<h2>🏃 記錄有氧運動</h2>
    <form id="cardio" onsubmit="return false">
      <label class="f">做了什麼</label>
      <div class="seg wrap">${CARDIO_IDS.map(id => `<label><input type="radio" name="type" value="${id}" ${id === type ? 'checked' : ''}>${CARDIO[id].ico} ${CARDIO[id].name}</label>`).join('')}</div>
      <label class="f">幾分鐘</label>
      <div class="seg">${QUICK.map(m => `<label><input type="radio" name="quick" value="${m}" ${m === +minutes ? 'checked' : ''}>${m}</label>`).join('')}</div>
      <input name="minutes" type="number" inputmode="numeric" min="${MIN_MINUTES}" max="${DAY_MINUTES}" step="1" value="${esc(minutes)}" aria-label="分鐘數" style="margin-top:8px">
      <label class="f">哪一天</label>
      <div class="seg"><label><input type="radio" name="date" value="${today}" ${date === today ? 'checked' : ''}>今天</label><label><input type="radio" name="date" value="${yest}" ${date === yest ? 'checked' : ''}>昨天（補記）</label></div>
      <p class="small" id="cardiopv">${cardioPreview({ type, minutes, date })}</p>
      <button class="btn" data-act="cardio-save" type="button">記下來</button>
      ${recent.length ? `<p class="small mute">最近：${recent.map(e => `${e.date === today ? '今天' : e.date === yest ? '昨天' : e.date.slice(5)} ${cardioLabel(e)}`).map(esc).join('・')}</p>` : ''}
      <div class="center"><button class="link" data-act="mclose" type="button">取消</button></div>
    </form>`;
}
function cardioPreview(x) {
  const today = dstr();
  const c = checkEntry(x, today, cardioUsed(x.date));
  if (!c.ok) return `<span class="warnc">${esc(c.error)}</span>`;
  const bits = [`+${c.xp} XP`];
  if (x.date === today && !doneToday()) bits.push('連勝 +1 🔥');
  if (c.minutes >= GOAL_MIN) bits.push('算進每週 333 ✅');
  else bits.push(`滿 ${GOAL_MIN} 分鐘才算 333`);
  if (x.date !== today) bits.push('補記不算連勝');
  return `<span class="okc">${bits.join('・')}</span>${c.trimmed ? `<br><span class="warnc">這天只剩 ${c.minutes} 分鐘可以記</span>` : ''}`;
}
const cardioForm = () => { const f = $('#cardio'); return f && { type: f.type.value, minutes: +f.minutes.value, date: f.date.value }; };
const newCid = () => crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

// 寫進本機的歷史（日曆、每週 333）
function cardioHistory(e) {
  const h = S.history[e.date] ||= { xp: 0, reps: {}, sessions: 0 };
  h.sessions = (h.sessions || 0) + 1;
  h.minutes = (h.minutes || 0) + e.minutes;
  h.cardio = (h.cardio || 0) + e.minutes;
  if (e.minutes >= GOAL_MIN) h.long = (h.long || 0) + 1;
  h.xp = (h.xp || 0) + e.xp;
  S.cardio = [e, ...S.cardio.filter(x => x.cid !== e.cid)].slice(0, 60);
}
// 訪客模式：照伺服器同樣的規則算獎勵
function localCardio(x, cid) {
  const today = dstr();
  const c = checkEntry(x, today, cardioUsed(x.date));
  if (!c.ok) return { error: c.error };
  let xp = c.xp, gems = 0, bonus = '', streakUp = false;
  lastDoneBefore = S.lastDone;
  if (x.date === today) { const up = localStreakUp(today); xp += up.xp; gems += up.gems + (up.streakUp ? STREAK_GEMS(c.minutes) : 0); bonus = up.bonus; streakUp = up.streakUp; }
  S.xp += xp; S.gems += gems;
  const drops = dropsFor(dropKind(c.minutes));
  S.inv = addItems(S.inv, drops);
  let petBack = false;
  if (x.date === today) { const P = localPets(), i = P.list.findIndex(p => p.id === P.active); if (i >= 0) { const w = onWorkout(P.list[i], {}, today, lastDoneBefore); P.list[i] = w.pet; petBack = w.back; } }
  cardioHistory({ cid, date: x.date, type: x.type, minutes: c.minutes, xp });
  return { entry: { minutes: c.minutes, xp }, trimmed: c.trimmed, drops, petBack, badges: localBadges(), result: { xp, gems, streakUp, bonus } };
}
async function saveCardio(btn) {
  const x = cardioForm(); if (!x) return;
  const today = dstr(), c = checkEntry(x, today, cardioUsed(x.date));
  if (!c.ok) { toast(c.error); return; }
  btn.disabled = true;
  S.cardioLast = x.type;
  const cid = newCid(), lvBefore = levelOf(S.xp);
  let r;
  if (!S.account) r = localCardio(x, cid);
  else {
    const body = { ...x, cid, today, hour: new Date().getHours() };
    try {
      r = await api('/cardio', { method: 'POST', body });
      applyUser(r.user); questsCache = null; petCache = null;
      if (!r.duplicate) cardioHistory({ cid, date: x.date, type: x.type, minutes: r.entry.minutes, xp: r.entry.xp });
    } catch (e) {
      if (e.status && e.status < 500) { btn.disabled = false; toast(e.message); return; }
      // 離線：先記在本機，連上網路再送（同一個 cid 不會重複記）
      S.outbox.push({ path: '/cardio', body });
      cardioHistory({ cid, date: x.date, type: x.type, minutes: c.minutes, xp: c.xp });
      r = { offline: true, entry: { minutes: c.minutes, xp: c.xp }, result: { xp: c.xp } };
    }
  }
  if (r.error) { btn.disabled = false; toast(r.error); return; }
  save(); moodCache = null;
  const m = r.entry.minutes, res = r.result || {};
  const lines = [
    `${CARDIO[x.type].ico} ${CARDIO[x.type].name} ${m} 分鐘${r.trimmed ? '（這天的上限）' : ''}`,
    `+${res.xp} XP${res.gems ? `・💎 +${res.gems}` : ''}`,
    res.streakUp ? `🔥 ${S.streak} 天連勝！` : '',
    m >= GOAL_MIN ? `✅ 本週 333：${Math.min(weekProgress(S.history, today).done, GOAL_DAYS)} / ${GOAL_DAYS} 天` : '',
    dropText(r.drops) ? `🎒 掉落：${dropText(r.drops)}` : '',
    r.petBack ? '🏠 麻吉聞到你的汗味，回家了！' : '',
    res.bonus ? res.bonus : '',
    levelOf(S.xp) > lvBefore ? `🎉 升級到 Lv.${levelOf(S.xp)}！` : '',
    r.offline ? '☁️ 離線中，連上網路後會自動同步' : '',
    r.duplicate ? '這筆之前已經記過了' : '',
  ].filter(Boolean);
  modal(`<div class="mascot bounce" style="width:110px;margin:-70px auto 0">${mascot('happy')}</div>
    <h2 class="center">${esc(pick(['有在動就是好麻吉！', '流汗的你最帥了 ✨', '麻吉都看到了 👀💚', '脂肪正在哭泣 🫠']))}</h2>
    <div class="card">${lines.map(l => `<div>${esc(l)}</div>`).join('')}</div>
    <button class="btn" data-act="mclose">讚啦 💪</button>`);
  if (res.streakUp || m >= GOAL_MIN) confetti(24);
  render();
  if (r.badges?.length) setTimeout(() => celebrate(r.badges), 1800);
}

// 每週 333：本週練滿 30 分鐘的天數
function dots333(p) {
  return `<div class="dots333">${Array.from({ length: Math.max(GOAL_DAYS, p.done) }, (_, i) => `<i class="${i < p.done ? 'on' : ''}">${i < p.done ? '✅' : ''}</i>`).join('')}</div>`;
}
function card333(today) {
  const p = weekProgress(S.history, today);
  const lv = S.profile?.difficulty || 1;
  const short = estMinutes(todayPlan()) < GOAL_MIN && p.state !== 'done';
  const hot = ['must', 'tight', 'lost'].includes(p.state) && !p.todayOk;
  return `<div class="card w333 ${hot ? 'hot' : ''}" id="w333">
    <div class="row between"><h3>每週 333</h3><span class="tag ${p.state === 'done' ? 'g' : 'o'}">${Math.min(p.done, GOAL_DAYS)} / ${GOAL_DAYS} 天</span></div>
    ${dots333(p)}
    <p class="small"><b>${esc(weekLine(p))}</b></p>
    <p class="small mute">每週 3 天、每次 30 分鐘、心跳 130。這週（一～日）已經 ${p.done} 天。</p>
    ${short ? `<p class="small mute">⚠️ 現在是「${LEVELS[lv].name}」，一次大約 ${estMinutes(todayPlan())} 分鐘，算不到 333。<button class="link" data-act="tab" data-v="me">去設定換成普通以上</button></p>` : ''}
  </div>`;
}
function modeLabel(e) {
  return { motion: '📱 口袋偵測', tilt: '📱 胸口偵測', touch: '👃 鼻子碰螢幕', timer: '⏱ 計時' }[e.mode] + '・' + e.how.split('，')[0];
}
function estMinutes(plan) { return Math.max(3, Math.round(estSeconds(plan) / 60)); }

/* ---------- 紀錄 ---------- */
function vStats() {
  const p = S.profile || {};
  const ws = S.weights;
  const last = ws.at(-1)?.kg ?? p.weight;
  const first = ws[0]?.kg ?? p.weight;
  const bmi = last && p.height ? (last / (p.height / 100) ** 2).toFixed(1) : '—';
  const days = Object.values(S.history);
  const totalReps = days.reduce((s, h) => s + Object.values(h.reps || {}).reduce((a, b) => a + b, 0), 0);
  const sessions = days.reduce((s, h) => s + (h.sessions || 0), 0);
  const today = dstr();
  const start = addDays(today, -28 - new Date(today + 'T12:00').getDay());
  const cells = Array.from({ length: 35 }, (_, i) => addDays(start, i));
  return `
  <div class="card">
    <h2>體重</h2>
    <div class="grid2" style="margin:8px 0">
      <div class="stat"><b>${last ?? '—'} kg</b><span>目前</span></div>
      <div class="stat"><b>${last && first ? (last - first > 0 ? '+' : '') + (last - first).toFixed(1) : '—'} kg</b><span>和開始時比</span></div>
      <div class="stat"><b>${bmi}</b><span>BMI</span></div>
      <div class="stat"><b>${p.goal && last ? Math.max(0, last - p.goal).toFixed(1) : '—'} kg</b><span>離目標還差</span></div>
    </div>
    ${ws.at(-1)?.bodyFat != null ? `<p class="small mute" style="margin:0 0 6px">體脂 <b>${ws.at(-1).bodyFat}%</b>${ws.at(-1).source === 'health' ? '・🍎 來自健康 App' : ''}</p>` : ''}
    <canvas id="wchart" width="600" height="300"></canvas>
    <form id="wform" class="row" style="margin-top:10px"><input name="kg" type="number" step="0.1" inputmode="decimal" placeholder="今天幾公斤？" required>
    <button class="btn small">記錄</button></form>
  </div>
  <div class="card"><h2>運動</h2><div class="grid2">
    <div class="stat"><b>${sessions}</b><span>總訓練次數</span></div>
    <div class="stat"><b>${totalReps}</b><span>總次數 / 秒數</span></div>
    <div class="stat"><b>${S.streak} 天</b><span>目前連勝</span></div>
    <div class="stat"><b>${S.bestStreak} 天</b><span>最佳連勝</span></div>
  </div>
  <h3 style="margin-top:14px">最近 5 週</h3>
  <div class="cal">${WEEK.map(w => `<div style="background:none">${w}</div>`).join('')}
  ${cells.map(d => { const h = S.history[d] || {}; return `<div class="${h.sessions ? 'd' : h.frozen ? 'f' : ''} ${d === today ? 't' : ''}">${+d.slice(8)}</div>`; }).join('')}</div>
  </div>`;
}
function drawWeightChart() {
  const c = $('#wchart'); if (!c) return;
  const ctx = c.getContext('2d'); const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  const pts = S.weights.slice(-30);
  ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#aaa';
  if (pts.length < 2) { ctx.textAlign = 'center'; ctx.fillText('記錄兩天以上就會出現曲線', W / 2, H / 2); return; }
  const goal = S.profile?.goal;
  const vals = pts.map(p => p.kg).concat(goal ? [goal] : []);
  const mn = Math.min(...vals) - 1, mx = Math.max(...vals) + 1;
  const x = i => 40 + (i / (pts.length - 1)) * (W - 70), y = v => 20 + (1 - (v - mn) / (mx - mn)) * (H - 50);
  if (goal) {
    ctx.setLineDash([8, 8]); ctx.strokeStyle = '#58cc02'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(30, y(goal)); ctx.lineTo(W - 20, y(goal)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#46a302'; ctx.textAlign = 'right'; ctx.fillText('目標 ' + goal, W - 20, y(goal) - 8);
  }
  ctx.strokeStyle = '#1cb0f6'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(x(i), y(p.kg)) : ctx.moveTo(x(i), y(p.kg))); ctx.stroke();
  ctx.fillStyle = '#1cb0f6'; pts.forEach((p, i) => { ctx.beginPath(); ctx.arc(x(i), y(p.kg), 6, 0, 7); ctx.fill(); });
  ctx.fillStyle = '#777'; ctx.textAlign = 'left';
  ctx.fillText(pts[0].date.slice(5), 30, H - 6); ctx.textAlign = 'right'; ctx.fillText(pts.at(-1).date.slice(5), W - 20, H - 6);
}

/* ---------- 設定 ---------- */
function vSettings() {
  const p = S.profile || {}, st = S.settings;
  const notifState = !('Notification' in window) ? '這個瀏覽器不支援' : Notification.permission === 'granted' ? '已開啟' : Notification.permission === 'denied' ? '被封鎖了，請到瀏覽器設定打開' : '尚未開啟';
  return `
  <form id="prof" class="card">
    <h2>個人資料</h2>
    <label class="f">名字</label><input name="name" value="${esc(p.name)}" maxlength="12">
    <div class="row"><div class="grow"><label class="f">身高 cm</label><input name="height" type="number" value="${esc(p.height)}"></div>
    <div class="grow"><label class="f">目標 kg</label><input name="goal" type="number" step="0.1" value="${esc(p.goal)}"></div></div>
    <label class="f">強度</label>
    <div class="seg levels">${LEVEL_ORDER.map(d => `<label><input type="radio" name="difficulty" value="${d}" ${(p.difficulty || 1) == d ? 'checked' : ''}><i>${LEVELS[d].ico}</i>${LEVELS[d].name}</label>`).join('')}</div>
    <p class="small mute" id="lvnote">${esc(levelInfo((p.difficulty || 1)).desc)}</p>
    <label class="f">每日提醒時間</label><input name="reminder" type="time" value="${esc(p.reminder || '20:00')}">
    <button class="btn" style="margin-top:14px">儲存</button>
  </form>
  <div class="card">
    <h2>提醒（讓麻吉來情勒你）</h2>
    ${pushCard(notifState)}
    <p class="small mute">也可以加一個<b>行事曆每日提醒</b>當備案：</p>
    <button class="btn ghost" data-act="ics">📅 加到行事曆（每天提醒）</button>
  </div>
  ${voiceCard()}
  <div class="card">
    <h2>動作感測</h2>
    <div class="switch">震動回饋<input type="checkbox" data-set="vibrate" ${st.vibrate ? 'checked' : ''}></div>
    <label class="f">偵測靈敏度 <span class="mute">${st.sens.toFixed(1)}</span></label><input type="range" min="0.5" max="2" step="0.1" value="${st.sens}" data-set="sens">
    <p class="small mute">沒做卻一直算 → 調低；做了卻沒算 → 調高。</p>
    <button class="btn ghost" data-act="test-sensor">📱 測試感測器</button>
  </div>
  <div class="card">
    <h2>安裝成 App</h2>
    <p class="small">Android：按下面按鈕，或 Chrome 選單 →「安裝應用程式」。<br>iPhone：用 Safari 打開 → 分享 →「加入主畫面」。</p>
    <button class="btn ghost" data-act="install" ${deferredInstall ? '' : 'disabled'}>📲 安裝</button>
  </div>
  <div class="card">
    <h2>資料</h2>
    <div class="row"><button class="btn ghost" data-act="export">匯出備份</button><button class="btn red" data-act="reset">全部重來</button></div>
  </div>
  <p class="center small mute">麻吉健身 v2・${S.account ? '資料已同步到雲端' : '訪客模式：資料只存在這支手機'}</p>`;
}

/* ---------- 語音教練設定 ---------- */
function voiceCard() {
  const st = S.settings, lang = vLang();
  const list = voicesFor(Voice.voices, st.voiceLocale);
  const tag = v => (voiceQuality(v) === 2 ? '（高品質）' : '');
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), android = /android/i.test(navigator.userAgent);
  const tip = ios ? 'iPhone：設定 → 輔助使用 → 語音內容 → 聲音，可以下載更多語言，選「增強版」或「高品質」比較不像機器人。'
    : android ? 'Android：設定 → 系統 → 語言 → 文字轉語音輸出 → Google 語音服務，可以下載更多語言的聲音。'
      : '電腦：Edge 瀏覽器內建微軟的自然語音（需要連網），Chrome 有 Google 語音。';
  return `<div class="card" id="voicecard">
    <h2>🎙️ 語音教練</h2>
    <div class="switch">語音教練<input type="checkbox" data-set="voice" ${st.voice ? 'checked' : ''}></div>
    <div class="switch">每下都報數<input type="checkbox" data-set="countVoice" ${st.countVoice ? 'checked' : ''}></div>
    <label class="f">教練個性</label>
    <div class="personas">${Object.entries(PERSONAS).map(([k, p]) => `<label class="pcard ${st.persona === k ? 'on' : ''}">
      <input type="radio" name="persona" value="${k}" data-voice="persona" ${st.persona === k ? 'checked' : ''}>
      <span class="pi">${p.ico}</span><span class="grow"><b>${p.name}</b><span class="small mute">${p.desc}</span></span>
      <button type="button" class="btn small ghost" data-act="test-voice" data-persona="${k}" aria-label="試聽${p.name}">▶</button></label>`).join('')}</div>
    <div class="row">
      <div class="grow"><label class="f">語言</label><select data-voice="lang">${Object.entries(LANGS).map(([k, l]) => `<option value="${k}" ${k === lang ? 'selected' : ''}>${l.label}</option>`).join('')}</select></div>
      <div class="grow"><label class="f">腔調</label><select data-voice="locale">${LANGS[lang].locales.map(([c, n]) => `<option value="${c}" ${c === st.voiceLocale ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    </div>
    <label class="f">聲音</label>
    <select data-voice="uri"><option value="">自動挑最好的${list[0] ? `（${esc(list[0].name)}）` : ''}</option>
      ${list.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === st.voiceURI ? 'selected' : ''}>${esc(v.name)}${tag(v)}</option>`).join('')}</select>
    ${'speechSynthesis' in window ? '' : '<p class="small warnc">這個瀏覽器不支援語音。</p>'}
    ${Voice.voices.length && !list.length ? `<p class="small warnc">這台裝置沒有「${esc(LANGS[lang].locales.find(([c]) => c === st.voiceLocale)?.[1] || st.voiceLocale)}」腔調的聲音，會用系統預設發音。</p>` : ''}
    <p class="small mute">${tip}${lang === 'zh' ? '' : ' 介面還是中文，只有語音換語言。'}</p>
    <label class="f">語速 <span class="mute">${st.rate.toFixed(2)}</span></label><input type="range" min="0.7" max="1.5" step="0.05" value="${st.rate}" data-set="rate">
    <button class="btn ghost" data-act="test-voice">🔊 試聽</button>
  </div>`;
}
/* ---------- 完成 ---------- */
let lastResult = null;
function vFinish() {
  const r = lastResult || {};
  return `<div class="finish">
    <div class="mascot bounce" style="width:150px;margin:0 auto">${mascot('happy')}</div>
    <h1>${r.mini ? '急救成功！' : '訓練完成！'}</h1>
    <p class="mute">${esc(r.line)}</p>
    ${r.streakUp ? `<div class="flame">🔥</div><h2>${S.streak} 天連勝！</h2>` : ''}
    ${r.minutes ? `<p class="small mute">⏱ 這次練了 ${r.minutes} 分鐘${r.minutes >= GOAL_MIN ? '・滿 30 分鐘 ✅' : ''}</p>` : ''}
    ${r.week ? `<div class="card w333 ${r.week.state === 'done' ? 'hot' : ''}"><b>${r.week.state === 'done' && r.week.done === GOAL_DAYS ? '🎉 本週 333 達成！' : `本週 333：第 ${r.week.done} 天`}</b>${dots333(r.week)}</div>` : ''}
    <div class="xp">
      <div><small>經驗值</small>+${r.xp}</div>
      <div class="b"><small>寶石</small>💎 +${r.gems}</div>
      <div class="o"><small>總次數</small>${r.reps}</div>
    </div>
    ${dropText(r.drops) ? `<div class="card drops"><b>🎒 掉落：${dropText(r.drops)}</b><div class="small mute">${r.petBack ? '麻吉聞到你的汗味，回家了！🏠' : '回「麻吉」分頁餵牠吃'}</div></div>` : r.petBack ? '<div class="card hot"><b>🏠 麻吉回家了！</b></div>' : ''}
    ${r.levelUp ? `<div class="card hot"><b>🎉 升級到 Lv.${levelOf(S.xp)}！</b><div class="small mute">之後的訓練會稍微變難一點點</div></div>` : ''}
    ${r.bonus ? `<div class="card hot"><b>${esc(r.bonus)}</b></div>` : ''}
    ${r.boosted ? '<div class="card hot"><b>⚡ 雙倍經驗券生效！</b></div>' : ''}
    ${(r.friendStreaks || []).map(f => `<div class="card"><b>🤝 和 ${esc(f.name)} 的好友連勝 ${f.streak} 天！</b></div>`).join('')}
    ${(r.badges || []).length ? `<div class="card hot"><h3>🏅 解鎖新徽章</h3><div class="newb">${r.badges.map(badgeChip).join('')}</div></div>` : ''}
    <button class="btn" data-act="home">繼續</button>
  </div>`;
}

/* ================= 訓練流程 ================= */
let W = null;
async function startWorkout(mini = false) {
  // 權限/語音解鎖要在使用者點擊的當下做
  Voice.unlock(); beep(1, 1, 0.001);
  const plan = todayPlan(dstr(), mini);
  const needsMotion = plan.some(p => !EX[p.id].free && ['motion', 'tilt', 'timer'].includes(EX[p.id].mode));
  let motionOk = false;
  if (needsMotion) motionOk = await askMotionPermission();
  const steps = [];
  plan.forEach(p => { for (let s = 1; s <= p.sets; s++) steps.push({ ...p, set: s }); });
  W = { mini, steps, i: 0, phase: 'countdown', count: 0, reps: {}, secs: {}, start: Date.now(), est: estSeconds(plan), motionOk, t: 0, timer: null, det: null, lastRepAt: 0, lastNag: 0, locked: false, level: 0 };
  view = 'workout';
  keepAwake(true);
  lockPortrait();
  // Android 返回鍵／返回手勢：不要直接離開，先問要不要放棄
  if (!history.state?.wk) history.pushState({ wk: 1 }, '');
  if (needsMotion && !motionOk) toast('拿不到動作感測器，改用手動點擊計數', 3000);
  beginStep();
}
const step = () => W.steps[W.i];
const ex = () => EX[step().id];
function effectiveMode() { const m = ex().mode; return (m === 'motion' || m === 'tilt') && !W.motionOk ? 'manual' : m; }

function beginStep() {
  stopTimers();
  const s = step(), e = ex();
  W.phase = 'countdown'; W.count = 0;
  const pocket = ['motion', 'tilt'].includes(effectiveMode());
  W.t = pocket ? 7 : Math.min(4, countdownFor(s, s.set));
  W.locked = false;
  renderWorkout();
  const P = S.settings.persona, Lg = vLang();
  const intro = W.i === 0 ? coachLine(Lg, P, 'intro', { name: S.profile?.name || '' }) : '';
  // 暖身、間歇、收操有自己的開場白；間歇第 2 回合起只嗶聲倒數，不要一直講
  const stepLine = e.free ? (s.set === 1 ? coachLine(Lg, P, s.kind, { sec: s.target, n: s.sets }) : '')
    : coachLine(Lg, P, 'step', { n: W.mainNo = (W.mainNo || 0) + 1, ...exVars(s.id, s.target) });
  const how = s.set === 1 && !e.free && Lg === 'zh' ? e.how + '。' : '';
  Voice.say([intro, stepLine + how, pocket ? coachLine(Lg, P, 'pocket') : ''].filter(Boolean).join(' '), true);
  W.pbSaid = false;
  W.timer = setInterval(() => {
    W.t--;
    if (W.t <= 3 && W.t > 0) { beep(660, 120); if (!(s.kind === 'hiit' && s.set > 1)) Voice.say(String(W.t), true); }
    if (W.t <= 0) { startActive(); return; }
    patch();
  }, 1000);
}
function startActive() {
  stopTimers();
  const s = step(), e = ex(), mode = effectiveMode();
  W.phase = 'active'; W.count = 0; W.lastRepAt = W.lastNag = W.activeAt = Date.now();
  beep(1046, 250, 0.3, 'triangle'); buzz(200);
  coach('go', {}, true, 1);
  if (mode === 'timer') {
    W.t = s.target;
    W.timer = setInterval(() => {
      W.t--; W.count = s.target - W.t;
      if (!e.free) {
        if (W.t === Math.floor(s.target / 2) && s.target >= 20) coach('plankHalf', {}, true, 0.5);
        else if (W.t > 0 && W.t % 10 === 0) coach('plankLeft', { sec: W.t }, false, W.t <= 10 ? 1 : 0);
      } else if (s.kind !== 'hiit' && W.t > 0 && (W.t % 60 === 0 || W.t === 10)) coach('plankLeft', { sec: W.t });
      if (W.t <= 3 && W.t > 0) beep(660, 100);
      if (W.t <= 0) return completeSet();
      if (W.det && !W.det.gotData && Date.now() - W.activeAt > 3000) { W.det.stop(); W.det = null; }
      patch();
    }, 1000);
  } else {
    W.timer = setInterval(idleCheck, 1000);
  }
  if (W.motionOk && !e.free && ['motion', 'tilt', 'timer'].includes(e.mode)) {
    W.det = new RepDetector(e, () => addRep(), lv => { W.level = lv; patchMeter(); }, () => coach('wobble'));
    W.det.start();
  }
  if (['motion', 'tilt'].includes(mode)) W.locked = true;
  renderWorkout();
}
function idleCheck() {
  if (W.phase !== 'active') return;
  const now = Date.now();
  // 有權限但完全沒收到感測資料（例如電腦）→ 改成手動
  if (W.det && !W.det.gotData && now - W.activeAt > 3000) {
    W.det.stop(); W.det = null; W.motionOk = false; W.locked = false;
    toast('沒收到感測器資料，改用手動點擊計數', 3000);
    renderWorkout();
  }
  if (now - W.lastRepAt > 12000 && now - W.lastNag > 12000) { W.lastNag = now; coach('idle'); }
}
function addRep(n = 1) {
  if (!W || W.phase !== 'active' || ex().mode === 'timer') return;
  const s = step();
  W.count = clamp(W.count + n, 0, s.target);
  if (n < 0) return patch();
  W.lastRepAt = Date.now();
  beep(880 + W.count * 10, 80); buzz(40);
  const left = s.target - W.count;
  if (left === 0) return completeSet();
  const best = S.records?.[s.id]?.best || 0;
  // 越接近終點，報數的音調越高
  const heat = clamp(W.count / s.target, 0, 1) * 0.6;
  if (!W.pbSaid && best >= 5 && W.count === best + 1) { W.pbSaid = true; coach('pbMid', { count: W.count }, true, 1); confetti(12); }
  else if (left === 3 && s.target > 6) coach('last3', { count: W.count }, true, 1);
  else if (W.count === Math.ceil(s.target / 2) && s.target >= 10) coach('half', { count: W.count }, true, 0.5);
  else if (S.settings.countVoice) Voice.say(String(W.count), true, heat);
  patch(true);
}
function completeSet() {
  stopTimers();
  const s = step();
  const done = W.count;
  W.locked = false;
  if (ex().free) return nextAfterFree(s, done);
  W.reps[s.id] = (W.reps[s.id] || 0) + done;
  // 個人紀錄：一組做最多的次數（棒式是秒數）
  const rec = (S.records ||= {})[s.id] || { best: 0, last: 0 };
  const more = done - rec.best;
  const record = rec.best > 0 && more > 0;
  S.records[s.id] = { best: Math.max(rec.best, done), last: done };
  save();
  buzz([100, 60, 100]); fanfare();
  W.i++;
  if (W.i >= W.steps.length) {
    if (record) W.lastRecord = coachLine(vLang(), S.settings.persona, 'record', { count: done, more, ...exVars(s.id, done) });
    return finishWorkout();
  }
  const rest = s.rest;
  W.phase = 'rest'; W.t = rest;
  if (record) { toast(`🏆 新紀錄！${EX[s.id].name}一組 ${done}${EX[s.id].unit || ' 下'}（+${more}）`, 3000); confetti(16); }
  Voice.say([record ? coachLine(vLang(), S.settings.persona, 'record', { count: done, more, ...exVars(s.id, done) }) : coachLine(vLang(), S.settings.persona, 'setDone'),
    coachLine(vLang(), S.settings.persona, 'rest', { rest })].join(' '), true, record ? 1 : 0.3);
  renderWorkout();
  W.timer = setInterval(() => {
    W.t--;
    if (W.t === 10) coach('restTen', { next: exName(vLang(), step().id) });
    if (W.t <= 3 && W.t > 0) beep(660, 100);
    if (W.t <= 0) return beginStep();
    patch();
  }, 1000);
}
/** 暖身、間歇、收操做完：記秒數，不算次數和紀錄；間歇的休息只嗶聲 */
function nextAfterFree(s, done) {
  W.secs[s.kind] = (W.secs[s.kind] || 0) + done;
  W.i++;
  if (W.i >= W.steps.length) return finishWorkout();
  const nx = step();
  if (s.kind === 'hiit' && nx.kind === 'hiit') { beep(523, 150); beep(392, 250); buzz([80, 40, 80]); }
  else { buzz([100, 60, 100]); fanfare(); Voice.say(coachLine(vLang(), S.settings.persona, 'setDone'), true, 0.3); }
  if (!s.rest) return beginStep();
  W.phase = 'rest'; W.t = s.rest;
  renderWorkout();
  W.timer = setInterval(() => {
    W.t--;
    if (W.t <= 3 && W.t > 0) beep(660, 100);
    if (W.t <= 0) return beginStep();
    patch();
  }, 1000);
}
/** 跳過剩下的暖身／間歇／收操 */
function skipBlock() {
  const kind = step().kind;
  stopTimers();
  while (W.i < W.steps.length && step().kind === kind) W.i++;
  if (W.i >= W.steps.length) return finishWorkout();
  beginStep();
}
function stopTimers() { clearInterval(W?.timer); W?.det?.stop(); if (W) W.det = null; }

function finishWorkout(partial = false) {
  stopTimers();
  const lastRecordLine = W.lastRecord || '';
  keepAwake(false);
  const today = dstr();
  const reps = Object.values(W.reps).reduce((a, b) => a + b, 0);
  const lvBefore = levelOf(S.xp);
  let xp = reps + (partial ? 0 : W.mini ? 10 : 30);
  let gems = partial ? 0 : W.mini ? 5 : 15;
  let streakUp = false, bonus = '';
  const h = S.history[today] ||= { xp: 0, reps: {}, sessions: 0 };
  for (const [k, v] of Object.entries(W.reps)) h.reps[k] = (h.reps[k] || 0) + v;
  const minutes = creditMinutes(Date.now() - W.start, W.est);
  const weekBefore = weekProgress(S.history, today).done;
  if (!partial) {
    h.sessions = (h.sessions || 0) + 1;
    h.minutes = (h.minutes || 0) + minutes;
    if (minutes >= GOAL_MIN) h.long = (h.long || 0) + 1;
    const hr = new Date().getHours();
    if (hr < 8) h.early = (h.early || 0) + 1;
    if (hr >= 22) h.night = (h.night || 0) + 1;
    if (W.mini) h.mini = (h.mini || 0) + 1;
    lastDoneBefore = S.lastDone;
    const up = localStreakUp(today);
    xp += up.xp; gems += up.gems; bonus = up.bonus; streakUp = up.streakUp;
  }
  h.xp = (h.xp || 0) + xp;
  S.xp += xp; S.gems += gems;
  event = null; moodCache = null;
  const newBadges = S.account ? [] : localBadges();
  const petOut = !S.account && !partial ? localWorkoutPets(W.reps, W.mini) : { drops: null, petBack: false };
  save();
  const payload = { today, hour: new Date().getHours(), reps: W.reps, mini: W.mini, partial, minutes };
  if (partial) {
    W = null; dropWorkoutHistory(); view = 'home'; render();
    toast('今天的連勝沒有算喔 😢', 3000);
    submitWorkout(payload).then(() => render());
    return;
  }
  const wk = weekProgress(S.history, today);
  lastResult = { minutes: Math.max(1, minutes), week: wk.done > weekBefore ? wk : null, drops: petOut.drops, petBack: petOut.petBack, xp, gems, reps, streakUp, levelUp: levelOf(S.xp) > lvBefore, bonus, mini: W.mini, badges: newBadges,
    line: pick(['今天的你，打敗了昨天的你。', '脂肪：我會記住這一天的。', '明天也要來喔，我會想你的。', '你看，其實沒有那麼難嘛！']) };
  W = null; dropWorkoutHistory(); view = 'finish'; render();
  submitWorkout(payload).then(r => {
    if (!r) return;
    Object.assign(lastResult, { xp: r.result.xp, gems: r.result.gems, bonus: r.result.bonus || lastResult.bonus, boosted: r.result.boosted, friendStreaks: r.result.friendStreaks, badges: r.badges || [], drops: r.drops, petBack: r.petBack });
    petCache = null;
    if (view === 'finish') render(); else celebrate(r.badges);
    if (r.badges?.length) setTimeout(() => { fanfare(); coach('badge', { badge: r.badges[0].name }); }, 3500);
  });
  confetti();
  const P = S.settings.persona, Lg = vLang();
  Voice.say([lastRecordLine, coachLine(Lg, P, 'finish'), streakUp ? coachLine(Lg, P, 'streak', { streak: S.streak }) : '',
    newBadges.length ? coachLine(Lg, P, 'badge', { badge: newBadges[0].name }) : ''].filter(Boolean).join(' '), true, 1);
}

// 訪客模式：今天第一次運動 → 連勝 +1、里程碑（重訓和有氧共用；伺服器那邊是 game.js 的 streakUpFor）
function localStreakUp(today) {
  if (S.lastDone === today) return { xp: 0, gems: 0, bonus: '', streakUp: false };
  let gems = 0, bonus = '';
  S.streak = S.lastDone === addDays(today, -1) ? S.streak + 1 : 1;
  S.lastDone = today;
  S.bestStreak = Math.max(S.bestStreak, S.streak);
  if ([3, 7, 14, 30, 50, 100, 200, 365].includes(S.streak)) {
    gems += S.streak * 5;
    bonus = `🏆 ${S.streak} 天里程碑！獎勵 💎 ${S.streak * 5}`;
    if (S.streak === 7 && S.freezes < 2) { S.freezes++; bonus += '＋🧊 連勝凍結 1 個'; }
  }
  if (S.lostStreak && S.streak > S.lostStreak) { bonus ||= `你超越了之前斷掉的 ${S.lostStreak} 天連勝！麻吉哭了（開心的那種）`; S.lostStreak = 0; }
  return { xp: Math.min(S.streak, 30), gems, bonus, streakUp: true };
}

function quitWorkout() {
  const pausedPhase = W.phase;
  modal(`<div class="mascot shake">${mascot('cry')}</div>
    <h2 class="center">${esc(pick(LINES.quit))}</h2>
    <p class="center mute small">現在離開，今天的連勝不會算。</p>
    <button class="btn" data-act="mclose">好啦我繼續</button>
    <div class="center"><button class="link" data-act="quit-confirm" style="color:#ff4b4b">我就是要放棄</button></div>`);
  coach('quit', {}, true, -1);
  W.pausedPhase = pausedPhase;
}

/* ---------- 訓練畫面 ---------- */
function ringSVG(frac, color = '#58cc02') {
  const r = 100, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 230 230"><circle cx="115" cy="115" r="${r}" fill="none" stroke="#e5e5e5" stroke-width="18"/>
    <circle class="arc" cx="115" cy="115" r="${r}" fill="none" stroke="${color}" stroke-width="18" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - frac)}" style="transition:stroke-dashoffset .25s"/></svg>`;
}
function renderWorkout() {
  if (!W) return;
  app.classList.add('full'); app.scrollTop = 0;
  const s = step(), e = ex(), mode = effectiveMode();
  const progress = (W.i + (W.phase === 'rest' ? 0 : W.count / s.target)) / W.steps.length;
  let main = '';
  if (W.phase === 'countdown') {
    main = `<div class="setno">第 ${W.i + 1} / ${W.steps.length} 步・${e.name}${s.kind === 'hiit' ? ` 第 ${s.set} / ${s.sets} 回合` : e.free ? '' : ` 第 ${s.set} 組`}</div>
      <div class="exname">${e.ico} ${e.name} × ${s.target}${e.unit || ''}</div>
      <div class="big-count" id="num">${W.t}</div>
      <div class="tip">📱 ${esc(e.how)}</div><div class="tip">💡 ${esc(e.form)}</div>
      <button class="btn small ghost" data-act="go-now">我準備好了</button>`;
  } else if (W.phase === 'active') {
    const isTimer = mode === 'timer';
    const ring = `<div class="ring" id="ring">${ringSVG(W.count / s.target, isTimer ? '#1cb0f6' : '#58cc02')}
      <div class="num"><div><span id="num">${isTimer ? W.t : W.count}</span><small>${isTimer ? '秒' : '/ ' + s.target}</small></div></div></div>`;
    if (mode === 'touch') {
      main = `<div class="exname">${e.ico} ${e.name}</div>
        <div class="touchpad" id="pad"><div><div class="big-count" id="num">${W.count}</div><div>/ ${s.target}・鼻子碰這裡</div></div></div>`;
    } else {
      main = `<div class="exname">${e.ico} ${e.name}</div>${ring}
        ${W.motionOk && e.mode !== 'touch' && !e.free ? `<div class="meter"><i id="meter"></i></div><div class="small mute">${mode === 'timer' ? '晃動偵測中' : '動作感測中'}</div>` : ''}
        ${e.free ? `<div class="tip">💡 ${esc(e.how)}</div><div class="tip small mute">${esc(e.form)}</div>` : ''}
        ${mode === 'manual' ? '<div class="tip">感測器不可用：每做一下按一次「+1」</div>' : ''}`;
    }
  } else if (W.phase === 'rest') {
    const nx = ex();
    main = `<div class="mascot bounce" style="width:110px">${mascot('happy')}</div>
      <div class="exname">休息一下</div><div class="big-count" id="num" style="color:#1cb0f6">${W.t}</div>
      <div class="tip">下一組：${nx.ico} ${nx.name} × ${step().target}${nx.unit || ''}</div>
      <div class="row"><button class="btn small ghost" data-act="rest-more">+15 秒</button><button class="btn small blue" data-act="rest-skip">跳過休息</button></div>`;
  }
  const ctl = W.phase === 'active' && mode !== 'timer'
    ? `<div class="ctl"><button class="btn ghost" data-act="rep-minus" style="flex:1">−1</button><button class="btn" data-act="rep-plus" style="flex:2">+1</button>
       <button class="btn orange" data-act="set-done" style="flex:2">這組完成</button></div>`
    : W.phase === 'active' ? (e.free ? `<button class="btn ghost" data-act="skip-block">${{ warm: '跳過暖身', hiit: '跳過剩下的間歇', cool: '跳過收操' }[s.kind]}</button>`
      : `<button class="btn orange" data-act="set-done">提早結束這組</button>`) : '';
  const lock = W.locked && W.phase === 'active' ? `<div class="lock" id="lock">
      <div class="small">🔒 口袋模式・${e.name}</div>
      <div class="big-count" id="lnum">${W.count}</div><div>/ ${s.target}</div>
      <div class="meter"><i id="lmeter"></i></div>
      <p class="small" style="opacity:.7;max-width:280px">手機收進口袋或貼好就可以開始做了，麻吉會用聲音報數。</p>
      <div class="hold" id="hold"><i></i>長按 1 秒解鎖</div></div>` : '';
  app.innerHTML = `<div class="wk">
    <div class="bar"><button class="x" data-act="quit" aria-label="離開">✕</button><div class="prog"><i style="width:${progress * 100}%"></i></div></div>
    <div class="main">${main}</div>${ctl}</div>${lock}`;
  bindWorkoutInputs();
}
function patch(pop = false) {
  if (!W) return;
  const s = step();
  const n = $('#num');
  const val = W.phase === 'active' && effectiveMode() !== 'timer' ? W.count : W.t;
  if (n) n.textContent = val;
  const l = $('#lnum'); if (l) l.textContent = W.count;
  const arc = $('#ring .arc');
  if (arc) { const c = 2 * Math.PI * 100; arc.setAttribute('stroke-dashoffset', c * (1 - W.count / s.target)); }
  const pr = $('.wk .prog i');
  if (pr) pr.style.width = ((W.i + (W.phase === 'rest' ? 0 : W.count / s.target)) / W.steps.length) * 100 + '%';
  if (pop) { const r = $('#ring'); if (r) { r.classList.remove('pop'); void r.offsetWidth; r.classList.add('pop'); } }
}
function patchMeter() {
  const w = W.level * 100 + '%';
  const m = $('#meter'); if (m) m.style.width = w;
  const lm = $('#lmeter'); if (lm) lm.style.width = w;
}
function bindWorkoutInputs() {
  const pad = $('#pad');
  if (pad) {
    let last = 0;
    pad.addEventListener('pointerdown', ev => {
      ev.preventDefault();
      const now = performance.now();
      if (now - last < ex().gap) return;
      last = now; addRep();
      pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 120);
    });
  }
  const hold = $('#hold');
  if (hold) {
    let t;
    const start = ev => { ev.preventDefault(); hold.classList.add('ing'); t = setTimeout(() => { W.locked = false; renderWorkout(); }, 1000); };
    const end = () => { hold.classList.remove('ing'); clearTimeout(t); };
    hold.addEventListener('pointerdown', start);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(k => hold.addEventListener(k, end));
  }
}

/* ================= 事件 ================= */
const actions = {
  tab: el => { view = el.dataset.v; if (view === 'pet') petCache = null; /* 進麻吉分頁一定拿最新的 */ render(); app.scrollTop = 0; },
  home: () => { view = 'home'; render(); },
  start: () => startWorkout(false),
  'start-mini': () => startWorkout(true),
  'go-now': () => startActive(),
  'rep-plus': () => addRep(1),
  'rep-minus': () => addRep(-1),
  'set-done': () => { if (W.count === 0 && ex().mode !== 'timer') { toast('一下都還沒做耶 🤨'); return; } completeSet(); },
  'rest-more': () => { W.t += 15; patch(); },
  'rest-skip': () => beginStep(),
  'skip-block': () => skipBlock(),
  quit: () => quitWorkout(),
  'quit-confirm': () => { modal(''); finishWorkout(true); },
  mclose: () => modal(''),
  'mclose-bg': (el, e) => { if (e.target === el) modal(''); },
  'cardio-open': () => modal(cardioSheet()),
  'cardio-save': el => saveCardio(el),
  'buy-freeze': () => {
    if (S.account) return buy('freeze');
    if (S.gems < 100) { toast('寶石不夠，去運動賺吧 💎'); return; }
    S.gems -= 100; S.freezes++; save(); render(); toast('買到一個連勝凍結 🧊');
  },
  notify: async () => {
    if (S.account) { if (await enablePush()) render(); return; }
    if (!('Notification' in window)) { toast('這個瀏覽器不支援通知，請改用行事曆提醒'); return; }
    const p = await Notification.requestPermission();
    S.settings.notify = p === 'granted'; save();
    if (p === 'granted') {
      await registerPeriodic();
      const reg = await navigator.serviceWorker?.ready;
      reg?.showNotification('麻吉健身', { body: '通知開好了！之後我會準時來情勒你 😏', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' });
    }
    render();
  },
  ics: () => downloadICS(),
  'test-voice': el => {
    Voice.unlock();
    if (el.dataset.persona) { S.settings.persona = el.dataset.persona; save(); render(); }
    const P = S.settings.persona, Lg = vLang();
    Voice.say([coachLine(Lg, P, 'intro', { name: S.profile?.name || '' }), '1', '2', coachLine(Lg, P, 'last3', { count: 3 })].join(' '), true, 0.5);
  },
  'test-sensor': async () => {
    const ok = await askMotionPermission();
    if (!ok) { toast('沒有動作感測器權限'); return; }
    let n = 0;
    const det = new RepDetector(EX.squat, () => { n++; beep(880, 80); Voice.say(String(n), true); }, null);
    det.start();
    toast('拿著手機做 5 秒深蹲試試看', 5000);
    setTimeout(() => { det.stop(); toast(n ? `偵測到 ${n} 下 👍` : '沒偵測到，試試調高靈敏度或確認權限'); }, 6000);
  },
  install: async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; render(); },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' }));
    a.download = `ilovefitness-${dstr()}.json`; a.click();
  },
  reset: () => {
    modal(`<div class="mascot shake">${mascot('cry')}</div><h2 class="center">你要把我們的回憶全部刪掉嗎？</h2>
      <p class="center mute small">連勝、經驗值、體重紀錄全部都會消失。</p>
      <button class="btn" data-act="mclose">不要，我手滑</button>
      <div class="center"><button class="link" style="color:#ff4b4b" data-act="reset-confirm">刪掉</button></div>`);
  },
  'reset-confirm': () => { localStorage.removeItem(KEY); location.reload(); },
};
for (const root of [app, $('#navbar')]) root.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el) actions[el.dataset.act]?.(el, e); });
$('#modal').addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  actions[el.dataset.act]?.(el, e);
});
// 有氧表單：點快速分鐘數會填進輸入框；改任何東西都更新預覽
$('#modal').addEventListener('input', e => {
  const f = $('#cardio'); if (!f || !f.contains(e.target)) return;
  if (e.target.name === 'quick') f.minutes.value = e.target.value;
  if (e.target.name === 'minutes') for (const q of f.querySelectorAll('[name=quick]')) q.checked = +q.value === +f.minutes.value;
  $('#cardiopv').innerHTML = cardioPreview(cardioForm());
});
app.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'onb') {
    S.profile = { name: f.name.trim(), height: +f.height || null, weight: +f.weight || null, goal: +f.goal || null, difficulty: +f.difficulty || 1, reminder: f.reminder || '20:00' };
    if (S.profile.weight) S.weights.push({ date: dstr(), kg: S.profile.weight });
    save(); view = 'home'; render();
    Voice.unlock(); coach('welcome');
  } else if (e.target.id === 'prof') {
    Object.assign(S.profile, { name: f.name.trim() || S.profile.name, height: +f.height || S.profile.height, goal: +f.goal || S.profile.goal, difficulty: +f.difficulty || S.profile.difficulty, reminder: f.reminder || S.profile.reminder });
    moodCache = null; save(); toast('已儲存 ✅');
    if (S.account) api('/me', { method: 'PATCH', body: { name: S.profile.name, profile: S.profile } }).then(r => applyUser(r.user)).catch(e => toast(e.message));
  } else if (e.target.id === 'wform') {
    const kg = +f.kg; if (!(kg > 20 && kg < 400)) return toast('這個數字怪怪的');
    const prev = S.weights.at(-1)?.kg;
    S.weights = S.weights.filter(w => w.date !== dstr()); S.weights.push({ date: dstr(), kg });
    save(); render();
    if (S.account) api('/weights', { method: 'POST', body: { today: dstr(), kg } }).then(r => { questsCache = null; applyUser(r.user); celebrate(r.badges); }).catch(() => {});
    else { const nb = localBadges(); if (nb.length) { save(); setTimeout(() => celebrate(nb), 1200); } }
    toast(prev == null ? '記好了！' : kg < prev ? `比上次少 ${(prev - kg).toFixed(1)} kg！麻吉超開心 🥳` : kg > prev ? `多了 ${(kg - prev).toFixed(1)} kg……今天多做一組吧 👀` : '持平，穩住！');
  }
});
app.addEventListener('change', async e => {
  const pk = e.target.dataset.push;
  if (pk) {
    try { const r = await api('/push/prefs', { method: 'POST', body: { [pk]: e.target.checked } }); applyUser(r.user); toast('已更新 ✅'); }
    catch (err) { e.target.checked = !e.target.checked; toast(err.message); }
    return;
  }
  if (e.target.name === 'difficulty') { const n = $('#lvnote'); if (n) n.textContent = levelInfo(+e.target.value).desc; return; }
  const vk = e.target.dataset.voice;
  if (vk) {
    const st = S.settings, v = e.target.value;
    if (vk === 'persona') st.persona = v;
    else if (vk === 'lang') { st.voiceLocale = LANGS[v].locales[0][0]; st.voiceURI = ''; }
    else if (vk === 'locale') { st.voiceLocale = v; st.voiceURI = ''; }
    else if (vk === 'uri') st.voiceURI = v;
    Voice.choose(); save(); render();
    Voice.unlock(); actions['test-voice']({ dataset: {} });
    return;
  }
  const k = e.target.dataset.set; if (!k) return;
  S.settings[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
  save(); if (e.target.type === 'range') render();
});

/* ================= 線上功能（Cloudflare 後端） ================= */
/* ---------- Web Push ---------- */
let pushSynced = false;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64ToBytes(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), c => c.charCodeAt(0));
}
/** 確保這支手機有訂閱並登記到伺服器 */
async function ensurePushSubscription(loud = false) {
  if (!S.account || !pushSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await api('/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (sub && S.pushKey && S.pushKey !== publicKey) { await sub.unsubscribe(); sub = null; } // 伺服器換了金鑰
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
    await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), tz: -new Date().getTimezoneOffset() } });
    S.pushKey = publicKey; S.pushEndpoint = sub.endpoint; save();
    return true;
  } catch (e) {
    console.warn('push subscribe', e);
    if (loud) toast('推播設定失敗：' + e.message, 3500);
    return false;
  }
}
async function enablePush() {
  if (!pushSupported()) {
    toast(isIOS() && !isStandalone() ? 'iPhone 要先「加入主畫面」，從主畫面打開才能收推播' : '這個瀏覽器不支援推播，可以改用行事曆提醒', 4000);
    return false;
  }
  const p = await Notification.requestPermission();
  S.settings.notify = p === 'granted'; save();
  if (p !== 'granted') { toast('通知權限沒開……麻吉找不到你了 😢', 3000); return false; }
  if (!(await ensurePushSubscription(true))) return false;
  try { await api('/push/test', { method: 'POST' }); toast('推播開好了！應該馬上會收到一則測試通知 🔔', 3500); }
  catch { toast('推播開好了 🔔'); }
  return true;
}
async function dropPushSubscription(tellServer = true) {
  try {
    const sub = await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription();
    if (sub) {
      if (tellServer) await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe();
    }
  } catch { /* 沒關係 */ }
  S.pushEndpoint = null; save();
}
function pushCard(notifState) {
  if (!S.account) return `<p class="small mute">通知狀態：${notifState}</p>
    <button class="btn blue" data-act="notify">開啟通知</button>
    <p class="small mute">登入後可以開<b>雲端推播</b>：被好友戳、連勝快斷、聯賽結算都會直接通知你，App 沒開也收得到。</p>`;
  const on = !!S.pushEndpoint && pushSupported() && Notification.permission === 'granted';
  const prefs = S.account.pushPrefs || { daily: true, social: true };
  if (!on) return `<p class="small mute">推播：${pushSupported() ? (Notification.permission === 'denied' ? '被封鎖了，請到瀏覽器 / 系統設定打開通知' : '這支手機還沒開') : (isIOS() && !isStandalone() ? 'iPhone 要先「加入主畫面」從主畫面打開' : '這個瀏覽器不支援')}</p>
    <button class="btn blue" data-act="notify">🔔 開啟推播</button>`;
  return `<p class="small"><b class="okc">🔔 這支手機已開啟推播</b></p>
    <div class="switch">每日提醒與「連勝快斷了」警告<input type="checkbox" data-push="daily" ${prefs.daily ? 'checked' : ''}></div>
    <div class="switch">好友戳我、加油、好友練完<input type="checkbox" data-push="social" ${prefs.social ? 'checked' : ''}></div>
    <p class="small mute">每日提醒會在上面設定的時間送出（依你手機的時區），22:00 還沒練而且有連勝會再警告一次。</p>
    <button class="btn ghost" data-act="push-test">送一則測試推播</button>`;
}

let backend = null;          // null=還不知道, true/false
let syncing = null;
let questsCache = null;
let inboxShown = false;
let leagueTab = 'league';

function applyUser(u) {
  if (!u) return;
  S.account = u;
  Object.assign(S, { xp: u.xp, gems: u.gems, freezes: u.freezes, streak: u.streak, bestStreak: u.bestStreak, lastDone: u.lastDone, lostStreak: u.lostStreak });
  const sp = Object.fromEntries(Object.entries(u.profile || {}).filter(([, v]) => v != null));
  S.profile = { difficulty: 1, reminder: '20:00', ...(S.profile || {}), ...sp, name: u.name };
  moodCache = null;
  save();
}

function syncAccount() {
  return (syncing ||= (async () => {
    try {
      const c = await config();
      backend = c.available;
      if (!backend) return;
      await flushOutbox();
      const r = await api(`/me?today=${dstr()}&tz=${-new Date().getTimezoneOffset()}`);
      applyUser(r.user);
      if (r.event) {
        event = r.event;
        if (r.event.type === 'frozen') r.event.dates.forEach(d => { S.history[d] = { ...(S.history[d] || {}), frozen: true }; });
      }
      S.unread = r.unread; S.pendingFriends = r.pendingFriends; save();
      if (!pushSynced || (S.pushEndpoint && !r.pushDevices)) { pushSynced = true; ensurePushSubscription(); }
      if (S.pendingAdd) {
        const code = S.pendingAdd; S.pendingAdd = null; save();
        try { const x = await api('/friends/request', { method: 'POST', body: { code } }); toast(x.status === 'accepted' ? `你和 ${x.name} 已經是好友了 🤝` : `已送出好友邀請給 ${x.name} 👋`); }
        catch (e) { toast(e.message); }
      }
      if (view === 'onboard' && S.profile) view = 'home';
      if (!W && ['home', 'pet', 'league', 'friends', 'shop'].includes(view)) render();
      if (r.badges?.length && !W && view !== 'finish') celebrate(r.badges);
      else if (r.unread && view === 'home' && !inboxShown && !W) showInbox();
    } catch (e) {
      if (e.status === 401) {
        if (S.account) { S.account = null; save(); if (!W && view !== 'finish') render(); }
        if (S.pendingAdd) toast('登入後就會自動加這位好友 👥', 3500);
      }
    } finally { syncing = null; }
  })());
}

async function submitWorkout(p) {
  if (!S.account) return null;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await api('/workouts', { method: 'POST', body: p });
      applyUser(r.user); questsCache = null;
      return r;
    } catch (e) {
      if (e.status === 409) continue;
      if (!e.status || e.status >= 500) { S.outbox.push(p); save(); toast('離線中，連上網路後會自動同步 ☁️'); }
      else toast(e.message);
      return null;
    }
  }
  return null;
}
async function flushOutbox() {
  while (S.outbox.length) {
    const it = S.outbox[0];
    try { await api(it.path || '/workouts', { method: 'POST', body: it.path ? it.body : it }); }
    catch (e) { if (!e.status || e.status >= 500 || e.status === 401 || e.status === 409) return; /* 其他 4xx（例如太舊）就丟掉 */ }
    S.outbox.shift(); save();
  }
}

async function onLoggedIn(r) {
  // 第一次登入：把訪客模式的進度帶上去（伺服器只接受一次）
  if (S.profile || S.xp) {
    try {
      await api('/me/import', { method: 'POST', body: { today: dstr(), state: {
        xp: S.xp, gems: S.gems, streak: S.streak, bestStreak: S.bestStreak, lastDone: S.lastDone, freezes: S.freezes,
        profile: S.profile, weights: S.weights, history: S.history } } });
    } catch { /* 沒關係 */ }
  }
  modal('');
  await syncAccount();
  toast(r.created ? '歡迎加入！麻吉會在雲端繼續盯著你 ☁️' : '歡迎回來 👋 麻吉等你很久了');
  if (view === 'onboard' && S.profile) view = 'home';
  render();
}

async function buy(item) {
  try {
    const r = await api('/shop/buy', { method: 'POST', body: { today: dstr(), item } });
    applyUser(r.user); petCache = null; fanfare(); toast('購買成功 ✨'); render();
  } catch (e) { toast(e.message); }
}

function ago(ts) {
  const m = Math.floor((Date.now() - ts) / 60000);
  return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`;
}
const MSG_ICON = { nudge: '👉', cheer: '👏', 'friend-request': '👋', friend: '🤝', 'friend-done': '💪', 'friend-streak': '🤝', league: '🏆', badge: '🏅' };
async function showInbox() {
  inboxShown = true;
  try {
    const r = await api('/inbox');
    const unread = r.messages.filter(m => !m.read);
    const nudged = unread.some(m => m.kind === 'nudge' || m.kind === 'friend-done');
    modal(`<div class="mascot ${nudged ? 'shake' : 'bounce'}">${mascot(nudged ? 'worried' : 'happy')}</div>
      <h2 class="center">🔔 ${unread.length ? `${unread.length} 則新訊息` : '訊息'}</h2>
      <div class="inbox">${r.messages.length ? r.messages.map(m => `<div class="msg ${m.read ? '' : 'new'}"><span>${MSG_ICON[m.kind] || '💬'}</span>
        <div class="grow">${esc(m.body)}<div class="small mute">${ago(m.created_at)}</div></div></div>`).join('') : '<p class="center mute">還沒有訊息</p>'}</div>
      <button class="btn" data-act="mclose">${nudged && !doneToday() ? '好啦我去運動' : '知道了'}</button>`);
    const n = unread.find(m => m.kind === 'nudge');
    if (n && vLang() === 'zh') Voice.say(n.body);
    if (unread.length) { await api('/inbox/read', { method: 'POST' }); S.unread = 0; save(); $('.bell .dot')?.remove(); }
  } catch (e) { toast(e.message); }
}

/* ---------- 首頁卡片 ---------- */
function onlineHomeTop() {
  const a = S.account;
  if (!a) return '';
  let h = '';
  if (a.canRepair && a.lostStreak) h += `<div class="card hot"><div class="row"><div style="font-size:36px">🩹</div>
    <div class="grow"><b>救回你的 ${a.lostStreak} 天連勝</b><div class="small mute">斷掉 2 天內還來得及……麻吉幫你保留著。</div></div>
    <button class="btn small orange" data-act="buy" data-item="repair">💎 350</button></div></div>`;
  const c = a.checkin;
  if (c) h += `<div class="card ${c.done ? '' : 'hot'}"><div class="row between"><h3>📅 每日簽到</h3><span class="small mute">連續 7 天送 🧊</span></div>
    <div class="ck">${a.checkinRewards.map((g, i) => {
      const d = i + 1, st = d < c.day || (c.done && d === c.day) ? 'got' : d === c.day ? 'now' : '';
      return `<div class="${st}"><b>${st === 'got' ? '✓' : d === 7 ? '🎁' : '💎'}</b><span>${g}${d === 7 ? '+🧊' : ''}</span></div>`; }).join('')}</div>
    ${c.done ? '<p class="small mute center" style="margin:6px 0 0">今天簽到過了，明天記得回來 👋</p>' : `<button class="btn blue" data-act="checkin">簽到領 💎 ${a.checkinRewards[c.day - 1]}</button>`}</div>`;
  return h;
}
function pushPrompt() {
  if (!S.account || S.pushEndpoint || localStorage.getItem('ilf-hide-push')) return '';
  if (pushSupported() && Notification.permission === 'denied') return '';
  const iosBrowser = isIOS() && !isStandalone();
  return `<div class="card hot"><div class="row"><div style="font-size:36px">🔔</div>
    <div class="grow"><b>開啟推播，讓麻吉找得到你</b><div class="small mute">${iosBrowser
      ? 'iPhone 要先用 Safari「分享 →加入主畫面」，再從主畫面打開才能收推播'
      : '被好友戳、連勝快斷、聯賽結算都會直接跳通知'}</div></div>
    ${iosBrowser ? '' : '<button class="btn small" data-act="notify">開啟</button>'}</div>
    <div class="center"><button class="link small" data-act="hide-push">之後再說</button></div></div>`;
}
function onlineHomeBottom() {
  if (S.account) return `${pushPrompt()}<div class="card" id="quests"><h3>🎯 每日任務</h3><p class="small mute">載入中…</p></div>`;
  if (backend === false) return '';
  return `<div class="card center"><b>🔓 登入 Google 解鎖更多</b>
    <p class="small mute">每日簽到・每日任務・好友互戳・每週聯賽・鑽石商店・麻吉造型・雲端備份</p>
    <button class="btn blue" data-act="tab" data-v="me">去登入</button></div>`;
}
async function loadQuests() {
  const el = $('#quests');
  if (!el || !S.account) return;
  try {
    if (!questsCache || questsCache.date !== dstr()) questsCache = { date: dstr(), ...(await api(`/quests?today=${dstr()}`)) };
  } catch { el.innerHTML = '<h3>🎯 每日任務</h3><p class="small mute">離線中，連上網路再看看</p>'; return; }
  const q = questsCache;
  el.innerHTML = `<div class="row between"><h3>🎯 每日任務</h3><span class="small mute">每天 0 點更新</span></div>
    ${q.quests.map(x => `<div class="quest"><span class="qi">${x.ico}</span>
      <div class="grow"><div>${esc(x.text)}</div><div class="prog thin"><i style="width:${(x.progress / x.goal) * 100}%"></i></div></div>
      ${x.claimed ? '<span class="tag g">已領</span>' : x.progress >= x.goal ? `<button class="btn small" data-act="claim" data-id="${x.id}">💎 ${x.gems}</button>` : `<span class="tag">${x.progress}/${x.goal}・💎${x.gems}</span>`}</div>`).join('')}
    <div class="chest">${q.chest.claimed ? '🎉 今天的寶箱開過了' : q.chest.ready
      ? `<button class="btn orange" data-act="claim" data-id="chest">🎁 開寶箱 💎 ${q.chest.gems}</button>`
      : `🎁 3 個任務都領完可以開寶箱（💎 ${q.chest.gems}）`}</div>`;
}

/* ---------- 共用 ---------- */
function loginWall(ico, title, desc) {
  if (backend === false) return `<div class="card center"><div style="font-size:50px">${ico}</div><h2>${title}</h2><p class="small mute">這個功能需要部署到 Cloudflare 才能使用。</p></div>`;
  return `<div class="card center"><div class="mascot bounce" style="margin:0 auto">${mascot('normal')}</div>
    <h2>${ico} ${title}</h2><p class="small mute">${desc}</p><div class="gbtn" id="gbtn-wall"></div></div>`;
}
async function mountGoogle(id) {
  const el = document.getElementById(id);
  if (!el || S.account) return;
  renderGoogleButton(el, onLoggedIn, e => toast(e.message));
  const c = await config();
  if (c.devLogin && !document.getElementById('devlogin-form')) {
    const f = document.createElement('form');
    f.id = 'devlogin-form'; f.className = 'row'; f.style.marginTop = '10px';
    f.innerHTML = '<input name="name" placeholder="開發測試帳號名字" required maxlength="20"><button class="btn small ghost">開發登入</button>';
    el.after(f);
  }
}
function rankRows(ms, L) {
  const n = ms.length;
  return `<div class="ranks">${ms.map(m => {
    let sep = '';
    if (L && m.rank === L.promote + 1) sep = '<div class="zone up">⬆ 以上升級 ⬆</div>';
    if (L?.demoteEnabled && m.rank === n - L.demote + 1) sep += '<div class="zone down">⬇ 以下降級 ⬇</div>';
    return sep + `<div class="rk ${m.me ? 'me' : ''}"><b class="no t${m.rank}">${m.rank}</b><span class="mini">${mascot(m.xp > 0 ? 'happy' : 'sad', m.cosmetics)}</span>
      <div class="grow"><b>${esc(m.name)}</b>${m.me ? ' <span class="tag">你</span>' : ''}<div class="small mute">🔥 ${m.streak}</div></div><b>${m.xp} XP</b></div>`;
  }).join('')}</div>`;
}

/* ---------- 聯賽 ---------- */
function vLeague() {
  if (!S.account) return topbar() + loginWall('🏆', '每週聯賽', '和同段位的 30 個人比這週的經驗值。前 7 名升級、最後 5 名降級，前三名有鑽石。從青銅一路爬到鑽石聯賽！');
  return `${topbar()}<div class="seg2"><button data-act="lgtab" data-t="league" class="${leagueTab === 'league' ? 'on' : ''}">聯賽</button>
    <button data-act="lgtab" data-t="friends" class="${leagueTab === 'friends' ? 'on' : ''}">好友排行</button></div>
    <div id="lg"><p class="center mute">載入中…</p></div>`;
}
async function loadLeague() {
  const el = $('#lg');
  if (!el) return;
  try {
    if (leagueTab === 'friends') {
      const r = await api('/leaderboard/friends');
      el.innerHTML = '<p class="small mute center">本週經驗值・每週一 0 點重置</p>' + rankRows(r.members);
      return;
    }
    const L = await api('/league');
    const left = Math.max(0, L.endsAt - Date.now()), d = Math.floor(left / 864e5), hh = Math.floor((left % 864e5) / 36e5);
    let h = `<div class="tiers">${L.tiers.map((t, i) => `<span class="${i === L.tier ? 'on' : i < L.tier ? 'past' : ''}" title="${t.name}">${t.icon}</span>`).join('')}</div>
      <h2 class="center">${L.tierIcon} ${L.tierName}聯賽</h2>
      <p class="center small mute">還剩 ${d} 天 ${hh} 小時・前 ${L.promote} 名升級${L.demoteEnabled ? `・後 ${L.demote} 名降級` : ''}・前三名 💎 ${L.rewards.join(' / ')}</p>`;
    h += L.joined ? rankRows(L.members, L)
      : `<div class="card center"><div class="mascot shake" style="margin:0 auto">${mascot('worried')}</div><b>你這週還沒上榜</b>
         <p class="small mute">完成一次訓練就會自動加入本週聯賽。別人已經在練了喔……</p><button class="btn" data-act="tab" data-v="home">去運動</button></div>`;
    el.innerHTML = h;
  } catch (e) { el.innerHTML = `<p class="center mute">${esc(e.message)}</p>`; }
}

/* ---------- 好友 ---------- */
function vFriends() {
  if (!S.account) return topbar() + loginWall('👥', '好友互相監督', '加好友後可以看誰今天還沒動、互戳、加油。兩個人同一天都有運動，還會累積好友連勝！');
  return `${topbar()}<div id="fr"><p class="center mute">載入中…</p></div>`;
}
async function loadFriends() {
  const el = $('#fr');
  if (!el) return;
  try {
    const r = await api(`/friends?today=${dstr()}`);
    S.pendingFriends = r.incoming.length; save();
    el.innerHTML = `<div class="card"><div class="row between"><div><div class="small mute">我的好友代碼</div><div class="code">${r.friendCode}</div></div>
        <button class="btn small blue" data-act="share-code" data-code="${r.friendCode}">📤 邀請朋友</button></div>
        <form id="addf" class="row" style="margin-top:12px"><input name="code" placeholder="輸入朋友的代碼" maxlength="6" autocapitalize="characters" autocomplete="off" required><button class="btn small">加好友</button></form></div>
      ${r.incoming.length ? `<div class="card hot"><h3>好友邀請</h3>${r.incoming.map(f => `<div class="fr"><span class="mini">${mascot('happy', f.cosmetics)}</span>
        <div class="grow"><b>${esc(f.name)}</b></div><button class="btn small" data-act="respond" data-id="${f.id}" data-ok="1">接受</button>
        <button class="btn small ghost" data-act="respond" data-id="${f.id}">略過</button></div>`).join('')}</div>` : ''}
      <div class="card"><h3>好友（${r.friends.length}）</h3>
      ${r.friends.length ? r.friends.map(f => `<div class="fr"><span class="mini">${mascot(f.doneToday ? 'happy' : 'sad', f.cosmetics)}</span>
        <div class="grow" data-act="friend-menu" data-id="${f.id}" data-name="${esc(f.name)}"><b>${esc(f.name)}</b> <span class="small">${f.tierIcon} Lv.${f.level}</span>
          <div class="small ${f.doneToday ? 'okc' : 'warnc'}">${f.doneToday ? '✅ 今天練完了' : '😴 今天還沒動'}・🔥${f.streak}${f.friendStreak ? `・🤝 好友連勝 ${f.friendStreak}` : ''}</div></div>
        ${f.doneToday
          ? `<button class="btn small ${f.cheered ? 'ghost' : 'orange'}" data-act="poke" data-kind="cheer" data-id="${f.id}" ${f.cheered ? 'disabled' : ''}>${f.cheered ? '已加油' : '👏 加油'}</button>`
          : `<button class="btn small ${f.nudged ? 'ghost' : 'red'}" data-act="poke" data-kind="nudge" data-id="${f.id}" ${f.nudged ? 'disabled' : ''}>${f.nudged ? '已戳' : '👉 戳他'}</button>`}</div>`).join('')
        : '<p class="small mute">還沒有好友。把代碼分享出去，找人一起被麻吉情勒吧！</p>'}</div>
      ${r.outgoing.length ? `<p class="small mute center">等待回覆：${r.outgoing.map(f => esc(f.name)).join('、')}</p>` : ''}`;
    if (S.pendingFriends === 0) $('nav.tabs .dot')?.remove();
  } catch (e) { el.innerHTML = `<p class="center mute">${esc(e.message)}</p>`; }
}

/* ---------- 商店 ---------- */
function vShop() {
  if (!S.account) return topbar() + loginWall('💎', '鑽石商店', '用運動、簽到、任務、聯賽賺來的鑽石，買連勝凍結、連勝修復、雙倍經驗券，還有麻吉的新造型！');
  return `${topbar()}<div class="card center"><div class="mascot bounce" style="margin:0 auto">${mascot('happy')}</div>
    <h2>💎 ${S.gems}</h2><p class="small mute">運動、簽到、任務、聯賽前三名都能賺鑽石</p></div><div id="shop"><p class="center mute">載入中…</p></div>`;
}
async function loadShop() {
  const el = $('#shop');
  if (!el) return;
  try {
    const r = await api(`/shop?today=${dstr()}`);
    applyUser(r.user);
    const cos = S.account.cosmetics || {};
    const item = i => {
      let btn;
      if (i.slot && i.owned) {
        const on = cos[i.slot] === i.value;
        btn = `<button class="btn small ${on ? 'ghost' : 'blue'}" data-act="equip" data-slot="${i.slot}" data-value="${on ? (i.slot === 'band' ? 'red' : '') : i.value}">${on ? '卸下' : '裝備'}</button>`;
      } else btn = `<button class="btn small" data-act="buy" data-item="${i.id}" ${i.available && S.gems >= i.price ? '' : 'disabled'}>💎 ${i.price}</button>`;
      const extra = i.id === 'freeze' ? `（目前 ${S.freezes}/2）` : i.id === 'boost' && S.account.xpBoost ? `（剩 ${S.account.xpBoost} 張）` : i.id === 'repair' && !i.available ? '（目前沒有斷掉的連勝）' : '';
      return `<div class="shopi"><span class="si">${i.ico}</span><div class="grow"><b>${i.name}</b><div class="small mute">${i.desc}${extra}</div></div>${btn}</div>`;
    };
    el.innerHTML = `<div class="card"><h3>道具</h3>${r.items.filter(i => !i.slot).map(item).join('')}</div>
      <div class="card"><h3>麻吉造型</h3>${r.items.filter(i => i.slot).map(item).join('')}</div>`;
  } catch (e) { el.innerHTML = `<p class="center mute">${esc(e.message)}</p>`; }
}

/* ---------- 成就徽章 ---------- */
function localStats() {
  const days = Object.values(S.history);
  const sum = f => days.reduce((a, h) => a + (+f(h) || 0), 0);
  const ws = S.weights, first = ws[0]?.kg;
  return {
    workouts: sum(h => h.sessions), reps: sum(h => Object.values(h.reps || {}).reduce((a, b) => a + b, 0)),
    squat: sum(h => h.reps?.squat), pushup: sum(h => h.reps?.pushup), plank: sum(h => h.reps?.plank),
    early: sum(h => h.early), night: sum(h => h.night), mini: sum(h => h.mini),
    bestStreak: Math.max(S.bestStreak, S.streak), level: levelOf(S.xp), weighDays: ws.length,
    lostKg: first ? Math.round((first - Math.min(...ws.map(w => w.kg))) * 10) / 10 : 0,
  };
}
const ONLINE_ONLY = new Set(BADGES.filter(b => b.online).map(b => b.id));
/** 訪客模式：在手機上判定徽章並發鑽石 */
function localBadges() {
  const nb = evaluate(localStats(), S.badges).filter(b => !ONLINE_ONLY.has(b.id));
  for (const b of nb) { S.badges.push(b.key); S.gems += b.gems; }
  return nb;
}
const localWall = () => ({ badges: progress(localStats(), S.badges, { online: false }), count: S.badges.length, guest: true });
let wallCache = null;
const badgeChip = b => `<div class="bchip"><span class="medal c${b.color}">${b.ico}</span><div><b>${esc(b.name)}・${b.tierName}</b><div class="small mute">${esc(b.desc)}・💎 +${b.gems}</div></div></div>`;
function badgeGrid(w) {
  if (!w) return '<p class="small mute">載入中…</p>';
  wallCache = w;
  const total = BADGES.filter(b => !w.guest || !b.online).reduce((a, b) => a + b.goals.length, 0);
  const got = w.badges.reduce((a, b) => a + b.level, 0);
  return `<p class="small mute">已收集 ${got} / ${total}・點徽章看下一階${w.guest ? '・登入解鎖好友、聯賽等更多徽章' : ''}</p>
    <div class="bgrid">${w.badges.map(b => `<button class="bdg ${b.level ? '' : 'locked'}" data-act="badge" data-id="${b.id}">
      <span class="medal c${b.color}">${b.ico}</span><b>${esc(b.name)}</b>
      <span class="pips">${Array.from({ length: b.levels }, (_, i) => `<i class="${i < b.level ? 'on' : ''}"></i>`).join('')}</span>
      <span class="prog thin"><i style="width:${b.frac * 100}%"></i></span></button>`).join('')}</div>`;
}
async function loadBadges() {
  const el = $('#badges');
  if (!el || !S.account) return;
  try {
    const r = await api('/achievements');
    if (r.fresh?.length) { applyUser({ ...S.account, gems: r.gems }); celebrate(r.fresh); }
    el.innerHTML = `<h2>🏅 成就徽章</h2>${badgeGrid(r)}`;
  } catch { el.innerHTML = '<h2>🏅 成就徽章</h2><p class="small mute">離線中，連上網路再看看</p>'; }
}
/** 解鎖慶祝 */
function celebrate(list) {
  if (!list?.length || W) return;
  fanfare(); confetti(30); buzz([80, 40, 80, 40, 160]);
  const b = list[0];
  modal(`<div class="center"><div class="bigmedal medal c${b.color} pop">${b.ico}</div>
    <h2>解鎖新徽章！</h2></div>
    <div class="newb">${list.map(badgeChip).join('')}</div>
    <p class="center small mute">共獲得 💎 ${list.reduce((a, x) => a + x.gems, 0)}</p>
    <button class="btn" data-act="mclose">太讚了 💪</button>`);
  if (vLang() === 'zh') Voice.say(`恭喜！解鎖${list.length > 1 ? `${list.length}個` : ''}新徽章：${b.name}，${b.tierName}牌！`, false, 1);
  else coach('badge', { badge: b.name }, false, 1);
  if (view !== 'workout') { const top = $('.topbar .gem'); if (top) top.textContent = `💎 ${S.gems}`; }
}

/* ---------- iPhone 健康 App（小米體重計） ---------- */
let healthToken = null, healthState = null;
const healthUrl = () => `${location.origin}/api/health/import?text=1`;
function healthCard() {
  if (!S.account) return '';
  return `<div class="card" id="health"><h2>🍎 iPhone 健康 App 同步</h2><p class="small mute">載入中…</p></div>`;
}
function healthBody() {
  const h = healthState || {};
  const last = h.lastImport ? `最近同步：${h.lastImport.date} ${h.lastImport.kg} kg${h.lastImport.bodyFat != null ? `・體脂 ${h.lastImport.bodyFat}%` : ''}` : '還沒有同步過';
  const intro = `<p class="small">小米體重計 → <b>Zepp Life / 小米運動健康</b> → <b>Apple 健康</b> → <b>iOS 捷徑</b> → 麻吉。<br>
    網頁 App 不能直接讀 HealthKit，所以用一個捷徑每天把體重送過來，設好之後量完體重就會自動同步。</p>`;
  if (!h.hasToken && !healthToken) return `${intro}<button class="btn blue" data-act="health-token">🔑 產生捷徑金鑰</button>`;
  const steps = `<ol class="steps small">
    <li>Zepp Life：我的 → 第三方接入 → <b>Apple 健康</b> 打開（小米運動健康：設定 → 資料共享 → Apple 健康）。</li>
    <li>打開「<b>捷徑</b>」App → ＋ 新增捷徑。</li>
    <li>加入「<b>尋找健康樣本</b>」：類型「體重」、排序「開始日期・最新到最舊」、限制 <b>1</b> 筆。<br><span class="mute">（想同步體脂再加一個「體脂肪百分比」）</span></li>
    <li>加入「<b>取得 URL 內容</b>」：網址貼上下面的網址，方法 <b>POST</b>；<br>標頭 <code>Authorization</code> ＝ <code>Bearer 你的金鑰</code>；<br>要求本文選 <b>JSON</b>：<code>weight</code> ＝ 健康樣本、<code>date</code> ＝ 健康樣本的「開始日期」、<code>bodyFat</code> ＝ 體脂樣本（選填）。</li>
    <li>加入「<b>顯示通知</b>」，內容選「URL 的內容」，就能看到麻吉的回覆。</li>
    <li>自動化 → 個人自動化 → <b>App</b> → 選 Zepp Life →「已關閉」→ 執行這個捷徑，關掉「執行前先詢問」。量完體重關掉 App 就同步了。</li></ol>`;
  return `${intro}<p class="small"><b class="okc">${esc(last)}</b>${h.lastUsed ? `<br><span class="mute">捷徑上次連線 ${ago(h.lastUsed)}</span>` : ''}</p>
    <label class="f">網址</label><div class="copy"><code>${esc(healthUrl())}</code><button class="btn small ghost" data-act="copy" data-text="${esc(healthUrl())}">複製</button></div>
    <label class="f">金鑰</label>${healthToken
      ? `<div class="copy"><code>Bearer ${esc(healthToken)}</code><button class="btn small ghost" data-act="copy" data-text="Bearer ${esc(healthToken)}">複製</button></div>
         <p class="small warnc">⚠️ 金鑰只會顯示這一次，請現在貼到捷徑裡。不要分享給別人。</p>`
      : `<p class="small mute">金鑰已經建立（為了安全不再顯示）。忘記了就重新產生，舊的會失效。</p>`}
    <details><summary class="small"><b>📱 捷徑設定步驟</b></summary>${steps}</details>
    <div class="row" style="margin-top:10px"><button class="btn small ghost" data-act="health-token">🔄 重新產生金鑰</button>
    <button class="btn small ghost" data-act="health-revoke" style="color:#ff4b4b">停用</button></div>`;
}
async function loadHealth() {
  const el = $('#health');
  if (!el || !S.account) return;
  try { healthState = await api('/health/status'); } catch { /* 離線就用上次的 */ }
  el.innerHTML = `<h2>🍎 iPhone 健康 App 同步</h2>${healthBody()}`;
}

/* ---------- 我的 ---------- */
function vMe() { return `${topbar()}${accountCard()}<div class="card" id="badges"><h2>🏅 成就徽章</h2>${badgeGrid(S.account ? null : localWall())}</div>${vStats()}${healthCard()}${vSettings()}`; }
function accountCard() {
  const a = S.account;
  if (a) return `<div class="card"><div class="row">${a.avatar ? `<img class="avatar" src="${esc(a.avatar)}" referrerpolicy="no-referrer" alt="">` : `<span class="mini">${mascot('happy')}</span>`}
      <div class="grow"><b>${esc(a.name)}</b><div class="small mute">${esc(a.email || '')}</div>
      <div class="small">${a.tierIcon} ${a.tierName}聯賽・好友代碼 <b>${a.friendCode}</b></div></div></div>
      <div class="row" style="margin-top:12px"><button class="btn small ghost" data-act="logout">登出</button>
      <button class="btn small ghost" data-act="delete-account" style="color:#ff4b4b">刪除帳號</button></div></div>`;
  if (backend === false) return '';
  return `<div class="card center"><h2>☁️ 登入同步</h2>
    <p class="small mute">用 Google 登入後進度會存到雲端，還能加好友、參加聯賽、每日簽到、逛商店。現在手機上的進度會一起帶上去。</p>
    <div class="gbtn" id="gbtn-me"></div></div>`;
}
async function mergeHistory() {
  if (!S.account) return;
  try {
    const [r, cr] = await Promise.all([api(`/history?today=${dstr()}&days=120`), api(`/cardio?today=${dstr()}`).catch(() => null)]);
    let changed = false;
    // 有氧紀錄以伺服器為準（換手機也看得到）
    if (cr) { const keep = S.cardio.filter(e => S.outbox.some(o => o.body?.cid === e.cid)); S.cardio = [...keep, ...cr.entries].slice(0, 60); changed = true; }
    for (const [d, h] of Object.entries(r.days)) {
      const cur = S.history[d] || {};
      if ((cur.sessions || 0) < h.sessions || (cur.long || 0) < (h.long || 0) || (cur.cardio || 0) < (h.cardio || 0)) {
        S.history[d] = { ...cur, sessions: Math.max(cur.sessions || 0, h.sessions), xp: Math.max(cur.xp || 0, h.xp), long: Math.max(cur.long || 0, h.long || 0), minutes: Math.max(cur.minutes || 0, h.minutes || 0), cardio: Math.max(cur.cardio || 0, h.cardio || 0) };
        changed = true;
      }
    }
    for (const w of r.weights) {
      const cur = S.weights.find(x => x.date === w.date);
      if (!cur) { S.weights.push(w); changed = true; }
      else if (cur.kg !== w.kg || (cur.bodyFat ?? null) !== (w.bodyFat ?? null)) { Object.assign(cur, w); changed = true; }
    }
    if (changed) {
      S.weights.sort((a, b) => a.date.localeCompare(b.date)); save();
      if (view === 'me' && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) render();
      else if (view === 'home') { const el = $('#w333'); if (el) el.outerHTML = card333(dstr()); }
    }
  } catch { /* 離線 */ }
}

/* ---------- 養麻吉 ---------- */
// 訪客：存在手機上（S.pets / S.inv）；登入後以伺服器為準（petCache）
let petCache = null;
const INV0 = { kibble: 0, protein: 0, shard: 0 };
function localPets() {
  if (!S.pets?.list?.length) {
    const p = newPet('jiji', 'p' + Date.now().toString(36), dstr(), { xp: 120, full: 70 });
    S.pets = { active: p.id, list: [p] };
  }
  return S.pets;
}
/** 統一的資料：{active, pets:[{...pet, status}], inventory, max, shardsPerEgg}；登入後還沒載入回傳 null */
function petsNow() {
  if (S.account) return petCache && petCache.date === dstr() ? petCache : null;
  const P = localPets(), today = dstr();
  return { active: P.active, max: MAX_PETS, shardsPerEgg: SHARDS_PER_EGG, inventory: { ...INV0, ...S.inv },
    pets: P.list.map(p => ({ ...p, status: petStatus(p, today, S.lastDone) })) };
}
function setPetCache(r) {
  petCache = { date: dstr(), active: r.active, pets: r.pets, inventory: r.inventory, max: r.max, shardsPerEgg: r.shardsPerEgg };
  if (r.user) applyUser(r.user);
}
async function loadPets(force = false) {
  if (!S.account) return petsNow();
  if (!force && petsNow()) return petCache;
  try { setPetCache(await api(`/pets?today=${dstr()}`)); } catch (e) { toast(e.message); }
  return petsNow();
}
const activePet = D => D?.pets.find(p => p.id === D.active) || D?.pets[0];
const dropText = d => Object.entries(d || {}).filter(([, v]) => v > 0)
  .map(([k, v]) => `${k === 'shard' ? SHARD.ico : FOODS[k].ico}×${v}`).join(' ');
/** 本機掉落＋出戰麻吉記錄（訪客） */
function localWorkoutPets(reps, mini) {
  const today = dstr(), P = localPets(), drops = dropsFor(mini ? 'mini' : 'workout');
  S.inv = addItems(S.inv, drops);
  const i = P.list.findIndex(p => p.id === P.active);
  // S.lastDone 已經被更新成今天，用練之前的狀態判斷有沒有離家出走
  const w = onWorkout(P.list[i], reps, today, lastDoneBefore);
  P.list[i] = w.pet;
  return { drops, petBack: w.back };
}
let lastDoneBefore = null;

function petScene(cos) { return cos?.scene ? `scene scene-${esc(cos.scene)}` : 'scene'; }
function petHomeCard() {
  const D = petsNow(), p = activePet(D);
  if (!p) return '';
  const st = p.status;
  if (!['hungry', 'asleep', 'away'].includes(st.mood)) return '';
  const msg = { hungry: `${esc(p.name)}肚子餓了（飽足度 ${st.full}）`, asleep: `${esc(p.name)}餓到睡著了 😴`, away: `${esc(p.name)}離家出走了 💔` }[st.mood];
  const sub = st.mood === 'away' ? '去練一次，牠聞到汗味就會回來' : D.inventory.kibble + D.inventory.protein > 0 ? '你包包裡有食物，快去餵牠' : '練完會掉 🍙 飯糰，帶回來餵牠';
  return `<div class="card hot"><div class="row"><div class="mascot mini">${mascot(st.mood === 'away' ? 'sad' : 'worried', S.account?.cosmetics, petLook(p, dstr(), S.lastDone))}</div>
    <div class="grow"><b>${msg}</b><div class="small mute">${sub}</div></div>
    <button class="btn small orange" data-act="tab" data-v="pet">去看看</button></div></div>`;
}

function vPet() {
  const D = petsNow();
  if (!D) return `${topbar()}<div id="petpage"><p class="center mute">載入中…</p></div>`;
  return `${topbar()}<div id="petpage">${petPage(D)}</div>`;
}
const PET_MOOD = { happy: 'happy', normal: 'normal', hungry: 'worried', asleep: 'sad', away: 'cry' };
function petPage(D) {
  const p = activePet(D), st = p.status, sp = SPECIES[p.species], today = dstr();
  const cos = S.account?.cosmetics || {};
  const look = petLook(p, today, S.lastDone);
  const inv = D.inventory;
  const line = pick(PET_LINES[st.mood]);
  const stageBar = st.next == null ? `<span class="tag g">${BRANCHES[st.branch]?.ico || ''} ${BRANCHES[st.branch]?.name || ''}・成年</span>`
    : `<div class="prog"><i style="width:${clamp(st.frac, 0, 1) * 100}%"></i></div><div class="small mute">成長 ${p.xp} / ${st.next}（下一階段：${STAGES[st.stage + 1].name}）</div>`;
  const food = k => { const f = FOODS[k];
    return `<button class="food" data-act="pet-feed" data-food="${k}" ${inv[k] > 0 && st.mood !== 'away' && st.full < 100 ? '' : 'disabled'}>
      <span class="fi">${f.ico}</span><b>${f.name}</b><small>×${inv[k] || 0}・飽足+${f.full}</small></button>`; };
  const canHatch = inv.shard >= D.shardsPerEgg && D.pets.length < D.max;
  return `<div class="card pethero ${petScene(cos)}">
      <div class="mascot big ${st.mood === 'away' ? 'gone' : moodAnim[PET_MOOD[st.mood]]}" style="--s:${st.scale}">${st.mood === 'away' ? '<div class="note">📝</div>' : mascot(PET_MOOD[st.mood], cos, look)}</div>
    </div>
    <div class="card">
      <div class="row between"><h2 class="pname">${esc(p.name)}</h2><button class="link small" data-act="pet-rename">改名</button></div>
      <div class="row wrap"><span class="tag">${esc(sp.name)}</span><span class="tag r${sp.rare}">${RARITY[sp.rare]}</span><span class="tag o">${st.stageName}</span></div>
      <div class="bubble pet">${esc(line)}</div>
      <div class="bar"><span>🍖 飽足度</span><div class="prog ${st.full < 30 ? 'red' : ''}"><i style="width:${st.full}%"></i></div><b>${st.full}</b></div>
      ${stageBar}
      ${st.stage === STAGES.length - 1 ? '' : `<p class="small mute">長大後會依你最常練的動作變身：👟 飛毛腿 ${p.reps?.leg || 0}・🦸 大力士 ${p.reps?.chest || 0}・🥇 鐵肚皮 ${p.reps?.core || 0}</p>`}
    </div>
    <div class="card"><h3>🎒 背包</h3>
      <div class="foods">${food('kibble')}${food('protein')}</div>
      <p class="small mute">${st.mood === 'away' ? '牠離家出走了，先去練一次把牠找回來。' : '一般訓練掉 2~3 個 🍙，有機會掉 🥤 和 🧩。商店也買得到 🥤。'}</p>
    </div>
    <div class="card"><div class="row between"><h3>🥚 孵蛋</h3><span class="small mute">${D.pets.length}/${D.max} 隻</span></div>
      <div class="row"><div class="grow"><div class="prog gold"><i style="width:${Math.min(1, inv.shard / D.shardsPerEgg) * 100}%"></i></div>
        <div class="small mute">${SHARD.ico} 蛋碎片 ${inv.shard} / ${D.shardsPerEgg}（訓練、寶箱、第 7 天簽到、解鎖徽章都會掉）</div></div>
        <button class="btn small" data-act="pet-hatch" ${canHatch ? '' : 'disabled'}>孵蛋</button></div>
    </div>
    <div class="card"><h3>📖 我的麻吉</h3><div class="pets">${D.pets.map(q => {
      const qs = q.status, on = q.id === D.active;
      return `<button class="petc ${on ? 'on' : ''}" data-act="pet-active" data-id="${esc(q.id)}" aria-pressed="${on}">
        <div class="mascot tiny">${mascot(PET_MOOD[qs.mood] || 'normal', null, petLook(q, today, S.lastDone))}</div>
        <b>${esc(q.name)}</b><small>${qs.stageName}${on ? '・出戰中' : ''}</small></button>`; }).join('')}
      ${Object.keys(SPECIES).filter(k => !D.pets.some(q => q.species === k)).map(k => `<div class="petc unknown"><div class="mascot tiny">?</div><b>？？？</b><small>${RARITY[SPECIES[k].rare]}</small></div>`).join('')}
    </div><p class="small mute">點一下換成出戰的麻吉。出戰中的麻吉會記下你練了哪些部位。</p></div>
    ${wardrobe(cos)}`;
}
function wardrobe(cos) {
  if (!S.account) return `<div class="card center"><b>👕 衣服和佈景</b><p class="small mute">登入後可以用 💎 在商店買背心、帽T、球衣和健身房、海邊、夜市、太空等佈景</p>
    <button class="btn blue small" data-act="tab" data-v="me">去登入</button></div>`;
  return `<div class="card"><div class="row between"><h3>👕 衣櫃</h3><button class="link small" data-act="tab" data-v="shop">去商店買</button></div><div id="wardrobe"><p class="small mute">載入中…</p></div></div>`;
}
async function loadWardrobe() {
  const el = $('#wardrobe');
  if (!el) return;
  try {
    const r = await api(`/shop?today=${dstr()}`);
    const cos = S.account.cosmetics || {};
    const own = r.items.filter(i => i.slot && i.owned);
    el.innerHTML = own.length ? `<div class="chips">${own.map(i => { const on = cos[i.slot] === i.value;
      return `<button class="chip ${on ? 'on' : ''}" data-act="equip" data-slot="${i.slot}" data-value="${on ? (i.slot === 'band' ? 'red' : '') : i.value}">${i.ico} ${esc(i.name)}</button>`; }).join('')}</div>`
      : '<p class="small mute">還沒有衣服或佈景，去商店逛逛吧</p>';
  } catch (e) { el.innerHTML = `<p class="small mute">${esc(e.message)}</p>`; }
}
async function petDo(path, body, local) {
  if (!S.account) {
    const out = local();
    if (out?.error) { toast(out.error); return null; }
    save(); render(); return out || {};
  }
  try { const r = await api(`/pets/${path}`, { method: 'POST', body: { today: dstr(), ...body } }); setPetCache(r); render(); return r; }
  catch (e) { toast(e.message); return null; }
}
function grewUp(stage, name) {
  confetti(40); fanfare();
  const s = STAGES[stage];
  modal(`<div class="center"><div class="mascot bounce" style="margin:0 auto">${mascot('happy')}</div>
    <h2>${esc(name)} 長大了！</h2><p>進入「${s.name}」階段 ✨</p>
    ${stage === STAGES.length - 1 ? `<p class="small mute">依照你帶牠練的部位，變身成「${BRANCHES[activePet(petsNow()).status.branch]?.name || ''}」！</p>` : ''}</div>
    <button class="btn" data-act="mclose">太好了</button>`);
}
Object.assign(actions, {
  'pet-feed': async el => {
    const food = el.dataset.food, D = petsNow(), p = activePet(D);
    const r = await petDo('feed', { pet: p.id, food }, () => {
      const inv = { ...INV0, ...S.inv };
      if (!(inv[food] > 0)) return { error: `${FOODS[food].name}吃完了，去運動賺吧` };
      const P = localPets(), i = P.list.findIndex(x => x.id === p.id);
      const out = feed(P.list[i], food, dstr(), S.lastDone);
      if (out.error) return out;
      P.list[i] = out.pet; S.inv = { ...inv, [food]: inv[food] - 1 };
      return out;
    });
    if (!r) return;
    buzz(30); beep(990, 80);
    if (r.grew) grewUp(r.stage, p.name); else toast(`${FOODS[food].ico} 好吃！飽足度 +${FOODS[food].full}`);
  },
  'pet-hatch': async () => {
    const r = await petDo('hatch', {}, () => {
      const inv = { ...INV0, ...S.inv }, P = localPets();
      if (inv.shard < SHARDS_PER_EGG) return { error: `要 ${SHARDS_PER_EGG} 片蛋碎片才能孵蛋` };
      if (P.list.length >= MAX_PETS) return { error: `最多養 ${MAX_PETS} 隻` };
      const sp = hatchSpecies(P.list.map(x => x.species));
      const p = newPet(sp, 'p' + Date.now().toString(36), dstr());
      P.list.push(p); P.active = p.id; S.inv = { ...inv, shard: inv.shard - SHARDS_PER_EGG };
      return { hatched: p.id };
    });
    if (!r) return;
    const p = petsNow()?.pets.find(x => x.id === r.hatched);
    if (!p) return;
    confetti(50); fanfare();
    modal(`<div class="center"><div class="mascot shake" style="margin:0 auto">${mascot('happy', null, { species: p.species, stage: 0 })}</div>
      <h2>得到一顆${esc(SPECIES[p.species].name)}的蛋！</h2><p class="small mute">${RARITY[SPECIES[p.species].rare]}品種。餵牠吃東西，成長值到 20 就會孵出來。牠已經換成出戰的麻吉了。</p></div>
      <button class="btn" data-act="mclose">好期待</button>`);
  },
  'pet-active': el => petDo('active', { pet: el.dataset.id }, () => { localPets().active = el.dataset.id; }),
  'pet-rename': () => {
    const p = activePet(petsNow());
    const name = prompt('幫麻吉取個名字（最多 12 個字）', p.name);
    if (name == null) return;
    const n = name.trim().slice(0, 12);
    if (!n) return toast('名字不能空白');
    petDo('rename', { pet: p.id, name: n }, () => { localPets().list.find(x => x.id === p.id).name = n; });
  },
});

const afterRender = {
  onboard: () => mountGoogle('gbtn-onb'),
  home: () => { loadQuests(); if (S.account && !mergeHistory.done) { mergeHistory.done = true; mergeHistory(); } if (S.account && !petsNow()) loadPets().then(() => { const el = $('#pethome'); if (el && view === 'home') el.innerHTML = petHomeCard(); }); },
  league: () => (S.account ? loadLeague() : mountGoogle('gbtn-wall')),
  friends: () => (S.account ? loadFriends() : mountGoogle('gbtn-wall')),
  shop: () => (S.account ? loadShop() : mountGoogle('gbtn-wall')),
  pet: async () => { if (S.account) { const had = petsNow(); await loadPets(); if (view !== 'pet') return; if (!had) render(); else loadWardrobe(); } },
  me: () => { drawWeightChart(); mountGoogle('gbtn-me'); loadBadges(); loadHealth(); if (!mergeHistory.done) { mergeHistory.done = true; mergeHistory(); } },
};

Object.assign(actions, {
  inbox: () => showInbox(),
  badge: el => {
    const b = BADGES.find(x => x.id === el.dataset.id);
    const st = wallCache?.badges.find(x => x.id === b.id);
    modal(`<div class="center"><div class="bigmedal medal c${st?.color ?? -1}">${b.ico}</div><h2>${esc(b.name)}</h2>
      <p class="small mute">目前：${st?.value ?? 0}</p></div>
      <div class="tierlist">${b.goals.map((g, i) => { const info = badgeInfo(`${b.id}:${g}`); const ok = i < (st?.level || 0);
        return `<div class="${ok ? 'ok' : ''}"><span class="medal sm c${ok ? info.color : -1}">${ok ? '✓' : i + 1}</span>
          <div class="grow"><b>${TIER_NAMES[info.color]}</b>・${esc(info.desc)}</div><span class="small">💎 ${info.gems}</span></div>`; }).join('')}</div>
      <button class="btn" data-act="mclose">好</button>`);
  },
  copy: async el => {
    try { await navigator.clipboard.writeText(el.dataset.text); toast('已複製 📋'); }
    catch { toast('複製失敗，請長按文字手動複製'); }
  },
  'health-token': async () => {
    try {
      const r = await api('/health/token', { method: 'POST' });
      healthToken = r.token; healthState = { ...(healthState || {}), hasToken: true };
      const el = $('#health'); if (el) el.innerHTML = `<h2>🍎 iPhone 健康 App 同步</h2>${healthBody()}`;
      toast('金鑰產生好了，照步驟貼到捷徑裡 🔑', 3000);
    } catch (e) { toast(e.message); }
  },
  'health-revoke': async () => {
    try { await api('/health/token/revoke', { method: 'POST' }); healthToken = null; toast('已停用，捷徑不能再送資料進來'); loadHealth(); }
    catch (e) { toast(e.message); }
  },
  'push-test': async () => {
    try { const r = await api('/push/test', { method: 'POST' }); toast(r.sent ? `已送出到 ${r.sent} 個裝置 🔔` : '送出失敗，試試重新開啟推播'); if (!r.sent) ensurePushSubscription(true); }
    catch (e) { toast(e.message); }
  },
  'hide-push': () => { localStorage.setItem('ilf-hide-push', '1'); render(); },
  checkin: async () => {
    try {
      const r = await api('/checkin', { method: 'POST', body: { today: dstr() } });
      applyUser(r.user); questsCache = null; fanfare(); buzz([60, 40, 60]);
      toast(`簽到第 ${r.day} 天！+💎 ${r.gems}${r.freeze ? ' 和 🧊 連勝凍結' : ''}${dropText(r.drops) ? ' ' + dropText(r.drops) : ''}`);
      petCache = null;
      coach(r.day === 7 ? 'checkin7' : 'checkin', { day: r.day }, false, 0.5);
      render(); celebrate(r.badges);
    } catch (e) { toast(e.message); }
  },
  claim: async el => {
    try {
      const r = await api('/quests/claim', { method: 'POST', body: { today: dstr(), id: el.dataset.id } });
      applyUser(r.user); questsCache = { date: dstr(), quests: r.quests, chest: r.chest };
      fanfare(); toast(`+💎 ${r.gems}${dropText(r.drops) ? ' ' + dropText(r.drops) : ''}`); petCache = null;
      if (el.dataset.id === 'chest') { confetti(30); coach('chest', {}, false, 1); }
      render(); celebrate(r.badges);
    } catch (e) { toast(e.message); }
  },
  buy: el => buy(el.dataset.item),
  equip: async el => {
    try {
      const r = await api('/cosmetics/equip', { method: 'POST', body: { [el.dataset.slot]: el.dataset.value || null } });
      applyUser(r.user); render();
    } catch (e) { toast(e.message); }
  },
  lgtab: el => { leagueTab = el.dataset.t; render(); },
  'share-code': async el => {
    const url = `${location.origin}/?add=${el.dataset.code}`;
    const text = `我在用「麻吉健身」，一起來被麻吉情勒運動吧 💪 加我好友：${el.dataset.code}`;
    try {
      if (navigator.share) await navigator.share({ title: '麻吉健身', text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); toast('邀請連結已複製 📋'); }
    } catch { /* 使用者取消 */ }
  },
  respond: async el => {
    try { const r = await api('/friends/respond', { method: 'POST', body: { id: el.dataset.id, accept: !!el.dataset.ok } }); toast(el.dataset.ok ? '成為好友了 🤝' : '已略過'); loadFriends(); celebrate(r.badges); }
    catch (e) { toast(e.message); }
  },
  poke: async el => {
    const kind = el.dataset.kind;
    try {
      const r = await api('/friends/poke', { method: 'POST', body: { id: el.dataset.id, kind, today: dstr() } });
      questsCache = null; beep(kind === 'nudge' ? 330 : 990, 120); buzz(50);
      toast(kind === 'nudge' ? '戳下去了 👉 他會收到麻吉的情勒' : '加油送出 👏');
      loadFriends(); celebrate(r.badges);
    } catch (e) { toast(e.message); }
  },
  'friend-menu': el => modal(`<h2 class="center">${esc(el.dataset.name)}</h2>
    <button class="btn ghost" data-act="mclose">取消</button>
    <div class="center"><button class="link" style="color:#ff4b4b" data-act="unfriend" data-id="${el.dataset.id}">刪除好友</button></div>`),
  unfriend: async el => {
    try { await api('/friends/remove', { method: 'POST', body: { id: el.dataset.id } }); modal(''); toast('已刪除好友'); loadFriends(); }
    catch (e) { toast(e.message); }
  },
  logout: async () => {
    await dropPushSubscription();
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* 沒差 */ }
    S.account = null; save(); render(); toast('已登出，資料還留在這支手機');
  },
  'delete-account': () => modal(`<div class="mascot shake">${mascot('cry')}</div><h2 class="center">真的要刪除帳號嗎？</h2>
    <p class="center small mute">雲端上的連勝、鑽石、好友、聯賽紀錄會全部刪除，不能復原。</p>
    <button class="btn" data-act="mclose">不要</button>
    <div class="center"><button class="link" style="color:#ff4b4b" data-act="delete-confirm">刪除</button></div>`),
  'delete-confirm': async () => {
    try { await api('/me', { method: 'DELETE' }); await dropPushSubscription(false); S.account = null; save(); modal(''); render(); toast('帳號已刪除'); }
    catch (e) { toast(e.message); }
  },
});

app.addEventListener('submit', async e => {
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'addf') {
    try {
      const r = await api('/friends/request', { method: 'POST', body: { code: f.code } });
      toast(r.status === 'accepted' ? `你和 ${r.name} 是好友了 🤝` : `已送出邀請給 ${r.name}`); loadFriends(); celebrate(r.badges);
    } catch (err) { toast(err.message); }
  } else if (e.target.id === 'devlogin-form') {
    try { onLoggedIn(await api('/auth/dev', { method: 'POST', body: { name: f.name } })); } catch (err) { toast(err.message); }
  }
});

/* ================= 提醒 / 通知 / 背景 ================= */
function syncForSW() {
  if (!('caches' in window)) return;
  caches.open('ilf-state').then(c => c.put('state.json', new Response(JSON.stringify({
    lastDone: S.lastDone, streak: S.streak, name: S.profile?.name, reminder: S.profile?.reminder || '20:00', notifiedOn: S.notifiedOn,
  }), { headers: { 'content-type': 'application/json' } }))).catch(() => {});
}
function updateBadge() {
  if (!('setAppBadge' in navigator) || !S.profile) return;
  (doneToday() ? navigator.clearAppBadge() : navigator.setAppBadge(1)).catch(() => {});
}
async function registerPeriodic() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if ('periodicSync' in reg) await reg.periodicSync.register('ilf-reminder', { minInterval: 2 * 60 * 60 * 1000 });
  } catch { /* 沒安裝或不支援 */ }
}
// App 開著的時候，到點就發通知
async function reminderTick() {
  if (!S.profile || doneToday() || S.notifiedOn === dstr()) return;
  const [hh, mm] = (S.profile.reminder || '20:00').split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < hh * 60 + mm) return;
  S.notifiedOn = dstr(); save();
  const body = fill(pick(S.streak ? LINES.evening : LINES.evening0));
  if (document.visibilityState === 'visible') { sayMood(S.streak ? 'evening' : 'evening0', body); toast(body, 4000); return; }
  if (S.account && S.pushEndpoint) return; // 伺服器會推播
  if ('Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.ready;
    reg?.showNotification('麻吉在等你 🥺', { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'ilf-daily', renotify: true });
  }
}
function downloadICS() {
  const [hh, mm] = (S.profile?.reminder || '20:00').split(':');
  const d = dstr().replace(/-/g, '');
  const line = fill(pick(LINES.evening0)).replace(/[,;\\]/g, ' ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ilovefitness//JiJi//ZH', 'BEGIN:VEVENT',
    `UID:ilf-daily-${Date.now()}@ilovefitness`, `DTSTAMP:${d}T000000`, `DTSTART:${d}T${hh}${mm}00`, `DURATION:PT15M`,
    'RRULE:FREQ=DAILY', 'SUMMARY:💪 麻吉在等你運動', `DESCRIPTION:${line} ${location.href.split('#')[0]}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:麻吉在等你運動', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'machi-reminder.ics'; a.click();
  toast('打開下載的檔案，加入行事曆就完成了');
}

addEventListener('popstate', () => {
  if (W && view === 'workout') { history.pushState({ wk: 1 }, ''); if (!$('#modal').innerHTML) quitWorkout(); }
});
// 訓練結束後把多推的那一頁拿掉，返回鍵才不用按兩次
function dropWorkoutHistory() { if (history.state?.wk) history.back(); }

// 測試環境：畫面上方標示、狀態列變橘色、標題加 🧪，避免和正式站搞混
config().then(c => {
  if (!c.env || c.env === 'production') return;
  document.documentElement.classList.add('staging');
  document.documentElement.dataset.env = c.env;
  $('meta[name=theme-color]')?.setAttribute('content', '#ff9600');
  document.title = baseTitle = `🧪 ${baseTitle}`;
});

// 偷偷離開時的情勒
let baseTitle = document.title;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (W) document.title = '😢 你要丟下麻吉嗎？';
    else if (S.profile && !doneToday()) document.title = '🥺 今天還沒運動喔';
  } else {
    document.title = baseTitle;
    if (W && W.phase !== 'rest') keepAwake(true);
    if (!W && view === 'home') { moodCache = null; render(); }
    reminderTick();
    if (!W) syncAccount();
  }
});

/* ================= 安裝 ================= */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (['home', 'me'].includes(view)) render(); });
function installBanner() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || localStorage.getItem('ilf-hide-install')) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!deferredInstall && !ios) return '';
  return `<div class="card"><div class="row"><div style="font-size:34px">📲</div><div class="grow"><b>把麻吉放到主畫面</b>
    <div class="small mute">${ios ? 'Safari 點「分享」→「加入主畫面」' : '像 App 一樣開啟，提醒也比較準'}</div></div>
    ${deferredInstall ? '<button class="btn small" data-act="install">安裝</button>' : ''}</div></div>`;
}

/* ================= 啟動 ================= */
Voice.init();
reconcile();
{ // 好友邀請連結 ?add=CODE
  const add = new URLSearchParams(location.search).get('add');
  if (add) S.pendingAdd = add.toUpperCase();
  const tab = new URLSearchParams(location.search).get('tab');
  if (tab && S.profile && TABS.some(t => t[0] === tab)) view = tab;
  if (add || tab) { save(); history.replaceState(null, '', location.pathname); }
}
render();
syncAccount();
addEventListener('online', () => syncAccount());
if (S.profile) { syncForSW(); updateBadge(); }
setInterval(reminderTick, 60 * 1000);
setTimeout(reminderTick, 3000);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => { if (S.settings.notify) registerPeriodic(); }).catch(() => {});
}
// 開 App 時麻吉先說一句
if (S.profile && view === 'home') {
  const once = () => { const m = currentMood(); sayMood(m.key, m.text, m.vars); removeEventListener('pointerdown', once); };
  addEventListener('pointerdown', once, { once: true });
}
