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

- 第一次登入時，訪客模式累積的進度會自動帶上雲端（只會帶一次）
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
```

## 部署到 Cloudflare（第一次）

### 1. Google 登入用的 OAuth Client ID
1. 到 [Google Cloud Console](https://console.cloud.google.com/apis/credentials) →「建立憑證」→「OAuth 用戶端 ID」→ 類型選「網頁應用程式」
2. 「已授權的 JavaScript 來源」加上你的網址，例如 `https://ilovefitness.<你的子網域>.workers.dev`（本機測試可加 `http://localhost:8787`）
3. 複製 Client ID，填到 `wrangler.jsonc` 的 `vars.GOOGLE_CLIENT_ID`

### 2. 建立 D1 資料庫
```bash
npm install
npx wrangler login
npx wrangler d1 create ilovefitness
```
把輸出的 `database_id` 貼到 `wrangler.jsonc`。

### 3. 部署
```bash
npm run deploy
```
（會先套用 `migrations/` 再部署 Worker；Cron Trigger 會自動生效）

### 之後自動部署（GitHub Actions）
`.github/workflows/deploy.yml` 會在推到 `main` 時跑測試再部署。到 GitHub repo → Settings → Secrets and variables → Actions 加上：
- `CLOUDFLARE_API_TOKEN`：Cloudflare 建 API Token，用「Edit Cloudflare Workers」範本並加上 D1 編輯權限
- `CLOUDFLARE_ACCOUNT_ID`

## 本機開發
```bash
printf 'DEV_LOGIN=1\nGOOGLE_CLIENT_ID=你的ID\n' > .dev.vars   # DEV_LOGIN 只在本機用，開啟免 Google 的測試登入
npm run dev                  # http://localhost:8787
npm test                     # 遊戲規則與 Google token 驗證的單元測試
node test/smoke.mjs          # 對本機 Worker 跑完整 API 流程
```
手機感測器需要 HTTPS（或 localhost）。
