// How loud the voice is, 200 times a second. Made from 16 kHz sound by desktop/lyric-ear.js; lyric-solve.js uses it for how hard each
// syllable is sung, and the score for how brightly the singer shines in the picture. Only maths.
const RATE = 16000, HOP = 80, TICK = HOP / RATE, N = 400, win = Float64Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / N));   // 25 ms
// x: sound from sample `at` on. Gives the loudness in dB for ticks a to b
function shape(x, at, a, b) {
  const loud = new Float32Array(b - a).fill(-100);
  for (let i = 0; i < loud.length; i++) { const c = (a + i) * HOP - at - N / 2; let e = 0; for (let j = 0; j < N; j++) { const v = (x[c + j] || 0) * win[j]; e += v * v; } loud[i] = 10 * Math.log10(e / 150 + 1e-10); }
  return { loud };
}
module.exports = { shape, TICK, HOP };
