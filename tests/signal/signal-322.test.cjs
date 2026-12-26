const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = name => fs.readFileSync(require.resolve('../../Signal/SignalWeb/' + name), 'utf8');
const section = (s, start, end) => s.slice(s.indexOf(start), s.indexOf(end, s.indexOf(start)));

// The playlist calls from local.js, with its storage and lookups stood in for
function playlists() {
  const local = source('local.js');
  const looked = [];
  const ctx = vm.createContext({ D: { watched: [] }, saved: 0, looked, held: false });
  vm.runInContext(`
    const save = () => { saved++; }; const knownMembers = () => false; const logEv = () => {}; const bump = () => {};
    const syncHold = () => {}; const holding = () => held; const pausedUntil = () => Date.now() + 60e3;
    const videoStream = async id => { looked.push(id); return { url: 'https://example.invalid/' + id + '.m3u8', live: false }; };
    ${section(local, '  const vslim =', '  const agoText')}
    const calls = {${section(local, '    vLists: () =>', '    vClearHistory()')}};
    this.calls = calls;`, ctx);
  return ctx;
}
const plain = x => JSON.parse(JSON.stringify(x));
const vid = id => ({ id, title: 'Video ' + id, channel: 'C', duration: 60 });

test('Signal 3.22 playlists: create, add once, rename, reorder, remove, delete', () => {
  const { calls } = playlists();
  const a = calls.vListCreate('  Gym   hype ', vid('aaaaaaaaaaa'));
  const b = calls.vListCreate('', null);
  assert.deepEqual(plain(calls.vLists().map(l => [l.name, l.count])), [['New playlist', 0], ['Gym hype', 1]]);
  assert.equal(calls.vListAdd(a, vid('aaaaaaaaaaa')), false, 'no duplicates');
  assert.equal(calls.vListAdd(a, vid('bbbbbbbbbbb')), true);
  assert.equal(calls.vListAdd(a, vid('ccccccccccc')), true);
  assert.equal(calls.vListRename(a, '   '), false);
  assert.equal(calls.vListRename(a, 'Gym'), true);
  assert.equal(calls.vListOrder(a, ['ccccccccccc', 'aaaaaaaaaaa', 'bbbbbbbbbbb']), true);
  assert.equal(calls.vListOrder(a, ['ccccccccccc']), false, 'an order must name every video');
  calls.vListMove(a, 0, 2);
  assert.deepEqual(plain(calls.vList(a).videos.map(v => v.id)), ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']);
  calls.vListRemove(a, 'bbbbbbbbbbb');
  assert.deepEqual(plain(calls.vListsWith('ccccccccccc')), [a]);
  assert.equal(calls.vList(a).seconds, 120);
  calls.vListDelete(b);
  assert.deepEqual(plain(calls.vLists().map(l => l.name)), ['Gym']);
});

test('Signal 3.22 downloads: only downloaded playlists, one lookup per missing video, none while held, none once on the phone', async () => {
  const ctx = playlists(), { calls } = ctx;
  const a = calls.vListCreate('Keep', vid('aaaaaaaaaaa'));
  calls.vListAdd(a, vid('bbbbbbbbbbb'));
  calls.vListCreate('Not kept', vid('ccccccccccc'));
  assert.equal(await calls.vOfflineNext(), null, 'nothing is downloaded until a playlist is switched on');
  calls.vListOffline(a, true);
  assert.deepEqual(plain(calls.vOfflineWanted().map(v => v.id)), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  ctx.held = true;
  assert.ok((await calls.vOfflineNext()).wait > 0);
  assert.equal(ctx.looked.length, 0, 'no request while Signal waits after a refusal');
  ctx.held = false;
  assert.equal((await calls.vOfflineNext()).v.id, 'aaaaaaaaaaa');
  calls.vOfflineState(['aaaaaaaaaaa']);
  assert.equal((await calls.vOfflineNext(['bbbbbbbbbbb'])), null, 'a video that failed twice is skipped');
  assert.equal((await calls.vOfflineNext()).v.id, 'bbbbbbbbbbb');
  assert.deepEqual(plain([...ctx.looked]), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(calls.vList(a).saved, 1);
});
