// 肌肌健身 — 會情勒、會數次數、會講話的健身 PWA
// 純前端、無建置步驟。資料存在 localStorage。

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

/* ================= 狀態 ================= */
const KEY = 'ilf-state-v1';
const DEFAULTS = {
  profile: null,          // {name, height, weight, goal, difficulty, reminder}
  xp: 0, gems: 50, freezes: 0,
  streak: 0, bestStreak: 0, lastDone: null, lostStreak: 0,
  history: {},            // 'YYYY-MM-DD': {xp, reps:{id:n}, sessions, frozen}
  weights: [],            // [{date, kg}]
  notifiedOn: null,
  settings: { voice: true, countVoice: true, rate: 1.05, sens: 1, vibrate: true, notify: false },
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

/* ================= 動作資料 ================= */
// mode: motion=口袋偵測上下動作, tilt=手機貼胸口偵測傾角, touch=鼻子碰螢幕, timer=計時
const EX = {
  squat:  { name: '深蹲', ico: '🦵', mode: 'motion', base: 10, step: 4, gap: 900, thr: 1.6,
            how: '手機放褲子前口袋，或雙手握在胸前', form: '屁股往後坐、背打直，蹲到大腿和地面平行再站起來' },
  jack:   { name: '開合跳', ico: '⭐', mode: 'motion', base: 16, step: 6, gap: 420, thr: 3.2,
            how: '手機放口袋或握在手上', form: '跳開時手舉過頭，跳回時手放下' },
  lunge:  { name: '弓箭步', ico: '🚶', mode: 'motion', base: 8, step: 3, gap: 1000, thr: 1.4,
            how: '手機放褲子口袋，左右腳各算一下', form: '前腳膝蓋 90 度，後腳膝蓋接近地面' },
  knee:   { name: '原地高抬腿', ico: '🏃', mode: 'motion', base: 20, step: 8, gap: 260, thr: 2.6,
            how: '手機放褲子口袋，每抬一腳算一下', form: '膝蓋抬到腰的高度，手跟著擺' },
  situp:  { name: '捲腹', ico: '🧘', mode: 'tilt', base: 10, step: 4, gap: 700,
            how: '躺下，手機螢幕朝上平貼在胸口抱好', form: '用腹部力量把上背捲起來，不要用脖子拉' },
  pushup: { name: '伏地挺身', ico: '💪', mode: 'touch', base: 5, step: 3, gap: 450,
            how: '手機放在地上、臉的正下方，每次下去用鼻子或下巴碰一下螢幕', form: '身體一直線，太難就跪姿也可以' },
  plank:  { name: '棒式', ico: '🧱', mode: 'timer', base: 20, step: 10, unit: '秒',
            how: '手機放在地上看得到的地方，身體晃太大肌肌會發現', form: '手肘在肩膀正下方，肚子收緊，屁股不要翹' },
};
const ROT = [
  ['squat', 'pushup', 'plank'],
  ['jack', 'situp', 'lunge'],
  ['squat', 'knee', 'situp'],
  ['lunge', 'pushup', 'plank'],
  ['jack', 'squat', 'situp'],
  ['knee', 'pushup', 'lunge'],
  ['squat', 'situp', 'plank'],
];
const DIFF = [null, { name: '輕鬆', sets: 2, rest: 40 }, { name: '普通', sets: 3, rest: 35 }, { name: '地獄', sets: 3, rest: 25 }];

function planFor(date = dstr(), mini = false) {
  const d = S.profile?.difficulty || 1;
  const lv = levelOf(S.xp);
  const ids = ROT[Math.abs(diffDays('2026-01-04', date)) % ROT.length];
  return (mini ? ids.slice(0, 2) : ids).map(id => {
    const e = EX[id];
    let n = (e.base + e.step * (d - 1)) * (1 + 0.04 * Math.min(lv - 1, 25));
    if (mini) n *= 0.6;
    return { id, sets: mini ? 1 : DIFF[d].sets, target: Math.max(3, Math.round(n)) };
  });
}

/* ================= 情勒文案 ================= */
const LINES = {
  newbie: ['嗨 {name}！我是肌肌 🧡 從今天開始我會每天盯著你。', '第一天最難。做完今天的，我就不吵你（才怪）。', '我們來打賭：你連三天都做不到。證明我錯吧。'],
  done: ['今天做完了！我就知道你不會丟下我 🥹', '{streak} 天連勝！你的脂肪正在發抖。', '你今天閃閃發亮 ✨ 明天也要來喔，我會等你。', '做得好！明天同一時間，不見不散。'],
  morning: ['早安 {name}！今天的運動還沒做喔，10 分鐘就好。', '早上動一動，整天都是你的 💪', '今天還沒動。沒關係，我很有耐心……暫時。'],
  noon: ['{name}，我已經等你一個早上了……', '午休滑手機滑得很開心嘛？順便動一下？', '我不是在催你，我只是每五分鐘看一次門口。'],
  evening: ['你的 {streak} 天連勝今晚就要斷了……你真的忍心嗎？', '我看到你在滑 IG 了。真的。', '現在不動，明天的體重計會說實話喔。', '今天的你，還打算讓昨天的你失望嗎？'],
  evening0: ['今天又要放過自己了嗎？那肚子也會放過你嗎？', '晚餐吃得很開心喔？那要不要 10 分鐘把它消掉？', '我還在等。一直都在等。'],
  night: ['已經這麼晚了……你是不是忘記我了 😢', '我不哭。我只是……眼睛流汗。', '只剩 {hoursLeft} 小時，連勝就要歸零了。', '做個 3 分鐘急救版也好，拜託。'],
  broken: ['你消失了 {days} 天。{lost} 天的連勝……沒了。我沒有怪你，我只是一個人在這裡數日子。', '我還以為你只是忙……{lost} 天的努力就這樣 🥲 今天重新開始好嗎？', '{lost} 天連勝歸零了。但我還在。你還在嗎？'],
  frozen: ['你偷懶了 {n} 天，我幫你用了連勝凍結……這次就原諒你。下次不要讓我擔心了。'],
  quit: ['你確定？肌肌已經幫你暖好身了……', '放棄的話，今天的你會贏過明天的你嗎？', '就差一點點了，你真的要走嗎？', '好啊，走啊。我不會難過的。（轉過身去）'],
  idle: ['還在嗎？肌肌在看你喔', '不要偷懶，動起來！', '我知道你可以的，再一下！', '停太久了，肌肉要冷掉囉'],
};
function fill(t, extra = {}) {
  const now = new Date();
  const v = { name: S.profile?.name || '你', streak: S.streak, hoursLeft: 24 - now.getHours(), ...extra };
  return t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
}
let moodCache = null;
function currentMood() {
  if (moodCache && moodCache.at === dstr() + new Date().getHours() + (doneToday() ? 'd' : '')) return moodCache;
  const h = new Date().getHours();
  let m;
  if (doneToday()) m = { mood: 'happy', cls: '', text: fill(pick(LINES.done)) };
  else if (event?.type === 'broken') m = { mood: 'cry', cls: 'sad', text: fill(pick(LINES.broken), event) };
  else if (event?.type === 'frozen') m = { mood: 'worried', cls: 'warn', text: fill(pick(LINES.frozen), event) };
  else if (!S.lastDone) m = { mood: 'normal', cls: '', text: fill(pick(LINES.newbie)) };
  else if (h < 12) m = { mood: 'normal', cls: '', text: fill(pick(LINES.morning)) };
  else if (h < 18) m = { mood: 'worried', cls: 'warn', text: fill(pick(LINES.noon)) };
  else if (h < 21) m = { mood: S.streak ? 'sad' : 'angry', cls: 'warn', text: fill(pick(S.streak ? LINES.evening : LINES.evening0)) };
  else m = { mood: 'cry', cls: 'sad', text: fill(pick(LINES.night)) };
  m.at = dstr() + h + (doneToday() ? 'd' : '');
  return (moodCache = m);
}

/* ================= 吉祥物 SVG ================= */
function mascot(mood = 'normal') {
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
    ? `<path d="M36 110 q-18 -20 -10 -42" stroke="#e08600" stroke-width="12" fill="none"/><path d="M164 110 q18 -20 10 -42" stroke="#e08600" stroke-width="12" fill="none"/>
       <rect x="14" y="56" width="24" height="8" rx="3" fill="#555"/><rect x="162" y="56" width="24" height="8" rx="3" fill="#555"/>`
    : `<ellipse cx="34" cy="128" rx="10" ry="16" fill="#e08600" transform="rotate(20 34 128)"/><ellipse cx="166" cy="128" rx="10" ry="16" fill="#e08600" transform="rotate(-20 166 128)"/>`;
  const face = mood === 'angry' ? '#ff7a5c' : '#ff9f1c';
  return `<svg viewBox="0 0 200 190" aria-label="肌肌">
    <ellipse cx="100" cy="182" rx="56" ry="6" fill="#000" opacity=".08"/>
    ${arms}
    <path d="M100 30 C150 30 172 70 172 112 C172 156 140 178 100 178 C60 178 28 156 28 112 C28 70 50 30 100 30z" fill="${face}"/>
    <ellipse cx="100" cy="140" rx="44" ry="32" fill="#ffd08a"/>
    <path d="M36 72 Q100 46 164 72 L166 86 Q100 60 34 86z" fill="#ff4b4b"/>
    <path d="M160 74 l22 -8 -4 14z M160 80 l20 6 -10 8z" fill="#ff4b4b"/>
    <circle cx="56" cy="114" r="9" fill="#ff6b6b" opacity=".35"/><circle cx="144" cy="114" r="9" fill="#ff6b6b" opacity=".35"/>
    <g fill="none" stroke="#3c3c3c" stroke-width="5" stroke-linecap="round">${eyes}${mouth}</g>
  </svg>`;
}
const moodAnim = { happy: 'bounce', normal: 'bounce', worried: 'shake', sad: 'droop', cry: 'droop', angry: 'shake' };

/* ================= 語音 / 音效 / 震動 ================= */
const Voice = {
  v: null,
  init() {
    if (!('speechSynthesis' in window)) return;
    const choose = () => {
      const vs = speechSynthesis.getVoices();
      this.v = vs.find(v => /zh[-_]TW/i.test(v.lang)) || vs.find(v => /zh[-_](HK|Hant)/i.test(v.lang)) || vs.find(v => /^zh/i.test(v.lang)) || null;
    };
    choose();
    speechSynthesis.addEventListener?.('voiceschanged', choose);
  },
  say(text, flush = false) {
    if (!S.settings.voice || !('speechSynthesis' in window)) return;
    if (flush) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = this.v?.lang || 'zh-TW';
    if (this.v) u.voice = this.v;
    u.rate = S.settings.rate; u.pitch = 1.15;
    speechSynthesis.speak(u);
  },
  unlock() { // iOS 需要在使用者手勢裡先講一次
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u);
  },
};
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
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }
}

function render() {
  if (view === 'workout') return renderWorkout();
  const v = { onboard: vOnboard, home: vHome, stats: vStats, settings: vSettings, finish: vFinish }[view] || vHome;
  app.innerHTML = v() + (['home', 'stats', 'settings'].includes(view) ? tabs() : '');
  if (view === 'stats') drawWeightChart();
}
function tabs() {
  const t = [['home', '🏠', '今天'], ['stats', '📊', '紀錄'], ['settings', '⚙️', '設定']];
  return `<nav class="tabs">${t.map(([k, i, n]) => `<button data-act="tab" data-v="${k}" class="${view === k ? 'on' : ''}"><i>${i}</i>${n}</button>`).join('')}</nav>`;
}
function topbar() {
  const lv = levelOf(S.xp);
  return `<div class="topbar">
    <span class="fire ${doneToday() ? '' : 'off'}">🔥 ${S.streak}</span>
    <span class="gem">💎 ${S.gems}</span>
    <span class="ice">🧊 ${S.freezes}</span>
    <span class="lv">Lv.${lv}</span>
  </div>`;
}

/* ---------- 開始設定 ---------- */
function vOnboard() {
  return `<div class="hero"><div class="mascot bounce">${mascot('normal')}</div>
    <div class="bubble">嗨！我是肌肌 🧡<br>從今天開始，我會每天提醒你運動。<br>不來的話……我會很難過喔。</div></div>
  <form id="onb" class="card">
    <h2>先認識一下你</h2>
    <label class="f">怎麼稱呼你？</label><input name="name" required maxlength="12" placeholder="例如：小明">
    <div class="row"><div class="grow"><label class="f">身高 (cm)</label><input name="height" type="number" inputmode="decimal" min="100" max="250" placeholder="170"></div>
    <div class="grow"><label class="f">體重 (kg)</label><input name="weight" type="number" inputmode="decimal" step="0.1" min="30" max="300" placeholder="85"></div></div>
    <label class="f">目標體重 (kg)</label><input name="goal" type="number" inputmode="decimal" step="0.1" min="30" max="300" placeholder="70">
    <label class="f">強度</label>
    <div class="seg">${[1, 2, 3].map(d => `<label><input type="radio" name="difficulty" value="${d}" ${d === 1 ? 'checked' : ''}>${['', '🙂 輕鬆', '😤 普通', '🔥 地獄'][d]}</label>`).join('')}</div>
    <label class="f">每天幾點提醒你？</label><input name="reminder" type="time" value="20:00">
    <p class="small mute">每天大約 8–15 分鐘。手機帶在身上，肌肌會自己幫你數次數、用語音陪你練。</p>
    <button class="btn">開始被肌肌盯</button>
  </form>`;
}

/* ---------- 首頁 ---------- */
function vHome() {
  const m = currentMood();
  const plan = planFor();
  const today = dstr();
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const lv = levelOf(S.xp), cur = xpForLevel(lv), nxt = xpForLevel(lv + 1);
  return `${topbar()}
  <div class="hero"><div class="mascot ${moodAnim[m.mood]}">${mascot(m.mood)}</div><div class="bubble ${m.cls}">${esc(m.text)}</div></div>
  ${installBanner()}
  <div class="card ${doneToday() ? '' : 'hot'}">
    <div class="row between"><h2>今日任務</h2>${doneToday() ? '<span class="tag g">✅ 已完成</span>' : `<span class="tag o">約 ${estMinutes(plan)} 分鐘</span>`}</div>
    <ul class="plan">${plan.map(p => { const e = EX[p.id]; return `<li><span class="ico">${e.ico}</span>
      <div class="grow">${e.name}<div class="how">${modeLabel(e)}</div></div>
      <span>${p.sets} × ${p.target}${e.unit || ''}</span></li>`; }).join('')}</ul>
    <button class="btn ${doneToday() ? 'blue' : ''}" data-act="start">${doneToday() ? '再練一次（多拿經驗）' : '開始今天的訓練'}</button>
    ${doneToday() ? '' : `<div class="center"><button class="link" data-act="start-mini">今天真的沒力？做 3 分鐘急救版保住連勝</button></div>`}
  </div>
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
function modeLabel(e) {
  return { motion: '📱 口袋偵測', tilt: '📱 胸口偵測', touch: '👃 鼻子碰螢幕', timer: '⏱ 計時' }[e.mode] + '・' + e.how.split('，')[0];
}
function estMinutes(plan) {
  const d = DIFF[S.profile?.difficulty || 1];
  const sec = plan.reduce((s, p) => s + p.sets * ((EX[p.id].mode === 'timer' ? p.target : p.target * 2.5) + d.rest + 8), 0);
  return Math.max(3, Math.round(sec / 60));
}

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
  return `${topbar()}
  <div class="card">
    <h2>體重</h2>
    <div class="grid2" style="margin:8px 0">
      <div class="stat"><b>${last ?? '—'} kg</b><span>目前</span></div>
      <div class="stat"><b>${last && first ? (last - first > 0 ? '+' : '') + (last - first).toFixed(1) : '—'} kg</b><span>和開始時比</span></div>
      <div class="stat"><b>${bmi}</b><span>BMI</span></div>
      <div class="stat"><b>${p.goal && last ? Math.max(0, last - p.goal).toFixed(1) : '—'} kg</b><span>離目標還差</span></div>
    </div>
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
  return `${topbar()}
  <form id="prof" class="card">
    <h2>個人資料</h2>
    <label class="f">名字</label><input name="name" value="${esc(p.name)}" maxlength="12">
    <div class="row"><div class="grow"><label class="f">身高 cm</label><input name="height" type="number" value="${esc(p.height)}"></div>
    <div class="grow"><label class="f">目標 kg</label><input name="goal" type="number" step="0.1" value="${esc(p.goal)}"></div></div>
    <label class="f">強度</label>
    <div class="seg">${[1, 2, 3].map(d => `<label><input type="radio" name="difficulty" value="${d}" ${p.difficulty == d ? 'checked' : ''}>${DIFF[d].name}</label>`).join('')}</div>
    <label class="f">每日提醒時間</label><input name="reminder" type="time" value="${esc(p.reminder || '20:00')}">
    <button class="btn" style="margin-top:14px">儲存</button>
  </form>
  <div class="card">
    <h2>提醒（讓肌肌來情勒你）</h2>
    <p class="small mute">通知狀態：${notifState}</p>
    <button class="btn blue" data-act="notify">開啟通知</button>
    <p class="small mute">Android（Chrome）安裝成 App 後，肌肌會在背景偶爾檢查你今天動了沒。iPhone 背景提醒比較不可靠，建議再加一個<b>行事曆每日提醒</b>：</p>
    <button class="btn ghost" data-act="ics">📅 加到行事曆（每天提醒）</button>
  </div>
  <div class="card">
    <h2>語音與感測</h2>
    <div class="switch">語音教練<input type="checkbox" data-set="voice" ${st.voice ? 'checked' : ''}></div>
    <div class="switch">每下都報數<input type="checkbox" data-set="countVoice" ${st.countVoice ? 'checked' : ''}></div>
    <div class="switch">震動回饋<input type="checkbox" data-set="vibrate" ${st.vibrate ? 'checked' : ''}></div>
    <label class="f">語速 <span class="mute">${st.rate.toFixed(2)}</span></label><input type="range" min="0.7" max="1.5" step="0.05" value="${st.rate}" data-set="rate">
    <label class="f">偵測靈敏度 <span class="mute">${st.sens.toFixed(1)}</span></label><input type="range" min="0.5" max="2" step="0.1" value="${st.sens}" data-set="sens">
    <p class="small mute">沒做卻一直算 → 調低；做了卻沒算 → 調高。</p>
    <div class="row"><button class="btn ghost" data-act="test-voice">🔊 試聽</button><button class="btn ghost" data-act="test-sensor">📱 測試感測器</button></div>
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
  <p class="center small mute">肌肌健身 v1・資料只存在你的手機裡</p>`;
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
    <div class="xp">
      <div><small>經驗值</small>+${r.xp}</div>
      <div class="b"><small>寶石</small>💎 +${r.gems}</div>
      <div class="o"><small>總次數</small>${r.reps}</div>
    </div>
    ${r.levelUp ? `<div class="card hot"><b>🎉 升級到 Lv.${levelOf(S.xp)}！</b><div class="small mute">之後的訓練會稍微變難一點點</div></div>` : ''}
    ${r.bonus ? `<div class="card hot"><b>${esc(r.bonus)}</b></div>` : ''}
    <button class="btn" data-act="home">繼續</button>
  </div>`;
}

/* ================= 訓練流程 ================= */
let W = null;
async function startWorkout(mini = false) {
  // 權限/語音解鎖要在使用者點擊的當下做
  Voice.unlock(); beep(1, 1, 0.001);
  const plan = planFor(dstr(), mini);
  const needsMotion = plan.some(p => ['motion', 'tilt', 'timer'].includes(EX[p.id].mode));
  let motionOk = false;
  if (needsMotion) motionOk = await askMotionPermission();
  const steps = [];
  plan.forEach(p => { for (let s = 1; s <= p.sets; s++) steps.push({ ...p, set: s }); });
  W = { mini, steps, i: 0, phase: 'countdown', count: 0, reps: {}, motionOk, t: 0, timer: null, det: null, lastRepAt: 0, lastNag: 0, locked: false, level: 0 };
  view = 'workout';
  keepAwake(true);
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
  W.t = pocket ? 7 : 4;
  W.locked = false;
  renderWorkout();
  Voice.say(`第${W.i + 1}組。${e.name}，${s.target}${e.unit || '下'}。${s.set === 1 ? e.how + '。' : ''}${pocket ? '準備好就放進去' : ''}`, true);
  W.timer = setInterval(() => {
    W.t--;
    if (W.t <= 3 && W.t > 0) { beep(660, 120); Voice.say(String(W.t), true); }
    if (W.t <= 0) { startActive(); return; }
    patch();
  }, 1000);
}
function startActive() {
  stopTimers();
  const s = step(), e = ex(), mode = effectiveMode();
  W.phase = 'active'; W.count = 0; W.lastRepAt = W.lastNag = W.activeAt = Date.now();
  beep(1046, 250, 0.3, 'triangle'); buzz(200);
  Voice.say('開始！', true);
  if (mode === 'timer') {
    W.t = s.target;
    W.timer = setInterval(() => {
      W.t--; W.count = s.target - W.t;
      if (W.t > 0 && W.t % 10 === 0) Voice.say(`還有${W.t}秒`);
      if (W.t === Math.floor(s.target / 2) && s.target >= 20) Voice.say('一半了，撐住！');
      if (W.t <= 3 && W.t > 0) beep(660, 100);
      if (W.t <= 0) return completeSet();
      if (W.det && !W.det.gotData && Date.now() - W.activeAt > 3000) { W.det.stop(); W.det = null; }
      patch();
    }, 1000);
  } else {
    W.timer = setInterval(idleCheck, 1000);
  }
  if (W.motionOk && ['motion', 'tilt', 'timer'].includes(e.mode)) {
    W.det = new RepDetector(e, () => addRep(), lv => { W.level = lv; patchMeter(); }, () => Voice.say(pick(['穩住！不要晃', '屁股放下來', '核心收緊！'])));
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
  if (now - W.lastRepAt > 12000 && now - W.lastNag > 12000) { W.lastNag = now; Voice.say(pick(LINES.idle)); }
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
  if (left === 3 && s.target > 6) Voice.say(`${W.count}，最後三下！`, true);
  else if (W.count === Math.ceil(s.target / 2) && s.target >= 10) Voice.say(`${W.count}，一半了！`, true);
  else if (S.settings.countVoice) Voice.say(String(W.count), true);
  patch(true);
}
function completeSet() {
  stopTimers();
  const s = step();
  W.reps[s.id] = (W.reps[s.id] || 0) + (ex().mode === 'timer' ? s.target : W.count);
  W.locked = false;
  buzz([100, 60, 100]); fanfare();
  W.i++;
  if (W.i >= W.steps.length) return finishWorkout();
  const rest = DIFF[S.profile?.difficulty || 1].rest;
  W.phase = 'rest'; W.t = rest;
  Voice.say(pick(['漂亮！', '太強了！', '做得好！', '肌肌以你為榮！']) + `這組完成，休息${rest}秒。`, true);
  renderWorkout();
  W.timer = setInterval(() => {
    W.t--;
    if (W.t === 10) Voice.say(`還有十秒。下一個，${ex().name}`);
    if (W.t <= 3 && W.t > 0) beep(660, 100);
    if (W.t <= 0) return beginStep();
    patch();
  }, 1000);
}
function stopTimers() { clearInterval(W?.timer); W?.det?.stop(); if (W) W.det = null; }

function finishWorkout(partial = false) {
  stopTimers();
  keepAwake(false);
  const today = dstr();
  const reps = Object.values(W.reps).reduce((a, b) => a + b, 0);
  const lvBefore = levelOf(S.xp);
  let xp = reps + (partial ? 0 : W.mini ? 10 : 30);
  let gems = partial ? 0 : W.mini ? 5 : 15;
  let streakUp = false, bonus = '';
  const h = S.history[today] ||= { xp: 0, reps: {}, sessions: 0 };
  for (const [k, v] of Object.entries(W.reps)) h.reps[k] = (h.reps[k] || 0) + v;
  if (!partial) {
    h.sessions = (h.sessions || 0) + 1;
    if (S.lastDone !== today) {
      S.streak = S.lastDone === addDays(today, -1) ? S.streak + 1 : 1;
      S.lastDone = today; streakUp = true;
      xp += Math.min(S.streak, 30);
      S.bestStreak = Math.max(S.bestStreak, S.streak);
      if ([3, 7, 14, 30, 50, 100, 365].includes(S.streak)) {
        gems += S.streak * 5;
        bonus = `🏆 ${S.streak} 天里程碑！獎勵 💎 ${S.streak * 5}`;
        if (S.streak === 7 && S.freezes < 2) { S.freezes++; bonus += '＋🧊 連勝凍結 1 個'; }
      }
      if (S.lostStreak && S.streak > S.lostStreak) { bonus ||= `你超越了之前斷掉的 ${S.lostStreak} 天連勝！肌肌哭了（開心的那種）`; S.lostStreak = 0; }
    }
  }
  h.xp = (h.xp || 0) + xp;
  S.xp += xp; S.gems += gems;
  event = null; moodCache = null;
  save();
  if (partial) {
    W = null; view = 'home'; render();
    toast(`只拿到 ${xp} XP，連勝沒有算喔 😢`, 3000);
    return;
  }
  lastResult = { xp, gems, reps, streakUp, levelUp: levelOf(S.xp) > lvBefore, bonus, mini: W.mini,
    line: pick(['今天的你，打敗了昨天的你。', '脂肪：我會記住這一天的。', '明天也要來喔，我會想你的。', '你看，其實沒有那麼難嘛！']) };
  W = null; view = 'finish'; render();
  confetti();
  Voice.say(`全部完成！${streakUp ? `連勝${S.streak}天！` : ''}你今天超棒，肌肌以你為榮！`, true);
}

function quitWorkout() {
  const pausedPhase = W.phase;
  modal(`<div class="mascot shake">${mascot('cry')}</div>
    <h2 class="center">${esc(pick(LINES.quit))}</h2>
    <p class="center mute small">現在離開，今天的連勝不會算。</p>
    <button class="btn" data-act="mclose">好啦我繼續</button>
    <div class="center"><button class="link" data-act="quit-confirm" style="color:#ff4b4b">我就是要放棄</button></div>`);
  Voice.say(pick(['你要走了嗎……', '不要走……', '就差一點了耶']), true);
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
  const s = step(), e = ex(), mode = effectiveMode();
  const progress = (W.i + (W.phase === 'rest' ? 0 : W.count / s.target)) / W.steps.length;
  let main = '';
  if (W.phase === 'countdown') {
    main = `<div class="setno">第 ${W.i + 1} / ${W.steps.length} 組・${e.name} 第 ${s.set} 組</div>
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
        ${W.motionOk && e.mode !== 'touch' ? `<div class="meter"><i id="meter"></i></div><div class="small mute">${mode === 'timer' ? '晃動偵測中' : '動作感測中'}</div>` : ''}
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
    : W.phase === 'active' ? `<button class="btn orange" data-act="set-done">提早結束這組</button>` : '';
  const lock = W.locked && W.phase === 'active' ? `<div class="lock" id="lock">
      <div class="small">🔒 口袋模式・${e.name}</div>
      <div class="big-count" id="lnum">${W.count}</div><div>/ ${s.target}</div>
      <div class="meter"><i id="lmeter"></i></div>
      <p class="small" style="opacity:.7;max-width:280px">手機收進口袋或貼好就可以開始做了，肌肌會用聲音報數。</p>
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
  tab: el => { view = el.dataset.v; render(); scrollTo(0, 0); },
  home: () => { view = 'home'; render(); },
  start: () => startWorkout(false),
  'start-mini': () => startWorkout(true),
  'go-now': () => startActive(),
  'rep-plus': () => addRep(1),
  'rep-minus': () => addRep(-1),
  'set-done': () => { if (W.count === 0 && ex().mode !== 'timer') { toast('一下都還沒做耶 🤨'); return; } completeSet(); },
  'rest-more': () => { W.t += 15; patch(); },
  'rest-skip': () => beginStep(),
  quit: () => quitWorkout(),
  'quit-confirm': () => { modal(''); finishWorkout(true); },
  mclose: () => modal(''),
  'mclose-bg': (el, e) => { if (e.target === el) modal(''); },
  'buy-freeze': () => {
    if (S.gems < 100) { toast('寶石不夠，去運動賺吧 💎'); return; }
    S.gems -= 100; S.freezes++; save(); render(); toast('買到一個連勝凍結 🧊');
  },
  notify: async () => {
    if (!('Notification' in window)) { toast('這個瀏覽器不支援通知，請改用行事曆提醒'); return; }
    const p = await Notification.requestPermission();
    S.settings.notify = p === 'granted'; save();
    if (p === 'granted') {
      await registerPeriodic();
      const reg = await navigator.serviceWorker?.ready;
      reg?.showNotification('肌肌健身', { body: '通知開好了！之後我會準時來情勒你 😏', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' });
    }
    render();
  },
  ics: () => downloadICS(),
  'test-voice': () => { Voice.unlock(); Voice.say(`嗨${S.profile?.name || ''}，我是肌肌。一，二，三，最後三下！`, true); },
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
app.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el) actions[el.dataset.act]?.(el, e); });
$('#modal').addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  actions[el.dataset.act]?.(el, e);
});
app.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (e.target.id === 'onb') {
    S.profile = { name: f.name.trim(), height: +f.height || null, weight: +f.weight || null, goal: +f.goal || null, difficulty: +f.difficulty || 1, reminder: f.reminder || '20:00' };
    if (S.profile.weight) S.weights.push({ date: dstr(), kg: S.profile.weight });
    save(); view = 'home'; render();
    Voice.unlock(); Voice.say(`${S.profile.name}，從今天開始，我會每天盯著你。不要讓我失望喔。`);
  } else if (e.target.id === 'prof') {
    Object.assign(S.profile, { name: f.name.trim() || S.profile.name, height: +f.height || S.profile.height, goal: +f.goal || S.profile.goal, difficulty: +f.difficulty || S.profile.difficulty, reminder: f.reminder || S.profile.reminder });
    moodCache = null; save(); toast('已儲存 ✅');
  } else if (e.target.id === 'wform') {
    const kg = +f.kg; if (!(kg > 20 && kg < 400)) return toast('這個數字怪怪的');
    const prev = S.weights.at(-1)?.kg;
    S.weights = S.weights.filter(w => w.date !== dstr()); S.weights.push({ date: dstr(), kg });
    save(); render();
    toast(prev == null ? '記好了！' : kg < prev ? `比上次少 ${(prev - kg).toFixed(1)} kg！肌肌超開心 🥳` : kg > prev ? `多了 ${(kg - prev).toFixed(1)} kg……今天多做一組吧 👀` : '持平，穩住！');
  }
});
app.addEventListener('change', e => {
  const k = e.target.dataset.set; if (!k) return;
  S.settings[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
  save(); if (e.target.type === 'range') render();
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
  if (document.visibilityState === 'visible') { Voice.say(body); toast(body, 4000); return; }
  if ('Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.ready;
    reg?.showNotification('肌肌在等你 🥺', { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'ilf-daily', renotify: true });
  }
}
function downloadICS() {
  const [hh, mm] = (S.profile?.reminder || '20:00').split(':');
  const d = dstr().replace(/-/g, '');
  const line = fill(pick(LINES.evening0)).replace(/[,;\\]/g, ' ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ilovefitness//JiJi//ZH', 'BEGIN:VEVENT',
    `UID:ilf-daily-${Date.now()}@ilovefitness`, `DTSTAMP:${d}T000000`, `DTSTART:${d}T${hh}${mm}00`, `DURATION:PT15M`,
    'RRULE:FREQ=DAILY', 'SUMMARY:💪 肌肌在等你運動', `DESCRIPTION:${line} ${location.href.split('#')[0]}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:肌肌在等你運動', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'jiji-reminder.ics'; a.click();
  toast('打開下載的檔案，加入行事曆就完成了');
}

// 偷偷離開時的情勒
const baseTitle = document.title;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (W) document.title = '😢 你要丟下肌肌嗎？';
    else if (S.profile && !doneToday()) document.title = '🥺 今天還沒運動喔';
  } else {
    document.title = baseTitle;
    if (W && W.phase !== 'rest') keepAwake(true);
    if (!W && view === 'home') { moodCache = null; render(); }
    reminderTick();
  }
});

/* ================= 安裝 ================= */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (['home', 'settings'].includes(view)) render(); });
function installBanner() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || localStorage.getItem('ilf-hide-install')) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!deferredInstall && !ios) return '';
  return `<div class="card"><div class="row"><div style="font-size:34px">📲</div><div class="grow"><b>把肌肌放到主畫面</b>
    <div class="small mute">${ios ? 'Safari 點「分享」→「加入主畫面」' : '像 App 一樣開啟，提醒也比較準'}</div></div>
    ${deferredInstall ? '<button class="btn small" data-act="install">安裝</button>' : ''}</div></div>`;
}

/* ================= 啟動 ================= */
Voice.init();
reconcile();
render();
if (S.profile) { syncForSW(); updateBadge(); }
setInterval(reminderTick, 60 * 1000);
setTimeout(reminderTick, 3000);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => { if (S.settings.notify) registerPeriodic(); }).catch(() => {});
}
// 開 App 時肌肌先說一句
if (S.profile && view === 'home') {
  const once = () => { Voice.say(currentMood().text); removeEventListener('pointerdown', once); };
  addEventListener('pointerdown', once, { once: true });
}
