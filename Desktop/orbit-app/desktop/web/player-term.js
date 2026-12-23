'use strict';
// Orbit desktop, the player pages in the terminal look: the full player (Expand), the lyrics page, the 3D cover page and the
// Queue and Connect panels. All of them stay Orbit's own; this adds to them after each redraw, so every action keeps working.
(() => {
  const root = document.documentElement, L = window.OrbitHomeNext.looks, B8 = L.B8, $ = (s, e = document) => e.querySelector(s), on = () => root.dataset.look === 'g' && root.dataset.sides === 'on';
  const INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [122, 47, 31], BONE = [243, 239, 230];
  const len = s => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }, mmss = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
  const paint = (cv, cell, f) => { const w = Math.ceil(cv.clientWidth / cell), h = Math.ceil(cv.clientHeight / cell); if (!w || !h) return; cv.width = w; cv.height = h; const g = cv.getContext('2d'), im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x / w, y / h, B8[y & 7][x & 7]); if (c) im.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4); } g.putImageData(im, 0, 0); };
  const live = (cv, go) => { let k = ''; new ResizeObserver(() => { const n = cv.clientWidth + 'x' + cv.clientHeight; if (n !== k) { k = n; go(); } }).observe(cv); };
  const btn = (attr, text) => `<button type="button" class="pg-b" ${attr}><span>${text}</span></button>`;

  // ---- the full player: the moving picture chosen in Settings, made of the songs in the queue, over the same cover and panel as every page
  let words = null;   // the lyrics shown in place of the picture
  let showWords = false, lastDrawn = '';
  function upcoming() {
    const rest = P.queue.slice(P.index + 1), next = rest.slice(0, 5), secs = rest.reduce((n, q) => n + (+q.duration || 0), 0), none = P.repeat === 'off' ? 'Finding similar songs…' : 'Repeat is on, so nothing else is lined up.';
    return `<h2><span>${rest[0]?.source === 'autoplay' ? 'Similar songs next' : 'Next in queue'}</span><small>${rest.length ? `${rest.length}, ${len(secs)}` : ''}</small></h2>${next.length ? next.map((q, i) => `<button type="button" data-studio-jump="${P.index + 1 + i}"><i>${i + 1}</i>${img(q.art)}<span><b>${esc(q.title)}</b><small>${esc(artistLine(q))}</small></span><time>${q.duration ? mmss(q.duration) : ''}</time></button>`).join('') : `<p>${none}</p>`}`;
  }
  const nextKey = () => `${P.index}|${P.repeat}|${P.queue.length}|${P.queue.slice(P.index + 1, P.index + 6).map(q => q.id).join()}`;
  async function big(box) {
    const t = current(); if (!t || $('.fp', box)) return; const more = $('[data-studio="np-more"]', box), x = $('[data-studio="unbig"]', box), names = $('.studio-np-meta span', box), from = playingFrom && P.queue.some(q => q.id === playingFrom.id) ? playingFrom : null;
    for (const s of ['.studio-np-bg', '.studio-np-art', '.studio-np-meta', '.studio-np-tools']) { const e = $(s, box); if (e) e.hidden = true; }
    box.insertAdjacentHTML('beforeend', `<div class="fp"><div class="fp-stage"><div class="fp-art pg-art" hidden></div><div class="fp-words" hidden></div></div>
      <div class="fp-foot"><div class="fp-cov">${img(t.art, '', true)}<canvas aria-hidden="true"></canvas></div>
      <div class="fp-panel"><small>${from ? `Playing from ${esc(from.name || from.kind)}` : 'Now playing'}</small><span class="sg-b" data-fit="84"><h1>${esc(t.title)}</h1></span><p class="fp-by"></p>
        <dl class="pg-facts">${t.album ? `<div><dt>Album</dt><dd>${t.albumId ? `<button type="button" data-go="album" data-arg="${esc(t.albumId)}">${esc(t.album)}</button>` : esc(t.album)}</dd></div>` : ''}<div><dt>Your plays</dt><dd data-fp="plays">0</dd></div></dl>
        <div class="pg-btns">${btn('data-fp="words" hidden aria-pressed="false"', 'Lyrics')}${btn('data-fp="like" aria-pressed="false"', 'Like')}</div></div>
      <div class="fp-next">${upcoming()}</div></div></div>`);
    const fp = $('.fp', box); $('.fp-by', fp).append(...names.childNodes); if (more) { more.classList.add('pg-dots'); $('.pg-btns', fp).append(more); } fp.append(x);
    const mc = $('.fp-cov canvas', fp); live(mc, () => paint(mc, 5, (u, v, th) => (Math.pow(v, 1.5) > th ? RED : null))); L.refit(fp); paintLike(fp);
    const ts = P.queue.slice(P.index, P.index + 18), i0 = P.index; fp.ts = ts; fp.nextKey = nextKey(); const fx = window.OrbitPlayerFx(fp, { track: t, fresh: lastDrawn !== t.id }); lastDrawn = t.id; window.OrbitAlbumArt($('.fp-art', fp), ts, safeImg(t.art), '', h => h && send('jump', { index: i0 + h }), scene).then(() => fx.ready()); looks(fp, t);
    call('playCounts').then(c => { const d = $('[data-fp=plays]', fp); if (d) d.textContent = (c?.[t.id] || 0).toLocaleString(); }).catch(() => {});
    let ly = lyricsCache.get(t.id); if (ly === undefined) { ly = await call('lyrics', t).catch(() => null); lyricsCache.set(t.id, ly); } if (!fp.isConnected) return;
    const M = ly && window.OrbitLyrics?.model(ly, t.duration || P.duration, t), b = $('[data-fp=words]', fp); if (M?.lines.length) { b.hidden = false; fp.lyr = [M, t]; follow(fp, fx); if (showWords) sing(fp, true); }
  }
  // the picture follows the song's look (vibes-term.js), unless Settings says to use the one from the album pages. The button in its
  // corner names that look and gives this song another one
  const scene = () => (window.OrbitLab?.raw('playerArt') === 'album' ? null : window.OrbitVibe.of(current()));
  function looks(fp, t) {
    const V = window.OrbitVibe, d = document.createElement('div'); d.className = 'fp-look'; $('.fp-stage', fp).append(d); const open = () => $('.fp-look-all', d);
    const draw = (all = !!open()) => { const mine = V.chosen(t.id); d.innerHTML = `${btn(`data-look="" aria-expanded="${all}" title="Change how this song looks"`, `Look: ${V.NAMES[V.kind]}`)}${all ? `<div class="fp-look-all" role="group" aria-label="Look for this song">${[['', 'Auto'], ...V.KINDS.map(k => [k, V.NAMES[k]])].map(([k, n]) => `<button type="button" class="pg-b" data-look-to="${k}" aria-pressed="${(mine || '') === k}"><span>${n}</span></button>`).join('')}</div>` : ''}`; };
    draw(false); const off = V.on(() => { if (!fp.isConnected) return off(); $('.fp-art', fp).lay?.(); draw(); });
    d.onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('look' in b.dataset) { draw(!open()); $('button', d).focus({ preventScroll: true }); return; } V.choose(t, b.dataset.lookTo || null); draw(); $(`[data-look-to="${b.dataset.lookTo}"]`, d)?.focus({ preventScroll: true }); };
    d.onkeydown = e => { if (e.key === 'Escape' && open()) { e.stopPropagation(); draw(false); $('button', d).focus(); } };
  }
  window.OrbitLab?.on(k => { if (k === 'playerArt' || k === '*') $('.fp-art')?.lay?.(); });
  // the picture answers each word as it is sung, whether or not the words are showing
  function follow(fp, fx) { const [M, t] = fp.lyr, np = fp.closest('.studio-np'), loop = () => { if (!fp.isConnected) return; const live = P.playing && !np?.hidden && !window.orbitAsleep; if (live) { const s = songClock() + window.OrbitLyrics.offOf(t.id), open = words && words.w.isConnected && !words.w.hidden ? words.w : null; let el = open; if (open) fx.unpop(); else el = fx.pop(M, s); fx.words(M, s, el); } window.OrbitBeat(loop, live ? 24 : 200); }; loop(); }
  function sing(fp, yes) {
    const w = $('.fp-words', fp), b = $('[data-fp=words]', fp); b.setAttribute('aria-pressed', yes); w.hidden = !yes; fp.classList.toggle('with-words', yes); if (!yes) { words = null; w.innerHTML = ''; return; }
    const [M, t] = fp.lyr, S = Object.create(window.OrbitTermLyrics), o = { rm: matchMedia('(prefers-reduced-motion: reduce)').matches }; S.mount(w, M); words = { S, M, w, id: t.id }; w.onclick = e => { const at = S.tap(e, M); if (at != null) send('seek', { seconds: Math.max(0, at - window.OrbitLyrics.offOf(t.id)) }); };
    const np = fp.closest('.studio-np'), loop = () => { if (words?.w !== w || !w.isConnected) return; const live = !np?.hidden && !window.orbitAsleep; if (live) S.frame(songClock() + window.OrbitLyrics.offOf(t.id), M, o); live && P.playing ? requestAnimationFrame(loop) : window.OrbitBeat(loop, 100); }; loop();
  }
  const paintLike = (fp, want) => { const t = current(), b = $('[data-fp=like]', fp); if (!t || !b) return; const y = want ?? liked.has(t.id); b.title = window.OrbitStudio.likeTip(y); if (b.getAttribute('aria-pressed') === String(y)) return; b.setAttribute('aria-pressed', y); b.firstChild.textContent = y ? 'Liked' : 'Like'; };
  document.addEventListener('click', e => {
    const away = e.target.closest?.('.fp :is([data-go],[data-artist-id])'); if (away) { const x = $('[data-studio=unbig]', away.closest('.fp')); setTimeout(() => x.click()); }   // a link in the player opens its page, so the player steps aside
    const b = e.target.closest?.('[data-fp]'); if (!b) return; const fp = b.closest('.fp'), k = b.dataset.fp;
    if (k === 'words') { showWords = b.getAttribute('aria-pressed') !== 'true'; sing(fp, showWords); }
    if (k === 'like') window.OrbitStudio.likeTap(current(), y => { if (!fp.isConnected) return; paintLike(fp, y); if (y === true) fp.fx?.like(b); });
  });

  // ---- the lyrics page and the 3D cover page
  const dim = new Map();
  async function shade(url) {   // the cover in two dark tones, behind the words
    if (!dim.has(url)) dim.set(url, window.OrbitPix.load(url).then(i => { if (!i) { dim.delete(url); return null; } const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128; window.OrbitPix.square(g, i, 128); return g.getImageData(0, 0, 128, 128).data; })); return dim.get(url);
  }
  async function backdrop(pl) {
    let cv = $(':scope > .ly-bg', pl); if (!cv) { cv = document.createElement('canvas'); cv.className = 'ly-bg'; cv.setAttribute('aria-hidden', 'true'); pl.prepend(cv); live(cv, () => backdrop(pl)); } const t = current(); if (!t || !cv.clientWidth) return;
    const d = await shade(safeImg(t.art)); if (current()?.id !== t.id) return; const r = cv.clientHeight / cv.clientWidth;
    paint(cv, 5, (u, v, th) => { if (!d) return null; const x = Math.min(127, u * 128 | 0), y = Math.min(127, Math.max(0, (v - .5) * r + .5) * 128 | 0), i = (y * 128 + x) * 4, l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255; return l * .95 > th ? [36, 25, 21] : null; });
  }
  function page() {
    const pl = $('#player'), t = current(); if (!pl || !t || !pl.dataset.built) return; pl.classList.toggle('term', on()); if (!on()) return;
    if (!$('.lp-head', pl)) {
      $('.np-top', pl).insertAdjacentHTML('afterbegin', '<div class="lp-head"><span class="lp-art"></span><span><b></b><small></small></span></div>'); const c = $('.np-top [data-cmd=close]', pl); c.innerHTML = icon('close'); c.title = 'Close (Esc)';
    }
    const h = $('.lp-head', pl); if (h.dataset.id !== t.id) { h.dataset.id = t.id; $('.lp-art', h).innerHTML = img(t.art, '', true); $('b', h).textContent = t.title; $('small', h).innerHTML = artistLinks(t); } if (h.dataset.bg !== t.id + npView) { h.dataset.bg = t.id + npView; if (npView === 'lyrics') backdrop(pl); }
  }

  // ---- the Queue panel: how much is left, each song's length, and where autoplay starts
  function queue(p) {
    const now = $('.studio-queue-now', p); if (!now || $('.qp-sum', p)) return; const rest = P.queue.slice(P.index + 1), secs = rest.reduce((n, q) => n + (+q.duration || 0), 0), t = current();
    now.insertAdjacentHTML('afterend', '<div class="tt-prog qp-sum"><span class="tt-bar" aria-hidden="true"><i></i></span><span data-qp="time"></span></div>'); const s = $('.studio-subhead small', p); if (s && rest.length) s.textContent = `${rest.length}, ${len(secs)}`;
    let split = false; p.querySelectorAll('.studio-qrow').forEach(r => { const q = P.queue[+r.dataset.queueIndex]; if (!q) return; r.firstElementChild.insertAdjacentHTML('beforeend', `<time>${q.duration ? mmss(q.duration) : ''}</time>`); r.title = 'Drag to reorder'; if (q.source === 'autoplay' && !split) { split = true; r.insertAdjacentHTML('beforebegin', `<h2 class="studio-subhead qp-auto">Autoplay <small>similar to ${esc(t.title)}</small></h2>`); } }); tick();
  }

  // ---- the Connect panel: this PC and the iPhone, drawn in pixels. Dots travel between them while the link is on
  const PC = ['################....', '#..............#....', '#..............#....', '#..............#....', '#..............#....', '#..............#....', '#..............#....', '#..............#....', '#..............#....', '################....', '....................', '##################..', '##################..'], TEL = ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '#..##..#', '########'];
  async function connect(p) {
    const dev = p.querySelectorAll('.studio-device'); if (dev.length < 2 || $('.cn-art', p)) return; const say = $('small', dev[1]).textContent, ok = /^Last /.test(say), pair = $('[data-go=settings]', p), note = $('.studio-empty', p);
    dev[0].classList.add('cn-row', 'cn-on'); dev[1].classList.add('cn-row'); dev[1].classList.toggle('cn-on', ok); if (pair) { pair.className = 'pg-b'; pair.innerHTML = `<span>${ok ? 'Pairing settings' : 'Pair an iPhone'}</span>`; } note?.classList.add('cn-note');
    p.insertAdjacentHTML('afterbegin', '<canvas class="cn-art" aria-hidden="true"></canvas>'); const cv = $('.cn-art', p), d = current() ? await shade(safeImg(current().art)) : null; let f = 0; const still = matchMedia('(prefers-reduced-motion: reduce)');
    const draw = () => { const cell = Math.max(2, Math.floor(cv.clientWidth / 76)), W = Math.ceil(cv.clientWidth / cell), ox = Math.max(1, (W - 74) / 2 | 0); paint(cv, cell, (u, v, th) => {
      const x = Math.floor(u * W + .01) - ox, y = Math.floor(v * Math.ceil(cv.clientHeight / cell) + .01) - 6, a = PC[y >> 1]?.[x >> 1], b = TEL[y >> 1 << 0]?.[(x - 56) >> 1];
      if (a === '#') return y >= 22 ? DEEP : BONE; if (a === '.' && y >= 2 && y < 18 && x >= 2 && x < 30) { if (!d) return INK; const i = (Math.min(127, (y - 2) / 16 * 128 * .8 + 12 | 0) * 128 + Math.min(127, (x - 2) / 28 * 128 | 0)) * 4, l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 128; return l > 1 + th ? BONE : l > th ? RED : INK; }
      if (x >= 56 && b === '#') return ok ? BONE : [97, 94, 87]; if (x >= 58 && b === '.' && y >= 2 && y < 20) return ok && P.playing === false ? INK : ok ? (((x + y) & 3) === 0 ? RED : INK) : INK;
      if (y >= 10 && y < 12 && x >= 36 && x < 54) return ((x - 36 - (ok ? f : 0)) % 6 + 6) % 6 < 2 ? (ok ? RED : [62, 60, 55]) : null; return null; }); };
    live(cv, draw); if (ok && !still.matches) { const iv = setInterval(() => { if (!cv.isConnected) return clearInterval(iv); if (window.orbitAsleep || !cv.clientWidth) return; f++; draw(); }, 140); }
  }

  const side = () => { if (!on()) return; const p = $('.studio-panel'), k = $('.studio-inspector')?.dataset.kind; if (!p) return; if (k === 'queue') queue(p); if (k === 'connect') connect(p); };
  function tick() {
    const t = current(), s = songClock(), d = P.duration || t?.duration || 0, q = $('.qp-sum'); if (q && t) { $('.tt-bar', q).style.setProperty('--k', d ? Math.min(1, s / d) : 0); { const e = $('[data-qp=time]', q), v = `${mmss(s)} / ${mmss(d)}`; if (e.textContent !== v) e.textContent = v; } }
    const fp = $('.fp'); if (fp && fp.offsetParent) {
      paintLike(fp); const k = nextKey(); if (fp.nextKey && fp.nextKey !== k && fp.ts?.[0]?.id === t?.id) { fp.nextKey = k; $('.fp-next', fp).innerHTML = upcoming(); fp.ts.splice(0, fp.ts.length, ...P.queue.slice(P.index, P.index + 18)); $('.fp-art', fp).lay?.(); }   // the queue changed under the picture
    } page();
  }
  const seen = new WeakSet(), watch = () => { const p = $('.studio-panel'), n = $('.studio-np'); if (p && !seen.has(p)) { seen.add(p); new MutationObserver(side).observe(p, { childList: true }); side(); } if (n && !seen.has(n)) { seen.add(n); new MutationObserver(() => { if (on() && n.firstChild) big(n); }).observe(n, { childList: true }); } };
  new MutationObserver(watch).observe($('#app') || document.body, { childList: true }); watch(); new MutationObserver(page).observe($('#player'), { attributes: true, attributeFilter: ['class', 'data-track'] }); setInterval(() => { watch(); tick(); }, 500);
  // Settings, Moving picture
  const art = () => { root.dataset.album = window.OrbitLab?.get('albumArt') || 'ridges'; }; window.OrbitLab?.on(k => { if (k === 'albumArt' || k === '*') art(); }); art();
})();
