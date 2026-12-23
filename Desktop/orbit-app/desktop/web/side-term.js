'use strict';
// Orbit desktop, the cover in the Now playing panel: it moves with the music, like the picture in the full player. The spectrum
// climbs up it, drums and notes throw pixels, the words come up as they are sung, and the mouse pushes the cover's pixels about.
// OrbitSide(el, track) is called by home-term.js each time the panel is drawn. It rests while it can't be seen or is paused.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), B8 = window.OrbitHomeNext.looks.B8, still = matchMedia('(prefers-reduced-motion: reduce)'), $ = (s, e = document) => e.querySelector(s), C = 4, INK = [13, 13, 12], BONE = [243, 239, 230], rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
  let last = '';
  window.OrbitSide = (el, track) => {
    const art = $('.studio-visual-art', el); if (!art || $('.sd-bars', el)) return;
    const X = window.OrbitPixels, cv = document.createElement('canvas'), low = document.createElement('div'); cv.className = 'sd-bars'; cv.setAttribute('aria-hidden', 'true'); low.className = 'sd-low'; art.after(cv, low);
    const S = X.sparks(el, cv, C), cover = X.bits(art, last !== track.id && !!last, () => {}), off = () => low.offsetTop; last = track.id;
    const words = X.pop(low, { art: null }, { burst: (x, y, n, c, v) => S.burst(x, y + off(), n >> 1, c, v), crumble: r => S.crumble({ ...r, top: r.top + off() }), tint: c => { S.tint(c); RED = c; DEEP = c.map(v => v * .5); drawn = ''; } }, safeImg(track.art)), g = cv.getContext('2d');
    let RED = [255, 98, 64], DEEP = [122, 47, 31], W = 0, H = 0, im = null, bars = null, mt = -1, beat = 0, lift = 0, drawn = '', M = null, asked = false, was = 0;
    const size = () => { W = Math.ceil(el.clientWidth / C); H = Math.ceil(el.clientHeight / C); if (!W || !H) return; cv.width = W; cv.height = H; im = g.createImageData(W, H); bars = new Float32Array(W); drawn = ''; };
    new ResizeObserver(size).observe(el); size();
    // the sound on the cover, in the song's look: water, grass, lamps, stacked balls, blocks, flames, or bars from both edges
    const SHAPE = {
      still(put, t) { for (let y = H * .8 | 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y / H - .8) * 5, l = .5 + .5 * Math.sin(y * 1.7 + Math.sin(x * .11 + t * .8) * 1.6 - t * 1.6 + bars[x] * 3); if (l * (.35 + .5 * k) > B8[y & 7][x & 7] + .1) put(x, y, l > .86 && k > .1 ? BONE : k > .5 ? DEEP : RED); } },
      folk(put, t) { for (let x = 0; x < W; x++) { const L = H * (.05 + .1 * rnd(x) + bars[x] * .16), b = (Math.sin(t * 1.4 + x * .16) * 2 + beat * 3) * (.5 + rnd(x + 9)); for (let i = 0; i < L; i++) { const k = i / L; put(x + b * k * k, H - 1 - i, k > .75 ? RED : k > .4 ? DEEP : INK); } } },
      dream(put, t) { for (let i = 0; i < 9; i++) { const v = bars[(i + .5) / 9 * W | 0], r = 2.5 + rnd(i) * 3 + v * 7, cx = (i + .5) / 9 * W + Math.sin(t * .5 + i) * 3, cy = H * (.97 - v * .3 - .06 * rnd(i + 5)) + Math.sin(t * .8 + i * 2) * 2; for (let y = -r | 0; y <= r; y++) for (let x = -r | 0; x <= r; x++) { const q = Math.hypot(x, y) / r; if (q <= 1 && (q > .76 ? .85 : .42) > B8[(cy + y) & 7][(cx + x) & 7]) put(cx + x, cy + y, i % 3 === 1 ? BONE : RED); } } },
      pop(put) { const s = 8, n = Math.ceil(W / s), o = (W - n * s) / 2; for (let i = 0; i < n; i++) { const m = bars[clamp(((i + .5) * s + o) | 0, 0, W - 1)] * H * .5 / s + beat * 1.2; for (let j = 0; j < m; j++) { const c = (i + j) & 1 ? RED : BONE, r = Math.min(1, m - j) * s * .5; for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const q = Math.hypot(x, y); if (q <= r) put(o + (i + .5) * s + x, H - (j + .5) * s + y, q > r - 1 ? INK : c); } } } },
      rap(put) { const n = 6, s = W / n; for (let i = 0; i < n; i++) { const m = 1 + Math.round((bars[(i + .5) * s | 0] * .55 + beat * .1) * H / 6); for (let j = 0; j < m; j++) for (let y = 0; y < 5; y++) for (let x = 1; x < s - 1; x++) put(i * s + x, H - 1 - j * 6 - y, y === 4 ? INK : j === m - 1 ? BONE : RED); } },
      rock(put, t) { for (let x = 0; x < W; x++) { const L = H * (.1 + bars[x] * .42 + beat * .12) * (.6 + .4 * Math.sin(x * .7 + t * 15) * Math.sin(x * .23 - t * 9)); for (let i = 0; i < L; i++) { const k = i / L; if (1.15 - k > B8[(H - i + (t * 40 | 0)) & 7][x & 7]) put(x, H - 1 - i, k < .25 ? BONE : k < .6 ? RED : DEEP); } } },
      club(put, t) { for (let y = 0; y < H; y++) { const u = Math.abs(y / H - .5) * 2, v = bars[clamp(((1 - u) * W) | 0, 0, W - 1)] * (.34 + .1 * beat) * W; if (y % 3 === 2) continue; for (let x = 0; x < v; x++) { const c = x > v - 2 ? BONE : x / v > .4 ? RED : DEEP; put(x, y, c); put(W - 1 - x, y, c); } } const y = (t * 60 % (H * 1.4)) | 0; for (let x = 0; x < W; x += 1) if ((x + y) & 1) put(x, y, BONE); },
    };
    const draw = (t = 0) => { const d = im.data; d.fill(0); SHAPE[window.OrbitVibe.kind]((x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = 255; }, t); g.putImageData(im, 0, 0); };
    const seen = () => el.offsetParent && !window.orbitAsleep && !document.hidden && !$('.studio-np:not([hidden])');
    const lyrics = async () => { asked = true; let ly = lyricsCache.get(track.id); if (ly === undefined) { ly = await call('lyrics', track).catch(() => null); lyricsCache.set(track.id, ly); } const m = ly && window.OrbitLyrics?.model(ly, track.duration || P.duration, track); if (m?.lines.length) M = m; };
    const loop = () => {
      if (!el.isConnected) return; const lab = k => window.OrbitLab?.raw(k) !== 'off', live = P.playing && current()?.id === track.id && seen() && im && !still.matches && lab('soundMotion');
      if (!live) { mt = -1; beat = lift = 0; words.clear(); if (im && drawn !== 'rest') { bars.fill(.12); draw(); drawn = 'rest'; } return void window.OrbitBeat(loop, 220); }
      drawn = ''; const s = window.OrbitEar?.now(), t = songClock() + .02, ms = performance.now(), dt = Math.min(.1, (ms - was) / 1000), a = mt; was = ms; mt = t; const f = X.some(); const d = s && s.drive(t, window.OrbitEar.force()), w = d?.lead; beat = d ? Math.max(d.kick, d.pulse * .45) * f : beat * Math.exp(-dt * 9); lift += ((d ? d.open : 0) - lift) * Math.min(1, dt * 4);
      // two dots wide each: the sound itself, or a slow swell when this song hasn't been heard
      for (let x = 0; x < W; x++) { const u = (x >> 1 << 1) / W, v = s ? s.band(t, u) : .28 + .16 * Math.sin(u * 7 + t * 1.3) + .1 * Math.sin(u * 17 - t * 2.1); bars[x] += (v - bars[x]) * Math.min(1, dt * (v > bars[x] ? 26 : 8)); }
      if (s && a >= 0 && t > a && t - a < .4) {
        if (w.low > .6 && d.calm < .8) for (const k of s.between('kicks', a, t)) { if (k.v > .4 && f > .2) art.animate([{ scale: 1 + .05 * k.v * f }, { scale: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.7,.3,1)' }); }
        if (w.snare > .6 && d.calm < .7) for (const k of s.between('snares', a, t)) if (f > .25) S.snare(k.v * .5 * f);
        for (const k of s.between('notes', a, t)) S.key(k.n, k.v * (.3 + .5 * f) * (.35 + .65 * w.notes));
        for (const k of s.openings(a, t)) { if (f < .55 || !k.big) S.scene('stars'); else { S.open(el.clientWidth / 2, el.clientHeight / 2); cover.blast(24, 24, 130 * f); } }
      }
      window.OrbitVibe.of(track, M); draw(t); if (!asked && t > 1) lyrics().catch(() => {});
      if (M && lab('skyLyrics')) { s?.words(M); words.step(M, t - .02 + window.OrbitLyrics.offOf(track.id)); low.style.setProperty('--b', beat.toFixed(2)); } else words.clear();
      window.OrbitBeat(loop, 22);
    }; loop();
  };
})();
