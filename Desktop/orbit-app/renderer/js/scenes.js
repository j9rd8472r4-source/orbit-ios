'use strict';
// The visual "scenes" the waves layer can draw (waves.js owns the audio analysis and calls the chosen scene every frame).
// Every scene is { label, fade, add, bloom, draw(e) } and reads the same live numbers in `e`, so they all follow the song:
//   e.spec[0..NB-1]  smoothed spectrum, bass first      e.F  {rms, bass, mid, high, kick}   fast, per frame
//   e.V  {energy, bright, bassy, punch, bpm}            slow "feel" of the song              e.live  audio is playing
//   e.mood {sad, aggr, lively}  0..1, how the song reads (slow+quiet+dark = sad: colours go cold and muted, scenes slow down)
//   e.spd  speed multiplier from tempo/energy/mood      e.dim  brightness multiplier from mood   e.q  quality 0.4..1 (drops if the GPU struggles)
//   e.M / e.ms  cursor position / how recently it moved e.shocks  clicks (Stage), each {x, y, t}
//   e.c1(a) e.c2(a) e.bone(a)  palette colours (alpha a);  e.col(h, s, l, a)  any colour;  e.hue / e.hue2 / e.sat  the palette itself
// fade: how much of the previous frame is wiped each frame (1 = clean slate, lower = light trails); add: false = normal blending.
// To add a scene: put it in SCENES below; it appears as a button in Stage and in the 1-9 / B keys automatically.

const SCENES = (() => {
  const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const claim = e => { for (const s of e.shocks) if (!s.hit) { s.hit = 1; s.fresh = 1; } };   // mark new clicks once per scene
  const done = e => { for (const s of e.shocks) s.fresh = 0; };
  const lerpHue = (a, b, t) => (a + (((b - a + 540) % 360) - 180) * t + 360) % 360;
  function hsl2rgb(h, s, l, out, o) {   // h degrees, s/l 0..1 -> out[o..o+2] 0..255
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    out[o] = f(0) * 255; out[o + 1] = f(8) * 255; out[o + 2] = f(4) * 255;
  }

  // ---- Ribbons: light-painted strands. Height at a point = that frequency band; the white line is the real waveform ----
  const ph = [0, 0, 0];
  function ribbons(e) {
    const { g, w, steps, env, cy, A, dt, now, F, V, live, c1, c2, bone, disturb, P } = e;
    const sp = (1 + V.bpm / 120) * 2 * (.5 + .6 * e.spd), al = e.light ? .55 : .5, kick = 1 + .55 * F.kick, rough = V.punch * .3, delta = .3 + .55 * V.energy;
    const strands = [
      { f: 2 + V.bassy * 1.8, s: sp * .45, amp: 1, lvl: .55 + F.bass * 1.2, col: c1, lw: 3.4, halo: 15 },
      { f: 4.3 + V.bright * 4, s: -sp * .62, amp: .72, lvl: .55 + F.mid * 1.4, col: c1, lw: 2.2, halo: 9 },
      { f: 9 + V.bright * 11, s: sp, amp: .5, lvl: .4 + F.high * 3, col: c2, lw: 1.5, halo: 6 },
    ];
    const passes = Math.max(2, Math.round(P * e.q));
    strands.forEach((st, k) => {
      ph[k] += dt * st.s * (live ? 1 : -.7);   // idle drift
      for (let p = -1; p < passes; p++) {
        const off = p < 0 ? 0 : (p - (passes - 1) / 2) * delta;
        g.beginPath();
        for (let i = 0; i <= steps; i++) {
          const u = i / steps, x = u * w, d = Math.abs(2 * u - 1);
          let y = cy + A * env[i] * st.amp * st.lvl * kick * Math.sin(TAU * st.f * u + ph[k] + off * (.6 + 1.4 * d));
          y += A * env[i] * rough * Math.sin(u * 61 + now / 110 + k) * .5 + disturb(x, st.amp);
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.lineWidth = p < 0 ? st.halo : st.lw * (.7 + .3 * Math.random());
        g.strokeStyle = st.col(p < 0 ? .07 : al * (p === (passes >> 1) ? 1.15 : .75) * Math.min(1, .35 + F.rms * 4 + (live ? 0 : .2)));
        g.stroke();
      }
    });
    const gain = 1 / Math.max(.22, e.rmsPeak * 2.2);
    g.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, x = u * w, j = Math.floor(u * (e.wav.length - 5)), s = e.ready ? (e.wav[j] + e.wav[j + 1] + e.wav[j + 2] + e.wav[j + 3]) / 4 : 128;
      const y = cy + ((s - 128) / 128) * gain * A * 1.1 * Math.pow(Math.sin(Math.PI * u), .8) + disturb(x, .4);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.lineWidth = 1.3; g.strokeStyle = bone(.7); g.stroke();
  }

  // ---- Gargantua: a black hole with a lensed accretion disk, rendered per pixel at low resolution and smoothed up (no blocks).
  //      Each pixel is mapped to a point on the disk (direct image) and on the light bent around the hole (halo). Disk speed =
  //      tempo/energy; brightness at each radius = the spectrum (bass at the core, treble at the rim); beats flare it; the cursor
  //      drags and tilts it; a click sends a ring through it ----
  const GN = 256, TW = 1024, SPANX = 16, SPANY = 9;      // radius bins, angle bins, view size in hole radii
  const NZ = new Float32Array(TW), DOP = new Float32Array(TW);
  for (let i = 0; i < TW; i++) {
    const x = i / TW * TAU;
    const n = Math.sin(5 * x + 1.3) * .5 + Math.sin(11 * x + 4.1) * .3 + Math.sin(23 * x + 2.2) * .22 + Math.sin(41 * x + .7) * .15 + Math.sin(83 * x + 5.1) * .08;
    NZ[i] = Math.pow(clamp(.5 + .4 * n), 1.5);                 // streaky clumps around the ring
    DOP[i] = .3 + .7 * (1 - Math.cos(x)) / 2;                  // the side moving toward us is brighter
  }
  const hole = { ox: 0, oy: 0, inc: .1, roll: 0, flare: 0, BW: 0, BH: 0, ang: new Float32Array(GN), E: new Float32Array(GN), SH: new Int32Array(GN),
    lut: new Float32Array(256 * 3), gInc: -9, gRoll: -9, gAt: 0 };
  const stars = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random(), d: Math.random(), t: Math.random() * TAU }));
  function holeAlloc(BW) {
    const BH = Math.round(BW * 9 / 16), N = BW * BH, G = hole;
    Object.assign(G, { BW, BH, dr: new Int16Array(N), dp: new Uint16Array(N), hr: new Int16Array(N), hp: new Uint16Array(N), hg: new Float32Array(N), sh: new Float32Array(N), gInc: -9 });
    G.buf = document.createElement('canvas'); G.buf.width = BW; G.buf.height = BH; G.bx = G.buf.getContext('2d'); G.img = G.bx.createImageData(BW, BH);
    G.bloom = document.createElement('canvas'); G.bloom.width = 96; G.bloom.height = 54; G.bl = G.bloom.getContext('2d');
  }
  function holeGeo(inc, roll, y0 = 0, y1 = hole.BH) {   // which disk point / halo point each pixel shows (redone, a quarter of the rows per frame, when the tilt changes)
    const { BW } = hole, si = Math.sin(inc), cr = Math.cos(roll), sr = Math.sin(roll), BH = hole.BH;
    let p = y0 * BW;
    for (let y = y0; y < y1; y++) {
      const v0 = ((y + .5) / BH - .5) * SPANY;
      for (let x = 0; x < BW; x++, p++) {
        const u0 = ((x + .5) / BW - .5) * SPANX, u = u0 * cr + v0 * sr, v = -u0 * sr + v0 * cr, r = Math.hypot(u, v);
        hole.sh[p] = clamp((1 - r) * (BW / SPANX) + .5);   // fractional coverage = smooth shadow edge
        const vs = v / si, rho = Math.hypot(u, vs);
        if (rho >= 1.7 && rho <= 5.6 && !(v < 0 && r < 1)) { hole.dr[p] = ((rho - 1.7) / 3.9 * (GN - 1)) | 0; let a = Math.atan2(vs, u) / TAU; a -= Math.floor(a); hole.dp[p] = (a * TW) | 0; } else hole.dr[p] = -1;
        if (r >= 1 && r <= 2.4) {   // light from the far side of the disk, bent over the top (bright) and under the bottom (fainter)
          hole.hr[p] = ((r - 1) / 1.4 * (GN - 1)) | 0; let a = Math.atan2(-Math.abs(v), u) / TAU; a -= Math.floor(a); hole.hp[p] = (a * TW) | 0;
          hole.hg[p] = Math.exp(-(r - 1) * 2.6) * (v < 0 ? 1.15 : .5);
        } else hole.hr[p] = -1;
      }
    }
  }
  function gargantua(e) {
    const { g, w, h, cy, now, dt, F, V, spec, NB, M, ms, bone } = e, G = hole;
    const R = Math.min(w, e.usable) * (e.stage ? .12 : .1) * (1 + .05 * F.bass);
    const k = 1 - Math.exp(-dt * 3), near = Math.min(1, ms * 1.6);
    G.ox += ((M.x - w / 2) * .16 * near - G.ox) * k; G.oy += ((M.y - cy) * .16 * near - G.oy) * k;
    G.inc += ((.09 + Math.min(1, Math.abs(M.y - cy) / h * 2) * .45 * near) - G.inc) * k;
    G.roll += (((M.x - w / 2) / w) * .35 * near - G.roll) * k;
    claim(e); if (e.shocks.some(s => s.fresh)) G.flare = 1.4;
    G.flare = Math.max(G.flare * Math.exp(-dt * 2.5), F.kick);
    const cx = w / 2 + G.ox, cyy = cy + G.oy, BW = e.q < .7 ? 480 : 720;
    if (G.BW !== BW) holeAlloc(BW);
    if (G.gInc < -5) { holeGeo(G.inc, G.roll); G.gInc = G.inc; G.gRoll = G.roll; G.pass = 0; }
    else {
      if (Math.abs(G.inc - G.gInc) > .003 || Math.abs(G.roll - G.gRoll) > .003) { G.gInc = G.inc; G.gRoll = G.roll; G.pass = 4; }
      if (G.pass > 0) { const q4 = Math.ceil(G.BH / 4), y0 = (4 - G.pass) * q4; holeGeo(G.gInc, G.gRoll, y0, Math.min(G.BH, y0 + q4)); G.pass--; }   // a quarter of the rows per frame: no hitch while you drag it
    }

    for (const s of stars) {   // background stars, bent outward around the hole (gravitational lensing)
      const sx = ((s.x * w - G.ox * s.d * .25) % w + w) % w, sy = s.y * e.usable, dx = sx - cx, dy = sy - cyy, d = Math.hypot(dx, dy) + 1;
      if (d < R * 1.05) continue;
      const kk = 1 + (R * R * 1.6) / (d * d), a = .2 + .5 * s.d * (.6 + .4 * Math.sin(now / 400 + s.t)) + F.high * .35 * s.d;
      g.fillStyle = bone(Math.min(.9, a)); g.beginPath(); g.arc(cx + dx * kk, cyy + dy * kk, .5 + s.d * .9, 0, TAU); g.fill();
    }

    // per-frame tables: emission by radius (from the spectrum), differential rotation, colour ramp
    const speed = .55 * e.spd * ((V.bpm || 110) / 110) * (e.live ? 1 : .35), gain = (1 + .9 * G.flare) * e.dim;
    for (let b = 0; b < GN; b++) {
      const pr = b / (GN - 1), rho = 1.7 + 3.9 * pr, band = Math.min(NB - 1, Math.floor(Math.pow(pr, .8) * NB * .75));
      G.E[b] = (Math.pow(1 - pr, 1.25) * .95 + .1) * Math.min(2.2, .4 + 2.4 * spec[band] * e.norm) * (1 - Math.pow(pr, 6)) * clamp(pr / .06) * gain;
      G.ang[b] = (G.ang[b] + dt * speed * Math.pow(1.7 / rho, 1.5)) % TAU;
      G.SH[b] = ((G.ang[b] / TAU) * TW) | 0;
    }
    const rgb = [0, 0, 0];
    for (let i = 0; i < 256; i++) {
      const t = i / 255; hsl2rgb((e.hue - (1 - t) * 22 + 360) % 360, e.sat / 100 * (1 - .75 * t * t * t), (3 + 90 * Math.pow(t, .85)) / 100, rgb, 0);
      G.lut[i * 3] = rgb[0]; G.lut[i * 3 + 1] = rgb[1]; G.lut[i * 3 + 2] = rgb[2];
    }
    const N = G.BW * G.BH, d = G.img.data, lut = G.lut, E = G.E, SH = G.SH, dr = G.dr, dp = G.dp, hr = G.hr, hp = G.hp, hg = G.hg, sh = G.sh;
    for (let p = 0; p < N; p++) {
      let I = 0, b = dr[p];
      if (b >= 0) I = E[b] * (.45 + .95 * NZ[(dp[p] - SH[b]) & 1023]) * DOP[dp[p]];
      b = hr[p];
      if (b >= 0) I += E[b] * (.45 + .95 * NZ[(hp[p] - SH[b]) & 1023]) * DOP[hp[p]] * hg[p];
      const i = Math.min(255, (I * 115) | 0), kk = Math.min(1, i * 1.3 / 255), cv = sh[p], A = kk + cv * (1 - kk), o = p * 4, c = i * 3;   // disk light over the black shadow
      if (A > 0) { const m = kk / A; d[o] = lut[c] * m; d[o + 1] = lut[c + 1] * m; d[o + 2] = lut[c + 2] * m; }
      d[o + 3] = A * 255;
    }
    G.bx.putImageData(G.img, 0, 0);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const dw = SPANX * R, dh = SPANY * R;
    g.drawImage(G.buf, cx - dw / 2, cyy - dh / 2, dw, dh);
    if (!e.light) {   // bloom: the picture shrunk and blown back up, added on top
      G.bl.drawImage(G.buf, 0, 0, 96, 54); g.globalCompositeOperation = 'lighter'; g.globalAlpha = .55;
      g.drawImage(G.bloom, cx - dw / 2, cyy - dh / 2, dw, dh); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    for (const s of e.shocks) {   // click: a gravitational-wave ring
      const age = (now - s.t) / 1000; if (age > 2.4) continue;
      g.lineWidth = 2; g.strokeStyle = e.c1(.55 * Math.exp(-age * 1.7)); g.beginPath(); g.arc(s.x, s.y, age * 640, 0, TAU); g.stroke();
    }
    done(e);
  }

  // ---- Pulsar: stacked spectrum snapshots drifting away from you (Joy Division's "Unknown Pleasures" cover, but it's your song,
  //      coloured by it). Scrolls smoothly; the cursor and clicks bend the ridges ----
  const pul = { hist: [], last: 0 };
  function pulsar(e) {
    const { g, w, cy, now, env, steps } = e, LINES = 46, PTS = Math.round(140 * Math.max(.6, e.q)), STEP = 64;
    // Play: start a fresh stack, filled at once (not one line every 64 ms). Pause: every line falls flat within a third of a second
    // (they used to wait to be pushed out by new flat lines, 400 ms apiece).
    const wasLive = pul.wasLive; pul.wasLive = e.live;
    if (e.live && !wasLive) { pul.hist = []; pul.last = -1e9; }
    if (!e.live && pul.t) { const k = Math.exp(-(now - pul.t) / 90); for (const a of pul.hist) for (let i = 0; i < a.length; i++) a[i] *= k; }
    pul.t = now;
    if (pul.hist.length < LINES + 1 && now - pul.last >= STEP) {
      while (pul.hist.length < LINES + 1) {
        const a = new Float32Array(PTS);
        for (let i = 0; i < PTS; i++) a[i] = env[Math.round(i / (PTS - 1) * steps)] * (.72 + Math.random() * .56);
        pul.hist.unshift(a);
      }
      pul.last = now;
    }
    if (now - pul.last >= STEP && e.live) {
      pul.last = now - pul.last > STEP * 3 ? now : pul.last + STEP;
      const a = new Float32Array(PTS);
      for (let i = 0; i < PTS; i++) a[i] = env[Math.round(i / (PTS - 1) * steps)] * (.72 + Math.random() * .56);   // a little grit, like the cover
      pul.hist.push(a); if (pul.hist.length > LINES + 1) pul.hist.shift();
    }
    const frac = e.live ? clamp((now - pul.last) / STEP) : 0, n = pul.hist.length;
    const H = e.usable * (e.stage ? .82 : .76), yF = cy + H / 2, sp = H / LINES, x0 = w * (e.stage ? .12 : 0), x1 = w - x0;   // behind the screens the lines run edge to edge
    const body = e.light ? e.bg : `hsl(${e.hue | 0},${(e.sat * .55) | 0}%,${6 + e.mood.lively * 3}%)`;   // ridge fill: a dark tint of the palette, not flat black
    const R = e.w * .07, push = (x, base) => (e.ms > .02 ? sp * 3.2 * e.ms * Math.exp(-(((x - e.M.x) / R) ** 2)) * Math.exp(-(((e.M.y - base) / (sp * 4)) ** 2)) : 0);   // lines near the cursor bulge up, nothing else moves
    const wave = x => { let y = 0; for (const s of e.shocks) { const age = (e.now - s.t) / 1000, d = Math.abs(x - s.x), f = age * 760; y += clamp(Math.sin((d - f) / 17) * 40 * Math.exp(-(((d - f) / 90) ** 2)) * Math.exp(-age * 1.5), -sp * 3, sp * 3); } return y; };
    g.lineJoin = 'round';
    for (let k = 0; k < n; k++) {
      const a = n - 1 - k, pos = a + frac, u = 1 - pos / LINES, snap = pul.hist[k], base = yF - pos * sp;
      if (u <= 0) continue;
      const hk = lerpHue(e.hue2, e.hue, Math.pow(u, .7)), lk = e.light ? 36 : 34 + 40 * u, sk = Math.max(48, e.sat * (.65 + .35 * u)), amp = sp * 4.6 * (1 + .35 * u);
      g.beginPath();
      for (let i = 0; i < PTS; i++) {
        const x = x0 + i / (PTS - 1) * (x1 - x0), y = base - snap[i] * amp - push(x, base, sp) + wave(x) * (.4 + .6 * u);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      const al = Math.min(1, (.3 + .8 * u) * e.dim), edge = lerpHue(hk, e.hue2, .65), gr = g.createLinearGradient(x0, 0, x1, 0);   // bass colour in the middle, treble colour at the edges
      gr.addColorStop(0, e.col(edge, sk, lk, al * .8)); gr.addColorStop(.5, e.col(hk, Math.min(96, sk + 15), lk + 8, al)); gr.addColorStop(1, e.col(edge, sk, lk, al * .8));
      if (u > .72) { g.lineWidth = 7; g.strokeStyle = gr; g.globalAlpha = .12; g.stroke(); g.globalAlpha = 1; }   // glow on the front ridges
      g.lineWidth = .9 + 1.5 * u; g.strokeStyle = gr; g.stroke();
      g.lineTo(x1, base + 1); g.lineTo(x0, base + 1); g.closePath(); g.fillStyle = body; g.fill();   // hides the ridges behind it
    }
  }

  // ---- Warp: a hyperdrive jump. Dashed streaks burst from a bright vanishing point and accelerate outward; tempo, energy and
  //      beats set the speed, the cursor steers, a click punches the jump with a white flash ----
  const newStreak = init => ({ a: Math.random() * TAU, r: init ? Math.random() * Math.random() : .005 + Math.random() * .05, v: .5 + Math.random() * 1.2, l: Math.random() });
  const hyp = { st: Array.from({ length: 1000 }, () => newStreak(true)), sp: .5, vx: 0, vy: 0, boost: 0, flash: 0, was: false };
  const DASH = [[], [], [140, 26], []], LW = [.6, .9, 1.4, 2], ALPHA = [.22, .36, .55, .85];
  function warp(e) {
    const { g, w, h, cy, dt, F, V, now, M, ms, col } = e, W = hyp, near = Math.min(1, ms * 1.6), k = 1 - Math.exp(-dt * 3);
    W.vx += ((M.x - w / 2) * .3 * near - W.vx) * k; W.vy += ((M.y - cy) * .3 * near - W.vy) * k;
    claim(e); if (e.shocks.some(s => s.fresh)) { W.boost = 3.5; W.flash = 1; }
    W.boost *= Math.exp(-dt * 1.3); W.flash *= Math.exp(-dt * 4);
    const target = (e.live ? .3 + V.energy * .9 + F.kick * 1.1 + F.bass * .6 : .1) * (.6 + .5 * e.spd) + W.boost;
    W.sp += (target - W.sp) * (1 - Math.exp(-dt * 5));
    const S = W.sp, vx = w / 2 + W.vx, vy = cy + W.vy, Rmax = Math.hypot(w, e.usable) / 2 * 1.08, n = Math.floor(W.st.length * e.q);
    const B = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], core = new Path2D();
    for (let i = 0; i < n; i++) {
      const s = W.st[i];
      s.r += (s.r * 1.15 + .05) * S * s.v * dt * 1.6;
      if (s.r >= 1) { Object.assign(s, newStreak(false)); continue; }
      const tail = s.r * (.18 + .5 * s.l) * (.35 + S * .8) + .004, ca = Math.cos(s.a), sa = Math.sin(s.a);
      const x1 = vx + ca * s.r * Rmax, y1 = vy + sa * s.r * Rmax, x0 = vx + ca * Math.max(0, s.r - tail) * Rmax, y0 = vy + sa * Math.max(0, s.r - tail) * Rmax;
      const b = Math.min(3, (s.r * 3.2) | 0);
      B[b].moveTo(x0, y0); B[b].lineTo(x1, y1);
      if (b === 3) { core.moveTo(x0, y0); core.lineTo(x1, y1); }
    }
    const hl = e.light ? 36 : 70;
    g.lineCap = 'butt';
    for (let b = 0; b < 4; b++) { g.setLineDash(DASH[b]); g.lineWidth = LW[b]; g.strokeStyle = col(e.hue, e.sat * .8, hl + b * 5, ALPHA[b] * e.dim); g.stroke(B[b]); }
    g.setLineDash([]); g.lineWidth = .8; g.strokeStyle = col(e.hue, 25, e.light ? 15 : 96, .7 * e.dim); g.stroke(core);
    if (W.flash > .02) { g.fillStyle = col(e.hue, 30, 94, .22 * W.flash); g.fillRect(0, 0, w, h); }
    done(e);
  }

  return {
    ribbons:   { label: 'Ribbons',   fade: .32, bloom: true,  draw: ribbons },
    gargantua: { label: 'Gargantua', fade: 1,   bloom: false, add: false, draw: gargantua },
    pulsar:    { label: 'Pulsar',    fade: 1,   bloom: false, add: false, draw: pulsar },
    warp:      { label: 'Warp',      fade: .4,  bloom: false, draw: warp },
  };
})();
