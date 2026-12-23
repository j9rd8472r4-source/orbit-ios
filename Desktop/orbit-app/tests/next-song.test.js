// The two hidden YouTube Music pages (desktop/ytm.js): the next song waits in the silent one and takes over on a skip.
// Exactly one page may be heard at any time.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const path = require('path');

const A = 'aaaaaaaaaaa', B = 'bbbbbbbbbbb', C = 'ccccccccccc';

function setup() {
  const pages = [], ipc = {}, sent = [];
  class BrowserWindow {
    constructor() {
      const page = this; this.muted = false; this.ran = []; pages.push(this);
      this.webContents = { setAudioMuted: v => { page.muted = v; }, setWindowOpenHandler() {}, on() {}, getURL: () => 'x', executeJavaScript: js => { page.ran.push(js); return Promise.resolve('api'); } };
    }
    on() {} isDestroyed() { return false; } loadURL(u) { this.url = u; return Promise.resolve(); } destroy() {}
  }
  const session = { fromPartition: () => ({ getUserAgent: () => 'x', setUserAgent() {}, webRequest: { onBeforeRequest() {} }, setPermissionRequestHandler() {} }) };
  const electron = { BrowserWindow, session, app: { getName: () => 'Orbit', getVersion: () => '1' }, ipcMain: { on: (n, f) => { ipc[n] = f; } } };
  const real = Module._load;
  Module._load = function (name, ...rest) { return name === 'electron' ? electron : real.call(this, name, ...rest); };
  const file = path.join(__dirname, '..', 'desktop', 'ytm.js');
  delete require.cache[require.resolve(file)];
  let ytm;
  try { ytm = require(file).createYTM({ partition: 'p', send: (ch, m) => sent.push([ch, m]) }); } finally { Module._load = real; }
  const say = (page, m) => ipc['ytm:msg']({ sender: page.webContents }, m);
  return { ytm, pages, sent, say, heard: () => pages.filter(p => !p.muted).length };
}

function playingWithNext(t) {
  const x = setup(); t.after(() => x.ytm.destroy());
  x.ytm.command('load', A); const [one] = x.pages;
  x.say(one, { event: 'ready' }); x.say(one, { event: 'playing', id: A, t: 1, d: 200, paused: false });
  x.ytm.command('cue', B); const two = x.pages[1];
  x.say(two, { event: 'ready' });
  return { ...x, one, two };
}

test('the next song is lined up silently and Orbit hears nothing about it', t => {
  const x = playingWithNext(t), before = x.sent.length;
  x.say(x.two, { event: 'playing', id: B, t: 0.2, d: 180, paused: false });
  assert.strictEqual(x.two.muted, true); assert.strictEqual(x.one.muted, false);
  assert.strictEqual(x.sent.length, before);
  assert.match(x.two.ran.at(-1), /pause\(\).*seek\(0\)/);
});

test('a skip swaps the pages: only the new song is heard, from its start', t => {
  const x = playingWithNext(t);
  x.say(x.two, { event: 'playing', id: B, t: 0.2, d: 180, paused: false });
  x.ytm.command('load', B);
  assert.deepStrictEqual([x.one.muted, x.two.muted, x.heard()], [true, false, 1]);
  assert.match(x.two.ran.at(-1), /seek\(0\).*play\(\)/); assert.match(x.one.ran.at(-1), /pause/);
  x.say(x.two, { event: 'playing', id: B, t: 0.1, d: 180, paused: false });
  assert.strictEqual(x.sent.at(-1)[1].id, B);
  x.ytm.command('load', A);   // straight back: the first page still has it
  assert.deepStrictEqual([x.one.muted, x.two.muted], [false, true]);
});

test('a song that is not the one lined up plays in the page that was already playing', t => {
  const x = playingWithNext(t);
  x.say(x.two, { event: 'playing', id: B, t: 0.2, d: 180, paused: false });
  x.ytm.command('load', C);
  assert.deepStrictEqual([x.one.muted, x.two.muted], [false, true]);
  assert.ok(x.one.ran.some(js => js.includes(C)));
});

test('a next song that is not ready yet, or fails, is never swapped in', t => {
  const x = playingWithNext(t);
  x.ytm.command('load', B); assert.strictEqual(x.one.muted, false);
  const y = playingWithNext(t);
  y.say(y.two, { event: 'error', id: B, message: 'no' }); y.ytm.command('load', B);
  assert.deepStrictEqual([y.one.muted, y.two.muted], [false, true]);
});

test('media keys work whichever page Windows sends them to', t => {
  const x = playingWithNext(t);
  x.say(x.two, { remote: 'next' });
  assert.deepStrictEqual(x.sent.at(-1), ['orbit:ytmRemote', 'next']);
});

test('what a page hears in a song reaches Orbit from both pages, and only when it is complete', t => {
  const { sent, say, one, two } = playingWithNext(t), m = id => ({ event: 'music', id, d: 200, f: 0, n: 4, b: 'x'.repeat(96), m: 'x'.repeat(98) });
  sent.length = 0; say(one, m(A)); say(two, m(B)); say(one, { ...m(A), b: 'x' }); say(one, { ...m(A), id: '<b>' });
  assert.deepStrictEqual(sent.map(([c, x]) => [c, x.id]), [['orbit:ytmMusic', A], ['orbit:ytmMusic', B]]);
});
