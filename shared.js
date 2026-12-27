// مصدر واحد للإعدادات ومستويات الأداء: بيستخدمه background وcontent وpopup
globalThis.ArabicDub = (() => {
  const CHUNK = 600, AHEAD = 5;
  const DEFAULTS = { on: true, voice: true, subs: true, english: false, dialect: 'egy', textModel: '', voiceModel: '', speaker: '',
    voiceVolume: 1, original: 0.08, maxRate: 1.6, size: 22, color: '#ffffff', bg: 0.8, pos: 'bottom', chunk: '10', performance: 50,
    boxCustom: false, boxLock: false, boxX: 50, boxY: 85, boxWidth: 60, boxRadius: 10 };

  // batch: جمل في طلب الترجمة · lookahead: ثواني قدّام | chunks: عدد دفعات الـ10 دقايق
  // rest: راحة بعد كل مهمة = زمنها × الرقم (للمهام غير المستعجلة بس) · keepAlive: بقاء الموديل في الذاكرة
  const PROFILES = [
    { max: 20, name: 'توفير شديد', batch: 3, lookahead: 90, rest: 2, keepAlive: '1m' },
    { max: 40, name: 'توفير', batch: 5, lookahead: 240, rest: 1, keepAlive: '1m' },
    { max: 60, name: 'متوازن', batch: 8, chunks: 2, rest: 0, keepAlive: '1m' },
    { max: 80, name: 'أداء مرتفع', batch: 10, chunks: 3, rest: 0, keepAlive: '1m' },
    { max: 100, name: 'أقصى أداء', batch: 12, chunks: 4, rest: 0, keepAlive: '1m' }
  ];
  const profile = level => {
    const n = Number(level);
    return PROFILES.find(p => (Number.isFinite(n) ? n : 50) <= p.max) || PROFILES[PROFILES.length - 1];
  };
  const parseTimedCaptions = text => {
    const normalized = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '');
    const blocks = normalized.split(/\n\s*\n/), cues = [];
    for (const block of blocks) {
      const lines = block.split('\n'), i = lines.findIndex(line => line.includes('-->'));
      if (i < 0) continue;
      const match = lines[i].match(/(\d{1,2}:)?\d{2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}[.,]\d{1,3}/);
      if (!match) continue;
      const [a, b] = match[0].split('-->').map(x => x.trim().split(/\s+/)[0]);
      const time = raw => raw.trim().replace(',', '.').split(':').map(Number).reduce((v, n) => v * 60 + n, 0);
      const start = time(a), end = time(b);
      // Remove only known WebVTT formatting tags. A generic <...> expression
      // corrupts code such as List<int>, Map<string, int>, and HTML examples.
      const caption = lines.slice(i + 1).join(' ')
        .replace(/<\/?(?:i|b|u|ruby|rt|c(?:\.[\w-]+)?|v(?:\s+[^>]*)?|lang(?:\s+[^>]*)?)>/gi, ' ')
        .replace(/\{\\an[1-9]\}/g, ' ')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, ' ').trim();
      if (caption && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start)
        cues.push({ start, end, text: caption });
    }
    cues.sort((a, b) => a.start - b.start || a.end - b.end);
    const result = cues.filter((c, i) => !i || c.start !== cues[i - 1].start || c.text !== cues[i - 1].text);
    if (!result.length) throw new Error('الملف لا يحتوي على توقيتات SRT/VTT صالحة');
    if (result.length > 50000) throw new Error('عدد الجمل في الملف أكبر من الحد المدعوم حاليًا');
    return result;
  };
  return { CHUNK, AHEAD, DEFAULTS, profile, parseTimedCaptions };
})();
