'use strict';
// Orbit desktop, the old computer in the picture: how the words type themselves out (typist), where they go (zone) and the readouts of
// what Orbit hears (readouts). The words and the readouts share one set of measures, so they can't meet. Used by player-fx.js, for the
// full player and for the cover in the side panel; the lettering's glow is in vibes-term.css.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), still = matchMedia('(prefers-reduced-motion: reduce)'), INK = '#0d0d0c', BONE = '#f3efe6', RED = '#ff6240', DIM = '#b5b0a5', PLATE = '#0d0d0cf2';
  const mmss = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

  // ---- the lettering. A syllable types itself out as it is sung, letter by letter behind the cursor, and glows like an old screen: on
  // its first moment it flares, splits into colours and jumps, by how hard it is sung (--m), and the glow fades after it. What is still
  // to come is a row of dashes. The letters keep their places from the start, in every script, so nothing moves while a line is typed.
  // The classes now, was and in are set by player-fx.js, and so is --p, how far a syllable has been sung.
  function typist(pop) {
    const cur = document.createElement('b'); cur.className = 'cur'; let holder = null;
    const letter = (s, st, t) => {
      const L = (s.letters ??= [...s.textContent]), p = +s.style.getPropertyValue('--p') || 0, m = clamp(+s.style.getPropertyValue('--m') || .3, .15), n = st === 0 ? 0 : st === 2 ? L.length : Math.min(L.length, Math.ceil(clamp(p * 2.2) * L.length)), key = st ? n : -1;
      if (s.shown !== key) { s.shown = key; s.innerHTML = `<s>${esc(L.slice(0, n).join(''))}</s><u>${esc(L.slice(n).join(''))}</u>`; }
      if (st !== 1) return; const age = Math.max(0, t - s.began), g = (Math.round((m * Math.exp(-age * 5) + .12) * 20) / 20).toFixed(2), x = age < .16 && m > .5 && !still.matches ? `${((Math.random() - .5) * .16 * m).toFixed(3)}em` : '0em';
      if (s.g !== g) s.style.setProperty('--g', (s.g = g)); if (s.x !== x) s.style.setProperty('--x', (s.x = x)); cur.style.transform = still.matches ? '' : `scale(${(1 + (n === L.length ? p * .45 * m : 0)).toFixed(2)},${(1 + .25 * m * clamp(1 - age * 4)).toFixed(2)})`;
    };
    return t => {
      const I = pop.querySelectorAll('.pw:not(.out) i'); if (!I.length) return; let live = false; holder = I[0];
      for (const s of I) { const now = s.classList.contains('now'), past = s.classList.contains('was'); if (now && s.began == null) s.began = t; letter(s, now ? 1 : past ? 2 : 0, t); if (now || past) { holder = s; live = now; } }
      if (cur.parentNode !== holder.firstChild) holder.firstChild.append(cur); if (!live) cur.style.transform = ''; cur.classList.toggle('idle', !live);
    };
  }

  // ---- where things go, in a picture of W by H
  const measures = (W, H) => { const u = clamp(Math.min(W / 1000, H / 540), .62, 1.5), strip = 28 * u, low = H - strip - 8 * u; return { u, strip, low, bars: [18 * u, low - 92 * u, 252 * u, 92 * u], log: [W - 230 * u, low - 92 * u, 212 * u, 92 * u], reach: k => .16 * H * (1.3 + .25 * k) }; };
  const sun = stage => { const e = stage.querySelector('.fp-art')?.art; return e?.world && e.kind === 'ridges' && e.sun ? e : null; };
  // The words get the largest free place when a line comes up: under the planet across the whole picture, between the two panels, or
  // beside the planet while it is low (it rises at the start of a song and sets at the end). They stay there until that line is over.
  function zone(stage) {
    const e = sun(stage), W = stage.clientWidth, H = stage.clientHeight; if (!e) return null; const q = measures(W, H), u = q.u, x = e.sun.x * e.c, y = e.sun.y * e.c, r = q.reach(1) + 10 * u, y0 = Math.max(56 * u, y + r), panels = q.bars[1] - 20 * u;
    const Z = [[1, 24 * u, W - 24 * u, y0, panels], [1, q.bars[0] + q.bars[2] + 20 * u, q.log[0] - 20 * u, y0, q.low - 12 * u], x < W / 2 ? [.8, x + r + 14 * u, W - 24 * u, 60 * u, panels] : [.8, 24 * u, x - r - 14 * u, 60 * u, panels]];
    let best = null; for (const [k, a, b, c, d] of Z) { const size = k * Math.min((d - c) * 1.06, (b - a) / 5.8); if (!best || size > best[0]) best = [size, a, b, c, d]; } const [size, a, b, c, d] = best, h = Math.min(d - c, Math.max(size * 1.1, 60 * u)), m = (c + d) / 2; return [a, b, m - h / 2, m + h / 2];
  }

  // ---- the readouts, over everything else in the picture: a crosshair on the planet, meters, a log of every hit and the sound of the
  // last seconds. The lines of the crosshair stop at the words. d: what is heard now (music-ear.js, drive), s: the song, or neither
  function draw(g, W, H, e, d, s, t, log, hole) {
    const { u, strip, bars, log: box, reach } = measures(W, H), x = e.sun.x * e.c, y = e.sun.y * e.c, r = reach(d?.kick || 0), put = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, say = (c, v, x, y) => { g.fillStyle = c; g.fillText(v, x, y); };
    g.clearRect(0, 0, W, H); g.lineWidth = Math.max(1.5, 2 * u); g.strokeStyle = RED; g.font = `600 ${Math.max(11, Math.round(16.5 * u))}px Term, monospace`; g.textBaseline = 'middle';
    const line = (...p) => { g.beginPath(); p.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke(); }, parts = (a, b, on, c, d) => (on && c < b && d > a ? [[a, c], [d, b]] : [[a, b]]).filter(q => q[1] - q[0] > 2);
    const [hx0, hy0, hx1, hy1] = hole || [0, 0, 0, 0], inX = x > hx0 && x < hx1, inY = y > hy0 && y < hy1; g.globalAlpha = .55; g.setLineDash([4 * u, 8 * u]);
    for (const [a, b] of [[0, x - r], [x + r, W]]) for (const [p, q] of parts(a, b, inY, hx0, hx1)) line([p, y], [q, y]); for (const [a, b] of [[0, y - r], [y + r, H - strip]]) for (const [p, q] of parts(a, b, inX, hy0, hy1)) line([x, p], [x, q]);
    g.setLineDash([]); g.globalAlpha = 1; const k = 16 * u; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) line([x + a * r, y + b * (r - k)], [x + a * r, y + b * r], [x + a * (r - k), y + b * r]);
    const w = 150 * u, over = y - r - 34 * u > 4, tx = over ? clamp(x - r, 8, W - w - 8) : x > W * .78 ? x - r - w - 10 * u : x + r + 10 * u, ty = over ? y - r - 34 * u : 12 * u; put(PLATE, tx, ty, w, 26 * u); say(BONE, `x ${x.toFixed(0).padStart(3, '0')} y ${y.toFixed(0).padStart(3, '0')}`, tx + 6 * u, ty + 13 * u); if (t % 1 < .5) put(RED, tx + w - 13 * u, ty + 5 * u, 8 * u, 16 * u);
    put(PLATE, ...bars); [['bass', d?.low], ['kick', d?.kick], ['snare', d?.snare], ['voice', d?.voice]].forEach(([n, v = 0], i) => { const yy = bars[1] + (16 + i * 20) * u; say(DIM, n, bars[0] + 10 * u, yy); for (let k = 0; k < 16; k++) put(k < v * 16 ? (k > 12 ? BONE : RED) : '#3a332e', bars[0] + (70 + k * 11) * u, yy - 6 * u, 8 * u, 12 * u); });
    put(PLATE, ...box); log.forEach((l, i) => say(i ? DIM : BONE, l, box[0] + 10 * u, box[1] + (76 - i * 20) * u));
    put(INK, 0, H - strip, W, strip); const st = 8 * u, n = Math.ceil(W / st); for (let i = 0; i < n; i++) { const v = s ? s.band(t - (n - 1 - i) * .02, .5 + .4 * Math.sin(i)) : 0, h = Math.max(2, Math.round(v * 6) * 4 * u); put(i > n - 6 ? BONE : RED, i * st + 1, H - 2 - h, 6 * u, h); }
  }
  // where the words on screen are, with room for their glow
  function around(stage, box) {
    const r0 = stage.getBoundingClientRect(), R = [...box.querySelectorAll('em > span,small > b,.fp-wait > *')].map(n => n.getBoundingClientRect()); if (box.matches('.fp-wait')) R.push(...[...box.children].map(n => n.getBoundingClientRect())); if (!R.length) return null; const em = box.querySelector('em'), tail = em ? parseFloat(getComputedStyle(em).fontSize) * .45 : 0;
    return [Math.min(...R.map(r => r.left)) - r0.left - 14, Math.min(...R.map(r => r.top)) - r0.top - 2, Math.max(...R.map(r => r.right)) - r0.left + tail + 14, Math.max(...R.map(r => r.bottom)) - r0.top + 2];
  }
  function readouts(fp) {
    const stage = fp.querySelector('.fp-stage'), cv = document.createElement('canvas'), g = cv.getContext('2d'), log = [], was = {}, np = fp.closest('.studio-np'); cv.className = 'fp-hud'; cv.setAttribute('aria-hidden', 'true'); stage.append(cv);
    let W = 0, H = 0, held = null, hole = null; new ResizeObserver(() => { W = stage.clientWidth; H = stage.clientHeight; const k = Math.min(2, devicePixelRatio || 1); cv.width = W * k; cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px'; g.setTransform(k, 0, 0, k, 0, 0); held = null; }).observe(stage);
    const loop = () => {
      if (!fp.isConnected) return; const e = sun(stage), seen = W && !np?.hidden && !window.orbitAsleep && !fp.classList.contains('with-words'), live = seen && P.playing && !still.matches; cv.hidden = !e;
      if (seen && e) {
        const t = songClock() + .02, s = window.OrbitEar?.now(), d = still.matches ? null : s?.drive(t, window.OrbitEar.force()), box = stage.querySelector('.fp-pop > :not(.out)'); if (box !== held) { held = box; hole = box && around(stage, box); }
        if (d && P.playing) for (const n of ['kick', 'snare', 'voice']) { if (d[n] > .5 && !(was[n] > .5)) { log.unshift(`${mmss(t)} ${n.padEnd(5)} ${d[n].toFixed(2)}`); log.length = Math.min(4, log.length); } was[n] = d[n]; }
        draw(g, W, H, e, d, s, t, log, hole);
      }
      window.OrbitBeat(loop, live ? 26 : 200);
    }; loop();
  }
  window.OrbitRetro = { typist, zone, readouts, measures };
})();
