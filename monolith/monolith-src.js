// Orbit 3.0: the Monolith cover slab, drawn with three.js (r170, bundled; no CDN).
// Source of Web/monolith.js. Build (needs three@0.170.0 and esbuild):
//   npx esbuild monolith/monolith-src.js --bundle --minify --format=iife --outfile=Web/monolith.js
// Spec: monolith-impl-pack/SPEC.md (approved 2026-12-07). What it does:
//  - one thin portrait slab of two machined halves, in one of three metals picked per song (stable hash, nudged by a
//    confident measured vibe, never three in a row, your own pick always wins)
//  - the real cover as a perfect square on the front, nothing over it; a black glass window of 28 beat pillars under it
//  - a line of light in the seam between the halves, coloured from the cover and reacting to the song (brightness with
//    energy and the beat, hue stepping within ±18° on each bar); a soft glow behind it and on the floor
//  - the slab never moves by itself: a drag turns it (yaw only, clamped) and it springs back, critically damped;
//    a double tap turns it to the back (liner notes) and back again
//  - renders on demand: only while something moves or the song plays, never while the player is hidden
// Honesty: the pulse it reacts to is the measured tempo when VibeAnalyzer has one, otherwise the decorative pulse
// (stage.js); nothing here labels the decorative pulse as measured.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const DIM = { W: 1, H: 1.24, D: 0.062, M: 0.08, GAP: 0.006, R: 0.009 };
DIM.A = DIM.W - 2 * DIM.M;                       // cover square side: 0.84
DIM.AY = DIM.H - DIM.M - DIM.A / 2;              // cover centre height
DIM.WINH = 0.17; DIM.WINY = 0.157;               // pillar window: centre 0.157 above the bottom edge

// Orbit Lab round 2: one set of seven finishes (Nozza dropped brushed titanium, ceramic, bronze and carbon):
// black anodised, polished silver, milled aluminium, champagne satin, cobalt anodised, rose copper, piano black.
const CLASSIC = ['anodised', 'silver', 'milled'], ALL = [...CLASSIC, 'champagne', 'cobalt', 'rose', 'piano'];
const setOf = () => ALL;
let MATERIALS = setOf();
const NAMES = { titanium: 'Brushed titanium', anodised: 'Black anodised', silver: 'Polished silver', milled: 'Milled aluminium', champagne: 'Champagne satin', cobalt: 'Cobalt anodised', rose: 'Rose copper', piano: 'Piano black' };
const BACK_PALETTE = {
  dark: { bg: '#121214', ink: '#ece8e1', mute: '#8d8981', acc: '#7aa8ff' },
  cream: { bg: '#e4dccb', ink: '#15120e', mute: '#5a5145', acc: '#b13a0a' },
};
const backPaletteFor = mat => (['silver', 'milled', 'champagne'].includes(mat) ? 'cream' : 'dark');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

// ------------------------------------------------------------------ material pick
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const MANUAL = 'orbit.mono.manual.v1.';
const manualOf = key => { try { const v = localStorage.getItem(MANUAL + encodeURIComponent(key)); return ALL.includes(v) && MATERIALS.includes(v) ? v : null; } catch { return null; } };
const setManual = (key, m) => { try { if (m) localStorage.setItem(MANUAL + encodeURIComponent(key), m); else localStorage.removeItem(MANUAL + encodeURIComponent(key)); } catch { /* private mode */ } };
const sessionPick = new Map(), recent = []; let lastId = null;   // this session only: what each song got, the play order's materials
function weights(key, reading, auto) {
  const w = Object.fromEntries(MATERIALS.map(m => [m, 1]));
  const h = hash(key); MATERIALS.forEach((m, i) => { w[m] += ((h >>> (i * 8)) & 255) / 255; });
  // same gates as slabs.js selection(): a validated source, at least 8 s analysed, confidence .42 or more
  if (auto && reading && reading.confidence >= 0.42 && reading.analyzedSeconds >= 8) {
    const v = reading.measured || {}, n = x => (typeof x === 'number' ? x : 0.5);
    w.silver += 0.8 * (n(v.brightness) + n(v.spaciousness) - 1);
    w.anodised += 0.8 * (n(v.tension) + n(v.energy) + n(v.bass) - 1.5);
    w.milled += 0.6 * (n(v.brightness) - 0.5); w.champagne += 0.7 * (n(v.warmth) + n(v.acoustic) - 1); w.rose += 0.6 * (n(v.warmth) - 0.5);
    w.cobalt += 0.6 * (n(v.spaciousness) + n(v.tension) - 1); w.piano += 0.6 * (n(v.bass) - n(v.brightness));
  }
  return w;
}
function pickMaterial(track) {
  MATERIALS = setOf();
  const S = window.OrbitSlabs, key = S ? S.key(track) : String(track && track.id);
  const manual = manualOf(key);
  if (manual) return { id: manual, manual: true };
  const auto = !S || S.tune.auto !== false;
  if (sessionPick.has(key) && MATERIALS.includes(sessionPick.get(key))) return { id: sessionPick.get(key), manual: false };
  const w = weights(key, auto && S ? S.record(track) : null, auto);
  let best = MATERIALS.slice().sort((a, b) => w[b] - w[a])[0];
  // variety: never a third in a row in the play order (automatic only; "Automatic slab metal" off is the pure hash)
  if (auto && recent.length >= 2 && recent[recent.length - 1] === best && recent[recent.length - 2] === best) best = MATERIALS[(MATERIALS.indexOf(best) + 1) % MATERIALS.length];
  sessionPick.set(key, best);
  return { id: best, manual: false };
}

// ------------------------------------------------------------------ seam colour
function parseColour(c) {
  let m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); if (m) return [+m[1], +m[2], +m[3]];
  m = /^#?([0-9a-f]{6})$/i.exec((c || '').trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null;
}
// The cover's colour (app.js tintOf), clamped so it always reads as light: saturation ≥ 55%, lightness 50 to 70%.
// No colour (no art, or not resolved yet): Orbit red #ff3b2a.
function seamBase(colour) {
  const rgb = parseColour(colour); if (!rgb) return { h: 5, s: 1, l: 0.58 };
  const [r, g, b] = rgb.map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return { h: (h * 60 + 360) % 360, s: Math.max(0.55, Math.min(1, s)), l: Math.min(0.7, Math.max(0.5, l)) };
}
const hslHex = ({ h, s, l }) => '#' + new THREE.Color().setHSL(((h % 360) + 360) % 360 / 360, s, l).getHexString();

// ------------------------------------------------------------------ textures
function brushedMap() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) { const v = Math.random() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},.16)`; g.fillRect(0, y, 256, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function glowMap() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
// ---- Orbit Lab: procedural texture maps for the Workshop finishes (original; 256 px, made once on first use)
function cvs(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function noiseFn(seed = 1) {
  const P = new Uint8Array(512); let s = seed; for (let i = 0; i < 256; i++) P[i] = i; for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [P[i], P[j]] = [P[j], P[i]]; } for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const f = t => t * t * (3 - 2 * t), L = (a, b, t) => a + (b - a) * t;
  const n = (x, y) => { const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, xf = x - Math.floor(x), yf = y - Math.floor(y), u = f(xf), v = f(yf); return L(L(P[P[X] + Y] / 255, P[P[X + 1] + Y] / 255, u), L(P[P[X] + Y + 1] / 255, P[P[X + 1] + Y + 1] / 255, u), v); };
  return (x, y, oct = 4) => { let v = 0, a = 0.5, fr = 1; for (let i = 0; i < oct; i++) { v += a * n(x * fr, y * fr); a *= 0.5; fr *= 2; } return v / (1 - Math.pow(0.5, oct)); };
}
function dataTex(c, srgb) { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; return t; }
function circRough(S = 256) {   // circular tool path around the cover, like a watch case back
  const c = cvs(S), g = c.getContext('2d'); g.fillStyle = 'rgb(80,80,80)'; g.fillRect(0, 0, S, S); g.globalAlpha = 0.08;
  for (let i = 0; i < 1600; i++) { const r = Math.random() * S * 0.9, a = Math.random() * 7, b = Math.random() < 0.5 ? 0 : 255; g.strokeStyle = `rgb(${b},${b},${b})`; g.lineWidth = Math.random() < 0.2 ? 1.2 : 0.6; g.beginPath(); g.arc(S / 2, S * 0.42, r, a, a + 0.3 + Math.random() * 1.6); g.stroke(); }
  return dataTex(c);
}
function circAniso(S = 128) {
  const c = cvs(S), g = c.getContext('2d'), im = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dx = x / S - 0.5, dy = (1 - y / S) - 0.58, l = Math.hypot(dx, dy) || 1, i = (y * S + x) * 4; im.data[i] = (-dy / l * 0.5 + 0.5) * 255; im.data[i + 1] = (dx / l * 0.5 + 0.5) * 255; im.data[i + 2] = 255; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); return dataTex(c);
}
function speckle(S = 256) { const c = cvs(S), g = c.getContext('2d'); g.fillStyle = '#ece6d8'; g.fillRect(0, 0, S, S); for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < 0.7 ? '#00000030' : '#5a4a3a40'; g.beginPath(); g.arc(Math.random() * S, Math.random() * S, Math.random() * 1.1 + 0.2, 0, 7); g.fill(); } return dataTex(c, true); }
function patina(S = 256) {   // bronze, verdigris settled into the edges; .map (colour) and .rm (G roughness, B metalness)
  const N1 = noiseFn(7), N2 = noiseFn(31), a = cvs(S), b = cvs(S), ga = a.getContext('2d'), gb = b.getContext('2d'), ia = ga.createImageData(S, S), ib = gb.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2, m = Math.min(1, Math.max(0, (N1(u * 9, v * 9, 5) - 0.7 + 0.1 + Math.pow(edge, 8) * 0.18) * 5)), k = 0.85 + N2(u * 40, v * 40, 2) * 0.3, i = (y * S + x) * 4;
    ia.data[i] = (176 + (86 - 176) * m) * k; ia.data[i + 1] = (141 + (160 - 141) * m) * k; ia.data[i + 2] = (87 + (138 - 87) * m) * k; ia.data[i + 3] = 255;
    ib.data[i] = 255; ib.data[i + 1] = (0.32 + 0.53 * m) * 255; ib.data[i + 2] = (1 - 0.9 * m) * 255; ib.data[i + 3] = 255;
  }
  ga.putImageData(ia, 0, 0); gb.putImageData(ib, 0, 0); return { map: dataTex(a, true), rm: dataTex(b) };
}
function carbon(S = 256) { const c = cvs(S), g = c.getContext('2d'); g.fillStyle = '#121214'; g.fillRect(0, 0, S, S); for (let i = 0; i < 450; i++) { const x = Math.random() * S, y = Math.random() * S, r = 3 + Math.random() * 13, a = Math.random() * 7, k = 14 + Math.random() * 46; g.fillStyle = `rgb(${k},${k},${k + 3})`; g.beginPath(); for (let j = 0; j < 5; j++) { const aa = a + j * 1.26 + Math.random() * 0.5, rr = r * (0.4 + Math.random() * 0.8); g.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr * 0.6); } g.fill(); } return dataTex(c, true); }
function shadowMap() { const c = cvs(128), g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.85)'); r.addColorStop(0.5, 'rgba(0,0,0,.4)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); }
// the Workshop materials are made on first use (texture generation costs a few tens of ms each)
function labMaterial(id) {
  if (mats[id]) return mats[id];
  const M = o => new THREE.MeshPhysicalMaterial(o);
  if (id === 'milled') mats[id] = M({ color: 0xc6c9ce, metalness: 1, roughness: 0.34, roughnessMap: circRough(), anisotropy: 1, anisotropyMap: circAniso() });
  else if (id === 'champagne') mats[id] = M({ color: 0xd9c59e, metalness: 1, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  else if (id === 'cobalt') mats[id] = M({ color: 0x1d3c86, metalness: 0.85, roughness: 0.36, clearcoat: 0.7, clearcoatRoughness: 0.15 });
  else if (id === 'rose') mats[id] = M({ color: 0xe3a68e, metalness: 1, roughness: 0.13 });
  else if (id === 'piano') mats[id] = M({ color: 0x060607, metalness: 0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03 });
  return mats[id] || mats.titanium;
}
// ---- Orbit Lab: light rigs (Lab › Light). Each is a small scene of emissive panels baked once into the reflections
// (PMREM); "Neon from cover" is re-baked when the song's colour changes. "Plain room" is the 3.0 lighting.
function rigScene(id, colour) {
  const s = new THREE.Scene(), room = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), new THREE.MeshBasicMaterial({ color: id === 'window' ? 0x1a1c22 : 0x050506, side: THREE.BackSide })); room.position.y = 2; s.add(room);
  const panel = (w, h, col, k, pos, look) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(...look); s.add(m); };
  const O = [0, 0, 0];
  if (id === 'studio') { panel(5, 2.2, 0xffffff, 6, [0, 5.5, 1.5], O); panel(0.8, 5, 0xfff4e6, 4, [-4.5, 2, 1], O); panel(0.8, 5, 0xe6eeff, 3, [4.5, 2, -1], O); panel(3, 0.3, 0xffffff, 3, [0, 0.8, 5], O); }
  else if (id === 'window') { for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) panel(1.3, 1.6, 0xdfeaff, 5, [-5.9, 1.2 + j * 1.8, -1.6 + i * 1.5], [0, 1.5, 0]); panel(6, 6, 0xffe2c0, 0.5, [0, -1.9, 0], [0, 1, 0]); }
  else if (id === 'neon') { const c = new THREE.Color(colour || '#ff3b2a'), hsl = {}; c.getHSL(hsl); const alt = d => new THREE.Color().setHSL((hsl.h + d + 1) % 1, Math.max(0.6, hsl.s), 0.55); panel(0.15, 6, c, 8, [-4, 2, 2], O); panel(0.15, 6, alt(0.12), 6, [4, 2, 1], O); panel(6, 0.15, alt(-0.1), 5, [0, 5.5, -2], O); panel(4, 0.15, 0xffffff, 3, [0, 0.3, 5], O); }
  else if (id === 'dusk') { panel(12, 4, 0xff7a3d, 1.6, [0, 1, -5.9], [0, 1, 0]); panel(12, 4, 0x5a3cff, 1.0, [0, 5, -5.9], [0, 1, 0]); panel(2, 2, 0xffd6a0, 6, [-3, 3, -5.8], [0, 1, 0]); panel(3, 1, 0xffffff, 2, [0, 4, 5], O); }
  else if (id === 'gallery') { for (let i = -2; i <= 2; i++) panel(0.6, 0.6, 0xfff1dc, 9, [i * 2, 5.8, 0], [i * 2, 0, 0]); panel(12, 3, 0xf4efe6, 0.35, [0, 1, -5.9], [0, 1, 0]); panel(2, 0.4, 0xffffff, 3, [0, 1, 5], O); }
  return s;
}
let rigNow = '', rigColour = '', envTex = null, keyLight = null, rimLight = null, tiltX = 0, tiltY = 0;
function setRig(force) {
  if (!renderer) return;
  // Lab round 2: always the 3.0 room reflections (baked once); the key and rim lights take the cover's colour so the
  // light suits each album's art (a warm cover gets warm light, a blue one cool), never more than a tint.
  if (force || !envTex) {
    const pm = new THREE.PMREMGenerator(renderer), old = envTex;
    envTex = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    pm.dispose(); scene.environment = envTex; scene.environmentIntensity = 0.85;
    if (old) old.dispose();
  }
  const tk = baseTo ? `${Math.round(baseTo.h)}:${Math.round(baseTo.s * 100)}:${Math.round(baseTo.l * 100)}` : '';
  if (rigColour !== tk && keyLight && rimLight && baseTo) {
    rigColour = tk;
    const c = new THREE.Color().setHSL((((baseTo.h % 360) + 360) % 360) / 360, baseTo.s, baseTo.l);
    keyLight.color.set(0xfff2e4).lerp(c, 0.22); rimLight.color.set(0xdbe6ff).lerp(c, 0.5);
  }
  if (force) kick();   // never from inside frame(): a second rAF chain there multiplied every frame
}

function pillarCanvas(width = 1024) {
  const h = Math.round(width * DIM.WINH / DIM.A), c = document.createElement('canvas'); c.width = width; c.height = h;
  const g = c.getContext('2d'), N = 28, lv = new Float32Array(N).fill(0.03), seed = Float32Array.from({ length: N }, Math.random);
  return { canvas: c, settled: () => lv.every(v => Math.abs(v - 0.03) < 0.004), draw(t, { playing, beat, colour }) {
    for (let i = 0; i < N; i++) {
      const mid = 1 - Math.abs(i / (N - 1) - 0.5) * 1.1;
      const tgt = playing ? Math.min(1, 0.06 + 0.62 * mid * Math.sin(t * (0.9 + seed[i] * 2.6) + seed[i] * 9) ** 2 + 0.3 * beat * seed[i]) : 0.03;
      lv[i] += (tgt - lv[i]) * (tgt > lv[i] ? 0.55 : 0.10);
    }
    g.clearRect(0, 0, width, h); const w = width / N, base = h - 14;
    for (let i = 0; i < N; i++) {
      const bh = 8 + lv[i] * (h - 34), x = i * w + w * 0.22, bw = w * 0.56, gr = g.createLinearGradient(0, base - bh, 0, base);
      gr.addColorStop(0, colour); gr.addColorStop(1, colour + '70');
      g.fillStyle = gr; g.beginPath();   // 3.0.2: no canvas shadowBlur (it cost several ms a frame on iPhone)
      if (g.roundRect) g.roundRect(x, base - bh, bw, bh, bw / 2); else g.rect(x, base - bh, bw, bh);
      g.fill();
      g.globalAlpha = 0.18; g.fillRect(x, base + 3, bw, Math.min(10, bh * 0.2)); g.globalAlpha = 1;
    }
  } };
}

// ------------------------------------------------------------------ the back: liner notes (spec §6)
function wrapLines(g, text, max, lines) {
  const words = String(text).split(/\s+/), out = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur);
  if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, '') + '…'; }
  return out;
}
function drawBack(data, palKey, width = 1024) {
  const pal = BACK_PALETTE[palKey], H = Math.round(width * (DIM.H - 0.08) / (DIM.W - 0.08));
  const c = document.createElement('canvas'); c.width = width; c.height = H; const g = c.getContext('2d'), P = 92, IW = width - 2 * P;
  g.fillStyle = pal.bg; g.fillRect(0, 0, width, H);
  // fine paper grain
  for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.035)'; g.fillRect(Math.random() * width, Math.random() * H, 2, 2); }
  const T = (t, x, y, f, col = pal.ink, max = IW) => { g.font = f; g.fillStyle = col; g.fillText(t, x, y, max); };
  const sans = (z, w = 500) => `${w} ${z}px "Space Grotesk", -apple-system, sans-serif`;
  const rule = y => { g.globalAlpha = 0.5; g.fillStyle = pal.mute; g.fillRect(P, y, IW, 2); g.globalAlpha = 1; };
  let y = 150;
  g.font = 'italic 400 92px "Instrument Serif", Georgia, serif';
  for (const l of wrapLines(g, data.title, IW, 2)) { T(l, P, y, g.font); y += 84; }
  y -= 22;
  T(data.artist, P, y, sans(36, 600), pal.mute); y += 54;
  if (data.description) { g.font = sans(27); for (const l of wrapLines(g, data.description, IW, 2)) { T(l, P, y, sans(27), pal.mute); y += 36; } }
  y += 34;
  const rows = [['Written by', data.writers], ['Produced by', data.producers], ['Label', data.label], ['Released', data.year], ['Length', data.length], ['ISRC', data.isrc]].filter(r => r[1]);
  rows.forEach(([l, v]) => { T(l, P, y, sans(27), pal.mute); T(String(v), P + 270, y, sans(27, 600), pal.ink, IW - 270); y += 48; });
  y += 4; rule(y); y += 62;
  if (data.awards && data.awards.length) for (const a of data.awards.slice(0, 3)) {
    T(`${a.won ? 'Winner' : 'Nominee'}, ${a.award}`, P, y, sans(29, 600), a.won ? pal.acc : pal.mute);
    if (a.category || a.year) T([a.category, a.year].filter(Boolean).join(', '), P, y + 36, sans(24), pal.mute);
    y += 84;
  } else if (data.awardsState === 'loading') { T('Looking up awards…', P, y, sans(27), pal.mute); y += 56; }
  else if (data.awardsState === 'known') { T('No awards on record for this song.', P, y, sans(27), pal.mute); y += 56; }
  else { T('Awards: not found in MusicBrainz', P, y, sans(27), pal.mute); y += 56; }
  rule(y - 18); y += 70;
  const s = data.stats || {}, cells = [[String(s.plays || 0), 'your plays']];
  if (s.listened) cells.push([s.listened, 'listened']);
  if (s.rank) cells.push(['#' + s.rank, 'in your songs']);
  if (s.bpm) cells.push([s.bpm + ' bpm', 'measured']);
  cells.forEach(([v, l], i) => { const x = P + i * (IW / 4); g.font = '400 44px "Archivo Black", Impact, sans-serif'; g.fillStyle = pal.ink; g.fillText(v, x, y, IW / 4 - 14); T(l, x, y + 38, sans(23), pal.mute, IW / 4 - 14); });
  if (s.firstPlayed) T(`First played ${s.firstPlayed}`, P, y + 100, sans(25), pal.mute);
  T('Sources: ' + (data.sources || ['your plays']).join(' · '), P, H - 56, sans(21), pal.mute);
  return c;
}

// ------------------------------------------------------------------ back data: MusicBrainz, Wikidata, Wikipedia
// Every request goes through the app's relay (orbit://app/net), at most one MusicBrainz request a second, cached per
// song for 30 days. Strict matching: a cleaned title plus the primary artist, and the length when both sides know it;
// anything unclear shows no credits and no awards. Never another song's awards.
const UA = 'OrbitMusicPlayer/3.0.1 (personal iPhone music player)';
async function relay(url, headers = {}) {
  const r = await fetch(`net?r=${encodeURIComponent(JSON.stringify({ url, method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, timeout: 15 }))}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
let mbLast = 0;
async function mb(path) {
  const wait = mbLast + 1100 - Date.now(); mbLast = Math.max(Date.now(), mbLast + 1100);
  if (wait > 0) await new Promise(res => setTimeout(res, wait));
  const url = 'https://musicbrainz.org/ws/2/' + path + (path.includes('?') ? '&' : '?') + 'fmt=json';
  // MusicBrainz answers 503 when it is busy or the rate is exceeded: wait and ask again, twice at most
  for (let i = 0; ; i++) {
    try { return await relay(url); } catch (e) {
      if (i >= 3 || !/HTTP 503/.test(String(e && e.message))) throw e;
      await new Promise(res => setTimeout(res, 3000 * (i + 1)));
      mbLast = Date.now();
    }
  }
}
const fold = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
function cleanTitle(t) {
  return String(t || '')
    .replace(/\s*[([](official|lyric|lyrics|audio|visuali[sz]er|music video|video|hd|hq|4k|remaster(ed)?( \d{4})?|explicit|clean)[^)\]]*[)\]]/gi, '')
    .replace(/\s*[([]\s*(feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+(feat|ft)\.?\s.*$/i, '')
    .replace(/\s*-\s*(official|lyric|lyrics|audio).*$/i, '')
    .trim();
}
const CACHE = 'orbit.mono.back.v2.'   // v2 (3.0.1): v1 cached the songs whose awards were never found, TTL = 30 * 86400e3;
const cacheGet = key => { try { const v = JSON.parse(localStorage.getItem(CACHE + encodeURIComponent(key)) || 'null'); return v && Date.now() - v.at < TTL ? v.data : null; } catch { return null; } };
const cachePut = (key, data) => { try { localStorage.setItem(CACHE + encodeURIComponent(key), JSON.stringify({ at: Date.now(), data })); } catch { /* full */ } };
const pending = new Map();
function facts(track) {
  const S = window.OrbitSlabs, key = S ? S.key(track) : String(track.id);
  const hit = cacheGet(key); if (hit) return Promise.resolve(hit);
  if (pending.has(key)) return pending.get(key);
  const p = lookFacts(track).catch(e => ({ none: true, error: String(e && e.message || e) })).then(d => { if (!d.error) cachePut(key, d); pending.delete(key); return d; });
  pending.set(key, p); return p;
}
async function lookFacts(track) {
  const title = cleanTitle(track.title), artist = ((track.artists || [])[0] || {}).name || '';
  if (!title || !artist) return { none: true };
  const q = `recording:"${title.replace(/"/g, '')}" AND artist:"${artist.replace(/"/g, '')}"`;
  const res = await mb('recording?limit=10&query=' + encodeURIComponent(q));
  const ft = fold(title), fa = fold(artist), dur = +track.duration || 0;
  const ok = (res.recordings || []).filter(r => r.score >= 80 &&   // 3.0.1: a featured artist in the credit scores 84 (Uptown Funk)
    fold(r.title) === ft
    && (r['artist-credit'] || []).some(c => fold(c.name || (c.artist && c.artist.name)) === fa)
    && (!dur || !r.length || Math.abs(r.length / 1000 - dur) <= 6) && !r.video);
  if (!ok.length) { console.log('[monolith] no unambiguous MusicBrainz match for', title, '/', artist); return { none: true, match: { method: 'none', confidence: 0 } }; }
  // the earliest release date among the matches is the song's year; details come from the best-scored match that is
  // tied to a work (the song itself), trying up to three (compilation copies often have no work)
  let best = ok[0], rec = null;
  for (const cand of ok.slice(0, 3)) {
    // (3.0.1: no "labels" here: it isn't an include MusicBrainz takes for a recording, and a refused include fails the
    // whole lookup; a smaller set is the fallback if MusicBrainz refuses this one)
    const r = await mb(`recording/${cand.id}?inc=artist-credits+isrcs+artist-rels+work-rels+work-level-rels+url-rels+releases+release-groups`)
      .catch(() => mb(`recording/${cand.id}?inc=artist-credits+work-rels+url-rels+releases`));
    if (!rec) { rec = r; best = cand; }
    if ((r.relations || []).some(x => x['target-type'] === 'work' && x.work)) { rec = r; best = cand; break; }
  }
  const names = rels => [...new Set(rels.map(r => r.artist && r.artist.name).filter(Boolean))].slice(0, 4).join(', ');
  const relsOf = (o, types) => (o.relations || []).filter(r => r['target-type'] === 'artist' && types.includes(r.type));
  const works = (rec.relations || []).filter(r => r['target-type'] === 'work' && r.work).map(r => r.work);
  const writers = names(works.flatMap(w => relsOf(w, ['composer', 'lyricist', 'writer'])));
  const producers = names(relsOf(rec, ['producer']));
  const dates = ok.map(r => r['first-release-date']).filter(Boolean).sort();
  const year = (rec['first-release-date'] || dates[0] || '').slice(0, 4);
  const rel = (rec.releases || []).slice().sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')))[0];
  const label = rel && rel['label-info'] && rel['label-info'][0] && rel['label-info'][0].label ? rel['label-info'][0].label.name : '';
  const isrc = (rec.isrcs || [])[0] || '';
  // Wikidata: only through MusicBrainz's own identifiers, never a name search (Orbit 3.0.1: 3.0 looked only for a URL
  // link on the recording, which almost no recording has, so no song ever showed awards). In order: a Wikidata link on
  // the recording or its work, then the Wikidata item that records this work's / recording's / single's MusicBrainz id
  // (P435 work, P4404 recording, P436 release group).
  const wdOf = rels => (rels || []).map(r => r.url && r.url.resource).find(u => /wikidata\.org\/wiki\/Q\d+$/.test(u || ''));
  let wdUrl = wdOf(rec.relations) || works.map(w => wdOf(w.relations)).find(Boolean);
  for (const w of works.slice(0, 2)) {
    if (wdUrl) break;
    try { wdUrl = wdOf((await mb(`work/${w.id}?inc=url-rels`)).relations); } catch { /* next */ }
  }
  let qid = wdUrl ? wdUrl.split('/').pop() : '';
  if (!qid) {
    const groups = [...new Map((rec.releases || []).map(r => r['release-group']).filter(Boolean).map(g => [g.id, g])).values()]
      .sort((a, b) => (a['primary-type'] === 'Single' ? 0 : 1) - (b['primary-type'] === 'Single' ? 0 : 1)).slice(0, 2);
    const keys = [...works.slice(0, 2).map(w => `P435=${w.id}`), `P4404=${best.id}`, ...groups.map(g => `P436=${g.id}`)];
    for (const k of keys) {
      try {
        const r = await relay(`https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent('haswbstatement:' + k)}&srlimit=1&format=json`);
        const hit = r.query && r.query.search && r.query.search[0];
        if (hit && /^Q\d+$/.test(hit.title)) { qid = hit.title; break; }
      } catch { /* next */ }
    }
  }
  let awards = [], description = '', usedWd = false;
  if (qid) {
    try {
      const ent = (await relay(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`)).entities[qid];
      usedWd = true;
      const claims = ent.claims || {}, list = [];
      for (const [prop, won] of [['P166', true], ['P1411', false]]) for (const c of claims[prop] || []) {
        const id = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id; if (!id) continue;
        const t = ((c.qualifiers || {}).P585 || [])[0], y = t && t.datavalue ? String(t.datavalue.value.time).slice(1, 5) : '';
        list.push({ id, won, year: y });
      }
      if (list.length) {
        const ids = [...new Set(list.map(a => a.id))].slice(0, 40).join('|');
        const lab = (await relay(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids}&props=labels&languages=en&format=json&origin=*`)).entities || {};
        awards = list.map(a => {
          const name = ((lab[a.id] || {}).labels || {}).en ? lab[a.id].labels.en.value : '';
          const m = /^(.*? Awards?)\s+for\s+(.+)$/i.exec(name);
          return name ? { won: a.won, award: m ? m[1] : name, category: m ? m[2] : '', year: a.year } : null;
        }).filter(Boolean).sort((a, b) => (b.won - a.won) || String(b.year).localeCompare(String(a.year))).slice(0, 3);
      }
      const wiki = ent.sitelinks && ent.sitelinks.enwiki && ent.sitelinks.enwiki.title;
      if (wiki) {
        try { const s = await relay('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(wiki.replace(/ /g, '_')));
          { const m = /^.*?\.(?=\s|$)/.exec(String(s.extract || '')); description = (m ? m[0] : '').slice(0, 160); } } catch { /* optional */ }
      }
    } catch { awards = []; }
  }
  console.log('[monolith] matched', title, '/', artist, '→', best.id, 'score', best.score, 'wikidata', qid || 'none', 'awards', awards.length);
  return { writers, producers, label, year, isrc, awards, description, sources: ['MusicBrainz', ...(usedWd ? ['Wikidata'] : [])], match: { method: 'title+artist', confidence: best.score / 100 } };
}

// ------------------------------------------------------------------ the scene
let pivot, turnX = 0, turnY = 0, turnMoving = false, contact = null;
let renderer = null, scene, camera, slab, mats = {}, seamM, halo, pool, artMat, backMat, pilMat, pillars, pilTex, glowTex;
let compiled = false;
let canvas = null, host = null, track = null, material = 'titanium', coverTex = null, backTex = null, cssW = 0, cssH = 0, card = 0;
let raf = 0, last = 0, t = 0, pilAt = 0, fade = 1, tiltMoving = false;
let base = seamBase(null), baseFrom = base, baseTo = base, baseK = 1, seamSt = { hue: null }, flash = 0, lastBeatN = -1, seamHex = '#ff3b2a';
const yaw = (() => { let x = 0, v = 0, tg = 0, rest = 0; const w = 3.2; return {
  get: () => x, back: () => rest !== 0,
  drag(dx) { tg = rest + Math.max(-0.45, Math.min(0.45, dx * 0.0035)); },
  release() { tg = rest; },
  flip() { rest = rest ? 0 : Math.PI; tg = rest; },
  reset() { x = v = tg = rest = 0; },
  snap() { x = tg; v = 0; },
  step(dt) { const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { v += (w * w * (tg - x) - 2 * w * v) * h; x += v * h; } return x; },
  settled: () => Math.abs(tg - x) < 1e-3 && Math.abs(v) < 1e-3,
}; })();

function build() {
  canvas = document.createElement('canvas'); canvas.className = 'mono-gl'; canvas.setAttribute('aria-hidden', 'true');
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { renderer = null; return false; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));   // the cover stays sharp
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const key = new THREE.DirectionalLight(0xfff2e4, 1.5); key.position.set(-2, 3, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0xdbe6ff, 1.1); rim.position.set(2.5, 2.5, -3); scene.add(rim);
  keyLight = key; rimLight = rim;
  const brushed = brushedMap();
  mats.titanium = new THREE.MeshPhysicalMaterial({ color: 0xa9adb3, metalness: 1, roughness: 0.26, roughnessMap: brushed, anisotropy: 0.9 });
  mats.anodised = new THREE.MeshPhysicalMaterial({ color: 0x1b1d21, metalness: 0.9, roughness: 0.40, clearcoat: 0.6, clearcoatRoughness: 0.18 });
  mats.silver = new THREE.MeshPhysicalMaterial({ color: 0xd4d7db, metalness: 1, roughness: 0.10 });
  glowTex = glowMap();
  pillars = pillarCanvas(1024); pilTex = new THREE.CanvasTexture(pillars.canvas); pilTex.colorSpace = THREE.SRGBColorSpace;

  const { W, H, D, GAP, R, A, AY, WINH, WINY } = DIM, half = D / 2 - GAP / 2;
  // Orbit 3.0.1: the slab turns about its own centre (pivot), so a finger can tilt it as well as spin it, like the 2.x card
  pivot = new THREE.Group(); pivot.position.y = H / 2; scene.add(pivot);
  slab = new THREE.Group(); slab.position.y = -H / 2; pivot.add(slab);
  const body = new THREE.Group(); slab.add(body); slab.userData.body = body;
  for (const sgn of [1, -1]) { const m = new THREE.Mesh(new RoundedBoxGeometry(W, H, half, 5, R), mats.titanium); m.position.set(0, H / 2, sgn * (half / 2 + GAP / 2)); body.add(m); }
  seamM = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const seam = new THREE.Mesh(new THREE.BoxGeometry(W - GAP, H - GAP, GAP), seamM); seam.position.y = H / 2; slab.add(seam);
  const glowM = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  halo = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 2.1), glowM); halo.position.set(0, H / 2, -D / 2 - 0.03); halo.visible = false;   // 3.0.2: no glow behind the slab (it read as a light patch above it)
  pool = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.8), glowM.clone()); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.003; pool.visible = false; scene.add(pool);   // 4.4: no light pool or shadow under the slab (Nozza: it read as a floating shadow)
  // Orbit Lab: a soft contact shadow where the object meets the floor (weight; under the seam's light pool)
  contact = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.32), new THREE.MeshBasicMaterial({ map: shadowMap(), transparent: true, depthWrite: false, opacity: 0.85 })); contact.rotation.x = -Math.PI / 2; contact.position.y = 0.0015; contact.visible = false; scene.add(contact);
  const front = D / 2 + 0.0005;
  const lip = new THREE.Mesh(new THREE.PlaneGeometry(A + 0.008, A + 0.008), new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.4 })); lip.position.set(0, AY, front + 0.0002); slab.add(lip);
  artMat = new THREE.MeshPhysicalMaterial({ color: 0x1a1a1c, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.25 });
  const art = new THREE.Mesh(new THREE.PlaneGeometry(A, A), artMat); art.position.set(0, AY, front + 0.0006); slab.add(art);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(A, WINH), new THREE.MeshPhysicalMaterial({ color: 0x030304, roughness: 0.06, clearcoat: 1 })); win.position.set(0, WINY, front + 0.0002); slab.add(win);
  pilMat = new THREE.MeshBasicMaterial({ map: pilTex, transparent: true, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const pil = new THREE.Mesh(new THREE.PlaneGeometry(A - 0.02, WINH - 0.012), pilMat); pil.position.set(0, WINY, front + 0.0008); slab.add(pil);
  backMat = new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 0.7 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.08, H - 0.08), backMat); back.rotation.y = Math.PI; back.position.set(0, H / 2, -front - 0.0006); slab.add(back);
  buildObjects();
  setRig(true);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); }, false);
  canvas.addEventListener('webglcontextrestored', () => { kick(); }, false);
  return true;
}
function setMaterialMesh(id) {
  material = id;
  const m = mats[id] || labMaterial(id);
  slab.userData.body.children.forEach(x => { x.material = m; });
}

// ------------------------------------------------------------------ Orbit Lab: other objects (Lab › Object)
// The cassette and the jewel case share the slab's pivot, finger turn, flip, cover texture and liner-notes back.
// Cassette: the tape winds from the left spool to the right as the song plays (the spools are the progress bar); they
// turn only while playing. Jewel case: the booklet (the cover) under a clear hinged lid on a black tray.
let objKind = 'monolith', cassette = null, jewel = null, trackArt = null;
const SIZE = { monolith: { w: 1, h: DIM.H }, cassette: { w: 1, h: 0.64 }, jewel: { w: 1, h: 0.88 } };
function labelCanvas(tr, img) {
  const W = 1024, H = 420, c = cvs(W, H), g = c.getContext('2d');
  g.fillStyle = '#f3ecd6'; g.fillRect(0, 0, W, H);
  if (img) { const side = Math.min(img.width, img.height); g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2 + side * 0.4, side, side * 0.12, 0, 0, W, 70); } else { g.fillStyle = '#ff2e88'; g.fillRect(0, 0, W, 70); }
  g.fillStyle = seamHex; g.fillRect(0, 70, W, 8);
  g.fillStyle = '#16141c'; g.font = '50px "Permanent Marker", cursive'; g.save(); g.translate(50, 140); g.rotate(-0.02);
  let title = cleanTitle(tr && tr.title) || ''; while (title.length > 3 && g.measureText(title).width > W - 200) title = title.slice(0, -2) + '…'; g.fillText(title, 0, 0); g.restore();
  g.font = '46px "Archivo Black", sans-serif'; g.fillText('A', W - 96, 140);
  g.font = '24px "JetBrains Mono", monospace'; const art = ((tr && tr.artists) || []).map(a => a && a.name).filter(Boolean).join(', ').toUpperCase(); g.fillText(('C-60 · ' + art).slice(0, 52), 50, 400);
  g.clearRect(262, 172, 500, 150); g.strokeStyle = '#16141c'; g.lineWidth = 4; g.strokeRect(262, 172, 500, 150);
  const t = dataTex(c, true); return t;
}
function buildObjects() {
  // cassette
  {
    const G = new THREE.Group(), W = 1, H = 0.636, D = 0.11;
    const shellM = new THREE.MeshPhysicalMaterial({ color: 0x1d1c22, roughness: 0.25, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.15, sheen: 0.3 });
    const shell = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 4, 0.02), shellM); shell.position.y = H / 2; G.add(shell);
    const labelM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, transparent: true, alphaTest: 0.5 });
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.36), labelM); label.position.set(0, H * 0.62, D / 2 + 0.001); G.add(label);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.13), new THREE.MeshPhysicalMaterial({ color: 0x0a0a0c, roughness: 0.05, clearcoat: 1 })); win.position.set(0, H * 0.62 - 0.03, D / 2 + 0.0004); G.add(win);
    const tapeM = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.45, metalness: 0.2 }), hubM = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.4 });
    const spools = [-0.17, 0.17].map(x => { const g = new THREE.Group(); const pack = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.03, 48), tapeM); pack.rotation.x = Math.PI / 2; g.add(pack); const hub = new THREE.Group(); hub.add(new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 8, 24), hubM)); for (let i = 0; i < 6; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.02), hubM); t.position.set(Math.cos(i / 6 * 6.283) * 0.026, Math.sin(i / 6 * 6.283) * 0.026, 0); t.rotation.z = i / 6 * 6.283; hub.add(t); } hub.position.z = 0.017; g.add(hub); g.position.set(x, H * 0.6, 0.02); G.add(g); return { pack, hub }; });
    const screwM = new THREE.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 1, roughness: 0.3 });
    for (const [x, y] of [[-0.46, 0.03], [0.46, 0.03], [-0.46, H - 0.03], [0.46, H - 0.03], [0, 0.05]]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.004, 16), screwM); sc.rotation.x = Math.PI / 2; sc.position.set(x, y, D / 2 + 0.002); G.add(sc); }
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.02), new THREE.MeshStandardMaterial({ color: 0x15141a, roughness: 0.5 })); lip.position.set(0, 0.07, D / 2 + 0.004); G.add(lip);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.03, 0.006, D + 0.002), seamM); seam.position.y = H * 0.5; G.add(seam);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.06, H - 0.06), backMat); back.rotation.y = Math.PI; back.position.set(0, H / 2, -D / 2 - 0.001); G.add(back);
    G.visible = false; pivot.add(G);
    cassette = { G, H, label, labelM, spools, ang: [0, 0] };
  }
  // jewel case
  {
    const G = new THREE.Group(), W = 1, H = 0.88, D = 0.075;
    const black = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.35, clearcoat: 0.4 });
    const tray = new THREE.Mesh(new RoundedBoxGeometry(W, H, D * 0.5, 3, 0.006), black); tray.position.set(0, H / 2, -D * 0.25); G.add(tray);
    const spine = new THREE.Mesh(new RoundedBoxGeometry(0.06, H, D, 3, 0.006), black); spine.position.set(-W / 2 + 0.03, H / 2, 0); G.add(spine);
    const booklet = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.86), artMat); booklet.position.set(0.03, H / 2, 0.002); G.add(booklet);
    const lid = new THREE.Mesh(new RoundedBoxGeometry(W - 0.06, H, 0.012, 2, 0.004), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false }));
    lid.position.set(0.03, H / 2, D * 0.25); G.add(lid);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.004, H - 0.02, D * 0.9), seamM); edge.position.set(W / 2 - 0.004, H / 2, 0); G.add(edge);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.04, H - 0.04), backMat); back.rotation.y = Math.PI; back.position.set(0, H / 2, -D * 0.5 - 0.001); G.add(back);
    G.visible = false; pivot.add(G);
    jewel = { G, H };
  }
}
function setObject(kind) {
  if (!renderer || !SIZE[kind]) return;
  objKind = kind;
  const sz = SIZE[kind];
  slab.visible = kind === 'monolith'; cassette.G.visible = kind === 'cassette'; jewel.G.visible = kind === 'jewel';
  pivot.position.y = sz.h / 2;
  slab.position.y = -DIM.H / 2; cassette.G.position.y = -sz.h / 2; jewel.G.position.y = -sz.h / 2;
  contact.scale.set(1, 1, 1);
  cssW = 0; layout(); kick();
}

// ------------------------------------------------------------------ cover and back textures
function coverBitmap(url) {
  if (!url) return Promise.resolve(null);
  if (!/^https:\/\//.test(url)) {   // data: or same-origin (downloaded covers): never tainted, load directly
    return new Promise(res => { const im = new Image(); im.onload = () => createImageBitmap(im).then(res, () => res(null)); im.onerror = () => res(null); im.src = url; });
  }
  // same-origin through the relay, so WebGL never sees a cross-origin (tainted) picture
  return fetch(`net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 20 }))}`)
    .then(r => (r.ok ? r.blob() : null)).then(b => (b && b.size > 200 ? createImageBitmap(b) : null)).catch(() => null);
}
function squareTexture(bm) {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const side = Math.min(bm.width, bm.height);   // cropped square, object-fit: cover
  g.drawImage(bm, (bm.width - side) / 2, (bm.height - side) / 2, side, side, 0, 0, S, S);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; return tx;
}
const fmtLen = s => { s = Math.round(+s || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
const fmtMs = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
async function backData(tr, withFacts) {
  const S = window.OrbitSlabs;
  let st = { plays: 0, ms: 0, rank: null, first: null };
  try { st = await window.orbitLocal.call('songStats', [tr.id]); } catch { /* local only */ }
  const tempo = S && S.tempo(tr);
  const f = withFacts && typeof withFacts === 'object' ? withFacts : {};
  const artist = (tr.artists || []).map(a => a && a.name).filter(Boolean).join(', ');
  const year = f.year || '';
  const sources = ['your plays', ...(f.sources || []), 'YouTube'];
  return {
    title: cleanTitle(tr.title) || tr.title, artist,
    description: f.description || (year ? `${year} ${tr.album ? 'single' : 'song'} by ${artist}${tr.album ? `, from the album ${tr.album}` : ''}.` : tr.album ? `From the album ${tr.album}.` : ''),
    writers: f.writers, producers: f.producers, label: f.label, year, length: fmtLen(tr.duration), isrc: f.isrc,
    // 3.0.2: 'loading' while the lookup runs (never a premature "No awards"), 'unknown' when no sure match was found
    awards: f.awards || [], awardsState: withFacts === 'loading' ? 'loading' : withFacts && !withFacts.none ? 'known' : 'unknown',
    stats: { plays: st.plays || 0, listened: st.ms ? fmtMs(st.ms) : '', rank: st.rank, bpm: tempo ? Math.round(tempo.bpm) : null,
      firstPlayed: st.first ? new Date(st.first).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '' },
    sources,
  };
}
let backSeq = 0;
async function paintBack(tr, f) {
  const my = ++backSeq;
  try { await Promise.all(['italic 92px "Instrument Serif"', '600 36px "Space Grotesk"', '44px "Archivo Black"'].map(x => document.fonts.load(x))); } catch { /* fallbacks */ }
  const d = await backData(tr, f);
  if (my !== backSeq || tr !== track) return;
  const tx = new THREE.CanvasTexture(drawBack(d, backPaletteFor(material))); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
  if (backTex) backTex.dispose(); backTex = tx;
  backMat.map = tx; backMat.color.set(0xffffff); backMat.needsUpdate = true; kick();
}
let backFacts = null;
function loadFacts(tr) {
  backFacts = null;
  let done = false;
  facts(tr).then(f => { done = true; if (tr !== track) return; backFacts = f || null; paintBack(tr, backFacts); });
  return () => done;
}

// ------------------------------------------------------------------ layout and loop
function layout() {
  if (!host || !renderer) return;
  const r = host.getBoundingClientRect(); if (!r.width || !r.height) return;
  const cs = getComputedStyle(document.getElementById('player') || document.documentElement);
  card = parseFloat(cs.getPropertyValue('--np-card-size')) || Math.min(r.width, 330);
  // the canvas reaches up to the top of the screen, so a tilting slab is never cut off under the top bar
  const pl = document.getElementById('player'), pr = pl ? pl.getBoundingClientRect() : { top: 0 };
  const ext = Math.max(0, Math.round(r.top - pr.top));
  if (r.width === cssW && r.height === cssH && camera.userData.card === card && camera.userData.ext === ext) return;
  cssW = r.width; cssH = r.height; camera.userData.card = card; camera.userData.ext = ext;
  renderer.setSize(cssW, cssH + ext, false); canvas.style.width = cssW + 'px'; canvas.style.height = (cssH + ext) + 'px';
  canvas.style.top = (-ext) + 'px'; canvas.style.bottom = 'auto';
  camera.aspect = cssW / cssH;
  if (ext) camera.setViewOffset(cssW, cssH, 0, -ext, cssW, cssH + ext); else camera.clearViewOffset();
  // the slab's width on screen is the card size; its centre sits slightly above the middle (room for the floor glow)
  const vis = cssH / card, d = vis / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const cy = SIZE[objKind].h / 2 - (cssH * 0.04) / card;
  camera.position.set(0, cy + d * 0.12, d); camera.lookAt(0, cy, 0); camera.updateProjectionMatrix();
  kick();
}
const visible = () => { const p = document.getElementById('player'); return !!(host && host.isConnected && p && p.classList.contains('open') && !p.classList.contains('nightstand') && !document.hidden && !(window.coverIsHidden && window.coverIsHidden())); };
function kick() { if (!raf && renderer && visible()) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
function frame(now) {
  raf = 0;
  if (!visible()) return;
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
  const pulse = window.stagePulse || { playing: false, energy: 0, beatN: 0 };
  const S = window.OrbitSlabs, beatLight = !S || (S.tune.glow == null ? 1 : S.tune.glow) > 0, playing = !!pulse.playing;
  // the seam's base colour cross-fades over 400 ms when the song (cover) changes
  if (baseK < 1) {
    baseK = Math.min(1, baseK + dt / 0.4);
    const k = baseK * baseK * (3 - 2 * baseK), dh = ((baseTo.h - baseFrom.h + 540) % 360) - 180;
    base = { h: baseFrom.h + dh * k, s: baseFrom.s + (baseTo.s - baseFrom.s) * k, l: baseFrom.l + (baseTo.l - baseFrom.l) * k };
  }
  if (pulse.beatN !== lastBeatN) { lastBeatN = pulse.beatN; if (playing) flash = 1; }
  flash *= Math.exp(-dt * 6);
  const energy = Math.max(0, Math.min(1, pulse.energy || 0)), bar = Math.floor((pulse.beatN || 0) / 4);
  const hueT = playing && beatLight ? base.h + [0, 12, -10, 18, -18, 6][((bar % 6) + 6) % 6] : base.h;
  seamSt.hue = seamSt.hue == null ? hueT : seamSt.hue + ((((hueT - seamSt.hue + 540) % 360) - 180)) * Math.min(1, dt / 0.3);
  const lvl = !beatLight ? 0.8 : !playing ? 0.5 : 0.55 + 0.45 * energy + 0.35 * flash;
  const sat = Math.min(1, base.s + (playing && beatLight ? 0.1 * energy : 0));
  const col = new THREE.Color().setHSL(((seamSt.hue % 360) + 360) % 360 / 360, sat, base.l);
  seamM.color.copy(col).multiplyScalar(2.2 * lvl);
  const spill = lvl * 0.6;
  halo.material.color.copy(col); halo.material.opacity = 0.26 * spill / 0.6 * fade;
  pool.material.color.copy(col); pool.material.opacity = 0.30 * spill / 0.6 * fade;
  seamHex = '#' + col.getHexString();
  // pillars: ≤ 30 fps
  let pillarsMoving = playing || !pillars.settled();
  if (now - pilAt > 33) { pilAt = now; pillars.draw(t, { playing, beat: flash, colour: seamHex }); pilTex.needsUpdate = true; }
  // yaw (drag, flip): critically damped, no pitch, no roll, no coasting
  // the finger's turn (gestures.js: drag any way, flick to spin, settles face front) on top of the flip spring
  const y = yaw.step(dt); pivot.rotation.set(turnX, y + turnY, 0, 'XYZ');
  if (baseK >= 1 && keyLight) setRig();   // the light's cover tint (cheap; no-op when unchanged)
  // Lab › Tilt light: the key light slides with the phone's tilt (the object itself never moves)
  keyLight.position.set(-2 + tiltX * 2.6, 3 - tiltY * 1.6, 3); rimLight.position.set(2.5 - tiltX * 1.5, 2.5 + tiltY, -3);
  let spinning = false;
  if (objKind === 'cassette') {
    const p = window.labProgress ? window.labProgress() : 0, rmin = 0.05, rmax = 0.14;
    const rl = Math.sqrt(rmin * rmin + (rmax * rmax - rmin * rmin) * (1 - p)), rr = Math.sqrt(rmin * rmin + (rmax * rmax - rmin * rmin) * p);
    cassette.spools[0].pack.scale.set(rl, 1, rl); cassette.spools[1].pack.scale.set(rr, 1, rr);
    const pace = window.OrbitLab ? window.OrbitLab.pace() : 1;
    if (playing && pace) { const v = 0.048 * dt * pace; cassette.ang[0] -= v / rl; cassette.ang[1] -= v / rr; spinning = true; }
    cassette.spools[0].hub.rotation.z = cassette.ang[0]; cassette.spools[1].hub.rotation.z = cassette.ang[1];
  }
  renderer.render(scene, camera);
  const moving = spinning || tiltMoving || turnMoving || !yaw.settled() || baseK < 1 || flash > 0.01 || pillarsMoving || Math.abs(seamSt.hue - hueT) > 0.2;
  if (moving) raf = requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ public API (app.js, gestures.js)
const API = {
  ok: () => !!renderer,
  // put the slab into the player's stage element (the same canvas and WebGL context every time)
  attach(el, tr) {
    if (window.OrbitLab && window.OrbitLab.get('object') === 'flat') return false;   // Lab › Object › Flat cover: app.js's flat picture
    if (!renderer && !build()) return false;
    const want = window.OrbitLab ? window.OrbitLab.get('object') : 'monolith';
    if (want !== objKind) setObject(want);
    setRig();
    host = el; el.appendChild(canvas); cssW = cssH = 0;
    if (tr && (!track || track.id !== tr.id || (tr.art && trackArt !== tr.art))) this.setTrack(tr);   // Lab: a found album cover replaces a thumbnail
    requestAnimationFrame(layout); kick();
    // Orbit 4.2: shaders compiled now (the player is usually still closed: prebuilt), not in the first frame of opening it
    if (!compiled) { compiled = true; setTimeout(() => { try { renderer.compile(scene, camera); } catch { /* compiled at first draw instead */ } }, 0); }
    return true;
  },
  setTrack(tr) {
    trackArt = tr && tr.art;
    if (!renderer) return;
    track = tr; yaw.reset();
    if (cassette) { const old = cassette.labelM.map; cassette.labelM.map = labelCanvas(tr, null); cassette.labelM.needsUpdate = true; if (old) old.dispose(); } flash = 0; turnX = turnY = 0; if (window.orbitSpinReset) window.orbitSpinReset();
    const pick = pickMaterial(tr);
    if (lastId !== tr.id) { lastId = tr.id; recent.push(pick.id); recent.splice(0, Math.max(0, recent.length - 6)); }
    setMaterialMesh(pick.id);
    // the cover: dark until it arrives, then the real art (old textures disposed)
    if (coverTex) { coverTex.dispose(); coverTex = null; }
    artMat.map = null; artMat.color.set(0x1a1a1c); artMat.needsUpdate = true;
    const want = tr;
    coverBitmap(tr.art).then(bm => {
      if (!bm || want !== track) return;
      coverTex = squareTexture(bm);
      if (cassette) { const old = cassette.labelM.map; cassette.labelM.map = labelCanvas(tr, bm); cassette.labelM.needsUpdate = true; if (old) old.dispose(); }
      bm.close && bm.close();
      artMat.map = coverTex; artMat.color.set(0xffffff); artMat.needsUpdate = true; kick();
    });
    if (backTex) { backTex.dispose(); backTex = null; backMat.map = null; backMat.color.set(0x121214); backMat.needsUpdate = true; }
    const cached = cacheGet(window.OrbitSlabs ? window.OrbitSlabs.key(tr) : String(tr.id));
    paintBack(tr, cached || 'loading');
    loadFacts(tr);
    kick();
  },
  // the cover's colour (rgb()/hex or null): the seam cross-fades to it
  setColour(c) { const b = seamBase(c); baseFrom = base; baseTo = b; baseK = 0; kick(); },
  material: () => material,
  materialName: id => NAMES[id || material],
  // "Next metal": the three in turn; your choice for this song is saved and always wins
  nextMaterial() {
    if (!track || !renderer) return null;
    MATERIALS = setOf();
    const id = MATERIALS[(MATERIALS.indexOf(material) + 1) % MATERIALS.length];
    setManual(window.OrbitSlabs ? window.OrbitSlabs.key(track) : track.id, id);
    setMaterialMesh(id); paintBack(track, backFacts || 'loading'); kick();
    return NAMES[id];
  },
  autoMaterial() {
    if (!track) return null;
    const key = window.OrbitSlabs ? window.OrbitSlabs.key(track) : track.id;
    setManual(key, null); sessionPick.delete(key);
    const pick = pickMaterial(track); setMaterialMesh(pick.id); paintBack(track, backFacts || 'loading'); kick();
    return NAMES[pick.id];
  },
  isManual: tr => !!manualOf(window.OrbitSlabs ? window.OrbitSlabs.key(tr) : tr.id),
  drag(dx) { if (reduce.matches) return; yaw.drag(dx); kick(); },
  release() { yaw.release(); kick(); },
  flip() {
    if (reduce.matches) {   // Reduce Motion: a 150 ms fade instead of the turn
      canvas.style.transition = 'opacity 75ms'; canvas.style.opacity = '0';
      setTimeout(() => { yaw.flip(); yaw.snap(); kick(); canvas.style.opacity = '1'; }, 80);
      return;
    }
    yaw.flip(); kick();
  },
  showingBack: () => yaw.back(),
  // 3.0.2: the next songs' liner notes are looked up while this one plays, so their backs are ready when they start
  prefetch(list) { (list || []).slice(0, 2).forEach((tr, i) => tr && tr.title && setTimeout(() => facts(tr).catch(() => {}), 4000 + i * 6000)); },
  // the slab's rectangle on screen (client px): its width is the card size, centred, a little above the middle
  box() {
    if (!host || !card) return null;
    const r = host.getBoundingClientRect(), w = card, h = card * SIZE[objKind].h, cx = r.left + r.width / 2, cy = r.top + r.height / 2 - r.height * 0.04;
    return { left: cx - w / 2, right: cx + w / 2, top: cy - h / 2, bottom: cy + h / 2, width: w, height: h };
  },
  // Orbit 3.0.1: the 2.x finger feel. gestures.js owns the physics (degrees) and sets the angle every frame.
  turn(rxDeg, ryDeg, moving) { if (reduce.matches) return; turnX = -rxDeg * Math.PI / 180;   // CSS rotateX and three.js x turn opposite ways
    turnY = ryDeg * Math.PI / 180; turnMoving = !!moving; kick(); },
  seam: () => seamHex,
  // Orbit Lab
  tilt(x, y) { tiltX = x; tiltY = y; tiltMoving = Math.abs(x) + Math.abs(y) > 0.002; kick(); },
  object: () => objKind,
  labRefresh() { if (!renderer) return; setRig(); if (track) { const pick = pickMaterial(track); setMaterialMesh(pick.id); paintBack(track, backFacts || 'loading'); } kick(); },
  layout, kick, stop,
  // exposed for tests
  _pick: pickMaterial, _seamBase: seamBase, _cleanTitle: cleanTitle,
};
window.OrbitMonolith = API;
addEventListener('resize', () => { cssW = 0; layout(); });
document.addEventListener('visibilitychange', () => (document.hidden ? stop() : kick()));
// Orbit Lab: a change of finish set or light applies to the slab showing now

