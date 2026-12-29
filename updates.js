// التحديثات: الفحص من GitHub الرسمي، والتثبيت عن طريق برنامج start-lan.bat بعد التحقق من التوقيع
(() => {
  const RELEASE_API = 'https://api.github.com/repos/youssefMoMo/arabic-dub/releases/latest';
  const INSTALL_URL = 'http://127.0.0.1:8900/update/install';
  const REPO_API = RELEASE_API.replace('/releases/latest', '');
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  // نفس عقد lan/update.py: أسماء الملفين وبادئة الرابط وأقصى حجم
  const DOWNLOAD_PREFIX = 'https://github.com/youssefMoMo/arabic-dub/releases/download/';
  const ASSETS = ['arabic-dub-update.zip', 'arabic-dub-update.zip.sig'];
  const MAX_DOWNLOAD = 5 * 1024 * 1024;
  const el = id => document.getElementById(id);
  const current = chrome.runtime.getManifest().version;
  const parts = v => (/^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(v) || []).slice(1).map(Number);
  const newer = (a, b) => {
    const x = parts(a), y = parts(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  };
  const say = text => { el('updateStatus').textContent = text; };
  let busy = false;

  function show(info) {
    const found = !!info && newer(info.version, current);
    const ready = found && info.ready === true;
    el('updateBtn').textContent = ready ? 'تحديث جديد' : 'التحديثات';
    el('updateBtn').classList.toggle('primary', ready);
    el('updateInstall').hidden = !ready;
    el('updateNotes').textContent = found ? info.notes : '';
    if (ready) say(`فيه إصدار جديد ${info.version} (عندك ${current}).`);
    else if (found) say(`فيه إصدار ${info.version} بس لسه مش جاهز للتثبيت: ${info.problem || 'افحص تاني.'}`);
  }

  // فحص استرشادي للواجهة. التحقق النهائي (التوقيع والمحتوى) في lan/update.py
  function assetProblem(assets) {
    const byName = new Map((Array.isArray(assets) ? assets : []).map(a => [a?.name, a]));
    for (const name of ASSETS) {
      const asset = byName.get(name);
      if (!asset) return `ملف ${name} ناقص من الإصدار.`;
      let url = '';
      try { url = new URL(asset.browser_download_url).href; } catch { }
      if (!url.startsWith(DOWNLOAD_PREFIX)) return `رابط ${name} مش من صفحة الإصدارات الرسمية.`;
      if (!(asset.size > 0 && asset.size <= MAX_DOWNLOAD) || (asset.state && asset.state !== 'uploaded'))
        return `ملف ${name} فاضي أو أكبر من المسموح أو لسه بيترفع.`;
    }
    return '';
  }

  function httpProblem(r) {
    const header = name => r.headers?.get(name);
    const retry = Number(header('retry-after'));
    const limited = r.status === 429 || (r.status === 403 && (retry > 0 || header('x-ratelimit-remaining') === '0'));
    if (limited) {
      const reset = Number(header('x-ratelimit-reset')) * 1000;
      const wait = retry > 0 ? retry * 1000 : reset - Date.now();
      const when = wait > 0 ? `بعد حوالي ${Math.ceil(wait / 60000)} دقيقة` : 'بعد شوية';
      return `GitHub وقف الطلبات مؤقتًا من شبكتك (وصلت للحد). جرّب ${when}.`;
    }
    if (r.status === 403) return 'GitHub رفض الطلب (403). ممكن الشبكة أو VPN، جرّب من اتصال تاني.';
    if (r.status >= 500) return `فيه عطل مؤقت في GitHub (${r.status}). جرّب كمان شوية.`;
    return `رد غير متوقع من GitHub (${r.status}).`;
  }

  // فشل التخزين مشكلة حقيقية: بيتسجل ولا بيوقف عرض النتيجة
  async function store(action) {
    try { await action(chrome.storage.local); return true; }
    catch (e) { console.error('[updates] storage failed:', e?.message); return false; }
  }
  const stamp = (s, at) => s.set({ updateCheckedAt: at });
  const retryInAnHour = () => Date.now() - DAY + HOUR;
  const unsaved = ok => { if (!ok) say(`${el('updateStatus').textContent} (تعذر حفظ النتيجة على الجهاز.)`); };

  // نتيجة مؤكدة (مفيش إصدار أو بياناته غلط): النتيجة القديمة تتمسح ونستنى يوم
  async function drop(message) {
    show(null);
    say(message);
    unsaved(await store(async s => { await s.remove('updateInfo'); await stamp(s, Date.now()); }));
  }

  // فشل مؤقت أو غير حاسم: آخر نتيجة ناجحة تفضل، ونعيد الفحص التلقائي بعد ساعة
  async function keep(message) {
    let cached = null;
    await store(async s => { cached = (await s.get({ updateInfo: null })).updateInfo; });
    show(cached);
    const known = cached && newer(cached.version, current) ? ` آخر فحص ناجح لقى الإصدار ${cached.version}.` : '';
    say(message + known);
    unsaved(await store(s => stamp(s, retryInAnHour())));
  }

  // بيرجع الرد، أو رسالة خطأ اتصال
  async function ask(url) {
    try {
      return { r: await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) }) };
    } catch (e) {
      console.warn('[updates] fetch failed:', url, e?.name, e?.message);
      return { error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'GitHub اتأخر في الرد. جرّب تاني.'
        : navigator.onLine === false ? 'مفيش اتصال بالإنترنت.'
        : 'تعذر الاتصال بـ GitHub. راجع الإنترنت أو DNS أو برامج الحجب وجرّب تاني.' };
    }
  }

  const describe = (url, r) => `${url} -> ${r.status} (request ${r.headers?.get('x-github-request-id') || 'unknown'})`;

  // 404 على releases/latest ليها أكتر من معنى، فبنسأل عن المستودع نفسه
  async function noLatest() {
    const { r, error } = await ask(REPO_API);
    if (error) return keep(`مقدرناش نتأكد إذا كان فيه إصدار. ${error}`);
    if (r.status === 200) {
      console.info('[updates] repository reachable, no published release yet');
      const later = el('updateAuto').checked ? ' هنفحص تاني تلقائيًا بعدين.' : '';
      return drop(`المستودع متاح، بس لسه ما اتنشرش إصدار رسمي.${later}`);
    }
    console.warn('[updates]', describe(REPO_API, r));
    if (r.status === 404) return drop('مستودع التحديثات مش موجود أو مش متاح للعامة، أو عنوانه في الإضافة غلط.');
    return keep(`مقدرناش نتأكد إذا كان فيه إصدار. ${httpProblem(r)}`);
  }

  async function check() {
    if (busy) return;
    busy = true;
    el('updateInstall').disabled = true;
    say('بنفحص…');
    try {
      const { r, error } = await ask(RELEASE_API);
      if (error) return await keep(error);
      if (r.status === 404) return await noLatest();
      if (r.status !== 200) {
        console.warn('[updates]', describe(RELEASE_API, r));
        return await keep(httpProblem(r));
      }
      let release = null;
      try { release = await r.json(); } catch (e) { console.warn('[updates] bad JSON:', describe(RELEASE_API, r), e?.name); }
      const version = typeof release?.tag_name === 'string' ? release.tag_name.replace(/^v/, '') : '';
      if (!/^\d/.test(version) || parts(version).length !== 3)
        return await drop('بيانات الإصدار على GitHub مش مفهومة (رقم الإصدار ناقص أو غلط).');
      // القناة المستقرة بس: لا مسودات ولا إصدارات تجريبية
      if (release.draft || release.prerelease) return await drop('آخر إصدار لسه مسودة أو تجريبي.');
      const problem = assetProblem(release.assets);
      const info = { version, notes: String(release.body || '').slice(0, 600), ready: !problem, problem };
      const found = newer(version, current);
      show(info);
      if (!found) say(`عندك أحدث إصدار (${current}).`);
      unsaved(await store(async s => {
        if (found) await s.set({ updateInfo: info });
        else await s.remove('updateInfo');
        await stamp(s, Date.now());
      }));
    } catch (e) {
      console.error('[updates] check failed:', e?.name, e?.message);
      say('الفحص ما اكتملش. اقفل نافذة الإضافة وافتحها تاني.');
    } finally {
      busy = false;
      el('updateInstall').disabled = false;
    }
  }

  async function install() {
    if (busy) return;
    busy = true;
    el('updateInstall').disabled = true;
    say('بنحمّل التحديث ونتأكد من توقيعه… سيب النافذة مفتوحة.');
    try {
      let r;
      try {
        r = await fetch(INSTALL_URL, { method: 'POST', body: '{}', signal: AbortSignal.timeout(180000),
          headers: { 'X-Arabic-Dub': '1', 'Content-Type': 'application/json' } });
      } catch (e) {
        if (e?.name === 'TimeoutError') throw new Error('التثبيت اتأخر ومعرفناش نتيجته. اقفل نافذة الإضافة وافتحها تاني وراجع رقم الإصدار.');
        throw new Error('برنامج التحديث مش شغال. افتح start-lan.bat من فولدر الإضافة وجرّب تاني.');
      }
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'برنامج قديم شغال. اقفل start-lan.bat وافتحه تاني.');
      say(`اتثبت الإصدار ${data.version}. الإضافة هتعيد التحميل… وبعدها اقفل وافتح نوافذ التشغيل.`);
      await chrome.storage.local.remove('updateInfo');
      setTimeout(() => chrome.runtime.reload(), 2500);
    } catch (e) {
      say(e.message);
      el('updateInstall').disabled = false;
    } finally { busy = false; }
  }

  function openPanel() {
    el('openSettings').click();
    document.querySelector('[data-cat="update"]').click();
  }

  el('updateBtn').onclick = () => { openPanel(); check(); };
  el('updateCheck').onclick = check;
  el('updateInstall').onclick = install;
  el('updateVersion').textContent = current;

  (async () => {
    // لو الملفات على الجهاز أحدث من النسخة المحمّلة (النافذة اتقفلت أثناء التحديث)، اعمل reload
    try {
      const disk = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
      if (newer(disk.version, current)) { chrome.runtime.reload(); return; }
    } catch { }
    let saved = null;
    if (!await store(async s => { saved = await s.get({ updateAuto: true, updateInfo: null, updateCheckedAt: 0 }); })) {
      say('تعذر قراءة تخزين الإضافة. «افحص دلوقتي» لسه شغال.');
      return;
    }
    el('updateAuto').checked = saved.updateAuto;
    el('updateAuto').onchange = () => store(s => s.set({ updateAuto: el('updateAuto').checked }));
    // نتيجة محفوظة من نسخة أقدم من غير فحص للملفات: تتمسح وتتفحص من جديد
    if (saved.updateInfo && typeof saved.updateInfo.ready !== 'boolean') {
      saved.updateInfo = null;
      saved.updateCheckedAt = 0;
      await store(s => s.remove('updateInfo'));
    }
    // اتثبت فعلاً (النافذة ممكن تكون اتقفلت قبل ما تتمسح): النتيجة المحفوظة مالهاش لازمة
    if (saved.updateInfo && !newer(saved.updateInfo.version, current)) {
      saved.updateInfo = null;
      await store(s => s.remove('updateInfo'));
    }
    if (busy) return; // ما نكتبش فوق فحص يدوي شغال
    show(saved.updateInfo);
    if (!saved.updateAuto || Date.now() - saved.updateCheckedAt <= DAY) return;
    // نحجز المحاولة الأول: لو التخزين بايظ مفيش فحص تلقائي يتكرر مع كل فتح
    if (await store(s => stamp(s, retryInAnHour()))) check();
  })();
})();
