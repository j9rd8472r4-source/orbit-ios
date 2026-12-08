'use strict';
// Startup. Loaded LAST so every other module is defined before boot() runs.

async function boot() {
  hydrateIcons();
  S.prefs = await C('prefs');
  loadHidden();
  applyTheme(S.prefs.theme || CONFIG.theme.default);
  setVolume(S.prefs.volume ?? CONFIG.playback.defaultVolume);
  if (!CONFIG.features.diagnosticsButton) $('#btn-diag').hidden = true;
  S.liked = new Set(await C('likedIds'));
  const sess = S.prefs.session;
  if (sess && sess.queue && sess.queue.length) {
    S.queue = sess.queue; S.index = Math.min(sess.index, sess.queue.length - 1); S.manualEnd = S.index;
    S.resumeAt = sess.position || 0; S.repeat = sess.repeat || 'off';
    $('#btn-repeat').classList.toggle('on', S.repeat !== 'off');
    $('#btn-repeat').innerHTML = icon(S.repeat === 'one' ? 'repeat1' : 'repeat');
    renderNowPlaying();
    $('#t-pos').textContent = fmt(S.resumeAt);
    $('#t-dur').textContent = fmt(current().duration);   // no audio loaded yet: show the catalogue length
    if (current().duration) { const v = S.resumeAt / current().duration * 1000; $('#seek').value = v; $('#seek').style.setProperty('--p', v / 10 + '%'); }
    C('prefetch', [current()]); // so pressing play after launch is instant
  } else {
    // Warm the engine: the first stream lookup after launch is ~2x slower (the site's player code loads).
    C('recent', 1).then(r => { if (r[0]) C('prefetch', r); });
  }
  updatePlayButton();
  C('engineStatus').then(s => { if (!s.ok) setStatus(s.error, true); });
  if (new URLSearchParams(location.search).get('bench')) return runBenchmark();
  // Pictures first, so no screen opens onto blank covers: last Home feed, recent plays, likes, library artists and albums.
  for (const name of ['homeFeedCached', 'likes', 'libraryArtists', 'libraryAlbums']) C(name).then(preloadAll).catch(() => {});
  C('recent', 60).then(preloadAll).catch(() => {});
  go('home');
}

boot();
