'use strict';
// Playlist page (rename/delete).

VIEWS.playlist = async function (id, alive) {
  const p = await C('playlist', id);
  if (!alive()) return;
  if (!p.id) return go('home');
  main.innerHTML = `<div class="hero"><div><div class="kind">Playlist</div><h1>${esc(p.name)}</h1><div class="sub">${p.tracks.length} songs</div></div></div>
    <div class="actions"><button class="big-play" id="p-play" aria-label="Play">${icon('play')}</button><button class="btn" id="p-rename">Rename</button><button class="btn" id="p-del">Delete</button></div><div id="p-tracks"></div>`;
  if (!p.tracks.length) $('#p-tracks').innerHTML = '<div class="empty">Add songs with the ⋯ menu on any song.</div>';
  else $('#p-tracks').append(trackList(p.tracks, { numbered: true, ctx: { playlistId: id } }));
  $('#p-play').onclick = () => p.tracks.length && playContext(p.tracks, 0);
  $('#p-rename').onclick = async () => { const n = await askText('Rename playlist', p.name); if (n) { await C('renamePlaylist', id, n); go('playlist', id); } };
  $('#p-del').onclick = async () => { await C('deletePlaylist', id); toast(`Deleted ${p.name}`); go('home'); };
};
