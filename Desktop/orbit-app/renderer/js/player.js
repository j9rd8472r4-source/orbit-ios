'use strict';
// Playback engine: load/play, queue navigation, shuffle/repeat, autoplay, now-playing, media keys.
// Audio output and fades are in decks.js; timings come from app.config.js `playback`.

function setStatus(msg, err) {
  if (S.play && S.play.ticker && msg !== null) { clearInterval(S.play.ticker); S.play.ticker = null; }
  const el = $('#status'); el.textContent = msg || ''; el.className = 'status' + (err ? ' err' : '');
}
// IPC errors arrive as "Error invoking remote method 'call': Error: <message>"; show only the message.
const errText = e => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');

async function loadAndPlay(track, { autoplay = true, at = 0, fadeMs = 0 } = {}) {
  if (!track) return;
  const clickAt = performance.now();
  if (S.play && S.play.ticker) clearInterval(S.play.ticker);
  if (S.play) { clearTimeout(S.play.preloadTimer); flushListened(S.play); }
  S.play = { track, clickAt, waits: 0, playingOnce: false, info: null, advanced: false, listened: 0, lastT: null, historyId: null };
  S.diag.lastResolve = null;
  renderNowPlaying();
  setStatus(`Starting “${track.title}”…`);
  // A song nobody has pre-loaded can take several seconds; show that it is working, not stuck.
  S.play.ticker = setInterval(() => {
    const s = Math.round((performance.now() - clickAt) / 1000);
    if (s >= 2) $('#status').textContent = `Starting “${track.title}”… ${s}s${s >= 5 ? ` (${CONFIG.text.slowStartHint})` : ''}`;
  }, 500);
  const url = await C('prepare', track);
  if (S.play.track !== track) return; // user moved on
  deckPlay(url, { at, fadeMs, autoplay });
  if (!autoplay) setStatus('');
  prefetchUpcoming();
  highlightPlaying();
}

onDeck('playing', async () => {
  const p = S.play; if (!p) return;
  if (!p.playingOnce) {
    p.playingOnce = true;
    p.startupMs = Math.round(performance.now() - p.clickAt);
    setStatus('');
    dlog('ok', `▶ ${p.track.title}: ${p.startupMs} ms from click to audio`);
    C('addHistory', p.track, p.startupMs).then(id => { p.historyId = id; flushListened(p); }).catch(() => {});
    const artist = (p.track.artists || []).find(a => a.id);
    if (artist && navigator.onLine && CONFIG.streaming.warmTracks) C('warmArtist', artist.id).catch(() => {});
    // Get the following songs ready while this one plays: autoplay songs, then the next song's audio.
    if (S.index === S.queue.length - 1 && S.repeat === 'off') extendWithRadio();
    p.preloadTimer = setTimeout(preloadNext, CONFIG.playback.preloadNextAfterSec * 1000);
    p.info = await C('streamInfo', p.track.id);
    renderNowPlaying();
  } else setStatus('');
  updatePlayButton();
});
onDeck('waiting', () => {
  const p = S.play; if (!p) return;
  if (!p.playingOnce) return; // still starting: keep the "Starting… Ns" counter
  if (!audio.seeking) { S.diag.interruptions++; dlog('warn', `buffering interruption at ${fmt(audio.currentTime)}`); }
  setStatus('Buffering…');
});
onDeck('pause', updatePlayButton);
onDeck('ended', () => { if (!S.play || !S.play.advanced) next(true, 0); });
// Crossfade: start the next song a few seconds before this one ends.
onDeck('timeupdate', () => {
  const p = S.play, cf = CONFIG.playback.crossfadeSec;
  if (!p || p.advanced || !cf || audio.paused || !isFinite(audio.duration) || !hasNext()) return;
  if (audio.duration - audio.currentTime <= cf) next(true, cf * 1000);
});
onDeck('error', async () => {
  const p = S.play; if (!p || !audio.src) return;
  const track = p.track;
  const offline = !navigator.onLine;
  let msg = 'Playback failed';
  if (offline) msg = "You're offline";
  else try { await C('resolve', track); msg = 'Stream interrupted'; } catch (e) { msg = 'Not available from any source'; }
  setStatus(`${msg}: ${track.title}`, true);
  dlog('bad', `${msg}: ${track.title} (${audio.error && audio.error.message || 'media error'})`);
  // keep music going: skip to the next track after a short pause, unless the user already moved on.
  // Offline, every next song would fail too: stay put and let the user press play when the connection is back.
  if (!offline) setTimeout(() => { if (S.play && S.play.track === track && S.index < S.queue.length - 1) next(); }, 1500);
});
onDeck('timeupdate', updateSeek);
onDeck('durationchange', updateSeek);

// Listening time for the stats page: only continuous playback counts (a seek or a pause is not "listening"), so the figure is
// real. It is saved against the play's history row when the song changes, every 20 s, and when the app closes.
onDeck('timeupdate', () => {
  const p = S.play; if (!p || !p.playingOnce) return;
  if (p.lastT != null && !audio.paused) { const d = audio.currentTime - p.lastT; if (d > 0 && d < 1.5) p.listened += d * 1000; }
  p.lastT = audio.currentTime;
});
function flushListened(p) { if (p && p.historyId != null && p.listened > 0) C('setListened', p.historyId, Math.round(p.listened)).catch(() => {}); }
setInterval(() => flushListened(S.play), 20000);
addEventListener('beforeunload', () => flushListened(S.play));

function updatePlayButton() {
  const playing = !audio.paused;
  $('#btn-play').innerHTML = icon(playing ? 'pause' : 'play');
  $('#btn-play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  document.documentElement.dataset.audio = playing ? 'playing' : 'paused';   // the now-playing equalizers animate only while playing
  highlightPlaying();
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}
let seeking = false;
function updateSeek() {
  const d = isFinite(audio.duration) ? audio.duration : (current() && current().duration) || 0;
  $('#t-dur').textContent = fmt(d);
  if (seeking) return;
  $('#t-pos').textContent = fmt(audio.currentTime);
  const v = d ? (audio.currentTime / d) * 1000 : 0;
  $('#seek').value = v; $('#seek').style.setProperty('--p', v / 10 + '%');
}

const SKIP_FADE = () => CONFIG.playback.skipFadeMs;
function playContext(tracks, i) {
  S.queue = tracks.slice(); S.index = i; S.manualEnd = i; S.original = null;
  if (S.shuffle) shuffleRest();
  loadAndPlay(current(), { fadeMs: SKIP_FADE() }); renderQueue();
}
function playIndex(i, fadeMs = SKIP_FADE()) { if (i < 0 || i >= S.queue.length) return; S.index = i; loadAndPlay(current(), { fadeMs }); renderQueue(); }
const nextIndex = () => (S.index < S.queue.length - 1 ? S.index + 1 : S.repeat === 'all' && S.queue.length ? 0 : -1);
const hasNext = () => S.repeat !== 'one' && nextIndex() >= 0;
// auto: the song ended (or is crossfading out); fadeMs defaults to the quick skip fade.
function next(auto = false, fadeMs = SKIP_FADE()) {
  if (S.play) S.play.advanced = true;
  if (auto && S.repeat === 'one') { audio.currentTime = 0; audio.play(); if (S.play) S.play.advanced = false; return; }
  const i = nextIndex();
  if (i >= 0) playIndex(i, fadeMs);
  else if (auto) autoplayRadio();
}
function prev() {
  if (audio.currentTime > CONFIG.playback.restartThresholdSec || S.index <= 0) { audio.currentTime = 0; return; }
  playIndex(S.index - 1);
}
function togglePlay() {
  if (!current()) return;
  if (!audio.src) return loadAndPlay(current(), { at: S.resumeAt || 0 });
  audio.paused ? audio.play() : audio.pause();
}
function addToQueue(t, playNext = false) {
  if (!S.queue.length) { playContext([t], 0); return; }
  const pos = playNext ? S.index + 1 : Math.max(S.index, S.manualEnd) + 1;
  S.queue.splice(pos, 0, t);
  if (!playNext || S.manualEnd >= S.index) S.manualEnd = Math.max(S.manualEnd, pos);
  toast(playNext ? 'Playing next' : 'Added to queue');
  renderQueue(); prefetchUpcoming(); preloadNext();
}
// Add a whole list (a mix, an album) to the end of the queue in one go.
function queueAll(tracks) {
  if (!tracks.length) return;
  if (!S.queue.length) return playContext(tracks, 0);
  const pos = Math.max(S.index, S.manualEnd) + 1;
  S.queue.splice(pos, 0, ...tracks);
  S.manualEnd = Math.max(S.manualEnd, pos + tracks.length - 1);
  toast(`Added ${tracks.length} songs to the queue`);
  renderQueue(); prefetchUpcoming(); preloadNext();
}
function shuffleRest() {
  S.original = S.queue.slice();
  const rest = S.queue.slice(S.index + 1);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  S.queue = [...S.queue.slice(0, S.index + 1), ...rest];
}
// Append similar songs to the end of the queue (without jumping to them). Returns how many were added.
async function extendWithRadio() {
  const t = current(); if (!t || t.source !== 'ytmusic' || !feature('autoplayRadio') || S.extending) return 0;
  S.extending = true;
  try {
    const radio = (await C('radio', t.id)).filter(r => !S.queue.some(q => q.id === r.id));
    S.queue.push(...radio); renderQueue();
    if (radio.length) { dlog('', `autoplay: queued ${radio.length} similar songs`); prefetchUpcoming(); preloadNext(); }
    return radio.length;
  } catch (e) { dlog('warn', 'autoplay radio failed: ' + e.message); return 0; } finally { S.extending = false; }
}
// Fallback if the queue ran out before similar songs were fetched.
async function autoplayRadio() {
  if (await extendWithRadio()) { playIndex(S.index + 1, 0); toast('Autoplay: similar songs'); }
}
// Pre-resolve the next songs and cache their first chunk (main process), so transitions start instantly.
function prefetchUpcoming() { const up = S.queue.slice(S.index + 1, S.index + 1 + CONFIG.playback.prefetchQueueAhead); if (up.length) C('prefetch', up); }
// Buffer the very next song on the idle deck, so it starts with no gap.
async function preloadNext() {
  const i = nextIndex();
  if (i < 0 || S.repeat === 'one' || !S.play || !S.play.playingOnce) return;
  const t = S.queue[i], url = await C('prepare', t);
  if (S.queue[nextIndex()] === t) deckPreload(url);
}

async function reportWrong() {
  const t = current(); if (!t) return;
  const at = audio.currentTime;
  setStatus('Looking for the original recording…');
  try {
    const info = await C('reportWrong', t);
    toast(`Switched to another recording (${Math.round((info.confidence || 0) * 100)}% match)`);
    loadAndPlay(t, { at: Math.max(0, at - 2) });
  } catch (e) { setStatus('No other verified recording found', true); }
}

function renderNowPlaying() {
  const t = S.play ? S.play.track : current();
  $('#np-title').textContent = t ? t.title : CONFIG.text.nothingPlaying;
  $('#np-artist').innerHTML = t ? (t.artists || []).map(a => a.id ? `<a data-artist="${esc(a.id)}">${esc(a.name)}</a>` : esc(a.name)).join(', ') : '';
  const art = t && safeImg(t.art);
  // Bottom-left: the song's cover (a background, so the Stage can lift it out; see flyPhoto in waves.js).
  const npArt = $('#np-art'); npArt.hidden = !art;
  if (art) npArt.style.backgroundImage = `url("${art}")`;
  $('#np-like').hidden = !t; $('#btn-wrong').hidden = !t || t.source !== 'ytmusic' || !CONFIG.features.wrongRecordingButton;
  $('#np-like').classList.toggle('on', !!t && S.liked.has(t.id));
  const info = S.play && S.play.info, badge = $('#np-badge');
  if (info && info.kind === 'uncertain') { badge.hidden = false; badge.textContent = `Unverified recording · ${Math.round(info.confidence * 100)}% match`; }
  else if (info && info.kind === 'substitute') { badge.hidden = false; badge.textContent = 'Alternate upload · verified length'; badge.style.color = 'var(--sub)'; }
  else { badge.hidden = true; badge.style.color = ''; }
  Waves.track(t);   // palette from the artwork, Stage text
  document.title = t ? `${t.title} · ${artistNames(t)} — ${CONFIG.brand.name}` : CONFIG.brand.name;
  if ('mediaSession' in navigator && t) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: artistNames(t), album: t.album || '', artwork: art ? [{ src: art, sizes: '544x544' }] : [] });
  }
  renderQueue();
}
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', togglePlay); ms.setActionHandler('pause', togglePlay);
  ms.setActionHandler('nexttrack', () => next()); ms.setActionHandler('previoustrack', prev);
  ms.setActionHandler('seekto', d => { audio.currentTime = d.seekTime; });
}
