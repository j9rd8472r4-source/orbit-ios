'use strict';
// The hidden dancer of one song (Gangnam Style, by Psy). While it plays he is printed into the coral panel of the full player, and stands in
// the hills of the Now playing picture on every other page. He comes with the song and goes with it. The drawing (egg-puppet.js moves its
// parts, egg-motion.js is the dance) is only read when that song first comes up; without the drawing's pictures nothing happens.
(() => {
  const $ = (s, e = document) => e.querySelector(s), all = (s, e = document) => [...e.querySelectorAll(s)], root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)');
  const INK = [13, 13, 12], DEEP = [122, 47, 31], RED = [255, 98, 64], PALE = [255, 158, 130], BONE = [243, 239, 230], clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), css = c => `rgb(${c.map(Math.round)})`, ease = t => 1 - (1 - t) ** 3;
  const B8 = OrbitHomeNext.looks.B8;

  // ---- his clothes: each part of the drawing is recoloured by how light it is, so its lines and shading stay
  const ramp = stops => l => { let i = 1; while (i < stops.length - 1 && stops[i][0] < l) i++; const [a, A] = stops[i - 1], [b, B] = stops[i], k = clamp((l - a) / (b - a)); return A.map((v, j) => v + (B[j] - v) * k); };
  const suits = {
    coral: { ink: css(INK), suit: css(RED), cloth: ramp([[12, INK], [24, [205, 74, 46]], [31, [214, 78, 48]], [36, RED], [48, RED], [66, PALE], [130, BONE]]), hair: ramp([[12, INK], [32, DEEP], [60, DEEP]]) }, };
  const face = ramp([[12, INK], [50, [30, 24, 22]], [80, DEEP], [110, RED], [170, [214, 198, 178]], [192, BONE], [200, BONE]]);
  function sew(d, from) {
    d.img = {}; d.skin = css(BONE);
    for (const [k, im] of Object.entries(from)) {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const p = g.getImageData(0, 0, c.width, c.height), q = p.data, head = k.startsWith('head'), cloth = /^(body|arm|leg)/.test(k);
      for (let i = 0; i < q.length; i += 4) { if (!q[i + 3]) continue; const r = q[i], gr = q[i + 1], b = q[i + 2], l = r * .3 + gr * .59 + b * .11, y = i / 4 / c.width | 0, pink = r > 200 && r - gr > 70 && b > gr; const o = pink ? RED : r - b > 35 && l > 120 ? face(l) : cloth ? d.cloth(l) : k === 'shoe' && l < 60 ? DEEP : head && y < 160 && l < 70 ? d.hair(l) : face(l); q[i] = o[0]; q[i + 1] = o[1]; q[i + 2] = o[2]; }
      g.putImageData(p, 0, 0); d.img[k] = c;
    }
  }

  const secret = t => !!t && /gangnam\s*style|강남\s*스타일/i.test(t.title || '') && !/remix|karaoke|cover/i.test(t.title) && /(^|[^a-z])psy([^a-z]|$)|싸이/i.test((t.artists || []).map(a => a?.name || a).join(' '));
  const S = { on: false, beat: 0, run: false, at: 0 }, FIG = 1480, mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), mk = (t, c) => Object.assign(document.createElement(t), { className: c });
  const hex = c => (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0, reader = c => c.getContext('2d', { willReadFrequently: true });
  // ---- him as ruled lines, like a print: every line of the ruling swells by how light or dark he is there, and rises a little with his shape
  function etch(src, out, w, h, pitch, thick, paper, color) {
    const lum = new Float32Array(w * h).fill(-1); for (let n = 0; n < w * h; n++) if (src[n * 4 + 3] > 110) { lum[n] = src[n * 4] * .3 + src[n * 4 + 1] * .59 + src[n * 4 + 2] * .11; out[n] = paper; }
    for (let v = pitch; v < h + pitch; v += pitch) for (let u = 0; u < w; u++) { const row = Math.min(h - 1, v - 2); let l = lum[row * w + u]; if (l < 0) continue; let m = 0, c = 0; for (let e = -2; e <= 2; e++) { const z = u + e < 0 || u + e >= w ? -1 : lum[row * w + u + e]; if (z >= 0) { m += z; c++; } } m /= c; l = l < 45 ? l : m; const th = Math.round(thick(l)), mid = v - Math.round(m / 243 * 3), ink = color(l); for (let e = 0; e < th; e++) { const y = mid - (th >> 1) + e; if (y >= 0 && y < h && lum[y * w + u] >= 0) out[y * w + u] = ink; } }
  }
  let ripples = []; const fp = () => { const e = $('.studio-np .fp'); return e?.offsetParent !== null && e?.clientWidth ? e : null; };
  const canvasIn = (box, first) => { let c = $(':scope > .egg-cv', box); if (!c) { c = mk('canvas', 'egg-cv'); c.setAttribute('aria-hidden', 'true'); first ? first.before(c) : box.append(c); } const R = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * R) || c.height !== Math.round(h * R)) { c.width = Math.round(w * R); c.height = Math.round(h * R); } const g = c.getContext('2d'); g.setTransform(R, 0, 0, R, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h, c]; };

  // ---- the coral panel. It is ruled with fine lines from edge to edge, and he is the place where those lines swell: thin where he is light,
  // thick where he is dark, in the same ink as the title. No outline and no colour of his own
  const plate = document.createElement('canvas'), shot = document.createElement('canvas'), RULE = css([238, 84, 52]), PITCH = 5;
  function panel(f, rise) {
    if (!f.eggFit) { f.eggFit = 1; OrbitHomeNext.looks.fit(f); } const box = $('.fp-panel', f), [g, W, H] = canvasIn(box, box.children[1]), now = performance.now(), foot = Math.floor((H - 16) / PITCH) * PITCH, h = Math.min(H * .87, 330), k = h / FIG, w = Math.ceil(1240 * k), x = Math.round(W - Math.max(w * .5, 150) - 4), X = Math.round(x - w / 2);
    if (shot.width !== w || shot.height !== H) { shot.width = w; shot.height = H; } const q = reader(shot); q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, H); q.setTransform(k, 0, 0, k * clamp(rise, .01, 1.06), w / 2, foot); Puppet.dress(suits.coral); const info = Puppet.draw(q, S.beat); q.setTransform(1, 0, 0, 1, 0, 0); const d = q.getImageData(0, 0, w, H), src = d.data.slice(), out = new Uint32Array(d.data.buffer).fill(0), ink = hex(INK), paper = hex(RED);
    const up = info.up * k, shade = 1 - .45 * clamp(up / (105 * k));   // his shadow on the ruling: it shrinks while he is in the air
    for (let v = PITCH; v < H; v += PITCH) for (let u = 0; u < W; u += 6) { let lift = 0, lit = 0; for (const r of ripples) { const a = 1 - (now - r) / 1000, e = Math.abs(Math.hypot(u - x, (v - foot) * 1.6) - (now - r) * .8); if (a > 0 && e < 40) { const b = (1 - e / 40) ** 2 * a; lift += b * 5; lit = Math.max(lit, b); } } const sh = Math.hypot((u - x) / (w * .4 * shade), (v - foot - 2) / 15) < 1 && rise > .3; g.fillStyle = sh ? css([112, 34, 20]) : lit > .35 ? css([205, 62, 34]) : RULE; g.fillRect(u, Math.round(v - lift), 6, sh ? 3 : lit > .35 ? 2 : 1); }
    etch(src, out, w, H, PITCH, l => Math.max(1, (PITCH + .4) * (1 - l / 255) ** .95), paper, () => ink);
    if (plate.width !== w || plate.height !== H) { plate.width = w; plate.height = H; } plate.getContext('2d').putImageData(d, 0, 0); g.imageSmoothingEnabled = false; g.drawImage(plate, X, 0); return [x, foot, box];
  }

  // ---- the Now playing picture. He stands in its hills in the colours of the cover, the picture sinks into ink around him, and the words keep to the other side
  const tint = {}; function side(el, rise) {
    const [g, W, H] = canvasIn(el, $('.sd-low', el)), url = $('.studio-visual-art img', el)?.src; if (url && !(url in tint)) { tint[url] = null; OrbitCoverTones(url).then(t => { tint[url] = t && { ink: INK, t: [mix(INK, t[0], .42), t[0], mix(t[0], BONE, .55), BONE] }; }); }
    const T = tint[url] || { ink: INK, t: [DEEP, RED, PALE, BONE] }, h = H * .66, x = W * .78, y = H * .93, C = 4, r = clamp(rise);
    // the hills as they are right now: they run on behind him, and the front ones pass before his feet
    const own = $('.sd-bars', el), cw = own.width, ch = own.height, d = cw && ch ? own.getContext('2d').getImageData(0, 0, cw, ch) : null, line = (u, v) => { const n = (v * cw + u) * 4; return d && u < cw && v < ch && d.data[n + 3] > 0 && d.data[n] + d.data[n + 1] + d.data[n + 2] > 60; };
    g.fillStyle = css(INK); for (let v = 0; v * C < H; v++) for (let u = Math.floor(W * .42 / C); u * C < W; u++) { const a = 1.25 - Math.hypot((u * C - x) / (W * .22), (v * C - y + h * .5) / (h * .56)); if (a * r > B8[v & 7][u & 7] * .85 && !line(u, v)) g.fillRect(u * C, v * C, C, C); }
    const k = h / FIG, w = Math.ceil(1240 * k), hh = Math.ceil(y); if (shot.width !== w || shot.height !== hh) { shot.width = w; shot.height = hh; } const q = reader(shot); q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, w, hh); q.setTransform(k, 0, 0, k * clamp(rise, .01, 1.06), w / 2, hh - 4); Puppet.dress(suits.coral); Puppet.draw(q, S.beat); q.setTransform(1, 0, 0, 1, 0, 0);
    const im = q.getImageData(0, 0, w, hh), src = im.data.slice(), out = new Uint32Array(im.data.buffer).fill(0), cloth = hex(T.t[1]), low = hex(T.t[0]), skin = hex(BONE); etch(src, out, w, hh, 4, l => (l < 45 ? 0 : l < 100 ? 1 : l < 165 ? 2 : 3), hex(INK), l => (l < 100 ? low : l < 165 ? cloth : skin)); if (plate.width !== w || plate.height !== hh) { plate.width = w; plate.height = hh; } plate.getContext('2d').putImageData(im, 0, 0); g.imageSmoothingEnabled = false; g.drawImage(plate, Math.round(x - w / 2), 0);
    if (d) for (let v = Math.floor(H * .89 / C); v < ch; v++) for (let u = Math.floor(W * .5 / C); u < cw; u++) if (line(u, v)) { const n = (v * cw + u) * 4; g.fillStyle = `rgb(${d.data[n]},${d.data[n + 1]},${d.data[n + 2]})`; g.fillRect(u * C, v * C, C, C); }
    return [x, y, el];
  }

  // ---- a hop for the page, from his feet. The words of the song stay still
  const LOOSE = { player: '.fp-next button, .fp-panel .pg-btns > *, .fp-panel h1 > i, .fp-panel .pg-facts > *', side: '.studio-inspector :is(.studio-queue-row, .studio-qrow, .tt-now dl > *, .tt-branch, .tt-prog)' }, here = () => (fp() ? 'player' : 'side');
  let loose = [], seen = 0; function wave(x, y, up = 1) { if (still.matches) return; if (performance.now() - seen > 1800) { seen = performance.now(); const pg = here(); loose = pg ? all(LOOSE[pg]).map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.bottom > 0 && r.top < innerHeight).slice(0, 70) : []; } for (const [e, r] of loose) { const d = Math.hypot(clamp(x, r.left, r.right) - x, r.top + r.height / 2 - y), u = up * 9 * clamp(1.1 - d / 900, .22, 1); e.animate([{ translate: '0 0', easing: 'cubic-bezier(.15,.7,.4,1)' }, { translate: `0 ${-u}px`, offset: .36, easing: 'cubic-bezier(.6,0,.9,.4)' }, { translate: '0 0', offset: .72, easing: 'ease-out' }, { translate: `0 ${-u * .16}px`, offset: .86, easing: 'ease-in' }, { translate: '0 0' }], { duration: 380, delay: d * .25 }); } }

  function clear() { all('.egg-cv').forEach(e => e.remove()); root.classList.remove('egg-song'); const f = fp(); if (f) { f.eggFit = 0; OrbitHomeNext.looks.fit(f); } }

  // the beat of the dance at second t of the song. Orbit hears where the beats really are (music-ear.js); until it does, 132 a minute
  const BPM = 132; function beatAt(t) {
    const near = t * BPM / 60; let g = null; try { g = window.OrbitEar?.now()?.beats?.(); } catch { /* not heard yet */ } if (!g || g.length < 9) return near;
    let a = 0, b = g.length - 1; while (b - a > 1) { const m = a + b >> 1; if (g[m][0] <= t) a = m; else b = m; } const len = g[a + 1][0] - g[a][0]; if (t < g[a][0] - len || t > g[a + 1][0] + len || Math.abs(len * BPM / 60 - 1) > .15) return near;
    const here = g[a][0] * BPM / 60, one = (g[a][1] - 1) % 4; return Math.round((here - one) / 4) * 4 + one + (t - g[a][0]) / len;   // the first beat of a bar is always the first of four hops
  }

  let hopped = 0, last = 0, drawn = 0; const spring = t => (t >= 1 ? 1 : t <= 0 ? 0 : 1 - Math.exp(-6 * t) * Math.cos(t * 9));
  function frame(now) {
    const t0 = current(); if (!secret(t0)) { S.on = false; clear(); return; } requestAnimationFrame(frame); const dt = Math.min(.1, (now - last) / 1000); last = now;
    const t = songClock(), end = (P.duration || t0.duration || 1e6) - t, p = still.matches ? 1 : Math.min(clamp((now - S.at) / 900), clamp(end / 1.2)), go = !still.matches;
    if (go && P.playing && !P.loading) { const off = beatAt(t) - S.beat; S.beat += Math.abs(off) > 1.5 ? off : Math.max(0, dt * BPM / 60 + off * Math.min(1, dt * 3)); S.run = true; } else if (go && S.run) { const n = Math.ceil(S.beat); S.beat = Math.min(n, S.beat + dt * BPM / 60); if (S.beat >= n) S.run = false; }   // paused in the air: he lands first
    if (now - drawn < 31 || window.OrbitScrolling()) return; ripples = ripples.filter(r => now - r < 1000); const f = fp(), v = !f && $('.studio-inspector .studio-visual'), box = f || v;
    // paused and standing still: the same picture again, so twice a second is enough, and at once in a new place
    if (p >= 1 && !S.run && !ripples.length && box === S.box && now - drawn < 500) return; drawn = now; S.box = box; const at = f ? panel(f, spring(p)) : v?.offsetParent && $('.sd-low', v) ? side(v, spring(p)) : null;
    const n = Math.floor(S.beat); if (at && n !== hopped && p >= 1 && go && S.run) { hopped = n; const r = at[2].getBoundingClientRect(); wave(at[0] + r.left, at[1] + r.top, f ? 1 : .7); ripples.push(now); } S.ms = performance.now() - now;
  }
  window.OrbitEgg = Object.assign(S, { secret, beatAt });
  // ---- waiting for the song
  const script = src => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = () => no(Error(src)); document.head.append(e); });
  let ready = null; const load = () => (ready ||= script('egg-motion.js').then(() => script('egg-puppet.js')).then(() => Puppet.load('egg-')).then(() => { sew(suits.coral, { ...Puppet.parts }); return true; }).catch(e => { console.warn('egg:', e.message); return false; }));
  const start = async () => { if (S.on || window.orbitAsleep || !secret(current())) return; S.on = true; if (!await load()) return; S.at = last = performance.now(); S.beat = beatAt(songClock()); S.run = false; if (!P.playing) S.beat = Math.round(S.beat); hopped = Math.floor(S.beat); ripples = []; seen = 0; root.classList.add('egg-song'); requestAnimationFrame(frame); };
  setInterval(start, 500);
})();
