'use strict';
// The phone reads songs in Swift (Orbit/SongEar.swift); tests/lib/ear-measure.js is the page's older reader, which the beat finder was
// tuned on. Both must give the same numbers.
//   node tests/ear-native.js make <path>            writes <path>.wav (20 s: thumps, claps, a tune) and <path>.json (the JS numbers)
//   node tests/ear-native.js check <path> <ear.bin> compares them with what SongEar wrote
const fs = require('fs'), path = require('path'), vm = require('vm'), [, , what, at, bin] = process.argv, SR = 22050, LEN = 20;
if (what === 'make') {
  const x = new Float32Array(SR * LEN); let seed = 1; const noise = () => ((seed = seed * 16807 % 2147483647) / 1073741823.5 - 1);
  for (let i = 0; i < x.length; i++) { const t = i / SR, k = t % .5, c = (t + .5) % 1, n = [220, 277.2, 329.6, 440][t * 2 & 3]; x[i] = .5 * Math.exp(-k * 18) * Math.sin(2 * Math.PI * 62 * k) + .2 * Math.exp(-c * 25) * noise() + .12 * Math.sin(2 * Math.PI * n * t); }
  const w = Buffer.alloc(44 + x.length * 2); w.write('RIFF', 0); w.writeUInt32LE(36 + x.length * 2, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(SR, 24); w.writeUInt32LE(SR * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(x.length * 2, 40);
  const y = x.map(v => Math.round(Math.max(-1, Math.min(1, v)) * 32767)); y.forEach((v, i) => w.writeInt16LE(v, 44 + i * 2)); fs.writeFileSync(at + '.wav', w);
  const posts = [], g = { window: {}, Math, Float32Array, Float64Array, Uint16Array, Uint8Array, String, console }; g.window = g; vm.createContext(g); vm.runInContext(fs.readFileSync(path.join(__dirname, 'lib/ear-measure.js'), 'utf8'), g);
  const m = g.OrbitMeasure(p => posts.push(p)); m({ id: 'x', dur: LEN }, 0, Float32Array.from(y, v => v / 32767));
  const N = LEN * 50, b = new Array(N * 24).fill(-1), n = new Array(N / 2 * 49).fill(-1);
  for (const p of posts) if (p.b) { for (let i = 0; i < p.b.length; i++) b[p.f * 24 + i] = p.b.charCodeAt(i); for (let i = 0; i < p.m.length; i++) n[p.f / 2 * 49 + i] = p.m.charCodeAt(i); }
  fs.writeFileSync(at + '.json', JSON.stringify({ b, n })); console.log('made', posts.length, 'pieces,', b.filter(v => v >= 0).length / 24, 'frames');
} else {
  const want = JSON.parse(fs.readFileSync(at + '.json')), d = fs.readFileSync(bin), frames = d.readInt32LE(12), B = d.subarray(16, 16 + frames * 24), M = d.subarray(16 + frames * 24);
  const far = (a, w) => { let s = 0, n = 0, bad = 0; for (let i = 0; i < Math.min(a.length, w.length); i++) if (w[i] > 60) { const e = Math.abs(a[i] - w[i]); s += e; n++; if (e > 6) bad++; } return `mean error ${(s / n).toFixed(2)} of 255, ${(100 * bad / n).toFixed(1)}% off by more than 6, ${n} numbers`; };
  console.log('EAR', d.toString('latin1', 0, 4), d.readDoubleLE(4).toFixed(2) + ' s', frames, 'frames; bands', far(B, want.b), '; notes', far(M, want.n));
}
