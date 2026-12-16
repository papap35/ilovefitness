// 部署前確認 D1 資料庫存在：wrangler.jsonc 還是預設 ID 時，
// 依 database_name 找現有的資料庫，沒有就在亞太區建立一個，再把 ID 寫進 wrangler.jsonc（只改 CI 的工作目錄）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const CONFIG = process.env.WRANGLER_CONFIG || 'wrangler.jsonc';
const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';

const text = fs.readFileSync(CONFIG, 'utf8');
const name = text.match(/"database_name"\s*:\s*"([^"]+)"/)?.[1];
const id = text.match(/"database_id"\s*:\s*"([^"]+)"/)?.[1];
if (!name) throw new Error(`${CONFIG} 裡找不到 database_name`);
if (id && id !== PLACEHOLDER) {
  console.log(`✓ D1「${name}」已設定：${id}`);
  process.exit(0);
}

const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const listDbs = () => {
  const out = wrangler('d1', 'list', '--json');
  return JSON.parse(out.slice(out.indexOf('[')));
};

let db = listDbs().find(d => d.name === name);
if (db) console.log(`✓ 找到現有的 D1「${name}」`);
else {
  console.log(`… 建立 D1「${name}」（亞太區）`);
  wrangler('d1', 'create', name, '--location', 'apac');
  db = listDbs().find(d => d.name === name);
  if (!db) throw new Error('建立 D1 後還是找不到它');
}

fs.writeFileSync(CONFIG, text.replace(PLACEHOLDER, db.uuid));
console.log(`✓ database_id = ${db.uuid}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### D1 資料庫\n\`${name}\` → \`${db.uuid}\`\n\n（可以把這個 ID 貼回 \`wrangler.jsonc\` 並 commit，之後本機下 remote 指令也能用。）\n`);
}
