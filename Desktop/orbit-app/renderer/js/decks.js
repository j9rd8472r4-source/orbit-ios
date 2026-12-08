'use strict';
// Two audio "decks". The active one plays; the idle one pre-loads the next song, or fades out the previous one.
// `audio` (util.js) always points at the ACTIVE deck. Listen with onDeck() so events from the idle deck are ignored.
// Fade lengths come from app.config.js `playback` (crossfadeSec, skipFadeMs).

const decks = [audio, new Audio()];
decks.forEach(d => { d.preload = 'auto'; d.crossOrigin = 'anonymous'; });   // anonymous CORS: the analyser (waves.js) may only read samples this way
let gain = 1;                 // the user's volume (0..1)
const ramps = new Map();      // deck -> interval id of a running fade

function onDeck(type, fn) {
  for (const d of decks) d.addEventListener(type, e => { if (e.target === audio) fn(e); });
}
const idleDeck = () => (decks[0] === audio ? decks[1] : decks[0]);

function setGain(g) { gain = g; if (!ramps.has(audio)) audio.volume = g; }

function cancelRamp(d) { clearInterval(ramps.get(d)); ramps.delete(d); }
// Equal-power curves so a crossfade doesn't dip in loudness halfway.
function ramp(d, dir, ms, done) {
  cancelRamp(d);
  const from = d.volume, t0 = performance.now();
  ramps.set(d, setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    d.volume = Math.max(0, Math.min(1, dir === 'in' ? gain * Math.sin(k * Math.PI / 2) : from * Math.cos(k * Math.PI / 2)));
    if (k >= 1) { cancelRamp(d); if (done) done(); }
  }, 25));
}

function stopDeck(d) {
  cancelRamp(d);
  d.pause();
  d.removeAttribute('src'); delete d.dataset.src; d.load();
}

// Buffer `url` on the idle deck so switching to it later is instant (gapless).
function deckPreload(url) {
  const d = idleDeck();
  if (ramps.has(d) || d.dataset.src === url) return; // busy fading out, or already loaded
  d.dataset.src = url; d.src = url; d.volume = 0;
}

// Make `url` the playing song. With fadeMs, the previous song fades out while the new one fades in once it starts.
function deckPlay(url, { at = 0, fadeMs = 0, autoplay = true } = {}) {
  const old = audio, nxt = idleDeck();
  if (ramps.has(nxt)) stopDeck(nxt);                 // rapid skips: drop the deck that was still fading out
  if (nxt.dataset.src !== url) { nxt.dataset.src = url; nxt.src = url; }
  nxt.currentTime = at || 0;
  const blend = fadeMs > 0 && autoplay && old.src && !old.paused;
  audio = nxt;
  if (blend) {
    nxt.volume = 0;
    ramp(old, 'out', fadeMs, () => stopDeck(old));
    nxt.addEventListener('playing', () => { if (audio === nxt) ramp(nxt, 'in', fadeMs); }, { once: true });
  } else {
    stopDeck(old);
    nxt.volume = gain;
  }
  if (autoplay) nxt.play().catch(() => {});
}
