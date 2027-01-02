'use strict';
// Orbit desktop, the old computer in the picture: how the words type themselves out (typist), where they go (zone) and the readouts of
// what Orbit hears and what you do (readouts). The words and the readouts share one set of measures, so they can't meet. Used by player-fx.js, for the
// full player and for the cover in the side panel; the lettering's glow is in vibes-term.css.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), still = matchMedia('(prefers-reduced-motion: reduce)'), INK = '#0d0d0c', BONE = '#f3efe6', RED = '#ff6240', DIM = '#b5b0a5', PLATE = '#0d0d0cf2';

  // ---- the lettering. A syllable types itself out as it is sung, letter by letter behind the cursor, and glows like an old screen: on
  // its first moment it flares, splits into colours and jumps, by how hard it is sung (--m), and the glow fades after it. What is still
  // to come is a row of dashes. The letters keep their places from the start, in every script, so nothing moves while a line is typed.
  // The classes now, was and in are set by player-fx.js, and so is --p, how far a syllable has been sung.
  function typist(pop) {
    const cur = document.createElement('b'); cur.className = 'cur'; let holder = null;
    const letter = (s, st, t) => {
      const L = (s.letters ??= [...s.textContent]), p = +s.style.getPropertyValue('--p') || 0, m = clamp(+s.style.getPropertyValue('--m') || .3, .15), n = st === 0 ? 0 : st === 2 ? L.length : Math.min(L.length, Math.ceil(clamp(p * 2.2) * L.length)), key = st ? n : -1;
      if (s.shown !== key) { s.shown = key; s.innerHTML = `<s>${esc(L.slice(0, n).join(''))}</s><u>${esc(L.slice(n).join(''))}</u>`; }
      if (st !== 1) return; const age = Math.max(0, t - s.began), g = (Math.round((m * Math.exp(-age * 5) + .12) * 10) / 10).toFixed(1), x = age < .16 && m > .5 && !still.matches ? `${((Math.random() - .5) * .16 * m).toFixed(3)}em` : '0em';
      if (s.g !== g) s.style.setProperty('--g', (s.g = g)); if (s.x !== x) s.style.setProperty('--x', (s.x = x)); cur.style.transform = still.matches ? '' : `scale(${(1 + (n === L.length ? p * .45 * m : 0)).toFixed(2)},${(1 + .25 * m * clamp(1 - age * 4)).toFixed(2)})`;
    };
    return t => {
      const I = pop.querySelectorAll('.pw:not(.out) i'); if (!I.length) return; let live = false; holder = I[0];
      for (const s of I) { const now = s.classList.contains('now'), past = s.classList.contains('was'); if (now && s.began == null) s.began = t; letter(s, now ? 1 : past ? 2 : 0, t); if (now || past) { holder = s; live = now; } }
      if (cur.parentNode !== holder.firstChild) holder.firstChild.append(cur); if (!live) cur.style.transform = ''; cur.classList.toggle('idle', !live);
    };
  }

  // ---- how much this computer can take: 0 everything; 1 fewer pictures a second and a simpler glow, also used on battery; 2 the least.
  // It is worked out from how evenly the screen is being drawn while a song plays, and only goes back up after a long smooth stretch.
  const work = { level: 0, floor: 0, late: 0, fine: 0, n: 0, last: 0, gaps: [] }, load = () => Math.max(work.level, work.floor);
  const show = () => { work.level = Math.min(2, work.level); document.documentElement.dataset.load = load(); };
  navigator.getBattery?.().then(b => { const f = () => { work.floor = b.charging ? 0 : 1; show(); }; b.onchargingchange = f; f(); }).catch(() => {});
  function weigh(playing) {
    const now = performance.now(); if (work.busy || !playing || now - work.last < 2500) return; work.busy = true; work.gaps = []; let was = 0;
    const look = t => { if (was) work.gaps.push(t - was); was = t; if (work.gaps.length < 40 && !document.hidden) return requestAnimationFrame(look); work.busy = false; work.last = performance.now(); if (work.gaps.length < 40) return;
      const g = work.gaps.sort((a, b) => a - b), bad = g.filter(x => x > 30).length > 8, good = g[36] < 24; work.late = bad ? work.late + 1 : 0; work.fine = good ? work.fine + 1 : 0;
      if (work.late >= 2 && work.level < 2) { work.level = load() + 1; work.late = work.fine = 0; show(); } else if (work.fine >= 24 && work.level > 0) { work.level--; work.fine = 0; show(); } }; requestAnimationFrame(look);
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

  // ---- the log: four lines of what is going on, newest at the bottom, never empty. What you do (play, pause, skip, back, restart, a jump
  // in the song, the volume) lights it up and stays a while; between those come the song's own moments (how far it is, when the words
  // start or come back, a chorus, the beat) and what is heard. It is kept from song to song, so a skip can be told from a song that ended.
  // YOU: something the person did, MARK: a moment of the song, HEARD: a drum, a note or a word
  const YOU = 2, MARK = 1, HEARD = 0, ROOM = 19, book = { rows: [], id: null, t: 0, ms: 0, index: 0, left: 99, playing: null, vol: null, lit: -1e9 }, clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, cut = v => (v.length > ROOM ? `${v.slice(0, ROOM - 2).trimEnd()}..` : v);
  const wrote = () => book.rows[0]?.ms ?? -1e9;
  // key: a line that keeps itself up to date while it is the newest, such as a countdown
  function write(text, kind, key) {
    const now = performance.now(), R = book.rows; text = cut(text); if (key && R[0]?.key === key) { R[0].text = text; return; }
    R.unshift({ text, kind, key, ms: now }); if (kind === YOU) book.lit = now;
    while (R.length > 4) { let i = R.length - 1; if (R[i].kind === YOU && now - R[i].ms < 5000) for (let j = i; j > 0; j--) if (R[j].kind === HEARD) { i = j; break; } R.splice(i, 1); }
  }
  // looks at the player and the song, and writes down what changed since the last look
  function watch(M) {
    const now = performance.now(), c = current(), t = songClock(), len = P.duration || c?.duration || 0, gone = (now - book.ms) / 1000, B = book; if (!c) return;
    if (B.id !== c.id || gone > 5) {
      const fresh = !B.id || B.id === c.id || gone > 20; if (gone > 5) B.rows.length = 0; if (!fresh) write(B.left < 4 ? '> next song' : P.index < B.index ? '<< back' : '>> skipped', B.left < 4 ? MARK : YOU);
      write(c.title.toLowerCase(), MARK); write(`${String(c.artist || '').toLowerCase().slice(0, 12)}${len ? ` ${clock(len)}` : ''}`.trim(), MARK); Object.assign(B, { id: c.id, t, moved: now, far: Math.floor(t / 30), half: t > len / 2, end: false, bpm: false, M: null, playing: P.playing, stuck: false, word: -1 });
    } else {
      const step = t - B.t;
      if (P.playing !== B.playing) { if (P.playing) write(`${clock(t)} > playing`, YOU); else B.stopped = now; B.playing = P.playing; }
      if (Math.abs(step - (P.playing ? gone : 0)) > 2.5 && Math.abs(step) > 2) { const k = Math.round(Math.abs(step)); write(t < 2 && step < 0 ? '0:00 << restart' : step > 0 ? `${clock(B.t)} >> ${clock(t)} +${k}s` : `${clock(t)} << ${clock(B.t)} -${k}s`, YOU); B.far = Math.floor(t / 30); B.half = t > len / 2; B.end = len - t < 12; }
      if (Math.abs(step) > .001) { B.moved = now; if (B.stuck) { B.stuck = false; write(`${clock(t)} > playing`, MARK); } }
    }
    if (!P.playing) write(`${clock(t)} || paused ${Math.min(999, Math.floor((now - (B.stopped ??= now)) / 1000))}s`, YOU, 'paused'); else if (P.loading || now - B.moved > 700) { B.stuck = true; write(`loading${'.'.repeat(1 + Math.floor(now / 300) % 3)}`, MARK, 'loading'); }
    const v = Math.round((window.orbitDesktopPlayer?.volume ?? -.01) * 100); if (v >= 0) { if (B.vol != null && v !== B.vol) write(v ? `volume ${v}%` : 'muted', YOU, 'volume'); B.vol = v; }
    const live = P.playing && !B.stuck, from = B.t; Object.assign(B, { t, ms: now, index: P.index, left: len ? len - t : 99 }); if (!live) return;
    if (len) {
      const far = Math.floor(t / 30), half = t > len / 2, end = len - t < 12; if (half && !B.half) write(`halfway, ${clock(len - t)} left`, MARK); else if (end && !B.end) { const q = P.queue[P.index + 1]; write(q ? `next: ${q.title.toLowerCase()}` : `${clock(len - t)} left`, MARK); } else if (far > B.far) write(`${clock(far * 30)} in, ${clock(len - t)} left`, MARK); B.far = far; B.half = half; B.end = end;
    }
    if (M && B.M !== M) { B.M = M; write(`${M.lines.length} lines of lyrics`, MARK); }
    const s = window.OrbitEar?.now(); if (s && !B.bpm && t > 4) { const g = s.beats(); if (g?.length > 16) { B.bpm = true; const iv = g.slice(1).map((b, i) => b[0] - g[i][0]).sort((a, b) => a - b); write(`beat found, ${Math.round(60 / iv[iv.length >> 1])} bpm`, MARK); } }
    // before the words start, and in a long break between them
    const L = M?.lines || [], i = L.findIndex(l => l.t > t), next = L[i], prev = i < 0 ? L[L.length - 1] : L[i - 1]; const gap = next && t > (prev ? prev.sungEnd ?? prev.end ?? prev.t : -1) + .5 ? next.t - t : 0; if (gap > 1 && (gap > 4 || book.rows[0]?.key === 'words')) { if (book.rows[0]?.key === 'words' || now - wrote() > 1600) write(prev ? `words back in ${Math.ceil(gap)}s` : `first words in ${Math.ceil(gap)}s`, MARK, 'words'); }
    if (t <= from || t - from > 1) return;
    for (const o of s?.openings(from, t) || []) write(`${clock(t)} ${(s.choruses || []).some(c => Math.abs(c - o.t) < 1.6) ? 'chorus' : 'it opens up'}`, MARK);
    const rest = now - wrote(); if (rest < 380) return; const at = v => v.toFixed(2), w = prev?.words.find(w => w.t > from && w.t <= t);
    if (w && rest > 480) { const m = Math.max(...window.OrbitVibe.syl(w).map(q => q.m)); if (m > .45 || w.d > .4 || rest > 1200) return write(`${clock(t)} "${w.w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '').slice(0, 7)}" ${at(m)}`, HEARD); }
    for (const [n, k] of [['kick', 'kicks'], ['snare', 'snares'], ['note', 'notes']]) { const e = s?.between(k, from, t).find(e => e.v > (rest > 1500 ? .1 : .45)); if (e && (n !== 'note' || rest > 900)) return write(`${clock(t)} ${n.padEnd(5)} ${at(e.v)}`, HEARD); }
    if (rest > 4000) write(`${clock(t)} level ${Math.round(100 * (window.OrbitEar?.force() ?? 0))}%`, HEARD);
  }
  // the meters show what is there to be heard, however soft the song. (drive() leaves out what shouldn't move the picture.)
  function levels(s, t, M) {
    if (!s) return {}; let voice = s.singer(t).loud; if (!s.sung) { const l = M?.lines.findLast(l => l.t <= t), w = l?.words.findLast(w => w.t <= t); voice = w && t < w.t + Math.max(.15, w.d) ? .25 + .75 * (s.band(t, .4) + s.band(t, .55)) / 2 : 0; } return { bass: s.bass(t), kick: s.peak('kicks', t, .04, .14), snare: s.peak('snares', t, .04, .14), voice };
  }

  // ---- the readouts, over everything else in the picture: a crosshair on the planet, meters, the log and the sound of the last
  // seconds. The lines of the crosshair stop at the words. lv: how loud each part is, s: the song, if it is heard, kick: how
  // far the crosshair opens, for a drum or for something you did
  function draw(g, W, H, e, lv, s, t, kick, hole) {
    const { u, strip, bars, log: box, reach } = measures(W, H), x = e.sun.x * e.c, y = e.sun.y * e.c, r = reach(kick), put = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, say = (c, v, x, y) => { g.fillStyle = c; g.fillText(v, x, y); };
    g.clearRect(0, 0, W, H); g.lineWidth = Math.max(1.5, 2 * u); g.strokeStyle = RED; g.font = `600 ${Math.max(11, Math.round(16.5 * u))}px Term, monospace`; g.textBaseline = 'middle';
    const line = (...p) => { g.beginPath(); p.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke(); }, parts = (a, b, on, c, d) => (on && c < b && d > a ? [[a, c], [d, b]] : [[a, b]]).filter(q => q[1] - q[0] > 2);
    const [hx0, hy0, hx1, hy1] = hole || [0, 0, 0, 0], inX = x > hx0 && x < hx1, inY = y > hy0 && y < hy1; g.globalAlpha = .55; g.setLineDash([4 * u, 8 * u]);
    for (const [a, b] of [[0, x - r], [x + r, W]]) for (const [p, q] of parts(a, b, inY, hx0, hx1)) line([p, y], [q, y]); for (const [a, b] of [[0, y - r], [y + r, H - strip]]) for (const [p, q] of parts(a, b, inX, hy0, hy1)) line([x, p], [x, q]);
    g.setLineDash([]); g.globalAlpha = 1; const k = 16 * u; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) line([x + a * r, y + b * (r - k)], [x + a * r, y + b * r], [x + a * (r - k), y + b * r]);
    const w = 150 * u, over = y - r - 34 * u > 4, tx = over ? clamp(x - r, 8, W - w - 8) : x > W * .78 ? x - r - w - 10 * u : x + r + 10 * u, ty = over ? y - r - 34 * u : 12 * u; put(PLATE, tx, ty, w, 26 * u); say(BONE, `x ${x.toFixed(0).padStart(3, '0')} y ${y.toFixed(0).padStart(3, '0')}`, tx + 6 * u, ty + 13 * u); if (t % 1 < .5) put(RED, tx + w - 13 * u, ty + 5 * u, 8 * u, 16 * u);
    if (!window.OrbitDJ?.on) put(PLATE, ...bars), ['bass', 'kick', 'snare', 'voice'].forEach((n, i) => { const v = lv[n] || 0; const yy = bars[1] + (16 + i * 20) * u; say(DIM, n, bars[0] + 10 * u, yy); for (let k = 0; k < 16; k++) put(k < v * 16 ? (k > 12 ? BONE : RED) : '#3a332e', bars[0] + (70 + k * 11) * u, yy - 6 * u, 8 * u, 12 * u); });
    // something you did turns the log over for a moment, and its line stays bright; the newest line is typed out
    const now = performance.now(), lit = now - book.lit < 260 && !still.matches; put(lit ? RED : PLATE, ...box); book.rows.forEach((l, i) => { const n = i || still.matches ? 99 : Math.ceil((now - l.ms) / 18), yy = box[1] + (76 - i * 20) * u; say(lit ? INK : l.kind === YOU ? '#ff8c6e' : i ? DIM : BONE, l.text.slice(0, n), box[0] + 10 * u, yy); if (!i && (now % 1000 < 500 || n < l.text.length)) put(lit ? INK : RED, box[0] + 10 * u + Math.min(box[2] - 26 * u, g.measureText(l.text.slice(0, n)).width + 3 * u), yy - 7 * u, 7 * u, 14 * u); });
    put(INK, 0, H - strip, W, strip); const st = 8 * u, n = Math.ceil(W / st); for (let i = 0; i < n; i++) { const v = s ? s.band(t - (n - 1 - i) * .02, .5 + .4 * Math.sin(i)) : 0, h = Math.max(2, Math.round(v * 6) * 4 * u); put(i > n - 6 ? BONE : RED, i * st + 1, H - 2 - h, 6 * u, h); }
  }
  // where the words on screen are, with room for their glow
  function around(stage, box) {
    const r0 = stage.getBoundingClientRect(), R = [...box.querySelectorAll('em > span,small > b,.fp-wait > *')].map(n => n.getBoundingClientRect()); if (box.matches('.fp-wait')) R.push(...[...box.children].map(n => n.getBoundingClientRect())); if (!R.length) return null; const em = box.querySelector('em'), tail = em ? parseFloat(getComputedStyle(em).fontSize) * .45 : 0;
    return [Math.min(...R.map(r => r.left)) - r0.left - 14, Math.min(...R.map(r => r.top)) - r0.top - 2, Math.max(...R.map(r => r.right)) - r0.left + tail + 14, Math.max(...R.map(r => r.bottom)) - r0.top + 2];
  }
  function readouts(fp) {
    const stage = fp.querySelector('.fp-stage'), cv = document.createElement('canvas'), g = cv.getContext('2d'), np = fp.closest('.studio-np'); cv.className = 'fp-hud'; cv.setAttribute('aria-hidden', 'true'); stage.append(cv);
    let W = 0, H = 0, held = null, hole = null; new ResizeObserver(() => { W = stage.clientWidth; H = stage.clientHeight; const k = Math.min(1.5, devicePixelRatio || 1); cv.width = W * k; cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px'; g.setTransform(k, 0, 0, k, 0, 0); held = null; }).observe(stage);
    const loop = () => {
      if (!fp.isConnected) return; const e = sun(stage), seen = W && !np?.hidden && !window.orbitAsleep && !fp.classList.contains('with-words'), M = fp.lyr?.[0], live = seen && !still.matches && (P.playing || performance.now() - book.lit < 1000); cv.hidden = !e;
      if (seen && e) {
        const t = songClock() + .02, s = window.OrbitEar?.now(), d = still.matches ? null : s?.drive(t, window.OrbitEar.force()), box = stage.querySelector('.fp-pop > :not(.out)'); if (box !== held) { held = box; hole = box && around(stage, box); }
        weigh(P.playing); watch(M); draw(g, W, H, e, P.playing ? levels(s, t, M) : {}, s, t, still.matches ? 0 : Math.max(d?.kick || 0, 1.4 * clamp(1 - (performance.now() - book.lit) / 400)), hole);
      }
      window.OrbitBeat(loop, live ? [28, 45, 60][load()] : 200);
    }; loop();
  }
  window.OrbitRetro = { typist, zone, readouts, measures, load };
})();
