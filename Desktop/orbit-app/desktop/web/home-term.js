'use strict';
// Orbit desktop 5.0: Home in terminal type, and both side panels (the library with its Saturn, and Now playing) in the same look.
// Every number shown is real: song position, counts, and the plays Orbit has logged.
(() => {
  const N = window.OrbitHomeNext, K = N.kit, L = N.looks, { at, more, still } = K, B8 = L.B8, root = document.documentElement;
  const $ = (s, e = document) => e.querySelector(s), INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [122, 47, 31], BONE = [243, 239, 230];
  const mmss = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  // a field of dots that thickens towards the bottom
  function rise(cv, rgb, cell = 4, top = .15) {
    const w = Math.ceil(cv.clientWidth / cell), h = Math.ceil(cv.clientHeight / cell); if (!w || !h) return; cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.pow(Math.max(0, (y / h - top) / (1 - top)), 1.5) > B8[y & 7][x & 7]) { const i = (y * w + x) * 4; im.data[i] = rgb[0]; im.data[i + 1] = rgb[1]; im.data[i + 2] = rgb[2]; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  }
  // Saturn wears the cover of the song that is playing. It turns while music plays and coasts to a stop on pause; the moon
  // shows where the song is (drag it to move through the song); a click spins it, and where it stops picks a random song
  // from your library and plays it, with the queue kept. Liking a song sends up hearts. It only draws while something moves.
  const sat = { rot: 0, w: 0, tex: null, url: '', id: '', liked: null, drag: null, pick: null, hearts: [], at: 0, raf: 0, note: 0 };
  const HINT = 'A random song from your library', HOW = 'Click to spin, drag the moon to skip', GEO = (w, h) => ({ A: -.34, cx: w / 2, cy: h * .5, R: Math.min(h * .37, w * .255) });
  const say = (text, ms) => { const e = $('.tt-say'); if (!e) return; clearTimeout(sat.note); e.textContent = text; if (ms) sat.note = setTimeout(() => { e.textContent = HINT; }, ms); };
  const part = () => (sat.drag != null ? sat.drag : current() && P.duration ? Math.min(1, songClock() / P.duration) : 0);
  function moonAt(w, h, k) { const { A, cx, cy, R } = GEO(w, h), a = k * Math.PI * 2, u = Math.cos(a) * R * 1.68, v = Math.sin(a) * R * .47; return { x: cx + u * Math.cos(A) - v * Math.sin(A), y: cy + u * Math.sin(A) + v * Math.cos(A), front: v > 0 }; }
  function saturn(cv) {
    const cell = 2, w = Math.ceil(cv.clientWidth / cell), h = Math.ceil(cv.clientHeight / cell); if (!w || !h) return; if (cv.width !== w) cv.width = w; if (cv.height !== h) cv.height = h;
    const g = cv.getContext('2d'), im = g.createImageData(w, h), { A, cx, cy, R } = GEO(w, h), ca = Math.cos(A), sa = Math.sin(A), m = moonAt(w, h, part()), T = sat.tex, asleep = !P.playing && !sat.w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x + .5 - cx, Y = y + .5 - cy, u = X * ca + Y * sa, v = -X * sa + Y * ca, D = Math.hypot(X, Y), q = Math.hypot(u / (R * 1.85), v / (R * .58)), q2 = Math.hypot(u / (R * 1.54), v / (R * .37)), th = B8[y & 7][x & 7]; let c = null;
      if (D < R) {
        const ny = v / R, nx = u / R, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), light = 1.12 - Math.hypot(X + R * .4, Y + R * .45) / (R * 1.7);
        if (T) { let s = ((Math.atan2(nx, nz) + sat.rot) / Math.PI + .5) % 2; if (s < 0) s += 2; if (s > 1) s = 2 - s;   // the cover, then its mirror, so there is no seam
          const l = T[Math.min(95, (Math.asin(Math.max(-1, Math.min(1, ny))) / Math.PI + .5) * 96 | 0) * 96 + Math.min(95, s * 96 | 0)] * .82 + (light - .5) * .62 + .06; c = l > .62 + th * .34 ? BONE : l > th * .5 ? RED : l > -.12 + th * .2 ? DEEP : INK; }
        else c = light > .62 + th * .3 ? BONE : light > th * .62 ? RED : INK;
      }
      if (q <= 1 && q2 >= 1 && (v > 0 || D > R)) { let a = Math.atan2(v / .47, u / 1.68) / (Math.PI * 2); if (a < 0) a += 1; c = a <= part() && part() > 0 ? RED : asleep ? [161, 157, 147] : BONE; }   // the ring fills behind the moon
      if (m.front || Math.hypot(m.x - cx, m.y - cy) > R) { const d = Math.hypot(x + .5 - m.x, y + .5 - m.y); if (d < 5) c = d < 3.6 ? BONE : INK; }
      if (c) im.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
    }
    g.putImageData(im, 0, 0);
    const heart = (b, dx, dy) => ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'].forEach((r, y) => [...r].forEach((c, x) => c === '#' && g.fillRect(Math.round(b.x) + x + dx, Math.round(b.y) + y + dy, 1, 1)));
    for (const b of sat.hearts) { g.fillStyle = '#0d0d0c'; for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) heart(b, x, y); g.fillStyle = b.c; heart(b, 0, 0); }
  }
  const wake = () => { if (!sat.raf) { sat.at = performance.now(); sat.raf = requestAnimationFrame(turn); } };
  function turn(t) {
    sat.raf = 0; const cv = $('.tt-sat'); if (!cv || !cv.clientHeight || window.orbitAsleep) return; const dt = Math.min(.12, (t - sat.at) / 1000); if (dt < .045) { sat.raf = window.OrbitBeat(turn, 30); return; } sat.at = t;
    const goal = P.playing && !still.matches ? .55 : 0; sat.w += (goal - sat.w) * Math.min(1, dt * 1.5); if (Math.abs(sat.w - goal) < .02) sat.w = goal; if (!still.matches) sat.rot = (sat.rot + sat.w * dt) % (Math.PI * 2);
    sat.hearts = sat.hearts.filter(b => (b.y -= b.s * dt) > -7); if (sat.pick && sat.w < 2.2) land(); saturn(cv); if (sat.w || sat.hearts.length || sat.drag != null || sat.pick) sat.raf = window.OrbitBeat(turn, 48);
  }
  let pool = null, poolAt = 0;
  async function library() {
    if (pool && Date.now() - poolAt < 3e5) return pool; const [likes, recent, ...lists] = await Promise.all([call('likes').catch(() => []), call('recent', 300).catch(() => []), ...playlists.slice(0, 60).map(p => call('playlist', p.id).then(x => x?.tracks || []).catch(() => []))]);
    const by = new Map(); for (const x of [likes, recent, ...lists].flat()) if (x?.id && !by.has(x.id)) by.set(x.id, x); poolAt = Date.now(); return pool = [...by.values()];
  }
  async function spin() {
    if (sat.pick) return; sat.pick = 'wait'; sat.w = still.matches ? 0 : 15; say('Spinning'); wake();
    const [all, last] = await Promise.all([library(), call('recent', 8).catch(() => [])]), skip = new Set([current()?.id, ...last.map(x => x.id)]), fresh = all.filter(x => !skip.has(x.id)), from = fresh.length ? fresh : all.filter(x => x.id !== current()?.id);
    if (!from.length) { sat.pick = null; say('Like or play some songs first', 6000); return; } sat.pick = from[Math.random() * from.length | 0]; if (still.matches) land();
  }
  function land() { const t = sat.pick; if (!t || t === 'wait') return; sat.pick = null; say(`Landed on ${t.title}`, 9000); if (current()) { send('playNext', { track: t }); setTimeout(() => send('next'), 60); } else send('play', { tracks: [t], index: 0 }); }
  function hands(cv) {
    const spot = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; }, near = e => { if (!current() || !P.duration) return false; const [x, y] = spot(e), m = moonAt(cv.width, cv.height, part()); return Math.hypot(x - m.x, y - m.y) < 8; };
    const along = e => { const [x, y] = spot(e), { A, cx, cy } = GEO(cv.width, cv.height), X = x - cx, Y = y - cy, u = X * Math.cos(A) + Y * Math.sin(A), v = -X * Math.sin(A) + Y * Math.cos(A); let k = Math.atan2(v / .47, u / 1.68) / (Math.PI * 2); if (k < 0) k += 1; const was = sat.drag; if (was > .8 && k < .3) k = .995; if (was < .2 && k > .7) k = 0; return k; };   // the start and the end do not run into each other
    let moved = false;
    cv.onpointerdown = e => { if (e.button) return; moved = near(e); if (moved) { sat.drag = part(); cv.setPointerCapture(e.pointerId); wake(); } };
    cv.onpointermove = e => { if (sat.drag == null) { cv.style.cursor = near(e) ? 'grab' : 'pointer'; return; } cv.style.cursor = 'grabbing'; sat.drag = along(e); say(`Jump to ${mmss(sat.drag * P.duration)}`); };
    cv.onpointerup = () => { if (sat.drag == null) return; const s = sat.drag * P.duration; send('seek', { seconds: s }); say(HINT); setTimeout(() => { sat.drag = null; wake(); }, 250); };
    cv.onpointercancel = () => { sat.drag = null; say(HINT); wake(); };
    cv.onclick = () => { if (!moved) spin(); moved = false; }; cv.onpointerenter = () => { if (!sat.pick && sat.drag == null) say(HOW); }; cv.onpointerleave = () => { if (!sat.pick && sat.drag == null && $('.tt-say')?.textContent === HOW) say(HINT); };
  }
  const spark = (list, label) => { const top = Math.max(1, ...list); return `<span class="tt-spark" role="img" aria-label="${esc(label)}">${list.map(n => `<i style="--h:${n ? Math.max(1, Math.round(n / top * 8)) : 0}"></i>`).join('')}</span>`; };

  // The row under the song. Song time, likes and playlists already show elsewhere, so three boxes say something new.
  const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'], CLOCK = ['..#####..', '.#.....#.', '#...#...#', '#...#...#', '#...###.#', '#.......#', '.#.....#.', '..#####..'];
  const glyph = g => `<svg class="tt-px" viewBox="0 0 ${g[0].length} ${g.length}" style="--w:${g[0].length};--h:${g.length}" shape-rendering="crispEdges" aria-hidden="true">${g.map((r, y) => [...r].map((c, x) => (c === '#' ? `<path d="M${x} ${y}h1v1h-1z"/>` : '')).join('')).join('')}</svg>`;
  function boxes(el) {
    const row = $('.dz-stats', el), plays = row && $('#dz-plays', row)?.closest('button'); if (!plays) return;
    $('small', plays).textContent = 'Plays so far'; row.querySelectorAll(':scope > :not(#x)').forEach(b => b !== plays && b.remove());
    plays.insertAdjacentHTML('beforebegin', `<button type="button" class="dz-n tt-box" data-go="stats" data-box="week"><b>0</b><span class="tt-week" aria-hidden="true"></span><small>This week</small></button>
      <button type="button" class="dz-n tt-box" data-go="stats" data-box="streak"><b>0</b><span class="tt-days7" aria-hidden="true"></span><small>Day streak</small></button>
      <button type="button" class="dz-n tt-box tt-top1" data-go="stats" data-box="artist"><span class="tt-face"></span><b data-whole>No plays yet</b><small>Top artist</small></button>`);
    call('stats', null).then(s => {
      if (!s || !row.isConnected) return; const d = (s.daily || []).slice(-7).map(x => x.plays), top = Math.max(1, ...d), a = (s.topArtists || [])[0], box = k => $(`[data-box=${k}]`, row);
      $('b', box('week')).textContent = d.reduce((x, y) => x + y, 0).toLocaleString(); $('.tt-week', row).innerHTML = d.map(n => `<i style="--h:${n ? Math.max(1, Math.round(n / top * 7)) : 0}"></i>`).join('');
      $('b', box('streak')).textContent = s.streak; $('.tt-days7', row).innerHTML = d.map(n => `<i class="${n ? 'on' : ''}"></i>`).join('');
      if (a) { const b = box('artist'); b.dataset.go = 'artist'; b.dataset.arg = a.id; b.dataset.pic = a.name; $('b', b).textContent = a.name; b.title = `${a.name}, ${a.plays} plays`; $('.tt-face', b).innerHTML = img(a.art); L.fit(b); }
    }).catch(() => {});
  }

  // ---- Home: E as it was, with its lists set as tables and its headings as a tree
  function draw(el, m) {
    L.page(el, m); boxes(el);
    // tables: the length of each song, and column names
    const len = new Map([...(m.discover?.items || []), ...(m.trending?.items || [])].map(x => [x.t.id, x.t.duration]));
    el.querySelectorAll('.hn-rows').forEach(t => { t.insertAdjacentHTML('beforebegin', '<div class="tt-cols" aria-hidden="true"><span>Song</span><span>Artist</span><span>Length</span></div>'); });
    el.querySelectorAll('.hn-row').forEach(r => { const d = len.get(r.dataset.song); $('.hn-rt', r).insertAdjacentHTML('afterend', `<time>${d ? mmss(d) : ''}</time>`); });
    // headings fold their section, like a tree
    el.querySelectorAll('.hn-head').forEach(h => {
      const h2 = $('h2', h), sec = h.parentElement, n = sec.querySelectorAll('.hn-card,.hn-row,.hn-news').length, t = h2.textContent;
      h2.innerHTML = `<button type="button" class="tt-fold" aria-expanded="true">${esc(t)}</button>`; if (n) h2.insertAdjacentHTML('afterend', `<span class="tt-n">${n}</span>`);
      h2.firstChild.onclick = e => { e.stopPropagation(); const shut = sec.classList.toggle('tt-shut'); h2.firstChild.setAttribute('aria-expanded', !shut); };
    });
    homeEl = el; L.fit(el); tick();
  }

  // ---- both sides. The panels stay Orbit's own; this adds to them after each redraw.
  document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="tt-tone" color-interpolation-filters="sRGB"><feColorMatrix values=".3 .59 .11 0 0 .3 .59 .11 0 0 .3 .59 .11 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="table" tableValues=".05 .5 1 .95"/><feFuncG type="table" tableValues=".05 .19 .42 .94"/><feFuncB type="table" tableValues=".05 .12 .29 .9"/></feComponentTransfer></filter></svg>');
  // a heading that folds the rows under it; what is folded stays folded through redraws
  const shut = new Set(), branch = (name, n) => `<div class="tt-branch${shut.has(name) ? ' tt-off' : ''}"><button type="button" class="tt-fold" data-fold="${name}" aria-expanded="${!shut.has(name)}">${name}</button><span>${n}</span></div>`;
  document.addEventListener('click', e => {
    const f = e.target.closest?.('[data-fold]'); if (!f) return; e.stopPropagation(); const k = f.dataset.fold, off = !shut.has(k); off ? shut.add(k) : shut.delete(k);
    f.setAttribute('aria-expanded', !off); f.parentElement.classList.toggle('tt-off', off); document.querySelectorAll(`[data-in="${k}"]`).forEach(x => x.classList.toggle('tt-hid', off));
  }, true);
  const hid = k => `data-in="${k}" class="${shut.has(k) ? 'tt-hid' : ''}`;
  let homeEl = null, stats = null, statsAt = 0;
  function left() {
    const rail = $('.studio-rail'), box = $('#studio-playlists'); if (!rail || !box) return;
    box.querySelectorAll(':scope > button').forEach(b => { const s = $('small', b), n = s && (s.textContent.match(/\d+/) || [])[0]; b.dataset.n = n || ''; });
    const rows = [...box.querySelectorAll(':scope > button')], own = rows.filter(b => /^(liked|recent)$/.test(b.dataset.go)), rest = rows.filter(b => !own.includes(b)), kind = rest[0]?.dataset.go === 'artist' ? 'Artists' : 'Playlists';
    if (rows.length && !$('.tt-branch', box)) for (const [name, list, n] of [['Your songs', own, ''], [kind, rest, rest.length]]) if (list.length) {
      list[0].insertAdjacentHTML('beforebegin', branch(name, n)); list.forEach(b => { b.dataset.in = name; b.classList.toggle('tt-hid', shut.has(name)); }); list[list.length - 1].classList.add('tt-end');
    }
    for (const [go, g] of [['liked', HEART], ['recent', CLOCK]]) { const a = $(`:scope > [data-go=${go}] .studio-pl-art`, box); if (a && !$('.tt-px', a)) a.innerHTML = glyph(g); }
    if (!$('.tt-orbit', rail)) {
      rail.insertAdjacentHTML('beforeend', `<div class="tt-orbit"><button type="button" class="tt-hours" data-go="stats" title="Open Stats"></button><canvas class="tt-sat" aria-hidden="true"></canvas><div class="tt-ctl"><p class="tt-say" aria-live="polite">${HINT}</p><button type="button" class="tt-spin"><span>Spin</span></button></div></div>`);
      hands($('.tt-sat', rail)); $('.tt-spin', rail).onclick = spin;
      new ResizeObserver(() => moon(true)).observe($('.tt-orbit canvas', rail));
    }
  }
  function right() {
    $('.studio-panel')?.classList.toggle('tt-empty', !!$('.studio-panel .tt-idle'));
    const p = $('.studio-panel'), t = current(), line = p && $('.studio-now-line', p); if (p && $('.studio-empty:not(.compact)', p) && !$('.tt-idle', p) && $('.studio-inspector')?.dataset.kind !== 'connect') {   // nothing playing yet
      p.classList.add('tt-empty'); p.insertAdjacentHTML('beforeend', '<section class="tt-days"></section><canvas class="tt-idle" aria-hidden="true"></canvas>'); rise($('.tt-idle', p), RED, 4, .02); numbers(); return;
    }
    if (!line || !t || $('.tt-now', p)) return;
    const rest = P.queue.slice(P.index + 1), mins = Math.round(rest.reduce((n, q) => n + (+q.duration || 0), 0) / 60), long = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
    line.insertAdjacentHTML('afterend', `<div class="tt-now"><div class="tt-prog"><span class="tt-bar" aria-hidden="true"><i></i></span><b data-tt="pct"></b><span data-tt="time"></span></div>
      <dl>${t.album ? `<dt>Album</dt><dd>${esc(t.album)}</dd>` : ''}<dt>Plays</dt><dd data-tt="plays">0</dd><dt>Queue</dt><dd>${P.index + 1} of ${P.queue.length}${mins ? `<i>${long} left</i>` : ''}</dd></dl></div>`);
    plays();
    const art = $('.studio-visual', p); if (art && !$('.tt-melt', art)) { art.insertAdjacentHTML('beforeend', '<canvas class="tt-melt" aria-hidden="true"></canvas>'); rise($('.tt-melt', art), RED, 4, .1); }
    const next = $('.studio-next', p), card = next && next.closest('.studio-card');
    if (card) {
      card.classList.add('tt-queue'); $('h3', card).outerHTML = branch('Next in queue', rest.length);
      next.insertAdjacentHTML('beforebegin', `<div ${hid('Next in queue')} tt-q">${rest.slice(0, 5).map((q, i) => `<button type="button" data-studio-jump="${P.index + 1 + i}" title="${esc(q.title)}">${img(q.art)}<span><b>${esc(q.title)}</b><small>${esc(artistLine(q))}</small></span><time>${q.duration ? mmss(q.duration) : ''}</time></button>`).join('')}</div>`);
      const open = $('button[data-studio=queue]', card), bar = document.createElement('div'); bar.className = 'tt-btns'; open.replaceWith(bar); bar.append(open); bar.insertAdjacentHTML('beforeend', '<button type="button" data-studio="mic"><span>Lyrics</span></button>');
    }
    p.insertAdjacentHTML('beforeend', '<section class="tt-days"></section>'); numbers(); tick();
  }
  // Orbit logs a play a little after a song starts, so the count is read again every few seconds
  function plays() { const t = current(); if (t && $('.tt-now')) call('playCounts').then(c => { const d = $('.tt-now [data-tt=plays]'); if (d && current()?.id === t.id) d.textContent = (c && c[t.id] || 0).toLocaleString(); }).catch(() => {}); }
  async function numbers() {
    if (!stats || Date.now() - statsAt > 6e4) { statsAt = Date.now(); stats = await call('stats', null).catch(() => null); } if (!stats) return;
    const d = $('.tt-days'), h = $('.tt-hours'), last = (stats.daily || []).slice(-30).map(x => x.plays), sum = last.reduce((a, b) => a + b, 0);
    if (d && !d.firstChild) d.innerHTML = `${branch('Last 30 days', `${sum.toLocaleString()} plays`)}<div ${hid('Last 30 days')}">${spark(last, `${sum} plays in the last 30 days`)}</div>`;
    if (h && !h.firstChild) { const hr = stats.byHour || [], best = hr.indexOf(Math.max(...hr)); h.innerHTML = `<span>Your day</span>${spark(hr, `Plays by hour of the day, most at ${best}:00`)}<b>Peak ${String(best).padStart(2, '0')}:00</b>`; }
  }
  // the player bar's thin icons, redrawn on a 9 by 9 pixel grid. The buttons and their states stay Orbit's own.
  const PX = {
    mic: ['...###...', '...###...', '...###...', '.#.###.#.', '.#.###.#.', '.#.....#.', '..#####..', '....#....', '..#####..'], queue: ['#######..', '.........', '#######..', '.........', '####.#...', '.....##..', '####.###.', '.....##..', '.....#...'],
    connect: ['#######..', '#.....#..', '#....####', '#....#..#', '######..#', '.....#..#', '.###.#..#', '.....#..#', '.....####'], sound: ['...#.....', '..##..#..', '####...#.', '####.#.#.', '####.#.#.', '####.#.#.', '####...#.', '..##..#..', '...#.....'],
    muted: ['...#.....', '..##.....', '####.....', '####.#.#.', '####..#..', '####.#.#.', '####.....', '..##.....', '...#.....'], pip: ['#########', '#.......#', '#.......#', '#.......#', '#...###.#', '#...###.#', '#...###.#', '#.......#', '#########'],
    full: ['###...###', '#.......#', '#.......#', '.........', '.........', '.........', '#.......#', '#.......#', '###...###'], unfull: ['..#...#..', '..#...#..', '###...###', '.........', '.........', '.........', '###...###', '..#...#..', '..#...#..'],
    shuffle: ['......#..', '##...###.', '..#.#.#..', '...#.....', '...#.....', '..#.#.#..', '##...###.', '......#..', '.........'], repeat: ['.....#...', '.#######.', '#....#...', '#........', '........#', '...#....#', '.#######.', '...#.....', '.........'],
    repeat1: ['.....#...', '.#######.', '#....#...', '#...#....', '...##...#', '....#...#', '#...#...#', '.#######.', '.........'],
  };
  const pxUrl = {}; for (const k in PX) pxUrl[k] = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges"><path d="${PX[k].map((l, y) => [...l].map((c, x) => (c === '#' ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('')}"/></svg>`)}")`;
  function icons() {
    const bar = $('.studio-transport'); if (!bar) return; const set = (sel, k) => { const b = $(sel, bar); if (b && b.dataset.px !== k) { b.dataset.px = k; b.style.setProperty('--px', pxUrl[k]); } };
    for (const k of ['mic', 'queue', 'connect', 'pip']) set(`[data-studio=${k}]`, k); const m = $('[data-studio=mute]', bar), f = $('[data-studio=full]', bar), rp = $('[data-cmd=repeat]', bar);
    set('[data-studio=mute]', m?.dataset.glyph === 'muted' ? 'muted' : 'sound'); set('[data-studio=full]', !f?.dataset.glyph || f.dataset.glyph === 'full' ? 'full' : 'unfull'); set('[data-cmd=shuffle]', 'shuffle'); set('[data-cmd=repeat]', rp?.dataset.mode === 'one' ? 'repeat1' : 'repeat');
    const v = $('.studio-volume input', bar); if (v) v.style.setProperty('--vol', v.value + '%');
  }
  document.addEventListener('input', e => { if (e.target.matches?.('.studio-volume input')) e.target.style.setProperty('--vol', e.target.value + '%'); });
  let beat = 0;
  function moon(force) {
    const cv = $('.tt-sat'); if (!cv || !cv.clientHeight) return; const t = current(), url = t ? safeImg(t.art) : '';
    if (url !== sat.url) { sat.url = url; sat.tex = null; if (url) L.lumOf(url).then(v => { if (sat.url === url) { sat.tex = v; saturn(cv); } }); }
    if (t && t.id !== sat.id) { if (sat.id && !still.matches) sat.w = Math.max(sat.w, 5); sat.id = t.id; sat.liked = liked.has(t.id); }   // a new song gives it a push
    if (t && liked.has(t.id) !== sat.liked) { sat.liked = liked.has(t.id); if (sat.liked && !still.matches) for (let i = 0; i < 8; i++) sat.hearts.push({ x: 2 + i * (cv.width - 12) / 7, y: cv.height * (.5 + Math.random() * .7), s: 12 + Math.random() * 12, c: i % 2 ? '#ff7a5c' : '#f5efe6' }); }
    if (P.playing || sat.hearts.length) wake(); else if (!sat.raf) { if (sat.w) wake(); else saturn(cv); }
  }
  // the library lights up the playlist, artist or list that is open
  const go0 = window.go, topOf = () => stacks[tab]?.[stacks[tab].length - 1];
  window.go = (kind, arg, ...r) => { const was = topOf(); go0(kind, arg, ...r); const now = topOf(); if (now && now !== was) { now.key = `${kind}:${arg || ''}`; here(); } };
  function here() { const k = topOf()?.key; document.querySelectorAll('#studio-playlists > button').forEach(b => b.classList.toggle('tt-here', !!k && k === `${b.dataset.go}:${b.dataset.arg || ''}`)); }
  const put = (e, v) => { if (e && e.textContent !== v) e.textContent = v; };
  function tick() { { icons(); here(); }
    if (root.dataset.look !== 'g') return;
    const t = current(), id = t && t.id, w = $('.tt-now'); moon();
    if (w && t) { const s = songClock(), d = P.duration || t.duration || 0, k = d ? Math.min(1, s / d) : 0; $('.tt-bar', w).style.setProperty('--k', k); put($('[data-tt=pct]', w), Math.round(k * 100) + '%'); put($('[data-tt=time]', w), `${mmss(s)} / ${mmss(d)}`); }
    root.classList.toggle('tt-rest', !P.playing || !!$('.studio-np:not([hidden])'));   // the side cover's slow drift stops when paused or covered
    homeEl?.querySelectorAll('.hn-row').forEach(r => r.classList.toggle('tt-on', r.dataset.song === id));
  }
  let due = 0; const dress = () => { if (due) return; due = requestAnimationFrame(() => { due = 0; { left(); right(); numbers(); } }); };
  // Orbit builds its frame after this file loads, so the panels are picked up as soon as they exist
  const watched = new WeakSet(), watch = () => { for (const s of ['.studio-panel', '#studio-playlists']) { const e = $(s); if (e && !watched.has(e)) { watched.add(e); new MutationObserver(dress).observe(e, { childList: true }); dress(); } } };
  new MutationObserver(watch).observe($('#app') || document.body, { childList: true }); watch();
  setInterval(() => { watch(); tick(); if (!(++beat % 8)) plays(); }, 500);

  N.draw = draw;
})();
