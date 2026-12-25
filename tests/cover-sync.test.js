'use strict';
// Playlist covers between the phone (Web/local.js) and the PC (the desktop app's own server and database).
//   node tests/cover-sync.test.js <path to Desktop/orbit-app>
// The desktop app is on its own branch: git archive <branch> Desktop | tar x -C <folder>
const { test, after } = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const DESK = path.resolve(process.argv[2] || process.env.ORBIT_DESKTOP || ''), WEB = path.join(__dirname, '..', 'Web');
const { openDb } = require(path.join(DESK, 'main/db.js')), { createPhoneServer } = require(path.join(DESK, 'main/phone-server.js'));
const jpeg = (ch, n) => `data:image/jpeg;base64,${ch.repeat(n)}`, big = ch => jpeg(ch, 380000);
const song = n => ({ id: `song${n}`, title: `Song ${n}`, artists: [{ name: 'A' }], art: 'https://x.test/a.jpg' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-covers-')), cleanup = [];
after(async () => { for (const f of cleanup) await f(); fs.rmSync(tmp, { recursive: true, force: true }); });

let n = 0;
async function pc() {
  const db = openDb(path.join(tmp, `pc${++n}.db`));
  const srv = createPhoneServer({ api: db, db, engine: {}, port: 0, host: '127.0.0.1' });
  const st = await srv.start(); cleanup.push(() => srv.stop());
  return { db, host: `127.0.0.1:${st.port}`, code: st.code, cover: name => db.playlistCover(db.playlists().find(p => p.name === name).id) };
}
// A phone: the app's own scripts, with its library and a `net` that makes the real request.
async function phone(saved, { fail = () => false, sent = [] } = {}) {
  const store = { orbitLibrary: JSON.stringify({ v: 1, ...saved }) }, timers = [];
  const w = { orbitEvents: 0, location: { hash: '' }, crypto: globalThis.crypto, console, URL, AbortSignal, TextEncoder, TextDecoder,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { hidden: false, addEventListener() {} }, navigator: { onLine: true }, addEventListener() {}, dispatchEvent() { w.orbitEvents++; }, Event: class {},
    setTimeout: (f, ms) => (ms > 100 ? 0 : setTimeout(f, ms)), clearTimeout() {}, setInterval() {}, clearInterval() {},
    fetch: async u => {
      if (!String(u).startsWith('net?r=')) return new Response('{}');
      const r = JSON.parse(decodeURIComponent(String(u).slice(6))), b = r.body && JSON.parse(r.body);
      sent.push({ name: b ? b.name : 'ping', size: (r.body || '').length });
      if (!/^http:\/\/127\./.test(r.url) || (b && fail(b))) return new Response('No connection.', { status: 599 });
      return fetch(r.url, { method: r.method, headers: r.headers, body: r.body });
    } };
  w.window = w; vm.createContext(w);
  for (const f of ['core-matcher', 'core-stats', 'core-news', 'core-lyrics', 'core-search', 'core-discover', 'yt', 'local']) vm.runInContext(fs.readFileSync(path.join(WEB, `${f}.js`), 'utf8'), w, { filename: f });
  const call = (name, ...a) => w.orbitLocal.call(name, a);
  const lib = () => JSON.parse(store.orbitLibrary);
  return { call, lib, sent, cover: name => lib().playlists.find(p => p.name === name)?.cover ?? null,
    sync: async () => { const r = await call('syncNow'); return r; } };
}
const linked = (p, playlists, more = {}) => ({ playlists, nextId: 1000, pc: { host: p.host, code: p.code, hosts: [p.host], version: 3 }, ...more });
const list = (id, name, cover, tracks = [song(id)]) => ({ id, name, at: 1, tracks, ...(cover ? { cover } : {}) });
// what an app without cover sync left behind: everything in common except covers
const oldBase = ls => ({ likes: [], playlists: Object.fromEntries(ls.map(l => [l.name, l.tracks.map(t => t.id)])) });
const seed = (p, ls) => ls.forEach(l => { const id = p.db.createPlaylist(l.name); l.tracks.forEach(t => p.db.addToPlaylist(id, t)); });
const good = r => assert.equal(r.problem, '');

test('first sync after the update: every phone cover reaches a PC that has none, none is lost', async () => {
  const p = await pc(), ls = Array.from({ length: 29 }, (_, i) => list(i + 1, `P${i}`, i % 3 === 0 ? big('ABCDEFGHIJ'[i / 3]) : i % 3 === 1 ? `https://i.scdn.co/${i}` : null));
  seed(p, ls);
  const ph = await phone(linked(p, ls, { base: oldBase(ls) }));
  for (let k = 0; k < 3; k++) { good(await ph.sync()); for (const l of ls) { assert.equal(ph.cover(l.name), l.cover ?? null); assert.equal(p.cover(l.name), l.cover ?? null); } }
  assert.ok(Math.max(...ph.sent.map(s => s.size)) < 5.2e5, 'requests stay small');
  assert.equal(ph.sent.filter(s => s.name === 'syncApply').length, 10);   // all in the first sync, nothing sent twice
});
test('a playlist the PC has never seen arrives with its cover', async () => {
  const p = await pc(); seed(p, [list(9, 'Old')]);
  const ph = await phone(linked(p, [list(1, 'New', big('A'))]));
  good(await ph.sync()); assert.equal(p.cover('New'), big('A')); good(await ph.sync()); assert.equal(ph.cover('New'), big('A'));
});
test('an empty PC gets the cover on the second sync at the latest', async () => {
  const p = await pc(), ph = await phone(linked(p, [list(1, 'New', big('A'))]));
  good(await ph.sync()); assert.equal(ph.cover('New'), big('A')); good(await ph.sync());
  assert.equal(p.cover('New'), big('A')); assert.equal(ph.cover('New'), big('A'));
});
test('first time with different covers on both: the phone keeps its own', async () => {
  const p = await pc(), l = list(1, 'P', big('A')); seed(p, [l]); p.db.setPlaylistCover(1, big('B'));
  const ph = await phone(linked(p, [l], { base: oldBase([l]) }));
  good(await ph.sync()); assert.equal(ph.cover('P'), big('A')); assert.equal(p.cover('P'), big('A'));
});
test('later changes go both ways, and removals too', async () => {
  const p = await pc(), l = list(1, 'P', big('A')); seed(p, [l]);
  const ph = await phone(linked(p, [l], { base: oldBase([l]) })); good(await ph.sync());
  p.db.setPlaylistCover(1, big('B')); good(await ph.sync()); assert.equal(ph.cover('P'), big('B'));
  await ph.call('setPlaylistCover', 1, big('C')); good(await ph.sync()); assert.equal(p.cover('P'), big('C'));
  await ph.call('setPlaylistCover', 1, null); good(await ph.sync()); assert.equal(p.cover('P'), null);
  await ph.call('setPlaylistCover', 1, big('D')); good(await ph.sync()); assert.equal(p.cover('P'), big('D'));
  p.db.setPlaylistCover(1, null); await ph.call('setPlaylistCover', 1, big('E')); good(await ph.sync()); assert.equal(ph.cover('P'), big('E')); assert.equal(p.cover('P'), big('E'));
  p.db.setPlaylistCover(1, null); good(await ph.sync()); assert.equal(ph.cover('P'), null);
});
test('a cover that fails to download never clears the phone\'s, and is tried again', async () => {
  const p = await pc(), l = list(1, 'P', big('A')); seed(p, [l]); let down = false;
  const ph = await phone(linked(p, [l], { base: oldBase([l]) }), { fail: b => down && b.name === 'playlistCover' }); good(await ph.sync());
  p.db.setPlaylistCover(1, big('B')); down = true; good(await ph.sync()); assert.equal(ph.cover('P'), big('A')); assert.equal(p.cover('P'), big('B'));
  down = false; good(await ph.sync()); assert.equal(ph.cover('P'), big('B'));
});
test('a connection lost while covers are going up: the rest go next time', async () => {
  const p = await pc(), ls = [1, 2, 3, 4].map(i => list(i, `P${i}`, big('ABCD'[i - 1]))); seed(p, ls); let k = 0;
  const ph = await phone(linked(p, ls, { base: oldBase(ls) }), { fail: b => b.name === 'syncApply' && ++k === 3 });
  assert.notEqual((await ph.sync()).ok, true); good(await ph.sync());
  for (const l of ls) { assert.equal(ph.cover(l.name), l.cover); assert.equal(p.cover(l.name), l.cover); }
});
test('two playlists with one name keep their own covers on the phone', async () => {
  const p = await pc(), ls = [list(1, 'P', big('A')), list(2, 'P', big('B'))]; seed(p, [list(1, 'P')]);
  const ph = await phone(linked(p, ls)); for (let i = 0; i < 3; i++) good(await ph.sync());
  assert.deepEqual(ph.lib().playlists.map(x => x.cover), [big('A'), big('B')]); assert.equal(p.cover('P'), big('A'));
});
