import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeChrome, page, read, sleep } from './harness.mjs';

function createPopup(initial = {}) {
  const env = fakeChrome(initial);
  const html = read('popup.html').replace(/<script[^>]*><\/script>/g, '');
  const { window, run } = page(html, 'https://extension.test/popup.html', env.chrome);
  run('i18n.js');
  return { env, window, el: id => window.document.getElementById(id) };
}

test('English is the default interface language and uses left-to-right layout', async () => {
  const p = createPopup();
  await sleep(20);
  assert.equal(p.window.document.documentElement.lang, 'en');
  assert.equal(p.window.document.documentElement.dir, 'ltr');
  assert.equal(p.el('tabMain').textContent, 'Home');
  assert.equal(p.el('tabLan').textContent, 'Local network');
  assert.equal(p.el('beginStart').textContent, 'Start translation');
  assert.equal(p.el('openSettings').getAttribute('aria-label'), 'Settings');
  assert.equal(p.el('langEnglish').textContent, 'English');
  assert.equal(p.el('langArabic').textContent, 'العربية');
  const arabicUiText = [...p.window.document.querySelectorAll('body *')].flatMap(element =>
    [...element.childNodes].filter(node => node.nodeType === 3 && /[\u0600-\u06ff]/.test(node.nodeValue.trim()))
      .filter(node => node.parentElement?.id !== 'langArabic'));
  assert.deepEqual(arabicUiText, [], 'all static interface text should be English except the Arabic language selector');
});

test('main language icon and both settings buttons switch and persist language', async () => {
  const p = createPopup();
  await sleep(20);
  p.el('languageToggle').click();
  await sleep(20);
  assert.equal(p.window.document.documentElement.lang, 'ar');
  assert.equal(p.window.document.documentElement.dir, 'rtl');
  assert.equal(p.el('tabMain').textContent, 'الرئيسية');
  assert.equal(p.env.data.uiLanguage, 'ar');
  assert.equal(p.el('langArabic').getAttribute('aria-pressed'), 'true');

  p.el('langEnglish').click();
  await sleep(20);
  assert.equal(p.window.document.documentElement.lang, 'en');
  assert.equal(p.window.document.documentElement.dir, 'ltr');
  assert.equal(p.el('tabMain').textContent, 'Home');
  assert.equal(p.env.data.uiLanguage, 'en');
  assert.equal(p.el('langEnglish').getAttribute('aria-pressed'), 'true');

  p.el('langArabic').click();
  await sleep(20);
  assert.equal(p.window.document.documentElement.lang, 'ar');
  assert.equal(p.el('tabMain').textContent, 'الرئيسية');
});

test('saved Arabic preference is restored and dynamic status text is translated both ways', async () => {
  const p = createPopup({ uiLanguage: 'ar' });
  await sleep(20);
  assert.equal(p.window.document.documentElement.lang, 'ar');
  const status = p.window.document.createElement('p');
  status.textContent = 'الإضافة: شغالة';
  p.window.document.body.append(status);
  await sleep(20);
  assert.equal(status.textContent, 'الإضافة: شغالة');
  await p.window.ArabicDubI18n.setLanguage('en');
  await sleep(20);
  assert.equal(status.textContent, 'Extension: On');
  await p.window.ArabicDubI18n.setLanguage('ar');
  await sleep(20);
  assert.equal(status.textContent, 'الإضافة: شغالة');
});
