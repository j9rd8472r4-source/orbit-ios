// node --test tests/  — Orbit 4.4: playlists and their own covers sync both ways through the PC, with the shared
// screens' real local.js (web/, the iPhone app's and the desktop window's library) talking to the real phone server.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { openDb, coverHash } = require('../main/db');
const { createApi } = require('../main/api');
const { createPhoneServer } = require('../main/phone-server');

const LOCAL = fs.readFileSync(path.join(__dirname, '..', 'web', 'local.js'), 'utf8');
const song = id => ({ id, title: id, artists: [{ name: 'Artist', id: 'UCartist' }], album: null, albumId: null, duration: 200, explicit: false, art: null, kind: 'official', source: 'ytmusic' });
const jpeg = fill => `data:image/jpeg;base64,${fill.repeat(4000)}`;   // 16 KB of base64, like a small cover

function device(device) {
  const window = {
    orbitSaved: null, orbitDevice: device,
    webkit: { messageHandlers: { orbit: { postMessage() {} } } },
    OrbitCore: { stats: { computeStats: () => ({}) }, search: {}, discover: {}, news: {}, lyrics: { createLyrics: () => ({}) } },
    OrbitYT: { createYT: () => ({}) },
    dispatchEvent() {}, addEventListener() {},
  };
  const fetchFn = async url => {
    if (url === 'phone-config.json') return { ok: true, json: async () => ({}) };
    const r = JSON.parse(decodeURIComponent(String(url).replace(/^net\?r=/, '')));
    const res = await fetch(r.url, { method: r.method, headers: r.headers, body: r.body });
    const text = await res.text();
    return { status: res.status, ok: res.ok, json: async () => JSON.parse(text), text: async () => text };
  };
  vm.runInNewContext(LOCAL, {
    window, location: { hash: '' }, document: { addEventListener() {}, hidden: false }, Event: class { constructor(t) { this.type = t; } },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, navigator: { onLine: true },
    setTimeout: (fn, ms) => { if (ms <= 300) setTimeout(fn, 0); return 0; }, clearTimeout() {}, setInterval() {}, fetch: fetchFn, Image: class {},
  });
  return (n, ...a) => window.orbitLocal.call(n, a);
}

test('playlist covers: made on the phone, changed on the desktop, cleared on the phone; each reaches the other side', async () => {
  const db = openDb(':memory:');
  const server = createPhoneServer({ api: createApi({ db, config: {} }), db, engine: { phoneResolver: {} }, phoneProxy: {}, getProxyPort: () => 1, port: 0 });
  const st = await server.start();
  const host = `127.0.0.1:${st.port}`;
  try {
    const phone = device('iphone'), desk = device('desktop');
    const id = await phone('createPlaylist', 'Road trip');
    await phone('addToPlaylist', id, song('trk00000001'));
    await phone('setPlaylistCover', id, jpeg('AAAA'));
    assert.strictEqual((await phone('linkPc', host, st.code)).error, '');
    const onPc = db.playlists().find(p => p.name === 'Road trip');
    assert.ok(onPc, 'the phone\'s playlist is on the PC');
    assert.strictEqual(db.playlistCover(onPc.id), jpeg('AAAA'), 'with its cover');

    await desk('linkPc', host, st.code);
    let mine = (await desk('playlists')).find(p => p.name === 'Road trip');
    assert.strictEqual(mine.cover, jpeg('AAAA'), 'the desktop got the playlist and its cover');

    await desk('setPlaylistCover', mine.id, jpeg('BBBB'));
    await desk('syncNow');
    await phone('syncNow');
    assert.strictEqual((await phone('playlists')).find(p => p.name === 'Road trip').cover, jpeg('BBBB'), 'the desktop\'s new cover reached the phone');

    await phone('setPlaylistCover', id, null);
    await phone('syncNow');
    await desk('syncNow');
    mine = (await desk('playlists')).find(p => p.name === 'Road trip');
    assert.strictEqual(mine.cover, null, 'back to automatic on both');
    assert.strictEqual(db.playlistCover(onPc.id), null);

    // a playlist made on the desktop with a cover lands on the phone in the same round
    const d2 = await desk('createPlaylist', 'Gym');
    await desk('setPlaylistCover', d2, 'https://lh3.googleusercontent.com/cover=w600');
    await desk('syncNow'); await phone('syncNow');
    assert.strictEqual((await phone('playlists')).find(p => p.name === 'Gym').cover, 'https://lh3.googleusercontent.com/cover=w600');
  } finally { await server.stop(); db.close(); }
});

test('coverHash: none is empty, any change changes it', () => {
  assert.strictEqual(coverHash(null), '');
  assert.notStrictEqual(coverHash(jpeg('AAAA')), coverHash(jpeg('AAAB')));
});
