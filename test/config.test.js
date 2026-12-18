// 測試環境不能和正式站共用資料庫、限流計數；兩邊的綁定要一致（少一個測試環境就壞掉）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unstable_readConfig as readConfig } from 'wrangler';

const prod = readConfig({ config: 'wrangler.jsonc' }, { hideWarnings: true });
const stg = readConfig({ config: 'wrangler.jsonc', env: 'staging' }, { hideWarnings: true });

test('測試環境是獨立的 Worker 和資料庫', () => {
  assert.equal(prod.name, 'ilovefitness');
  assert.equal(stg.name, 'ilovefitness-staging');
  assert.equal(stg.d1_databases.length, 1);
  assert.equal(stg.d1_databases[0].binding, 'DB');
  assert.notEqual(stg.d1_databases[0].database_name, prod.d1_databases[0].database_name);
  assert.ok(!stg.d1_databases[0].database_id || stg.d1_databases[0].database_id !== prod.d1_databases[0].database_id);
  assert.equal(stg.d1_databases[0].migrations_dir, 'migrations');
});

test('測試環境的綁定、變數、排程和正式站一樣齊全', () => {
  const names = c => (c.ratelimits || []).map(r => r.name).sort();
  assert.deepEqual(names(stg), names(prod));
  const ids = c => new Set((c.ratelimits || []).map(r => r.namespace_id));
  for (const id of ids(stg)) assert.ok(!ids(prod).has(id), `限流計數 ${id} 和正式站共用`);
  for (const k of Object.keys(prod.vars)) assert.ok(k in stg.vars, `測試環境少了變數 ${k}`);
  assert.equal(stg.vars.APP_ENV, 'staging');
  assert.equal(prod.vars.APP_ENV, undefined);
  assert.deepEqual(stg.triggers.crons, prod.triggers.crons);
  assert.equal(stg.assets.directory, prod.assets.directory);
  assert.equal(stg.keep_vars, true);
});

test('Worker 預覽（每個分支一個）接測試資料庫，不碰正式資料', () => {
  const pv = prod.previews;
  assert.ok(pv, 'wrangler.jsonc 少了 previews 設定：預覽會用後台的基本設定，可能接到正式資料庫');
  assert.equal(pv.d1_databases.length, 1);
  assert.equal(pv.d1_databases[0].binding, 'DB');
  assert.notEqual(pv.d1_databases[0].database_name, prod.d1_databases[0].database_name);
  assert.equal(pv.d1_databases[0].database_name, stg.d1_databases[0].database_name);
  assert.equal(pv.d1_databases[0].migrations_dir, 'migrations');
  const ids = c => new Set((c.ratelimits || []).map(r => r.namespace_id));
  assert.deepEqual((pv.ratelimits || []).map(r => r.name).sort(), (prod.ratelimits || []).map(r => r.name).sort());
  for (const id of ids(pv)) assert.ok(!ids(prod).has(id), `預覽的限流計數 ${id} 和正式站共用`);
  for (const k of Object.keys(prod.vars)) assert.ok(k in pv.vars, `預覽少了變數 ${k}`);
  assert.equal(pv.vars.APP_ENV, 'preview');
});

test('正式站沒有預覽網址（預覽版本會共用正式資料庫）', () => {
  assert.equal(prod.preview_urls, false);
});
