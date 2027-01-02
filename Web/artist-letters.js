'use strict';
// Draws an artist's name in letters that suit them. Which font and which look, is chosen in artist-pick.js from what the artist page says about them, so
// it works for anybody; the fonts are in artist-fonts.js. Four ways to draw: `crisp` like the title of a game, `machine` like an old screen or printer,
// `sleeve` set like the front of a record, `flat` only the letters; `dots` is crisp in big dots, for names that want them. All of them start from how far
// every dot is from the edge of the letters. Drawn once for each size, never per frame.
window.ArtistLetters = (() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), num = ArtistPick.num, FONTS = window.ARTIST_FONTS, BY = new Map(FONTS.map(f => [f.k, f]));
  const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16), bay = (x, y) => B4[(y & 3) * 4 + (x & 3)];
  const mix = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t), css = c => `rgb(${c.map(v => v | 0)})`;
  const lum = c => { const f = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; }, ratio = (a, b) => { const x = lum(a) + .05, y = lum(b) + .05; return x > y ? x / y : y / x; };
  const CREAM = [243, 239, 230], BG = [13, 13, 12], CORAL = [255, 98, 64];
  const ffont = (f, s) => `${s}px ${f.d ? `"A-${f.d}", ` : ''}DelaJP, sans-serif`;
  const cased = (s, f) => (f.up ? s.toLocaleUpperCase() : s);

  // ---- setting the words: never stretched, as large as the box allows, on as many lines as makes them largest
  const probe = sheet(4, 4)[1];
  function ink(s, f) { probe.font = ffont(f, 200); const m = probe.measureText(s); return { l: m.actualBoundingBoxLeft / 200, r: m.actualBoundingBoxRight / 200, u: m.actualBoundingBoxAscent / 200, d: m.actualBoundingBoxDescent / 200 }; }
  function splits(words, n) { if (n === 1) return [[words.join(' ')]]; const o = []; for (let i = 1; i <= words.length - n + 1; i++) for (const r of splits(words.slice(i), n - 1)) o.push([words.slice(0, i).join(' '), ...r]); return o; }
  /** just: every line as wide as the widest, each at its own size */
  function set(name, f, W, H, { lines = 3, align = 0, just = false, lead = .1, fill = false } = {}) {
    if (align) align = .5; const words = cased(name, f).trim().split(/\s+/); let best = null;
    for (let n = 1; n <= Math.min(lines, words.length); n++) for (const rows of splits(words, n)) {
      const m = rows.map(s => ink(s, f)), wd = m.map(x => x.l + x.r), cap = ink('H', f).u || .7, k = just ? wd.map(w => Math.min(2.4, Math.max(...wd) / w)) : wd.map(() => 1);
      let y = 0; const at = m.map((x, i) => { const up = Math.max(x.u, i ? 0 : cap * .9) * k[i]; if (i) y += lead * k[i]; const b = y + up; y = b + Math.max(0, i === m.length - 1 || x.d > .12 ? x.d * (i === m.length - 1 ? 1 : .75) : 0) * k[i]; return b; });
      const wide = Math.max(...wd.map((w, i) => w * k[i])), s = Math.min(W / wide, H / y), area = s * (just ? .9 + .1 * wide : 1) * (n === 1 ? 1.12 : 1); if (!best || area > best.area) best = { area, s, wide: wide * s, high: y * s, rows: rows.map((t, i) => ({ t, s: s * k[i], x: (wide - wd[i] * k[i]) * s * align + m[i].l * k[i] * s, y: at[i] * s, w: wd[i] * k[i] * s, u: m[i].u * k[i] * s, d: Math.max(0, m[i].d) * k[i] * s })) };
    }
    // in front of them stands the artist: one line goes as wide as it can, so that less of it is behind them
    const r = best.rows[0], n = [...r.t].length; if (fill && best.rows.length === 1 && n > 1 && 'letterSpacing' in probe && !f.notes.includes('script') && !/[\u0600-\u06ff\u0e00-\u0e7f]/.test(r.t)) { r.gap = Math.min((W - best.wide) / (n - 1), r.s * .6); best.wide += r.gap * (n - 1); r.w = best.wide; }
    return best;
  }
  const PAD = 26;
  /** the name as a shape: how solid each dot is, and how far each dot is from the edge (inside +, outside -) */
  function shape(name, f, W, H, o = {}) {
    const P = o.pad ?? PAD, L = set(name, f, W - 2 * P, H - 2 * P, o), w = Math.ceil(L.wide + 2 * P), h = Math.ceil(L.high + 2 * P), [c, g] = sheet(w, h);
    const put = extra => { g.clearRect(0, 0, w, h); g.fillStyle = g.strokeStyle = '#fff'; g.lineJoin = 'round'; for (const r of L.rows) { g.font = ffont(f, r.s); if (r.gap) g.letterSpacing = `${r.gap}px`; if (extra) { g.lineWidth = extra; g.strokeText(r.t, P + r.x, P + r.y); } g.fillText(r.t, P + r.x, P + r.y); } o.after?.(g, L, P); };
    put(0); let d = dist(g, w, h); const th = thick(d), want = L.rows[0].s * (o.min || .075); if (th < want) { put(want - th); d = dist(g, w, h); }   // thin letters get a bit more weight, or a moving picture swallows them
    return { c, w, h, d, L, P, t: Math.max(1, thick(d) / 2) };
  }
  // how thick the strokes are: nearly the deepest dot, found by counting, without sorting them all
  function thick(d) { const n = new Uint32Array(2000); let all = 0; for (let i = 0; i < d.length; i += 3) if (d[i] > .5) { n[Math.min(1999, d[i] * 8 | 0)]++; all++; } if (!all) return 1; let k = 0; for (let left = all * .93; (left -= n[k]) > 0; k++); return (k + .5) / 4; }
  // the exact distance from every dot to the nearest edge (Felzenszwalb and Huttenlocher), squared, down the columns and then along the rows
  function edt(v, w, h) {
    const n = Math.max(w, h), f = new Float64Array(n), q = new Int32Array(n), z = new Float64Array(n + 1);
    const run = (o, step, m) => {
      let flat = true; for (let i = 0, p = o; i < m; i++, p += step) { f[i] = v[p]; if (f[i] !== 0) flat = false; } if (flat) return;
      let k = 0; q[0] = 0; z[0] = -1e20; z[1] = 1e20;
      for (let i = 1; i < m; i++) { let r = q[k], s = (f[i] - f[r] + i * i - r * r) / (i - r) / 2; while (s <= z[k] && k > 0) { r = q[--k]; s = (f[i] - f[r] + i * i - r * r) / (i - r) / 2; } if (s <= z[k]) k = -1; k++; q[k] = i; z[k] = k ? s : -1e20; z[k + 1] = 1e20; }
      k = 0; for (let i = 0, p = o; i < m; i++, p += step) { while (z[k + 1] < i) k++; const r = q[k]; v[p] = f[r] + (i - r) * (i - r); }
    };
    for (let x = 0; x < w; x++) run(x, w, h); for (let y = 0; y < h; y++) run(y * w, 1, w); return v;
  }
  function dist(g, w, h) {
    const a = g.getImageData(0, 0, w, h).data, n = w * h, i1 = new Float64Array(n), o1 = new Float64Array(n); for (let i = 0; i < n; i++) { const v = a[i * 4 + 3] / 255, e = .5 - v; i1[i] = v >= 1 ? 1e9 : v <= 0 ? 0 : e < 0 ? e * e : 0; o1[i] = v <= 0 ? 1e9 : v >= 1 ? 0 : e > 0 ? e * e : 0; }
    edt(i1, w, h); edt(o1, w, h); const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = Math.sqrt(i1[i]) - Math.sqrt(o1[i]); return d;
  }
  // the same, a little rounder: light on it has no steps
  function soft(d, w, h, r) { let a = d; for (let k = 0; k < 2; k++) { const b = new Float32Array(a.length); for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x < w; x++) { if (x + r < w) s += a[o + x + r]; if (x - r - 1 >= 0) s -= a[o + x - r - 1]; if (x >= 0) b[o + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1); } } const c = new Float32Array(a.length); for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y < h; y++) { if (y + r < h) s += b[(y + r) * w + x]; if (y - r - 1 >= 0) s -= b[(y - r - 1) * w + x]; if (y >= 0) c[y * w + x] = s / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1); } } a = c; } return a; }
  const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 974634) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (hash(i, j, s) * (1 - u) + hash(i + 1, j, s) * u) * (1 - v) + (hash(i, j + 1, s) * (1 - u) + hash(i + 1, j + 1, s) * u) * v; }, fbm = (x, y, s) => noise(x, y, s) * .55 + noise(x * 2.1, y * 2.1, s + 1) * .3 + noise(x * 4.3, y * 4.3, s + 2) * .15;
  const bright = (c, v) => { const m = Math.max(...c, 1), k = v / m, o = c.map(x => x * k); return o.map(x => Math.min(255, x)); };

  // a colour without colour makes muddy shadows: then the shadows come from the main one, turned a little
  const gray = c => Math.max(...c) - Math.min(...c) < 60, turn = c => { const [r, g, b] = c, m = Math.max(r, g, b); return gray(c) ? [110, 104, 128] : r === m ? [m * .8, g * .45, Math.min(255, b * .6 + 50)] : g === m ? [r * .3, m * .62, Math.min(255, b * .8 + 70)] : [Math.min(255, r * .7 + 40), g * .4, m * .9]; }, vivid = c => { const m = (c[0] + c[1] + c[2]) / 3; return c.map(v => clamp(m + (v - m) * 1.35, 0, 255)); };
  const paste = (g, c, x, y, k) => { g.imageSmoothingEnabled = false; g.drawImage(c, Math.round(x), Math.round(y), Math.round(c.width * k), Math.round(c.height * k)); };
  // where it goes in the box: left or middle, standing on the bottom edge
  const spot = (o, w, h, P) => [o.x + (o.align ? (o.w - w) / 2 : -P), o.y + o.h - h + P];

  // ---- 1. Headliner: the letters themselves, sharp, in one colour
  function headliner(g, o) { const s = shape(o.a.name, o.f, o.w + 2 * PAD, o.h + 2 * PAD, { align: o.align, fill: o.fill }), c = tint(s.c, o.ink[0]), [x, y] = spot(o, s.w, s.h, s.P); pit(g, s, x, y, 1, o); g.drawImage(c, Math.round(x), Math.round(y)); }
  function tint(c, col) { const [t, g] = sheet(c.width, c.height); g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = css(col); g.fillRect(0, 0, t.width, t.height); return t; }
  // a dark ring of dots round the letters over a picture, so that they stay readable on anything
  function pit(g, s, x, y, k, o, reach = 16 * o.dpr / k) { if (!o.pic) return; const B = Math.max(1, Math.round(2 * o.dpr / k)), nx = Math.ceil(s.w / B), ny = Math.ceil(s.h / B), [c, q] = sheet(nx, ny); const im = q.createImageData(nx, ny), on = new Uint32Array(im.data.buffer), ink = 255 << 24 | BG[2] << 16 | BG[1] << 8 | BG[0]; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const d = s.d[Math.min(s.h - 1, j * B) * s.w + Math.min(s.w - 1, i * B)]; if (d > -reach && (1 + d / reach) * .95 > bay(i, j)) on[j * nx + i] = ink; } q.putImageData(im, 0, 0); paste(g, c, x, y, B * k); }

  // ---- 2. Title screen: the name as the title of a game about them. Big dots, few colours, light from above
  function titled(g, o) {
    const K = o.dot * o.dpr; let stuff = o.stuff; const s = shape(o.a.name, o.f, o.w / K + 2 * PAD, o.h / K + 2 * PAD - (stuff === 'slime' ? 9 : 3), { align: o.align, fill: o.fill, min: .1, after: stuff === 'slime' ? drips(o.a.name) : null }); if (s.t < 4.5) stuff = { glitch: 'chrome', bands: 'gold' }[stuff] || stuff;   // these two need fat letters
    const { w, h, d, t, L, P } = s, [c, q] = sheet(w, h), im = q.createImageData(w, h), D = im.data, seed = num(o.a.name) * 999 | 0;
    const A = vivid(o.ink[0]), Bc = o.ink[1], low = gray(Bc) ? turn(A) : Bc, deep = mix(low, BG, .7), ramp = [mix(low, BG, .8), mix(low, BG, .42), mix(A, low, .45).map(v => v * .82), A, mix(A, [255, 255, 255], .45), mix(A, [255, 255, 255], .9)];
    const at = (x, y) => d[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)], line = y => { let r = L.rows[0], b = 1e9; for (const x of L.rows) { const m = Math.abs(P + x.y - x.u / 2 - y); if (m < b) { b = m; r = x; } } return clamp((y - (P + r.y - r.u)) / r.u, 0, 1.25); };
    const put = (i, c, a = 255) => { D[i * 4] = c[0]; D[i * 4 + 1] = c[1]; D[i * 4 + 2] = c[2]; D[i * 4 + 3] = a; }, solid = !/neon|frost|glitch/.test(stuff), E = solid ? Math.round(clamp(t * .55, 2, 5)) : 0;
    for (let y = 0; y < h; y++) { const v = line(y), slip = stuff === 'glitch' ? (hash(y >> 2, 1, seed) > .84 ? Math.round((hash(y >> 2, 2, seed) - .5) * Math.min(12, t * 1.3)) : 0) : 0; for (let x = 0; x < w; x++) {
      const i = y * w + x, e = at(x - slip, y), b = bay(x, y); let n;
      if (e <= 0) {
        if (stuff === 'glitch') { if (at(x - slip - 2, y) > 0) { put(i, Bc); continue; } if (at(x - slip + 2, y) > 0) { put(i, mix(CREAM, A, .2)); continue; } }
        if (stuff === 'neon' && e > -7 && (1 + e / 7) ** 1.6 * .8 > b) { put(i, mix(A, BG, .35)); continue; }
        if (E) { let hit = 0; for (let k = 1; k <= E; k++) if (at(x - (k >> 1), y - k) > 0) { hit = k; break; } if (hit) { put(i, hit === 1 ? ramp[1] : deep); continue; } }
        if (o.pic) { const q2 = E ? Math.max(e, at(x - (E >> 1), y - E)) : e; if (q2 > -6 && (1 + q2 / 6) * .9 > b) put(i, BG); } continue;
      }
      const gx = at(x + 1, y) - at(x - 1, y) + at(x + 2, y) - at(x - 2, y), gy = at(x, y + 1) - at(x, y - 1) + at(x, y + 2) - at(x, y - 2), gl = Math.hypot(gx, gy) || 1, lit = -(gx * .45 + gy * .9) / gl * -1, inn = clamp(e / t, 0, 1);   // lit: 1 on edges that look up
      const up = lit * (gl > 1 ? 1 : .3);
      if (stuff === 'chrome') { const z = v + (1 - inn) * -up * .16; n = z < .52 ? .98 - z * 1.15 : z < .6 ? .04 : .25 + (z - .6) * 1.7; if (e < 1.6) n = up > 0 ? 1 : .2; }
      else if (stuff === 'gold') n = .56 + .42 * up * (inn < .9 ? 1 : .2) + (hash(x, y, seed) > .994 ? .5 : 0);
      else if (stuff === 'candy') { n = .62 + .34 * up * (1 - inn) ** .7 - .18 * v; if (inn > .32 && inn < .72 && up > .55 && v < .5) n = 1; }
      else if (stuff === 'stone') { const z = fbm(x / 9, y / 9, seed); n = (inn < .38 ? .55 + .4 * up : .58) + (z - .5) * .5; if (t > 5 && Math.abs(fbm(x / 26, y / 18, seed + 7) - .5) < .008) n = .05; }
      else if (stuff === 'slime') { n = .5 + .3 * up * (1 - inn) + (inn > .45 ? .1 : 0); if (inn > .25 && inn < .62 && up > .72) n = 1; if (e < 1.4 && up < 0) n = .15; }
      else if (stuff === 'neon') { const r = Math.abs(e - Math.max(1.5, t * .42)); n = r < .8 ? 1 : r < 1.7 ? .72 : .14 + .18 * (1 - inn); }
      else if (stuff === 'fire') { const z = fbm(x / 8, y / 6 + v * 2, seed); n = clamp(.3 + v * .62 + (z - .5) * .9, .26, 1); if (e < 1.3 && up > 0) n = 1; }
      else if (stuff === 'bands') { const bw = Math.max(1.6, t / 3.1), m = Math.floor(e / bw); put(i, [A, ramp[0], CREAM, ramp[0], Bc][m % 5] || A); if (m > 4) put(i, Bc); continue; }
      else if (stuff === 'frost') { n = 1.02 - v * .55 + .2 * up * (1 - inn); if (1.25 - v * .62 + (1 - inn) * .55 < b) { put(i, BG, 150); continue; } }
      else if (stuff === 'glitch') { n = .78; if (hash(y >> 1, 5, seed) > .86) n = 1; if (hash(x >> 3, y >> 2, seed) > .95) { put(i, Bc); continue; } }
      else n = .66 + .3 * up * (1 - inn) + (fbm(x / 3, y / 3, seed) - .5) * .5;
      n = clamp(n, 0, 1) * (ramp.length - 1); const lo = Math.floor(n); put(i, ramp[Math.min(ramp.length - 1, lo + (n - lo > b ? 1 : 0))]);
    } }
    q.putImageData(im, 0, 0); const [x, y] = spot(o, w * K, h * K - E * K, P * K); paste(g, c, x, y, K); 
  }
  function crisp(g, o) {
    const S = o.dpr, U = 2 * S; let stuff = o.stuff; const P = Math.round(26 * S), s = shape(o.a.name, o.f, o.w + 2 * P, o.h + 2 * P - (stuff === 'slime' ? 18 * S : 6 * S), { align: o.align, fill: o.fill, min: .1, pad: P, after: stuff === 'slime' ? drips(o.a.name, U) : null }), { w, h, d, L } = s, t = s.t; if (t / U < 4) stuff = { glitch: 'chrome', bands: 'gold' }[stuff] || stuff;
    const [c, q] = sheet(w, h), im = q.createImageData(w, h), D = im.data, seed = num(o.a.name) * 999 | 0, n = soft(d, w, h, Math.max(1, Math.round(Math.min(t * .1, S * 1.5))));
    const A = vivid(o.ink[0]), Bc = o.ink[1], low = gray(Bc) ? turn(A) : Bc, W = [255, 255, 255], ramp = [mix(low, BG, .82), mix(low, BG, .42), mix(mix(A, low, .12), BG, .34), A, mix(A, W, .42), mix(A, W, .93)], E = /neon|frost|glitch/.test(stuff) ? 0 : Math.round(clamp(t * .5, 2.5 * S, 9 * S)), step = (a, b, x) => { const z = clamp((x - a) / (b - a), 0, 1); return z * z * (3 - 2 * z); };
    const flat = (z, k) => { z = clamp(z, 0, 1) * k; const j = Math.floor(z); return (j + step(.86, 1, z - j)) / k; };
    const rowOf = new Float32Array(h); for (let y = 0; y < h; y++) { let r = L.rows[0], b = 1e9; for (const x of L.rows) { const m = Math.abs(P + x.y - x.u / 2 - y); if (m < b) { b = m; r = x; } } rowOf[y] = clamp((y - (P + r.y - r.u)) / r.u, 0, 1.25); }
    for (let y = 1; y < h - 1; y++) { const v = rowOf[y]; for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, e = d[i]; if (e <= -.5) continue; const gx = n[i + 1] - n[i - 1], gy = n[i + w] - n[i - w], gl = Math.hypot(gx, gy), up = (gx * .45 + gy * .9) / Math.max(gl, .6), inn = clamp(e / t, 0, 1), X = x / U, Y = y / U, e2 = e / U; let z, col = null;
      if (stuff === 'chrome') { const k = v + (1 - inn) * -up * .18 + .02 * Math.sin(X * .11 + seed); z = k < .5 ? .97 - k * 1.1 : k < .56 ? .42 - (k - .5) * 6.4 : .1 + (k - .56) * 1.95; z += ((up > 0 ? 1 : .18) - z) * (1 - step(S * .9, S * 1.9, e)); }
      else if (stuff === 'gold') z = .55 + .43 * up * (1 - step(.86, 1, inn) * .7) + .05 * Math.sin((X + Y) * .35);
      else if (stuff === 'candy') { z = flat(.6 + .3 * up * (1 - step(.45, .8, inn)) - .1 * v, 7); z = Math.max(z, step(.5, .56, up) * step(.24, .29, inn) * (1 - step(.5, .55, inn)) * (1 - step(.4, .46, v))); }
      else if (stuff === 'stone') { const f = step(.46, .5, inn); z = flat(.52 + .46 * up, 4) * (1 - f) + .6 * f; const r = hash(x / (1.5 * S) | 0, y / (1.5 * S) | 0, seed), worn = fbm(X / 11, Y / 11, seed); if (r > .99 - Math.max(0, worn - .5) * .9) z -= .34; if (t / U > 3.4) z *= step(.002, .008, Math.abs(fbm(X / 30, Y / 20, seed + 7) - .5)) * .9 + .1; }
      else if (stuff === 'slime') { z = .52 + .34 * up * (1 - inn) + .1 * inn - .12 * v; z = Math.max(z, step(.66, .84, up) * step(.16, .28, inn) * (1 - step(.5, .64, inn))); }
      else if (stuff === 'neon') { const r = Math.abs(e - Math.max(3 * S, t * .42)) / S; z = Math.max(1 - step(.8, 2.6, r), .1 + .5 * Math.exp(-r / 5)); }
      else if (stuff === 'fire') { const k = noise(X / 3.2, Y / 26, seed) * .6 + noise(X / 1.5, Y / 15, seed + 3) * .4; z = flat(clamp(.36 + (v - .12) * .5 + (k - .5) * .62 * (1 - Math.abs(v - .5) * .6), .34, .98), 5); if (up > .2) z = Math.max(z, 1 - step(S * .8, S * 1.8, e)); }
      else if (stuff === 'bands') { const bw = Math.max(1.5 * U, t / 3), m = e / bw, k = Math.floor(m), set5 = [A, ramp[0], CREAM, ramp[0], Bc], at = j => set5[clamp(j, 0, 4)]; col = mix(at(k), at(k + 1), step(1 - .9 / bw, 1, m - k)); }
      else if (stuff === 'frost') { z = 1.03 - v * .6 + .25 * up * (1 - inn); z *= 1 - .45 * step(.55, 1.15, v) * inn; }
      else if (stuff === 'glitch') z = .74 + .2 * step(.7, .71, hash(y / (3 * S) | 0, 5, seed));
      else { const k = .5 + .5 * Math.sin((X * .62 + Y + up * 1.1) * 2.5), tone = .62 + .34 * up * (1 - inn * .5); z = .2 + .62 * step(1 - tone - .2, 1 - tone + .2, k); z = Math.max(z, .78 * (1 - step(S, S * 2, e))); }   // cut in lines, like a banknote
      if (col) { D[i * 4] = col[0]; D[i * 4 + 1] = col[1]; D[i * 4 + 2] = col[2]; } else { const k = clamp(z, 0, 1) * 5, j = Math.min(4, k | 0), a = ramp[j], b = ramp[j + 1], m = k - j; D[i * 4] = a[0] + (b[0] - a[0]) * m; D[i * 4 + 1] = a[1] + (b[1] - a[1]) * m; D[i * 4 + 2] = a[2] + (b[2] - a[2]) * m; }
      D[i * 4 + 3] = clamp(e + .5, 0, 1) * 255;
    } }
    q.putImageData(im, 0, 0); let [x, y] = spot(o, w, h, P); x = Math.round(x); y = Math.round(y - E); pit(g, s, x + E / 2, y + E, 1, o, 18 * S);
    if (stuff === 'neon') { glow(g, c, x, y, A, 7 * S); glow(g, c, x, y, A, 16 * S); }
    if (E) { const a = tint(s.c, mix(low, BG, .72)), b = tint(s.c, mix(low, BG, .35)); for (let k = E; k > 0; k--) g.drawImage(k > E * .45 ? a : b, x + Math.round(k * .5), y + k); }
    if (stuff === 'glitch') { const l = [[tint(s.c, Bc), -4 * S], [tint(s.c, CREAM), 4 * S], [c, 0]], p = Math.round(5 * S); for (let j = 0; j < h; j += p) { const r = j / p | 0, slip = hash(r >> 1, 1, seed) > .86 ? (hash(r >> 1, 2, seed) - .5) * Math.min(22 * S, t * 1.1) : 0; for (const [m, dx] of l) g.drawImage(m, 0, j, w, p, x + Math.round(dx + slip), y + j, w, p); } }
    else g.drawImage(c, x, y); 
  }
  const drips = (name, U = 1) => (g, L, P) => { const w = g.canvas.width, im = g.getImageData(0, 0, w, g.canvas.height).data; const U0 = U; for (const r of L.rows.slice(-1)) { const U = Math.min(U0, r.u / 34), y = Math.round(P + r.y - 2 * U), n = Math.max(3, r.w / U / 16 | 0); for (let i = 0; i < n; i++) { const x = Math.round(P + r.x + num(name + i) * r.w); let bot = -1; for (let j = y + 4 * U; j > y - 14 * U; j--) if (im[(j * w + x) * 4 + 3] > 120) { bot = j; break; } if (bot < 0) continue; const len = (3 + num(name + 'l' + i) * 11) * U, q = (1 + num(name + 'q' + i) * 1.3) * U; g.fillRect(x - q, bot - 4 * U, q * 2, len + 3 * U); g.beginPath(); g.arc(x, bot + len, q + .7 * U, 0, 7); g.fill(); } } };

  // ---- 3. Machines: every artist on a screen or printer of their own
  function machine(g, o) {
    let gear = o.gear; const S = o.dpr, s = shape(o.a.name, o.f, o.w + 2 * PAD, o.h + 2 * PAD, { align: o.align, fill: o.fill, min: gear === 'blocks' ? .12 : .09 }), { w, h, d, t } = s, [c, q] = sheet(w, h), A = o.ink[0], Bc = o.ink[1]; if (gear === 'bulbs' && t < 7.5 * S) gear = 'scope'; const at = (x, y) => d[clamp(y | 0, 0, h - 1) * w + clamp(x | 0, 0, w - 1)], [x0, y0] = spot(o, w, h, s.P), seed = num(o.a.name) * 999 | 0; pit(g, s, x0, y0, 1, o, 20 * S);
    if (gear === 'phosphor') { const p = Math.round(clamp(t * .26, 2.4 * S, 4 * S)); for (let y = 0; y < h; y += p) { let a = -1; for (let x = 0; x <= w; x += S) { const on = x < w && at(x, y + p / 2) > 0; if (on && a < 0) a = x; if (!on && a >= 0) { const gr = q.createLinearGradient(a, 0, x, 0), m = Math.min(.45, 10 * S / (x - a)); gr.addColorStop(0, css(A)); gr.addColorStop(m, css(mix(A, [255, 255, 255], .7))); gr.addColorStop(1, css(mix(A, BG, .25))); q.fillStyle = gr; q.beginPath(); q.roundRect(a, y, x - a + S, p * .68, p * .34); q.fill(); a = -1; } } } glow(g, c, x0, y0, A, 9 * S); }
    else if (gear === 'bulbs') { const p = clamp(t * .5, 4.5 * S, 10 * S); for (let y = p / 2, j = 0; y < h; y += p, j++) for (let x = p / 2, i = 0; x < w; x += p, i++) { const e = at(x, y); if (e < -p * .15) continue; const hot = hash(i, j, seed) > .07; q.fillStyle = css(hot ? mix(A, [255, 255, 255], .25) : mix(A, BG, .6)); q.beginPath(); q.arc(x, y, p * .4, 0, 7); q.fill(); if (hot) { q.fillStyle = css(mix(A, [255, 255, 255], .85)); q.beginPath(); q.arc(x - p * .08, y - p * .1, p * .15, 0, 7); q.fill(); } } glow(g, c, x0, y0, A, 7 * S); }
    else if (gear === 'scope') { const im = q.createImageData(w, h); for (let i = 0; i < d.length; i++) { const e = d[i], r = Math.abs(e - 1.4 * S), y = i / w | 0; let a = r < 1.5 * S ? 1 : 0, col = mix(A, [255, 255, 255], .55); if (!a && e > 0) { const n = ((e / (5 * S)) % 1); a = n < .22 ? .75 : .2; col = mix(A, Bc, clamp(e / t, 0, 1)); } if (a) { im.data[i * 4] = col[0]; im.data[i * 4 + 1] = col[1]; im.data[i * 4 + 2] = col[2]; im.data[i * 4 + 3] = a * 255; } } q.putImageData(im, 0, 0); glow(g, c, x0, y0, A, 8 * S); }
    else if (gear === 'blocks') { const p = Math.max(3 * S, Math.round(clamp(t * .36, 3 * S, 8 * S))); for (let y = 0, j = 0; y < h; y += p, j++) for (let x = 0, i = 0; x < w; x += p, i++) if (at(x + p / 2, y + p / 2) > 0) { const e = at(x + p / 2, y + p / 2 - p * 1.1) <= 0; q.fillStyle = css(e ? mix(A, [255, 255, 255], .65) : at(x + p / 2, y + p * 1.6) <= 0 ? Bc : A); q.fillRect(x, y, p - S * .8, p - S * .8); } }
    else if (gear === 'print') { const p = 5.5 * S, ca = Math.cos(.38), sa = Math.sin(.38); q.drawImage(tint(s.c, mix(Bc, BG, .35)), 3 * S, 3 * S); q.drawImage(tint(s.c, CREAM), 0, 0); const [m, mg] = sheet(w, h); mg.fillStyle = css(A); for (let a = -h; a < w + h; a += p) for (let b = -w; b < h + w; b += p) { const x = a * ca - b * sa, y = a * sa + b * ca; if (x < 0 || y < 0 || x > w || y > h || at(x, y) < -p) continue; const v = clamp((y - s.P) / (h - 2 * s.P), 0, 1); mg.beginPath(); mg.arc(x, y, p * (.28 + .5 * v), 0, 7); mg.fill(); } mg.globalCompositeOperation = 'destination-in'; mg.drawImage(s.c, 0, 0); q.drawImage(m, 0, 0); }
    else if (gear === 'tape') { const lay = [[tint(s.c, Bc), -5 * S], [tint(s.c, mix(A, BG, .1)), 4 * S], [tint(s.c, CREAM), 0]], p = 3 * S; for (let y = 0; y < h; y += p) { const r = y / p | 0, wob = Math.sin(r * .21 + seed) * 1.6 * S + (hash(r >> 2, 3, seed) > .9 ? (hash(r >> 2, 4, seed) - .5) * 16 * S : 0); for (const [l, dx] of lay) q.drawImage(l, 0, y, w, p * .82, dx + wob, y, w, p * .82); } }
    else { q.save(); q.lineWidth = 1.5 * S; q.strokeStyle = css(A); const p = 4.2 * S; q.beginPath(); for (let a = -h; a < w; a += p) { let on = false; for (let y = 0; y < h; y += S) { const x = a + y, e = x >= 0 && x < w && at(x, y) > 1.5 * S; if (e && !on) q.moveTo(x, y); if (!e && on) q.lineTo(x, y); on = e; } } q.stroke(); q.restore(); const im = q.getImageData(0, 0, w, h); for (let i = 0; i < d.length; i++) if (d[i] > -.6 * S && d[i] < 1.6 * S) { const col = mix(A, [255, 255, 255], .5); im.data.set([col[0], col[1], col[2], 255], i * 4); } q.putImageData(im, 0, 0); }
    g.drawImage(c, Math.round(x0), Math.round(y0)); 
  }
  function glow(g, c, x, y, col, r) { const off = 20000; g.save(); g.globalCompositeOperation = 'screen'; g.shadowColor = `rgba(${col.map(v => v | 0)},.7)`; g.shadowBlur = r * 2; g.shadowOffsetX = off; g.drawImage(c, Math.round(x) - off, Math.round(y)); g.restore(); }

  // ---- 4. Sleeve: set like the front of a record. The letters are cut, stacked, echoed or bent
  function sleeve(g, o) {
    let cut = o.cut; if (/initial|wave/.test(cut) && /[\u0590-\u0dff\u0e00-\u0eff]/.test(o.a.name)) cut = 'echo'; const S = o.dpr, A = o.ink[0], Bc = o.ink[1], o2 = { align: o.align, fill: o.fill }; let H = o.h, s;
    if (cut === 'echo') { const n = 5, st = Math.round(o.h * .05); s = shape(o.a.name, o.f, o.w + 2 * PAD, o.h - st * n + 2 * PAD, { ...o2, lines: 2 }); const [x, y] = spot(o, s.w, s.h, s.P); for (let i = n; i >= 0; i--) pit(g, s, x, y - i * st, 1, o); for (let i = n; i > 0; i--) { const c = tint(s.c, mix(mix(A, Bc, i / n), BG, .1 + .1 * i)); g.drawImage(c, x, y - i * st); const [k, kg] = sheet(s.w, s.h), im = kg.createImageData(s.w, s.h); for (let j = 0; j < s.d.length; j++) if (s.d[j] > -2.4 * S && s.d[j] <= 0) im.data[j * 4 + 3] = 255; kg.putImageData(im, 0, 0); g.drawImage(k, x, y - (i - 1) * st); } g.drawImage(tint(s.c, mix(A, [255, 255, 255], .12)), x, y); return; }
    if (cut === 'lockup') { s = shape(o.a.name, o.f, o.w + 2 * PAD, H + 2 * PAD, { align: o.align ? .5 : 0, just: true, lead: .07 }); const [x, y] = spot(o, s.w, s.h, s.P); pit(g, s, x, y, 1, o); const c = tint(s.c, A), q = c.getContext('2d'); if (s.L.rows.length > 1) { q.globalCompositeOperation = 'source-in'; const r0 = s.L.rows[0]; q.globalCompositeOperation = 'source-atop'; q.fillStyle = css(o.ink[2] || CREAM); q.fillRect(0, 0, s.w, s.P + r0.y + S * 2); } g.drawImage(c, x, y); return; }
    if (cut === 'initial' && /^[\p{L}\p{N}]/u.test(o.a.name)) {
      const t = cased(o.a.name, o.f), first = t[0], rest = t.slice(1), big = shape(first, { ...o.f, up: false }, o.w * .36 + 2 * PAD, o.h + 2 * PAD, {}), bw = big.w - 2 * big.P, room = o.w - bw - o.h * .025; if (room > o.w * .3 && rest.trim()) {
        const r = shape(rest.trim(), { ...o.f, up: false }, room + 2 * PAD, o.h * .72 + 2 * PAD, { lines: 2, align: 0 }), all = bw + o.h * .025 + r.w - 2 * r.P, x = o.x + (o.align ? (o.w - all) / 2 : 0), y = o.y + o.h - big.h + big.P; pit(g, big, x - big.P, y, 1, o); const x2 = x + bw + o.h * .025 - r.P, y2 = o.y + o.h - r.h + r.P - (big.L.high - r.L.high > 0 ? Math.min(o.h * .1, (big.L.high - r.L.high) / 2) : 0); pit(g, r, x2, y2, 1, o); g.drawImage(tint(big.c, A), x - big.P, y); g.drawImage(tint(r.c, A), x2, y2); return; } }
    if (cut === 'wave') { const pad = o.h * .1, L = set(o.a.name, o.f, o.w - pad, o.h - 2 * pad, o2), [c, q] = sheet(o.w + 2 * PAD, o.h + 2 * PAD); let n = 0; for (const r of L.rows) { q.font = ffont(o.f, r.s); q.textAlign = 'center'; const all = q.measureText(r.t).width; let pre = ''; for (const ch of r.t) { const x0 = q.measureText(pre).width, x1 = q.measureText(pre + ch).width; pre += ch; if (ch === ' ') continue; n++; const u = (x0 + x1) / 2; q.save(); q.translate(PAD + pad / 2 + (o.align ? (o.w - pad - L.wide) / 2 : 0) + r.x + u, PAD + o.h - pad - L.high + r.y - r.u / 2 + Math.sin(u / all * 6.3 + n * .2) * pad * .7); q.rotate((num(o.a.name + n) - .5) * .24); q.fillStyle = css(n % 2 ? A : o.ink[2] || CREAM); q.fillText(ch, 0, r.u / 2); q.restore(); } } const sh = { w: c.width, h: c.height, d: dist(q, c.width, c.height) }; pit(g, sh, o.x - PAD, o.y - PAD, 1, o); g.drawImage(c, o.x - PAD, o.y - PAD); return; }
    s = shape(o.a.name, o.f, o.w * (cut === 'slice' ? .95 : 1) + 2 * PAD, o.h + 2 * PAD, o2); const [x, y] = spot(o, s.w, s.h, s.P), c = tint(s.c, A), c2 = tint(s.c, mix(A, CREAM, .62)); pit(g, s, x, y, 1, o);
    if (cut === 'slice') { for (const r of s.L.rows) { const top = s.P + r.y - r.u - 4 * S, hi = r.u + r.d + 8 * S, cutAt = r.u * (.42 + num(o.a.name) * .2) + 4 * S, sh = r.u * .07; for (let j = 0; j < hi; j++) { const yy = top + j, below = j > cutAt; if (Math.abs(j - cutAt) < 1.5 * S) continue; g.drawImage(below ? c2 : c, 0, yy, s.w, 1, x + (below ? sh : 0), y + yy, s.w, 1); } } return; }
    for (const r of s.L.rows) { const top = s.P + r.y - r.u - 2 * S, hi = r.u + r.d + 4 * S, n = 9, half = r.u * .45; g.drawImage(c, 0, top, s.w, half, x, y + top, s.w, half); let yy = half; for (let i = 0; i < n && yy < hi; i++) { const gap = (1.2 + i * .55) * S, st = Math.max(2 * S, (hi - half) / n); g.drawImage(i % 2 && 0 ? c2 : c, 0, top + yy + gap, s.w, st - gap, x, y + top + yy + gap, s.w, st - gap); yy += st; } }
    
  }
  /** o: name, font (from `choose` or `find`), ink (from `inks`), the box x y w h in dots of the canvas, dpr: how many of those make a CSS pixel, align: 1 for the middle */
  function draw(g, o) { const [way, k] = o.font.look.split(':'), p = { ...o, a: { name: o.name }, f: o.font.f, pic: true }; (way === 'crisp' ? crisp(g, { ...p, stuff: k }) : way === 'dots' ? titled(g, { ...p, dot: 2, stuff: k }) : way === 'machine' ? machine(g, { ...p, gear: k }) : way === 'sleeve' ? sleeve(g, { ...p, cut: k }) : headliner(g, p)); }

  // colours: two from their picture. One that would drown in what is behind the name is swapped
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  function inks(two, behind) { const back = behind || BG, l = [bright(two[0], 235), bright(two[1], 235), CREAM, CORAL], ok = c => ratio(c, back) > 3.4 && ratio(c, BG) > 4.5 && far(c, back) > 120; const a = l.find(ok) || CREAM, b = l.find(c => far(c, a) > 90) || CREAM, c = [CREAM, ...l].find(c => far(c, a) > 90 && ok(c)) || CREAM; return [a, b, c]; }

  // ---- choosing. A name needs a font with all its letters; other alphabets have their own
  const script = s => (/[\u0e00-\u0e7f]/.test(s) ? 'th' : /[\u0600-\u06ff]/.test(s) ? 'ar' : /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(s) ? 'ko' : /[^\u0000-\u052f\u1e00-\u22ff\s]/.test(s) ? 'ja' : '');
  const lacks = (f, s) => [...s].filter(c => f.no?.includes(c) || (/\p{L}/u.test(c) && c > '~' && !f.has(c))).length;
  const family = new Map(), load = (f, name) => { if (f.d && !family.has(f.d)) { const face = new FontFace(`A-${f.d}`, `url(F-${f.d}.woff2)`); document.fonts.add(face); family.set(f.d, face.load().catch(() => null)); } return Promise.all([family.get(f.d), document.fonts.load(ffont(f, 100), `${cased(name, f)}H`).catch(() => null)]); };
  /** a: name, bio (the text about them), genres, year, mood (how light and how colourful their covers are). The best font in which the name still comes out large in a small box */
  async function choose(a) {
    const s = script(a.name); let l = FONTS.filter(f => (f.far || '') === s); if (!s) { const n = l.map(f => lacks(f, a.name)), m = Math.min(...n); l = l.filter((f, i) => n[i] === m); } let best = null;
    for (const { f } of ArtistPick.pick(a, l).slice(0, 14)) { await load(f, a.name); const v = Math.min(...set(a.name, f, 282, 192).rows.map(r => ink('H', f).u * r.s)); if (!best || v > best.v) best = { f, v }; if (v >= 34) break; }
    return { f: best.f, look: ArtistPick.look(a, best.f) };
  }
  // how a choice is kept: "font|look"
  const id = font => `${font.f.k}|${font.look}`, find = s => { const [k, look] = String(s || '').split('|'), f = BY.get(k); return f && look ? { f, look } : null; };
  return { choose, load: (font, name) => load(font.f, name), draw, inks, id, find };
})();
