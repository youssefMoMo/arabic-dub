// كل الاتصالات محلية: llama.cpp هو المسار الموصى به لـ Jais3، مع إبقاء Ollama وLM Studio متاحين.
importScripts('shared.js');
const { profile, DEFAULTS } = ArabicDub;
// Keep extension credentials/settings out of page content-script contexts.
const storageAccessReady = chrome.storage.local.setAccessLevel
  ? chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})
  : Promise.resolve();
class ServiceError extends Error {
  constructor(message, errorType = 'infrastructure', retryAfterMs = 0, status = 0) {
    super(String(message || 'حدث خطأ في الخدمة')); this.name = 'ServiceError';
    this.errorType = errorType; this.retryAfterMs = retryAfterMs; this.status = status;
  }
}
const OLLAMA = 'http://127.0.0.1:11434', LMS = 'http://127.0.0.1:1234', LLAMA = 'http://127.0.0.1:8080', VOICE = 'http://127.0.0.1:8890';
const DEFAULT_MODEL = 'llama|';

function openAudioCacheDb() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  if (audioCacheDbPromise) return audioCacheDbPromise;
  audioCacheDbPromise = new Promise(resolve => {
    try {
      const request = indexedDB.open(AUDIO_CACHE_DB, 2);
      request.onupgradeneeded = () => {
        const store = request.result.objectStoreNames.contains('audio')
          ? request.transaction.objectStore('audio')
          : request.result.createObjectStore('audio', { keyPath: 'id' });
        if (store.indexNames.contains('lru')) return;
        // الفهرس بيدّي الحجم والتواريخ من غير ما نحمّل الصوت نفسه في الذاكرة
        store.createIndex('lru', ['usedAt', 'size', 'createdAt']);
        store.openCursor().onsuccess = event => {
          const cursor = event.target.result;
          if (!cursor) return;
          const record = cursor.value;
          cursor.update({ ...record, usedAt: Number(record.createdAt) || 0, size: record.encrypted?.byteLength || 0 });
          cursor.continue();
        };
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); audioCacheDbPromise = null; };
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return audioCacheDbPromise;
}
function audioCacheRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Audio cache request failed'));
  });
}
async function audioCacheKey() {
  await storageAccessReady;
  if (!globalThis.crypto?.subtle) return null;
  if (!audioCacheCryptoPromise) audioCacheCryptoPromise = (async () => {
    const saved = await chrome.storage.local.get({ audioCacheKey: '' });
    let encoded = saved.audioCacheKey;
    if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
      const raw = new Uint8Array(32); crypto.getRandomValues(raw);
      let binary = ''; for (const byte of raw) binary += String.fromCharCode(byte);
      encoded = btoa(binary);
      await chrome.storage.local.set({ audioCacheKey: encoded });
    }
    const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  })().catch(error => { audioCacheCryptoPromise = null; throw error; });
  return audioCacheCryptoPromise;
}
function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
async function cacheAudioBytes(id, bytes) {
  if (typeof id !== 'string' || !/^wav-[a-f0-9]{24}$/.test(id) || !(bytes instanceof Uint8Array) || bytes.length <= 44 || bytes.length > AUDIO_CACHE_MAX_BYTES) return false;
  const db = await openAudioCacheDb();
  if (!db) return false;
  const key = await audioCacheKey();
  if (!key) return false;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  const now = Date.now();
  const tx = db.transaction('audio', 'readwrite');
  tx.objectStore('audio').put({ id, createdAt: now, usedAt: now, size: encrypted.byteLength, iv: iv.buffer, encrypted });
  await transactionDone(tx);
  try { await trimAudioCache(db, id); } catch { /* cleanup must never invalidate a fresh audio write */ }
  return true;
}
const transactionDone = tx => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
// المنتهي بيتمسح، وبعده الأقل استخدامًا لحد ما الإجمالي يرجع تحت الحد
async function trimAudioCache(db, keep) {
  const tx = db.transaction('audio', 'readwrite'), store = tx.objectStore('audio');
  const done = transactionDone(tx), cutoff = Date.now() - AUDIO_CACHE_TTL, rows = [];
  let total = 0;
  const request = store.index('lru').openKeyCursor(); // من الأقدم استخدامًا للأحدث
  request.onsuccess = () => {
    const cursor = request.result;
    if (cursor) {
      const [, size, createdAt] = cursor.key;
      rows.push({ id: cursor.primaryKey, size, createdAt });
      total += size;
      return cursor.continue();
    }
    for (const row of rows) {
      if (row.id === keep || (row.createdAt >= cutoff && total <= AUDIO_CACHE_TOTAL_BYTES)) continue;
      store.delete(row.id);
      total -= row.size;
    }
  };
  await done;
}
async function getCachedAudio(id) {
  if (typeof id !== 'string' || !/^wav-[a-f0-9]{24}$/.test(id)) return null;
  const db = await openAudioCacheDb();
  if (!db) return null;
  const record = await audioCacheRequest(db.transaction('audio', 'readonly').objectStore('audio').get(id));
  if (!record?.encrypted || !record?.iv) return null;
  if (Date.now() - Number(record.createdAt || 0) > AUDIO_CACHE_TTL) { await deleteCachedAudio(id); return null; }
  const key = await audioCacheKey();
  if (!key) return null;
  if (Date.now() - Number(record.usedAt || 0) > AUDIO_CACHE_TOUCH) db.transaction('audio', 'readwrite').objectStore('audio').put({ ...record, usedAt: Date.now() });
  try {
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, key, record.encrypted));
    if (raw.length <= 44 || String.fromCharCode(...raw.subarray(0, 4)) !== 'RIFF' || String.fromCharCode(...raw.subarray(8, 12)) !== 'WAVE') throw new Error('Invalid cached WAV');
    return bytesToBase64(raw);
  } catch {
    const tx = db.transaction('audio', 'readwrite'); tx.objectStore('audio').delete(id);
    return null;
  }
}
async function hasCachedAudio(id) {
  if (typeof id !== 'string' || !/^wav-[a-f0-9]{24}$/.test(id)) return false;
  const db = await openAudioCacheDb();
  if (!db) return false;
  const record = await audioCacheRequest(db.transaction('audio', 'readonly').objectStore('audio').get(id));
  if (!record?.encrypted || !record?.iv) return false;
  if (Date.now() - Number(record.createdAt || 0) > AUDIO_CACHE_TTL) { await deleteCachedAudio(id); return false; }
  return true;
}
async function deleteCachedAudio(id) {
  if (typeof id !== 'string' || !/^wav-[a-f0-9]{24}$/.test(id)) return false;
  const db = await openAudioCacheDb();
  if (!db) return false;
  const tx = db.transaction('audio', 'readwrite');
  tx.objectStore('audio').delete(id);
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  return true;
}
let audioCacheDbPromise = null, audioCacheCryptoPromise = null;
const AUDIO_CACHE_DB = 'arabic-dub-audio-cache-extension', AUDIO_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const AUDIO_CACHE_TOUCH = 60 * 60 * 1000, AUDIO_CACHE_MAX_BYTES = 24 * 1024 * 1024;
const AUDIO_CACHE_TOTAL_BYTES = 500 * 1024 * 1024; // حوالي 3 ساعات صوت

// شبكة البيت (اختيارية): برنامج start-lan.bat بيمرر طلبات الموديل والصوت لجهاز تاني على نفس الشبكة.
// منطق الترجمة نفسه ما بيتغيرش، اللي بيتغير العنوان بس.
const LAN = 'http://127.0.0.1:8900';
async function lanStatus() {
  if (!(await chrome.storage.local.get({ lanOn: false })).lanOn) return null;
  try {
    const s = await (await fetch(LAN + '/lan/status', { headers: { 'X-Arabic-Dub': '1' }, signal: AbortSignal.timeout(1500) })).json();
    return s.role ? s : null;
  } catch { return null; } // البرنامج مقفول: كل حاجة بتشتغل من الجهاز نفسه
}
async function voiceBase() {
  if (!await lanStatus()) return VOICE;
  return LAN + '/voice/' + ((await chrome.storage.local.get({ lanVoice: '' })).lanVoice || 'auto');
}
// إعداد الاتصال البعيد القديم (Tailscale) اتشال
chrome.storage.local.remove?.('remoteConfig');

// شاشة الترحيب للتثبيت الجديد بس: التحديث وreload ما بيعلّموش العلامة
chrome.runtime.onInstalled?.addListener(details => {
  if (details.reason !== 'install') return;
  // splashShown دايمة: حتى لو المتصفح اعتبرها تثبيت جديد تاني، الشاشة ما ترجعش
  chrome.storage.local.get({ splashShown: false }, v => { if (!v.splashShown) chrome.storage.local.set({ splashPending: true }); });
});

// Ollama بيرفض Origin الإضافات (403)، فبنشيله من طلبات الإضافة دي بس
chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1], addRules: [{ id: 1, priority: 1,
  action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
  condition: { urlFilter: '||127.0.0.1:11434/', initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] } }] });

async function call(url, body, ms = 600000, signal) {
  const timeout = AbortSignal.timeout(ms);
  let r;
  const lan = url.startsWith(LAN) ? { 'X-Arabic-Dub': '1' } : null;
  try {
    r = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, ...(lan && { headers: lan }),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json', ...lan }, body: JSON.stringify(body) }) });
  } catch (e) {
    if (signal?.aborted) throw new Error('اتلغت');
    const label = lan ? 'برنامج شبكة البيت مش شغال — شغّل start-lan.bat' : url.startsWith(VOICE) ? 'سيرفر الصوت مش شغال — شغّل start.ps1' : url.startsWith(LLAMA) ? 'سيرفر Jais3 مش شغال — شغّل start-llama.ps1 واترك نافذته مفتوحة' : 'برنامج الموديلات مش شغال — شغّل Ollama أو LM Studio';
    throw new ServiceError(e?.name === 'TimeoutError' ? 'انتهت مهلة الطلب إلى ' + label : label);
  }
  if (r.ok) return r;
  if (r.status === 403 && url.startsWith(OLLAMA)) throw new ServiceError('Ollama رافض الإضافة: نفّذ setx OLLAMA_ORIGINS "chrome-extension://*" وأعد تشغيله', 'configuration', 0, r.status);
  const j = await r.json().catch(() => ({}));
  const retryAfter = Number(r.headers.get('Retry-After'));
  const retryMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(120000, retryAfter * 1000) : 0;
  throw new ServiceError(j.error?.message || j.error || 'خطأ ' + r.status, r.status === 429 || r.status >= 500 ? 'infrastructure' : 'configuration', retryMs, r.status);
}

// Background هو المرجع الوحيد لمستوى الأداء. حالة الحماية محفوظة في storage.local
// فبتعيش بعد إعادة تشغيل الـ service worker وReload للإضافة. كلها أوقات انتهاء، مش أعلام ثابتة.
const NO_LIMIT = 99, OOM_MS = 120000, SAFE_MS = 1800000, REST_MAX = 8000;
// VoiceTut: أقل انتظار (بيتضاعف مع تكرار الفشل)، وأقصى انتظار قبل محاولة واحدة حتى لو الذاكرة ماتحسنتش
const TTS_WAIT = 120000, TTS_WAIT_MAX = 600000, TTS_PROBE = 600000, TTS_PROBE_MAX = 1800000, TTS_FORGET = 1800000, TTS_GAIN_MB = 256;
const TTS_PAUSED = 'ذاكرة GPU مش كفاية للصوت — الدبلجة متوقفة مؤقتًا';
const guard = { oomUntil: 0, restUntil: 0, safeBatch: NO_LIMIT, safeUntil: 0, tts: null };
const restored = chrome.storage.local.get({ guard: {} }).then(v => {
  Object.assign(guard, v.guard);
  // لو ساعة الجهاز رجعت لورا، الحماية ماتطولش عن مدتها الأصلية
  const limit = (t, ms) => Math.min(t || 0, Date.now() + ms);
  guard.oomUntil = limit(guard.oomUntil, OOM_MS);
  guard.restUntil = limit(guard.restUntil, REST_MAX);
  guard.safeUntil = limit(guard.safeUntil, SAFE_MS);
  if (guard.tts) Object.assign(guard.tts, { until: limit(guard.tts.until, TTS_WAIT_MAX), probeAt: limit(guard.tts.probeAt, TTS_PROBE_MAX) });
});
const save = () => chrome.storage.local.set({ guard });
const safeBatch = () => Date.now() < guard.safeUntil ? guard.safeBatch : NO_LIMIT;

const LOW_MB = 400, SERVER_MIN = '4.2.2';
const versionNumber = v => String(v).split('.').slice(0, 3).reduce((a, x) => a * 1000 + Number(x), 0);
let vram = null, voiceOk = false, oldServer = false, checkedAt = 0, checking = null, lastSent = '';
// Conservative graduated caps: <400MB is critical; an unknown reading is not treated as safe.
const reason = () => Date.now() < guard.oomUntil ? 'oom' : oldServer ? 'oldserver' : !vram ? 'unmeasured'
  : vram.free_mb < LOW_MB ? 'low' : vram.free_mb < 800 ? 'tight' : vram.free_mb < 1400 ? 'moderate' : '';
const cap = () => ({ oom: 20, oldserver: 30, unmeasured: 30, low: 20, tight: 35, moderate: 50 })[reason()] ?? (vram?.free_mb < 2200 ? 70 : 100);

// حماية الصوت مستقلة عن حجم دفعة الترجمة: بنمنع توليد الصوت نفسه
function ttsBlocked() {
  const t = guard.tts, now = Date.now();
  if (!t || now >= t.probeAt) return false; // المدة خلصت: محاولة واحدة
  if (now < t.until) return true;
  return !(t.freeMb != null && vram && vram.free_mb >= t.freeMb + TTS_GAIN_MB);
}
const state = () => ({ safeBatch: safeBatch(), cap: cap(), at: Date.now(), reason: reason(), oomLeft: Math.max(0, guard.oomUntil - Date.now()),
  ttsBlocked: ttsBlocked(), ttsRetryMs: Math.max(0, (guard.tts?.probeAt || 0) - Date.now()) });
const level = async () => Math.min((await chrome.storage.local.get({ performance: 50 })).performance, cap());

// لما الحد أو حالة الصوت تتغير بنبلغ كل التبويبات (اللي مفيهوش content script بيتجاهل الرسالة)
async function announce() {
  const now = cap() + '|' + ttsBlocked();
  if (now === lastSent) return;
  lastSent = now;
  for (const t of await chrome.tabs.query({})) chrome.tabs.sendMessage(t.id, { type: 'cap', ...state() }).catch(() => {});
}

// fresh: قبل أي مهمة GPU بنقيس من جديد. القياس الفاشل بيتعاد استخدامه 5 ثوانٍ (نتيجته متحفظة أصلًا)
async function refresh(fresh) {
  await restored;
  const age = Date.now() - checkedAt;
  if (!checking && (age >= (vram ? 2000 : 5000) || (fresh && vram))) {
    checking = (async () => {
      try {
        const h = await (await call(await voiceBase() + '/health', null, 1500)).json();
        voiceOk = !!h.ok;
        oldServer = !(versionNumber(h.version) >= versionNumber(SERVER_MIN));
        const v = h.vram;
        vram = !oldServer && v && ['total_mb', 'free_mb', 'torch_reserved_mb', 'torch_allocated_mb'].every(k => Number.isFinite(v[k])) ? v : null;
      } catch { voiceOk = false; oldServer = false; vram = null; }
      checkedAt = Date.now();
    })().finally(() => { checking = null; });
  }
  await checking;
  announce();
}

async function ttsFailed() {
  await checking; // قياس بدأ قبل الفشل مايتحسبش
  checkedAt = 0;  // قياس جديد حتى لو آخر قياس فشل من أقل من 5 ثوانٍ
  await refresh(true); // السيرفر بيحاول يفضّي كاش PyTorch بعد OOM قبل ما يرد
  const now = Date.now(), old = guard.tts;
  const fails = old && now < old.probeAt + TTS_FORGET ? old.fails + 1 : 1;
  // خط المقارنة هو قياس ما بعد الفشل بس. من غيره null: مفيش إعادة محاولة مبكرة، بنستنى probeAt
  guard.tts = { fails, freeMb: vram?.free_mb ?? null,
    until: now + Math.min(TTS_WAIT * 2 ** (fails - 1), TTS_WAIT_MAX), probeAt: now + Math.min(TTS_PROBE * fails, TTS_PROBE_MAX) };
}

// طابور واحد لمهام الإضافة بس: مهمة واحدة منها في المرة (ترجمة أو صوت).
// مابيتحكمش في أي برنامج تاني بيستخدم Ollama أو الـ GPU
// urgent: 2 الفيديو واقف مستني · 1 قرّب · 0 عادي
const queue = [], dead = new Set();
let current = null, timer = 0, streak = 0;

function enqueue(run, m, sender, kind) {
  if (m.session && dead.has(m.session)) return Promise.resolve({ cancelled: true });
  return new Promise((resolve, reject) => {
    queue.push({ run, urgent: Number(m.urgent) || 0, tabId: sender.tab?.id, session: m.session,
      size: m.items?.length || 0, kind, requestId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
      abortable: kind === 'translate', controller: new AbortController(), resolve, reject });
    pump();
  });
}

// المهام المنتظرة بتتشال. الترجمة الشغالة بنقفل اتصالها. الصوت الشغال مالوش إلغاء في السيرفر:
// بنرمي نتيجته بس، وبنسيب دور الـ GPU محجوز لحد ما يخلص
function cancel(match) {
  for (let i = queue.length - 1; i >= 0; i--) if (match(queue[i])) queue.splice(i, 1)[0].resolve({ cancelled: true });
  if (current && match(current)) {
    current.cancelled = true;
    current.resolve({ cancelled: true });
    if (current.kind === 'translate') current.controller.abort();
  }
}

// الأعلى استعجالًا الأول، بس المهمة العادية ليها دور مضمون:
// بعد 3 مهام مستعجلة (أو 6 لو الفيديو واقف) بتاخد مهمة عادية دورها
function pick() {
  let top = 0;
  for (let i = 1; i < queue.length; i++) if (queue[i].urgent > queue[top].urgent) top = i;
  const normal = queue.findIndex(q => !q.urgent);
  const forced = normal >= 0 && queue[top].urgent && streak >= (queue[top].urgent > 1 ? 6 : 3);
  return { i: forced ? normal : top, forced };
}

async function pump() {
  clearTimeout(timer);
  if (current || !queue.length) return;
  current = {}; // حجز الدور قبل أي await
  await restored;
  if (!queue.length) { current = null; return; }
  const { i, forced } = pick();
  if (!queue[i].urgent && !forced) {
    const wait = guard.restUntil - Date.now();
    if (wait > 0) { current = null; timer = setTimeout(pump, wait); return; }
  }
  const [q] = queue.splice(i, 1);
  current = q;
  streak = q.urgent && queue.some(x => !x.urgent) ? streak + 1 : 0;
  let done, ran = false, started = Date.now();
  try {
    await refresh(true); // الحد بيتحسب من قياس حالي قبل ما المهمة تبدأ
    if (q.cancelled) throw new Error('اتلغت'); // اتلغت وإحنا بنقيس: ماتتبعتش أصلًا
    if (q.kind === 'tts' && ttsBlocked()) { // كانت مستنية في الطابور وقت ما حصل OOM
      done = () => q.resolve({ skipped: true, error: TTS_PAUSED });
    } else {
      const lvl = await level();
      q.size = Math.min(q.size, profile(lvl).batch, safeBatch()); // اللي هيتبعت فعلًا
      started = Date.now();
      ran = true;
      const value = await q.run(lvl, q.controller.signal, q);
      done = () => q.resolve(value);
    }
  } catch (e) {
    if (/out of memory|insufficient memory|requires more system memory|unable to allocate/i.test(e.message)) {
      guard.oomUntil = Date.now() + OOM_MS;
      if (q.kind === 'tts') {
        await ttsFailed();
        e = new Error(TTS_PAUSED);
      } else {
        // الدفعة اللي فشلت مابترجعش بنفس الحجم حتى بعد انتهاء المدة
        guard.safeBatch = Math.max(1, Math.floor(q.size / 2));
        guard.safeUntil = Date.now() + SAFE_MS;
        e = new ServiceError('ذاكرة GPU مش كفاية — هنكمل بأخف مستوى مؤقتًا', 'infrastructure', OOM_MS);
      }
    }
    done = () => q.reject(e);
  }
  const took = Date.now() - started;
  // مهمة اتلغت قبل ما تبدأ مابتلغيش راحة المهمة اللي قبلها
  if (ran) guard.restUntil = Date.now() + Math.min(REST_MAX, took * profile(await level()).rest);
  await save();
  await announce();
  current = null;
  done(); // لو المهمة اتلغت قبل كده النداء ده مالوش أثر
  pump();
}

async function models() {
  const skip = /embed|bge-|minilm|rerank|whisper|[:-]cloud/i;
  const get = async (url, pick) => { try { return pick(await (await call(url, null, 4000)).json()); } catch { return null; } };
  const [o, l, c] = await Promise.all([
    get(OLLAMA + '/api/tags', j => j.models.filter(m => !m.remote_host).map(m => m.name)),
    get(LMS + '/v1/models', j => (j.data || []).map(m => m.id)),
    get(LLAMA + '/v1/models', j => (j.data || j.models || []).map(m => m.id).filter(Boolean))]);
  const list = (names, p, label) => (names || []).filter(n => !skip.test(n)).map(n => ({ id: p + '|' + n, name: n + ' — ' + label }));
  const found = [...list(c, 'llama', 'llama.cpp'), ...list(o, 'ollama', 'Ollama'), ...list(l, 'lms', 'LM Studio')];
  const priority = id => /^llama\|.*(?:jais|3[._-]?7b)/i.test(id) ? 3 : id.startsWith(DEFAULT_MODEL) ? 2 : /^ollama\|jais3(?::|$)/i.test(id) ? 1 : 0;
  found.sort((a, b) => priority(b.id) - priority(a.id));
  const lan = await lanStatus();
  for (const d of lan?.members || []) if (!d.self) for (const [kind, label] of [['llama', 'llama.cpp'], ['ollama', 'Ollama'], ['lms', 'LM Studio']])
    found.push(...list(d.models?.[kind], `${kind}@${d.id}`, `${label} · جهاز ${d.name}`));
  return { models: found, ollama: !!o?.length, lms: !!l?.length, llama: !!c?.length, lan: !!lan };
}

// الرد بيتقري stream عشان كروم مايقفلش الإضافة وهي مستنية
function isCodeLike(text) {
  return /<\s*[A-Za-z_$][\w$., ?]*\s*>|=>|::|`|[{};]|^\s*(?:import|export|class|interface|enum|function|const|let|var|return)\b/m.test(String(text || ''));
}
function normalizedText(text) {
  return String(text || '').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
function cleanModelText(raw, source) {
  let value = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  value = value.replace(/^```(?:[a-z0-9_-]+)?\s*/i, '').replace(/\s*```$/i, '').trim();
  value = value.replace(/^(?:translation|translated text|ترجمة|الترجمة|الإجابة)\s*[:：\-]\s*/i, '');
  value = value.replace(/^\s*(?:assistant|المترجم)\s*[:：]\s*/i, '');
  // Strip only actual list markers; require whitespace so decimals such as 3.14 survive.
  value = value.replace(/^\s*(?:\d{1,3}[.)،:-]\s+)?\(\s*\d+(?:[.,]\d+)?\s*(?:ث|ثانية|ثواني|s|sec|seconds?)\s*\)\s*/i, '');
  value = value.replace(/^\s*\d{1,3}[.)،、]\s+/, '').replace(/^\s*[-*•]\s+/, '').trim();
  value = value.replace(/\s+/g, ' ').trim();
  if (!value || value.length > 6000) return null;
  const clean = normalizedText(value), original = normalizedText(source);
  if (!clean) return null;
  const originalSource = String(source || '').trim();
  const tokens = originalSource.split(/\s+/).filter(Boolean);
  const shortIdentity = tokens.length <= 3 && (isCodeLike(originalSource) ||
    /^\d+(?:[.,]\d+)?[.!?]?$/.test(originalSource) ||
    /^(?:[A-Z][A-Za-z0-9+#._-]*[.!?]?)(?:\s+[A-Z][A-Za-z0-9+#._-]*[.!?]?){0,2}$/.test(originalSource));
  if (clean === original && !shortIdentity) return null;
  if (/^(?:\d+[.)]\s*)?(?:\(\s*\d+(?:[.,]\d+)?\s*(?:ث|s|sec)\s*\))/.test(value)) return null;
  if (/^(?:here is|the translation is|translation:|i cannot translate|as an ai)\b/i.test(value)) return null;
  return value;
}
const isOomError = error => /out of memory|insufficient memory|requires more system memory|unable to allocate/i.test(String(error?.message || error || ''));
function jsonPayload(text) {
  const source = String(text || '');
  try { const direct = JSON.parse(source); if (direct && typeof direct === 'object') return direct; } catch { }
  const a = source.indexOf('{'), b = source.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { const parsed = JSON.parse(source.slice(a, b + 1)); if (parsed && typeof parsed === 'object') return parsed; } catch { }
  }
  return null;
}
function promptSystem(dialect, dub, mode, dual = false) {
  const language = dialect === 'egy' ? 'العامية المصرية الطبيعية' : 'العربية الفصحى';
  const task = mode === 'social'
    ? 'أنت مترجم لمحتوى فيديوهات قصيرة ومحتوى السوشيال ميديا'
    : 'أنت مترجم لدروس ومحاضرات تعليمية';
  return task + ' من الإنجليزية إلى ' + language +
    '. حافظ على المعنى والنفي والأسماء والأرقام. حافظ على الأكواد والرموز كما هي حرفيًا، بما فيها الأقواس الزاوية مثل List<int>، ولا تعتبرها وسوم HTML. استخدم السياق السابق لفهم الضمائر والمصطلحات ولا تكرر ترجمته. لا تضف شرحًا أو عناوين أو ترقيمًا.' +
    (dual ? ' أخرج نوعين مستقلين من الترجمة لكل سطر: t ترجمة مكتوبة كاملة ودقيقة لا تختصر التفاصيل، و d صياغة منطوقة طبيعية ومختصرة تلائم مدة الثواني المرفقة. لا تكتب التوقيت في أي من الناتجين، ولا تجعل اختصار d يحذف معلومة أساسية.' :
      dub ? ' الترجمة ستُقال بصوت: اجعلها طبيعية ومختصرة بما يناسب عدد الثواني المذكور لكل سطر، ولا تكتب التوقيت.' :
        ' هذه ترجمة مكتوبة: انقل المعنى والتفاصيل كاملة دون اختصار أو تلخيص.');
}

function contextPrefix(context) {
  const rows = Array.isArray(context) ? context.filter(x => typeof x === 'string' && x.trim()).slice(-3) : [];
  return rows.length ? 'سياق سابق للفهم فقط (لا تترجمه ولا تكرره):\n' + rows.map((x, i) => `${i + 1}. ${x}`).join('\n') + '\n\n' : '';
}
// تشخيص اختياري، مقفول افتراضيًا. بيسجل أرقام وأسباب بس: من غير نص الكورس ولا مفاتيح.
// تشغيله من Console الخاص بالـ service worker: chrome.storage.local.set({ debugTranslate: true })
async function trace(event, data) {
  if ((await chrome.storage.local.get({ debugTranslate: false })).debugTranslate) console.info('[translate]', event, JSON.stringify(data));
}

async function chat(id, system, user, schema, keepAlive, signal, lvl, outputChars = 400) {
  const [source, model] = id.split('|'), [kind, peer] = source.split('@');
  const base = peer ? `${LAN}/peer/${peer}/${kind}` : kind === 'ollama' ? OLLAMA : kind === 'llama' ? LLAMA : LMS;
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const numCtx = lvl >= 60 ? 4096 : lvl >= 40 ? 3072 : 2048;
  // Jais3 عبر llama.cpp يستهلك ميزانية التوليد في وضع التفكير الافتراضي؛
  // نستخدم قالب المحادثة الأصلي وreasoning_effort=low، مع مساحة كافية لدفعات JSON.
  const maxPredict = kind === 'llama'
    ? Math.max(512, Math.min(4096, Math.ceil(outputChars * 1.6) + 256))
    : Math.max(256, Math.min(2048, Math.ceil(outputChars * 1.35) + 192));
  let r;
  const started = Date.now(), where = { route: peer ? 'lan' : 'local', kind, peer: peer || null };
  const failed = e => trace('request-failed', { ...where, status: e.status || r?.status || 0, errorType: e.errorType || 'content', error: e.message, ms: Date.now() - started });
  try {
  if (kind === 'ollama') {
    r = await call(base + '/api/chat', { model, messages, stream: true, think: false, keep_alive: keepAlive,
      ...(schema && { format: schema }), options: { temperature: 0.2, num_ctx: numCtx, num_predict: maxPredict } }, 600000, signal);
  } else if (kind === 'llama') {
    r = await call(base + '/v1/chat/completions', { model, messages, stream: true, temperature: 0.2,
      top_p: 0.95, top_k: 20, max_tokens: maxPredict,
      ...(schema && { response_format: { type: 'json_schema', schema } }),
      chat_template_kwargs: { reasoning_effort: 'low' } }, 600000, signal);
  } else {
    r = await call(base + '/v1/chat/completions', { model, messages, stream: true, temperature: 0.2, max_tokens: maxPredict,
      ...(schema && { response_format: { type: 'json_schema', json_schema: { name: 'r', schema } } }) }, 600000, signal);
  }
  } catch (e) { await failed(e); throw e; }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', out = '', finishReason = null, reasoningChars = 0;
  for (;;) {
    let chunk;
    try { chunk = await reader.read(); }
    catch {
      // الرد اتقطع في النص: مشكلة اتصال، مش فشل في ترجمة الجمل
      if (signal?.aborted) throw new Error('اتلغت');
      const e = new ServiceError(peer ? 'الاتصال بجهاز الشبكة اتقطع أثناء استلام الترجمة' : 'الاتصال ببرنامج الموديل اتقطع أثناء استلام الترجمة');
      await failed(e);
      throw e;
    }
    const { value, done } = chunk;
    buf += done ? '\n' : value;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const s = line.replace(/^data:\s*/, '').trim();
      if (!s.startsWith('{') || s === '[DONE]') continue;
      const j = JSON.parse(s);
      if (j.error) throw new ServiceError(j.error.message || j.error);
      if (j.message) {
        out += j.message.content || '';
        reasoningChars += String(j.message.thinking || '').length;
        if (j.done_reason) finishReason = j.done_reason;
      }
      const choice = j.choices?.[0];
      if (choice) {
        out += choice.delta?.content || choice.message?.content || '';
        reasoningChars += String(choice.delta?.reasoning_content || choice.delta?.reasoning || choice.message?.reasoning_content || '').length;
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }
    }
    if (done) break;
  }
  await trace('response', { ...where, status: r.status, contentType: r.headers.get('Content-Type'), ms: Date.now() - started,
    finishReason, contentChars: out.length, reasoningChars });
  if (finishReason === 'length') throw new Error('الموديل وصل لحد طول الرد قبل اكتمال الترجمة؛ هنعيد الجمل الناقصة بشكل منفصل.');
  const finalText = out.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!finalText && kind === 'llama' && reasoningChars)
    throw new Error('Jais3 أخرج تفكيرًا فقط بدون إجابة نهائية. تأكد من تشغيل llama-server بالقالب --jinja.');
  if (!finalText) throw new Error('الموديل لم يرجع محتوى نهائيًا.');
  return finalText;
}

async function translate({ items, model, dialect, dub, dual, context, mode }, lvl, signal) {
  const { keepAlive, batch } = profile(lvl);
  if (!model) throw new Error('اختار موديل الترجمة Jais3 من إعدادات الإضافة');
  if (!Array.isArray(items) || !items.length) throw new Error('مفيش نصوص جاهزة للترجمة');
  items = items.slice(0, Math.min(batch, safeBatch()));
  const prefix = contextPrefix(context);
  if (dual) {
    const fullSystem = promptSystem(dialect, false, mode, true);
    const spokenSystem = promptSystem(dialect, true, mode);
    const fullTexts = new Array(items.length).fill(null), dubTexts = new Array(items.length).fill(null);
    const errors = new Array(items.length).fill(null), dubErrors = new Array(items.length).fill(null);
    const n = items.length;
    const fullSchema = { type: 'array', items: { type: 'string' }, minItems: n, maxItems: n };
    const schema = { type: 'object', required: ['t', 'd'], properties: { t: fullSchema, d: fullSchema } };
    const lines = items.map((x, i) => `${i + 1}. (${x.sec} ث) ${x.en}`);
    const charCount = lines.reduce((sum, x) => sum + x.length, 0);
    try {
      const out = await chat(model, fullSystem, prefix + `ترجم الـ${n} سطور بنفس الترتيب. أعد JSON فقط بالشكل {"t":[...],"d":[...]}، واجعل كل مصفوفة فيها ${n} عنصر. t ترجمة مكتوبة كاملة، و d صياغة منطوقة مختصرة مناسبة للمدة المكتوبة بجوار السطر.
` + lines.join('\n'), schema, keepAlive, signal, lvl, charCount * 1.6);
      const parsed = jsonPayload(out);
      await trace('dual-json', { expected: n, parsed: !!parsed, t: parsed?.t?.length ?? null, d: parsed?.d?.length ?? null });
      if (Array.isArray(parsed?.t) && parsed.t.length === n)
        parsed.t.forEach((value, i) => { fullTexts[i] = typeof value === 'string' ? cleanModelText(value, items[i].en) : null; });
      if (Array.isArray(parsed?.d) && parsed.d.length === n)
        parsed.d.forEach((value, i) => { dubTexts[i] = typeof value === 'string' ? cleanModelText(value, items[i].en) : null; });
    } catch (e) {
      if (signal?.aborted || e.message === 'اتلغت') throw new Error('اتلغت');
      if (isOomError(e) || e.errorType === 'infrastructure' || e.errorType === 'configuration') throw e;
    }
    // Recover only the missing field of the affected segment; valid output is never discarded.
    for (let i = 0; i < n; i++) {
      if (!fullTexts[i]) {
        try {
          const raw = await chat(model, promptSystem(dialect, false, mode), prefix + items[i].en,
            undefined, keepAlive, signal, lvl, items[i].en.length);
          fullTexts[i] = cleanModelText(raw, items[i].en);
          if (!fullTexts[i]) errors[i] = 'الموديل رجّع النص الأصلي أو بيانات/توقيت بدل الترجمة';
        } catch (e) {
          if (signal?.aborted || e.message === 'اتلغت') throw new Error('اتلغت');
          if (isOomError(e) || e.errorType === 'infrastructure' || e.errorType === 'configuration') throw e;
          errors[i] = e.message || 'تعذر ترجمة هذه الجملة';
        }
      }
      if (!dubTexts[i]) {
        try {
          const raw = await chat(model, spokenSystem, prefix + `(${items[i].sec} ث) ${items[i].en}`,
            undefined, keepAlive, signal, lvl, items[i].en.length);
          dubTexts[i] = cleanModelText(raw, items[i].en);
          if (!dubTexts[i]) dubErrors[i] = 'الموديل رجّع النص الأصلي أو بيانات/توقيت بدل صياغة الدبلجة';
        } catch (e) {
          if (signal?.aborted || e.message === 'اتلغت') throw new Error('اتلغت');
          if (isOomError(e) || e.errorType === 'infrastructure' || e.errorType === 'configuration') throw e;
          dubErrors[i] = e.message || 'تعذر تجهيز صياغة الدبلجة لهذه الجملة';
        }
      }
    }
    return { texts: fullTexts, dubTexts, errors, dubErrors, processed: items.length };
  }
  const system = promptSystem(dialect, dub, mode);
  const line = x => (dub ? `(${x.sec} ث) ` : '') + x.en;
  const sourceLines = items.map(line);
  const totalChars = sourceLines.reduce((n, x) => n + x.length, 0);
  const texts = new Array(items.length).fill(null);
  const errors = new Array(items.length).fill(null);
  if (items.length > 1) {
    const n = items.length;
    const schema = { type: 'object', required: ['t'], properties: { t: { type: 'array', items: { type: 'string' }, minItems: n, maxItems: n } } };
    try {
      const out = await chat(model, system, prefix + `ترجم الـ${n} سطور بنفس الترتيب. أعد JSON فقط بالشكل {"t":[...]} وفيه ${n} عنصر، وكل عنصر ترجمة السطر المقابل:\n` +
        sourceLines.map((x, i) => `${i + 1}. ${x}`).join('\n'), schema, keepAlive, signal, lvl, totalChars);
      const parsed = jsonPayload(out)?.t;
      await trace('single-json', { expected: n, t: parsed?.length ?? null });
      if (Array.isArray(parsed) && parsed.length === n) {
        parsed.forEach((v, i) => { texts[i] = typeof v === 'string' ? cleanModelText(v, items[i].en) : null; });
      }
    } catch (e) {
      if (signal?.aborted) throw new Error('اتلغت');
      if (isOomError(e) || e.errorType === 'infrastructure' || e.errorType === 'configuration') throw e;
    }
  }
  // Only invalid/missing rows are retried individually. A single bad line
  // cannot discard valid translations or mark the first segment failed.
  for (let i = 0; i < items.length; i++) {
    if (texts[i]) continue;
    if (signal?.aborted) throw new Error('اتلغت');
    try {
      const raw = await chat(model, system, prefix + sourceLines[i], undefined, keepAlive, signal, lvl, sourceLines[i].length);
      texts[i] = cleanModelText(raw, items[i].en);
      if (!texts[i]) errors[i] = 'الموديل رجّع النص الأصلي أو بيانات/توقيت بدل الترجمة';
    } catch (e) {
      if (signal?.aborted || e.message === 'اتلغت') throw new Error('اتلغت');
      if (isOomError(e) || e.errorType === 'infrastructure' || e.errorType === 'configuration') throw e;
      errors[i] = e.message || 'تعذر ترجمة هذه الجملة';
    }
  }
  return { texts, errors, processed: items.length };
}

// تعديل الإعدادات قراءة ثم كتابة، فبيتنفذ واحد ورا التاني
let writes = Promise.resolve();
const serial = task => (writes = writes.then(task, task));

const handlers = {
  settings: async () => {
    await storageAccessReady;
    const v = await chrome.storage.local.get({ ...DEFAULTS, selectedMode: '' });
    const settings = Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, v[k] ?? DEFAULTS[k]]));
    return { settings, selectedMode: v.selectedMode || '' };
  },
  audioCacheGet: async m => ({ audio: await getCachedAudio(m.id) }),
  audioCacheHas: async m => ({ exists: await hasCachedAudio(m.id) }),
  audioCacheDelete: async m => ({ deleted: await deleteCachedAudio(m.id) }),
  // الاختصار لازم يحدّث نسخة الكورسات كمان، وإلا فتح النافذة بيرجّع القيمة القديمة
  toggle: () => serial(async () => {
    const { on = DEFAULTS.on, coursesSettings } = await chrome.storage.local.get({ on: DEFAULTS.on, coursesSettings: null });
    await chrome.storage.local.set({ on: !on, ...(coursesSettings && { coursesSettings: { ...coursesSettings, on: !on } }) });
    return { on: !on };
  }),
  boxSpot: m => {
    const valid = v => typeof v === 'number' && Number.isFinite(v) && v >= 2 && v <= 98;
    if (!valid(m.boxX) || !valid(m.boxY)) throw new ServiceError('إحداثيات صندوق الترجمة غير صالحة', 'configuration');
    const spot = { boxX: m.boxX, boxY: m.boxY };
    return serial(async () => {
      const { coursesSettings } = await chrome.storage.local.get({ coursesSettings: null });
      await chrome.storage.local.set({ ...spot, ...(coursesSettings && { coursesSettings: { ...coursesSettings, ...spot } }) });
      return { saved: true };
    });
  },
  models,
  level: async () => { await refresh(); return {}; },
  stats: async () => { await refresh(); return { voice: voiceOk, vram }; },
  translate: (m, sender) => enqueue(async (lvl, signal, q) => {
    const requestItems = Array.isArray(m.items) ? m.items.slice(0, Math.max(1, q.size || m.items.length)) : [];
    const result = await translate({ ...m, items: requestItems }, lvl, signal);
    const rows = list => (list || []).flatMap((why, row) => why ? [{ row, why }] : []);
    await trace('result', { processed: result?.processed, texts: result?.texts?.filter(Boolean).length,
      dubTexts: result?.dubTexts?.filter(Boolean).length, errors: rows(result?.errors), dubErrors: rows(result?.dubErrors) });
    if (!Array.isArray(result?.texts) || !result.texts.length) throw new Error('الموديل لم يرجع ترجمة صالحة');
    if (result.texts.length >= safeBatch() && Date.now() >= guard.oomUntil) guard.safeBatch = Math.min(NO_LIMIT, safeBatch() + 1);
    return { texts: result.texts, errors: result.errors || [], dubTexts: result.dub_texts || result.dubTexts || [],
      dubErrors: result.dub_errors || result.dubErrors || [], processed: Number.isInteger(result.processed) ? result.processed : requestItems.length };
  }, m, sender, 'translate'),
  voices: async () => (await call(await voiceBase() + '/v1/audio/voices')).json(),
  tts: (m, sender) => enqueue(async (lvl, signal, q) => {
    const b = new Uint8Array(await (await call(await voiceBase() + '/v1/audio/speech',
      { model: 'arabic-dub-tts', input: m.text, voice: m.speaker || undefined }, 600000, signal)).arrayBuffer());
    guard.tts = null;
    if (m.cacheId) {
      try { if (await cacheAudioBytes(m.cacheId, b)) return { audioCached: true, cacheId: m.cacheId }; }
      catch { /* fall back to the bounded in-tab RAM cache if extension storage is unavailable */ }
    }
    return { audio: bytesToBase64(b) };
  }, m, sender, 'tts'),
  cancel: async m => {
    dead.add(m.session);
    if (dead.size > 500) dead.delete(dead.values().next().value);
    cancel(q => q.session === m.session);
    return {};
  },
  boost: async m => { for (const q of queue) if (q.session === m.session) q.urgent = 2; pump(); return {}; },
  vtt: async m => {
    let u; try { u = new URL(String(m.url || '')); } catch { throw new ServiceError('رابط ملف Captions غير صالح.', 'configuration'); }
    const h = u.hostname.toLowerCase();
    const allowed = u.protocol === 'https:' && !u.username && !u.password &&
      (h === 'udemy.com' || h.endsWith('.udemy.com') || h === 'udemycdn.com' || h.endsWith('.udemycdn.com') || h === 'coursera.org' || h.endsWith('.coursera.org'));
    if (!allowed) throw new ServiceError('مصدر ملف Captions غير مسموح. استخدم HTTPS من Udemy أو Coursera فقط.', 'configuration');
    let r;
    try { r = await fetch(u.href, { redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000) }); }
    catch { throw new ServiceError('تعذر تحميل ملف Captions من مصدر الكورس.'); }
    if (!r.ok) throw new ServiceError('تعذر تحميل ملف Captions: HTTP ' + r.status, 'infrastructure', 3000, r.status);
    return { text: await r.text() };
  }
};

// إيقاف الإضافة أو قفل التبويب بيلغي مهامه (أزرار التجربة في الـ Popup مالهاش تبويب فبتكمل)
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.on?.newValue === false) cancel(q => q.tabId != null);
  const allowed = new Set([...Object.keys(DEFAULTS), 'selectedMode']);
  const changes = Object.fromEntries(Object.entries(ch).filter(([k]) => allowed.has(k)).map(([k, v]) => [k, v.newValue]));
  if (Object.keys(changes).length) chrome.tabs.query({}).then(tabs => {
    for (const tab of tabs) chrome.tabs.sendMessage(tab.id, { type: 'settings-changed', changes }).catch(() => {});
  }).catch(() => {});
});
chrome.tabs.onRemoved.addListener(id => cancel(q => q.tabId === id));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!Object.hasOwn(handlers, msg?.type)) return;
  const alive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  restored.then(() => handlers[msg.type](msg, sender))
    .then(v => reply({ ...v, ...state() }), e => reply({ error: e.message, errorType: e.errorType || 'content', retryAfterMs: e.retryAfterMs || 0, ...state() })).finally(() => clearInterval(alive));
  return true;
});
