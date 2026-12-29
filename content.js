(() => {
  const { CHUNK, AHEAD, DEFAULTS, profile } = ArabicDub;
  const S = { ...DEFAULTS };
  let ttsOff = false; // background وقّف توليد الصوت بعد OOM
  let cap = 20, capAt = 0, askedAt = 0; // الحد بييجي من background؛ لحد ما يرد بنفترض الأخف
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
  let session = uid(), timerId = 0;
  let video = null, key = '', list = [], live = false, tries = 0, nextTry = 0, loading = false;
  let selectedMode = '', captionSource = '', captionIntervals = [];
  let settingsReady = false, pendingStart = null;
  let resumeOnEnable = false; // الترجمة كانت شغالة وقت ما الإضافة اتقفلت (Alt+A أو مفتاح التشغيل)
  const host = () => (location.hostname || (() => { try { return new URL(location.href).hostname; } catch { return ''; } })()).toLowerCase();
  const platform = () => { const h = host(); return h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' ? 'youtube' : (h === 'udemy.com' || h.endsWith('.udemy.com') || h === 'coursera.org' || h.endsWith('.coursera.org')) ? 'courses' : 'unsupported'; };
  const youtubeId = () => { try { const u = new URL(location.href); if (u.hostname === 'youtu.be') return u.pathname.split('/').filter(Boolean)[0] || ''; return u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] || ''; } catch { return ''; } };
  const findVideo = () => { const candidates = [...document.querySelectorAll('video')].filter(v => v.offsetWidth > 200); if (platform() === 'youtube') return document.querySelector('#movie_player video.html5-main-video') || candidates.sort((a,b) => (b.offsetWidth*b.offsetHeight)-(a.offsetWidth*a.offsetHeight))[0] || null; return candidates[0] || null; };
  const currentVideoKey = v => {
    if (platform() === 'youtube') return `youtube|${youtubeId()}`;
    const lecture = location.pathname.match(/\/lecture\/(\d+)/)?.[1] || '';
    const mediaId = v?.dataset?.videoId || v?.dataset?.id || lecture;
    return `${host()}|${location.pathname}|${mediaId}`;
  };
  let busy = false, started = false, error = '', retryAt = 0, infraFailures = 0, lastFailReason = '', currentOperation = '', audio = null, playing = null, held = false, oldVolume = null, lastShown = '';
  let prefetchSource = -1, prefetchTarget = -1, prefetchRemaining = 0;
  const prefetchedChunks = new Set();

  const send = m => new Promise(r => chrome.runtime.sendMessage(m, x => r(x || { error: chrome.runtime.lastError?.message || 'مفيش رد' })));
  // Strip only known caption markup; generic HTML-tag removal destroys code such as List<int>.
  const clean = s => s.replace(/<\/?(?:i|b|u|ruby|rt|c(?:\.[\w-]+)?|v(?:\s+[^>]*)?|lang(?:\s+[^>]*)?)>/gi, ' ')
    .replace(/\{\\an[1-9]\}/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const box = document.createElement('div'), badge = document.createElement('div');
  const progressBox = document.createElement('div'), progressTitle = document.createElement('div');
  const progressBar = document.createElement('progress'), progressDetails = document.createElement('div');
  progressBox.append(progressTitle, progressBar, progressDetails);
  let lastProgress = '';
  const hideCss = document.createElement('style');
  hideCss.textContent = '[data-purpose="captions-cue-text"]{opacity:0!important}';

  const perf = () => profile(Math.min(S.performance, cap));
  const applyCap = r => { if (Number.isFinite(r?.cap) && r.at >= capAt) { cap = r.cap; capAt = r.at; ttsOff = !!r.ttsBlocked; } };
  const syncLevel = async () => { askedAt = Date.now(); applyCap(await send({ type: 'level' })); };
  // جلسة جديدة = أي رد قديم بيترمي، والمهمة المعلقة بتتلغي من الطابور
  function newSession() {
    if (busy) send({ type: 'cancel', session }).catch(() => {});
    session = uid(); busy = false; retryAt = 0; infraFailures = 0;
    prefetchSource = prefetchTarget = -1; prefetchRemaining = 0; prefetchedChunks.clear();
  }
  // نفس الدالة كل مرة، فـ addEventListener ما بيكررهاش على نفس الفيديو
  // بعد الترجيع، كل الجمل من المكان الجديد لقدّام تتسمع تاني مش الجملة الحالية بس
  const onSeek = () => { stopAudio(); retryAt = 0; for (let i = Math.max(0, index(video?.currentTime || 0)); i < list.length; i++) list[i].played = false; };

  function stopAudio() {
    audioLoadToken++; audioLoading = null;
    if (audio) audio.pause();
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = '';
    audio = playing = null;
  }
  function resume() { if (held) { held = false; video?.play(); } }
  function hold() {
    if (video.paused) return;
    held = true; video.pause();
    if (busy) send({ type: 'boost', session }); // الطلب اللي في الطابور بقى الفيديو مستنيه
  }
  // Results are tagged with the model/dialect that produced them. Settings changes
  // invalidate only affected outputs; performance, chunk size, start/stop and toggles
  // never throw away already prepared translations or audio.
  function invalidateForSettings(next, mode = selectedMode) {
    for (const s of list) {
      if (s.sub != null && s.subMode !== mode) { delete s.sub; delete s.subModel; delete s.subDialect; delete s.subMode; }
      if (s.sub == null || s.subModel !== next.textModel || s.subDialect !== next.dialect || s.subMode !== mode) { delete s.failedSub; s.subFails = 0; }
      if (s.dub != null && s.dubMode !== mode) { delete s.dub; delete s.dubModel; delete s.dubDialect; delete s.dubMode; delete s.wav; delete s.wavKey; delete s.wavSpeaker; }
      if (s.dub == null || s.dubModel !== next.voiceModel || s.dubDialect !== next.dialect || s.dubMode !== mode) { delete s.failedDub; s.dubFails = 0; }
      if (s.sub != null && (s.subModel !== next.textModel || s.subDialect !== next.dialect)) {
        delete s.sub; delete s.subModel; delete s.subDialect;
      }
      if (s.dub != null && (s.dubModel !== next.voiceModel || s.dubDialect !== next.dialect)) {
        delete s.dub; delete s.dubModel; delete s.dubDialect; delete s.wav; delete s.wavKey; delete s.wavSpeaker;
      }
      if ((s.wav || s.wavKey) && s.wavSpeaker !== next.speaker) {
        delete s.wav; delete s.wavKey; delete s.wavSpeaker; delete s.failedTts; s.ttsFails = 0;
      }
      s.fieldFails ||= {};
      if (s.sub == null && s.dub == null) { s.subFails = 0; s.dubFails = 0; s.ttsFails = 0; delete s.failedTts; }
    }
  }
  function applySettings(next) {
    Object.assign(S, next);
    invalidateForSettings(S);
  }
  function reset() { newSession(); stopAudio(); error = ''; }
  function restore() { if (video && oldVolume !== null) video.volume = oldVolume; oldVolume = null; }
  function setFieldFailure(s, field, reason) {
    s.failReasons ||= {};
    s.failReasons[field] = String(reason || 'حدث خطأ غير معروف');
    s.failReason = s.failReasons[field];
    lastFailReason = s.failReason;
  }
  function clearFieldFailure(s, field) {
    if (s.failReasons) {
      delete s.failReasons[field];
      const remaining = Object.values(s.failReasons);
      s.failReason = remaining.at(-1) || '';
      if (!remaining.length) delete s.failReason;
    } else delete s.failReason;
    lastFailReason = [...list].reverse().map(row => row.failReason).find(Boolean) || '';
    if (!lastFailReason && !infraFailures) error = '';
  }

  // بيجمع سطور الترجمة المقطعة في جمل بتوقيتها
  const cueWords = text => String(text || '').match(/\S+/g) || [];
  const cueWordKey = word => word.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}'’_<>]/gu, '');
  function removeCaptionOverlap(previous, incoming) {
    const oldWords = cueWords(previous), newWords = cueWords(incoming);
    if (!oldWords.length || !newWords.length) return incoming;
    const oldKeys = oldWords.map(cueWordKey), newKeys = newWords.map(cueWordKey);
    let overlap = 0;
    const max = Math.min(oldKeys.length, newKeys.length, 30);
    for (let n = 1; n <= max; n++) {
      let equal = true;
      for (let j = 0; j < n; j++) {
        if (oldKeys[oldKeys.length - n + j] !== newKeys[j]) { equal = false; break; }
      }
      if (equal) overlap = n;
    }
    // Avoid deleting short, naturally repeated phrases ("I think", "the").
    if (overlap < 3 && overlap !== newWords.length) return incoming;
    if (overlap / newWords.length < 0.45 && overlap !== newWords.length) return incoming;
    if (overlap === newWords.length) return '';
    const token = new RegExp('\\S+', 'g');
    let match;
    for (let i = 0; i < overlap; i++) match = token.exec(incoming);
    return incoming.slice(token.lastIndex).trim();
  }
  function group(cues) {
    const out = [];
    let c = null;
    for (const q of cues) {
      const text = clean(q.text || '');
      if (!text || !/[A-Za-z\u00C0-\u024F\u0600-\u06FF0-9]/.test(text)) continue;
      let part = text;
      if (c) {
        part = removeCaptionOverlap(c.en, part);
        if (!part) { c.end = Math.max(c.end, q.end); continue; }
      }
      // Sentence boundaries and real silence separate chunks. Do not split a
      // sentence merely because it crossed 170 chars or 12 seconds.
      if (c && (q.start - c.end > 2.5 || /[.?!]["')\]]?$/.test(c.en))) { out.push(c); c = null; part = text; }
      if (!c) c = { start: q.start, end: q.end, en: part };
      else { c.en += ' ' + part; c.end = Math.max(c.end, q.end); }
      if (/[.?!]["')\]]?$/.test(c.en) || c.en.length >= 1400) { out.push(c); c = null; }
    }
    if (c) out.push(c);
    return out;
  }
  function reusePrepared(previous, incoming) {
    const byCue = new Map(previous.map(s => [`${s.start}|${s.en}`, s]));
    return incoming.map(s => {
      const old = byCue.get(`${s.start}|${s.en}`);
      if (!old) return s;
      for (const field of ['sub', 'dub', 'wav', 'wavKey', 'wavSpeaker', 'subModel', 'subDialect', 'subMode',
        'dubModel', 'dubDialect', 'dubMode', 'fieldFails', 'subFails', 'dubFails', 'ttsFails', 'failedSub', 'failedDub', 'failedTts', 'failReason', 'failReasons']) {
        if (old[field] !== undefined) s[field] = old[field];
      }
      return s;
    });
  }

  const secs = t => t.replace(',', '.').split(':').reduce((a, v) => a * 60 + Number(v), 0);
  const parseVtt = text => text.replace(/\r/g, '').split('\n\n').flatMap(b => {
    const l = b.split('\n'), i = l.findIndex(x => x.includes('-->'));
    if (i < 0) return [];
    const [a, z] = l[i].split('-->').map(x => secs(x.trim().split(' ')[0]));
    return [{ start: a, end: z, text: clean(l.slice(i + 1).join(' ')) }];
  });

  async function fetchCues() {
    // YouTube: لا نقرأ مسارات Captions آليًا. المصدر الوحيد المدعوم هنا ملف SRT/VTT يختاره المستخدم.
    if (platform() === 'youtube') return null;
    const tracks = [...video.textTracks].filter(t => t.kind === 'subtitles' || t.kind === 'captions');
    const track = tracks.find(t => /^en(?:[-_]|$)/i.test(t.language || ''));
    if (track) {
      if (track.mode !== 'hidden') track.mode = 'hidden';
      if (track.cues?.length) return [...track.cues].map(c => ({ start: c.startTime, end: c.endTime, text: clean(c.text) }));

      // Some Coursera/Udemy players expose a <track src="..."> before cues are populated.
      const element = [...video.querySelectorAll('track[kind="subtitles"],track[kind="captions"]')]
        .find(el => el.track === track && /^en(?:[-_]|$)/i.test(el.srclang || ''));
      if (element?.src) {
        const captionUrl = new URL(element.src, location.href).href;
        const caption = await send({ type: 'vtt', url: captionUrl });
        if (caption.text) {
          const parsed = parseVtt(caption.text);
          if (parsed.length) return parsed;
        }
      }
    }
    // يوديمي: ملف الترجمة كامل من API الموقع نفسه
    const lecture = location.pathname.match(/\/lecture\/(\d+)/)?.[1];
    let course = document.querySelector('[data-clp-course-id]')?.dataset.clpCourseId;
    try { course = JSON.parse(document.querySelector('[data-module-id="course-taking"]').dataset.moduleArgs).courseId; } catch { }
    if (!lecture || !course) return null;
    const r = await fetch(`/api-2.0/users/me/subscribed-courses/${course}/lectures/${lecture}/?fields[lecture]=asset&fields[asset]=captions`, { credentials: 'include' });
    if (!r.ok) return null;
    const en = (await r.json()).asset?.captions?.find(c => c.locale_id?.startsWith('en'));
    if (!en) return null;
    const v = await send({ type: 'vtt', url: en.url });
    return v.text ? parseVtt(v.text) : null;
  }
  // فحص قبل البدء: هل فيه Captions إنجليزية؟ قراءة بس، من غير ما نغيّر المشغّل
  let probe = 'checking', probeKey = '', probeTries = 0, probeAt = 0, probing = false;
  async function hasEnglishCaptions() {
    const english = /^en(?:[-_]|$)/i;
    if ([...(video.textTracks || [])].some(t => (t.kind === 'subtitles' || t.kind === 'captions') && english.test(t.language || ''))) return true;
    const lecture = location.pathname.match(/\/lecture\/(\d+)/)?.[1];
    let course = document.querySelector('[data-clp-course-id]')?.dataset.clpCourseId;
    try { course = JSON.parse(document.querySelector('[data-module-id="course-taking"]').dataset.moduleArgs).courseId; } catch { }
    if (!lecture || !course) return false;
    const r = await fetch(`/api-2.0/users/me/subscribed-courses/${course}/lectures/${lecture}/?fields[lecture]=asset&fields[asset]=captions`, { credentials: 'include' });
    return r.ok && !!(await r.json()).asset?.captions?.some(c => c.locale_id?.startsWith('en'));
  }
  async function probeCaptions() {
    if (probeKey !== key) { probeKey = key; probe = 'checking'; probeTries = 0; probeAt = 0; }
    if (probing || probe === 'ready' || Date.now() < probeAt) return;
    probing = true;
    const mine = key, found = await hasEnglishCaptions().catch(() => false);
    probing = false;
    if (mine !== key) return;
    if (found) probe = 'ready';
    else if (++probeTries >= 4) { probe = 'missing'; probeAt = Date.now() + 10000; } // ممكن المستخدم يفعّل CC بعدين
    else probeAt = Date.now() + 2000;
  }
  async function load() {
    const mine = key;
    loading = true;
    const cues = await fetchCues().catch(() => null);
    loading = false;
    if (mine !== key) return;
    if (cues?.length) list = group(cues);
    else if (++tries >= 5) live = platform() !== 'youtube';
    else nextTry = Date.now() + 2000;
  }

  const same = () => S.voiceModel === S.textModel;
  const needsText = s => (S.subs && s.sub == null && !s.failedSub) || (S.voice && s.dub == null && !s.failedDub);
  const allRequiredFailed = s => (!S.subs || s.sub != null || s.failedSub) && (!S.voice || (s.dub != null ? hasWav(s) || s.failedTts : !!s.failedDub));
  const AUDIO_RAM_LIMIT = 20 * 1024 * 1024;
  let audioLoadToken = 0, audioLoading = null, audioObjectUrl = '';
  const audioKey = async s => {
    // Stable across refreshes and collision-resistant; never include wall-clock time.
    const raw = `${key}|${s.start}|${s.end}|${S.voiceModel}|${S.speaker}|${s.dub || ''}`;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    return `wav-${hex.slice(0, 24)}`;
  };
  async function storeAudio(s, bytes) {
    // Persistent encrypted audio lives in the extension origin, not the page origin.
    // If extension storage is unavailable, keep only a bounded in-tab RAM cache.
    s.wav = bytes; s.wavTouched = Date.now(); delete s.wavKey;
    let entries = list.filter(x => x.wav instanceof Uint8Array);
    let total = entries.reduce((n, x) => n + x.wav.byteLength, 0);
    entries.sort((a, b) => (a.wavTouched || 0) - (b.wavTouched || 0));
    for (const row of entries) {
      if (total <= AUDIO_RAM_LIMIT) break;
      if (row === s) continue;
      total -= row.wav.byteLength; delete row.wav;
    }
  }
  async function readAudioBlob(s) {
    if (s.wav instanceof Uint8Array) { s.wavTouched = Date.now(); return new Blob([s.wav], { type: 'audio/wav' }); }
    if (!s.wavKey) return null;
    try {
      const id = s.wavKey;
      const result = await send({ type: 'audioCacheGet', id });
      if (!result?.error && typeof result?.audio === 'string' && result.audio) {
        const binary = atob(result.audio);
        const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
        if (bytes.length > 44 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WAVE')
          return new Blob([bytes], { type: 'audio/wav' });
      }
      s.wavKey = ''; s.played = false;
      send({ type: 'audioCacheDelete', id }).catch(() => {});
      return null;
    } catch { s.wavKey = ''; s.played = false; return null; }
  }
  async function restoreCachedAudio(s) {
    if (hasWav(s)) return true;
    if (!s.dub) return false;
    const id = await audioKey(s);
    try {
      const result = await send({ type: 'audioCacheHas', id });
      if (!result?.exists) return false;
      s.wavKey = id; s.wavSpeaker = S.speaker;
      return true;
    } catch { return false; }
  }
  const hasWav = s => (s.wav instanceof Uint8Array && s.wav.byteLength > 44) || !!s.wavKey;
  const ready = s => (!S.subs || s.sub != null) && (!S.voice || (s.dub != null && hasWav(s)));
  const playbackReady = s => !S.voice || ttsOff || s.failedDub || s.failedTts || (s.dub != null && hasWav(s));
  const canWork = s => needsText(s) || (S.voice && !ttsOff && !s.failedTts && s.dub != null && !hasWav(s));
  const translated = s => (!S.subs || s.sub != null) && (!S.voice || s.dub != null);
  const schedulerReady = s => ready(s) || allRequiredFailed(s) || (ttsOff && translated(s));
  const index = t => { let i = -1; while (i + 1 < list.length && list[i + 1].start <= t) i++; return i; };
  // نطاق التجهيز [من، لحد]: "الفيديو كله" اختيارك وبيتحترم في كل المستويات
  function span() {
    if (!video) return [0, 0];
    if (S.chunk === 'all') return [0, Infinity];
    const p = perf(), t = video.currentTime;
    if (p.lookahead) return [t, t + p.lookahead];
    const start = Math.floor(t / CHUNK) * CHUNK;
    return [start, start + p.chunks * CHUNK];
  }

  // أول جملة ناقصة من مكانك الحالي، جوه نطاق المستوى
  function nextIndex() {
    const from = Math.max(0, index(video.currentTime)), [, end] = span();
    if (S.chunk !== 'all' && prefetchRemaining <= 0) {
      // بعد إكمال أول 8 دقائق من الجزء الحالي نجهّز عددًا محدودًا من جمل الجزء التالي،
      // ثم نرجع فورًا لاستكمال آخر دقيقتين من الجزء الحالي حتى لا نتأخر عن الفيديو.
      const firstMissing = list.findIndex((s, k) => k >= from && !schedulerReady(s));
      if (firstMissing >= 0) {
        const source = Math.max(0, Math.floor(list[firstMissing].start / CHUNK) * CHUNK);
        const threshold = source + CHUNK * 0.8;
        const lead = list.filter(s => s.start >= source && s.start < threshold);
        const target = source + CHUNK;
        const hasTarget = list.some(s => s.start >= target && s.start < target + CHUNK && !schedulerReady(s));
        if (lead.length && lead.every(schedulerReady) && hasTarget && !prefetchedChunks.has(source)) {
          prefetchSource = source; prefetchTarget = target;
          prefetchRemaining = Math.max(1, perf().batch);
        }
      }
    }
    if (prefetchRemaining > 0 && prefetchTarget >= 0) {
      const targetIndex = list.findIndex(s => s.start >= prefetchTarget && s.start < prefetchTarget + CHUNK && canWork(s));
      if (targetIndex >= 0) return targetIndex;
      // لو VoiceTut موقوف مؤقتًا، لا نعتبر الدفعة المبكرة قد انتهت نهائيًا؛
      // نسمح بإعادة اكتشافها بعد استعادة الصوت.
      const waitingForVoice = ttsOff && S.voice && list.some(s => s.start >= prefetchTarget && s.start < prefetchTarget + CHUNK && translated(s) && !hasWav(s));
      prefetchRemaining = 0;
      if (!waitingForVoice) prefetchedChunks.add(prefetchSource);
      prefetchSource = prefetchTarget = -1;
    }
    const i = list.findIndex((s, k) => k >= from && s.start < end && canWork(s));
    if (i < 0 && S.chunk === 'all') return list.findIndex(canWork);
    return i;
  }
  const item = x => {
    const nextStart = list[list.indexOf(x) + 1]?.start ?? x.end;
    return { en: x.en, sec: Math.max(1, Math.round(nextStart - x.start)) };
  };
  const CANCELLED = Symbol('cancelled');

  // خطوة تجهيز واحدة في المرة، دايمًا من مكانك الحالي لقدّام
  async function work() {
    if (!started || busy || Date.now() < retryAt || !list.length) return;
    if ((S.subs && !S.textModel) || (S.voice && !S.voiceModel)) { error = 'افتح الإضافة واختار الموديل'; return; }
    if (nextIndex() < 0) return;
    busy = true;
    const mine = session, stale = () => mine !== session;
    let s, ahead = false;
    // مستعجل: 2 الفيديو واقف مستني · 1 المتجهز قدّامك أقل من 30 ثانية
    const urgency = () => !ahead ? 0 : held ? 2 : s.start - video.currentTime < 30 ? 1 : 0;
    try {
      await syncLevel(); // لازم الحد الحالي قبل ما نكوّن الدفعة
      if (stale() || !video) return;
      const i = nextIndex();
      if (i < 0) return;
      s = list[i];
      ahead = i >= index(video.currentTime);
      const call = async msg => {
        const r = await send({ ...msg, urgent: urgency(), session: mine });
        applyCap(r);
        if (stale() || r.cancelled) throw CANCELLED;
        // الصوت موقوف: مش خطأ سطر، والترجمة تكمل
        if (msg.type === 'tts' && (r.skipped || (r.error && r.ttsBlocked))) throw CANCELLED;
        if (r.error) { const e = new Error(r.error); e.errorType = r.errorType || 'content'; e.retryAfterMs = r.retryAfterMs || 0; throw e; }
        return r;
      };
      const wasPrefetch = prefetchRemaining > 0 && s.start >= prefetchTarget && s.start < prefetchTarget + CHUNK;
      const readyBefore = wasPrefetch ? list.filter(x => x.start >= prefetchTarget && x.start < prefetchTarget + CHUNK && schedulerReady(x)).length : 0;
      if (needsText(s)) {
        const [, normalEnd] = span();
        const end = wasPrefetch ? prefetchTarget + CHUNK : normalEnd;
        const batch = list.slice(i, i + perf().batch).filter(x => needsText(x) && (x === s || x.start < end) &&
          (!wasPrefetch || (x.start >= prefetchTarget && x.start < prefetchTarget + CHUNK)));
        // Reuse one model call for full subtitles plus duration-aware spoken dubbing.
        const context = list.slice(Math.max(0, i - 3), i).map(x => x.en).filter(Boolean);
        const applyField = (rows, values, errors, model, field, processed = rows.length) => {
          let failed = 0;
          rows.slice(0, Math.max(0, Math.min(rows.length, processed))).forEach((x, k) => {
            if (x[field] != null || (field === 'sub' ? x.failedSub : x.failedDub)) return;
            const value = values?.[k];
            if (typeof value === 'string' && value.trim()) {
              x[field] = value.trim();
              x[field + 'Model'] = model;
              x[field + 'Dialect'] = S.dialect;
              x[field + 'Mode'] = selectedMode;
              if (field === 'dub') { delete x.wav; delete x.wavKey; x.wavSpeaker = S.speaker; delete x.failedTts; x.ttsFails = 0; }
              x.fieldFails ||= {}; x.fieldFails[field] = 0;
              delete x[field === 'sub' ? 'failedSub' : 'failedDub'];
              clearFieldFailure(x, field);
            } else {
              failed++;
              x.fieldFails ||= {};
              x.fieldFails[field] = (x.fieldFails[field] || 0) + 1;
              const why = errors?.[k] || 'الموديل لم يرجع ترجمة صالحة لهذه الجملة';
              setFieldFailure(x, field, why);
              error = why;
              retryAt = Date.now() + 1000;
              if (x.fieldFails[field] >= 3) x[field === 'sub' ? 'failedSub' : 'failedDub'] = true;
            }
          });
          return failed;
        };
        const ask = async (rows, model, dub, field) => {
          if (!rows.length) return 0;
          const r = await call({ type: 'translate', items: rows.map(item), context, mode: selectedMode,
            model, dub, dialect: S.dialect });
          return applyField(rows, r.texts, r.errors, model, field, Number.isInteger(r.processed) ? r.processed : rows.length);
        };
        let partialFailures = 0;
        if (S.subs && S.voice && same()) {
          const rows = batch.filter(x => x.sub == null || x.dub == null);
          if (rows.length) {
            const r = await call({ type: 'translate', items: rows.map(item), context, mode: selectedMode,
              model: S.textModel, dub: false, dual: true, dialect: S.dialect });
            const processed = Number.isInteger(r.processed) ? r.processed : rows.length;
            partialFailures += applyField(rows, r.texts, r.errors, S.textModel, 'sub', processed);
            partialFailures += applyField(rows, r.dubTexts, r.dubErrors, S.textModel, 'dub', processed);
          }
        } else {
          if (S.subs) partialFailures += await ask(batch.filter(x => x.sub == null && !x.failedSub), S.textModel, false, 'sub');
          if (S.voice) partialFailures += await ask(batch.filter(x => x.dub == null && !x.failedDub), S.voiceModel, true, 'dub');
        }
        if (!partialFailures && !list.some(x => x.failedSub || x.failedDub || x.failedTts || x.failReason) && !lastFailReason) error = '';
      } else if (S.voice && !ttsOff && !s.failedTts && s.dub != null && !hasWav(s)) {
        currentOperation = 'tts';
        if (!(await restoreCachedAudio(s))) {
          const cacheId = await audioKey(s);
          const r = await call({ type: 'tts', text: s.dub, speaker: S.speaker, cacheId });
          if (r.audioCached && r.cacheId === cacheId) { s.wavKey = cacheId; delete s.wav; }
          else {
            const bytes = Uint8Array.from(atob(r.audio || ''), c => c.charCodeAt(0));
            if (bytes.length <= 44 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF' || String.fromCharCode(...bytes.subarray(8, 12)) !== 'WAVE') throw new Error('VoiceTut رجّع ملف WAV غير صالح؛ هنحاول الصوت مرة أخرى.');
            await storeAudio(s, bytes);
          }
          s.wavSpeaker = S.speaker;
        }
        s.ttsFails = 0; delete s.failedTts; clearFieldFailure(s, 'tts');
        currentOperation = '';
      }
      if (!stale()) {
        infraFailures = 0;
        if (!list.some(x => x.failedSub || x.failedDub || x.failedTts || x.failReason) && !lastFailReason) error = '';
        if (wasPrefetch) {
          const readyAfter = list.filter(x => x.start >= prefetchTarget && x.start < prefetchTarget + CHUNK && schedulerReady(x)).length;
          prefetchRemaining -= Math.max(0, readyAfter - readyBefore);
          if (prefetchRemaining <= 0) {
            prefetchedChunks.add(prefetchSource); prefetchSource = prefetchTarget = -1; prefetchRemaining = 0;
          }
        }
      }
    } catch (e) {
      if (!stale() && e !== CANCELLED) {
        error = e.message || 'حدث خطأ غير معروف';
        if (e.errorType === 'infrastructure') {
          // Network/HTTP/timeout/429 errors are not segment failures. Back off globally
          // and preserve all per-field failure counters.
          infraFailures++;
          const backoff = Math.min(60000, 1000 * (2 ** Math.min(infraFailures, 6)));
          retryAt = Date.now() + Math.max(backoff, Number(e.retryAfterMs) || 0);
        } else if (e.errorType === 'configuration') {
          retryAt = Date.now() + 15000;
        } else if (s) {
          const field = currentOperation === 'tts' ? 'tts' : (S.subs && s.sub == null && !s.failedSub ? 'sub' : 'dub');
          const countKey = field + 'Fails';
          s[countKey] = (s[countKey] || 0) + 1;
          setFieldFailure(s, field, error);
          retryAt = Date.now() + 1500;
          if (s[countKey] >= 3) s[field === 'sub' ? 'failedSub' : field === 'dub' ? 'failedDub' : 'failedTts'] = true;
        } else retryAt = Date.now() + 5000;
      }
    } finally { currentOperation = ''; if (!stale()) busy = false; }
  }

  // الصوت مربوط بتوقيت الفيديو: سرعته على قد مدة الجملة، ولو أطول الفيديو بيستناه
  function sync(i) {
    const s = list[i];
    if (playing && playing !== s) {
      if (list[i - 1] === playing && !audio.ended && video.currentTime - s.start < 0.8) return hold();
      stopAudio(); resume();
    }
    if (!s || !hasWav(s) || s.played) return;
    if (!playing && !audio) {
      if (audioLoading === s) return;
      const token = ++audioLoadToken;
      audioLoading = s;
      readAudioBlob(s).then(blob => {
        if (token !== audioLoadToken || !started) return;
        if (!blob) { delete s.wavKey; delete s.wav; audioLoading = null; return; }
        audioObjectUrl = URL.createObjectURL(blob);
        audio = new Audio(audioObjectUrl);
        audio.preservesPitch = true;
        audio.onloadedmetadata = () => { if (token === audioLoadToken && playing === s) sync(index(video.currentTime)); };
        audio.onended = () => { s.played = true; stopAudio(); resume(); };
        playing = s; audioLoading = null;
        sync(index(video.currentTime));
      }).catch(() => {
        if (token === audioLoadToken) {
          delete s.wavKey; delete s.wav;
          audioLoading = null;
        }
      });
      return;
    }
    const wav = s.wav;
    let rate0;
    if (wav?.length) rate0 = new DataView(wav.buffer, wav.byteOffset, wav.byteLength).getUint32(24, true);
    // For disk-backed audio the Audio element exposes the decoded duration.
    const length = wav?.length && rate0 ? (wav.length - 44) / 2 / rate0 : (audio?.duration || 0);
    if (!length || !Number.isFinite(length)) return;
    const slot = Math.max(0.5, (list[i + 1]?.start ?? s.end + 3) - s.start);
    const rate = Math.min(S.maxRate, Math.max(1, length / slot));
    const want = (video.currentTime - s.start) * rate;
    if (!playing) {
      if (want >= length - 0.1) return;
      // Audio has already been loaded from IndexedDB above.
      if (!audio) return;
      audio.currentTime = Math.max(0, want);
      audio.onended = () => { s.played = true; stopAudio(); resume(); };
      playing = s;
    }
    if (audio.ended) return resume();
    audio.volume = S.voiceVolume;
    audio.playbackRate = rate * video.playbackRate;
    if (video.paused && !held) return audio.pause();
    if (!held && Math.abs(audio.currentTime - want) > 0.35 && want < length) audio.currentTime = want;
    if (audio.paused) audio.play().then(() => { if (error === 'اضغط على الفيديو عشان تسمح بتشغيل الصوت العربي') error = ''; })
      .catch(e => { if (e?.name === 'NotAllowedError') error = 'اضغط على الفيديو عشان تسمح بتشغيل الصوت العربي'; });
    // آخر الوقت المتاح والكلام لسه مخلصش
    if (video.currentTime >= s.start + slot - 0.15 && audio.duration - audio.currentTime > 0.3) hold();
  }

  // سحب صندوق الترجمة: المكان بيتحفظ كنسبة من نافذة المتصفح
  let dragging = false, grab = { x: 0, y: 0, h: 0 };
  box.addEventListener?.('pointerdown', e => { if (!S.boxCustom || S.boxLock) return; const r = box.getBoundingClientRect(); grab = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2, h: r.height / 2 }; dragging = true; box.setPointerCapture(e.pointerId); e.preventDefault(); });
  box.addEventListener?.('pointermove', e => {
    if (!dragging) return;
    const half = Math.min(95, Math.max(20, Number(S.boxWidth) || 60)) / 2, edge = Math.max(2, grab.h / innerHeight * 100);
    S.boxX = Math.round(Math.min(100 - half, Math.max(half, (e.clientX - grab.x) / innerWidth * 100)));
    S.boxY = Math.round(Math.min(Math.min(98, 100 - edge), Math.max(edge, (e.clientY - grab.y) / innerHeight * 100)));
    box.style.left = S.boxX + 'vw'; box.style.top = S.boxY + 'vh';
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (!chrome.runtime?.id) return;
    // التخزين مقفول على صفحات المواقع: background هو اللي بيحفظ
    send({ type: 'boxSpot', boxX: S.boxX, boxY: S.boxY }).then(r => { if (r.error) error = 'تعذر حفظ مكان صندوق الترجمة: ' + r.error; });
  };
  box.addEventListener?.('pointerup', endDrag);
  box.addEventListener?.('pointercancel', endDrag);

  function draw(s) {
    const parent = document.fullscreenElement || document.body;
    if (box.parentNode !== parent) parent.append(box, badge, progressBox);
    const r = video.getBoundingClientRect(), top = S.pos === 'top';
    const show = S.subs && s?.sub && video.currentTime < s.end + 1;
    const html = show ? s.sub + '|' + (S.english ? s.en : '') : '';
    if (html !== lastShown) {
      lastShown = html;
      const en = Object.assign(document.createElement('div'), { dir: 'ltr', textContent: S.english && show ? s.en : '' });
      en.style.cssText = 'font-size:.7em;opacity:.75';
      box.replaceChildren(en, show ? s.sub : '');
    }
    box.dir = 'rtl';
    const size = Math.min(40, Math.max(14, Number(S.size) || 22)), shade = Number.isFinite(Number(S.bg)) ? Math.min(1, Math.max(0, Number(S.bg))) : 0.8,
      color = /^#[0-9a-f]{6}$/i.test(S.color) ? S.color : '#ffffff';
    box.style.cssText = `display:${show ? 'block' : 'none'};position:fixed;z-index:2147483647;pointer-events:none;text-align:center;width:max-content;max-width:${r.width * .85}px;left:${r.left + r.width / 2}px;top:${top ? r.top + 20 : r.bottom - Math.max(60, r.height * .1)}px;transform:translate(-50%,${top ? 0 : '-100%'});padding:6px 16px;border-radius:10px;font:600 ${size}px/1.6 "Segoe UI",Tahoma,sans-serif;color:${color};background:rgba(0,0,0,${shade})`;
    if (S.boxCustom) {
      const num = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : d));
      const half = num(S.boxWidth, 20, 95, 60) / 2;
      Object.assign(box.style, { left: num(S.boxX, half, 100 - half, 50) + 'vw', top: num(S.boxY, 2, 98, 85) + 'vh', transform: 'translate(-50%,-50%)',
        width: num(S.boxWidth, 20, 95, 60) + 'vw', maxWidth: 'none', borderRadius: num(S.boxRadius, 0, 30, 10) + 'px',
        pointerEvents: S.boxLock ? 'none' : 'auto', cursor: 'move', userSelect: 'none', touchAction: 'none' });
    }
    const st = status();
    badge.textContent = st.message;
    badge.dir = 'rtl';
    badge.style.cssText = `display:${started && st.message ? 'block' : 'none'};position:fixed;z-index:2147483647;pointer-events:none;top:${r.top + 10}px;left:${r.left + 10}px;padding:4px 12px;border-radius:99px;font:13px Tahoma,sans-serif;color:#fff;background:${error ? '#b91c1c' : '#0f766e'}`;
    progressBox.style.cssText = `display:${started ? 'block' : 'none'};position:fixed;z-index:2147483646;pointer-events:none;top:${r.top + 10}px;right:${Math.max(8, (globalThis.innerWidth || 1000) - r.right + 10)}px;width:min(330px,${Math.max(180, r.width * .62)}px);padding:8px 10px;border:1px solid rgba(255,255,255,.22);border-radius:10px;background:rgba(12,28,27,.91);color:#fff;font:12px/1.5 Tahoma,sans-serif;box-shadow:0 2px 12px #0005;`;
    const signature = [st.started, st.percent, st.textPercent, st.audioPercent, st.segments, st.textDone, st.audioDone, st.message, st.prefetching, st.fullVideo].join('|');
    if (signature !== lastProgress) {
      lastProgress = signature;
      progressTitle.textContent = st.percent == null ? (st.message || 'جاري تجهيز الترجمة') : st.platform === 'youtube' ? `تقدم تجهيز Captions المستوردة ${st.percent.toFixed(2)}%` : `${st.allComplete ? 'اكتمل تجهيز الفيديو' : 'جاري تجهيز الفيديو'} ${st.percent.toFixed(2)}%`;
      progressBar.max = 100; progressBar.value = st.percent ?? 0;
      progressDetails.textContent = st.segments
        ? `${S.subs ? `كتابة ${st.textPercent == null ? '—' : st.textPercent.toFixed(2) + '%'} (${st.textDone}/${st.segments})` : ''}${S.subs && S.voice ? ' · ' : ''}${S.voice ? `صوت ${st.audioPercent == null ? '—' : st.audioPercent.toFixed(2) + '%'} (${st.audioDone}/${st.segments})` : ''}${st.prefetching ? ' · تجهيز الجزء التالي' : ''}${st.failedCount ? ` · فشل ${st.failedCount}: ${st.failReason || 'يمكن إعادة المحاولة'}` : ''}${st.fullVideo && st.platform !== 'youtube' ? ' · الفيديو بالكامل' : ''}${st.platform === 'youtube' && Number.isFinite(st.captionCoveragePercent) ? ` · تغطية الملف ${st.captionCoveragePercent.toFixed(2)}% من مدة الفيديو` : ''}`
        : 'لا تُحسب نسبة دقيقة قبل تحميل ملف Captions كامل';
    }
    progressTitle.style.cssText = 'font-weight:700;margin-bottom:3px';
    progressBar.style.cssText = 'width:100%;height:9px;display:block;accent-color:#2dd4bf';
    progressDetails.style.cssText = 'opacity:.86;margin-top:4px;font-size:11px';
  }

  function timelinePercent(predicate) {
    if (!list.length || live || !video) return null;
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
    const unionDuration = ranges => {
      let total = 0, start = -1, end = -1;
      for (const [a, b] of ranges) {
        if (start < 0) { start = a; end = b; }
        else if (a <= end) end = Math.max(end, b);
        else { total += end - start; start = a; end = b; }
      }
      if (start >= 0) total += end - start;
      return total;
    };
    const allRanges = list.map(s => [Math.max(0, s.start), Math.min(duration, s.end)])
      .filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    const readyRanges = list.filter(predicate).map(s => [Math.max(0, s.start), Math.min(duration, s.end)])
      .filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    const total = unionDuration(allRanges);
    return total > 0 ? Math.max(0, Math.min(100, unionDuration(readyRanges) / total * 100)) : null;
  }

  function captionCoveragePercent() {
    if (!list.length || !video || !Number.isFinite(video.duration) || video.duration <= 0) return null;
    const ranges = captionIntervals.map(([a0, b0]) => [Math.max(0, a0), Math.min(video.duration, b0)])
      .filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    let total = 0, start = -1, end = -1;
    for (const [a, b] of ranges) {
      if (start < 0) { start = a; end = b; }
      else if (a <= end) end = Math.max(end, b);
      else { total += end - start; start = a; end = b; }
    }
    if (start >= 0) total += end - start;
    return Math.max(0, Math.min(100, total / video.duration * 100));
  }

  function status() {
    const textDone = list.filter(s => !S.subs || s.sub != null).length;
    const audioDone = list.filter(s => !S.voice || (s.dub != null && hasWav(s))).length;
    const textPercent = S.subs ? timelinePercent(s => s.sub != null) : (list.length ? 100 : null);
    const audioPercent = S.voice ? timelinePercent(s => s.dub != null && hasWav(s)) : (list.length ? 100 : null);
    const channels = [S.subs ? textPercent : null, S.voice ? audioPercent : null].filter(Number.isFinite);
    const percent = channels.length && channels.every(Number.isFinite)
      ? channels.reduce((a, b) => a + b, 0) / channels.length : null;
    const [start, end] = video ? span() : [0, 0];
    const part = list.filter(s => s.end > start && s.start < end);
    const done = part.filter(ready).length;
    const failedRows = list.filter(s => (S.subs && (s.failedSub || s.failReasons?.sub)) || (S.voice && (s.failedDub || s.failedTts || s.failReasons?.dub || s.failReasons?.tts)));
    const failedCount = failedRows.length;
    const terminalFailures = failedRows.filter(s => (S.subs && s.failedSub) || (S.voice && (s.failedDub || s.failedTts))).length;
    const failReason = failedRows.map(s => s.failReason).filter(Boolean).at(-1) || lastFailReason;
    let message = error;
    if (!selectedMode) message = 'اختار Courses Mode أو Social Media Mode من نافذة الإضافة أولًا';
    else if (!started) message = platform() === 'youtube' ? 'الترجمة متوقفة — استورد ملف SRT/VTT واضغط «ابدأ الترجمة»' : 'الترجمة متوقفة — اضغط «ابدأ الترجمة» بعد مراجعة الإعدادات';
    else if (failedCount) message = `فيه ${failedCount} جملة محتاجة مراجعة${terminalFailures ? ` (${terminalFailures} وصلت 3 محاولات)` : ' — جاري إعادة المحاولة'}${failReason ? ': ' + failReason : ''}${terminalFailures ? ' — اضغط «أعد محاولة الفاشل»' : ''}`;
    else if (message && infraFailures) message = `${message} — إعادة المحاولة تلقائيًا بعد ${Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))} ث`;
    else if (!message && !list.length) message = loading ? (platform() === 'youtube' ? 'بانتظار ملف SRT/VTT من اختيارك...' : 'بفحص وتحميل ملف Captions الكامل...') : live ? 'ملف Captions الكامل غير متاح؛ التقدم الدقيق غير ممكن في الوضع المباشر' : video ? (platform() === 'youtube' ? 'استورد ملف SRT/VTT لهذا الفيديو من نافذة الإضافة' : 'بدوّر على ترجمة الدرس...') : 'افتح فيديو مناسبًا';
    else if (!message && ttsOff && S.voice) message = 'VoiceTut متوقف مؤقتًا بسبب ذاكرة GPU؛ تقدم الصوت متوقف لحين استعادته';
    else if (!message && held && !playing) message = 'بجهّز الترجمة والصوت المتزامن...';
    const allComplete = list.length > 0 && !live && failedCount === 0 && list.every(ready);
    const captionsReady = list.length > 0 && !live || (!started && probeKey === key && probe === 'ready');
    const captionsLoading = !captionsReady && (started ? !live : probeKey !== key || probe === 'checking');
    return { videoDetected: !!video, captionsReady, captionsLoading, started, done, total: part.length, message, live, limited: S.performance > cap,
      percent: Number.isFinite(percent) ? percent : null,
      textPercent: Number.isFinite(textPercent) ? textPercent : null,
      audioPercent: Number.isFinite(audioPercent) ? audioPercent : null,
      textDone, audioDone, failedCount, failReason, infraFailures, retryAt, segments: list.length, allComplete, subs: S.subs, voice: S.voice,
      fullVideo: S.chunk === 'all', duration: video?.duration || null,
      prefetching: prefetchRemaining > 0, prefetchTarget, platform: platform(), mode: selectedMode, videoId: platform() === 'youtube' ? youtubeId() : '', captionSource, captionCoveragePercent: platform() === 'youtube' ? captionCoveragePercent() : null };
  }

  function tick() {
    if (!chrome.runtime?.id) { clearInterval(timerId); stopAudio(); resume(); restore(); hideCss.remove(); box.remove(); badge.remove(); return; } // الإضافة اتعمل لها reload
    const pagePlatform = platform();
    const requiredMode = pagePlatform === 'courses' ? 'courses' : pagePlatform === 'youtube' ? 'social' : '';
    if (!requiredMode || selectedMode !== requiredMode) {
      resumeOnEnable = false;
      if (started) { started = false; newSession(); stopAudio(); resume(); restore(); }
      hideCss.remove(); box.style.display = badge.style.display = progressBox.style.display = 'none';
      return;
    }
    const found = findVideo();
    const now = found ? currentVideoKey(found) : '';
    if (found !== video || now !== key) {
      const sameMedia = !!key && now === key;
      stopAudio(); restore();
      if (sameMedia) {
        // YouTube swaps the media source/video element for ads without changing
        // the actual watch ID. Keep imported captions and all prepared outputs.
        video = found;
        video?.addEventListener('seeking', onSeek);
      } else {
        newSession(); resumeOnEnable = false;
        video = found; key = now; list = []; captionSource = ''; captionIntervals = []; live = false; tries = 0; nextTry = 0; held = false; started = false; error = ''; lastShown = ''; lastProgress = '';
        box.style.display = badge.style.display = progressBox.style.display = 'none';
        video?.addEventListener('seeking', onSeek);
      }
    }
    if (!video) return;
    if (!started && pagePlatform === 'courses') probeCaptions();
    if (!S.on || (!S.voice && !S.subs)) { started = false; stopAudio(); resume(); restore(); hideCss.remove(); box.style.display = badge.style.display = progressBox.style.display = 'none'; return; }
    if (!started) { stopAudio(); resume(); restore(); hideCss.remove(); box.style.display = badge.style.display = progressBox.style.display = 'none'; return; }
    if (pagePlatform === 'youtube' && document.querySelector('#movie_player.ad-showing, #movie_player .ad-showing, .ytp-ad-player-overlay')) {
      stopAudio(); resume(); restore(); hideCss.remove(); return;
    }
    // لو الصوت موقوف والجملة دي مالهاش صوت جاهز، صوت المحاضر يرجع لمستواه
    const currentCue = list[index(video.currentTime)];
    const cueActive = currentCue && video.currentTime >= currentCue.start && video.currentTime < currentCue.end;
    const duck = S.voice && ((cueActive && hasWav(currentCue)) || !!playing);
    if (duck) { oldVolume ??= video.volume; video.volume = S.original; } else restore();
    if (S.subs) { if (hideCss.parentNode !== document.head) document.head.append(hideCss); } else hideCss.remove();

    if (Date.now() - askedAt > 3000) syncLevel(); // تغيّر الذاكرة بيوصل حتى من غير طلبات
    if (!list.length && !live && !loading && Date.now() >= nextTry) load();
    if (live) { // احتياطي: لو ملف الترجمة مش متاح بناخد السطر الظاهر
      const text = clean(document.querySelector('[data-purpose="captions-cue-text"], .vjs-text-track-cue')?.textContent || '');
      const t = video.currentTime;
      if (text && !list.some(s => s.en === text && Math.abs(s.start - t) < 8)) {
        list.push({ start: t, end: t + 4, en: text });
        list.sort((a, b) => a.start - b.start);
      }
    }
    work();
    const i = index(video.currentTime), s = list[i];
    const waiting = held && !playing;
    // مانستناش جمل خارج النطاق: مش هتتجهز أصلًا والفيديو هيفضل واقف
    const [, end] = span();
    const needed = s && video.currentTime < s.end + 1 ? list.slice(i, i + (waiting ? AHEAD : 1)).filter((x, k) => !k || x.start < end) : [];
    if (needed.some(x => !playbackReady(x)) && !error) { hold(); stopAudio(); }
    else {
      if (waiting) resume();
      if (S.voice) sync(i); else stopAudio();
    }
    draw(playing || s);
  }

  function finishSettingsInitialization(v) {
    Object.assign(S, v?.settings || {}); selectedMode = v?.selectedMode || '';
    settingsReady = true;
    timerId = setInterval(tick, 100);
    if (pendingStart) { const pending = pendingStart; pendingStart = null; startTranslation(pending.message, pending.reply); }
  }
  send({ type: 'settings' }).then(finishSettingsInitialization).catch(() => finishSettingsInitialization(null));

  function startTranslation(m, reply) {
    const pagePlatform = platform();
    const requiredMode = pagePlatform === 'courses' ? 'courses' : pagePlatform === 'youtube' ? 'social' : '';
    if (!requiredMode || m.mode !== requiredMode || (selectedMode && selectedMode !== requiredMode)) { reply({ error: 'وضع التشغيل المختار لا يطابق الموقع الحالي. بدّل الوضع من نافذة الإضافة.' }); return; }
    selectedMode = requiredMode;
    const cfg = { ...S, ...(m.settings || {}) };
    if (cfg.on === false) { reply({ error: 'فعّل الإضافة أولًا من زر تشغيل الإضافة' }); return; }
    if (!video) { video = findVideo(); key = video ? currentVideoKey(video) : ''; }
    if (!video) { reply({ error: 'مش لاقي فيديو ظاهر في الصفحة؛ افتح الفيديو ثم حدّث الصفحة وجرّب تاني' }); return; }
    if (!cfg.subs && !cfg.voice) { reply({ error: 'فعّل الترجمة المكتوبة أو الدبلجة الصوتية على الأقل' }); return; }
    if (cfg.subs && !cfg.textModel) { reply({ error: 'اختار موديل الترجمة المكتوبة أولًا' }); return; }
    if (cfg.voice && !cfg.voiceModel) { reply({ error: 'اختار موديل ترجمة الدبلجة أولًا' }); return; }
    let imported = null;
    if (pagePlatform === 'youtube') {
      if (!m.videoId || m.videoId !== youtubeId()) { reply({ error: 'ملف الترجمة مش مربوط بفيديو YouTube الحالي. حدّث نافذة الإضافة واختار الملف لهذا الفيديو.' }); return; }
      if (!Array.isArray(m.captions) || !m.captions.length) { reply({ error: 'YouTube يحتاج ملف SRT أو VTT تختاره بنفسك قبل البدء.' }); return; }
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
      const safeCues = m.captions.filter(c => Number.isFinite(c.start) && Number.isFinite(c.end) && c.start >= 0 && c.end > c.start && c.start < duration + 0.05 && typeof c.text === 'string' && c.text.trim())
        .map(c => ({ start: c.start, end: Math.min(c.end, duration), text: c.text.trim() })).filter(c => c.end > c.start);
      imported = group(safeCues);
      captionIntervals = safeCues.map(c => [c.start, c.end]);
      if (!imported.length) { reply({ error: 'ملف الترجمة لا يحتوي على جمل صالحة داخل مدة الفيديو.' }); return; }
    }
    applySettings(cfg);
    for (const row of list) { delete row.failedSub; delete row.failedDub; delete row.failedTts; delete row.failReason; delete row.failReasons; row.subFails = row.dubFails = row.ttsFails = 0; row.fieldFails = {}; }
    lastFailReason = ''; infraFailures = 0; retryAt = 0;
    resumeOnEnable = false;
    started = true; reset(); loading = false; tries = 0; nextTry = 0;
    if (pagePlatform === 'youtube') { list = reusePrepared(list, imported); live = false; captionSource = 'user-import'; }
    else {
      // اتفعّلت الترجمة بعد ما كنا في الوضع المباشر: نرجع نحمّل الملف الكامل
      if (live && probeKey === key && probe === 'ready') { live = false; list = []; }
      captionIntervals = []; captionSource = 'platform';
    }
    video.addEventListener('seeking', onSeek);
    reply({ started: true, message: pagePlatform === 'youtube' ? 'تم تأكيد الإعدادات — جاري تجهيز الجمل من ملف الترجمة الذي اخترته.' : 'تم تأكيد الإعدادات — جاري تحميل Captions وبدء الترجمة' });
  }

  function applySettingsMessage(ch) {
    const keys = Object.keys(ch || {});
    const modeChanged = 'selectedMode' in ch && ch.selectedMode !== selectedMode;
    const configKeys = keys.filter(k => Object.prototype.hasOwnProperty.call(DEFAULTS, k));
    const before = { ...S };
    for (const k of configKeys) S[k] = ch[k];
    if (configKeys.length) invalidateForSettings(S);
    const outputSettingsChanged = ['dialect', 'textModel', 'voiceModel', 'speaker'].some(k => configKeys.includes(k) && !Object.is(before[k], S[k]));
    if (outputSettingsChanged || modeChanged || ch.on === false) { newSession(); stopAudio(); resume(); restore(); }
    if (modeChanged) { selectedMode = ch.selectedMode || ''; invalidateForSettings(S, selectedMode); started = false; stopAudio(); resume(); restore(); }
    if (ch.on === false) { resumeOnEnable ||= started; started = false; stopAudio(); resume(); restore(); }
    // التشغيل تاني بيكمّل على نفس الفيديو بس؛ «إيقاف الترجمة» أو تغيير الدرس بيلغي ده
    if (ch.on === true && resumeOnEnable) { resumeOnEnable = false; started = true; }
    lastShown = null; lastProgress = '';
  }
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (m.type === 'cap') { applyCap(m); return; }
    if (m.type === 'settings-changed') { applySettingsMessage(m.changes || {}); return; }
    if (m.type === 'status') { reply(status()); return; }
    if (m.type === 'retry-failed') {
      for (const row of list) { delete row.failedSub; delete row.failedDub; delete row.failedTts; delete row.failReason; delete row.failReasons; row.subFails = row.dubFails = row.ttsFails = 0; row.fieldFails = {}; }
      error = ''; lastFailReason = ''; infraFailures = 0; retryAt = 0;
      reply({ ok: true, message: 'تمت إعادة تهيئة الجمل الفاشلة لإعادة المحاولة' }); return;
    }
    if (m.type === 'start') {
      if (!settingsReady) { pendingStart = { message: m, reply }; return true; }
      startTranslation(m, reply);
      return;
    }
    if (m.type === 'stop') {
      resumeOnEnable = false;
      started = false; newSession(); stopAudio(); resume(); restore();
      reply({ started: false, message: 'تم إيقاف الترجمة' });
    }
  });
  addEventListener('keydown', e => { if (e.altKey && e.code === 'KeyA') send({ type: 'toggle' }); });
  addEventListener('pagehide', () => { resumeOnEnable = false; started = false; newSession(); stopAudio(); });
})();
