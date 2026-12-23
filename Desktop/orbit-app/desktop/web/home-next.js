'use strict';
// Orbit desktop 5.0: Home (loaded after studio.js; replaces OrbitStudio.home). This file holds the data, the shared pieces, the
// menus and the page itself; home-looks.js draws the page and home-term.js sets it in terminal type and dresses both side panels.
// It also holds OrbitPix, which every file that reads a cover's pixels uses.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const N = window.OrbitHomeNext = { redraw: null };
  let filter = 'all', live = null;

  // ---- reading a cover's pixels. Picture hosts don't let a page read their pictures, so a cover comes through Orbit's own
  // relay (desktop/shell.js, which keeps the last few hundred). square() cuts the middle out, as the page shows it: a music
  // video's picture is 16:9.
  // The next frame, but not before `ms` have passed: pixel pictures move 8 to 30 times a second, so asking for every frame of a
  // 120 Hz screen only made the page work for nothing. Waits like any frame while Orbit is minimised.
  // Decorations (Saturn, the moving pictures, covers turning into pixels) wait while a page is being scrolled, so the
  // scroll has the whole frame to itself. They carry on 140 ms after it stops.
  let scrolledAt = -1e9;
  document.addEventListener('scroll', e => { if (!e.target.closest?.('#player,.studio-np')) scrolledAt = performance.now(); }, { capture: true, passive: true });
  window.OrbitScrolling = () => performance.now() - scrolledAt < 140;
  window.OrbitBeat = (f, ms) => setTimeout(function wait() { if (window.OrbitScrolling()) setTimeout(wait, 60); else requestAnimationFrame(f); }, ms);
  // small jobs, a few milliseconds at a time, and one at a time during a scroll
  const jobs = []; let working = false;
  const work = () => {
    const busy = window.OrbitScrolling(), end = performance.now() + (busy ? 1 : 5);
    // (one at a time during a scroll, so new covers still arrive)
    while (jobs.length && performance.now() < end) { try { jobs.shift()(); } catch (e) { console.warn('[orbit]', e); } }
    if (jobs.length) setTimeout(work, busy ? 100 : 12); else working = false;
  };
  window.OrbitLater = f => { jobs.push(f); if (!working) { working = true; setTimeout(work, 0); } };
  window.OrbitPix = {
    src: url => (/^https:\/\//.test(url) ? `net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 15 }))}` : url),
    load: url => new Promise(res => { const im = new Image(); im.onload = () => im.decode().then(() => res(im), () => res(im)); im.onerror = () => res(null); im.src = window.OrbitPix.src(url); }),
    square: (g, im, n) => { const z = Math.min(im.width, im.height); g.drawImage(im, (im.width - z) / 2, (im.height - z) / 2, z, z, 0, 0, n, n); },
  };

  // ---- shared pieces
  const at = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  const glyph = (ic, cls = '') => `<span class="studio-glyph ${cls}">${icon(ic)}</span>`;
  const plCover = p => plArt(p) || glyph('music');
  const namesOf = list => { const n = [...new Set(list.flatMap(t => (t.artists || []).map(a => a && a.name).filter(Boolean)))]; return n.slice(0, 3).join(', ') + (n.length > 3 ? ' and more' : ''); };
  const more = x => `<button type="button" class="hn-more" data-hnmore="${esc(x)}" aria-label="More options" title="More options">${icon('more')}</button>`;
  const playBtn = (ref, name) => `<button type="button" class="hn-play" data-play="${ref}" aria-label="Play ${esc(name)}" title="Play">${icon('play')}</button>`;
  // one thing on Home, whatever it is: { attrs, art, title, sub, subHtml, play, menu, round, tint, arts }
  function model(recentAll, feed) {
    const recent = recentAll.filter(t => !hiddenHome.has(t.id)), rk = reg(recent, { home: true, from: ['Home', 'Recently played'] });
    const songs = (list, from, key = reg(list, { home: true, from })) => list.map((t, i) => ({ kind: 'song', t, ref: `${key}:${i}`, attrs: { 'data-play': `${key}:${i}` }, art: img(t.art), pic: t.art, title: t.title, sub: artistLine(t), subHtml: artistLinks(t), play: `${key}:${i}`, menu: `s|${key}:${i}` }));
    const artists = [], seen = new Set();
    for (const t of recent) for (const a of t.artists || []) if (a && a.id && a.name && !seen.has(a.id)) { seen.add(a.id); artists.push({ kind: 'artist', attrs: { 'data-go': 'artist', 'data-arg': a.id, 'data-pic': a.name }, art: img(t.art), pic: t.art, title: a.name, sub: 'Artist', round: true, menu: `artist|${a.id}|${a.name}` }); }
    const pls = playlists.map(p => ({ kind: 'playlist', attrs: { 'data-go': 'playlist', 'data-arg': p.id }, art: plCover(p), pic: (p.cover && safeImg(p.cover)) || (p.arts || [])[0], arts: p.arts || [], title: p.name, sub: 'Playlist · ' + plural(p.count || 0, 'song'), menu: `playlist|${p.id}|${p.name}` }));
    const likedTile = { kind: 'liked', attrs: { 'data-go': 'liked' }, art: glyph('heartOn', 'liked'), title: 'Liked songs', sub: 'Playlist · ' + plural(liked.size, 'song'), menu: 'liked||Liked songs' };
    const shelves = ((feed && feed.shelves) || []).map(s => (s.kind === 'tracks' ? { ...s, items: (s.items || []).filter(t => !hiddenHome.has(t.id)) } : s)), S = id => shelves.find(s => s.id === id);
    const tracks = id => { const s = S(id); return s ? { title: s.title, items: songs(s.items || [], ['Home', s.title]) } : null; };
    const mixes = ((S('mixes') || {}).items || []).map(m => { const ref = reg(m.tracks || [], { from: ['mix', m.title] }) + ':0'; return { kind: 'mix', attrs: { 'data-play': ref, 'data-mix': '' }, art: img(m.art), pic: m.art, arts: (m.tracks || []).map(t => t.art), title: m.title, sub: 'With ' + namesOf((m.tracks || []).slice(1)), play: ref, menu: `mix|${ref}|${m.title}` }; });
    const albums = S('newFromArtists') ? { title: S('newFromArtists').title, items: S('newFromArtists').items.map(a => ({ kind: 'album', attrs: { 'data-go': 'album', 'data-arg': a.id }, art: img(a.art), pic: a.art, title: a.title, sub: a.subtitle, menu: `album|${a.id}|${a.title}` })) } : null;
    const charts = S('charts') ? { title: S('charts').title, items: S('charts').items.map(p => ({ kind: 'chart', attrs: { 'data-go': 'chart', 'data-arg': p.id, 'data-title': p.title }, art: img(p.art), pic: p.art, title: p.title, sub: 'Chart', menu: `chart|${p.id}|${p.title}` })) } : null;
    const known = new Set(['mixes', 'discover', 'newFromArtists', 'newsMine', 'trending', 'charts', 'because', 'news']);
    const quick = [likedTile, ...pls.slice(0, 3), ...artists.slice(0, 4)];
    for (const p of pls.slice(3)) if (quick.length < 8) quick.push(p);
    const rs = songs(recent, null, rk); for (const s of rs) if (quick.length < 8) quick.push(s);
    return { feed, recent: rs, artists, playlists: pls, quick, mixes, discover: tracks('discover'), albums, trending: tracks('trending'), charts, because: tracks('because'), newsMine: S('newsMine'), news: S('news'), other: shelves.filter(s => !known.has(s.id)) };
  }
  const tile = x => `<div class="hn-tile"><button type="button" class="hn-hit"${at(x.attrs)} title="${esc(x.title)}"><span class="hn-tart">${x.art}</span><b>${esc(x.title)}</b></button>${more(x.menu)}</div>`;
  const card = x => `<div class="hn-card${x.round ? ' round' : ''}"${x.t ? ` data-song="${esc(x.t.id)}"` : ''}><div class="hn-art"><button type="button" class="hn-hit"${at(x.attrs)} aria-label="${esc(x.title)}, ${esc(x.sub)}">${x.art}</button>${x.play ? playBtn(x.play, x.title) : ''}${more(x.menu)}</div><b title="${esc(x.title)}">${esc(x.title)}</b><small>${x.subHtml || esc(x.sub)}</small></div>`;
  const row = (x, n) => `<div class="hn-row"${x.t ? ` data-song="${esc(x.t.id)}"` : ''}><button type="button" class="hn-hit"${at(x.attrs)} aria-label="Play ${esc(x.title)} by ${esc(x.sub)}"></button>${n ? `<i class="hn-n">${n}</i>` : ''}<span class="hn-rart">${x.art}<i class="hn-ri">${icon('play')}</i></span><span class="hn-rt"><b>${esc(x.title)}</b><small>${x.subHtml || esc(x.sub)}</small></span>${more(x.menu)}</div>`;
  const head = (title, tools = '') => `<div class="hn-head"><h2>${esc(title)}</h2>${tools}</div>`;
  const shelfTools = `<span class="hn-tools"><button type="button" class="hn-all" data-hnall>Show all</button><button type="button" class="hn-arrow" data-hnstep="-1" aria-label="Scroll back">${icon('back')}</button><button type="button" class="hn-arrow fwd" data-hnstep="1" aria-label="Scroll forward">${icon('back')}</button></span>`;
  const shelf = (title, items, hk = 'all', lead = '') => (items && items.length ? `<section class="hn-sec hn-shelf" data-hk="${hk}">${head(title, shelfTools)}<div class="hn-track">${lead}${items.map(card).join('')}</div></section>` : '');
  const rows = (title, items, hk, cls = '', nums = false, foot = '') => (items && items.length ? `<section class="hn-sec ${cls}" data-hk="${hk}">${head(title)}<div class="hn-rows">${items.map((x, i) => row(x, nums ? i + 1 : 0)).join('')}</div>${foot}</section>` : '');
  function newsHtml(m) {
    const mine = ((m.newsMine && m.newsMine.items) || []).slice(0, 6), all = ((m.news && m.news.items) || []).slice(0, 6);
    if (!mine.length && !all.length) return '';
    const item = (n, big) => `<button type="button" class="hn-news${big ? ' big' : ''}" data-link="${esc(n.link)}">${safeImg(n.image) ? img(n.image) : ''}<span><b>${esc(n.title)}</b><small>${esc(n.source || '')}</small></span></button>`;
    const block = (title, list) => { if (!list.length) return ''; const lead = list.find(n => safeImg(n.image)), rest = list.filter(n => n !== lead); return `<div class="hn-newsb">${head(title)}${lead ? item(lead, true) : ''}${rest.map(n => item(n)).join('')}</div>`; };
    return `<section class="hn-sec hn-newsw" data-hk="all">${block(m.newsMine ? m.newsMine.title : '', mine)}${block(m.news ? m.news.title : '', all)}</section>`;
  }
  // the big cards that keep going: every mix, playlist, chart, new album and song list in turn; the covers move on hover
  function bigItems(m) {
    const list = s => (s && s.items.length ? [{ kind: 'list', attrs: { 'data-play': s.items[0].ref }, art: s.items[0].art, pic: s.items[0].pic, arts: s.items.map(x => x.pic), title: s.title, sub: 'With ' + namesOf(s.items.map(x => x.t)), play: s.items[0].ref, menu: `mix|${s.items[0].ref}|${s.title}` }] : []);
    const groups = [m.mixes, m.playlists, (m.charts || { items: [] }).items, (m.albums || { items: [] }).items, [...list(m.because), ...list(m.discover)]], out = [];
    for (let i = 0; groups.some(g => i < g.length); i++) for (const g of groups) if (i < g.length) out.push(g[i]);
    return out;
  }
  const bigCard = x => { const hk = x.kind === 'mix' ? 'mixes' : x.kind === 'album' ? 'new' : 'all'; let pics = [...new Set([x.pic, ...(x.arts || [])].map(a => safeImg(a)).filter(Boolean))].slice(0, 4); while (pics.length > 1 && pics.length < 4) pics = [...pics, ...pics].slice(0, 4);
    return `<div class="hn-big" data-hk="${hk}"><button type="button" class="hn-hit"${at(x.attrs)} aria-label="${esc(x.title)}, ${esc(x.sub)}"></button><span class="hn-bigart" style="--n:${pics.length}">${pics.map((p, i) => `<img src="${esc(p)}" alt="" loading="lazy" decoding="async" style="--i:${i}">`).join('')}</span><span class="hn-bigt"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span>${x.play ? playBtn(x.play, x.title) : ''}${more(x.menu)}</div>`; };
  const bigs = m => { const l = bigItems(m); return l.length ? `<section class="hn-sec hn-bigs" data-hk="all mixes new">${l.map(bigCard).join('')}</section>` : ''; };
  const others = m => m.other.map(s => `<div class="hn-sec" data-hk="all">${homeShelf(s)}</div>`).join('');

  // ---- what home-looks.js and home-term.js build from; home-term.js sets N.draw
  N.kit = { model, tile, card, row, head, shelf, rows, newsHtml, bigs, bigItems, others, at, more, playBtn, glyph, still, onSong: fn => { live = fn; } };

  // ---- menus: ⋯ on everything, and right click anywhere on it
  const FETCH = { album: id => call('album', id).then(a => a.tracks), chart: id => call('playlistTracks', id), playlist: id => call('playlist', +id).then(p => p.tracks), liked: () => call('likes'), artist: id => call('artist', id).then(a => a.songs) };
  function openMenu(key) {
    const [kind, id, ...rest] = key.split('|'), title = rest.join('|');
    if (kind === 's') return songMenu(id);
    const get = async () => (kind === 'mix' ? fromRef(id).tracks : (await FETCH[kind](id)) || []);
    sheet(`<div class="sheet-title">${esc(title)}</div>`, [mi('Play', 'play', 'play'), mi('Play next', 'next', 'playNext'), mi('Add to queue', 'queue', 'queue'), ...(kind === 'mix' ? [] : [SEP, mi('Open', 'open', 'fill')])], async act => {
      if (!act) return; if (act === 'open') return go(kind, id || undefined, title);
      try { const list = await get(); if (!list.length) return toast('Nothing to play here yet.');
        if (act === 'play') return play(list, 0); const some = list.slice(0, 100);
        if (act === 'next') { [...some].reverse().forEach(t => send('playNext', { track: t })); toast(`${plural(some.length, 'song')} play next`); } else { some.forEach(t => send('addToQueue', { track: t })); toast(`Added ${plural(some.length, 'song')} to the queue`); } } catch (e) { toast(e.message); }
    }, 'float');
  }
  N.openMenu = openMenu;
  function mark(root) { const id = current() && current().id; root.querySelectorAll('[data-song]').forEach(x => x.classList.toggle('now', !!id && x.dataset.song === id)); }

  // ---- the page itself: called where OrbitStudio.home was
  function home(body) {
    body.classList.add('hn-page'); body.classList.remove('sh-home');
    const chips = [['all', 'All'], ['mixes', 'Mixes'], ['new', 'New to you'], ['offline', 'Offline']];
    body.innerHTML = `<div class="hn v-e v-g"><div class="hn-chips" role="group" aria-label="Show">${chips.map(([k, l]) => `<button type="button" data-hf="${k}">${l}</button>`).join('')}</div><div class="hn-feed"></div><div class="hn-off" hidden></div></div>`;
    const wrap = body.firstChild, feedEl = $('.hn-feed', body), offEl = $('.hn-off', body); let recent = [], feed = null;
    const apply = () => {
      wrap.dataset.filter = filter;
      body.querySelectorAll('[data-hf]').forEach(c => { const on = c.dataset.hf === filter; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
      feedEl.hidden = filter === 'offline'; offEl.hidden = filter !== 'offline';
      feedEl.querySelectorAll('[data-hk]').forEach(x => { x.hidden = !(filter === 'all' || x.dataset.hk.split(' ').includes(filter)); });
      if (filter === 'offline') call('offlineTracks').then(list => { offEl.innerHTML = list.length ? `${head('On this PC')}${tlist(list, { from: ['Home', 'Offline'] })}` : '<p class="hint">Nothing downloaded yet.</p>'; markPlaying(true); }).catch(e => { offEl.innerHTML = errBox(e.message); });
    };
    $('.hn-chips', body).onclick = e => { const c = e.target.closest('[data-hf]'); if (!c) return; filter = filter === c.dataset.hf ? 'all' : c.dataset.hf; apply(); const sc = body.closest('.screen'); if (sc) sc.scrollTop = 0; };
    const draw = () => {
      live = null; const m = model(recent, feed);
      N.draw(feedEl, m);
      feedEl.querySelectorAll('[data-pic]').length && pics(feedEl); mark(feedEl); apply(); markShown();
    };
    N.redraw = () => { if (body.isConnected && feedEl.childElementCount) draw(); };
    feedEl.addEventListener('click', e => {
      const mo = e.target.closest('[data-hnmore]'); if (mo) { e.stopPropagation(); return openMenu(mo.dataset.hnmore); }
      const st = e.target.closest('[data-hnstep]'); if (st) { const t = $('.hn-track', st.closest('.hn-shelf')); t.scrollBy({ left: t.clientWidth * .85 * +st.dataset.hnstep, behavior: still.matches ? 'instant' : 'smooth' }); }
      const al = e.target.closest('[data-hnall]'); if (al) { const s = al.closest('.hn-shelf'), o = s.classList.toggle('open'); al.textContent = o ? 'Show less' : 'Show all'; }
    }, true);
    feedEl.addEventListener('contextmenu', e => { const host = e.target.closest('.hn-tile,.hn-card,.hn-row,.hn-big,.hn-slv,.nx'); if (!host) return; e.preventDefault(); e.menu = true; const k = host.matches('.hn-slv') ? 's|' + host.dataset.play : host.querySelector('[data-hnmore]')?.dataset.hnmore; if (k) openMenu(k); });
    load(feedEl, async () => {
      recent = await call('recent', 40).catch(() => []); feed = await call('homeFeedCached').catch(() => null); draw();
      try { const f = await call('homeFeedRefresh', false); if (f !== feed) { feed = f; draw(); } } catch (e) { if (!feed) throw e; }
    });
    return true;
  }
  const pics = root => { if (!window.OrbitMeta) return; [...root.querySelectorAll('[data-pic]')].slice(0, 16).forEach(el => { const n = el.dataset.pic; el.removeAttribute('data-pic'); window.OrbitMeta.artistInfo(n).then(i => { const p = i && (i.thumb || i.wide || i.fan), im = p && el.isConnected && el.querySelector('img'); if (im && safeImg(p)) im.src = safeImg(p); }).catch(() => {}); }); };

  const O = window.OrbitStudio, oldSync = O.sync;
  let lastId;
  const rawCall = window.orbitLocal.call;
  window.orbitLocal.call = async (name, args) => { const out = await rawCall.call(window.orbitLocal, name, args); if (name === 'hideOnHome') setTimeout(() => N.redraw?.(), 0); return out; };
  window.OrbitStudio = Object.assign(Object.create(O), {
    // a song hidden (or put back) from its menu: every place it stood on Home follows
    home,
    sync: (s, t) => { oldSync(s, t); live?.(); const id = t && t.id; if (id !== lastId) { lastId = id; document.querySelectorAll('.hn').forEach(mark); } },
  });
})();
