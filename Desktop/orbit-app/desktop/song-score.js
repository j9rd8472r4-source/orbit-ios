// The score of a song for the moving picture, made by the listening process (desktop/lyric-ear.js): the beat and bar from a small model
// (Beat This), the singer's loudness and pitch, and drums and notes heard in the music without the singer. Only maths here: what the
// model is given, and what is made of its answers. The page plays the score back (web/music-ear.js). Tested in tests/beat-grid.test.js.
const { mend, bars } = require('./web/beat-grid');
const RATE = 22050, HOP = 441, N = 1024, MELS = 128, FPS = RATE / HOP;

function transform(n) {
  const bits = Math.log2(n), rev = new Uint16Array(n), co = new Float64Array(n / 2), si = new Float64Array(n / 2), re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; } for (let i = 0; i < n / 2; i++) { co[i] = Math.cos(2 * Math.PI * i / n); si[i] = -Math.sin(2 * Math.PI * i / n); }
  const mag = new Float64Array(n / 2 + 1), win = Float64Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / n));
  return get => { for (let i = 0; i < n; i++) { re[rev[i]] = get(i) * win[i]; im[i] = 0; } for (let len = 2; len <= n; len *= 2) { const h = len / 2, step = n / len; for (let i = 0; i < n; i += len) for (let k = 0, w = 0; k < h; k++, w += step) { const p = i + k, q = p + h, a = re[q] * co[w] - im[q] * si[w], b = re[q] * si[w] + im[q] * co[w]; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b; } } for (let i = 0; i <= n / 2; i++) mag[i] = Math.hypot(re[i % n], im[i % n]); return mag; };
}
// the model's view of the sound: 128 mel bands (Slaney's scale), 50 times a second
const toMel = f => (f < 1000 ? f * 3 / 200 : 15 + Math.log(f / 1000) / Math.log(6.4) * 27), toHz = m => (m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) / 27 * Math.log(6.4)));
const FB = (() => { const a = toMel(30), b = toMel(11000), f = Array.from({ length: MELS + 2 }, (_, i) => toHz(a + (b - a) * i / (MELS + 1))); return Array.from({ length: MELS }, (_, m) => { const w = []; for (let k = 0; k <= N / 2; k++) { const x = k * RATE / N, v = Math.max(0, Math.min((x - f[m]) / (f[m + 1] - f[m]), (f[m + 2] - x) / (f[m + 2] - f[m + 1]))); if (v > 0) w.push([k, v]); } return w; }); })();
const spec = transform(N);
function mels(get, first, frames) {   // get(i): a sample at 22.05 kHz; each frame is in the middle of its window
  const o = new Float32Array(frames * MELS);
  for (let t = 0; t < frames; t++) { const c = (first + t) * HOP - N / 2, g = spec(i => get(Math.abs(c + i))); for (let m = 0; m < MELS; m++) { let v = 0; for (const [k, w] of FB[m]) v += g[k] * w; o[t * MELS + m] = Math.log1p(1000 * v / 32); } } return o;
}
// from the model's two answers (how much each step is a beat, and the first of a bar) to the grid
const chance = v => 1 / (1 + Math.exp(-v));
function grid(beat, down) {
  const P = []; for (let i = 0; i < beat.length; i++) { const v = beat[i]; if (!(v > 0)) continue; let top = true; for (let j = Math.max(0, i - 3); j <= Math.min(beat.length - 1, i + 3); j++) if (beat[j] > v || (beat[j] === v && j < i)) top = false; if (!top) continue; const a = beat[i - 1] ?? v, b = beat[i + 1] ?? v, k = a - 2 * v + b; P.push((i + (k < 0 ? Math.max(-.5, Math.min(.5, .5 * (a - b) / k)) : 0)) / FPS); }
  const T = mend(P); return bars(T, i => { const c = Math.round(T[i] * FPS); let m = -99; for (let j = c - 3; j <= c + 3; j++) m = Math.max(m, down[j] ?? -99); return chance(m); }).map(([t, p]) => [+t.toFixed(3), p]);
}

// the page's own measure of a sound, made here for the music without the singer: 24 bands 50 times a second, 49 notes 25 times
// (the same numbers as listen() in preload-ytm.js)
const BANDS = 24, NOTES = 49, LOW = 45, quick = transform(1024), fine = transform(4096), level = p => Math.max(0, Math.min(255, Math.round((10 * Math.log10(p + 1e-11) + 100) * 2.4)));
const edge = Array.from({ length: BANDS + 1 }, (_, k) => 40 * (10500 / 40) ** (k / BANDS) / (RATE / 1024)), span = Array.from({ length: BANDS }, (_, k) => { const a = Math.max(1, Math.round(edge[k])); return [a, Math.max(a + 1, Math.round(edge[k + 1]))]; }), note = Array.from({ length: NOTES }, (_, k) => { const f = 440 * 2 ** ((LOW + k - 69) / 12) / (RATE / 4096); return [Math.round(f * .974), Math.round(f * 1.027)]; });
function measure(get, f, n) {   // get(i): a sample at 22.05 kHz
  const b = new Uint8Array(n * BANDS), m = new Uint8Array((n >> 1) * NOTES);
  for (let i = 0; i < n; i++) { const c = (f + i) * HOP; let g = quick(j => get(c - 512 + j)); span.forEach(([p, q], k) => { let e = 0; for (let j = p; j < q; j++) e += (g[j] * 4 / 1024) ** 2; b[i * BANDS + k] = level(e); }); if (i % 2 === 0) { g = fine(j => get(c - 2048 + j)); note.forEach(([p, q], k) => { let e = 0; for (let j = p; j <= q; j++) e = Math.max(e, g[j]); m[(i >> 1) * NOTES + k] = level((e * 4 / 4096) ** 2); }); } }
  return { b, m };
}
module.exports = { mels, grid, measure, RATE, HOP, FPS, MELS };
