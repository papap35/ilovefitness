# 麻吉健身 I Love Fitness 💪🧡

一個會**情勒你每天運動**的健身 PWA。吉祥物「麻吉」會依照時間、連勝狀態改變表情與台詞：早上溫柔提醒、晚上開始哀怨、斷連勝會哭給你看。

前端是純靜態 PWA，後端跑在 **Cloudflare Workers + D1**，用 **Google 登入**。

> 📄 產品規格看 [docs/SPEC.md](docs/SPEC.md)，接下來要做的事看 [docs/BACKLOG.md](docs/BACKLOG.md)。

## 功能

### 自己練
- **手機感測器自動數次數**：深蹲／弓箭步／開合跳／高抬腿（口袋偵測）、捲腹（胸口傾角）、伏地挺身（鼻子碰螢幕）、棒式（計時＋晃動偵測）
- **中文語音教練**：報數、「最後三下」、休息倒數、偷懶時碎念
- **口袋模式**：螢幕常亮＋防誤觸鎖定
- **3 分鐘急救版**：沒力的時候保住連勝
- **5 個難度**：每次都是「暖身 → 肌力動作 → 衝刺間歇（拉心跳）→ 收操伸展」，暖身／間歇／收操都可以跳過

  | 難度 | 長度（Lv1～滿級） | 內容 |
  |---|---|---|
  | 🙂 輕鬆 | 13～15 分 | 3 個動作 × 2 組，沒有間歇；先養成習慣 |
  | 😤 普通 | 31～35 分 | 4 個動作 × 3 組＋10 回合 20 秒間歇；**達到運動 333（每週 3 次、每次 30 分、心跳 130）** |
  | 💪 認真 | 39～45 分 | 5 個動作 × 4 組＋10 回合 30 秒間歇 |
  | 🔥 地獄 | 48～55 分 | 6 個動作 × 4 組＋12 回合 30 秒間歇 |
  | 👹 魔王 | 60～70 分 | 6 個動作 × 5 組＋14 回合 40 秒間歇 |

  等級越高每組次數越多（每級 +2%，最多 +50%）。課表規則在 `public/plan.js`，`test/plan.test.js` 會檢查每個難度的長度
- 體重紀錄曲線、每日提醒（通知／背景同步／行事曆 .ics）、離線可用

### 🎙️ 語音教練
- **4 種教練個性**：🥺 撒嬌麻吉（預設，黏人愛情勒）、🔥 熱血教練、😏 毒舌損友、🌿 溫柔陪伴，每種都有自己的台詞、音調和語速
- **多國語言＋腔調**：中文（台灣／中國大陸／香港粵語發音）、English（美／英／澳／印／愛爾蘭）、日本語；可以從裝置上有的聲音裡挑，自動優先選「增強版／高品質」的
- 訓練中的關鍵時刻都有話講：開始、一半、最後三下、**破個人紀錄**（每個動作一組的最佳紀錄）、每組完成、休息倒數、偷懶、晃太大、棒式倒數、全部完成、想放棄；越接近終點報數音調越高
- 同一個時刻的台詞會全部輪過一次才重複；台詞都在 `public/coach.js`，要加句子或加語言改那裡就好
- 用的是裝置內建的語音（Web Speech API），免費、離線也能用；能選哪些聲音由手機決定

### 🐣 養麻吉（電子寵物）
- 練完會掉東西：一般訓練 🍙 能量飯糰 ×2~3，35% 機率 🧩 蛋碎片、10% 機率 🥤 高蛋白奶昔；急救版 🍙 ×1；每日任務寶箱、第 7 天簽到、解鎖徽章也送 🧩
- **餵食**讓麻吉成長：🥚 蛋 → 寶寶（20）→ 幼幼（120）→ 少年（350）→ 成年（800）。每天會餓 30 飽足度
- **進化**：出戰中的麻吉會記下你帶牠練了哪些部位，成年那一刻變身成 👟 飛毛腿（穿跑鞋）／🦸 大力士（披風）／🥇 鐵肚皮（冠軍腰帶）
- **孵蛋**收集不同的麻吉：10 片 🧩 孵一顆蛋，優先孵還沒有的品種。柳丁（普通）、麻糬／豆腐（少見）、抹茶／珍奶（稀有）、芒果冰（傳說），最多養 12 隻，可以換出戰、改名
- **不會死**：餓到 0 會睡著；餓扁又 3 天沒運動會「離家出走」留紙條，練一次就回來
- 登入後可以在商店買 👕 衣服（運動背心、帽 T、球衣）和 🏞️ 佈景（健身房、河濱公園、墾丁海灘、夜市、外太空），好友看得到你出戰的麻吉
- 規則都在 `public/pets.js`（前端訪客模式和 Worker 共用）；訪客的麻吉存在手機上，登入後以雲端的為準（目前不會把訪客的麻吉搬上雲端）

### 登入後（Cloudflare 後端）
| 系統 | 內容 |
|---|---|
| 🔥 連勝 | 伺服器結算；漏掉的天數先用 🧊 連勝凍結抵；斷掉 2 天內可以用 🩹 連勝修復救回 |
| 📅 每日簽到 | 7 天一輪：10 / 15 / 20 / 25 / 30 / 40 / 80 💎，第 7 天再送 🧊；斷一天從頭開始 |
| 🎯 每日任務 | 每天 3 個（完成訓練＋2 個隨機：累計次數、早起運動、戳好友、記體重…），全部領完開 🎁 寶箱 |
| 🏆 每週聯賽 | 青銅→白銀→黃金→藍寶石→紅寶石→翡翠→紫水晶→珍珠→黑曜石→鑽石；同段位 30 人一組比本週 XP，前 7 升級、後 5 降級，前三名 💎 100 / 60 / 40；每週一 00:00（台灣時間）由 Cron 結算 |
| 👥 好友 | 6 碼好友代碼／邀請連結 `?add=CODE`；看誰今天還沒動、👉 戳他、👏 幫他加油；兩人同一天都運動累積 🤝 好友連勝；你練完時會通知還沒練的好友（社交壓力） |
| 📊 排行榜 | 聯賽組內排名＋好友週排行 |
| 💎 鑽石商店 | 連勝凍結 100、連勝修復 350、雙倍經驗券 150、高蛋白奶昔 40、麻吉造型（頭帶、墨鏡、棒球帽、皇冠）、衣服 300～600、佈景 250～1000 |
| 🔔 收件匣 | 被戳、被加油、好友邀請、好友連勝、聯賽升降級 |
| 🏅 成就徽章 | 21 種徽章、最多 5 階（銅→銀→金→白金→鑽石）：連勝、訓練次數、累計次數、深蹲、伏地挺身、棒式、早鳥、深夜救援、急救、等級、全勤、寶箱、揪團、監督者、啦啦隊、神隊友、聯賽、週冠軍、減重、記體重、健康連線。解鎖送 💎 10～150，跳慶祝畫面；可以看好友的徽章牆。訪客模式也有（不含社交類） |
| 🍎 iPhone 健康 App | 小米體重計的體重／體脂透過 iOS 捷徑自動同步（見下方說明） |
| 📲 Web Push 推播 | App 沒開也會跳通知：被戳／加油、好友練完了、好友邀請、好友連勝、聯賽結算；**每日提醒**（依你手機時區、在你設定的時間）和 22:00 **「連勝快斷了」警告**。可分別關掉「每日」和「好友」兩類 |

- 第一次登入時，訪客模式累積的進度會自動帶上雲端（只會帶一次）
- 推播用 WebCrypto 自己實作 RFC 8291（aes128gcm）＋ VAPID，不需要第三方服務；VAPID 金鑰第一次用到時自動產生並存在 D1（想自己管可以設 `VAPID_PRIVATE_JWK` secret）。iPhone 需要 iOS 16.4 以上，而且要「加入主畫面」後從主畫面打開
- 鑽石異動都記在 `gem_ledger`；經驗值上限、重複訓練減半、日期驗證等基本防作弊

## 專案結構
```
public/            前端 PWA（index.html, app.js, api.js, style.css, sw.js, icons）
src/index.js       Worker 進入點、API 路由
src/auth.js        Google ID token 驗證（WebCrypto RS256）、session cookie
src/game.js        遊戲規則（連勝、獎勵、簽到、任務、商店、聯賽結算）
src/league.js      聯賽分組與每週結算
migrations/        D1 資料表
test/              單元測試（npm test）與 API 冒煙測試（test/smoke.mjs）
src/migrate.js     Worker 自動建立/更新資料表
src/push.js        Web Push 加密、VAPID、送出推播
src/reminders.js   每 15 分鐘依時區送每日提醒／連勝警告
src/achievements.js 成就徽章統計與發獎（定義在 public/badges.js，前後端共用）
src/health.js      iOS 捷徑送來的體重資料解析
public/coach.js    語音教練：多國語言 × 教練個性 × 訓練時刻的台詞、挑系統語音
public/plan.js     課表：動作資料、5 個難度、每天輪替、時間估算（前端和測試共用）
public/week.js     每週 333：週一換週、滿 30 分鐘的天數、麻吉的情勒台詞（前端、Worker、測試共用）
public/cardio.js   有氧紀錄：種類、分鐘數和每日上限、經驗值（前端、Worker、測試共用）
public/pets.js     養麻吉：品種、成長、飽足度、進化、掉落、孵蛋（前後端共用）
e2e/               Playwright E2E：各種螢幕尺寸的跑版檢查
.github/workflows/ci.yml  每次 push / PR 跑測試與打包檢查
```

## 分支流程（GitHub Flow）

```
feature/xxx ──推上去──▶ 測試環境 https://ilovefitness-staging.papap35.workers.dev（獨立資料庫）
     │
     └──PR（CI 要綠）──▶ main ──Cloudflare 自動部署──▶ 正式站 https://ilovefitness.papap35.workers.dev
```
- `main`：正式版，受保護（必須透過 PR、CI 通過才能合併、禁止強制推送與刪除）
- 新功能／修 bug：從 `main` 開分支（`feature/…`、`fix/…`），推上去會自動跑 CI，並部署到**測試環境**，可以先用手機試
- PR 合併進 `main` → 才會部署到正式站
- 測試環境只有一個：哪個分支最後推，測試環境就是那個版本（合併後 `main` 也會再部署一次）

## 部署（Cloudflare Workers Builds）

部署由 Cloudflare 連動 GitHub 處理，不需要在 GitHub 放任何 Token。

### 第一次設定
1. Cloudflare 後台 → **Workers & Pages** → `ilovefitness` → **Settings → Build**
   - Git repository：`papap35/ilovefitness`
   - **Branch control → Production branch：`main`**
   - Build command：留空；Deploy command：`npx wrangler deploy`（預設值）
2. 第一次部署時 wrangler 會**自動建立** D1 資料庫 `ilovefitness`；Worker 第一次收到請求時會**自動建立資料表**（`src/migrate.js`，紀錄和 `wrangler d1 migrations` 共用）
3. 設定 Google 登入：
   - [Google Cloud Console → 憑證](https://console.cloud.google.com/apis/credentials) →「OAuth 用戶端 ID」→「網頁應用程式」
   - 「已授權的 JavaScript 來源」：`https://ilovefitness.papap35.workers.dev`（本機測試再加 `http://localhost:8787`）
   - 回到 Cloudflare → `ilovefitness` → **Settings → Variables and Secrets** → 新增純文字變數 `GOOGLE_CLIENT_ID`
   - `wrangler.jsonc` 有 `keep_vars: true`，之後部署不會把它清掉
4. 打開 `https://ilovefitness.papap35.workers.dev/api/config`，看到 `googleClientId` 有值就完成了

### 測試環境（staging）

`wrangler.jsonc` 的 `env.staging`：獨立的 Worker `ilovefitness-staging`、獨立的 D1 `ilovefitness-staging`、獨立的限流計數。
正式站的資料完全碰不到；畫面上方會有橘色「🧪 測試環境」標示。`test/config.test.js` 會檢查兩邊沒有共用資料庫。

Cloudflare 後台設定（一次就好）：
1. **正式站不要讓分支上線**：`ilovefitness` → Settings → Build
   - 在「Build configuration」找「非正式分支的部署指令」（Non-production branch deploy command），要是 `npx wrangler versions upload`（只上傳、不上線），不能是 `npx wrangler deploy`
   - 如果「Branch control」（可能要按旁邊的編輯）有「非正式分支建置」的勾選框，取消勾選更好
   - `wrangler.jsonc` 已經設 `preview_urls: false`：就算分支上傳了版本，也沒有預覽網址可以打開，不會動到正式資料庫
2. **建立測試環境的 Worker**：Workers & Pages → Create → Import a repository → `papap35/ilovefitness`
   - Project name：`ilovefitness-staging`（要和 `env.staging.name` 一樣）
   - Deploy command：`npx wrangler deploy --env staging`
3. 建好後 `ilovefitness-staging` → Settings → Build → Branch control：
   - Production branch：`main`，部署指令 `npx wrangler deploy --env staging`
   - 勾選「Builds for non-production branches」，部署指令也是 `npx wrangler deploy --env staging`
4. 第一次部署會自動建立 D1 `ilovefitness-staging`，第一個請求自動建表
5. Google 登入：`ilovefitness-staging` → Settings → Variables and Secrets 加 `GOOGLE_CLIENT_ID`（和正式站同一個值），
   Google Cloud Console 的「已授權的 JavaScript 來源」加 `https://ilovefitness-staging.papap35.workers.dev`
6. 打開 `https://ilovefitness-staging.papap35.workers.dev/api/config`，看到 `"env":"staging"` 就完成了

本機跑測試環境的設定：`npx wrangler dev --env staging`

### 分支預覽（Builds → Previews，Cloudflare 公開測試版功能）
Builds 頁面的「Previews」會替每個分支各做一個預覽版本。`wrangler.jsonc` 的 `previews` 讓預覽改接**測試資料庫** `ilovefitness-staging`
（和測試環境共用測試資料），不會碰到正式資料；畫面一樣會顯示「🧪 測試環境」。
- 預覽每個分支網址不同，Google 登入要把網址加進 Google 後台才能用；要用手機完整測試（登入、推播、加到主畫面）請用上面的測試環境
- 後台 Previews → **Base**（預覽共用的基本設定）如果有 D1 綁定指向正式的 `ilovefitness`，請改成 `ilovefitness-staging` 或刪掉，以 `wrangler.jsonc` 為準
- 預覽建置如果失敗（例如找不到 `ilovefitness-staging`），先讓測試環境部署一次，第一次部署會建立這個資料庫

### 新增資料表欄位時
在 `migrations/` 加新的 `000N_xxx.sql`，並在 `src/migrate.js` 的 `MIGRATIONS` 加一行。部署後第一個請求會自動套用。

### Cloudflare 上用到的東西（全部免費額度內）
- **Workers + Static Assets**：API＋前端（`public/_headers` 設定 CSP、允許動作感測器等安全標頭）
- **Workers Builds**：連動 GitHub 自動部署
- **D1**：使用者、訓練、好友、聯賽、鑽石流水帳
- **Cron Triggers**：每 15 分鐘送每日提醒推播、結算到期的聯賽（週一 00:00 台灣時間）、清過期登入
- **Rate Limiting**：登入每 IP 每分鐘 10 次、寫入每人每分鐘 60 次
- **Observability**：Workers Logs，在後台 → `ilovefitness` → Logs 看錯誤

### 自訂網域（選用）
網域在 Cloudflare 上的話，在 `wrangler.jsonc` 加
`"routes": [{ "pattern": "fit.example.com", "custom_domain": true }]`，並把網域加進 Google 的「已授權的 JavaScript 來源」。

## 本機開發
```bash
printf 'DEV_LOGIN=1\nGOOGLE_CLIENT_ID=你的ID\n' > .dev.vars   # DEV_LOGIN 只在本機用，開啟免 Google 的測試登入
npm run dev                  # http://localhost:8787
npm test                     # 遊戲規則與 Google token 驗證的單元測試
node test/smoke.mjs          # 對本機 Worker 跑完整 API 流程
node test/push-mock.mjs      # 用假的推播服務測推播（要用 npx wrangler dev --test-scheduled 啟動）
```
手機感測器需要 HTTPS（或 localhost）。

## 測試
| 指令 | 內容 |
|---|---|
| `npm test` | 單元測試：遊戲規則、徽章判定、健康資料解析、語音台詞（每個語言 × 個性 × 時刻都要有、變數都要填得進去）、養麻吉規則（成長、餓、離家出走、進化、掉落、孵蛋機率）、Google token、推播加密、Service Worker |
| `npm run e2e` | Playwright E2E：自動用全新的本機 D1 開 `wrangler dev`，訪客＋登入兩種模式走過所有畫面（首頁、訓練倒數／計數／鎖定／休息／完成、麻吉（餵食、長大、孵蛋、換裝、佈景）、聯賽、好友、商店、我的、徽章、收件匣、健康同步），在 **1440 / 1024 桌機、iPad mini、Pixel 7、iPhone SE、320px 小螢幕** 檢查有沒有跑版 |
| `node test/smoke.mjs` | 對已經開著的本機 Worker 跑完整 API 流程 |

跑版檢查（`e2e/helpers.js`）會抓：水平捲軸、元素超出畫面左右、按鈕或標籤文字溢出、可以點的東西互相重疊、彈出視窗比螢幕高。每個畫面都會截圖附在報告裡；CI 失敗時到 Actions 的 **playwright-report** artifact 下載報告看截圖。第一次在自己電腦跑要先 `npx playwright install chromium`。

## iPhone 健康 App（小米體重計）同步
網頁 App（PWA）**沒辦法直接讀 HealthKit**，iPhone 也不支援 Web Bluetooth，所以不能直接連體重計。改用這條路：

```
小米體重計 ──藍牙──▶ Zepp Life / 小米運動健康 ──▶ Apple 健康 ──▶ iOS 捷徑 ──HTTPS──▶ POST /api/health/import
```

1. **Zepp Life**：我的 → 第三方接入 → Apple 健康，打開寫入「體重」「體脂率」。（用 **小米運動健康** 的話：設定 → 資料共享 → Apple 健康）
2. 麻吉健身「我的 → 🍎 iPhone 健康 App 同步」按 **產生捷徑金鑰**，畫面上有網址和金鑰可以複製（金鑰只顯示一次，只存雜湊）。
3. **捷徑 App** 新增捷徑：
   - 「尋找健康樣本」：類型 **體重**，排序 開始日期（最新到最舊），限制 1 筆
   - （選用）再一個「尋找健康樣本」：**體脂肪百分比**
   - 「取得 URL 內容」：網址貼上、方法 **POST**、標頭 `Authorization: Bearer ilf_…`、要求本文 **JSON**：`weight` = 健康樣本、`date` = 健康樣本的開始日期、`bodyFat` = 體脂樣本
   - 「顯示通知」：URL 的內容（網址有 `?text=1`，會回一句像「✅ 已同步 12-16 72.5 kg，比上次少 0.4 kg，麻吉超開心 🥳」）
4. **自動化**：個人自動化 → App → Zepp Life →「已關閉」→ 執行捷徑，關掉「執行前先詢問」。量完體重、關掉 Zepp Life 就自動同步；也可以再加一個每天早上固定時間執行當備案。

API 很寬鬆：`"72.5 kg"`、`"72,5 公斤"`、`"160 lb"`、`72.5` 都可以；體脂 `0.23`、`"23%"` 都可以；日期吃 ISO 8601、`2026/12/16`、`2026年12月16日 上午7:30`、`Dec 16, 2026 at 7:30 AM`，沒給就是今天（依使用者時區）；也可以一次送一整串（`weight` 和 `date` 都給清單）回填舊資料，最多 400 天。同一天只留一筆，後送進來的會蓋掉先前的（手動記錄也一樣）。

Android 的 Health Connect 一樣只有原生 App 能讀，網頁做不到；Android 用小米運動健康的使用者目前只能手動記錄。
