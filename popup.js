const { DEFAULTS, profile } = ArabicDub;
const $ = id => document.getElementById(id);
const send = m => new Promise(r => chrome.runtime.sendMessage(m, x => r(x || { error: 'اعمل reload للإضافة' })));
const get = () => new Promise(r => chrome.storage.local.get(DEFAULTS, r));
const getAll = () => new Promise(r => chrome.storage.local.get(null, r));
const setLocal = values => new Promise(resolve => { let done = false; const finish = () => { if (!done) { done = true; resolve(); } }; const result = chrome.storage.local.set(values, finish); if (result && typeof result.then === 'function') result.then(finish, finish); if (!chrome.runtime?.id) finish(); });

async function persistSetting(key, value) { const snapshot = pickSettings(readSettings()); snapshot[key] = value; await setLocal({ [key]: value, [MODE_KEY(currentMode || 'courses')]: snapshot }); }
const MODE_KEY = () => 'coursesSettings';
const DEFAULT_KEYS = Object.keys(DEFAULTS);
const pickSettings = source => Object.fromEntries(DEFAULT_KEYS.map(k => [k, source?.[k] ?? DEFAULTS[k]]));

// Size the popup from the active display. Explicit document dimensions in popup.html
// keep Chromium from collapsing the action popup to its header-only intrinsic height.
function fitPopupToScreen() {
  // Keep the extension popup landscape-first and scale its typography/spacing
  // to the available display instead of stacking the interface vertically.
  const screenWidth = typeof screen !== 'undefined' && Number.isFinite(screen.availWidth) ? screen.availWidth : 1280;
  const screenHeight = typeof screen !== 'undefined' && Number.isFinite(screen.availHeight) ? screen.availHeight : 800;
  const width = Math.max(280, Math.min(740, screenWidth - 24));
  const height = Math.max(240, Math.min(580, screenHeight - 72));
  const scale = Math.max(0.72, Math.min(1, width / 740, height / 580));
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
function renderMode() {
  $('beginStart').disabled = false;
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
  await setLocal({ ...snapshot, coursesSettings: snapshot, selectedMode: 'courses', modeSelectionConfirmed: true });
  renderMode();
}


function pill(id, ok, text) {
  $(id).dataset.ok = ok;
  $(id).textContent = text;
}

// أخضر عند 0 ← أصفر في المنتصف ← أحمر عند 100 (نفس ألوان تدريج البار)
const STOPS = [[0, [143, 217, 168]], [22, [53, 196, 106]], [50, [245, 197, 66]], [72, [244, 130, 47]], [100, [229, 38, 43]]];
function levelColor(v) {
  const i = Math.max(1, STOPS.findIndex(([at]) => at >= v));
  const [from, a] = STOPS[i - 1], [to, b] = STOPS[i], t = (v - from) / (to - from);
  return `rgb(${a.map((c, k) => Math.round(c + (b[k] - c) * t)).join(',')})`;
}

function paint() {
  const v = Number($('performance').value), { name } = profile(v), meter = $('meter').style;
  meter.setProperty('--p', v);
  meter.setProperty('--lv', levelColor(v));
  $('pct').textContent = v + '%';
  $('levelName').textContent = name;
  $('levelHint').textContent = HINTS[name];
  $('levelHint').title = HINTS[name];
  $('performance').setAttribute('aria-valuetext', `${v}% ${name}`);
  pill('extState', $('on').checked, $('on').checked ? 'الإضافة: شغالة' : 'الإضافة: متوقفة');
  for (const id of ['voiceVolume', 'original', 'maxRate', 'size', 'bg']) {
    const el = $(id), min = Number(el.min) || 0, max = Number(el.max) || 1;
    el.previousElementSibling?.style.setProperty('--f', String((el.value - min) / (max - min)));
    el.nextElementSibling.textContent = id === 'maxRate' ? `×${Number(el.value).toFixed(1)}` : id === 'size' ? `${el.value}` : `${Math.round(el.value * 100)}%`;
  }
  const preview = $('previewText').style;
  preview.fontSize = `${$('size').value}px`;
  preview.color = $('color').value;
  preview.setProperty?.('--a', `${Math.round($('bg').value * 100)}%`);
}

async function loadModels() {
  const r = await send({ type: 'models' }), saved = await getAll(), list = r.models || [];
  const preferred = list.find(m => /^llama\|.*(?:jais|3[._-]?7b)/i.test(m.id)) ||
    list.find(m => m.id.startsWith('llama|')) ||
    list.find(m => m.id.toLowerCase() === 'ollama|jais3:latest') ||
    list.find(m => /^ollama\|jais3(?::|$)/i.test(m.id)) ||
    list.find(m => /@.*\|.*jais/i.test(m.id)); // جهاز من غير موديلات يستخدم Jais3 من الشبكة
  const anyLocal = !!(r.llama || r.ollama || r.lms) || list.some(m => m.id.includes('@'));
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
    el.replaceChildren(new Option('— اختر موديلًا —', ''), ...list.map(m => new Option(m.name, m.id)));
    if (chosen && !list.some(m => m.id === chosen)) el.add(new Option((name || id) + ' (غير متاح حاليًا)', chosen));
    el.value = chosen;
    // Persist selected model choice for the Courses workspace.
    if (chosen !== id) await persistSetting(el.id, chosen);
  }

  if (migratedJais) await chrome.storage.local.set({ jaisLlamaMigrated: true });

  const v = await send({ type: 'voices' });
  if (v.voices) {
    $('speaker').replaceChildren(new Option('تلقائي', ''), ...v.voices.map(n => new Option(n, n)));
    $('speaker').value = v.voices.includes(saved.speaker) ? saved.speaker : '';
    if ($('speaker').value !== (saved.speaker || '')) await persistSetting('speaker', $('speaker').value);
    $('voiceMsg').textContent = '';
  } else $('voiceMsg').textContent = '❌ ' + (v.error || 'سيرفر الصوت غير متاح');
  pill('ttsState', !!v.voices, v.voices ? 'الصوت: متصل' : 'الصوت: مقطوع');
}

const seconds = from => ((performance.now() - from) / 1000).toFixed(1) + ' ث';

async function test(voice) {
  const out = $(voice ? 'voiceMsg' : 'textMsg');
  const status = await activeTabStatus();
  if (!status?.started) { out.textContent = 'اضغط «ابدأ الترجمة» ثم «تم / Confirm» قبل اختبار الموديل'; return; }
  out.textContent = 'بترجم...';
  let t = performance.now();
  const r = await send({ type: 'translate', urgent: true, dub: voice, dialect: $('dialect').value, model: $(voice ? 'voiceModel' : 'textModel').value,
    items: [{ en: 'In this lesson, we will learn the basics step by step.', sec: 4 }] });
  if (r.error) return out.textContent = '❌ ' + r.error;
  if (typeof r.texts?.[0] !== 'string' || !r.texts[0].trim()) return out.textContent = '❌ ' + (r.errors?.[0] || 'الموديل لم يرجع ترجمة صالحة');
  const timing = 'ترجمة ' + seconds(t);
  out.textContent = `✅ ${r.texts[0]} (${timing})`;
  if (!voice) return;
  out.textContent += ' — بجهز الصوت...';
  t = performance.now();
  const a = await send({ type: 'tts', urgent: true, text: r.texts[0], speaker: $('speaker').value });
  if (a.error) return out.textContent = '❌ ' + a.error;
  out.textContent = `✅ ${r.texts[0]} (${timing} · صوت ${seconds(t)})`;
  const audio = new Audio('data:audio/wav;base64,' + a.audio);
  audio.volume = $('voiceVolume').value;
  await audio.play();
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

function renderStatus(s) {
  activeStatus = s || null;
  if (!s) {
    $('retryFailed').hidden = true;
    $('state').textContent = 'افتح درسًا في Udemy أو Coursera واعمل Refresh للصفحة.';
    $('beginStart').hidden = setupOpen;
    $('stopTranslation').hidden = true;
    $('progressWrap').hidden = true;
    $('testText').disabled = true;
    $('testVoice').disabled = true;
    return;
  }
  $('beginStart').hidden = !!s.started || setupOpen;
  $('stopTranslation').hidden = !s.started;
  $('progressWrap').hidden = !s.started;
  $('retryFailed').hidden = !s.started || !(s.failedCount > 0);
  if (s.started) {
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
    $('progressDetails').textContent = parts.join(' · ') || s.message || 'تحميل Captions...';
    $('progressDetails').title = $('progressDetails').textContent;
  }
  $('state').textContent = s.message || (s.allComplete ? 'اكتملت الترجمة المكتوبة والدبلجة المطلوبة للفيديو' :
    s.started ? `التجهيز شغال — ${s.done || 0} من ${s.total || 0} جملة في النطاق الحالي` :
    'الترجمة متوقفة — اضغط «ابدأ الترجمة» للبدء يدويًا');
  const active = !!s.started;
  for (const el of document.querySelectorAll('input,select')) {
    if (el.id !== 'on' && el.id !== 'performance' && el.dataset?.live === undefined) el.disabled = active;
  }
  // اختبارات الموديلات نفسها ترسل طلبات ترجمة؛ لا نسمح بها قبل Confirm.
  $('testText').disabled = !active;
  $('testVoice').disabled = !active;
  if (active) { setupOpen = false; $('startSetup').hidden = true; $('beginStart').hidden = true; }
}

async function pollTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return renderStatus(null);
  if (platformFromUrl(tab.url || '') !== 'courses') {
    renderStatus(null);
    $('state').textContent = 'افتح درسًا على Udemy أو Coursera لاستخدام ترجمة الكورسات.';
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: 'status' }, s => {
    if (chrome.runtime.lastError || !s) return renderStatus(null);
    renderStatus(s);
  });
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
    $('state').textContent = '❌ ' + e.message;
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
  pill('ttsState', s.voice, s.voice ? 'الصوت: متصل' : 'الصوت: مقطوع');
  const gb = mb => (mb / 1024).toFixed(1);
  const v = s.vram;
  $('vram').textContent = v ? `ذاكرة GPU المستخدمة: ${gb(v.total_mb - v.free_mb)} من ${gb(v.total_mb)} GB · فاضي ${gb(v.free_mb)}` +
      ` · PyTorch حاجز ومش مستخدم ${gb(Math.max(0, v.torch_reserved_mb - v.torch_allocated_mb))}`
    : s.reason === 'oldserver' ? 'سيرفر الصوت قديم — اقفل نافذته (Ctrl+C) وشغّل start.ps1 من جديد'
    : 'ذاكرة GPU: مفيش قياس (محتاج سيرفر الصوت شغال على CUDA)';
  const why = { oom: `حصل Out of memory (فاضل ${Math.ceil(s.oomLeft / 1000)} ث)`, low: 'ذاكرة GPU الفاضية أقل من 400MB',
    tight: 'ذاكرة GPU الفاضية أقل من 800MB', moderate: 'ذاكرة GPU الفاضية أقل من 1400MB',
    unmeasured: 'مفيش قياس لذاكرة GPU', oldserver: 'سيرفر الصوت قديم' };
  const notes = [];
  if (Number($('performance').value) > s.cap) notes.push(`${why[s.reason] || 'تم تخفيض مستوى الأداء لحماية موارد الجهاز'}: المطبّق دلوقتي «${profile(s.cap).name}» مش المستوى المطلوب.`);
  if (s.ttsBlocked) notes.push(`الدبلجة واقفة بعد OOM في VoiceTut: هتتجرب تاني لما الذاكرة تتحسن، أو بعد ${Math.ceil(s.ttsRetryMs / 60000)} دقيقة بالكتير.`);
  $('warn').textContent = notes.join(' ');
}

async function initializePopup() {
  await initializeMode();
  const saved = await get();
  for (const key in DEFAULTS) {
    const el = $(key); if (!el) continue;
    const prop = el.type === 'checkbox' ? 'checked' : 'value';
    el[prop] = saved[key];
    el.addEventListener('input', paint);
    el.addEventListener('change', async () => {
      const value = el.type === 'checkbox' ? el.checked : (el.type === 'range' || el.type === 'number') ? Number(el.value) : el.value;
      await persistSetting(key, value);
    });
  }
  paint(); renderMode(); if (currentMode) { await loadModels(); pollTab(); pollStats(); }
}
initializePopup();

$('resetLevel').onclick = () => {
  $('performance').value = DEFAULTS.performance;
  persistSetting('performance', DEFAULTS.performance);
  paint();
};
$('refresh').onclick = async () => {
  const button = $('refresh');
  button.disabled = true; button.classList.add('busy');
  // أقل مدة دورة كاملة عشان الحركة تبان حتى لو الرد فوري
  try { await Promise.all([loadModels(), new Promise(done => setTimeout(done, 700))]); }
  finally { button.disabled = false; button.classList.remove('busy'); }
};
$('testVoice').onclick = () => test(true);
$('testText').onclick = () => test(false);
$('beginStart').onclick = () => {
  setupOpen = true; $('startSetup').hidden = false; $('beginStart').hidden = true;
  $('state').textContent = 'راجع مستوى الأداء والموديلات والصوت، ثم اضغط «تم / Confirm»';
};
$('cancelStart').onclick = () => {
  setupOpen = false; $('startSetup').hidden = true; $('beginStart').hidden = false;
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

// تبويبات الواجهة
const TABS = { tabMain: 'mainSettings', tabLan: 'lanSettings' };
for (const tab in TABS) $(tab).onclick = () => {
  for (const [id, view] of Object.entries(TABS)) {
    $(id).setAttribute('aria-selected', String(id === tab));
    $(view).hidden = id !== tab;
  }
};
