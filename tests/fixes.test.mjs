import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeChrome, page, read, sleep } from './harness.mjs';

async function lesson() {
  const env = fakeChrome();
  env.chrome.runtime.sendMessage = (m, reply) => reply(m.type === 'settings'
    ? { settings: { voice: false, subs: true, textModel: 'a' }, selectedMode: 'courses' } : {});
  const { window, run } = page('<body><video></video></body>', 'https://www.coursera.org/learn/x/lecture/1', env.chrome);
  const video = window.document.querySelector('video');
  Object.defineProperties(video, { offsetWidth: { value: 800 }, currentTime: { get: () => 0 }, paused: { get: () => false },
    textTracks: { value: [{ kind: 'captions', language: 'en', mode: 'hidden', cues: [{ startTime: 0, endTime: 5, text: 'Hello.' }] }] } });
  video.play = video.pause = () => {};
  let tick;
  window.setInterval = fn => { tick = fn; return 1; };
  run('shared.js', 'content.js');
  await sleep(20);
  const say = m => { let out; env.listeners.message[0](m, {}, r => { out = r; }); return out; };
  const toggle = on => { say({ type: 'settings-changed', changes: { on } }); tick(); };
  const running = () => say({ type: 'status' }).started;
  const start = () => { say({ type: 'start', mode: 'courses' }); tick(); };
  tick();
  return { window, say, toggle, running, start };
}

test('off then on resumes a running translation, repeatedly', async () => {
  const { toggle, running, start } = await lesson();
  start();
  for (let i = 0; i < 2; i++) {
    toggle(false); assert.equal(running(), false);
    toggle(true); assert.equal(running(), true);
  }
});

test('turning on never starts a translation that was not running', async () => {
  const { toggle, running, start, say } = await lesson();
  toggle(false); toggle(true);
  assert.equal(running(), false);
  start(); say({ type: 'stop' });
  toggle(false); toggle(true);
  assert.equal(running(), false);
});

test('stop or lesson change while off cancels the resume', async () => {
  const a = await lesson();
  a.start(); a.toggle(false); a.say({ type: 'stop' }); a.toggle(true);
  assert.equal(a.running(), false);
  const b = await lesson();
  b.start(); b.toggle(false);
  b.window.history.pushState({}, '', '/learn/x/lecture/2');
  b.toggle(false); b.toggle(true);
  assert.equal(b.running(), false);
});

test('manual address of a locked host asks for the password instead of showing an error', async () => {
  const env = fakeChrome();
  const { window, run } = page(read('popup.html').replace(/<script[^>]*><\/script>/g, ''), 'https://extension.test/popup.html', env.chrome);
  window.setInterval = () => 0;
  window.AbortSignal.timeout = () => undefined;
  window.fetch = async url => url.endsWith('/lan/join')
    ? { ok: false, status: 403, json: async () => ({ error: 'locked', code: 'password' }) }
    : { ok: true, json: async () => ({ role: null, members: [] }) };
  window.eval(`var $ = id => document.getElementById(id);
    var setLocal = v => chrome.storage.local.set(v), saveFailed = () => {}, loadModels = async () => {}, pollStats = async () => {};`);
  run('lan.js');
  await sleep(50);
  const $ = id => window.document.getElementById(id);
  $('lanAddress').value = '192.168.1.10';
  $('lanUseAddress').click();
  await sleep(100);
  assert.equal($('lanJoinPasswordRow').hidden, false);
  assert.match($('lanStatus').textContent, /^اكتب كلمة سر/);
});
