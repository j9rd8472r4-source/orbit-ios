'use strict';
// Bottom player bar wiring and keyboard shortcuts.

$('#btn-play').onclick = togglePlay;
$('#btn-next').onclick = () => next();
$('#btn-prev').onclick = prev;
$('#btn-wrong').onclick = reportWrong;
$('#btn-shuffle').onclick = () => {
  S.shuffle = !S.shuffle;
  if (S.shuffle) shuffleRest();
  else if (S.original) { const cur = current(); S.queue = S.original; S.index = Math.max(0, S.queue.indexOf(cur)); S.original = null; }
  $('#btn-shuffle').classList.toggle('on', S.shuffle); renderQueue(); prefetchUpcoming(); preloadNext();
};
$('#btn-repeat').onclick = () => {
  S.repeat = { off: 'all', all: 'one', one: 'off' }[S.repeat];
  $('#btn-repeat').classList.toggle('on', S.repeat !== 'off');
  $('#btn-repeat').innerHTML = icon(S.repeat === 'one' ? 'repeat1' : 'repeat');
  $('#btn-repeat').title = `Repeat: ${S.repeat}`;
};
$('#np-like').onclick = () => current() && toggleLike(S.play ? S.play.track : current());
$('#btn-queue').onclick = () => { $('#queue').hidden = !$('#queue').hidden; $('#btn-queue').classList.toggle('on', !$('#queue').hidden); renderQueue(); };
$('#btn-diag').onclick = toggleDiag;
function toggleDiag() { $('#diag').hidden = !$('#diag').hidden; $('#btn-diag').classList.toggle('on', !$('#diag').hidden); renderDiag(); }
const seek = $('#seek');
seek.oninput = () => { seeking = true; const d = audio.duration || (current() && current().duration) || 0; $('#t-pos').textContent = fmt(seek.value / 1000 * d); seek.style.setProperty('--p', seek.value / 10 + '%'); };
seek.onchange = () => { const d = audio.duration; if (isFinite(d)) audio.currentTime = seek.value / 1000 * d; seeking = false; };
const vol = $('#volume');
function setVolume(v) { setGain(Math.pow(v / 100, 2)); vol.value = v; vol.style.setProperty('--p', v + '%'); $('#btn-mute').innerHTML = icon(v == 0 ? 'mute' : 'volume'); }
vol.oninput = () => { setVolume(+vol.value); C('setPref', 'volume', +vol.value); };
let lastVol = CONFIG.playback.defaultVolume;
$('#btn-mute').onclick = () => { if (+vol.value) { lastVol = +vol.value; setVolume(0); } else setVolume(lastVol || CONFIG.playback.defaultVolume); C('setPref', 'volume', +vol.value); };

document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName);
  if (e.code === 'Space' && !typing) { e.preventDefault(); togglePlay(); }
  else if (e.ctrlKey && e.key === 'ArrowRight') next();
  else if (e.ctrlKey && e.key === 'ArrowLeft') prev();
  else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') toggleDiag();
  else if (e.ctrlKey && (e.key.toLowerCase() === 'l' || e.key.toLowerCase() === 'f')) { e.preventDefault(); go('search'); }
  else if (e.key === 'Escape') { $('#menu').hidden = true; }
});
