import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(root, 'popup.html'), 'utf8');
const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';

function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...css.matchAll(new RegExp(`(?:^|})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g'))];
  const match = selector === ':root' ? matches[0] : matches.at(-1);
  return match?.[1] ?? '';
}
test('LTR and RTL set one consistent direction for all custom ranges', () => {
  assert.match(rule(':root'), /--range-sign\s*:\s*-1/);
  assert.match(rule(':root'), /--range-flow\s*:\s*to left/);
  assert.match(rule(':root[dir="ltr"]'), /--range-sign\s*:\s*1/);
  assert.match(rule(':root[dir="ltr"]'), /--range-flow\s*:\s*to right/);
  assert.match(rule('.rl>em'), /inset-inline-start\s*:\s*-7px/);
  assert.match(rule('.rl'), /translateX\(calc\(var\(--range-sign\) \* var\(--f\) \* 100%\)\)/);
  assert.match(rule('.trk>b'), /translateX\(calc\(var\(--range-sign\) \* \(var\(--f\) - 1\) \* 100%\)\)/);
  assert.match(rule('.pbar>i'), /translateX\(calc\(var\(--range-sign\) \* \(var\(--f\) - 1\) \* 100%\)\)/);

  const position = (value, sign) => sign * value || 0;
  const fillOffset = (value, sign) => sign * (value - 1) || 0;
  assert.deepEqual([position(0, 1), position(1, 1), fillOffset(0, 1), fillOffset(1, 1)], [0, 1, -1, 0]);
  assert.deepEqual([position(0, -1), position(1, -1), fillOffset(0, -1), fillOffset(1, -1)], [0, -1, 1, 0]);
});

test('status dots and checkbox knobs use logical edges instead of split LTR overrides', () => {
  assert.match(rule('.pill'), /padding-inline-end\s*:\s*24px/);
  assert.match(rule('.pill::before,.pill[data-ok]::before,.pill[data-ok]::after'), /inset-inline-end\s*:\s*10px/);
  assert.match(rule('input[type=checkbox]::after'), /inset-inline-start\s*:\s*3px/);
  assert.match(rule('input[type=checkbox]:checked::after'), /var\(--range-sign\) \* 16px/);
  assert.doesNotMatch(css, /\[dir="ltr"\]\s*\.pill\[data-ok\]::after\s*\{/);
});

test('the always-LTR horizontal-position control mirrors only when the page is RTL', () => {
  assert.match(rule(':root[dir="rtl"] .fx.scan'), /transform\s*:\s*scaleX\(-1\)/);
  assert.match(rule(':root[dir="ltr"] .fx.scan'), /transform\s*:\s*none/);
  assert.match(rule('.scan em'), /inset-inline-start\s*:\s*-3px/);
});
