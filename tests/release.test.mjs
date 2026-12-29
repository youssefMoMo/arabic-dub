import test from 'node:test';
import assert from 'node:assert/strict';
import { read } from './harness.mjs';

// .gitignore قائمة سماح، وحزمة التحديث بتتبني من git ls-files: أي ملف ناسينه هنا مش هيوصل للمستخدمين
test('every file the extension loads is allowed into the release package', () => {
  const allowed = new Set(read('.gitignore').split(/\r?\n/).filter(l => l.startsWith('!/')).map(l => l.slice(2)));
  const manifest = JSON.parse(read('manifest.json'));
  const loaded = [...read('popup.html').matchAll(/<script src="([^"]+)"/g)].map(m => m[1])
    .concat(manifest.background.service_worker, manifest.content_scripts.flatMap(c => c.js), manifest.action.default_popup);
  for (const file of loaded) assert.ok(allowed.has(file), `${file} is missing from .gitignore`);
});
