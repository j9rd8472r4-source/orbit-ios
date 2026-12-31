
'use strict';
// Orbit desktop Studio (4.3, folded into the project in 4.4, Spotify-like panel and player bar in 4.5): the Windows app's
// layout around the shared screens: a left sidebar (Discover, Search, Library, then Your Library: Liked songs and every
// playlist with its cover), a player bar at the bottom, and a right-hand panel that opens when you start playing
// something and can be hidden. The panel shows one of three things, picked from the player bar: Now playing (one
// scrolling page: the moving cover, the song, lyrics, About the artist, Next in queue), the Queue, or Connect.
// The bar's lyrics button opens the shared full player's lyrics view; the miniplayer is desktop/web/pip.html.
// 4.6: Spotify-like Home (OrbitStudio.home, called by web/app.js HomeScreen on the desktop: chips, 8 quick tiles,
// card rows with Show all, round artists, then big two-column feature cards that keep going and move on hover), the
// sidebar is all Your Library (chips, search, sort), Home and Search sit in the header, and the panel's Expand opens
// the expanded Now playing view (the cover large on its own colour).
// Loaded last by desktop/shell.js.
(() => {
  if (!window.orbitDesktopApp) return;
  const root = document.documentElement;
  const D = window.orbitDesktop;
  const key = 'orbit.desktop.studio.v1';
  const defaults = { inspector: true, panel: 'now', lyricsBig: false, libView: 'playlists', libSort: 'recent', railW: 320, panelW: 320 };
  const MIN_W = 216, MAX_W = 320;   // Your Library and the right panel, as Spotify's on the same screen
  const width = v => Number.isFinite(+v) ? Math.min(MAX_W, Math.max(MIN_W, Math.round(+v))) : MAX_W;
  const panels = { now: 'Now playing', queue: 'Queue', connect: 'Connect to a device' };
  const SORTS = { recent: 'Recents', alpha: 'Alphabetical', count: 'Most songs' };
  const clean = v => ({
    inspector: typeof v?.inspector === 'boolean' ? v.inspector : defaults.inspector,
    panel: Object.hasOwn(panels, v?.panel) ? v.panel : defaults.panel,
    lyricsBig: v?.lyricsBig === true,
    libView: v?.libView === 'artists' ? 'artists' : 'playlists',
    libSort: Object.hasOwn(SORTS, v?.libSort) ? v.libSort : 'recent',
    railW: width(v?.railW), panelW: width(v?.panelW)
  });
  // Desktop-only glyphs, added to the shared set (app.js's I) so icon() draws them.
  Object.assign(I, {
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    share: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1" fill="currentColor" stroke="none"/>',
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    unfull: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
    devices: '<rect x="3" y="4" width="13" height="10" rx="1.5"/><path d="M7 18h5"/><rect x="17.5" y="9" width="4" height="10" rx="1"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    sortList: '<path d="M4 6h16M4 12h11M4 18h6"/>',
    browse: '<path d="M5 9h14v10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M7 5h10M9.5 13.5h5"/>'
  });
  let prefs = defaults;
  try { prefs = clean(JSON.parse(localStorage.getItem(key))); } catch {}
  let active = false, narrowOpen = false, frame = null;
  let bigOpen = false, libQuery = '', libList = [], libArtists = null, homeRedraw = null;
  let playlistKey = '', trackKey = '', renderKey = '', lyricRows = [], activeLine = -1, peekKey = '';
  let lastState, track, scrub = false, draggingIndex = -1, queueShown = 40, mutedFrom = 0, pipOpen = false, pipKey = '';
  const medium = matchMedia('(min-width: 1200px)');
  const noMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const button = (action, glyph, text, label = text) =>
    '<button type="button" data-studio="' + action + '" aria-label="' + label + '" title="' + label + '">' +
      (glyph ? icon(glyph) : '') + (text ? '<span>' + text + '</span>' : '') + '</button>';
  const action = (cmd, glyph, label) =>
    '<button type="button" data-cmd="' + cmd + '" title="' + label + '" aria-label="' + label + '">' + icon(glyph) + '</button>';
  const shown = () => medium.matches ? prefs.inspector : narrowOpen;
  const playerOpen = () => $('#player').classList.contains('open');
  function save(change) {
    prefs = clean({ ...prefs, ...change });
    try { localStorage.setItem(key, JSON.stringify(prefs)); } catch {}
  }
  function mount() {
    frame = document.querySelector('#app');
    if (!frame || active) return;
    const old = $('#dock'), tabs = $('#tabs'), screens = $('#screens');
    if (!old || !tabs || !screens) return;
    // Header (like Spotify's): Orbit and Back on the left; Home and the search box in the middle; Listening stats and
    // Settings on the right. The phone's tab bar (#tabs) stays in the page, hidden, so switchTab keeps working.
    frame.insertAdjacentHTML('afterbegin', '<header class="studio-header">' +
      '<div class="studio-journal"><button type="button" class="studio-brand" data-tab="home" title="Home" aria-label="Orbit, go to Home"><i></i><strong>Orbit</strong></button>' + button('back','back','','Go back (Alt+Left)') + button('forward','back','','Go forward (Alt+Right)') +
      '<span id="studio-path">Discover</span></div>' +
      '<div class="studio-center"><button type="button" class="studio-home" data-tab="home" title="Home" aria-label="Home">' + icon('home') + '</button>' +
      '<div id="studio-search"><label class="studio-sbox">' + icon('search') + '<input type="text" placeholder="What do you want to play?" aria-label="Search (Ctrl+K)" autocomplete="off" spellcheck="false">' +
      '<kbd>Ctrl K</kbd><button type="button" class="studio-sclear" data-studio="sclear" aria-label="Clear search" hidden>' + icon('close') + '</button><i class="studio-sdiv"></i>' +
      '<button type="button" class="studio-browse" data-studio="browse" title="Browse" aria-label="Browse">' + icon('browse') + '</button></label><div class="studio-drop" role="listbox" hidden></div></div></div>' +
      '<div class="studio-header-end"><button type="button" class="studio-round" data-go="stats" title="Listening stats" aria-label="Listening stats">' + icon('stats') + '</button>' +
      '<button type="button" class="studio-round" data-go="settings" title="Settings" aria-label="Settings">' + icon('gear') + '</button></div></header>' +
      '<aside class="studio-rail" aria-label="Your Library"><div id="studio-nav" hidden></div>' +
      '<div class="studio-lib-head"><button type="button" class="studio-lib-title" data-tab="library" title="Open Library">' + icon('library') + '<span>Your Library</span></button>' +
      button('create','plus','Create','Create a playlist') + '</div>' +
      '<div class="studio-lib-chips" role="group" aria-label="Show">' +
      '<button type="button" data-studio="lib-view" data-view="playlists">Playlists</button><button type="button" data-studio="lib-view" data-view="artists">Artists</button></div>' +
      '<div class="studio-lib-tools"><label class="studio-lib-find">' + icon('search') + '<input type="search" placeholder="Search in Your Library" aria-label="Search in Your Library"></label>' +
      '<button type="button" data-studio="lib-sort" class="studio-lib-sort" title="Sort"><span></span>' + icon('sortList') + '</button></div>' +
      '<div class="studio-collection"><div id="studio-playlists"></div></div></aside>' +
      '<aside class="studio-inspector" aria-label="Side panel" hidden><div class="studio-inspector-head"><b class="studio-panel-title"></b>' +
      '<span class="studio-now-tools">' + button('np-more','more','','More options') + button('expand','expand','','Expand Now playing view') + '</span>' +
      button('hide','close','','Hide panel') + '</div><div class="studio-panel"></div></aside>' +
      '<section class="studio-np" aria-label="Now playing view" hidden></section>' +
      '<div class="studio-resize" data-edge="rail" role="separator" aria-orientation="vertical" aria-label="Resize Your Library"></div>' +
      '<div class="studio-resize" data-edge="panel" role="separator" aria-orientation="vertical" aria-label="Resize the side panel"></div>' +
      '<footer class="studio-transport" aria-label="Playback controls"><div class="studio-track">' +
      '<button class="studio-track-art" type="button" data-studio="stage" aria-label="Show or hide Now playing" title="Now playing"></button><div><b class="studio-current">Nothing playing</b><span class="studio-artist"></span></div><button type="button" class="studio-like" data-studio="like" hidden></button></div>' +
      '<div class="studio-control"><div class="studio-transport-buttons">' + action('shuffle','shuffle','Shuffle') +
      action('previous','prev','Previous') + action('toggle','play','Play or pause') + action('next','next','Next') + action('repeat','repeat','Repeat') +
      '</div><label class="studio-seek"><span class="studio-elapsed">0:00</span><input aria-label="Playback position" type="range" min="0" max="1000" value="0" disabled><span class="studio-length">0:00</span></label></div>' +
      '<div class="studio-utility">' + button('mic','mic','','Lyrics') + button('queue','queue','','Queue') +
      button('connect','devices','','Connect to a device') +
      '<span class="studio-volume">' + button('mute','sound','','Mute') + '<input aria-label="Volume" type="range" min="0" max="100"></span>' +
      button('pip','pip','','Open miniplayer') + button('full','full','','Full screen') + '</div></footer>');
    const nav = $('#studio-nav');
    nav.append(tabs);
    const volume = $('.studio-volume input');
    volume.value = Math.round((window.orbitDesktopPlayer?.volume ?? .8) * 100);
    const seek = $('.studio-seek input');
    seek.addEventListener('input', () => { scrub = true; updateSeek(+(seek.value) / 1000 * (lastState?.duration || 0)); });
    seek.addEventListener('change', () => {
      const seconds = Number(seek.value) / 1000 * (lastState?.duration || 0);
      scrub = false;
      if (lastState?.duration > 0) send('seek', { seconds });
    });
    seek.addEventListener('blur', () => { if (scrub) { scrub = false; updateSeek(lastState?.position || 0); } });
    volume.addEventListener('input', () => { window.orbitDesktopPlayer?.setVolume(+volume.value / 100); utilityState(); });
    bind(frame);
    // Going somewhere (a tab, a page, a card) closes the full player and the expanded Now playing view over the page.
    frame.addEventListener('click', e => {
      if (!e.target.closest('[data-tab],[data-go]')) return;
      if (playerOpen()) closePlayer();
      if (bigOpen && !e.target.closest('.studio-np')) closeBig();
    }, true);
    // Drag the inner edge of Your Library or the right panel to resize it (216-320px); double-click puts it back to 320.
    applyWidths();
    for (const h of frame.querySelectorAll('.studio-resize')) {
      const key = h.dataset.edge === 'rail' ? 'railW' : 'panelW';
      h.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault(); try { h.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ } h.classList.add('dragging'); root.classList.add('studio-resizing');
        const gap = 6, at = x => key === 'railW' ? x - gap * 1.5 : innerWidth - x - gap * 1.5;
        const move = ev => { prefs = { ...prefs, [key]: width(at(ev.clientX)) }; applyWidths(); };
        const up = () => { h.classList.remove('dragging'); root.classList.remove('studio-resizing'); h.removeEventListener('pointermove', move); save({}); };
        h.addEventListener('pointermove', move);
        h.addEventListener('pointerup', up, { once: true });
        h.addEventListener('lostpointercapture', up, { once: true });
      });
      h.addEventListener('dblclick', () => { save({ [key]: MAX_W }); applyWidths(); });
    }
    wireSearch();
    const find = $('.studio-lib-find input');
    find.addEventListener('input', () => { libQuery = find.value.trim().toLowerCase(); renderLib(); });
    medium.addEventListener('change', syncInspector);
    // Starting something new to play opens Now playing on the right (a wide window only); hiding it keeps it hidden until
    // the next time you pick something to play.
    window.addEventListener('orbit-play', () => { if (!medium.matches) return; save({ panel: 'now' }); queueShown = 40; renderKey = ''; showInspector(); });
    // The full player opens and closes from the shared screens too (its own close button), so watch it for the bar's state.
    new MutationObserver(() => { utilityState(); navChanged(); }).observe($('#player'), { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('fullscreenchange', utilityState);
    D.onPipCmd?.(c => { if (c === 'ready') { pipKey = ''; pipSend(); } else if (/^(toggle|next|previous)$/.test(c)) send(c); else if (c === 'like' && track) toggleLike(track).finally(() => paintLike()); });
    D.onPipClosed?.(() => { pipOpen = false; utilityState(); });
    // Capture desktop shortcuts without changing the playback bridge's existing keys.
    document.addEventListener('keydown', shortcut, true);
    old.classList.add('studio-retired'); // shared renderer still maintains its hidden mini-player.
    screens.setAttribute('aria-label', 'Music workspace');
    root.classList.add('studio');
    active = true;
    syncInspector();
    library(playlists);
    navChanged();
    sync(P, current());
  }
  function bind(el) {
    el.addEventListener('click', e => {
      const step = e.target.closest('[data-studio-shelf]');
      if (step) {
        const row = step.closest('.shelf')?.querySelector('.row-scroll');
        if (row) row.scrollBy({ left: row.clientWidth * .8 * Number(step.dataset.studioShelf), behavior: noMotion.matches ? 'instant' : 'smooth' });
        return;
      }
      const row = e.target.closest('[data-studio-jump]');
      if (row) { send('jump', { index: Number(row.dataset.studioJump) }); return; }
      const remove = e.target.closest('[data-studio-remove]');
      if (remove) { send('remove', { index: Number(remove.dataset.studioRemove) }); return; }
      const lyric = e.target.closest('[data-studio-lyric]');
      if (lyric && lyricRows[Number(lyric.dataset.studioLyric)]) {
        send('seek', { seconds: lyricRows[Number(lyric.dataset.studioLyric)].t });
        return;
      }
      const b = e.target.closest('[data-studio]');
      if (!b) return;
      const a = b.dataset.studio;
      if (a === 'back') { if (playerOpen()) closePlayer(); else if (bigOpen) closeBig(); else back(); }
      if (a === 'forward') forward();
      if (a === 'unbig') closeBig();
      if (a === 'browse') { closeDrop(); if (bigOpen) closeBig(); if (topIs('browse')) back(); else { if (playerOpen()) closePlayer(); push(BrowseScreen); } }
      if (a === 'sclear') { sInput().value = ''; sInput().focus(); renderDrop(); }
      if (a === 'search') focusSearch();
      if (a === 'create') newPlaylist();
      if (a === 'hide') closeInspector();
      if (a === 'now' || a === 'queue' || a === 'connect') togglePanel(a);
      if (a === 'mic') toggleLyrics();
      if (a === 'stage') togglePanel('now');
      if (a === 'expand') bigOpen ? closeBig() : openBig();
      if (a === 'lib-view') { save({ libView: b.dataset.view }); renderLib(); }
      if (a === 'lib-sort') { const k = Object.keys(SORTS); save({ libSort: k[(k.indexOf(prefs.libSort) + 1) % k.length] }); renderLib(); }
      if (a === 'showall') { const sec = b.closest('.sh-shelf'), open = sec.classList.toggle('open'); b.textContent = open ? 'Show less' : 'Show all'; }
      if (a === 'np-more' && track) songMenu(reg([track], {}) + ':0');
      if (a === 'like' && track) likeTap(track, paintLike);
      if (a === 'lyrics-more') { save({ lyricsBig: !prefs.lyricsBig }); renderPanel(); }
      if (a === 'mute') toggleMute();
      if (a === 'pip') { pipOpen = !pipOpen; D.pip?.(pipOpen); pipKey = ''; utilityState(); }
      if (a === 'full') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
      if (a === 'more-queue') { queueShown += 40; renderKey = ''; renderPanel(); }
    });
    const inspector = $('.studio-panel');
    inspector.addEventListener('dragstart', e => {
      const row = e.target.closest('[data-queue-index]');
      if (!row) return;
      draggingIndex = Number(row.dataset.queueIndex);
      e.dataTransfer.setData('text/plain', 'orbit-queue');
      e.dataTransfer.effectAllowed = 'move';
    });
    inspector.addEventListener('dragover', e => {
      if (draggingIndex < 0 || !e.target.closest('[data-queue-index]')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    inspector.addEventListener('drop', e => {
      const row = e.target.closest('[data-queue-index]'), index = Number(row?.dataset.queueIndex);
      if (draggingIndex < 0 || !row) return;
      e.preventDefault();
      if (index !== draggingIndex && index > lastState.index) send('move', { from: draggingIndex, to: index });
      draggingIndex = -1;
    });
    inspector.addEventListener('dragend', () => { draggingIndex = -1; });
  }
  // The shared full player, in one of its views ('art' or 'lyrics'); the page underneath stays where it was.
  function showPlayer(view) {
    if (!track) return;
    npView = view;
    $('#player').dataset.track = '';
    playerOpen() ? drawPlayer() : openPlayer();
    utilityState();
  }
  function toggleLyrics() {
    const words = bigOpen && $('.studio-np [data-fp=words]:not([hidden])');   // the full player shows them itself
    if (words) { words.click(); return; }
    if (bigOpen) closeBig();
    if (playerOpen() && npView === 'lyrics') closePlayer(); else showPlayer('lyrics');
  }
  function toggleMute() {
    const pl = window.orbitDesktopPlayer;
    if (!pl) return;
    if (pl.volume > 0) { mutedFrom = pl.volume; pl.setVolume(0); } else pl.setVolume(mutedFrom || .5);
    $('.studio-volume input').value = Math.round(pl.volume * 100);
    utilityState();
  }
  function focusSearch() { sInput().focus(); sInput().select(); }
  function shortcut(e) {
    // Esc closes whatever is on top: a menu or box, the search list, the expanded view, the full player, the side panel
    // over a narrow window, and otherwise goes back a page
    if (e.key === 'Escape' && !$('#sheet').hidden) { e.preventDefault(); const no = $('#sheet [data-no]'); no ? no.click() : $('#sheet').click(); return; }
    if (e.defaultPrevented || !$('#sheet').hidden) return;
    if (e.key === 'Escape' && document.activeElement?.matches('#studio-search input')) { e.preventDefault(); closeDrop(); sInput().blur(); return; }
    if (e.key === 'Escape' && !bigOpen && !playerOpen() && !(narrowOpen && !medium.matches) && !document.fullscreenElement && !e.target.closest?.('input,textarea')) {
      if (stacks[tab].length > 1) { e.preventDefault(); back(); return; }
    }
    if (e.altKey && !e.ctrlKey && e.key === 'ArrowRight') { e.preventDefault(); forward(); }
    if (e.ctrlKey && !e.altKey && !e.shiftKey && /^[kl]$/.test(e.key.toLowerCase())) { e.preventDefault(); focusSearch(); }
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'i') { e.preventDefault(); toggleInspector(); }
    if (e.altKey && !e.ctrlKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      if (playerOpen()) { closePlayer(); navChanged(); } else back();
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.defaultPrevented) {
      requestAnimationFrame(() => {
        const input = $('.studio-volume input');
        if (input && document.activeElement !== input) input.value = Math.round((window.orbitDesktopPlayer?.volume ?? .8) * 100);
        utilityState();
      });
    }
    if (e.key === 'Escape' && bigOpen && !playerOpen() && !$('.fp-look-all')) { e.preventDefault(); closeBig(); return; }
    if (e.key === 'Escape' && !medium.matches && narrowOpen) { e.preventDefault(); closeInspector(); }
    else if (e.key === 'Escape' && playerOpen() && !document.fullscreenElement) { e.preventDefault(); closePlayer(); navChanged(); }
  }
  function navChanged() {
    if (!active) return;
    const stack = stacks[tab], screen = stack.at(-1)?.el;
    const crumb = tab === 'home' ? 'Discover' : tab === 'search' ? 'Search' : 'Library';
    const title = screen?.querySelector('.topbar-title')?.textContent?.trim();
    $('#studio-path').textContent = title ? crumb + ' / ' + title : crumb;
    $('#app').dataset.studioView = stack.length > 1 ? 'detail' : tab;
    $('[data-studio="back"]').disabled = stack.length < 2 && !playerOpen() && !bigOpen;
    $('[data-studio="forward"]').disabled = !fwd.length;
    $('.studio-browse').classList.toggle('on', topIs('browse'));
    $('.studio-home').classList.toggle('on', tab === 'home' && stack.length === 1);
    $('.studio-lib-title').classList.toggle('on', tab === 'library');
  }
  function library(list) {
    if (!active || !Array.isArray(list)) return;
    // redrawn only when something shown changed (a name, a cover, the songs that make an automatic cover, a count)
    const next = JSON.stringify([liked.size, list.slice(0, 400).map(p => [p.id, p.name, p.count, (p.cover || '').length, (p.cover || '').slice(-24), (p.arts || []).join('|')])]);
    if (next === playlistKey) return;
    playlistKey = next;
    libList = list.slice(0, 400);
    libArtists = null;   // liked songs may have changed: the Artists view asks again
    renderLib();
    homeRedraw?.(); window.OrbitHomeNext?.redraw?.();
  }
  // Your Library (Spotify-like): Playlists or Artists, filtered by the search box, sorted Recents (the order Orbit keeps
  // them in) / Alphabetical / Most songs. Liked songs and Recently played lead the playlists while nothing is typed.
  function applyWidths() {
    root.style.setProperty('--rail-w', prefs.railW + 'px');
    root.style.setProperty('--panel-w', prefs.panelW + 'px');
  }
  function renderLib() {
    if (!active) return;
    for (const b of document.querySelectorAll('[data-studio="lib-view"]')) b.classList.toggle('on', b.dataset.view === prefs.libView);
    $('.studio-lib-sort span').textContent = SORTS[prefs.libSort];
    const row = (attrs, art, name, sub, round) => '<button type="button" ' + attrs + ' title="' + esc(name) + '"><span class="studio-pl-art' + (round ? ' round' : '') + '">' + art + '</span>' +
      '<span class="studio-pl-text"><b>' + esc(name) + '</b><small>' + esc(sub) + '</small></span></button>';
    const q = libQuery, hit = name => !q || String(name).toLowerCase().includes(q);
    const order = (list, name, count) => prefs.libSort === 'alpha' ? [...list].sort((x, y) => String(name(x)).localeCompare(String(name(y)), undefined, { sensitivity: 'base' }))
      : prefs.libSort === 'count' ? [...list].sort((x, y) => count(y) - count(x)) : list;
    const box = $('#studio-playlists');
    if (prefs.libView === 'artists') {
      if (!libArtists) {
        box.innerHTML = '<p class="studio-lib-empty">Finding your artists…</p>';
        call('likes').then(tracks => {
          const by = new Map();
          for (const t of tracks || []) for (const a of t.artists || []) {
            if (!a || !a.id || !a.name) continue;
            const x = by.get(a.id) || { id: a.id, name: a.name, art: t.art, n: 0 };
            x.n++; by.set(a.id, x);
          }
          libArtists = [...by.values()];
          renderLib();
        }).catch(() => { box.innerHTML = '<p class="studio-lib-empty">Your liked songs couldn\'t be read.</p>'; });
        return;
      }
      const list = order(libArtists.filter(a => hit(a.name)), a => a.name, a => a.n);
      box.innerHTML = list.length ? list.map(a => row('data-go="artist" data-arg="' + esc(a.id) + '" data-pic="' + esc(a.name) + '"', img(a.art), a.name, 'Artist · ' + plural(a.n, 'liked song'), true)).join('')
        : '<p class="studio-lib-empty">' + (q ? 'No artist matches.' : 'Like some songs and their artists show here.') + '</p>';
      artistPics(box, 30);
      return;
    }
    const list = order(libList.filter(p => hit(p.name)), p => p.name, p => p.count || 0);
    box.innerHTML = (q ? '' :
      row('data-go="liked"', '<span class="studio-glyph liked">' + icon('heartOn') + '</span>', 'Liked songs', 'Playlist · ' + plural(liked.size, 'song')) +
      row('data-go="recent"', '<span class="studio-glyph recent">' + icon('clock') + '</span>', 'Recently played', 'Playlist · automatic')) +
      list.map(p => row('data-go="playlist" data-arg="' + esc(p.id) + '"', plArt(p) || '<span class="studio-glyph">' + icon('music') + '</span>',
        p.name, 'Playlist · ' + plural(p.count || 0, 'song'))).join('') +
      (q && !list.length ? '<p class="studio-lib-empty">No playlist matches.</p>' : '');
  }
  // Artist pictures (TheAudioDB through meta.js, cached there for a day) in place of a song cover, for the first few
  // round artists under root. Not YouTube.
  function artistPics(root, max) {
    if (!window.OrbitMeta) return;
    [...root.querySelectorAll('[data-pic]')].slice(0, max).forEach(el => {
      const name = el.dataset.pic; el.removeAttribute('data-pic');
      window.OrbitMeta.artistInfo(name).then(info => {
        const pic = info && (info.thumb || info.wide || info.fan), im = pic && el.isConnected && el.querySelector('img');
        if (im && safeImg(pic)) im.src = safeImg(pic);
      }).catch(() => {});
    });
  }
  // The bar's Now playing, Queue and Connect buttons: open that panel, or hide it when it's already the one showing.
  function togglePanel(panel) {
    const over = bigOpen; if (over) closeBig();   // the full player covers the panel, so it steps aside
    if (!over && shown() && prefs.panel === panel) return closeInspector();
    if (panel !== prefs.panel) { save({ panel }); queueShown = 40; renderKey = ''; }
    showInspector();
  }
  function showInspector() {
    if (medium.matches) save({ inspector: true }); else narrowOpen = true;
    syncInspector();
  }
  function closeInspector() {
    if (medium.matches) save({ inspector: false }); else narrowOpen = false;
    syncInspector();
  }
  function toggleInspector() { shown() ? closeInspector() : showInspector(); }
  function syncInspector() {
    if (!active) return;
    const on = shown();
    frame.classList.toggle('studio-with-inspector', on && medium.matches);
    frame.classList.toggle('studio-inspector-overlay', on && !medium.matches);
    root.classList.toggle('studio-wide-panel', on && medium.matches);
    root.classList.toggle('studio-narrow-panel', on && !medium.matches);
    $('.studio-inspector').hidden = !on;
    utilityState();
    if (on) { renderKey = ''; renderPanel(); }
  }
  // The player bar's toggles show what's open (aria-pressed), the speaker shows mute, the last button full screen.
  function utilityState() {
    if (!active) return;
    const on = shown(), set = (k, v) => { const b = $('.studio-utility [data-studio="' + k + '"]'); if (b && b.getAttribute('aria-pressed') !== String(v)) b.setAttribute('aria-pressed', String(v)); };
    for (const k of Object.keys(panels)) set(k, on && prefs.panel === k);
    set('mic', playerOpen() && npView === 'lyrics');
    set('pip', pipOpen);
    const swap = (k, glyph, label) => {
      const b = $('.studio-utility [data-studio="' + k + '"]');
      if (b.dataset.glyph === glyph) return;
      b.dataset.glyph = glyph; b.innerHTML = icon(glyph); b.setAttribute('aria-label', label); b.title = label;
    };
    const vol = window.orbitDesktopPlayer?.volume ?? .8;
    swap('mute', vol > 0 ? 'sound' : 'muted', vol > 0 ? 'Mute' : 'Unmute');
    swap('full', document.fullscreenElement ? 'unfull' : 'full', document.fullscreenElement ? 'Exit full screen' : 'Full screen');
  }
  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }
  function updateSeek(seconds) {
    const seek = $('.studio-seek input');
    const total = lastState?.duration || 0;
    const value = total > 0 ? Math.round(Math.min(1, Math.max(0, seconds / total)) * 1000) : 0;
    if (!scrub && seek.value !== String(value)) seek.value = value;
    seek.style.setProperty('--studio-progress', value / 10 + '%');
    setText($('.studio-elapsed'), clock(seconds));
  }
  function sync(state, song) {
    if (!active) return;
    const prior = lastState;
    lastState = state;
    track = song;
    const id = song?.id || '';
    const nextKey = [id, song?.art].join('|');
    if (nextKey !== trackKey) {
      trackKey = nextKey; renderKey = ''; if (bigOpen) paintBig(); peekKey = ''; lyricRows = []; activeLine = -1; queueShown = 40;
      $('.studio-track-art').innerHTML = song ? img(song.art, '', 300) : icon('music');
    }
    setText($('.studio-current'), song?.title || 'Nothing playing');
    if (!tapped) paintLike();
    const who = state.error || (state.loading ? 'Loading…' : '');
    const aEl = $('.studio-artist'), aHtml = who ? esc(who) : song ? artistLinks(song) : '';
    if (aEl && aEl.innerHTML !== aHtml) aEl.innerHTML = aHtml;
    for (const b of frame.querySelectorAll('.studio-transport [data-cmd], .studio-transport [data-studio="stage"], .studio-utility [data-studio="mic"]')) {
      if (b.disabled === !!song) b.disabled = !song;
    }
    const play = $('.studio-transport [data-cmd="toggle"]'), mode = state.playing ? 'pause' : 'play';
    if (play.dataset.mode !== mode) { play.dataset.mode = mode; play.innerHTML = icon(mode); play.setAttribute('aria-label', state.playing ? 'Pause' : 'Play'); }
    const repeat = $('.studio-transport [data-cmd="repeat"]');
    if (repeat.dataset.mode !== state.repeat) {
      repeat.dataset.mode = state.repeat;
      repeat.innerHTML = icon(state.repeat === 'one' ? 'repeat1' : 'repeat');
      repeat.setAttribute('aria-pressed', String(state.repeat !== 'off'));
      repeat.setAttribute('aria-label', state.repeat === 'one' ? 'Repeat one' : state.repeat === 'all' ? 'Repeat queue' : 'Repeat off');
    }
    if (!prior || prior.shuffle !== state.shuffle) $('.studio-transport [data-cmd="shuffle"]').setAttribute('aria-pressed', String(state.shuffle));
    $('.studio-seek input').disabled = !(song && state.duration > 0);
    setText($('.studio-length'), clock(state.duration));
    if (!scrub && (!prior || state.position !== prior.position || state.duration !== prior.duration)) updateSeek(state.position);
    const volume = Math.round((window.orbitDesktopPlayer?.volume ?? .8) * 100);
    if (String(volume) !== $('.studio-volume input').value) $('.studio-volume input').value = volume;
    if (prefs.panel === 'queue' && prior && (prior.queue !== state.queue || prior.index !== state.index)) renderKey = '';
    utilityState();
    pipSend(); taskbarSend();
    if (shown()) renderPanel();
  }
  // The miniplayer (desktop/web/pip.js) gets the song and the play state; the position only once a second.
  let barKey = '';
  function taskbarSend(want) {   // the buttons on Orbit's picture in the Windows taskbar
    const s = { title: track?.title || '', playing: !!lastState?.playing, liked: !!track && (want ?? liked.has(track.id)) }, k = JSON.stringify(s);
    if (k !== barKey) { barKey = k; D.nowPlaying?.(s); }
  }
  function pipSend() {
    if (!pipOpen || !D.pipState) return;
    const s = { t: track?.title || '', a: track ? artistLine(track) : '', art: track ? safeImg(track.art) || '' : '',
      playing: !!lastState?.playing, pos: Math.floor(lastState?.position || 0), dur: Math.floor(lastState?.duration || 0) };
    const k = JSON.stringify(s);
    if (k === pipKey) return;
    pipKey = k;
    D.pipState(s);
  }
  function renderPanel() {
    if (!lastState) return;
    const panel = $('.studio-panel'), kind = prefs.panel, head = $('.studio-panel-title');
    if ($('.studio-inspector').dataset.kind !== kind) $('.studio-inspector').dataset.kind = kind;
    const nextKey = trackKey + ':' + kind + ':' + (kind === 'queue' ? lastState.index + ':' + queueShown : kind === 'now' ? (lastState.queue[lastState.index + 1] || {}).id + ':' + prefs.lyricsBig : '');
    if (nextKey !== renderKey) {
      renderKey = nextKey;
      if (kind === 'connect') { setText(head, panels.connect); renderConnect(); return; }
      if (!track) { setText(head, panels[kind]); panel.innerHTML = '<p class="studio-empty">Play a track to see ' + (kind === 'now' ? 'it here.' : 'the queue.') + '</p>'; return; }
      if (kind === 'now') {
        const ar = (track.artists || []).find(a => a && a.name) || {};
        const nextUp = lastState.queue[lastState.index + 1];
        setText(head, ar.name || panels.now);
        peekKey = ''; activeLine = -1;
        panel.innerHTML =
          // the moving cover: click it (or Expand) for the full player
          '<div class="studio-visual" data-studio="expand"><div class="studio-visual-art">' + img(track.art, '', 600) + '</div></div>' +
          '<div class="studio-now-line"><div><h2 class="studio-playing-title">' + esc(track.title) + '</h2><p class="studio-playing-artist">' + artistLinks(track) + '</p></div>' +
          '<button type="button" class="studio-like" data-studio="like"></button></div>' +
          '<section class="studio-card studio-lyrics-card' + (prefs.lyricsBig ? ' big' : '') + '" hidden><div class="studio-lyrics-head"><h3>Lyrics</h3>' +
          button('mic','expand','','Full-screen lyrics') + '</div><div class="studio-lyrics-peek"></div>' +
          button('lyrics-more','', prefs.lyricsBig ? 'Show less' : 'Show more') + '</section>' +
          '<section class="studio-card studio-about" hidden></section>' +
          (nextUp ? '<section class="studio-card"><h3>Next in queue</h3><button type="button" class="studio-next" data-studio-jump="' + (lastState.index + 1) + '">' +
            img(nextUp.art) + '<span>' + esc(nextUp.title) + '<small>' + esc(artistLine(nextUp)) + '</small></span></button>' + button('queue','','Open queue') + '</section>' : '');
        paintLike();
        nowExtras(track, ar);
      }
      if (kind === 'queue') {
        setText(head, panels.queue);
        const oldScroll = panel.scrollTop, next = lastState.queue.slice(lastState.index + 1);
        panel.innerHTML = '<h2 class="studio-subhead">Now playing</h2><div class="studio-queue-now">' + img(track.art) +
          '<span>' + esc(track.title) + '<small>' + esc(artistLine(track)) + '</small></span></div><h2 class="studio-subhead">Next up <small>' + next.length +
          '</small></h2>' + (next.length ? next.slice(0,queueShown).map((t,i) => {
            const n = lastState.index+i+1;
            return '<div class="studio-qrow" draggable="true" data-queue-index="' + n + '"><button type="button" data-studio-jump="' + n + '">' + img(t.art) +
              '<span>' + esc(t.title) + '<small>' + esc(artistLine(t)) + '</small></span></button><button type="button" data-studio-remove="' +
              n + '" title="Remove from queue" aria-label="Remove ' + esc(t.title) + '">' + icon('close') + '</button></div>';
          }).join('') : '<p class="studio-empty compact">No queued tracks.</p>') +
          (next.length > queueShown ? button('more-queue','','Show more') : '');
        panel.scrollTop = oldScroll;
      }
    }
    if (kind === 'now') lyricsCard();
  }
  // The plus button, everywhere: one click likes the song (or takes the like back), a double click opens Add to playlist and
  // leaves the like as it was. The button changes at once; the like itself waits to see whether a second click follows.
  const likeTip = on => (on ? 'Liked. Click to remove, double-click to add to a playlist' : 'Click to like, double-click to add to a playlist');
  let tapped = null;
  function likeTap(t, paint) {
    if (!t) return;
    if (tapped && tapped.id === t.id) { clearTimeout(tapped.timer); tapped = null; paint(); addToPlaylistSheet([t]); return; }
    if (tapped) { clearTimeout(tapped.timer); tapped.go(); }
    const go = () => { tapped = null; toggleLike(t).finally(() => { paint(); paintLike(); }); };
    tapped = { id: t.id, go, timer: setTimeout(go, 300) };
    paint(!liked.has(t.id));
  }
  function paintLike(want) {
    if (!track) return;
    const on = want ?? liked.has(track.id), label = likeTip(on); taskbarSend(on);
    for (const b of frame.querySelectorAll('.studio-like')) {
      b.hidden = false;
      if (b.title === label) continue;
      b.innerHTML = icon(on ? 'heartOn' : 'plus');
      b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', label); b.title = label;
    }
  }
  // Connect: this PC plays the sound; a linked iPhone syncs the library but keeps its own playback.
  function renderConnect() {
    const panel = $('.studio-panel');
    const ago = ms => { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };
    const paint = p => {
      if (prefs.panel !== 'connect' || !shown()) return;
      const phone = !p ? 'Looking for the link…' : !p.access ? 'iPhone access is off.' : !p.on ? 'The link isn\'t running right now.'
        : p.lastPhone ? 'Last ' + (p.lastPhone.what === 'sync' ? 'synced' : 'checked in') + ' ' + ago(p.lastPhone.at) + '.' : 'No phone has connected since Orbit started.';
      panel.innerHTML = '<h2 class="studio-subhead">Current device</h2><div class="studio-device on">' + icon('devices') +
        '<span><b>This PC</b><small>' + (track ? 'Playing here' : 'Ready to play') + '</small></span></div>' +
        '<h2 class="studio-subhead">Your iPhone</h2><div class="studio-device">' + icon('phone') + '<span><b>Orbit on iPhone</b><small>' + esc(phone) + '</small></span></div>' +
        '<p class="studio-empty compact">A linked iPhone keeps its playlists, covers, liked songs and plays in step with this PC. Each device plays its own music.</p>' +
        '<button type="button" class="studio-pill" data-go="settings">Pair an iPhone in Settings</button>';
    };
    paint(null);
    D.pairing?.().then(paint, () => paint(null));
  }
  // Now playing's cards: the lyrics (looked up once per song, shared with the full player) and About the artist.
  function nowExtras(t, ar) {
    const id = t.id;
    const lyr = lyricsCache.has(id) ? Promise.resolve(lyricsCache.get(id)) : call('lyrics', t).then(l => { lyricsCache.set(id, l); return l; }).catch(() => null);
    lyr.then(() => { if (track?.id === id && prefs.panel === 'now') { peekKey = ''; lyricsCard(); } });
    if (!ar.name || !window.OrbitMeta) return;
    window.OrbitMeta.artistInfo(ar.name).then(info => {
      const box = $('.studio-about');
      if (!box || track?.id !== id || !info) return;
      const pic = info.wide || info.fan || info.thumb, facts = [info.genre, info.country, info.formed && 'since ' + info.formed].filter(Boolean).join(' · ');
      if (!pic && !info.bio) return;
      box.innerHTML = (pic ? '<div class="studio-about-pic">' + img(pic, '', true) + '<h3>About the artist</h3></div>' : '<h3>About the artist</h3>') +
        '<div class="studio-about-text"><b>' + esc(ar.name) + '</b>' + (facts ? '<small>' + esc(facts) + '</small>' : '') + (info.bio ? '<p>' + esc(info.bio) + '</p>' : '') +
        (ar.id ? '<button type="button" data-go="artist" data-arg="' + esc(ar.id) + '">Open artist page</button>' : '') + '</div>';
      box.hidden = false;
    }).catch(() => {});
  }
  // The lyrics card: three lines around the one being sung, or (Show more) every line, the sung one lit and followed,
  // a click on a line seeks there. Redrawn only when the line changes.
  function lyricsCard() {
    const card = $('.studio-lyrics-card');
    if (!card || !track) return;
    const ly = lyricsCache.get(track.id), box = $('.studio-lyrics-peek', card);
    if (prefs.lyricsBig) {
      if (ly === undefined) return;
      if (box.dataset.for !== track.id) { box.dataset.for = track.id; card.hidden = !paintLyrics(ly, box); }
      followLyrics(box);
      return;
    }
    const rows = Array.isArray(ly?.synced) ? ly.synced.filter(x => Number.isFinite(Number(x.t)) && String(x.text || '').trim()) : [];
    let lines, cur = -1;
    if (rows.length) {
      let i = rows.findIndex(x => Number(x.t) > (lastState?.position || 0) + .15); if (i < 0) i = rows.length;
      cur = Math.max(0, i - 1);
      lines = rows.slice(cur, cur + 3).map(x => String(x.text));
    } else lines = (Array.isArray(ly?.plain) ? ly.plain : []).filter(x => String(x || '').trim()).slice(0, 3);
    const k = track.id + ':' + cur + ':' + lines.length;
    if (k === peekKey) return;
    peekKey = k;
    card.hidden = !lines.length;
    box.innerHTML = lines.map((l, i) => '<p dir="auto"' + (rows.length && i === 0 ? ' class="on"' : '') + '>' + esc(l) + '</p>').join('');
  }
  function paintLyrics(lyrics, box) {
    lyricRows = Array.isArray(lyrics?.synced) ? lyrics.synced.filter(x => Number.isFinite(Number(x.t))).map(x => ({ ...x, t:Number(x.t) })).sort((a,b) => a.t-b.t) : [];
    activeLine = -1;
    const plain = Array.isArray(lyrics?.plain) ? lyrics.plain : [];
    box.innerHTML = lyricRows.length ? '<div class="studio-lyric-list">' + lyricRows.map((l,i) =>
      '<button type="button" dir="auto" data-studio-lyric="' + i + '">' + esc(l.text || '♪') + '</button>').join('') + '</div>' :
      plain.length ? '<div class="studio-lyric-list">' + plain.map(l => '<p dir="auto">' + esc(l) + '</p>').join('') + '</div>' : '';
    return lyricRows.length > 0 || plain.some(l => String(l || '').trim());
  }
  function followLyrics(box) {
    if (!lyricRows.length) return;
    let lo = 0, hi = lyricRows.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (lyricRows[mid].t <= lastState.position + .15) lo = mid + 1; else hi = mid; }
    const now = lo - 1;
    if (activeLine === now) return;
    const prev = box.querySelector('[aria-current]');
    if (prev) prev.removeAttribute('aria-current');
    activeLine = now;
    const selected = box.querySelector('[data-studio-lyric="' + now + '"]');
    if (!selected) return;
    selected.setAttribute('aria-current', 'true');
    const top = selected.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTo({ top: Math.max(0, top - box.clientHeight * .3), behavior: noMotion.matches ? 'auto' : 'smooth' });
  }
  // ---- The expanded Now playing view (the panel's Expand): over the sidebar, the page and the panel, above the player
  // bar; the cover large and moving slowly, on a backdrop in the cover's colour. Expand again, Esc or going anywhere closes it.
  function openBig() {
    if (!track) return;
    bigOpen = true;
    if (playerOpen()) closePlayer();
    paintBig();
    $('.studio-np').hidden = false;
    frame.classList.add('studio-np-open');
    setBigButtons();
  }
  function closeBig() {
    bigOpen = false;
    $('.studio-np').hidden = true;
    frame.classList.remove('studio-np-open');
    setBigButtons();
  }
  function setBigButtons() {
    for (const b of frame.querySelectorAll('[data-studio="expand"]:not(.studio-visual)')) {
      const label = bigOpen ? 'Close Now playing view' : 'Expand Now playing view';
      b.innerHTML = icon(bigOpen ? 'unfull' : 'expand'); b.setAttribute('aria-label', label); b.title = label;
    }
  }
  function paintBig() {
    const box = $('.studio-np');
    if (!track) { closeBig(); return; }
    const id = track.id;
    box.innerHTML = '<button type="button" class="studio-np-x" data-studio="unbig" title="Close (Esc)" aria-label="Close Now playing view">' + icon('close') + '</button><div class="studio-np-bg"></div><div class="studio-np-art">' + img(track.art, '', true) + '</div>' +
      '<div class="studio-np-meta"><b>' + esc(track.title) + '</b><span>' + artistLinks(track) + '</span></div>' +
      '<div class="studio-np-tools">' + button('np-more','more','','More options') + button('expand','unfull','','Close Now playing view') + '</div>';
    tintOf(track.art).then(c => { if (c && track?.id === id && box.isConnected) box.style.setProperty('--np-tint', c); });
  }

  // ---- Home (desktop): called by web/app.js HomeScreen instead of the phone's layout. Same data as the phone (recently
  // played, the home feed, your playlists), laid out like Spotify's: chips on a band in the colour of your first
  // tile, 8 quick tiles, rows of cards (Show all opens a row into a grid), round artists, then big two-column feature
  // cards for every mix, playlist, chart and new album, whose covers move while the pointer is on them.
  let homeFilter = 'all';
  function home(body) {
    if (!window.orbitDesktopApp) return false;
    body.classList.add('sh-home');
    const chips = [['all', 'All'], ['mixes', 'Mixes'], ['new', 'New to you'], ['offline', 'Offline']];
    body.innerHTML = '<div class="sh-band"><div class="sh-chips">' + chips.map(([k, l]) => '<button type="button" class="sh-chip' + (homeFilter === k ? ' on' : '') + '" data-hf="' + k + '">' + l + '</button>').join('') +
      '</div></div><div class="sh-feed"></div><div class="sh-offline" hidden></div>';
    const feedEl = $('.sh-feed', body), offEl = $('.sh-offline', body);
    let recent = [], feed = null;
    const apply = () => {
      for (const c of body.querySelectorAll('.sh-chip')) c.classList.toggle('on', c.dataset.hf === homeFilter);
      feedEl.hidden = homeFilter === 'offline'; offEl.hidden = homeFilter !== 'offline';
      for (const el of feedEl.querySelectorAll('[data-hk]')) el.hidden = !(homeFilter === 'all' || el.dataset.hk === homeFilter);
      if (homeFilter === 'offline') call('offlineTracks').then(list => {
        offEl.innerHTML = list.length ? '<h2 class="sh-title">On this PC</h2>' + tlist(list, { from: ['Home', 'Offline'] }) : '<p class="hint">Nothing downloaded yet.</p>';
        markPlaying();
      }).catch(e => { offEl.innerHTML = errBox(e.message); });
    };
    body.querySelector('.sh-chips').onclick = e => {
      const c = e.target.closest('[data-hf]'); if (!c) return;
      homeFilter = homeFilter === c.dataset.hf && c.dataset.hf !== 'all' ? 'all' : c.dataset.hf;
      apply();
    };
    const draw = () => {
      if (!body.isConnected && feedEl.innerHTML) { homeRedraw = null; return; }
      feedEl.innerHTML = homeHtml(recent, feed);
      const lead = feedEl.querySelector('[data-tint]');
      if (lead) tintOf(lead.dataset.tint).then(c => { if (c && body.isConnected) body.style.setProperty('--home-tint', c); });
      for (const card of feedEl.querySelectorAll('.sh-feat[data-ft]')) tintOf(card.dataset.ft).then(c => { if (c && card.isConnected) card.style.setProperty('--ft', c); });
      artistPics(feedEl, 16);
      apply();
      markShown();
    };
    homeRedraw = draw;
    load(feedEl, async () => {
      recent = await call('recent', 40).catch(() => []);
      feed = await call('homeFeedCached').catch(() => null);
      draw();
      try { feed = await call('homeFeedRefresh', false); draw(); } catch (e) { if (!feed) throw e; }
    });
    return true;
  }
  function homeHtml(recentAll, feed) {
    const recent = recentAll.filter(t => !hiddenHome.has(t.id));
    const rk = reg(recent, { home: true, from: ['Home', 'Recently played'] });
    const artists = [], seen = new Set();
    for (const t of recent) for (const a of t.artists || []) if (a && a.id && a.name && !seen.has(a.id)) { seen.add(a.id); artists.push({ ...a, art: t.art }); }
    const playIcon = ref => '<span class="sh-play" data-play="' + ref + '" role="button" aria-label="Play">' + icon('play') + '</span>';
    const plCover = p => plArt(p) || '<span class="studio-glyph">' + icon('music') + '</span>';
    // 8 quick tiles: Liked songs, your first playlists, the artists you played last; recent songs fill any gap
    const tiles = [{ attrs: 'data-go="liked"', art: '<span class="studio-glyph liked">' + icon('heartOn') + '</span>', name: 'Liked songs' }];
    for (const p of playlists.slice(0, 3)) tiles.push({ attrs: 'data-go="playlist" data-arg="' + esc(p.id) + '"', art: plCover(p), name: p.name, tint: (p.arts || [])[0] });
    for (const a of artists.slice(0, 4)) tiles.push({ attrs: 'data-go="artist" data-arg="' + esc(a.id) + '" data-pic="' + esc(a.name) + '"', art: img(a.art), name: a.name, tint: a.art });
    for (const p of playlists.slice(3)) { if (tiles.length >= 8) break; tiles.push({ attrs: 'data-go="playlist" data-arg="' + esc(p.id) + '"', art: plCover(p), name: p.name }); }
    recent.slice(0, 8).forEach((t, i) => { if (tiles.length < 8) tiles.push({ attrs: 'data-play="' + rk + ':' + i + '"', art: img(t.art), name: t.title, tint: t.art }); });
    const tintSrc = (tiles.find(x => x.tint) || {}).tint || recent[0]?.art || '';
    let html = '<div class="sh-quick" data-hk="all"' + (tintSrc ? ' data-tint="' + esc(safeImg(tintSrc) || '') + '"' : '') + '>' +
      tiles.map(x => '<button type="button" class="sh-q" ' + x.attrs + ' title="' + esc(x.name) + '"><span class="sh-q-art">' + x.art + '</span><b>' + esc(x.name) + '</b></button>').join('') + '</div>';
    const shelfHtml = (title, cards, hk, kicker) => cards ? '<section class="sh-shelf" data-hk="' + hk + '"><div class="sh-head"><div>' + (kicker ? '<small>' + esc(kicker) + '</small>' : '') +
      '<h2 class="sh-title">' + esc(title) + '</h2></div><button type="button" class="sh-all" data-studio="showall">Show all</button></div><div class="sh-row">' + cards + '</div></section>' : '';
    const cardHtml = (attrs, art, title, sub, opts = {}) => '<button type="button" class="sh-card' + (opts.round ? ' round' : '') + '" ' + attrs + '><span class="sh-art">' + art +
      (opts.play ? playIcon(opts.play) : '') + '</span><b>' + esc(title) + '</b>' + (sub ? '<small>' + (opts.subHtml || esc(sub)) + '</small>' : '') + '</button>';
    const artistsOf = list => { const n = [...new Set(list.flatMap(t => (t.artists || []).map(a => a && a.name).filter(Boolean)))]; return n.length ? n.slice(0, 3).join(', ') + (n.length > 3 ? ' and more' : '') : ''; };
    const trackCardsHtml = (list, from) => { const k = reg(list, { home: true, from }); return list.map((t, i) => cardHtml('data-play="' + k + ':' + i + '"', img(t.art), t.title, artistLine(t), { play: k + ':' + i, subHtml: artistLinks(t) })).join(''); };
    const shelves = (feed && feed.shelves || []).map(s => s.kind === 'tracks' ? { ...s, items: (s.items || []).filter(t => !hiddenHome.has(t.id)) } : s);
    const mixShelf = shelves.find(s => s.kind === 'mixes');
    const mixes = (mixShelf?.items || []).map(m => ({ ...m, ref: reg(m.tracks || [], { from: ['mix', m.title] }) + ':0' }));
    if (mixes.length) html += shelfHtml('Made for you', mixes.map(m => cardHtml('data-play="' + m.ref + '"', img(m.art), m.title, artistsOf((m.tracks || []).slice(1)), { play: m.ref })).join(''), 'mixes', 'Your mixes');
    // Recents: the artists you played (round) and the songs, newest first
    const recentCards = artists.slice(0, 6).map(a => cardHtml('data-go="artist" data-arg="' + esc(a.id) + '" data-pic="' + esc(a.name) + '"', img(a.art), a.name, 'Artist', { round: true })).join('') +
      recent.slice(0, 14).map((t, i) => cardHtml('data-play="' + rk + ':' + i + '"', img(t.art), t.title, artistLine(t), { play: rk + ':' + i, subHtml: artistLinks(t) })).join('');
    html += shelfHtml('Recents', recentCards, 'all');
    if (!feed) html += skeleton();
    for (const s of shelves) {
      const hk = s.id === 'discover' || s.id === 'newFromArtists' ? 'new' : 'all', from = ['Home', s.title];
      if (s.kind === 'tracks') html += shelfHtml(s.title, trackCardsHtml(s.items || [], from), hk);
      if (s.kind === 'albums') html += shelfHtml(s.title, (s.items || []).map(a => cardHtml('data-go="album" data-arg="' + esc(a.id) + '"', img(a.art), a.title, a.subtitle)).join(''), hk);
      if (s.kind === 'playlists') html += shelfHtml(s.title, (s.items || []).map(p => cardHtml('data-go="chart" data-arg="' + esc(p.id) + '" data-title="' + esc(p.title) + '"', img(p.art), p.title, 'Chart')).join(''), hk);
      if (s.kind === 'news') html += '<div data-hk="all">' + homeShelf(s) + '</div>';
    }
    // The feature cards: one for each mix, playlist of yours, chart, new album and "Because you played", taken in turn
    const feat = (kicker, attrs, arts, cover, title, sub, desc, hk, play) => {
      let pics = [...new Set(arts.map(a => safeImg(a)).filter(Boolean))].slice(0, 4);
      if (pics.length > 1) while (pics.length < 4) pics = [...pics, ...pics].slice(0, 4);   // the hover cycle shows four in turn
      return '<div class="sh-feat-cell" data-hk="' + hk + '"><small class="sh-feat-k">' + esc(kicker) + '</small><button type="button" class="sh-feat" ' + attrs + (pics[0] ? ' data-ft="' + esc(pics[0]) + '"' : '') + '>' +
        '<span class="sh-feat-media" style="--n:' + Math.max(1, pics.length) + '">' + pics.map((p, i) => '<img src="' + esc(p) + '" alt="" loading="lazy" decoding="async" style="--i:' + i + '">').join('') + '</span>' +
        '<span class="sh-feat-top"><span class="sh-feat-cover">' + cover + '</span><span class="sh-feat-name"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span></span>' +
        (desc ? '<span class="sh-feat-desc">' + esc(desc) + '</span>' : '') + (play ? playIcon(play) : '') + '</button></div>';
    };
    const groups = [
      mixes.map(m => feat('Made for you', 'data-play="' + m.ref + '"', (m.tracks || []).map(t => t.art), img(m.art), m.title, 'Mix · Orbit', 'With ' + artistsOf((m.tracks || []).slice(1)), 'mixes', m.ref)),
      playlists.map(p => feat('From your library', 'data-go="playlist" data-arg="' + esc(p.id) + '"', [...(p.cover && safeImg(p.cover) ? [p.cover] : []), ...(p.arts || [])], plCover(p), p.name, 'Playlist · ' + plural(p.count || 0, 'song'), '', 'all')),
      (shelves.find(s => s.id === 'charts')?.items || []).map(p => feat('Charts', 'data-go="chart" data-arg="' + esc(p.id) + '" data-title="' + esc(p.title) + '"', [p.art], img(p.art), p.title, 'Chart · YouTube Music', '', 'all')),
      (shelves.find(s => s.id === 'newFromArtists')?.items || []).map(a => feat('New from artists you play', 'data-go="album" data-arg="' + esc(a.id) + '"', [a.art], img(a.art), a.title, 'Album · ' + (a.subtitle || ''), '', 'new')),
      shelves.filter(s => s.id === 'because' || s.id === 'discover').map(s => { const k = reg(s.items || [], { home: true, from: ['Home', s.title] }) + ':0';
        return feat(s.id === 'discover' ? 'New to you' : 'Based on your recent listening', 'data-play="' + k + '"', (s.items || []).map(t => t.art), img((s.items || [])[0]?.art), s.title, 'Songs · Orbit', 'With ' + artistsOf(s.items || []), s.id === 'discover' ? 'new' : 'all', k); }),
    ];
    const cells = [];
    for (let i = 0; groups.some(g => i < g.length); i++) for (const g of groups) if (i < g.length) cells.push(g[i]);
    if (cells.length) html += '<div class="sh-feats">' + cells.join('') + '</div>';
    return html;
  }

  // ---- 4.8: the top search box (like Spotify's). A click shows your recent searches under it; typing turns that into
  // suggestions (YouTube Music's, one request per pause in typing, the same as the phone) and matches from your own
  // library (no request); only Enter, or picking a line, opens the results page. Browse sits inside the box on the right.
  const sInput = () => $('#studio-search input');
  const topIs = name => stacks[tab].at(-1)?.screen === ({ browse: BrowseScreen }[name] || null);
  let dropItems = [], dropIdx = -1, dropSeq = 0, dropTimer = 0;
  function wireSearch() {
    const input = sInput(), box = $('#studio-search');
    input.addEventListener('focus', () => openDrop());
    input.addEventListener('input', () => { $('.studio-sclear').hidden = !input.value; clearTimeout(dropTimer); dropTimer = setTimeout(renderDrop, input.value.trim() ? 200 : 0); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!dropItems.length) return;
        const n = dropItems.length;
        dropIdx = e.key === 'ArrowDown' ? (dropIdx + 1 >= n ? -1 : dropIdx + 1) : (dropIdx <= -1 ? n - 1 : dropIdx - 1);
        paintDropIdx();
      }
      if (e.key === 'Enter') { e.preventDefault(); const it = dropItems[dropIdx]; if (it) it.act(); else runSearch(input.value); }
    });
    // a click anywhere else closes the list
    document.addEventListener('pointerdown', e => { if (!box.contains(e.target)) closeDrop(); }, true);
    $('.studio-drop').addEventListener('pointerdown', e => { if (!e.target.closest('input')) e.preventDefault(); });   // keeps the box focused
    $('.studio-drop').addEventListener('click', e => {
      const x = e.target.closest('[data-xq]');
      if (x) { e.stopPropagation(); call('removeSearch', x.dataset.xq).then(renderDrop, renderDrop); return; }
      const row = e.target.closest('[data-di]'); if (row) dropItems[+row.dataset.di]?.act();
    });
  }
  function openDrop() { $('.studio-drop').hidden = false; $('#studio-search').classList.add('open'); renderDrop(); }
  function closeDrop() { $('.studio-drop').hidden = true; $('#studio-search').classList.remove('open'); dropIdx = -1; }
  function paintDropIdx() { $('.studio-drop').querySelectorAll('[data-di]').forEach(r => r.classList.toggle('hi', +r.dataset.di === dropIdx)); }
  async function renderDrop() {
    const drop = $('.studio-drop'), q = sInput().value.trim(), my = ++dropSeq;
    if (drop.hidden) return;
    const line = (i, ic, main, sub, extra = '') => '<div class="sd-row" data-di="' + i + '" role="option"><span class="sd-ic">' + ic + '</span><span class="sd-t"><b>' + main + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>' + extra + '</div>';
    if (!q) {
      const list = (await call('searches').catch(() => [])).slice(0, 8);
      if (my !== dropSeq) return;
      dropItems = list.map(x => ({ act: () => { sInput().value = x; runSearch(x); } }));
      drop.innerHTML = '<div class="sd-head"><b>Recent searches</b></div>' + (list.length ? list.map((x, i) => line(i, icon('clock'), esc(x), '', '<button type="button" class="sd-x" data-xq="' + esc(x) + '" aria-label="Remove ' + esc(x) + '">' + icon('close') + '</button>')).join('') : '<p class="sd-empty">Nothing searched yet.</p>');
      dropIdx = -1; return;
    }
    const ql = q.toLowerCase();
    const [sugg, local] = await Promise.all([call('suggest', q).catch(() => []), call('searchLocal', q).catch(() => [])]);
    if (my !== dropSeq || sInput().value.trim() !== q) return;
    const mark = x => (x.toLowerCase().startsWith(ql) ? esc(x.slice(0, q.length)) + '<i>' + esc(x.slice(q.length)) + '</i>' : esc(x));
    const words = [q, ...(sugg || []).filter(x => typeof x === 'string' && x.toLowerCase() !== ql)].slice(0, 5);
    const songs = (Array.isArray(local) ? local : local?.songs || []).slice(0, 3), mine = playlists.filter(p => p.name.toLowerCase().includes(ql)).slice(0, 2);
    dropItems = [...words.map(w => ({ act: () => { sInput().value = w; runSearch(w); } })),
      ...songs.map((t, i) => ({ act: () => { closeDrop(); sInput().blur(); play(songs, i, { from: ['search', q] }); } })),
      ...mine.map(p => ({ act: () => { closeDrop(); sInput().blur(); go('playlist', p.id); } }))];
    let n = 0;
    drop.innerHTML = '<div class="sd-head"><span class="sd-keys"><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span class="sd-keys"><kbd>Enter</kbd> Search</span></div>' +
      words.map(w => line(n++, icon('search'), mark(w), '')).join('') +
      songs.map(t => line(n++, '<span class="sd-art">' + img(t.art) + '</span>', esc(t.title), 'Song · ' + esc(artistLine(t)))).join('') +
      mine.map(p => line(n++, '<span class="sd-art">' + (plArt(p) || icon('music')) + '</span>', esc(p.name), 'Playlist · ' + plural(p.count || 0, 'song'))).join('');
    dropIdx = -1;
  }
  function runSearch(q) {
    q = String(q || '').trim(); if (!q) return;
    closeDrop(); sInput().blur(); $('.studio-sclear').hidden = false;
    if (playerOpen()) closePlayer(); if (bigOpen) closeBig();
    call('addSearch', q).catch(() => {});
    push(SearchResults(q));
  }
  // The results page (Enter): chips All · Songs · Artists · Albums · Playlists. All shows the top result beside the
  // first songs, then artists, albums and your playlists. One search request per chip opened, as on the phone.
  function SearchResults(q) {
    return (body, setTitle) => {
      setTitle('Search: ' + q);
      body.classList.add('sh-page', 'sr-page');
      const cats = [['all', 'All'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Your playlists']];
      body.innerHTML = '<div class="sr-chips">' + cats.map(([c, l]) => '<button type="button" class="sr-chip' + (c === 'all' ? ' on' : '') + '" data-sc="' + c + '">' + l + '</button>').join('') + '</div><div class="sr-out"></div>';
      const out = $('.sr-out', body);
      body.querySelector('.sr-chips').onclick = e => { const c = e.target.closest('[data-sc]'); if (!c) return; body.querySelectorAll('.sr-chip').forEach(x => x.classList.toggle('on', x === c)); draw(c.dataset.sc); };
      const draw = cat => load(out, async () => {
        const mine = playlists.filter(p => p.name.toLowerCase().includes(q.toLowerCase()));
        const r = cat === 'playlists' ? {} : await call('searchSmart', q, cat, false, false);
        if (!out.isConnected) return;
        const songs = r.songs || [], artists = (r.artists || []).filter(a => a && a.id && (!r.artist || a.id !== r.artist.id)), albums = r.albums || [];
        const sk = reg(songs, { query: r.showing || q, from: ['search', q] });
        const plCards = mine.map(p => '<button type="button" class="sh-card" data-go="playlist" data-arg="' + esc(p.id) + '"><span class="sh-art">' + (plArt(p) || '') + '</span><b>' + esc(p.name) + '</b><small>Playlist · ' + plural(p.count || 0, 'song') + '</small></button>').join('');
        const arCards = list => list.map(a => '<button type="button" class="sh-card round" data-go="artist" data-arg="' + esc(a.id) + '"><span class="sh-art">' + img(a.art) + '</span><b>' + esc(a.name) + '</b><small>Artist</small></button>').join('');
        const alCards = list => list.filter(a => a && a.id).map(a => '<button type="button" class="sh-card" data-go="album" data-arg="' + esc(a.id) + '"><span class="sh-art">' + img(a.art) + '</span><b>' + esc(a.title) + '</b><small>' + esc([a.year, a.subtitle].filter(Boolean).join(' · ')) + '</small></button>').join('');
        const section = (title, inner, grid) => inner ? '<section class="sh-shelf' + (grid ? ' sr-wrap' : '') + '"><div class="sh-head"><h2 class="sh-title">' + esc(title) + '</h2></div><div class="sh-row">' + inner + '</div></section>' : '';
        if (cat === 'songs') { out.innerHTML = songs.length ? tableHtml(songs, sk, { album: true }) : '<p class="hint">No songs found.</p>'; markPlaying(); return; }
        if (cat === 'artists') { out.innerHTML = section('Artists', arCards(r.artist && r.artist.id ? [r.artist, ...artists] : artists), true) || '<p class="hint">No artists found.</p>'; return; }
        if (cat === 'albums') { out.innerHTML = section('Albums', alCards(albums), true) || '<p class="hint">No albums found.</p>'; return; }
        if (cat === 'playlists') { out.innerHTML = section('Your playlists', plCards, true) || '<p class="hint">None of your playlists match.</p>'; return; }
        const topHtml = r.artist && r.artist.id
          ? '<button type="button" class="sr-top" data-go="artist" data-arg="' + esc(r.artist.id) + '"><span class="sr-top-art round">' + img(r.artist.art) + '</span><b>' + esc(r.artist.name) + '</b><small>Artist</small></button>'
          : songs[0] ? '<div class="sr-top"><button type="button" class="sr-top-main" data-play="' + sk + ':0"><span class="sr-top-art">' + img(songs[0].art) + '</span><b>' + esc(songs[0].title) + '</b></button><small>Song · ' + artistLinks(songs[0]) + '</small><button type="button" class="sh-play" data-play="' + sk + ':0" aria-label="Play">' + icon('play') + '</button></div>' : '';
        out.innerHTML = (r.showing ? '<p class="hint">Showing results for <b>' + esc(r.showing) + '</b></p>' : '') +
          '<div class="sr-grid">' + (topHtml ? '<div><h2 class="sh-title">Top result</h2>' + topHtml + '</div>' : '') +
          (songs.length ? '<div><h2 class="sh-title">Songs</h2>' + tableHtml(songs.slice(0, 4), sk, { bare: true }) + '</div>' : '') + '</div>' +
          section('Artists', arCards(artists)) + section('Albums', alCards(albums)) + section('Your playlists', plCards) +
          (!songs.length && !topHtml && !plCards ? '<p class="hint">Nothing found for “' + esc(q) + '”.</p>' : '');
        markPlaying();
      });
      draw('all');
    };
  }
  // Browse all: big coloured tiles, each with a tilted cover from your own recent plays (no request); a tile searches
  // its genre or opens that list.
  function BrowseScreen(body, setTitle) {
    setTitle('Browse');
    body.classList.add('sh-page');
    load(body, async () => {
      const recent = await call('recent', 60).catch(() => []);
      const arts = [...new Set(recent.map(t => safeImg(t.art)).filter(Boolean))];
      const tiles = [['Liked songs', '#7a3cff', 'data-go="liked"'], ['Recently played', '#1f7a5c', 'data-go="recent"'],
        ...GENRES.map(([label, q, c]) => [label, c, 'data-bq="' + esc(q) + '"']),
        ['New releases', '#5f7a1f', 'data-bq="new releases"'], ['Workout', '#c2411a', 'data-bq="workout"'], ['Chill', '#2a4a8a', 'data-bq="chill"'], ['Party', '#b0287a', 'data-bq="party"']];
      body.innerHTML = '<h1 class="br-title">Browse all</h1><div class="br-grid">' + tiles.map(([label, c, attrs], i) =>
        '<button type="button" class="br-tile" ' + attrs + ' style="--c:' + esc(c) + '"><b>' + esc(label) + '</b>' + (arts.length ? '<img src="' + esc(smallArt(arts[i % arts.length])) + '" alt="" loading="lazy">' : '') + '</button>').join('') + '</div>';
      body.querySelector('.br-grid').addEventListener('click', e => { const t = e.target.closest('[data-bq]'); if (t) { sInput().value = t.dataset.bq; runSearch(t.dataset.bq); } });
    });
  }

  // ---- 4.8: playlist pages like Spotify's: the cover and a big name on the cover's colour; the round Play, shuffle,
  // download and ⋯, then search in the playlist and the order on the right; Add and Name & details; a table
  // (# · Title · Album · length) and, once the header scrolls away, a bar with Play and the name. At the bottom:
  // Recommended (a radio of the last song, one request, only when you scroll down to it) and Find more, a search that
  // adds straight to the playlist (requests only when you type, like Add songs on the phone).
  const ORDERS = [['custom', 'Custom order'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['length', 'Duration']];
  const albumName = t => (t.album && typeof t.album === 'object' ? t.album.name || t.album.title : t.album) || '';
  function tableHtml(tracks, k, opts = {}) {
    const row = (t, i) => {
      const al = albumName(t), alId = t.albumId || (t.album && t.album.id);
      return '<div class="pp-row" data-id="' + esc(t.id) + '"><button type="button" class="pp-main" data-play="' + k + ':' + i + '">' +
        (opts.bare ? '' : '<span class="pp-n"><i>' + (opts.n ? opts.n[i] : i + 1) + '</i>' + icon('play') + '</span>') + '<span class="pp-art">' + img(t.art) + '</span>' +
        '<span class="pp-t"><b>' + esc(t.title) + '</b><small>' + (t.explicit ? '<em class="pp-e">E</em>' : '') + artistLinks(t) + '</small></span></button>' +
        (opts.album ? '<span class="pp-alb">' + (al ? (alId ? '<span class="alink" data-go="album" data-arg="' + esc(alId) + '" role="link">' + esc(al) + '</span>' : esc(al)) : '') + '</span>' : '') +
        (opts.add ? '<button type="button" class="pp-add' + (opts.add.has(t.id) ? ' on' : '') + '" data-ppadd="' + k + ':' + i + '">' + (opts.add.has(t.id) ? 'Added' : 'Add') + '</button>'
          : '<span class="pp-len">' + (t.duration ? clock(t.duration) : '') + '</span><button type="button" class="pp-more" data-menu="' + k + ':' + i + '" aria-label="More">' + icon('more') + '</button>') + '</div>';
    };
    return '<div class="pp-table' + (opts.album ? ' with-album' : '') + (opts.bare ? ' bare' : '') + (opts.add ? ' adding' : '') + '">' +
      (opts.bare || opts.add ? '' : '<div class="pp-th"><span>#</span><span>Title</span>' + (opts.album ? '<span>Album</span>' : '') + '<span class="pp-th-len">' + icon('clock') + '</span><span></span></div>') +
      tracks.map(row).join('') + '</div>';
  }
  function playlistPage(id, body, setTitle) { if (!active) return false; pageView(body, setTitle, { id }); return true; }
  function listPage(title, fetchTracks, kind, body, setTitle) { if (!active) return false; pageView(body, setTitle, { title, fetchTracks, kind }); return true; }
  function pageView(body, setTitle, src) {
    const screen = body.closest('.screen');
    body.classList.add('pp-page');
    let order = 'custom', filter = '', finder = false, findQ = '', recHtml = '';
    const added = new Set();
    const draw = async () => {
      const p = src.id != null ? await call('playlist', src.id) : { name: src.title, tracks: await src.fetchTracks() };
      if (!body.isConnected) return;
      if (src.id != null && (!p || p.id == null)) { body.innerHTML = '<p class="hint">This playlist was deleted.</p>'; return; }
      setTitle(p.name);
      const mineList = src.id != null, kind = src.kind || 'playlist';
      const art = mineList ? (coverOk(p.cover) && !String(p.cover).startsWith('data:') ? p.cover : (p.arts || [])[0] || (p.tracks.find(t => safeImg(t.art)) || {}).art) : (p.tracks.find(t => safeImg(t.art)) || {}).art;
      const secs = p.tracks.reduce((n, t) => n + (+t.duration || 0), 0);
      const key = t => String(order === 'title' ? t.title : order === 'artist' ? artistLine(t) : albumName(t));
      const sorted = order === 'custom' ? p.tracks : [...p.tracks].sort((a, b) => order === 'length' ? (+a.duration || 0) - (+b.duration || 0) : key(a).localeCompare(key(b), undefined, { sensitivity: 'base' }));
      const fl = filter.toLowerCase(), shown = fl ? sorted.filter(t => (t.title + ' ' + artistLine(t) + ' ' + albumName(t)).toLowerCase().includes(fl)) : sorted;
      const nums = shown.map(t => p.tracks.indexOf(t) + 1);
      const k = reg(shown, { playlistId: mineList ? src.id : undefined, from: [kind === 'chart' ? 'chart' : 'playlist', p.name], refresh: () => draw(), redraw: () => draw() });
      const down = mineList && offlinePl.includes(p.id);
      const cover = mineList ? (plArt(p) || '<span class="studio-glyph">' + icon('music') + '</span>') : kind === 'liked' ? '<span class="studio-glyph liked">' + icon('heartOn') + '</span>' : kind === 'recent' ? '<span class="studio-glyph recent">' + icon('clock') + '</span>' : img(art, '', true);
      const ic = (attrs, glyph, label) => '<button type="button" class="pp-ic" ' + attrs + ' title="' + label + '" aria-label="' + label + '">' + icon(glyph) + '</button>';
      body.innerHTML = '<div class="pp-sticky">' + (p.tracks.length ? '<button type="button" class="pp-play sm" data-play="' + k + ':0" aria-label="Play">' + icon('play') + '</button>' : '') + '<b>' + esc(p.name) + '</b></div>' +
        '<header class="pp-head"><button type="button" class="pp-cover' + (mineList && coverOk(p.cover) ? ' own' : '') + '"' + (mineList ? ' data-pp="cover" title="Change the cover"' : ' tabindex="-1"') + '>' + cover + '</button><div class="pp-meta"><small>' + (kind === 'chart' ? 'Chart' : 'Playlist') + '</small>' +
        '<h1 class="pp-title"' + (mineList ? ' data-pp="rename" title="Rename"' : '') + '>' + esc(p.name) + '</h1><p class="pp-sub"><b>' + (kind === 'chart' ? 'YouTube Music' : p.spotify ? 'From Spotify' : 'You') + '</b> · ' + plural(p.tracks.length, 'song') + (secs ? ', ' + duration(secs * 1000) : '') + '</p></div></header>' +
        '<div class="pp-actions">' + (p.tracks.length ? '<button type="button" class="pp-play" data-play="' + k + ':0" aria-label="Play">' + icon('play') + '</button>' + ic('data-shuffle="' + k + '"', 'shuffle', 'Shuffle') : '') +
        (mineList ? ic('data-pp="dl" aria-pressed="' + down + '"', down ? 'downloaded' : 'download', down ? 'Remove the download' : 'Download') + ic('data-pp="more"', 'more', 'More options') : '') +
        '<span class="sp"></span>' + (p.tracks.length ? '<label class="pp-filter' + (filter ? ' open' : '') + '" title="Search in playlist">' + icon('search') + '<input type="search" placeholder="Search in playlist" value="' + esc(filter) + '" aria-label="Search in this playlist"></label>' +
        '<button type="button" class="pp-order" data-pp="order">' + ORDERS.find(o => o[0] === order)[1] + icon('sortList') + '</button>' : '') + '</div>' +
        (mineList ? '<div class="pp-pills"><button type="button" data-pp="find">' + icon('plus') + 'Add</button><button type="button" data-pp="rename">' + icon('pencil') + 'Name &amp; details</button><button type="button" data-pp="cover">' + icon('camera') + 'Cover</button></div>' : '') +
        (shown.length ? tableHtml(shown, k, { album: true, n: nums }) : '<p class="hint">' + (filter ? 'No song in this playlist matches.' : mineList ? "Let's start building your playlist." : 'Nothing here yet.') + '</p>') +
        (mineList ? '<div class="pp-finder"></div><section class="pp-rec"></section>' : '');
      if (art) tintOf(art).then(c => { if (c && body.isConnected) body.style.setProperty('--pp', c); }).catch(() => {});
      const fin = $('.pp-filter input', body);
      if (fin) fin.oninput = () => { filter = fin.value; const pos = fin.selectionStart; draw().then(() => { const f2 = $('.pp-filter input', body); if (f2) { f2.focus(); f2.setSelectionRange(pos, pos); } }); };
      if (mineList) { drawFinder(p); drawRec(p); }
      markPlaying();
    };
    // Find more / Add: "Let's find something for your playlist", a search box and results with Add; × closes it
    const drawFinder = p => {
      const box = $('.pp-finder', body); if (!box) return;
      const inList = new Set(p.tracks.map(t => t.id));
      if (!finder) { box.innerHTML = '<div class="pp-findmore"><button type="button" data-pp="find">Find more</button></div>'; return; }
      box.innerHTML = '<div class="pp-find"><div class="pp-find-head"><h2>Let\'s find something for your playlist</h2><button type="button" class="pp-x" data-pp="unfind" aria-label="Close" title="Close">' + icon('close') + '</button></div>' +
        '<label class="pp-find-box">' + icon('search') + '<input type="search" placeholder="Search for songs" value="' + esc(findQ) + '"></label><div class="pp-find-out"></div></div>';
      const input = $('.pp-find-box input', box), out = $('.pp-find-out', box);
      let t = 0, seq = 0;
      const run = async () => {
        const q = input.value.trim(), my = ++seq; findQ = input.value;
        if (!q) { out.innerHTML = ''; return; }
        out.innerHTML = spinner;
        try {
          const r = await call('searchSmart', q, 'all', false, false); if (my !== seq || !out.isConnected) return;
          const songs = (r.songs || []).slice(0, 12), k2 = reg(songs, { query: q });
          out.innerHTML = (r.artist && r.artist.id ? '<button type="button" class="pp-find-artist" data-go="artist" data-arg="' + esc(r.artist.id) + '"><span class="pp-art round">' + img(r.artist.art) + '</span><span class="pp-t"><b>' + esc(r.artist.name) + '</b><small>Artist</small></span><i class="chev">' + icon('back') + '</i></button>' : '') +
            (songs.length ? tableHtml(songs, k2, { album: true, bare: true, add: new Set([...inList, ...added]) }) : '<p class="hint">Nothing found.</p>');
        } catch (e) { if (my === seq) out.innerHTML = errBox(e.message); }
      };
      input.oninput = () => { clearTimeout(t); t = setTimeout(run, 400); };
      input.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finder = false; findQ = ''; drawFinder(p); } };
      if (findQ) run(); else setTimeout(() => input.focus(), 30);
    };
    const drawRec = p => {
      const sec = $('.pp-rec', body); if (!sec) return;
      if (recHtml) { sec.innerHTML = recHtml; return; }
      const fill = async () => {
        const inList = new Set(p.tracks.map(t => t.id)), seed = p.tracks[p.tracks.length - 1];
        let list = seed ? await call('radio', seed.id).catch(() => []) : [];
        if (list.length < 10) list = [...list, ...await call('recent', 40).catch(() => []), ...await call('likes').catch(() => [])];
        const seen = new Set(); list = list.filter(t => t && !inList.has(t.id) && !seen.has(t.id) && seen.add(t.id)).slice(0, 10);
        if (!sec.isConnected) return;
        const k3 = reg(list, { from: ['playlist', p.name] });
        sec.innerHTML = recHtml = list.length ? '<h2>Recommended</h2><small>Based on what\'s in this playlist</small>' + tableHtml(list, k3, { album: true, bare: true, add: added }) : '';
      };
      const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { io.disconnect(); fill(); } }, { root: screen });
      io.observe(sec);
    };
    body.addEventListener('click', async e => {
      const add = e.target.closest('[data-ppadd]');
      if (add) {
        e.stopPropagation();
        const r = fromRef(add.dataset.ppadd); if (!r || !r.track || add.classList.contains('on')) return;
        add.classList.add('on'); add.textContent = 'Added'; added.add(r.track.id); recHtml = '';
        try { await call('addToPlaylist', src.id, r.track); await refreshLibrary(); toast('Added ' + r.track.title); const y = screen.scrollTop; await draw(); screen.scrollTop = y; }
        catch (err) { add.classList.remove('on'); add.textContent = 'Add'; added.delete(r.track.id); toast(err.message); }
        return;
      }
      const b = e.target.closest('[data-pp]'); if (!b) return;
      const a = b.dataset.pp, p = src.id != null ? await call('playlist', src.id) : null;
      const redraw = () => draw().catch(err => toast(err.message));
      if (a === 'rename' && p && await renamePlaylist(src.id, p.name)) redraw();
      if (a === 'cover' && p) playlistCoverMenu(p, redraw);
      if (a === 'dl' && p) setPlaylistDownload(src.id, !offlinePl.includes(p.id)).then(redraw);
      if (a === 'more' && p) sheet('<div class="sheet-title">' + esc(p.name) + '</div>', [mi('Rename', 'rename', 'pencil'), mi('Change the cover', 'cover', 'camera'), SEP, mi('Delete playlist', 'delete', 'trash', 'danger')], async act => {
        if (act === 'rename' && await renamePlaylist(src.id, p.name)) redraw();
        if (act === 'cover') playlistCoverMenu(p, redraw);
        if (act === 'delete' && await deletePlaylist(src.id)) back();
      }, 'float');
      if (a === 'order') sheet('<div class="sheet-title">Sort by</div>', ORDERS.map(([key, l]) => [l, key, key === order ? 'checked' : '']), key => { if (key) { order = key; redraw(); } }, 'float');
      if (a === 'find' && p) { finder = true; drawFinder(p); $('.pp-finder', body)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      if (a === 'unfind' && p) { finder = false; findQ = ''; drawFinder(p); }
    });
    // the bar with Play and the name, once the big header has scrolled away
    screen.addEventListener('scroll', () => body.classList.toggle('pp-stuck', screen.scrollTop > 230), { passive: true });
    load(body, draw);
  }

  const shelfControls = () => active ? '<div class="studio-shelf-controls" role="group" aria-label="Shelf navigation">' +
    '<button type="button" data-studio-shelf="-1" aria-label="Scroll shelf left">' + icon('back') + '</button>' +
    '<button type="button" data-studio-shelf="1" aria-label="Scroll shelf right">' + icon('back') + '</button></div>' : '';
  window.OrbitStudio = { openBig, likeTap, likeTip, home, mount, navChanged, library, sync, shelfControls, isActive: () => active, searchInput: () => sInput(), playlist: playlistPage, list: listPage };
})();
