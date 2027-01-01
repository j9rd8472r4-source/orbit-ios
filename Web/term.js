'use strict';
// Calm: the phone's own Reduce Motion, or Orbit's Moving pictures switch (Settings, Look). Used by every moving picture.
window.OrbitStill = (m => ({ get matches() { return m.matches || (!!window.OrbitLab && window.OrbitLab.get('coverMotion') === 'off'); } }))(matchMedia('(prefers-reduced-motion: reduce)'));
(() => { const q = new URLSearchParams(location.search), d = document.documentElement.dataset; d.home = q.get("home") || "night"; d.bar = "2"; d.top = q.get("top") || "sky"; d.player = q.get("player") || "horizon"; })();
// Orbit for iPhone, the pixel look shared with Orbit desktop: ink, coral and bone, terminal type, covers drawn in pixels.
// Loaded before app.js. The pages use these pieces; everything draws from the songs' own covers and Orbit's own numbers.
(() => {
  const INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [122, 47, 31], BONE = [243, 239, 230], DIM = [161, 157, 147];
  const still = window.OrbitStill, $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
  const B8 = (() => { let m = [[0]]; for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][+(y >= n)][+(x >= n)])); return m.map(r => r.map(v => (v + .5) / 64)); })();

  // ---- pictures, read through the app's own relay so their pixels may be read. Each one is loaded once. A sharp picture that
  // doesn't exist (many uploads have none) falls back to the ones listed after "#orig=" (yt.js, thumb), as the <img>s do (app.js).
  const pics = new Map();
  async function load(url) {
    for (let u = String(url || ''), n = 0; u && n < 5; n++) { const [now, next] = [u.split('#')[0], /#orig=(.+)$/.exec(u)], im = await one(now); if (im && !(next && im.naturalWidth <= 120)) return im; try { u = next ? decodeURIComponent(next[1]) : ''; } catch { u = ''; } }
    return null;
  }
  function one(url) {
    if (!url) return Promise.resolve(null);
    if (!pics.has(url)) {
      if (pics.size > 120) pics.delete(pics.keys().next().value);
      pics.set(url, (async () => {
        try {
          const b = url.startsWith('data:') ? await (await fetch(url)).blob() : await fetch(`net?r=${encodeURIComponent(JSON.stringify({ url, method: 'GET', headers: {}, timeout: 15 }))}`).then(r => (r.ok ? r.blob() : Promise.reject(new Error('no picture'))));
          const im = new Image(), u = URL.createObjectURL(b); im.src = u; await im.decode(); setTimeout(() => URL.revokeObjectURL(u), 2000); return im;
        } catch { pics.delete(url); return null; }
      })());
    }
    return pics.get(url);
  }

  // ---- canvases: one pixel of the picture is `cell` points on the phone, always square
  const size = (cv, cell) => { const b = cv.parentElement, w = Math.ceil(b.clientWidth / cell), h = Math.ceil(b.clientHeight / cell); cv.style.width = w * cell + 'px'; cv.style.height = h * cell + 'px'; return [w, h]; };
  function paint(cv, w, h, f) {
    if (!w || !h) return; if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y, B8[y & 7][x & 7]); if (c) { const i = (y * w + x) * 4; im.data[i] = c[0]; im.data[i + 1] = c[1]; im.data[i + 2] = c[2]; im.data[i + 3] = 255; } }
    g.putImageData(im, 0, 0);
  }
  // draws now, and again if its box changes width
  const watch = new ResizeObserver(es => es.forEach(({ target: b }) => { if (b._w === b.clientWidth && b._h === b.clientHeight) return; b._w = b.clientWidth; b._h = b.clientHeight; (b._go || []).forEach(f => f()); }));
  const live = (cv, go) => { const b = cv.parentElement; (b._go = b._go || []).push(go); b._w = b.clientWidth; b._h = b.clientHeight; go(); watch.observe(b); };
  // a picture as brightness, cut to w x h (py: which part is kept when it is cut)
  function light(im, w, h, py = .5, zoom = 1) {
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(w / im.width, h / im.height) * zoom; c.width = w; c.height = h;
    g.drawImage(im, (w - im.width * k) / 2, (h - im.height * k) * py, im.width * k, im.height * k);
    let d; try { d = g.getImageData(0, 0, w, h).data; } catch { return null; }
    const v = new Float32Array(w * h); for (let i = 0; i < v.length; i++) v[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255;
    const s = Float32Array.from(v).sort(), lo = s[s.length * .03 | 0], hi = s[s.length * .97 | 0], mid = s[s.length >> 1], flat = hi - lo < .16;   // a nearly blank cover keeps its own brightness, with its faint print made stronger
    for (let i = 0; i < v.length; i++) v[i] = Math.max(0, Math.min(1, flat ? (mid > .5 ? 1 : .06) + (v[i] - mid) * 3.5 : (v[i] - lo) / (hi - lo)));
    return v;
  }
  const tone = (l, th) => { l *= 2; const b = Math.min(1, l | 0); return [INK, RED, BONE][b + (l - b > th ? 1 : 0)]; };
  // o: cell, py, zoom, sharpen (starts in big blocks), top (ink dots thicken towards the top, so the clock stays readable)
  async function dither(cv, url, o = {}) {
    const im = await load(url), cell = o.cell || 4; if (!im || !cv.isConnected) return false;
    const my = cv._seq = (cv._seq || 0) + 1, [w, h] = size(cv, cell); if (!w || !h) return false; const v = light(im, w, h, o.py, o.zoom); if (!v) return false;
    const draw = n => paint(cv, w, h, (x, y, th) => { if (o.top && 2.1 - y / o.top * 2.1 > th) return INK; const X = Math.min(w - 1, (x / n | 0) * n + (n >> 1)), Y = Math.min(h - 1, (y / n | 0) * n + (n >> 1)); return tone(v[Y * w + X], th); });
    for (const n of o.sharpen && !still.matches ? [16, 8, 4, 2, 1] : [1]) { if (cv._seq !== my || !cv.isConnected) return false; draw(n); if (n > 1) await new Promise(r => setTimeout(r, 75)); }
    return true;
  }
  const field = (cv, k = 1) => { const [w, h] = size(cv, 5); paint(cv, w, h, (x, y, th) => ((.5 * (x / w) * (1 - y / h * .5) + .12) * k > th ? DEEP : null)); };
  const melt = cv => { const [w, h] = size(cv, 5); paint(cv, w, h, (x, y, th) => (Math.pow((y + 1) / h, 1.4) > th ? RED : null)); };
  const shade = cv => { const [w, h] = size(cv, 4); paint(cv, w, h, (x, y, th) => (2.1 - y / h * 2.1 > th ? INK : null)); };   // ink dots under the clock
  const rise = (cv, rgb = RED) => { const [w, h] = size(cv, 4); paint(cv, w, h, (x, y, th) => (Math.pow(y / h, 1.6) > th ? rgb : null)); };
  const HEART = ['..##.##..', '.#######.', '.#######.', '.#######.', '..#####..', '...###...', '....#....'], CLOCK = ['..#####..', '.#.....#.', '#...#...#', '#...#...#', '#...###.#', '#.......#', '.#.....#.', '..#####..'], CHART = ['......##.', '......##.', '...##.##.', '...##.##.', '##.##.##.', '##.##.##.', '##.##.##.'], NOTE = ['...#####.', '...#####.', '...#...#.', '...#...#.', '.###.###.', '####.###.', '.##...#..'];
  const SIGNS = { liked: HEART, recent: CLOCK, chart: CHART, note: NOTE };
  const sign = (cv, k, cell = 4) => { const G = SIGNS[k] || NOTE, [w, h] = size(cv, cell), u = Math.max(1, Math.floor(Math.min(w * .62 / G[0].length, h * .62 / G.length))), ox = (w - u * G[0].length) / 2 | 0, oy = (h - u * G.length) / 2 | 0; paint(cv, w, h, (x, y, th) => { const c = (G[Math.floor((y - oy) / u)] || '')[Math.floor((x - ox) / u)] === '#', l = 1.15 - Math.hypot(x - w * .3, y - h * .25) / (w * .8); return c ? (l > .55 + th * .5 ? BONE : RED) : (y / h) * .55 > th ? DEEP : INK; }); };

  // ---- icons on an 11 by 11 grid
  const G = {
    home: ['.....#.....', '....###....', '...#####...', '..##...##..', '.##.....##.', '##.......##', '.#.......#.', '.#.......#.', '.#..###..#.', '.#..###..#.', '.#..###..#.'],
    search: ['..####.....', '.##..##....', '##....##...', '#......#...', '#......#...', '##....##...', '.##..###...', '..####.##..', '........##.', '.........##', '..........#'],
    library: ['##.##......', '##.##.##...', '##.##.##...', '##.##..##..', '##.##..##..', '##.##..##..', '##.##...##.', '##.##...##.', '##.##...##.', '##.##....##', '##.##....##'],
    play: ['.##........', '.####......', '.######....', '.########..', '.##########', '.##########', '.##########', '.########..', '.######....', '.####......', '.##........'],
    pause: ['...........', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '.###...###.', '...........'],
    gear: ['....###....', '.#..###..#.', '..#######..', '..##...##..', '###.....###', '###.....###', '###.....###', '..##...##..', '..#######..', '.#..###..#.', '....###....'],
    pencil: ['........##.', '.......####', '......####.', '.....####..', '....####...', '...####....', '..####.....', '.####......', '.###.......', '##.........', '...........'],
    fill: ['########...', '########...', '##.........', '##.###.....', '##.####....', '##..####...', '##...####..', '##....####.', '.......####', '........##.', '...........'],
    close: ['...........', '.##.....##.', '.###...###.', '..###.###..', '...#####...', '....###....', '...#####...', '..###.###..', '.###...###.', '.##.....##.', '...........'],
    sort: ['..##.......', '.####......', '######.....', '..##...##..', '..##...##..', '..##...##..', '..##...##..', '.....######', '......####.', '.......##..', '...........'],
    stats: ['........##.', '........##.', '........##.', '....##..##.', '....##..##.', '....##..##.', '##..##..##.', '##..##..##.', '##..##..##.', '##..##..##.', '...........'],
    bin: ['....###....', '###########', '...........', '.#########.', '.##.#.#.##.', '.##.#.#.##.', '.##.#.#.##.', '.##.#.#.##.', '.##.#.#.##.', '.#########.', '...........'],
    clock: ['...#####...','..##...##..','.##..#..##.','##...#...##','#....#....#','#....#....#','#....###..#','##.......##','.##.....##.','..##...##..','...#####...'],
    playNext: ['######.....', '...........', '######.....', '......#....', '####..##...', '......###..', '......####.', '......###..', '......##...', '......#....', '...........'],
    live: ['..#.....#..', '.#.......#.', '#..#...#..#', '#.#.....#.#', '#.#.###.#.#', '#.#.###.#.#', '#.#.###.#.#', '#.#.....#.#', '#..#...#..#', '.#.......#.', '..#.....#..'],
    user: ['....###....', '...#####...', '...#####...', '...#####...', '....###....', '...........', '..#######..', '.#########.', '###########', '###########', '...........'],
    disc: ['...#####...', '..#.....#..', '.#.......#.', '#...###...#', '#..#...#..#', '#..#.#.#..#', '#..#...#..#', '#...###...#', '.#.......#.', '..#.....#..', '...#####...'],
    swap: ['.......#...', '.......##..', '##########.', '##########.', '.......##..', '...#...#...', '..##.......', '.##########', '.##########', '..##.......', '...#.......'],
    eyeOff: ['.........##', '...#####.#.', '.##...###..', '##...###.##', '#...###...#', '#..###....#', '##.##....##', '.###....##.', '.########..', '.##........', '##.........'],
    hanger: ['...........', '###.#######', '###.#######', '...........', '#######.###', '#######.###', '...........', '##.########', '##.########', '...........', '...........'],
    bulb: ['...#####...', '..#.....#..', '.#..###..#.', '.#..#.#..#.', '.#..#.#..#.', '..#.###.#..', '...#.#.#...', '...#####...', '...........', '...#####...', '....###....'],
    refresh: ['...####..#.', '..#....#.#.', '.#......##.', '#.....####.', '#..........', '#.........#', '..........#', '.####.....#', '.##......#.', '.#.#....#..', '.#..####...'],
    link: ['......####.', '.....#....#', '.....#....#', '...#.....#.', '..#...###..', '.#...#...#.', '..###...#..', '.#.....#...', '#....#.....', '#....#.....', '.####......'],
    camera: ['...####....', '..######...', '###########', '#...###...#', '#..#...#..#', '#.#.....#.#', '#.#.....#.#', '#..#...#..#', '#...###...#', '###########', '...........'],
    grip: ['...........', '...........', '.#########.', '...........', '...........', '.#########.', '...........', '...........', '.#########.', '...........', '...........'],
    news: ['###########', '#.........#', '#.###.###.#', '#.###.....#', '#.###.###.#', '#.........#', '#.#######.#', '#.........#', '#.#######.#', '#.........#', '###########'],
    music: ['....#######', '....#######', '....#.....#', '....#.....#', '....#.....#', '....#.....#', '.####..####', '#####.#####', '#####.#####', '.###...###.', '...........'],
    wifi: ['..#######..', '.#.......#.', '#..#####..#', '..#.....#..', '.#..###..#.', '...#...#...', '...........', '....###....', '....###....', '....###....', '...........'],
    chev: ['...........', '...........', '##.......##', '###.....###', '.###...###.', '..###.###..', '...#####...', '....###....', '.....#.....', '...........', '...........'],
    shuffle: ['........#..', '###.....##.', '..##..#####', '...##.#.##.', '....#...#..', '....#......', '....#...#..', '...##.#.##.', '..##..#####', '###.....##.', '........#..'],
    prev: ['...........', '##.......##', '##.....####', '##...######', '##.########', '###########', '##.########', '##...######', '##.....####', '##.......##', '...........'],
    next: ['...........', '##.......##', '####.....##', '######...##', '########.##', '###########', '########.##', '######...##', '####.....##', '##.......##', '...........'],
    repeat: ['.......#...', '.......##..', '.#########.', '##.....##.#', '#......#..#', '#.........#', '#..#......#', '#.##.....##', '.#########.', '..##.......', '...#.......'],
    mic: ['....###....', '...#####...', '...#####...', '...#####...', '...#####...', '.#.#####.#.', '.#..###..#.', '.##.....##.', '..#######..', '.....#.....', '...#####...'],
    queue: ['###########', '...........', '...........', '###########', '...........', '...........', '######.#...', '.......##..', '.......###.', '######.##..', '.......#...'],
    devices: ['#########..', '#.......#..', '#.......#..', '#.....#####', '#.....#...#', '#.....#...#', '#######...#', '......#...#', '..#####...#', '......#.#.#', '......#####'],
    airplay: ['###########', '#.........#', '#.........#', '#.........#', '#....#....#', '#...###...#', '###.###.###', '...#####...', '..#######..', '..#######..', '.#########.'],
    go: ['...##......', '....##.....', '.....##....', '......##...', '.......##..', '........##.', '.......##..', '......##...', '.....##....', '....##.....', '...##......'],
    heart: ['...........', '.###...###.', '##.##.##.##', '#...###...#', '#....#....#', '##.......##', '.##.....##.', '..##...##..', '...##.##...', '....###....', '.....#.....'],
    heartOn: ['...........', '.###...###.', '#####.#####', '###########', '###########', '###########', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....'],
    more: ['...........', '...........', '...........', '...........', '##..###..##', '##..###..##', '##..###..##', '...........', '...........', '...........', '...........'],
    back: ['......##...', '.....##....', '....##.....', '...##......', '..##.......', '.##........', '..##.......', '...##......', '....##.....', '.....##....', '......##...'],
    open: ['......#####', '.........##', '........#.#', '.......#..#', '......#...#', '...........', '#...#......', '#..#.......', '#.#........', '##.........', '#####......'],
    shut: ['.........##', '......#..##', '......#.#..', '......##...', '......#####', '...........', '#####......', '...##......', '..#.#......', '##..#......', '##.........'],
    info: ['....###....', '....###....', '...........', '..#####....', '....###....', '....###....', '....###....', '....###....', '....###....', '..#######..', '...........'],
    plus: ['....###....', '....###....', '....###....', '....###....', '###########', '###########', '###########', '....###....', '....###....', '....###....', '....###....'],
    down: ['....###....', '....###....', '....###....', '....###....', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....', '...........', '###########'],
    tick: ['...........', '..........#', '.........##', '........##.', '.......##..', '#.....##...', '##...##....', '.##.##.....', '..###......', '...#.......', '...........'],
  };
  const px = (k, u = 2) => `<svg class="px" viewBox="0 0 11 11" style="--u:${u * 11}px" shape-rendering="crispEdges" aria-hidden="true"><path d="${(G[k] || G.more).map((r, y) => r.replace(/#+/g, (m, x) => { (px._ = px._ || []).push(`M${x} ${y}h${m.length}v1h-${m.length}z`); return m; }) && px._.splice(0).join('')).join('')}"/></svg>`;
  const AKA = { trash: 'bin', download: 'down', downloaded: 'down', check: 'tick', list: 'queue', sound: 'live', flipIcon: 'refresh', clear: 'close', down: 'chev' }, iconOf = n => (G[AKA[n] || n] ? AKA[n] || n : '');
  const meter = (n, top) => `<i class="mt" style="--n:${top ? Math.ceil(n / top * 6) : 0}" aria-hidden="true"></i>`;

  // ---- lettering that fills its box: the biggest size at which every word stays whole
  const KEEP = !!(window.CSS && CSS.supports('contain-intrinsic-size', '1px 1px'));
  function fit(root) {
    $$('[data-fit]', root).forEach(b => {
      const t = b.firstElementChild, w = b.clientWidth, h = +b.dataset.h || ({ sky: 76, sleeve: 92, list: 62 })[document.documentElement.dataset.top] || 200; if (!w) return;
      let lo = 15, hi = Math.min(+b.dataset.fit || 90, b.closest('.pt') ? ({ sky: 44, sleeve: 46, list: 34 })[document.documentElement.dataset.top] : 200); t.style.overflowWrap = 'normal';
      // the box keeps its size while the letters are tried, so the rest of the page isn't laid out again each time (desktop 5.8.2)
      if (KEEP) { const c = getComputedStyle(b), px = k => parseFloat(c[k]) || 0; b.style.containIntrinsicSize = `${w - px('paddingLeft') - px('paddingRight')}px ${b.clientHeight - px('paddingTop') - px('paddingBottom')}px`; b.style.contain = 'size layout'; }
      for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; t.style.fontSize = m + 'px'; if (t.scrollWidth <= w && t.offsetHeight <= h) lo = m; else hi = m; }
      t.style.fontSize = Math.floor(lo) + 'px'; t.style.overflowWrap = b.style.contain = b.style.containIntrinsicSize = '';
    });
  }
  const fitted = el => { fit(el); if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => el.isConnected && fit(el)); };

  // ---- Saturn wears the cover of the song playing and turns while it plays. Its moon is the place in the song: drag it to
  // move through the song. A tap spins it, and where it stops picks a random song from your library (the queue is kept).
  const planets = new Set(); let beat = 0;
  const part = () => { const t = current(), d = P.duration || (t && t.duration) || 0; return t && d ? Math.min(1, songClock() / d) : 0; };
  function planet(cv, o = {}) {
    const S = { cv, o, rot: 0, w: 0, tex: null, url: '', drag: null, pick: null }; planets.add(S);
    const geo = (w, h) => (o.bar ? { A: -.3, cx: w / 2, cy: h / 2, R: h * .36, k: 1.42, e: .4 } : { A: -.34, cx: w / 2, cy: h * .5, R: Math.min(h * .37, w * .255), k: 1.68, e: .47 });
    const moonAt = (w, h, p) => { const { A, cx, cy, R, k, e } = geo(w, h), a = p * Math.PI * 2, u = Math.cos(a) * R * k, v = Math.sin(a) * R * e; return { x: cx + u * Math.cos(A) - v * Math.sin(A), y: cy + u * Math.sin(A) + v * Math.cos(A), front: v > 0 }; };
    S.draw = () => {
      const [w, h] = size(cv, 2); if (!w || !h) return; const { A, cx, cy, R, k: K, e: E } = geo(w, h), ca = Math.cos(A), sa = Math.sin(A), p = S.drag != null ? S.drag : part(), m = moonAt(w, h, p), T = S.tex, asleep = !P.playing && !S.w, mr = o.bar ? 3 : 5;
      paint(cv, w, h, (x, y, th) => {
        const X = x + .5 - cx, Y = y + .5 - cy, u = X * ca + Y * sa, v = -X * sa + Y * ca, D = Math.hypot(X, Y), q = Math.hypot(u / (R * (K + .17)), v / (R * (E + .11))), q2 = Math.hypot(u / (R * (K - .14)), v / (R * (E - .1))); let c = null;
        if (D < R) {
          const ny = v / R, nx = u / R, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), l0 = 1.12 - Math.hypot(X + R * .4, Y + R * .45) / (R * 1.7);
          if (T) { let s = ((Math.atan2(nx, nz) + S.rot) / Math.PI + .5) % 2; if (s < 0) s += 2; if (s > 1) s = 2 - s; const l = T[Math.min(95, (Math.asin(Math.max(-1, Math.min(1, ny))) / Math.PI + .5) * 96 | 0) * 96 + Math.min(95, s * 96 | 0)] * .82 + (l0 - .5) * .62 + .06; c = l > .62 + th * .34 ? BONE : l > th * .5 ? RED : l > -.12 + th * .2 ? DEEP : INK; }
          else c = l0 > .62 + th * .3 ? BONE : l0 > th * .62 ? RED : INK;
        }
        if (q <= 1 && q2 >= 1 && (v > 0 || D > R)) { let a = Math.atan2(v / E, u / K) / (Math.PI * 2); if (a < 0) a += 1; c = a <= p && p > 0 ? RED : asleep ? DIM : BONE; }
        if (m.front || Math.hypot(m.x - cx, m.y - cy) > R) { const d = Math.hypot(x + .5 - m.x, y + .5 - m.y); if (d < mr) c = d < mr - 1.4 ? BONE : INK; }
        return c;
      });
    };
    S.sync = () => { const t = current(), url = t ? safeImg(t.art) : ''; if (url !== S.url) { if (S.url && !still.matches) S.w = Math.max(S.w, 5); S.url = url; if (!url) S.tex = null; else load(url).then(im => { if (im && S.url === url) { S.tex = light(im, 96, 96); S.draw(); } }); } if (!P.playing && !S.w) S.draw(); wake(); };
    S.step = dt => { const goal = P.playing && !still.matches ? .55 : 0; S.w += (goal - S.w) * Math.min(1, dt * 1.5); if (Math.abs(S.w - goal) < .02) S.w = goal; S.rot = (S.rot + S.w * dt) % (Math.PI * 2); if (S.pick && S.pick !== 'wait' && S.w < 2.2) land(S); S.draw(); return !!(S.w || S.drag != null || S.pick); };
    if (o.bar) return S;
    const spot = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; };
    let moved = false;
    cv.addEventListener('pointerdown', e => { if (!current()) return; const [x, y] = spot(e), m = moonAt(cv.width, cv.height, part()); moved = Math.hypot(x - m.x, y - m.y) < 14; if (moved) { S.drag = part(); cv.setPointerCapture(e.pointerId); buzz('selection'); wake(); } });
    cv.addEventListener('pointermove', e => { if (S.drag == null) return; const [x, y] = spot(e), { A, cx, cy, k, e: E } = geo(cv.width, cv.height), X = x - cx, Y = y - cy; let a = Math.atan2((-X * Math.sin(A) + Y * Math.cos(A)) / E, (X * Math.cos(A) + Y * Math.sin(A)) / k) / (Math.PI * 2); if (a < 0) a += 1; if (S.drag > .8 && a < .3) a = .995; if (S.drag < .2 && a > .7) a = 0; S.drag = a; o.say && o.say(`Jump to ${clock(a * (P.duration || 0))}`); });
    const up = () => { if (S.drag == null) return; send('seek', { seconds: S.drag * (P.duration || 0) }); o.say && o.say(''); setTimeout(() => { S.drag = null; wake(); }, 150); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { S.drag = null; });
    cv.addEventListener('click', () => { if (!moved) spin(S); moved = false; });
    S.spin = () => spin(S); return S;
  }
  async function spin(S) {
    if (S.pick) return; buzz('medium'); S.pick = 'wait'; S.w = still.matches ? 0 : 15; S.o.say && S.o.say('Spinning'); wake();
    const [likes, recent, ...lists] = await Promise.all([call('likes').catch(() => []), call('recent', 300).catch(() => []), ...playlists.slice(0, 60).map(p => call('playlist', p.id).then(x => (x && x.tracks) || []).catch(() => []))]);
    const by = new Map(); for (const x of [likes, recent, ...lists].flat()) if (x && x.id && !by.has(x.id)) by.set(x.id, x);
    const skip = new Set([current() && current().id, ...recent.slice(0, 8).map(x => x.id)]), all = [...by.values()], fresh = all.filter(x => !skip.has(x.id)), from = fresh.length ? fresh : all;
    if (!from.length) { S.pick = null; S.o.say && S.o.say('Like or play some songs first'); return; }
    S.pick = from[Math.random() * from.length | 0]; if (still.matches) land(S);
  }
  function land(S) { const t = S.pick; S.pick = null; buzz('success'); S.o.say && S.o.say(`Landed on ${t.title}`); if (current()) { send('playNext', { track: t }); setTimeout(() => send('next'), 60); } else send('play', { tracks: [t], index: 0 }); }
  let last = 0;
  function wake() { if (beat) return; last = performance.now(); beat = setTimeout(turn, 0); }
  function turn() {
    beat = 0; const now = performance.now(), dt = Math.min(.12, (now - last) / 1000); last = now; let busy = false;
    for (const S of planets) { if (!S.cv.isConnected) { planets.delete(S); continue; } if (!S.cv.parentElement.clientHeight || document.hidden || $('#player').classList.contains('open')) continue; const r = S.cv.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) { busy = busy || P.playing; continue; } busy = S.step(dt) || busy; }
    if (busy) beat = setTimeout(() => requestAnimationFrame(turn), 60);
  }

  // ---- the landscape from the full player: every line is a song, the record planet is the place in the song
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], rnd = (a = 1, b = 0) => b + Math.random() * (a - b);
  // the sky over the song ridges: stars, and the song as a record planet that rises on the left and sets on the right as it plays
  function sky(e, o) {
    // which way and how far every point lies from the planet, worked out once for a picture of this size
    const rays = far => { if (e.rayed?.w === w && e.rayed.h === h) return e.rayed; const turn = new Uint8Array(4 * w * h), fade = new Float32Array(4 * w * h); for (let y = 0; y < 2 * h; y++) for (let x = 0; x < 2 * w; x++) { const dx = x - w, dy = y - h, q = Math.sqrt(dx * dx + dy * dy); turn[y * 2 * w + x] = Math.atan2(dy, dx) * 40.7437 + 256 & 255; fade[y * 2 * w + x] = q > far ? 0 : Math.sqrt(1 - q / far); } return (e.rayed = { w, h, turn, fade }); };
    const { w, h, A, t } = e, put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return; const j = (y * w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; };
    if (e.starsFor !== w + 'x' + h) { e.starsFor = w + 'x' + h; e.starry = Array.from({ length: w * h / 120 | 0 }, () => [rnd(w), rnd(h * .62), rnd(1, .25), rnd(6)]); }
    const par = e.near * (e.mx / e.c / w - .5) * -9; for (const [x, y, z, p] of e.starry) put(((x + par * z + t * z * .9 + e.fly * z) % w + w) % w, y, mix(INK, BONE, Math.min(1, z * (.36 + .26 * Math.sin(t * 2 + p) + .9 * e.flash))));
    const p = e.drag ?? (e.now < 0 ? .7 : e.part), r = Math.min(h * .13, 15), x0 = w * (e.from || 0) + r * 1.9, cx = x0 + (w - r * 1.9 - x0) * p, cy = h * e.sunY + (h * (e.lowAt || .42) - h * e.sunY) * (1 - Math.sin(Math.PI * p) ** .55), hot = e.drag != null || e.onSun; e.sun = { x: cx, y: cy, r: r * 1.15 };
    // a big chorus: beams of light turn around the planet and reach across the picture
    const lf = e.lift * (e.force ?? 1); if (lf > .12) { const far = w * .75, c = mix(INK, e.a || RED, .5), hi = mix(e.a || RED, BONE, .45), h0 = Math.min(h, h * .75 | 0), pw = lf * (.8 + .6 * e.kick), ray = Float32Array.from({ length: 256 }, (_, i) => { const a = i / 256 * Math.PI * 2; return pw * (Math.max(0, Math.cos(a * 6 + t * .5)) ** 5 + .6 * Math.max(0, Math.cos(a * 10 - t * .35)) ** 9); }); const Q = rays(far), ox = clamp(Math.round(cx), 0, w), oy = clamp(Math.round(cy), 0, h); for (let y = 0; y < h0; y++) { const th = B8[y & 7], row = (y - oy + h) * 2 * w + w - ox; for (let x = 0; x < w; x++) { const l = ray[Q.turn[row + x]] * Q.fade[row + x]; if (l > th[x & 7] + .06) { const j = (y * w + x) * 4, k = l > .78 ? hi : c; o[j] = k[0]; o[j + 1] = k[1]; o[j + 2] = k[2]; } } } }
    const R = r * (hot ? 3.2 : 2.6 + .8 * (e.lift || 0) + .9 * e.voice), gl = A.show(A.glow), spin = t * 2.2 + (e.drag ?? 0) * 60, rim = A.ramp[4];
    const halo = mix(INK, gl, .42); for (let y = Math.max(0, cy - R | 0); y < Math.min(h, cy + R); y++) for (let x = Math.max(0, cx - R | 0); x < Math.min(w, cx + R); x++) { const q = Math.hypot(x - cx, y - cy) / R; if (q < 1 && (1 - q) ** 1.6 * .85 > B8[y & 7][x & 7]) put(x, y, halo); }
    const ring = front => { const n = r * 14 | 0; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (Math.sin(a) > 0 !== front) continue; for (const k of [1.62, 1.8]) { const x = Math.cos(a) * r * k, y = Math.sin(a) * r * k * .26; put(cx + x * .95 + y * .3, cy + y * .95 - x * .3, k > 1.7 ? mix(INK, BONE, .55) : hot ? BONE : rim); } } };
    ring(false);
    for (let y = -r | 0; y <= r; y++) for (let x = -r | 0; x <= r; x++) { const q = Math.hypot(x, y); if (q > r) continue; const a = Math.atan2(y, x), l = r * .42; let c; if (q < 1.1) c = INK; else if (q < l) { const b = a - spin, k = q / l * .48; c = A.show(A.col(.5 + Math.cos(b) * k, .5 + Math.sin(b) * k)); } else if (q > r - 1.1) c = hot ? BONE : rim; else { const s = Math.abs(Math.cos(a - .85)) ** 14, m = Math.max(0, Math.cos(a - spin)) ** 40; c = mix([26, 25, 23], rim, clamp((q | 0) % 3 ? .06 + s * .5 + m * .3 : .2 + s * .35)); } put(cx + x, cy + y, c); }
    ring(true);
  }

  // Useful, not just pretty. Slide sideways across it: the songs lift one by one with their name and your plays, and letting go
  // plays the one that is up. Tap a ridge to see its song, tap the name to play it. Drag the planet to move through the song.
  // A ridge is as tall as you have played the song. o: plays (counts by song id), strip (the thin one in the header: planet only),
  // tag (where the name goes), tall (button that opens it to full height)
  async function world(box, songs, url, key, o = {}) {
    await window.OrbitAlbumArt(box, songs, safeImg(url) || url, key, null, o.kind || 'ridges'); const e = box.art; if (!e) return null;
    const n = songs.length, count = t => (o.plays && o.plays[t.id]) || 0, most = Math.max(1, ...songs.map(count)); let was = 0;
    if (o.plays) e.amp = songs.map(t => .4 + .9 * Math.sqrt(count(t) / most));
    e.world = true; e.fine = true; e.dress = !!o.dress; e.from = o.strip ? .52 : 0; e.fly = 0; e.pop = 1.5; e.sunY = box.classList.contains('n-sky') ? .22 : o.strip ? .5 : .29; e.roof = o.strip ? 0 : .33; e.vol = () => .9; e.grow = still.matches ? 1 : 0;
    e.sky = buf => { feel(); sky(e, buf); };
    // the music: drums push the ridges and the planet, a chorus lights the sky (OrbitEar; without it the ridges only sway)
    const feel = () => { const s = e.ear; e.force = s && window.OrbitEar.force ? window.OrbitEar.force() : .35; if (!s || e.now < 0) return; const t = e.et; if (t < was || t - was > 1) was = t; const k = .2 + .8 * e.force; for (const b of s.between('kicks', was, t)) { e.kick = Math.max(e.kick, b.v * k); if (e.force > .45) e.punch(e.sun ? e.sun.x / e.w : .5, .7, b.v * k * .55); } if (e.look) for (const b of s.between('notes', was, t)) { (e.notes ??= []).push({ n: b.n, v: b.v }); if (e.notes.length > 12) e.notes.shift(); } for (const b of s.openings ? s.openings(was, t) : s.between('drops', was, t)) { e.flash = 1; [.15, .5, .85].forEach(u => e.punch(u, .6, k)); } e.fly += e.lift * .5 * k; was = t; };
    box.lay();
    const at = ev => { const r = box.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top, r]; }, onSun = (x, y) => e.now >= 0 && e.sun && Math.hypot(x / e.c - e.sun.x, y / e.c - e.sun.y) < Math.max(e.sun.r + 5, 8), part = x => { const r = Math.min(e.h * .13, 15); x0 = e.w * (e.from || 0) + r * 1.9; return clamp((x / e.c - x0) / (e.w - r * 1.9 - x0)); }, len = () => P.duration || (current() && current().duration) || 0;
    const tag = document.createElement('button'); tag.className = 'sky-tag'; tag.hidden = true; box.append(tag); let up = -1, timer = 0, shown = 0, mode = '', x0 = 0, y0 = 0, off = false;
    const say = (a, b, c) => { if (tag.hidden) shown = performance.now(); tag.innerHTML = `<i>${a}</i><b>${esc(b)}</b><small>${c}</small>`; tag.hidden = false; clearTimeout(timer); }, hush = ms => { clearTimeout(timer); timer = setTimeout(() => { tag.hidden = true; up = e.peek = -1; e.over = false; box.go(); }, ms); };
    const lift = (i, note) => { if (i !== up) { up = e.peek = i; buzz('selection'); } const c = count(songs[i]); say(i + 1, songs[i].title, note || `${c} ${c === 1 ? 'play' : 'plays'}`); box.go(); };
    const play = i => { buzz('medium'); if (o.play) o.play(i); else { const b = document.createElement('button'); b.hidden = true; b.dataset.play = `${key}:${i}`; box.append(b); b.click(); b.remove(); } };
    tag.onclick = ev => { ev.stopPropagation(); if (up >= 0 && performance.now() - shown > 350) {   // the tap that brought the name up doesn't also press it
      play(up); hush(0); } };
    box.onclick = null; box.onpointermove = null; box.onpointerleave = null;
    box.addEventListener('pointerdown', ev => { if (ev.target.closest('button')) return; const [x, y] = at(ev); x0 = x; y0 = y; off = false; if (onSun(x, y)) { mode = 'sun'; e.drag = e.part; box.setPointerCapture(ev.pointerId); buzz('selection'); if (!o.strip) say('', clock(e.part * len()), 'Slide to skip'); box.go(); } else mode = o.strip || x < 24 ? '' : 'wait'; });
    box.addEventListener('pointermove', ev => {
      const [x, y, r] = at(ev); if (!mode) return;
      if (mode === 'sun') { e.drag = part(x); if (!o.strip) say('', clock(e.drag * len()), 'Let go to skip here'); box.go(); return; }
      if (mode === 'wait') { if (Math.abs(x - x0) < 9 || Math.abs(x - x0) < Math.abs(y - y0)) return; mode = 'slide'; box.setPointerCapture(ev.pointerId); }
      off = y > r.height + 50 || y < -20; e.over = true; e.mx = x; e.my = y; lift(clamp(Math.floor(x / r.width * n), 0, n - 1), off ? 'Let go to cancel' : ''); });
    const done = ev => { const m = mode, end = ev.type === 'pointerup'; mode = ''; const [x, y] = at(ev);
      if (m === 'sun') { const p = e.drag; e.drag = null; if (end && p != null) { e.hold = [p, performance.now() + 900]; send('seek', { seconds: p * len() }); buzz('light'); } hush(300); }
      if (m === 'slide') { if (end && !off) play(up); hush(end && !off ? 500 : 0); }
      if (m === 'wait' && end) { let i = 0, bd = 1e9; for (let k = 0; k < n; k++) { const d = Math.abs(y / e.c - (e.base(k) - e.gap * .6)); if (d < bd) { bd = d; i = k; } } e.over = true; e.mx = x; e.my = y; lift(i, 'Tap to play'); hush(3500); }
      box.go(); };
    box.addEventListener('pointerup', done); box.addEventListener('pointercancel', done);
    if (o.tall) tallen(box, e, songs, count, play);
    return e;
  }
  // Pull the page down, or tap the button, and the landscape takes the whole screen with every song's name on its ridge
  function tallen(box, e, songs, count, play) {
    const scr = box.closest('.screen'), b = document.createElement('button'), names = document.createElement('div'); b.className = 'sky-open'; b.innerHTML = px('open'); names.className = 'sky-names'; names.hidden = true; box.append(names, b); let open = false, armed = false, held = false;
    const set = v => {
      if (v === open) return; open = v; box.classList.toggle('tall', v); b.innerHTML = px(v ? 'shut' : 'open'); b.setAttribute('aria-label', v ? 'Shrink the landscape' : 'Open the landscape'); buzz('medium');
      e.topAt = v ? .27 : 0; e.tallest = v ? 15 : 0; e.sunY = v ? .13 : .29; e.roof = v ? 0 : .33; e.grow = still.matches ? 1 : 0; box.lay(); names.hidden = !v;
      if (v) { names.innerHTML = songs.map((t, i) => `<button data-i="${i}" style="top:${Math.round((e.base(i) - e.gap) * e.c)}px;height:${Math.floor(e.gap * e.c)}px"><i>${i + 1}</i><b>${esc(t.title)}</b><small>${count(t) || ''}</small></button>`).join(''); scr.scrollTop = 0; }
      light1();
    };
    const light1 = () => names.querySelectorAll('button').forEach((x, i) => x.classList.toggle('now', i === e.now)); window.OrbitTerm.on(names, light1);
    b.setAttribute('aria-label', 'Open the landscape'); b.onclick = ev => { ev.stopPropagation(); set(!open); }; names.onclick = ev => { const x = ev.target.closest('[data-i]'); if (x) { ev.stopPropagation(); play(+x.dataset.i); } };
    scr.addEventListener('scroll', () => { const y = scr.scrollTop; if (held && !open && y < -64 !== armed) { armed = !armed; if (armed) buzz('light'); } if (open && y > 90) { set(false); scr.scrollTop = 0; } }, { passive: true });
    scr.addEventListener('touchstart', () => { held = true; }, { passive: true }); const end = () => { held = false; if (armed) { armed = false; set(true); } }; scr.addEventListener('touchend', end, { passive: true }); scr.addEventListener('touchcancel', () => { held = armed = false; }, { passive: true });
    box.tall = set;
  }
  // the cover's own colours, loosened into pixels, fading out below
  async function glow(cv, url) {
    const im = await load(safeImg(url) || url); if (!im || !cv.isConnected) return; const [w, h] = size(cv, 4); if (!w || !h) return; const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), n = 12; c.width = c.height = n; g.drawImage(im, 0, 0, n, n); const d = g.getImageData(0, 0, n, n).data;
    const px = (x, y) => { const i = (clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    paint(cv, w, h, (x, y, th) => { const u = x / w * (n - 1), v = y / h * (n - 1), a = u | 0, b = v | 0, m = mix(mix(px(a, b), px(a + 1, b), u - a), mix(px(a, b + 1), px(a + 1, b + 1), u - a), v - b), f = Math.min(y / h * 3.2, (1 - y / h) * 2.2, 1) * .85; return f > th ? mix(INK, m, .78) : INK; });
  }

  // ---- what album-term.js expects (the same file as on desktop)
  window.OrbitHomeNext = window.OrbitHomeNext || { looks: { B8 } }; window.OrbitPix = window.OrbitPix || { load };
  window.OrbitScrolling = window.OrbitScrolling || (() => false); window.OrbitBeat = window.OrbitBeat || ((f, ms) => setTimeout(() => requestAnimationFrame(f), Math.max(0, ms)));

  const subs = new Set();
  window.OrbitTerm = { iconOf, paint, size, world, glow, px, load, live, dither, field, melt, shade, rise, sign, meter, fit, fitted, planet, part, SIGNS,
    on: (el, f) => { subs.add([el, f]); f(); }, sync: () => { for (const s of subs) { if (!s[0].isConnected) subs.delete(s); else s[1](); } planets.forEach(S => S.sync()); } };
})();
