// Worker 自己套用資料庫 migrations，讓 Cloudflare Workers Builds 只跑 `npx wrangler deploy` 也能用。
// 紀錄寫在和 wrangler 相同的 d1_migrations 表，兩種方式可以混用。
import m0001 from '../migrations/0001_init.sql';
import m0002 from '../migrations/0002_push.sql';
import m0003 from '../migrations/0003_achievements_health.sql';
import m0004 from '../migrations/0004_pets.sql';
import m0005 from '../migrations/0005_workout_minutes.sql';
import m0006 from '../migrations/0006_cardio.sql';
import { splitSql } from './util.js';

const MIGRATIONS = [['0001_init.sql', m0001], ['0002_push.sql', m0002], ['0003_achievements_health.sql', m0003], ['0004_pets.sql', m0004], ['0005_workout_minutes.sql', m0005], ['0006_cardio.sql', m0006]];

let ready = null;
export function ensureSchema(db) {
  return (ready ||= run(db).catch(e => { ready = null; throw e; }));
}

async function run(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`).run();
  const { results } = await db.prepare('SELECT name FROM d1_migrations').all();
  const done = new Set(results.map(r => r.name));
  for (const [name, sql] of MIGRATIONS) {
    if (done.has(name)) continue;
    try {
      // batch 是交易：先寫紀錄再建表，兩個 isolate 同時跑時只有一個會成功
      await db.batch([db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name), ...splitSql(sql).map(s => db.prepare(s))]);
      console.log(`applied migration ${name}`);
    } catch (e) {
      const exists = await db.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').bind(name).first();
      if (!exists) throw e;
    }
  }
}
