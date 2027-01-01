'use strict';
// Which lyrics a song gets, and when its words are sung (Web/core-lyrics.js, Web/lyrics.js).
//   node tests/lyrics.test.js
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const w = { URLSearchParams, AbortSignal, setTimeout, clearTimeout, console }; w.window = w; vm.createContext(w);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Web', 'core-lyrics.js'), 'utf8'), w); const L = w.OrbitCore.lyrics;
const words = ['first made up line', 'second made up line', 'third made up line', 'fourth made up line', 'fifth made up line', 'sixth made up line'];
const lrc = shift => words.map((x, i) => `[00:${String((10 + i * 5 + shift).toFixed(2)).padStart(5, '0')}] ${x}`).join('\n'), entry = (id, shift, duration) => ({ id, duration, syncedLyrics: lrc(shift) });
const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const service = (cached, list, log = []) => { const m = new Map(); return { log, m, cache: { get: k => m.get(k) || null, set: (k, data) => m.set(k, { data, at: Date.now() }) }, fetcher: async u => { log.push(u); return /get-cached/.test(u) ? (cached ? answer(cached) : { status: 404 }) : /search/.test(u) ? answer(list) : { status: 404 }; } }; };
const song = { id: 'x', title: 'Song', artists: [{ name: 'A' }], duration: 200 };

test('the entry most others agree with is taken, not the first one', async () => {
  const s = service(entry(1, 1.8, 200), [entry(1, 1.8, 200), entry(2, 0, 202), entry(3, .2, 201), entry(4, -.1, 200), entry(5, 0, 230)]);
  const r = await L.createLyrics(s).forTrack(song); assert.ok(Math.abs(r.synced[0].t - 10) < .3, `first line at ${r.synced[0].t}`);
});
test('between equals, the one closest in length', () => { assert.equal(L.choose([entry(1, 3, 204), entry(2, 0, 200)], 200).id, 2); });
test('looked up again when the real length is another one, and the old ones stay without internet', async () => {
  const s = service(null, [entry(1, 0, 299), entry(2, 4, 200)]), a = L.createLyrics(s);
  assert.equal((await a.forTrack({ ...song, duration: 299 })).synced[0].t, 10); const n = s.log.length;
  assert.equal((await a.forTrack({ ...song, duration: 300 })).synced[0].t, 10); assert.equal(s.log.length, n);
  assert.equal((await a.forTrack(song)).synced[0].t, 14);
  s.fetcher = async () => { throw new Error('offline'); }; assert.equal((await L.createLyrics(s).forTrack({ ...song, duration: 250 })).synced[0].t, 14);
});
test('lyrics kept by an older version still show without internet', async () => {
  const s = service(); s.m.set('lyrics2:x', { at: 1, data: { found: true, lyrics: { synced: [{ t: 1, text: 'old' }], plain: [] } } });
  s.fetcher = async () => { throw new Error('offline'); }; assert.equal((await L.createLyrics(s).forTrack(song)).synced[0].text, 'old');
});
test('words are spread by syllables, the last one longest', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'Web', 'lyrics.js'), 'utf8'), a = src.indexOf('  const weight = '), b = src.indexOf('  function lineAt('), build = vm.runInNewContext(`${src.slice(a, b)}; build`);
  const l = build({ synced: [{ t: 10, text: 'we remember strength' }, { t: 14, text: '東京 の 夜' }] }, 30).lines; const [we, rem, str] = l[0].words;
  assert.equal(we.t, 10); assert.ok(rem.d > 2 * we.d, 'three syllables take longer than one'); assert.ok(str.d > 1.3 * we.d); assert.ok(str.t + str.d <= 14); assert.equal(l[1].words.length, 3);
});
