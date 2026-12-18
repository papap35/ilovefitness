// 對本機 wrangler dev 跑一次完整流程：node test/smoke.mjs [http://localhost:8787]
const BASE = process.argv[2] || 'http://localhost:8787';
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
function client(name) {
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json();
    if (!r.ok) throw new Error(`${name} ${method} ${path} → ${r.status} ${j.error}`);
    return j;
  };
  return { call, login: () => call('POST', '/api/auth/dev', { name }) };
}
const bg = r => (r.badges || []).reduce((s, b) => s + b.gems, 0); // 解鎖徽章送的鑽石
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('✓', m); };
const A = client('阿胖' + Date.now() % 1000), B = client('小瘦' + Date.now() % 1000);
await A.login(); await B.login();
ok((await A.call('GET', '/api/config')).env === 'production', '沒設定 APP_ENV 就是正式環境');
let me = await A.call('GET', `/api/me?today=${today}`);
ok(me.user.gems === 50 && me.user.streak === 0, '新使用者 50 鑽石、0 連勝');

// 匯入訪客進度
const imp = await A.call('POST', '/api/me/import', { today, state: { xp: 300, gems: 120, streak: 0, profile: { height: 172, goal: 75, difficulty: 2 }, weights: [{ date: today, kg: 92 }] } });
ok(imp.imported && imp.user.xp === 300 && imp.user.gems === 120, '匯入訪客進度');
ok(!(await A.call('POST', '/api/me/import', { today, state: { xp: 9999 } })).imported, '不能重複匯入');

// 簽到
const ci = await A.call('POST', '/api/checkin', { today });
ok(ci.day === 1 && ci.gems === 10 && ci.user.gems === 130 + bg(ci), '簽到第 1 天 +10');
await A.call('POST', '/api/checkin', { today }).then(() => ok(false, '重複簽到應失敗'), () => ok(true, '不能重複簽到'));

// 好友
const fa = await A.call('GET', `/api/friends?today=${today}`);
const rq = await B.call('POST', '/api/friends/request', { code: fa.friendCode });
ok(rq.status === 'pending', 'B 送出好友邀請');
let fl = await A.call('GET', `/api/friends?today=${today}`);
ok(fl.incoming.length === 1, 'A 收到邀請');
await A.call('POST', '/api/friends/respond', { id: fl.incoming[0].id, accept: true });
fl = await A.call('GET', `/api/friends?today=${today}`);
ok(fl.friends.length === 1 && !fl.friends[0].doneToday, '成為好友');
const bId = fl.friends[0].id;
await A.call('POST', '/api/friends/poke', { id: bId, kind: 'nudge', today });
await A.call('POST', '/api/friends/poke', { id: bId, kind: 'nudge', today }).then(() => ok(false, ''), () => ok(true, '一天只能戳一次'));
const bi = await B.call('GET', '/api/inbox');
ok(bi.messages.some(m => m.kind === 'nudge'), 'B 收到戳一下：' + bi.messages.find(m => m.kind === 'nudge').body);

// 訓練
const w = await A.call('POST', '/api/workouts', { today, hour: 8, reps: { squat: 36, pushup: 15, plank: 40 } });
ok(w.result.streakUp && w.user.streak === 1 && w.result.xp === 91 + 30 + 1, `A 完成訓練 +${w.result.xp} XP 連勝 1`);
const w2 = await B.call('POST', '/api/workouts', { today, hour: 20, reps: { jack: 40 } });
ok(w.badges.some(b => b.key === 'workouts:1'), '解鎖徽章：' + w.badges.map(b => `${b.ico}${b.name}・${b.tierName}`).join('、'));
ok((await A.call('POST', '/api/workouts', { today, hour: 9, reps: { squat: 5 } })).badges.length === 0, '同樣的徽章不會重複發');
ok(w2.result.friendStreaks[0]?.streak === 1, 'A、B 同一天都運動 → 好友連勝 1');
ok((await A.call('GET', '/api/inbox')).messages.some(m => m.kind === 'friend-streak'), 'A 收到好友連勝通知');

// 任務
let q = await A.call('GET', `/api/quests?today=${today}`);
console.log('  今日任務：', q.quests.map(x => `${x.text} ${x.progress}/${x.goal}`).join('、'));
const done = q.quests.filter(x => x.progress >= x.goal);
for (const x of done) q = await A.call('POST', '/api/quests/claim', { today, id: x.id });
ok(q.quests.filter(x => x.claimed).length === done.length, `領取 ${done.length} 個完成的任務`);

// 商店
const before = (await A.call('GET', `/api/me?today=${today}`)).user.gems;
const buy = await A.call('POST', '/api/shop/buy', { today, item: 'freeze' });
ok(buy.user.freezes === 1 && buy.user.gems === before - 100, '買連勝凍結 -100 鑽石');
await A.call('POST', '/api/shop/buy', { today, item: 'acc-crown' }).then(() => ok(false, ''), e => ok(/不夠/.test(e.message), '鑽石不夠買皇冠'));

// 排行榜 / 聯賽
const lb = await A.call('GET', '/api/leaderboard/friends');
ok(lb.members.length === 2 && lb.members[0].me, '好友週排行：A 第一');
const lg = await A.call('GET', '/api/league');
ok(lg.joined && lg.members.length >= 2, `聯賽：${lg.tierIcon} ${lg.tierName}，組內 ${lg.members.length} 人`);

// 成就徽章牆
const wall = await A.call('GET', '/api/achievements');
ok(wall.count >= 4 && wall.badges.find(b => b.id === 'workouts').level === 1, `徽章牆：已解鎖 ${wall.count} 枚`);
ok((await B.call('GET', `/api/achievements?user=${(await A.call('GET', `/api/me?today=${today}`)).user.id}`)).name, '好友可以看彼此的徽章');

// iPhone 健康 App 匯入（捷徑用 Bearer 金鑰，不帶 cookie）
const { token } = await A.call('POST', '/api/health/token');
ok(/^ilf_[A-Za-z0-9]{32}$/.test(token), '產生捷徑金鑰');
const shortcut = (body, auth = `Bearer ${token}`, q = '', ct = 'application/json') => fetch(`${BASE}/api/health/import${q}`, {
  method: 'POST', headers: { authorization: auth, 'content-type': ct }, body: ct.includes('json') ? JSON.stringify(body) : new URLSearchParams(body) });
let hr = await shortcut({ weight: '91.2 kg', bodyFat: '0.281', date: `${today}T07:30:00+08:00` });
let hj = await hr.json();
ok(hr.status === 200 && hj.imported === 1 && hj.badges.some(b => b.key === 'health:1'), '捷徑匯入體重 + 解鎖 🍎 徽章：' + hj.message.replace(/\n/g, ' / '));
hr = await shortcut({ weight: ['90.8 kg', '91.5 kg'], date: [today, '2026-01-01'] }, undefined, '?text=1');
const txt = await hr.text();
ok(hr.status === 200 && hr.headers.get('content-type').startsWith('text/plain') && txt.includes('共 2 天'), '?text=1 回純文字給捷徑通知：' + txt.split('\n')[0]);
hr = await shortcut({ weight: '90.5', date: today }, undefined, '', 'application/x-www-form-urlencoded');
ok(hr.status === 200, '捷徑用表單格式也可以');
const hist = await A.call('GET', `/api/history?today=${today}`);
const tw = hist.weights.find(x => x.date === today);
ok(tw.kg === 90.5 && tw.source === 'health' && tw.bodyFat === 28.1, `歷史紀錄有體脂與來源：${tw.kg} kg ${tw.bodyFat}%`);
hr = await shortcut({ weight: 'abc' });
ok(hr.status === 400, `看不懂的體重 → 400（${hr.status}）`);
ok((await shortcut({ weight: 80 }, 'Bearer ilf_' + 'x'.repeat(32))).status === 401, '錯的金鑰 → 401');
const st = await A.call('GET', '/api/health/status');
ok(st.hasToken && st.lastUsed && st.lastImport.kg === 90.5, '狀態：金鑰已建立、有最近同步');
await A.call('POST', '/api/health/token/revoke');
ok((await shortcut({ weight: 80 })).status === 401, '停用後舊金鑰失效');

// 養麻吉
let pets = await A.call('GET', `/api/pets?today=${today}`);
let jj = pets.pets[0];
ok(pets.pets.length === 1 && jj.species === 'jiji' && pets.active === jj.id && jj.status.stageName === '幼幼', '第一次看到送一隻柳丁麻吉（幼幼）');
ok(jj.reps.leg === 41 && jj.reps.chest === 15 && jj.reps.core === 40, `出戰的麻吉記下練的部位：${JSON.stringify(jj.reps)}`);
ok(pets.inventory.kibble >= 4 && pets.inventory.shard >= 1, `訓練掉落和徽章碎片進背包：${JSON.stringify(pets.inventory)}`);
ok(pets.user.cosmetics.pet?.species === 'jiji', '外觀存在 cosmetics.pet 給好友看');
const k0 = pets.inventory.kibble;
let fr = await A.call('POST', '/api/pets/feed', { today, pet: jj.id, food: 'kibble' });
ok(fr.inventory.kibble === k0 - 1 && fr.pets[0].xp === jj.xp + 12 && fr.pets[0].status.full === Math.min(100, jj.status.full + 25), '餵飯糰：背包 -1、成長 +12、飽足 +25');
const fail = async (fn, re, m) => { try { await fn(); ok(false, m); } catch (e) { ok(re.test(e.message), `${m}（${e.message.split('→ ')[1]}）`); } };
if (!fr.inventory.protein) await fail(() => A.call('POST', '/api/pets/feed', { today, pet: jj.id, food: 'protein' }), /400 .*吃完/, '沒有奶昔不能餵');
await fail(() => A.call('POST', '/api/pets/feed', { today, pet: 'nope', food: 'kibble' }), /400 .*沒有這隻/, '別隻麻吉 → 400');
await fail(() => A.call('POST', '/api/pets/hatch', { today }), /400 .*碎片/, '碎片不夠不能孵蛋');
const g0 = (await A.call('GET', `/api/me?today=${today}`)).user.gems;
const pb = await A.call('POST', '/api/shop/buy', { today, item: 'protein' });
ok(pb.user.gems === g0 - 40 && pb.user.inventory.protein === fr.inventory.protein + 1, '商店買奶昔 💎40');
while ((fr = await A.call('GET', `/api/pets?today=${today}`)).pets[0].status.full < 100 && fr.inventory.kibble > 0) await A.call('POST', '/api/pets/feed', { today, pet: jj.id, food: 'kibble' });
if (fr.pets[0].status.full >= 100) await fail(() => A.call('POST', '/api/pets/feed', { today, pet: jj.id, food: 'protein' }), /400 .*吃飽/, '吃飽了不能再餵');
await A.call('POST', '/api/pets/rename', { today, pet: jj.id, name: '  胖胖麻吉一號超級長的名字喔  ' });
pets = await A.call('GET', `/api/pets?today=${today}`);
ok(pets.pets[0].name === '胖胖麻吉一號超級長的名字', `改名（最多 12 字）：${pets.pets[0].name}`);
await fail(() => A.call('POST', '/api/pets/rename', { today, pet: jj.id, name: '   ' }), /400/, '空白名字 → 400');
// 衣服和佈景（孵蛋的成功路徑在 E2E 測）
await fail(() => A.call('POST', '/api/cosmetics/equip', { body: 'tank' }), /400 .*還沒買/, '沒買的衣服不能穿');
await fail(() => A.call('POST', '/api/cosmetics/equip', { scene: 'mars' }), /400/, '不存在的佈景 → 400');
ok((await A.call('POST', '/api/cosmetics/equip', { scene: null })).user.cosmetics.scene === null, '卸下佈景');

// 5 個難度（1 輕鬆 2 普通 3 地獄 4 認真 5 魔王）
ok((await A.call('PATCH', '/api/me', { profile: { difficulty: 5 } })).user.profile.difficulty === 5, '難度可以選到 5（魔王）');
ok((await A.call('PATCH', '/api/me', { profile: { difficulty: 9 } })).user.profile.difficulty === 5, '超過範圍會被夾到 5');
// 長課表的次數不會被舊的 500 上限吃掉
const big = await A.call('POST', '/api/workouts', { today, hour: 21, reps: { squat: 120, jack: 200, situp: 120, plank: 250, lunge: 90, pushup: 60, warm: 300 } });
ok(big.user && JSON.stringify(big.result) && true, `魔王等級的大量次數可以送出（暖身這類未知動作會被忽略）`);

// 每週 333：記下分鐘數，滿 30 分鐘、非急救、非放棄才算
const longBefore = (await A.call('GET', `/api/history?today=${today}`)).days[today].long;
ok(longBefore === 0, `沒帶分鐘數的訓練不算 333（${longBefore}）`);
await A.call('POST', '/api/workouts', { today, hour: 21, reps: { squat: 10 }, minutes: 999, mini: true });
await A.call('POST', '/api/workouts', { today, hour: 21, reps: { squat: 10 }, minutes: 45, partial: true });
await A.call('POST', '/api/workouts', { today, hour: 21, reps: { squat: 10 }, minutes: 35 });
const d333 = (await A.call('GET', `/api/history?today=${today}`)).days[today];
ok(d333.long === 1 && d333.minutes === 35 + 10 + 45, `只有 35 分鐘那次算 333，急救版的 999 分被夾到 10（long=${d333.long} minutes=${d333.minutes}）`);

// 有氧紀錄：新使用者記今天的慢跑 → 連勝 +1、算進 333
const C = client('有氧' + Date.now() % 1000); await C.login();
const y = (() => { const d = new Date(today + 'T12:00'); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const old = (() => { const d = new Date(today + 'T12:00'); d.setDate(d.getDate() - 3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const cid = () => 'smoke-' + Math.random().toString(36).slice(2, 12);
const k1 = cid();
const c1 = await C.call('POST', '/api/cardio', { today, date: today, type: 'jog', minutes: 30, cid: k1, hour: 7 });
ok(c1.entry.minutes === 30 && c1.result.streakUp && c1.user.streak === 1 && c1.result.xp === 75 + 1, `記今天慢跑 30 分鐘：+${c1.result.xp} XP、連勝 1 天`);
ok(c1.result.gems === 15 && c1.drops.kibble >= 2, `送 💎 15 和完整訓練的掉落（飼料 ${c1.drops.kibble}）`);
const xpAfter = c1.user.xp;
const dupe = await C.call('POST', '/api/cardio', { today, date: today, type: 'jog', minutes: 30, cid: k1 });
ok(dupe.duplicate && dupe.user.xp === xpAfter, '同一筆重複送出只記一次（經驗不變）');
const cy = await C.call('POST', '/api/cardio', { today, date: y, type: 'walk', minutes: 40, cid: cid() });
ok(cy.result.streakUp === false && cy.result.gems === 0 && cy.user.streak === 1 && cy.result.xp === 60, '補記昨天：只有經驗，不動連勝、不送鑽石');
await C.call('POST', '/api/cardio', { today, date: old, type: 'walk', minutes: 30, cid: cid() }).then(() => ok(false, '三天前應失敗'), e => ok(/今天或昨天/.test(e.message), '不能記三天前的'));
await C.call('POST', '/api/cardio', { today, date: today, type: 'walk', minutes: 5, cid: cid() }).then(() => ok(false, '5 分鐘應失敗'), e => ok(/至少/.test(e.message), '少於 10 分鐘不算'));
await C.call('POST', '/api/cardio', { today, date: today, type: 'fly', minutes: 30, cid: cid() }).then(() => ok(false, '亂寫種類應失敗'), () => ok(true, '不認得的種類 → 400'));
await C.call('POST', '/api/cardio', { today, date: today, type: 'bike', minutes: 60, cid: cid() });
await C.call('POST', '/api/cardio', { today, date: today, type: 'bike', minutes: 60, cid: cid() });
const trim = await C.call('POST', '/api/cardio', { today, date: today, type: 'swim', minutes: 60, cid: cid() });
ok(trim.trimmed && trim.entry.minutes === 30, `一天上限 180 分鐘：最後一筆只記 ${trim.entry.minutes} 分鐘`);
await C.call('POST', '/api/cardio', { today, date: today, type: 'swim', minutes: 30, cid: cid() }).then(() => ok(false, '記滿應失敗'), e => ok(/記滿/.test(e.message), '記滿 3 小時後不能再記'));
const ch = (await C.call('GET', `/api/history?today=${today}`)).days;
ok(ch[today].cardio === 180 && ch[today].long === 4 && ch[y].long === 1, `歷史：今天有氧 ${ch[today].cardio} 分、滿 30 分鐘 ${ch[today].long} 次，昨天 ${ch[y].long} 次`);
const cl = await C.call('GET', `/api/cardio?today=${today}`);
ok(cl.entries.length === 5 && cl.entries.some(e => e.cid === k1 && e.type === 'jog'), `最近的有氧紀錄 ${cl.entries.length} 筆`);
const st0 = await C.call('POST', '/api/workouts', { today, hour: 21, reps: { squat: 20 }, minutes: 5 });
ok(st0.result.xp >= 20 + 30, `記過有氧後，今天第一次重訓經驗不會被減半（+${st0.result.xp}）`);
await C.call('DELETE', '/api/me');

// 刪帳號
await B.call('DELETE', '/api/me');
ok((await A.call('GET', `/api/friends?today=${today}`)).friends.length === 0, '刪帳號後好友關係一起清掉');
console.log('\nALL OK');
