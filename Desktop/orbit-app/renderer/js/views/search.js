'use strict';
// Search screen: songs, artists, albums, Audius; pre-resolves likely clicks.

VIEWS.search = async function (initial, alive) {
  main.innerHTML = `<div class="searchbar"><span class="glass">${icon('search')}</span><input id="q" placeholder="${esc(CONFIG.text.searchPlaceholder)}" spellcheck="false" autocomplete="off"></div>
    <div class="chips s-chips" id="s-chips">${['All', 'Songs', 'Artists', 'Albums'].map((c, i) => `<button class="chip ${i ? '' : 'on'}" data-cat="${c.toLowerCase()}">${c}</button>`).join('')}</div>
    <div id="results"></div>`;
  const q = $('#q'), results = $('#results');
  let category = 'all', lastRes = null;
  $('#s-chips').onclick = e => {
    const c = e.target.closest('[data-cat]'); if (!c) return;
    category = c.dataset.cat;
    document.querySelectorAll('#s-chips .chip').forEach(x => x.classList.toggle('on', x === c));
    if (q.value.trim()) run(); else if (lastRes) renderResults(lastRes);   // a different kind of result is a different search
  };
  q.value = initial || S.lastQuery || '';
  q.focus();
  let timer, seq = 0;
  // Empty search box: recent searches as chips, then coloured browse tiles (a quick way to start a search).
  const showRecent = async () => {
    const recent = await C('searches');
    const browse = (CONFIG.text.browseTiles || []).map((t, i) => `<button class="browse-tile" data-browse="${i}" style="background: ${esc(t.color)}"><span>${esc(t.label)}</span>${t.icon ? `<img class="browse-icon" src="assets/browse/${esc(t.icon)}.svg" style="--rot:${+t.rotate || 0}deg" alt="">` : ''}</button>`).join('');
    results.innerHTML = (recent.length ? `<h2>Recent searches</h2><div class="chips">${recent.map(r => `<span class="chip recent-chip" data-q="${esc(r)}" role="button" tabindex="0"><span>${esc(r)}</span><button class="chip-x" data-x aria-label="Remove ${esc(r)} from recent searches">×</button></span>`).join('')}</div><p><button class="btn" id="clear-s">Clear recent searches</button></p>` : `<div class="empty">${esc(CONFIG.text.searchHint)}</div>`)
      + (browse ? `<h2>Browse</h2><div class="browse-grid">${browse}</div>` : '');
    results.querySelectorAll('.recent-chip').forEach(c => c.onclick = async e => {
      if (e.target.closest('[data-x]')) { await C('removeSearch', c.dataset.q); showRecent(); return; }   // the × removes just this one
      q.value = c.dataset.q; run();
    });
    results.querySelectorAll('[data-browse]').forEach(b => b.onclick = () => { q.value = CONFIG.text.browseTiles[+b.dataset.browse].query; run(); });
    const cl = $('#clear-s'); if (cl) cl.onclick = async () => { await C('clearSearches'); showRecent(); };
  };
  const run = async () => {
    const text = q.value.trim();
    S.lastQuery = text;
    if (!text) return showRecent();
    const my = ++seq;
    const t0 = performance.now();
    if (!navigator.onLine) {   // say so straight away instead of waiting for timeouts
      results.innerHTML = `<div class="empty"><strong>You're offline.</strong><br>Search needs an internet connection. Your library, playlists and Liked songs still open from the sidebar.<br><br><button class="btn" id="s-retry">Try again</button></div>`;
      $('#s-retry').onclick = () => run();
      return;
    }
    results.innerHTML = `<p class="sub">Searching for “${esc(text)}”…</p>` + '<div class="skeleton"></div>'.repeat(6);
    const audiusP = (!feature('audius') || !['all', 'songs'].includes(category)) ? Promise.resolve([]) : C('searchAudius', text).catch(() => []);
    let res;
    try { res = await C('searchSmart', text, category); } catch (e) {
      if (my !== seq || !alive()) return;
      const engineDown = /engine/i.test(errText(e));
      results.innerHTML = `<div class="empty"><strong>Search didn't work.</strong><br>${esc(errText(e))}<br><br>
        <button class="btn primary" id="s-retry">Try again</button> ${engineDown ? '<button class="btn" id="s-fix">Repair music engine</button>' : ''}</div>`;
      $('#s-retry').onclick = async () => { results.innerHTML = '<p class="sub">Restarting the music engine…</p>'; await C('restartEngine'); run(); };
      const fix = $('#s-fix');
      if (fix) fix.onclick = async () => {
        results.innerHTML = '<p class="sub">Installing the music engine (about a minute)…</p>';
        try { await C('updateEngine'); } catch (err) { results.innerHTML = `<div class="empty">Repair failed: ${esc(errText(err))}</div>`; return; }
        run();
      };
      return;
    }
    if (my !== seq || !alive()) return;
    lastRes = { res, text, my, t0, audiusP };
    dlog('', `search "${text}": ${res.artist ? `artist ${res.artist.name}, ` : ''}${res.songs.length} songs in ${Math.round(performance.now() - t0)} ms`);
    renderResults(lastRes);
  };
  // Draws the results for the current category chip. Called on every new search and on chip changes.
  function renderResults({ res, text, my, audiusP }) {
    const { songs, artist, artists, albums } = res;
    const live = () => my === seq && alive();
    const onPlay = { ctx: { onPlay: () => C('addSearch', text) } };
    // The likeliest clicks get resolved while the user reads: this hides most of the start-up delay.
    // Staged so half-typed queries don't trigger a burst: the first few at once, the rest only if no newer search has started.
    const preload = list => {
      setTimeout(() => { if (live()) C('prefetch', list.slice(0, CONFIG.search.prefetchEarly)); }, CONFIG.search.prefetchDelayMs);
      setTimeout(() => { if (live()) C('prefetch', list); }, CONFIG.search.prefetchRestDelayMs);
    };
    const show = k => category === 'all' || category === k;
    results.innerHTML = `${res.showing ? `<p class="sub">Showing results for <b>${esc(res.showing)}</b></p>` : ''}<div id="r-top"></div>${show('songs') ? '<h2>Songs</h2><div id="r-songs"></div>' : ''}${show('artists') ? '<div id="r-artists"></div>' : ''}${show('albums') ? '<div id="r-albums"></div>' : ''}<div id="r-audius"></div>`;

    if (artist && show('songs')) {
      // The query is an artist's name: their profile and popular songs come first.
      $('#r-top').innerHTML = `<div class="top-artist"><div class="card top-card" id="r-artist-card">
          ${safeImg(artist.art) ? `<img src="${esc(safeImg(artist.art))}" alt="">` : '<div class="noart"></div>'}
          <div class="t">${esc(artist.name)}</div><div class="sub">Artist · open profile</div></div>
        <div><h2 class="flush">Popular</h2><div id="r-popular"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div></div>`;
      $('#r-artist-card').onclick = () => { C('addSearch', text); go('artist', artist.id); };
      C('artist', artist.id).then(a => {
        if (!live()) return;
        const top = a.songs.slice(0, CONFIG.search.artistTopSongs);
        $('#r-popular').innerHTML = '';
        $('#r-popular').append(trackList(top, { ...onPlay, prefetch: 0 }));
        hydrateIcons($('#r-popular')); highlightPlaying();
        preload(top.slice(0, CONFIG.search.prefetchTopResults));
      }).catch(() => { if (live()) $('#r-popular').innerHTML = '<div class="sub">Couldn\'t load popular songs.</div>'; });
    }
    if (show('songs')) {
      if (!songs.length) $('#r-songs').innerHTML = `<div class="empty">No songs found for “${esc(text)}”.</div>`;
      else {
        $('#r-songs').append(trackList(songs, { ...onPlay, prefetch: 0 }));
        if (!artist) preload(songs.slice(0, CONFIG.search.prefetchTopResults));
      }
    }
    const otherArtists = artists.filter(a => !artist || a.id !== artist.id);
    if (show('artists') && otherArtists.length) {
      $('#r-artists').innerHTML = '<h2>Artists</h2>' + cards(otherArtists.map(a => ({ ...a, subtitle: 'Artist' })), 'artist');
      $('#r-artists').onclick = e => { const c = e.target.closest('.card'); if (c) { C('addSearch', text); go('artist', otherArtists[+c.dataset.i].id); } };
    }
    if (show('albums') && albums.length) {
      $('#r-albums').innerHTML = '<h2>Albums</h2>' + cards(albums.map(a => ({ ...a, subtitle: [a.year, a.artists.join(', ')].filter(Boolean).join(' · ') })), 'album');
      $('#r-albums').onclick = e => { const c = e.target.closest('.card'); if (c) { C('addSearch', text); go('album', albums[+c.dataset.i].id); } };
    }
    hydrateIcons(results); highlightPlaying();
    if (show('songs')) audiusP.then(list => {
      if (my !== seq || !alive() || !list.length) return;
      $('#r-audius').innerHTML = '<h2>Independent artists on Audius</h2>';
      $('#r-audius').append(trackList(list.slice(0, CONFIG.search.audiusResults), { ctx: { onPlay: () => C('addSearch', text) } }));
      hydrateIcons($('#r-audius'));
    });
  }
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, CONFIG.search.debounceMs); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); C('addSearch', q.value); run(); } });
  run();
};
