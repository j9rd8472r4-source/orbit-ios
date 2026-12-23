// Shared by the sync tests: a PC (the real phone server and a real SQLite library in memory) and a phone (the real
// local.js in its own context, talking to it over HTTP).
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { openDb } = require('../../main/db');
const { createApi } = require('../../main/api');
const { createPhoneServer } = require('../../main/phone-server');

const LOCAL = fs.readFileSync(path.join(__dirname, '..', '..', 'phone', 'local.js'), 'utf8');
const same = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b);
const song = (id, title = id) => ({ id, title, artists: [{ name: 'Artist', id: 'UCartist' }], album: null, albumId: null, duration: 200, explicit: false, art: null, kind: 'official', source: 'ytmusic' });
const T = n => `trk${String(n).padStart(8, '0')}`;   // 11-character track ids

async function pcSide(options = {}) {
  const db = openDb(':memory:');
  const api = createApi({ db, config: {} });
  const phone = createPhoneServer({ api, db, engine: { phoneResolver: {} }, phoneProxy: {}, getProxyPort: () => 1, port: 0, ...options });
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

module.exports = { same, song, T, pcSide, phoneSide };
