'use strict';
// The hidden dancer of one song (Gangnam Style, by Psy), as in the desktop app since 5.8. While it plays he stands in the full player's
// picture in the cover's colours, on top of the readouts, and the words keep to the left. He comes and goes with the song. player-term.js
// calls step() after each picture of the land, so he never draws more often than the land does. The dance (egg-motion.js), the puppet
// (egg-puppet.js) and the drawing (egg-parts.js, private, not in GitHub) are read when the song first comes up; without the drawing
// nothing shows.
(() => {
  const INK = [13, 13, 12], DEEP = [122, 47, 31], RED = [255, 98, 64], PALE = [255, 158, 130], BONE = [243, 239, 230], FIG = 1480, BPM = 132, PITCH = 4;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), css = c => `rgb(${c.map(Math.round)})`, hex = c => (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0, still = window.OrbitStill;
  const secret = t => !!t && /gangnam\s*style|강남\s*스타일/i.test(t.title || '') && !/remix|karaoke|cover/i.test(t.title) && /(^|[^a-z])psy([^a-z]|$)|싸이/i.test((t.artists || []).map(a => a?.name || a).join(' '));

  // ---- his clothes: each part of the drawing is recoloured by how light it is, so its lines and shading stay
  const ramp = stops => l => { let i = 1; while (i < stops.length - 1 && stops[i][0] < l) i++; const [a, A] = stops[i - 1], [b, B] = stops[i]; return mix(A, B, clamp((l - a) / (b - a))); };
  const suit = { ink: css(INK), suit: css(RED), skin: css(BONE), img: {} }, cloth = ramp([[12, INK], [24, [205, 74, 46]], [31, [214, 78, 48]], [36, RED], [48, RED], [66, PALE], [130, BONE]]), hair = ramp([[12, INK], [32, DEEP], [60, DEEP]]);
  const face = ramp([[12, INK], [50, [30, 24, 22]], [80, DEEP], [110, RED], [170, [214, 198, 178]], [192, BONE], [200, BONE]]), sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = c => c.getContext('2d', { willReadFrequently: true });
  function sew(k, im) {
    const c = sheet(im.width, im.height), g = pen(c); g.drawImage(im, 0, 0); const p = g.getImageData(0, 0, c.width, c.height), q = p.data, head = k.startsWith('head'), wear = /^(body|arm|leg)/.test(k);
    for (let i = 0; i < q.length; i += 4) { if (!q[i + 3]) continue; const r = q[i], gr = q[i + 1], b = q[i + 2], l = r * .3 + gr * .59 + b * .11, y = i / 4 / c.width | 0, o = r > 200 && r - gr > 70 && b > gr ? RED : r - b > 35 && l > 120 ? face(l) : wear ? cloth(l) : k === 'shoe' && l < 60 ? DEEP : head && y < 160 && l < 70 ? hair(l) : face(l); q[i] = o[0]; q[i + 1] = o[1]; q[i + 2] = o[2]; }
    g.putImageData(p, 0, 0); return c;
  }
  const script = src => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = () => no(Error(src)); document.head.append(e); }), rest = () => new Promise(r => setTimeout(r, 30));
  let ready = null, loaded = false; const load = () => (ready ||= (async () => {
    try {
      await script('egg-parts.js'); await script('egg-motion.js'); await script('egg-puppet.js'); await Puppet.load(window.OrbitEggParts); delete window.OrbitEggParts;
      for (const [k, im] of Object.entries({ ...Puppet.parts })) { suit.img[k] = sew(k, im); await rest(); }   // one part at a time, so nothing waits for it
      Puppet.dress(suit); loaded = true;
    } catch (e) { console.warn('egg:', e.message); }
  })());

  // the beat of the dance at second t of the song: where Orbit hears the beats (music-ear.js), and until it does, 132 a minute
  function beatAt(t) {
    const near = t * BPM / 60; let g = null; try { g = window.OrbitEar?.now()?.beats?.(); } catch { /* not heard yet */ } if (!g || g.length < 9) return near;
    let a = 0, b = g.length - 1; while (b - a > 1) { const m = a + b >> 1; if (g[m][0] <= t) a = m; else b = m; } const len = g[a + 1][0] - g[a][0]; if (t < g[a][0] - len || t > g[a + 1][0] + len || Math.abs(len * BPM / 60 - 1) > .15) return near;
    const here = g[a][0] * BPM / 60, one = ((g[a][1] || 1) - 1) % 4; return Math.round((here - one) / 4) * 4 + one + (t - g[a][0]) / len;   // the first beat of a bar is always the first of four hops
  }

  // ---- him as ruled lines, like a print: each line swells by how light he is there, and rises a little with his shape
  let lum = new Float32Array(0);
  function etch(src, out, w, h, thick, color) {
    if (lum.length < w * h) lum = new Float32Array(w * h); const paper = hex(INK); for (let n = 0, e = w * h; n < e; n++) { if (src[n * 4 + 3] > 110) { lum[n] = src[n * 4] * .3 + src[n * 4 + 1] * .59 + src[n * 4 + 2] * .11; } else lum[n] = -1; out[n] = 0; }
    for (let n = 0, e = w * h; n < e; n++) if (lum[n] >= 0) out[n] = paper;
    for (let v = PITCH; v < h + PITCH; v += PITCH) { const row = Math.min(h - 1, v - 2) * w; for (let u = 0; u < w; u++) { let l = lum[row + u]; if (l < 0) continue; let m = 0, c = 0; for (let e = Math.max(0, u - 2); e <= u + 2 && e < w; e++) { const z = lum[row + e]; if (z >= 0) { m += z; c++; } } m /= c; l = l < 45 ? l : m; const th = thick(l), mid = v - Math.round(m / 243 * 3), ink = color(l); for (let y = Math.max(0, mid - (th >> 1)), e = Math.min(h, mid - (th >> 1) + th); y < e; y++) if (lum[y * w + u] >= 0) out[y * w + u] = ink; } }
  }

  const S = { id: null, box: null, beat: 0, run: false, at: 0, last: 0, drawn: 0, ms: 0 }, shot = sheet(1, 1), cv = sheet(1, 1), g = cv.getContext('2d'); cv.className = 'egg-cv'; cv.setAttribute('aria-hidden', 'true');
  const tones = {}, bay = (() => { let m = [[0]]; for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => m[y % n][x % n] * 4 + [[0, 2], [3, 1]][y / n | 0][x / n | 0])); return m.map(r => r.map(v => (v + .5) / 64)); })();
  const spring = t => (t >= 1 ? 1 : t <= 0 ? .01 : 1 - Math.exp(-6 * t) * Math.cos(t * 9));
  function draw(box, t, M, rise) {
    const W = box.clientWidth, H = box.clientHeight; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } if (cv.parentNode !== box) box.append(cv); g.clearRect(0, 0, W, H);
    const url = safeImg(t.art); if (!(url in tones)) { tones[url] = null; window.OrbitCoverTones(url).then(c => { tones[url] = c && [mix(INK, c[0], .45), mix(c[0], BONE, .12), BONE]; }); } const T = tones[url] || [DEEP, RED, BONE];
    const foot = Math.round(M.floor) - 1, h = Math.min(foot * .66, W * .68, 330), k = h / FIG, w = Math.ceil(1240 * k), hh = Math.min(foot, Math.ceil(h * 1.16)), x = Math.round(W - w * .43), top = foot - hh;
    // the picture sinks into ink around him
    g.fillStyle = css(INK); const r = clamp(rise), C = 3; for (let v = Math.floor(top / C); v * C < foot; v++) for (let u = Math.floor((x - w * .6) / C); u * C < W; u++) if ((1.3 - Math.hypot((u * C - x) / (w * .5), (v * C - foot + h * .46) / (h * .56))) * r > bay[v & 7][u & 7] * .85) g.fillRect(u * C, v * C, C, C);
    if (shot.width !== w || shot.height !== hh) { shot.width = w; shot.height = hh; } const q = pen(shot); q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, hh); q.setTransform(k, 0, 0, k * clamp(rise, .01, 1.06), w / 2, hh - 3); const up = Puppet.draw(q, S.beat).up * k; q.setTransform(1, 0, 0, 1, 0, 0);
    // his shadow on the readouts under him: smaller while he is in the air
    g.fillStyle = css(T[0]); const sw = Math.round(w * .34 * (1 - .45 * clamp(up / (105 * k)))) * r; g.fillRect(Math.round(x - sw), foot - 2, Math.round(sw * 2), 3);
    const im = q.getImageData(0, 0, w, hh), low = hex(T[0]), mid = hex(T[1]), skin = hex(T[2]); etch(im.data.slice(), new Uint32Array(im.data.buffer), w, hh, l => (l < 45 ? 0 : l < 100 ? 1 : l < 165 ? 2 : 3), l => (l < 100 ? low : l < 165 ? mid : skin)); q.putImageData(im, 0, 0); g.drawImage(shot, x - (w >> 1), top);
    return [x, foot];
  }

  // ---- a hop for the player, from his feet. Only what is drawn moves: a button's place to tap stays where it is
  function wave(x, y) { for (const e of document.querySelectorAll('#player .fp-info :is(h1,.fp-by,small), #player .fp-info .fp-like > *, #player .fp-ctl button > *, #player .fp-views button > *')) { const r = e.getBoundingClientRect(); if (!r.width) continue; const d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y), u = 7 * clamp(1.1 - d / 500, .2, 1); e.animate([{ translate: '0 0', easing: 'cubic-bezier(.15,.7,.4,1)' }, { translate: `0 ${-u}px`, offset: .36, easing: 'cubic-bezier(.6,0,.9,.4)' }, { translate: '0 0', offset: .72 }, { translate: '0 0' }], { duration: 380, delay: d * .25 }); } }

  let hopped = 0; const off = () => { if (S.box) cv.remove(); S.box = null; };
  window.OrbitEgg = Object.assign(S, { secret, beatAt,
    up: box => loaded && S.box === box && S.id === (current() || {}).id,
    // after each picture of the land (player-term.js). M: where the readouts are (retro-term.js); busy: a finger is on the picture
    step(box, t, busy, M) {
      if (!secret(t)) { if (S.id) { off(); S.id = null; } return; } const now = performance.now(), s = songClock(), calm = still.matches; if (S.id !== t.id) { off(); S.id = t.id; } load(); if (!loaded || !M || !box.clientWidth) return;
      if (S.box !== box) { S.box = box; S.at = S.last = now; S.beat = beatAt(s); S.run = false; if (!P.playing) S.beat = Math.round(S.beat); hopped = Math.floor(S.beat); S.drawn = 0; }
      const dt = Math.min(.1, (now - S.last) / 1000), go = !calm; S.last = now;
      if (go && P.playing && !P.loading) { const o = beatAt(s) - S.beat; S.beat += Math.abs(o) > 1.5 ? o : Math.max(0, dt * BPM / 60 + o * Math.min(1, dt * 3)); S.run = true; } else if (go && S.run) { const n = Math.ceil(S.beat); S.beat = Math.min(n, S.beat + dt * BPM / 60); if (S.beat >= n) S.run = false; }   // paused in the air: he lands first
      cv.classList.toggle('hush', !!busy); const left = (P.duration || t.duration || 1e6) - s, rise = calm ? 1 : Math.min(clamp((now - S.at) / 900), clamp(left / 1.2)), key = `${box.clientWidth}x${box.clientHeight}|${M.floor}|${url(t)}`;
      if (now - S.drawn < (S.ms > 14 ? 90 : 30) || (rise >= 1 && !S.run && key === S.key && now - S.drawn < 500)) return; S.drawn = now; S.key = key;   // standing still: twice a second is enough
      const [x, y] = draw(box, t, M, spring(rise)), n = Math.floor(S.beat); if (n !== hopped) { hopped = n; if (rise >= 1 && go && S.run && !busy) { const r = box.getBoundingClientRect(); wave(x + r.left, y + r.top); } } S.ms += (performance.now() - now - S.ms) * .2;   // heavy for this phone: half as many pictures of him, so the land and the sound come first
    } });
  const url = t => (tones[safeImg(t.art)] ? 1 : 0);
})();
