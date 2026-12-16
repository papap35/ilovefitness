# 肌肌健身 I Love Fitness 💪🧡

一個會**情勒你每天運動**的健身 PWA。吉祥物「肌肌」會依照時間、連勝狀態改變表情與台詞：早上溫柔提醒、晚上開始哀怨、斷連勝會哭給你看。

前端是純靜態 PWA，後端跑在 **Cloudflare Workers + D1**，用 **Google 登入**。

## 功能

### 自己練
- **手機感測器自動數次數**：深蹲／弓箭步／開合跳／高抬腿（口袋偵測）、捲腹（胸口傾角）、伏地挺身（鼻子碰螢幕）、棒式（計時＋晃動偵測）
- **中文語音教練**：報數、「最後三下」、休息倒數、偷懶時碎念
- **口袋模式**：螢幕常亮＋防誤觸鎖定
- **3 分鐘急救版**：沒力的時候保住連勝
- 體重紀錄曲線、每日提醒（通知／背景同步／行事曆 .ics）、離線可用

### 登入後（Cloudflare 後端）
| 系統 | 內容 |
|---|---|
| 🔥 連勝 | 伺服器結算；漏掉的天數先用 🧊 連勝凍結抵；斷掉 2 天內可以用 🩹 連勝修復救回 |
| 📅 每日簽到 | 7 天一輪：10 / 15 / 20 / 25 / 30 / 40 / 80 💎，第 7 天再送 🧊；斷一天從頭開始 |
| 🎯 每日任務 | 每天 3 個（完成訓練＋2 個隨機：累計次數、早起運動、戳好友、記體重…），全部領完開 🎁 寶箱 |
| 🏆 每週聯賽 | 青銅→白銀→黃金→藍寶石→紅寶石→翡翠→紫水晶→珍珠→黑曜石→鑽石；同段位 30 人一組比本週 XP，前 7 升級、後 5 降級，前三名 💎 100 / 60 / 40；每週一 00:00（台灣時間）由 Cron 結算 |
| 👥 好友 | 6 碼好友代碼／邀請連結 `?add=CODE`；看誰今天還沒動、👉 戳他、👏 幫他加油；兩人同一天都運動累積 🤝 好友連勝；你練完時會通知還沒練的好友（社交壓力） |
| 📊 排行榜 | 聯賽組內排名＋好友週排行 |
| 💎 鑽石商店 | 連勝凍結 100、連勝修復 350、雙倍經驗券 150、肌肌造型（頭帶、墨鏡、棒球帽、皇冠） |
| 🔔 收件匣 | 被戳、被加油、好友邀請、好友連勝、聯賽升降級 |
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
.github/workflows/ci.yml  每次 push / PR 跑測試與打包檢查
```

## 分支流程（GitHub Flow）

```
feature/xxx ──PR（CI 要綠）──▶ main ──Cloudflare 自動部署──▶ https://ilovefitness.papap35.workers.dev
```
- `main`：正式版，受保護（必須透過 PR、CI 通過才能合併、禁止強制推送與刪除）
- 新功能／修 bug：從 `main` 開分支（`feature/…`、`fix/…`），推上去會自動跑 CI，Cloudflare 也會產生一個預覽版本
- PR 合併進 `main` → Cloudflare Workers Builds 自動部署到正式站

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
