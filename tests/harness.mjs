// Loads the real extension files into a jsdom window with an in-memory chrome.* and IndexedDB.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { JSDOM } from 'jsdom';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

export const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
export const sleep = ms => new Promise(done => setTimeout(done, ms));

export function fakeChrome(initial = {}) {
  const data = structuredClone(initial), listeners = { message: [], changed: [] };
  const local = {
    get(query, callback) {
      const out = query === null ? structuredClone(data) : Object.fromEntries(Object.entries(query)
        .map(([key, fallback]) => [key, structuredClone(key in data ? data[key] : fallback)]));
      callback?.(out);
      return Promise.resolve(out);
    },
    set(values, callback) {
      const changes = {};
      for (const [key, value] of Object.entries(values)) { changes[key] = { newValue: value }; data[key] = structuredClone(value); }
      for (const listener of listeners.changed) listener(changes, 'local');
      callback?.();
      return Promise.resolve();
    },
    remove: key => { delete data[key]; return Promise.resolve(); },
    setAccessLevel: () => Promise.resolve()
  };
  const chrome = {
    storage: { local, onChanged: { addListener: l => listeners.changed.push(l) } },
    runtime: { id: 'test', lastError: undefined, getPlatformInfo() {}, getManifest: () => JSON.parse(read('manifest.json')),
      onMessage: { addListener: l => listeners.message.push(l) }, sendMessage() {} },
    tabs: { query: () => Promise.resolve([]), sendMessage: () => Promise.resolve(), onRemoved: { addListener() {} } },
    declarativeNetRequest: { updateDynamicRules() {} }
  };
  return { chrome, data, listeners };
}

export function loadBackground({ initial, fetch, idb = new IDBFactory() } = {}) {
  const env = fakeChrome(initial);
  const scope = { chrome: env.chrome, indexedDB: idb, crypto: webcrypto, fetch: fetch || (async () => { throw new TypeError('offline'); }),
    importScripts() {} };
  scope.globalThis = scope;
  new Function(...Object.keys(scope), `${read('shared.js')}\nconst ArabicDub = globalThis.ArabicDub;\n${read('background.js')}`)(...Object.values(scope));
  const send = (message, sender = { tab: { id: 1 } }) => new Promise(done => env.listeners.message[0](message, sender, done));
  return { ...env, send, idb };
}

export function page(html, url, chrome) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.chrome = chrome;
  Object.defineProperty(window, 'crypto', { value: webcrypto });
  window.TextEncoder = TextEncoder;
  return { window, run: (...files) => window.eval(files.map(read).join('\n;\n')) };
}
export { read };
