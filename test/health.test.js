import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWeight, parseBodyFat, parseDate, normalizeImport } from '../src/health.js';

const NOW = Date.parse('2026-12-16T03:00:00Z'); // 台灣 11:00

test('parseWeight：各種捷徑格式', () => {
  assert.equal(parseWeight(72.46), 72.5);
  assert.equal(parseWeight('72.5 kg'), 72.5);
  assert.equal(parseWeight('72,5 kg'), 72.5);
  assert.equal(parseWeight('72.5 公斤'), 72.5);
  assert.equal(parseWeight('160 lb'), 72.6);
  assert.equal(parseWeight('160磅'), 72.6);
  assert.equal(parseWeight('120 斤'), 72);
  assert.equal(parseWeight('72500 g'), 72.5);
  assert.equal(parseWeight('abc'), null);
  assert.equal(parseWeight('5 kg'), null);
  assert.equal(parseWeight(''), null);
  assert.equal(parseWeight(null), null);
});

test('parseBodyFat：比例或百分比', () => {
  assert.equal(parseBodyFat(0.234), 23.4);
  assert.equal(parseBodyFat('0.234'), 23.4);
  assert.equal(parseBodyFat('23.4%'), 23.4);
  assert.equal(parseBodyFat('23,4 %'), 23.4);
  assert.equal(parseBodyFat(23.4), 23.4);
  assert.equal(parseBodyFat('0.5%'), null);
  assert.equal(parseBodyFat(90), null);
  assert.equal(parseBodyFat(undefined), null);
});

test('parseDate：轉成使用者當地日期', () => {
  assert.equal(parseDate(null, 480, NOW), '2026-12-16');
  assert.equal(parseDate('2026-12-15', 480, NOW), '2026-12-15');
  // UTC 前一天晚上 = 台灣隔天早上
  assert.equal(parseDate('2026-12-15T23:30:00Z', 480, NOW), '2026-12-16');
  assert.equal(parseDate('2026-12-15T23:30:00Z', -300, NOW), '2026-12-15');
  assert.equal(parseDate('2026-12-16T07:30:00+08:00', 480, NOW), '2026-12-16');
  assert.equal(parseDate('2026年12月6日 上午7:30', 480, NOW), '2026-12-06');
  assert.equal(parseDate('2026/12/6 07:30', 480, NOW), '2026-12-06');
  assert.equal(parseDate('Dec 16, 2026 at 7:30 AM', 480, NOW), '2026-12-16');
  assert.equal(parseDate('昨天', 480, NOW), null);
  assert.equal(parseDate(Math.floor(NOW / 1000), 480, NOW), '2026-12-16');
});

test('normalizeImport：單筆', () => {
  const r = normalizeImport({ weight: '72.5 kg', bodyFat: '0.23', date: '2026-12-16T07:30:00+08:00' }, 480, NOW);
  assert.deepEqual(r.rows, [{ date: '2026-12-16', kg: 72.5, bodyFat: 23 }]);
  assert.deepEqual(r.errors, []);
});

test('normalizeImport：沒給日期就是今天，只有體脂也可以', () => {
  assert.deepEqual(normalizeImport({ weight: 80 }, 480, NOW).rows, [{ date: '2026-12-16', kg: 80, bodyFat: null }]);
  assert.deepEqual(normalizeImport({ bodyFat: '25%' }, 480, NOW).rows, [{ date: '2026-12-16', kg: null, bodyFat: 25 }]);
});

test('normalizeImport：清單回填，同一天取第一筆（最新）', () => {
  const r = normalizeImport({
    weight: ['72.1 kg', '72.4 kg', '73 kg'],
    date: ['2026-12-16T08:00:00+08:00', '2026-12-16T07:00:00+08:00', '2026-12-14T07:00:00+08:00'],
  }, 480, NOW);
  assert.deepEqual(r.rows, [{ date: '2026-12-14', kg: 73, bodyFat: null }, { date: '2026-12-16', kg: 72.1, bodyFat: null }]);
});

test('normalizeImport：捷徑把清單變成多行文字也吃得下', () => {
  const r = normalizeImport({ weight: '72.1 kg\n73 kg', date: '2026-12-16\n2026-12-14' }, 480, NOW);
  assert.equal(r.rows.length, 2);
});

test('normalizeImport：samples 格式', () => {
  const r = normalizeImport({ samples: [{ value: '70 kg', startDate: '2026-12-10' }, { weight: 71, date: '2026-12-11', fat: 0.2 }] }, 480, NOW);
  assert.deepEqual(r.rows, [{ date: '2026-12-10', kg: 70, bodyFat: null }, { date: '2026-12-11', kg: 71, bodyFat: 20 }]);
});

test('normalizeImport：亂七八糟的資料不會寫入', () => {
  const r = normalizeImport({ weight: ['abc', '72 kg', '72 kg'], date: ['2026-12-16', '2030-01-01', '2020-01-01'] }, 480, NOW);
  assert.equal(r.rows.length, 0);
  assert.equal(r.errors.length, 3);
  assert.deepEqual(normalizeImport(null, 480, NOW).rows, []);
  assert.deepEqual(normalizeImport('hello', 480, NOW).rows, []);
});
