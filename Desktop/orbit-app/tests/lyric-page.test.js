// The page's side of the lyrics (web/lyrics.js): what is shown before a song has been heard, and how heard times are taken in.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
function page() { let take = null; const asked = [], w = { orbitDesktop: { lyricTimes: (id, L) => { asked.push(L); return Promise.resolve(null); }, onLyricTimes: f => { take = f; } } }; const c = vm.createContext({ window: w, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { addEventListener() {}, documentElement: {} }, WeakRef, console, performance, esc: s => s, matchMedia: () => ({ matches: false }) }); vm.runInContext(fs.readFileSync(path.join(__dirname, '../web/lyrics.js'), 'utf8'), c); return { L: w.OrbitLyrics, take: m => take(m), asked }; }
const one = (text, w) => ({ synced: [{ t: 10, text, ...(w && { w }) }, { t: 16, text: 'next line here' }] }), near = (a, b, d = .001) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);

test('words in brackets keep their place in the line', () => {
  const p = page(), l = p.L.model(one('(hey) hold me now (now now) tonight'), 60, { id: 'a' }).lines[0];
  assert.equal(l.text, 'hold me now tonight'); assert.deepEqual([...l.bv.words.map(w => w.w)], ['hey', 'now', 'now']); assert.deepEqual([...l.bv.at], [0, 3, 3]);
  assert.ok(l.bv.words[0].t < l.words[0].t && l.words[2].t < l.bv.words[1].t && l.bv.words[2].t < l.words[3].t); assert.deepEqual([...p.asked[0][0].at], [0, 3, 3]);
});
test('word times that came with the lyrics are used, and the song is still listened to', () => {
  const p = page(), M = p.L.model(one('hold me (now)', [10, 11.5, 13]), 60, { id: 'b' }), l = M.lines[0];
  assert.deepEqual([...l.words.map(w => w.t)], [10, 11.5]); assert.equal(l.bv.words[0].t, 13); assert.equal(M.wordTimed, false); assert.equal(p.asked.length, 1);
});
test('heard times replace the guess, and a bracket nobody heard follows the word before it', () => {
  const p = page(), M = p.L.model(one('hold me (now) tonight (oh)'), 60, { id: 'c' }), l = M.lines[0], r = (t, e) => [t, e, 1, [[0, t, t, .5]]];
  p.take({ id: 'c', lines: { 0: [r(10.5, 10.9), r(11, 11.3), r(13, 13.6)] }, how: { 0: 2 }, bv: { 0: [r(12, 12.5), null] } });
  near(l.words[0].t, 10.5); near(l.bv.words[0].t, 12); near(l.bv.words[1].t, 13.6); assert.ok(l.end >= l.bv.end);
});
test('a bracket is shown for as long as it is sung, also over the next words and before the first', () => {
  const p = page(), M = p.L.model({ synced: [{ t: 10, text: '(hey) hold me (ooh ooh)' }, { t: 14, text: 'tonight my love' }] }, 60, { id: 'd' }), r = (t, e) => [t, e, 1, [[0, t, t, .5]]];
  p.take({ id: 'd', lines: { 0: [r(10.5, 11), r(11, 12)], 1: [r(14, 14.5), r(14.5, 15), r(15, 16)] }, how: { 0: 2, 1: 2 }, bv: { 0: [r(9, 9.5), r(13.2, 14), r(14, 15.2)] } });
  const C = p.L.backs(M, M.lines.map((l, i) => ({ i, t: l.words[0].t, e: l.words.at(-1).t + l.words.at(-1).d })));
  assert.deepEqual([...C[0].bv.words.map(w => w.w)], ['hey', 'ooh', 'ooh']); near(C[0].t, 9); near(C[0].e, 14); assert.deepEqual([...C[1].bv.words.map(w => w.w)], ['ooh', 'ooh']);
});
test('the listener is not opened for a song that has been heard to the end', () => {
  const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'times-')), put = (f, x = '') => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), x); }; put('ear/mms-int8.onnx'); put('ear/node_modules/onnxruntime-node/index.js'); put('lyric-times/aaaaaaaaaaa.json', JSON.stringify({ v: 3, all: true, sung: true, lines: {} }));
  let opened = 0; const T = require('../desktop/lyric-times').createLyricTimes({ dataDir: dir, send() {}, fork: () => { opened++; return { on() {}, kill() {}, postMessage() {} }; } });
  T.wake('aaaaaaaaaaa'); assert.equal(opened, 0); T.wake('bbbbbbbbbbb'); assert.equal(opened, 1); T.stop(); fs.rmSync(dir, { recursive: true, force: true });
});
test('what was kept from before never stands in the way of better times, and lines not reached this time stay', () => {
  const os = require('os'), crypto = require('crypto'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-')), put = (f, x = '') => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), x); }; put('ear/mms-int8.onnx'); put('ear/node_modules/onnxruntime-node/index.js');
  const L = [0, 1].map(i => ({ i, t: 1 + i * 4, next: i ? null : 5, words: ['la'] })), key = crypto.createHash('sha1').update(JSON.stringify(L)).digest('hex').slice(0, 16), line = t => [[t, t + 1, 1, [[0, t, t, .5]]]], id = 'aaaaaaaaaaa', sent = []; let tell = null;
  const open = () => require('../desktop/lyric-times').createLyricTimes({ dataDir: dir, send: m => sent.push(m), fork: () => ({ on: (k, f) => { if (k === 'message') tell = f; }, kill() {}, postMessage() {} }) }), hear = (lines, more) => tell({ id, key, lines, how: { 0: 2, 1: 2 }, bv: {}, all: false, sung: false, both: false, cuts: [], ...more });
  put(`lyric-times/${id}.json`, JSON.stringify({ v: 1, key, all: true, sung: false, lines: { 0: line(9), 1: line(9) } }));
  let T = open(); assert.equal(T.words(id, L), null, 'the first version is not used'); hear({ 0: line(1) }); assert.equal(sent.at(-1).lines[0][0][0], 1); T.stop();
  put(`lyric-times/${id}.json`, JSON.stringify({ v: 2, key, all: true, sung: true, both: true, how: { 0: 2, 1: 2 }, lines: { 0: line(9), 1: line(5) } }));
  T = open(); assert.ok(T.words(id, L)); hear({ 0: line(1), 1: [null] }); const m = sent.at(-1); assert.equal(m.lines[0][0][0], 1); assert.equal(m.lines[1][0][0], 5, 'nothing was heard of it, so it stays'); assert.equal(m.all, false); 
  hear({ 0: line(1.1), 1: line(5.1) }, { both: true }); hear({ 0: line(3) }); assert.equal(sent.at(-1).lines[0][0][0], 1.1, 'one listener does not replace two'); T.stop(); fs.rmSync(dir, { recursive: true, force: true });
});
test('with energy saver on the listener is told to take it easy, also when plugged in', async () => {
  const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saver-')), put = f => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), ''); }; put('ear/mms-int8.onnx'); put('ear/node_modules/onnxruntime-node/index.js');
  const got = []; let on = true; const T = require('../desktop/lyric-times').createLyricTimes({ dataDir: dir, send() {}, saver: async () => on, fork: () => ({ on() {}, kill() {}, postMessage: m => got.push(m) }) });
  T.wake('aaaaaaaaaaa'); await 0; await 0; T.now('aaaaaaaaaaa', 1); assert.equal(got.at(-1).battery, true); on = false; T.wake('bbbbbbbbbbb'); await 0; await 0; T.now('bbbbbbbbbbb', 1); assert.equal(got.at(-1).battery, false); T.stop(); fs.rmSync(dir, { recursive: true, force: true });
});
