'use strict';
// Likes, playlists sidebar and the per-track context menu.

async function toggleLike(t) {
  const on = await C('toggleLike', t);
  on ? S.liked.add(t.id) : S.liked.delete(t.id);
  toast(on ? 'Added to Liked songs' : 'Removed from Liked songs');
  document.querySelectorAll(`.like[data-id="${CSS.escape(t.id)}"]`).forEach(b => b.classList.toggle('on', on));
  renderNowPlaying();
  if (S.view && S.view.name === 'liked') go('liked');
}
const MORE_BTN = `<button class="more-btn" data-more aria-label="More options">${icon('more')}</button>`;   // the hover "⋯"
// Library sidebar: Liked songs is pinned at the top; playlists and (later) artists/albums follow, filtered by the chips.
S.libFilter = 'playlists';
let libLists = [];
const libArt = (art, round) => (safeImg(art) ? `<img class="lib-art ${round ? 'round' : ''}" src="${esc(safeImg(art))}" alt="" loading="lazy">` : `<span class="lib-art ${round ? 'round' : ''}">${icon('music')}</span>`);
async function renderPlaylists() {
  libLists = await C('playlists');
  const liked = S.liked.size;
  const rows = [];
  if (S.libFilter === 'playlists') {
    rows.push(`<a class="lib-row ${S.view && S.view.name === 'liked' ? 'active' : ''}" data-go="liked">
      <span class="lib-art liked-art">${icon('heart')}</span><span class="lib-text"><span class="ellipsis">Liked songs</span><span class="sub ellipsis">Playlist · ${liked} songs</span></span>${MORE_BTN}</a>`);
    rows.push(...libLists.map(p => `<a class="lib-row ${S.view && S.view.name === 'playlist' && S.view.arg == p.id ? 'active' : ''}" data-pl="${p.id}">
      <span class="lib-art">${icon('music')}</span><span class="lib-text"><span class="ellipsis">${esc(p.name)}</span><span class="sub ellipsis">Playlist · ${p.count} ${p.count === 1 ? 'song' : 'songs'}</span></span>${MORE_BTN}</a>`));
  } else if (S.libFilter === 'artists') {
    rows.push(...(await C('libraryArtists')).map(a => `<a class="lib-row ${S.view && S.view.name === 'artist' && S.view.arg === a.id ? 'active' : ''}" data-artist-id="${esc(a.id)}">
      ${libArt(a.art, true)}<span class="lib-text"><span class="ellipsis">${esc(a.name)}</span><span class="sub ellipsis">Artist</span></span></a>`));
    if (!rows.length) rows.push('<div class="sub lib-empty">Artists you play or like will show up here.</div>');
  } else {
    rows.push(...(await C('libraryAlbums')).map(a => `<a class="lib-row ${S.view && S.view.name === 'album' && S.view.arg === a.id ? 'active' : ''}" data-album-id="${esc(a.id)}">
      ${libArt(a.art)}<span class="lib-text"><span class="ellipsis">${esc(a.title)}</span><span class="sub ellipsis">Album · ${esc(a.artist)}</span></span></a>`));
    if (!rows.length) rows.push('<div class="sub lib-empty">Albums you play or like will show up here.</div>');
  }
  $('#playlist-list').innerHTML = rows.join('');
  document.querySelectorAll('#lib-chips .chip').forEach(c => c.classList.toggle('on', c.dataset.filter === S.libFilter));
  return libLists;
}
$('#lib-chips').onclick = e => { const c = e.target.closest('[data-filter]'); if (c) { S.libFilter = c.dataset.filter; renderPlaylists(); } };
// The "⋯" options for a library playlist row (p = {id, name}; null = Liked songs).
function playlistMenu(e, p) {
  const play = { label: 'Play', run: async () => { const tracks = p ? (await C('playlist', p.id)).tracks : await C('likes'); if (tracks.length) playContext(tracks, 0); else toast('Nothing in it yet'); } };
  if (!p) return menu(e.clientX, e.clientY, [play]);
  const viewing = () => S.view && S.view.name === 'playlist' && S.view.arg == p.id;
  menu(e.clientX, e.clientY, [
    play,
    { label: 'Add to queue', run: async () => queueAll((await C('playlist', p.id)).tracks) },
    '-',
    { label: 'Rename…', run: async () => { const n = await askText('Rename playlist', p.name); if (n) { await C('renamePlaylist', p.id, n); renderPlaylists(); if (viewing()) go('playlist', p.id); } } },
    { label: 'Delete playlist…', run: async () => {
      if (!await askConfirm(`Delete “${p.name}”?`, 'The playlist is removed. The songs themselves stay in your history and library.', 'Delete')) return;
      await C('deletePlaylist', p.id); const wasViewing = viewing(); renderPlaylists(); if (wasViewing) go('home'); toast(`Deleted ${p.name}`);
    } },
  ]);
}
$('#playlist-list').onclick = e => {
  const row = e.target.closest('.lib-row');
  if (e.target.closest('[data-more]') && row) {   // the "⋯" button: options instead of opening
    e.stopPropagation();
    return playlistMenu(e, row.dataset.pl ? libLists.find(p => p.id == row.dataset.pl) : null);
  }
  const a = e.target.closest('[data-pl]'), l = e.target.closest('[data-go]'), ar = e.target.closest('[data-artist-id]'), al = e.target.closest('[data-album-id]');
  if (a) go('playlist', +a.dataset.pl);
  if (l) go(l.dataset.go);
  if (ar) go('artist', ar.dataset.artistId);
  if (al) go('album', al.dataset.albumId);
};
$('#new-playlist').onclick = async () => { const n = await askText('New playlist'); if (n) { const id = await C('createPlaylist', n); await renderPlaylists(); go('playlist', id); } };

async function trackMenu(e, t, ctx = {}) {
  const lists = await C('playlists');
  const items = [
    { label: 'Play next', run: () => addToQueue(t, true) },
    { label: 'Add to queue', run: () => addToQueue(t) },
    '-',
    { label: S.liked.has(t.id) ? 'Remove from Liked songs' : 'Save to Liked songs', run: () => toggleLike(t) },
    ...lists.map(p => ({ label: `Add to “${p.name}”`, run: async () => { await C('addToPlaylist', p.id, t); toast(`Added to ${p.name}`); renderPlaylists(); } })),
    { label: 'Add to new playlist…', run: async () => { const n = await askText('New playlist'); if (n) { const id = await C('createPlaylist', n); await C('addToPlaylist', id, t); renderPlaylists(); toast(`Added to ${n}`); } } },
    '-',
  ];
  if (t.source === 'ytmusic') items.push({ label: 'Start song radio', run: async () => { toast('Building radio…'); const r = await C('radio', t.id); playContext([t, ...r.filter(x => x.id !== t.id)], 0); } });
  if (t.source === 'ytmusic') items.push({ label: 'Watch music video', run: () => C('openVideo', t.id).catch(() => toast("Couldn't open the video")) });
  const a = (t.artists || []).find(a => a.id);
  if (a) items.push({ label: `Go to ${a.name}`, run: () => go('artist', a.id) });
  if (t.albumId) items.push({ label: 'Go to album', run: () => go('album', t.albumId) });
  if (ctx.playlistId) items.push('-', { label: 'Remove from this playlist', run: async () => { await C('removeFromPlaylist', ctx.playlistId, t.id); go('playlist', ctx.playlistId); renderPlaylists(); } });
  menu(e.clientX, e.clientY, [...items, ...(ctx.extra || [])]);   // ctx.extra: screen-specific options, e.g. "Hide from Home"
}
