'use strict';
// Orbit for iPhone, the land in the full player (approved 2026-12-24: Shade, and Stack with Prompt, Flash and Slam).
// While someone sings: seven ridges of mountains, always the same mountains, which move with the music and fall into shadow right
// behind the letters. In a long part without singing every instrument has a ridge of its own that moves its own way; Orbit types
// voice.sleep(), counts down, and three rings slam onto the planet on the beat before the singing comes back.
// One number, OrbitEar.force(), scales all of it without steps. Without readings of the sound the land only sways: no made-up hits.
// Everything is drawn from the place in the song into two small sheets of pixels (3 points each): the sky with the planet, and the
// ridges. words-term.js puts the letters over them and, in rap, a wall of letters between them.
(() => {
  const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), mix = (a, b, k) => a + (b - a) * k, ease = k => (k = clamp(k), k * k * (3 - 2 * k)), rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1, span = (t, a, b) => clamp((t - a) / (b - a)), gs = (x, w) => { const q = x * x / (2 * w * w); return q > 9 ? 0 : Math.exp(-q); };
  const still = window.OrbitStill;

  // ---- pixels. A colour is one number; dots() gives a colour laid down as a pattern
  const rgb = (r, g, b) => (255 << 24 | b << 16 | g << 8 | r), of = c => rgb(...c.map(Math.round)), blend = (a, b, k) => rgb(mix(a & 255, b & 255, k) | 0, mix(a >> 8 & 255, b >> 8 & 255, k) | 0, mix(a >> 16 & 255, b >> 16 & 255, k) | 0);
  const INK = rgb(13, 13, 12), BONE = rgb(243, 239, 230), GREY = rgb(143, 139, 129), VINYL = rgb(36, 34, 31), GROOVE = rgb(59, 56, 51);
  const B8 = (() => { let m = [[0]]; for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => m[y % n][x % n] * 4 + [[0, 2], [3, 1]][y / n | 0][x / n | 0])); return Uint8Array.from(m.flat()); })(), bay = (x, y) => B8[(y & 7) << 3 | x & 7] / 64;
  const kept = new Map(), dots = (c, level) => { const l = Math.round(clamp(level) * 16); if (l === 16) return c; if (!l) return null; const k = c * 17 + l; let p = kept.get(k); if (!p) { if (kept.size > 3000) kept.clear(); kept.set(k, p = { c, l: l * 4 }); } return p; };
  class Sheet {
    constructor(w, h) { this.W = w; this.H = h; this.im = new ImageData(w, h); this.d = new Int32Array(this.im.data.buffer); this.paint = INK; }
    rect(x, y, w, h) {
      const f = this.paint; if (f === null) return; const { W, H, d } = this; let x1 = x + w, y1 = y + h; if (x < 0) x = 0; if (y < 0) y = 0; if (x1 > W) x1 = W; if (y1 > H) y1 = H;
      if (typeof f === 'number') for (; y < y1; y++) for (let i = y * W + x, e = y * W + x1; i < e; i++) d[i] = f; else for (; y < y1; y++) { const r = (y & 7) << 3; for (let q = x; q < x1; q++) if (B8[r | q & 7] < f.l) d[y * W + q] = f.c; }
    }
    dot(x, y, c) { if (x >= 0 && y >= 0 && x < this.W && y < this.H) this.d[y * this.W + x] = c; }
  }
  const R = Math.round, box = (g, c, x, y, w, h) => { g.paint = c; g.rect(R(x), R(y), Math.max(1, R(w)), Math.max(1, R(h))); };
  function line(g, c, x0, y0, x1, y1, w = 1) { x0 = R(x0); y0 = R(y0); x1 = R(x1); y1 = R(y1); g.paint = c; const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) g.rect(R(x0 + (x1 - x0) * i / n) - (w >> 1), R(y0 + (y1 - y0) * i / n) - (w >> 1), w, w); }
  function disc(g, c, x, y, r) { x = R(x); y = R(y); g.paint = c; for (let j = -R(r); j <= r; j++) { const w = R(r * Math.sqrt(Math.max(0, 1 - (j * j) / ((r + .4) * (r + .4))))); g.rect(x - w, y + j, w * 2 + 1, 1); } }
  function ring(g, c, x, y, r, w = 1) { g.paint = c; const n = Math.max(16, Math.ceil(r * 7)); for (let i = 0; i < n; i++) { const a = i / n * TAU; g.rect(R(x + Math.cos(a) * r), R(y + Math.sin(a) * r), w, w); } }
  // a solid flat ring from r0 out to r1, with notches cut in it, turned by a
  function band(g, c, x, y, r0, r1, notch = 0, a = 0) {
    if (r1 <= 0 || c === null) return; r0 = Math.max(0, r0); g.paint = c; for (let Y = Math.max(0, Math.ceil(y - r1)); Y <= Math.min(g.H - 1, y + r1); Y++) { const q = Y - y, o = Math.sqrt(Math.max(0, r1 * r1 - q * q)), i = Math.abs(q) < r0 ? Math.sqrt(r0 * r0 - q * q) : 0; if (i) { g.rect(R(x - o), Y, Math.max(0, R(x - i) - R(x - o)), 1); g.rect(R(x + i), Y, Math.max(0, R(x + o) - R(x + i)), 1); } else g.rect(R(x - o), Y, R(x + o) - R(x - o), 1); }
    for (let n = 0; n < notch; n++) { const q = a + n / notch * TAU; line(g, INK, x + Math.cos(q) * (r0 + 2), y + Math.sin(q) * (r0 + 2), x + Math.cos(q) * (r1 - 2), y + Math.sin(q) * (r1 - 2), 2); }
  }
  // the record with a ring that Orbit's picture always has; the cover is its label
  function planet(g, S, x, y, r) {
    const tilt = front => { const n = Math.ceil(r * 14); for (let i = 0; i < n; i++) { const a = i / n * TAU, s = Math.sin(a); if ((s > 0) !== front) continue; const X = Math.cos(a) * r * 1.72, Y = s * r * .5, px = R(x + X * .95 + Y * .3), py = R(y + Y * .95 - X * .3); g.dot(px, py, front ? BONE : GREY); if (r > 12) g.dot(px, py + 1, GREY); } };
    tilt(false); disc(g, BONE, x, y, r + 1); disc(g, VINYL, x, y, r - 1); for (let q = r * .5; q < r - 2; q += Math.max(2.4, r / 9)) ring(g, GROOVE, x, y, q);
    const a = S.t * 1.2; for (const s of [0, Math.PI]) for (let q = r * .45; q < r - 2; q++) for (let i = -.32; i < .32; i += .9 / q) { const X = R(x + Math.cos(a + s + i) * q), Y = R(y + Math.sin(a + s + i) * q); if (bay(X, Y) < .625 * (1 - Math.abs(i) / .32)) g.dot(X, Y, GREY); }
    const l = r * .42, C = S.cover, n = 96; for (let j = -R(l); j <= l; j++) { const w = R(Math.sqrt(Math.max(0, l * l - j * j))); for (let i = -w; i <= w; i++) g.dot(R(x) + i, R(y) + j, C[Math.min(n - 1, ((j + l) / (2 * l + 1) * n) | 0) * n + Math.min(n - 1, Math.max(0, ((i + l) / (2 * l + 1) * n) | 0))]); } disc(g, INK, x, y, Math.max(1, r / 16)); tilt(true);
  }
  const halo = (g, c, x, y, r, l) => { for (let q = 4; q > 0; q--) disc(g, dots(c, l * (1.15 - q / 4)), x, y, r * (1 + q * .22)); };
  const stars = (g, S) => { for (let i = 0; i < 70; i++) { const l = .35 + .4 * rnd(i + 7) + .25 * Math.sin(S.t * 1.3 + i); box(g, blend(INK, BONE, clamp(l)), rnd(i) * S.W, rnd(i + 99) * S.H * .6, rnd(i + 3) > .93 ? 2 : 1, 1); } };

  // ---- what is heard. The 49 notes of the readings (song-ear.js), 12.5 rows a second, each against the loudest around it, rounded off
  // so notes make hills and not needles. Worked out row by row when it is needed
  const G = [1, .8, .42, .14], tables = new WeakMap();
  function heardIn(s) {
    let T = tables.get(s); if (T && T.version === s.version) return T; const n = s.has.length >> 2, tops = new Float32Array(n).fill(-1), rows = new Float32Array(n * 49), done = new Uint8Array(n);
    const top = j => { if (tops[j] < 0) { let m = 0; for (let k = j * 98, e = k + 49; k < e; k++) if (s.m[k] > m) m = s.m[k]; tops[j] = m; } return tops[j]; };
    const row = j => { if (done[j]) return; done[j] = 1; if (!s.has[j * 4]) return; let t = 0; for (let q = Math.max(0, j - 6); q < Math.min(n, j + 7); q++) t = Math.max(t, top(q)); const loud = clamp((t - (s.top - 96)) / 40); if (!loud) return; const v = new Float32Array(49), a = j * 98; for (let k = 0; k < 49; k++) v[k] = Math.max(0, clamp(1 - (t - Math.max(s.m[a + k], s.m[a + 49 + k] || 0)) / 57.6) - .3) * 1.43 * loud; for (let k = 0; k < 49; k++) { let m = 0; for (let q = -3; q < 4; q++) if (k + q >= 0 && k + q < 49) m = Math.max(m, v[k + q] * G[q < 0 ? -q : q]); rows[j * 49 + k] = m; } };
    const cell = (j, k) => { if (j < 0 || j >= n) return 0; row(j); return rows[j * 49 + k]; };
    T = { version: s.version, cell, at(t, u) { const q = Math.max(0, t * 12.5), j = q | 0, x = clamp(u) * 48, k = Math.min(47, x | 0), e = x - k, f = q - j; return mix(mix(cell(j, k), cell(j, k + 1), e), mix(cell(j + 1, k), cell(j + 1, k + 1), e), f); } }; tables.set(s, T); return T;
  }

  // ---- the mountains
  const HILLS = Array.from({ length: 7 }, (_, i) => Array.from({ length: 9 }, (_, j) => [rnd(i * 31 + j * 7), .02 + .05 * rnd(i * 17 + j * 5 + 2), (.35 + .65 * rnd(i * 13 + j * 3 + 4)) * (1.25 - i * .09)]));
  const hill = (i, u) => { let v = 0; for (const [c, w, h] of HILLS[i]) { const d = (u - c) / w; v = Math.max(v, h * Math.exp(-d * d * .5)); } return v + .06 * Math.sin(u * 60 + i * 5); }, N = 7;
  const tints = S => [BONE, S.A, blend(S.A, S.B, .5), S.B, BONE, S.A, rgb(161, 157, 147)];
  // what the music adds to a ridge: high notes at the back, chords in the middle, bass in front; a drum hit runs outwards through all
  // of them from under the planet
  function react(S, i, x) {
    if (!S.s) return 0; const u = x / S.W; let v = 0; if (i < 5) v += .62 * Math.pow(S.hear(S.t - i * .045, mix([.55, .42, .3, .16, .06][i], [1, .86, .72, .56, .42][i], u)), 1.4);
    if (i > 3) v += [.22, .5, .6][i - 4] * S.low * (.55 + .45 * Math.sin(u * 7 + i * 2 - S.t * 3)); for (const h of S.beats) { const a = S.t - h.t - i * .03; if (a < 0 || a > .9) continue; const d = (Math.abs(x - S.sun[0]) - 6 - a * 130) / 9; if (d < 3 && d > -3) v += .5 * h.v * Math.exp(-d * d - a * 2.6); }
    return v * S.k * Math.min(1, u * 9, (1 - u) * 9);
  }
  const base = (S, i) => S.H * mix(S.first, .878, i / 6);
  // one ridge, and light under its top edge where its part of the music is loud. y: its height at x
  function range(g, S, i, y, add, line) {
    const own = S.tints[i], c = line > .9 ? BONE : i > 1 ? blend(own, INK, .22) : own, under = blend(INK, own, .55), edge = i < 3 && S.snare > .25 ? blend(c, BONE, Math.min(.8, S.snare)) : c, { W, H } = S, d = g.d; let was = null;
    for (let x = 0; x < W; x++) {
      const v = R(y(x)), a = was == null ? v : Math.min(v, was + (v > was ? 1 : 0)), b = was == null ? v : Math.max(v, was - (v < was ? 1 : 0)), l = Math.max(0, add[x] - .08), deep = line > .3 ? 0 : 9 + l * 16;
      if (line < .3) for (let q = Math.max(0, v); q < H; q++) d[q * W + x] = INK; for (let q = 1; q < deep; q++) if (v + q < H && v + q >= 0 && (1 - q / deep) * (.44 + .56 * l) > bay(x, v + q)) d[(v + q) * W + x] = under; for (let q = Math.max(0, a); q <= b && q < H; q++) d[q * W + x] = edge; was = v;
    }
  }
  // Shade: right behind the letters the land falls into shadow. mask: the letters as pixels (words-term.js)
  function hug(g, S, m) {
    if (!m || !m.d || m.W !== S.W || m.H !== S.H) return; const { W, H } = S, n = W * H;
    if (!m.soft) { const D = new Int16Array(n), near = 2, soft = 9, o = m.soft = new Uint8Array(n); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = y * W + x; D[j] = m.d[j] ? 0 : Math.min(x ? D[j - 1] + 1 : 999, y ? D[j - W] + 1 : 999); } for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const j = y * W + x; D[j] = Math.min(D[j], x < W - 1 ? D[j + 1] + 1 : 999, y < H - 1 ? D[j + W] + 1 : 999); const v = clamp(1 - (D[j] - near) / soft) * .94; if (v > B8[(y & 7) << 3 | x & 7] / 64 + .01) o[j] = 1; } }
    const o = m.soft, d = g.d; for (let j = 0; j < n; j++) if (o[j]) d[j] = INK;
  }
  // the light on the horizon: the sound itself, bass on the left, low and dim
  function horizon(g, S, at, k) { if (k <= .02) return; const { W, H } = S, h = R(H * at), c = blend(INK, S.A, .6); for (let x = 0; x < W; x += 3) { const u = x / W, v = clamp(.42 + .75 * S.k * Math.max(S.hear(S.t, u), S.hear(S.t - .12, u) * .75, S.low * gs(u - .08, .07))), up = H * .46 * v * k; for (let i = 0; i < 4; i++) { g.paint = dots(c, .85 - i * .2); g.rect(x, R(h - up * (i + 1) / 4), 2, Math.ceil(up / 4)); } } }
  // high notes light a star over the place they have in the sound
  function sparks(g, S) { if (!S.s) return; for (const n of S.s.between('notes', S.t - .8, S.t)) { const m = 45 + n.n * 48, a = S.t - n.t; if (m < 66) continue; const x = R(S.W * (.06 + .88 * (m - 66) / 27)), y = R(S.H * (S.first * .72 - .22 * rnd(m * 3.1 + Math.floor(n.t * 7)))), z = R((a < .12 ? 3 : 2) * (1 - a / .8) * n.v * (.5 + S.k * .6)); g.dot(x, y, BONE); for (let q = 1; q <= z; q++) for (const [i, j] of [[q, 0], [-q, 0], [0, q], [0, -q]]) g.dot(x + i, y + j, q === z ? S.A : BONE); } }

  // ---- the instruments: how each kind moves its ridge. D is one kind at one moment: L how loud, P how high it plays in its own range,
  // hits its struck notes [{ age, p, v }]. y(): the height along the ridge, u 0 to 1. extra(): what comes off it. n: its name
  const tri = v => 1 - Math.abs((v % 1 + 1) % 1 * 2 - 1), struck = (D, w, fall) => u => { let y = 0; for (const h of D.hits) y += h.v * gs(u - .06 - .88 * h.p, w) * Math.exp(-h.age / fall); return Math.min(1.15, y); };
  const along = (S, X, f) => { for (let x = X(0) | 0; x < X(1); x++) f(x, (x - X(0)) / (X(1) - X(0))); };
  const FAMILY = {
    wind: { n: 'flute', c: 0, lo: 79, hi: 93, y: (D, u, t) => D.L * .22 * Math.sin(u * 26 - t * 9), extra(g, S, D, X, Y, h) { for (let k = 0; k < 2; k++) along(S, X, (x, u) => { const e = Math.sin(u * Math.PI); if (D.L * e < .12 || (x + k * 3) % 9 > 6) return; g.dot(x, R(Y(u) - h * (.35 + .5 * D.P) * D.L - k * 3 + Math.sin(u * 17 - S.t * 7 + k) * h * .16 * e), k ? S.A : BONE); }); } },
    bells: { n: 'bells', c: 1, lo: 74, hi: 93, y: (D, u) => struck(D, .016, .16)(u), extra(g, S, D, X, Y, h) { for (const q of D.hits) { const l = clamp(1.1 - q.age / 1.1), x = R(X(.06 + .88 * q.p)), y = R(Y(.06 + .88 * q.p) - h * .5 - 5 - q.age * 9), r = R(1 + 3 * l * (q.age < .12 ? 1.5 : 1)); if (l < .1) continue; for (let i = -r; i <= r; i++) { g.dot(x + i, y, S.B); g.dot(x, y + i, S.B); } g.dot(x, y, BONE); } } },
    bowed: { n: 'strings', c: 2, lo: 67, hi: 84, y: (D, u, t) => D.L * (.42 + .3 * Math.sin(u * 5.2 + t * .9 + D.P * 2) + .28 * D.P) * Math.sin(u * Math.PI) ** .5 + D.L * .03 * Math.sin(u * 90 + t * 34), extra(g, S, D, X, Y, h) { if (D.L < .1) return; const bow = .5 + .5 * Math.sin(S.t * 1.7); for (let k = 1; k < 5; k++) along(S, X, (x, u) => { const near = gs(u - bow, .13); if (near * 1.2 + .28 > bay(x, k * 3)) g.dot(x, R(Y(u) + k * Math.max(2, h * .1) * (.5 + D.L * .5)), near > .5 ? BONE : S.B); }); } },
    brass: { n: 'brass', c: 1, lo: 57, hi: 67, y: (D, u) => { const q = Math.abs(u - .5), a = .17 + .1 * D.L; return D.L > .1 ? D.L * (q < a ? 1 : q < a + .05 ? .62 : q < a + .1 ? .28 : 0) : 0; }, extra(g, S, D, X, Y, h) { if (D.L < .3) return; const w = X(1) - X(0), x0 = X(.5), y0 = Y(.5); for (let i = -3; i <= 3; i++) { const L = h * (.5 + .7 * D.L), a = i * .3; for (let q = 3; q < L; q++) if (D.L * (1 - q / L) * 1.3 > bay(i + 3, q)) g.dot(R(x0 + i * w * .05 + Math.sin(a) * q), R(y0 - 2 - Math.cos(a) * q), q < L * .45 ? BONE : S.A); } g.paint = dots(S.A, .75); const a = .17 + .1 * D.L; g.rect(R(X(.5 - a)), R(y0 + 1), R(w * a * 2), Math.max(1, R(h * D.L * .8))); } },
    reed: { n: 'sax', c: 3, lo: 64, hi: 80, y: (D, u, t) => { const v = u * 2.6 - t * .55 + D.P * .8, s = (v % 1 + 1) % 1; return D.L * (.25 + .75 * Math.pow(s, 2.2) * (1 - gs(s - 1, .05))) * Math.sin(u * Math.PI) ** .4; }, extra(g, S, D, X, Y, h) { for (let i = 0; i < 34; i++) { const q = (S.t * .5 + rnd(i)) % 1, u = .12 + .76 * rnd(i + 40); if (D.L * (1 - q) < .15) continue; box(g, q < .4 ? BONE : S.B, X(u) + Math.sin(q * 7 + i) * 5 * q, Y(u) - q * h * 1.2, q < .3 ? 2 : 1, 1); } } },
    choir: { n: 'choir', c: 0, lo: 52, hi: 67, y: (D, u, t) => D.L * (.5 + .4 * tri(u * 4 + t * .12)), extra(g, S, D, X, Y, h) { if (D.L < .1) return; for (let k = 1; k < 4; k++) along(S, X, (x, u) => { const e = Math.min(1, u * 8, (1 - u) * 8); g.dot(x, R(Y(u) + e * k * h * (.13 + .17 * D.L) * (.6 + .4 * tri(u * 4 + S.t * .12 + k * .25))), k === 1 ? S.A : k === 2 ? S.B : BONE); }); } },
    organ: { n: 'organ', c: 2, lo: 52, hi: 67, y: (D, u) => { const k = Math.floor(u * 14), m = k < 7 ? k : 13 - k; return D.L > .08 ? (.2 + .11 * m) * (.55 + .45 * R(D.L * 4) / 4) * (.8 + .2 * rnd(k + R(D.P * 5))) : 0; }, extra(g, S, D, X, Y, h) { if (D.L < .1) return; for (let k = 0; k < 14; k++) { const x = X(k / 14), y = Y((k + .5) / 14), w = X(1 / 14) - X(0); box(g, S.B, x, y, 1, h * .9 * D.L); if (w > 4) box(g, INK, x + w * .3, y + 3, w * .4, 2); } } },
    keys: { n: 'keys', c: 0, lo: 45, hi: 93, y: (D, u) => struck(D, .035, .3)(u), extra(g, S, D, X, Y, h) { for (const q of D.hits) { if (q.age > .7) continue; const u = .06 + .88 * q.p, x = X(u), y = Y(u), e = q.v * (1 - q.age / .7); for (let k = 0; k < 4; k++) box(g, dots(k < 1 ? BONE : S.A, e * (1 - k * .22)), x - 1, y - (k + 1) * h * .3, 3, h * .3 + 1); box(g, BONE, x - 1, y - q.age * h * 3 - 2, 2, 2); } } },
    synth: { n: 'synth', c: 1, lo: 57, hi: 76, y: (D, u, t) => { const k = Math.floor(u * 18 + t * 13.33); return D.L * ((k & 1) ? .15 : .45 + .55 * rnd((k % 8 + 8) % 8 * 3 + 1)); }, extra(g, S, D, X, Y, h) { if (D.L > .2) for (let i = 0; i < 18; i++) { const u = (i + .5 - (S.t * 13.33 % 1)) / 18; if (u >= 0) box(g, dots(S.A, .5 * D.L), X(u) - 1, Y(u) + 2, 3, h * .5); } } },
    plucked: { n: 'guitar', c: 3, lo: 52, hi: 76, y: (D, u, t) => { let y = 0; for (const h of D.hits.slice(-2)) y += h.v * Math.sin(Math.PI * u) * Math.sin(Math.PI * u * (2 + R(h.p * 3))) * Math.cos(t * 46 + h.p * 9) * Math.exp(-h.age / .4) * .75; return clamp(y, -.9, .9); }, extra(g, S, D, X, Y) { const h = D.hits[D.hits.length - 1]; along(S, X, (x, u) => { const y = R(Y(u) + 1); g.dot(x, y, h && h.age < .5 ? BONE : INK); }); if (h && h.age < .3) { const u = .2 + .6 * h.p; for (let i = 0; i < 6; i++) box(g, S.A, X(u) + (rnd(i) - .5) * h.age * 60, Y(u) - rnd(i + 5) * h.age * 50, 2, 2); } } },
    hand: { n: 'hand drums', c: 2, y: (D, u) => { let y = 0; for (const h of D.hits) y += h.v * .55 * gs(u - .15 - .7 * h.p, .06) * Math.exp(-h.age / .09); return Math.min(1, y); }, extra(g, S, D, X, Y, h) { for (let i = 0; i < 46; i++) { const u = (i + rnd(i)) / 46; let up = 0; for (const q of D.hits) { const a = q.age * 2.6 - Math.abs(u - .15 - .7 * q.p) * .25; if (a > 0 && a < 1) up = Math.max(up, Math.sin(a * Math.PI) * q.v * (.4 + .6 * rnd(i + 3)) * gs(u - .15 - .7 * q.p, .25)); } box(g, up > .3 ? BONE : S.B, X(u), Y(u) - 2 - up * h * .9, up > .1 ? 2 : 1, up > .1 ? 2 : 1); } } },
    drums: { n: 'drums', c: 1, y: (D, u) => { let y = 0; for (const h of D.hits) { const q = Math.abs(u - .5) - h.age * .95; y += h.v * (h.k ? 1 : .6) * (gs(q, .028) - .45 * gs(q + .06, .025)) * Math.exp(-h.age * 1.9); } return clamp(y, -.6, 1.1); }, extra() {} },
    bass: { n: 'bass', c: 0, y: (D, u, t) => D.L * (.5 + .5 * Math.sin(u * 7 - t * 3.4)) * .95, extra(g, S, D, X, Y, h) { along(S, X, (x, u) => { const y = R(Y(u)); g.dot(x, y + 1, BONE); g.paint = dots(S.A, .7 * D.L); g.rect(x, y + 2, 1, Math.max(1, R(h * .5 * D.L))); }); } },
  };
  const ORDER = ['wind', 'bells', 'bowed', 'brass', 'reed', 'choir', 'organ', 'keys', 'synth', 'plucked', 'hand', 'drums', 'bass'];

  // Which instruments play between a and b, and how each one moves. Drums, bass and struck notes are found in the readings themselves.
  // Which instrument it is comes from the phone's own recogniser (SongEar.swift, tags); a name is only typed when that is sure.
  function players(s, a, b) {
    const H = heardIn(s), len = Math.max(1, b - a), n0 = Math.max(0, a * 12.5 | 0), n1 = Math.min((s.has.length >> 2) - 1, Math.ceil(b * 12.5)), n = Math.max(2, n1 - n0), out = [];
    const curve = (lo, hi) => { const L = new Float32Array(n), P = new Float32Array(n); let l = 0, p = .5; for (let j = 0; j < n; j++) { let v = 0, x = 0, y = 0; for (let m = lo; m <= hi; m++) { const c = H.cell(n0 + j, m - 45); v = Math.max(v, c); x += c ** 3 * (m - lo) / (hi - lo); y += c ** 3; } l += (v - l) * (v > l ? .7 : .35); if (y > .02) p += (x / y - p) * .45; L[j] = l; P[j] = p; } const S = [...L].sort((x, y) => x - y), mean = S.reduce((x, y) => x + y, 0) / n, top = Math.max(.2, S[S.length * .85 | 0]); for (let j = 0; j < n; j++) L[j] = Math.min(1, L[j] / top); return { L, P, mean }; };
    const get = A => t => { const i = clamp(t * 12.5 - n0, 0, n - 1.001), k = i | 0; return mix(A[k], A[Math.min(n - 1, k + 1)], i - k); }, near = (l, t) => l.filter(h => h.t <= t && h.t > t - 1.2);
    // when it is first and last heard: a run of loud moments, or hits
    const spanOf = (L, hits) => { if (hits) { const h = hits.filter((x, i) => hits[i + 1] ? hits[i + 1].t - x.t < 3 : i); return h.length ? [h[0].t, hits[hits.length - 1].t + .8] : [a, b]; } let f = 0, z = n - 1; while (f < n - 4 && !(L[f] > .3 && L[f + 3] > .3)) f++; while (z > 4 && !(L[z] > .3 && L[z - 3] > .3)) z--; return [(n0 + f) / 12.5, (n0 + z) / 12.5]; };
    const put = (k, name, sure, F = FAMILY[k]) => {
      let L = null, P = null, hits = null, on; if (k === 'drums' || k === 'hand') { let last = -9; hits = [...s.between('kicks', a, b).map(e => ({ ...e, k: true })), ...s.between('snares', a, b).filter(e => e.t - last > .3 && (last = e.t)).map(e => ({ ...e, k: false }))].sort((x, y) => x.t - y.t).map((e, i) => ({ t: e.t, v: e.v, k: e.k, p: k === 'hand' ? rnd(i + 2) : .5 })); on = spanOf(null, hits); }
      else if (k === 'bass') { L = new Float32Array(n); for (let j = 0; j < n; j++) L[j] = s.bass((n0 + j) / 12.5); on = spanOf(L); }
      else { const c = curve(F.lo, F.hi); L = c.L; P = c.P; const own = s.between('notes', a, b).map(e => ({ t: e.t, m: 45 + e.n * 48, v: .6 + .4 * e.v })).filter(e => e.m >= F.lo && e.m <= F.hi).map(e => ({ t: e.t, v: e.v, p: (e.m - F.lo) / (F.hi - F.lo) })); hits = own; on = 'keys bells plucked'.includes(k) && own.length ? spanOf(null, own) : spanOf(L); }
      const lv = L ? get(L) : () => 0, pt = P ? get(P) : () => .5; out.push({ k, name, sure, on, at: (t, soft) => { const h = hits ? near(hits, t).map(e => ({ ...e, age: t - e.t, v: e.v * soft })) : [], l = lv(t); let r = 0; if (L) for (let q = -.8; q <= .8; q += .4) r += lv(t + q) / 5; return { k, name, w: 1, L: l * mix(.6, 1, soft), P: pt(t), hits: h, room: .7 + .8 * (h.length && !l ? .5 : r) }; } });
    };
    const drums = (s.between('kicks', a, b).length + s.between('snares', a, b).length) / len, struckN = s.between('notes', a, b).length / len, tags = (s.tags || []).filter(q => q[0] >= a - 1.6 && q[0] <= b), score = {}; for (const q of tags) for (const [id, v] of q[1]) { const k = KINDOF[id]; if (k) { const e = (score[k] ??= { all: 0, best: 0, id }); if (v > e.best) { e.best = v; e.id = id; } e.all += v / tags.length; } }
    const said = Object.entries(score).filter(([k, e]) => e.best > .3 && !'drums bass'.includes(k)).sort((x, y) => y[1].all - x[1].all).slice(0, 3); for (const [k, e] of said) put(k, e.best > .6 ? NAMEOF[e.id] || FAMILY[k].n : '', e.best > .6);
    if (!said.length || said.length < 2 && struckN > .8 && !score.keys) { if (struckN > .7) put('keys', 'melody', true); if (out.length < 2) put('bowed', 'chords', true); }
    if (drums > .4) put('drums', 'drums', true); let low = 0; for (let t = a; t < b; t += .25) low += s.bass(t) * .25 / len; if (low > .22) put('bass', 'bass', true);
    return out.sort((x, y) => ORDER.indexOf(x.k) - ORDER.indexOf(y.k));
  }
  // Apple's names for what it recognises, and which ridge each belongs to
  const KINDOF = {}, NAMEOF = {}; for (const [k, l] of Object.entries({
    wind: 'flute piccolo oboe bagpipes didgeridoo wind_instrument', bells: 'bell chime glockenspiel marimba_xylophone vibraphone mallet_percussion harp steelpan tubular_bells celesta music_box', bowed: 'bowed_string_instrument violin_fiddle cello double_bass string_section viola orchestra', brass: 'brass_instrument trumpet trombone french_horn tuba', reed: 'saxophone clarinet harmonica bassoon', choir: 'choir_singing choir humming',
    organ: 'organ electronic_organ hammond_organ accordion', keys: 'piano electric_piano keyboard_musical harpsichord', synth: 'synthesizer sampler theremin', plucked: 'guitar acoustic_guitar electric_guitar guitar_strum guitar_tapping steel_guitar_slide_guitar banjo mandolin ukulele sitar zither plucked_string_instrument', hand: 'tabla tambourine maraca bongo conga clapping rattle_instrument', drums: 'drum_kit drum snare_drum bass_drum hi_hat cymbal timpani percussion', bass: 'bass_guitar',
  })) for (const id of l.split(' ')) KINDOF[id] = k;
  Object.assign(NAMEOF, { piano: 'piano', electric_piano: 'e-piano', harp: 'harp', violin_fiddle: 'violin', cello: 'cello', trumpet: 'trumpet', trombone: 'trombone', saxophone: 'sax', clarinet: 'clarinet', harmonica: 'harmonica', accordion: 'accordion', banjo: 'banjo', mandolin: 'mandolin', ukulele: 'ukulele', sitar: 'sitar', electric_guitar: 'e-guitar', flute: 'flute', marimba_xylophone: 'marimba', vibraphone: 'vibraphone', steelpan: 'steelpan', orchestra: 'orchestra', bagpipes: 'bagpipes', tabla: 'tabla' });

  // ---- the parts without singing. B: the one we are in (words-term.js finds them). kind: in, mid, out, or all (a song nobody sings in).
  // c0: the singing stops, t0: the instruments are in, c1: the count starts, t1: the singing is back
  let B = null; const LINE = () => B.line, inn = t => B.kind !== 'out' && B.kind !== 'all' && t < (B.t0 + B.c1) / 2;
  window.OrbitBreak = (kind, from, to, beat) => { const b = clamp(beat || .6, .42, .8), count = kind !== 'out' && kind !== 'all', c0 = kind === 'mid' ? from + .3 : from, t0 = kind === 'mid' ? c0 + 1.8 : c0, slam = count && to - from >= 4 * b + (kind === 'mid' ? 3 : 0); return { kind, c0, t0, t1: to, c1: slam ? to - 4 * b : to, beat: b, slam, line: .7, blows: slam ? [[to - 3 * b, .5], [to - 2 * b, .75], [to - b, 1], [to, 1.6]] : [] }; };
  const blow = t => { for (let i = B.blows.length - 1; i >= 0; i--) if (t >= B.blows[i][0]) return { age: t - B.blows[i][0], pow: B.blows[i][1], i }; return { age: 99, pow: 0, i: -1 }; };
  // where in it we are. K: 1 while the instruments have the picture; flat and con: how far the mountains have fallen into one line
  function state(t) {
    const q = t - B.t1, held = B.slam && t >= B.c1 && t < B.t1, left = Math.ceil((B.t1 - t) / B.beat - 1e-6), age = held ? (t - B.c1) % B.beat : 9; if (B.kind === 'all' || B.kind === 'out' && t >= B.c0 + .3) return { K: 1, flat: 1, con: 0, held: false, left, age };
    if (t >= B.t1) return { K: 0, flat: 1 - Math.exp(-q * 5.5) * Math.cos(q * 13), con: clamp(1 - q / .16), held: false, left: 0, age }; if (B.kind === 'in') return { K: 1, flat: 1, con: 0, held, left, age };
    const fall = ease(span(t, B.c0 - .02, B.c0 + .3)); return t < B.c0 + .3 ? { K: 0, flat: 1 - fall, con: fall, held: false, left, age } : { K: 1, flat: 1, con: 0, held, left, age };
  }
  // how much of an instrument's ridge is up: one after the other in a break, when it is heard in an intro, until it stops in an outro
  const GONE = .7;
  const gate = (S, p, i, n) => {
    const t = S.t, leave = B.slam ? 1 - ease(span(t, B.c1 + (n - 1 - i) * GONE / n, B.c1 + .3 + (n - 1 - i) * GONE / n)) : B.kind === 'out' || B.kind === 'all' ? 1 : 1 - ease(span(t, B.t1 - .5, B.t1)), come = B.kind === 'mid' || B.kind === 'out' ? ease(span(t, B.c0 + .35 + i * 1.45 / n, B.c0 + .6 + i * 1.45 / n)) : ease(span(t, p.on[0] - .05, p.on[0] + .3));
    return Math.min(come, leave) * (B.kind === 'out' || B.kind === 'all' ? 1 - ease(span(t, Math.min(p.on[1], B.t1 - 1.2), Math.min(p.on[1] + 1, B.t1 - .2))) : 1) * S.fresh;
  };
  const shade = (S, k) => [BONE, S.A, blend(S.A, S.B, .5), S.B][FAMILY[k].c], loud = f => (f.L ? f.L : clamp(Math.max(0, ...f.hits.map(h => h.v * Math.exp(-h.age / .3)))));
  function glowSky(g, S, a) { const { W, H, A, B: C } = S, h = R(H * S.hz), hot = blend(INK, A, .8), dim = blend(INK, A, .55), far = dots(blend(INK, A, .4), .22 * a); for (let x = 0; x < W; x += 3) { const u = x / W, v = clamp(.16 + .95 * mix(.55, 1, S.k) * Math.max(S.hear(S.t, u), S.hear(S.t - .12, u) * .75, S.low * gs(u - .08, .1)) + .1 * S.kick) * a, up = h * v; for (let i = 0; i < 6; i++) { g.paint = dots(i < 1 ? A : i < 4 ? hot : dim, .95 - i * .13); g.rect(x, R(h - up * (i + 1) / 6), 2, Math.ceil(up / 6)); } if (up > 6) box(g, C, x, h - up - 1, 2, 1); g.paint = far; g.rect(x, 0, 2, R(h - up - 2)); } }
  // the cover shows through the sky when a drum hits
  function veil(g, S, show) { if (show < .03) return; const { W, H } = S, z = Math.max(W, H), d = g.d, ox = (z - W) / 2, oy = (z - H) / 2, xs = Int32Array.from({ length: W }, (_, x) => (x + ox) / z * 96 | 0); for (let y = 0; y < H; y++) { const r = Math.min(95, (y + oy) / z * 96 | 0) * 96; for (let x = 0; x < W; x++) if (show > bay(x, y)) d[y * W + x] = S.cover[r + xs[x]]; } }
  // Stack: every instrument on its own ridge, with light on the ground under it
  function stack(g, S, fams) {
    const { W, H } = S, a = H * S.stackAt, b = H * S.end - 3, all = fams.reduce((s, f) => s + f.w * f.room, 0) || 1; let at = a; const rows = fams.map(f => { const h = (b - a) * f.w * f.room / all; at += h; return { f, y: at, h }; }).filter(r => r.f.w >= .03);
    if (!rows.length) return box(g, BONE, 0, H * S.lineAt, W, 1); const tall = mix(.5, 1, S.k);
    rows.forEach(({ f, y, h }, i) => {
      const F = FAMILY[f.k], big = Math.min(h * 1.6, H * .27) * f.w * tall, b0 = mix(H * S.lineAt, y, clamp(f.w * 1.5)), Y = u => b0 - F.y(f, clamp(u), S.t) * big * Math.min(1, u * 8, (1 - u) * 8), c = shade(S, f.k), next = Math.min(H, rows[i + 1] ? rows[i + 1].y + 2 : H), l = loud(f), deep = Math.max(9, next - Y(.5)), half = blend(INK, c, .5), d = g.d, ys = new Int32Array(W); let was = null;
      for (let x = 0; x < W; x++) { const v = ys[x] = R(Y(x / W)); for (let q = Math.max(0, v); q < H; q++) { const k = 1 - (q - v - 1) / (deep * 1.25), e = bay(x, q); d[q * W + x] = q > v && q < next + 2 && k * (.62 + .6 * l) * f.w > e ? k * (.3 + .6 * l) > e + .12 ? c : half : INK; } }
      for (let x = 0; x < W; x++) { const v = ys[x], p = was == null ? v : Math.min(v, was + (v > was ? 1 : 0)), q = was == null ? v : Math.max(v, was - (v < was ? 1 : 0)); for (let j = Math.max(0, p); j <= q && j < H; j++) d[j * W + x] = c; was = v; }
      if (big > 1.5) F.extra(g, S, f, u => u * W, Y, big); if (f.name && f.w > .3) S.labels.push([f.name, 2, y - 2, f.w]);
    });
  }

  // ---- Slam: four beats. The instruments leave and the rings fly in, then a ring slams onto the planet on each beat, every one
  // harder; the last one lets the singing back. S.f (0 to 1) takes it from rings that settle softly to all of it, without steps
  const heavy = (g, S, c, x, y, r, w, turn, hot) => { band(g, INK, x, y, r - 1, r + w + 1); band(g, c, x, y, r, r + w, 8, turn); band(g, hot ? BONE : blend(c, BONE, .55), x, y, r + w - 1, r + w); if (w > 5) band(g, blend(INK, c, .45), x, y, r + 2, r + 3); }, WIDE = 9, GAP = 17;
  function rings(g, S, n, age, x, y, r0) {
    const T = B.beat, F = S.f, cols = [S.A, S.B, BONE], b = blow(S.t), left = Math.min(3, n), done = 3 - left, lock = r0 + 2 + done * 5; if (n > 3 && age < T * .3) return;
    for (let i = left - 1; i >= 0; i--) {
      const id = done + i, rest = lock + 8 + i * GAP; let r = rest + (n > 3 ? 190 * (1 - ((age - T * .3) / (T * .7)) ** 2) : done ? (GAP + 5) * Math.exp(-age * 9) : 5 * F * Math.exp(-age * 12)), hot = false;
      if (n <= 3 && !i) { const q = age / T, from = mix(.15, .6, F), up = 7 * F; hot = q > .6 && F > .35; r = q < from ? r + up * ease((q - .1) / Math.max(.1, from - .1)) : mix(rest + up, lock, F > .98 ? ((q - from) / (1 - from)) ** 3 : mix(ease((q - from) / (1 - from)), clamp((q - from) / (1 - from)) ** 3, F)); if (hot) for (let j = 1; j < 5; j++) band(g, dots(cols[id], (.5 - j * .1) * F), x, y, r + WIDE + j * 4 - 4, r + WIDE + j * 4); }
      heavy(g, S, cols[id], x, y, r, WIDE, S.t * (id % 2 ? -.7 : .7) + id, hot);
    }
    for (let i = done - 1; i >= 0; i--) heavy(g, S, cols[i], x, y, r0 + 2 + i * 5, 5, 0, i === done - 1 && b.age < .12);
  }
  function wave(g, S, x, y, r0) { const b = blow(S.t); if (b.i < 0 || b.age > .8 || S.f < .1) return; const r = r0 + b.age * 330, w = (10 + 14 * b.pow) * Math.exp(-b.age * 2.4) * S.f; band(g, dots(b.i % 2 ? S.A : S.B, .75 * S.f * Math.exp(-b.age * 2)), x, y, r - w * 1.6, r); band(g, BONE, x, y, r, r + Math.max(1, w * .3)); }
  function bits(g, S, x, y, r, many = 46) { const b = blow(S.t), a = b.age; if (b.i < 0 || a > 1.1) return; const dark = blend(INK, S.A, .5), n = many * b.pow * S.f; for (let i = 0; i < n; i++) { const q = rnd(i + b.i * 91) * TAU, v = (60 + 190 * rnd(i * 3 + b.i)) * (.6 + .5 * b.pow) * (.4 + .6 * S.f), z = rnd(i * 7) > .7 ? 3 : 2; box(g, a > .7 && i % 2 ? dark : [BONE, S.A, S.B][i % 3], x + Math.cos(q) * (r + v * a), y + Math.sin(q) * (r + v * a) + 210 * a * a, z, z); } }
  function cracks(g, S, x, y, r) { const b = blow(S.t), many = R((4 + b.i * 4) * clamp((S.f - .3) / .6)); if (b.i < 0 || b.i > 2) return; for (let c = 0; c < many; c++) { const born = c < 4 ? 0 : c < 8 ? 1 : 2, far = (22 + 30 * (b.i - born) + 34 * rnd(c)) * (born === b.i ? ease(b.age / .09) : 1) * S.f; let a = c * 2.4 + rnd(c), X = x + Math.cos(a) * r, Y = y + Math.sin(a) * r; for (let d = 0, j = 0; d < far; d += 6, j++) { const A = a + (rnd(c * 17 + j) - .5) * 1.7, X1 = X + Math.cos(A) * 6, Y1 = Y + Math.sin(A) * 6; line(g, INK, X, Y + 1, X1, Y1 + 1, 3); line(g, b.age < .15 ? BONE : S.B, X, Y, X1, Y1, d < far * .4 ? 2 : 1); X = X1; Y = Y1; } } }
  // it goes quiet and dark while a ring winds up, so the blow is loud
  const hush = (g, S, n, age) => { const k = age / B.beat, q = n > 3 ? ease(k * 1.2) : ease((k - .2) * 2); g.paint = dots(INK, .6 * q * mix(.4, 1, S.f)); g.rect(0, 0, S.W, S.H); };
  function burst(g, S, x, y) { const a = S.t - B.t1; if (!B.slam || a < 0 || a > 1.1) return; const far = Math.hypot(S.W, S.H), F = S.f, r = far * (1 - Math.exp(-a * mix(2.2, 3.6, F))) * 1.05, w = 34 * mix(.25, 1, F) * Math.exp(-a * 2.6); band(g, dots(S.A, mix(.35, 1, F)), x, y, r - w, r); band(g, dots(S.B, .55 * F), x, y, r - w * .6, r); if (F > .3) band(g, BONE, x, y, r, r + 3 * F); band(g, dots(S.A, .5 * F * Math.exp(-a * 4)), x, y, r - w * 2, r - w); bits(g, S, x, y, S.R, 60); }
  // how far the whole picture is knocked, in points
  const shake = S => { const b = blow(S.t), k = b.pow * 15 * Math.exp(-b.age * 9) * clamp((S.f - .25) / .75) ** 1.5; return b.age > .5 || k < .5 ? '' : `translate(${R(k * Math.cos(b.age * 85 + b.i))}px,${R(k * Math.cos(b.age * 63))}px)`; };

  // ---- one picture. low: the sky and the planet, top: the ridges
  function picture(low, top, S, mask) {
    const { W, H, t } = S, C = B ? state(t) : { K: 0, flat: 1, con: 0 }, K = S.deaf ? 0 : C.K, flat = S.deaf ? 1 : C.flat, con = S.deaf ? 0 : C.con, mid = [.2 + .6 * S.px, S.sunY, S.R / W];
    top.d.fill(0); box(low, INK, 0, 0, W, H); const fill = !B || S.deaf ? 0 : t >= B.t1 ? 1 - ease(span(t, B.t1 - .1, B.t1 + .8)) : B.kind === 'mid' || B.kind === 'out' ? ease(span(t, B.c0 + .15, B.c0 + 1)) : 1, last = B && B.kind === 'out' ? 1 - ease(span(t, B.t1 - 1.6, B.t1 - .2)) : 1;
    let P = mid; const near = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
    if (fill > 0) {
      const on = ease(span(t, B.t0 - .5, B.t0 + .3)), off = B.slam ? ease(span(t, B.c1 - .1, B.c1 + .55)) : 0; S.hz = B.kind === 'mid' || B.kind === 'out' ? mix(S.lineAt, .5, on * (1 - off)) : mix(.5, S.lineAt, off); low.paint = dots(S.A, S.snare * .38 * K * clamp(flat) * (1 - con)); low.rect(0, 0, W, R(H * .6)); stars(low, S);
      const hits = S.beats.reduce((m, e) => Math.max(m, e.v * Math.exp(-(t - e.t) / .3) * 1.1), 0), bl = blow(t); veil(low, S, fill * last * .6 * Math.min(1, Math.max(bl.pow * Math.exp(-bl.age * 7) * 1.3 * S.f, hits * mix(.35, 1, S.f)))); glowSky(low, S, fill * last * S.fresh);
      // under the line the sky is mirrored, so the count is never on black
      const h = R(H * S.lineAt), dim = .45; for (let y = h; y < H; y++) { const from = 2 * h - y - 1; if (from < 0) break; for (let x = 0; x < W; x++) low.d[y * W + x] = bay(x, y) < dim ? INK : low.d[from * W + x]; }
      // beside the prompt it keeps to the right half, and still moves on with the song
      const side = [.68 + .15 * S.px, S.sunY, .13], play = B.kind === 'all' ? mid : side, hub = [.5, (S.head + S.end) / 2, .17];
      if (B.kind === 'mid' || B.kind === 'out') P = near(near(mid, side, ease(span(t, B.c0, B.c0 + .4))), play, ease(span(t, B.t0 + .6, B.t0 + 1.3))); else P = near(mid, play, B.kind === 'all' ? 1 : ease(span(t, B.c0, B.c0 + .8)));
      if (B.kind !== 'out' && B.kind !== 'all') { const k = B.slam ? ease(span(t, B.c1 - .1, B.c1 + .5)) : 0; if (k) P = near(P, hub, k); P = near(P, mid, ease(span(t, B.t1 + .1, B.t1 + .75))); }
    } else { if (S.aside) P = near(mid, [.68 + .15 * S.px, S.sunY, .13], S.aside); stars(low, S); horizon(low, S, S.first + .03, S.grow); sparks(low, S); }
    const x = P[0] * W, y = P[1] * H, r = P[2] * W * (1 + (fill ? .17 : .02 + .08 * S.k) * S.kick), count = K && C.held; S.sun = [x, y, r]; S.P = P[2] * W;
    if (K && !count) for (const e of S.beats) { const age = t - e.t; if (e.kick !== false && age < .8) for (let j = 0; j < 2; j++) { const q = r + 4 + age * 120 - j * 5; if (q > r + 2 && S.k > .3) ring(low, dots(j ? S.A : BONE, S.k), x, y, q, !j && age < .2 ? 2 : 1); } }
    if (count) { hush(low, S, C.left, C.age); wave(low, S, x, y, r); cracks(low, S, x, y, r + 4); rings(low, S, C.left, C.age, x, y, r); }
    halo(low, S.A, x, y, r, .34 + .3 * S.kick); planet(low, S, x, y, r);
    if (!K) {
      const g = top, add = S.add; for (let i = 0; i < N; i++) { const b = base(S, i), hl = S.hills[i], push = add[i]; for (let q = 0; q < W; q++) push[q] = react(S, i, q); range(g, S, i, q => mix(b - (hl[q] * (1 + .1 * Math.sin(q * .07 + i * .9 - t * 1.6) + .06 * Math.sin(q * .19 - i + t * 2.1)) + push[q]) * H * .17 * flat * S.grow, H * S.lineAt, con), push, con); }
      if (con < .5) hug(top, S, mask); if (B && fill > 0) burst(top, S, .5 * W, (S.head + S.end) / 2 * H);
    } else { const all = S.players; stack(top, S, all.map((p, i) => { const f = p.at(t, mix(.45, 1, S.f)); f.w = gate(S, p, i, all.length); return f; })); if (count) bits(top, S, x, y, r); if (B.kind === 'mid' && t > B.c0 + .3 && t < B.c0 + 1.2) box(top, dots(S.A, .9), 0, H * S.end - 2, W, 1); }
    return { K, C, count };
  }

  // ---- as one of the pictures of album-term.js. e.end, e.headAt: where the readouts and the header leave room, 0 to 1
  const sat = c => Math.max(...c) - Math.min(...c), lum = c => (c[0] * .3 + c[1] * .59 + c[2] * .11) / 255;
  window.OrbitLand = ({ lift, mix: mixC }) => ({ cell: 3,
    make(e) {
      const { w, h, A } = e, warm = c => { while (lum(c) < .42) c = mixC(c, [243, 239, 230], .15); return c; }, a = warm(sat(A.glow) > 40 ? lift(A.glow, 225) : [255, 98, 64]), far = c => Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]) + Math.abs(c[2] - a[2]), b = warm(A.pal.map(c => lift(c, 215)).sort((p, q) => far(q) - far(p))[0]);
      const S = e.S = { W: w, H: h, A: of(a), B: of(b), t: 0, labels: [], cover: Int32Array.from({ length: 9216 }, (_, i) => of(A.show(A.col((i % 96 + .5) / 96, ((i / 96 | 0) + .5) / 96)))), add: Array.from({ length: N }, () => new Float32Array(w)) };
      S.tints = tints(S); S.hills = Array.from({ length: N }, (_, i) => { let r = Float32Array.from({ length: w }, (_, x) => A.lv(x / w, (i + .5) / N)); for (let k = 0; k < 3; k++) for (let x = 1; x < w - 1; x++) r[x] = (r[x - 1] + r[x] * 2 + r[x + 1]) / 4; return r.map((v, x) => hill(i, x / w) + .16 * v); });
      e.under = new Sheet(w, h); e.over2 = new Sheet(w, h); if (!e.cv2) { e.cv2 = document.createElement('canvas'); e.cv2.className = 'land-top'; e.cv2.setAttribute('aria-hidden', 'true'); e.cv.after(e.cv2); } Object.assign(e.cv2, { width: w, height: h }); Object.assign(e.cv2.style, { width: e.cv.style.width, height: e.cv.style.height }); e.g2 = e.cv2.getContext('2d'); e.base = () => 0; e.gap = 1;
    },
    draw(e, dt) {
      const { S } = e, calm = still.matches, now = performance.now(), s = !calm && window.OrbitEar && window.OrbitEar.now() || null; S.t = calm ? 0 : songClock() + (P.playing ? .02 : 0); S.s = s; S.f = s ? window.OrbitEar.force() : 0;
      // readings that arrive in the middle of a song come up from nothing over two seconds
      if (s !== e.had) { e.had = s; e.hadAt = s && S.t > 3 ? now : -9e9; } S.fresh = s ? ease((now - e.hadAt) / 2000) : 0; S.k = s ? (.2 + .8 * S.f) * S.fresh : 0;
      { const to = e.idle ? 1 : 0; e.fold = calm ? to : (e.fold ?? to) + (to - (e.fold ?? to)) * Math.min(1, (dt || 0) * 6); if (Math.abs(to - e.fold) < .01) e.fold = to; }   // left alone: the ridges sink a little with the bar
      S.sunY = e.sunY; S.R = (e.sunR || Math.min(e.cw * .17, e.ch * .125)) / e.c; S.first = Math.max(.47, e.sunY + .22) + .07 * e.fold; S.end = e.end || .97; S.head = e.headAt || .1; S.lineAt = Math.min(.7, S.end - .12); S.stackAt = Math.max(.36, S.sunY + .1) + .06 * e.fold; S.grow = calm ? 1 : ease(e.grow); S.labels.length = 0; // left to right with the song; after a skip or on a new song it glides there, and it follows a finger on the bar
      const px = clamp(e.scrub ?? e.part), off = px - (e.px ?? px); S.px = e.px = calm || Math.abs(off) < .004 ? px : e.px + off * Math.min(1, (dt || 0) * 7); e.moving = S.px !== px || e.fold !== (e.idle ? 1 : 0);
      S.sun = [e.w * (.2 + .6 * S.px), e.sunY * e.h, S.R];
      e.before?.(dt); B = calm ? null : e.pause || null;
      // without readings the planet steps out of the prompt's way
      S.deaf = !s; { const q = e.pause; S.aside = !q || s ? 0 : calm ? +(songClock() < q.t1) : ease(span(S.t, q.c0, q.c0 + .8)) * (1 - ease(span(S.t, q.t1 - .4, q.t1 + .3))); }
      if (B && s) { const id = `${s.version}|${(s.tags || []).length}`; if (B.id !== id && (B.id == null || !(S.t > B.c0 && S.t < B.t1))) { B.id = id; B.players = players(s, B.c0, B.t1); } S.players = B.players || (B.players = players(s, B.c0, B.t1)); }
      const T = s && heardIn(s); S.hear = T ? (t, u) => T.at(t, u) * S.fresh : () => 0; S.low = s ? s.bass(S.t) * S.fresh : 0; S.beats = s ? s.between('kicks', S.t - 1.2, S.t) : []; S.kick = s ? s.peak('kicks', S.t, .01, .14) * S.fresh : 0; S.snare = s ? s.flash(S.t) * S.k : 0;
      const o = picture(e.under, e.over2, S, e.mask); e.inBreak = !!(B && (o.K || S.deaf && S.t < B.t1)); e.sun = { x: S.sun[0], y: S.sun[1], r: S.sun[2], still: S.P }; const k = o.K || B && S.t > B.t1 ? shake(S) : ''; if (e.shook !== k) e.cv.style.transform = e.cv2.style.transform = e.shook = k;
      e.g.putImageData(e.under.im, 0, 0); e.g2.putImageData(e.over2.im, 0, 0);
    }, hit: () => -1 });
  window.OrbitLand.state = (b, t) => { const was = B; B = b; const r = state(t); B = was; return r; }; window.OrbitLand.GONE = GONE; window.OrbitLand.players = players;
})();
