// 在 Node 裡載入 public/sw.js（假的 self），測推播與點通知的行為
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadSW({ clients = [] } = {}) {
  const listeners = {}, shown = [], opened = [];
  const self = {
    addEventListener: (t, f) => (listeners[t] = f),
    registration: { scope: 'https://ilovefitness.example.workers.dev/', showNotification: async (title, opts) => shown.push({ title, ...opts }) },
    clients: { matchAll: async () => clients, openWindow: async u => opened.push(u), claim: async () => {} },
    navigator: {}, skipWaiting: () => {},
  };
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches: {}, fetch, location: new URL(self.registration.scope), URL, Response, console });
  const fire = async (type, ev) => { let p; listeners[type]({ ...ev, waitUntil: x => (p = x) }); await p; };
  return { shown, opened, fire };
}
const pushData = v => ({ data: v === undefined ? null : { json: () => JSON.parse(v), text: () => v } });

test('收到 JSON 推播 → 顯示通知', async () => {
  const sw = loadSW();
  await sw.fire('push', pushData(JSON.stringify({ title: '👉 你被戳了！', body: '快去運動', tag: 'ilf-nudge-x', url: '/?tab=friends' })));
  assert.equal(sw.shown.length, 1);
  assert.equal(sw.shown[0].title, '👉 你被戳了！');
  assert.equal(sw.shown[0].tag, 'ilf-nudge-x');
  assert.equal(sw.shown[0].renotify, true);
  assert.equal(sw.shown[0].data.url, '/?tab=friends');
});
test('純文字或空的推播也不會壞', async () => {
  const sw = loadSW();
  await sw.fire('push', pushData('純文字'));
  await sw.fire('push', pushData(undefined));
  assert.deepEqual(sw.shown.map(n => [n.title, n.body]), [['肌肌健身', '純文字'], ['肌肌健身', '']]);
});
test('點通知：沒有開著的視窗 → 開新視窗到指定頁', async () => {
  const sw = loadSW();
  await sw.fire('notificationclick', { notification: { close() {}, data: { url: '/?tab=friends' } } });
  assert.deepEqual(sw.opened, ['https://ilovefitness.example.workers.dev/?tab=friends']);
});
test('點通知：已經開著 → 切過去並導到指定頁', async () => {
  const calls = [];
  const win = { url: 'https://ilovefitness.example.workers.dev/', focus: async () => calls.push('focus'), navigate: async u => calls.push('nav ' + u) };
  const sw = loadSW({ clients: [win] });
  await sw.fire('notificationclick', { notification: { close() {}, data: { url: '/?tab=league' } } });
  assert.deepEqual(calls, ['nav https://ilovefitness.example.workers.dev/?tab=league', 'focus']);
  assert.equal(sw.opened.length, 0);
});
