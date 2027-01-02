'use strict';
// What keeps Orbit light while nothing much happens (5.8.2).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), Module = require('node:module');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'desktop', f), 'utf8');

test('the site gets an answer to its log requests, and only to those', async () => {
  const [code] = read('preload-ytm.js').match(/const LOG = [\s\S]*?send\.apply\(this, arguments\); };/), asked = [], window = { fetch: r => { asked.push(r.url || r); return 'sent'; } };
  new Function('window', code)(window);
  for (const r of ['https://music.youtube.com/youtubei/v1/log_event?alt=json', '/youtubei/v1/log_event', { url: 'https://www.youtube.com/youtubei/v1/log_event' }]) assert.deepEqual(await (await window.fetch(r)).json(), {});
  assert.deepEqual(asked, []);
  for (const r of ['https://music.youtube.com/youtubei/v1/player', { url: 'https://music.youtube.com/youtubei/v1/next' }]) assert.equal(window.fetch(r), 'sent');
});

test('endless animations stop on the hidden song page, and run when it is shown', async () => {
  const load = Module._load, pages = [], any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 'x' : k === 'then' ? undefined : any()), apply: () => any() });
  class BrowserWindow {
    constructor() {
      const css = new Set(), on = {}; let n = 0; pages.push(this); Object.assign(this, { css, on: () => {}, isDestroyed: () => false });
      const own = { on: (k, f) => { on[k] = f; }, getURL: () => 'x', executeJavaScript: async () => {}, insertCSS: async () => { css.add(String(++n)); return String(n); }, removeInsertedCSS: async k => { css.delete(k); } };
      this.webContents = new Proxy(own, { get: (t, k) => t[k] || (() => {}) }); this.said = on;
      for (const k of ['setSkipTaskbar', 'show', 'focus', 'hide', 'destroy']) this[k] = () => {}; this.loadURL = async () => {};
    }
  }
  const file = require.resolve('../desktop/ytm'); delete require.cache[file];
  Module._load = function (id, ...r) { return id === 'electron' ? { ipcMain: { on() {}, handle() {}, removeListener() {} }, BrowserWindow, session: any(), app: any(), shell: any() } : load.call(this, id, ...r); };
  let y; try { y = require(file).createYTM({ partition: 'x', send() {} }); } finally { Module._load = load; delete require.cache[file]; }
  const later = () => new Promise(r => setTimeout(r, 5));
  y.command('warm'); if (!pages.length) y.command('load', 'abcdefghijk'); assert.ok(pages.length, 'no page was made');
  const p = pages[0]; p.said['dom-ready'](); await later(); assert.equal(p.css.size, 1);
  y.show(); await later(); assert.equal(p.css.size, 0);
  y.destroy();
});

test('the dancer rests once he stands still, and the hills he reads stay off the graphics chip', () => {
  assert.match(read('web/egg-term.js'), /!S\.run && !ripples\.length && box === S\.box && now - drawn < 500\) return/);
  assert.match(read('web/side-term.js'), /g = cv\.getContext\('2d', \{ willReadFrequently: true \}\)/);
});

test('covers are turned into pixels inside their turn, so a full page of them is never one long frame (5.10)', async () => {
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'desktop', 'web')).filter(f => f.endsWith('.js'))) assert.doesNotMatch(read(`web/${f}`), /await new Promise\((window\.)?OrbitLater\)/, f);
  const queue = [], [code] = read('web/home-looks.js').match(/const turn = .*;/), turn = new Function('window', `${code} return turn;`)({ OrbitLater: f => queue.push(f) });
  let done = 0; const a = turn(() => ++done), b = turn(() => { throw Error('no picture'); });
  await null; assert.equal(done, 0); queue.shift()(); assert.equal(done, 1); queue.shift()(); assert.deepEqual(await Promise.all([a, b]), [1, null]);
});
