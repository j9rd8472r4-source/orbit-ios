'use strict';
// MARS, Orbit's DJ: how he is drawn. Four flush beams of one metal, one joint across his exact middle, two screens on the inner beams.
// Every picture is made of large pixels. S is what he reacts to: S.t seconds, S.beat beats, S.kick 0 to 1, S.lv six levels 0 to 1, S.e the
// energy of the set, S.A the song's colour, S.song.im its cover, S.play, S.talk. o.d: how he leans and hops. The same file is used on the iPhone.
(() => {
const INK = '#0d0d0c', BONE = '#f3efe6', RED = '#ff6240', GREY = '#8f8b81', TAU = Math.PI * 2, R = Math.round;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, ease = k => (k = clamp(k), k * k * (3 - 2 * k)), rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
const B8 = (() => { let m = [[0]]; for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => m[y % n][x % n] * 4 + [[0, 2], [3, 1]][y / n | 0][x / n | 0])); return m; })();
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), blends = new Map();
const blend = (a, b, k) => { k = R(clamp(k) * 32) / 32; const key = a + b + k; let v = blends.get(key); if (!v) { if (blends.size > 4000) blends.clear(); const p = hex(a), q = hex(b); blends.set(key, v = '#' + p.map((n, i) => R(mix(n, q[i], k)).toString(16).padStart(2, '0')).join('')); } return v; };
const pats = new Map();
function dots(g, c, level) {
  const l = R(clamp(level) * 16); if (l === 16) return c; if (!l) return '#0000'; const key = c + l; let cv = pats.get(key);
  if (!cv) { if (pats.size > 600) pats.clear(); cv = document.createElement('canvas'); cv.width = cv.height = 8; const q = cv.getContext('2d'); q.fillStyle = c; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (B8[y][x] < l * 4) q.fillRect(x, y, 1, 1); pats.set(key, cv); }
  return g.createPattern(cv, 'repeat');
}
const box = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(R(x), R(y), Math.max(1, R(w)), Math.max(1, R(h))); };
function line(g, c, x0, y0, x1, y1, w = 1, gap = 1) { x0 = R(x0); y0 = R(y0); x1 = R(x1); y1 = R(y1); g.fillStyle = c; const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i += gap) g.fillRect(R(x0 + (x1 - x0) * i / n) - (w >> 1), R(y0 + (y1 - y0) * i / n) - (w >> 1), w, w); }
function poly(g, c, P) {
  let a = 1e9, b = -1e9; for (const p of P) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); } a = R(a); b = R(b); g.fillStyle = c;
  for (let y = a; y < b; y++) { const m = y + .5; let l = 1e9, r = -1e9; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; if ((p[1] <= m) === (q[1] <= m)) continue; const x = p[0] + (q[0] - p[0]) * (m - p[1]) / (q[1] - p[1]); l = Math.min(l, x); r = Math.max(r, x); } if (R(r) > R(l)) g.fillRect(R(l), y, R(r) - R(l), 1); }
}
const pic = (g, im, x, y, w, h = w) => { if (!im || !im.naturalWidth) return box(g, '#292926', x, y, w, h); g.imageSmoothingEnabled = true; const s = im.naturalWidth, k = Math.min(1, w / h), q = Math.min(1, h / w); g.drawImage(im, s * (1 - k) / 2, s * (1 - q) / 2, s * k, s * q, R(x), R(y), R(w), R(h)); };
const METAL = '#bcb8ad', SIDE = '#66635b', CAP = '#e4e0d4';
const HI = '#ffffff', GOLD = '#c79a3e';
class Pen {
  constructor(g, cx, fy, H) { Object.assign(this, { g, cx, fy, H, sx: 1, px: 1 / H }); }
  X(x) { return R(this.cx + x * this.sx * this.H); } Y(y) { return R(this.fy + y * this.H); }
  r(c, x0, y0, x1, y1) { const a = this.X(x0), b = this.Y(y0); this.g.fillStyle = c; this.g.fillRect(a, b, Math.max(1, this.X(x1) - a), Math.max(1, this.Y(y1) - b)); }
  // a box with its corners taken off (n cells)
  b(c, x0, y0, x1, y1, n = 1) { const a = this.X(x0), t = this.Y(y0), w = Math.max(1, this.X(x1) - a), h = Math.max(1, this.Y(y1) - t); this.g.fillStyle = c; if (this.H < 30) n = Math.min(n, 1); for (let i = 0; i < n; i++) { this.g.fillRect(a + n - i, t + i, w - 2 * (n - i), 1); this.g.fillRect(a + n - i, t + h - 1 - i, w - 2 * (n - i), 1); } this.g.fillRect(a, t + n, w, h - 2 * n); }
  l(c, x0, y0, x1, y1, w = .001) { line(this.g, c, this.cx + x0 * this.sx * this.H, this.fy + y0 * this.H, this.cx + x1 * this.sx * this.H, this.fy + y1 * this.H, Math.max(1, R(w * this.H))); }
  p(c, ...P) { poly(this.g, c, P.map(([x, y]) => [this.cx + x * this.sx * this.H, this.fy + y * this.H])); }
  dots(c, v) { return dots(this.g, c, v); }
  // the cover, cut to fit
  art(s, x0, y0, x1, y1) { const a = this.X(x0), b = this.Y(y0), w = this.X(x1) - a, h = this.Y(y1) - b; if (w < 1 || h < 1) return; if (s && s.im) pic(this.g, s.im, a, b, w, h); else { this.g.fillStyle = s ? s.A : '#3a332e'; this.g.fillRect(a, b, w, h); } }
  bars(S, x0, y0, x1, y1, n, c, off = '#2a2824') { const h = this.H * (y1 - y0), m = Math.max(2, h / 2 | 0), w = (x1 - x0) / n; for (let b = 0; b < n; b++) for (let i = 0; i < m; i++) this.r(1 - i / m <= S.lv[b % 6] + .08 ? c : off, x0 + b * w + w * .12, y0 + (y1 - y0) * i / m, x0 + (b + 1) * w - w * .12, y0 + (y1 - y0) * (i + .5) / m); }
}
const TINY = { M: '101111111101101', A: '010101111101101', R: '110101110101101', S: '011100010001110', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110', '4': '101101111001001' };
const tiny = (k, c, X, Y, ch) => { k.g.fillStyle = c; for (let i = 0; i < 15; i++) if (TINY[ch][i] === '1') k.g.fillRect(X + i % 3, Y + (i / 3 | 0), 1, 1); };
const blinks = S => S.t % 3.7 < .13 || S.t % 5.3 < .1, talk = S => S.talk ? .25 + .75 * Math.abs(Math.sin(S.t * 13) * Math.sin(S.t * 7.3)) : 0;
const grill = (k, x0, y0, x1, y1, v = .22) => k.r(k.dots(INK, v), x0, y0, x1, y1);
const song = (S, o) => o.c == null ? S.song : o.c < .5 ? o.from || S.song : o.to || S.song;
// ---- MARS: four flush beams of one metal, sharp corners, one joint across his exact middle, two screens on the inner beams
const metalBeam = (k, S, i, x, w, y0, y1, turn, detail) => {   // turn: 0 to 1, once round on its own axis
  const a = turn * TAU, cs = Math.cos(a), f = Math.abs(cs), sd = Math.abs(Math.sin(a)), px = k.px, m = x + w / 2, fw = w * f, a0 = m - (fw + w * sd * .55) / 2, side = Math.sin(a) > 0; if (f > .98 || !turn) { k.r(METAL, x, y0, x + w, y1); k.r(CAP, x, y0, x + px, y1); detail(x, w, true); k.r(INK, x + w - px, y0, x + w, y1); return; }
  const fx = side ? a0 : a0 + w * sd * .55; k.r(METAL, fx, y0, fx + fw, y1); k.r(SIDE, side ? a0 + fw : a0, y0, side ? a0 + fw + w * sd * .55 : a0 + w * sd * .55, y1); k.r(CAP, fx, y0, fx + px, y1); k.r(INK, side ? a0 + fw : a0 + w * sd * .55 - px, y0, side ? a0 + fw + px : a0 + w * sd * .55, y1); if (f > .35) detail(fx, fw, cs > 0);
};
const beamTurn = (o, i) => o.c == null ? 0 : ease((o.c - .2 - i * .085) / .34);
function marsBody(k, S, o) {
  const w = .158, px = k.px, H = k.H, d = .045, lv = S.lv, big = H > 44, mid = H > 26, b = S.beat, liftOf = i => { let v = 0; if (S.play && S.live) v = S.e > .6 ? [.045, 0, 0, .045][i] * Math.max(0, Math.sin(b * Math.PI + (i ? Math.PI : 0))) : 0; const t = beamTurn(o, i); if (t > 0 && t < 1) v += Math.sin(t * Math.PI) * .06; if (t >= 1 || (o.c > .5)) v -= 0; return v; }, s = song(S, o), face = S.talk && S.t % 2.6 < 1 || o.c > .6 || o.hello;
  for (const i of [0, 1, 2, 3]) { const L = liftOf(i), x = (i - 2) * w, y0 = -1 - L, y1 = -L; if (i === 0) { k.p(SIDE, [x, y0], [x - d, y0 - d * .6], [x - d, y1 - d * .6], [x, y1]); if (big) { for (const v of [.14, .4, .66, .9]) k.r(INK, x - d + px, y0 + v, x - px, y0 + v + px); } }
    k.p(CAP, [x, y0], [x - d, y0 - d * .6], [x + w - d, y0 - d * .6], [x + w, y0]);
    metalBeam(k, S, i, x, w, y0, y1, beamTurn(o, i), (X, W, front) => { const u = v => X + W * v, r = (c, a, v, a1, v1) => k.r(c, u(a), y0 + v, u(a1), y0 + v1), out = i === 0 || i === 3;
      if (!front) { if (mid) for (let q = .06; q < .95; q += .055) if (Math.abs(q - .5) > .04) r(INK, .2, q, .8, q + px); r(S.A, .2, .46, .8, .47); return; }
      if (out && mid) { for (const v of i ? [.075, .3, .6, .86] : [.12, .36, .68, .92]) r(SIDE, .08, v, .92, v + px * 1.01); if (big) { for (const v of i ? [.1, .325] : [.15]) for (let q = 0; q < 3; q++) r(INK, .22, v + q * 2 * px, .78, v + q * 2 * px + px); const bolt = (a, v) => { r(SIDE, a, v, a + 1.5 / (W * H), v + 1.5 / H); }; bolt(.12, .035); bolt(.76, .035); bolt(.12, .955); bolt(.76, .955); } }
      if (i === 0 && H > 80 && W > w * .9) { const X0 = R(k.cx + (X + W * .5) * H) - 1; [...'MARS'].forEach((c, n) => tiny(k, GOLD, X0, k.Y(y0 + .7) + n * 6, c)); }
      if (i === 3 && big) { for (const [a, v] of [[0, 0], [0, 2], [2, 1], [0, 5], [0, 7], [2, 7], [0, 10], [2, 11], [0, 12]]) k.r(GOLD, X + W * .3 + a * px, y0 + .655 + v * px, X + W * .3 + (a + 1) * px, y0 + .655 + (v + 1) * px); for (let q = 0; q < 3; q++) r((b + q | 0) % 3 === 0 && S.play ? RED : '#57534b', .2 + q * .24, .4, .34 + q * .24, .4 + 2 * px); }
      if (!out) { const A = .05, B = .95, t = i === 1 ? .055 : .085, e = i === 1 ? .415 : .445; r(INK, 0, t - px, 1, e + px);
        if (face) { const cx = X + W / 2, cy = y0 + (t + e) / 2; if (i === 1 || i === 2) { const sh = blinks(S) ? .012 : o.c > .7 ? 0 : .075; if (o.c > .7) { k.l(i === 1 ? RED : S.A, cx - .045, cy + .03, cx, cy - .025, .02); k.l(i === 1 ? RED : S.A, cx, cy - .025, cx + .045, cy + .03, .02); } else k.b(i === 1 ? RED : S.A, cx - .035, cy - sh, cx + .035, cy + sh, 1); if (mid && S.talk) k.r(i === 1 ? RED : S.A, X + (i === 1 ? .55 : 0) * W, y0 + e - .05 - talk(S) * .02, X + (i === 1 ? 1 : .45) * W, y0 + e - .05 + px + talk(S) * .02); } }
        else if (i === 1) { const n = Math.max(3, (e - t) * H / 2 | 0); for (let q = 0; q < n; q++) { const l = S.play ? clamp(.14 + (S.talk ? .8 : .35 + S.kick * .3) * Math.abs(Math.sin(q * 1.7 + S.t * 9) * Math.sin(q * .63 + S.t * 5.3)) * 1.4, .1, .95) : .12; k.r(RED, X + W * (.5 - l * .45), y0 + t + (e - t) * q / n, X + W * (.5 + l * .45), y0 + t + (e - t) * q / n + px); } }
        else { const h = Math.min(e - t, w * .92); k.art(s, u(A), y0 + t, u(B), y0 + t + h); if (mid) k.bars(S, u(A), y0 + t + h + px, u(B), y0 + e, 4, S.A); }
        if (mid) { r(INK, 0, i === 1 ? .84 : .64, 1, i === 1 ? .9 : .7); const p = (S.t * .7 + i * .4) % 1; if (S.play) r(i === 1 ? RED : S.A, clamp(p - .22), i === 1 ? .855 : .655, clamp(p), i === 1 ? .885 : .685); if (big && i === 2) { for (let q = 0; q < 5; q++) r(INK, .2, .8 + q * 2.4 * px, .8, .8 + q * 2.4 * px + px); } if (big && i === 1) grill(k, u(.15), y0 + .58, u(.85), y0 + .78, .28); } }
    });
    if (i < 4) { k.r(INK, x, y0 + .5 - px, x + w, y0 + .5 + (mid ? 2 * px : px)); if (mid) for (let q = x + px; q < x + w - px; q += 3 * px) k.r(GREY, q, y0 + .5, q + 1.5 * px, y0 + .5 + px); } }
}
const CAST = { mars: { wide: .72, a: .64, draw: marsBody } }, sheets = new Map();
// sets him down: x, y = the middle of his feet, L = his height
function figure(g, S, o) {
  const C = CAST.mars, H = R(o.L), pad = Math.ceil(H * .3) + 3, W = Math.ceil(H * C.wide * 1.1) + pad * 2 | 1, T = H + pad * 2; let e = sheets.get(H); if (!e) { if (sheets.size > 30) sheets.clear(); e = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = W; c.height = T; return c.getContext('2d'); }); sheets.set(H, e); }
  const [a, b] = e; a.clearRect(0, 0, W, T); C.draw(new Pen(a, W / 2, H + pad, H), S, o); b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, W, T); for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b.drawImage(a.canvas, x, y); b.globalCompositeOperation = 'source-in'; b.fillStyle = INK; b.fillRect(0, 0, W, T); b.globalCompositeOperation = 'source-over'; b.drawImage(a.canvas, 0, 0);
  const half = H * C.a * .36, lean = o.lean || 0, px = lean > 0 ? half : -half; g.save(); g.imageSmoothingEnabled = false; g.translate(R(o.x) + px, R(o.y)); if (lean) g.rotate(lean); g.drawImage(b.canvas, R(-W / 2 - px), -H - pad); g.restore();
}
// ---- the night the characters stand in: stars, and a hill with light on it, in the colours of the song
function night(g, S, W, H, fade) { const deep = blend(INK, S.A, .2), hill = blend(INK, S.A, .46), lit = blend(INK, S.A, .72), n = fade || W; for (let j = 0; j < H; j++) for (let i = 0; i < n; i++) { if (fade && clamp((fade - 5 - i) / 16) * 64 <= B8[j & 7][i & 7]) continue; const h = H * .74 + Math.sin(i * 6.3 / Math.max(30, H) + 1) * H * .05; g.fillStyle = j < h ? deep : j < h + 1 ? lit : hill; g.fillRect(i, j, 1, 1); } for (let i = 0; i < W / 3; i++) box(g, blend(deep, HI, .25 + .55 * Math.abs(Math.sin(S.t * .8 + i * 2))), rnd(i) * (fade ? fade - 20 : W), rnd(i + 40) * H * .62, 1, 1); }
// his tile on Home: a night that breaks up into the red, and he stands in it. The name is set on the red by the page
function tile(g, S, W, H, o) { box(g, RED, 0, 0, W, H); night(g, S, W, H, 52); figure(g, S, { ...o, L: 47, x: 18, y: 45 - o.d.hop * .4 }); }
// in the place of the small cover in the bar: close up. N: its side in pixels
function close(g, S, N, o) { box(g, INK, 0, 0, N, N); figure(g, S, { ...o, L: N * 1.2, x: N / 2 + 1, y: N * 1.3 }); }
// his head over the edge of the cover: W by H, up 0 to 1
function headOver(g, S, W, H, up) { const w = 11, x0 = (W - w * 4) >> 1, y = R(H * (1 - up)) + 1; box(g, INK, x0 - 1, y - 1, w * 4 + 2, H); for (let i = 0; i < 4; i++) { const x = x0 + i * w, Y = y - (S.play ? R(S.lv[i] * .9) : 0) + 1; box(g, METAL, x, Y, w, H); box(g, CAP, x, Y, w, 1); box(g, CAP, x, Y, 1, H); box(g, SIDE, x + w - 2, Y, 1, H); box(g, INK, x + w - 1, Y, 1, H); if (i === 1 || i === 2) { box(g, INK, x, Y + 3, i === 1 ? w + 1 : w - 1, H); const blink = S.t % 4.3 < .13, h = blink ? 1 : 6 + R(S.kick * 2); box(g, i === 1 ? RED : S.A, x + 3, Y + 5 + ((6 - h) >> 1), 5, h); } else { box(g, SIDE, x + 2, Y + 3, w - 5, 1); for (let q = 0; q < 3; q++) box(g, INK, x + 3, Y + 6 + q * 2, w - 7, 1); } } }
// how he moves on the beat
function dance(S) { const e = S.e, half = e > .6 ? S.beat : S.beat / 2, p = half % 1, dir = Math.floor(half) % 2 ? 1 : -1, k = Math.sin(Math.PI * p); return S.play && !S.calm ? { lean: dir * k * mix(.03, .08, e), hop: e > .6 ? Math.max(0, Math.sin(Math.PI * p * 2)) * 2.4 * (e - .4) : 0 } : { lean: 0, hop: 0 }; }
window.OrbitMarsArt = { figure, tile, close, headOver, dance, ease, mix, clamp };
})();
