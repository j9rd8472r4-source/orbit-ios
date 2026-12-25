'use strict';
// The beat and the bar of a song, as a list of [time, place in the bar (1 is the first beat)]. Two ways in, one grid out: from a beat
// model's own answers (desktop/song-score.js), or, when that hasn't listened yet, from how sharply the music changes (music-ear.js).
// Only maths; used by the page and by the listening process. Tested in tests/beat-grid.test.js.
((root, make) => { if (typeof module === 'object' && module.exports) module.exports = make(); else root.OrbitGrid = make(); })(typeof window === 'object' ? window : globalThis, () => {
  const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

  // the tempo of the music around each moment, then the one path of beats that fits it best. env: how much starts, `fps` times a second
  function track(env, fps = 50) {
    const n = env.length; if (n < fps * 6) return { beats: [], sure: 0 }; let m = 0, d = 0; for (const v of env) m += v; m /= n; for (const v of env) d += (v - m) ** 2; d = Math.sqrt(d / n) || 1; const e = Float32Array.from(env, v => Math.max(-.5, Math.min(4, (v - m) / d)));
    const lo = Math.round(fps * 60 / 190), hi = Math.round(fps * 60 / 58), far = Math.min(hi * 4, n >> 1), score = new Float32Array(hi * 4 + 2); for (let L = lo; L <= far; L++) { let s = 0; for (let i = L; i < n; i++) s += e[i] * e[i - L]; score[L] = s / (n - L); }
    const around = L => Math.max(score[L], score[L - 1] * .96, (score[L + 1] || 0) * .96), good = L => (around(L) + .5 * around(L * 2) + (L * 4 <= far ? Math.max(0, ...[-2, -1, 0, 1, 2].map(k => around(L * 4 + k))) : 0)) * Math.exp(-.5 * (Math.log2(L / (fps * 60 / 112)) / .75) ** 2); let P = lo; for (let L = lo; L <= hi; L++) if (good(L) > good(P)) P = L;
    // finer than one step: the peak of a curve through its neighbours
    const y0 = score[P - 1], y1 = score[P], y2 = score[P + 1], bend = y0 - 2 * y1 + y2, per = bend < 0 ? P + Math.max(-.5, Math.min(.5, .5 * (y0 - y2) / bend)) : P;
    const C = new Float32Array(n), B = new Int32Array(n).fill(-1); for (let i = 0; i < n; i++) { let b = 0, k = -1; for (let j = Math.max(0, Math.round(i - 2 * per)); j <= i - per / 2; j++) { const q = C[j] - 55 * Math.log((i - j) / per) ** 2; if (k < 0 || q > b) { b = q; k = j; } } C[i] = e[i] + .3 * ((e[i - 1] || 0) + (e[i + 1] || 0)) + Math.max(0, b); if (b > 0) B[i] = k; }
    let i = n - 1; for (let j = Math.max(0, n - Math.ceil(per)); j < n; j++) if (C[j] > C[i]) i = j; const at = []; while (i >= 0) { at.push(i); i = B[i]; } at.reverse();
    const beats = at.map(j => { const a = e[j - 1] ?? 0, b = e[j], c = e[j + 1] ?? 0, k = a - 2 * b + c; return (j + (k < 0 ? Math.max(-.5, Math.min(.5, .5 * (a - c) / k)) : 0)) / fps; });
    let on = 0; for (const j of at) on += Math.max(e[j - 1] ?? 0, e[j], e[j + 1] ?? 0); return { beats, sure: Math.max(0, Math.min(1, (at.length ? on / at.length : 0) / 1.6 * Math.max(0, score[P]) ** .5 * 1.4)) };
  }

  // a missed beat is put back and a doubled one taken out; nothing is invented where the music has no beat for a while
  function mend(beats, near = 8) {
    let T = [...beats].sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > .12); if (T.length < 6) return T; const gaps = () => T.slice(1).map((t, i) => t - T[i]);
    for (let pass = 0; pass < 2; pass++) { const g = gaps(), out = [T[0]]; for (let i = 0; i < g.length; i++) { const usual = median(g.slice(Math.max(0, i - near), i + near + 1)), k = Math.round(g[i] / usual); if (g[i] < usual * .62 && i + 1 < g.length && Math.abs(g[i] + g[i + 1] - usual) < usual * .25) continue; if (k > 1 && k <= 4 && Math.abs(g[i] / usual - k) < .22) for (let j = 1; j < k; j++) out.push(T[i] + g[i] * j / k); out.push(T[i + 1]); } T = out; }
    // a listener may count twice as fast for a while: the whole song keeps the count that most of it has
    const g = gaps(), by = [...g].sort((a, b) => a - b); let sum = by.reduce((a, b) => a + b, 0) / 2, most = by[0]; for (const v of by) { most = v; if ((sum -= v) <= 0) break; }
    const out = [T[0]]; for (let i = 1; i < T.length; i++) { const d = T[i] - out[out.length - 1], half = v => Math.abs(v / most - .5) < .07; if (half(d) && i + 1 < T.length && half(T[i + 1] - T[i])) continue; if (Math.abs(d / most - 2) < .14 && Math.abs(g[i - 1] / most - 2) < .14) out.push((T[i] + T[i - 1]) / 2); out.push(T[i]); }
    return out;
  }

  // which beat is the first of the bar. first(i): how much beat i sounds like it, 0 to 1. Bars of three or four; a change has to earn it
  function bars(T, first) {
    const n = T.length; if (!n) return []; const f = T.map((_, i) => Math.max(0, Math.min(1, first(i)))); let best = null;
    for (const M of [4, 3]) { let A = new Float64Array(M), back = []; for (let i = 0; i < n; i++) { const B = new Float64Array(M), k = new Int8Array(M), top = A.indexOf(Math.max(...A)); for (let p = 0; p < M; p++) { const was = (p + M - 1) % M; k[p] = A[was] >= A[top] - 2.2 ? was : top; B[p] = (A[was] >= A[top] - 2.2 ? A[was] : A[top] - 2.2) + (p ? -f[i] / (M - 1) : f[i]); } back.push(k); A = B; } let p = A.indexOf(Math.max(...A)); const v = A[p] * (M === 4 ? 1.12 : 1), pos = new Array(n); for (let i = n - 1; i >= 0; i--) { pos[i] = p + 1; p = back[i][p]; } if (!best || v > best.v) best = { v, pos }; }
    return T.map((t, i) => [t, best.pos[i]]);
  }

  // where t is in the grid: { i: the beat before it, k: how far to the next one (0 to 1), len: seconds between them, pos, bar: how far
  // through the bar }, or null outside it
  function place(G, t) {
    if (!G || G.length < 2 || t < G[0][0] - .001) return null; let lo = 0, hi = G.length - 1; if (t >= G[hi][0]) return null; while (hi - lo > 1) { const m = lo + hi >> 1; if (G[m][0] <= t) lo = m; else hi = m; }
    const len = G[hi][0] - G[lo][0]; if (len > 2.2) return null; const k = (t - G[lo][0]) / len; let size = G[lo][1]; for (let j = lo + 1; j < G.length && G[j][1] > G[j - 1][1]; j++) size = G[j][1]; return { i: lo, k, len, pos: G[lo][1], bar: (G[lo][1] - 1 + k) / Math.max(size, 2) };
  }
  // the nearest beat (or first beat of a bar) to t, when there is one within `reach` seconds
  function nearest(G, t, reach, first = false) { let b = null; if (G) { let lo = 0, hi = G.length; while (lo < hi) { const m = lo + hi >> 1; if (G[m][0] < t - reach) lo = m + 1; else hi = m; } for (; lo < G.length && G[lo][0] <= t + reach; lo++) if ((!first || G[lo][1] === 1) && (b == null || Math.abs(G[lo][0] - t) < Math.abs(b - t))) b = G[lo][0]; } return b; }
  return { track, mend, bars, place, nearest, median };
});
