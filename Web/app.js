'use strict';
// Orbit for iPhone: every screen of the phone app. The same file runs in two places:
//  - the iPhone app (../ios), bundled inside it and shown in a web view. Songs play natively there (AVPlayer: background
//    audio, lock screen); this page sends commands to window.webkit.messageHandlers.orbit and the app pushes its player
//    state to window.orbitState().
//  - the laptop preview (desktop Settings › iPhone › Open iPhone preview), served by the PC at the phone's exact screen size; songs play here.
// Everything it shows comes from the phone's own backend (local.js: YouTube Music, library, history, stats), so the app
// works anywhere. A PC is optional: linked in Library, it syncs likes, playlists and plays.
// After changing these files, run `node ios/sync-web.js` and rebuild the app (the iPhone app carries its own copy).

// Hard block on zoom: pinches never scale the page (belt and braces with the native pinch being off).
document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
document.addEventListener('gesturechange', e => e.preventDefault(), { passive: false });
// Not in the player: cancelling a two-finger touch there makes WebKit fail the app's native slab pinch (WebShell.swift).
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && !(e.target.closest && e.target.closest('#player'))) e.preventDefault(); }, { passive: false });

const params = new URLSearchParams(location.search);
const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit);
const PREVIEW = params.has('preview');

// ---------------------------------------------------------------- helpers
const $ = (s, root = document) => root.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
const artistLine = t => (t.artists || []).map(a => a && a.name).filter(Boolean).join(', ');
const clock = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const img = (url, cls = '', eager = false) => (safeImg(url) ? `<img src="${esc(safeImg(url))}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" class="${cls}">` : `<div class="noimg ${cls}"></div>`);
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString()} ${n === 1 ? one : many}`;
const duration = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };

const I = {
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  library: '<path d="M5 4v16M10 4v16M15 4.5l4.5 15"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" fill="currentColor" stroke="none"/>',
  next: '<path d="M5 5v14l10-7zM18 5v14" fill="currentColor"/>',
  prev: '<path d="M19 5v14L9 12zM6 5v14" fill="currentColor"/>',
  shuffle: '<path d="M3 7h3.5c4.5 0 6.5 10 11 10H21M3 17h3.5c1.7 0 3-1.4 4-3.2M13.5 10.2c1-1.8 2.3-3.2 4-3.2H21M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  repeat: '<path d="M4 11V9a2 2 0 0 1 2-2h13l-3-3M20 13v2a2 2 0 0 1-2 2H5l3 3"/>',
  repeat1: '<path d="M4 11V9a2 2 0 0 1 2-2h13l-3-3M20 13v2a2 2 0 0 1-2 2H5l3 3"/><path d="M11.3 10.4 12.6 9.8v4.6"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  heartOn: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M19 12a7 7 0 1 1-2.1-5M19 4v4h-4"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  queue: '<path d="M4 6h12M4 11h12M4 16h7M15 15.5v4.5l4-2.25z"/>',
  muted: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  live: '<circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  gamepad: '<path d="M7 7h10a5 5 0 0 1 0 10l-2-2H9l-2 2A5 5 0 0 1 7 7z"/><path d="M8 10.5v3M6.5 12h3"/><circle cx="16" cy="11" r=".8" fill="currentColor"/><circle cx="17.5" cy="13" r=".8" fill="currentColor"/>',
  podcast: '<circle cx="12" cy="10" r="2.5"/><path d="M8 15a6 6 0 1 1 8 0M12 13v8"/>',
  news: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 9h6M7 13h10M7 16h10"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
  bulb: '<path d="M9 17h6M10 20h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>',
  hanger: '<path d="M12 8a2 2 0 1 1 2-2M12 8v1L3 16h18l-9-7"/>',
  check: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="m8 12.2 2.7 2.7L16.2 9.4" stroke="var(--bg)" stroke-width="2.2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  stats: '<path d="M5 20V11M11 20V5M17 20v-7"/>',
  gear: '<path stroke-linejoin="round" d="M19.15 9.43 L21.75 9.77 L21.75 14.23 L19.15 14.57 L18.88 15.24 L20.47 17.32 L17.32 20.47 L15.24 18.88 L14.57 19.15 L14.23 21.75 L9.77 21.75 L9.43 19.15 L8.76 18.88 L6.68 20.47 L3.53 17.32 L5.12 15.24 L4.85 14.57 L2.25 14.23 L2.25 9.77 L4.85 9.43 L5.12 8.76 L3.53 6.68 L6.68 3.53 L8.76 5.12 L9.43 4.85 L9.77 2.25 L14.23 2.25 L14.57 4.85 L15.24 5.12 L17.32 3.53 L20.47 6.68 L18.88 8.76Z"/><circle cx="12" cy="12" r="3.3"/>',
  sort: '<path d="M8 5v14M8 19l-3-3M8 19l3-3M16 19V5M16 5l-3 3M16 5l3 3"/>',
  list: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  wave: '<path d="M2 12h3l2-7 3 14 3-11 2 8 2-4h5"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  downloaded: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M12 7.5v8M8.5 12.5l3.5 3.5 3.5-3.5" stroke="var(--bg)" stroke-width="2.2"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  fill: '<path d="M7 17 17 7M8 7h9v9"/>',
  fillUp: '<path d="M17 17 7 7M7 16V7h9"/>',
  clear: '<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="m9 9 6 6M15 9l-6 6" stroke="var(--bg)" stroke-width="2"/>',
  tick: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  wifi: '<path d="M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

async function call(name, ...args) {
  let data;
  try { data = await window.orbitLocal.call(name, args); } catch (e) {
    throw new Error(/no connection|timed out|failed to fetch|load failed/i.test(e.message) ? "No connection. Your library still works; new music needs the internet." : e.message);
  }
  if (!NO_PRELOAD.has(name)) preloadAll(data);
  return data;
}
// Search answers can be stale by the time they arrive (you kept typing): their pictures are fetched only once shown.
const NO_PRELOAD = new Set(['searchSmart', 'searchLocal', 'prefetch', 'prepare', 'matchTrack', 'spotifyTracks', 'spotifyPlaylists']);

// No blank covers: every picture in an answer is fetched into the cache at once (6 at a time), and lazy images start immediately.
const artSeen = new Set(), artQ = []; let artBusy = 0;
function preloadArt(list) {
  for (const u of list) { const s = safeImg(u); if (s && !artSeen.has(s) && artQ.length < 60) { artSeen.add(s); artQ.push(s); } }
  while (artBusy < 6 && artQ.length) { artBusy++; const im = new Image(); im.onload = im.onerror = () => { artBusy--; preloadArt([]); }; im.src = artQ.shift(); }
}
function preloadAll(data, d = 0) {
  const out = [], walk = (v, n) => { if (!v || n > 6) return; if (Array.isArray(v)) v.forEach(x => walk(x, n + 1)); else if (typeof v === 'object') for (const k in v) typeof v[k] === 'string' ? /^(art|image|thumb|cover|photo|picture)/i.test(k) && out.push(v[k]) : walk(v[k], n + 1); };
  walk(data, d); preloadArt(out);
}
// At launch, ask for the lists every tab shows before any tab is opened.
setTimeout(() => { ['homeFeedCached', 'likes', 'libraryArtists', 'libraryAlbums'].forEach(n => call(n).catch(() => {})); call('recent', 60).catch(() => {}); }, 0);

let toastTimer;
// action (optional): a button in the toast, e.g. Undo
function toast(msg, action, onAction) {
  const el = $('#toast');
  el.textContent = msg;
  if (action && onAction) {
    const b = document.createElement('button');
    b.className = 'toast-act'; b.textContent = action;
    b.onclick = e => { e.stopPropagation(); el.hidden = true; onAction(); };
    el.append(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, action ? 4500 : 2600);
}

// ---------------------------------------------------------------- player
// State (the same shape the iPhone app pushes): queue, index, playing, loading, position, duration, shuffle, repeat, error.
let P = { queue: [], index: -1, playing: false, loading: false, position: 0, duration: 0, shuffle: false, repeat: 'off', error: null };
function setPlayer(patch) { P = { ...P, ...patch }; drawMini(); drawPlayer(); markPlaying(); if (window.stageSync) window.stageSync(); }
window.orbitState = s => setPlayer(s);
/* Validated native PCM records arrive independently of playback and never
   restart the song or mutate its already visible slab. On a later visit,
   confidence-gated selection can use the saved reading. */
window.orbitVibe = reading => {
  if(!window.OrbitSlabs || !window.OrbitSlabs.takeReading(reading)) return;
  const t = current(), card = document.querySelector('#player .np-art > .np-card');
  if (t && card && card._slabData && window.OrbitSlabs.key(t) === reading.trackId) {
    card._slabData = { ...card._slabData, bpm: window.OrbitSlabs.tempoText(t) };
    let style = window.OrbitSlabs.byId.get(card.dataset.slab);
    // research pack: an automatic default may give way to the analysed design once, never back and forth
    const picked = window.OrbitSlabs.selection(t);
    if (card.dataset.auto === '1' && picked.selectionSource !== 'fallback' && picked.slabId !== card.dataset.slab) {
      card.dataset.auto = '0';
      if (window.OrbitSlabRip && window.OrbitSlabRip.spinTo(window.OrbitSlabs.byId.get(picked.slabId))) return window.stageSync && window.stageSync();
      style = window.OrbitSlabs.byId.get(picked.slabId);
    }
    window.OrbitSlabs.paint(card, style);
  }
  if(window.stageSync) window.stageSync();
};

const current = () => P.queue[P.index] || null;
// What the slab's faces show: the real song (escaped here), the measured tempo if any, a decorative trace.
function slabData(t, bars) {
  const S = window.OrbitSlabs;
  return { art: img(t.art, '', true), bars, title: esc(t.title), artist: esc(artistLine(t)), album: esc(t.album || 'Single'),
    dur: t.duration ? clock(t.duration) : '', bpm: S.tempoText(t), serial: S.serial(t), trace: S.trace(t) };
}
const send = NATIVE ? (cmd, data = {}) => window.webkit.messageHandlers.orbit.postMessage({ cmd, ...data }) : (cmd, data = {}) => webPlayer(cmd, data);
const play = (tracks, index = 0) => { if (tracks && tracks.length) { buzz('light'); send('play', { tracks, index }); } };
// Orbit 2.1 haptics: one short, quiet tap per deliberate action (WebShell.swift: light, medium, soft, rigid, selection,
// success, warning). Never two within 45 ms, so a burst of events feels like one.
let buzzAt = 0;
function buzz(style = 'light') {
  if (!NATIVE) return;
  const now = performance.now(); if (now - buzzAt < 45) return; buzzAt = now;
  send('haptic', { style });
}

// Preview only: the same commands, played in this page. Preview plays aren't logged to your history.
const audio = NATIVE ? null : new Audio();
const radioSeeds = new Set();
const shuffled = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
async function loadCurrent() {
  const t = current(), want = P.index;
  if (!t) return;
  audio.pause();
  setPlayer({ loading: true, error: null, position: 0, duration: t.duration || 0 });
  try {
    const url = await call('prepare', t);
    if (P.index !== want) return;
    audio.src = url;
    await audio.play();
  } catch (e) { if (P.index === want) setPlayer({ loading: false, error: e.message || "This song couldn't play." }); }
  warm(P.queue.slice(P.index + 1, P.index + 4));
}
function advance(auto) {
  if (P.index + 1 < P.queue.length) { setPlayer({ index: P.index + 1 }); loadCurrent(); }
  else if (P.repeat === 'all' && P.queue.length) { setPlayer({ index: 0 }); loadCurrent(); }
  else if (auto) autoplay();
}
async function autoplay() {
  const seed = current();
  if (!seed || radioSeeds.has(seed.id)) return;
  radioSeeds.add(seed.id);
  const more = await call('radio', seed.id).catch(() => []);
  const known = new Set(P.queue.map(t => t.id)), fresh = more.filter(t => !known.has(t.id));
  if (fresh.length) { setPlayer({ queue: [...P.queue, ...fresh], index: P.index + 1 }); loadCurrent(); }
}
if (audio) {
  audio.onplaying = () => setPlayer({ playing: true, loading: false });
  audio.onpause = () => setPlayer({ playing: false });
  audio.ontimeupdate = () => setPlayer({ position: audio.currentTime, duration: isFinite(audio.duration) ? audio.duration : P.duration });
  audio.onended = () => { if (P.repeat === 'one') { audio.currentTime = 0; audio.play(); } else advance(true); };
  audio.onerror = () => { if (audio.src) setPlayer({ loading: false, error: "This song couldn't play." }); };
}
function webPlayer(cmd, d) {
  switch (cmd) {
    case 'play': {
      const i = d.index || 0;
      const q = P.shuffle ? [...d.tracks.slice(0, i + 1), ...shuffled(d.tracks.slice(i + 1))] : d.tracks.slice();
      setPlayer({ queue: q, index: i }); return loadCurrent();
    }
    case 'toggle': if (!current()) return null; if (!audio.src) return loadCurrent(); return audio.paused ? audio.play() : audio.pause();
    case 'next': return advance(false);
    case 'previous':
      if (P.position > 3 || P.index <= 0) { audio.currentTime = 0; return null; }
      setPlayer({ index: P.index - 1 }); return loadCurrent();
    case 'seek': audio.currentTime = d.seconds; return null;
    case 'jump': setPlayer({ index: d.index }); return loadCurrent();
    case 'playNext': { if (!current()) return webPlayer('play', { tracks: [d.track], index: 0 }); const q = P.queue.slice(); q.splice(P.index + 1, 0, d.track); return setPlayer({ queue: q }); }
    case 'addToQueue': if (!current()) return webPlayer('play', { tracks: [d.track], index: 0 }); return setPlayer({ queue: [...P.queue, d.track] });
    case 'move': { const n = P.queue.length; if (d.from <= P.index || d.to <= P.index || d.from >= n || d.to >= n) return null; const q = P.queue.slice(); q.splice(d.to, 0, q.splice(d.from, 1)[0]); return setPlayer({ queue: q }); }
    case 'remove': { if (d.index <= P.index) return null; const q = P.queue.slice(); q.splice(d.index, 1); return setPlayer({ queue: q }); }
    case 'radio': return call('radio', d.track.id).then(more => webPlayer('play', { tracks: [d.track, ...more.filter(t => t.id !== d.track.id)], index: 0 })).catch(e => toast(e.message));
    case 'shuffle': { const on = !P.shuffle; return setPlayer({ shuffle: on, queue: on ? [...P.queue.slice(0, P.index + 1), ...shuffled(P.queue.slice(P.index + 1))] : P.queue }); }
    case 'repeat': return setPlayer({ repeat: { off: 'all', all: 'one', one: 'off' }[P.repeat] });
    case 'open': return window.open(d.url, '_blank');
    default: return null;
  }
}

// ---------------------------------------------------------------- library (likes and playlists live on the PC)
let liked = new Set(), playlists = [], hiddenHome = new Set();
// Songs kept on the phone (local.js offline, the app's Downloads.swift): rows show a mark; a new list redraws with it.
let offlineIds = new Set(), offlinePl = [];
const refreshOffline = () => call('offlineState').then(st => { offlineIds = new Set(st.ids); offlinePl = st.playlists; }).catch(() => {});
window.addEventListener('orbit-offline', () => {
  refreshOffline().then(() => document.querySelectorAll('.trow[data-id]').forEach(r => {
    const s = r.querySelector('.meta .s'), on = offlineIds.has(r.dataset.id), mark = s && s.querySelector('.dl-mark');
    if (s && on && !mark) s.insertAdjacentHTML('afterbegin', `<i class="dl-mark" aria-label="Downloaded">${icon('downloaded')}</i>`);
    if (mark && !on) mark.remove();
  }));
});
async function refreshLibrary() {
  try { const [ids, lists, hidden] = await Promise.all([call('likedIds'), call('playlists'), call('hiddenHome')]); liked = new Set(ids); playlists = lists; hiddenHome = new Set(hidden); } catch { /* shown where it matters */ }
  await refreshOffline();
}
async function toggleLike(t) {
  const was = liked.has(t.id);
  buzz(was ? 'light' : 'success');
  was ? liked.delete(t.id) : liked.add(t.id); drawPlayer();
  try { (await call('toggleLike', t)) ? liked.add(t.id) : liked.delete(t.id); toast(liked.has(t.id) ? 'Added to Liked songs' : 'Removed from Liked songs'); }
  catch (e) { was ? liked.add(t.id) : liked.delete(t.id); toast(e.message); }
  drawPlayer();
}

// Lists of songs on screen, so a tap can play the whole list from that song.
const lists = new Map();
let listSeq = 0;
const reg = (tracks, ctx = {}) => { const k = `l${++listSeq}`; lists.set(k, { tracks, ctx }); return k; };
const fromRef = ref => { const [k, i] = String(ref).split(':'); const l = lists.get(k); return l ? { ...l, i: +i, track: l.tracks[+i] } : null; };

// ---------------------------------------------------------------- building blocks
// opts: number (a track number instead of the cover), grip (a drag handle: editable playlists), qi (a queue row: its queue
// index, a remove button and a drag handle; gestures.js reorders by the handle)
const trow = (t, list, i, opts = {}) => `<div class="trow${opts.grip || opts.qi != null ? ' has-grip' : ''}" data-id="${esc(t.id)}"${opts.qi != null ? ` data-qi="${opts.qi}"` : ''}>
  <button class="trow-main" data-play="${list}:${i}">${opts.number ? `<span class="num">${i + 1}</span>` : img(t.art, 'art')}
    <span class="meta"><span class="t">${esc(t.title)}${t.explicit ? ' <b class="e">E</b>' : ''}</span><span class="s">${offlineIds.has(t.id) ? `<i class="dl-mark" aria-label="Downloaded">${icon('downloaded')}</i>` : ''}${esc(artistLine(t))}</span></span>
    <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span></button>
  ${opts.qi != null ? `<button class="more" data-remove="${opts.qi}" aria-label="Remove from queue">×</button>` : `<button class="more" data-menu="${list}:${i}" aria-label="More">${icon('more')}</button>`}
  ${opts.grip || opts.qi != null ? `<span class="grip" data-grip="${opts.qi != null ? opts.qi : i}" aria-hidden="true">${icon('list')}</span>` : ''}</div>`;
// Ask the PC to get the likeliest taps ready in the background (resolve + first chunk), once an hour per song.
const warmed = new Map();
function warm(tracks) {
  const now = Date.now(), fresh = (tracks || []).filter(t => t && t.id && !((warmed.get(t.id) || 0) > now - 3600e3));
  if (!fresh.length) return;
  fresh.forEach(t => warmed.set(t.id, now));
  call('prefetch', fresh.slice(0, 12)).catch(() => {});
}
const tlist = (tracks, ctx, opts) => { warm(tracks.slice(0, 8)); const k = reg(tracks, ctx); return tracks.map((t, i) => trow(t, k, i, opts)).join(''); };
const card = (title, sub, art, attrs, round = false) => `<button class="card ${round ? 'round' : ''}" ${attrs}>${img(art)}<span class="ct">${esc(title)}</span>${sub ? `<span class="cs">${esc(sub)}</span>` : ''}</button>`;
const shelf = (title, inner, kind = '') => (inner ? `<div class="shelf" data-kind="${esc(kind)}"><h2 class="sh">${esc(title)}</h2><div class="row-scroll">${inner}</div></div>` : '');
const trackCards = (tracks, ctx = {}) => { warm(tracks.slice(0, 6)); const k = reg(tracks, ctx); return tracks.map((t, i) => card(t.title, artistLine(t), t.art, `data-play="${k}:${i}"`)).join(''); };
// A playlist's picture: your own (a photo, or a song's cover you picked), else like Spotify a 2x2 of the first four
// different album covers (local.js artsOf, cached there), or the first cover when there are fewer than four.
const coverOk = c => typeof c === 'string' && (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c) || !!safeImg(c));
function plArt(p) {
  if (coverOk(p.cover)) return `<img src="${esc(p.cover)}" alt="" class="pl-art" decoding="async">`;
  const a = (p.arts || []).filter(safeImg);
  if (a.length >= 4) return `<span class="pl-art pl-mosaic" aria-hidden="true">${a.slice(0, 4).map(u => img(u, '', true)).join('')}</span>`;
  return a.length ? img(a[0], 'pl-art', true) : '';
}
const playButtons = tracks => { const k = reg(tracks); return `<div class="actions"><button class="btn primary" data-play="${k}:0">${icon('play')} Play</button><button class="btn" data-shuffle="${k}">${icon('shuffle')} Shuffle</button></div>`; };
// A picture that won't load is taken out, so its row shows just the text instead of an empty box.
// A sharp picture that doesn't exist falls back to the one YouTube listed (yt.js thumb(): "#orig="); YouTube answers a
// missing video frame with a tiny grey placeholder instead of an error, so that counts as missing too.
const fallback = im => { const m = /#orig=(.+)$/.exec(im.src); if (!m) return false; im.src = decodeURIComponent(m[1]); return true; };
document.addEventListener('load', e => {
  const im = e.target;
  if (im.tagName === 'IMG' && im.naturalWidth && im.naturalWidth <= 120) fallback(im);
}, true);
document.addEventListener('error', e => {
  if (e.target && e.target.tagName === 'IMG') {
    if (fallback(e.target)) return;
    const row = e.target.closest('.news');
    e.target.remove();
    if (row) row.classList.add('text');
  }
}, true);
const errBox = msg => `<div class="err">${icon('wifi')}<p>${esc(msg)}</p><button class="btn" data-retry>Try again</button></div>`;
// Loading placeholders: shimmering shapes in the layout's own proportions (instead of a spinner).
const skeleton = (kind = 'rows') => kind === 'hero'
  ? '<div class="sk-hero"><i class="sk"></i><b class="sk"></b><b class="sk short"></b></div>' + '<div class="sk-row"><i class="sk"></i><b class="sk"></b></div>'.repeat(5)
  : '<div class="sk-shelf">' + '<i class="sk"></i>'.repeat(3) + '</div>' + '<div class="sk-row"><i class="sk"></i><b class="sk"></b></div>'.repeat(6);
const spinner = skeleton();

// Artwork colour: the picture's most vivid tone, read from a tiny copy of it. Used to tint headers and the player.
// Works when the picture's host allows it (CORS); otherwise the Orbit red stays. Cached per picture.
const tints = new Map();
function tintOf(url) {
  url = safeImg(url);
  if (!url) return Promise.resolve(null);
  if (!tints.has(url)) tints.set(url, new Promise(resolve => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data; let best = null, bestS = -1;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 510, s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)) / 255;
          const score = s * (1 - Math.abs(l - 0.5) * 1.4);   // vivid and not near black or white
          if (score > bestS) { bestS = score; best = [r, gg, b]; }
        }
        resolve(best && bestS > 0.12 ? `rgb(${best[0]},${best[1]},${best[2]})` : null);
      } catch { resolve(null); }
    };
    im.onerror = () => resolve(null);
    im.src = url;
  }));
  return tints.get(url);
}
// A header with the picture blurred behind it, tinted by the artwork's colour once that's known.
const ambient = url => (safeImg(url) ? `style="--art:url('${esc(safeImg(url))}')"` : '');
function tintEl(el, url) { tintOf(url).then(c => { if (c && el.isConnected) el.style.setProperty('--tint', c); }); }

// Runs a screen's loader with a skeleton, and an error box with "Try again" if it fails.
async function load(body, fn, kind) {
  body.innerHTML = skeleton(kind);
  try { await fn(); markPlaying(); }
  catch (e) { body.innerHTML = errBox(e.message); $('[data-retry]', body).onclick = () => load(body, fn); }
}

function markPlaying() {
  const id = current() && current().id;
  document.querySelectorAll('.trow').forEach(r => r.classList.toggle('now', !!id && r.dataset.id === id));
  document.documentElement.dataset.audio = P.playing ? 'playing' : 'paused';   // the equalizers move only while playing
}

// ---------------------------------------------------------------- navigation: a stack of screens per tab
const stacks = { home: [], search: [], library: [] };
let tab = 'home';
function show() {
  for (const [k, stack] of Object.entries(stacks)) stack.forEach((s, i) => {
    const on = k === tab && i === stack.length - 1;
    if (!on && !s.el.hidden) s.y = s.el.scrollTop;   // remembered as it hides, put back as it shows
    s.el.hidden = !on;
    if (on && s.y != null) { s.el.scrollTop = s.y; s.y = null; }
  });
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
}
// Orbit 2.1: the header follows the scroll 1:1 (no transition fighting each scroll event, which looked choppy): it slides
// away as you scroll down and back in as soon as you scroll up, drawn once per frame. When the scroll stops halfway, it
// settles to fully shown or fully hidden with a short ease.
function hideHeaderOnScroll(screen, header) {
  let lastY = 0, shift = 0, raf = 0, settle = 0;
  const el = () => (typeof header === 'string' ? $(header, screen) : header);
  const paint = (h, anim) => {
    h.classList.toggle('hdr-anim', !!anim);
    if (shift) h.style.setProperty('--header-shift', `${shift}px`); else h.style.removeProperty('--header-shift');
    screen.classList.toggle('hdr-away', shift < -1);
  };
  screen.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const h = el(); if (!h) return;
      const H = h.offsetHeight || 1;
      const bottom = Math.max(0, screen.scrollHeight - screen.clientHeight);
      const y = Math.max(0, Math.min(screen.scrollTop, bottom));
      const dy = y - lastY; lastY = y;
      shift = y <= 0 ? 0 : Math.max(-H, Math.min(0, shift - dy));
      if (y < H && dy > 0) shift = Math.max(shift, -y);   // near the top it can't leave faster than the page moves
      paint(h, false);
      clearTimeout(settle);
      settle = setTimeout(() => {
        const h2 = el(); if (!h2 || !shift || shift <= -H) return;
        shift = shift < -H / 2 && screen.scrollTop > H ? -H : 0;
        paint(h2, true);
      }, 140);
    });
  }, { passive: true });
}
// Pull down at the top of a screen: only its content moves (the title and buttons stay put), by at most MAX px,
// with the refresh mark in the gap. Let go past AT to refresh; a half pull eased back off does nothing.
function pullToRefresh(screen, area, onRefresh) {
  const MAX = 74, AT = 58;
  const mark = document.createElement('div');
  mark.className = 'pull'; mark.innerHTML = `<i>${icon('refresh')}</i>`;
  area.before(mark);
  let y0 = null, d = 0, busy = false;
  const set = (px, anim) => {
    area.style.transition = mark.style.transition = anim ? '' : 'none';
    area.style.transform = px ? `translateY(${px}px)` : '';
    mark.style.setProperty('--p', Math.min(1, px / AT).toFixed(3));
    mark.classList.toggle('ready', px >= AT);
  };
  screen.addEventListener('touchstart', e => {
    y0 = !busy && screen.scrollTop <= 0 ? e.touches[0].clientY : null; d = 0;
  }, { passive: true });
  screen.addEventListener('touchmove', e => {
    if (y0 == null) return;
    const dy = e.touches[0].clientY - y0;
    if (!d && dy < -4) { y0 = null; return; }   // scrolling the feed, not pulling
    if (!d && dy <= 0) return;                    // finger jitter before it goes anywhere
    if (e.cancelable) e.preventDefault();         // no rubber band: the header stays where it is
    const was = d;
    d = Math.min(MAX, Math.max(0, dy) * 0.42);
    if (was < AT && d >= AT && NATIVE) send('haptic', { style: 'light' });
    set(d, false);
  }, { passive: false });
  const end = async () => {
    if (y0 == null) return;
    y0 = null;
    if (d < AT) { set(0, true); return; }
    busy = true; mark.classList.add('busy'); set(AT, true);
    try { await onRefresh(); } finally { busy = false; mark.classList.remove('busy'); set(0, true); }
  };
  screen.addEventListener('touchend', end, { passive: true });
  screen.addEventListener('touchcancel', end, { passive: true });
}
function push(screen, destination = tab) {
  const el = document.createElement('section');
  el.className = 'screen';
  const root = stacks[destination].length === 0;
  el.hidden = destination !== tab;
  el.innerHTML = `${root ? '' : `<div class="topbar"><button class="back" data-back aria-label="Back">${icon('back')}</button><span class="topbar-title"></span></div>`}<div class="body"></div>`;
  if (!root) el.classList.add('enter');   // slides in from the right
  if (!root) hideHeaderOnScroll(el, $('.topbar', el));
  // the slide-in plays once: not again when the screen is shown after going back (or peeks during a back swipe)
  if (!root) el.addEventListener('animationend', e => { if (e.target === el) el.classList.add('entered'); });
  // The bar's title fades in as the big title scrolls away.
  el.addEventListener('scroll', () => el.classList.toggle('scrolled', el.scrollTop > 150), { passive: true });
  $('#screens').append(el);
  stacks[destination].push({ el, screen });
  screen(el.querySelector('.body'), title => { const t = $('.topbar-title', el); if (t) t.textContent = title; });
  if (destination === tab) show();
}
function back() { const s = stacks[tab]; if (s.length > 1) { s.pop().el.remove(); show(); } }
function switchTab(t) {
  if (t !== 'library' && libPicked) { libPicked = null; pickBar(null); if (libraryRedraw) libraryRedraw(); }   // leaving the Library ends Edit
  buzz('selection');
  // Search tapped again while its page is showing: the same as tapping the search box (keyboard up, ready to type).
  if (t === 'search' && tab === 'search' && stacks.search.length === 1) {
    const box = $('.searchbox input', stacks.search[0].el);
    if (box) { stacks.search[0].el.scrollTo({ top: 0, behavior: 'smooth' }); box.focus(); }
    return;
  }
  if (t === tab) { while (stacks[t].length > 1) stacks[t].pop().el.remove(); const top = stacks[t][0]; if (top) top.el.scrollTo({ top: 0, behavior: 'smooth' }); }
  tab = t;
  if (!stacks[t].length) push(ROOTS[t]);
  show();
}
function go(kind, arg, title) {
  closePlayer();
  const screen = { artist: ArtistScreen, album: AlbumScreen, chart: id => ListScreen(title || 'Chart', () => call('playlistTracks', id)), playlist: PlaylistScreen,
    liked: () => ListScreen('Liked songs', () => call('likes')), recent: () => ListScreen('Recently played', () => call('recent', 60)), stats: () => StatsScreen, settings: () => SettingsScreen }[kind];
  if (screen) push(screen(arg));
}

// ---------------------------------------------------------------- screens
// The iPhone app's launch screen (LaunchSplash.swift) stays until Home has been drawn and painted once.
let shownSent = false;
function markShown() { if (shownSent || !NATIVE) return; shownSent = true; requestAnimationFrame(() => requestAnimationFrame(() => send('shown'))); }
let homeFilter = 'all';   // all | music | mixes | news
function HomeScreen(body) {
  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  // Orbit 2.1: no refresh button (pull down instead). The title and the All/Music/Mixes/News chips stay put; only the
  // feed under them moves with the pull. The header carries a colour wash for the time of day.
  const daypart = hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : hour < 22 ? 'evening' : 'night';
  body.innerHTML = `<div class="mhead home-mhead" data-daypart="${daypart}"><div class="head home-head"><div><small class="kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</small><h1 class="big">${greeting}</h1></div></div>
      <div class="chips" id="home-chips">${[['all', 'All'], ['music', 'Music'], ['mixes', 'Mixes'], ['news', 'News']].map(([k, l]) => `<button class="chip ${homeFilter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div></div>
    <div class="home-feed"></div>`;
  const feedEl = $('.home-feed', body);
  $('#home-chips', body).onclick = e => {
    const c = e.target.closest('[data-filter]'); if (!c) return;
    homeFilter = c.dataset.filter; buzz('selection');
    body.querySelectorAll('#home-chips .chip').forEach(x => x.classList.toggle('on', x === c));
    applyHomeFilter();
  };
  const draw = (feed, recentAll) => {
    // songs you hid from Home (⋯ › Hide) stay off it: the quick grid, the shelves, everywhere on this screen
    const recent = recentAll.filter(t => !hiddenHome.has(t.id));
    if (feed) feed = { ...feed, shelves: feed.shelves.map(x => (x.kind === 'tracks' ? { ...x, items: (x.items || []).filter(t => !hiddenHome.has(t.id)) } : x)) };
    const quick = recent.slice(0, 6), quickKey = reg(recent, { home: true });
    const spin = recent[0];
    lastRecent = recentAll;
    feedEl.innerHTML = `${quick.length ? `<div class="quick">${quick.map((t, i) => `<button class="q" data-play="${quickKey}:${i}" data-tint-art="${esc(safeImg(t.art))}"><span class="q-art">${img(t.art)}<i class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></i></span><span class="q-t">${esc(t.title)}</span></button>`).join('')}</div>` : ''}
      ${spin ? `<button class="spin-card ambient" ${ambient(spin.art)} data-play="${quickKey}:0"><span class="kicker">Pick up where you left off</span>
        <span class="sc-row">${img(spin.art, 'sc-art')}<span class="sc-meta"><b>${esc(spin.title)}</b><small>${esc(artistLine(spin))}</small></span><span class="sc-play">${icon('play')}</span></span></button>` : ''}
      ${recent.length > 6 ? shelf('Jump back in', trackCards(recent.slice(6), { home: true }), 'music') : ''}
      ${feed ? feed.shelves.map(homeShelf).join('') : skeleton()}`;
    if (spin) tintEl($('.spin-card', feedEl), spin.art);
    // a touch of each song's own colour on its quick tile
    feedEl.querySelectorAll('.q[data-tint-art]').forEach(q => tintEl(q, q.dataset.tintArt));
    applyHomeFilter();
    if (feed) markShown(); else setTimeout(markShown, 700);   // the launch screen waits briefly for the shelves
  };
  // Music = songs, albums, charts; Mixes = made-for-you; News = headlines. The quick grid and hero show on All.
  const applyHomeFilter = () => {
    feedEl.querySelectorAll('.shelf, .news-block').forEach(s => { const k = s.dataset.kind; s.hidden = !(homeFilter === 'all' || (homeFilter === 'music' && (k === 'music')) || (homeFilter === 'mixes' && k === 'mixes') || (homeFilter === 'news' && k === 'news')); });
    feedEl.querySelectorAll('.quick, .spin-card').forEach(s => { s.hidden = homeFilter !== 'all'; });
  };
  let lastRecent = [];
  const screen = body.closest('.screen');
  hideHeaderOnScroll(screen, '.mhead');
  pullToRefresh(screen, feedEl, async () => {
    try { const [recent, feed] = await Promise.all([call('recent', 18).catch(() => lastRecent), call('homeFeedRefresh', true)]); draw(feed, recent); buzz('success'); } catch (e) { toast(e.message); }
  });
  load(feedEl, async () => {
    const recent = await call('recent', 18).catch(() => []);
    const cached = await call('homeFeedCached').catch(() => null);
    draw(cached, recent);
    try { draw(await call('homeFeedRefresh', false), recent); } catch (e) { if (!cached) throw e; }
  });
}
function homeShelf(s) {
  const items = s.items || [];
  if (s.kind === 'tracks') return shelf(s.title, trackCards(items, { home: true }), 'music');
  if (s.kind === 'mixes') return shelf(s.title, items.map(m => card(m.title, m.subtitle, m.art, `data-play="${reg(m.tracks || [])}:0" data-mix`)).join(''), 'mixes');
  if (s.kind === 'albums') return shelf(s.title, items.map(a => card(a.title, a.subtitle, a.art, `data-go="album" data-arg="${esc(a.id)}"`)).join(''), 'music');
  if (s.kind === 'playlists') return shelf(s.title, items.map(p => card(p.title, '', p.art, `data-go="chart" data-arg="${esc(p.id)}" data-title="${esc(p.title)}"`)).join(''), 'music');
  // A story without a usable picture is shown as text only: no empty box. A picture that fails to load is removed (see the error handler below).
  if (s.kind === 'news') {
    const stories = items.slice(0, 8);
    const pick = stories.filter(n => safeImg(n.image));
    const lead = pick[0];
    const row = (n, lead) => `<button class="news ${lead ? 'lead' : ''} ${safeImg(n.image) ? '' : 'text'}" data-link="${esc(n.link)}">${safeImg(n.image) ? img(n.image) : ''}<span><b>${esc(n.title)}</b><small>${esc(n.source || '')}</small></span></button>`;
    const ordered = [...(lead ? [lead] : []), ...stories.filter(n => n !== lead)];
    return `<div class="news-block" data-kind="news"><h2 class="sh">${esc(s.title)}</h2>${ordered.slice(0, 6).map((n, i) => row(n, i === 0 && n === lead)).join('')}</div>`;
  }
  return '';
}

function SearchScreen(body) {
  body.innerHTML = `<div class="mhead"><h1 class="big">Search</h1>
    <div class="search-row"><form class="searchbox" autocomplete="off"><span class="sb-lupe">${icon('search')}</span><input type="search" placeholder="Songs, artists, albums" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"><button type="button" class="sb-clear" aria-label="Clear" hidden>${icon('clear')}</button></form><button type="button" class="sb-cancel">Cancel</button></div>
    <div class="chips" id="cat-chips">${[['all', 'All'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums']].map(([k, l]) => `<button class="chip ${k === 'all' ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}</div></div>
    <div class="sugg"></div><div class="results"></div>`;
  const form = $('form', body), input = $('input', body), out = $('.results', body), sugg = $('.sugg', body);
  // Orbit 2.1, like Apple Music: Cancel beside the box while it's in use; × inside it once there's text; the magnifier
  // leaves the box as you type. Cancel empties the box, puts the keyboard away and shows Recent and Browse again.
  const row = $('.search-row', body), clearBtn = $('.sb-clear', body), cancelBtn = $('.sb-cancel', body);
  const boxState = () => { const has = !!input.value; clearBtn.hidden = !has; row.classList.toggle('typing', has); row.classList.toggle('active', has || document.activeElement === input); row.closest('.mhead').classList.toggle('searching', row.classList.contains('active')); };
  input.addEventListener('focus', boxState); input.addEventListener('blur', () => setTimeout(boxState, 0));
  clearBtn.addEventListener('pointerdown', e => e.preventDefault());   // keeps the keyboard up
  clearBtn.onclick = () => { buzz('selection'); input.value = ''; input.focus(); input.oninput(); };
  cancelBtn.onclick = () => { buzz('selection'); const had = !!input.value; input.value = ''; input.blur(); boxState(); if (had) input.oninput(); };
  let seq = 0, typing = 0;   // only the newest search may draw; typing: the as-you-type timer
  let local = { q: '', list: [] };   // instant matches from your own library for the text in the box
  const localBlock = q => (local.q === q && local.list.length ? `<div class="local-hits"><h2 class="sh">From your library</h2>${tlist(local.list, { query: q })}</div>` : '');
  let cat = 'all';   // a kind chosen before searching: only that kind of result
  $('#cat-chips', body).onclick = e => {
    const c = e.target.closest('[data-cat]'); if (!c) return;
    cat = c.dataset.cat;
    body.querySelectorAll('#cat-chips .chip').forEach(x => x.classList.toggle('on', x === c));
    if (input.value.trim()) run(input.value);
  };
  // Empty box: recent searches as chips, then the Browse tiles (from app.config.js): a quick way to start a search.
  const showRecent = async () => {
    const [list, tiles] = await Promise.all([call('searches').catch(() => []), fetch('tiles.json').then(r => r.json()).catch(() => [])]);
    if (input.value.trim()) return;
    out.innerHTML = `${list.length ? `<h2 class="sh">Recent</h2><div class="chips wrap">${list.map(q => `<span class="chip rc"><button data-q="${esc(q)}">${icon('clock')}${esc(q)}</button><button class="rx" data-xq="${esc(q)}" aria-label="Remove ${esc(q)}">×</button></span>`).join('')}</div>` : ''}
      ${tiles.length ? `<h2 class="sh">Browse</h2><div class="tiles">${tiles.map((t, i) => `<button class="btile" data-q="${esc(t.query)}" style="--c:${esc(t.color)}"><span>${esc(t.label)}</span>${t.icon ? `<img src="browse-${esc(t.icon)}.svg" alt="" style="--rot:${+t.rotate || 0}deg">` : ''}</button>`).join('')}</div>` : '<p class="hint">Find songs, artists and albums.</p>'}`;
  };
  // live: while typing (results update in place, not saved as a recent search). Enter or a tap: a real search.
  // exact: "search for what I typed" (no correction)
  const run = async (q, live = false, exact = false) => {
    q = q.trim(); if (!q) return;
    const my = ++seq;
    if (!live || !out.querySelector('.trow, .top-artist')) out.innerHTML = localBlock(q) + spinner;
    if (!live) sugg.innerHTML = '';
    boxState();
    try {
      const r = await call('searchSmart', q, cat, live, exact);
      if (my !== seq || input.value.trim() !== q) return;   // a newer search has started
      preloadAll({ songs: (r.songs || []).slice(0, 12), artist: r.artist, artists: r.artists, albums: r.albums });   // pictures of what's shown
      if (!live) call('addSearch', q).catch(() => {});
      const artists = (r.artists || []).filter(a => a.id && (!r.artist || a.id !== r.artist.id));
      const ql = q.toLowerCase(), mine = (cat === 'all' ? playlists : []).filter(p => p.name.toLowerCase().includes(ql)).slice(0, 4);
      out.innerHTML = `${mine.length ? `<h2 class="sh">Your playlists</h2><div class="lib-list">${mine.map(p => { const h = plArt(p); return `<button class="lib" data-go="playlist" data-arg="${p.id}"><span class="lib-art ${h ? 'pl' : 'glyph'}">${h || icon('queue')}</span><span class="lib-t"><b>${esc(p.name)}</b><small>Playlist · ${plural(p.count, 'song')}</small></span></button>`; }).join('')}</div>` : ''}
        ${r.artist && r.artist.id ? `<button class="top-artist ambient" ${ambient(r.artist.art)} data-go="artist" data-arg="${esc(r.artist.id)}">${img(r.artist.art, 'round')}<span><small>Top result · artist</small><b>${esc(r.artist.name)}</b><em>Open profile ›</em></span></button>` : ''}
        ${r.showing ? `<p class="hint fixq">Showing results for <b>${esc(r.showing)}</b>. <button data-exact>Search for “${esc(q)}” instead</button></p>` : ''}
        ${cat === 'all' ? localBlock(q) : ''}
        ${(() => { const mineIds = new Set(cat === 'all' && local.q === q ? local.list.map(t => t.id) : []), songs = (r.songs || []).filter(t => !mineIds.has(t.id));
          return songs.length ? `<h2 class="sh">Songs</h2>${tlist(songs, { query: r.showing || q })}` : (cat === 'all' || cat === 'songs') && !mineIds.size ? '<p class="hint">No songs found.</p>' : ''; })()}
        ${cat === 'artists' ? (artists.length ? `<h2 class="sh">Artists</h2><div class="grid-cards">${artists.map(a => card(a.name, 'Artist', a.art, `data-go="artist" data-arg="${esc(a.id)}"`, true)).join('')}</div>` : '<p class="hint">No artists found.</p>') : shelf('Artists', artists.map(a => card(a.name, 'Artist', a.art, `data-go="artist" data-arg="${esc(a.id)}"`, true)).join(''))}
        ${cat === 'albums' ? ((r.albums || []).length ? `<h2 class="sh">Albums</h2><div class="grid-cards">${r.albums.map(a => card(a.title, [a.year, (a.artists || []).join(', ')].filter(Boolean).join(' · '), a.art, `data-go="album" data-arg="${esc(a.id)}"`)).join('')}</div>` : '<p class="hint">No albums found.</p>') : shelf('Albums', (r.albums || []).map(a => card(a.title, [a.year, (a.artists || []).join(', ')].filter(Boolean).join(' · '), a.art, `data-go="album" data-arg="${esc(a.id)}"`)).join(''))}`;
      const ex = $('[data-exact]', out); if (ex) ex.onclick = () => run(q, false, true);
      markPlaying();
      warm((r.songs || []).slice(0, 6));   // the likeliest taps start sooner
    } catch (e) { if (my === seq) { out.innerHTML = errBox(e.message); $('[data-retry]', out).onclick = () => run(q); } }
  };
  // As you type: what people usually search for (YouTube Music's suggestions) and the results themselves, updating live.
  // Orbit 2.1: suggestions as full-width rows (YouTube Music style): a magnifier, the text with what you typed in normal
  // weight and the rest bold, and an ↖ on the right that puts the suggestion into the box to keep typing (no search).
  const suggest = async q => {
    const list = await call('suggest', q).catch(() => []);
    if (input.value.trim() !== q) return;
    const ql = q.toLowerCase();
    const mark = x => (x.toLowerCase().startsWith(ql) ? `<i>${esc(x.slice(0, q.length))}</i>${esc(x.slice(q.length))}` : esc(x));
    sugg.innerHTML = list.filter(x => x.toLowerCase() !== ql).slice(0, 6).map(x => `<div class="sg-row"><button class="sg-go" data-q="${esc(x)}">${icon('search')}<span>${mark(x)}</span></button><button class="sg-fill" data-fill="${esc(x)}" aria-label="Fill in ${esc(x)}">${icon('fillUp')}</button></div>`).join('');
  };
  // Enter: the typing timer would otherwise run the same search again right after this one
  form.onsubmit = e => { e.preventDefault(); clearTimeout(typing); input.blur(); buzz('light'); run(input.value); };
  input.oninput = () => {
    boxState();
    clearTimeout(typing);
    const q = input.value.trim();
    if (!q) { seq++; sugg.innerHTML = ''; local = { q: '', list: [] }; return showRecent(); }
    // your own songs show at once (no network); the service's answer follows after a short pause in typing
    call('searchLocal', q).then(list => {
      if (input.value.trim() !== q) return;
      local = { q, list };
      const old = $('.local-hits', out), html = localBlock(q);
      if (old) old.outerHTML = html;
      else if (html && !out.querySelector('.trow, .top-artist')) out.innerHTML = html;
      else if (html) out.insertAdjacentHTML('afterbegin', html);
      markPlaying();
    }).catch(() => {});
    typing = setTimeout(() => { suggest(q); if (q.length >= 2) run(q, true); }, 220);
  };
  out.addEventListener('click', e => {
    const x = e.target.closest('[data-xq]');
    if (x) { call('removeSearch', x.dataset.xq).catch(() => {}); x.closest('.rc').remove(); return; }   // the × removes just this one
    const b = e.target.closest('[data-q]'); if (b) { input.value = b.dataset.q; run(b.dataset.q); }
  });
  sugg.addEventListener('pointerdown', e => { if (e.target.closest('[data-fill]')) e.preventDefault(); });   // ↖ keeps the keyboard up
  sugg.addEventListener('click', e => {
    const f = e.target.closest('[data-fill]');
    if (f) { buzz('selection'); input.value = `${f.dataset.fill} `; input.focus(); input.oninput(); return; }
    const b = e.target.closest('[data-q]'); if (b) { buzz('light'); clearTimeout(typing); input.value = b.dataset.q; input.blur(); run(b.dataset.q); }
  });
  hideHeaderOnScroll(body.closest('.screen'), '.mhead');
  showRecent();
}

let libFilter = 'all', libSort = 'recent';   // filter: all | playlists | artists | albums; sort: recent | added | az | creator
try { libSort = localStorage.getItem('libSort') || 'recent'; } catch { /* private mode */ }
const LIB_SORTS = [['recent', 'Recents'], ['added', 'Recently added'], ['az', 'Alphabetical'], ['creator', 'Creator']];
// Edit: select several things at once (null when not selecting). Keys: liked, recent, pl:<id>, ar:<id>, al:<id>.
let libPicked = null;
function LibraryScreen(body) {
  let shown = [];
  const draw = async () => {
    await refreshLibrary();
    const [artists, albums] = await Promise.all([call('libraryArtists').catch(() => []), call('libraryAlbums').catch(() => [])]);
    // Every kind of thing in the library as one list: { kind, title, sub, art, attrs, round }
    const items = [
      { key: 'liked', kind: 'playlists', title: 'Liked songs', sub: `Playlist · ${plural(liked.size, 'song')}`, icon: 'heartOn', glyph: 'liked', attrs: 'data-go="liked"', pin: 1, creator: 'You' },
      { key: 'recent', kind: 'playlists', title: 'Recently played', sub: 'Playlist · automatic', icon: 'clock', glyph: 'recent', attrs: 'data-go="recent"', pin: 1, creator: 'Orbit' },
      ...playlists.map(p => { const html = plArt(p); return { key: `pl:${p.id}`, kind: 'playlists', title: p.name, sub: `Playlist · ${plural(p.count, 'song')}`, html, icon: html ? null : 'queue', attrs: `data-go="playlist" data-arg="${p.id}"`, added: p.at || 0, creator: p.spotify ? 'Spotify' : 'You' }; }),
      ...artists.map(a => ({ key: `ar:${a.id}`, kind: 'artists', title: a.name, sub: 'Artist', art: a.art, round: true, attrs: `data-go="artist" data-arg="${esc(a.id)}"`, creator: a.name })),
      ...albums.map(a => ({ key: `al:${a.id}`, kind: 'albums', title: a.title, sub: `Album · ${a.artist || ''}`, art: a.art, attrs: `data-go="album" data-arg="${esc(a.id)}"`, creator: a.artist || '' })),
    ];
    // Orbit 2.1 sort menu (like Spotify's "Sort by"): Recents keeps the library's own order (playlists, then what you
    // played lately); Recently added: newest playlists first; Alphabetical; Creator: by who made it, then by name.
    shown = items.filter(x => libFilter === 'all' || x.kind === libFilter);
    const pinFirst = (a, b) => (b.pin || 0) - (a.pin || 0);
    if (libSort === 'az') shown = [...shown].sort((a, b) => pinFirst(a, b) || a.title.localeCompare(b.title));
    if (libSort === 'added') shown = [...shown].sort((a, b) => pinFirst(a, b) || (b.added || 0) - (a.added || 0));
    if (libSort === 'creator') shown = [...shown].sort((a, b) => pinFirst(a, b) || a.creator.localeCompare(b.creator) || a.title.localeCompare(b.title));
    const tile = x => `<span class="lib-art ${x.round ? 'round' : ''} ${x.icon ? 'glyph' : ''} ${x.glyph ? `g-${x.glyph}` : ''} ${x.html ? 'pl' : ''}">${x.html || (x.icon ? icon(x.icon) : img(x.art))}</span>`;
    const sortName = (LIB_SORTS.find(([k]) => k === libSort) || LIB_SORTS[0])[1];
    body.innerHTML = `<div class="mhead"><div class="head"><h1 class="big">Your library</h1>
        <span class="head-btns"><button class="icon-btn" data-settings aria-label="Settings">${icon('gear')}</button><button class="icon-btn" data-stats aria-label="Stats">${icon('stats')}</button><button class="icon-btn" data-new aria-label="Create">${icon('plus')}</button></span></div>
      <div class="chips" id="lib-chips">${[['all', 'All'], ['playlists', 'Playlists'], ['artists', 'Artists'], ['albums', 'Albums']].map(([k, l]) => `<button class="chip ${libFilter === k ? 'on' : ''}" data-lf="${k}">${l}</button>`).join('')}</div>
      <div class="lib-bar"><button data-sort aria-label="Sort by: ${sortName}">${icon('sort')}<span>${sortName}</span></button>
        ${libPicked ? `<span class="lib-bar-r"><button class="lib-all" data-pick-all>${libPicked.size && libPicked.size === shown.length ? 'Select none' : 'Select all'}</button><button class="lib-edit on" data-edit>Done</button></span>`
          : `<button class="icon-btn lib-edit" data-edit aria-label="Edit: select several">${icon('pencil')}</button>`}</div></div>
      <div class="lib-list ${libPicked ? 'picking' : ''}">${shown.map(x => (libPicked
        ? `<button class="lib ${libPicked.has(x.key) ? 'picked' : ''}" data-pick="${esc(x.key)}" aria-pressed="${libPicked.has(x.key)}"><i class="lib-check">${libPicked.has(x.key) ? icon('check') : ''}</i>${tile(x)}<span class="lib-t"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></button>`
        : `<button class="lib" ${x.attrs}>${tile(x)}<span class="lib-t"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></button>`)).join('') || '<p class="hint">Nothing here yet.</p>'}</div>`;
    drawPickBar();
    $('#lib-chips', body).onclick = e => { const c = e.target.closest('[data-lf]'); if (c) { buzz('selection'); libFilter = c.dataset.lf; draw(); } };
    $('[data-sort]', body).onclick = () => sheet('<div class="sheet-label">Sort by</div>', LIB_SORTS.map(([k, l]) => [l, k, k === libSort ? 'checked' : '']), k => {
      if (!k || k === libSort) return;
      libSort = k; try { localStorage.setItem('libSort', k); } catch { /* private mode */ }
      draw();
    }, 'float');
    $('[data-edit]', body).onclick = () => { buzz('medium'); libPicked = libPicked ? null : new Set(); draw(); };
    const all = $('[data-pick-all]', body);
    if (all) all.onclick = () => { buzz('selection'); libPicked = libPicked.size === shown.length ? new Set() : new Set(shown.map(x => x.key)); paintPicks(); };
    if (libPicked) {
      // a tap ticks it at once (no reload of the whole library)
      $('.lib-list', body).onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; buzz('selection'); const k = b.dataset.pick; libPicked.has(k) ? libPicked.delete(k) : libPicked.add(k); paintPicks(); };
    }
    $('[data-stats]', body).onclick = () => go('stats');
    $('[data-settings]', body).onclick = () => go('settings');
    // The + sheet, like the desktop's New menu.
    $('[data-new]', body).onclick = () => sheet('<div class="sheet-title">Create</div>', [
      ['Playlist · build your own list of songs', 'playlist'],
      ['Import from Spotify · bring your playlists over', 'spotify'],
      ...(current() ? [['Radio · similar songs to what\'s playing', 'radio']] : [])], async act => {
      if (act === 'playlist') newPlaylist();
      if (act === 'spotify') spotifyImport();
      if (act === 'radio' && current()) send('radio', { track: current() });
    });
  };
  const paintPicks = () => {
    if (!libPicked) return;
    body.querySelectorAll('.lib-list [data-pick]').forEach(b => {
      const on = libPicked.has(b.dataset.pick);
      b.classList.toggle('picked', on); b.setAttribute('aria-pressed', on);
      $('.lib-check', b).innerHTML = on ? icon('check') : '';
    });
    const all = $('[data-pick-all]', body); if (all) all.textContent = libPicked.size && libPicked.size === shown.length ? 'Select none' : 'Select all';
    drawPickBar();
  };
  const drawPickBar = () => pickBar(libPicked, act => pickAction(act, () => load(body, draw)));
  const screen = body.closest('.screen');
  hideHeaderOnScroll(screen, '.mhead');
  pullToRefresh(screen, body, () => draw().catch(e => toast(e.message)));
  load(body, draw);
  libraryRedraw = () => load(body, draw);
}
// Orbit 2.1 Library Edit: the actions float above the tab bar (and above the mini player when it shows), outside the
// scrolling page so nothing can cover them. Play, Queue and Add to playlist work for anything you pick (its songs);
// Download and Delete for your own playlists (Liked songs, Recently played, artists and albums aren't yours to delete).
const pickedLists = picked => [...picked].filter(k => k.startsWith('pl:')).map(k => +k.slice(3));
function pickBar(picked, onAct) {
  let el = $('#lib-act');
  if (!picked) { if (el) { el.classList.remove('show'); setTimeout(() => { if (!libPicked && el.isConnected) el.remove(); }, 260); } return; }
  if (!el) { el = document.createElement('div'); el.id = 'lib-act'; $('#app').append(el); requestAnimationFrame(() => el.classList.add('show')); }
  el.classList.add('show');
  const n = picked.size, lists = pickedLists(picked).length, allDown = lists && pickedLists(picked).every(id => offlinePl.includes(id));
  el.innerHTML = `<span class="la-n">${n ? `${n} selected` : 'Select items'}</span><div class="la-btns">
    <button data-pick-act="play" ${n ? '' : 'disabled'}>${icon('play')}<b>Play</b></button>
    <button data-pick-act="queue" ${n ? '' : 'disabled'}>${icon('queue')}<b>Queue</b></button>
    <button data-pick-act="addto" ${n ? '' : 'disabled'}>${icon('plus')}<b>Playlist</b></button>
    <button data-pick-act="${allDown ? 'undownload' : 'download'}" ${lists ? '' : 'disabled'}>${icon(allDown ? 'downloaded' : 'download')}<b>${allDown ? 'Remove' : 'Download'}</b></button>
    <button class="danger" data-pick-act="delete" ${lists ? '' : 'disabled'}>${icon('close')}<b>Delete</b></button></div>`;
  el.onclick = e => { const b = e.target.closest('[data-pick-act]'); if (b && !b.disabled) { buzz('light'); onAct(b.dataset.pickAct); } };
}
// Every song in what's picked, in order, at most 200.
async function pickedSongs(picked) {
  const fetchers = { liked: () => call('likes'), recent: () => call('recent', 60) };
  let songs = [];
  for (const k of picked) {
    const [kind, ...rest] = k.split(':'), id = rest.join(':');
    const got = fetchers[k] ? await fetchers[k]() : kind === 'pl' ? (await call('playlist', +id)).tracks : kind === 'ar' ? (await call('artist', id)).songs : kind === 'al' ? (await call('album', id)).tracks : [];
    songs = songs.concat(got || []);
    if (songs.length >= 200) break;
  }
  const seen = new Set();
  return songs.filter(t => t && !seen.has(t.id) && seen.add(t.id)).slice(0, 200);
}
async function pickAction(act, redraw) {
  const picked = libPicked; if (!picked || !picked.size) return;
  const lists = pickedLists(picked);
  try {
    if (act === 'play' || act === 'queue' || act === 'addto') {
      const songs = await pickedSongs(picked);
      if (!songs.length) { toast('Nothing to play here yet.'); return; }
      if (act === 'play') play(songs, 0);
      if (act === 'queue') { songs.forEach(t => send('addToQueue', { track: t })); toast(`Added ${plural(songs.length, 'song')} to the queue`); }
      if (act === 'addto') { if (!(await addToPlaylistSheet(songs))) return; }
    }
    if (act === 'download' || act === 'undownload') {
      for (const id of lists) await call('setPlaylistOffline', id, act === 'download');
      await refreshOffline();
      toast(act === 'download' ? `Downloading ${plural(lists.length, 'playlist')}` : 'Downloads removed');
    }
    if (act === 'delete') {
      if (!await confirmBox(`Delete ${plural(lists.length, 'playlist')}?`, 'Their songs stay in your library.', 'Delete')) return;
      for (const id of lists) await call('deletePlaylist', id);
      await refreshLibrary();
      buzz('warning');
      toast(`Deleted ${plural(lists.length, 'playlist')}`);
    }
    libPicked = null;
    pickBar(null);
    redraw();
  } catch (e) { toast(e.message); }
}
let libraryRedraw = null;
window.addEventListener('orbit-synced', () => { refreshLibrary(); if (libraryRedraw && $('#tabs [data-tab="library"].on')) libraryRedraw(); });
// The optional PC link (Library, at the bottom): Orbit on the PC (Settings › iPhone) shows its address and code.
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
// What the PC link did while Orbit was in the background (the app's BackgroundSync.swift log: when, why, whether it worked).
// iOS decides when that happens, so this shows how often it really does on this phone.
let syncLog = [];
window.orbitSyncLog = list => { syncLog = Array.isArray(list) ? list.filter(x => x && Number.isFinite(+x.at)) : []; };
const WHY = { refresh: 'iOS background refresh', song: 'a song change', leave: 'leaving the app', schedule: 'asking iOS' };
function bgLine() {
  const week = syncLog.filter(x => Date.now() - x.at < 7 * 86400e3);
  if (!week.length) return NATIVE ? 'No background syncs yet this week.' : '';
  const last = week[week.length - 1];
  return `In the background this week: ${week.filter(x => x.ok).length} of ${plural(week.length, 'sync')} worked; the last ${ago(last.at)}, on ${WHY[last.why] || 'its own'}${last.ok ? '' : ' (missed)'}.`;
}
const pcPanel = st => (st.linked
  ? `<div class="pc"><span>Synced with your PC</span><code>${esc(st.host)}</code></div>
     <p class="hint pc-note">${st.lastSync ? `Synced ${ago(st.lastSync)}.` : 'Not synced yet.'}${st.pending ? ` ${plural(st.pending, 'change')} waiting: sent next time your PC is reachable.` : ''} Everything works without it.${st.version && st.version < 3 ? ' Update Orbit on your PC for quicker, safer syncing.' : ''}</p>
     ${st.error ? `<p class="hint pc-note bad">${esc(st.error)}</p>` : ''}${bgLine() ? `<p class="hint pc-note">${esc(bgLine())}</p>` : ''}
     <div class="pc-btns"><button class="btn" data-sync>Sync now</button><button class="btn danger" data-unlink>Unlink</button></div>`
  : `<div class="pc"><span>Your PC</span><code>not linked</code></div>
     <p class="hint pc-note">Optional. Link Orbit on your PC to share likes, playlists and stats. Everything else works without it.</p>
     <button class="btn wide" data-link>Link a PC</button>`);
function pcActions(body, redraw) {
  const on = (sel, fn) => { const b = $(sel, body); if (b) b.onclick = fn; };
  on('[data-sync]', async () => { toast('Syncing…'); const st = await call('syncNow').catch(e => ({ ok: false, problem: e.message })); toast(st.ok ? 'Synced' : st.problem); refreshLibrary(); redraw(); });
  on('[data-unlink]', async () => { if (await confirmBox('Unlink this PC?', 'Everything stays on this phone and on the PC. They just stop syncing.', 'Unlink')) { await call('unlinkPc'); redraw(); } });
  on('[data-link]', async () => {
    const host = await ask('PC address (Orbit on the PC: Settings › iPhone)', ''); if (!host) return;
    const code = await ask('Pairing code', ''); if (!code) return;
    toast('Linking…');
    try { await call('linkPc', host, code); toast('Linked'); refreshLibrary(); } catch (e) { toast(e.message); }
    redraw();
  });
}

function ArtistScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const a = await call('artist', id);
    setTitle(a.name || '');
    const k = reg(a.songs);
    body.innerHTML = `<div class="hero ambient" ${ambient(a.art)}><span class="kicker">Artist</span>${img(a.art, 'round big-art')}<h1 class="title">${esc(a.name)}</h1>
      <p class="hint">${plural((a.songs || []).length, 'popular song')}${a.albums && a.albums.length ? ` · ${plural(a.albums.length, 'release')}` : ''}</p>
      <div class="actions"><button class="btn primary" data-play="${k}:0">${icon('play')} Play</button><button class="btn" data-shuffle="${k}">${icon('shuffle')} Shuffle</button><button class="btn" data-radio="${reg(a.songs.slice(0, 1))}:0">${icon('mic')} Radio</button></div></div>
      <h2 class="sh">Popular</h2>${tlist(a.songs, {}, { number: true })}
      ${shelf('Discography', (a.albums || []).map(x => card(x.title, x.year || '', x.art, `data-go="album" data-arg="${esc(x.id)}"`)).join(''))}`;
    tintEl($('.hero', body), a.art);
  }, 'hero');
}

function AlbumScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const a = await call('album', id);
    setTitle(a.title || '');
    const total = (a.tracks || []).reduce((s, t) => s + (t.duration || 0), 0);
    body.innerHTML = `<div class="hero ambient" ${ambient(a.art)}><span class="kicker">Album</span>${img(a.art, 'big-art')}<h1 class="title">${esc(a.title)}</h1>
      <p class="hint">${esc([(a.artists || []).join(', '), a.year, plural(a.tracks.length, 'song'), total ? duration(total * 1000) : ''].filter(Boolean).join(' · '))}</p>${playButtons(a.tracks)}</div>
      ${tlist(a.tracks, {}, { number: true })}`;
    tintEl($('.hero', body), a.art);
  }, 'hero');
}

function ListScreen(title, fetchTracks) {
  return (body, setTitle) => {
    setTitle(title);
    load(body, async () => {
      const tracks = await fetchTracks();
      const art = (tracks.find(t => safeImg(t.art)) || {}).art;
      body.innerHTML = `<div class="hero flat ambient" ${ambient(art)}><span class="kicker">${plural(tracks.length, 'song')}</span><h1 class="title left">${esc(title)}</h1>${tracks.length ? playButtons(tracks) : ''}</div>
        ${tracks.length ? tlist(tracks) : '<p class="hint">Nothing here yet.</p>'}`;
      tintEl($('.hero', body), art);
    });
  };
}

function PlaylistScreen(id) {
  return (body, setTitle) => {
    const draw = async () => {
      const p = await call('playlist', id);
      if (!p || p.id == null) { body.innerHTML = '<p class="hint">This playlist was deleted.</p>'; return; }
      setTitle(p.name);
      // the backdrop follows the cover you see: your picture, else the automatic one's first cover
      const art = coverOk(p.cover) && !p.cover.startsWith('data:') ? p.cover : (p.arts || [])[0] || (p.tracks.find(t => safeImg(t.art)) || {}).art;
      const redraw = () => load(body, draw);
      const down = offlinePl.includes(p.id), have = p.tracks.filter(t => offlineIds.has(t.id)).length;
      const secs = p.tracks.reduce((n, t) => n + (+t.duration || 0), 0);   // its length, from the songs that know theirs
      const dlLabel = down ? (have < p.tracks.length ? `Downloading: ${have} of ${p.tracks.length}` : 'Downloaded: remove the download') : 'Download';
      body.innerHTML = `<div class="hero flat ambient" ${ambient(art)}><button class="icon-btn hero-more" data-pl-menu aria-label="Playlist options">${icon('more')}</button>
          <button class="pl-hero-art" data-pl-cover aria-label="Playlist cover">${plArt(p) || `<span class="pl-empty">${icon('camera')}<small>Add a cover</small></span>`}</button>
          <span class="kicker">Playlist · ${plural(p.tracks.length, 'song')}${secs ? ` · ${duration(secs * 1000)}` : ''}</span>
          <button class="pl-name" data-pl-rename aria-label="Rename ${esc(p.name)}"><h1 class="title left">${esc(p.name)}<span class="pencil">${icon('pencil')}</span></h1></button>
          ${p.tracks.length ? `<div class="actions">${playButtons(p.tracks).replace(/^<div class="actions">|<\/div>$/g, '')}
            <button class="btn dl-btn ${down ? 'on' : ''}" data-pl-dl aria-pressed="${down}" aria-label="${dlLabel}">${icon(down ? 'downloaded' : 'download')}${down && have < p.tracks.length ? `<small>${have}/${p.tracks.length}</small>` : ''}</button></div>` : ''}</div>
        ${p.tracks.length ? `<button class="add-row" data-pl-add>${icon('plus')}<span>Add songs</span></button>
          ${tlist(p.tracks, { playlistId: id, refresh: () => load(body, draw), redraw: () => draw().catch(e => toast(e.message)) }, { grip: true })}`
          : `<div class="pl-start"><b>Let's start building your playlist</b><button class="btn primary" data-pl-add>Add to this playlist</button></div>`}`;
      if (art) tintEl($('.hero', body), art);
      $('[data-pl-cover]', body).onclick = () => playlistCoverMenu(p, redraw);
      body.querySelectorAll('[data-pl-add]').forEach(b => { b.onclick = () => push(AddSongsScreen(id, redraw)); });
      const dl = $('[data-pl-dl]', body); if (dl) dl.onclick = () => setPlaylistDownload(id, !down).then(redraw);
      $('[data-pl-rename]', body).onclick = async () => { if (await renamePlaylist(id, p.name)) redraw(); };
      // ⋯: only what has no button of its own (adding songs, renaming, the cover and downloading are on the page)
      $('[data-pl-menu]', body).onclick = () => sheet(`<div class="sheet-title">${esc(p.name)}</div>`, [['Delete playlist', 'delete', 'danger']], async act => {
        if (act === 'delete' && await deletePlaylist(id)) back();
      });
    };
    load(body, draw);
    window.addEventListener('orbit-offline', () => { if (body.isConnected && $('[data-pl-dl]', body)) draw().catch(() => {}); });
  };
}

// ---- playlists: making, renaming, deleting, downloading (also from the hold menu in gestures.js)
// Making one, like Spotify: a full-screen "Give your playlist a name" with a suggested name, then its empty page with
// "Add to this playlist". tracks: songs to put in it straight away (⋯ › Add to playlist › New playlist), staying where you are.
// A full-screen page for a playlist's name (making one, like Spotify's "Give your playlist a name", and renaming).
// Resolves with the name, or null when closed with ×.
function nameScreen(title, value, action) {
  return new Promise(resolve => {
    const el = $('#sheet');
    sheetSeq++;
    el.innerHTML = `<form class="namer"><b>${esc(title)}</b><input value="${esc(value)}" maxlength="100" autocapitalize="sentences" enterkeyhint="done">
      <div><button class="btn primary">${esc(action)}</button></div><button type="button" class="icon-btn namer-close" data-no aria-label="Close">${icon('close')}</button></form>`;
    el.hidden = false; el.classList.add('open', 'full');
    const input = $('input', el);
    setTimeout(() => { input.focus(); input.select(); }, 60);
    const done = v => { el.classList.remove('open', 'full'); el.hidden = true; resolve(v); };
    el.onclick = e => { if (e.target.closest('[data-no]')) done(null); };
    $('form', el).onsubmit = e => { e.preventDefault(); done(input.value.trim() || value); };
  });
}
// tracks: songs to put in it straight away (⋯ › Add to playlist › New playlist), staying where you are.
async function newPlaylist(tracks = []) {
  const name = await nameScreen('Give your playlist a name', `My playlist #${playlists.length + 1}`, 'Create');
  if (!name) return null;
  try {
    const id = await call('createPlaylist', name);
    for (const t of tracks) await call('addToPlaylist', id, t);
    await refreshLibrary(); if (libraryRedraw) libraryRedraw();
    if (!tracks.length) go('playlist', id);
    return id;
  } catch (err) { toast(err.message); return null; }
}
// Import from Spotify (Settings, or Library › Create): sign in once (the iPhone app does it in Apple's sign-in sheet,
// Spotify.swift); each song is found on YouTube Music, the same song by title, artist and length (core matcher).
// Playlists come over with their covers (importing again updates them); Liked Songs go into Liked songs.
// Spotify itself is only read, never changed.
async function spotifyConnect() {
  if (!NATIVE) { toast('Spotify import works in the iPhone app'); return null; }
  const st = await call('spotifyStatus').catch(() => ({ signedIn: false }));
  if (st.signedIn) return st;
  let client = await call('spotifyClient').catch(() => '');
  if (!client) {
    // Spotify only lets an app read playlists through a Client ID (app.config.js spotify); asked for if it's missing.
    const pick = await new Promise(done => sheet(`<div class="sheet-title">Connect Spotify<small>Spotify lets apps read your playlists through a free “app” of your own. Once, in any browser:<br>
      1. developer.spotify.com/dashboard › Create app (any name)<br>2. Redirect URI: <b>orbit-spotify://callback</b><br>3. Tick Web API, save, and copy its Client ID</small></div>`,
      [['Paste the Client ID', 'paste'], ['Open Spotify for Developers', 'open']], done));
    if (pick === 'open') { send('open', { url: 'https://developer.spotify.com/dashboard' }); return null; }
    if (pick !== 'paste') return null;
    const typed = await nameScreen('Spotify Client ID', '', 'Connect');
    if (!typed) return null;
    if (!(await call('setSpotifyClient', typed))) { toast("That isn't a Client ID (32 letters and numbers)"); return null; }
    client = typed.trim();
  }
  try { return await call('spotifySignIn', client); } catch (e) { toast(e.message); return null; }
}
async function spotifyLists() {
  try { const lists = (await call('spotifyPlaylists')).filter(p => p.count > 0); if (!lists.length) toast('No playlists with songs on that Spotify account'); return lists; }
  catch (e) { toast(e.message); return []; }
}
async function spotifyImport() {
  const st = await spotifyConnect(); if (!st) return;
  const lists = await spotifyLists(); if (!lists.length) return;
  sheet(`<div class="sheet-title">Import from Spotify<small>Signed in as ${esc(st.name || 'you')}. Each song is matched on YouTube Music.</small></div>`,
    [['Import everything', '*'], ...lists.map(p => [`${p.id === 'liked' ? 'Liked Songs → your Liked songs' : p.name} · ${plural(p.count, 'song')}`, p.id]), ['Sign out of Spotify', 'out', 'danger']],
    async key => {
      if (!key) return;
      if (key === 'out') { await call('spotifySignOut').catch(() => {}); return toast('Signed out of Spotify'); }
      if (key === '*') return spotifyImportAll(lists);
      const p = lists.find(x => x.id === key); if (p) await importSpotifyPlaylist(p);
    }, 'tall');
}
// Everything: every playlist (with its cover) and Liked Songs, one after another.
async function spotifyImportAll(lists) {
  if (!lists) { if (!(await spotifyConnect())) return; lists = await spotifyLists(); if (!lists.length) return; }
  let songs = 0, ok = 0; const failed = [];
  for (let i = 0; i < lists.length; i++) {
    const r = await importSpotifyPlaylist(lists[i], `${i + 1}/${lists.length} `);
    if (r.error) failed.push(`${lists[i].id === 'liked' ? 'Liked Songs' : lists[i].name}: ${r.error}`); else { ok++; songs += r.found; }
  }
  if (!failed.length) return toast(`Spotify import done: ${plural(ok, 'list')}, ${plural(songs, 'song')} found`);
  toast(`Imported ${plural(ok, 'list')}; ${failed.length} couldn't be: ${failed[0]}`, 'Details', () =>
    sheet(`<div class="sheet-title">Not imported<small>${failed.map(esc).join('<br>')}</small></div>`, [['OK', 'ok']], () => {}));
}
// One playlist (or Liked Songs). Returns { found } or { error }.
async function importSpotifyPlaylist(p, step = '') {
  const label = p.id === 'liked' ? 'Liked Songs' : p.name;
  let tracks;
  try { tracks = await call('spotifyTracks', p.id); } catch (e) { if (!step) toast(`${label}: ${e.message}`); return { error: e.message }; }
  const found = new Array(tracks.length).fill(null);
  let next = 0, done = 0;
  // three songs at a time; the toast counts up so a long playlist visibly moves
  const worker = async () => {
    while (next < tracks.length) {
      const i = next++;
      found[i] = await call('matchTrack', tracks[i]).catch(() => null);
      if (++done % 5 === 0 || done === tracks.length) toast(`${step}${label}: ${done}/${tracks.length}`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const seen = new Set(), songs = found.filter(t => t && !seen.has(t.id) && seen.add(t.id));
  if (!songs.length) { if (!step) toast(`${label}: none of its songs were found on YouTube Music`); return { error: tracks.length ? 'none of its songs were found on YouTube Music' : 'Spotify gave no songs for it' }; }
  try {
    if (p.id === 'liked') {
      const added = await call('addLikes', songs);
      await refreshLibrary(); if (libraryRedraw) libraryRedraw();
      if (!step) toast(`Liked songs: ${plural(added, 'song')} added (${songs.length} of ${tracks.length} found)`, 'Open', () => go('liked'));
    } else {
      const id = await call('importPlaylist', p.id, p.name, p.image || '', songs);
      await refreshLibrary(); if (libraryRedraw) libraryRedraw();
      if (!step) toast(`${p.name}: ${songs.length} of ${tracks.length} songs`, 'Open', () => go('playlist', id));
    }
  } catch (e) { if (!step) toast(e.message); return { error: e.message }; }
  return { found: songs.length };
}

// Settings (the gear in Library): Spotify, Now playing, your PC, about.
function SettingsScreen(body, setTitle) {
  setTitle('Settings');
  const row = (attr, label, sub = '', cls = '') => `<button class="set-row ${cls}" ${attr}><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
  const sw = (key, on, label, sub) => `<button class="set-row" data-sw="${key}" role="switch" aria-checked="${on}"><span><b>${esc(label)}</b><small>${esc(sub)}</small></span><i class="switch${on ? ' on' : ''}" aria-hidden="true"></i></button>`;
  const draw = async () => {
    const sp = NATIVE ? await call('spotifyStatus').catch(() => ({ signedIn: false })) : null;
    const T = window.OrbitSlabs ? window.OrbitSlabs.tune : { auto: true, glow: 1 };
    body.innerHTML = `<div class="hero flat"><h1 class="title left">Settings</h1></div>
      <section class="set-sec"><h2 class="sh">Spotify</h2>
        <p class="set-note">${!sp ? 'Spotify import works in the iPhone app.' : sp.signedIn ? `Signed in as ${esc(sp.name || 'you')}.` : 'Bring your Spotify playlists (with their covers) and Liked Songs into Orbit. Each song is matched on YouTube Music.'}</p>
        ${sp && sp.signedIn ? row('data-sp="all"', 'Import everything', 'Every playlist, and Liked Songs into your Liked songs. Again later: playlists update, nothing doubles.')
          + row('data-sp="pick"', 'Choose what to import…') + row('data-sp="out"', 'Sign out of Spotify', '', 'danger')
          : row('data-sp="in"', 'Connect Spotify', 'Sign in to import')}
      </section>
      <section class="set-sec"><h2 class="sh">Now playing</h2>
        ${sw('pop', popLyricsOn(), 'Pop-up lyrics', 'The line being sung, over the cover')}
        ${sw('auto', T.auto !== false, 'Automatic slab design', "Picked from the song's sound. A design you choose for a song always wins.")}
        ${sw('glow', (T.glow == null ? 1 : T.glow) > 0, 'Beat light', "The slab's edges light up with the music")}
      </section>
      <section class="set-sec">${pcPanel(await call('pcStatus'))}</section>
      <section class="set-sec"><h2 class="sh">About</h2>
        ${row('data-timings', 'Playback timings', 'How long songs took to start, measured on this phone')}
        <p class="set-note">Orbit for iPhone. Works on its own; a linked PC is optional.</p></section>`;
    body.querySelectorAll('[data-sw]').forEach(b => { b.onclick = () => {
      const k = b.dataset.sw, on = b.getAttribute('aria-checked') !== 'true';
      if (k === 'pop') setPopLyrics(on);
      if (k === 'auto' && window.OrbitSlabs) window.OrbitSlabs.setTune('auto', on);
      if (k === 'glow' && window.OrbitSlabs) window.OrbitSlabs.setTune('glow', on ? 1 : 0);
      b.setAttribute('aria-checked', on); $('.switch', b).classList.toggle('on', on);
    }; });
    body.querySelectorAll('[data-sp]').forEach(b => { b.onclick = async () => {
      const k = b.dataset.sp;
      if (k === 'in') { if (await spotifyConnect()) draw(); }
      if (k === 'all') spotifyImportAll();
      if (k === 'pick') spotifyImport();
      if (k === 'out') { await call('spotifySignOut').catch(() => {}); toast('Signed out of Spotify'); draw(); }
    }; });
    pcActions(body, draw);
    $('[data-timings]', body).onclick = () => (NATIVE ? send('playbackTimings') : toast('Measured in the iPhone app'));
  };
  load(body, draw);
}
async function renamePlaylist(id, name) {
  const next = await nameScreen('Rename your playlist', name, 'Save');
  if (!next || next === name) return false;
  try { await call('renamePlaylist', id, next); await refreshLibrary(); if (libraryRedraw) libraryRedraw(); return true; } catch (e) { toast(e.message); return false; }
}
async function deletePlaylist(id) {
  if (!await confirmBox('Delete this playlist?', 'Its songs stay in your library.', 'Delete')) return false;
  try { await call('deletePlaylist', id); await refreshLibrary(); if (libraryRedraw) libraryRedraw(); toast('Playlist deleted'); return true; } catch (e) { toast(e.message); return false; }
}
const downloadItem = id => (offlinePl.includes(+id) ? ['Remove download', 'undownload'] : ['Download', 'download']);
async function setPlaylistDownload(id, on) {
  if (!NATIVE && on) toast('Downloads work in the iPhone app');
  try { await call('setPlaylistOffline', id, on); await refreshOffline(); toast(on ? 'Downloading: plays without internet once done' : 'Download removed'); } catch (e) { toast(e.message); }
}

// Add songs (a playlist's "Add to this playlist"), like Spotify's: search, or pick from suggestions made from what's in
// it (else what you play and like). Each row's + adds it at once and turns into a tick; the playlist redraws on the way back.
function AddSongsScreen(id, onDone) {
  return (body, setTitle) => {
    setTitle('Add songs');
    const added = new Set();
    let inList = new Set();
    body.innerHTML = `<div class="hero flat"><h1 class="title left">Add songs</h1>
      <form class="searchbox" autocomplete="off">${icon('search')}<input type="search" placeholder="Search for songs" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"></form></div>
      <div class="add-list"></div>`;
    const out = $('.add-list', body), input = $('input', body);
    const row = (t, k, i) => `<div class="trow add" data-id="${esc(t.id)}"><button class="trow-main" data-play="${k}:${i}">${img(t.art, 'art')}
      <span class="meta"><span class="t">${esc(t.title)}</span><span class="s">${esc(artistLine(t))}</span></span></button>
      <button class="add-btn ${inList.has(t.id) || added.has(t.id) ? 'on' : ''}" data-add="${k}:${i}" aria-label="Add to playlist">${icon(inList.has(t.id) || added.has(t.id) ? 'check' : 'plus')}</button></div>`;
    const show = (title, tracks) => { const k = reg(tracks); out.innerHTML = tracks.length ? `<h2 class="sh">${esc(title)}</h2>${tracks.map((t, i) => row(t, k, i)).join('')}` : '<p class="hint">Nothing found.</p>'; markPlaying(); };
    const suggestions = async () => {
      const p = await call('playlist', id);
      inList = new Set(p.tracks.map(t => t.id));
      const seed = p.tracks[p.tracks.length - 1];
      let list = seed ? await call('radio', seed.id).catch(() => []) : [];
      if (list.length < 10) list = [...list, ...await call('recent', 40).catch(() => []), ...await call('likes').catch(() => [])];
      const seen = new Set();
      show('Recommended', list.filter(t => t && !inList.has(t.id) && !seen.has(t.id) && seen.add(t.id)).slice(0, 30));
    };
    out.addEventListener('click', async e => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      e.stopPropagation();
      const r = fromRef(b.dataset.add); if (!r || !r.track || b.classList.contains('on')) return;
      b.classList.add('on'); b.innerHTML = icon('check'); added.add(r.track.id);
      try { await call('addToPlaylist', id, r.track); refreshLibrary(); toast(`Added ${r.track.title}`); }
      catch (err) { b.classList.remove('on'); b.innerHTML = icon('plus'); added.delete(r.track.id); toast(err.message); }
    }, true);
    let seq = 0, timer = 0;
    const run = async q => {
      const my = ++seq;
      if (!q) return suggestions().catch(err => { out.innerHTML = errBox(err.message); });
      out.innerHTML = spinner;
      try { const r = await call('searchSmart', q, 'songs', false, false); if (my === seq) show('Songs', r.songs || []); }
      catch (err) { if (my === seq) out.innerHTML = errBox(err.message); }
    };
    input.oninput = () => { clearTimeout(timer); timer = setTimeout(() => run(input.value.trim()), 260); };
    $('form', body).onsubmit = e => { e.preventDefault(); input.blur(); run(input.value.trim()); };
    out.innerHTML = spinner;
    run('');
    // leaving: the playlist page shows what was added
    const screen = body.closest('.screen');
    new MutationObserver((_, obs) => { if (!screen.isConnected) { obs.disconnect(); if (added.size && onDone) onDone(); } }).observe($('#screens'), { childList: true });
  };
}

// A playlist's cover: a photo you frame yourself (drag to move, pinch or the slider to zoom; saved as a 600 px JPEG
// square, so the library stays small), one of its songs' covers, or back to automatic.
function playlistCoverMenu(p, done) {
  const choices = [...new Map(p.tracks.filter(t => safeImg(t.art)).map(t => [t.albumId || t.art.split('#')[0], t.art])).values()].slice(0, 12);
  sheet(`<div class="sheet-title">Playlist cover<small>${p.cover ? 'Your own picture' : 'Automatic: made from its songs'}</small></div>`,
    [['Choose a photo…', 'photo'], ...(choices.length ? [["Use a song's cover…", 'song']] : []), ...(p.cover ? [['Use automatic cover', 'auto']] : [])], act => {
      if (act === 'photo') pickCoverPhoto(p.id, done);
      if (act === 'auto') setPlaylistCover(p.id, null, done);
      if (act === 'song') {
        sheet(`<div class="sheet-title">Pick a cover</div><div class="cover-pick">${choices.map((u, i) => `<button data-key="art:${i}" aria-label="Cover ${i + 1}">${img(u, '', true)}</button>`).join('')}</div>`, [],
          k => { if (k && k.startsWith('art:')) setPlaylistCover(p.id, choices[+k.slice(4)], done); });
      }
    });
}
function setPlaylistCover(id, cover, done) {
  call('setPlaylistCover', id, cover).then(() => { toast(cover ? 'Cover updated' : 'Automatic cover'); refreshLibrary(); done(); if (libraryRedraw) libraryRedraw(); }).catch(e => toast(e.message));
}
// The photo: in the app, iOS's own picker with its square crop (WebShell.swift pickCover; the picture comes back through
// orbitCoverPicked). In the laptop preview, a file and the page's cropper. Runs inside the tap, as iOS requires.
let coverDone = null;
window.orbitCoverPicked = r => { if (r && Number.isInteger(r.id) && coverOk(r.data)) setPlaylistCover(r.id, r.data, coverDone || (() => {})); };
function pickCoverPhoto(id, done) {
  if (NATIVE) { coverDone = done; send('pickCover', { id }); return; }
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*'; input.hidden = true;
  document.body.append(input);
  input.onchange = () => {
    const f = input.files && input.files[0];
    input.remove();
    if (!f) return;
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => cropCover(im, data => { URL.revokeObjectURL(url); if (data) setPlaylistCover(id, data, done); });
    im.onerror = () => { URL.revokeObjectURL(url); toast("That picture couldn't be opened."); };
    im.src = url;
  };
  input.click();
}
// The cropper: the photo under a square frame. One finger moves it, two fingers (or the slider) zoom; it always covers
// the frame. done(jpegDataUrl) on Use, done(null) on ×. (Laptop preview only: the app uses iOS's own crop.)
function cropCover(im, done) {
  const el = $('#sheet');
  sheetSeq++;
  el.innerHTML = `<div class="cropper"><div class="crop-top"><button type="button" class="icon-btn" data-no aria-label="Close">${icon('close')}</button><b>Move and scale</b><button class="btn primary" data-use>Use</button></div>
    <div class="crop-frame"><img alt=""></div><input class="crop-zoom" type="range" min="100" max="400" value="100" aria-label="Zoom"></div>`;
  el.hidden = false; el.classList.add('open', 'full');
  const frame = $('.crop-frame', el), pic = $('img', frame), zoom = $('.crop-zoom', el);
  pic.src = im.src;
  const F = () => frame.clientWidth;
  const W = im.naturalWidth, H = im.naturalHeight, base = () => F() / Math.min(W, H);   // scale at which the short side fills the frame
  let z = 1, x = 0, y = 0;   // zoom (1 = fills), offset of the picture's centre from the frame's centre, in frame px
  const clamp = () => {
    const s = base() * z, mx = Math.max(0, (W * s - F()) / 2), my = Math.max(0, (H * s - F()) / 2);
    x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
  };
  const paint = () => { clamp(); const s = base() * z; pic.style.width = `${W * s}px`; pic.style.height = `${H * s}px`; pic.style.transform = `translate(${x - W * s / 2}px, ${y - H * s / 2}px)`; zoom.value = Math.round(z * 100); };
  requestAnimationFrame(paint);
  let t0 = null;
  const pts = e => [...e.touches].map(t => [t.clientX, t.clientY]);
  frame.addEventListener('touchstart', e => { e.preventDefault(); const p = pts(e); t0 = { p, x, y, z, d: p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 }; }, { passive: false });
  frame.addEventListener('touchmove', e => {
    e.preventDefault(); if (!t0) return;
    const p = pts(e);
    if (p.length > 1 && t0.d) { z = Math.max(1, Math.min(4, t0.z * Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) / t0.d)); }
    else if (p.length === 1 && t0.p.length === 1) { x = t0.x + p[0][0] - t0.p[0][0]; y = t0.y + p[0][1] - t0.p[0][1]; }
    paint();
  }, { passive: false });
  frame.addEventListener('touchend', e => { const p = pts(e); t0 = p.length ? { p, x, y, z, d: 0 } : null; });
  // mouse (the laptop preview): drag to move
  frame.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; const s = { px: e.clientX, py: e.clientY, x, y };
    const mv = ev => { x = s.x + ev.clientX - s.px; y = s.y + ev.clientY - s.py; paint(); }, upp = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upp); };
    addEventListener('pointermove', mv); addEventListener('pointerup', upp); });
  zoom.oninput = () => { z = zoom.value / 100; paint(); };
  const close = v => { el.classList.remove('open', 'full'); el.hidden = true; done(v); };
  el.onclick = e => {
    if (e.target.closest('[data-no]')) return close(null);
    if (!e.target.closest('[data-use]')) return;
    const S = 600, s = base() * z, side = F() / s, c = document.createElement('canvas');   // the frame, in picture pixels
    c.width = c.height = S;
    c.getContext('2d').drawImage(im, W / 2 - x / s - side / 2, H / 2 - y / s - side / 2, side, side, 0, 0, S, S);
    close(c.toDataURL('image/jpeg', 0.85));
  };
}

// Playback timings (Library): how long each song took from your tap to sound, measured by the player on this phone
// (Player.swift keeps the last 80). "Copy" puts them on the clipboard as JSON, to share for analysis.
window.orbitPlaybackTimings = list => {
  list = Array.isArray(list) ? list : [];
  const played = list.filter(t => t.outcome === 'playing' && t.playingMs != null);
  const rank = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]; };
  const sec = ms => (ms == null ? '–' : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`);
  const VIA = { offline: 'From the phone', warm: 'Opened ahead', net: 'Fetched on tap', retry: 'After a retry' };
  const lines = Object.keys(VIA).map(via => {
    const xs = played.filter(t => t.via === via).map(t => t.playingMs);
    return xs.length ? `<p><b>${VIA[via]}</b> · typical ${sec(rank(xs, 0.5))} · slowest 1 in 20 ${sec(rank(xs, 0.95))} <small>(${xs.length})</small></p>` : '';
  }).join('');
  const count = o => list.filter(t => t.outcome === o).length;
  const rows = list.slice(-15).reverse().map(t => `<li><b>${esc(t.title)}</b><small>${t.outcome === 'playing' ? `${sec(t.playingMs)} · ${esc(VIA[t.via] || t.via)} · address ${sec(t.resolveMs)} · ready ${sec(t.readyMs)}` : esc(t.outcome)}</small></li>`).join('');
  sheet(`<div class="sheet-title">Playback timings<small>From tap to sound, measured on this phone</small></div>
    <div class="timings">${lines || '<p>Play a few songs first.</p>'}<p class="hint">${count('failed')} failed · ${count('retried')} retried · ${count('replaced')} skipped before starting</p><ul>${rows}</ul></div>`,
    list.length ? [['Copy for analysis', 'copy']] : [], k => { if (k === 'copy') { send('copyText', { text: JSON.stringify(list) }); toast('Copied'); } });
};

// Stats on the phone: the #1 banner, the numbers, a listening dial (24 wedges around a clock), weekday bars, top songs and artists.
function dial(byHour) {
  const S = 300, c = S / 2, r0 = 54, r1 = 128, max = Math.max(...byHour, 1), peak = byHour.indexOf(max);
  const pt = (r, t) => `${(c + r * Math.cos(t)).toFixed(1)} ${(c + r * Math.sin(t)).toFixed(1)}`;
  const label = h => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
  const wedge = (n, h) => {
    const a0 = h / 24 * Math.PI * 2 - Math.PI / 2 + 0.015, a1 = (h + 1) / 24 * Math.PI * 2 - Math.PI / 2 - 0.015, rr = r0 + 4 + (r1 - r0 - 4) * n / max;
    return `<path class="dw ${h === peak ? 'peak' : ''} ${n ? '' : 'none'}" style="--d:${h * 20}ms" d="M ${pt(r0, a0)} L ${pt(rr, a0)} A ${rr} ${rr} 0 0 1 ${pt(rr, a1)} L ${pt(r0, a1)} A ${r0} ${r0} 0 0 0 ${pt(r0, a0)} Z"/>`;
  };
  const tick = h => { const t = h / 24 * Math.PI * 2 - Math.PI / 2; return `<text class="dl" x="${c + (r1 + 18) * Math.cos(t)}" y="${c + (r1 + 18) * Math.sin(t) + 4.5}">${label(h)}</text>`; };
  return `<svg viewBox="-24 -24 ${S + 48} ${S + 48}" class="dial" role="img" aria-label="Plays by hour of the day">${byHour.map(wedge).join('')}
    <circle cx="${c}" cy="${c}" r="${r0 - 5}" class="dface"/><text x="${c}" y="${c + 2}" class="dbig">${label(peak)}</text><text x="${c}" y="${c + 19}" class="dsm">PEAK HOUR</text>${[0, 6, 12, 18].map(tick).join('')}</svg>`;
}
function StatsScreen(body, setTitle) {
  setTitle('Your stats');
  let range = 30;
  const draw = async () => {
    const st = await call('stats', range || null);
    const chips = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'All time']].map(([d, l]) => `<button class="chip ${d === range ? 'on' : ''}" data-range="${d}">${l}</button>`).join('');
    if (!st.plays) { body.innerHTML = `<div class="hero flat"><h1 class="title left">Your stats</h1></div><div class="chips">${chips}</div><p class="hint">No plays in this period yet.</p>`; }
    else {
      const topA = st.topArtists[0], cardS = (v, l) => `<div class="stat"><b>${esc(v)}</b><small>${esc(l)}</small></div>`;
      const maxW = Math.max(...st.byWeekday, 1), days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'], peakD = st.byWeekday.indexOf(maxW);
      body.innerHTML = `<div class="hero flat ambient" ${topA ? ambient(topA.art) : ''}><span class="kicker">Your listening</span><h1 class="title left">Stats</h1></div>
        <div class="chips">${chips}</div>
        ${topA ? `<button class="top-artist ambient" ${ambient(topA.art)} ${topA.id ? `data-go="artist" data-arg="${esc(topA.id)}"` : ''}>${img(topA.art, 'round')}<span><small>Your #1 artist</small><b>${esc(topA.name)}</b><em>${plural(topA.plays, 'play')} · ${duration(topA.ms)}</em></span></button>` : ''}
        <div class="stats">${cardS(st.plays.toLocaleString(), 'plays')}${cardS(duration(st.ms), 'listened')}${cardS(st.uniqueSongs, 'different songs')}${cardS(st.uniqueArtists, 'artists')}${cardS(st.streak, 'day streak')}${cardS(st.longestStreak ?? st.streak, 'longest streak')}${st.devices ? cardS(`${Math.round(st.devices.iphone / st.plays * 100)}%`, 'on iPhone') : ''}${st.completion != null ? cardS(`${Math.round(st.completion * 100)}%`, 'of each song heard') : ''}</div>
        <h2 class="sh">Around the clock</h2><div class="stat-box">${dial(st.byHour)}</div>
        <h2 class="sh">By weekday</h2><div class="stat-box"><div class="wk">${st.byWeekday.map((n, i) => `<span class="${i === peakD ? 'peak' : ''}"><i style="height:${n ? Math.max(5, n / maxW * 100) : 2}%"></i><b>${days[i]}</b></span>`).join('')}</div></div>
        <h2 class="sh">Top songs</h2>${tlist(st.topSongs, {}, { number: true })}
        ${shelf('Top artists', st.topArtists.map(a => card(a.name, plural(a.plays, 'play'), a.art, a.id ? `data-go="artist" data-arg="${esc(a.id)}"` : '', true)).join(''))}`;
    }
    body.querySelectorAll('[data-range]').forEach(c => { c.onclick = () => { range = +c.dataset.range; load(body, draw); }; });
  };
  load(body, draw);
}

const ROOTS = { home: HomeScreen, search: SearchScreen, library: LibraryScreen };

// ---------------------------------------------------------------- song menu, sheets, prompts
// Orbit 2.1 order everywhere except the player's own ⋯ (unchanged): Like, Add to playlist, Add to queue, then where to go,
// and "Not this version" last. Songs by several artists: Go to artist asks which one.
function songMenu(ref) {
  const r = fromRef(ref); if (!r || !r.track) return;
  const t = r.track, withId = (t.artists || []).filter(a => a && a.id), artist = withId[0];
  const goArtist = withId.length ? [[withId.length > 1 ? 'Go to artist…' : 'Go to artist', 'artist']] : [];
  // Reordering is the drag handle; radio is the Create (+) sheet in Library. Hide: only on Home.
  const items = r.ctx.player ? [['Add to queue', 'queue'], [liked.has(t.id) ? 'Remove from Liked songs' : 'Like', 'like'],
    ['Add to playlist…', 'addto'],
    ...goArtist, ...(t.albumId ? [['Go to album', 'album']] : []),
    [popLyricsOn() ? 'Turn off pop-up lyrics' : 'Turn on pop-up lyrics', 'pop'],
    ['Next slab design', 'slabNext'], ['Use automatic slab', 'slabAuto']]
    : [[liked.has(t.id) ? 'Remove from Liked songs' : 'Like', 'like'], ['Add to playlist…', 'addto'], ['Add to queue', 'queue'],
      ...goArtist, ...(t.albumId ? [['Go to album', 'album']] : []),
      ...(r.ctx.home ? [['Hide from Home', 'hide']] : []),
      ...(r.ctx.playlistId ? [['Remove from this playlist', 'remove', 'danger']] : []),
      ['Not this version', 'wrong']];
  sheet(`<div class="sheet-head">${img(t.art)}<span><b>${esc(t.title)}</b><small>${esc(artistLine(t))}</small></span></div>`, items, async act => {
    if (act === 'queue') { send('addToQueue', { track: t }); toast('Added to queue'); }
    if (act === 'like') toggleLike(t);
    if (act === 'pop') { setPopLyrics(!popLyricsOn()); toast(popLyricsOn() ? 'Pop-up lyrics on' : 'Pop-up lyrics off'); }
    if (act === 'slabNext') {
      const shown=current() && current().id===t.id && $('#player .np-art > .np-card');
      const next=window.OrbitSlabs.next(t,1,shown && shown.dataset.slab);
      // on screen: the same spin as the RIP button (it saves the choice); otherwise just save it
      if(!(shown && window.OrbitSlabRip && window.OrbitSlabRip.cycle())) window.OrbitSlabs.setOverride(t,next.id);
      toast(next.name);
    }
    if (act === 'slabAuto') {
      window.OrbitSlabs.setOverride(t,null);
      const selected=window.OrbitSlabs.forTrack(t);
      if(current() && current().id===t.id) {
        const card=$('#player .np-art > .np-card');
        if(card && window.OrbitSlabRip){window.OrbitSlabRip.applyStyle(card,selected);card.dataset.auto='1';}
      }
      toast('Automatic slab: '+selected.name);
    }

    if (act === 'artist') pickArtist(t);
    if (act === 'album') go('album', t.albumId);
    if (act === 'addto') addToPlaylistSheet([t]);
    if (act === 'hide') {
      hiddenHome.add(t.id); call('hideOnHome', t.id, true).catch(() => {});
      document.querySelectorAll('#screens .screen').forEach(sc => sc.querySelectorAll(`.quick [data-play], .shelf [data-play]`).forEach(b => { const x = fromRef(b.dataset.play); if (x && x.track && x.track.id === t.id) b.remove(); }));
      toast('Hidden from Home', 'Undo', () => { hiddenHome.delete(t.id); call('hideOnHome', t.id, false).catch(() => {}); });
    }
    if (act === 'wrong') notThisVersion(t, r.ctx);
    if (act === 'remove') { try { await call('removeFromPlaylist', r.ctx.playlistId, t.id); r.ctx.refresh && r.ctx.refresh(); refreshLibrary(); } catch (e) { toast(e.message); } }
  });
}
// Go to artist: straight there for one artist; for several, a choice of each (with their names as the song lists them).
function pickArtist(t) {
  const withId = (t.artists || []).filter(a => a && a.id);
  if (withId.length === 1) return go('artist', withId[0].id);
  if (withId.length > 1) sheet('<div class="sheet-title">Go to artist</div>', withId.map(a => [a.name || 'Artist', a.id]), id => { if (id) go('artist', id); });
}
// Add to playlist, with each playlist's picture (its own cover or the automatic one). songs: one or many.
// Resolves true once added.
function addToPlaylistSheet(songs) {
  const thumb = p => { const h = plArt(p); return `<span class="lib-art ${h ? 'pl' : 'glyph'}">${h || icon('queue')}</span>`; };
  return new Promise(resolve => sheet(`<div class="sheet-title">Add to playlist${songs.length > 1 ? `<small>${plural(songs.length, 'song')}</small>` : ''}</div>`,
    [['New playlist…', 'new', 'with-art', `<span class="lib-art glyph g-new">${icon('plus')}</span>`], ...playlists.map(p => [p.name, String(p.id), 'with-art', thumb(p)])], async pid => {
      if (!pid) return resolve(false);
      if (pid === 'new') { const id = await newPlaylist(songs); if (id != null) { buzz('success'); toast(songs.length > 1 ? `Added ${plural(songs.length, 'song')} to your new playlist` : 'Added to your new playlist'); } return resolve(id != null); }
      try {
        for (const t of songs) await call('addToPlaylist', +pid, t);
        buzz('success');
        toast(`Added ${songs.length > 1 ? `${plural(songs.length, 'song')} ` : ''}to ${playlists.find(p => String(p.id) === pid).name}`);
        refreshLibrary(); resolve(true);
      } catch (e) { toast(e.message); resolve(false); }
    }, 'tall'));
}
// Not this version: other versions of the song (same title and artist) to pick from. The pick replaces it in a playlist,
// counts as the right answer for a search, and otherwise just plays. A search also ranks this one lower from now on.
async function notThisVersion(t, ctx) {
  if (ctx.query) {
    call('searchWrong', ctx.query, t.id, true).catch(() => {});
    toast(`Shown lower for “${ctx.query}”`, 'Undo', () => call('searchWrong', ctx.query, t.id, false).catch(() => {}));
  }
  let list = [];
  try { list = await call('versionsOf', t); } catch (e) { if (!ctx.query) toast(e.message); return; }
  if (!list.length) { if (!ctx.query) toast('No other versions found'); return; }
  const k = reg(list);
  sheet(`<div class="sheet-title">Pick the right version<small>${esc(t.title)} · ${esc(artistLine(t))}</small></div>`,
    list.map((v, i) => [`${v.title} · ${artistLine(v)}${v.duration ? ` · ${clock(v.duration)}` : ''}${v.kind === 'video' ? ' · video' : ''}`, String(i), 'with-art', img(v.art, 'si-img')]), async i => {
      if (i === '') return;
      const v = list[+i];
      if (ctx.query) call('searchPicked', ctx.query, v.id).catch(() => {});
      if (ctx.playlistId) {
        try { await call('replaceInPlaylist', ctx.playlistId, t.id, v); buzz('success'); toast('Version replaced'); ctx.refresh && ctx.refresh(); refreshLibrary(); } catch (e) { toast(e.message); }
      } else play(lists.get(k).tracks, +i);
    }, 'tall');
}

// An action sheet: a list of [label, key, style]. No Cancel row: a tap outside closes it.
// onPick gets the chosen key, or '' for a tap outside.
let sheetSeq = 0;
function sheet(headHtml, items, onPick, cls = '') {
  const el = $('#sheet'), mine = ++sheetSeq;
  // Orbit 2.1: an item can carry a picture (4th element, already-safe HTML) and a tick (style 'checked').
  el.innerHTML = `<div class="sheet-card ${cls}"><i class="sheet-grab" aria-hidden="true"></i>${headHtml}${items.map(([label, key, style, art]) => `<button class="sheet-item ${style || ''}" data-key="${esc(key)}">${art ? `<span class="si-art">${art}</span>` : ''}<span class="si-l">${esc(label)}</span>${/checked/.test(style || '') ? `<span class="si-tick">${icon('tick')}</span>` : ''}</button>`).join('')}${/float/.test(cls) ? '<button class="sheet-cancel" data-key="">Cancel</button>' : ''}</div>`;
  el.hidden = false;
  buzz('soft');
  requestAnimationFrame(() => el.classList.add('open'));
  el.onclick = e => {
    const b = e.target.closest('[data-key]');
    if (!b && e.target !== el) return;
    if (b) buzz('selection');
    el.classList.remove('open');
    setTimeout(() => { if (sheetSeq === mine) el.hidden = true; }, 200);   // a sheet opened from this one stays
    onPick(b ? b.dataset.key : '');
  };
}
// Text and confirm boxes drawn in the page (a web view inside an app shows no browser prompt() or confirm()).
function ask(title, value) {
  return new Promise(resolve => {
    const el = $('#sheet');
    sheetSeq++;
    el.innerHTML = `<form class="dialog"><b>${esc(title)}</b><input value="${esc(value)}" maxlength="100" autocapitalize="sentences"><div><button class="btn primary">Save</button></div></form>`;
    el.hidden = false; el.classList.add('open');
    const input = $('input', el), done = v => { el.classList.remove('open'); el.hidden = true; resolve(v); };
    setTimeout(() => input.focus(), 50);
    el.onclick = e => { if (e.target.closest('[data-no]') || e.target === el) done(null); };
    $('form', el).onsubmit = e => { e.preventDefault(); done(input.value.trim() || null); };
  });
}
function confirmBox(title, message, action) {
  return new Promise(resolve => sheet(`<div class="sheet-title">${esc(title)}<small>${esc(message)}</small></div>`, [[action, 'yes', 'danger']], k => resolve(k === 'yes')));
}

// ---------------------------------------------------------------- mini player and the full player
function drawMini() {
  const el = $('#mini'), t = current();
  el.hidden = !t;
  if (!t) return;
  const pct = P.duration ? Math.min(100, P.position / P.duration * 100) : 0;
  if (el.dataset.id !== t.id) {
    el.dataset.id = t.id;
    el.innerHTML = `<i class="mini-bar"><b></b></i>${img(t.art, 'art')}<span class="meta"><span class="t"></span><span class="s"></span></span>
      <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <button class="mini-play" data-cmd="toggle" aria-label="Play or pause"></button><button class="mini-next" data-cmd="next" aria-label="Next">${icon('next')}</button>`;
    el.style.setProperty('--art', safeImg(t.art) ? `url("${safeImg(t.art)}")` : 'none');
    tintOf(t.art).then(c => { if (current() && current().id === t.id) el.style.setProperty('--tint', c || ''); });
  }
  $('.t', el).textContent = t.title;
  $('.s', el).textContent = P.error || (P.loading ? 'Loading…' : artistLine(t));
  $('.s', el).classList.toggle('bad', !!P.error);
  $('.mini-play', el).innerHTML = icon(P.playing ? 'pause' : 'play');
  $('.mini-bar b', el).style.width = `${pct}%`;
}

// Pop-up lyrics (stage.js shows each synced line over the cover, or over Pulsar when the cover is hidden): on unless turned off.
const popLyricsOn = () => { try { return localStorage.getItem('popLyrics') !== 'off'; } catch { return true; } };
const setPopLyrics = on => { try { localStorage.setItem('popLyrics', on ? 'on' : 'off'); } catch { /* private mode */ } };
let npView = 'art', seeking = false, lyricsLines = [], lyricsLine = -2;
let lyricsRequest = 0, lyricsScrollPending = 0, lyricsLastScrollAt = -Infinity;
const lyricsCache = new Map();   // track id -> lyrics (or null when there are none)
function openPlayer() { if (!current()) return; $('#player').classList.add('open'); drawPlayer(true); if (window.stageIdle) window.stageIdle(); }
function closePlayer() { $('#player').classList.remove('open'); if (window.stageIdle) window.stageIdle(); }
function drawPlayer(force) {
  const el = $('#player'), t = current();
  if (!el.classList.contains('open') && !force) return;
  if (!t) { closePlayer(); return; }
  if (!el.dataset.built) {
    el.dataset.built = '1';
    el.innerHTML = `<div class="np-top"><button data-cmd="close" aria-label="Close">${icon('down')}</button><span class="np-label">Now playing</span><button data-cmd="np-more" aria-label="More">${icon('more')}</button></div>
      <div class="np-stage"></div>
      <div class="np-info"><span><b class="np-t"></b><span class="np-a"></span></span><button class="np-like" data-cmd="like" aria-label="Like"></button></div>
      <input class="np-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
      <div class="np-times"><span class="np-pos"></span><span class="np-msg"></span><span class="np-dur"></span></div>
      <div class="np-ctl"><button data-cmd="shuffle" class="np-shuffle" aria-label="Shuffle">${icon('shuffle')}</button><button data-cmd="previous" aria-label="Previous">${icon('prev')}</button>
        <button data-cmd="toggle" class="np-play" aria-label="Play or pause"></button><button data-cmd="next" aria-label="Next">${icon('next')}</button><button data-cmd="repeat" class="np-repeat" aria-label="Repeat"></button></div>
      <div class="np-views"><button data-view="lyrics" hidden>${icon('mic')}<span>Lyrics</span></button><button data-view="queue">${icon('queue')}<span>Queue</span></button></div>`;
    const seek = $('.np-seek', el);
    seek.oninput = () => { seeking = true; $('.np-pos', el).textContent = clock(seek.value / 1000 * P.duration); };
    seek.onchange = () => { seeking = false; const seconds = seek.value / 1000 * P.duration; send('seek', { seconds }); if (npView === 'lyrics') { lyricsLine = -2; lightLyric(seconds, true); } };
    el.addEventListener('click', e => { const v = e.target.closest('[data-view]'); if (v) { npView = npView === v.dataset.view ? 'art' : v.dataset.view; el.dataset.track = ''; drawPlayer(); if (window.stageIdle) window.stageIdle(); } });
  }
  el.classList.toggle('art-view', npView === 'art');
  const key = `${t.id}|${npView}|${P.queue.length}|${P.index}|${npView === 'queue' ? P.repeat + P.queue.slice(P.index + 1).map(x => x.id).join(',') : ''}`;
  const changed = el.dataset.track !== key;
  if (changed) {
    el.dataset.track = key;
    el.style.setProperty('--art', safeImg(t.art) ? `url("${safeImg(t.art)}")` : 'none');
    $('.np-t', el).textContent = t.title;
    if (window.stageMeta) window.stageMeta();
    // Orbit 2.1: each artist's name is its own button: a tap opens that artist, not always the first one.
    $('.np-a', el).innerHTML = (t.artists || []).filter(a => a && a.name).map(a => (a.id ? `<button class="np-an" data-artist-id="${esc(a.id)}">${esc(a.name)}</button>` : `<span class="np-an">${esc(a.name)}</span>`)).join('<span class="np-sep">, </span>');
    lyricsButton(t);
    const stage = $('.np-stage', el);
    if (npView === 'queue') {
      const up = P.queue.map((x, i) => [x, i]).slice(P.index + 1);
      const k = reg(P.queue), kept = $('.np-list', stage) ? $('.np-list', stage).scrollTop : 0;
      // Where your list ends, and what happens then (like Spotify): the list again (repeat), this song (repeat one), or
      // similar songs (repeat off: Player.swift autoplay marks them "autoplay").
      const firstAuto = up.findIndex(([x]) => x.source === 'autoplay');
      const then = P.repeat === 'all' ? 'then your list plays again' : P.repeat === 'one' ? 'this song repeats' : 'then similar songs keep playing';
      const endMark = `<div class="q-end"><b>End of your list</b><small>${then}</small></div>`;
      const rows = up.map(([x, i], n) => (n === firstAuto ? `${endMark}<h3>Similar songs</h3>` : '') + trow(x, k, i, { qi: i })).join('');
      stage.innerHTML = `<div class="np-list"><h3>Now playing</h3>${trow(t, k, P.index)}${up.length ? `<h3>Up next</h3>${rows}${firstAuto < 0 ? endMark : ''}` : endMark}</div>`;

      $('.np-list', stage).scrollTop = kept;
    } else if (npView === 'lyrics') {
      stage.innerHTML = `<div class="np-lyrics">${spinner}</div>`;
      loadLyrics(t);
    } else {
      // the cover is a slab: a front (the art, with the signal bars along its bottom), a back, and four metal sides
      const slab = window.OrbitSlabs.forTrack(t);
      const bars = `<div class="np-signal" aria-hidden="true">${Array.from({ length: 28 }, (_, i) => `<i style="--d:${((i * 37) % 11) * -90}ms;--s:${520 + (i * 53) % 460}ms;--m:${28 + (i * 29) % 58}%"></i>`).join('')}</div>`;
      // the faces themselves are drawn by slabs.js (one design per slab); the tear repaints them the same way
      stage.innerHTML = `<i class="np-floor" aria-hidden="true"></i><div class="np-art"><div class="np-card slab" data-auto="${window.OrbitSlabs.override(t) ? 0 : 1}"><i class="np-side s-r"></i><i class="np-side s-l"></i><i class="np-side s-t"></i><i class="np-side s-b"></i>
        <div class="np-face np-front"></div><div class="np-face np-back"></div></div></div>
        <button class="slab-switch" data-cmd="slab-switch" aria-label="Next slab design"><i aria-hidden="true">⟳</i><span>NEXT SLAB</span></button>
        <button class="np-uncover" data-cmd="uncover">${icon('music')}<span>Show cover</span></button>`;
      window.OrbitSlabs.paint($('.np-card', stage), slab, slabData(t, bars));
    }
    tintOf(t.art).then(c => { if (current() && current().id === t.id) el.style.setProperty('--tint', c || ''); });
    document.querySelectorAll('.np-views button').forEach(b => b.classList.toggle('on', b.dataset.view === npView));
  }
  $('.np-like', el).innerHTML = icon(liked.has(t.id) ? 'heartOn' : 'heart');
  $('.np-like', el).classList.toggle('on', liked.has(t.id));
  $('.np-play', el).innerHTML = icon(P.playing ? 'pause' : 'play');
  $('.np-shuffle', el).classList.toggle('on', P.shuffle);
  $('.np-repeat', el).innerHTML = icon(P.repeat === 'one' ? 'repeat1' : 'repeat');
  $('.np-repeat', el).classList.toggle('on', P.repeat !== 'off');
  if (!seeking) {
    $('.np-seek', el).value = P.duration ? Math.round(P.position / P.duration * 1000) : 0;
    $('.np-pos', el).textContent = clock(P.position);
  }
  $('.np-dur', el).textContent = clock(P.duration);
  $('.np-msg', el).textContent = P.error || (P.loading ? 'Loading…' : '');
  if (npView === 'lyrics') lightLyric();
  markPlaying();
}

// The Lyrics button shows only for songs that have lyrics (looked up when the song changes, kept per song). A song
// whose lookup failed (offline) shows no button either; it's asked again next time it plays.
async function lyricsButton(t) {
  const b = $('#player [data-view="lyrics"]'); if (!b) return;
  let ly = lyricsCache.get(t.id);
  if (ly === undefined) { b.hidden = true; try { ly = await call('lyrics', t); lyricsCache.set(t.id, ly); } catch { ly = null; } }
  if (!current() || current().id !== t.id) return;
  const has = !!(ly && ((ly.synced && ly.synced.length) || (ly.plain && ly.plain.some(Boolean))));
  b.hidden = !has;
  if (!has && npView === 'lyrics') { npView = 'art'; $('#player').dataset.track = ''; drawPlayer(); }
}
// Karaoke in the full player: synced lyrics follow the song; tap a line to jump there.
async function loadLyrics(t) {
  const request = ++lyricsRequest;
  lyricsLines = []; lyricsLine = -2;
  let ly = null, failed = false;
  if (lyricsCache.has(t.id)) ly = lyricsCache.get(t.id);
  else {
    try { ly = await call('lyrics', t); lyricsCache.set(t.id, ly); } catch { failed = true; }
  }
  // View and track may have changed while the network request was running.
  // An older response must never overwrite lyrics for the current song.
  const box = $('.np-lyrics');
  if (request !== lyricsRequest || !box || !current() || current().id !== t.id || npView !== 'lyrics') return;
  lyricsLines = ly && Array.isArray(ly.synced) && ly.synced.length
    ? ly.synced.slice().filter(l => Number.isFinite(Number(l.t))).sort((x, y) => Number(x.t) - Number(y.t)) : [];
  if (failed) box.innerHTML = '<p class="hint">Couldn\'t reach the lyrics service.</p>';
  else if (!ly) box.innerHTML = '<p class="hint">No lyrics found for this song.</p>';
  else if (lyricsLines.length) box.innerHTML = lyricsLines.map((l, k) => '<p class="ly" data-k="' + k + '">' + (l.text ? esc(l.text) : '♪') + '</p>').join('');
  else box.innerHTML = (ly.plain || []).map(l => '<p class="ly plain">' + (esc(l) || '&nbsp;') + '</p>').join('') + '<p class="hint">Not synced to the song.</p>';
  box.onclick = e => {
    const p = e.target.closest('.ly[data-k]');
    if (!p || !lyricsLines[+p.dataset.k]) return;
    const seconds = Number(lyricsLines[+p.dataset.k].t);
    send('seek', { seconds });
    lightLyric(seconds, true);
  };
  // Scroll after the browser has laid out the lyrics; otherwise scrollHeight/
  // offsetTop may still be zero and the tab stays at the beginning.
  const sync = () => {
    if (request !== lyricsRequest || !box.isConnected || box !== $('.np-lyrics')) return;
    lightLyric(undefined, true);
  };
  sync();
  requestAnimationFrame(() => requestAnimationFrame(sync));
}
function lightLyric(position, immediate = false) {
  if (!lyricsLines.length || npView !== 'lyrics') return;
  const box = $('.np-lyrics');
  if (!box) return;
  const seconds = Number.isFinite(position) ? position : Number(P.position) || 0;
  // Upper-bound search: starts at the song's real playhead on first entry,
  // not at the first line, and continues to work for seeking backwards.
  let lo = 0, hi = lyricsLines.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (Number(lyricsLines[m].t) <= seconds + .15) lo = m + 1;
    else hi = m;
  }
  const i = lo - 1;
  const changed = i !== lyricsLine;
  lyricsLine = i;
  if (changed || immediate) {
    box.querySelectorAll('.ly[data-k]').forEach((p, k) => {
      p.classList.toggle('past', k < i);
      p.classList.toggle('now', k === i);
      if (k === i) p.setAttribute('aria-current', 'true');
      else p.removeAttribute('aria-current');
    });
  }
  const line = box.querySelector('.ly[data-k="' + Math.max(0, i) + '"]');
  if (!line) return;
  const now = performance.now();
  // The native audio clock may correct itself on entry/seek. Force the first
  // alignment and large jumps, animate only ordinary sequential lyric moves.
  const target = Math.max(0, (line.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop) - (box.clientHeight - line.clientHeight) / 2);
  const drift = Math.abs(box.scrollTop - target);
  const needsAlignment = immediate || (changed && (drift > 10));
  if (!needsAlignment && drift < 32) return;
  if (!changed && !immediate && drift < 80) return;
  const behavior = immediate || Math.abs(i - lyricsScrollPending) > 2 || now - lyricsLastScrollAt < 250 ? 'auto' : 'smooth';
  lyricsScrollPending = i;
  lyricsLastScrollAt = now;
  box.scrollTo({ top: target, behavior });
}

// ---------------------------------------------------------------- taps
document.addEventListener('click', e => {
  const el = e.target.closest('[data-back],[data-play],[data-menu],[data-go],[data-tab],[data-cmd],[data-link],[data-shuffle],[data-radio],[data-remove],[data-artist-id]');
  if (!el) return;
  const d = el.dataset;
  if (d.artistId) { buzz('light'); return go('artist', d.artistId); }
  if (d.back !== undefined) return back();
  if (d.tab) return switchTab(d.tab);
  if (d.remove !== undefined) return send('remove', { index: +d.remove });
  if (d.play) {
    const r = fromRef(d.play);
    if (r) {
      if (el.closest('.np-list')) send('jump', { index: r.i }); else play(r.tracks, r.i);
      if (r.ctx.query && r.track) call('searchPicked', r.ctx.query, r.track.id).catch(() => {});
    }
    return null;
  }
  if (d.shuffle) { const l = lists.get(d.shuffle); if (l) { if (!P.shuffle) send('shuffle'); play(l.tracks, Math.floor(Math.random() * l.tracks.length)); } return null; }
  if (d.radio) { const r = fromRef(d.radio); if (r && r.track) send('radio', { track: r.track }); return null; }
  if (d.menu) return songMenu(d.menu);
  if (d.go) return go(d.go, d.go === 'playlist' ? +d.arg : d.arg, d.title);
  if (d.link) { if (/^https:\/\//.test(d.link)) send('open', { url: d.link }); return null; }
  if (d.cmd) {
    if (/^(toggle|next|previous|shuffle|repeat)$/.test(d.cmd)) buzz(d.cmd === 'toggle' ? 'medium' : 'light');
    if (d.cmd === 'close') return closePlayer();
    if (d.cmd === 'like') return current() && toggleLike(current());
    if (d.cmd === 'np-more') { const k = reg([current()], { player: true }); return songMenu(`${k}:0`); }
    if (d.cmd === 'uncover') return window.coverShown && window.coverShown(true);
    if (d.cmd === 'slab-switch') {
      const ok = window.OrbitSlabRip && window.OrbitSlabRip.cycle();
      if (ok && NATIVE) send('haptic', {style:'medium'});
      return null;
    }
    if (d.cmd === 'np-artist') { const a = current() && (current().artists || []).find(x => x && x.id); return a ? go('artist', a.id) : null; }
    return send(d.cmd);
  }
  return null;
});
$('#mini').addEventListener('click', e => { if (!e.target.closest('button')) openPlayer(); });

// A finger on a song: its address is fetched now, so the tap that follows (~100-200 ms later) usually finds it ready.
document.addEventListener('touchstart', e => {
  const el = e.target.closest && e.target.closest('[data-play]');
  const r = el && fromRef(el.dataset.play);
  if (r && r.track) call('prefetch', [r.track]).catch(() => {});
}, { passive: true });

// Swipes, drags and holds: gestures.js.

// ---------------------------------------------------------------- start
function start() {
  if (PREVIEW) {
    document.documentElement.classList.add('preview');
    document.documentElement.style.setProperty('--sat', `${+params.get('sat') || 59}px`);
    document.documentElement.style.setProperty('--sab', `${+params.get('sab') || 34}px`);
    document.body.insertAdjacentHTML('beforeend', '<div id="device"><span class="sb-time"></span><span class="island"></span><span class="sb-icons">●●●● 5G ▮</span></div><div id="home-ind"></div>');
    const tick = () => { $('.sb-time').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, ''); };
    tick(); setInterval(tick, 15000);
  }
  $('#tabs').innerHTML = [['home', 'Home'], ['search', 'Search'], ['library', 'Library']].map(([k, l]) => `<button data-tab="${k}">${icon(k)}<span>${l}</span></button>`).join('');
  switchTab('home');
  refreshLibrary();
  if (NATIVE) send('ready');
}
// stage.js and gestures.js load after this file: start once the page has them all.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
