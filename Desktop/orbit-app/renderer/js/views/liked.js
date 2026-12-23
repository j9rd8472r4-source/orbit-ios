'use strict';
// Liked songs.

VIEWS.liked = async function (_, alive) {
  const likes = await C('likes');
  if (!alive()) return;
  main.innerHTML = `<div class="hero"><div><div class="kind">Library</div><h1>Liked songs</h1><div class="sub">${likes.length} songs</div></div></div>
    <div class="actions"><button class="big-play" id="l-play" aria-label="Play">${icon('play')}</button></div><div id="l-tracks"></div>`;
  if (!likes.length) $('#l-tracks').innerHTML = '<div class="empty">Songs you like will appear here. Click the heart next to any song.</div>';
  else $('#l-tracks').append(trackList(likes, { numbered: true }));
  $('#l-play').onclick = () => likes.length && playContext(likes, 0);
};
