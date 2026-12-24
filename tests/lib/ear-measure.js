'use strict';
// Turns a song's sound into small numbers: 24 bands 50 times a second and 49 notes 25 times a second (the same as the desktop's
// preload-ytm.js, so both hear the same beats). Runs in two places: the hidden YouTube Music page, for streamed songs
// (ear-listen.js), and Orbit's own page, for songs kept on the phone (music-ear.js). The sound itself is never kept.
// OrbitMeasure(post) gives measure(song, t, samples): song { id, dur }, t where the samples start in seconds, mono at 22050 a second.
window.OrbitMeasure = post => {
  const SR = 22050, PAD = 2048, BANDS = 24, LOW = 45, NOTES = 49;
  // --- how loud each band and note is
  function fft(n) {
    const bits = Math.log2(n), rev = new Uint16Array(n), co = new Float64Array(n / 2), si = new Float64Array(n / 2), win = new Float32Array(n), re = new Float64Array(n), im = new Float64Array(n), mag = new Float32Array(n / 2);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / n); }
    for (let i = 0; i < n / 2; i++) { co[i] = Math.cos(2 * Math.PI * i / n); si[i] = -Math.sin(2 * Math.PI * i / n); }
    return (x, from) => {
      for (let i = 0; i < n; i++) { re[rev[i]] = x[from + i] * win[i]; im[i] = 0; }
      for (let len = 2; len <= n; len *= 2) { const h = len / 2, step = n / len; for (let i = 0; i < n; i += len) for (let k = 0, w = 0; k < h; k++, w += step) { const p = i + k, q = p + h, a = re[q] * co[w] - im[q] * si[w], b = re[q] * si[w] + im[q] * co[w]; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b; } }
      for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]) * 4 / n;
      return mag;
    };
  }
  const quick = fft(1024), fine = fft(4096), level = p => Math.max(0, Math.min(255, Math.round((10 * Math.log10(p + 1e-11) + 100) * 2.4)));
  const edge = Array.from({ length: BANDS + 1 }, (_, k) => 40 * Math.pow(10500 / 40, k / BANDS) / (SR / 1024));
  const span = Array.from({ length: BANDS }, (_, k) => { const a = Math.max(1, Math.round(edge[k])); return [a, Math.max(a + 1, Math.round(edge[k + 1]))]; });
  const note = Array.from({ length: NOTES }, (_, k) => { const f = 440 * Math.pow(2, (LOW + k - 69) / 12) / (SR / 4096); return [Math.round(f * .974), Math.round(f * 1.027)]; });

  function measure(s, t, x) {
    // carry on from the part before when this one follows it, so nothing is lost where they meet
    const gap = s.hold ? Math.round((t - s.t0) * SR) - s.hold.length : NaN;
    if (Math.abs(gap) < 1200) {
      const o = new Float32Array(s.hold.length + gap + x.length); o.set(gap < 0 ? s.hold.subarray(0, s.hold.length + gap) : s.hold); o.set(x, s.hold.length + gap);
      const a = s.hold[s.hold.length - 1]; for (let i = 0; i < gap; i++) o[s.hold.length + i] = a + (x[0] - a) * (i + 1) / (gap + 1);
      s.hold = o;
    } else { s.hold = new Float32Array(PAD + x.length); s.hold.set(x, PAD); s.t0 = t - PAD / SR; }
    const h = s.hold; let f = Math.ceil((s.t0 + PAD / SR) * 50 - 1e-6); if (f % 2) f++;   // frame number: 50 a second, notes on the even ones
    const n = Math.floor(((s.t0 + (h.length - PAD) / SR) * 50 - f) / 2) * 2; if (n < 2) return;
    let b = '', m = '', c = 0;
    for (let i = 0; i < n; i++) {
      c = Math.round(((f + i) / 50 - s.t0) * SR); if (c - PAD < 0) c = PAD; if (c + PAD > h.length) c = h.length - PAD;
      let g = quick(h, c - 512); for (const [p, q] of span) { let e = 0; for (let k = p; k < q; k++) e += g[k] * g[k]; b += String.fromCharCode(level(e)); }
      if (i % 2 === 0) { g = fine(h, c - PAD); for (const [p, q] of note) { let e = 0; for (let k = p; k <= q; k++) if (g[k] > e) e = g[k]; m += String.fromCharCode(level(e * e)); } }
    }
    const cut = Math.max(0, Math.round(((f + n) / 50 - s.t0) * SR) - PAD); s.hold = h.slice(cut); s.t0 += cut / SR;
    if (s.id) post({ event: 'music', id: s.id, d: s.dur, f, n, b, m });
  }
  return measure;
};
