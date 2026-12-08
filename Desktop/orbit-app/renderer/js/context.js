'use strict';
// Right-click menus. The rule: right-click gives the same options as the hover "⋯" for that thing.
// Song rows (tracklist.js), Home tiles / banner / quick-play (views/home.js) wire their own. This file adds the rest in one place:
//   sidebar library rows · artist and album cards · queue rows · the now-playing bar · stats rows · Home section titles' menus
//   are in home.js · cut / copy / paste in text fields.

// Options for an artist or an album that has no tracks loaded yet (cards, library rows, stats): fetch on demand.
async function entityMenu(e, kind, id, name) {
  if (kind === 'album') {
    return menu(e.clientX, e.clientY, [
      { label: 'Open album', run: () => go('album', id) },
      { label: 'Play album', run: async () => { const a = await C('album', id); if (a.tracks.length) playContext(a.tracks, 0); else toast('No songs found'); } },
      { label: 'Add album to queue', run: async () => queueAll((await C('album', id)).tracks) },
    ]);
  }
  menu(e.clientX, e.clientY, [
    { label: 'Open artist', run: () => go('artist', id) },
    { label: 'Play popular songs', run: async () => { const a = await C('artist', id); if (a.songs.length) playContext(a.songs, 0); else toast('No songs found'); } },
    { label: 'Start artist radio', run: async () => { const a = await C('artist', id); if (!a.songs.length) return toast('No songs found'); toast(`Building ${name || 'artist'} radio…`); playContext(await C('radio', a.songs[0].id), 0); } },
  ]);
}

document.addEventListener('contextmenu', e => {
  if (e.defaultPrevented) return;                       // a list with its own right-click menu already handled it
  const t = e.target;

  // Text fields: cut / copy / paste / select all (cut and copy only when something is selected).
  const field = t.closest('input, textarea');
  if (field) {
    if (!/^(range|checkbox|radio|button)$/.test(field.type)) {
      e.preventDefault();
      const selected = field.selectionStart !== field.selectionEnd;
      menu(e.clientX, e.clientY, [
        ...(selected ? [{ label: 'Cut', run: () => C('edit', 'cut') }, { label: 'Copy', run: () => C('edit', 'copy') }] : []),
        { label: 'Paste', run: () => C('edit', 'paste') },
        { label: 'Select all', run: () => C('edit', 'selectAll') },
      ]);
    }
    return;
  }

  // Sidebar library rows: playlists, Liked songs, artists, albums
  const row = t.closest('.lib-row');
  if (row) {
    e.preventDefault();
    const name = (row.querySelector('.lib-text > span') || {}).textContent || '';
    if (row.dataset.artistId) return entityMenu(e, 'artist', row.dataset.artistId, name);
    if (row.dataset.albumId) return entityMenu(e, 'album', row.dataset.albumId, name);
    return playlistMenu(e, row.dataset.pl ? libLists.find(p => p.id == row.dataset.pl) : null);
  }

  // Artist / album cards (search results, discographies, stats)
  const card = t.closest('.card[data-eid]');
  if (card && /^(artist|album)$/.test(card.dataset.kind)) { e.preventDefault(); return entityMenu(e, card.dataset.kind, card.dataset.eid, card.dataset.ename); }

  // Queue rows
  const q = t.closest('.qrow');
  if (q) {
    const i = +q.dataset.i, song = S.queue[i];
    if (!song) return;
    e.preventDefault();
    const notCurrent = i !== S.index;
    return trackMenu(e, song, { extra: notCurrent ? ['-', { label: 'Play now', run: () => playIndex(i) },
      { label: 'Remove from queue', run: () => { S.queue.splice(i, 1); if (i <= S.manualEnd) S.manualEnd--; renderQueue(); } }] : [] });
  }

  // The now-playing bar (artwork, title, artist): the song menu plus a way to report a wrong recording
  if (t.closest('.now')) {
    const song = S.play ? S.play.track : current();
    if (!song) return;
    e.preventDefault();
    return trackMenu(e, song, { extra: song.source === 'ytmusic' ? ['-', { label: 'Wrong or altered recording? Find another', run: reportWrong }] : [] });
  }

  // Stats page rows
  const srow = t.closest('.srow');
  if (srow && S.statsSongs && S.statsSongs[+srow.dataset.i]) { e.preventDefault(); return trackMenu(e, S.statsSongs[+srow.dataset.i], {}); }
  const sa = t.closest('.stat-artist');
  if (sa && S.statsArtists && S.statsArtists[+sa.dataset.i] && S.statsArtists[+sa.dataset.i].id) {
    e.preventDefault(); const a = S.statsArtists[+sa.dataset.i]; return entityMenu(e, 'artist', a.id, a.name);
  }
});
