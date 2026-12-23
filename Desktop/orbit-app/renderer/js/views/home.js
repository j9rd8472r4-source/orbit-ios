'use strict';
// Home screen: a news spotlight banner (one story, changed every few hours), quick access to recent songs, chips, and shelves
// built from your history (local, instant) plus the online feed (main/home.js), cached then refreshed. Works offline: the
// saved feed and your own library still show. Every item, the banner and every section has a hover "⋯" menu with Hide.

// Same song uploaded twice (two ids) should show once.
function uniqueSongs(list) {
  const seen = new Set();
  return list.filter(t => { const k = `${t.title}|${artistNames(t)}`.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
const feedSignature = f => (f ? f.shelves.map(s => `${s.id}:${s.items.map(i => i.id || i.link).join(',')}`).join('|') : '');
const QUICK = 6;               // recent songs shown as quick-access tiles
const dotsBtn = (cls, label) => `<button class="more-btn ${cls}" data-more aria-label="${esc(label)}">${icon('more')}</button>`;

// The banner story: one per `hoursPerStory` hours (not a slideshow). Chosen from stories that have an HD picture, ones about
// your artists first (never one you hid); the choice is remembered so it stays the same across restarts until the next block.
async function pickSpotlight(feed) {
  if (!feed || !feature('news')) return null;
  const pick = id => (feed.shelves.find(s => s.id === id) || { items: [] }).items;
  const seen = new Set();
  const stories = [...pick('newsMine').map(i => ({ ...i, about: (i.matched || [])[0] })), ...pick('news')]
    .filter(i => i.image && !isHidden('news', i) && !seen.has(i.link) && seen.add(i.link));
  if (!stories.length) return null;
  const slot = Math.floor(Date.now() / (CONFIG.home.spotlight.hoursPerStory * 3600e3));
  const saved = S.prefs.spotlight;
  const same = saved && saved.slot === slot && stories.find(s => s.link === saved.link);
  if (same) return same;
  const story = stories[slot % stories.length];
  S.prefs.spotlight = { slot, link: story.link };
  C('setPref', 'spotlight', S.prefs.spotlight);
  return story;
}

// What the "⋯" on a story offers (banner and news tiles).
const storyMenu = (e, s) => menu(e.clientX, e.clientY, [
  { label: 'Read story', run: () => C('openExternal', s.link).catch(() => toast("Couldn't open that link")) },
  { label: 'Copy link', run: () => C('copyLink', s.link).then(() => toast('Link copied')).catch(() => toast("Couldn't copy the link")) },
  '-', { label: 'Hide this story', run: () => hideOnHome('items', homeKey('news', s), 'this story') },
]);

// The banner: the story's picture on the left, headline, summary and "Read story" on the right (opens in the browser).
function showSpotlight(s) {
  const kind = `${s.about ? `About ${s.about}` : 'In the news'} · ${s.source}${s.at ? ` · ${timeAgo(s.at)}` : ''}`;
  $('#h-hero').innerHTML = `<div class="spot ambient spot-fade" id="spot" ${ambient(s.image)}>
    <div class="spot-img-box"><img src="${esc(s.image)}" alt=""></div>
    <div class="spot-body">
      <div class="spot-kind">${esc(kind)}</div>
      <h2 class="spot-title">${esc(s.title)}</h2>
      ${s.summary ? `<p class="spot-sum">${esc(s.summary)}</p>` : ''}
      <div class="spot-actions"><button class="btn primary" id="spot-read">Read story</button></div>
    </div>${dotsBtn('spot-more', 'Story options')}</div>`;
  const spot = $('#spot');
  spot.onclick = e => { if (e.target.closest('[data-more]')) { e.stopPropagation(); return storyMenu(e, s); } C('openExternal', s.link).catch(() => toast("Couldn't open that link")); };
  spot.oncontextmenu = e => { e.preventDefault(); storyMenu(e, s); };
}

// Fallback banner when there is no story (offline, or news switched off): pick up where you left off.
function continueBanner(recent) {
  if (!recent.length) {
    $('#h-hero').innerHTML = `<div class="hero-banner empty-hero"><div class="hb-text"><div class="hb-kind">${esc(CONFIG.brand.name)}</div>
      <h2 class="hb-title">${esc(CONFIG.text.homeEmpty)}</h2><button class="btn primary" id="h-go">Search music</button></div></div>`;
    $('#h-go').onclick = () => go('search');
    return;
  }
  const featured = recent[0];
  $('#h-hero').innerHTML = `<div class="hero-banner ambient" id="h-feature" ${ambient(featured.art)}>
    <div class="hb-text"><div class="hb-kind">Pick up where you left off</div>
      <h2 class="hb-title">${esc(featured.title)}</h2>
      <div class="hb-sub">${esc(artistNames(featured))}</div>
      <div class="hb-actions"><button class="big-play" id="h-feature-play" aria-label="Play ${esc(featured.title)}">${icon('play')}</button></div></div>
    ${safeImg(featured.art) ? `<img class="hb-art" src="${esc(safeImg(featured.art))}" alt="">` : ''}</div>`;
  $('#h-feature-play').onclick = () => playContext(recent, 0);
  $('#h-feature').onclick = e => { if (!e.target.closest('#h-feature-play')) go('search', featured.title); };
}

VIEWS.home = async function (_, alive) {
  const hour = new Date().getHours();
  const greeting = CONFIG.text.greeting[hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'];
  const chips = [[CONFIG.text.homeChipAll || 'All', 'all'], ['For you', 'you'], ['New', 'new'], ['News', 'news']];
  main.innerHTML = `<div id="h-hero"><div class="skeleton spot-skeleton"></div></div>
    <div class="h-head"><h1>${esc(greeting)}</h1><div class="h-stamp"><span id="h-stamp" class="sub"></span><button class="btn small" id="h-refresh">Refresh</button></div></div>
    <div class="chips h-chips" id="h-chips">${chips.map(([c, g], i) => `<button class="chip ${i ? '' : 'on'}" data-group="${g}">${esc(c)}</button>`).join('')}</div>
    <div class="quick-grid" id="h-quick"></div>
    <div id="h-shelves"></div>`;

  let group = 'all', feed = null, shelves = [], offline = false;   // `shelves` = what is on screen, in order
  let recent = [];
  const shownRecent = () => recent.filter(t => !isHidden('tracks', t));   // your recent songs minus anything you hid
  const applyGroup = () => {
    document.querySelectorAll('#h-shelves .shelf').forEach(s => { s.hidden = group !== 'all' && s.dataset.group !== group; });
    document.querySelectorAll('#h-chips .chip').forEach(c => c.classList.toggle('on', c.dataset.group === group));
    $('#h-quick').hidden = group === 'new' || group === 'news' || !$('#h-quick').children.length;
  };
  $('#h-chips').onclick = e => { const c = e.target.closest('[data-group]'); if (c) { group = c.dataset.group; applyGroup(); } };

  // Menu for a song tile (quick access or a songs shelf): the usual song options plus Hide.
  const songMenu = (e, t) => trackMenu(e, t, { extra: ['-', { label: 'Hide from Home', run: () => hideOnHome('items', homeKey('tracks', t), t.title) }] });

  // quick access: your latest songs as compact tiles (click = play from there)
  const drawQuick = () => {
    const list = shownRecent();
    $('#h-quick').innerHTML = list.slice(0, QUICK).map((t, i) => `<div class="quick-item" data-i="${i}" data-id="${esc(t.id)}">
      ${safeImg(t.art) ? `<img src="${esc(safeImg(t.art))}" alt="" loading="lazy">` : '<div class="noart"></div>'}<span class="ellipsis">${esc(t.title)}</span>${EQ}
      <button class="tile-play" aria-label="Play ${esc(t.title)}">${icon('play')}</button>${dotsBtn('quick-more', `Options for ${t.title}`)}</div>`).join('');
    hydrateIcons($('#h-quick')); highlightPlaying(); applyGroup();
  };
  $('#h-quick').onclick = e => {
    const q = e.target.closest('.quick-item'); if (!q) return;
    const list = shownRecent();
    if (e.target.closest('[data-more]')) return songMenu(e, list[+q.dataset.i]);
    playContext(list, +q.dataset.i);
  };
  $('#h-quick').oncontextmenu = e => { const q = e.target.closest('.quick-item'); if (q) { e.preventDefault(); songMenu(e, shownRecent()[+q.dataset.i]); } };

  recent = uniqueSongs(await C('recent', 24)).slice(0, 18);
  if (!alive()) return;
  drawQuick();

  // The banner: the news story of the moment, or "pick up where you left off" if there is none.
  const renderHero = async () => {
    const story = await pickSpotlight(feed);
    if (!alive()) return;
    if (story) showSpotlight(story); else continueBanner(shownRecent());
  };
  const stamp = () => {
    $('#h-stamp').textContent = !feed ? '' : offline ? `Offline · showing Home from ${timeAgo(feed.generatedAt)}` : `Updated ${timeAgo(feed.generatedAt)}`;
  };

  // Draws every shelf: older recent plays first, then the online feed (news hidden if switched off in Settings).
  // Anything you hid, and whole sections you hid, are left out.
  const draw = () => {
    const rec = shownRecent();
    const online = (feed ? feed.shelves : [])
      .filter(s => s.kind !== 'news' || feature('news'))
      .map(s => ({ ...s, items: s.items.filter(i => !isHidden(s.kind, i)) }));
    shelves = [
      ...(rec.length > QUICK ? [{ id: 'recent', title: 'Recently played', group: 'you', kind: 'tracks', items: rec.slice(QUICK) }] : []),
      ...online,
    ].filter(s => s.items.length && !homeHidden.shelves.has(s.id));
    $('#h-shelves').innerHTML = shelves.map(shelfHtml).join('') || (feed ? '<div class="empty">Nothing to show. Everything is hidden. You can show it again in Settings.</div>' : '<div class="empty">Loading what\'s new…</div>');
    hydrateIcons($('#h-shelves')); applyGroup(); highlightPlaying(); stamp();
    warm();
  };
  // Songs you're likely to click next (the top of each songs shelf, the first song of each mix) get resolved quietly in the
  // background, so clicking them starts at once. The main process caps and throttles this (streaming.warmTracks).
  const warm = () => {
    if (!feed || !navigator.onLine || !CONFIG.streaming.warmTracks) return;
    const picks = shelves.flatMap(s => s.kind === 'tracks' && s.id !== 'recent' ? s.items.slice(0, 3)
      : s.kind === 'mixes' ? s.items.slice(0, 2).map(m => (m.tracks || [])[0]).filter(Boolean) : []);
    if (picks.length) C('warm', picks.slice(0, CONFIG.streaming.warmTracks));
  };
  // Used by hidden.js after a hide / undo / restore: redraw everything without reloading the screen (keeps your scroll position).
  S.homeRedraw = () => { drawQuick(); draw(); renderHero(); };

  // Click / right-click on a tile or a section header: the "⋯" menu, or the tile's own action.
  $('#h-shelves').onclick = e => shelfClick(e, shelves, songMenu);
  // Hovering a song tile for a moment is a strong hint it will be clicked: resolve it ahead of time (same as rows in song lists).
  let hoverTimer;
  $('#h-shelves').onmouseover = e => {
    const tile = e.target.closest('.tile'), s = tile && shelves[+tile.closest('.shelf').dataset.i];
    if (!s || s.kind !== 'tracks' || tile.dataset.pre) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { tile.dataset.pre = 1; C('prefetch', [s.items[+tile.dataset.i]]); }, CONFIG.search.hoverPrefetchMs);
  };
  $('#h-shelves').oncontextmenu = e => {
    if (e.target.closest('.tile')) { e.preventDefault(); shelfClick(e, shelves, songMenu, true); }
    else if (e.target.closest('.shelf-head')) { e.preventDefault(); shelfMenu(e, shelves[+e.target.closest('.shelf').dataset.i]); }
  };

  const refresh = async force => {
    if (!navigator.onLine) {                      // no connection: don't wait for timeouts, keep what is on screen
      offline = true; stamp();
      if (!feed) { continueBanner(shownRecent()); $('#h-shelves').innerHTML = `<div class="empty">You're offline, so there's nothing new to show yet. Your library, playlists and recent songs still work. Home will update by itself when you're back online.</div>`; }
      return;
    }
    $('#h-refresh').disabled = true; $('#h-refresh').textContent = force ? 'Refreshing…' : 'Refresh';
    try {
      const f = await C('homeFeedRefresh', !!force);
      if (!alive()) return;
      offline = false;
      const changed = feedSignature(f) !== feedSignature(feed);
      feed = f; preloadAll(f);
      if (changed) { draw(); renderHero(); } else { stamp(); if (!$('#spot') && !$('#h-feature')) renderHero(); }
    } catch (e) {
      if (!alive()) return;
      offline = true; stamp();                    // the saved feed (if any) stays on screen untouched
      if (!feed) {
        continueBanner(shownRecent());
        $('#h-shelves').innerHTML = `<div class="empty">Couldn't load what's new${/offline/i.test(errText(e)) ? ' (no connection)' : ` (${esc(errText(e))})`}. Your library still works.<br><br><button class="btn" id="h-retry">Try again</button></div>`;
        $('#h-retry').onclick = () => refresh(true);
      } else if (force) toast("Couldn't refresh. You may be offline.");
    }
    if (alive()) { $('#h-refresh').disabled = false; $('#h-refresh').textContent = 'Refresh'; }
  };
  $('#h-refresh').onclick = () => refresh(true);

  feed = await C('homeFeedCached');     // instant: last feed, even if old (and the only thing available offline)
  if (!alive()) return;
  draw();
  if (feed || !feature('news')) renderHero();   // otherwise a skeleton stays until the first feed (or the offline notice) arrives
  refresh(false);                               // then update in the background (skipped if the feed is fresh)
};

// Connection changes: say so, and bring Home up to date by itself when the connection comes back.
addEventListener('offline', () => toast("You're offline. Your library still works; streaming and news need a connection.", 4500));
addEventListener('online', () => { toast("Back online"); if (S.view && S.view.name === 'home') go('home'); });

// One shelf: a title, "Show all" where a full list makes sense, a hover "⋯" for the section, and a row of tiles.
function shelfHtml(s, i) {
  const tile = (x, j) => {
    if (s.kind === 'news') {
      return `<div class="tile news" data-i="${j}"><div class="tile-art news-art">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy">` : `<div class="news-fallback"><span>${esc(x.source)}</span></div>`}${dotsBtn('', `Options for ${x.title}`)}</div>
        <div class="t news-title">${esc(x.title)}</div><div class="sub ellipsis">${esc(x.subtitle || `${x.source} · ${timeAgo(x.at)}`)}</div></div>`;
    }
    const sub = s.kind === 'tracks' ? artistNames(x) : (x.subtitle || '');
    const art = x.art;
    return `<div class="tile" data-i="${j}"${s.kind === 'tracks' ? ` data-id="${esc(x.id)}"` : ''}><div class="tile-art">${safeImg(art) ? `<img src="${esc(safeImg(art))}" alt="" loading="lazy">` : '<div class="noart"></div>'}
      ${s.kind === 'tracks' ? EQ : ''}${s.kind === 'albums' ? '' : `<button class="tile-play" aria-label="Play ${esc(x.title)}">${icon('play')}</button>`}${dotsBtn('', `Options for ${x.title}`)}</div>
      <div class="t ellipsis">${esc(x.title)}</div><div class="sub ellipsis">${esc(sub)}</div></div>`;
  };
  const all = s.kind === 'tracks' ? `<button class="shelf-all" data-all>Show all ${icon('arrowRight')}</button>` : '';
  return `<section class="shelf" data-i="${i}" data-group="${s.group}" data-kind="${s.kind}">
    <div class="shelf-head"><h2>${esc(s.title)}</h2><span class="shelf-tools">${all}<button class="icon-btn shelf-more" data-shelf-more aria-label="Options for ${esc(s.title)}">${icon('more')}</button></span></div>
    <div class="shelf-row">${s.items.map(tile).join('')}</div></section>`;
}

// The "⋯" menu for a tile on Home, by kind of shelf. Songs get the full song menu (+ Hide); the rest get what makes sense for them.
function tileMenu(e, s, x, songMenu) {
  const hide = { label: s.kind === 'news' ? 'Hide this story' : 'Hide from Home', run: () => hideOnHome('items', homeKey(s.kind, x), x.title) };
  if (s.kind === 'tracks') return songMenu(e, x);
  const own = [];
  if (s.kind === 'mixes') own.push({ label: 'Play mix', run: () => playContext(x.tracks, 0) }, { label: 'Add mix to queue', run: () => queueAll(x.tracks) });
  else if (s.kind === 'albums') own.push({ label: 'Open album', run: () => go('album', x.id) },
    { label: 'Play album', run: async () => { const a = await C('album', x.id); if (a.tracks.length) playContext(a.tracks, 0); } },
    { label: 'Add album to queue', run: async () => queueAll((await C('album', x.id)).tracks) });
  else if (s.kind === 'playlists') own.push({ label: 'Play', run: () => playChart(x) });
  else if (s.kind === 'news') return storyMenu(e, x);
  menu(e.clientX, e.clientY, [...own, '-', hide]);
}
async function playChart(x) {
  toast(`Loading ${x.title}…`);
  try { const tr = await C('playlistTracks', x.id); if (tr.length) playContext(tr, 0); else toast('That chart is empty right now'); }
  catch (err) { toast(!navigator.onLine ? "You're offline" : `Couldn't load ${x.title}`); }
}

// Options for a whole section (the ⋯ on its title, or right-click on the title).
function shelfMenu(e, s) {
  menu(e.clientX, e.clientY, [
    ...(s.kind === 'tracks' ? [{ label: 'Play all', run: () => playContext(s.items, 0) }, { label: 'Add all to queue', run: () => queueAll(s.items) },
      { label: 'Show all', run: () => { S.showAll = { title: s.title, items: s.items }; go('shelf'); } }, '-'] : []),
    { label: 'Hide this section', run: () => hideOnHome('shelves', s.id, s.title) },
  ]);
}

// Click on a tile or a section header: the options menu, or the tile's own action. `asMenu` = right-click: always the menu.
function shelfClick(e, shelves, songMenu, asMenu = false) {
  const sec = e.target.closest('.shelf'); if (!sec) return;
  const s = shelves[+sec.dataset.i];
  if (e.target.closest('[data-shelf-more]')) return shelfMenu(e, s);
  if (e.target.closest('[data-all]')) { S.showAll = { title: s.title, items: s.items }; return go('shelf'); }
  const tile = e.target.closest('.tile'); if (!tile) return;
  const j = +tile.dataset.i, x = s.items[j];
  if (asMenu || e.target.closest('[data-more]')) return tileMenu(e, s, x, songMenu);
  if (s.kind === 'tracks') playContext(s.items, j);
  else if (s.kind === 'mixes') playContext(x.tracks, 0);
  else if (s.kind === 'albums') go('album', x.id);
  else if (s.kind === 'news') C('openExternal', x.link).catch(() => toast("Couldn't open that link"));
  else if (s.kind === 'playlists') playChart(x);
}
