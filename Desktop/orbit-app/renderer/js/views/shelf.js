'use strict';
// "Show all" for a home shelf: the full list of songs from that shelf.

VIEWS.shelf = async function (_, alive) {
  const s = S.showAll;
  if (!s) return go('home');
  main.innerHTML = `<div class="hero-plain"><div class="kind">Shelf</div><h1>${esc(s.title)}</h1><div class="sub">${s.items.length} songs</div></div>
    <div class="actions"><button class="big-play" id="sh-play" aria-label="Play">${icon('play')}</button></div><div id="sh-tracks"></div>`;
  if (!alive()) return;
  $('#sh-tracks').append(trackList(s.items, { numbered: true }));
  $('#sh-play').onclick = () => s.items.length && playContext(s.items, 0);
};
