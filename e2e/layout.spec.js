// 每個畫面在桌機、平板、手機（到 320px）都不能跑版
import { test, expect } from '@playwright/test';
import { guestState, prepare, devLogin, apiCall, expectNoLayoutBreak, spoken, today } from './helpers.js';
import { weekDays } from '../public/week.js';

const tab = (page, v) => page.locator(`nav.tabs [data-v="${v}"]`).click();
// 解鎖徽章會跳慶祝視窗，有的話先拍照檢查再關掉
async function closeCelebration(page, label) {
  const sheet = page.locator('.msheet');
  try { await sheet.waitFor({ state: 'visible', timeout: 1500 }); } catch { return false; }
  if (label) await expectNoLayoutBreak(page, label);
  await sheet.locator('[data-act=mclose]').click();
  await expect(sheet).toBeHidden();
  return true;
}

test.describe('訪客模式', () => {
  test('第一次打開：設定個人資料', async ({ page }) => {
    await prepare(page, null);
    await page.goto('/');
    await expect(page.locator('#onb')).toBeVisible();
    await expectNoLayoutBreak(page, '01-onboard');
    await page.fill('#onb [name=name]', '小明');
    await page.fill('#onb [name=height]', '170');
    await page.fill('#onb [name=weight]', '85');
    await page.fill('#onb [name=goal]', '70');
    await page.locator('#onb button.btn').click();
    await expect(page.locator('[data-act=start]')).toBeVisible();
    await expectNoLayoutBreak(page, '02-home-new');
  });

  test('首頁、我的（徽章牆）、需要登入的分頁', async ({ page }) => {
    await prepare(page, guestState());
    await page.goto('/');
    await expect(page.locator('[data-act=start]')).toBeVisible();
    await expectNoLayoutBreak(page, '03-home-guest');

    await tab(page, 'me');
    await expect(page.locator('#badges .bdg').first()).toBeVisible();
    // 9 天連勝 → 不斷電徽章至少到銀
    await expect(page.locator('#badges [data-id=streak] .pips i.on')).toHaveCount(2);
    await expectNoLayoutBreak(page, '04-me-guest');

    await page.locator('#badges [data-id=streak]').click();
    await expect(page.locator('.msheet .tierlist')).toBeVisible();
    await expectNoLayoutBreak(page, '05-badge-detail');
    await page.locator('.msheet [data-act=mclose]').click();

    for (const v of ['league', 'friends', 'shop']) {
      await tab(page, v);
      await expect(page.locator('.card h2').first()).toBeVisible();
      await expectNoLayoutBreak(page, `06-${v}-guest`);
    }
  });

  test('5 個難度：選魔王，首頁的課表和時間跟著變', async ({ page }) => {
    await prepare(page, guestState());
    await page.goto('/');
    await expect(page.locator('.plan li.warm')).toHaveCount(1);
    await expect(page.locator('.plan li.hiit')).toHaveCount(1); // guestState 是「普通」：有衝刺間歇
    const mins = async () => +(await page.locator('.card.hot .tag.o, .card .tag.o').first().innerText()).match(/\d+/)[0];
    const normal = await mins();
    expect(normal).toBeGreaterThanOrEqual(30); // 普通 = 運動 333 的 30 分鐘
    await tab(page, 'me');
    const levels = page.locator('#prof .seg.levels label');
    await expect(levels).toHaveText(['🙂輕鬆', '😤普通', '💪認真', '🔥地獄', '👹魔王']);
    await levels.filter({ hasText: '魔王' }).click();
    await expect(page.locator('#lvnote')).toContainText('60 分鐘');
    await expectNoLayoutBreak(page, '04b-levels');
    await page.locator('#prof button.btn').click();
    await tab(page, 'home');
    expect(await mins()).toBeGreaterThanOrEqual(55);
    await expect(page.locator('.plan li:not(.warm):not(.cool):not(.hiit)')).toHaveCount(6);
  });

  test('完整訓練流程：倒數 → 計數 → 休息 → 完成 + 解鎖徽章', async ({ page }) => {
    await prepare(page, guestState({ history: {}, streak: 0, bestStreak: 0, lastDone: null, xp: 0, gems: 50 }));
    await page.goto('/');
    await page.locator('[data-act=start]').click();
    await expect(page.locator('[data-act=go-now]')).toBeVisible();
    await expectNoLayoutBreak(page, '07-workout-countdown');
    await page.locator('[data-act=go-now]').click();

    const shots = new Set();
    for (let i = 0; i < 300; i++) {
      if (await page.locator('.finish').isVisible()) break;
      // 口袋模式會鎖螢幕，3 秒沒有感測器資料會自動改手動
      const lock = page.locator('.lock').filter({ visible: true }).first();
      if (await lock.count() && !shots.has('lock')) { shots.add('lock'); await expectNoLayoutBreak(page, '08-workout-lock'); }
      const plus = page.locator('[data-act=rep-plus]');
      const done = page.locator('[data-act=set-done]').filter({ visible: true }).first();
      const skip = page.locator('[data-act=rest-skip]');
      const go = page.locator('[data-act=go-now]');
      const skipBlock = page.locator('[data-act=skip-block]');
      if (await skipBlock.isVisible()) {
        if (!shots.has('free')) { shots.add('free'); await expectNoLayoutBreak(page, '09b-workout-warmup'); }
        await skipBlock.click();
      } else if (await skip.isVisible()) {
        if (!shots.has('rest')) { shots.add('rest'); await expectNoLayoutBreak(page, '10-workout-rest'); }
        await skip.click();
      } else if (await go.isVisible()) {
        await go.click();
      } else if (await done.isVisible()) {
        if (await plus.isVisible()) {
          for (let k = 0; k < 3; k++) await plus.click();
          if (!shots.has('active')) { shots.add('active'); await expectNoLayoutBreak(page, '09-workout-active'); }
        }
        await done.click();
      } else {
        await page.waitForTimeout(500);
      }
    }
    await expect(page.locator('.finish')).toBeVisible();
    await expect(page.locator('.finish .newb')).toContainText('勤勞的肌肉');
    await expect(page.locator('.finish .drops')).toContainText('🍙');
    await expectNoLayoutBreak(page, '11-finish');
    expect(shots.has('active')).toBeTruthy();
    expect(shots.has('free')).toBeTruthy(); // 有暖身／間歇／收操
    // 語音教練：預設撒嬌麻吉、台灣中文；每句都要填好變數
    const said = await spoken(page);
    expect(said.length).toBeGreaterThan(8);
    for (const x of said) { expect(x.text).not.toMatch(/[{}]|undefined|NaN/); expect(x.lang).toBe('zh-TW'); }
    expect(said.some(x => x.text.includes('暖身'))).toBeTruthy();
    expect(said.some(x => x.text.includes('第1組'))).toBeTruthy();
  });
});

test.describe('每週 333', () => {
  test('首頁卡片：本週滿 30 分鐘的天數、麻吉情勒', async ({ page }) => {
    const t = today();
    const st = guestState();
    // 本週今天以前的日子，最多兩天標成「滿 30 分鐘」
    const past = weekDays(t).filter(d => d < t).slice(-2);
    for (const d of past) st.history[d] = { ...(st.history[d] || {}), sessions: 1, long: 1, minutes: 32 };
    await prepare(page, st);
    await page.goto('/');
    const card = page.locator('#w333');
    await expect(card).toBeVisible();
    await expect(card.locator('.tag')).toHaveText(`${past.length} / 3 天`);
    await expect(card.locator('.dots333 i.on')).toHaveCount(past.length);
    await expect(card.locator('.dots333 i')).toHaveCount(3);
    await card.scrollIntoViewIfNeeded();
    await expectNoLayoutBreak(page, '03b-home-333');
  });

  test('「輕鬆」算不到 333，會提醒換難度', async ({ page }) => {
    await prepare(page, guestState({ profile: { ...guestState().profile, difficulty: 1 } }));
    await page.goto('/');
    await expect(page.locator('#w333')).toContainText('算不到 333');
    await page.locator('#w333 [data-act=tab]').click();
    await expect(page.locator('nav.tabs [data-v=me].on')).toBeVisible();
  });
});

test.describe('新舊檔案混用', () => {
  test('手機拿到快取的舊 index.html（沒有 #shell、#navbar），新程式也要能按', async ({ page }) => {
    // PR #4 以前的 index.html
    const old = `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<meta name="theme-color" content="#58cc02"><link rel="manifest" href="manifest.webmanifest">
<title>麻吉健身</title><link rel="stylesheet" href="style.css"></head>
<body><div id="app"></div><div id="modal"></div><div id="toast"></div><script src="app.js" type="module"></script></body></html>`;
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await prepare(page, guestState());
    await page.route(u => new URL(u).pathname === '/', r => r.fulfill({ body: old, contentType: 'text/html' }));
    await page.goto('/');
    await expect(page.locator('[data-act=start]')).toBeVisible();
    await expect(page.locator('#crash')).toHaveCount(0);
    expect(errors).toEqual([]);
    await page.locator('nav.tabs [data-v=me]').click();
    await expect(page.locator('nav.tabs [data-v=me].on')).toBeVisible();
    await page.locator('nav.tabs [data-v=home]').click();
    await page.locator('[data-act=cardio-open]').click();
    await expect(page.locator('#cardio')).toBeVisible();
    await expectNoLayoutBreak(page, '03f-old-index');
  });
});

test.describe('測試環境', () => {
  test('畫面上方有「測試環境」標示、標題加 🧪，正式站沒有', async ({ page }) => {
    await prepare(page, guestState());
    await page.goto('/');
    await expect(page.locator('[data-act=start]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains('staging'))).toBe(false);
    await page.route('**/api/config', r => r.fulfill({ json: { googleClientId: '', devLogin: false, env: 'staging' } }));
    await page.reload();
    await expect(page.locator('html.staging')).toHaveCount(1);
    await expect(page).toHaveTitle(/^🧪 /);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('shell'), '::after').content)).toContain('測試環境');
    await expectNoLayoutBreak(page, '03e-home-staging');
  });
});

test.describe('有氧紀錄', () => {
  test('訪客記一筆慢跑：預覽、結果、首頁和 333 卡片跟著變', async ({ page }) => {
    const t = today();
    // 本週還沒有滿 30 分鐘的紀錄、今天還沒運動
    await prepare(page, guestState({ history: {}, cardio: [] }));
    await page.goto('/');
    await expect(page.locator('#w333 .dots333 i.on')).toHaveCount(0);
    await page.locator('[data-act=cardio-open]').click();
    const f = page.locator('#cardio');
    await expect(f).toBeVisible();
    await expectNoLayoutBreak(page, '03c-cardio-form');
    await f.locator('label:has(input[value=jog])').click();
    await f.locator('label:has(input[name=quick][value="45"])').click();
    await expect(f.locator('[name=minutes]')).toHaveValue('45');
    await expect(page.locator('#cardiopv')).toContainText('算進每週 333');
    await expect(page.locator('#cardiopv')).toContainText('連勝 +1');
    await f.locator('[name=minutes]').fill('5');
    await expect(page.locator('#cardiopv')).toContainText('至少要 10 分鐘');
    await f.locator('[name=minutes]').fill('45');
    await page.locator('[data-act=cardio-save]').click();
    const sheet = page.locator('.msheet');
    await expect(sheet).toContainText('慢跑 45 分鐘');
    await expect(sheet).toContainText('連勝');
    await expectNoLayoutBreak(page, '03d-cardio-done');
    await sheet.locator('[data-act=mclose]').first().click();
    await closeCelebration(page); // 可能解鎖徽章
    await expect(page.locator('#cardiocard')).toContainText('慢跑 45 分鐘');
    await expect(page.locator('#w333 .dots333 i.on')).toHaveCount(1);
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('ilf-state-v1')));
    expect(st.lastDone).toBe(t);
    expect(st.history[t].long).toBe(1);
    expect(st.cardio[0]).toMatchObject({ type: 'jog', minutes: 45, date: t });
  });
});

test.describe('手機操作', () => {
  test.skip(({ isMobile }) => !isMobile, '只測手機');

  test('選單固定、不能選字、訓練畫面不能捲、返回鍵先問、橫拿會轉回直的', async ({ page }) => {
    await prepare(page, guestState());
    await page.goto('/');
    const vp = page.viewportSize();
    // 捲到底，底部選單還是貼在畫面最下面
    await page.locator('#app').evaluate(el => { el.scrollTop = el.scrollHeight; });
    const nav = await page.locator('nav.tabs').boundingBox();
    expect(Math.abs(nav.y + nav.height - vp.height)).toBeLessThan(2);
    expect(await page.evaluate(() => document.scrollingElement.scrollTop)).toBe(0);
    // 選單不在捲動區裡（iOS 點擊位置會對不準），而且整條每一點都點得到按鈕
    expect(await page.evaluate(() => !!document.querySelector('#app nav.tabs'))).toBe(false);
    const dead = await page.evaluate(() => {
      const n = document.querySelector('nav.tabs').getBoundingClientRect(), out = [];
      for (let y = n.top + 0.5; y < n.bottom; y += 4) for (let x = 0.5; x < innerWidth; x += 8)
        if (!document.elementFromPoint(x, y)?.closest('nav.tabs button')) out.push(`${Math.round(x)},${Math.round(y)}`);
      return out;
    });
    expect(dead, '選單點不到的位置').toEqual([]);
    await page.locator('nav.tabs [data-v=me]').click({ position: { x: 5, y: 2 } });
    await expect(page.locator('nav.tabs [data-v=me].on')).toBeVisible();
    await page.locator('nav.tabs [data-v=home]').click();
    // 不能長按選字，輸入框可以
    expect(await page.evaluate(() => getComputedStyle(document.body).webkitUserSelect || getComputedStyle(document.body).userSelect)).toBe('none');
    // 訓練畫面是全螢幕，不能捲
    await page.locator('[data-act=start]').click();
    await expect(page.locator('[data-act=go-now]')).toBeVisible();
    expect(await page.locator('#app').evaluate(el => getComputedStyle(el).overflowY)).toBe('hidden');
    // 返回鍵：不離開訓練，跳出「要放棄嗎」
    await page.goBack();
    await expect(page.locator('[data-act=quit-confirm]')).toBeVisible();
    await expect(page.locator('.wk')).toBeVisible();
    await page.locator('[data-act=mclose]').click();
    // 橫拿：整個畫面轉回直的，還是蓋滿整個螢幕
    await page.setViewportSize({ width: vp.height, height: vp.width });
    if (Math.min(vp.width, vp.height) >= 600) { // 平板橫拿本來就好用，不轉
      await expect(page.locator('html.rot')).toHaveCount(0);
      return;
    }
    await expect(page.locator('html.rot')).toHaveCount(1);
    await expectNoLayoutBreak(page, '07b-workout-landscape');
    const shell = await page.locator('#shell').boundingBox();
    expect(Math.abs(shell.width - vp.height)).toBeLessThan(2);
    expect(Math.abs(shell.height - vp.width)).toBeLessThan(2);
    await page.setViewportSize(vp);
    await expect(page.locator('html.rot')).toHaveCount(0);
  });
});

test.describe('養麻吉', () => {
  test('訪客：餵食、長大、孵蛋、換出戰、6 個分頁塞得下', async ({ page }) => {
    const t = today();
    const pet = (id, species, name, xp, full) => ({ id, species, name, xp, full, at: t, reps: { leg: 40, chest: 30, core: 10 }, born: t });
    await prepare(page, guestState({ inv: { kibble: 3, protein: 1, shard: 12 }, pets: { active: 'a', list: [
      pet('a', 'jiji', '柳丁麻吉', 115, 20), pet('b', 'matcha', '抹茶麻吉很長很長的名字', 900, 80), pet('c', 'mango', '芒果冰', 0, 0)] } }));
    await page.goto('/');
    // 首頁提醒麻吉餓了
    await expect(page.locator('#pethome')).toContainText('肚子餓了');
    await tab(page, 'pet');
    await expect(page.locator('.pethero .mascot svg')).toBeVisible();
    await expect(page.locator('.pets .petc')).toHaveCount(6); // 3 隻 + 3 個還沒孵到的品種
    await expectNoLayoutBreak(page, '30-pet-guest');
    // 餵一次就從「寶寶」長成「幼幼」
    await page.locator('[data-act=pet-feed][data-food=kibble]').click();
    await expect(page.locator('.msheet')).toContainText('長大了');
    await expectNoLayoutBreak(page, '31-pet-grew');
    await page.locator('.msheet [data-act=mclose]').click();
    await expect(page.locator('[data-act=pet-feed][data-food=kibble] small')).toContainText('×2');
    // 孵蛋：10 片碎片 → 新的品種，自動出戰
    await page.locator('[data-act=pet-hatch]').click();
    await expect(page.locator('.msheet')).toContainText('的蛋');
    await expectNoLayoutBreak(page, '32-pet-hatch');
    await page.locator('.msheet [data-act=mclose]').click();
    await expect(page.locator('.pets .petc:not(.unknown)')).toHaveCount(4);
    await expect(page.locator('.petc.on')).toContainText('蛋');
    // 換成成年的抹茶麻吉
    await page.locator('.petc[data-id=b]').click();
    await expect(page.locator('.petc.on')).toContainText('出戰中');
    await expect(page.locator('.pname')).toHaveText('抹茶麻吉很長很長的名字');
    await expect(page.locator('.tag.g')).toContainText('大力士・成年');
    await expectNoLayoutBreak(page, '33-pet-adult');
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('ilf-state-v1')));
    expect(st.inv).toEqual({ kibble: 2, protein: 1, shard: 2 });
    expect(st.pets.active).toBe('b');
    // 6 個分頁按鈕都在畫面內
    const boxes = await page.locator('nav.tabs button').evaluateAll(bs => bs.map(b => b.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(6);
    const w = page.viewportSize().width;
    for (const b of boxes) { expect(b.left).toBeGreaterThanOrEqual(0); expect(b.right).toBeLessThanOrEqual(w + 0.5); }
  });
});

test.describe('語音教練', () => {
  test('換成英文＋熱血教練，訓練時用英文講', async ({ page }) => {
    await prepare(page, guestState());
    await page.goto('/');
    await tab(page, 'me');
    const card = page.locator('#voicecard');
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('.pcard')).toHaveCount(4);
    await expectNoLayoutBreak(page, '12-voice-settings');

    await card.locator('.pcard', { hasText: '熱血教練' }).locator('input').check({ force: true });
    await expect(page.locator('#voicecard .pcard.on')).toContainText('熱血教練');
    await page.locator('#voicecard select[data-voice=lang]').selectOption('en');
    await expect(page.locator('#voicecard select[data-voice=locale] option')).toHaveCount(5);
    await page.locator('#voicecard select[data-voice=locale]').selectOption('en-GB');
    await expectNoLayoutBreak(page, '13-voice-settings-en');
    let said = await spoken(page);
    expect(said.at(-1).lang).toBe('en-GB'); // 換設定會試聽

    const before = said.length;
    await tab(page, 'home');
    await page.locator('[data-act=start]').click();
    await expect(page.locator('[data-act=go-now]')).toBeVisible();
    await page.locator('[data-act=go-now]').click();
    said = (await spoken(page)).slice(before);
    const lines = said.map(x => x.text).join(' | ');
    expect(lines).toMatch(/Warm-up for \d+ seconds/);
    expect(said.every(x => x.lang === 'en-GB')).toBeTruthy();
    expect(lines).not.toMatch(/[\u4e00-\u9fff]/); // 英文語音不能夾中文
  });
});

test.describe('登入後', () => {
  test('首頁、聯賽、好友、商店、我的、收件匣、iPhone 健康同步', async ({ page, request }) => {
    const suffix = Math.random().toString(36).slice(2, 7);
    // 好友 B（用另一組 cookie）
    const b = await devLogin(request, '隔壁很會練的阿明' + suffix);
    // 自己
    await devLogin(page.request, '超級無敵想變瘦的小胖胖' + suffix);
    await apiCall(page.request, 'POST', '/me/import', { today: today(), state: { gems: 2000 } }); // 夠買麻吉的佈景和衣服
    const bMe = await apiCall(request, 'GET', `/me?today=${new Date().toISOString().slice(0, 10)}`);
    await apiCall(page.request, 'POST', '/friends/request', { code: bMe.user.friendCode });
    const inc = await apiCall(request, 'GET', `/friends?today=${new Date().toISOString().slice(0, 10)}`);
    await apiCall(request, 'POST', '/friends/respond', { id: inc.incoming[0].id, accept: true });
    expect(b.user || b).toBeTruthy();

    await prepare(page, guestState({ history: {}, weights: [] }));
    await page.goto('/');
    await expect(page.locator('.bell')).toBeVisible();
    // 第一次同步會補發徽章（匯入的 9 天連勝）→ 慶祝畫面
    await closeCelebration(page, '20-badge-celebrate');
    await expect(page.locator('[data-act=checkin]')).toBeVisible();
    await expect(page.locator('#quests .quest').first()).toBeVisible();
    await expectNoLayoutBreak(page, '21-home-online');

    await page.locator('[data-act=checkin]').click();
    await expect(page.locator('.ck .got').first()).toBeVisible();
    await closeCelebration(page);

    await tab(page, 'league');
    await expect(page.locator('#lg .card, #lg .ranks').first()).toBeVisible();
    await expectNoLayoutBreak(page, '22-league');
    await page.locator('[data-act=lgtab][data-t=friends]').click();
    await expect(page.locator('#lg .rk').first()).toBeVisible();
    await expectNoLayoutBreak(page, '23-league-friends');

    await tab(page, 'friends');
    await expect(page.locator('#fr .fr').first()).toBeVisible();
    await expectNoLayoutBreak(page, '24-friends');
    await page.locator('#fr [data-act=poke]').first().click();
    await expect(page.locator('#fr [data-act=poke][disabled]')).toBeVisible();
    expect(await closeCelebration(page, '24b-badge-celebrate-poke')).toBeTruthy(); // 第一次戳 → 監督者徽章

    await tab(page, 'shop');
    await expect(page.locator('#shop .shopi').first()).toBeVisible();
    await expectNoLayoutBreak(page, '25-shop');

    // 養麻吉：買佈景、衣服、奶昔 → 麻吉分頁換上、餵食
    for (const item of ['scene-park', 'body-hoodie', 'protein']) await apiCall(page.request, 'POST', '/shop/buy', { today: today(), item });
    await tab(page, 'pet');
    await expect(page.locator('#wardrobe .chip')).toHaveCount(2);
    await page.locator('#wardrobe .chip', { hasText: '河濱公園' }).click();
    await expect(page.locator('.pethero.scene-park')).toBeVisible();
    await page.locator('#wardrobe .chip', { hasText: '帽 T' }).click();
    await expect(page.locator('.pethero svg [clip-path]')).toBeAttached();
    await page.locator('[data-act=pet-feed][data-food=protein]').click();
    await expect(page.locator('[data-act=pet-feed][data-food=protein] small')).toContainText('×0');
    await expectNoLayoutBreak(page, '28-pet-online');

    await tab(page, 'me');
    await expect(page.locator('#badges .bdg').first()).toBeVisible();
    await expect(page.locator('#badges [data-id=friends] .pips i.on')).toHaveCount(1);
    await expect(page.locator('#health [data-act=health-token]')).toBeVisible();
    await page.locator('#health [data-act=health-token]').click();
    await expect(page.locator('#health code').nth(1)).toContainText('Bearer ilf_');
    await page.locator('#health details summary').click();
    await expectNoLayoutBreak(page, '26-me-online-health');

    // 用捷徑的方式送體重進來，回到我的頁面要看得到
    const token = (await page.locator('#health code').nth(1).innerText()).replace('Bearer ', '').trim();
    const r = await request.post('/api/health/import?text=1', { headers: { authorization: `Bearer ${token}` }, data: { weight: '88.8 kg', bodyFat: '0.25' } });
    expect(await r.text()).toContain('88.8');

    await page.locator('.bell').click();
    await expect(page.locator('.msheet .inbox')).toBeVisible();
    await expectNoLayoutBreak(page, '27-inbox');
  });
});
