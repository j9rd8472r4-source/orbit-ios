// node --test tests/  — the iPhone's offline songs and Home hiding (phone/local.js), with the app's bridge faked.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function phone() {
  const posted = [], timers = [];
  const window = {
    orbitSaved: null,
    webkit: { messageHandlers: { orbit: { postMessage: m => posted.push(m) } } },
    OrbitCore: { stats: {}, search: {}, discover: {}, news: {}, lyrics: { createLyrics: () => ({}) } },
    OrbitYT: { createYT: () => ({}) },
    dispatchEvent() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'phone', 'local.js'), 'utf8'), {
    window, location: { hash: '' }, document: { addEventListener() {} }, Event: class { constructor(type) { this.type = type; } },
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout() {}, setInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ offline: { autoMB: 50, parallel: 3 } }) }),
  });
  const flush = async () => { while (timers.length) timers.shift()(); await new Promise(setImmediate); };
  return { call: (name, ...args) => window.orbitLocal.call(name, args), posted, flush, window };
}
const same = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b);   // values from the vm context: compare as plain data
const song = id => ({ id, title: `Song ${id}`, artists: [{ name: 'A' }] });

test('offline: a played song is kept; a downloaded playlist keeps its songs, and a song added later', async () => {
  const p = phone();
  await p.call('addHistory', song('aaaaaaaaaaa'), 100);
  await p.flush();
  const auto = p.posted.find(m => m.cmd === 'offline' && m.want.some(t => t.id === 'aaaaaaaaaaa'));
  assert.ok(auto, 'playing a song asks the app to keep it');
  same([auto.autoMB, auto.parallel], [50, 3]);   // limits from app.config.js offline

  const id = await p.call('createPlaylist', 'Road');
  await p.call('addToPlaylist', id, song('bbbbbbbbbbb'));
  await p.call('setPlaylistOffline', id, true);
  await p.flush();
  let last = p.posted.filter(m => m.cmd === 'offline').pop();
  same(last.kept, ['bbbbbbbbbbb']);
  same(last.want.map(t => t.id), ['bbbbbbbbbbb']);

  await p.call('addToPlaylist', id, song('ccccccccccc'));
  await p.flush();
  last = p.posted.filter(m => m.cmd === 'offline').pop();
  same(last.kept, ['bbbbbbbbbbb', 'ccccccccccc']);

  // the app reports b is on the phone: only c is still wanted next time
  p.window.orbitOffline({ ids: ['bbbbbbbbbbb'], bytes: 4e6 });
  same((await p.call('offlineState')).ids, ['bbbbbbbbbbb']);

  await p.call('setPlaylistOffline', id, false);
  await p.flush();
  same(p.posted.filter(m => m.cmd === 'offline').pop().kept, []);
  await p.call('setPlaylistOffline', id, true);
  await p.call('deletePlaylist', id);
  same((await p.call('offlineState')).playlists, []);
});

test('Home hiding: hide and undo', async () => {
  const p = phone();
  await p.call('hideOnHome', 'aaaaaaaaaaa', true);
  await p.call('hideOnHome', 'bbbbbbbbbbb', true);
  await p.call('hideOnHome', 'aaaaaaaaaaa', false);
  same(await p.call('hiddenHome'), ['bbbbbbbbbbb']);
});
