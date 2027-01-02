'use strict';
// Download all and taking downloads off the phone (Web/local.js): what the app is told to fetch, keep and delete.
//   node tests/downloads.test.js
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const WEB = path.join(__dirname, '..', 'Web'), song = n => ({ id: `song${n}`, title: `Song ${n}`, artists: [{ name: 'A' }] }), wait = ms => new Promise(r => setTimeout(r, ms));
async function phone() {
  const sent = [], files = new Set(), w = { location: { hash: '' }, crypto: globalThis.crypto, console, URL, AbortSignal, TextEncoder, TextDecoder,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { hidden: false, addEventListener() {} }, navigator: { onLine: true }, addEventListener() {}, dispatchEvent() {}, Event: class {},
    setTimeout: (f, ms) => (ms > 400 ? 0 : setTimeout(f, 5)), clearTimeout, setInterval() {}, clearInterval() {}, fetch: async () => new Response('{}'),
    orbitSaved: { v: 1, likes: [1, 2, 3].map(n => ({ t: song(n), at: n })), playlists: [{ id: 1, name: 'One', tracks: [song(3), song(4)] }, { id: 2, name: 'Two', tracks: [song(4), song(5)] }], nextId: 10 },
    webkit: { messageHandlers: { orbit: { postMessage(m) {
      if (m.cmd === 'offline') { m.want.forEach(t => files.add(t.id)); sent.push(m); }
      if (m.cmd === 'offlineRemove') { m.ids.forEach(id => files.delete(id)); sent.push(m); }
      if (m.cmd.startsWith('offline')) w.orbitOffline({ ids: [...files], bytes: files.size });
    } } } } };
  w.window = w; vm.createContext(w);
  for (const f of ['core-matcher', 'core-stats', 'core-news', 'core-lyrics', 'core-search', 'core-discover', 'yt', 'local']) vm.runInContext(fs.readFileSync(path.join(WEB, `${f}.js`), 'utf8'), w, { filename: f });
  const call = async (name, ...a) => { const r = await w.orbitLocal.call(name, a); await wait(40); return r; };
  await wait(40); return { call, files, sent, w };
}
const has = p => [...p.files].sort().join(' ');

test('Download all fetches liked songs and every playlist, once each, and new songs later', async () => {
  const p = await phone(); assert.equal(has(p), ''); await p.call('downloadAll');
  assert.equal(has(p), 'song1 song2 song3 song4 song5'); const st = await p.call('offlineState'); assert.deepEqual([st.all, st.total, st.have], [true, 5, 5]);
  await p.call('addToPlaylist', 1, song(6)); assert.ok(p.files.has('song6'));
});
test('a removed song stays in the library and is not fetched again by itself', async () => {
  const p = await phone(); await p.call('downloadAll'); await p.call('removeDownloads', ['song4']);
  assert.ok(!p.files.has('song4')); assert.equal((await p.call('playlist', 1)).tracks.length, 2);
  await p.call('addToPlaylist', 1, song(6)); assert.ok(!p.files.has('song4')); assert.ok(p.files.has('song6'));
  await p.call('setPlaylistOffline', 1, true); assert.ok(p.files.has('song4'));
});
test('removing a playlist keeps songs another downloaded playlist needs', async () => {
  const p = await phone(); await p.call('setPlaylistOffline', 1, true); await p.call('setPlaylistOffline', 2, true); assert.equal(has(p), 'song3 song4 song5');
  await p.call('removeDownloads', { playlist: 1 }); assert.equal(has(p), 'song4 song5');
});
test('remove everything, and it stays removed', async () => {
  const p = await phone(); await p.call('downloadAll'); await p.call('removeDownloads', 'all'); assert.equal(has(p), '');
  await p.call('addToPlaylist', 1, song(6)); assert.equal(has(p), ''); assert.equal((await p.call('likes')).length, 3);
});
test('a song that plays is fetched first, and one whose download was removed is only borrowed', async () => {
  const p = await phone(); await p.call('earFetch', song(8)); assert.ok(p.files.has('song8')); assert.equal(p.sent.at(-1).front, true); await p.call('earDone', 'song8'); assert.ok(p.files.has('song8'));
  await p.call('downloadAll'); await p.call('removeDownloads', ['song4']); await p.call('earFetch', song(4)); assert.ok(p.files.has('song4')); await p.call('earDone', 'song4'); assert.ok(!p.files.has('song4'));
});
test('songs that could not be fetched are told to the page with the reason', async () => {
  const p = await phone(); p.w.orbitOffline({ ids: ['song1'], bytes: 1, failed: { song2: 'the server answered 403' } });
  const st = await p.call('offlineState'); assert.equal(st.failed.song2, 'the server answered 403'); assert.deepEqual([...st.ids], ['song1']);
});
