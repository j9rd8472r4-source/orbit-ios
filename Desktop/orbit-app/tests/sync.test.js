// node --test tests/  — the phone <-> PC sync (protocol 3) end to end: the phone's real local.js talks over HTTP to the
// real phone server and a real SQLite database. Faults from ORBIT_Phone_PC_Link_Research 11/15: an answer lost after the
// PC committed, the phone stopped mid-sync and restarted from its saved library, two plays in one millisecond.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { openDb } = require('../main/db');
const { createApi } = require('../main/api');
const { createPhoneServer } = require('../main/phone-server');

const LOCAL = fs.readFileSync(path.join(__dirname, '..', 'phone', 'local.js'), 'utf8');
const same = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b);
const song = (id, title = id) => ({ id, title, artists: [{ name: 'Artist', id: 'UCartist' }], album: null, albumId: null, duration: 200, explicit: false, art: null, kind: 'official', source: 'ytmusic' });
const T = n => `trk${String(n).padStart(8, '0')}`;   // 11-character track ids

async function pcSide() {
  const db = openDb(':memory:');
  const api = createApi({ db, config: {} });
  const phone = createPhoneServer({ api, db, engine: { phoneResolver: {} }, phoneProxy: {}, getProxyPort: () => 1, port: 0 });
  const st = await phone.start();
  return { db, phone, host: `127.0.0.1:${st.port}`, code: st.code };
}

// The phone app: local.js in its own context. `saved` is the library file (what the app writes); `fault(name)` can throw
// after a request reached the PC, to lose its answer.
function phoneSide({ saved = null, fault = () => {}, rewrite = (name, body) => body } = {}) {
  const files = { last: saved };
  const window = {
    orbitSaved: saved ? JSON.parse(saved) : null,
    webkit: { messageHandlers: { orbit: { postMessage: m => { if (m.cmd === 'save') files.last = m.data; } } } },
    OrbitCore: { stats: { computeStats: () => ({}) }, search: {}, discover: {}, news: {}, lyrics: { createLyrics: () => ({}) } },
    OrbitYT: { createYT: () => ({}) },
    dispatchEvent() {},
  };
  const fetchFn = async url => {
    if (url === 'phone-config.json') return { ok: true, json: async () => ({}) };
    const r = JSON.parse(decodeURIComponent(String(url).replace(/^net\?r=/, '')));
    const res = await fetch(r.url, { method: r.method, headers: r.headers, body: r.body });
    const text = await res.text();
    const name = r.body ? JSON.parse(r.body).name : 'ping';
    fault(name);   // the request has reached the PC (and committed); throwing here loses its answer
    const out = JSON.stringify(rewrite(name, JSON.parse(text)));
    return { status: res.status, ok: res.ok, json: async () => JSON.parse(out), text: async () => out };
  };
  vm.runInNewContext(LOCAL, {
    window, location: { hash: '' }, document: { addEventListener() {}, hidden: false }, Event: class { constructor(t) { this.type = t; } },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto,
    // the library save (300 ms) runs as on the phone; the longer sync timers never fire: each test syncs by hand
    setTimeout: (fn, ms) => { if (ms <= 300) setTimeout(fn, 0); return 0; }, clearTimeout() {}, setInterval() {}, fetch: fetchFn, Image: class {},
  });
  return { call: (n, ...a) => window.orbitLocal.call(n, a), files };
}

test('sync v3: link, both sides merge, then a lost answer and a restart change nothing twice', async () => {
  const pc = await pcSide();
  try {
    // the PC: liked A, playlist Road [A], two plays in the same millisecond
    pc.db.setLiked(song(T(1)), true);
    const road = pc.db.createPlaylist('Road'); pc.db.addToPlaylist(road, song(T(1)));
    const at = Date.now() - 3600e3;
    for (const n of [7, 8]) { const id = pc.db.addHistory(song(T(n)), 100, at); pc.db.setListened(id, 120e3); }

    // the phone: liked B, playlist Gym [B], one finished play
    const p1 = phoneSide();
    await p1.call('toggleLike', song(T(2)));
    const gym = await p1.call('createPlaylist', 'Gym'); await p1.call('addToPlaylist', gym, song(T(2)));
    const h = await p1.call('addHistory', song(T(3)), 300); await p1.call('setListened', h, 90e3);

    const st = await p1.call('linkPc', pc.host, pc.code);
    assert.strictEqual(st.error, '');
    assert.strictEqual(st.pending, 0, 'nothing left waiting');
    same(pc.db.likedIds().sort(), [T(1), T(2)]);
    same(pc.db.playlists().map(p => [p.name, p.count]).sort(), [['Gym', 1], ['Road', 1]]);
    const phonePlays = () => pc.db.historyPage(null, 100).filter(r => r.device === 'iphone');
    assert.strictEqual(phonePlays().length, 1, 'the phone play arrived once');
    same((await p1.call('likedIds')).sort(), [T(1), T(2)]);
    const myLists = await p1.call('playlists');
    same(myLists.map(p => [p.name, p.count]).sort(), [['Gym', 1], ['Road', 1]]);
    const fromPc = (await p1.call('recent', 20)).map(t => t.id);
    assert.ok(fromPc.includes(T(7)) && fromPc.includes(T(8)), 'both plays from one millisecond were copied');

    // the phone unlikes A and plays another song; the PC commits the batch but the answer is lost
    await p1.call('toggleLike', song(T(1)));
    const h2 = await p1.call('addHistory', song(T(4)), 200); await p1.call('setListened', h2, 60e3);
    await new Promise(r => setTimeout(r, 20));   // the phone's own save
    let drop = true;
    const p2 = phoneSide({ saved: p1.files.last, fault: name => { if (name === 'syncApply' && drop) { drop = false; throw new Error('No connection.'); } } });
    const lost = await p2.call('syncNow');
    assert.strictEqual(lost.ok, false, 'the lost answer is reported to Sync now');
    assert.ok(lost.pending > 0, 'the batch is still waiting on the phone');
    same(pc.db.likedIds(), [T(2)], 'the PC already applied it');

    // the phone is closed now and opened again from its saved library: the batch is sent again, nothing twice
    const p3 = phoneSide({ saved: p2.files.last });
    const again = await p3.call('syncNow');
    assert.strictEqual(again.ok, true);
    assert.strictEqual(again.pending, 0);
    same(pc.db.likedIds(), [T(2)], 'A stays unliked: a set, not a toggle');
    assert.strictEqual(phonePlays().length, 2, 'each phone play once, after a retry');
    // and once more with nothing new: still the same
    await p3.call('syncNow');
    assert.strictEqual(phonePlays().length, 2);
    same(pc.db.likedIds(), [T(2)]);
  } finally { await pc.phone.stop(); }
});

test('sync v3: an idle sync is two requests (ping + snapshot), however many playlists', async () => {
  const pc = await pcSide();
  try {
    for (let i = 0; i < 30; i++) { const id = pc.db.createPlaylist(`List ${i}`); pc.db.addToPlaylist(id, song(T(100 + i))); }
    const p = phoneSide();
    await p.call('linkPc', pc.host, pc.code);
    const names = [];
    const q = phoneSide({ saved: p.files.last, fault: n => names.push(n) });
    await q.call('syncNow');
    same(names, ['ping', 'syncSnapshot']);
  } finally { await pc.phone.stop(); }
});

test('sync v3: a different service on a known address is not taken for the PC', async () => {
  const pc = await pcSide(), other = await pcSide();
  try {
    const p = phoneSide();
    await p.call('linkPc', pc.host, pc.code);
    // the PC "moved": its old address now answers as another Orbit PC with the same code (a stand-in for any other service)
    other.db.setPref('phoneCode', pc.db.prefs().phoneCode);
    const saved = JSON.parse(p.files.last); saved.pc.host = other.host; saved.pc.hosts = [other.host, pc.host];
    const q = phoneSide({ saved: JSON.stringify(saved) });
    const st = await q.call('syncNow');
    assert.strictEqual(st.ok, true);
    assert.strictEqual(st.host, pc.host, 'it found the real PC on its other address');
  } finally { await pc.phone.stop(); await other.phone.stop(); }
});

test('PC: sync ops are checked before the database sees them', async () => {
  const pc = await pcSide();
  try {
    const post = body => fetch(`http://${pc.host}/api/call`, { method: 'POST', headers: { Authorization: `Bearer ${pc.code}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.strictEqual((await post({ name: 'syncApply', args: [[{ opId: 'x', op: 'dropTables' }]] })).status, 400);
    assert.strictEqual((await post({ name: 'syncApply', args: [[{ opId: 'bad id!', op: 'like', t: song(T(1)), on: true }]] })).status, 400);
    assert.strictEqual((await post({ name: 'syncApply', args: [[{ opId: 'a1', op: 'like', t: { id: '../etc' }, on: true }]] })).status, 400);
    assert.strictEqual((await post({ name: 'syncApply', args: [Array.from({ length: 201 }, (_, i) => ({ opId: `o${i}`, op: 'like', t: song(T(1)), on: true }))] })).status, 400);
    assert.strictEqual((await post({ name: 'syncSnapshot', args: [{ at: 'x' }] })).status, 400);
    same(pc.db.likedIds(), []);
    // a playlist made in one batch can be filled from the next
    const ok = await (await post({ name: 'syncApply', args: [[{ opId: 'mk', op: 'plCreate', name: 'Split' }]] })).json();
    await post({ name: 'syncApply', args: [[{ opId: 'fill', op: 'plAdd', id: 'new:mk', t: song(T(5)) }]] });
    same(pc.db.playlist(ok.data[0].id).tracks.map(t => t.id), [T(5)]);
  } finally { await pc.phone.stop(); }
});

test('an older PC (protocol 2) still syncs the old way', async () => {
  const pc = await pcSide();
  try {
    pc.db.setLiked(song(T(1)), true);
    const names = [];
    const p = phoneSide({ fault: n => names.push(n), rewrite: (n, b) => (n === 'ping' ? { ...b, version: 2 } : b) });
    await p.call('toggleLike', song(T(2)));
    const st = await p.call('linkPc', pc.host, pc.code);
    assert.strictEqual(st.version, 2);
    assert.ok(names.includes('toggleLike') && !names.includes('syncApply'), 'call by call');
    same(pc.db.likedIds().sort(), [T(1), T(2)]);
    same((await p.call('likedIds')).sort(), [T(1), T(2)]);
  } finally { await pc.phone.stop(); }
});
