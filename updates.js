// التحديثات: الفحص من GitHub الرسمي، والتثبيت عن طريق برنامج start-lan.bat بعد التحقق من التوقيع
(() => {
  const RELEASE_API = 'https://api.github.com/repos/youssefMoMo/arabic-dub/releases/latest';
  const INSTALL_URL = 'http://127.0.0.1:8900/update/install';
  const DAY = 24 * 60 * 60 * 1000;
  const el = id => document.getElementById(id);
  const current = chrome.runtime.getManifest().version;
  const parts = v => (/^v?(\d+)\.(\d+)\.(\d+)$/.exec(v) || []).slice(1).map(Number);
  const newer = (a, b) => {
    const x = parts(a), y = parts(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  };
  const say = text => { el('updateStatus').textContent = text; };
  let busy = false;

  function show(info) {
    const found = !!info && newer(info.version, current);
    el('updateBtn').textContent = found ? 'تحديث جديد' : 'التحديثات';
    el('updateBtn').classList.toggle('primary', found);
    el('updateInstall').hidden = !found;
    el('updateNotes').textContent = found ? info.notes : '';
    if (found) say(`فيه إصدار جديد ${info.version} (عندك ${current}).`);
  }

  async function check() {
    if (busy) return;
    busy = true;
    say('بنفحص…');
    try {
      const r = await fetch(RELEASE_API, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
      if (r.status === 404) { say('لسه مفيش إصدارات منشورة.'); return; }
      if (!r.ok) throw new Error();
      const release = await r.json();
      const version = String(release.tag_name || '').replace(/^v/, '');
      if (parts(version).length !== 3) throw new Error();
      const info = { version, notes: String(release.body || '').slice(0, 600) };
      await chrome.storage.local.set({ updateInfo: info, updateCheckedAt: Date.now() });
      show(info);
      if (!newer(version, current)) say(`عندك أحدث إصدار (${current}).`);
    } catch {
      say('تعذر الفحص. راجع الإنترنت وجرّب تاني.');
    } finally { busy = false; }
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
      } catch { throw new Error('برنامج التحديث مش شغال. افتح start-lan.bat من فولدر الإضافة وجرّب تاني.'); }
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
    const saved = await chrome.storage.local.get({ updateAuto: true, updateInfo: null, updateCheckedAt: 0 });
    el('updateAuto').checked = saved.updateAuto;
    el('updateAuto').onchange = () => chrome.storage.local.set({ updateAuto: el('updateAuto').checked });
    show(saved.updateInfo);
    if (saved.updateAuto && Date.now() - saved.updateCheckedAt > DAY) check();
  })();
})();
