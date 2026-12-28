// updates.js against the real popup.html, with fake fetch and chrome.*
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeChrome, page, read, sleep } from './harness.mjs';

const BASE = 'https://github.com/youssefMoMo/arabic-dub/releases/download/v9.0.0/';
const ZIP = 'arabic-dub-update.zip', SIG = ZIP + '.sig';
const asset = (name, extra) => ({ name, size: 100, state: 'uploaded', browser_download_url: BASE + name, ...extra });
const release = extra => ({ tag_name: 'v9.0.0', body: 'ملاحظات', assets: [asset(ZIP), asset(SIG)], ...extra });
const reply = (status, body, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: new Headers(headers),
  json: async () => typeof body === 'string' ? JSON.parse(body) : body });
const current = JSON.parse(read('manifest.json')).version;

async function popup(github, { saved = {}, install, repo = () => reply(200, {}), brokenStorage } = {}) {
  const env = fakeChrome({ updateAuto: false, ...saved });
  env.chrome.runtime.getURL = name => 'https://extension.test/' + name;
  env.chrome.runtime.reload = () => {};
  const { window, run } = page(read('popup.html').replace(/<script[^>]*><\/script>/g, ''), 'https://extension.test/popup.html', env.chrome);
  const calls = { github: 0, repo: 0, install: 0 };
  const logs = [];
  for (const level of ['info', 'warn', 'error']) window.console[level] = (...args) => logs.push([level, args.join(' ')]);
  if (brokenStorage) env.chrome.storage.local[brokenStorage] = async () => { throw new Error('quota'); };
  window.AbortSignal = AbortSignal;
  window.setTimeout = () => 0;
  window.fetch = async url => {
    if (url.endsWith('manifest.json')) return reply(200, { version: current });
    if (url.includes('127.0.0.1')) { calls.install++; return install(); }
    if (url.endsWith('/repos/youssefMoMo/arabic-dub')) { calls.repo++; return repo(); }
    calls.github++;
    return github();
  };
  run('updates.js');
  await sleep(20);
  const el = id => window.document.getElementById(id);
  const check = async () => { el('updateCheck').click(); await sleep(20); };
  const errors = () => logs.filter(([level]) => level !== 'info');
  return { env, window, el, calls, logs, errors, check, status: () => el('updateStatus').textContent };
}
const blocked = p => {
  assert.equal(p.el('updateInstall').hidden, true);
  assert.equal(p.el('updateBtn').classList.contains('primary'), false);
};

test('manifest keeps every permission, adds only api.github.com, and popup loads updates.js', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.deepEqual(m.host_permissions, ['http://127.0.0.1:11434/*', 'http://127.0.0.1:1234/*', 'http://127.0.0.1:8080/*',
    'http://127.0.0.1:8890/*', 'http://127.0.0.1:8900/*', 'https://api.github.com/*', 'https://*.udemy.com/*',
    'https://*.udemycdn.com/*', 'https://*.coursera.org/*']);
  assert.match(m.content_security_policy.extension_pages, /connect-src [^;]*https:\/\/api\.github\.com/);
  assert.match(read('popup.html'), /<script src="updates\.js"><\/script>/);
});

test('complete newer release offers install; notes stay plain text', async () => {
  const p = await popup(() => reply(200, release({ body: '<img src=x onerror=alert(1)>' })));
  await p.check();
  assert.equal(p.el('updateInstall').hidden, false);
  assert.equal(p.el('updateInstall').disabled, false);
  assert.equal(p.el('updateNotes').children.length, 0);
  assert.equal(p.el('updateNotes').textContent, '<img src=x onerror=alert(1)>');
});

test('same or older version offers nothing and forgets the old result', async () => {
  for (const tag_name of ['v' + current, 'v1.0.0']) {
    const p = await popup(() => reply(200, release({ tag_name })), { saved: { updateInfo: { version: '9.0.0', notes: '', ready: true } } });
    await p.check();
    blocked(p);
    assert.match(p.status(), /أحدث إصدار/);
    assert.equal(p.env.data.updateInfo, undefined);
  }
});

const incomplete = {
  'no zip': [asset(SIG)], 'no signature': [asset(ZIP)], 'look-alike name': [asset('Arabic-dub-update.zip'), asset(SIG)],
  'no assets': undefined, 'other host': [asset(ZIP, { browser_download_url: 'https://evil.test/' + ZIP }), asset(SIG)],
  'http': [asset(ZIP, { browser_download_url: BASE.replace('https', 'http') + ZIP }), asset(SIG)],
  'dot segments': [asset(ZIP, { browser_download_url: BASE + '../../../../x/y/z.zip' }), asset(SIG)],
  'empty': [asset(ZIP, { size: 0 }), asset(SIG)], 'too big': [asset(ZIP, { size: 6e6 }), asset(SIG)],
  'not uploaded': [asset(ZIP), asset(SIG, { state: 'open' })]
};
for (const [name, assets] of Object.entries(incomplete)) test(`incomplete release: ${name}`, async () => {
  const p = await popup(() => reply(200, release({ assets })));
  await p.check();
  blocked(p);
  assert.match(p.status(), /مش جاهز/);
});

const offline = () => { throw new TypeError('Failed to fetch'); };
const timeout = () => { throw new DOMException('t', 'TimeoutError'); };
const old = { version: '9.0.0', notes: 'old', ready: true };

// Temporary or inconclusive: the last good result stays, retry in an hour
const temporary = {
  '403 rate limit': [() => reply(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) }), /وصلت للحد.*دقيقة/],
  '429 retry-after': [() => reply(429, {}, { 'retry-after': '120' }), /2 دقيقة/],
  '403 other': [() => reply(403), /رفض الطلب/],
  '500': [() => reply(500), /عطل مؤقت.*500/], '502': [() => reply(502), /502/], '503': [() => reply(503), /503/],
  'network': [offline, /تعذر الاتصال/], 'timeout': [timeout, /اتأخر/],
  '404 then repo timeout': [() => reply(404), /مقدرناش نتأكد.*اتأخر/, timeout],
  '404 then repo 503': [() => reply(404), /مقدرناش نتأكد.*503/, () => reply(503)],
  '404 then repo rate limit': [() => reply(404), /مقدرناش نتأكد.*وصلت للحد/, () => reply(429)]
};
for (const [name, [github, message, repo]] of Object.entries(temporary)) test(`temporary failure: ${name}`, async () => {
  const p = await popup(github, { repo, saved: { updateInfo: old } });
  await p.check();
  assert.match(p.status(), message);
  assert.doesNotMatch(p.status(), /ما اتنشرش/);
  assert.deepEqual(p.env.data.updateInfo, old);
  assert.equal(p.el('updateInstall').hidden, false);
  const age = Date.now() - p.env.data.updateCheckedAt;
  assert.ok(age > 22.9 * 3600e3 && age < 23.1 * 3600e3);
});

// Definite answers: the old result is removed and nothing is installable
const definite = {
  'repo 404': [() => reply(404), /مش موجود أو مش متاح/, () => reply(404)],
  'bad JSON': [() => reply(200, '{'), /مش مفهومة/], 'null JSON': [() => reply(200, null), /مش مفهومة/],
  'no tag': [() => reply(200, release({ tag_name: undefined })), /مش مفهومة/],
  'bad tag': [() => reply(200, release({ tag_name: 'latest' })), /مش مفهومة/],
  'double v': [() => reply(200, release({ tag_name: 'vv9.0.0' })), /مش مفهومة/],
  '5-digit part': [() => reply(200, release({ tag_name: 'v10000.0.0' })), /مش مفهومة/],
  'draft': [() => reply(200, release({ draft: true })), /مسودة/], 'prerelease': [() => reply(200, release({ prerelease: true })), /تجريبي/],
  'asset from another repo': [() => reply(200, release({ assets: [asset(ZIP, { browser_download_url: 'https://github.com/x/y/releases/download/v9.0.0/' + ZIP }), asset(SIG)] })), /مش من صفحة/]
};
for (const [name, [github, message, repo]] of Object.entries(definite)) test(`definite failure: ${name}`, async () => {
  const p = await popup(github, { repo, saved: { updateInfo: old } });
  await p.check();
  blocked(p);
  assert.match(p.status(), message);
});

test('no release yet: calm message, no error entries, one request per day', async () => {
  const first = await popup(() => reply(404), { saved: { updateAuto: true, updateInfo: old } });
  blocked(first);
  assert.match(first.status(), /المستودع متاح/);
  assert.deepEqual(first.errors(), []);
  assert.equal(first.env.data.updateInfo, undefined);
  assert.ok(Date.now() - first.env.data.updateCheckedAt < 1000);
  const again = await popup(() => reply(404), { saved: first.env.data });
  assert.deepEqual([first.calls.github, first.calls.repo, again.calls.github, again.calls.repo], [1, 1, 0, 0]);
  await again.check();
  assert.equal(again.calls.github, 1);
  assert.deepEqual(again.errors(), []);
});

test('automatic check: only when enabled and due; offline waits an hour', async () => {
  assert.equal((await popup(() => reply(404), { saved: { updateAuto: false } })).calls.github, 0);
  assert.equal((await popup(() => reply(404), { saved: { updateAuto: true, updateCheckedAt: Date.now() } })).calls.github, 0);
  const first = await popup(offline, { saved: { updateAuto: true } });
  assert.equal(first.calls.github, 1);
  assert.equal((await popup(offline, { saved: first.env.data })).calls.github, 0);
  const later = { ...first.env.data, updateCheckedAt: first.env.data.updateCheckedAt - 3600e3 - 1 };
  assert.equal((await popup(offline, { saved: later })).calls.github, 1);
});

test('storage write failure: reported, no automatic loop, manual check still shows the result', async () => {
  const p = await popup(() => reply(200, release()), { saved: { updateAuto: true }, brokenStorage: 'set' });
  assert.equal(p.calls.github, 0);
  assert.equal(p.errors()[0][0], 'error');
  await p.check();
  assert.equal(p.calls.github, 1);
  assert.equal(p.el('updateInstall').hidden, false);
  assert.match(p.status(), /تعذر حفظ/);
});

test('storage read failure: clear message and no request', async () => {
  const p = await popup(() => reply(404), { brokenStorage: 'get' });
  assert.match(p.status(), /تعذر قراءة/);
  assert.equal(p.calls.github, 0);
});

test('result saved by the previous version is not installable until rechecked', async () => {
  const saved = { updateInfo: { version: '9.0.0', notes: '' }, updateCheckedAt: Date.now() };
  blocked(await popup(() => reply(404), { saved }));
  const p = await popup(() => reply(200, release()), { saved: { ...saved, updateAuto: true } });
  assert.equal(p.calls.github, 1);
  assert.equal(p.el('updateInstall').hidden, false);
});

test('double clicks do not run parallel checks or installs; failed install can be retried', async () => {
  let answer, finish;
  const p = await popup(() => new Promise(r => { answer = r; }), { install: () => new Promise((_, r) => { finish = r; }) });
  p.el('updateCheck').click(); p.el('updateCheck').click();
  assert.equal(p.calls.github, 1);
  answer(reply(200, release())); await sleep(20);
  p.el('updateInstall').click(); p.el('updateInstall').onclick();
  assert.equal(p.calls.install, 1);
  finish(new TypeError()); await sleep(20);
  assert.match(p.status(), /start-lan\.bat/);
  assert.equal(p.el('updateInstall').disabled, false);
});
