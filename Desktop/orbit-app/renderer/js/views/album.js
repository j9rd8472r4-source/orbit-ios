'use strict';
// Album page.

VIEWS.album = async function (id, alive) {
  main.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  const a = await C('album', id);
  if (!alive()) return;
  const total = a.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  main.innerHTML = `<div class="hero ambient" ${ambient(a.art)}>${safeImg(a.art) ? `<img src="${esc(safeImg(a.art))}" alt="">` : ''}<div><div class="kind">Album</div><h1>${esc(a.title)}</h1>
    <div class="sub">${esc(a.artists.join(', '))} · ${esc(a.year || '')} · ${a.tracks.length} songs, ${Math.round(total / 60)} min</div></div></div>
    <div class="actions"><button class="big-play" id="al-play" aria-label="Play">${icon('play')}</button></div><div id="al-tracks"></div>`;
  $('#al-tracks').append(trackList(a.tracks, { numbered: true }));
  $('#al-play').onclick = () => a.tracks.length && playContext(a.tracks, 0);
};
