'use strict';
// Orbit desktop 5.0: what Home looks like. Covers and page in coral pixels (a dither), the song the top of the page is about,
// lettering that fills its box. home-term.js draws on top of this.
(() => {
  const N = window.OrbitHomeNext, K = N.kit, { at, more, playBtn, still } = K;

  // ---- shared: the song the top of Home is about. Follows the player; its button plays, pauses or resumes.
  function follow(el, songs, draw) {
    const base = () => { const c = current(); return (c && songs.find(x => x.t.id === c.id)) || (c ? { t: c, ref: `${reg([c], { home: true })}:0`, title: c.title, sub: artistLine(c), subHtml: artistLinks(c), pic: c.art, art: img(c.art) } : songs[0]); };
    let x = null, was = current() && current().id, timer = 0;
    const btn = () => { const mine = current() && current().id === x.t.id, on = mine && P.playing, t = on ? 'Pause' : mine ? 'Resume' : 'Keep playing', html = `${icon(on ? 'pause' : 'play')}<span>${t}</span>`; el.querySelectorAll('[data-hngo]').forEach(b => { const s = el.querySelector('.dz-state'); if (s) s.textContent = on ? 'Now playing' : mine ? 'Paused' : 'Played recently'; if (b.drawn !== html) { b.drawn = html; b.innerHTML = html; b.setAttribute('aria-label', `${t}: ${x.title}`); } }); };
    const set = (y, force) => { if (!force && x && x.t.id === y.t.id) return btn(); x = y; draw(x); el.querySelectorAll('[data-leadmore]').forEach(b => { b.dataset.hnmore = `s|${x.ref}`; }); el.querySelectorAll('[data-slv]').forEach(s => s.classList.toggle('on', songs[+s.dataset.slv].t.id === x.t.id)); btn(); };
    const start = () => { const q = fromRef(x.ref); play(q.tracks, q.tracks.indexOf(q.track)); };
    el.addEventListener('click', e => {
      if (e.target.closest('[data-hngo]')) { e.stopPropagation(); if (current() && current().id === x.t.id) send('toggle'); else start(); }
      else if (e.target.closest('[data-hnopen]')) { e.stopPropagation(); if (current() && current().id === x.t.id) openPlayer(); else { start(); setTimeout(openPlayer, 450); } }
    });
    const peek = e => { const s = e.target.closest('[data-slv]'); if (!s) return; clearTimeout(timer); timer = setTimeout(() => el.isConnected && set(songs[+s.dataset.slv]), e.type === 'focusin' ? 0 : 110); };
    el.addEventListener('pointerover', peek); el.addEventListener('focusin', peek); el.addEventListener('pointerleave', () => clearTimeout(timer));
    K.onSong(() => { if (!el.isConnected) return; const id = current() && current().id; if (id !== was) { was = id; set(base()); } else btn(); });
    set(base(), true); return () => x;
  }
  // lettering that fills its panel: the biggest size at which every word stays whole
  function fit(root) {
    root.querySelectorAll('[data-fit]').forEach(b => {
      const t = b.firstElementChild, w = b.clientWidth, h = b.clientHeight; if (!w || !h) return;
      // the box keeps its size while the letters are tried, so only the letters are laid out again and not the whole page each time
      const c = getComputedStyle(b), px = k => parseFloat(c[k]) || 0; b.style.containIntrinsicSize = `${w - px('paddingLeft') - px('paddingRight')}px ${h - px('paddingTop') - px('paddingBottom')}px`; b.style.contain = 'size layout';
      let lo = 12, hi = Math.min(+b.dataset.fit || 170, h * 1.1); t.style.overflowWrap = 'normal'; t.style.wordBreak = 'normal';
      for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; t.style.fontSize = m + 'px'; if (t.scrollWidth <= w && t.offsetHeight <= h) lo = m; else hi = m; }
      t.style.fontSize = Math.floor(lo) + 'px'; t.style.overflowWrap = t.style.wordBreak = b.style.contain = b.style.containIntrinsicSize = '';
    });
    root.querySelectorAll('[data-whole]').forEach(whole);
  }
  // a name in a small box: a slimmer picture first, then smaller letters, so no word is ever cut
  function whole(b) {
    const box = b.parentElement, over = () => b.scrollWidth > b.clientWidth + 1; box.classList.remove('slim'); b.style.fontSize = ''; b.style.overflowWrap = 'normal'; if (!b.clientWidth) return;
    if (over()) box.classList.add('slim');
    for (let f = 15; f >= 11 && over(); f--) b.style.fontSize = f + 'px';
    b.style.overflowWrap = '';
  }
  const refit = el => { fit(el); document.fonts?.ready.then(() => el.isConnected && fit(el)); let w = el.clientWidth, t = 0; new ResizeObserver(() => { if (el.clientWidth === w) return; w = el.clientWidth; clearTimeout(t); t = setTimeout(() => fit(el), 80); }).observe(el); };
  const lower = m => `${m.discover ? K.rows(m.discover.title, m.discover.items.slice(0, 14), 'new', 'two') : ''}
    ${m.albums ? K.shelf(m.albums.title, m.albums.items, 'new') : ''}
    ${m.trending ? K.rows(m.trending.title, m.trending.items, 'all', 'three hn-trend', true, m.charts ? `<div class="hn-charts">${m.charts.items.map(K.tile).join('')}</div>` : '') : ''}
    ${m.because ? K.shelf(m.because.title, m.because.items) : ''}${K.newsHtml(m)}${K.others(m)}${K.bigs(m)}`;

  // ---- the pixels
  const B8 = (() => { let m = [[0]]; for (let n = 1; n < 8; n *= 2) m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) => 4 * m[y % n][x % n] + [[0, 2], [3, 1]][+(y >= n)][+(x >= n)])); return m.map(r => r.map(v => (v + .5) / 64)); })();
  const TONES = { coral: [[13, 13, 12], [255, 98, 64], [243, 239, 230]], grey: [[13, 13, 12], [98, 97, 90], [243, 239, 230]] };
  const lums = new Map();   // each cover is read once, at 96 x 96
  // a few at a time (one while scrolling), and the small version of the picture: 96 x 96 is all that is read
  let out = 0; const queue = [], slot = () => new Promise(ok => { queue.push(ok); pump(); }), pump = () => { if (window.OrbitScrolling() && out) return void setTimeout(pump, 80); while (out < 6 && queue.length) { out++; queue.shift()(); } }, free = () => { out--; pump(); };
  // the work is done inside its turn. Waiting for a turn and working after it let every cover through at once, in one long frame
  const turn = f => new Promise(ok => window.OrbitLater(() => { let r = null; try { r = f(); } catch { /* as if there was no picture */ } ok(r); }));
  const small = url => url.replace(/=w\d+-h\d+/, '=w120-h120');
  const lumOf = url => { if (!lums.has(url)) lums.set(url, slot().then(() => window.OrbitPix.load(small(url))).finally(free).then(async im => { if (!im) { lums.delete(url); return null; } return turn(() => { const c = document.createElement('canvas'), n = 96; c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }); window.OrbitPix.square(g, im, n); const d = g.getImageData(0, 0, n, n).data, v = new Float32Array(n * n); for (let i = 0; i < v.length; i++) v[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255;
    const s = v.slice().sort(), lo = s[(v.length * .03) | 0], hi = s[(v.length * .97) | 0], mid = s[v.length >> 1], flat = hi - lo < .16;
    // a nearly blank cover keeps its own brightness (white stays white), with its faint print made stronger; every other cover is stretched to full contrast
    for (let i = 0; i < v.length; i++) v[i] = Math.max(0, Math.min(1, flat ? (mid > .5 ? 1 : .06) + (v[i] - mid) * 3.5 : (v[i] - lo) / (hi - lo))); return v; }); })); return lums.get(url); };
  // willReadFrequently keeps a still picture off the graphics card, where each canvas is a layer of its own to move while scrolling
  function dots(cv, v, n, tone) {
    cv.width = cv.height = n; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(n, n), T = TONES[tone];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const l = v[((y + .5) * 96 / n | 0) * 96 + ((x + .5) * 96 / n | 0)] * 2, b = Math.min(1, l | 0), c = T[b + (l - b > B8[y & 7][x & 7] ? 1 : 0)], i = (y * n + x) * 4; im.data[i] = c[0]; im.data[i + 1] = c[1]; im.data[i + 2] = c[2]; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0); cv.parentElement?.classList.add('dz-on');
  }
  let seen = null;
  function ditherAll(root) {
    const secs = [...root.querySelectorAll('.hn-sec')], tall = secs.map(x => x.offsetHeight);   // each keeps its real height, so the scroll bar stays true
    secs.forEach((x, i) => { if (tall[i]) { x.style.containIntrinsicSize = `auto ${tall[i]}px`; x.classList.add('far'); } });
    const parts = new Map();   // watched section by section: what is inside one that is off screen isn't laid out yet (content-visibility)
    seen?.disconnect(); seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); for (const im of parts.get(e.target)) im._go(); } }), { root: root.closest('.screen'), rootMargin: '1200px 600px' });
    root.querySelectorAll('img').forEach(im => {
      if (im.closest('.hn-rart') || im.closest('.dz-art') || (im.closest('.hn-bigart') && im.previousElementSibling)) return;
      let host = im.parentElement; if (host.classList.contains('pl-mosaic')) { host = document.createElement('span'); im.replaceWith(host); host.append(im); }
      host.classList.add('dz'); const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); im.after(cv);
      const go = async () => { const v = await lumOf(im.currentSrc || im.src), w = im.clientWidth || 160; if (v && cv.isConnected) window.OrbitLater(() => dots(cv, v, Math.max(12, Math.min(96, Math.round(w / (w > 90 ? 3.4 : 2)))), im.closest('.hn-rart,.hn-news,.hn-trend') ? 'grey' : 'coral')); };
      im._go = go; im.addEventListener('load', () => { if (cv.width !== 300) go(); }); const part = im.closest('section') || im; if (!parts.has(part)) { parts.set(part, []); seen.observe(part); } parts.get(part).push(im);   // an artist's own picture can arrive later
    });
  }
  // the two lit balls and the fading grid behind the top of the page
  function ground(cv) {
    const W = cv.clientWidth, H = cv.clientHeight, s = 5, w = Math.ceil(W / s), h = Math.ceil(H / s); if (!w || !h) return; cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(w, h);
    const balls = [[w * .43, h * .27, h * .36, 1], [w * .06, h * .12, h * .16, .45]];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const th = B8[y & 7][x & 7], i = (y * w + x) * 4; let c = null; const px = (a, k = 1) => [a[0], a[1], a[2], 255 * k];
      if (.3 * (1 - x / w) * (y / h) + .16 * (1 - y / h) * (x / w) > th * .9) c = px([110, 44, 30]);
      for (const [bx, by, r, k] of balls) { const d = Math.hypot(x - bx, y - by) / r; if (d > 1.05) continue; const l = 1.25 - d * 1.05; if (l > .74 + th * .4 && k === 1) c = px([243, 239, 230]); else if (l > th * .95) c = px(k === 1 ? [255, 98, 64] : [150, 58, 40]); }
      if (c) { im.data[i] = c[0]; im.data[i + 1] = c[1]; im.data[i + 2] = c[2]; im.data[i + 3] = c[3]; } }
    g.putImageData(im, 0, 0);
  }
  function drawE(el, m) {
    const R = m.recent.slice(0, 7), num = (n, l, a, id) => `<button type="button" class="dz-n" ${a}><b${id ? ` id="${id}"` : ''}>${n}</b><small>${l}</small></button>`;
    const mix = x => `<div class="hn-card nx"><div class="hn-art"><button type="button" class="hn-hit"${at(x.attrs)} aria-label="Play ${esc(x.title)}">${x.art}</button>${playBtn(x.play, x.title)}${more(x.menu)}</div><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></div>`;
    el.innerHTML = `${R.length ? `<section class="dz-top" data-hk="all"><canvas class="dz-bg" aria-hidden="true"></canvas>
      <button type="button" class="dz-art" data-hnopen aria-label="Open the player"></button>
      <div class="dz-name nx"><small class="dz-state"></small><span class="sg-b" data-fit="84"><h1></h1></span><p></p><div class="dz-btns"><button type="button" class="dz-pill" data-hngo></button><button type="button" class="dz-pill more" data-leadmore data-hnmore="" aria-label="More options" title="More options">${icon('more')}</button></div></div>
      <div class="dz-stats"><button type="button" class="dz-ring" data-hnopen aria-label="Time in this song"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="41"/><circle class="p" cx="50" cy="50" r="41" pathLength="100" stroke-dasharray="0 100"/></svg><span>0:00</span></button>${num(liked.size, 'liked songs', 'data-go="liked"')}${num(playlists.length, 'playlists', 'data-dzlib')}${num('·', 'plays so far', 'data-go="stats"', 'dz-plays')}</div>
      <div class="dz-strip" role="group" aria-label="Recently played">${R.map((x, i) => `<button type="button" class="hn-slv" data-slv="${i}"${at(x.attrs)} aria-label="Play ${esc(x.title)} by ${esc(x.sub)}" title="${esc(x.title)} · ${esc(x.sub)}">${x.art}</button>`).join('')}</div></section>` : ''}
      <section class="hn-quick" data-hk="all">${m.quick.map(K.tile).join('')}</section>
      ${m.mixes.length ? `<section class="hn-sec" data-hk="mixes">${K.head('Made for you')}<div class="dz-mixes">${m.mixes.map(mix).join('')}</div></section>` : ''}
      ${!m.feed ? skeleton() : ''}${K.shelf('Recents', [...m.artists.slice(0, 6), ...m.recent.slice(0, 14)])}${lower(m)}`;
    el.querySelectorAll('.hn-big').forEach(b => b.removeAttribute('data-paint'));
    if (R.length) {
      const top = el.querySelector('.dz-top'), art = top.querySelector('.dz-art'), ring = top.querySelector('.dz-ring'), bg = top.querySelector('.dz-bg'); let seq = 0;
      const get = follow(top, R, async x => {
        const my = ++seq; top.querySelector('h1').textContent = x.title; top.querySelector('p').innerHTML = x.subHtml; fit(top);
        const pic = lumOf(safeImg(x.pic)), late = setTimeout(() => { if (my === seq) art.innerHTML = img(x.pic, '', true); }, 120);   // not here yet: the cover itself first, never an empty box
        const v = await pic; clearTimeout(late); if (my !== seq) return; art.classList.remove('dz-on'); art.innerHTML = img(x.pic, '', true); if (!v) return; const cv = document.createElement('canvas'); art.append(cv);
        for (const n of still.matches ? [96] : [6, 12, 24, 48, 96]) { if (my !== seq) return; dots(cv, v, n, 'coral'); if (n < 96) await new Promise(r => setTimeout(r, 70)); }   // the picture sharpens, block by block
      });
      ground(bg); let w = bg.clientWidth, t = 0; new ResizeObserver(() => { if (bg.clientWidth === w) return; w = bg.clientWidth; clearTimeout(t); t = setTimeout(() => ground(bg), 90); }).observe(bg);
      const tick = () => { if (!ring.isConnected) return clearInterval(iv); const mine = current() && current().id === get().t.id, s = mine ? songClock() : 0, d = (mine && P.duration) || get().t.duration || 0; ring.querySelector('.p').setAttribute('stroke-dasharray', `${d ? Math.min(100, s / d * 100) : 0} 100`); ring.querySelector('span').textContent = clock(s); };
      const iv = setInterval(tick, 500); tick();
      top.querySelector('[data-dzlib]').onclick = () => document.querySelector('.studio-lib-chips button')?.scrollIntoView({ block: 'nearest' }) || document.querySelector('#studio-library button, .studio-collection button')?.focus();
      call('stats', null).then(s => { const p = top.querySelector('#dz-plays'); if (p && s) p.textContent = s.plays.toLocaleString(); }).catch(() => { top.querySelector('#dz-plays')?.closest('button').remove(); });
    }
    refit(el); ditherAll(el);
  }

  N.looks = { page: drawE, fit, refit, B8, lumOf };
})();
