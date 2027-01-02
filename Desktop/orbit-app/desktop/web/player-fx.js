'use strict';
// Orbit desktop, everything in the full player that reacts. Drums, notes and choruses come from music-ear.js; the
// rest from what Orbit knows: where the song is, when each word is sung, the volume, play and pause, and the mouse.
// OrbitPlayerFx(fp, { track, fresh }) is called by player-term.js each time the full player is drawn. Nothing moves on its own
// when Windows is set to reduce motion.
(() => {
  const B8 = window.OrbitHomeNext.looks.B8, still = matchMedia('(prefers-reduced-motion: reduce)'), $ = (s, e) => e.querySelector(s), INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [150, 56, 36], BONE = [243, 239, 230];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], rnd = (a = 1, b = 0) => b + Math.random() * (a - b), mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  // How hard everything may hit follows the song (music-ear.js, force): a slow sad one gets words that drift in and no shaking, most
  // songs get a light touch, and only loud, dense ones get the full blow.
  const V = window.OrbitVibe, force = () => window.OrbitEar?.force() ?? .35, ramp = (v, a, b) => { const x = clamp((v - a) / (b - a)); return x * x * (3 - 2 * x); }, shake = () => ramp(force(), .6, .92), some = () => ramp(force(), .12, .75) * V.STYLE[V.kind].fx;
  const HEART = ['.#.#.', '#####', '#####', '.###.', '..#..'];
  // a sung word that names one of these brings it into the picture
  const NAMES = [['rain', /^(rain\w*|storm\w*|tears?|cry\w*|pour\w*|rivers?|ocean|sea|waves?|water)$/i], ['fire', /^(fire\w*|burn\w*|flames?|hot|heat|hell|smoke|inferno)$/i], ['hearts', /^(love\w*|lov(er|ers|ing)|hearts?|kiss\w*|darling|baby)$/i], ['stars', /^(stars?|sky|night|nights|tonight|moon\w*|space|dream\w*|heavens?|wish\w*)$/i], ['snow', /^(snow\w*|cold|ice|icy|winter|frozen|freez\w*|christmas)$/i], ['light', /^(lights?|shin\w*|sun\w*|glow\w*|neon|electric\w*|flash\w*|gold\w*|diamonds?|blinding|bright)$/i]];
  const named = w => { const k = w.toLowerCase().replace(/[^\p{L}]/gu, ''); return NAMES.find(n => n[1].test(k))?.[0]; };

  // pixels that fly over the picture, behind the words
  function sparks(stage, after = $('.fp-art', stage), C = 6) {
    let RED = [255, 98, 64], DEEP = [150, 56, 36];
    const cv = document.createElement('canvas'); cv.className = 'fp-fx'; cv.setAttribute('aria-hidden', 'true'); after.after(cv); const g = cv.getContext('2d'); let P = [], raf = 0, last = 0, im = null, W = 0, H = 0, glow = 0; const sky = {};
    const size = () => { W = Math.ceil(stage.clientWidth / C); H = Math.ceil(stage.clientHeight / C); if (!W || !H) return; cv.width = W; cv.height = H; cv.style.width = W * C + 'px'; cv.style.height = H * C + 'px'; im = g.createImageData(W, H); }; new ResizeObserver(size).observe(stage); size();
    const put = (x, y, c, a) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H || a <= B8[y & 7][x & 7]) return; const j = (y * W + x) * 4, d = im.data; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = 255; };
    const born = { rain: n => { for (let i = 0; i < n; i++) P.push({ k: 'drop', x: rnd(W + 20), y: -3, vx: -14, vy: rnd(120, 85), g: 0, life: 3, max: 3, c: BONE }); }, snow: n => { for (let i = 0; i < n * .5; i++) P.push({ k: 'dot', x: rnd(W), y: -1, vx: rnd(5, -5), vy: rnd(16, 8), g: 0, life: 9, max: 9, c: BONE, sway: rnd(6) }); }, fire: n => { for (let i = 0; i < n * 1.6; i++) P.push({ k: 'dot', x: rnd(W), y: H, vx: rnd(6, -6), vy: -rnd(44, 14), g: 0, life: rnd(2.2, .8), max: 2.2, c: Math.random() < .6 ? RED : Math.random() < .5 ? DEEP : [255, 190, 120], sway: rnd(6) }); }, hearts: n => { if (Math.random() < n * .16) P.push({ k: 'heart', x: rnd(W - 6, 2), y: H, vx: rnd(4, -4), vy: -rnd(34, 18), g: 0, life: 3.4, max: 3.4, c: Math.random() < .7 ? RED : BONE, sway: rnd(6) }); }, stars: n => { if (Math.random() < n * .055) P.push({ k: 'comet', x: rnd(W * 1.1, W * .25), y: rnd(H * .3), vx: -rnd(130, 80), vy: rnd(42, 24), g: 0, life: 1.1, max: 1.1, c: BONE }); }, light: () => {} };
    const frame = ms => {
      raf = 0; if (!cv.isConnected || !im) return; if (ms - last < 27) { raf = requestAnimationFrame(frame); return; } const dt = Math.min(.08, (ms - last) / 1000 || .03); last = ms; im.data.fill(0); glow = Math.max(0, glow - dt * .8);
      for (const k in sky) { sky[k] -= dt; if (sky[k] <= 0) delete sky[k]; else born[k](dt * 62); }
      if (glow > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = Math.max(Math.abs(x / W - .5), Math.abs(y / H - .5)) * 2; put(x, y, RED, (q - .62) * 1.5 * glow); }
      P = P.filter(p => { p.life -= dt; p.vy += p.g * dt; p.x += (p.vx + (p.sway ? Math.sin(ms / 500 + p.sway) * 6 : 0)) * dt; p.y += p.vy * dt; const a = clamp(p.life / p.max * 2.4); if (p.k === 'heart') HEART.forEach((r, y) => { for (let x = 0; x < 5; x++) if (r[x] === '#') put(p.x + x, p.y + y, p.c, a); }); else if (p.k === 'comet') for (let i = 0; i < 16; i++) put(p.x - p.vx * i * .008, p.y - p.vy * i * .008, i < 2 ? BONE : RED, a * (1 - i / 16)); else if (p.k === 'key') { for (let i = 0; i < p.len; i++) for (let x = 0; x < 3; x++) put(p.x + x, p.y + i, i < 2 ? BONE : p.c, a * (1 - i / p.len * .85)); } else if (p.k === 'ring') { const r = (1 - p.life / p.max) * W * .7, n = Math.max(12, r * 5 | 0); for (let i = 0; i < n; i++) { const u = i / n * Math.PI * 2; for (let q = 0; q < 3; q++) put(p.x + Math.cos(u) * (r - q), p.y + Math.sin(u) * (r - q) * .6, q ? RED : BONE, a * .9); } } else if (p.k === 'drop') { put(p.x, p.y, p.c, 1); put(p.x, p.y - 1, p.c, .6); put(p.x, p.y - 2, p.c, .4); } else { put(p.x, p.y, p.c, a); if (p.big) { put(p.x + 1, p.y, p.c, a); put(p.x, p.y + 1, p.c, a); put(p.x + 1, p.y + 1, p.c, a); } } return p.life > 0 && p.y < H + 6 && p.y > -12; });
      g.putImageData(im, 0, 0); if (P.length || glow || Object.keys(sky).length) raf = window.OrbitBeat(frame, 20);
    };
    const go = () => { if (!raf && !still.matches) { last = 0; raf = requestAnimationFrame(frame); } }, add = p => { if (P.length < 900) P.push(p); };
    return { tint(c) { RED = c; DEEP = c.map(v => v * .55); }, count: () => P.length, sky: () => Object.keys(sky),
      burst(x, y, n = 26, c, v = 46) { if (still.matches) return; for (let i = 0; i < n; i++) { const a = rnd(Math.PI * 2), s = rnd(v, v * .2); add({ k: 'dot', big: i % 4 === 0, x: x / C, y: y / C, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 12, g: 74, life: rnd(1, .45), max: 1, c: c ? c[i % c.length] : i % 3 ? RED : BONE }); } go(); },
      crumble(r) { if (still.matches) return; const w = r.width / C, h = r.height / C, n = Math.min(110, w * h * .2); for (let i = 0; i < n; i++) add({ k: 'dot', big: i % 5 === 0, x: r.left / C + rnd(w), y: r.top / C + rnd(h), vx: rnd(12, -4), vy: -rnd(26, 3), g: -10, life: rnd(1.2, .4), max: 1.2, c: i % 7 ? RED : BONE }); go(); },
      hearts(x, y) { if (still.matches) return; for (let i = 0; i < 14; i++) add({ k: 'heart', x: x / C + rnd(10, -10), y: y / C + rnd(4), vx: rnd(24, -24), vy: -rnd(62, 24), g: 16, life: rnd(2.4, 1.3), max: 2.4, c: i % 4 ? RED : BONE, sway: rnd(6) }); go(); },
      // a struck note: a bar of light goes up where the note sits, low ones on the left
      key(n, v) { if (still.matches) return; add({ k: 'key', x: W * (.04 + .9 * n), y: H * .6, vx: 0, vy: -rnd(46, 34) * (.6 + v * .7), g: 0, len: 4 + Math.round(v * 9), life: .55 + v * .5, max: 1, c: v > .8 ? [255, 190, 120] : RED }); go(); },
      snare(v) { if (still.matches) return; for (let i = 0, n = 5 + v * 12; i < n; i++) add({ k: 'dot', big: i % 3 === 0, x: rnd(W), y: H * rnd(.7, .5), vx: rnd(10, -10), vy: -rnd(58, 22) * (.5 + v * .6), g: 120, life: rnd(.55, .25), max: .55, c: i % 3 ? BONE : RED }); go(); },
      open(x, y) { if (still.matches) return; glow = 1; for (const d of [0, 1]) add({ k: 'ring', x: x / C, y: y / C, vx: 0, vy: 0, g: 0, life: 1.1 + d * .4, max: 1.1 + d * .4 }); for (let i = 0; i < 190; i++) add({ k: 'dot', big: i % 3 === 0, x: rnd(W), y: H + rnd(4), vx: rnd(18, -18), vy: -rnd(120, 40), g: 70, life: rnd(2, .8), max: 2, c: i % 4 === 0 ? BONE : i % 4 === 1 ? [255, 190, 120] : RED }); go(); },
      scene(k) { if (still.matches) return; if (k === 'light') glow = 1; else { sky[k] = 4.5; if (k === 'stars') for (let i = 0; i < 3; i++) add({ k: 'comet', x: rnd(W * 1.05, W * .4), y: rnd(H * .3), vx: -rnd(130, 80), vy: rnd(42, 24), g: 0, life: 1.1, max: 1.1, c: BONE }); } go(); } };
  }

  // which way and how far every point lies from the planet, worked out once for a picture of this size
  const rays = (e, w, h, far) => { if (e.rays?.w === w && e.rays.h === h) return e.rays; const turn = new Uint8Array(4 * w * h), fade = new Float32Array(4 * w * h); for (let y = 0; y < 2 * h; y++) for (let x = 0; x < 2 * w; x++) { const dx = x - w, dy = y - h, q = Math.sqrt(dx * dx + dy * dy); turn[y * 2 * w + x] = Math.atan2(dy, dx) * 40.7437 + 256 & 255; fade[y * 2 * w + x] = q > far ? 0 : Math.sqrt(1 - q / far); } return (e.rays = { w, h, turn, fade }); };
  // the sky over the song ridges: stars, and the song as a record planet that rises on the left and sets on the right as it plays
  function sky(e, o) {
    const { w, h, A, t } = e, put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return; const j = (y * w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; };
    if (e.starsFor !== w + 'x' + h) { e.starsFor = w + 'x' + h; e.starry = Array.from({ length: w * h / 120 | 0 }, () => [rnd(w), rnd(h * .62), rnd(1, .25), rnd(6)]); }
    const par = e.near * (e.mx / e.c / w - .5) * -9; for (const [x, y, z, p] of e.starry) put(((x + par * z + t * z * .9 + e.fly * z) % w + w) % w, y, mix(INK, BONE, Math.min(1, z * (.36 + .26 * Math.sin(t * 2 + p) + .9 * e.flash))));
    const p = e.drag ?? e.part, r = h * .16 * (1 + (e.ear ? .2 : .1) * (e.kick || 0)), cx = r + (w - 2 * r) * p, cy = h * (.5 - .31 * Math.sin(Math.PI * p) ** .55 - .05 * e.lift), hot = e.drag != null || e.onSun; e.sun = { x: cx, y: cy, r: r * 1.15 };
    // a big chorus: beams of light turn around the planet and reach across the picture
    const lf = e.lift * (e.force ?? 1); if (lf > .12) { const far = w * .75, c = mix(INK, e.a || RED, .5), hi = mix(e.a || RED, BONE, .45), h0 = Math.min(h, h * .75 | 0), pw = lf * (.8 + .6 * e.kick), ray = Float32Array.from({ length: 256 }, (_, i) => { const a = i / 256 * Math.PI * 2; return pw * (Math.max(0, Math.cos(a * 6 + t * .5)) ** 5 + .6 * Math.max(0, Math.cos(a * 10 - t * .35)) ** 9); }); const Q = rays(e, w, h, far), ox = Math.round(cx), oy = Math.round(cy); for (let y = 0; y < h0; y++) { const th = B8[y & 7], row = (y - oy + h) * 2 * w + w - ox; for (let x = 0; x < w; x++) { const l = ray[Q.turn[row + x]] * Q.fade[row + x]; if (l > th[x & 7] + .06) { const j = (y * w + x) * 4, k = l > .78 ? hi : c; o[j] = k[0]; o[j + 1] = k[1]; o[j + 2] = k[2]; } } } }
    const R = r * (hot ? 3.2 : 2.6 + .8 * (e.lift || 0)), gl = A.show(A.glow), spin = t * 2.2 + (e.drag ?? 0) * 60, rim = A.ramp[4];
    const halo = mix(INK, gl, .42); for (let y = Math.max(0, cy - R | 0); y < Math.min(h, cy + R); y++) for (let x = Math.max(0, cx - R | 0); x < Math.min(w, cx + R); x++) { const dx = x - cx, dy = y - cy, q = Math.sqrt(dx * dx + dy * dy) / R; if (q < 1 && (1 - q) ** 1.6 * .85 > B8[y & 7][x & 7]) { const j = (y * w + x) * 4; o[j] = halo[0]; o[j + 1] = halo[1]; o[j + 2] = halo[2]; } }
    const ring = front => { const n = r * 14 | 0; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (Math.sin(a) > 0 !== front) continue; for (const k of [1.62, 1.8]) { const x = Math.cos(a) * r * k, y = Math.sin(a) * r * k * .26; put(cx + x * .95 + y * .3, cy + y * .95 - x * .3, k > 1.7 ? mix(INK, BONE, .55) : hot ? BONE : rim); } } };
    ring(false);
    for (let y = -r | 0; y <= r; y++) for (let x = -r | 0; x <= r; x++) { const q = Math.hypot(x, y); if (q > r) continue; const a = Math.atan2(y, x), l = r * .42; let c; if (q < 1.1) c = INK; else if (q < l) { const b = a - spin, k = q / l * .48; c = A.show(A.col(.5 + Math.cos(b) * k, .5 + Math.sin(b) * k)); } else if (q > r - 1.1) c = hot ? BONE : rim; else { const s = Math.abs(Math.cos(a - .85)) ** 14, m = Math.max(0, Math.cos(a - spin)) ** 40; c = mix([26, 25, 23], rim, clamp((q | 0) % 3 ? .06 + s * .5 + m * .3 : .2 + s * .35)); } put(cx + x, cy + y, c); }
    ring(true);
  }

  // the cover as loose pixels: the mouse pushes them away and they spring back; a new song's cover falls into place
  function bits(cov, fresh, tap = () => send('toggle')) {
    const img0 = $('img', cov); if (!img0) return { blast() {} }; const cv = document.createElement('canvas'); cv.className = 'fp-bits'; cv.setAttribute('aria-hidden', 'true'); cov.append(cv); const N = 48, g = cv.getContext('2d', { willReadFrequently: true }); cv.width = cv.height = N; let src = null, B = null, raf = 0, last = 0, mx = -99, my = -99;
    const load = async () => { if (src) return true; const i = await window.OrbitPix.load(img0.src); if (!i) return false; window.OrbitPix.square(g, i, N); src = g.getImageData(0, 0, N, N).data; g.clearRect(0, 0, N, N); B = new Float32Array(N * N * 4); return true; };
    const frame = ms => {
      raf = 0; if (!cv.isConnected || !B) return; const dt = Math.min(.04, (ms - last) / 1000 || .016); last = ms; const im = g.createImageData(N, N), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] = 13; d[i + 1] = 13; d[i + 2] = 12; d[i + 3] = 255; } let busy = false;
      for (let i = 0; i < N * N; i++) { const j = i * 4, x = i % N, y = i / N | 0; const px = x + B[j], py = y + B[j + 1], dx = px - mx, dy = py - my, q = Math.hypot(dx, dy); if (q < 9) { const f = (1 - q / 9) * 620 / (q + .4); B[j + 2] += dx * f * dt; B[j + 3] += dy * f * dt; } B[j + 2] += -B[j] * 70 * dt; B[j + 3] += -B[j + 1] * 70 * dt; const k = Math.exp(-dt * 7.5); B[j + 2] *= k; B[j + 3] *= k; B[j] += B[j + 2] * dt; B[j + 1] += B[j + 3] * dt; if (Math.abs(B[j]) + Math.abs(B[j + 1]) > .35 || Math.abs(B[j + 2]) + Math.abs(B[j + 3]) > 2) busy = true; const X = Math.round(x + B[j]), Y = Math.round(y + B[j + 1]); if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const n = (Y * N + X) * 4; d[n] = src[j]; d[n + 1] = src[j + 1]; d[n + 2] = src[j + 2]; }
      g.putImageData(im, 0, 0); cv.classList.toggle('on', busy); if (busy || mx > -50) raf = requestAnimationFrame(frame);
    };
    const go = () => { if (!raf && B && !still.matches) { last = performance.now(); raf = requestAnimationFrame(frame); } }, blast = (x, y, v) => { if (!B || still.matches) return; for (let i = 0; i < N * N; i++) { const dx = i % N - x, dy = (i / N | 0) - y, q = Math.hypot(dx, dy) + 2; B[i * 4 + 2] += dx / q * v * rnd(1.3, .5); B[i * 4 + 3] += dy / q * v * rnd(1.3, .5); } go(); };
    cov.addEventListener('pointermove', async e => { if (still.matches) return; const r = cov.getBoundingClientRect(); if (!await load()) return; mx = (e.clientX - r.left) / r.width * N; my = (e.clientY - r.top) / r.height * N; go(); }); cov.addEventListener('pointerleave', () => { mx = my = -99; });
    cov.addEventListener('click', async e => { const r = cov.getBoundingClientRect(); if (await load()) blast((e.clientX - r.left) / r.width * N, (e.clientY - r.top) / r.height * N, 210); tap(); });
    if (fresh && !still.matches) load().then(ok => { if (!ok) return; for (let i = 0; i < N * N; i++) { B[i * 4] = rnd(26, -26); B[i * 4 + 1] = -rnd(50, 8); } cv.classList.add('on'); go(); });
    return { blast };
  }

  // the title: letters type themselves in for a new song, hop under the mouse, and hop as words are sung
  function letters(panel, fresh) {
    const h = $('h1', panel), text = h.textContent; h.setAttribute('aria-label', text); h.innerHTML = text.split(/(\s+)/).map(w => (/^\s*$/.test(w) ? w : [...w].map(c => `<i>${esc(c)}</i>`).join(''))).join(''); const L = [...h.children], real = L.map(n => n.textContent), G = '#%&$+=<>/\\01X';
    const lift = (n, v) => { const s = v ? `${-v}px` : ''; if (n.style.top !== s) n.style.top = s; };
    if (fresh && !still.matches) { const t0 = performance.now(), iv = setInterval(() => { const k = (performance.now() - t0) / 420 * (L.length + 4); L.forEach((n, i) => { n.textContent = i < k - 4 || !/[\x21-\x7e]/.test(real[i]) ? real[i] : i < k ? G[Math.random() * G.length | 0] : G[(i * 7 + k | 0) % G.length]; }); if (k > L.length + 4 || !h.isConnected) { clearInterval(iv); L.forEach((n, i) => { n.textContent = real[i]; }); } }, 40); }
    panel.addEventListener('pointermove', e => { if (still.matches) return; const max = parseFloat(getComputedStyle(h).fontSize) * .24; for (const n of L) { const r = n.getBoundingClientRect(), q = Math.hypot(e.clientX - r.left - r.width / 2, (e.clientY - r.top - r.height / 2) * .7); lift(n, Math.round(Math.max(0, 1 - q / 90) * max / 4) * 4); } }); panel.addEventListener('pointerleave', () => L.forEach(n => lift(n, 0)));
    const hop = u => { if (still.matches || !L.length || panel.matches(':hover')) return; const n = L[clamp(Math.round(u * (L.length - 1)), 0, L.length - 1)]; lift(n, 8); setTimeout(() => lift(n, 0), 150); };
    hop.beat = odd => { if (still.matches || panel.matches(':hover')) return; const q = L.filter((_, i) => i % 2 === odd); q.forEach(n => lift(n, 4)); setTimeout(() => q.forEach(n => lift(n, 0)), 110); }; return hop;
  }

  // the red panel: darker pixels follow the mouse, and a band crosses it with every word
  function plate(panel) {
    const cv = document.createElement('canvas'); cv.className = 'fp-plate'; cv.setAttribute('aria-hidden', 'true'); panel.prepend(cv); const g = cv.getContext('2d'), C = 6; let mx = -999, my = 0, k = 0, W = 0, H = 0, waves = [], raf = 0, last = 0, over = false; new ResizeObserver(() => { W = cv.width = Math.ceil(panel.clientWidth / C); H = cv.height = Math.ceil(panel.clientHeight / C); }).observe(panel);
    const frame = ms => { raf = 0; if (!cv.isConnected || !W) return; if (ms - last < 27) { raf = requestAnimationFrame(frame); return; } const dt = Math.min(.08, (ms - last) / 1000 || .03); last = ms; k += ((over ? 1 : 0) - k) * Math.min(1, dt * 6); waves = waves.filter(v => (v.a += dt) < .9); const im = g.createImageData(W, H), d = im.data; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let l = k * .8 * Math.max(0, 1 - Math.hypot(x - mx, y - my) / 24); for (const v of waves) l += v.p * .5 * (1 - v.a / .9) * Math.exp(-((Math.abs(x - v.x) - v.a * 95) ** 2) / 26); if (l > B8[y & 7][x & 7]) { const j = (y * W + x) * 4; d[j] = 233; d[j + 1] = 78; d[j + 2] = 46; d[j + 3] = 255; } } g.putImageData(im, 0, 0); if (k > .02 || waves.length) raf = window.OrbitBeat(frame, 20); }, go = () => { if (!raf && !still.matches) raf = requestAnimationFrame(frame); };
    panel.addEventListener('pointermove', e => { const r = panel.getBoundingClientRect(); mx = (e.clientX - r.left) / C; my = (e.clientY - r.top) / C; over = true; go(); }); panel.addEventListener('pointerleave', () => { over = false; go(); }); return (u, p) => { waves.push({ x: u * W, a: 0, p }); if (waves.length > 5) waves.shift(); go(); };
  }

  // the words of the song, in the picture. How they look and move is the song's look (vibes-term.js, STYLE; vibes-term.css). A line is
  // shown a few words at a time. Every syllable is its own piece and gets there on its own moment: "in" from just before it, "now"
  // while it is sung (--p runs from 0 to 1 over it), "was" after. Backing words come in smaller underneath, and a pause of more than
  // three seconds counts down to the next line. Never shown together with the lyrics view.
  const SMALL = new Set("a an and are as at be been but by can cause cuz did do for from get got had has have he her his i i'd i'll i'm im in is it it's its just let like me my no not of oh on or our out she so than that that's the their them then there they this to too up us was we were what when who will with you you're your ya yeah uh de der die das und ich du ist la le les el los las un une ein eine y et en que es".split(' '));
  function sets(l, k) {   // the line in sets of a few words, and which of them carry it
    const have = (l.sets ??= {}); if (have[k]) return have[k]; const st = V.STYLE[k], out = []; let q = [], n = 0;
    const W = l.words.map((w, k) => { const c = w.w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''); return { w: w.w, t: w.t, d: w.d, k, sy: V.syl(w), small: SMALL.has(c) || c.length < 2, n: [...w.w].length }; });
    W.forEach((w, i) => { q.push(w); n += w.n + 1; const left = W.length - i - 1, next = W[i + 1]; if (left && (q.length >= st.most || n + next.n > st.chars || (left > 1 && q.length >= 2 && (/[,.!?;:]$/.test(w.w) || next.t - w.t - w.d > .7)))) { out.push(q); q = []; n = 0; } }); if (q.length) out.push(q);
    const hard = [], sung = w => Math.max(...w.sy.map(q => q.m)); W.map(w => [(w.small ? 0 : 1) * (.5 + Math.min(w.d, 1)) + w.n * .04 + (w.k === W.length - 1 ? .25 : 0) + (sung(w) - .5) * .9, w]).sort((x, y) => y[0] - x[0]).forEach(([v, w]) => { if (v > .55 && hard.every(h => Math.abs(h.t - w.t) > .42)) { hard.push(w); w.hard = true; } }); if (!hard.length && W.length) W[W.length - 1].hard = true;
    return (have[k] = out);
  }
  function rows(ws, w, h, cap, most, k) {   // where to break: the biggest lettering, with a word that carries the line alone in its row when that helps
    const N = ws.length, st = V.STYLE[k], sp = V.wide(k, ' '), wd = ws.map(x => V.wide(k, st.up ? x.w.toUpperCase() : st.low ? x.w.toLowerCase() : x.w)); let best = null;
    for (let m = 0; m < 1 << (N - 1); m++) { const R = [[0]]; for (let i = 1; i < N; i++) if (m >> (i - 1) & 1) R.push([i]); else R[R.length - 1].push(i); if (R.length > most) continue;
      let f = R.map(r => Math.min(cap, w / r.reduce((a, i) => a + wd[i] + sp, -sp))); if (st.even) f = f.fill(Math.min(...f)); const H = f.reduce((a, x) => a + x * st.lh, 0), z = Math.min(1, h / H); let v = 0; R.forEach((r, i) => { const F = f[i] * z; for (const q of r) { const x = ws[q]; v += Math.sqrt(x.n) * F * (st.even ? 1 : x.hard ? 2.3 : x.small ? .35 : 1); } if (r.length === 1 && ws[r[0]].small) v *= .8; }); if (st.even) v *= 1 - .06 * R.length; if (!best || v > best.v) best = { v, R: R.map(r => r.map(i => ws[i])), f: f.map(x => x * z) }; }
    return best;
  }
  function pop(stage, art, S, url) {
    const el = document.createElement('div'), type = window.OrbitRetro.typist(el); el.className = 'fp-pop'; el.setAttribute('aria-hidden', 'true'); stage.append(el); let at = -1, box = null, W = [], B = [], bar = null, turn = 0, kind = '', seq = null, seqOf = null, stale = false;
    window.OrbitCoverTones?.(url).then(c => { if (!c) return; ['--a', '--a2', '--a3'].forEach((n, i) => el.style.setProperty(n, `rgb(${c[i].map(Math.round)})`)); S.tint?.(c[0]); });
    const clear = burst => {
      if (box && burst && !still.matches && V.STYLE[kind].soft) { const old = box; old.classList.add('out'); setTimeout(() => old.remove(), 360); box = null; }
      else if (burst && !still.matches) { const r0 = stage.getBoundingClientRect(); for (const n of [...W.map(w => w.n), ...B]) if (n.className.includes('in')) { const r = n.getBoundingClientRect(); S.crumble({ left: r.left - r0.left, top: r.top - r0.top, width: r.width, height: r.height }); } }
      box?.remove(); bar?.remove(); box = bar = null; W = []; B = []; at = -1;
    };
    const mini = () => stage.clientWidth < 480, room = () => { const z = !mini() && window.OrbitRetro.zone(stage); if (z) return z; const w = stage.clientWidth, h = stage.clientHeight, m = Math.max(mini() ? 14 : 24, w * .035); return [m, w - m - (mini() ? 0 : 30), h * (mini() ? .03 : .2), h * (mini() ? .97 : .95)]; };
    const lay = c => {
      const st = V.STYLE[kind], ws = c.ws, [x0, x1, y0, y1] = room(), bv = c.bv, small = mini(), w = x1 - x0 - (y1 - y0) * (small ? .25 : .5), h = (y1 - y0) * (bv ? (small ? .64 : .8) : 1) * .98, best = rows(ws, w, h, Math.max(small ? 26 : 34, h * st.cap * (small && st.even ? 2.1 : 1)), st.rows + (small ? 1 : 0), kind), put = x => esc(st.up ? x.toUpperCase() : st.low ? x.toLowerCase() : x); let n = 0; turn = (turn + 1) % 3;
      box = document.createElement('div'); box.dataset.i = c.i; box.className = `pw s${turn}`; Object.assign(box.style, { left: `${x0}px`, width: `${x1 - x0}px`, top: `${y0}px`, height: `${y1 - y0}px` });
      box.innerHTML = `<p dir="auto">${best.R.map((r, a) => `<em style="font-size:${best.f[a].toFixed(1)}px">${r.map(x => `<span data-k="${x.k}" data-w="${esc(x.w)}" class="${x.hard ? 'hard' : ''}" style="--n:${n++};--r:${rnd(1, -1).toFixed(2)}">${x.sy.map((q, i) => `<i style="--i:${i};--m:${q.m.toFixed(2)}">${put(q.x)}</i>`).join('')}</span>`).join(' ')}</em>`).join('')}${bv ? `<small>${bv.words.map(q => `<b>${esc(q.w)}</b>`).join(' ')}</small>` : ''}</p>`;
      el.append(box); const N = [...box.querySelectorAll('span')]; W = N.map((n, i) => ({ n, w: best.R.flat()[i], sy: [...n.children] })); B = [...box.querySelectorAll('small > b')];
      const I = [...box.querySelectorAll('i')]; for (const n of I) { n.style.transition = n.style.animation = 'none'; n.className = 'in'; }   // measured as sung, which is wider in some looks
      for (const e of box.querySelectorAll('em')) { const q = [...e.children], z = q[q.length - 1], r = (z.offsetLeft + z.offsetWidth - q[0].offsetLeft + (st.grow || 0) * Math.max(...[...e.querySelectorAll('i')].map(n => n.offsetWidth))) / w; if (r > 1) e.style.fontSize = `${parseFloat(e.style.fontSize) / r - .5}px`; }
      for (const n of I) n.className = ''; void box.offsetWidth; for (const n of I) n.style.transition = n.style.animation = '';
    };
    // a syllable gets there: in the hard looks the picture takes the blow, and the word that carries the line throws pixels
    // e: how hard it is sung against the ones around it (0 to 1), which decides how much of all this it gets
    const land = (n, hard, first, e = .5) => {
      if (still.matches || !P.playing) return; const st = V.STYLE[kind], q = shake() * st.hit * (.35 + 1.1 * e), grow = (st.soft ? .05 : .04 + .14 * some()) * e;
      if (e > .35) n.animate([{ scale: 1 }, { scale: 1 + grow, offset: st.soft ? .4 : .18 }, { scale: 1 }], { duration: st.soft ? 620 : 240, easing: 'ease-out', composite: 'add' });
      const big = hard && first, dx = (Math.random() < .5 ? -1 : 1) * (big ? 5 : 1.5) * q, dy = (big ? 9 : 2.5) * q;
      if (q > .06) stage.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px)` }, { transform: `translate(${-dx * .6}px,${-dy * .5}px)` }, { transform: `translate(${dx * .3}px,${dy * .2}px)` }, { transform: 'none' }], { duration: big ? 260 : 110, easing: 'linear' });
      const sp = some() * (.55 + .7 * e); if (!hard || st.soft || sp < .3) return; 
      const r = n.getBoundingClientRect(), r0 = stage.getBoundingClientRect(), y = r.bottom - r0.top - r.height * .12; for (const u of [.1, .9]) S.burst(r.left - r0.left + r.width * u, y, Math.round((first ? 14 : 8) * sp), null, 70 * sp);
    };
    // nothing is sung for a while: how long until the next line
    const wait = (from, next, t) => {
      if (!bar) { const [x0, x1, y0, y1] = room(), c = Math.max(8, Math.floor(Math.min(720, x1 - x0) / 24)); bar = document.createElement('div'); bar.className = 'fp-wait'; bar.innerHTML = '<b></b><s></s>'; Object.assign(bar.style, { left: `${Math.round((x0 + x1 - c * 24) / 2)}px`, width: `${c * 24}px`, top: `${y0}px`, height: `${y1 - y0}px` }); bar.style.setProperty('--c', `${c}px`); bar.style.setProperty('--h', `${y1 - y0}px`); el.append(bar); }
      const p = clamp((t - from) / (next - from)); bar.style.setProperty('--n', Math.round(p * 24)); bar.style.setProperty('--p', p.toFixed(3)); const x = `${Math.max(1, Math.ceil(next - t))}`; if (bar.firstChild.textContent !== x) { bar.firstChild.textContent = x; if (+x <= 3 && !still.matches && !V.STYLE[kind].soft) bar.firstChild.animate([{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
    };
    const line = M => { const out = []; M.lines.forEach((l, i) => { const G = sets(l, kind); G.forEach((ws, j) => { const z = ws[ws.length - 1]; out.push({ i, ws, sure: l.how !== 0, t: ws[0].t, e: z.t + z.d }); }); }); return window.OrbitLyrics.backs(M, out); };
    return { el, clear, step(M, t) {
      const k = V.of(current(), M); if (k !== kind) { clear(false); kind = k; el.dataset.v = k; seqOf = null; } if (seqOf !== M || seq.version !== M.version) { if (seqOf !== M) clear(false); seq = line(M); seq.version = M.version; seqOf = M; stale = !!box; }
      const st = V.STYLE[kind], lead = still.matches ? 0 : st.lead; let j = -1; if (at >= 0 && seq[at]?.t - lead <= t) j = at; while (j + 1 < seq.length && seq[j + 1].t - lead <= t) j++;
      // the next words are set out as soon as these have been sung, so they can be read coming
      if (seq[j + 1] && t > (seq[j]?.e ?? 0) + .08 && seq[j + 1].t - t < .7) j++; const c = seq[j], next = seq[j + 1], gap = next ? next.t - (c?.e ?? 0) : 0;
      if (!c || t > c.e + (gap > 3 ? .7 : 1.6)) { if (box) clear(P.playing); if (gap > 3 && next.t - t > .7) wait(c?.e ?? 0, next.t, t); else if (bar) clear(); return; }
      if (stale) {   // better times came in: the words on screen take them where they stand
        stale = false; if (box && +box.dataset.i === c.i && B.length === (c.bv?.words.length || 0) && B.every((n, k) => n.textContent === c.bv.words[k].w) && c.ws.length === W.length && c.ws.every((w, i) => w.k === W[i].w.k && w.sy.length === W[i].sy.length)) { at = j; c.ws.forEach((w, i) => { W[i].w = w; }); } else clear(false); }
      if (j !== at || !box) { const go = at >= 0 && j === at + 1 && P.playing; clear(go); at = j; lay(c); }
      W.forEach(({ n, w, sy }, a) => { const nx = c.ws[a + 1], z = w.t + w.d, on = t >= w.t && (nx ? t < nx.t : true), cl = `${w.hard ? 'hard' : ''}${t >= w.t - lead ? ' in' : ''}${on ? ' hit' : ''}${on && w.d > .6 && t < z ? ' long' : ''}`; if (n.className !== cl) n.className = cl;
        w.sy.forEach((q, i) => { const s = sy[i], now = t >= q.t && t < Math.min(q.e, w.sy[i + 1]?.t ?? q.e), v = `${t >= q.t - lead ? 'in' : ''}${now ? ' now' : t >= q.t ? ' was' : ''}${now && q.e - q.t > .45 ? ' long' : ''}`; if (t >= q.h && !s.landed) { s.landed = true; if (c.sure && t < q.h + .2) land(s, w.hard, !i, q.m); } if (s.className !== v) s.className = v; if (now) { s.style.setProperty('--p', clamp((t - q.t) / (q.e - q.t)).toFixed(2)); if (q.bend?.length > 1) { let g = q.bend[0]; for (const z of q.bend) if (z[0] <= t) g = z; s.style.setProperty('--y', clamp((g[1] - q.bend[0][1]) * -.035, -.2, .2).toFixed(3)); } } }); });
      B.forEach((n, k) => { const v = t >= c.bv.words[k].t ? 'in' : ''; if (n.className !== v) n.className = v; }); type(t);
    } };
  }

  window.OrbitPixels = { bits, letters, plate, sparks, pop, some, shake };   // for find-term.js and side-term.js
  window.OrbitPlayerFx = (fp, { track, fresh }) => {
    const stage = $('.fp-stage', fp), art = $('.fp-art', fp), S = sparks(stage), cover = bits($('.fp-cov', fp), fresh), hop = letters($('.fp-panel', fp), fresh), wave = plate($('.fp-panel', fp)), vol = document.createElement('div'); vol.className = 'fp-vol'; vol.hidden = true; vol.setAttribute('aria-hidden', 'true'); stage.append(vol);
    const at = ev => { const r = stage.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; }, volume = () => window.orbitDesktopPlayer?.volume ?? .8, me = { S, sung: 0 }, words = pop(stage, art, S, safeImg(track.art));
    me.pop = (M, t) => { if (window.OrbitLab?.raw('skyLyrics') === 'off') { words.clear(); return null; } window.OrbitEar?.now()?.words(M); words.step(M, t); return words.el; }; me.unpop = () => words.clear();
    me.ready = () => { const e = art.art; if (!e) return; e.world = true; e.grow = fresh && !still.matches ? 0 : 1; e.sky = o => sky(e, o); e.vol = () => clamp(.35 + volume() * .82, .35, 1.15); art.lay?.(); };
    me.hit = (u, p, y, sung) => { p *= .3 + .7 * some(); const e = art.art; if (!still.matches) e?.punch?.(u, y ?? .5, p, sung && e.ear ? 0 : p); wave(u, p); if (force() > .4) hop(u); };
    // each word as it is sung
    let li = -1, wi = -1, si = -1, lt = 0;
    me.words = (M, t, el) => {
      let i = -1; while (i + 1 < M.lines.length && M.lines[i + 1].t <= t) i++; const l = M.lines[i]; let k = -1, q = 0; l?.words.forEach((w, n) => V.syl(w).forEach((s, i) => { if (t >= s.h) { k = n; q = i; } })); const first = i !== li || k !== wi; const jump = Math.abs(t - lt) > 1; lt = t; if (!first && q === si) return; si = q; const line = i !== li, was = li; li = i; wi = k; if (jump || !P.playing || k < 0) return;
      const r0 = stage.getBoundingClientRect(), rel = n => { const r = n.getBoundingClientRect(); return { left: r.left - r0.left, top: r.top - r0.top, width: r.width, height: r.height }; };
      if (line && el && was >= 0) for (const n of el.querySelectorAll(`[data-i="${was}"] p > span`)) S.crumble(rel(n));
      const n = el && (el.querySelector(`[data-i="${i}"] span[data-k="${k}"]`) || el.querySelectorAll(`[data-i="${i}"] p > span`)[k]), r = n && rel(n.children[q] || n), u = r ? (r.left + r.width / 2) / r0.width : .08 + .84 * (l.words.length > 1 ? k / (l.words.length - 1) : .5); me.sung++; const m = V.syl(l.words[k])[q].m; if (l.how !== 0) { me.hit(clamp(u), clamp(.2 + .5 * m + (l.words[k].d || .3) * .35, .25, 1) * (first ? 1 : .8), r ? (r.top + r.height / 2) / r0.height : .5, true); if (r && some() * m > .15) S.burst(r.left + r.width / 2, r.top + r.height * .5, Math.round(20 * some() * m), null, 40); } const name = first && named(l.words[k].w); if (name) S.scene(name);
    };
    me.like = b => { const r = b.getBoundingClientRect(), r0 = stage.getBoundingClientRect(); S.hearts(r.left + r.width / 2 - r0.left, r0.height - 6); me.hit(.3, 1); };
    // the picture: a click sends a wave, the record planet can be dragged through the song, and the wheel turns the volume
    let drag = false, moved = false; const near = ev => { const e = art.art; if (!e?.sun || e.kind !== 'ridges') return false; const [x, y] = at(ev), hit = e.over ? e.hov : -1; return Math.hypot(x / e.c - e.sun.x, y / e.c - e.sun.y) < e.sun.r && (hit < 0 || hit === e.now); }, part = ev => { const e = art.art, r = e.h * .16; return clamp((at(ev)[0] / e.c - r) / (e.w - 2 * r)); };
    const tell = p => { art.art.sunTip = `${mmss(p * (P.duration || track.duration || 0))}  Drag to move through the song`; };
    art.addEventListener('pointermove', ev => { const e = art.art; if (!e) return; if (drag) { moved = true; e.drag = part(ev); tell(e.drag); return; } e.onSun = near(ev); if (e.onSun) tell(e.part); }); art.addEventListener('pointerleave', () => { if (art.art && !drag) art.art.onSun = false; });
    art.addEventListener('pointerdown', ev => { if (ev.button || !near(ev)) return; drag = true; moved = false; art.art.drag = art.art.part; art.setPointerCapture(ev.pointerId); ev.preventDefault(); });
    const drop = ev => { if (!drag) return; drag = false; const e = art.art, p = e.drag; e.drag = null; e.onSun = false; if (moved && ev.type === 'pointerup') { const s = p * (P.duration || track.duration || 0); e.hold = [p, performance.now() + 900]; send('seek', { seconds: s }); S.burst(e.sun.x * e.c, e.sun.y * e.c, 34); me.hit(p, 1); } }; art.addEventListener('pointerup', drop); art.addEventListener('pointercancel', drop);
    art.addEventListener('click', ev => { const [x, y] = at(ev); if (moved || near(ev)) { ev.stopPropagation(); ev.preventDefault(); if (!moved) S.burst(x, y, 20); moved = false; return; } S.burst(x, y, 30); if (art.art?.kind !== 'tide') me.hit(x / stage.clientWidth, 1, y / stage.clientHeight); if (art.art && art.art.hov < 0 && art.art.kind === 'ridges') S.scene('stars'); }, true);
    let vt = 0; art.addEventListener('wheel', ev => { ev.preventDefault(); const i = document.querySelector('.studio-volume input'); if (!i) return; i.value = clamp(+i.value - Math.sign(ev.deltaY) * 4, 0, 100); i.dispatchEvent(new Event('input', { bubbles: true })); const v = Math.round(+i.value); vol.innerHTML = `<b>Volume</b><i style="--n:${Math.round(v / 100 * 20)}"></i><span>${v}%</span>`; vol.hidden = false; art.art && (art.art.nudge = performance.now() + 600); clearTimeout(vt); vt = setTimeout(() => { vol.hidden = true; }, 1100); }, { passive: false });
    // pointing at a song in the queue lifts its line in the picture
    const list = $('.fp-next', fp), peek = ev => { const b = ev.target.closest?.('[data-studio-jump]'), e = art.art; if (e) { e.peek = b ? [...list.querySelectorAll('[data-studio-jump]')].indexOf(b) + 1 : -1; art.go?.(); } }; list.addEventListener('pointerover', peek); list.addEventListener('focusin', peek); list.addEventListener('pointerleave', () => { if (art.art) art.art.peek = -1; }); list.addEventListener('focusout', () => { if (art.art) art.art.peek = -1; });
    // the music: every drum hit, struck note and opening chorus, as it is heard
    const thump = $('.fp-cov', fp), np = fp.closest('.studio-np'); let mt = -1, beat = 0, holy = false, wasT = 0;
    const music = () => {
      if (!fp.isConnected) return; if (!np?.hidden) V.of(current()); const e = art.art, s = P.playing && !np?.hidden && !window.orbitAsleep && !still.matches && window.OrbitEar?.now(); if (e) e.fly ??= 0;
      if (!s || !e) { mt = -1; if (holy || beat) { holy = false; beat = 0; words.el.classList.remove('holy'); words.el.style.setProperty('--b', 0); } window.OrbitBeat(music, 200); return; }
      const t = songClock() + .02, ms = performance.now(), dt = Math.min(.1, (ms - wasT) / 1000); wasT = ms; const a = mt, f = some(), q = shake(); mt = t; e.fly += dt * e.lift * 14 * f; const was = beat, d = s.drive(t, force()), w = d.lead; beat = Math.max(d.kick * f, d.pulse * .45 * f); if (beat < .04) beat = 0;
      if (a >= 0 && t > a && t - a < .4) {
        // each part does its own job and no other (music-ear.js, drive); what isn't leading in this stretch of the song stays out of the way
        const G = d.beat && s.beats(); if (G && force() > .5 && w.pulse > .6 && G[d.beat.i][0] > a) hop.beat(G[d.beat.i][1] & 1);
        if (w.low > .6 && d.calm < .8) for (const k of s.between('kicks', a, t)) { wave(.5, (.25 + k.v * .45) * f); if (k.v > .45 && f > .2) thump.animate([{ scale: 1 + .045 * k.v * f }, { scale: 1 }], { duration: 170, easing: 'cubic-bezier(.2,.7,.3,1)' }); }
        if (w.snare > .6 && d.calm < .7) for (const k of s.between('snares', a, t)) if (f > .25) S.snare(k.v * f);
        for (const k of s.between('notes', a, t)) { if (e.look !== 'still' && e.look !== 'folk') S.key(k.n, k.v * (.45 + .55 * f) * (.35 + .65 * w.notes)); (e.notes ??= []).push({ n: k.n, v: k.v }); if (e.notes.length > 12) e.notes.shift(); }
        for (const k of s.openings(a, t)) { if (f < .55 || !k.big) { S.scene('stars'); for (const u of [.2, .5, .8]) e.punch(u, .5, .4 + f * .4); continue; } const sun = e.kind === 'ridges' && e.sun, x = sun ? sun.x * e.c : stage.clientWidth / 2, y = sun ? sun.y * e.c : stage.clientHeight / 2; S.open(x, y); for (const u of [.1, .5, .9]) e.punch(u, .5, 1); for (const u of [.15, .5, .85]) wave(u, 1); cover.blast(24, 24, 130 * f); const m = (x, y) => ({ transform: `translate(${x * q}px,${y * q}px)` }); if (q > .06) stage.animate([m(0, 0), m(-7, 12), m(6, -8), m(-4, 5), m(2, -2), m(0, 0)], { duration: 480, easing: 'linear' }); }
      }
      if (beat !== was) words.el.style.setProperty('--b', beat.toFixed(2)); const h = e.lift > (holy ? .45 : .65) && f > .3; if (h !== holy) { holy = h; words.el.classList.toggle('holy', h); }
      e.force = .35 + .65 * f; e.box && art.go?.(); window.OrbitBeat(music, 20);
    }; music();
    window.OrbitRetro.readouts(fp); fp.fx = me; return me;
  };
})();
