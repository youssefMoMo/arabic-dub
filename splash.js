// شاشة التحميل: بتظهر مرة واحدة بس بعد التثبيت الجديد (background بيعلّم splashPending)
(() => {
  const DURATION = 2800;
  chrome.storage.local.get({ splashPending: false }, saved => {
    if (!saved?.splashPending) return;
    // بنشيل العلامة أول ما تظهر، فقفل النافذة في النص ما يخليهاش تظهر تاني
    chrome.storage.local.set({ splashPending: false, splashShown: true });
    const splash = document.getElementById('splash'), bar = splash.querySelector('.spBar');
    const fill = bar.querySelector('i'), label = splash.querySelector('.spPct');
    splash.hidden = false;
    const start = Date.now();
    const timer = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / DURATION), percent = Math.round(100 * t * t * (3 - 2 * t));
      fill.style.transform = `scaleX(${percent / 100})`;
      label.textContent = percent + '%';
      bar.setAttribute('aria-valuenow', percent);
      if (t < 1) return;
      clearInterval(timer);
      splash.classList.add('out');
      setTimeout(() => splash.remove(), 500);
    }, 30);
  });
})();
