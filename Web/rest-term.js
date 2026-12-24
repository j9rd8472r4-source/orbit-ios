'use strict';
// Orbit for iPhone, the rest in the pixel look: the pictures on Stats and Settings, the pop-ups' small effects, and the
// empty, loading, offline and error screens. app.js draws the pages and calls these.
(() => {
  const { paint, size, load, dither, px } = OrbitTerm, { add } = OrbitFind, $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)], still = window.OrbitStill;
  const INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [122, 47, 31], BONE = [243, 239, 230], DIM = [70, 66, 60], clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = n => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const hour = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`, date = k => new Date(`${k}T12:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }), long = ms => { const m = Math.round(ms / 6e4); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

  // ======== small moving pictures: <px-pic kind="signal"></px-pic>
  const heart = ['..##.##..', '.#######.', '.#######.', '.#######.', '..#####..', '...###...', '....#....'], note = ['...####', '...#..#', '...#..#', '...#...', '...#...', '.###...', '####...', '.##....'];
  const glyph = G => (x, y, w, h, t, th) => { const u = Math.max(1, Math.floor(h * .56 / G.length)), X = Math.floor((x - (w - G[0].length * u) / 2) / u), Y = Math.floor((y - (h - G.length * u) / 2 - Math.sin(t * 1.6) * 1.2) / u), on = G[Y] && G[Y][X] === '#'; if (on) return BONE; const r = Math.hypot(x - w / 2, y - h / 2), k = (r - t * 7) % 12; return (k + 12) % 12 < 2 && r > h * .36 ? (1.1 - r / (h * .8) > th ? RED : null) : (.55 - r / (h * .9)) > th ? DEEP : null; };
  const PICS = {
    // a dish that has lost its signal
    signal: (x, y, w, h, t, th) => { const X = x - w * .4, Y = y - h * .66, R = h * .3, a = X * .8 + Y * -.6, b = X * .6 + Y * .8, d = Math.hypot(a, b); if (d < R && b > -R * .1) return b < R * .04 ? BONE : clamp(.95 - b / R) > th ? RED : DEEP; if (Math.abs(a) < 1 && b < 0 && b > -R * .55) return BONE; if (Math.hypot(a, b + R * .6) < 2.4) return Math.sin(t * 6) > 0 ? RED : BONE; if (Y > R * .75 && Math.abs(X - R * .35) < (Y - R * .6) * .35 + 1 && Y < R * 1.1) return DIM; const n = Math.hypot(a, b + R * .6), k = (n - t * 14) % 13; if (n > 7 && b < -R * .7 && Math.abs(a) < -(b + R * .4) * .8 && (k + 13) % 13 < 2) return hash(Math.floor(n / 5) + Math.floor(t * 9)) > .25 + n / h * .5 ? RED : null; return hash(x * 3.1 + y * 57 + Math.floor(t * 7) * 13) > .985 ? DIM : null; },
    // Saturn with nothing on it
    planet: (x, y, w, h, t, th) => { const s = hash(x * 1.7 + y * 91); if (s > .988) return (x + y + (t * 8 | 0)) % 9 ? DEEP : BONE; const X = x - w * .5, Y = y - h * (.5 + .03 * Math.sin(t)), R = h * .23, r = Math.hypot(X, Y), e = Math.hypot((X * .95 - Y * .3) / 1.75, (X * .3 + Y * .95) / .36), ring = Math.abs(e - R) < 1.7; if (ring && (Y > -X * .3 || r > R)) return Math.floor(Math.atan2(Y, X) * 6 + t * 2) % 7 ? BONE : RED; return r < R ? (clamp(.25 + (-X - Y) / R * .4) > th ? RED : DEEP) : null; },
    // bars waiting for numbers
    bars: (x, y, w, h, t, th) => { const n = 9, u = w * .7 / n, c = Math.floor((x - w * .15) / u), f = ((x - w * .15) / u) % 1; if (c < 0 || c >= n || f > .76) return y > h * .82 && y < h * .82 + 1.5 ? DIM : null; const v = .12 + .1 * Math.sin(t * 2 + c * .9), top = h * (.82 - v); return y >= top && y < h * .82 ? (y < top + 2 ? BONE : RED) : y > h * (.3 + hash(c) * .3) && y < h * .82 && .16 > th ? DEEP : null; },
    heart: glyph(heart), note: glyph(note),
    // the gear on the Settings plate, turning
    gear: (x, y, w, h, t, th) => { const X = x - w + h * .52, Y = y - h * .5, r = Math.hypot(X, Y) / (h * .46), a = Math.atan2(Y, X) + t * .35, tooth = Math.cos(a * 8) > 0 ? 1 : .8; return r > .32 && r < tooth && (r > .5 || Math.cos(a * 4) > -.2) ? INK : r < 1.5 && 1.5 - r > th * 1.9 && x > w - h * 1.9 ? null : null; },
    // the page's own shape, filled by a wave of pixels
    load: (x, y, w, h, t, th) => { const f = clamp(1 - Math.abs((x + y * .5) / (w + h * .5) - (t * .55 % 1.5) + .25) * 4), P0 = 12, r = y % P0, n = Math.floor(y / P0); if (r > 8) return null; const len = 14 + w * (.3 + .4 * hash(n + 2)); return x < 9 || (x > 12 && x < len && (r > 0 && r < 4 || (r > 4 && r < 8 && x < 14 + (len - 14) * .6))) ? (.15 + f * .8 > th ? (f > .95 ? BONE : f > .5 ? RED : DEEP) : null) : null; },
  };
  customElements.define('px-pic', class extends HTMLElement {
    connectedCallback() {
      if (this.cv) return; const cv = this.cv = document.createElement('canvas'), k = this.getAttribute('kind'), cell = +this.getAttribute('cell') || 5, f = PICS[k] || PICS.planet; let t = k === 'load' ? .3 : 2; this.append(cv); this.setAttribute('aria-hidden', 'true');
      add(this, dt => { t += dt; const [w, h] = size(cv, cell); if (w && h) paint(cv, w, h, (x, y, th) => f(x, y, w, h, t, th)); });
    }
  });
  // a full-width message with a picture. btns: ready-made buttons
  const blank = (kind, head, text, btns = '') => `<div class="rt-blank"><px-pic kind="${kind}"></px-pic><h2>${esc(head)}</h2><p>${esc(text)}</p>${btns ? `<div class="pt-btns">${btns}</div>` : ''}</div>`;
  const error = msg => { const off = !navigator.onLine, plain = /undefined|null|not a function|JSON|Error:/.test(msg || '') ? 'Something went wrong on this page.' : msg; return `<div class="err">${blank('signal', off ? 'You\'re offline' : 'That didn\'t load', off ? 'Downloaded songs still play.' : plain || 'Something went wrong on this page.', '<button class="bk" data-retry><span>Try again</span></button><button class="bk" data-downloads><span>Show downloads</span></button>')}</div>`; };
  document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('[data-downloads]')) return; closePlayer(); switchTab('library'); while (stacks.library.length > 1) back(); setTimeout(() => { const b = $('.screen:not([hidden]) [data-lf=offline]'); if (b && !b.classList.contains('on')) b.click(); }, 60); });

  // ======== offline: a thin line above the bar, and pages that failed try again once you are back
  function net() {
    const off = !navigator.onLine; let b = $('#rt-off'); if (off === !!b) return; if (!off) { b.remove(); $$('.err [data-retry]').forEach(x => x.click()); return; }
    b = document.createElement('button'); b.id = 'rt-off'; b.dataset.downloads = ''; b.innerHTML = '<span role="status">You\'re offline. Downloads still play.</span><b>Show</b>'; $('#app').append(b);
  }
  addEventListener('online', net); addEventListener('offline', net); setTimeout(net, 1500);

  // ======== a few pixels that jump from where you tapped (hearts for a like)
  function pop(x, y, hearts) {
    if (still.matches) return; const cv = document.createElement('canvas'), C = 5, S = 44; cv.className = 'rt-pop'; cv.width = cv.height = S; cv.style.cssText = `left:${x - S * C / 2}px;top:${y - S * C / 2}px;width:${S * C}px;height:${S * C}px`; ($('#phone') || document.body).append(cv);
    const g = cv.getContext('2d'), Q = Array.from({ length: hearts ? 6 : 22 }, (_, i) => { const a = Math.random() * 6.28, v = 8 + Math.random() * 24; return [S / 2, S / 2, Math.cos(a) * v, Math.sin(a) * v - 14, i % 3 ? '#ff6240' : '#f3efe6']; }), T = performance.now(); let last = T;
    const go = ms => { const dt = Math.min(.05, Math.max(0, ms - last) / 1000); last = ms; const k = (ms - T) / 700; if (k >= 1) return cv.remove(); g.clearRect(0, 0, S, S); for (const p of Q) { p[0] += p[2] * dt; p[1] += p[3] * dt; p[3] += (hearts ? 6 : 60) * dt; if (Math.random() < k * k) continue; g.fillStyle = p[4]; if (hearts) heart.forEach((r, j) => { for (let i = 0; i < 9; i++) if (r[i] === '#') g.fillRect(p[0] + i - 4 | 0, p[1] + j - 3 | 0, 1, 1); }); else g.fillRect(p[0] | 0, p[1] | 0, 2, 2); } requestAnimationFrame(go); }; requestAnimationFrame(go);
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.sh-like:not(.on), .add-btn:not(.on)'); if (b) { const r = b.getBoundingClientRect(), o = $('#phone') ? $('#phone').getBoundingClientRect() : { left: 0, top: 0 }; pop(r.left + r.width / 2 - o.left, r.top + r.height / 2 - o.top, b.matches('.sh-like')); } }, true);

  // ======== pull a pop-up down by its coral head to close it (the x does the same)
  let pull = null; const sh = $('#sheet');
  sh.addEventListener('pointerdown', e => { const h = e.target.closest('.sheet-head, .sheet-title'), c = h && h.closest('.sheet-card'); if (!c || e.target.closest('button')) return; pull = { c, y: e.clientY, t: e.timeStamp, d: 0 }; h.setPointerCapture(e.pointerId); });
  sh.addEventListener('pointermove', e => { if (!pull) return; pull.d = Math.max(0, e.clientY - pull.y); pull.c.style.transition = 'none'; pull.c.style.transform = `translateY(${pull.d}px)`; });
  const drop = e => { if (!pull) return; const { c, d, t } = pull; pull = null; c.style.transition = ''; if (e.type === 'pointerup' && (d > 90 || (d > 24 && d / Math.max(1, e.timeStamp - t) > .5))) { c.style.transform = 'translateY(100%)'; $('.sh-x', c).click(); } else c.style.transform = ''; };
  sh.addEventListener('pointerup', drop); sh.addEventListener('pointercancel', drop);

  // ======== Stats
  // The week as seven lines, one a day, midnight to midnight; a line rises where you played more. Slide along one to read it.
  function week(box, st) {
    const heat = st.heat, soft = heat.map(r => r.map((n, h) => ((r[h - 1] || 0) + 4 * n + (r[h + 1] || 0)) / 6)), max = Math.max(1, ...soft.flat()), C = 3, L = 14; let peak = [0, 0]; heat.forEach((r, d) => r.forEach((n, h) => { if (n > heat[peak[0]][peak[1]]) peak = [d, h]; }));
    box.innerHTML = `<p class="rw-say" aria-live="polite"><b></b><span></span></p><div class="rw-pic"><canvas role="img" aria-label="Plays by day of the week and hour"></canvas>${DAYS.map(d => `<span class="rw-day">${d.slice(0, 3)}</span>`).join('')}</div><div class="rw-hours"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>12 AM</span></div>`;
    const pic = $('.rw-pic', box), cv = $('canvas', pic), say = $('.rw-say', box); let W = 0, H = 0, hov = null, grow = still.matches ? 1 : 0;
    const at = (d, x) => { const v = clamp((x - L) / (W - L - 3)) * 24 - .5, a = Math.floor(v), k = v - a, q = soft[d], s = k * k * (3 - 2 * k), A = q[Math.max(0, a)] || 0, B = q[Math.min(23, a + 1)] || 0; return (A + (B - A) * s) / max; };
    const base = d => Math.round(H * .27 + H * .69 * (d / 6));
    const draw = () => {
      [W, H] = size(cv, C); if (!W || !H) return; const amp = H * .2, buf = new Array(W * H), put = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = c; };
      for (let d = 0; d < 7; d++) { const b = base(d), up = clamp(grow * 1.8 - d * .12), me = hov && hov[0] === d; for (let x = L; x < W - 1; x++) { const v = at(d, x), y = Math.round(b - v * amp * up); for (let yy = y; yy <= b + 1; yy++) put(x, yy, null); const pv = Math.round(b - at(d, x - 1) * amp * up); for (let yy = Math.min(y, pv); yy <= Math.max(y, pv); yy++) put(x, yy, me ? BONE : RED); for (let yy = Math.max(y, pv) + 1; yy <= b; yy++) put(x, yy, [d, yy - y]); }
        if (me) { const x = Math.round(L + (hov[1] + .5) / 24 * (W - L - 3)), y = Math.round(b - at(d, x) * amp * up); for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) put(x + i, y + j, BONE); } }
      paint(cv, W, H, (x, y, th) => { const c = buf[y * W + x]; return c && c.length === 2 ? (.62 - c[1] / (amp * .9) > th ? (hov && hov[0] === c[0] ? RED : DEEP) : INK) : c; });
      $$('.rw-day', pic).forEach((e, d) => { e.style.top = base(d) * C + 'px'; e.classList.toggle('on', !!hov && hov[0] === d); });
    };
    const tell = () => { const [d, h] = hov || peak; $('b', say).textContent = `${DAYS[d]}, ${hour(h)}`; $('span', say).textContent = `${hov ? '' : 'Busiest, '}${plural(heat[d][h], 'play')}`; say.classList.toggle('on', !!hov); };
    const job = add(pic, dt => { if (grow >= 1 && job && job.done) return; grow = Math.min(1, grow + Math.max(dt, .001) * 1.1); draw(); if (grow >= 1 && job) { job.done = true; job.busy = false; } }); job.busy = grow < 1; draw(); tell();
    let day = 0; const pick = (e, first) => { const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / C, y = (e.clientY - r.top) / C, h = clamp(Math.floor((x - L) / (W - L - 3) * 24), 0, 23); let b = 1e9; for (let i = 0; i < 7; i++) { const q = Math.abs(base(i) - at(i, x) * H * .12 - y); if (q < b) { b = q; day = i; } } const n = [day, h]; if (!first && hov && hov[0] === n[0] && hov[1] === n[1]) return; if (hov && !first) buzz('selection'); hov = n; draw(); tell(); };
    pic.addEventListener('pointerdown', e => pick(e, true)); pic.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || e.buttons) pick(e); });
  }
  // A square for each day, a column for each week, in two halves so a square is big enough to touch.
  function year(box, cal) {
    const max = Math.max(1, ...cal.map(d => d.plays)), cols = Math.ceil(cal.length / 7), half = Math.ceil(cols / 2); box.innerHTML = '<canvas role="img" aria-label="Plays on each day of the last year"></canvas><p class="rw-say" aria-live="polite"><b></b><span></span></p>';
    const cv = $('canvas', box), say = $('.rw-say', box), G = 20; let u = 0, hov = -1; const best = cal.reduce((a, d, i) => (d.plays > cal[a].plays ? i : a), 0);
    const spot = i => { const c = Math.floor(i / 7), r = c >= half ? 1 : 0; return [(c - r * half) * u, r * (7 * u + G) + G + (i % 7) * u]; };
    const draw = () => {
      const w = box.clientWidth; if (!w) return; u = w / half; const h = 2 * (7 * u + G), k = devicePixelRatio || 1, g = cv.getContext('2d'); cv.style.width = w + 'px'; cv.style.height = h + 'px'; cv.width = w * k; cv.height = h * k; g.scale(k, k); g.font = '400 13px Term'; let was = '', right = [-99, -99];
      cal.forEach((d, i) => { const [x, y] = spot(i), v = d.plays / max; g.fillStyle = i === hov ? '#f3efe6' : !d.plays ? '#1f1e1b' : v < .25 ? '#5c2a1e' : v < .5 ? '#9a4029' : v < .8 ? '#ff6240' : '#ffb39f'; g.fillRect(x, y, u - 2, u - 2); if (i % 7 === 0) { const r = i / 7 >= half ? 1 : 0, m = new Date(`${d.day}T12:00`).toLocaleDateString([], { month: 'short' }); if (m !== was) { was = m; if (x > right[r] && x < w - 26) { g.fillStyle = '#a19d93'; g.fillText(m, x, y - 7); right[r] = x + 34; } } } });
    };
    const tell = () => { const d = cal[hov < 0 ? best : hov]; $('b', say).textContent = date(d.day); $('span', say).textContent = `${hov < 0 ? 'Best day, ' : ''}${plural(d.plays, 'play')}`; say.classList.toggle('on', hov >= 0); };
    const pick = e => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, b = y > 7 * u + G ? 1 : 0, i = (clamp(Math.floor(x / u), 0, half - 1) + b * half) * 7 + clamp(Math.floor((y - b * (7 * u + G) - G) / u), 0, 6); if (i === hov || !cal[i]) return; if (hov >= 0) buzz('selection'); hov = i; draw(); tell(); };
    cv.addEventListener('pointerdown', pick); cv.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || e.buttons) pick(e); }); new ResizeObserver(draw).observe(box); document.fonts.load('400 13px Term').then(draw).catch(() => {}); tell();
  }
  // Every artist's bar is cut from their picture
  const race = list => { const mx = (list[0] && list[0].plays) || 1; return list.map((a, i) => `<button class="rc-row" ${a.id ? `data-go="artist" data-arg="${esc(a.id)}"` : ''}><i>${i + 1}</i><b>${esc(a.name)}</b><span><i style="--w:${Math.max(6, a.plays / mx * 100)}%"><canvas data-bar="${esc(safeImg(a.art) || '')}" aria-hidden="true"></canvas></i></span><em>${a.plays}</em></button>`).join(''); };
  const bars = root => $$('[data-bar]', root).forEach(cv => OrbitTerm.live(cv, () => dither(cv, cv.dataset.bar, { cell: 3, py: .35 })));
  // the minutes count up when the page opens
  function count(el, n, fit) { const T = performance.now(), say = v => { el.textContent = `${Math.round(v).toLocaleString()} min`; }; say(n); fit(); if (still.matches) return; const go = ms => { if (!el.isConnected) return; const k = clamp((ms - T) / 900); say(n * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); }
  // The poster: the same numbers drawn at 1080 by 1920, shown first and saved only when you say so
  async function poster(st, words) {
    const W = 1080, H = 1920, c = document.createElement('canvas'), s0 = st.topSongs[0]; c.width = W; c.height = H; const g = c.getContext('2d'); await document.fonts.load('700 60px Term').catch(() => {}); g.fillStyle = '#0d0d0c'; g.fillRect(0, 0, W, H); g.imageSmoothingEnabled = false;
    const box = document.createElement('div'), tmp = document.createElement('canvas'); box.style.cssText = 'position:fixed;left:-3000px;top:0;width:1080px;height:760px'; box.append(tmp); document.body.append(box); await dither(tmp, safeImg(s0.art), { cell: 8, py: .35 }).catch(() => {}); if (tmp.width > 40) g.drawImage(tmp, 0, 0, tmp.width * 8, tmp.height * 8); box.remove();
    const T = (s, x, y, f, col, max, right) => { let z = f; g.fillStyle = col; g.textAlign = right ? 'right' : 'left'; do { g.font = `700 ${z}px Term, DelaJP, monospace`; z -= 2; } while (max && g.measureText(s).width > max && z > f * .55); if (max) while (s.length > 2 && g.measureText(s).width > max) s = `${s.slice(0, -2)}…`; g.fillText(s, x, y); };
    g.fillStyle = '#ff6240'; g.fillRect(0, 760, W, 420); T('You listened for', 64, 832, 34, '#0d0d0c'); T(`${Math.round(st.ms / 6e4).toLocaleString()} min`, 56, 1010, 190, '#0d0d0c', W - 120); T(words === 'all time' ? 'since I started' : words, 64, 1078, 40, '#0d0d0c'); T(`${st.plays.toLocaleString()} plays   ${st.uniqueSongs} songs   ${st.uniqueArtists} artists`, 64, 1140, 34, '#0d0d0c', W - 128); T('Orbit', W - 64, 832, 34, '#0d0d0c', 0, true);
    T('Top songs', 64, 1260, 32, '#ff7a5c'); st.topSongs.slice(0, 5).forEach((s, i) => { const y = 1326 + i * 62; T(String(i + 1), 64, y, 40, '#96928a'); T(s.title, 124, y, 40, '#f3efe6', 760); T(String(s.plays), W - 64, y, 40, '#ff7a5c', 0, true); }); T('Top artists', 64, 1690, 32, '#ff7a5c'); T(st.topArtists.slice(0, 3).map(a => a.name).join(', '), 64, 1748, 40, '#f3efe6', W - 128);
    const m = Math.max(1, ...st.byHour), u = (W - 128) / 24; st.byHour.forEach((n, i) => { for (let k = 0; k < 6; k++) { g.fillStyle = n / m * 6 > k ? '#ff6240' : '#22211e'; g.fillRect(64 + i * u, 1866 - k * 12, u - 6, 9); } });
    const url = c.toDataURL('image/png'); sheet(`<div class="sheet-title">Your poster<small>Sized for a story or a Lock Screen</small></div><img class="rt-poster" src="${url}" alt="Your stats poster">`, [mi('Save or share', 'save', 'download')], k => { if (k !== 'save') return; if (NATIVE) send('sharePoster', { png: url }); else { const a = document.createElement('a'); a.href = url; a.download = 'orbit-poster.png'; a.click(); } }, 'float tall');
  }

  // ======== Settings: the laptop and the phone, with your songs crossing between them. st.linked, and box.sync() while a sync runs
  function link(box, st) {
    const cv = document.createElement('canvas'); box.append(cv); let t = 0, rush = 0; const n = st.linked ? 9 : 0;
    const job = add(box, dt => {
      rush = Math.max(0, rush - dt); job && (job.busy = rush > 0); t += dt * (rush ? 3.2 : .7); const [w, h] = size(cv, 4); if (!w || !h) return; const ph = Math.round(h * .74), pw = Math.round(ph * .52), px0 = w - pw - 5, y0 = Math.round((h - ph) / 2), lw = Math.round(h * 1.02), lh = Math.round(h * .56), ly = y0 + ph - lh - 4, a = 5 + lw + 3, b = px0 - 3, bits = [];
      for (let i = 0; i < n; i++) { const back1 = i % 3 === 2, p = (t * (.16 + .05 * (i % 4)) + i / n) % 1, x = Math.round(a + (b - a) * (back1 ? 1 - p : p)), y = Math.round(h * .5 + Math.sin(p * Math.PI) * -h * (.1 + .2 * hash(i + 3)) + (i % 3 - 1) * h * .12); bits.push([x, y, back1 ? BONE : RED]); }
      paint(cv, w, h, (x, y, th) => {
        for (const q of bits) if (x >= q[0] && x < q[0] + 2 && y >= q[1] && y < q[1] + 2) return q[2];
        const L = x - 5, Y = y - ly; if (L >= 0 && L < lw && Y >= 0 && Y < lh) return L < 1 || Y < 1 || L >= lw - 1 || Y >= lh - 1 ? BONE : st.linked && (.2 + .5 * (1 - Y / lh) + .15 * Math.sin(L * .4 + t * 2)) > th ? RED : INK; if (Y >= lh + 1 && Y < lh + 4 && L >= -4 && L < lw + 4) return BONE;
        const X = x - px0, Z = y - y0; if (X >= 0 && X < pw && Z >= 0 && Z < ph) return X < 1 || Z < 1 || X >= pw - 1 || Z >= ph - 1 ? BONE : Z === 2 && Math.abs(X - pw / 2) < 2 ? BONE : st.linked && (.2 + .5 * (Z / ph) + .15 * Math.sin(Z * .4 - t * 2)) > th ? RED : INK;
        return !st.linked && y === Math.round(h * .5) && x > a && x < b && x % 4 < 2 ? DIM : null;
      });
    }); box.sync = () => { rush = 2.4; job.busy = true; };
  }
  // the tabs under the Settings title: jump to a part, and light the one you are in
  function jump(body, nav) {
    const sc = body.closest('.screen'), secs = $$('.st-sec', body), light = k => $$('button', nav).forEach(b => { const on = b.dataset.to === k; if (on !== b.classList.contains('on')) { b.classList.toggle('on', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }); let lock = 0;
    nav.onclick = e => { const b = e.target.closest('[data-to]'); if (!b) return; buzz('selection'); light(b.dataset.to); lock = Date.now() + 700; $(`[data-sec="${b.dataset.to}"]`, body).scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth', block: 'start' }); };
    const spy = () => { if (Date.now() < lock) return; const y = nav.getBoundingClientRect().bottom + 30; let k = secs[0].dataset.sec; secs.forEach(s => { if (s.getBoundingClientRect().top <= y) k = s.dataset.sec; }); if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 8) k = secs[secs.length - 1].dataset.sec; light(k); };
    if (sc._spy) sc.removeEventListener('scroll', sc._spy); sc._spy = spy; sc.addEventListener('scroll', spy, { passive: true }); spy();
  }

  // ======== a new playlist: its picture grows from the letters of its name, one ridge a letter
  function naming(input, cv, out) {
    let grown = 1, word = ''; const fit = () => OrbitTerm.fit(out.closest('.nm-panel'));
    const draw = () => { const [w, h] = size(cv, 4), cs = [...word].slice(-26); if (!w || !h) return; const line = i => { const c = cs[i].codePointAt(0); return x => { const m = .2 + .6 * hash(c), u = x / w - m, v = x / w - (.2 + .6 * hash(c * 3.7)); return (Math.exp(-u * u * 60) + .6 * Math.exp(-v * v * 130)) * (cs[i] === ' ' ? 0 : .5 + .5 * hash(c * 1.9)); }; }, n = Math.max(9, cs.length), buf = new Array(w * h);
      for (let i = 0; i < n; i++) { const b = Math.round(h * .34 + h * .62 * (i / (n - 1))), f = i < cs.length ? line(i) : () => 0, k = i === cs.length - 1 ? grown : 1, on = i < cs.length; let p = null; for (let x = 0; x < w; x++) { const y = Math.round(b - f(x) * h * .3 * k); for (let q = y; q <= b + 1 && q < h; q++) if (q >= 0) buf[q * w + x] = q > y ? 'f' : null; for (let q = Math.min(y, p == null ? y : p); q <= Math.max(y, p == null ? y : p); q++) if (q >= 0 && q < h) buf[q * w + x] = !on ? DIM : i === cs.length - 1 ? BONE : RED; p = y; } }
      paint(cv, w, h, (x, y, th) => { const c = buf[y * w + x]; if (c === 'f') return .22 > th ? DEEP : INK; if (c) return c; const r = Math.hypot(x - w * .74, y - h * .17); return y < h * .33 ? (r < h * .1 ? (1 - r / (h * .16) > th ? BONE : RED) : hash(x * 1.7 + y * 91) > .985 ? DIM : null) : null; }); };
    const set = () => { const v = input.value.trim(), grew = v.length > word.length; word = v; out.textContent = v || 'Your playlist'; fit(); if (grew && !still.matches) { grown = 0; const T = performance.now(), go = ms => { grown = clamp((ms - T) / 260); draw(); if (grown < 1 && cv.isConnected) requestAnimationFrame(go); }; requestAnimationFrame(go); } else { grown = 1; draw(); } };
    input.addEventListener('input', set); set(); if (document.fonts) document.fonts.ready.then(set);
  }

  window.OrbitRest = { blank, error, pop, week, year, race, bars, count, poster, link, jump, naming, hour, date, long };
})();
