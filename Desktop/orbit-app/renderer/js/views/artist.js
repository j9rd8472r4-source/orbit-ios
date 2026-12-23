'use strict';
// Artist page.

VIEWS.artist = async function (id, alive) {
  main.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  const a = await C('artist', id);
  if (!alive()) return;
  main.innerHTML = `<div class="hero round ambient" ${ambient(a.art)}>${safeImg(a.art) ? `<img src="${esc(safeImg(a.art))}" alt="">` : ''}<div><div class="kind">Artist</div><h1>${esc(a.name)}</h1></div></div>
    <div class="actions"><button class="big-play" id="a-play" aria-label="Play">${icon('play')}</button><button class="btn" id="a-radio">Artist radio</button></div><h2>Popular</h2><div id="a-songs"></div><div id="a-albums"></div>`;
  $('#a-songs').append(trackList(a.songs, { numbered: true }));
  $('#a-play').onclick = () => a.songs.length && playContext(a.songs, 0);
  $('#a-radio').onclick = async () => { if (!a.songs.length) return; const r = await C('radio', a.songs[0].id); playContext(r, 0); };
  if (a.albums.length) {
    $('#a-albums').innerHTML = '<h2>Discography</h2>' + cards(a.albums.map(x => ({ ...x, subtitle: x.year || '' })), 'album');
    $('#a-albums').onclick = e => { const c = e.target.closest('.card'); if (c) go('album', a.albums[+c.dataset.i].id); };
  }
};
