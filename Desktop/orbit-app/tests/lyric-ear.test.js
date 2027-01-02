'use strict';
// The lyric listener with a stand-in for the models: which parts of a song it listens to, and in what order.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ear-')), mod = path.join(dir, 'node_modules', 'onnxruntime-node');
fs.mkdirSync(mod, { recursive: true }); fs.writeFileSync(path.join(dir, 'mms-int8.onnx'), '');
fs.writeFileSync(path.join(mod, 'index.js'), `globalThis.__heard = [];
exports.Tensor = class { constructor(t, data, dims) { this.data = data; this.dims = dims; } };
exports.InferenceSession = { create: async () => ({ inputNames: ['x'], outputNames: ['y'], run: async f => { const n = f.x.dims[1], T = Math.floor(n / 320); globalThis.__heard.push(n); return { y: { dims: [1, T, 31], data: new Float32Array(T * 31) } }; } }) };`);
process.argv[2] = dir; let hear; const said = [];
process.parentPort = { on: (k, f) => { hear = f; }, postMessage: m => said.push(m) };
os.freemem = () => 16e9; const asked = []; os.setPriority = (pid, p) => asked.push(p);
require('../desktop/lyric-ear.js');
const SR = 44100, wait = ms => new Promise(r => setTimeout(r, ms)), tell = data => hear({ data });
const until = async f => { for (let i = 0; i < 400 && !f(); i++) await wait(20); };
const sound = (id, d) => { for (let t = 0; t < d; t += 10) tell({ kind: 'sound', id, d, t, pcm: new Int16Array(Math.min(10, d - t) * SR * 2) }); };
const lines = (from, n, every) => Array.from({ length: n }, (_, i) => ({ i, t: from + i * every, next: i < n - 1 ? from + (i + 1) * every : null, words: ['la', 'la'] }));

test('on battery it only listens a little ahead, and to no more than the first three parts of the song after', async () => {
  tell({ kind: 'now', id: 'aaaaaaaaaaa', t: 0, battery: true });
  tell({ kind: 'words', id: 'aaaaaaaaaaa', key: 'k', lines: lines(2, 40, 4) }); sound('aaaaaaaaaaa', 180);
  tell({ kind: 'words', id: 'bbbbbbbbbbb', key: 'k', lines: lines(2, 5, 4) }); sound('bbbbbbbbbbb', 30);
  await until(() => globalThis.__heard?.length >= 10); await wait(600);
  assert.ok(globalThis.__heard.length >= 10 && globalThis.__heard.length <= 11, String(globalThis.__heard.length));
  const next = said.filter(m => m.id === 'bbbbbbbbbbb'); assert.ok(next.length && next.every(m => !m.all)); assert.equal(said.find(m => m.id).id, 'aaaaaaaaaaa', 'the one that is playing comes first');
  tell({ kind: 'now', id: 'aaaaaaaaaaa', t: 30, battery: true }); const had = globalThis.__heard.length; await until(() => globalThis.__heard.length > had + 3); await wait(300);
  assert.ok(globalThis.__heard.length > had + 3 && globalThis.__heard.length < had + 8, 'and goes on as the song does');
});

test('on battery nothing is left to run slowly', () => { assert.ok(asked.length); assert.ok(asked.every(p => p < 0), asked.join()); });

test('plugged in it finishes both songs, and leaves out long stretches without words', async () => {
  tell({ kind: 'now', id: 'aaaaaaaaaaa', t: 32, battery: false });
  await until(() => said.some(m => m.id === 'aaaaaaaaaaa' && m.all) && said.some(m => m.id === 'bbbbbbbbbbb' && m.all));
  const before = globalThis.__heard.length;
  tell({ kind: 'words', id: 'ccccccccccc', key: 'k', lines: lines(100, 3, 4) }); sound('ccccccccccc', 200);
  await until(() => said.some(m => m.id === 'ccccccccccc' && m.all)); const last = said.filter(m => m.id === 'ccccccccccc').pop();
  assert.ok(last.all); assert.equal(Object.keys(last.lines).length, 3); assert.ok(globalThis.__heard.length - before <= 7, String(globalThis.__heard.length - before));
});
test.after(() => { fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(process.exitCode || 0), 50); });
