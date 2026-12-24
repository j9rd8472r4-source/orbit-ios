'use strict';
// Orbit desktop, the cover in the Now playing panel: it moves with the music, like the picture in the full player. Ridges
// made of the sound rise at its foot, drums and notes throw pixels, the words come up as they are sung, and the mouse pushes the cover's pixels about.
// OrbitSide(el, track) is called by home-term.js each time the panel is drawn. It rests while it can't be seen or is paused.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), B8 = window.OrbitHomeNext.looks.B8, still = matchMedia('(prefers-reduced-motion: reduce)'), $ = (s, e = document) => e.querySelector(s), C = 4, INK = [13, 13, 12], BONE = [243, 239, 230], mix = (c, k) => c.map((v, i) => INK[i] + (v - INK[i]) * k);
  let last = '';
  window.OrbitSide = (el, track) => {
    const art = $('.studio-visual-art', el); if (!art || $('.sd-bars', el)) return;
    const X = window.OrbitPixels, cv = document.createElement('canvas'), low = document.createElement('div'); cv.className = 'sd-bars'; cv.setAttribute('aria-hidden', 'true'); low.className = 'sd-low'; art.after(cv, low);
    const S = X.sparks(el, cv, C), cover = X.bits(art, last !== track.id && !!last, () => {}), off = () => low.offsetTop; last = track.id;
    const words = X.pop(low, { art: null }, { burst: (x, y, n, c, v) => S.burst(x, y + off(), n >> 1, c, v), crumble: r => S.crumble({ ...r, top: r.top + off() }), tint: c => { S.tint(c); RED = c; drawn = ''; } }, safeImg(track.art)), g = cv.getContext('2d');
    let RED = [255, 98, 64], W = 0, H = 0, im = null, bars = null, mt = -1, dark = 0, past = [], beat = 0, lift = 0, drawn = '', M = null, asked = false, was = 0;
    const size = () => { W = Math.ceil(el.clientWidth / C); H = Math.ceil(el.clientHeight / C); if (!W || !H) return; cv.width = W; cv.height = H; im = g.createImageData(W, H); bars = new Float32Array(W); past = Array.from({ length: 10 }, () => bars); drawn = ''; };
    new ResizeObserver(size).observe(el); size();
    // the foot of the cover sinks into ink, pixel by pixel, deeper while there are words to read on it, and the land of the full player
    // rises out of that: a few ridges made of the sound, in the shape of the song's look (vibes-term.js)
    const N = 5, land = (put, t) => {
      const V = window.OrbitVibe, k = V.kind, high = V.SHAPE.high[k], y0 = H * (.8 - .42 * dark), tones = [BONE, RED, mix(RED, .72), mix(RED, .5), mix(RED, .34)];
      for (let y = Math.max(0, y0 | 0); y < H; y++) for (let x = 0; x < W; x++) if ((y - y0) / (H * (.3 - .14 * dark)) > B8[y & 7][x & 7]) put(x, y, INK);
      for (let i = 0; i < N; i++) { const b = H * (.84 + .15 * i / (N - 1)); let py = null; for (let x = 0; x < W; x++) { const X = clamp(V.SHAPE.block(k, x), 0, W - 1), v = past[i * 2 % past.length][X], y = Math.round(b - high(v * .95, x / W, i, t, beat) * H * .15), a = py == null ? y : Math.min(y, py + 1), z = py == null ? y : Math.max(y, py - 1); for (let q = z + 1; q < b + 2; q++) put(x, q, INK); for (let q = a; q <= z; q++) put(x, q, tones[i]); py = y; } }
    };
    const draw = (t = 0) => { const d = im.data; d.fill(0); land((x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = 255; }, t); g.putImageData(im, 0, 0); };
    const seen = () => el.offsetParent && !window.orbitAsleep && !document.hidden && !$('.studio-np:not([hidden])');
    const lyrics = async () => { asked = true; let ly = lyricsCache.get(track.id); if (ly === undefined) { ly = await call('lyrics', track).catch(() => null); lyricsCache.set(track.id, ly); } const m = ly && window.OrbitLyrics?.model(ly, track.duration || P.duration, track); if (m?.lines.length) M = m; };
    const loop = () => {
      if (!el.isConnected) return; const lab = k => window.OrbitLab?.raw(k) !== 'off', live = P.playing && current()?.id === track.id && seen() && im && !still.matches && lab('soundMotion');
      if (!live) { mt = -1; beat = lift = 0; words.clear(); if (im && drawn !== 'rest') { dark = 0; past = past.map((_, i) => Float32Array.from({ length: W }, (_, x) => .4 + .3 * Math.sin(x * .13 + i * .8) * Math.sin(x * .05 + i * .5 + 1))); bars.set(past[0]); draw(); drawn = 'rest'; } return void window.OrbitBeat(loop, 220); }
      drawn = ''; const s = window.OrbitEar?.now(), t = songClock() + .02, ms = performance.now(), dt = Math.min(.1, (ms - was) / 1000), a = mt; was = ms; mt = t; const f = X.some(); const d = s && s.drive(t, window.OrbitEar.force()), w = d?.lead; beat = d ? Math.max(d.kick, d.pulse * .45) * f : beat * Math.exp(-dt * 9); lift += ((d ? d.open : 0) - lift) * Math.min(1, dt * 4);
      // two dots wide each: the sound itself, or a slow swell when this song hasn't been heard
      for (let x = 0; x < W; x++) { const u = (x >> 1 << 1) / W, v = s ? s.band(t, u) : .28 + .16 * Math.sin(u * 7 + t * 1.3) + .1 * Math.sin(u * 17 - t * 2.1); bars[x] += (v - bars[x]) * Math.min(1, dt * (v > bars[x] ? 26 : 8)); }
      past.unshift(bars.slice()); past.length = 10; dark += ((words.el.querySelector('.pw') ? 1 : 0) - dark) * Math.min(1, dt * 5);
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
