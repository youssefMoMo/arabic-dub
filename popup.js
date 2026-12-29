const { DEFAULTS, profile } = ArabicDub;
const $ = id => document.getElementById(id);
const send = m => new Promise(r => chrome.runtime.sendMessage(m, x => r(x || { error: 'اعمل reload للإضافة' })));
const get = () => new Promise(r => chrome.storage.local.get(DEFAULTS, r));
const getAll = () => new Promise(r => chrome.storage.local.get(null, r));
// بترفض لو التخزين فشل، عشان مفيش رسالة نجاح كاذبة
const setLocal = values => new Promise((resolve, reject) => chrome.storage.local.set(values, () => {
  const failed = chrome.runtime.lastError;
  if (failed) reject(new Error(failed.message)); else resolve();
}));
function saveFailed() { $('saveError').textContent = '✗ تعذر الحفظ في تخزين المتصفح. التغيير ما اتحفظش.'; $('saveError').hidden = false; setTimeout(() => { $('saveError').hidden = true; }, 6000); }

// بنعدّل القيمة دي بس فوق المحفوظ: قراءة الخانات كلها كانت بتمسح الموديل والمتحدث لما الخدمة تكون مقفولة
let persisting = Promise.resolve();
function persistSetting(key, value) {
  const task = async () => {
    const stored = (await getAll()).coursesSettings;
    const snapshot = pickSettings(stored || readSettings());
    snapshot[key] = value;
    await setLocal({ [key]: value, [MODE_KEY(currentMode || 'courses')]: snapshot });
  };
  return (persisting = persisting.then(task, task));
}
const MODE_KEY = () => 'coursesSettings';
const DEFAULT_KEYS = Object.keys(DEFAULTS);
const pickSettings = source => Object.fromEntries(DEFAULT_KEYS.map(k => [k, source?.[k] ?? DEFAULTS[k]]));

// Size the popup from the active display. Explicit document dimensions in popup.html
// keep Chromium from collapsing the action popup to its header-only intrinsic height.
function fitPopupToScreen() {
  // Fit the window to the display; narrow widths reflow through the CSS breakpoint.
  const screenWidth = typeof screen !== 'undefined' && Number.isFinite(screen.availWidth) ? screen.availWidth : 1280;
  const screenHeight = typeof screen !== 'undefined' && Number.isFinite(screen.availHeight) ? screen.availHeight : 800;
  const width = Math.max(280, Math.min(740, screenWidth - 24));
  const height = Math.max(240, Math.min(580, screenHeight - 72));
  const scale = 1; // الشاشات الضيقة بتتعالج بإعادة توزيع الأعمدة، مش بتصغير الخط
  const root = document.documentElement;
  if (root?.style?.setProperty) {
    root.style.setProperty('--popup-width', `${width}px`);
    root.style.setProperty('--popup-height', `${height}px`);
    root.style.setProperty('--ui-scale', String(Number(scale.toFixed(3))));
  }
  return { width, height, scale };
}
fitPopupToScreen();
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', fitPopupToScreen);
async function activeTabStatus() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return null;
  return new Promise(resolve => chrome.tabs.sendMessage(tab.id, { type: 'status' }, s =>
    resolve(chrome.runtime.lastError ? null : s || null)));
}

const HINTS = {
  'توفير شديد': 'دفعات صغيرة، راحة طويلة بين المهام، تجهيز دقيقة ونص قدّام',
  'توفير': 'دفعات أصغر، راحة قصيرة بين المهام، تجهيز 4 دقايق قدّام',
  'متوازن': '8 جمل في الدفعة، وتجهيز الجزء التالي مبكرًا بعد اكتمال أول 8 دقائق',
  'أداء مرتفع': '10 جمل في الدفعة، وتجهيز الجزء التالي مبكرًا بعد اكتمال أول 8 دقائق',
  'أقصى أداء': '12 جملة في الدفعة، وتجهيز الجزء التالي مبكرًا بعد اكتمال أول 8 دقائق'
};

let setupOpen = false, activeStatus = null;
let currentMode = 'courses';
const courseHosts = ['udemy.com', 'coursera.org'];
function platformFromUrl(raw) {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return courseHosts.some(domain => host === domain || host.endsWith('.' + domain)) ? 'courses' : 'unsupported';
  } catch { return 'unsupported'; }
}
async function initializeMode() {
  const all = await getAll();
  // Lock the product UI to Courses while retaining any existing course settings.
  // Never discard older preferences: prefer coursesSettings, then legacy root settings.
  const hasLegacySettings = DEFAULT_KEYS.some(key => Object.prototype.hasOwnProperty.call(all, key));
  const snapshot = all.coursesSettings
    ? pickSettings(all.coursesSettings)
    : hasLegacySettings ? pickSettings(all) : { ...DEFAULTS };
  currentMode = 'courses';
  await setLocal({ ...snapshot, coursesSettings: snapshot, selectedMode: 'courses', modeSelectionConfirmed: true }).catch(saveFailed);
}

function pill(id, ok, text) {
  $(id).dataset.ok = ok;
  $(id).textContent = text;
}

// حالة الخدمات والصفحة: منها بتتحسب جاهزية كل زرار
let modelIds = null, voices = null, pageInfo = { kind: 'checking' }, stats = null;
let testing = null, sample = null, modelSignature = '', startError = '';

// المطلوب لكل اختبار. بترجع سبب التعطيل أو '' لو جاهز
function testBlocker(dub) {
  const id = $(dub ? 'voiceModel' : 'textModel').value, what = dub ? 'موديل ترجمة الدبلجة' : 'موديل الترجمة المكتوبة';
  if (!modelIds) return 'بنفحص الخدمات…';
  if (!modelIds.size) return 'خدمة الترجمة غير متصلة. شغّل start-llama.ps1 أو Ollama أو LM Studio وحدّث.';
  if (!id) return `اختار ${what} من الإعدادات المتقدمة.`;
  if (!modelIds.has(id)) return `${what} المحدد غير متاح. اختار غيره من الإعدادات المتقدمة.`;
  if (!dub) return '';
  if (!voices) return 'خدمة الصوت غير متصلة. شغّل start.ps1 وحدّث.';
  if ($('speaker').value && !voices.includes($('speaker').value)) return 'المتحدث المختار غير متاح.';
  if (stats?.ttsBlocked) return 'الصوت متوقف مؤقتًا بسبب ذاكرة GPU.';
  return '';
}

// سبب واحد يمنع البدء، مع الخطوة التالية
function startBlocker(cfg) {
  if (!cfg.on) return { text: 'الإضافة متوقفة. فعّلها من «تشغيل الإضافة».' };
  if (!cfg.subs && !cfg.voice) return { text: 'فعّل الترجمة المكتوبة أو الدبلجة الصوتية.' };
  if (pageInfo.kind !== 'ready' && pageInfo.kind !== 'nocaptions') return { text: pageInfo.title };
  for (const [wanted, dub] of [[cfg.subs, false], [cfg.voice, true]]) {
    const why = wanted ? testBlocker(dub) : '';
    if (why) return { text: why, model: /موديل/.test(why), voiceOnly: dub && cfg.subs && /صوت|متحدث/.test(why) };
  }
  return null;
}

function renderReadiness() {
  for (const [button, why, dub] of [['testText', 'textWhy', false], ['testVoice', 'voiceWhy', true]]) {
    const reason = testBlocker(dub);
    $(button).disabled = !!reason || !!testing;
    $(button).textContent = testing === button ? 'جاري الاختبار…' : dub ? 'اختبر الصوت' : 'اختبر الترجمة';
    $(why).textContent = reason;
  }
  $('pageTitle').textContent = pageInfo.title || 'بنفحص الصفحة…';
  $('pageDetail').textContent = pageInfo.detail || '';

  const s = activeStatus;
  $('fixBtn').hidden = true;
  if (s?.started) {
    $('state').textContent = s.failedCount ? `توجد ${s.failedCount} جملة فاشلة تحتاج إعادة محاولة.` :
      s.allComplete ? 'اكتملت المعالجة.' : s.message || 'المعالجة تعمل.';
    return;
  }
  const blocker = startBlocker(readSettings());
  $('beginStart').disabled = !!blocker;
  $('beginStart').textContent = pageInfo.kind === 'nocaptions' ? 'ابدأ في الوضع المباشر' : 'ابدأ الترجمة';
  if (setupOpen) {
    if (!blocker) return;
    setupOpen = false; $('startSetup').hidden = true; $('beginStart').hidden = false;
  }
  $('state').textContent = startError ? startError : blocker ? blocker.text :
    pageInfo.kind === 'nocaptions' ? 'تقدر تبدأ من السطر الظاهر على الفيديو، لكن من غير تقدم دقيق أو تجهيز مسبق.' : 'جاهز للبدء.';
  if (blocker?.model) { $('fixBtn').hidden = false; $('fixBtn').textContent = 'اختار الموديل'; $('fixBtn').onclick = () => { $('advanced').open = true; $(/الدبلجة/.test(blocker.text) ? 'voiceModel' : 'textModel').focus(); }; }
  else if (blocker?.voiceOnly) { $('fixBtn').hidden = false; $('fixBtn').textContent = 'كمّل بالترجمة المكتوبة بس'; $('fixBtn').onclick = async () => { $('voice').checked = false; try { await persistSetting('voice', false); } catch { $('voice').checked = true; saveFailed(); } paint(); }; }
}

const WHY = { oom: 'حصل Out of memory', low: 'ذاكرة GPU المتاحة أقل من 400MB', tight: 'ذاكرة GPU المتاحة أقل من 800MB',
  moderate: 'ذاكرة GPU المتاحة أقل من 1400MB', unmeasured: 'تعذر قياس ذاكرة GPU', oldserver: 'سيرفر الصوت قديم' };

function paintLevel() {
  const chosen = profile(Number($('performance').value));
  for (const b of document.querySelectorAll('[data-level]')) {
    const on = profile(Number(b.dataset.level)) === chosen;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  $('levelHint').textContent = HINTS[chosen.name];
  if (!stats || !Number.isFinite(stats.cap)) { $('levelState').textContent = `المختار: ${chosen.name} — المطبق: لسه بنتحقق`; $('warn').textContent = ''; return; }
  const applied = profile(Math.min(Number($('performance').value), stats.cap));
  const reduced = applied !== chosen, why = WHY[stats.reason] || 'حماية موارد الجهاز';
  const batch = Math.min(applied.batch, stats.safeBatch || applied.batch);
  $('levelState').textContent = stats.reason === 'unmeasured'
    ? `المختار: ${chosen.name} — المطبق: ${applied.name} (${batch} جمل). تعذر التحقق من الحد الآمن، فالحماية الافتراضية لا تتعدى «${profile(stats.cap).name}».`
    : `المختار: ${chosen.name} — المطبق: ${applied.name} (${batch} جمل)${reduced || batch < applied.batch ? ` — السبب: ${why}` : ''}`;
  const notes = [];
  if (reduced) notes.push(`تم خفض الأداء إلى «${applied.name}»: ${why}.`);
  if (stats.ttsBlocked) notes.push(`الدبلجة متوقفة بعد OOM: هتتجرب تاني لما الذاكرة تتحسن أو بعد ${Math.ceil(stats.ttsRetryMs / 60000)} دقيقة بالكتير.`);
  $('warn').textContent = notes.join(' ');
}

function paint() {
  pill('extState', $('on').checked, $('on').checked ? 'الإضافة: شغالة' : 'الإضافة: متوقفة');
  for (const id of ['voiceVolume', 'original', 'maxRate', 'size', 'bg']) {
    const el = $(id), min = Number(el.min) || 0, max = Number(el.max) || 1;
    el.previousElementSibling?.style.setProperty('--f', String((el.value - min) / (max - min)));
    el.nextElementSibling.textContent = id === 'maxRate' ? `×${Number(el.value).toFixed(1)}` : id === 'size' ? `${el.value}px` : `${Math.round(el.value * 100)}%`;
  }
  const preview = $('previewText').style;
  preview.fontSize = `${$('size').value}px`;
  preview.color = $('color').value;
  preview.setProperty?.('--a', `${Math.round($('bg').value * 100)}%`);
  paintLevel();
  renderReadiness();
}

async function loadModels() {
  const r = await send({ type: 'models' }), saved = await getAll(), list = r.models || [];
  const preferred = list.find(m => /^llama\|.*(?:jais|3[._-]?7b)/i.test(m.id)) ||
    list.find(m => m.id.startsWith('llama|')) ||
    list.find(m => m.id.toLowerCase() === 'ollama|jais3:latest') ||
    list.find(m => /^ollama\|jais3(?::|$)/i.test(m.id)) ||
    list.find(m => /@.*\|.*jais/i.test(m.id)); // جهاز من غير موديلات يستخدم Jais3 من الشبكة
  const anyLocal = list.length > 0;
  modelIds = new Set(list.map(m => m.id));
  const signature = list.map(m => m.id + m.name).join('\n'), rebuild = signature !== modelSignature;
  modelSignature = signature;
  pill('llmState', anyLocal, anyLocal ? 'الترجمة: متصلة' : 'الترجمة: مقطوعة');
  $('llmState').title = `llama.cpp ${r.llama ? 'متصل' : 'مقطوع'} · Ollama ${r.ollama ? 'متصل' : 'مقطوع'} · LM Studio ${r.lms ? 'متصل' : 'مقطوع'} · ${list.length} موديل` +
    (preferred ? '' : ' · Jais3 مش موجود');

  let migratedJais = false;
  for (const el of document.querySelectorAll('.models')) {
    const id = saved[el.id] || '', [kind, name] = id.split('|');
    const found = list.some(m => m.id === id);
    const reachable = kind.includes('@') ? !r.lan : kind === 'llama' ? r.llama : kind === 'ollama' ? r.ollama : kind === 'lms' ? r.lms : false;
    const legacyJais = saved.jaisLlamaMigrated !== true && /^ollama\|jais3:latest$/i.test(id) && preferred?.id?.startsWith('llama|');
    const chosen = legacyJais ? preferred.id : found ? id : (id && !reachable ? id : preferred?.id || '');
    migratedJais ||= !!legacyJais;
    // القائمة بتتعاد بس لو الموديلات اتغيرت، عشان ما تقفلش قائمة مفتوحة
    if (rebuild) {
      el.replaceChildren(new Option('— اختر موديلًا —', ''), ...list.map(m => new Option(m.name, m.id)));
      if (chosen && !list.some(m => m.id === chosen)) el.add(new Option((name || id) + ' (غير متاح حاليًا)', chosen));
    }
    el.value = chosen;
    // Persist selected model choice for the Courses workspace.
    if (chosen !== id) await persistSetting(el.id, chosen).catch(saveFailed);
  }

  if (migratedJais) await setLocal({ jaisLlamaMigrated: true }).catch(saveFailed);

  const v = await send({ type: 'voices' });
  const names = v.voices || null;
  if (names && JSON.stringify(names) !== JSON.stringify(voices)) {
    $('speaker').replaceChildren(new Option('تلقائي', ''), ...names.map(n => new Option(n, n)));
    $('speaker').value = names.includes(saved.speaker) ? saved.speaker : '';
    if ($('speaker').value !== (saved.speaker || '')) await persistSetting('speaker', $('speaker').value).catch(saveFailed);
  }
  voices = names;
  pill('ttsState', !!voices, voices ? 'الصوت: متصل' : 'الصوت: مقطوع');
  renderReadiness();
}

const seconds = from => ((performance.now() - from) / 1000).toFixed(1) + ' ث';
const TEST_MS = 180000;

// طلب اختبار بمهلة؛ لو خلصت المهلة بنلغيه من الطابور
async function testRequest(message) {
  const session = `popup-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let timer;
  const late = new Promise(done => { timer = setTimeout(() => { send({ type: 'cancel', session }); done({ error: 'انتهت مهلة الاختبار. اتأكد إن الخدمة شغالة وجرّب تاني.' }); }, TEST_MS); });
  try { return await Promise.race([send({ ...message, session, urgent: true }), late]); }
  finally { clearTimeout(timer); }
}

async function playSample() {
  if (!sample) return;
  sample.currentTime = 0;
  sample.volume = Number($('voiceVolume').value);
  try { await sample.play(); }
  catch { $('voiceWhy').textContent = 'المتصفح منع التشغيل التلقائي. اضغط «شغّل العينة من الأول».'; }
}

// الاختبار مستقل عن الدرس: مش محتاج تبويب ولا Content Script
async function test(dub) {
  const button = dub ? 'testVoice' : 'testText', out = $(dub ? 'voiceMsg' : 'textMsg');
  if (testing || testBlocker(dub)) return;
  testing = button; renderReadiness();
  try {
    sample?.pause();
    if (dub) { sample = null; $('sampleControls').hidden = true; }
    out.textContent = 'بترجم…';
    let t = performance.now();
    const r = await testRequest({ type: 'translate', dub, dialect: $('dialect').value, model: $(dub ? 'voiceModel' : 'textModel').value,
      items: [{ en: 'In this lesson, we will learn the basics step by step.', sec: 4 }] });
    if (r.error || r.cancelled) throw new Error(r.error || 'اتلغى الاختبار');
    const text = r.texts?.[0];
    if (typeof text !== 'string' || !text.trim()) throw new Error(r.errors?.[0] || 'الموديل لم يرجع ترجمة صالحة');
    const timing = `زمن الترجمة ${seconds(t)}`;
    out.textContent = `✅ ${text}\n(${timing})`;
    if (!dub) return;
    out.textContent += ' — بجهز الصوت…';
    t = performance.now();
    const a = await testRequest({ type: 'tts', text, speaker: $('speaker').value });
    if (a.error || !a.audio) { out.textContent = `❌ فشل توليد الصوت: ${a.error || 'مفيش صوت في الرد'}\n${text}\n(${timing})`; return; }
    out.textContent = `✅ ${text}\n(${timing} · زمن توليد الصوت ${seconds(t)})`;
    sample = new Audio('data:audio/wav;base64,' + a.audio);
    $('sampleControls').hidden = false;
    await playSample();
  } catch (e) { out.textContent = '❌ ' + e.message; }
  finally { testing = null; const note = $('voiceWhy').textContent; renderReadiness(); if (dub && note.startsWith('المتصفح')) $('voiceWhy').textContent = note; }
}

function readSettings() {
  const cfg = {};
  for (const key in DEFAULTS) {
    const el = $(key);
    if (!el) continue;
    cfg[key] = el.type === 'checkbox' ? el.checked :
      (el.type === 'range' || el.type === 'number') ? Number(el.value) : el.value;
  }
  return cfg;
}

const LOCKED_WHILE_RUNNING = ['subs', 'voice', 'dialect', 'textModel', 'voiceModel', 'speaker', 'voiceVolume', 'original', 'maxRate', 'chunk'];

function describePage(s) {
  if (!s) return { kind: 'noscript', title: 'حدّث صفحة الدرس', detail: 'الصفحة مدعومة لكن الإضافة لسه مش متصلة بيها.' };
  if (!s.videoDetected) return { kind: 'novideo', title: 'لم يتم العثور على فيديو', detail: 'افتح درس فيه فيديو ظاهر.' };
  if (s.captionsLoading) return { kind: 'checking', title: 'تم العثور على الفيديو', detail: 'جاري البحث عن Captions…' };
  if (!s.captionsReady) return { kind: 'nocaptions', title: 'لا توجد Captions إنجليزية صالحة', detail: 'تم العثور على الفيديو، لكن ملف الترجمة غير متاح. فعّل CC أو اختار درس تاني.' };
  return { kind: 'ready', title: 'الفيديو وCaptions جاهزين', detail: '' };
}

function renderStatus(s, page) {
  const known = pageInfo.platform;
  activeStatus = s || null;
  pageInfo = page || describePage(s);
  if (page === undefined && known) pageInfo = { ...pageInfo, platform: known, title: `${known}: ${pageInfo.title}` };
  const active = !!s?.started;
  $('beginStart').hidden = active || setupOpen;
  $('stopTranslation').hidden = !active;
  $('progressWrap').hidden = !active;
  $('retryFailed').hidden = !active || !(s.failedCount > 0);
  if (active) {
    $('progress').max = 100;
    $('progress').value = Number.isFinite(s.percent) ? s.percent : 0;
    $('progressFx').style.setProperty?.('--f', String($('progress').value / 100));
    $('progressPct').textContent = Number.isFinite(s.percent) ? s.percent.toFixed(2) + '%' : '—';
    $('progressLabel').textContent = s.allComplete ? 'اكتمل تجهيز الكورس' :
      Number.isFinite(s.percent) ? 'جاري تجهيز الكورس' : 'نسبة التقدم غير متاحة بدقة حاليًا';
    const parts = [];
    if (s.segments) {
      if (s.subs !== false && Number.isFinite(s.textPercent)) parts.push(`كتابة ${s.textPercent.toFixed(2)}% (${s.textDone}/${s.segments})`);
      if (s.voice && Number.isFinite(s.audioPercent)) parts.push(`صوت ${s.audioPercent.toFixed(2)}% (${s.audioDone}/${s.segments})`);
      if (s.fullVideo) parts.push('نطاق: الفيديو بالكامل');
      if (s.prefetching) parts.push('بدأ تجهيز الجزء التالي مبكرًا');
      if (s.failedCount) parts.push(`فشل ${s.failedCount} جملة — لم تُحسب كمكتملة`);
    }
    $('progressDetails').textContent = parts.join(' · ') || s.message || (s.live ? 'الوضع المباشر: الترجمة سطر بسطر من غير نسبة تقدم' : 'تحميل Captions...');
    setupOpen = false; $('startSetup').hidden = true; $('beginStart').hidden = true;
  }
  // قفل إعدادات الدرس بس؛ إعدادات الصندوق والشبكة ليها منطقها
  for (const id of LOCKED_WHILE_RUNNING) $(id).disabled = active;
  renderReadiness();
}

async function pollTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || platformFromUrl(tab.url || '') !== 'courses') {
    pageInfo = {};
    return renderStatus(null, { kind: 'unsupported', title: 'لا توجد صفحة Udemy أو Coursera مفتوحة', detail: 'افتح درسًا لبدء الترجمة. الاختبارات تعمل من غير درس.' });
  }
  pageInfo.platform = /coursera/i.test(new URL(tab.url).hostname) ? 'Coursera' : 'Udemy';
  chrome.tabs.sendMessage(tab.id, { type: 'status' }, s => renderStatus(chrome.runtime.lastError ? null : s));
}


async function startOnActiveTab() {
  const cfg = readSettings();
  if (!cfg.subs && !cfg.voice) { $('state').textContent = 'فعّل الترجمة المكتوبة أو الدبلجة الصوتية على الأقل'; return; }
  if (cfg.subs && !cfg.textModel) { $('state').textContent = 'اختار موديل الترجمة المكتوبة أولًا'; return; }
  if (cfg.voice && !cfg.voiceModel) { $('state').textContent = 'اختار موديل ترجمة الدبلجة أولًا'; return; }
  if (!cfg.on) { $('state').textContent = 'فعّل الإضافة أولًا من زر تشغيل الإضافة'; return; }
  $('confirmStart').disabled = true;
  $('confirmStart').textContent = 'جاري التأكيد...';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) throw new Error('مفيش تبويب نشط');
    if (platformFromUrl(tab.url || '') !== 'courses') throw new Error('افتح فيديو درس على Udemy أو Coursera قبل بدء الترجمة.');
    const snapshot = pickSettings(cfg);
    await setLocal({ ...snapshot, coursesSettings: snapshot, selectedMode: 'courses', modeSelectionConfirmed: true });
    const result = await new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tab.id, { type: 'start', settings: cfg, mode: 'courses', captionSource: 'platform' }, response => {
        if (chrome.runtime.lastError) reject(new Error('حدّث صفحة الدرس بعد Reload للإضافة ثم جرّب مرة أخرى.'));
        else resolve(response || {});
      });
    });
    if (result.error) throw new Error(result.error);
    $('startSetup').hidden = true; setupOpen = false;
    $('state').textContent = result.message || 'تم تأكيد الإعدادات — جاري تجهيز ترجمة الكورس';
    await pollTab();
  } catch (e) {
    setupOpen = false; $('startSetup').hidden = true;
    startError = '❌ ' + e.message;
    setTimeout(() => { startError = ''; renderReadiness(); }, 8000);
    renderReadiness();
  } finally {
    $('confirmStart').disabled = false;
    $('confirmStart').textContent = 'تم / Confirm — ابدأ';
  }
}


async function stopActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  chrome.tabs.sendMessage(tab.id, { type: 'stop' }, response => {
    if (chrome.runtime.lastError) $('state').textContent = 'تعذر إرسال أمر الإيقاف إلى صفحة الدرس';
    else $('state').textContent = response?.message || 'تم إيقاف الترجمة';
    pollTab();
  });
}

async function pollStats() {
  const s = await send({ type: 'stats' });
  if (s.error) return;
  stats = s;
  pill('ttsState', s.voice, s.voice ? 'الصوت: متصل' : 'الصوت: مقطوع');
  if (s.voice && !voices) await loadModels();
  if (!s.voice) voices = null;
  const gb = mb => (mb / 1024).toFixed(1), v = s.vram;
  $('vram').textContent = v ? `قياس ذاكرة GPU (مش قيمة المستوى): مستخدم ${gb(v.total_mb - v.free_mb)} من ${gb(v.total_mb)} GB · فاضي ${gb(v.free_mb)}` +
      ` · PyTorch حاجز ومش مستخدم ${gb(Math.max(0, v.torch_reserved_mb - v.torch_allocated_mb))}`
    : s.reason === 'oldserver' ? 'قياس ذاكرة GPU: غير متاح — سيرفر الصوت قديم، اقفله وشغّل start.ps1 من جديد'
    : 'قياس ذاكرة GPU: غير متاح (محتاج سيرفر الصوت شغال على CUDA)';
  paintLevel();
  renderReadiness();
}

async function initializePopup() {
  await initializeMode();
  const saved = await get();
  for (const key in DEFAULTS) {
    const el = $(key); if (!el) continue;
    const prop = el.type === 'checkbox' ? 'checked' : 'value';
    // القوائم لسه فاضية: من غير الخيار ده القيمة المحفوظة بتضيع لو الخدمة مقفولة
    if (['textModel', 'voiceModel', 'speaker'].includes(key) && saved[key] && !Array.from(el.options || []).some(o => o.value === saved[key]))
      el.add(new Option(saved[key].split('|').pop(), saved[key]));
    el[prop] = saved[key];
    el.addEventListener('input', paint);
    el.addEventListener('change', async () => {
      const value = el.type === 'checkbox' ? el.checked : (el.type === 'range' || el.type === 'number') ? Number(el.value) : el.value;
      try { await persistSetting(key, value); }
      catch { el[prop] = (await get())[key]; saveFailed(); paint(); }
      renderReadiness();
    });
  }
  paint(); pollTab(); pollStats(); await loadModels();
}
initializePopup();

for (const b of document.querySelectorAll('[data-level]')) b.onclick = async () => {
  await chooseLevel(b);
};
async function chooseLevel(button) {
  const value = Number(button.dataset.level);
  try { await persistSetting('performance', value); $('performance').value = value; }
  catch { saveFailed(); }
  paint();
}
// نمط radiogroup: سهم واحد ينقل ويختار (الواجهة RTL، فاليسار هو التالي)
document.querySelector('[role="radiogroup"]').addEventListener('keydown', e => {
  const items = [...document.querySelectorAll('[data-level]')], at = items.indexOf(e.target);
  const step = { ArrowLeft: 1, ArrowDown: 1, ArrowRight: -1, ArrowUp: -1 }[e.key];
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : step ? (at + step + items.length) % items.length : -1;
  if (at < 0 || next < 0) return;
  e.preventDefault();
  items[next].focus();
  chooseLevel(items[next]);
});
$('refresh').onclick = async () => {
  const button = $('refresh');
  button.disabled = true; button.classList.add('busy');
  // أقل مدة دورة كاملة عشان الحركة تبان حتى لو الرد فوري
  try { await Promise.all([loadModels(), pollStats(), pollTab(), new Promise(done => setTimeout(done, 700))]); }
  finally { button.disabled = false; button.classList.remove('busy'); }
};
$('testVoice').onclick = () => test(true);
$('testText').onclick = () => test(false);
$('sampleReplay').onclick = playSample;
$('sampleStop').onclick = () => sample?.pause();
$('beginStart').onclick = () => {
  setupOpen = true; $('startSetup').hidden = false; $('beginStart').hidden = true;
  $('state').textContent = 'راجع مستوى الأداء والموديلات والصوت، ثم اضغط «تم / Confirm»';
};
$('cancelStart').onclick = () => {
  setupOpen = false; $('startSetup').hidden = true; $('beginStart').hidden = false;
  renderReadiness();
};
$('confirmStart').onclick = startOnActiveTab;
$('stopTranslation').onclick = stopActiveTab;
$('retryFailed').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  chrome.tabs.sendMessage(tab.id, { type: 'retry-failed' }, response => {
    if (chrome.runtime.lastError) $('state').textContent = 'تعذر طلب إعادة المحاولة من صفحة الفيديو';
    else { $('state').textContent = response?.message || 'تم طلب إعادة المحاولة'; pollTab(); }
  });
};
setInterval(pollTab, 1000);
setInterval(pollStats, 3000);
setInterval(() => { if (!testing) loadModels(); }, 10000);

// تبويبات الواجهة
const TABS = { tabMain: 'mainSettings', tabLan: 'lanSettings' };
for (const tab in TABS) $(tab).onclick = () => {
  for (const [id, view] of Object.entries(TABS)) {
    $(id).setAttribute('aria-selected', String(id === tab));
    $(view).hidden = id !== tab;
  }
};
