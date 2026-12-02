// Draws Signal's app icons (1024 px PNGs) in the app's look: ink, bone and signal red, sharp and skewed.
// Each becomes an icon set the app can switch to (You › App icon). Run: node ios/Signal/make-icons.js
// Writes Assets.xcassets/<Name>.appiconset/icon.png, Web previews (icons/<Name>.png, 180 px) and a contact sheet.
// shortcut: shapes are tested per sample point (4x4 supersampling), fine for a few icons; use an SVG renderer for more.
const zlib = require('zlib'), fs = require('fs'), path = require('path');

const INK = [7, 7, 7], INK2 = [24, 23, 21], BONE = [236, 230, 214], RED = [255, 51, 34], DIM = [70, 67, 60];
const YELLOW = [255, 194, 26], AMBER = [122, 90, 0];
// Signal 2.3 "Afterglow" (app.config.js signal.accentSoft -> accent -> accentHot), as a gradient over the icon
const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * Math.max(0, Math.min(1, t))));
const SOFT = [255, 214, 107], AMB = [255, 178, 31], HOT = [255, 107, 26], EMBER = [196, 56, 8], WARM_INK = [26, 15, 0];
const afterglow = (u, v) => {
  const t = Math.max(0, Math.min(1, 0.5 * u + 0.62 * v - 0.06));
  return t < 0.48 ? mix(SOFT, AMB, t / 0.48) : t < 0.86 ? mix(AMB, HOT, (t - 0.48) / 0.38) : mix(HOT, EMBER, (t - 0.86) / 0.14);
};   // Signal 2.0's signal yellow (app.config.js signal.accent) and its shadow

// ---- shapes in unit coordinates (0..1, y down); each is (x, y) => inside?
const poly = pts => (x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const circle = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const ring = (cx, cy, r0, r1, a0 = -Math.PI, a1 = Math.PI) => (x, y) => { const d = Math.hypot(x - cx, y - cy), a = Math.atan2(y - cy, x - cx); return d >= r0 && d <= r1 && a >= a0 && a <= a1; };
const seg = (x1, y1, x2, y2, w) => (x, y) => { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - x1 - t * dx, y - y1 - t * dy) <= w / 2; };
const line = (pts, w) => { const s = pts.slice(1).map((p, i) => seg(...pts[i], ...p, w)); return (x, y) => s.some(f => f(x, y)); };
const skew = (k, cy, f) => (x, y) => f(x - k * (y - cy), y);   // lean right as it goes up (Signal's slant)
const and = (...f) => (x, y) => f.every(g => g(x, y));
const not = f => (x, y) => !f(x, y);
const rect = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
// a cut corner (bottom right), like the app's cards
const cut = (x0, y0, x1, y1, c) => poly([[x0, y0], [x1, y0], [x1, y1 - c], [x1 - c, y1], [x0, y1]]);

// ---- the icons: layers painted in order over a gradient ink background
const D = Math.PI / 180;
const ICONS = {
  // 2.34: the default (AppIcon) is "Streak Beacon"; Track Beacon (TrackBeacon) is a choice. Both are finished images.
  // 2.23: the default (AppIcon) was "Track Beacon", a finished image (icon-src/TrackBeacon-1024.png, its SVG beside it),
  // copied in at the end rather than drawn. Signal 2.4's old default, "Pass Through", stays a choice under its own name.
  // "Pass Through": a tilted amber band with the beacon (a dot, waves both ways) cut out of it;
  // the waves carry on past the band's edges, amber outside it and ink inside. Signal's colours, not Orbit's.
  PassThrough: (() => {
    const tilt = (deg, f) => { const c = Math.cos(-deg * D), s = Math.sin(-deg * D); return (x, y) => { const dx = x - 0.5, dy = y - 0.5; return f(0.5 + dx * c - dy * s, 0.5 + dx * s + dy * c); }; };
    const beacon = (rs, w, dot, deg) => (x, y) => circle(0.5, 0.5, dot)(x, y) || rs.some(r =>
      ring(0.5, 0.5, r, r + w, -deg * D, deg * D)(x, y) || ring(0.5, 0.5, r, r + w, (180 - deg) * D, 180 * D)(x, y) || ring(0.5, 0.5, r, r + w, -180 * D, (-180 + deg) * D)(x, y));
    const band = tilt(-10, rect(-0.2, 0.4, 1.2, 0.6));
    // 2.5: a little brighter: a warm brown ground instead of near-black, and the amber lifted toward light
    const ground = (u, v) => mix([78, 44, 10], [34, 19, 3], v * 0.8 + u * 0.2);
    const bright = (u, v) => mix(afterglow(u, v), [255, 236, 180], 0.18);
    return [[ground, rect(0, 0, 1, 1)], [bright, band],
      [(u, v) => (band(u, v) ? ground(u, v) : bright(u, v)), tilt(-10, beacon([0.17, 0.29, 0.41], 0.05, 0.07, 40))]];
  })(),
  // Signal 2.3's default (the Afterglow choice): a rounded play mark sending out two waves, in warm ink on an
  // amber-to-ember gradient, with a soft ember shadow under the mark.
  Afterglow: (() => {
    const tri = [[0.23, 0.30], [0.23, 0.70], [0.55, 0.50]];
    const mark = dx => {
      const t = poly(tri.map(([x, y]) => [x + dx, y + dx])), edge = line([...tri, tri[0]].map(([x, y]) => [x + dx, y + dx]), 0.07);
      const waves = [[0.30, 0.355, 42], [0.42, 0.475, 38]].flatMap(([a, b, deg]) => {
        const cx = 0.33 + dx, cy = 0.5 + dx, m = (a + b) / 2, r = (b - a) / 2, t0 = deg * D;
        return [ring(cx, cy, a, b, -t0, t0), circle(cx + m * Math.cos(t0), cy + m * Math.sin(t0), r), circle(cx + m * Math.cos(t0), cy - m * Math.sin(t0), r)];
      });
      return (x, y) => t(x, y) || edge(x, y) || waves.some(w => w(x, y));
    };
    const shadow = (u, v) => mix(afterglow(u, v), EMBER, 0.6);
    return [[afterglow, rect(0, 0, 1, 1)], [shadow, mark(0.018)], [WARM_INK, mark(0)]];
  })(),
  // Signal 2.0's default (the Volt choice): the slanted beacon in ink on signal yellow, its outer waves cast an amber shadow
  // (the 1.x default, "Beacon 05", stays as the Classic choice: Assets.xcassets/Classic.appiconset)
  Volt: [
    [YELLOW, rect(0, 0, 1, 1)],
    ...[[0.13, 0.175], [0.23, 0.275], [0.33, 0.375]].flatMap(([a, b]) => [[-50, 50], [130, 180], [-180, -130]].map(([x, y]) => [AMBER, skew(-0.2, 0.5, (u, v) => ring(0.5, 0.5, a, b, x * D, y * D)(u - 0.018, v - 0.018))])),
    [AMBER, skew(-0.2, 0.5, circle(0.518, 0.518, 0.07))],
    ...[[0.13, 0.175], [0.23, 0.275], [0.33, 0.375]].flatMap(([a, b]) => [[-50, 50], [130, 180], [-180, -130]].map(([x, y]) => [INK, skew(-0.2, 0.5, ring(0.5, 0.5, a, b, x * D, y * D))])),
    [INK, skew(-0.2, 0.5, circle(0.5, 0.5, 0.07))],
  ],
  // ((•)): a red source sending both ways, slanted
  Beacon: [
    [RED, skew(-0.2, 0.5, circle(0.5, 0.5, 0.08))],
    ...[[0.15, 0.2, BONE], [0.27, 0.32, BONE], [0.39, 0.44, RED]].flatMap(([a, b, c]) => [
      [c, skew(-0.2, 0.5, ring(0.5, 0.5, a, b, -50 * D, 50 * D))], [c, skew(-0.2, 0.5, ring(0.5, 0.5, a, b, 130 * D, 180 * D))], [c, skew(-0.2, 0.5, ring(0.5, 0.5, a, b, -180 * D, -130 * D))]]),
  ],
  // signal strength, slanted; the strongest bar red
  Bars: [0.18, 0.34, 0.5, 0.66].map((x, i) => [i === 3 ? RED : BONE, skew(-0.22, 0.8, rect(x, 0.8 - (0.2 + i * 0.15), x + 0.11, 0.8))]),
  // an oscilloscope trace with one red spike
  Wave: [
    [BONE, line([[0.1, 0.55], [0.3, 0.55], [0.37, 0.42], [0.45, 0.66]], 0.055)],
    [RED, line([[0.45, 0.66], [0.53, 0.2], [0.61, 0.76]], 0.06)],
    [BONE, line([[0.61, 0.76], [0.68, 0.5], [0.9, 0.5]], 0.055)],
  ],
  // the play mark cutting through a bone band
  CutPlay: [
    [BONE, poly([[0.08, 0.66], [0.92, 0.42], [0.92, 0.56], [0.08, 0.8]])],
    [RED, skew(-0.12, 0.5, poly([[0.37, 0.25], [0.37, 0.75], [0.78, 0.5]]))],
  ],
  // a transmitter mast
  Tower: [
    [BONE, line([[0.5, 0.33], [0.35, 0.86]], 0.05)], [BONE, line([[0.5, 0.33], [0.65, 0.86]], 0.05)],
    [BONE, line([[0.41, 0.66], [0.59, 0.66]], 0.04)], [BONE, line([[0.38, 0.77], [0.62, 0.77]], 0.04)], [BONE, line([[0.44, 0.52], [0.56, 0.52]], 0.04)],
    [RED, circle(0.5, 0.27, 0.055)],
    [BONE, ring(0.5, 0.27, 0.11, 0.15, -40 * D, 40 * D)], [BONE, ring(0.5, 0.27, 0.11, 0.15, 140 * D, 180 * D)], [BONE, ring(0.5, 0.27, 0.11, 0.15, -180 * D, -140 * D)],
    [RED, ring(0.5, 0.27, 0.2, 0.24, -35 * D, 35 * D)], [RED, ring(0.5, 0.27, 0.2, 0.24, 145 * D, 180 * D)], [RED, ring(0.5, 0.27, 0.2, 0.24, -180 * D, -145 * D)],
  ],
  // an eye that watches: bone lens, red iris
  Eye: [
    [BONE, and(circle(0.5, 0.98, 0.64), circle(0.5, 0.02, 0.64))],
    [INK, and(circle(0.5, 1.03, 0.62), circle(0.5, -0.03, 0.62))],
    [RED, circle(0.5, 0.5, 0.15)],
    [INK, circle(0.5, 0.5, 0.06)],
    [BONE, circle(0.545, 0.455, 0.022)],
  ],
  // rings of a pulse, cut by a red slash
  Pulse: [
    [BONE, ring(0.5, 0.5, 0.1, 0.15)], [BONE, ring(0.5, 0.5, 0.25, 0.3)], [BONE, ring(0.5, 0.5, 0.4, 0.45)],
    [INK, seg(0.17, 0.83, 0.83, 0.17, 0.16)],
    [RED, seg(0.2, 0.8, 0.8, 0.2, 0.08)],
  ],
  // a blocky S, built from slanted bars, red through the middle
  Blocks: [
    [BONE, skew(-0.18, 0.5, rect(0.26, 0.18, 0.76, 0.3))],
    [BONE, skew(-0.18, 0.5, rect(0.26, 0.18, 0.38, 0.5))],
    [RED, skew(-0.18, 0.5, rect(0.26, 0.44, 0.76, 0.56))],
    [BONE, skew(-0.18, 0.5, rect(0.64, 0.5, 0.76, 0.82))],
    [BONE, skew(-0.18, 0.5, rect(0.26, 0.7, 0.76, 0.82))],
    [BONE, skew(-0.18, 0.5, rect(0.64, 0.18, 0.76, 0.36))],   // the tips that make it an S, not a 5
    [BONE, skew(-0.18, 0.5, rect(0.26, 0.64, 0.38, 0.82))],
  ],
  // TV static with a red play mark in a clear cut-corner window
  Static: [
    [DIM, (x, y) => { const cx = Math.floor(x * 32), cy = Math.floor(y * 32), h = Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453; return h - Math.floor(h) > 0.55; }],
    [INK, cut(0.22, 0.3, 0.78, 0.7, 0.08)],
    [RED, skew(-0.1, 0.5, poly([[0.43, 0.38], [0.43, 0.62], [0.62, 0.5]]))],
  ],
};

const render = (layers, N) => png(N, N, raw(layers, N));
function raw(layers, N) {
  const SS = N >= 512 ? 4 : 3, row = N * 3 + 1, px = Buffer.alloc(N * row);
  for (let y = 0; y < N; y++) {
    px[y * row] = 0;
    for (let x = 0; x < N; x++) {
      const acc = [0, 0, 0];
      for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) {
        const u = (x + (i + 0.5) / SS) / N, v = (y + (j + 0.5) / SS) / N;
        let c = INK.map((k, n) => k + (INK2[n] - k) * (1 - v));   // a faint lift at the top
        for (const [col, f] of layers) if (f(u, v)) c = typeof col === 'function' ? col(u, v) : col;   // a colour or a gradient
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
      }
      const o = y * row + 1 + x * 3;
      for (let n = 0; n < 3; n++) px[o + n] = Math.round(acc[n] / (SS * SS));
    }
  }
  return px;
}

function png(w, h, raw) {
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])) >>> 0, 8 + data.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const here = __dirname, contents = fs.readFileSync(path.join(here, 'Assets.xcassets', 'AppIcon.appiconset', 'Contents.json'));
fs.mkdirSync(path.join(here, 'icons'), { recursive: true });
for (const [name, layers] of Object.entries(ICONS)) {
  const set = path.join(here, 'Assets.xcassets', `${name}.appiconset`);
  fs.mkdirSync(set, { recursive: true });
  fs.writeFileSync(path.join(set, 'Contents.json'), contents);
  fs.writeFileSync(path.join(set, 'icon.png'), render(layers, 1024));
  fs.writeFileSync(path.join(here, 'icons', `${name}.png`), render(layers, 180));
  console.log(name);
}

// The default icon is an image, not a drawing: copy it in (and its 180 px preview, icons/AppIcon.png, is kept as made).
// 2.34: the default is "Streak Beacon" (Dark Aerospace: the striped S on a starfield, the header's four streaks in the
// corner; icon-src/StreakBeacon-1024.png, SVG beside it). 2.23-2.33's "Track Beacon" stays a choice (TrackBeacon set).
fs.copyFileSync(path.join(here, 'icon-src', 'StreakBeacon-1024.png'), path.join(here, 'Assets.xcassets', 'AppIcon.appiconset', 'icon.png'));
fs.mkdirSync(path.join(here, 'Assets.xcassets', 'TrackBeacon.appiconset'), { recursive: true });
fs.writeFileSync(path.join(here, 'Assets.xcassets', 'TrackBeacon.appiconset', 'Contents.json'), contents);
fs.copyFileSync(path.join(here, 'icon-src', 'TrackBeacon-1024.png'), path.join(here, 'Assets.xcassets', 'TrackBeacon.appiconset', 'icon.png'));
console.log('AppIcon (Streak Beacon), TrackBeacon (Track Beacon)');

// A contact sheet of the choices, 3 across.
const all = Object.keys(ICONS), T = 300, G = 24, cols = 3, rows = Math.ceil(all.length / cols);
const W = cols * T + (cols + 1) * G, H = rows * T + (rows + 1) * G, row = W * 3 + 1, sheet = Buffer.alloc(H * row, 40);
for (let y = 0; y < H; y++) sheet[y * row] = 0;
all.forEach((name, i) => {
  const tile = raw(ICONS[name], T);
  const x0 = G + (i % cols) * (T + G), y0 = G + Math.floor(i / cols) * (T + G);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    // rounded like a home-screen icon
    const r = T * 0.22, dx = Math.max(r - x, 0, x - (T - 1 - r)), dy = Math.max(r - y, 0, y - (T - 1 - r));
    if (dx * dx + dy * dy > r * r) continue;
    const o = (y0 + y) * row + 1 + (x0 + x) * 3;
    tile.copy(sheet, o, y * (T * 3 + 1) + 1 + x * 3, y * (T * 3 + 1) + 1 + x * 3 + 3);
  }
});
fs.writeFileSync(path.join(here, 'icons', 'contact-sheet.png'), png(W, H, sheet));
console.log('contact sheet:', all.join(', '));
