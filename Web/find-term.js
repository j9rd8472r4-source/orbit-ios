'use strict';
// Orbit for iPhone, finding music in the pixel look: Browse (every tile is a small moving picture of its music), the record
// shelf in the Library, and the scope that turns while a search is out. app.js draws the pages and calls these.
(() => {
  const { paint, size, load, sign } = OrbitTerm, $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)], still = window.OrbitStill;
  const INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [122, 47, 31], DARK = [196, 66, 40], BONE = [243, 239, 230], TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  // one clock for every picture on these pages: it stops when they are off screen, covered by the player, or motion is off
  const jobs = new Set(); let raf = 0, last = 0;
  const open = () => document.getElementById('player').classList.contains('open');
  function frame(ms) {
    raf = 0; const gap = P.playing || [...jobs].some(j => j.busy) ? 45 : 85; if (ms - last < gap) { raf = requestAnimationFrame(frame); return; } const dt = Math.min(.12, (ms - last) / 1000); last = ms;
    for (const j of jobs) { if (!j.el.isConnected) jobs.delete(j); else if (j.seen) j.step(dt); }
    if ([...jobs].some(j => j.seen) && !document.hidden && !open()) raf = requestAnimationFrame(frame);
  }
  const run = () => { if (!raf && !still.matches && !document.hidden && !open()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const io = new IntersectionObserver(es => { es.forEach(e => { const j = e.target._job; if (!j) return; j.seen = e.isIntersecting; if (j.seen) j.step(0); }); run(); });
  const add = (el, step) => { const j = el._job = { el, step, seen: false, busy: false }; jobs.add(j); io.observe(el); return j; };
  setInterval(run, 500);

  const heart = (x, y) => { const a = x * x + y * y - 1; return a * a * a - x * x * y * y * y; }, fr = v => v - Math.floor(v), hash = n => fr(Math.sin(n * 127.1) * 43758.5453);
  // each gives 0 to 1 for a point: x runs 0 to r (width over height), y runs 0 to 1, t is time, m is the finger
  const SCENES = {
    'Liked songs': (x, y, t, r) => { const b = 1 + .07 * Math.max(0, Math.sin(t * 4)), X = (x - r * .68) * 3.1 / b, Y = (.47 - y) * 3.1 / b, h = heart(X, Y); if (h < 0) return X < -.3 && Y > .2 && X * X + Y * Y > .5 ? .55 : 1; return clamp(.75 - Math.pow(h + 1, .28) * .34) * (fr(Math.pow(h + 1, .18) * 2.6 - t * .5) < .5 ? 1 : .2); },
    'Recently played': (x, y, t, r) => { const X = x - r * .7, Y = y - .5, d = Math.hypot(X, Y), a = Math.atan2(Y, X); if (d < .035) return 1; const hand = (k, l, w) => { const c = Math.cos(k), s = Math.sin(k), u = X * c + Y * s, v = Math.abs(-X * s + Y * c); return u > 0 && u < l && v < w; }; if (hand(-t * 1.6, .3, .022) || hand(-t * .13 - 1, .2, .028)) return 1; if (d > .4 && d < .45) return 1; if (d < .4) return Math.abs(fr(a / TAU * 12 + .5) - .5) < .07 && d > .32 ? .8 : 0; return fr(a / TAU * 3 + Math.log(d) * 1.3 + t * .22) * .5; },
    'Hip-hop': (x, y, t) => { const c = Math.floor(x * 7), h = .2 + .62 * Math.abs(Math.sin(t * (1.6 + hash(c) * 2) + hash(c + 9) * 6)), inb = fr(x * 7) < .8, row = fr(y * 14) < .72; return inb && row && 1 - y < h ? (1 - y > h - .08 ? 1 : .35 + .5 * (1 - y)) : 0; },
    'Electronic': (x, y, t) => { const v = Math.sin(x * 9 + t * 1.8) + Math.sin(y * 11 - t * 1.3) + Math.sin((x + y) * 7 + t) + Math.sin(Math.hypot(x - 1.1, y - .4) * 16 - t * 3); return fr(v * .55) > .5 ? clamp(.4 + v * .2) : .05; },
    'Indie': (x, y, t, r) => { const X = x - r * .72, Y = y - .86, d = Math.hypot(X, Y), a = Math.atan2(Y, X); if (d < .3) return 1; return fr(a / TAU * 22 + t * .16) < .5 ? clamp(.95 - d * .42) : .04; },
    'R&B': (x, y, t, r) => { let v = 0; for (let i = 0; i < 5; i++) { const X = x - r * (.5 + .38 * Math.sin(t * .4 + i * 1.7)), Y = y - (.5 + .36 * Math.cos(t * .5 + i * 2.3)); v += .035 / (X * X + Y * Y + .012); } return v > 1.5 ? 1 : v > .9 ? .55 : v * .38; },
    'Jazz': (x, y, t, r, m) => { const k = Math.floor(x * 5.5), f = fr(x * 5.5), bl = [1, 1, 0, 1, 1, 1, 0], black = (f > .68 && bl[(k + 7) % 7]) || (f < .32 && bl[(k + 6) % 7]), press = hash(Math.floor(t * 2.2) + 3) * r * 5.5 | 0, hit = m.k > .4 ? Math.floor(m.x * 5.5) === k : press === k; if (black && y < .6) return 1; if (f < .05) return .9; return hit ? .5 : y > .93 ? .3 : 0; },
    'Lo-fi': (x, y, t, r) => { const X = x - r * .74, Y = y - .34, moon = Math.hypot(X, Y) < .24 && Math.hypot(X - .1, Y + .06) > .2; const c = Math.floor(x * 26), s = fr(y * .9 - t * (.35 + hash(c) * .5) + hash(c + 4) * 3); if (hash(c + 2) > .45 && s > .86) return .7; if (y > .8) return fr((x + Math.sin(y * 40 + t) * .03) * 5) < .5 ? .3 : .12; return moon ? 1 : .04; },
    'Ambient': (x, y, t, r) => { const w = .5 + .5 * Math.sin(x * 2.2 + t * .5 + Math.sin(y * 5 + t * .4) * 1.3); return clamp(w * .75 * (1 - Math.abs(y - .55) * .9) + (Math.hypot(x - r * .7, y - .4) < .2 ? .4 : 0)); },
    'Classic rock': (x, y, t, r) => { let v = clamp(.25 - y * .2); for (let i = 0; i < 3; i++) { const c = r * (.42 + i * .22), z = Math.abs(fr(y * 2.2 + i * .3 + Math.floor(t * 1.5 + i) * .37) - .5) * .5 - .12, d = Math.abs(x - c - z * (1 + .3 * Math.sin(t + i))); const w = .05 * (1.1 - y) + .012; if (d < w) return 1; v = Math.max(v, .6 * Math.exp(-d * 9)); } return v; },
    'New releases': (x, y, t, r) => { const X = x - r * .68, Y = y - .5, a = Math.atan2(Y, X), d = Math.hypot(X, Y), n = 40, k = Math.floor((a / TAU + .5) * n), z = fr(hash(k) + t * (.18 + hash(k + 5) * .3)), p = z * z * 1.6; if (d < .1 + .02 * Math.sin(t * 3)) return 1; return Math.abs(d - p) < .05 + z * .05 && Math.abs(fr((a / TAU + .5) * n) - .5) < .22 ? .35 + z : .03; },
    'Workout': (x, y, t, r) => { const V = [[0, .5], [.5, .5], [.58, .62], [.7, .12], [.84, .8], [.94, .42], [1, .5], [1.4, .5]], u = fr((x + t * .5) / 1.4) * 1.4; let d = 9; for (let i = 1; i < V.length; i++) { const [a, b] = V[i - 1], [c, e] = V[i], k = clamp(((u - a) * (c - a) + (y - b) * (e - b)) / ((c - a) ** 2 + (e - b) ** 2)); d = Math.min(d, Math.hypot(u - a - k * (c - a), y - b - k * (e - b))); } if (d < .032) return 1; return fr(x * 6) < .07 || fr(y * 6) < .07 ? .3 : .55 * Math.exp(-d * 11); },
    'Chill': (x, y, t, r) => { const X = x - r * .7, Y = y - .46; if (y < .5) return Math.hypot(X, Y) < .3 ? (fr(y * 13) < .72 || y < .28 ? 1 : .2) : .06 + y * .14; const w = Math.sin(x * 16 / (y + .3) + t * 1.5 + y * 40); return Math.abs(X) < .3 * (1.35 - y) + .05 * w ? (w > -.2 ? .9 : .2) : w > .75 ? .5 : .14; },
    'Party': (x, y, t, r) => { const X = x - r * .7, Y = y - .46, R = .31, d = Math.hypot(X, Y); if (Math.abs(X) < .012 && y < .2) return .8; if (d < R) { const z = Math.sqrt(R * R - d * d), u = Math.atan2(X, z) / Math.PI * 6 + t * .5, v = Math.asin(Y / R) / Math.PI * 9, c = hash(Math.floor(u) * 7 + Math.floor(v) * 13 + Math.floor(t * 1.5) * 3); return fr(u) < .12 || fr(v) < .12 ? 0 : .25 + c * .75; } const a = Math.atan2(Y, X); return fr(a / TAU * 9 + t * .12) < .3 ? clamp(.7 - d * .45) : .04; },
  };
  const TONES = [[INK, DEEP, RED, BONE], [RED, DARK, INK, INK], [BONE, [255, 150, 120], RED, INK], [INK, [58, 55, 50], [150, 146, 136], BONE]];
  const TILES = [['Liked songs', 1, '', 'data-go="liked"'], ['Recently played', 0, '', 'data-go="recent"'], ['Hip-hop', 0, 'big', 'hip hop'], ['Electronic', 2, '', 'electronic'], ['Indie', 1, '', 'indie'], ['Jazz', 2, 'wide', 'jazz'], ['R&B', 0, '', 'r&b'], ['Lo-fi', 3, '', 'lofi'],
    ['Classic rock', 0, 'wide', 'classic rock'], ['Ambient', 1, '', 'ambient'], ['Chill', 0, '', 'chill'], ['Party', 0, 'wide', 'party'], ['Workout', 2, '', 'workout'], ['New releases', 3, '', 'new releases']];
  const tiles = () => `<div class="fb-grid">${TILES.map(([n, , sz, q]) => `<button class="fb ${sz}" data-tile="${esc(n)}" ${q.startsWith('data-') ? q : `data-q="${esc(q)}"`}><canvas aria-hidden="true"></canvas><b>${esc(n)}</b></button>`).join('')}</div>`;
  // They move with the song that is playing, drift slowly when nothing plays, and bend away from your finger
  function browse(root) {
    $$('.fb', root).forEach(b => {
      const [n, k] = TILES.find(t => t[0] === b.dataset.tile), f = SCENES[n], tone = TONES[k], cv = b.firstChild, m = { x: 0, y: 0, k: 0 }; let t = TILES.findIndex(x => x[0] === n) * 3.7 + 2, held = false, at = 0;
      const j = add(b, dt => {
        const ear = P.playing && window.OrbitEar && OrbitEar.now(), now = ear ? songClock() : 0, pull = ear ? OrbitEar.force() : 0; m.k += ((held ? 1 : 0) - m.k) * Math.min(1, dt * 9); if (m.k < .02) m.k = 0; j.busy = held || m.k > 0;
        t += dt * (ear ? .55 + .8 * ear.lift(now) * pull : .3) + (ear && dt ? ear.between('kicks', at, now).slice(-1).reduce((a, x) => a + x.v * .1 * pull, 0) : 0) + dt * m.k * 1.2; at = now;
        const [w, h] = size(cv, 5); if (!w || !h) return; const r = w / h;
        paint(cv, w, h, (px, py, th) => { let x = px / h, y = py / h; if (m.k) { const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy); if (d < .5 && d > .001) { const q = m.k * (1 - d / .5) * .24 / d; x -= dx * q; y -= dy * q; } } const l = clamp(f(x, y, t, r, m)) * 2.999, i = Math.min(2, l | 0); return tone[i + (l - i > th ? 1 : 0)]; });
      });
      const put = e => { const q = b.getBoundingClientRect(); m.x = (e.clientX - q.left) / q.height; m.y = (e.clientY - q.top) / q.height; };
      b.addEventListener('pointerdown', e => { held = true; put(e); run(); }); b.addEventListener('pointermove', e => { if (held) put(e); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(k2 => b.addEventListener(k2, () => { held = false; }));
    });
  }
  // a scope that keeps looking: while a search is out, and when nothing was found
  const scopeBox = (a, b = '', x = '') => `<div class="fscope"><canvas aria-hidden="true"></canvas><div><b>${a}</b>${b ? `<p>${b}</p>` : ''}${x}</div></div>`;
  const scope = root => $$('.fscope', root).forEach(s => { const cv = $('canvas', s); let t = 1; const wrap = document.createElement('i'); cv.replaceWith(wrap); wrap.append(cv); add(s, dt => { t += dt * 1.9; const [w, h] = size(cv, 4); if (!w) return; paint(cv, w, h, (x, y, th) => {
    const X = x + .5 - w / 2, Y = y + .5 - h / 2, r = Math.hypot(X, Y) / (h / 2), a = (((Math.atan2(Y, X) - t) % TAU) + TAU) % TAU; if (r > .97) return null; if (r > .9) return RED; if (Math.abs(r - .5) < .035 || Math.abs(X) < .6 || Math.abs(Y) < .6) return DEEP; const v = Math.max(0, 1 - (TAU - a) / 2.2); return v > .97 ? BONE : v * .8 > th ? RED : INK; }); }); });

  // ---- the Library's shelf: everything in the list below as record spines. Slide a finger along it and each cover comes out;
  // let go to open the one that is out, slide off the shelf to put it back.
  function shelf(box, items) {
    items = items.slice(0, 44); const n = items.length; if (n < 2) { box.remove(); return; }
    box.innerHTML = `<div class="shelf-row">${items.map((x, i) => `<button ${x.attrs} tabindex="-1" aria-hidden="true" data-i="${i}"><canvas></canvas></button>`).join('')}</div><p class="shelf-cap"><b></b><small></small></p>`;
    const row = $('.shelf-row', box), cap = $('.shelf-cap', box), B = [...row.children]; let at = -1, frac = .5, mode = '', x0 = 0, y0 = 0, off = false;
    B.forEach((b, i) => { const x = items[i], cv = b.firstChild, url = safeImg(x.pic); if (url) load(url).then(im => { if (!im || !cv.isConnected) return; cv.width = cv.height = 40; const g = cv.getContext('2d'), k = Math.max(40 / im.width, 40 / im.height); g.drawImage(im, (40 - im.width * k) / 2, (40 - im.height * k) / 2, im.width * k, im.height * k); const big = new Image(); big.alt = ''; big.src = url; big.draggable = false; b.append(big); }); else { b.classList.add('gl'); requestAnimationFrame(() => sign(cv, x.glyph || 'note', 3)); } });
    const lay = () => {
      const W = row.clientWidth, H = row.clientHeight, u = W / n; if (!W) return; B.forEach((b, i) => b.classList.toggle('up', i === at));
      if (at < 0) { B.forEach(b => { b.style.width = Math.min(H, u) + 'px'; }); const p = B.findIndex(b => b.classList.contains('live')); $('b', cap).textContent = p >= 0 ? `Playing from ${items[p].title}` : `${n} on the shelf`; $('small', cap).textContent = p >= 0 ? '' : 'Slide to flick through'; cap.classList.remove('lit'); return; }
      if (u < H) { const X = (at + frac) * u, L = clamp(X - frac * H, 0, W - H), side = (from, to, room) => { const l = []; for (let i = from; i !== to; i += Math.sign(to - from)) l.push(i); if (!l.length) return; const w = l.map((_, k) => 1 + 2.4 * Math.exp(-k * .9)), sum = w.reduce((a, c) => a + c, 0); l.forEach((i, k) => { B[i].style.width = w[k] / sum * room + 'px'; }); }; const left = at ? L : 0; B[at].style.width = H + 'px'; side(at - 1, -1, left); side(at + 1, n, W - H - left); }
      $('b', cap).textContent = items[at].title; $('small', cap).textContent = off ? 'Let go to cancel' : mode ? 'Let go to open' : 'Tap to open'; cap.classList.add('lit'); };
    const pick = e => { const r = row.getBoundingClientRect(), u = Math.min(r.height, r.width / n), k = (e.clientX - r.left) / u, was = at; off = e.clientY < r.top - 40 || e.clientY > r.bottom + 60; at = clamp(Math.floor(k), 0, n - 1); frac = clamp(k - at); if (at !== was) buzz('selection'); lay(); };
    const go = () => { const b = B[at]; buzz('light'); b._ok = true; b.click(); b._ok = false; }, rest = ms => setTimeout(() => { if (!mode) { at = -1; lay(); } }, ms); let timer = 0;
    row.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b._ok) { e.stopPropagation(); e.preventDefault(); } }, true);
    row.addEventListener('pointerdown', e => { clearTimeout(timer); mode = 'wait'; x0 = e.clientX; y0 = e.clientY; });
    row.addEventListener('pointermove', e => { if (!mode) return; if (mode === 'wait') { if (Math.abs(e.clientX - x0) < 8 || Math.abs(e.clientX - x0) < Math.abs(e.clientY - y0)) return; mode = 'slide'; row.setPointerCapture(e.pointerId); } pick(e); });
    row.addEventListener('pointerup', e => { const m = mode; mode = ''; if (m === 'slide') { if (off) { timer = rest(0); off = false; } else { go(); timer = rest(500); } } else if (m === 'wait') { const b = e.target.closest('button'), i = b ? B.indexOf(b) : -1; off = false; if (i >= 0 && i === at) go(); else { pick(e); timer = rest(3500); } } });
    row.addEventListener('pointercancel', () => { mode = ''; off = false; timer = rest(0); });
    // the record you are playing from stands a little higher
    OrbitTerm.on(box, () => { const t = current(); let ch = false; B.forEach((b, i) => { const x = items[i], y = !!t && P.playing && ((b.dataset.go === 'album' && x.id === t.albumId) || (b.dataset.go === 'playlist' && !!playingFrom && playingFrom.kind === 'playlist' && playingFrom.name === x.title)); if (b.classList.contains('live') !== y) { b.classList.toggle('live', y); ch = true; } }); if (ch && at < 0) lay(); });
    new ResizeObserver(() => { if (row._w !== row.clientWidth) { row._w = row.clientWidth; lay(); } }).observe(row); lay();
  }
  window.OrbitFind = { add, tiles, browse, scope, scopeBox, shelf };
})();
