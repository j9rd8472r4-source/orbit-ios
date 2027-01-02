'use strict';
// The long listen (without the music in the way) steps aside when there is a part of the playing song that nobody has listened to yet.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ear-')), mod = path.join(dir, 'node_modules', 'onnxruntime-node');
fs.mkdirSync(mod, { recursive: true }); for (const f of ['mms-int8.onnx', 'kim2.onnx']) fs.writeFileSync(path.join(dir, f), '');
fs.writeFileSync(path.join(mod, 'index.js'), `const log = globalThis.__log = [];
exports.Tensor = class { constructor(t, data, dims) { this.data = data; this.dims = dims; } };
exports.InferenceSession = { create: async f => (/kim2/.test(f) && log.push('open'), { inputNames: ['x'], outputNames: ['y'], release: async () => {}, run: async q => { if (/kim2/.test(f)) { log.push('long'); await new Promise(r => setTimeout(r, 150)); return { y: { data: q.x.data } }; } log.push('quick'); const T = Math.floor(q.x.dims[1] / 320); return { y: { dims: [1, T, 31], data: new Float32Array(T * 31) } }; } }) };`);
process.argv[2] = dir; let hear; process.parentPort = { on: (k, f) => { hear = f; }, postMessage() {} }; os.freemem = () => 16e9; os.setPriority = () => {};
require('../desktop/lyric-ear.js');
const SR = 44100, tell = data => hear({ data }), until = async f => { for (let i = 0; i < 600 && !f(); i++) await new Promise(r => setTimeout(r, 10)); }, log = () => globalThis.__log || [];
test('new sound of the playing song is heard before the long listen goes on', async () => {
  const id = 'aaaaaaaaaaa', put = t => tell({ kind: 'sound', id, d: 200, t, pcm: new Int16Array(10 * SR * 2) });
  tell({ kind: 'now', id, t: 0, battery: false, away: true }); tell({ kind: 'words', id, key: 'k', lines: Array.from({ length: 48 }, (_, i) => ({ i, t: 1 + i * 4, next: 5 + i * 4, words: ['la', 'la'] })) });
  put(0); await until(() => log().length >= 1); await new Promise(r => setTimeout(r, 300)); assert.ok(!log().includes('long'), 'not while only ten seconds have been heard');
  put(10); put(20); await until(() => log().includes('long')); assert.equal(log().filter(x => x !== 'open').indexOf('long'), 5, 'the five parts that are in come first');
  put(30); const at = log().length; await until(() => log().slice(at).filter(x => x === 'quick').length >= 2); assert.ok(log().slice(at).indexOf('quick') <= 1, log().join(' '));
});
test('while somebody uses the PC the graphics model is not opened, and it stops when they come back', async () => {
  const id = 'bbbbbbbbbbb', put = t => tell({ kind: 'sound', id, d: 60, t, pcm: new Int16Array(10 * SR * 2) }), count = k => log().filter(x => x === k).length;
  tell({ kind: 'back' }); await new Promise(r => setTimeout(r, 400)); const opened = count('open'), long = count('long');
  tell({ kind: 'now', id, t: 0, battery: false, away: false }); tell({ kind: 'words', id, key: 'k', lines: Array.from({ length: 14 }, (_, i) => ({ i, t: 1 + i * 4, next: 5 + i * 4, words: ['la', 'la'] })) }); const q = count('quick'); for (let t = 0; t < 60; t += 10) put(t);
  await until(() => count('quick') >= q + 10); await new Promise(r => setTimeout(r, 500)); assert.equal(count('open'), opened); assert.ok(count('long') <= long + 1, 'at most the piece that was going on');
  tell({ kind: 'now', id, t: 20, battery: false, away: true }); await until(() => count('open') > opened && count('long') > long + 1); assert.ok(count('long') > long + 1, 'and it is made up for when everybody is away');
});
test.after(() => { fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(process.exitCode || 0), 50); });
