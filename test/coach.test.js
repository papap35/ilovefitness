import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetLineBags, SCRIPT, LANGS, PERSONAS, coachLine, fillLine, pickVoice, voicesFor, normLocale, langOf, exName } from '../public/coach.js';

// 訓練時一定會用到的時刻：每個語言 × 個性都要有（自己的或共用的）
const EVENTS = ['intro', 'step', 'go', 'half', 'last3', 'pbMid', 'record', 'setDone', 'rest', 'restTen', 'idle', 'wobble',
  'plankLeft', 'plankHalf', 'finish', 'streak', 'badge', 'quit', 'checkin', 'checkin7', 'chest', 'welcome', 'pocket', 'warm', 'hiit', 'cool'];
const MOODS = ['newbie', 'done', 'morning', 'noon', 'evening', 'evening0', 'night', 'broken', 'frozen'];
const VARS = { name: '小明', n: 2, ex: 'X', target: 20, unit: 'u', count: 17, rest: 30, next: 'Y', sec: 10, more: 2, streak: 7, day: 3, badge: 'B', lost: 9 };

test('每個語言 × 教練個性 × 時刻都有台詞，而且變數都填得進去', () => {
  for (const lang of Object.keys(LANGS)) {
    for (const p of Object.keys(PERSONAS)) {
      for (const ev of EVENTS) {
        const t = coachLine(lang, p, ev, VARS);
        assert.ok(t.length > 1, `${lang}/${p}/${ev} 沒有台詞`);
        assert.ok(!/[{}]/.test(t), `${lang}/${p}/${ev} 有沒填到的變數：${t}`);
      }
    }
    if (lang !== 'zh') for (const m of MOODS) assert.ok(coachLine(lang, 'cute', 'mood_' + m, VARS), `${lang} 缺 mood_${m}`);
  }
});

test('台詞裡用到的變數都是已知的', () => {
  const known = new Set(Object.keys(VARS));
  for (const [lang, L] of Object.entries(SCRIPT)) {
    for (const [group, evs] of Object.entries(L)) {
      for (const [ev, list] of Object.entries(evs)) {
        for (const t of list) for (const [, k] of t.matchAll(/\{(\w+)\}/g)) assert.ok(known.has(k), `${lang}/${group}/${ev} 用了未知變數 {${k}}`);
      }
    }
  }
});

test('洗牌袋：一輪之內不重複，換輪時不會連續兩句一樣', () => {
  resetLineBags();
  const list = SCRIPT.zh.roast.idle;
  let prev = null;
  for (let round = 0; round < 20; round++) {
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const t = coachLine('zh', 'roast', 'idle');
      assert.ok(!seen.has(t), '同一輪重複了');
      assert.notEqual(t, prev, '連續兩句一樣');
      seen.add(t); prev = t;
    }
  }
});

test('fillLine：沒給的變數變空字串、多餘空白收掉', () => {
  assert.equal(fillLine('{name}～你來了', {}), '你來了');
  assert.equal(fillLine('Hi {name} !', {}), 'Hi!');
});

test('英文語音不念中文名字，也不會留下開頭的標點', () => {
  for (let i = 0; i < 6; i++) {
    const t = coachLine('en', 'hype', 'intro', { name: '小胖' });
    assert.ok(!/[\u4e00-\u9fff]/.test(t) && !/^[!,.?\s]/.test(t), t);
  }
  assert.ok(coachLine('en', 'cute', 'intro', { name: 'Amy' }) !== undefined);
  assert.ok(coachLine('ja', 'cute', 'mood_newbie', { name: '小胖' }).includes('小胖'));
});

test('個性的音調、語速在合理範圍', () => {
  for (const p of Object.values(PERSONAS)) {
    assert.ok(p.pitch >= 0.5 && p.pitch <= 1.5);
    assert.ok(p.rate >= 0.7 && p.rate <= 1.3);
  }
});

test('語言代碼正規化：各平台的寫法', () => {
  assert.equal(normLocale('zh_TW'), 'zh-tw');
  assert.equal(normLocale('zh-Hant-TW'), 'zh-tw');
  assert.equal(normLocale('cmn-Hant-TW'), 'zh-tw');
  assert.equal(normLocale('yue-HK'), 'zh-hk');
  assert.equal(normLocale('zh-HK'), 'zh-hk');
  assert.equal(normLocale('cmn-CN'), 'zh-cn');
  assert.equal(normLocale('en_GB'), 'en-gb');
  assert.equal(langOf('en-AU'), 'en');
  assert.equal(langOf('ja-JP'), 'ja');
  assert.equal(langOf('xx-YY'), 'zh');
  assert.equal(exName('en', 'squat'), 'squats');
});

const V = (name, lang, extra = {}) => ({ name, lang, voiceURI: name, default: false, ...extra });
const voices = [
  V('Ting-Ting', 'zh-CN'), V('Mei-Jia', 'zh-TW'), V('美佳（增強版）', 'zh-TW'), V('Google 國語（臺灣）', 'zh-TW'),
  V('Sin-ji', 'zh-HK'), V('Samantha', 'en-US'), V('Daniel', 'en-GB'), V('Kyoko', 'ja-JP'), V('Android 台灣', 'cmn-Hant-TW'),
];

test('voicesFor：只列同腔調，高品質排前面', () => {
  const tw = voicesFor(voices, 'zh-TW').map(v => v.name);
  assert.deepEqual(tw.slice(0, 2), ['美佳（增強版）', 'Google 國語（臺灣）']);
  assert.ok(tw.includes('Android 台灣'));
  assert.ok(!tw.includes('Ting-Ting'));
  assert.deepEqual(voicesFor(voices, 'en-GB').map(v => v.name), ['Daniel']);
});

test('pickVoice：指定的優先，再來同腔調最好的，再來同語言，都沒有就交給系統', () => {
  assert.equal(pickVoice(voices, 'zh-TW', 'Mei-Jia').name, 'Mei-Jia');
  assert.equal(pickVoice(voices, 'zh-TW', 'gone').name, '美佳（增強版）');
  assert.equal(pickVoice(voices, 'en-AU').lang, 'en-US'); // 沒有澳洲腔 → 其他英文
  assert.equal(pickVoice(voices, 'zh-HK').name, 'Sin-ji');
  assert.equal(pickVoice([V('x', 'fr-FR')], 'ja-JP'), null);
  assert.equal(pickVoice([], 'zh-TW'), null);
});
