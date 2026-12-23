'use strict';
// Orbit desktop, the cover in the Now playing panel: it moves with the music, like the picture in the full player. The spectrum
// climbs up it, drums and notes throw pixels, the words come up as they are sung, and the mouse pushes the cover's pixels about.
// OrbitSide(el, track) is called by home-term.js each time the panel is drawn. It rests while it can't be seen or is paused.
(() => {
  const B8 = window.OrbitHomeNext.looks.B8, still = matchMedia('(prefers-reduced-motion: reduce)'), $ = (s, e = document) => e.querySelector(s), C = 4, RED = [255, 98, 64], DEEP = [122, 47, 31], BONE = [243, 239, 230];
  let last = '';
  window.OrbitSide = (el, track) => {
    const art = $('.studio-visual-art', el); if (!art || $('.sd-bars', el)) return;
    const X = window.OrbitPixels, cv = document.createElement('canvas'), low = document.createElement('div'); cv.className = 'sd-bars'; cv.setAttribute('aria-hidden', 'true'); low.className = 'sd-low'; art.after(cv, low);
    const S = X.sparks(el, cv, C), cover = X.bits(art, last !== track.id && !!last, () => {}), off = () => low.offsetTop; last = track.id;
    const words = X.pop(low, { art: null }, { burst: (x, y, n, c, v) => S.burst(x, y + off(), n >> 1, c, v), crumble: r => S.crumble({ ...r, top: r.top + off() }) }), g = cv.getContext('2d');
    let W = 0, H = 0, im = null, bars = null, mt = -1, beat = 0, lift = 0, drawn = '', M = null, asked = false, was = 0;
    const size = () => { W = Math.ceil(el.clientWidth / C); H = Math.ceil(el.clientHeight / C); if (!W || !H) return; cv.width = W; cv.height = H; im = g.createImageData(W, H); bars = new Float32Array(W); drawn = ''; };
    new ResizeObserver(size).observe(el); size();
    const draw = () => {
      const d = im.data; d.fill(0);
      for (let x = 0; x < W; x++) { const top = H * (.05 + bars[x] * (.3 + .16 * lift) + beat * .04); for (let y = Math.max(0, H - top * 1.5 | 0); y < H; y++) { const k = (H - y) / top; if (1.25 - k * .8 <= B8[y & 7][x & 7] + .12) continue; const c = k > .86 ? BONE : k > .3 ? RED : DEEP, j = (y * W + x) * 4; d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = 255; } }
      g.putImageData(im, 0, 0);
    };
    const seen = () => el.offsetParent && !window.orbitAsleep && !document.hidden && !$('.studio-np:not([hidden])');
    const lyrics = async () => { asked = true; let ly = lyricsCache.get(track.id); if (ly === undefined) { ly = await call('lyrics', track).catch(() => null); lyricsCache.set(track.id, ly); } const m = ly && window.OrbitLyrics?.model(ly, track.duration || P.duration, track); if (m?.lines.length) M = m; };
    const loop = () => {
      if (!el.isConnected) return; const lab = k => window.OrbitLab?.raw(k) !== 'off', live = P.playing && current()?.id === track.id && seen() && im && !still.matches && lab('soundMotion');
      if (!live) { mt = -1; beat = lift = 0; words.clear(); if (im && drawn !== 'rest') { bars.fill(.12); draw(); drawn = 'rest'; } return void window.OrbitBeat(loop, 220); }
      drawn = ''; const s = window.OrbitEar?.now(), t = songClock() + .02, ms = performance.now(), dt = Math.min(.1, (ms - was) / 1000), a = mt; was = ms; mt = t; const f = X.some(); beat *= Math.exp(-dt * 9); lift += ((s ? s.lift(t) : 0) - lift) * Math.min(1, dt * 4);
      // two dots wide each: the sound itself, or a slow swell when this song hasn't been heard
      for (let x = 0; x < W; x++) { const u = (x >> 1 << 1) / W, v = s ? s.band(t, u) : .28 + .16 * Math.sin(u * 7 + t * 1.3) + .1 * Math.sin(u * 17 - t * 2.1); bars[x] += (v - bars[x]) * Math.min(1, dt * (v > bars[x] ? 26 : 8)); }
      if (s && a >= 0 && t > a && t - a < .4) {
        for (const k of s.between('kicks', a, t)) { beat = Math.max(beat, k.v * f); if (k.v > .4 && f > .2) art.animate([{ scale: 1 + .05 * k.v * f }, { scale: 1 }], { duration: 180, easing: 'cubic-bezier(.2,.7,.3,1)' }); }
        for (const k of s.between('snares', a, t)) if (f > .25) S.snare(k.v * .5 * f);
        for (const k of s.between('notes', a, t)) S.key(k.n, k.v * (.3 + .5 * f));
        for (const k of s.between('drops', a, t)) { if (f < .55) S.scene('stars'); else { S.open(el.clientWidth / 2, el.clientHeight / 2); cover.blast(24, 24, 130 * f); } }
      }
      draw(); if (!asked && t > 1) lyrics().catch(() => {});
      if (M && lab('skyLyrics')) { words.step(M, t - .02 + window.OrbitLyrics.offOf(track.id)); low.style.setProperty('--b', beat.toFixed(2)); } else words.clear();
      window.OrbitBeat(loop, 22);
    }; loop();
  };
})();
