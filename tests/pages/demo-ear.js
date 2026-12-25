'use strict';
// test only: what the hidden page would have measured, made up (120 beats a minute, a chorus from 30 s to 50 s)
setInterval(() => { const t = current(); if (!t || OrbitEar.song(t.id)) return; const n = 50 * Math.min(200, t.duration); let b = '', m = '';
  for (let i = 0; i < n; i++) { const s = i / 50, big = s % 60 > 30 && s % 60 < 50 ? 30 : 0, k = Math.exp(-(s % .5) * 14), sn = Math.exp(-((s + .5) % 1) * 18); for (let q = 0; q < 24; q++) b += String.fromCharCode(110 + big + (q < 4 ? 70 * k : q > 8 ? 60 * sn : 20 * k) + (i * 7 + q * 13) % 9 | 0); if (!(i & 1)) for (let q = 0; q < 49; q++) m += String.fromCharCode(60 + (q === (s * 4 | 0) * 5 % 40 + 4 ? 120 * Math.exp(-(s % .25) * 9) : 0) | 0); }
  OrbitEar.hear({ event: 'music', id: t.id, d: t.duration, f: 0, n, b, m }); }, 400);
