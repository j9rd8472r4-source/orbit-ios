'use strict';
// Lyrics, karaoke style: the playing song's words, the current line lit and kept in the middle, sung lines dimmed.
// Click a line to jump there. Synced lyrics come from LRCLIB via main (core/lyrics.js); plain lyrics show without timing.
// The mic button in the player bar (or L) opens this screen and closes it again.

let lyricsShown = null, lyricsLines = [], lyricsLine = -2, lyricsRaf = 0, lyricsScrolledAt = 0, lyricsBack = null;

VIEWS.lyrics = async function (_, alive) {
  const t = S.play ? S.play.track : current();
  lyricsShown = t ? t.id : null; lyricsLines = []; lyricsLine = -2;
  if (!t) { main.innerHTML = '<div class="empty">Play a song to see its lyrics.</div>'; return; }
  main.innerHTML = `<div class="lyrics ambient" ${ambient(t.art)}>
    <div class="ly-head"><div class="kind">Lyrics</div><div class="ly-song">${esc(t.title)} · ${esc(artistNames(t))}</div></div>
    <div id="ly-body"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>`;
  let ly = null, failed = false;
  try { ly = await C('lyrics', t); } catch { failed = true; }
  if (!alive() || lyricsShown !== t.id) return;
  const body = $('#ly-body');
  if (failed) { body.innerHTML = `<div class="ly-note">Couldn't reach the lyrics service. ${navigator.onLine ? 'Try again in a moment.' : 'You\'re offline.'}</div>`; return; }
  if (!ly || (!ly.synced.length && !ly.plain.length)) {
    body.innerHTML = `<div class="ly-note">${ly && ly.instrumental ? 'This one is instrumental.' : 'No lyrics found for this song.'}</div>`;
    return;
  }
  if (ly.synced.length) {
    lyricsLines = ly.synced;
    body.innerHTML = ly.synced.map((l, k) => `<p class="ly-line" data-k="${k}">${l.text ? esc(l.text) : '♪'}</p>`).join('');
    body.onclick = e => { const p = e.target.closest('.ly-line'); if (p) { audio.currentTime = lyricsLines[+p.dataset.k].t; lyricsScrolledAt = 0; } };
  } else {
    $('.lyrics').classList.add('unsynced');
    body.innerHTML = ly.plain.map(l => (l.trim() ? `<p class="ly-line">${esc(l)}</p>` : '<p class="ly-gap"></p>')).join('')
      + '<div class="ly-note">These lyrics aren\'t synced to the song.</div>';
  }
  body.insertAdjacentHTML('beforeend', '<div class="ly-note">Lyrics from LRCLIB</div>');
  if (!lyricsRaf) lyricsRaf = requestAnimationFrame(lyricsTick);
};

// Follows the song: lights the current line, centres it (unless you scrolled in the last few seconds), and reloads on a new song.
function lyricsTick() {
  lyricsRaf = 0;
  if (!S.view || S.view.name !== 'lyrics') return;
  const t = S.play ? S.play.track : current();
  if (t && t.id !== lyricsShown) { go('lyrics'); return; }
  if (lyricsLines.length) {
    const now = (audio.currentTime || 0) + 0.15;   // light a line just before it's sung
    let i = -1;
    while (i + 1 < lyricsLines.length && lyricsLines[i + 1].t <= now) i++;
    if (i !== lyricsLine) {
      lyricsLine = i;
      main.querySelectorAll('.ly-line').forEach((p, k) => { p.classList.toggle('past', k < i); p.classList.toggle('now', k === i); });
      const p = main.querySelector(`.ly-line[data-k="${i}"]`);
      if (p && Date.now() - lyricsScrolledAt > 3000) p.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
  lyricsRaf = requestAnimationFrame(lyricsTick);
}

function toggleLyrics() {
  const open = S.view && S.view.name === 'lyrics';
  if (open) { const b = lyricsBack || { name: 'home' }; lyricsBack = null; go(b.name, b.arg); }
  else { lyricsBack = S.view; go('lyrics'); }
}

main.addEventListener('wheel', () => { lyricsScrolledAt = Date.now(); }, { passive: true });
$('#btn-lyrics').onclick = toggleLyrics;
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key.toLowerCase() === 'l') toggleLyrics();
});
// The mic button stays lit while the lyrics screen is open.
new MutationObserver(() => $('#btn-lyrics').classList.toggle('on', !!S.view && S.view.name === 'lyrics')).observe(main, { childList: true });
