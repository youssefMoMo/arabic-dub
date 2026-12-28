import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { loadBackground, sleep } from './harness.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const wav = size => { const b = new Uint8Array(size); b.set([82, 73, 70, 70]); b.set([87, 65, 86, 69], 8); return b; };
const id = n => 'wav-' + String(n).padStart(24, '0');

test('box position: validated, saved to both copies, survives a restart', async () => {
  const first = loadBackground({ initial: { coursesSettings: { boxX: 50, size: 30 } } });
  for (const bad of [{ boxX: NaN, boxY: 10 }, { boxX: '40', boxY: 10 }, { boxX: 40, boxY: 500 }, {}]) {
    assert.ok((await first.send({ type: 'boxSpot', ...bad })).error);
  }
  assert.equal(first.data.boxX, undefined);
  assert.equal((await first.send({ type: 'boxSpot', boxX: 33, boxY: 44 })).saved, true);
  const second = loadBackground({ initial: first.data });
  const { settings } = await second.send({ type: 'settings' });
  assert.deepEqual([settings.boxX, settings.boxY, second.data.coursesSettings.boxX, second.data.coursesSettings.size], [33, 44, 33, 30]);
});

test('Alt+A toggle and a drag at the same time do not overwrite each other', async () => {
  const env = loadBackground({ initial: { on: true, coursesSettings: { on: true } } });
  await Promise.all([env.send({ type: 'toggle' }), env.send({ type: 'boxSpot', boxX: 20, boxY: 30 })]);
  assert.deepEqual(env.data.coursesSettings, { on: false, boxX: 20, boxY: 30 });
});

function voiceFetch(size, extra = {}) {
  return async url => {
    if (url.endsWith('/health')) return json({ ok: true, version: '4.2.3', vram: { total_mb: 8000, free_mb: 5000, torch_reserved_mb: 0, torch_allocated_mb: 0 } });
    if (url.endsWith('/v1/audio/speech')) return extra.speech?.() || new Response(wav(size()));
    throw new TypeError('offline');
  };
}

test('audio cache: total size is capped and the least recently used goes first', async () => {
  const size = 9 * 1024 * 1024;
  const env = loadBackground({ fetch: voiceFetch(() => size) });
  for (let n = 1; n <= 60; n++) assert.equal((await env.send({ type: 'tts', text: 'a', cacheId: id(n) })).audioCached, true);
  const kept = [];
  for (let n = 1; n <= 60; n++) if ((await env.send({ type: 'audioCacheHas', id: id(n) })).exists) kept.push(n);
  assert.equal(kept.length, Math.floor(500 * 1024 * 1024 / (size + 16)));
  assert.equal(kept.at(-1), 60);
  assert.equal(kept[0], 61 - kept.length);
  assert.ok((await env.send({ type: 'audioCacheGet', id: id(60) })).audio);
});

test('audio cache: a version 1 database is upgraded without losing audio', async () => {
  const idb = new IDBFactory();
  await new Promise(done => {
    const open = idb.open('arabic-dub-audio-cache-extension', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('audio', { keyPath: 'id' });
    open.onsuccess = () => {
      const tx = open.result.transaction('audio', 'readwrite');
      tx.objectStore('audio').put({ id: id(1), createdAt: Date.now(), iv: new ArrayBuffer(12), encrypted: new ArrayBuffer(64) });
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  });
  const env = loadBackground({ idb });
  assert.equal((await env.send({ type: 'audioCacheHas', id: id(1) })).exists, true);
});

test('services offline: clear infrastructure error and settings stay', async () => {
  const env = loadBackground({ initial: { textModel: 'llama|jais', speaker: 'x' } });
  const reply = await env.send({ type: 'translate', model: 'llama|jais', items: [{ en: 'Hello there', sec: 2 }] });
  assert.equal(reply.errorType, 'infrastructure');
  assert.deepEqual([env.data.textModel, env.data.speaker], ['llama|jais', 'x']);
});

test('translation: a valid model reply is returned line by line', async () => {
  const stream = content => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n`);
  const env = loadBackground({ fetch: async url => url.endsWith('/chat/completions') ? stream('{"t":["أهلا","سلام"]}') : json({}, 404) });
  const reply = await env.send({ type: 'translate', model: 'llama|jais', items: [{ en: 'Hello there friend', sec: 2 }, { en: 'Goodbye for now', sec: 2 }] });
  assert.deepEqual(reply.texts, ['أهلا', 'سلام']);
});

test('GPU out of memory pauses dubbing and it recovers after the wait', async () => {
  let fail = true;
  const env = loadBackground({ fetch: voiceFetch(() => 100, { speech: () => fail && json({ error: { message: 'CUDA out of memory' } }, 500) }) });
  const first = await env.send({ type: 'tts', text: 'a' });
  assert.ok(first.error && first.ttsBlocked);
  assert.equal((await env.send({ type: 'tts', text: 'a' })).skipped, true);
  fail = false;
  const later = loadBackground({ initial: { guard: { ...env.data.guard, oomUntil: 0, restUntil: 0, tts: { ...env.data.guard.tts, until: 0, probeAt: 0 } } },
    fetch: voiceFetch(() => 100) });
  assert.ok((await later.send({ type: 'tts', text: 'a' })).audio);
});

test('leaving a lesson cancels its queued and running work', async () => {
  let release, calls = 0;
  const env = loadBackground({ fetch: (url, options) => {
    if (!url.endsWith('/chat/completions')) return Promise.reject(new TypeError('offline'));
    calls++;
    return new Promise((_, reject) => { release = () => reject(new Error('aborted')); options.signal.addEventListener('abort', release); });
  } });
  const jobs = [1, 2, 3].map(() => env.send({ type: 'translate', session: 'lesson-1', model: 'llama|jais', items: [{ en: 'Hello there', sec: 2 }] }));
  await sleep(50);
  await env.send({ type: 'cancel', session: 'lesson-1' });
  assert.ok((await Promise.all(jobs)).every(r => r.cancelled));
  assert.equal(calls, 1);
});
