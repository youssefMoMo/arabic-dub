// Translation through a LAN peer model (llama@<peer>|<model>): routing, split UTF-8 and dropped streams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBackground } from './harness.mjs';

const PEER = 'abcdef012345';
const items = Array.from({ length: 8 }, (_, i) => ({ en: `In lesson ${i} we will learn about chains.`, sec: 4 }));
const want = key => items.map((_, i) => `ترجمة ${key} رقم ${i + 1}`);

// SSE cut into 7-byte pieces, so Arabic characters and JSON events are split across chunks.
function sse(content, { cut = false } = {}) {
  const events = [...content.match(/[\s\S]{1,5}/g).map(c => ({ choices: [{ delta: { content: c } }] })),
    { choices: [{ delta: {}, finish_reason: 'stop' }] }];
  const bytes = new TextEncoder().encode(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n');
  let at = 0;
  return new Response(new ReadableStream({ pull(c) {
    if (cut && at > bytes.length / 2) return c.error(new TypeError('network error'));
    if (at >= bytes.length) return c.close();
    c.enqueue(bytes.slice(at, at += 7));
  } }), { headers: { 'Content-Type': 'text/event-stream' } });
}

async function run({ dual, cut }) {
  const urls = [];
  // A healthy GPU reading and the top level, so all 8 rows fit in one batch.
  const env = loadBackground({ initial: { performance: 100 }, fetch: async (url, init) => {
    if (String(url).endsWith('/health')) return Response.json({ ok: true, version: '4.2.3',
      vram: { total_mb: 8000, free_mb: 4000, torch_reserved_mb: 1, torch_allocated_mb: 1 } });
    if (!String(url).includes('/v1/chat/completions')) throw new TypeError('offline');
    urls.push(String(url));
    const props = JSON.parse(init.body).response_format.schema.properties;
    return sse(JSON.stringify(Object.fromEntries(Object.keys(props).map(k => [k, want(k).slice(0, props[k].minItems)]))), { cut });
  } });
  const result = await env.send({ type: 'translate', items, model: `llama@${PEER}|jais`, dialect: 'egy', dual, dub: false });
  return { result, urls };
}

for (const dual of [true, false]) test(`peer model uses the LAN route and keeps 8 rows in order (dual: ${dual})`, async () => {
  const { result, urls } = await run({ dual });
  assert.deepEqual(urls, [`http://127.0.0.1:8900/peer/${PEER}/llama/v1/chat/completions`]);
  assert.deepEqual(result.texts, want('t'));
  if (dual) assert.deepEqual(result.dubTexts, want('d'));
});

for (const dual of [true, false]) test(`a dropped stream is a connection error, not failed sentences (dual: ${dual})`, async () => {
  const { result, urls } = await run({ dual, cut: true });
  assert.equal(result.errorType, 'infrastructure');
  assert.match(result.error, /اتقطع/);
  assert.equal(result.texts, undefined);
  assert.equal(urls.length, 1, 'no per-sentence retries over a dead connection');
});
