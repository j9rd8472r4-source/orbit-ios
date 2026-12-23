// node --test tests/  — the iPhone server: pairing code, lockout, call allow-list, input cleaning.
const test = require('node:test');
const assert = require('node:assert');
const { createPhoneServer, cleanTrack } = require('../main/phone-server');

function setup() {
  const prefs = {};
  const db = { prefs: () => prefs, setPref: (k, v) => { prefs[k] = v; } };
  const calls = [];
  const api = { likedIds: () => ['a'], toggleLike: t => { calls.push(t); return true; }, quit: () => calls.push('quit') };
  const registered = [];
  const engine = { phoneResolver: { register: t => (registered.push(t), t), get: async () => ({}) } };
  const phone = createPhoneServer({ api, db, engine, phoneProxy: { urlFor: () => 'http://127.0.0.1:1/' }, getProxyPort: () => 1, port: 0 });
  return { phone, prefs, calls, registered };
}

const post = (port, code, body) => fetch(`http://127.0.0.1:${port}/api/call`, {
  method: 'POST', headers: { Authorization: `Bearer ${code}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('phone server: needs the code, allows only listed calls, cleans tracks, locks out guessing', async () => {
  const { phone, prefs, calls, registered } = setup();
  const st = await phone.start();
  try {
    assert.ok(st.on && st.port > 0);
    assert.match(st.code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    const code = prefs.phoneCode;

    assert.strictEqual((await post(st.port, 'WRONG', { name: 'likedIds', args: [] })).status, 401);
    const ok = await post(st.port, st.code.toLowerCase(), { name: 'likedIds', args: [] });   // dash and case don't matter
    assert.deepStrictEqual(await ok.json(), { data: ['a'] });

    assert.strictEqual((await post(st.port, code, { name: 'quit', args: [] })).status, 404);
    assert.strictEqual((await post(st.port, code, { name: 'likedIds', args: [{ evil: 1 }] })).status, 400);

    await post(st.port, code, { name: 'toggleLike', args: [{ id: 'abc', title: 'x', artists: [{ name: 'y', extra: 1 }], art: 'http://insecure', junk: 1 }] });
    assert.deepStrictEqual(calls[0], { id: 'abc', title: 'x', artists: [{ name: 'y' }], album: null, albumId: null, duration: null, explicit: false, art: null, kind: 'official', source: 'ytmusic' });

    const prep = await (await post(st.port, code, { name: 'prepare', args: [{ id: 'audius:12', title: 't', source: 'audius' }] })).json();
    assert.strictEqual(prep.data, '/stream/audius%3A12');
    assert.strictEqual(registered[0].source, 'audius');

    for (let i = 0; i < 10; i++) await post(st.port, 'BAD', { name: 'likedIds', args: [] });
    assert.strictEqual((await post(st.port, code, { name: 'likedIds', args: [] })).status, 429, 'locked out after 10 wrong codes');
  } finally { phone.stop(); }
});

test('phone server: serves the phone screens and theme without the code, and nothing outside phone/', async () => {
  const prefs = {};
  const db = { prefs: () => prefs, setPref: (k, v) => { prefs[k] = v; } };
  const config = { theme: { accent: '#ff3322', onAccent: '#000', dark: { bg: '#070707', text: '#eee' } } };
  const phone = createPhoneServer({ api: {}, db, engine: {}, phoneProxy: {}, getProxyPort: () => 1, config, port: 0 });
  const st = await phone.start();
  try {
    const get = p => fetch(`http://127.0.0.1:${st.port}${p}`, { redirect: 'manual' });
    const index = await get('/app/');
    assert.strictEqual(index.status, 200);
    assert.match(await index.text(), /<script src="app.js">/);
    assert.match(await (await get('/app/theme.css')).text(), /--accent:#ff3322/);
    assert.strictEqual((await get('/app')).status, 301);
    assert.strictEqual((await get('/app/..%2Fmain.js')).status, 404);
    assert.strictEqual((await get('/app/missing.js')).status, 404);
    assert.strictEqual((await get('/api/ping')).status, 401, 'the API still needs the code');
  } finally { phone.stop(); }
});

test('cleanTrack rejects ids that could escape the stream path', () => {
  assert.throws(() => cleanTrack({ id: '../etc' }));
  assert.throws(() => cleanTrack({ id: 'a'.repeat(65) }));
  assert.throws(() => cleanTrack(null));
});
