'use strict';
// Which lyrics a song gets, and when its words are sung (Web/core-lyrics.js, Web/lyrics.js).
//   node tests/lyrics.test.js
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const w = { URLSearchParams, AbortSignal, setTimeout, clearTimeout, console }; w.window = w; vm.createContext(w);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Web', 'core-lyrics.js'), 'utf8'), w); const L = w.OrbitCore.lyrics;
const words = ['first made up line', 'second made up line', 'third made up line', 'fourth made up line', 'fifth made up line', 'sixth made up line', 'seventh made up line', 'eighth made up line'];
const lrc = shift => words.map((x, i) => `[00:${String((10 + i * 5 + shift).toFixed(2)).padStart(5, '0')}] ${x}`).join('\n'), entry = (id, shift, duration) => ({ id, duration, syncedLyrics: lrc(shift) });
const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const service = (cached, list, log = []) => { const m = new Map(); return { log, m, cache: { get: k => m.get(k) || null, set: (k, data) => m.set(k, { data, at: Date.now() }) }, fetcher: async u => { log.push(u); return /get-cached/.test(u) ? (cached ? answer(cached) : { status: 404 }) : /search/.test(u) ? answer(list) : { status: 404 }; } }; };
const song = { id: 'x', title: 'Song', artists: [{ name: 'A' }], duration: 200 };

test('the entry most others agree with is taken, not the first one', async () => {
  const s = service(entry(1, 1.8, 200), [entry(1, 1.8, 200), entry(2, 0, 202), entry(3, .2, 201), entry(4, -.1, 200), entry(5, 0, 230)]);
  const r = await L.createLyrics(s).forTrack(song); assert.ok(Math.abs(r.synced[0].t - 10) < .3, `first line at ${r.synced[0].t}`);
});
test('a video with an intro does not lend its times to the song itself', () => { assert.ok([1, 2].includes(L.choose([entry(3, 5, 204), entry(4, 5, 204), entry(5, 5, 204), entry(1, 0, 200), entry(2, 0, 200)], 200).id)); });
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
const model = () => { const src = fs.readFileSync(path.join(__dirname, '..', 'Web', 'lyrics.js'), 'utf8'), a = src.indexOf('  const beats = '), b = src.indexOf('  function lineAt('); return vm.runInNewContext(`${src.slice(a, b)}; ({ build, backs })`); };
test('words are spread by syllables, the last one longest', () => {
  const l = model().build({ synced: [{ t: 10, text: 'we remember strength' }, { t: 14, text: '東京 の 夜' }] }, 30).lines; const [we, rem, str] = l[0].words;
  assert.equal(we.t, 10); assert.ok(rem.d > 2 * we.d, 'three syllables take longer than one'); assert.ok(str.d > 1.3 * we.d); assert.ok(str.t + str.d <= 14); assert.equal(l[1].words.length, 3);
});

// LRCLIB's word times: a file with its own line times, a little apart from the lines
const file = (at, step = .3, text = x => x) => `version: '1.0'\nlines:\n` + words.map((x, i) => `- text: ${text(x)}\n  start_ms: ${Math.round((at + i * 5) * 1000)}\n  end_ms: 99\n  words:\n` + text(x).split(' ').map((w, k) => `  - text: '${w} '\n    start_ms: ${Math.round((at + i * 5 + k * step) * 1000)}`).join('\n')).join('\n') + '\n';
const worded = (id, shift, at, step, duration = 200) => ({ ...entry(id, shift, duration), hasWordSync: true, lyricsfile: file(at, step) });
test('word times are used for the spacing, though their file runs late, also from another entry', async () => {
  const s = service(entry(1, 0, 200), [entry(1, 0, 200), entry(2, .1, 200), worded(3, .2, 10.3, .4)]), r = await L.createLyrics(s).forTrack(song);
  assert.deepEqual([...r.synced[0].w], [10, 10.4, 10.8, 11.2].map(v => Math.round((v + r.synced[0].t - 10) * 1000) / 1000)); assert.ok([0, .1, .2].some(d => Math.abs(r.synced[0].t - 10 - d) < .001), 'the line stays where the lyrics put it'); const l = model().build(r, 200).lines; assert.ok(Math.abs(l[0].words[2].t - r.synced[0].t - .8) < .01);
});
test('word times that disagree with the lyrics, or squeeze words together, are left alone', async () => {
  for (const odd of [worded(3, 2.5, 12.5, .4), worded(3, 0, 10, .03), worded(3, 0, 10, .4, 230)]) { const r = await L.createLyrics(service(entry(1, 0, 200), [entry(1, 0, 200), entry(2, .1, 200), entry(4, 0, 200), odd])).forTrack(song); assert.ok(r.synced.every(l => !l.w)); assert.equal(r.synced[0].t, 10); }
});
test('a word the file does not have takes its place between its neighbours', () => {
  const x = worded(1, 0, 10, .4); x.syncedLyrics = x.syncedLyrics.replace('second made up', 'second (hey) made up'); const l = L.timed(x, [x], 200)[1];
  assert.equal(l.w.length, 5); assert.ok(l.w[0] < l.w[1] && l.w[1] < l.w[2]); assert.equal(l.w[2], 15.4);
});
test('a file whose lines wander against the lyrics is refused', () => {
  const x = worded(1, 0, 10, .4); x.lyricsfile = x.lyricsfile.replace(/start_ms: (\d+)/g, (m, v) => `start_ms: ${+v + (Math.floor(+v / 5000) % 2 ? 300 : -300) + 300}`); assert.ok(L.timed(x, [x], 200).every(l => !l.w));
});
test('a line put late does not run into the next one', () => {
  const l = model().build({ synced: [{ t: 13, text: 'four words right here', w: [13, 13.8, 14.6, 15.4] }, { t: 15, text: 'next' }] }, 60).lines[0]; assert.ok(l.words[3].t < 15 && l.words[1].t > 13.4);
});
test('words in brackets keep their place, and stay up while the next line starts', () => {
  const m = model(), M = m.build({ synced: [{ t: 10, text: 'hold me (now now)', w: [10, 10.5, 11.5, 12.5] }, { t: 12, text: 'next line here', w: [12, 12.4, 12.8] }, { t: 20, text: '' }] }, 60);
  assert.deepEqual([...M.lines[0].bv.words.map(w => w.t)], [11.5, 12.5]); const C = m.backs(M, M.lines.map((l, i) => ({ i, t: l.words[0].t, e: l.sungEnd })));
  assert.ok(C[0].bv && C[1].bv, 'on both'); assert.ok(C[0].e <= 12 && C[1].e >= 12.8);
  const late = m.build({ synced: [{ t: 10, text: 'hold me (now)', w: [10, 10.5, 15] }, { t: 20, text: 'next' }] }, 60), D = m.backs(late, late.lines.map((l, i) => ({ i, t: l.words[0].t, e: l.sungEnd }))); assert.ok(D[0].e > 15 && !D[1].bv, 'the line stays for a late one');
});
