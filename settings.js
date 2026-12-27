// صفحة الإعدادات: الأقسام، ألوان الإضافة، وخانات البروفايلات. كل النصوص بتتعرض بـ textContent بس.
(() => {
  const SLOTS = 5, LIMITS = { edits: 10, deletes: 3 };
  const HEX = /^#[0-9a-f]{6}$/i;
  const root = document.documentElement;
  const all = s => [...document.querySelectorAll(s)];
  const pickers = all('[data-theme-key]');

  // ── نافذة التأكيد ──
  function ask(text) {
    const dialog = $('confirmDialog');
    if (dialog.open) return Promise.resolve(false);
    $('confirmText').textContent = text;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(done => dialog.addEventListener('close', () => done(dialog.returnValue === 'ok'), { once: true }));
  }
  $('dialogOk').onclick = () => $('confirmDialog').close('ok');
  $('dialogCancel').onclick = () => $('confirmDialog').close('');

  // ── الألوان ──
  let savedTheme = null;
  const cleanTheme = t => t && ['bg', 'card', 'ink', 'ac'].every(k => HEX.test(t[k])) ? { bg: t.bg, card: t.card, ink: t.ink, ac: t.ac } : null;
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + .05) / (Math.min(light(a), light(b)) + .05);
  // ألوان تخلي الكلام أو الزراير مش باينة مرفوضة
  const readable = t => contrast(t.ink, t.bg) >= 3 && contrast(t.ink, t.card) >= 3 && contrast(t.ac, t.card) >= 2;
  function applyTheme(t) {
    const vars = t && { bg: t.bg, card: t.card, ink: t.ink, ac: t.ac, 'on-ac': contrast(t.ac, '#ffffff') > contrast(t.ac, '#27282a') ? '#ffffff' : '#27282a',
      soft: `color-mix(in srgb,${t.ink} 9%,${t.card})`, mut: `color-mix(in srgb,${t.ink} 75%,${t.card})`, line: `color-mix(in srgb,${t.ink} 16%,transparent)` };
    for (const k of ['bg', 'card', 'ink', 'ac', 'on-ac', 'soft', 'mut', 'line']) vars ? root.style.setProperty('--' + k, vars[k]) : root.style.removeProperty('--' + k);
  }
  const toHex = value => { const v = value.trim(); return HEX.test(v) ? v : '#27282a'; };
  function fillPickers() {
    const css = getComputedStyle(root);
    for (const el of pickers) el.value = savedTheme?.[el.dataset.themeKey] || toHex(css.getPropertyValue('--' + el.dataset.themeKey));
  }
  const draft = () => Object.fromEntries(pickers.map(el => [el.dataset.themeKey, el.value]));
  function revertTheme() { applyTheme(savedTheme); fillPickers(); $('themeSave').disabled = false; $('themeMsg').textContent = ''; }
  for (const el of pickers) el.addEventListener('input', () => {
    const t = draft(), ok = readable(t);
    if (ok) applyTheme(t);
    $('themeSave').disabled = !ok;
    $('themeMsg').textContent = ok ? 'معاينة — لسه ما اتحفظتش.' : 'الألوان دي قريبة من بعض والكلام مش هيبان. اختار تباين أوضح.';
  });
  $('themeSave').onclick = async () => {
    const theme = cleanTheme(draft());
    if (!theme || !readable(theme)) return;
    if (!await ask('هل أنت متأكد من أنك تريد حفظ هذه الإعدادات؟')) return revertTheme();
    savedTheme = theme;
    await setLocal({ theme });
    $('themeMsg').textContent = 'تم الحفظ.';
  };
  $('themeCancel').onclick = revertTheme;
  $('themeReset').onclick = async () => {
    if (!await ask('هترجع ألوان الإضافة الأصلية. متأكد؟')) return;
    savedTheme = null;
    await setLocal({ theme: null });
    revertTheme();
  };

  // ── البروفايلات ──
  const RANGES = { voiceVolume: [0, 1], original: [0, 1], maxRate: [1, 2], size: [14, 40], bg: [0, 1], performance: [0, 100],
    boxX: [2, 98], boxY: [2, 98], boxWidth: [20, 95], boxRadius: [0, 30] };
  const CHOICES = { dialect: ['egy', 'msa'], pos: ['bottom', 'top'], chunk: ['10', 'all'] };
  // أي قيمة غريبة أو مفتاح زيادة بيتشال، ويرجع الافتراضي
  function cleanSettings(data) {
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, fallback]) => {
      const v = data?.[k];
      const ok = typeof v === typeof fallback && (RANGES[k] ? v >= RANGES[k][0] && v <= RANGES[k][1]
        : CHOICES[k] ? CHOICES[k].includes(v) : k === 'color' ? HEX.test(v) : typeof v !== 'string' || v.length <= 200);
      return [k, ok ? v : fallback];
    }));
  }
  const cleanName = v => String(v ?? '').replace(/[^\p{L}\p{M}\p{N} _.-]/gu, '').trim().slice(0, 30);
  async function readProfiles() {
    const { profiles, profileUsage } = await chrome.storage.local.get({ profiles: [], profileUsage: null });
    const list = Array.from({ length: SLOTS }, (_, i) => {
      const p = Array.isArray(profiles) ? profiles[i] : null;
      return p?.data ? { name: cleanName(p.name) || `بروفايل ${i + 1}`, data: cleanSettings(p.data), theme: cleanTheme(p.theme) } : null;
    });
    const day = new Date().toDateString();
    return { list, usage: profileUsage?.day === day ? profileUsage : { day, edits: 0, deletes: 0 } };
  }
  const say = text => { $('profileMsg').textContent = text; };
  const snapshot = async name => ({ name, data: cleanSettings(await get()), theme: savedTheme });

  let busy = false;
  async function act(kind, i, typed) {
    if (busy) return;
    busy = true;
    try {
      const { list, usage } = await readProfiles();
      const old = list[i], name = cleanName(typed) || old?.name || `بروفايل ${i + 1}`;
      const count = kind === 'delete' ? 'deletes' : kind === 'replace' || kind === 'rename' ? 'edits' : null;
      if (count && usage[count] >= LIMITS[count]) return say('وصلت للحد اليومي للعملية دي. جرّب بكرة.');
      if (kind === 'save') { if (old) return; list[i] = await snapshot(name); }
      else if (!old) return;
      else if (kind === 'apply') {
        const tabs = await chrome.tabs.query({});
        const running = await Promise.all(tabs.map(tab => new Promise(r => chrome.tabs.sendMessage(tab.id, { type: 'status' }, s => { void chrome.runtime.lastError; r(!!s?.started); }))));
        if (running.includes(true)) return say('وقّف الترجمة الأول وبعدين طبّق البروفايل.');
        if (!await ask(`تطبيق «${old.name}»؟ الإعدادات الحالية هتتغير.`)) return;
        await setLocal({ ...old.data, coursesSettings: old.data, theme: old.theme });
        return location.reload();
      } else if (kind === 'rename') { if (name === old.name) return; old.name = name; }
      else if (!await ask(kind === 'delete' ? `حذف «${old.name}» نهائياً؟` : `استبدال «${old.name}» بالإعدادات الحالية؟`)) return;
      else list[i] = kind === 'delete' ? null : await snapshot(name);
      if (count) usage[count]++;
      await setLocal({ profiles: list, profileUsage: usage });
      say('تم.');
      await renderSlots();
    } catch { say('تعذر الحفظ. حاول تاني.'); }
    finally { busy = false; }
  }
  async function renderSlots() {
    const { list } = await readProfiles();
    $('slots').replaceChildren(...list.map((p, i) => {
      const row = document.createElement('div'), input = document.createElement('input');
      row.className = 'slot';
      Object.assign(input, { type: 'text', maxLength: 30, value: p?.name || '', placeholder: `خانة ${i + 1} — فاضية` });
      input.dataset.live = '';
      input.setAttribute('aria-label', `اسم البروفايل ${i + 1}`);
      input.oninput = () => { const v = input.value.replace(/[^\p{L}\p{M}\p{N} _.-]/gu, ''); if (v !== input.value) input.value = v; };
      const actions = p ? [['apply', 'تطبيق'], ['rename', 'حفظ الاسم'], ['replace', 'استبدال'], ['delete', 'حذف']] : [['save', 'حفظ هنا']];
      row.append(input, ...actions.map(([kind, label]) => {
        const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
        button.onclick = () => act(kind, i, input.value);
        return button;
      }));
      return row;
    }));
  }

  // ── التنقل ──
  const paintBox = () => { for (const el of all('.rng input')) {
    el.previousElementSibling.style.setProperty('--f', String((el.value - el.min) / (el.max - el.min)));
    el.nextElementSibling.textContent = el.value;
  } };
  for (const tab of all('[data-cat]')) tab.onclick = () => {
    revertTheme();
    for (const t of all('[data-cat]')) t.setAttribute('aria-selected', String(t === tab));
    for (const panel of all('[data-panel]')) panel.hidden = panel.dataset.panel !== tab.dataset.cat;
  };
  $('openSettings').onclick = async () => {
    // مكان الصندوق ممكن يكون اتغير بالسحب من صفحة الدرس
    const now = await get();
    for (const id of ['boxX', 'boxY']) $(id).value = now[id];
    $('appShell').inert = true; $('settingsPage').hidden = false;
    fillPickers(); paint(); paintBox(); await renderSlots();
  };
  $('closeSettings').onclick = () => { revertTheme(); $('settingsPage').hidden = true; $('appShell').inert = false; };
  for (const el of all('.rng input')) el.addEventListener('input', paintBox);
  $('boxReset').onclick = async () => {
    for (const id of ['boxX', 'boxY', 'boxWidth', 'boxRadius']) { $(id).value = DEFAULTS[id]; await persistSetting(id, DEFAULTS[id]); }
    paintBox();
  };
  chrome.storage.local.get({ theme: null }).then(v => { savedTheme = cleanTheme(v.theme); if (savedTheme && !readable(savedTheme)) savedTheme = null; applyTheme(savedTheme); });
})();
