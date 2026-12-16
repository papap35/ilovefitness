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
scripts/ensure-d1.mjs  部署前自動找到/建立 D1 資料庫
.github/workflows/ci-deploy.yml  測試＋自動部署
```

## 部署到 Cloudflare（自動）

推到 GitHub 的**預設分支**就會自動：跑測試 → 找到或建立 D1 資料庫 → 套用 migrations → 部署 Worker → 健康檢查。
PR 和其他分支只跑測試與打包檢查。也可以在 Actions 頁面手動執行「CI / Deploy」。

只需要設定一次：

### 1. Cloudflare API Token
1. 註冊／登入 [Cloudflare](https://dash.cloudflare.com/)，先點一次左側 **Workers & Pages**（新帳號要在這裡開通 `workers.dev` 子網域）
2. [建立 API Token](https://dash.cloudflare.com/profile/api-tokens) → 使用範本 **Edit Cloudflare Workers**
3. 在權限再加一行：**Account → D1 → Edit**
4. 建立後複製 Token；Account ID 在 Workers & Pages 頁面右側

### 2. Google 登入的 Client ID
1. [Google Cloud Console → 憑證](https://console.cloud.google.com/apis/credentials) →「建立憑證」→「OAuth 用戶端 ID」→ 類型「網頁應用程式」（第一次會要求先設定 OAuth 同意畫面，選「外部」即可）
2. 「已授權的 JavaScript 來源」填 `https://ilovefitness.<你的子網域>.workers.dev`（第一次部署完 Actions 摘要會顯示網址；本機測試可再加 `http://localhost:8787`）
3. 不需要填「重新導向 URI」，也不需要 Client secret

### 3. 填進 GitHub
Repo → **Settings → Secrets and variables → Actions**：

| 種類 | 名稱 | 值 |
|---|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` | 步驟 1 的 Token |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | 帳號 ID（只有一個帳號時可省略） |
| Variable | `GOOGLE_CLIENT_ID` | 步驟 2 的 Client ID |

然後到 **Actions → CI / Deploy → Run workflow**（或推一個 commit）。部署摘要會顯示網址和 Google 登入是否設定成功。

### Cloudflare 上用到的東西（全部免費額度內）
- **Workers**：API＋靜態檔（`public/`，含 `_headers` 安全標頭：CSP、Permissions-Policy 允許動作感測器）
- **D1**（亞太區）：使用者、訓練、好友、聯賽、鑽石流水帳
- **Cron Triggers**：每週一 00:00（台灣時間）結算聯賽、每小時清過期登入
- **Rate Limiting**：登入每 IP 每分鐘 10 次、寫入每人每分鐘 60 次
- **Observability**：Workers Logs，在 Cloudflare 後台看錯誤

### 手動部署（不用 GitHub）
```bash
npm install
npx wrangler login
node scripts/ensure-d1.mjs     # 找到或建立 D1，填入 wrangler.jsonc
npm run deploy                 # migrations + 部署
```
本機部署時把 Google Client ID 填進 `wrangler.jsonc` 的 `vars.GOOGLE_CLIENT_ID`。

### 自訂網域（選用）
網域在 Cloudflare 上的話，在 `wrangler.jsonc` 加上
`"routes": [{ "pattern": "fit.example.com", "custom_domain": true }]`，
並把這個網域也加進 Google 的「已授權的 JavaScript 來源」。

## 本機開發
```bash
printf 'DEV_LOGIN=1\nGOOGLE_CLIENT_ID=你的ID\n' > .dev.vars   # DEV_LOGIN 只在本機用，開啟免 Google 的測試登入
npm run dev                  # http://localhost:8787
npm test                     # 遊戲規則與 Google token 驗證的單元測試
node test/smoke.mjs          # 對本機 Worker 跑完整 API 流程
```
手機感測器需要 HTTPS（或 localhost）。
