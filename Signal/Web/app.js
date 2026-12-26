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
// Signal's native web view already disables page pinch. Do not put a blocking touchmove handler over every feed.
if (!window.VIDEO_ONLY) document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

const params = new URLSearchParams(location.search);
const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit);
const PREVIEW = params.has('preview');

// ---------------------------------------------------------------- helpers
const $ = (s, root = document) => root.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
const artistLine = t => (t.artists || []).map(a => a && a.name).filter(Boolean).join(', ');
const clock = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// Pictures that have been on screen before are simply there the next time (Signal): no fade, no grey box first.
const seenPictures = new Set();
const pictureSeen = url => { if (window.VIDEO_ONLY && url) { seenPictures.add(url); if (seenPictures.size > 4000) seenPictures.delete(seenPictures.values().next().value); } };
const img = (url, cls = '', eager = false) => (safeImg(url) ? `<img src="${esc(safeImg(url))}" alt="" ${seenPictures.has(safeImg(url)) ? `loading="eager" decoding="sync" class="${cls ? `${cls} ` : ''}in"` : `loading="${eager ? 'eager' : 'lazy'}" decoding="async" class="${cls}"`}>` : `<div class="noimg ${cls}"></div>`);
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString()} ${n === 1 ? one : many}`;
const duration = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };

const I = {
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',   // 2.31: the search results' ✕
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
  sort: '<path d="M8 5v14M8 19l-3-3M8 19l3-3M16 19V5M16 5l-3 3M16 5l3 3"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5"/><rect x="13.5" y="4" width="6.5" height="6.5"/><rect x="4" y="13.5" width="6.5" height="6.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5"/>',
  list: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  wave: '<path d="M2 12h3l2-7 3 14 3-11 2 8 2-4h5"/>',
  video: '<rect x="3" y="5.5" width="18" height="13" rx="1"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/>',
  shorts: '<path d="M10 3.5 5 7.5l3 2-2 3L3 14.5l5 2L6 20l8-3.5 5-4-3-2 2-3 3-2-5-2-3 2z"/><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',   // 2.24: Settings (You tab)
  bell: '<path d="M6 9a6 6 0 0 1 12 0v4l2 3H4l2-3zM10 19a2 2 0 0 0 4 0"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  comment: '<path d="M4 5h16v12H9l-5 3z"/><path d="M7 9h10M7 13h7"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="1"/><rect x="11.5" y="11.5" width="7" height="5" fill="currentColor" stroke="none"/>',
  share: '<path d="M14 4l6 5-6 5V10C8 10 5 13 4 19c0-9 4-13 10-13z"/>',
  thumbup: '<path d="M7 10v11H3V10h4zm1 11h9a2 2 0 0 0 2-1.7l1.2-8A2 2 0 0 0 18.2 9H14l1-5a2 2 0 0 0-2-2L8 10z"/>',
  thumbdown: '<path d="M7 14V3H3v11h4zm1-11h9a2 2 0 0 1 2 1.7l1.2 8a2 2 0 0 1-2 2.3H14l1 5a2 2 0 0 1-2 2L8 14z"/>',
  // Signal 2.21: the watch page's outline icons (like, dislike, share), drawn for the icon row
  likeO: '<path d="M7.5 10.5V20H4.8A1.8 1.8 0 0 1 3 18.2v-5.9a1.8 1.8 0 0 1 1.8-1.8zm0 0 3.9-7.2a2.3 2.3 0 0 1 2.9 2.6l-.6 3.6h5a2 2 0 0 1 2 2.3l-1.1 6.4A2.8 2.8 0 0 1 16.8 20H7.5"/>',
  dislikeO: '<g transform="matrix(1 0 0 -1 0 24)"><path d="M7.5 10.5V20H4.8A1.8 1.8 0 0 1 3 18.2v-5.9a1.8 1.8 0 0 1 1.8-1.8zm0 0 3.9-7.2a2.3 2.3 0 0 1 2.9 2.6l-.6 3.6h5a2 2 0 0 1 2 2.3l-1.1 6.4A2.8 2.8 0 0 1 16.8 20H7.5"/></g>',
  shareO: '<path d="M13.5 4.5 21 11.6l-7.5 7.1v-4c-5 0-8.2 1.4-10.5 5 .7-5.6 3.6-10.3 10.5-11.2z"/>',
  bookmarkO: '<path d="M6.5 3.5h11v17L12 16.6l-5.5 3.9z"/>',
  star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" fill="currentColor" stroke="none"/>',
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
const NO_PRELOAD = new Set(['searchSmart', 'searchLocal', 'prefetch', 'prepare']);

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
const current = () => P.queue[P.index] || null;
const send = NATIVE ? (cmd, data = {}) => window.webkit.messageHandlers.orbit.postMessage({ cmd, ...data }) : (cmd, data = {}) => webPlayer(cmd, data);
const play = (tracks, index = 0) => { if (tracks && tracks.length) send('play', { tracks, index }); };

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
let liked = new Set(), playlists = [];
async function refreshLibrary() {
  try { const [ids, lists] = await Promise.all([call('likedIds'), call('playlists')]); liked = new Set(ids); playlists = lists; } catch { /* shown where it matters */ }
}
async function toggleLike(t) {
  const was = liked.has(t.id);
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
    <span class="meta"><span class="t">${esc(t.title)}${t.explicit ? ' <b class="e">E</b>' : ''}</span><span class="s">${esc(artistLine(t))}</span></span>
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
const trackCards = tracks => { warm(tracks.slice(0, 6)); const k = reg(tracks); return tracks.map((t, i) => card(t.title, artistLine(t), t.art, `data-play="${k}:${i}"`)).join(''); };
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
// Signal 2.21: placeholders shaped like what they stand in for. Video screens get video cards (a 16:9 picture, the
// channel's picture and two lines), channel lists get video rows, the watch page its channel row, actions and comments
// card first; the square shelf and list rows were music's (Orbit) and stood in for videos wrongly.
const SK_VCARD = '<div class="sk-vcard"><i class="sk"></i><div><span class="sk av"></span><div><b class="sk"></b><b class="sk short"></b></div></div></div>';
const SK_VROW = '<div class="sk-vrow"><i class="sk"></i><div><b class="sk"></b><b class="sk mid"></b><b class="sk short"></b></div></div>';
const skeleton = (kind = window.VIDEO_ONLY ? 'vcards' : 'rows', who = '') => kind === 'vcards' ? `<div class="sk-video">${SK_VCARD.repeat(3)}</div>`
  : kind === 'vrows' ? `<div class="sk-video">${SK_VROW.repeat(7)}</div>`
  : kind === 'watch' ? `<div class="sk-video sk-watch"><div class="sk-wrow">${who || '<span class="sk av"></span>'}<b class="sk pill"></b><span class="wicons wsoon" aria-hidden="true">${['likeO', 'dislikeO', 'shareO', 'bookmarkO', 'more'].map(n => `<span>${icon(n)}</span>`).join('')}</span></div><div class="sk sk-wcomments"></div>${SK_VCARD.repeat(2)}</div>`
  : kind === 'comments'
  // a comment section loading (Signal 2.20): an avatar, a name and two lines of text per comment, never wider than the panel
  ? '<div class="sk-comment"><i class="sk"></i><div><b class="sk name"></b><b class="sk"></b><b class="sk short"></b></div></div>'.repeat(7)
  : kind === 'hero'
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
const stacks = { home: [], search: [], video: [], library: [], vshorts: [], vsubs: [], vyou: [] };
let tab = 'home';
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const stillMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
motionPreference.addEventListener?.('change', () => {
  if (stillMotion()) document.querySelectorAll('.screen.enter').forEach(el => el.classList.add('entered'));
});
const tabMotion = new WeakMap();
function selectSignalTab(next, selector) {
  if (!next) return;
  const parent = next.parentElement;
  const buttons = [...parent.querySelectorAll(selector)];
  const prior = buttons.find(el => el.classList.contains('on'));
  if (prior === next) return;
  const running = tabMotion.get(parent);
  const from = prior?.getBoundingClientRect();
  const visual = running?.indicator?.getBoundingClientRect();
  running?.animation.cancel();
  running?.indicator.remove();
  running?.button.classList.remove('moving-selection');
  tabMotion.delete(parent);
  buttons.forEach(el => {
    const selected = el === next;
    el.classList.toggle('on', selected);
    if (el.dataset.tab && el.dataset.tab !== 'create') {
      if (selected) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    }
  });
  // A filled choice changes with the tap, all of it at once. (It used to slide over, which left the words of the one you
  // tapped dark on dark until it arrived.) Only the line under a channel's tabs travels: it never covers any words.
  if (!parent.classList.contains('ch-tabs') || !window.VIDEO_ONLY || !from?.width || stillMotion() || !next.animate) return;
  if (!next.offsetWidth) return;
  const indicator = document.createElement('span');
  indicator.className = 'signal-selection signal-selection-line';
  next.prepend(indicator);
  next.classList.add('moving-selection');
  const end = indicator.getBoundingClientRect();
  if (!end.width || !end.height) {
    indicator.remove();
    next.classList.remove('moving-selection');
    return;
  }
  const start = visual || { left: from.left + 10, top: from.bottom - 3, width: from.width - 20, height: 2 };
  const animation = indicator.animate([
    { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width}, ${start.height / end.height})` },
    { transform: 'none' },
  ], { duration: 200, easing: 'cubic-bezier(.2,.75,.2,1)' });
  const current = { indicator, animation, button: next };
  tabMotion.set(parent, current);
  animation.finished.catch(() => {}).finally(() => {
    if (tabMotion.get(parent) !== current) return;
    tabMotion.delete(parent);
    indicator.remove();
    next.classList.remove('moving-selection');
  });
}
function show() {
  try { window.SFX && window.SFX.clearAll && window.SFX.clearAll(); } catch {}
  for (const [k, stack] of Object.entries(stacks)) stack.forEach((s, i) => {
    const on = k === tab && i === stack.length - 1;
    if (!on && !s.el.hidden) s.y = s.el.scrollTop;   // remembered as it hides, put back as it shows
    s.el.hidden = !on;
    if (on && s.y != null) { s.el.scrollTop = s.y; s.y = null; }
  });
  selectSignalTab($('#tabs [data-tab="' + tab + '"]'), 'button');
}
// Moving a page to a place yourself (back to the top, a topic's own place): the header doesn't slide away or in with it.
function jumpTo(el, y) {
  if (Math.abs(el.scrollTop - y) > 1) el.signalJump = true;
  el.scrollTop = y;
}
// To the top, smoothly: from far down the last bit only, so it never races through hundreds of cards.
function glideToTop(el) {
  if (stillMotion()) return jumpTo(el, 0);
  if (el.scrollTop > innerHeight * 2.5) jumpTo(el, innerHeight * 1.2);
  el.scrollTo({ top: 0, behavior: 'smooth' });
}
function hideHeaderOnScroll(screen, header) {
  // Signal 2.37: like YouTube's, the header follows your finger: it slides up by exactly as much as you scroll down and
  // back by as much as you scroll up (however hard or slowly), never further than its own height, and at the top of the
  // page it simply scrolls with the page. When the scrolling stops halfway, it settles to fully shown or fully hidden.
  // (Before: a hard switch, hidden the moment you moved down and shown the moment you moved up, so it jumped.)
  if (window.VIDEO_ONLY) {
    let lastY = 0, offset = 0, settle = 0, tall = 0, measuredAt = -1e9, was = '';
    const el = () => (typeof header === 'string' ? $(header, screen) : header);
    const heightOf = h => (h === screen ? ($('.vhead', screen)?.offsetHeight || 0) : h.offsetHeight);
    const put = (h, value, live) => {
      offset = value;
      const next = `${value}|${live}`;
      if (next === was) return;   // most scroll steps change nothing: no style work for them
      was = next;
      h.classList.toggle('hdr-live', live);
      if (value < 0) h.style.setProperty('--header-shift', `${value}px`); else h.style.removeProperty('--header-shift');
      screen.classList.toggle('hdr-away', value < 0);
    };
    screen.addEventListener('scroll', () => {
      const h = el();
      if (!h) return;
      const bottom = Math.max(0, screen.scrollHeight - screen.clientHeight);
      const now = performance.now();
      if (now - measuredAt > 400) tall = heightOf(h);   // measured at the start of a scroll, not on every step of it
      measuredAt = now;
      const y = Math.max(0, Math.min(screen.scrollTop, bottom)), H = tall;
      const dy = y - lastY;
      lastY = y;
      if (!H) return;
      if (screen.signalJump) { screen.signalJump = false; clearTimeout(settle); put(h, 0, false); return; }
      put(h, Math.max(-H, -y, Math.min(0, offset - dy)), true);
      clearTimeout(settle);
      settle = setTimeout(() => {
        const to = offset > -H / 2 ? 0 : -H;   // the nearer end: shown (0) or hidden (-H)
        put(h, Math.max(to, -lastY, -H), false);
      }, 140);
    }, { passive: true });
    return;
  }
  let lastY = 0;
  screen.addEventListener('scroll', () => {
    const h = typeof header === 'string' ? $(header, screen) : header;
    if (!h) return;
    const bottom = Math.max(0, screen.scrollHeight - screen.clientHeight);
    const y = Math.max(0, Math.min(screen.scrollTop, bottom));
    if (y === 0 || y < lastY) { h.style.removeProperty('--header-shift'); screen.classList.remove('hdr-away'); }
    else if (y > lastY) { h.style.setProperty('--header-shift', `${-y}px`); screen.classList.add('hdr-away'); }
    lastY = y;
  }, { passive: true });
}
function push(screen, destination = tab, kind = '') {
  const el = document.createElement('section');
  el.className = 'screen';
  const root = stacks[destination].length === 0;
  el.hidden = destination !== tab;
  el.innerHTML = `${root ? '' : `<div class="topbar"><button class="back" data-back aria-label="Back">${icon('back')}</button><span class="topbar-title"></span></div>`}<div class="body"></div>`;
  if (!root) {
    el.classList.add('enter');
    if (window.VIDEO_ONLY && (stillMotion() || destination !== tab)) el.classList.add('entered');
    // the page it opens over stays in sight until it has arrived (it used to vanish at once, so black flashed through)
    const under = window.VIDEO_ONLY && !el.classList.contains('entered') && stacks[destination][stacks[destination].length - 1].el;
    if (under) { under.classList.add('under-enter'); setTimeout(() => under.classList.remove('under-enter'), 260); }
  }
  const below = !root && window.VIDEO_ONLY && destination === tab && stacks[destination][stacks[destination].length - 1].el;
  if (!root) hideHeaderOnScroll(el, $('.topbar', el));
  // the slide-in plays once: not again when the screen is shown after going back (or peeks during a back swipe)
  if (!root) el.addEventListener('animationend', e => { if (e.target === el) el.classList.add('entered'); });
  // The bar's title fades in as the big title scrolls away.
  el.addEventListener('scroll', () => el.classList.toggle('scrolled', el.scrollTop > 150), { passive: true });
  $('#screens').append(el);
  stacks[destination].push({ el, screen });
  screen(el.querySelector('.body'), title => { const t = $('.topbar-title', el); if (t) t.textContent = title; });
  if (destination === tab) show();
  if (below && window.signalMoves) signalMoves.open(below, el, kind);
}
function back(animated = false) {
  const stack = stacks[tab];
  if (stack.length <= 1) return;
  const { el } = stack.pop();
  if (animated && window.VIDEO_ONLY && !stillMotion() && el.animate && !el.classList.contains('watch-screen')) {
    const from = getComputedStyle(el), transform = from.transform, opacity = from.opacity;
    el.inert = true;
    el.setAttribute('aria-hidden', 'true');
    el.classList.add('entered');
    el.dataset.departing = '';
    el.animate([{ transform, opacity }, { transform: 'translateX(28%)', opacity: 0 }], {
      duration: 220, easing: 'cubic-bezier(.2,.75,.2,1)', fill: 'forwards',
    }).finished.catch(() => {}).finally(() => el.remove());
    show();
    if (window.signalMoves) signalMoves.close(el, stack[stack.length - 1].el);
    return;
  }
  el.remove();
  show();
}
function switchTab(t) {
  if (t === 'create') { window.signalCreate && window.signalCreate(); return; }
  if (t === tab) { while (stacks[t].length > 1) stacks[t].pop().el.remove(); const top = stacks[t][0]; if (top) glideToTop(top.el); }
  document.querySelectorAll('[data-departing]').forEach(el => el.remove());
  const from = tab, was = stacks[tab][stacks[tab].length - 1];
  tab = t;
  if (!stacks[t].length) push(ROOTS[t]);
  else if (t === 'vyou' && stacks[t].length === 1) refreshVideoProfile();
  show();
  if (window.signalMoves && from !== t) signalMoves.tab(was && was.el, stacks[t][stacks[t].length - 1].el, from, t);
}
function go(kind, arg, title) {
  closePlayer();
  const screen = { artist: ArtistScreen, album: AlbumScreen, chart: id => ListScreen(title || 'Chart', () => call('playlistTracks', id)), playlist: PlaylistScreen,
    liked: () => ListScreen('Liked songs', () => call('likes')), recent: () => ListScreen('Recently played', () => call('recent', 60)), stats: () => StatsScreen,
    // the Video tab (video.js)
    watch: v => WatchScreen(v), vchannel: id => VChannelScreen(id), vresults: q => VResultsScreen(q), vhistory: () => VHistoryScreen,
    vplaylist: id => VSignedListScreen(id), vplist: id => VPlaylistScreen(id), vshow: ref => VShowScreen(ref), vsaved: () => VSavedScreen, vsettings: () => VSettingsScreen, vdiag: () => VDiagScreen, vstats: () => VStatsScreen, vcustom: () => window.VCustomScreen, vcpick: k => window.VCustomPickScreen(k), vnotifications: () => VSignedListScreen('FEnotifications'), vsuball: () => VSubAllScreen, vtopic: name => VTopicScreen(name), vplaylists: () => window.VPlaylistsScreen, vmylist: id => window.VMyListScreen(id) }[kind];
  if (screen) push(screen(arg), tab, kind);
}

// ---------------------------------------------------------------- screens
let homeFilter = 'all';   // all | music | mixes | news
function HomeScreen(body) {
  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const draw = (feed, recent) => {
    const quick = recent.slice(0, 6), quickKey = reg(recent);
    const spin = recent[0];
    lastRecent = recent;
    body.innerHTML = `<div class="mhead"><div class="head home-head"><div><small class="kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</small><h1 class="big">${greeting}</h1></div>
        <button class="icon-btn" data-refresh aria-label="Refresh">${icon('refresh')}</button></div>
      <div class="chips" id="home-chips">${[['all', 'All'], ['music', 'Music'], ['mixes', 'Mixes'], ['news', 'News']].map(([k, l]) => `<button class="chip ${homeFilter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div></div>
      ${quick.length ? `<div class="quick">${quick.map((t, i) => `<button class="q" data-play="${quickKey}:${i}"><span class="q-art">${img(t.art)}<i class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></i></span><span class="q-t">${esc(t.title)}</span></button>`).join('')}</div>` : ''}
      ${spin ? `<button class="spin-card ambient" ${ambient(spin.art)} data-play="${quickKey}:0"><span class="kicker">Pick up where you left off</span>
        <span class="sc-row">${img(spin.art, 'sc-art')}<span class="sc-meta"><b>${esc(spin.title)}</b><small>${esc(artistLine(spin))}</small></span><span class="sc-play">${icon('play')}</span></span></button>` : ''}
      ${recent.length > 6 ? shelf('Jump back in', trackCards(recent.slice(6)), 'music') : ''}
      ${feed ? feed.shelves.map(homeShelf).join('') : skeleton()}`;
    if (spin) tintEl($('.spin-card', body), spin.art);
    applyHomeFilter();
    $('[data-refresh]', body).onclick = () => { toast('Refreshing…'); call('homeFeedRefresh', true).then(f => draw(f, recent)).catch(e => toast(e.message)); };
    $('#home-chips', body).onclick = e => {
      const c = e.target.closest('[data-filter]'); if (!c) return;
      homeFilter = c.dataset.filter;
      body.querySelectorAll('#home-chips .chip').forEach(x => x.classList.toggle('on', x === c));
      applyHomeFilter();
    };
  };
  // Music = songs, albums, charts; Mixes = made-for-you; News = headlines. The quick grid and hero show on All.
  const applyHomeFilter = () => {
    body.querySelectorAll('.shelf, .news-block').forEach(s => { const k = s.dataset.kind; s.hidden = !(homeFilter === 'all' || (homeFilter === 'music' && (k === 'music')) || (homeFilter === 'mixes' && k === 'mixes') || (homeFilter === 'news' && k === 'news')); });
    body.querySelectorAll('.quick, .spin-card').forEach(s => { s.hidden = homeFilter !== 'all'; });
  };
  let lastRecent = [];
  const screen = body.closest('.screen');
  hideHeaderOnScroll(screen, '.mhead');
  pullToRefresh(screen, body, async () => {
    try { const [recent, feed] = await Promise.all([call('recent', 18).catch(() => lastRecent), call('homeFeedRefresh', true)]); draw(feed, recent); } catch (e) { toast(e.message); }
  });
  load(body, async () => {
    const recent = await call('recent', 18).catch(() => []);
    const cached = await call('homeFeedCached').catch(() => null);
    draw(cached, recent);
    try { draw(await call('homeFeedRefresh', false), recent); } catch (e) { if (!cached) throw e; }
  });
}
function homeShelf(s) {
  const items = s.items || [];
  if (s.kind === 'tracks') return shelf(s.title, trackCards(items), 'music');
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
    <form class="searchbox" autocomplete="off">${icon('search')}<input type="search" placeholder="Songs, artists, albums" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"></form>
    <div class="chips" id="cat-chips">${[['all', 'All'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums']].map(([k, l]) => `<button class="chip ${k === 'all' ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}</div></div>
    <div class="sugg chips wrap"></div><div class="results"></div>`;
  const form = $('form', body), input = $('input', body), out = $('.results', body), sugg = $('.sugg', body);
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
  const suggest = async q => {
    const list = await call('suggest', q).catch(() => []);
    if (input.value.trim() !== q) return;
    sugg.innerHTML = list.filter(x => x.toLowerCase() !== q.toLowerCase()).slice(0, 5).map(x => `<button class="chip sg" data-q="${esc(x)}">${icon('search')}${esc(x)}</button>`).join('');
  };
  // Enter: the typing timer would otherwise run the same search again right after this one
  form.onsubmit = e => { e.preventDefault(); clearTimeout(typing); input.blur(); run(input.value); };
  input.oninput = () => {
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
  sugg.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) { clearTimeout(typing); input.value = b.dataset.q; input.blur(); run(b.dataset.q); } });
  hideHeaderOnScroll(body.closest('.screen'), '.mhead');
  showRecent();
}

let libFilter = 'all', libGrid = false, libSort = 'recent';   // all | playlists | artists | albums
function LibraryScreen(body) {
  const draw = async () => {
    await refreshLibrary();
    const [artists, albums] = await Promise.all([call('libraryArtists').catch(() => []), call('libraryAlbums').catch(() => [])]);
    // Every kind of thing in the library as one list: { kind, title, sub, art, attrs, round }
    const items = [
      { kind: 'playlists', title: 'Liked songs', sub: `Playlist · ${plural(liked.size, 'song')}`, icon: 'heartOn', attrs: 'data-go="liked"', pin: 1 },
      { kind: 'playlists', title: 'Recently played', sub: 'Playlist · automatic', icon: 'clock', attrs: 'data-go="recent"', pin: 1 },
      ...playlists.map(p => { const html = plArt(p); return { kind: 'playlists', title: p.name, sub: `Playlist · ${plural(p.count, 'song')}`, html, icon: html ? null : 'queue', attrs: `data-go="playlist" data-arg="${p.id}"` }; }),
      ...artists.map(a => ({ kind: 'artists', title: a.name, sub: 'Artist', art: a.art, round: true, attrs: `data-go="artist" data-arg="${esc(a.id)}"` })),
      ...albums.map(a => ({ kind: 'albums', title: a.title, sub: `Album · ${a.artist || ''}`, art: a.art, attrs: `data-go="album" data-arg="${esc(a.id)}"` })),
    ];
    let shown = items.filter(x => libFilter === 'all' || x.kind === libFilter);
    if (libSort === 'az') shown = [...shown].sort((a, b) => (b.pin || 0) - (a.pin || 0) || a.title.localeCompare(b.title));
    const tile = x => `<span class="lib-art ${x.round ? 'round' : ''} ${x.icon ? 'glyph' : ''} ${x.html ? 'pl' : ''}">${x.html || (x.icon ? icon(x.icon) : img(x.art))}</span>`;
    body.innerHTML = `<div class="mhead"><div class="head"><h1 class="big">Your library</h1>
        <span class="head-btns"><button class="icon-btn" data-stats aria-label="Stats">${icon('stats')}</button><button class="icon-btn" data-new aria-label="Create">${icon('plus')}</button></span></div>
      <div class="chips" id="lib-chips">${[['all', 'All'], ['playlists', 'Playlists'], ['artists', 'Artists'], ['albums', 'Albums']].map(([k, l]) => `<button class="chip ${libFilter === k ? 'on' : ''}" data-lf="${k}">${l}</button>`).join('')}</div>
      <div class="lib-bar"><button data-sort>${icon('sort')}<span>${libSort === 'az' ? 'A–Z' : 'Recent'}</span></button><button data-grid aria-label="Switch layout">${icon(libGrid ? 'list' : 'grid')}</button></div></div>
      <div class="lib-list ${libGrid ? 'grid' : ''}">${shown.map(x => `<button class="lib" ${x.attrs}>${tile(x)}<span class="lib-t"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></button>`).join('') || '<p class="hint">Nothing here yet.</p>'}</div>
      ${pcPanel(await call('pcStatus'))}
      <button class="btn wide timings-btn" data-timings>Playback timings</button>`;
    $('#lib-chips', body).onclick = e => { const c = e.target.closest('[data-lf]'); if (c) { libFilter = c.dataset.lf; draw(); } };
    $('[data-sort]', body).onclick = () => { libSort = libSort === 'az' ? 'recent' : 'az'; draw(); };
    $('[data-grid]', body).onclick = () => { libGrid = !libGrid; draw(); };
    $('[data-stats]', body).onclick = () => go('stats');
    // The + sheet, like the desktop's New menu.
    $('[data-new]', body).onclick = () => sheet('<div class="sheet-title">Create</div>', [
      ['Playlist · build your own list of songs', 'playlist'],
      ...(current() ? [['Radio · similar songs to what\'s playing', 'radio']] : [])], async act => {
      if (act === 'playlist') { const name = await ask('New playlist', ''); if (name) { await call('createPlaylist', name).catch(e => toast(e.message)); draw(); } }
      if (act === 'radio' && current()) send('radio', { track: current() });
    });
    pcActions(body, draw);
    $('[data-timings]', body).onclick = () => (NATIVE ? send('playbackTimings') : toast('Measured in the iPhone app'));
  };
  const screen = body.closest('.screen');
  hideHeaderOnScroll(screen, '.mhead');
  pullToRefresh(screen, body, () => draw().catch(e => toast(e.message)));
  load(body, draw);
  libraryRedraw = () => load(body, draw);
}
let libraryRedraw = null;
window.addEventListener('orbit-synced', () => { refreshLibrary(); if (libraryRedraw && $('#tabs [data-tab="library"].on')) libraryRedraw(); });
// The optional PC link (Library, at the bottom): Orbit on the PC (Settings › iPhone) shows its address and code.
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const pcPanel = st => (st.linked
  ? `<div class="pc"><span>Synced with your PC</span><code>${esc(st.host)}</code></div>
     <p class="hint pc-note">${st.error ? `Last try: ${esc(st.error)}` : st.lastSync ? `Likes, playlists and plays synced ${ago(st.lastSync)}.` : 'Not synced yet.'} Works without it.</p>
     <div class="pc-btns"><button class="btn" data-sync>Sync now</button><button class="btn danger" data-unlink>Unlink</button></div>`
  : `<div class="pc"><span>Your PC</span><code>not linked</code></div>
     <p class="hint pc-note">Optional. Link Orbit on your PC to share likes, playlists and stats. Everything else works without it.</p>
     <button class="btn wide" data-link>Link a PC</button>`);
function pcActions(body, redraw) {
  const on = (sel, fn) => { const b = $(sel, body); if (b) b.onclick = fn; };
  on('[data-sync]', async () => { toast('Syncing…'); const st = await call('syncNow').catch(e => ({ error: e.message })); toast(st.error ? st.error : 'Synced'); refreshLibrary(); redraw(); });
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
      const art = safeImg(p.cover) || (p.arts || [])[0] || (p.tracks.find(t => safeImg(t.art)) || {}).art;
      const redraw = () => load(body, draw);
      body.innerHTML = `<div class="hero flat ambient" ${ambient(art)}><button class="icon-btn hero-more" data-pl-menu aria-label="Playlist options">${icon('more')}</button>
          <button class="pl-hero-art" data-pl-cover aria-label="Playlist cover">${plArt(p) || `<span class="pl-empty">${icon('queue')}</span>`}</button>
          <span class="kicker">Playlist · ${plural(p.tracks.length, 'song')}</span><h1 class="title left">${esc(p.name)}</h1>${p.tracks.length ? playButtons(p.tracks) : ''}</div>
        ${p.tracks.length ? tlist(p.tracks, { playlistId: id, refresh: () => load(body, draw), redraw: () => draw().catch(e => toast(e.message)) }, { grip: true }) : '<p class="hint">No songs yet. Use ⋯ › Add to playlist on any song.</p>'}`;
      tintEl($('.hero', body), art);
      $('[data-pl-cover]', body).onclick = () => playlistCoverMenu(p, redraw);
      $('[data-pl-menu]', body).onclick = () => sheet(`<div class="sheet-title">${esc(p.name)}</div>`, [['Rename', 'rename'], ['Change cover…', 'cover'], ...(p.cover ? [['Use automatic cover', 'auto']] : []), ['Delete playlist', 'delete', 'danger']], async act => {
        if (act === 'cover') playlistCoverMenu(p, redraw);
        if (act === 'auto') setPlaylistCover(p.id, null, redraw);
        if (act === 'rename') { const name = await ask('Rename playlist', p.name); if (name) { await call('renamePlaylist', id, name).catch(e => toast(e.message)); load(body, draw); } }
        if (act === 'delete' && await confirmBox('Delete this playlist?', 'The songs stay in your library.', 'Delete')) { await call('deletePlaylist', id).catch(e => toast(e.message)); back(); if (libraryRedraw) libraryRedraw(); }
      });
    };
    load(body, draw);
  };
}

// A playlist's cover: a photo (shrunk to a 600 px JPEG square here, so the library stays small), one of its songs'
// covers, or back to automatic. Choosing your own turns the automatic collage off for that playlist until you go back.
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
// The photo picker (iOS hands the page a JPEG); centre-cropped to a square. Runs inside the tap, as iOS requires.
function pickCoverPhoto(id, done) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*'; input.hidden = true;
  document.body.append(input);
  input.onchange = () => {
    const f = input.files && input.files[0];
    input.remove();
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const im = new Image();
      im.onload = () => {
        const S = 600, side = Math.min(im.naturalWidth, im.naturalHeight), c = document.createElement('canvas');
        c.width = c.height = S;
        c.getContext('2d').drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, 0, 0, S, S);
        setPlaylistCover(id, c.toDataURL('image/jpeg', 0.85), done);
      };
      im.onerror = () => toast("That picture couldn't be opened.");
      im.src = reader.result;
    };
    reader.onerror = () => toast("That picture couldn't be opened.");
    reader.readAsDataURL(f);
  };
  input.click();
}

// Playback timings (Library): how long each song took from your tap to sound, measured by the player on this phone
// (Player.swift keeps the last 80). "Copy" puts them on the clipboard as JSON, to share for analysis.
window.orbitPlaybackTimings = list => {
  list = Array.isArray(list) ? list : [];
  const played = list.filter(t => t.outcome === 'playing' && t.playingMs != null);
  const rank = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]; };
  const sec = ms => (ms == null ? '–' : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`);
  const VIA = { warm: 'Opened ahead', net: 'Fetched on tap', retry: 'After a retry' };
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
  const tick = h => { const t = h / 24 * Math.PI * 2 - Math.PI / 2; return `<text class="dl" x="${c + (r1 + 13) * Math.cos(t)}" y="${c + (r1 + 13) * Math.sin(t) + 3}">${label(h)}</text>`; };
  return `<svg viewBox="-12 -12 ${S + 24} ${S + 24}" class="dial" role="img" aria-label="Plays by hour of the day">${byHour.map(wedge).join('')}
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

const ROOTS = { home: HomeScreen, search: SearchScreen, video: b => VideoScreen(b), library: LibraryScreen,
  vshorts: b => VShortsScreen(b), vsubs: b => VSubsScreen(b), vyou: b => VYouScreen(b) };

// ---------------------------------------------------------------- song menu, sheets, prompts
function songMenu(ref) {
  const r = fromRef(ref); if (!r || !r.track) return;
  const t = r.track, artist = (t.artists || []).find(a => a && a.id);
  const items = [['Play next', 'next'], ['Add to queue', 'queue'], [liked.has(t.id) ? 'Remove from Liked songs' : 'Like', 'like'],
    ...(playlists.length ? [['Add to playlist…', 'addto']] : []), ['Song radio', 'radio'],
    ...(artist ? [['Go to artist', 'artist']] : []), ...(t.albumId ? [['Go to album', 'album']] : []),
    ...(r.ctx.query ? [['Not this version', 'wrong']] : []),
    ...(r.ctx.playlistId ? [...(r.i > 0 ? [['Move up', 'up']] : []), ...(r.i < r.tracks.length - 1 ? [['Move down', 'down']] : []), ['Remove from this playlist', 'remove', 'danger']] : [])];
  sheet(`<div class="sheet-head">${img(t.art)}<span><b>${esc(t.title)}</b><small>${esc(artistLine(t))}</small></span></div>`, items, async act => {
    if (act === 'next') { send('playNext', { track: t }); toast('Playing next'); }
    if (act === 'queue') { send('addToQueue', { track: t }); toast('Added to queue'); }
    if (act === 'like') toggleLike(t);
    if (act === 'radio') send('radio', { track: t });
    if (act === 'artist') go('artist', artist.id);
    if (act === 'album') go('album', t.albumId);
    if (act === 'addto') sheet('<div class="sheet-title">Add to playlist</div>', playlists.map(p => [p.name, String(p.id)]), async pid => {
      if (!pid) return;
      try { await call('addToPlaylist', +pid, t); toast(`Added to ${playlists.find(p => String(p.id) === pid).name}`); refreshLibrary(); } catch (e) { toast(e.message); }
    });
    if (act === 'wrong') {
      call('searchWrong', r.ctx.query, t.id, true).catch(() => {});
      toast(`Shown lower for “${r.ctx.query}”`, 'Undo', () => call('searchWrong', r.ctx.query, t.id, false).catch(() => {}));
    }
    if (act === 'up' || act === 'down') { try { await call('movePlaylistTrack', r.ctx.playlistId, r.i, r.i + (act === 'up' ? -1 : 1)); (r.ctx.redraw || r.ctx.refresh)(); } catch (e) { toast(e.message); } }
    if (act === 'remove') { try { await call('removeFromPlaylist', r.ctx.playlistId, t.id); r.ctx.refresh && r.ctx.refresh(); refreshLibrary(); } catch (e) { toast(e.message); } }
  });
}

// An iOS-style action sheet: a list of [label, key, style] and Cancel.
// onPick gets the chosen key, or '' for Cancel / a tap outside.
// The sheet goes down the way it came up, and only then is it hidden (unless another one opened meanwhile).
function closeSheet(mine) {
  const el = $('#sheet');
  el.classList.remove('open');
  const hide = () => { if (sheetSeq === mine) el.hidden = true; };
  if (stillMotion()) return hide();
  requestAnimationFrame(() => {
    if (sheetSeq !== mine) return;
    const card = $('.sheet-card, .dialog', el);
    const animations = [...(el.getAnimations?.() || []), ...(card?.getAnimations?.() || [])];
    Promise.allSettled(animations.map(animation => animation.finished)).then(hide);
  });
}
let sheetSeq = 0;
function sheet(headHtml, items, onPick, cls = '') {
  const el = $('#sheet'), mine = ++sheetSeq;
  el.innerHTML = `<div class="sheet-card ${cls}">${headHtml}${items.map(([label, key, style]) => `<button class="sheet-item ${style || ''}" data-key="${esc(key)}">${esc(label)}</button>`).join('')}${cls === 'vmenu' ? '' : '<button class="sheet-item cancel" data-key="">Cancel</button>'}</div>`;
  const fromHidden = el.hidden;
  el.hidden = false;
  if (fromHidden && !stillMotion()) void el.offsetHeight;
  el.classList.add('open');
  el.onclick = e => {
    if (sheetSeq !== mine || !el.classList.contains('open')) return;
    const b = e.target.closest('[data-key]');
    if (!b && e.target !== el) return;
    closeSheet(mine);
    onPick(b ? b.dataset.key : '');
  };
}
// Text and confirm boxes drawn in the page (a web view inside an app shows no browser prompt() or confirm()).
function ask(title, value) {
  return new Promise(resolve => {
    const el = $('#sheet'), mine = ++sheetSeq;
    el.innerHTML = `<form class="dialog"><b>${esc(title)}</b><input value="${esc(value)}" maxlength="100" autocapitalize="sentences"><div><button type="button" class="btn" data-no>Cancel</button><button class="btn primary">Save</button></div></form>`;
    el.hidden = false;
    if (!stillMotion()) void el.offsetHeight;
    el.classList.add('open');
    let answered = false;
    const input = $('input', el), done = v => { if (answered) return; answered = true; input.blur(); closeSheet(mine); resolve(v); };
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

let npArtEnter = '';   // 'from-left' / 'from-right': the next cover slides in from that side (an artwork swipe, gestures.js)
let npView = 'art', seeking = false, lyricsLines = [], lyricsLine = -2;
const lyricsCache = new Map();   // track id -> lyrics (or null when there are none)
function openPlayer() { if (!current()) return; $('#player').classList.add('open'); drawPlayer(true); }
function closePlayer() { $('#player').classList.remove('open'); }
function drawPlayer(force) {
  const el = $('#player'), t = current();
  if (!el.classList.contains('open') && !force) return;
  if (!t) { closePlayer(); return; }
  if (!el.dataset.built) {
    el.dataset.built = '1';
    el.innerHTML = `<div class="np-top"><button data-cmd="close" aria-label="Close">${icon('down')}</button><span class="np-label">Now playing</span><button data-cmd="np-more" aria-label="More">${icon('more')}</button></div>
      <div class="np-stage"></div>
      <div class="np-info"><span><b class="np-t"></b><small class="np-a"></small></span><button class="np-like" data-cmd="like" aria-label="Like"></button></div>
      <input class="np-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
      <div class="np-times"><span class="np-pos"></span><span class="np-msg"></span><span class="np-dur"></span></div>
      <div class="np-ctl"><button data-cmd="shuffle" class="np-shuffle" aria-label="Shuffle">${icon('shuffle')}</button><button data-cmd="previous" aria-label="Previous">${icon('prev')}</button>
        <button data-cmd="toggle" class="np-play" aria-label="Play or pause"></button><button data-cmd="next" aria-label="Next">${icon('next')}</button><button data-cmd="repeat" class="np-repeat" aria-label="Repeat"></button></div>
      <div class="np-views"><button data-view="lyrics">${icon('mic')}<span>Lyrics</span></button><button data-view="queue">${icon('queue')}<span>Queue</span></button><button data-cmd="stage">${icon('wave')}<span>Stage</span></button></div>`;
    const seek = $('.np-seek', el);
    seek.oninput = () => { seeking = true; $('.np-pos', el).textContent = clock(seek.value / 1000 * P.duration); };
    seek.onchange = () => { seeking = false; send('seek', { seconds: seek.value / 1000 * P.duration }); };
    el.addEventListener('click', e => { const v = e.target.closest('[data-view]'); if (v) { npView = npView === v.dataset.view ? 'art' : v.dataset.view; el.dataset.track = ''; drawPlayer(); } });
  }
  const key = `${t.id}|${npView}|${P.queue.length}|${P.index}|${npView === 'queue' ? P.queue.slice(P.index + 1).map(x => x.id).join(',') : ''}`;
  const changed = el.dataset.track !== key;
  if (changed) {
    el.dataset.track = key;
    el.style.setProperty('--art', safeImg(t.art) ? `url("${safeImg(t.art)}")` : 'none');
    $('.np-t', el).textContent = t.title;
    if (window.stageMeta) window.stageMeta();
    $('.np-a', el).textContent = artistLine(t);
    const stage = $('.np-stage', el);
    if (npView === 'queue') {
      const up = P.queue.map((x, i) => [x, i]).slice(P.index + 1);
      const k = reg(P.queue), kept = $('.np-list', stage) ? $('.np-list', stage).scrollTop : 0;
      stage.innerHTML = `<div class="np-list"><h3>Now playing</h3>${trow(t, k, P.index)}${up.length ? `<h3>Up next</h3>${up.map(([x, i]) => trow(x, k, i, { qi: i })).join('')}` : '<p class="hint">Nothing queued. Songs like this one play next.</p>'}</div>`;
      $('.np-list', stage).scrollTop = kept;
    } else if (npView === 'lyrics') {
      stage.innerHTML = `<div class="np-lyrics">${spinner}</div>`;
      loadLyrics(t);
    } else {
      stage.innerHTML = `<div class="np-art">${img(t.art)}</div><div class="np-signal" aria-hidden="true">${Array.from({ length: 36 }, (_, i) => `<i style="--d:${((i * 37) % 11) * -90}ms;--s:${520 + (i * 53) % 460}ms;--m:${28 + (i * 29) % 58}%"></i>`).join('')}</div>`;
      if (npArtEnter) { $('.np-art', stage).classList.add(npArtEnter); npArtEnter = ''; }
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

// Karaoke in the full player: synced lyrics follow the song; tap a line to jump there.
async function loadLyrics(t) {
  lyricsLines = []; lyricsLine = -2;
  let ly = null, failed = false;
  if (lyricsCache.has(t.id)) ly = lyricsCache.get(t.id);
  else {
    try { ly = await call('lyrics', t); lyricsCache.set(t.id, ly); } catch { failed = true; }
  }
  const box = $('.np-lyrics');
  if (!box || !current() || current().id !== t.id || npView !== 'lyrics') return;
  lyricsLines = ly && ly.synced.length ? ly.synced : [];
  if (failed) box.innerHTML = '<p class="hint">Couldn\'t reach the lyrics service.</p>';
  else if (!ly) box.innerHTML = '<p class="hint">No lyrics found for this song.</p>';
  else if (ly.synced.length) box.innerHTML = ly.synced.map((l, k) => `<p class="ly" data-k="${k}">${l.text ? esc(l.text) : '♪'}</p>`).join('');
  else box.innerHTML = ly.plain.map(l => `<p class="ly plain">${esc(l) || '&nbsp;'}</p>`).join('') + '<p class="hint">Not synced to the song.</p>';
  box.onclick = e => { const p = e.target.closest('.ly[data-k]'); if (p) send('seek', { seconds: lyricsLines[+p.dataset.k].t }); };
  lightLyric();
}
function lightLyric() {
  if (!lyricsLines.length) return;
  let i = -1;
  while (i + 1 < lyricsLines.length && lyricsLines[i + 1].t <= P.position + 0.25) i++;
  if (i === lyricsLine) return;
  lyricsLine = i;
  const box = $('.np-lyrics'); if (!box) return;
  box.querySelectorAll('.ly').forEach((p, k) => { p.classList.toggle('past', k < i); p.classList.toggle('now', k === i); });
  const p = box.querySelector(`.ly[data-k="${i}"]`);
  if (p) box.scrollTo({ top: p.offsetTop - box.clientHeight / 2 + p.clientHeight / 2, behavior: 'smooth' });
}

// ---------------------------------------------------------------- taps
document.addEventListener('click', e => {
  const el = e.target.closest('[data-back],[data-play],[data-menu],[data-go],[data-tab],[data-cmd],[data-link],[data-shuffle],[data-radio],[data-remove]');
  if (!el) return;
  const d = el.dataset;
  if (d.back !== undefined) return back(true);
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
    if (d.cmd === 'close') return closePlayer();
    if (d.cmd === 'stage') return window.openStage && window.openStage();
    if (d.cmd === 'like') return current() && toggleLike(current());
    if (d.cmd === 'np-more') { const k = reg([current()]); return songMenu(`${k}:0`); }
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
  // The standalone video app (Signal: ios/sync-web.js adds mode.js, which sets window.VIDEO_ONLY) shows only the Video tab.
  if (window.VIDEO_ONLY) {
    document.documentElement.classList.add('video-only');
    $('#tabs').innerHTML = [['video', 'Home', 'home'], ['vshorts', 'Shorts', 'shorts'], ['create', 'Create', 'plus'], ['vyou', 'You', 'person']]
      .map(([k, label, glyph]) => `<button data-tab="${k}" aria-label="${label}">${icon(glyph)}</button>`).join('');
    switchTab('video');
    push(ROOTS.vyou, 'vyou');
  }
  else {
    $('#tabs').innerHTML = [['home', 'Home'], ['search', 'Search'], ['video', 'Video'], ['library', 'Library']].map(([k, l]) => `<button data-tab="${k}">${icon(k)}<span>${l}</span></button>`).join('');
    switchTab('home');
  }
  refreshLibrary();
  if (NATIVE) send('ready');
}
// video.js is loaded after this file. Signal opens the Video screen immediately, so
// wait until all deferred page scripts have defined their screens before navigating.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
