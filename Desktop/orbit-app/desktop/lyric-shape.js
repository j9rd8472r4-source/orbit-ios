// The shape of the voice, 200 times a second: how loud it is, and how sharply its sound is changing (which is where a syllable
// really starts). Made from 16 kHz sound by desktop/lyric-ear.js, used by lyric-solve.js. Only maths.
const RATE = 16000, HOP = 80, TICK = HOP / RATE, N = 512, BANDS = 32;
const rev = new Uint16Array(N), co = new Float64Array(N / 2), si = new Float64Array(N / 2), win = new Float64Array(N);
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 9; b++) if (i >> b & 1) r |= 1 << (8 - b); rev[i] = r; const u = (i - N / 2) / 200; win[i] = Math.abs(u) < 1 ? .5 + .5 * Math.cos(Math.PI * u) : 0; }   // 25 ms
for (let i = 0; i < N / 2; i++) { co[i] = Math.cos(2 * Math.PI * i / N); si[i] = -Math.sin(2 * Math.PI * i / N); }
const mel = f => 1127 * Math.log(1 + f / 700), hz = m => 700 * (Math.exp(m / 1127) - 1), edge = Array.from({ length: BANDS + 1 }, (_, k) => Math.round(hz(mel(80) + (mel(7600) - mel(80)) * k / BANDS) / RATE * N));
for (let k = 1; k <= BANDS; k++) edge[k] = Math.max(edge[k], edge[k - 1] + 1);
const re = new Float64Array(N), im = new Float64Array(N);
function fft() { for (let len = 2; len <= N; len *= 2) { const h = len / 2, step = N / len; for (let i = 0; i < N; i += len) for (let k = 0, w = 0; k < h; k++, w += step) { const p = i + k, q = p + h, a = re[q] * co[w] - im[q] * si[w], b = re[q] * si[w] + im[q] * co[w]; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b; } } }

// x: sound from `at` samples on. Gives { from: tick number of the first value, loud (dB), flux } for ticks a to b.
function shape(x, at, a, b) {
  const n = b - a, loud = new Float32Array(n).fill(-100), flux = new Float32Array(n), hist = [];
  for (let i = -3; i < n; i++) {
    const c = (a + i) * HOP - at - N / 2; let e = 0; for (let j = 0; j < N; j++) { const v = (x[c + j] || 0) * win[j]; re[rev[j]] = v; im[j] = 0; e += v * v; } fft();
    const L = new Float32Array(BANDS); for (let k = 0; k < BANDS; k++) { let s = 0; for (let j = edge[k]; j < edge[k + 1]; j++) s += re[j] * re[j] + im[j] * im[j]; L[k] = Math.log10(s / (edge[k + 1] - edge[k]) + 1e-4); }
    hist.push(L); if (hist.length > 4) hist.shift(); if (i < 0) continue; loud[i] = 10 * Math.log10(e / 150 + 1e-10); if (hist.length > 3) { let s = 0; for (let k = 0; k < BANDS; k++) s += Math.max(0, L[k] - hist[0][k]); flux[i] = s / BANDS; }
  }
  return { loud, flux };
}
module.exports = { shape, TICK, HOP };
