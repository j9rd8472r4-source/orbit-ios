'use strict';
// Reusable song list and card grid components.

function trackList(tracks, { numbered = false, ctx = {}, prefetch = CONFIG.search.prefetchListRows } = {}) {
  const el = document.createElement('div');
  el.className = 'tracks';
  el.innerHTML = tracks.map((t, i) => `<div class="row" data-i="${i}" data-id="${esc(t.id)}">
    <span class="num"><span class="num-text">${numbered ? i + 1 : ''}</span>${EQ}</span>
    ${safeImg(t.art) ? `<img src="${esc(safeImg(t.art))}" alt="" loading="lazy">` : '<div class="noart"></div>'}
    <div class="ellipsis"><div class="r-title ellipsis">${esc(t.title)}${t.explicit ? '<span class="tag">E</span>' : ''}${t.source === 'audius' ? '<span class="tag">AUDIUS</span>' : ''}${t.kind === 'video' ? '<span class="tag" title="A music video. The studio version is played instead when one exists; otherwise the video audio, which may include talking or an intro/outro">MUSIC VIDEO</span>' : ''}</div>
      <div class="sub ellipsis">${(t.artists || []).map(a => a.id ? `<a data-artist="${esc(a.id)}">${esc(a.name)}</a>` : esc(a.name)).join(', ')}</div></div>
    <div class="sub ellipsis">${t.albumId ? `<a data-album="${esc(t.albumId)}">${esc(t.album || '')}</a>` : esc(t.album || '')}</div>
    <button class="icon-btn like ${S.liked.has(t.id) ? 'on' : ''}" data-id="${esc(t.id)}" title="Save to Liked songs" aria-label="Like">${icon('heart')}</button>
    <span class="dur">${t.duration ? fmt(t.duration) : ''}</span>
    <button class="icon-btn more" title="More" aria-label="More options">${icon('more')}</button></div>`).join('');
  // The first songs of any list (album, artist, playlist, liked...) are the likeliest clicks: resolve them while the page is read.
  // (Search passes prefetch: 0 and does its own, staged pre-loading so half-typed queries don't trigger a burst.)
  if (prefetch) setTimeout(() => C('prefetch', tracks.slice(0, prefetch)), CONFIG.search.prefetchDelayMs);
  let hoverTimer;
  el.addEventListener('click', e => {
    const row = e.target.closest('.row'); if (!row) return;
    const t = tracks[+row.dataset.i];
    const ar = e.target.closest('[data-artist]'), al = e.target.closest('[data-album]');
    if (ar) return go('artist', ar.dataset.artist);
    if (al) return go('album', al.dataset.album);
    if (e.target.closest('.like')) return toggleLike(t);
    if (e.target.closest('.more')) return trackMenu(e, t, ctx);
    if (ctx.onPlay) ctx.onPlay(t);
    playContext(tracks, +row.dataset.i);
  });
  el.addEventListener('contextmenu', e => { const row = e.target.closest('.row'); if (row) { e.preventDefault(); trackMenu(e, tracks[+row.dataset.i], ctx); } });
  // Hovering a row for a moment is a strong hint it will be clicked: resolve it ahead of time.
  el.addEventListener('mouseover', e => {
    const row = e.target.closest('.row'); if (!row || row.dataset.pre) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { row.dataset.pre = 1; C('prefetch', [tracks[+row.dataset.i]]); }, CONFIG.search.hoverPrefetchMs);
  });
  return el;
}
// Marks every place the current song appears (list rows, tiles, quick-play tiles, queue, stats rows) with .playing, which shows
// the animated equalizer and the accent colour. Call it after anything that draws songs; updatePlayButton() calls it on change.
function highlightPlaying() {
  const id = S.play && S.play.track && S.play.track.id;
  document.querySelectorAll('.row[data-id], .tile[data-id], .quick-item[data-id], .qrow[data-id], .srow[data-id]').forEach(el => el.classList.toggle('playing', !!id && el.dataset.id === id));
}
function cards(items, kind) {
  return `<div class="grid">${items.map((x, i) => `<div class="card ${kind === 'artist' ? 'round' : ''}" data-kind="${kind}" data-i="${i}" data-eid="${esc(x.id || '')}" data-ename="${esc(x.title || x.name || '')}">
    ${safeImg(x.art) ? `<img src="${esc(safeImg(x.art))}" alt="" loading="lazy">` : '<div class="noart"></div>'}
    <div class="t ellipsis">${esc(x.title || x.name)}</div><div class="sub ellipsis">${esc(x.subtitle || '')}</div></div>`).join('')}</div>`;
}
