// Exact lyric times: syllables, matching letters to the sound, and giving a lyrics model its real times.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const { align, syllables, letters, LETTERS, STEP } = require('../desktop/lyric-align'), { createLyricTimes } = require('../desktop/lyric-times');
const cut = w => { const c = syllables(w); return c.map((a, i) => w.slice(a, c[i + 1])).join('-'); };
test('words are cut into syllables', () => {
  for (const [w, s] of [['something', 'some-thing'], ['beautiful', 'beau-ti-ful'], ['loved', 'loved'], ['wanted', 'wan-ted'], ['running', 'run-ning'], ['table', 'ta-ble'], ['tonight', 'to-night'], ['someone', 'some-one'], ["you're", "you're"], ['lonely,', 'lone-ly,'], ['oh', 'oh'], ['', '']]) assert.equal(cut(w), s);
});
test('numbers and accents have letters', () => { assert.equal(letters('24').length, 'twentyfour'.length); assert.equal(letters('café').length, 4); assert.equal(letters('...').length, 0); });
// a made-up song where each letter is clear for one step
function sung(list, seconds) { const E = new Float32Array(Math.round(seconds / STEP) * LETTERS).fill(-9); for (let t = 0; t < E.length / LETTERS; t++) E[t * LETTERS] = -.01; for (const [c, at] of list) { const t = Math.round(at / STEP) * LETTERS; E[t] = -6; E[t + letters(c)[0].c] = -.05; } return E; }
test('every syllable gets the time it was sung, even when the line time is off', () => {
  const E = sung([...'hello'].map((c, i) => [c, i < 2 ? 2 + i * .1 : 2.6 + (i - 2) * .1]).concat([...'you'].map((c, i) => [c, 3.4 + i * .1])), 6), [[a, b]] = align(E, 0, [{ t: 1.5, next: 5, words: ['hello', 'you'] }]);
  assert.ok(Math.abs(a.t - 2) < .04 && Math.abs(b.t - 3.4) < .04); assert.equal(a.s.length, 2); assert.ok(a.s[1][1] >= 2.55 && a.s[1][1] <= 2.72); assert.ok(a.p > .8);
});
test('a word with nothing to hear is left out', () => assert.equal(align(sung([['a', 1]], 3), 0, [{ t: 1, next: 2, words: ['a', '...'] }])[0][1], null));
function lyrics() { const w = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../web/lyrics.js'), 'utf8'), { window: w, localStorage: { getItem: () => null }, document: { addEventListener() {} }, addEventListener() {}, console, WeakRef, Map, Set, setTimeout }); return w.OrbitLyrics; }
test('a model takes the real times in place, and fills by syllable', () => {
  const L = lyrics(), M = L.build({ synced: [{ t: 10, text: 'hello big world' }, { t: 14, text: 'again' }] }, 20);
  L.sharpen(M, { off: 0, lines: { 0: [[10.5, 11, .9, [[0, 10.5], [3, 10.8]]], null, [12, 12.4, .9, [[0, 12]]]] } });
  const [h, b, o] = M.lines[0].words; assert.equal(h.t, 10.5); assert.ok(b.t >= 11 && b.t < 12); assert.equal(o.t, 12); assert.ok(M.lines[0].t < 10.5 && M.lines[0].t > 10.4);
  assert.equal(L.wp(h, 10.4), 0); assert.ok(Math.abs(L.wp(h, 10.79) - .6) < .02); assert.ok(L.wp(h, 11.2) > .9); assert.equal(M.lines[1].t, 14);
});
test('times are kept per recording, and only for the same words', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-lt-')); fs.mkdirSync(path.join(dataDir, 'ear/node_modules/onnxruntime-node'), { recursive: true }); fs.writeFileSync(path.join(dataDir, 'ear/mms-int8.onnx'), '');
  const sent = [], got = []; let hook; const fork = () => ({ on: (k, f) => { if (k === 'message') hook = f; }, postMessage: m => got.push(m), kill() {} });
  const T = createLyricTimes({ dataDir, fork, send: m => sent.push(m) }), id = 'abcdefghijk', lines = [{ i: 0, t: 1, next: 3, words: ['hi'] }];
  assert.equal(T.words(id, lines), null); assert.equal(got[0].kind, 'words'); T.sound({ id, d: 3, t: 0, pcm: new Int16Array(2) }); assert.equal(got[1].kind, 'sound');
  hook({ id, key: got[0].key, lines: { 0: [[1, 2, 1, [[0, 1]]]] }, all: true, sung: true, off: 0 }); assert.equal(sent.length, 1);
  T.sound({ id, d: 3, t: 0, pcm: new Int16Array(2) }); assert.equal(got.length, 2, 'a finished song is not listened to again');
  T.stop(); const U = createLyricTimes({ dataDir, fork, send() {} }); assert.equal(U.words(id, lines).lines[0][0][0], 1); assert.equal(U.words(id, [{ ...lines[0], words: ['ho'] }]), null); U.stop(); fs.rmSync(dataDir, { recursive: true });
});
