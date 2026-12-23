'use strict';
// Orbit desktop, music pages in the terminal look: playlist (and Liked, Recent, charts), album, artist, releases.
// The pages stay Orbit's own. After each draw this moves their own buttons into the new layout, so every action keeps working.
// Every number shown is real: song lengths and the plays Orbit has logged.
(() => {
  const root = document.documentElement, L = window.OrbitHomeNext.looks, B8 = L.B8, $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
  const INK = [13, 13, 12], RED = [255, 98, 64], DEEP = [122, 47, 31], BONE = [243, 239, 230], on = () => root.dataset.look === 'g' && root.dataset.sides === 'on';
  const HEART = ['..##.##..', '.#######.', '.#######.', '.#######.', '..#####..', '...###...', '....#....'], CLOCK = ['..#####..', '.#.....#.', '#...#...#', '#...#...#', '#...###.#', '#.......#', '.#.....#.', '..#####..'], CHART = ['......##.', '......##.', '...##.##.', '...##.##.', '##.##.##.', '##.##.##.', '##.##.##.'];
  const NOTE = ['...#####.', '...#####.', '...#...#.', '...#...#.', '.###.###.', '####.###.', '.##...#..'];
  const paint = (cv, w, h, f) => { if (!w || !h) return; cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y, B8[y & 7][x & 7]); if (c) im.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4); } g.putImageData(im, 0, 0); };
  const size = (cv, cell) => [Math.ceil(cv.clientWidth / cell), Math.ceil(cv.clientHeight / cell)];
  // redraws when the box changes width
  const live = (cv, go) => { let w = -1, t = 0; new ResizeObserver(() => { if (cv.clientWidth === w) return; const first = w < 0; w = cv.clientWidth; clearTimeout(t); t = setTimeout(go, first ? 0 : 90); }).observe(cv); };
  // any picture, cropped to its box and set in three colours
  const pics = new Map(), pic = url => { if (!pics.has(url)) pics.set(url, window.OrbitPix.load(url).then(im => { if (!im) pics.delete(url); return im; })); return pics.get(url); };
  async function dither(cv, url, cell, py = .5, zoom = 1) {
    const im = await pic(url), [w, h] = size(cv, cell); if (!im || !w || !h) return false;
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(w / im.width, h / im.height) * zoom; c.width = w; c.height = h; g.drawImage(im, (w - im.width * k) / 2, (h - im.height * k) * py, im.width * k, im.height * k);
    let d; try { d = g.getImageData(0, 0, w, h).data; } catch { return false; }
    const v = new Float32Array(w * h); for (let i = 0; i < v.length; i++) v[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255;
    const s = [...v].sort((a, b) => a - b), lo = s[s.length * .03 | 0], hi = s[s.length * .97 | 0], mid = s[s.length >> 1], flat = hi - lo < .16;
    paint(cv, w, h, (x, y, th) => { const q = v[y * w + x], l = Math.max(0, Math.min(1, flat ? (mid > .5 ? 1 : .06) + (q - mid) * 3.5 : (q - lo) / (hi - lo))) * 2, b = Math.min(1, l | 0); return [INK, RED, BONE][b + (l - b > th ? 1 : 0)]; }); return true;
  }
  const field = cv => { const [w, h] = size(cv, 5); paint(cv, w, h, (x, y, th) => (.34 * (x / w) * (1 - y / h * .5) + .1 > th ? DEEP : null)); };
  const melt = cv => { const [w, h] = size(cv, 5); paint(cv, w, h, (x, y, th) => (Math.pow(y / h, 1.5) > th ? RED : null)); };
  const sign = (cv, g) => { const [w, h] = size(cv, 4), u = Math.floor(w * .66 / g[0].length), ox = (w - u * g[0].length) / 2 | 0, oy = (h - u * g.length) / 2 | 0; paint(cv, w, h, (x, y, th) => { const c = (g[Math.floor((y - oy) / u)] || '')[Math.floor((x - ox) / u)] === '#', l = 1.15 - Math.hypot(x - w * .3, y - h * .25) / (w * .8); return c ? (l > .55 + th * .5 ? BONE : RED) : (y / h) * .5 > th ? DEEP : INK; }); };

  const fact = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : ''), facts = list => `<dl class="pg-facts">${list.join('')}</dl>`;
  const meter = (n, top) => `<span class="pg-meter" title="${plural(n, 'play')}"><i style="--n:${top ? Math.ceil(n / top * 6) : 0}"></i><b>${n || ''}</b></span>`;
  const tracksOf = b => { const r = b && fromRef(b.dataset.play); return r ? r.tracks : []; };
  const label = (b, text) => { if (!b) return; b.classList.add('pg-b'); b.innerHTML = `<span>${text}</span>`; b.removeAttribute('title'); };
  const title = h => { if (!h || h.parentElement.classList.contains('sg-b')) return; const s = document.createElement('span'); s.className = 'sg-b'; s.dataset.fit = '88'; h.replaceWith(s); s.append(h); };
  const fitted = el => { L.refit(el); };
  // The cover is a square and the red panel beside it is at least as tall as its text. When the text needs more height than
  // the cover has, the cover grows to match, so the two always end on the same line and never sit on each other.
  function square(head, panel) {
    let was = '', busy = false;
    const go = () => {
      if (busy || !head.isConnected || !head.clientWidth) return; const W = head.clientWidth, key = `${W}|${panel.textContent.length}|${panel.scrollHeight}`; if (key === was) return; busy = true;
      const base = Math.max(150, Math.min(320, W * .31)), top = Math.max(base, Math.min(380, W * .48)); let c = base; panel.style.alignSelf = 'start';
      for (let i = 0; i < 5; i++) { head.style.setProperty('--cov', `${c}px`); const need = Math.ceil(panel.offsetHeight); if (need <= c || c >= top) break; c = Math.min(top, need); }
      panel.style.alignSelf = ''; L.fit(head); was = `${W}|${panel.textContent.length}|${panel.scrollHeight}`; busy = false;
    };
    const ro = new ResizeObserver(go); ro.observe(head); ro.observe(panel); go(); document.fonts?.ready.then(() => { was = ''; go(); });
  }
  const mostly = (ts, c) => ts.reduce((a, t) => ((c[t.id] || 0) > (a ? c[a.id] : 0) ? t : a), null);

  // ---- playlist, Liked songs, Recently played, charts
  async function list(body) {
    const head = $('.pp-head', body), acts = $('.pp-actions', body), first = $('.pp-play', acts) || $('.pp-row .pp-main', body), ts = tracksOf(first), meta = $('.pp-meta', head), cover = $('.pp-cover', head), glyph = $('.studio-glyph', cover);
    head.classList.add('pg-done'); body.classList.add('pg');
    const kind = glyph?.classList.contains('liked') ? HEART : glyph?.classList.contains('recent') ? CLOCK : $('.pp-meta > small', head).textContent === 'Chart' ? CHART : !ts.length || glyph ? NOTE : null;
    title($('h1', meta));
    if (ts.length) {   // the songs' own covers, as a strip: each one plays its song
      const k = first.dataset.play.split(':')[0], seen = new Set(), arts = ts.map((t, i) => [t, i]).filter(([t]) => t.art && !seen.has(t.art) && seen.add(t.art)), own = kind ? '' : $('img', cover)?.getAttribute('src'); if (arts.length > 4 && own) { const i = arts.findIndex(([t]) => safeImg(t.art) === own); if (i >= 0) arts.splice(i, 1); } arts.length = Math.min(8, arts.length);   // the big picture is not repeated
      head.insertAdjacentHTML('afterend', `<div class="pg-strip"><canvas class="pg-rest" aria-hidden="true"></canvas>${arts.map(([t, i]) => `<button type="button" data-play="${k}:${i}" title="${esc(t.title)}" aria-label="Play ${esc(t.title)}">${img(t.art, '', true)}<canvas aria-hidden="true"></canvas></button>`).join('')}</div>`);
      $$('.pg-strip button', body).forEach((b, i) => { const cv = $('canvas', b); live(cv, () => dither(cv, arts[i][0].art, 3)); });
      const rest = $('.pg-rest', body); live(rest, () => field(rest));
    }
    head.insertAdjacentHTML('afterbegin', '<canvas class="pg-bg" aria-hidden="true"></canvas>'); const bg = $('.pg-bg', head); live(bg, () => field(bg));
    if (kind) { cover.insertAdjacentHTML('beforeend', '<canvas class="pg-sign" aria-hidden="true"></canvas>'); const cv = $('.pg-sign', cover); live(cv, () => sign(cv, kind)); }
    // A cover you chose yourself always shows as it is. Otherwise
    // the playlist's picture is a song's cover, so it is set in Orbit's colours and cropped in, which keeps that album's lettering from reading as the playlist's name
    const face = !kind && !cover.classList.contains('own') && $('img', cover); if (face) { cover.classList.add('pg-face'); cover.insertAdjacentHTML('beforeend', '<canvas aria-hidden="true"></canvas>'); const cv = $('canvas', cover); live(cv, () => dither(cv, face.src, 4, .5, 1.24)); }
    const btns = document.createElement('div'); btns.className = 'pg-btns';
    for (const [s, t] of [['.pp-play', 'Play'], ['[data-shuffle]', 'Shuffle'], ['[data-pp=dl]', '']]) { const b = $(s, acts); if (b) { label(b, t || (b.getAttribute('aria-pressed') === 'true' ? 'Downloaded' : 'Download')); btns.append(b); } }
    const m = $('[data-pp=more]', acts); if (m) { m.classList.add('pg-dots'); btns.append(m); } meta.append(btns);
    const pills = $('.pp-pills', body); if (pills) { $$('button', pills).forEach(b => { label(b, { find: 'Add songs', cover: 'Change cover' }[b.dataset.pp] || 'Rename'); }); acts.prepend(...['find', 'rename', 'cover'].map(k => $(`[data-pp=${k}]`, pills)).filter(Boolean)); pills.remove(); }
    fitted(head); square(head, meta);
    const c = await call('playCounts').catch(() => ({})); if (!head.isConnected) return;
    const all = ts.reduce((n, t) => n + (c[t.id] || 0), 0), best = mostly(ts, c), top = best ? c[best.id] : 0;
    $('.pp-sub', meta).insertAdjacentHTML('afterend', facts([fact('Your plays', all.toLocaleString()), fact('Most played', best && esc(best.title))]));
    const cols = $('.pp-table:not(.bare):not(.adding)', body); if (!cols) return; cols.classList.add('pg-plays'); $('.pp-th-len', cols).textContent = 'Length'; $('.pp-th-len', cols).insertAdjacentHTML('beforebegin', '<span>Your plays</span>');
    $$('.pp-row', cols).forEach(r => { r.style.setProperty('--p', top ? (c[r.dataset.id] || 0) / top : 0); $('.pp-len', r).insertAdjacentHTML('beforebegin', meter(c[r.dataset.id] || 0, top)); });
  }

  // plays for these songs, counting the same song under its other ids too
  async function playsOf(ts) {
    const [c, n] = await Promise.all([call('playCounts').catch(() => ({})), call('playNames').catch(() => ({}))]), key = t => `${String(t.title || '').trim().toLowerCase()}|${String(t.artists?.[0]?.name || '').trim().toLowerCase()}`;
    return Object.fromEntries(ts.map(t => [t.id, Math.max(c[t.id] || 0, n[key(t)] || 0)]));
  }

  // ---- song rows of the album and artist pages: tree line, number or cover, title, plays, length
  function rows(box, ts, c, album) {
    const top = Math.max(1, ...ts.map(t => c[t.id] || 0)); box.classList.add('pg-rows'); box.classList.toggle('with-album', !!album);
    box.insertAdjacentHTML('afterbegin', `<div class="pg-cols" aria-hidden="true"><span>Song</span>${album ? '<span>Album</span>' : ''}<span>Your plays</span><span>Length</span></div>`);
    $$('.trow', box).forEach((r, i) => { const t = ts[i]; if (!t) return; r.style.setProperty('--p', (c[t.id] || 0) / top); const main = $('.trow-main', r); $('.len,.eq', main)?.remove(); const s = $('.s', main); if (s && /^You:/.test(s.textContent.trim())) s.innerHTML = artistLinks(t);
      main.insertAdjacentHTML('beforeend', `${album ? `<span class="pg-alb">${esc(typeof t.album === 'object' ? t.album?.name || '' : t.album || '')}</span>` : ''}${meter(c[t.id] || 0, top)}<time>${t.duration ? clock(t.duration) : ''}</time>`); if (album && !$('.num', main)) main.insertAdjacentHTML('afterbegin', `<span class="num">${i + 1}</span>`); });
  }

  // ---- album: the same page as a playlist, with the cover in its own colours. The space under it is album-term.js
  async function album(body) {
    const h = $('.alb-head', body), row = $('.act-row', body), box = $('.alb-tracks', body), play = $('[data-play]', row), ts = tracksOf(play), k = play.dataset.play.split(':')[0], art = $('.alb-art', h), info = $$('.alb-info span', h).map(s => s.textContent), by = $('.alb-by', h).textContent, who = ts[0]?.artists?.find(a => a.name === by) || ts[0]?.artists?.[0];
    h.classList.add('pg-done'); body.classList.add('pg', 'pg-album'); $('.mx-hero', body)?.remove(); const h1 = $('.alb-title', h);
    h.innerHTML = `<canvas class="pg-bg" aria-hidden="true"></canvas><div class="pg-cov"></div><div class="pg-panel"><small>Album</small></div>`; $('.pg-cov', h).append(art); $('.pg-cov', h).insertAdjacentHTML('beforeend', '<canvas aria-hidden="true"></canvas>');
    const p = $('.pg-panel', h); p.append(h1); title(h1); p.insertAdjacentHTML('beforeend', `<p class="pg-by">${who?.id && who.name === by ? `<span class="alink" data-artist-id="${esc(who.id)}" role="link" tabindex="0">${esc(by)}</span>` : esc(by)}</p><div class="pg-btns"></div>`);
    const bt = $('.pg-btns', p), sh = $('[data-shuffle]', row), ra = $('[data-radio]', row); label(play, 'Play'); label(sh, 'Shuffle'); label(ra, 'Radio'); bt.append(play, sh, ra); row.remove();
    const mc = $('.pg-cov canvas', h), bg = $('.pg-bg', h); live(mc, () => melt(mc)); live(bg, () => field(bg)); fitted(h); square(h, p);
    const c = await playsOf(ts); if (!h.isConnected) return; const all = ts.reduce((n, t) => n + (c[t.id] || 0), 0), yr = info.find(x => /^\d{4}$/.test(x));
    const len = info.find(x => /min|h\b|sec/.test(x)), best = mostly(ts, c); $('.pg-by', p).insertAdjacentHTML('beforeend', `<span>${[yr, plural(ts.length, 'song'), len].filter(Boolean).join(', ')}</span>`);
    $('.pg-by', p).insertAdjacentHTML('afterend', facts([fact('Your plays', all.toLocaleString()), fact('Most played', best && esc(best.title))]));
    h.insertAdjacentHTML('afterend', '<div class="pg-art" hidden></div>'); window.OrbitAlbumArt($('.pg-art', body), ts, safeImg(ts[0]?.art) || art.currentSrc || art.src, k);   // album-term.js
    rows(box, ts, c); $$('.trow .s', box).forEach(s => { if (s.textContent.trim() === by) s.remove(); });
  }

  // ---- artist
  async function artist(body) {
    const h = $('.ax-hero', body), pop = $('.ax-pop', body), ts = tracksOf($('.trow-main', pop)), name = $('.ax-id', h).textContent && ($('.ax-id [aria-label]:not(button)', h)?.getAttribute('aria-label') || ''), ph = $('.ax-photo', h);
    h.classList.add('pg-done'); body.classList.add('pg', 'pg-artist');
    const nm = name || $('.sh + .ax-pop .alink', body)?.textContent || body.closest('.screen')?.dataset.title || '', acts = $('.ax-acts', h), sub = $('.ax-sub', h), p = document.createElement('div'); p.className = 'pg-panel';
    p.innerHTML = `<small>Artist</small><span class="sg-b" data-fit="104"><h1>${esc(nm)}</h1></span>`; $('.ax-id', h).replaceWith(p); acts.className = 'pg-btns'; p.append(sub, acts);
    const b = [$('[data-play]', acts), $('[data-shuffle]', acts), $('[data-radio]', acts), $('[data-ax-info]', acts)]; ['Play', 'Shuffle', 'Radio', 'About'].forEach((t, i) => { label(b[i], t); if (b[i]) acts.append(b[i]); });
    ph.insertAdjacentHTML('beforeend', '<canvas aria-hidden="true"></canvas>'); const cv = $('canvas', ph), go = () => { const im = $$('img', ph).pop(); if (im) dither(cv, im.currentSrc || im.src, 4, .3); }; live(cv, go);
    new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.tagName === 'IMG'))) { ph.append(cv); go(); } else if (!cv.isConnected) ph.append(cv); }).observe(ph, { childList: true });   // the wide photo comes later
    fitted(h);
    const lk = $('[data-ax-liked]', body), dx = $('[data-ax-disco]', body), n = lk ? ($('small', lk).textContent.match(/\d+/) || [0])[0] : 0, bar = document.createElement('div'); bar.className = 'pg-boxes'; h.after(bar);
    const box = (el, t, v, x) => { el.className = 'pg-box'; el.innerHTML = `<small>${t}</small><b>${v}</b>${x}`; bar.append(el); };
    const pl = document.createElement('button'); pl.type = 'button'; pl.dataset.go = 'stats'; box(pl, 'Your plays', '0', '');
    if (lk) box(lk, 'You liked', n, `<span>${n === '1' ? 'song' : 'songs'}</span>`); box(dx, 'Releases', '<span class="pg-all">See all</span>', '');
    $$('h2.sh', body).forEach(x => { x.className = 'pg-h'; x.textContent = { Popular: 'Popular', 'Albums and singles': 'Albums' }[x.textContent] || x.textContent; });
    const [c, plays, st] = await Promise.all([playsOf(ts), Promise.resolve((sub.textContent.match(/You: ([\d,]+)/) || [])[1] || '0'), call('stats', null).catch(() => null)]); if (!h.isConnected) return;
    $('b', pl).textContent = plays; if (/^You: [\d,]+ plays?$/.test(sub.textContent.trim())) sub.remove(); const rk = (st?.topArtists || []).findIndex(a => a.name === nm); if (rk >= 0) pl.insertAdjacentHTML('beforeend', `<span>number ${rk + 1} for you</span>`);
    rows(pop, ts, c, true);
    window.OrbitMeta?.discography(nm).then(l => { if (l?.length && dx.isConnected) $('b', dx).outerHTML = `<b>${l.length}</b><span>since ${Math.min(...l.map(r => +r.year || 9999))}</span>`; }).catch(() => {});
  }

  // ---- releases, as a tree by year
  function releases(body) {
    const l = $('.dx-list', body); l.classList.add('pg-done'); body.classList.add('pg', 'pg-dx'); const hd = $('.head', body), who = $('.dx-who', body), [nm, n] = who.textContent.split(' · ');
    hd.innerHTML = `<canvas class="pg-bg" aria-hidden="true"></canvas><div class="pg-panel"><small>${esc(nm)}</small><h1>Releases</h1></div>`; const bg = $('.pg-bg', hd); live(bg, () => field(bg)); who.textContent = n || ''; const chips = $('.dx-chips', body); chips.append(who);
    let y = null; const by = {}; $$('.dx-row', l).forEach(r => { const s = $('.s', r), parts = s.textContent.split(' · '), yr = /^\d{4}$/.test(parts[0]) ? parts.shift() : 'Undated'; (by[yr] ||= []).push(r); if (yr !== y) { r.insertAdjacentHTML('beforebegin', `<h2 class="pg-h" data-y="${yr}">${yr}<span></span></h2>`); y = yr; } s.textContent = parts[0] || ''; s.insertAdjacentHTML('afterend', `<span class="pg-c">${esc(parts[1] || '')}</span>`); });
    for (const k in by) { by[k][by[k].length - 1].classList.add('last'); const s = $(`[data-y="${k}"] span`, l); if (s) s.textContent = by[k].length; }
  }

  window.OrbitPages = { dither, live, paint, size, field, sign, HEART, CLOCK, NOTE, label, title, fitted, rows };   // for find-term.js
  const jobs = [['.pp-head', list], ['.alb-head', album], ['.ax-hero', artist], ['.dx-list', releases]];
  const dress = () => { if (!on()) return; for (const [s, f] of jobs) $$(`${s}:not(.pg-done)`).forEach(e => { const b = e.closest('.body') || e.parentElement; try { Promise.resolve(f(b)).catch(x => console.error('page', x)); } catch (x) { console.error('page', x); } }); };
  new MutationObserver(dress).observe($('#app') || document.body, { childList: true, subtree: true });
})();
