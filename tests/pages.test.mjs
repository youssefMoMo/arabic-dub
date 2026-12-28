import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeChrome, page, read, sleep } from './harness.mjs';

test('popup with every service down keeps the saved model and speaker', async () => {
  const saved = { textModel: 'llama|jais', voiceModel: 'llama|jais', speaker: 'mohamed', boxX: 11 };
  const env = fakeChrome({ ...saved, coursesSettings: saved });
  env.chrome.runtime.sendMessage = (m, reply) => reply(m.type === 'models' ? { models: [] } : { error: 'offline' });
  const { window, run } = page(read('popup.html').replace(/<script[^>]*><\/script>/g, ''), 'https://extension.test/popup.html', env.chrome);
  window.setInterval = () => 0;
  window.fetch = () => Promise.reject(new TypeError('offline'));
  run('shared.js', 'popup.js');
  await sleep(100);
  const dialect = window.document.getElementById('dialect');
  dialect.value = 'msa';
  dialect.dispatchEvent(new window.Event('change'));
  await sleep(100);
  for (const [key, value] of Object.entries(saved)) assert.equal(env.data.coursesSettings[key], value, key);
  assert.equal(env.data.coursesSettings.dialect, 'msa');
});

test('lesson page: dragging saves through background; seeking back replays later lines', async () => {
  const env = fakeChrome();
  const sent = [];
  env.chrome.runtime.sendMessage = (m, reply) => {
    sent.push(m);
    reply(m.type === 'settings' ? { settings: { boxCustom: true, voice: true, subs: false, textModel: 'a', voiceModel: 'a' }, selectedMode: 'courses' }
      : m.type === 'translate' ? { texts: m.items.map(() => 'أهلا'), cap: 100, at: Date.now() }
      : m.type === 'audioCacheHas' ? { exists: true }
      : m.type === 'audioCacheGet' ? { audio: Buffer.from('RIFF0000WAVE' + '0'.repeat(100)).toString('base64') }
      : {});
  };
  env.chrome.storage.local.get = () => { throw new Error('Access to storage is not allowed from this context'); };
  const { window, run } = page('<body><video></video></body>', 'https://www.coursera.org/learn/x/lecture/1', env.chrome);
  const video = window.document.querySelector('video');
  const cues = [0, 10, 20].map((start, i) => ({ startTime: start, endTime: start + 5, text: `Line number ${i}.` }));
  let time = 0, plays = 0;
  Object.defineProperties(video, {
    offsetWidth: { value: 800 }, currentTime: { get: () => time }, paused: { get: () => false },
    textTracks: { value: [{ kind: 'captions', language: 'en', mode: 'hidden', cues }] }
  });
  video.play = video.pause = () => {};
  window.Audio = class { constructor() { this.duration = 1; this.paused = true; plays++; setTimeout(() => this.onended?.(), 250); } play() { return Promise.resolve(); } pause() {} };
  window.URL.createObjectURL = () => 'blob:x';
  window.URL.revokeObjectURL = () => {};
  let tick;
  window.setInterval = fn => { tick = fn; return 1; };
  run('shared.js', 'content.js');
  await sleep(20);
  env.listeners.message[0]({ type: 'start', mode: 'courses' }, {}, () => {});
  const step = async (seconds, rounds = 8) => { time = seconds; for (let i = 0; i < rounds; i++) { tick(); await sleep(80); } };
  await step(0, 15);
  await step(10);
  await step(20);
  const heard = plays;
  assert.ok(heard >= 3, `played ${heard}`);
  time = 0;
  video.dispatchEvent(new window.Event('seeking'));
  await step(0);
  await step(10);
  assert.ok(plays >= heard + 2, `played ${plays - heard} after seeking back`);

  const box = window.document.body.querySelector('div');
  box.setPointerCapture = () => {};
  for (const type of ['pointerdown', 'pointerup']) box.dispatchEvent(new window.MouseEvent(type, { clientX: 100, clientY: 100 }));
  assert.ok(sent.some(m => m.type === 'boxSpot' && Number.isFinite(m.boxX) && Number.isFinite(m.boxY)));
});
