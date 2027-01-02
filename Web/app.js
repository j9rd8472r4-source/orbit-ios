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
// Orbit 4.4: no document-wide touchmove listener any more (a non-passive one makes every scroll wait for the page).
// Pinch zoom is off natively (WebShell) and by touch-action: pan-y on the page.

const params = new URLSearchParams(location.search);
const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit);
const PREVIEW = params.has('preview');

// ---------------------------------------------------------------- helpers
const $ = (s, root = document) => root.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
const artistLine = t => (t.artists || []).map(a => a && a.name).filter(Boolean).join(', ');
// The same names as buttons: a tap on one opens that artist, whoever else is on the song. They are spans, because most of
// them sit inside a song's own button. A name that came without its page (data-artist-name) is looked up when tapped.
// in lists the names are only text, so a tap anywhere on a row belongs to the row (Go to artist is in every song's menu)
const artistNames = t => esc((t.artists || []).filter(a => a && a.name).map(a => a.name).join(', '));
const artistLinks = t => (t.artists || []).filter(a => a && a.name).map(a => `<span class="al" role="link" ${a.id ? `data-artist-id="${esc(a.id)}"` : `data-artist-name="${esc(a.name)}"`}>${esc(a.name)}</span>`).join(', ');
const clock = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// Orbit 4.2: list and card pictures use a 300 px copy of an album cover (a 1200 px cover decoded for a 44 px row made
// scrolling stutter); the big headers (eager) keep the full size.
const smallArt = u => String(u || '').replace(/\/1200x1200bb\./, '/300x300bb.');
// Orbit 4.4: the biggest version of a picture the host serves (Google and Apple size their pictures in the URL)
const bigArt = u => String(u || '').replace(/=w\d+-h\d+[^/?#]*$/, '=w1200-h1200-l90-rj').replace(/=s\d+[^/?#]*$/, '=s1200').replace(/\/(\d{2,4})x(\d{2,4})(bb|cc|sr)?\.(jpg|png|webp)$/, '/1200x1200$3.$4');
const img = (url, cls = '', eager = false) => (safeImg(url) ? `<img src="${esc(eager ? safeImg(url) : smallArt(safeImg(url)))}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" class="${cls}">` : `<div class="noimg ${cls}"></div>`);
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
  follow: '<circle cx="10" cy="8" r="3.6"/><path d="M3.5 19.5c.6-3.6 3.3-5.6 6.5-5.6 1.4 0 2.7.4 3.8 1.1M18 13.5v6M15 16.5h6"/>',
  following: '<circle cx="10" cy="8" r="3.6"/><path d="M3.5 19.5c.6-3.6 3.3-5.6 6.5-5.6 1.4 0 2.7.4 3.8 1.1M15 17l2 2 4-4.2"/>',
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
  airplay: '<path d="M6.5 17H4.5a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1h-2"/><path d="m12 14.5 5 6H7z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  disc: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.4"/>',
  eyeOff: '<path d="m3.5 3.5 17 17M10.4 6.2A9 9 0 0 1 12 6c5 0 8.5 6 8.5 6a16 16 0 0 1-2.6 3.3M6.6 7.7C4.6 9.3 3.5 12 3.5 12s3.5 6 8.5 6a8.3 8.3 0 0 0 3.8-.9"/>',
  playNext: '<path d="M4 6h10M4 11h10M4 16h6"/><path d="m15.5 13 5 3.3-5 3.2z" fill="currentColor"/>',
  swap: '<path d="M4 8.5h14l-3.5-3.5M20 15.5H6l3.5 3.5"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="4" width="7" height="7" rx="1.2"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  grip: '<path d="M7 9h10M7 12h10M7 15h10"/>',
  flipIcon: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  wifi: '<path d="M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0"/><circle cx="12" cy="19" r="1" fill="currentColor"/>',
};
const icon = n => (OrbitTerm.iconOf(n) ? OrbitTerm.px(OrbitTerm.iconOf(n)) : `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`);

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
  el.classList.remove('run'); void el.offsetWidth; el.style.setProperty('--t', `${action ? 4500 : 2600}ms`); el.classList.add('run');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, action ? 4500 : 2600);
}

// ---------------------------------------------------------------- player
// State (the same shape the iPhone app pushes): queue, index, playing, loading, position, duration, shuffle, repeat, error.
let P = { queue: [], index: -1, playing: false, loading: false, position: 0, duration: 0, shuffle: false, repeat: 'off', error: null };
// 3.0.2: a new song's player (and its slab, cover and back) is built while the player is closed, a moment after the
// song changes, so tapping the mini player only slides it up.
let prebuiltFor = null, prefetchedFor = null;
// Orbit Lab: the song's clock between the app's updates (lyric theatre, nightstand): the last position plus the time since,
// while playing. Reset by every update that carries a position.
let posAt = performance.now();
function songClock() {
  const run = P.playing && !P.loading ? (performance.now() - posAt) / 1000 : 0;
  return Math.max(0, Math.min(P.duration || Infinity, (P.position || 0) + Math.min(run, 5)));
}
// Lyrics run this far ahead of the song's clock: reading a line takes a moment, so one shown exactly on its timestamp
// already feels late. Every lyric view uses lyricClock() (the Lyrics view, pop-up lyrics, the nightstand).
const LYRIC_LEAD = 0.25;
function lyricClock() { return songClock() + LYRIC_LEAD; }
function setPlayer(patch) {
  if (patch && 'position' in patch) posAt = performance.now();
  P = { ...P, ...patch }; if (patch && patch.queue && window.OrbitMeta) window.OrbitMeta.fix(P.queue); syncSeam(); drawMini(); drawPlayer(); markPlaying(); syncArtistPlay(); syncAlbumPlay(); OrbitTerm.sync(); if (window.stageSync) window.stageSync();
  const t = current();
  if (t && t.id !== prebuiltFor && !$('#player').classList.contains('open')) {
    prebuiltFor = t.id;
    setTimeout(() => { if (current() && current().id === t.id && !$('#player').classList.contains('open')) { drawPlayer(true); if (window.OrbitScenes && window.OrbitScenes.warm) setTimeout(() => window.OrbitScenes.warm(), 120); } }, 300);
  }
  if (t && t.id !== prefetchedFor) {   // the next songs' liner notes (awards) are looked up while this one plays
    prefetchedFor = t.id;
    // Orbit 4.2: the artist page of the song playing is fetched ahead, so opening it from the player is instant
    const ar = (t.artists || []).find(x => x && x.id);
    setTimeout(() => { if (!current() || current().id !== t.id) return; if (NATIVE && window.OrbitLab && OrbitLab.get('lockStyle') !== 'off') ensureLyrics(t).then(ly => { if (current() && current().id === t.id) lockLyrics(t, ly); }).catch(() => {}); if (ar) call('artist', ar.id).catch(() => {}); if (ar && ar.name && window.OrbitMeta) window.OrbitMeta.artistInfo(ar.name).catch(() => {}); }, 2500);
    if (window.OrbitMonolith && window.OrbitMonolith.prefetch) window.OrbitMonolith.prefetch(P.queue.slice(P.index + 1, P.index + 3));
  }
  // Orbit 4.3: once this song is really playing (8 s in), the next one's identity is made ready so its start looks
  // right at once: official cover (meta.js), the cover decoded, its colour and "Fits the song" choice, and its lyrics
  // (which also go to the Lock Screen the moment it starts). No audio: there is never a second player.
  if (t && P.playing && !P.loading && (P.position || 0) > 8 && t.id !== nextPreparedFor) {
    nextPreparedFor = t.id;
    const n = P.queue[P.index + 1];
    if (n && n.id) {
      if (window.OrbitMeta) window.OrbitMeta.fix([n]);
      setTimeout(() => {
        const nn = P.queue[P.index + 1]; if (!nn || nn.id !== n.id) return;
        const u = safeImg(nn.art); if (u) { const im = new Image(); im.decoding = 'async'; im.src = u; }
        if (window.OrbitLab && window.OrbitLab.prepare) window.OrbitLab.prepare(nn);
        ensureLyrics(nn).catch(() => {});
      }, 1500);
    }
  }
}
let nextPreparedFor = '';
// Orbit 3.0: --seam on the whole page is the playing song's cover colour, clamped like the slab's seam (saturation at
// least 55%, lightness 50 to 70%; Orbit red #ff3b2a without one). It cross-fades (app.css @property --seam). Only the
// slab reacts to the beat; the page's --seam is steady (seek bar, play ring, the pill's progress line).
let seamFor;
function seamHex(c) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); if (!m) return '#ff3b2a';
  const [r, g, b] = [m[1], m[2], m[3]].map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let l = (mx + mn) / 2, h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  let sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0; sat = Math.max(0.55, Math.min(1, sat)); l = Math.min(0.7, Math.max(0.5, l));
  return `hsl(${Math.round((h * 60 + 360) % 360)} ${Math.round(sat * 100)}% ${Math.round(l * 100)}%)`;
}
function syncSeam() {
  const t = current(), id = t ? t.id : null;
  if (id === seamFor) return; seamFor = id;
  if (!t) return;
  tintOf(t.art).then(c => {
    if (!current() || current().id !== id) return;
    document.documentElement.style.setProperty('--seam', seamHex(c));
    if (window.OrbitMonolith) window.OrbitMonolith.setColour(c);
  });
}
// The buttons answer in the same moment: the page shows what a tap will do (send, below) and the phone's own word follows. For a
// third of a second an older word from before the tap is held back, so nothing flickers; after that the phone is always right.
let told = null;
function tell() { const s = told && told.last; if (told) clearTimeout(told.timer); told = null; if (s) setPlayer(s); }
window.orbitState = s => {
  if (!told) return setPlayer(s);
  const { queue, ...rest } = s; told.last = { ...told.last, ...rest, ...(queue ? { queue } : {}) }; if (told.same(s)) tell();
};
function foretell(patch, same) { if (told) { clearTimeout(told.timer); told = null; } setPlayer(patch); told = { same, last: null, timer: setTimeout(tell, 350) }; }
function ahead(cmd, d) {
  const n = P.queue.length, to = (i, tracks) => { const t = (tracks || P.queue)[i]; if (t) foretell({ ...(tracks ? { queue: tracks } : {}), index: i, loading: true, error: null, position: 0, duration: t.duration || 0 }, s => s.index === i && (tracks ? !!s.queue || s.loading : true)); };
  if (cmd === 'play') to(d.index || 0, d.tracks); else if (cmd === 'jump') to(d.index); else if (cmd === 'next') { if (P.index + 1 < n) to(P.index + 1); }
  else if (cmd === 'previous') { if (songClock() <= 3 && P.index > 0) to(P.index - 1); else setPlayer({ position: 0 }); }
  else if (cmd === 'toggle') { if (current() && !P.loading) { const on = !P.playing; foretell({ playing: on, position: songClock() }, s => s.playing === on || s.loading); } }
  else if (cmd === 'shuffle') { const on = !P.shuffle; foretell({ shuffle: on }, s => s.shuffle === on); }
  else if (cmd === 'repeat') { const r = { off: 'all', all: 'one', one: 'off' }[P.repeat]; foretell({ repeat: r }, s => s.repeat === r); }
}
/* Validated native PCM records arrive independently of playback and never
   restart the song or mutate its already visible slab. On a later visit,
   confidence-gated selection can use the saved reading. */
window.orbitVibe = reading => {
  if (!window.OrbitSlabs || !window.OrbitSlabs.takeReading(reading)) return;
  if (window.stageSync) window.stageSync();
};

const current = () => P.queue[P.index] || null;
// Where the music started from, for Now playing's "Playing from playlist / Name" (a list's ctx.from: [kind, name]).
let playingFrom = null;
// A small CSS Monolith (Home mixes, the queue, Stats): the cover in a metal frame, its seam in the cover's colour and a
// metal picked from the song (stable). No WebGL here; the pillars are drawn still.
const MONO_METALS = ['ti', 'an', 'si'];
function monoMini(t, w = 84, extra = '') {
  let h = 2166136261; for (const c of String((t && (t.id || t.title)) || '')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const metal = MONO_METALS[(h >>> 0) % 3], art = t && safeImg(t.art);
  // 4.4: with the Artwork cover (the default) these are plain rounded covers; the metal frames only go with the Monolith
  if (!window.OrbitLab || window.OrbitLab.get('object') !== 'monolith') return `<span class="mono flatart" style="--w:${w}px"${extra}>${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async">` : ''}</span>`;
  return `<span class="mono m-${metal}" style="--w:${w}px" data-tint-art="${esc(art)}"${extra}><span class="mono-cv">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async">` : ''}</span><span class="mono-pw">${'<i></i>'.repeat(12)}</span></span>`;
}
// Paint the seams of the mini slabs under root from their own covers.
function tintMonos(root) { root.querySelectorAll('.mono[data-tint-art]').forEach(m => { if (m.dataset.tintArt) tintOf(m.dataset.tintArt).then(c => { if (c && m.isConnected) m.style.setProperty('--seam', seamHex(c)); }); m.removeAttribute('data-tint-art'); }); }
// (the DJ is asked first when Next is pressed: at the second skip in a row he plays another set)
const send = NATIVE ? (cmd, data = {}) => { if (cmd === 'next' && window.OrbitDJ?.skip()) return; window.webkit.messageHandlers.orbit.postMessage({ cmd, ...data }); ahead(cmd, data); } : (cmd, data = {}) => (cmd === 'next' && window.OrbitDJ?.skip() ? null : webPlayer(cmd, data));
const play = (tracks, index = 0) => { if (tracks && tracks.length) { buzz('light'); send('play', { tracks, index }); } };
// Orbit 2.1 haptics: one short, quiet tap per deliberate action (WebShell.swift: light, medium, soft, rigid, selection,
// success, warning). Never two within 45 ms, so a burst of events feels like one.
let buzzAt = 0;
function buzz(style = 'light') {
  if (!NATIVE) return;
  const now = performance.now(); if (now - buzzAt < 45) return; buzzAt = now;
  send('haptic', { style });
}
// The buttons that answer with a tap everywhere: playing, skipping, liking, saving, switches and tabs. Opening a page, scrolling and
// the music itself never do. Runs after the button's own handler, whose tap wins.
const TAPS = [['[data-cmd="toggle"]', 'medium'], ['[data-cmd="like"],[data-like],[data-save]', 'medium'], ['[data-cmd="next"],[data-cmd="previous"]', 'light'], ['[data-shuffle],[data-dl-all]', 'light'], ['[data-cmd="shuffle"],[data-cmd="repeat"],[data-pane],[data-sw],[data-tab]', 'selection']];
window.addEventListener('click', e => { const t = e.isTrusted && e.target.closest && TAPS.find(x => e.target.closest(x[0])); if (t) buzz(t[1]); });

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
let offlineIds = new Set(), offlinePl = [], offlineFailed = {};
const refreshOffline = () => call('offlineState').then(st => { offlineIds = new Set(st.ids); offlinePl = st.playlists; offlineFailed = st.failed || {}; }).catch(() => {});
// How a downloaded playlist is doing, in words: only ever "Downloaded" when every song really is on the phone.
const downloadState = tracks => { const n = tracks.length, have = tracks.filter(t => offlineIds.has(t.id)).length, stuck = tracks.filter(t => !offlineIds.has(t.id) && offlineFailed[t.id]).length;
  return { all: have >= n, say: have >= n ? 'Downloaded' : stuck && stuck === n - have ? `${have} of ${n} on this phone. ${stuck} couldn't be downloaded yet` : `Downloading ${have} of ${n}` }; };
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
  try { (await call('toggleLike', t)) ? liked.add(t.id) : liked.delete(t.id); if (!$('#player').classList.contains('open')) toast(liked.has(t.id) ? 'Added to Liked songs' : 'Removed from Liked songs'); }   // 4.4: in Now playing the filled heart says it (the toast covered the controls)
  catch (e) { was ? liked.add(t.id) : liked.delete(t.id); toast(e.message); }
  drawPlayer();
}

// Lists of songs on screen, so a tap can play the whole list from that song.
const lists = new Map();
let listSeq = 0;
const reg = (tracks, ctx = {}) => { if (window.OrbitMeta && Array.isArray(tracks)) window.OrbitMeta.fix(tracks); const k = `l${++listSeq}`; lists.set(k, { tracks, ctx }); if (lists.size > 300) gcLists(); return k; };
// Orbit 4.3: lists no longer on screen are let go (4.2 kept every list ever drawn: memory grew all session).
function gcLists() {
  const live = new Set();
  document.querySelectorAll('[data-play], [data-menu], [data-shuffle], [data-radio]').forEach(el => {
    for (const v of [el.dataset.play, el.dataset.menu, el.dataset.shuffle, el.dataset.radio]) if (v) live.add(String(v).split(':')[0]);
  });
  const keepFrom = listSeq - 40;   // the newest few stay (a list can be registered just before it is drawn)
  for (const k of lists.keys()) if (!live.has(k) && +k.slice(1) < keepFrom) lists.delete(k);
}
const fromRef = ref => { const [k, i] = String(ref).split(':'); const l = lists.get(k); return l ? { ...l, i: +i, track: l.tracks[+i] } : null; };

// ---------------------------------------------------------------- building blocks
// opts: number (a track number instead of the cover), grip (a drag handle: editable playlists), qi (a queue row: its queue
// index, a remove button and a drag handle; gestures.js reorders by the handle)
// Orbit 3.0 options: hl (highlight the typed text in the title), rank (a chart's rank, display type), plays (a map of
// your plays: "You: N plays" under the title from 10 plays), len (the length in mono on the right).
const trow = (t, list, i, opts = {}) => {
  const plays = (opts.plays && opts.plays[t.id]) || 0, bare = opts.number;   // an album's rows leave out the cover and the artist: both are at the top of the page
  const sub = bare ? `${OrbitTerm.meter(plays, opts.top || plays)}${plays ? plural(plays, 'play') : 'Not played yet'}` : opts.stat && t.plays ? esc(t.plays) : artistNames(t);
  return `<div class="trow${opts.grip || opts.qi != null ? ' has-grip' : ''}" data-id="${esc(t.id)}"${opts.qi != null ? ` data-qi="${opts.qi}"` : ''}>
  <button class="trow-main" data-play="${list}:${i}"><span class="ln">${i + 1}</span>${bare ? '' : img(t.art, 'art')}
    <span class="meta"><span class="t">${opts.hl ? hl(t.title, opts.hl) : esc(t.title)}${t.explicit ? ' <b class="e">E</b>' : ''}</span><span class="s${bare || (opts.stat && t.plays) ? ' quiet' : ''}">${offlineIds.has(t.id) ? `<i class="dl-mark" aria-label="Downloaded">${icon('downloaded')}</i>` : ''}${sub}</span></span>
    ${t.duration ? `<span class="len">${clock(t.duration)}</span>` : ''}</button>
  ${opts.qi != null ? `<button class="more" data-remove="${opts.qi}" aria-label="Remove from queue">${icon('close')}</button>` : `<button class="more" data-menu="${list}:${i}" aria-label="More">${OrbitTerm.px('more')}</button>`}
  ${opts.grip || opts.qi != null ? `<span class="grip" data-grip="${opts.qi != null ? opts.qi : i}" aria-hidden="true">${icon('grip')}</span>` : ''}</div>`;
};
// [ Play ]: the look's button
const bk = (label, attrs = '', cls = '') => `<button class="bk ${cls}" ${attrs}><span>${label}</span></button>`;
const fact = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
// The top of every music page: a picture (three kinds, by data-top on the page), the cover, the name, the numbers and the buttons.
function pageTop(o) {
  return `<header class="pt ${o.cls || ''}"><div class="pt-sky"></div><div class="pt-glow"><canvas aria-hidden="true"></canvas></div>
    <${o.picAttrs ? `button ${o.picAttrs}` : 'div'} class="pt-pic">${o.pic}</${o.picAttrs ? 'button' : 'div'}>
    <div class="pt-name"><small>${o.kind}</small>${o.rename ? `<button class="pt-h" ${o.rename}>` : '<div class="pt-h">'}<span data-fit="${o.max || 60}"><h1>${esc(o.title)}</h1></span>${o.rename ? '</button>' : '</div>'}${o.by ? `<p class="pt-by">${o.by}</p>` : ''}</div>
    <div class="pt-more"><dl class="pt-facts">${o.facts || ''}</dl><div class="pt-btns">${o.btns || ''}</div></div></header>`;
}
// draws the pictures of a page top once it is on the page. o: url (what the colours come from), songs and key (what the sky plays)
function paintTop(body, o = {}) {
  const T = OrbitTerm, pt = $('.pt', body), glow = $('.pt-glow canvas', pt), cv = $('.pt-pic > canvas', pt), url = o.url || (o.songs && o.songs[0] && o.songs[0].art), first = o.songs && $('.pt-pic img', pt);
  body.classList.add('tm'); body.closest('.screen').classList.add('tm-screen');
  T.live(glow, () => T.glow(glow, url));
  if (cv) T.live(cv, () => (o.sign ? T.sign(cv, o.sign, 3) : T.dither(cv, url, { cell: 2, zoom: o.zoom || 1, sharpen: true })));
  if (o.songs && o.songs.length) {   // the landscape, and the thin one the header keeps once the page scrolls
    const songs = o.songs.slice(0, 18), bar = $('.topbar', body.closest('.screen')); T.world($('.pt-sky', pt), songs, url, o.key, { plays: o.plays || {}, tall: true });
    if (bar && document.documentElement.dataset.top === 'sky') { const old = $('.sky-strip', bar); if (old) old.remove(); const st = document.createElement('div'); st.className = 'sky-strip'; bar.classList.add('has-sky'); bar.prepend(st); T.world(st, songs, url, o.key, { plays: o.plays || {}, strip: true }); }
  }
  T.fitted(pt); return pt;
}
const mostPlayed = (ts, c) => ts.reduce((a, t) => ((c[t.id] || 0) > (a ? c[a.id] : 0) ? t : a), null);
// Ask the PC to get the likeliest taps ready in the background (resolve + first chunk), once an hour per song.
const warmed = new Map();
function warm(tracks) {
  if (window.orbitEngine === 'ytm') return;   // the hidden YouTube Music player never uses stream addresses (Orbit 3.0 audit)
  const now = Date.now(), fresh = (tracks || []).filter(t => t && t.id && !((warmed.get(t.id) || 0) > now - 3600e3));
  if (!fresh.length) return;
  fresh.forEach(t => warmed.set(t.id, now));
  call('prefetch', fresh.slice(0, 12)).catch(() => {});
}
const tlist = (tracks, ctx, opts) => { warm(tracks.slice(0, 8)); const k = reg(tracks, ctx); return tracks.map((t, i) => trow(t, k, i, opts)).join(''); };
// A long list opens with its first rows, on the spot, and an empty space as tall as the rest; restRows(body) fills that in, a hundred
// at a time, once the page has slid in. A page that is already scrolled gets every row at once, so it never shows the gap.
const FIRST = 40, ROW = 56;
const longList = (body, tracks, ctx, opts) => {
  if (tracks.length <= FIRST * 2 || body.closest('.screen').scrollTop > 0) return tlist(tracks, ctx, opts);
  warm(tracks.slice(0, 8)); const k = reg(tracks, ctx), row = (t, i) => trow(t, k, i, opts); body._rest = { tracks, row };
  return `${tracks.slice(0, FIRST).map(row).join('')}<i class="rest" aria-hidden="true" style="display:block;height:${(tracks.length - FIRST) * ROW}px"></i>`;
};
function restRows(body) {
  const gap = $('i.rest', body), { tracks, row } = body._rest || {}; body._rest = null; if (!gap || !tracks) return; let at = FIRST;
  const step = () => {
    if (!gap.isConnected) return; const to = Math.min(tracks.length, at + 100);
    gap.insertAdjacentHTML('beforebegin', tracks.slice(at, to).map((t, i) => row(t, at + i)).join('')); at = to; markPlaying();
    if (at < tracks.length) { gap.style.height = `${(tracks.length - at) * ROW}px`; setTimeout(step, 40); } else gap.remove();
  };
  setTimeout(step, 320);
}
const card = (title, sub, art, attrs, round = false) => `<button class="card ${round ? 'round' : ''}" ${attrs}>${img(art)}<span class="ct">${esc(title)}</span>${sub ? `<span class="cs">${sub.html ?? esc(sub)}</span>` : ''}</button>`;
const shelf = (title, inner, kind = '') => (inner ? `<div class="shelf" data-kind="${esc(kind)}"><h2 class="th2">${esc(title)}</h2><div class="row-scroll">${inner}</div></div>` : '');
const trackCards = (tracks, ctx = {}) => { warm(tracks.slice(0, 6)); const k = reg(tracks, ctx); return tracks.map((t, i) => card(t.title, { html: artistNames(t) }, t.art, `data-play="${k}:${i}"`)).join(''); };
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
const errBox = msg => OrbitRest.error(msg);
// Loading placeholders: shimmering shapes in the layout's own proportions (instead of a spinner).
// Orbit 4.3: one per kind of page, so the page doesn't jump when the real thing replaces it: artist (full-bleed photo,
// name, round buttons, rows), album (cover, title, buttons, numbered rows), search (top result + rows, no shelf),
// list (rows only), home (shelf + rows).
const skeleton = (kind = 'rows') => `<div class="sk-row rt-load ${/hero|artist|album|home/.test(kind) ? 'big' : ''}" role="img" aria-label="Loading"><px-pic kind="load"></px-pic></div>`;
const spinner = skeleton();
const searchSkeleton = skeleton('search');

// Artwork colour: the picture's most vivid tone, read from a tiny copy of it. Used to tint headers and the player.
// Works when the picture's host allows it (CORS); otherwise the Orbit red stays. Cached per picture.
const tints = new Map();
function tintOf(url) {
  url = safeImg(url);
  if (!url) return Promise.resolve(null);
  if (!tints.has(url)) tints.set(url, new Promise(resolve => {
    const im = new Image();
    const viaRelay = () => fetch(`net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 15 }))}`)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error('no picture')))).then(b => { const u = URL.createObjectURL(b); im.onloadend = () => URL.revokeObjectURL(u); im.src = u; })
      .catch(() => { im.crossOrigin = 'anonymous'; im.onerror = () => resolve(null); im.src = url; });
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
    viaRelay();
  }));
  return tints.get(url);
}
// A header with the picture blurred behind it, tinted by the artwork's colour once that's known.
const ambient = url => (safeImg(url) ? `style="--art:url('${esc(safeImg(url))}')"` : '');
function tintEl(el, url) { tintOf(url).then(c => { if (c && el.isConnected) el.style.setProperty('--tint', c); }); }

// Runs a screen's loader with a skeleton, and an error box with "Try again" if it fails.
// Orbit 4.3: a redraw of a page that already shows something keeps it until the new content is ready (no flash back to
// the skeleton); a first load shows the skeleton only if it takes longer than a beat (fast caches never flash it).
// "Try again" keeps the page's own skeleton kind.
async function load(body, fn, kind) {
  const had = body.childElementCount > 0 && !body.querySelector(':scope > .err, :scope > .sk-row, :scope > .sk-hero, :scope > .sk-shelf');
  let sk = 0;
  if (!had) { body.innerHTML = ''; sk = setTimeout(() => { if (sk && !body.childElementCount) body.innerHTML = skeleton(kind); }, 120); }
  try { await fn(); clearTimeout(sk); sk = 0; markPlaying(); }
  catch (e) { clearTimeout(sk); sk = 0; if (had && body.isConnected) { toast(e.message); return; } body.innerHTML = errBox(e.message); $('[data-retry]', body).onclick = () => { body.innerHTML = ''; load(body, fn, kind); }; }
}

// 3.0.2: only when something changed (it ran on every player tick: a document-wide row search and a root attribute
// write that restyled the whole page twice a second). Screens drawn later call it with force.
let markedId, markedAudio, markedRows = 0;
function markPlaying(force) {
  const id = current() && current().id, audio = P.playing ? 'playing' : 'paused';
  const rows = document.getElementsByClassName('trow').length;
  if (force === true || id !== markedId || rows !== markedRows) {
    markedId = id; markedRows = rows;
    document.querySelectorAll('.trow').forEach(r => r.classList.toggle('now', !!id && r.dataset.id === id));
  }
  if (audio !== markedAudio) { markedAudio = audio; document.documentElement.dataset.audio = audio; }   // the equalizers move only while playing
}

document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-tabto]'); if (b) { closePlayer(); switchTab(b.dataset.tabto); } });
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-tall]'); if (b) { b.previousElementSibling.classList.add('all'); b.remove(); buzz('selection'); } });

// ---------------------------------------------------------------- navigation: a stack of screens per tab
const stacks = { home: [], search: [], library: [] };
let tab = 'home';
// A page can say how it catches up with what changed while it was out of sight (likes, playlists, plays): el._fresh. It runs once
// the page is back in view, after the movement that brought it there, and draws only when something really is different.
let freshTimer = 0, inView = null;
function freshen(ms = 60) { clearTimeout(freshTimer); freshTimer = setTimeout(() => { const s = stacks[tab][stacks[tab].length - 1]; if (s && s.el._fresh && $('#sheet').hidden) Promise.resolve(s.el._fresh()).catch(() => {}); }, ms); }
function show() {
  if (window.dockShow) window.dockShow();   // a new page always starts with the bar in view
  for (const [k, stack] of Object.entries(stacks)) stack.forEach((s, i) => {
    const on = k === tab && i === stack.length - 1;
    if (!on && !s.el.hidden) s.y = s.el.scrollTop;   // remembered as it hides, put back as it shows
    if (on && s !== inView) { inView = s; freshen(); }
    s.el.hidden = !on;
    if (on && s.y != null) { s.el.scrollTop = s.y; s.y = null; }
  });
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
}
// Orbit 4.5: headers never move with JavaScript while you scroll. 2.1-4.4 slid the header 1:1 from scroll events: on
// iPhone the page scrolls on its own thread and the script answers a frame or more later, so the header shook and the
// page restyled itself mid-swipe. Now the root headers simply scroll away with the page (Search keeps its box), and a
// pushed page's bar only changes once, when the page passes a line (the bar gets its background and title). Nothing
// on the scrolling element itself changes.
function hideHeaderOnScroll(screen, header, at = 150) {
  let on = false, raf = 0;
  const el = () => (typeof header === 'string' ? $(header, screen) : header);
  screen.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const now = screen.scrollTop > at;
      if (now === on) return;
      on = now; const h = el(); if (h) h.classList.toggle('scrolled', on);
    });
  }, { passive: true });
}
// Pull down at the top of a screen to refresh. Orbit 4.4: done with iOS's own bounce (the screen's scrollTop goes below
// 0 while you pull), read from passive scroll events. 4.3 and earlier used a non-passive touchmove listener with
// preventDefault, which made iOS wait for the page on every finger move of every scroll on Home and Library: when the
// page was busy the scroll stalled and you had to lift your finger. Let go past AT px to refresh.
function pullToRefresh(screen, area, onRefresh) {
  const AT = 70;
  const mark = document.createElement('div');
  mark.className = 'pull'; mark.innerHTML = `<i>${icon('refresh')}</i>`;
  screen.prepend(mark);
  let busy = false, armed = false, touching = false, raf = 0;
  const paint = () => {
    raf = 0;
    const p = Math.max(0, -screen.scrollTop);
    mark.style.setProperty('--p', busy ? '1' : Math.min(1, p / AT).toFixed(3));
    const ready = p >= AT;
    if (ready !== armed) { armed = ready; mark.classList.toggle('ready', ready); if (ready && touching) buzz('light'); }
  };
  screen.addEventListener('scroll', () => { if (!raf && (screen.scrollTop < 0 || armed)) raf = requestAnimationFrame(paint); }, { passive: true });
  screen.addEventListener('touchstart', () => { touching = true; }, { passive: true });
  const end = async () => {
    touching = false;
    if (busy || !armed || screen.scrollTop > -AT + 4) return;
    busy = true; mark.classList.add('busy'); paint();
    try { await onRefresh(); } finally { busy = false; armed = false; mark.classList.remove('busy', 'ready'); mark.style.setProperty('--p', '0'); }
  };
  screen.addEventListener('touchend', end, { passive: true });
  screen.addEventListener('touchcancel', () => { touching = false; }, { passive: true });   // a cancelled pull never refreshes
}
// Pulled past the top, a screen gives like a spring and never shows an empty strip, as in other apps: the picture on top grows with the pull, from its
// lower edge. Every screen also carries a roof above itself, which needs no script, so a fast flick can't outrun it: Orbit's dots, closing up into its red.
function stretchy(el) {
  const roof = document.createElement('i'); roof.className = 'roof'; roof.setAttribute('aria-hidden', 'true'); el.prepend(roof);
  let on = false; el.addEventListener('scroll', () => {
    const p = Math.max(0, -el.scrollTop); if (!p && !on) return; on = p > 0;
    for (const x of el.querySelectorAll('.atop-film:not(.cover) > :is(img,video), .atop-back, .atop-cv, .pt-sky > canvas')) { const h = x.parentNode.clientHeight || 1; x.style.transformOrigin = '50% 100%'; x.style.scale = p ? String((h + p) / h) : ''; }
  }, { passive: true });
}
(() => { const c = document.createElement('canvas'), g = c.getContext('2d'), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; c.width = 16; c.height = 208; g.fillStyle = '#ff6240'; for (let y = 0; y < 52; y++) for (let x = 0; x < 4; x++) if (((51 - y) / 50) ** 1.2 > (B[(y % 4) * 4 + x] + .6) / 16) g.fillRect(x * 4, y * 4, 4, 4); document.documentElement.style.setProperty('--roof', `url(${c.toDataURL()})`); })();
function push(screen, destination = tab, instant = false) {
  const el = document.createElement('section');
  el.className = 'screen';
  const root = stacks[destination].length === 0;
  el.hidden = destination !== tab;
  el.innerHTML = `${root ? '' : `<div class="topbar"><button class="back" data-back aria-label="Back">${OrbitTerm.px('back')}</button><span class="topbar-title"></span></div>`}<div class="body"></div>`;
  if (!root) el.classList.add('enter');   // slides in from the right
  if (instant) el.classList.add('entered');
  stretchy(el);
  if (!root) hideHeaderOnScroll(el, $('.topbar', el), 150);
  // the slide-in plays once: not again when the screen is shown after going back (or peeks during a back swipe)
  if (!root) el.addEventListener('animationend', e => { if (e.target === el) el.classList.add('entered'); });
  $('#screens').append(el);
  stacks[destination].push({ el, screen });
  screen(el.querySelector('.body'), title => { const t = $('.topbar-title', el); if (t) t.textContent = title; });
  if (destination === tab) show();
}
function back() { const s = stacks[tab]; if (s.length > 1) { s.pop().el.remove(); saveRoute(); show(); setTimeout(gcLists, 400); } }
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
  show(); saveRoute();
}
// Orbit 4.3: where you are is remembered (this session only), so if iOS stops the page for memory and Orbit reloads it,
// you land back on the same pages instead of Home (WebShell sets window.orbitRecovered when that happens).
const ROUTE_KEY = 'orbit.route.v1';
// Each page carries its own address (go(), below), so closing a page without one, such as Releases, never drops another's.
const saveRoute = () => { try { const routes = Object.fromEntries(Object.entries(stacks).map(([k, s]) => [k, s.map(x => x.route).filter(Boolean).slice(-8)])); localStorage.setItem(ROUTE_KEY, JSON.stringify({ tab, routes, at: Date.now() })); } catch { /* private */ } };
const bootRoute = (() => { try { return JSON.parse(localStorage.getItem(ROUTE_KEY) || 'null'); } catch { return null; } })();
function restoreRoute() {
  const r = bootRoute;
  if (!r || !r.routes || Date.now() - (r.at || 0) > 15 * 60e3) return;
  const t = r.tab in stacks ? r.tab : 'home';
  if (t !== tab) switchTab(t);
  for (const x of (r.routes[t] || []).slice(-4)) go(x.kind, x.arg, x.title);
}
function go(kind, arg, title) {
  closePlayer();
  const screen = { artist: ArtistScreen, album: AlbumScreen, chart: id => ListScreen(title || 'Chart', () => call('playlistTracks', id), 'chart'), playlist: PlaylistScreen,
    liked: () => ListScreen('Liked songs', () => call('likes'), 'liked'), recent: () => ListScreen('Recently played', () => call('recent', 60), 'recent'), stats: () => StatsScreen, settings: () => SettingsScreen }[kind];
  if (screen) { push(screen(arg), tab, kind === 'artist' && ArtistTop.ready(arg)); stacks[tab][stacks[tab].length - 1].route = { kind, arg, title }; saveRoute(); }
}

// ---------------------------------------------------------------- screens
// The iPhone app's launch screen (LaunchSplash.swift) stays until Home has been drawn and painted once.
let shownSent = false;
function markShown() { if (shownSent || !NATIVE) return; shownSent = true; requestAnimationFrame(() => requestAnimationFrame(() => send('shown'))); }
let homeFilter = 'all';   // all | mixes | new
// Orbit 3.0 Home (Riot A, poster): a marker greeting over ORBIT and the gear; chips All · Mixes · New to you
// that filter the page in place; the "pick up where you left off" hero card in the last song's colour (torn edges,
// halftone); a 2×3 quick grid; then the shelves, where mixes are small Monolith slabs. Pull to refresh moves only the
// feed; the header hides on scroll; songs you hid stay off.
function HomeScreen(body) {
  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'good night' : hour < 12 ? 'good morning' : hour < 18 ? 'good afternoon' : hour < 22 ? 'good evening' : 'good night';
  body.classList.add('tm', 'tm-home');
  body.innerHTML = `<div class="mhead home-mhead"><div class="th"><h1 aria-label="Orbit, ${greeting}"><img class="th-mark" src="orbit-mark.svg" alt=""></h1>
      <div class="tchips" id="home-chips">${[['all', 'All'], ['mixes', 'Mixes'], ['new', 'New']].map(([k, l]) => `<button class="chip ${homeFilter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div><button class="sq" data-go="settings" aria-label="Settings">${OrbitTerm.px('gear')}</button></div></div>
    <div class="home-feed"></div><div class="home-offline" hidden></div>`;
  const feedEl = $('.home-feed', body), offEl = $('.home-offline', body);
  { // 4.9.1: on notched iPhones the header's colour fills the top of the screen until the page scrolls (mars.css)
    const scr = body.closest('.screen'), at = () => scr.classList.toggle('home-top', scr.scrollTop < 24);
    if (scr && !scr.dataset.homeTop) { scr.dataset.homeTop = '1'; scr.addEventListener('scroll', at, { passive: true }); }
    if (scr) at();
  }
  if (window.tarsSync) setTimeout(window.tarsSync);
  $('#home-chips', body).onclick = e => {
    const c = e.target.closest('[data-filter]'); if (!c) return;
    homeFilter = homeFilter === c.dataset.filter && c.dataset.filter !== 'all' ? 'all' : c.dataset.filter; buzz('selection');
    body.querySelectorAll('#home-chips .chip').forEach(x => x.classList.toggle('on', x.dataset.filter === homeFilter));
    applyHomeFilter();
  };
  let feedNow = null, topSig = '', wide = false;
  const allPlaylists = () => { const b = $('[data-pl-all]', feedEl); if (b) b.onclick = () => { libFilter = 'playlists'; switchTab('library'); while (stacks.library.length > 1) back(); if (libraryRedraw) libraryRedraw(); }; };
  const dj = () => window.OrbitDJ?.home($('.hp', feedEl));   // MARS is the first tile
  const openAll = () => { const b = $('[data-recents] > [data-tall]', feedEl); if (b) { b.previousElementSibling.classList.add('all'); b.remove(); } };   // "Show more" stays open
  const tilesOf = () => {
    const T = OrbitTerm, lists = [{ go: 'liked', name: 'Liked songs', sign: 'liked', n: liked.size }, { go: 'recent', name: 'Recently played', sign: 'recent', n: '' }, ...playlists.slice(0, 7).map(p => ({ go: 'playlist', arg: p.id, name: p.name, art: plArt(p), n: p.count ?? (p.tracks || []).length }))];
    // your playlists come first: Liked songs, then the ones you made
    const tiles = [lists[0], ...lists.slice(2)];
    return `<section class="hp tq">${tiles.map(l => `<button data-go="${l.go}"${l.arg != null ? ` data-arg="${esc(l.arg)}"` : ''}><span class="hp-art">${l.sign ? `<canvas data-sign="${l.sign}" aria-hidden="true"></canvas>` : l.art || `<i>${T.px('queue', 1.7)}</i>`}</span><b>${esc(l.name)}</b></button>`).join('')}${playlists.length > 7 ? '<button class="hp-all" data-pl-all><b>All playlists</b></button>' : ''}</section>`;
  };
  const recentsOf = (recent, quickKey) => (recent.length ? `<section class="tsec tq" data-recents>${th2('Recently played', recent.length)}<div class="tlist">${recent.slice(0, 20).map((t, i) => trow(t, quickKey, i)).join('')}</div>${recent.length > 5 ? bk('Show more', 'data-tall', 'wide') : ''}</section>` : '');
  const quiet = feed => feed && ({ ...feed, shelves: feed.shelves.map(x => (x.kind === 'tracks' ? { ...x, items: (x.items || []).filter(t => !hiddenHome.has(t.id)) } : x)) });
  const sigOf = recent => JSON.stringify([recent.map(t => t.id), playlists.slice(0, 7).map(p => [p.id, p.name, p.cover ? p.cover.length + p.cover.slice(-24) : 0, p.arts]), playlists.length > 7]);
  // the shelves alone: new ones arriving leave the top of the page, and wherever you have scrolled to, as they were
  const drawShelves = feed => {
    feedNow = feed; const box = $('.home-shelves', feedEl); box.innerHTML = quiet(feed).shelves.map(homeShelf).join('');
    box.querySelectorAll('.mixart').forEach(b => { const cv = $('canvas', b); seenOnce(b, () => OrbitTerm.live(cv, () => OrbitTerm.dither(cv, b.dataset.url, { cell: 2 }))); });
    tintMonos(box); applyHomeFilter(); markPlaying(true); markShown();
  };
  const draw = (feed, recentAll) => {
    // songs you hid from Home (⋯ › Hide) stay off it: the list, the shelves, everywhere on this screen
    const recent = recentAll.filter(t => !hiddenHome.has(t.id));
    feedNow = feed; feed = quiet(feed); topSig = sigOf(recent);
    const quickKey = reg(recent, { home: true, from: ['Home', 'Recently played'] });
    const last = recent[0], T = OrbitTerm, layout = document.documentElement.dataset.home;
    lastRecent = recentAll;
    const pls = tilesOf(), recents = recentsOf(recent, quickKey);
    const stat = ks => ks.map(([k, l]) => `<button data-box="${k}" data-go="stats"><small>${l}</small><b>${k === 'artist' ? '' : '0'}</b><span></span></button>`).join(''), S3 = [['week', 'This week'], ['streak', 'Day streak'], ['plays', 'All plays']];
    const spin = `<section class="tsat tq"><div class="tsat-cv"><canvas aria-label="Saturn: tap to spin for a random song, drag its moon to move through the song"></canvas></div><div><b data-say aria-live="polite">A random song from your library</b>${bk('Spin', 'data-spin')}</div></section>`;
    const tops = {
      night: () => `<section class="lead night" data-lead><div class="n-sky"></div><div class="n-now"><button class="n-cov" data-lead-open aria-label="Open the player"><img alt=""></button>
          <div class="n-panel"><span data-fit="34" data-h="54"><h1></h1></span><p></p><div class="n-row">${bk('Play', 'data-hc-play')}<time></time></div></div></div></section>`,
      board: () => `<section class="lead board" data-lead><h2 class="bd-t"><span data-lead-state></span><button data-lead-more aria-label="More">${T.px('more')}</button></h2><div class="bd-now"><button class="n-cov" data-lead-open aria-label="Open the player"><img alt=""></button>
          <div class="bd-txt"><h1></h1><p></p><dl><div><dt>Album</dt><dd data-kv="album"></dd></div><div><dt>Plays</dt><dd data-kv="plays"></dd></div><div><dt>Queue</dt><dd data-kv="queue"></dd></div></dl></div></div>
          <div class="bd-bar"><i class="blocks"></i><time></time></div><div class="pt-btns">${bk('Play', 'data-hc-play', 'go')}${bk('Next', 'data-lead-next')}${bk('Like', 'data-lead-like')}</div></section>
          <section class="bd-queue tq"><h2 class="bd-t"><span data-q-t></span><small data-q-n></small></h2><div class="branch"></div></section>`,
      crate: () => `<section class="lead crate" data-lead><div class="cr-row" role="group" aria-label="Recently played">${recent.slice(0, 14).map((t, i) => `<button data-cr="${i}" data-id="${esc(t.id)}" aria-label="${esc(t.title)} by ${esc(artistLine(t))}">${img(t.art, '', true)}<canvas aria-hidden="true"></canvas></button>`).join('')}</div>
          <div class="cr-txt"><span data-fit="44" data-h="90"><h1></h1></span><p></p><div class="pt-btns">${bk('Play', 'data-hc-play', 'go')}${bk('Open player', 'data-lead-open')}<button class="bk dots" data-lead-more aria-label="More">${T.px('more')}</button></div></div></section>` };
    const rest = { night: () => recents + `<section class="tstats row tq">${stat(S3)}</section>` + spin, board: () => `<div class="bd-two tq"><section class="tstats row">${stat(S3.slice(0, 2))}</section>${spin}</div>` + recents, crate: () => `<section class="tstats row tq">${stat(S3)}</section>` + recents + spin };
    feedEl.innerHTML = `${pls}${last ? tops[layout]() : ''}${rest[layout]()}<div class="home-shelves">${feed ? feed.shelves.map(homeShelf).join('') : skeleton('home')}</div>`;
    if (wide) openAll();
    if (last) paintLead(feedEl, recent, quickKey, layout);
    feedEl.querySelectorAll('.mixart').forEach(b => { const cv = $('canvas', b); seenOnce(b, () => T.live(cv, () => T.dither(cv, b.dataset.url, { cell: 2 }))); });
    feedEl.querySelectorAll('[data-sign]').forEach(cv => T.live(cv, () => T.sign(cv, cv.dataset.sign, 2)));
    { const sat = $('.tsat', feedEl), say = $('[data-say]', sat), pl = T.planet($('canvas', sat), { say: x => { say.textContent = x || 'A random song from your library'; } }); $('[data-spin]', sat).onclick = () => pl.spin(); }
    paintStats(feedEl); T.sync();
    allPlaylists(); dj();
    tintMonos(feedEl);
    applyHomeFilter();
    if (feed) markShown(); else setTimeout(markShown, 700);   // the launch screen waits briefly for the shelves
  };
  // Mixes = made-for-you mixes and radios; New to you = discoveries and new releases from your artists. Without
  // internet Home is the songs kept on this phone, and it turns back by itself.
  const applyHomeFilter = () => {
    const off = !navigator.onLine; feedEl.hidden = off; offEl.hidden = !off; $('#home-chips', body).style.visibility = off ? 'hidden' : '';
    feedEl.querySelectorAll('.shelf, .news-block, .tsec[data-kind]').forEach(sh => { const k = sh.dataset.kind; sh.hidden = !(homeFilter === 'all' || (homeFilter === 'mixes' && k === 'mixes') || (homeFilter === 'new' && k === 'new')); });
    feedEl.querySelectorAll('.tq, .lead').forEach(x => { x.hidden = homeFilter !== 'all'; });
    if (off) downloadsList(offEl);
  };
  let lastRecent = [];
  const screen = body.closest('.screen'), net = () => { if (!body.isConnected) { removeEventListener('online', net); removeEventListener('offline', net); return; } applyHomeFilter(); };
  addEventListener('online', net); addEventListener('offline', net);
  hideHeaderOnScroll(screen, '.mhead');
  // back on Home: a new playlist, a new name or cover, and what you just played are there. all: the shelves too
  screen._fresh = async all => {
    if (!$('.home-shelves', feedEl)) return;
    const list = await call('recent', 19).catch(() => lastRecent), recent = list.filter(t => !hiddenHome.has(t.id));
    if (!all && sigOf(recent) === topSig) return;
    const y = screen.scrollTop, old = $('[data-recents]', feedEl), all5 = !!(old && old.querySelector('.tlist.all'));
    if (all || !old || !recent.length || document.documentElement.dataset.home !== 'night') { wide = all5; draw(feedNow, list); wide = false; } else {   // only the tiles and the list change; the picture and the shelves stay
      topSig = sigOf(recent); lastRecent = list;
      $('.hp', feedEl).outerHTML = tilesOf(); old.outerHTML = recentsOf(recent, reg(recent, { home: true, from: ['Home', 'Recently played'] }));
      if (all5) openAll(); feedEl.querySelectorAll('.hp [data-sign]').forEach(cv => OrbitTerm.live(cv, () => OrbitTerm.sign(cv, cv.dataset.sign, 2))); allPlaylists(); dj(); applyHomeFilter();
    }
    markPlaying(true); screen.scrollTop = y;
  };
  // the newest shelves. Without an answer your own playlists and songs stay, and only this part says so
  const shelves = async cached => {
    try { const feed = await call('homeFeedRefresh', false); if (feed !== cached) drawShelves(feed); } catch (e) {
      if (cached) return; const box = $('.home-shelves', feedEl);
      box.innerHTML = errBox(e.message); $('[data-retry]', box).onclick = () => { box.innerHTML = skeleton('home'); shelves(null); };
    }
  };
  pullToRefresh(screen, feedEl, async () => {
    try { const [recent, feed] = await Promise.all([call('recent', 19).catch(() => lastRecent), call('homeFeedRefresh', true)]); draw(feed, recent); buzz('success'); } catch (e) { toast(e.message); }
  });
  load(feedEl, async () => {
    const recent = await call('recent', 19).catch(() => []);
    const cached = await call('homeFeedCached').catch(() => null);
    draw(cached, recent);
    await shelves(cached);
  });
}
// The songs that play without internet: Home when you're offline, and the page behind "You're offline, Show".
function downloadsList(box) {
  return call('offlineTracks').then(list => {
    box.innerHTML = list.length ? `<section class="tsec">${th2('On this phone', list.length)}<div class="pt-btns dl-go">${bk('Shuffle', 'data-dl-shuffle')}</div>${tlist(list, { from: ['Home', 'Downloads'] })}</section>` : OrbitRest.blank('planet', 'Nothing downloaded yet', 'Tap Download all in your Library and your songs play without internet.', bk('Open Library', 'data-tabto="library"'));
    const s = $('[data-dl-shuffle]', box); if (s) s.onclick = () => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } buzz('medium'); play(a, 0); };
    markPlaying();
  }).catch(e => { box.innerHTML = errBox(e.message); });
}
function DownloadsScreen(body, setTitle) { setTitle('Downloads'); body.classList.add('tm'); body.closest('.screen').classList.add('tm-screen'); body.innerHTML = '<div class="dl-page"></div>'; downloadsList(body.firstChild); }
const th2 = (t, n) => `<h2 class="th2">${esc(t)}${n ? `<span>${n}</span>` : ''}</h2>`;
// runs once, when the element first comes near the screen
const nearby = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { nearby.unobserve(e.target); e.target._near && e.target._near(); } }), { rootMargin: '300px' });
const seenOnce = (el, f) => { el._near = f; nearby.observe(el); };
// The song at the top of Home: the one playing now, else the last one you played (in the crate: the cover in the middle).
async function paintLead(root, recent, key, layout) {
  const counts = await call('playCounts').catch(() => null) || {}; if (!root.querySelector('[data-lead]')) return;
  const el = $('[data-lead]', root), T = OrbitTerm, row = $('.cr-row', el), cards = row ? [...row.children] : []; let id = null, sig = '', pick = null, qs = '';
  const get = () => (row ? recent[pick ?? 0] : current() || recent[0]), mine = () => !!current() && current().id === get().id, set = (s, v) => { const x = $(s, el); if (x && x.textContent !== v) x.textContent = v; };
  const draw = () => {
    const t = get(), me = mine(), on = me && P.playing, d = me ? P.duration || t.duration : t.duration, at = me ? songClock() : 0, p = d ? Math.min(1, at / d) : 0;
    if (t.id !== id) {
      id = t.id; $('h1', el).textContent = t.title; $('p', el).innerHTML = artistLinks(t); T.fitted(el); const im = $('.n-cov img', el); if (im) im.src = safeImg(t.art); const m = $('[data-lead-more]', el); if (m) m.dataset.menu = `${reg([t], { home: true })}:0`;
      if (layout === 'night') { const old = $('.n-sky', el), sky = document.createElement('div'); sky.className = 'n-sky'; old.replaceWith(sky); { const ts = [t, ...recent.filter(x => x.id !== t.id)].slice(0, 14); T.world(sky, ts, t.art, key, { plays: counts, play: i => play(recent, recent.findIndex(x => x.id === ts[i].id)) }); } }
    }
    const s = `${on}${me}${Math.floor(at)}${id}${liked.has(id)}${counts[id]}`; if (s === sig) return; sig = s;
    set('[data-hc-play] span', on ? 'Pause' : 'Play'); set('[data-lead-state]', on ? 'Now playing' : me ? 'Paused' : 'Last played'); set('time', d ? (me ? `${clock(at)} / ${clock(d)}` : clock(d)) : '');
    set('[data-kv=album]', t.album || 'Single'); set('[data-kv=plays]', String(counts[id] || 0)); set('[data-kv=queue]', me ? `${P.index + 1} of ${P.queue.length}` : 'Nothing queued'); set('[data-lead-like] span', liked.has(id) ? 'Liked' : 'Like');
    const bl = $('.blocks', el); if (bl) bl.style.setProperty('--p', p);
  };
  const queue = () => {
    const box = $('.branch', root); if (!box) return; const q = current() ? P.queue.slice(P.index + 1, P.index + 5) : [], ts = q.length ? q : recent.slice(1, 5), s = ts.map(t => t.id).join() + !!q.length; if (s === qs) return; qs = s;
    $('[data-q-t]', root).textContent = q.length ? 'Next in queue' : 'Recently played'; $('[data-q-n]', root).textContent = q.length ? P.queue.length - P.index - 1 : recent.length;
    const i0 = P.index; box.innerHTML = ts.map((t, i) => `<button data-n="${i}">${img(t.art)}<span><b>${esc(t.title)}</b><small>${artistNames(t)}</small></span><time>${t.duration ? clock(t.duration) : ''}</time></button>`).join('');
    box.onclick = e => { const b = e.target.closest('[data-n]'); if (!b) return; buzz('light'); if (q.length) send('jump', { index: i0 + 1 + +b.dataset.n }); else play(recent, 1 + +b.dataset.n); };
  };
  T.on(el, () => { draw(); queue(); }); const tick = setInterval(() => { if (!el.isConnected) return clearInterval(tick); if (P.playing && el.offsetParent) draw(); }, 500);
  const start = () => { if (mine()) { buzz('medium'); send('toggle'); } else play(recent, Math.max(0, recent.findIndex(x => x.id === get().id))); };
  $('[data-hc-play]', el).onclick = e => { e.stopPropagation(); start(); };
  $('[data-lead-open]', el).onclick = () => { const had = mine(); if (!had) start(); setTimeout(openPlayer, had ? 0 : 450); };
  { const n = $('[data-lead-next]', el), l = $('[data-lead-like]', el); if (n) n.onclick = () => { buzz('light'); if (current()) send('next'); else play(recent, 1); }; if (l) l.onclick = () => { toggleLike(get()); setTimeout(draw, 60); }; }
  if (row) {   // the cover in the middle is the real one, the others wait in pixels
    cards.forEach((b, i) => { const cv = $('canvas', b); seenOnce(b, () => T.live(cv, () => T.dither(cv, recent[i].art, { cell: 3 }))); b.onclick = () => { if (pick === i) { start(); return; } row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }; });
    const mid = new IntersectionObserver(es => { es.forEach(e => { e.target._r = e.intersectionRatio; }); const i = cards.reduce((a, b, n) => ((b._r || 0) > (cards[a]._r || 0) ? n : a), 0); if (i !== pick) { cards.forEach((b, n) => b.classList.toggle('on', n === i)); if (pick != null) buzz('selection'); pick = i; draw(); } }, { root: row, rootMargin: '0px -34% 0px -34%', threshold: [0, .2, .4, .6, .8, 1] }); cards.forEach(b => mid.observe(b)); pick = 0; cards[0].classList.add('on'); draw();
  }
}
// Four boxes, each with one real number and one small picture of it
function paintStats(row) {
  call('stats', null).then(s => {
    if (!s || !row.isConnected) return; const d = (s.daily || []).slice(-7).map(x => x.plays), top = Math.max(1, ...d), a = (s.topArtists || [])[0], box = k => $(`[data-box=${k}]`, row), put = (k, b, x) => { $('b', box(k)).textContent = b; $('span', box(k)).innerHTML = x; };
    put('week', d.reduce((x, y) => x + y, 0).toLocaleString(), `<i class="wk">${d.map(n => `<i style="--h:${n ? Math.max(1, Math.round(n / top * 7)) : 0}"></i>`).join('')}</i>`);
    if (box('streak')) put('streak', String(s.streak || 0), `<i class="d7">${d.map(n => `<i class="${n ? 'on' : ''}"></i>`).join('')}</i>`);
    if (box('plays')) put('plays', (s.plays || 0).toLocaleString(), '');
    if (a && box('artist')) { const b = box('artist'); b.dataset.go = 'artist'; b.dataset.arg = a.id; b.dataset.name = a.name; put('artist', a.name, img(a.art)); }
  }).catch(() => {});
}
const NEW_SHELVES = new Set(['discover', 'newFromArtists']);
function homeShelf(s) {
  const items = s.items || [], kind = s.kind === 'mixes' ? 'mixes' : NEW_SHELVES.has(s.id) ? 'new' : s.kind === 'news' ? 'news' : 'music';
  const from = ['Home', s.title];
  if (s.kind === 'tracks' && items.length) {   // songs are a list, five at first; the button opens the rest
    warm(items.slice(0, 6)); const k = reg(items, { home: true, from });
    return `<section class="tsec" data-kind="${kind}">${th2(s.title, items.length)}<div class="tlist">${items.map((t, i) => trow(t, k, i)).join('')}</div>${items.length > 5 ? bk(`Show all ${items.length}`, 'data-tall', 'wide') : ''}</section>`;
  }
  if (s.kind === 'mixes') return shelf(s.title, items.map(m => `<button class="card mix" data-play="${reg(m.tracks || [], { from: ['mix', m.title] })}:0" data-mix><span class="mixart" data-url="${esc(safeImg(m.art))}"><canvas aria-hidden="true"></canvas></span><span class="ct">${esc(m.title)}</span>${m.subtitle ? `<span class="cs">${esc(m.subtitle)}</span>` : ''}</button>`).join(''), kind);
  if (s.kind === 'albums') return shelf(s.title, items.map(a => card(a.title, a.subtitle, a.art, `data-go="album" data-arg="${esc(a.id)}"`)).join(''), kind);
  if (s.kind === 'playlists') return shelf(s.title, items.map(p => card(p.title, '', p.art, `data-go="chart" data-arg="${esc(p.id)}" data-title="${esc(p.title)}"`)).join(''), kind);
  // A story without a usable picture is shown as text only: no empty box. A picture that fails to load is removed (see the error handler below).
  if (s.kind === 'news') {
    const stories = items.slice(0, 8);
    const pick = stories.filter(n => safeImg(n.image));
    const lead = pick[0];
    const row = (n, lead) => `<button class="news ${lead ? 'lead' : ''} ${safeImg(n.image) ? '' : 'text'}" data-link="${esc(n.link)}">${safeImg(n.image) ? img(n.image) : ''}<span><b>${esc(n.title)}</b><small>${esc(n.source || '')}</small></span></button>`;
    const ordered = [...(lead ? [lead] : []), ...stories.filter(n => n !== lead)];
    return `<div class="news-block" data-kind="news">${th2(s.title)}${ordered.slice(0, 6).map((n, i) => row(n, i === 0 && n === lead)).join('')}</div>`;
  }
  return '';
}

const GENRES = [['Hip-hop', 'hip hop', '#ff2e88'], ['Electronic', 'electronic', '#3d5cff'], ['Indie', 'indie', '#c8ff2e'], ['R&B', 'r&b', '#ff5a1f'],
  ['Jazz', 'jazz', '#ffc400'], ['Lo-fi', 'lofi', '#0fd1b0'], ['Ambient', 'ambient', '#b86bff'], ['Classic rock', 'classic rock', '#ff2a2a']];
// matched letters in a result get a lime highlight (Riot Search A)
const hl = (text, q) => { const t = String(text || ''), i = q ? t.toLowerCase().indexOf(String(q).toLowerCase()) : -1; return i < 0 || !q ? esc(t) : `${esc(t.slice(0, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length))}`; };
// one line of a list that opens something: number, picture, name, a quiet line under it
const llRow = (attrs, n, pic, name, sub, end = '') => `<button class="ll" ${attrs}><span class="ln">${n}</span>${pic}<span class="ll-t"><b>${name}</b><small>${sub}</small></span>${end}</button>`;
const llPic = x => `<span class="ll-p ${x.round ? 'round' : ''}">${x.html || (x.glyph ? `<i class="ll-g">${OrbitTerm.px(x.glyph === 'liked' ? 'heartOn' : 'clock', 2)}</i>` : !x.art ? '<canvas data-sign="note" aria-hidden="true"></canvas>' : img(x.art))}</span>`;
const paintSigns = root => root.querySelectorAll('.ll-p [data-sign]').forEach(cv => OrbitTerm.live(cv, () => OrbitTerm.sign(cv, cv.dataset.sign, 2)));
function SearchScreen(body) {
  body.classList.add('tm', 'tm-find');
  body.innerHTML = `<div class="mhead"><h1 class="sr-only">Search</h1>
    <div class="search-row"><form class="searchbox" autocomplete="off"><span class="sb-lupe">${OrbitTerm.px('search', 1.6)}</span><input type="search" placeholder="Songs, artists, lyrics" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"><button type="button" class="sb-clear" aria-label="Clear" hidden>${OrbitTerm.px('close', 1.4)}</button></form><button type="button" class="sb-cancel">Cancel</button></div>
    <div class="tchips" id="cat-chips">${[['all', 'Top'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Playlists']].map(([k, l]) => `<button class="chip ${k === 'all' ? 'on' : ''}" data-cat="${k}">${l}</button>`).join('')}</div></div>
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
  const localBlock = q => (local.q === q && local.list.length ? `<div class="local-hits">${th2('In your library', local.list.length)}<div class="tlist">${tlist(local.list, { query: q }, { hl: q })}</div>${local.list.length > 5 ? bk('Show more', 'data-tall', 'wide') : ''}</div>` : '');
  let cat = 'all';   // a kind chosen before searching: only that kind of result
  $('#cat-chips', body).onclick = e => {
    const c = e.target.closest('[data-cat]'); if (!c) return;
    cat = c.dataset.cat;
    body.querySelectorAll('#cat-chips .chip').forEach(x => x.classList.toggle('on', x === c));
    if (input.value.trim()) run(input.value);
  };
  // Empty box: recent searches as chips with ✕, then the genre wall (Riot Search A): solid blocks with a halftone, the
  // name in display type at a slight tilt, every third torn. A tap searches it.
  const showRecent = async () => {
    const list = await call('searches').catch(() => []);
    if (input.value.trim()) return;
    const recents = list.length ? `<section class="tsec">${th2('Recent searches')}<div class="fs-rec">${list.slice(0, 5).map((q, i) => `<div class="rc"><button data-q="${esc(q)}"><span class="ln">${i + 1}</span><b>${esc(q)}</b></button><button class="rx" data-xq="${esc(q)}" aria-label="Remove ${esc(q)}">${OrbitTerm.px('close', 1.2)}</button></div>`).join('')}</div></section>` : '';
    const box = $('.fs-top', out); if (box) { box.innerHTML = recents; return; }   // one taken off the list: the tiles below stay as they are
    out.innerHTML = `<div class="fs-top">${recents}</div><section class="tsec">${th2('Browse')}${OrbitFind.tiles()}</section>`;
    OrbitFind.browse(out);
  };
  // live: while typing (results update in place, not saved as a recent search). Enter or a tap: a real search.
  // exact: "search for what I typed" (no correction)
  const run = async (q, live = false, exact = false) => {
    q = q.trim(); if (!q) return;
    const my = ++seq;
    if (!live || !out.querySelector('.trow, .top-artist')) { out.innerHTML = localBlock(q) + OrbitFind.scopeBox('Searching'); OrbitFind.scope(out); }
    if (!live) sugg.innerHTML = '';
    boxState();
    try {
      const r = cat === 'playlists' ? { songs: [] } : await call('searchSmart', q, cat, live, exact);
      if (my !== seq || input.value.trim() !== q) return;   // a newer search has started
      preloadAll({ songs: (r.songs || []).slice(0, 12), artist: r.artist, artists: r.artists, albums: r.albums });   // pictures of what's shown
      if (!live) call('addSearch', q).catch(() => {});
      const artists = (r.artists || []).filter(a => a.id && (!r.artist || a.id !== r.artist.id));
      const ql = q.toLowerCase(), mine = (cat === 'all' || cat === 'playlists' ? playlists : []).filter(p => p.name.toLowerCase().includes(ql)).slice(0, cat === 'playlists' ? 30 : 4);
      // the best answer is the Top hit even when it's already in your library (it used to be skipped, and a cover took its place)
      const lead = cat === 'all' && !(r.artist && r.artist.id) ? (r.songs || [])[0] : null;
      if (lead && local.q === q) local.list = local.list.filter(t => t.id !== lead.id);
      const mineIds = new Set(cat === 'all' && local.q === q ? local.list.map(t => t.id) : []), songs = (r.songs || []).filter(t => !mineIds.has(t.id));
      const plRows = mine.map((p, i) => llRow(`data-go="playlist" data-arg="${p.id}"`, i + 1, llPic({ html: plArt(p) }), hl(p.name, q), plural(p.count, 'song'))).join('');
      // the Top hit: the artist when the search named one, else the first song, on a card in its own cover's colour
      const top = cat !== 'all' ? null : r.artist && r.artist.id ? { kind: 'artist', a: r.artist } : songs[0] ? { kind: 'song', t: songs[0] } : null;
      const topKey = top && top.kind === 'song' ? reg(songs, { query: r.showing || q, from: ['search', q] }) : '';
      const own = top && top.kind === 'artist' ? await call('artistPlays', top.a.id).catch(() => 0) : 0, topArt = top && (top.kind === 'artist' ? top.a.art : top.t.art), mineAt = top && top.kind === 'artist' ? songs.findIndex(t => (t.artists || []).some(a => a.id === top.a.id || a.name === top.a.name)) : -1;
      if (my !== seq || input.value.trim() !== q) return;
      const topHtml = !top ? '' : `<section class="fhit">${top.kind === 'artist' ? `<button class="n-cov" data-go="artist" data-arg="${esc(top.a.id)}" data-name="${esc(top.a.name)}" aria-label="Open ${esc(top.a.name)}">` : `<button class="n-cov" data-play="${topKey}:0" aria-label="Play ${esc(top.t.title)}">`}${img(topArt, '', true)}</button>
        <div class="n-panel"><small class="fh-why">${top.kind === 'song' && top.t.sung ? `“${esc(top.t.sung)}”` : `Top hit, ${top.kind}`}</small><span data-fit="34" data-h="50"><h1>${esc(top.kind === 'artist' ? top.a.name : top.t.title)}</h1></span><p>${top.kind === 'artist' ? (own ? plural(own, 'play') : '') : artistLinks(top.t)}</p>
        <div class="n-row">${top.kind === 'artist' ? `${mineAt >= 0 ? bk('Play', `data-play="${reg(songs, { from: ['search', q] })}:${mineAt}"`) : ''}${bk('Open', `data-go="artist" data-arg="${esc(top.a.id)}" data-name="${esc(top.a.name)}"`)}` : bk('Play', `data-play="${topKey}:0"`)}</div></div></section>`;
      const none = !songs.length && !mine.length && !top && !artists.length && !(r.albums || []).length && !mineIds.size, five = (html, len) => `<div class="tlist${cat === 'all' ? '' : ' all'}">${html}</div>${cat === 'all' && len > 5 ? bk(`Show all ${len}`, 'data-tall', 'wide') : ''}`;
      const restSongs = top && top.kind === 'song' ? songs.slice(1) : songs;
      out.innerHTML = cat === 'playlists' ? (plRows ? `<section class="tsec">${th2('Your playlists', mine.length)}${plRows}</section>` : OrbitFind.scopeBox('No match', `None of your playlists are called “${esc(q)}”.`)) : none ? OrbitFind.scopeBox('No match', `Nothing found for “${esc(q)}”. Check the spelling, or try fewer words.`, bk('Browse instead', 'data-browse')) : `${topHtml}
        ${r.showing ? `<p class="hint fixq">Showing results for <b>${esc(r.showing)}</b>. <button data-exact>Search for “${esc(q)}” instead</button></p>` : ''}
        ${mine.length ? `<section class="tsec">${th2('Your playlists', mine.length)}${plRows}</section>` : ''}
        ${cat === 'all' ? localBlock(q) : ''}
        ${restSongs.length ? `<section class="tsec">${th2('Songs', restSongs.length)}${five(tlist(restSongs, { query: r.showing || q, from: ['search', q] }, { hl: q }), restSongs.length)}<p class="fs-note">Wrong version? Hold the song and choose Not this version.</p></section>` : (cat === 'all' || cat === 'songs') && !mineIds.size && !top ? '<p class="hint">No songs found.</p>' : ''}
        ${cat === 'artists' ? (artists.length ? `${th2('Artists')}<div class="grid-cards">${artists.map(a => card(a.name, 'Artist', a.art, `data-go="artist" data-arg="${esc(a.id)}" data-name="${esc(a.name)}"`, true)).join('')}</div>` : '<p class="hint">No artists found.</p>') : shelf('Artists', artists.map(a => card(a.name, 'Artist', a.art, `data-go="artist" data-arg="${esc(a.id)}" data-name="${esc(a.name)}"`, true)).join(''))}
        ${cat === 'albums' ? ((r.albums || []).length ? `${th2('Albums')}<div class="grid-cards">${r.albums.map(a => card(a.title, [a.year, (a.artists || []).join(', ')].filter(Boolean).join(', '), a.art, `data-go="album" data-arg="${esc(a.id)}"`)).join('')}</div>` : '<p class="hint">No albums found.</p>') : shelf('Albums', (r.albums || []).map(a => card(a.title, [a.year, (a.artists || []).join(', ')].filter(Boolean).join(', '), a.art, `data-go="album" data-arg="${esc(a.id)}"`)).join(''))}`;
      out.querySelectorAll('.tophit[data-tint-art]').forEach(c => tintOf(c.dataset.tintArt).then(x => { if (x && c.isConnected) c.style.setProperty('--c', seamHex(x)); }));
      OrbitTerm.fitted(out); OrbitFind.scope(out); paintSigns(out);
      const nb = $('[data-browse]', out); if (nb) nb.onclick = () => { input.value = ''; input.oninput(); };
      const ex = $('[data-exact]', out); if (ex) ex.onclick = () => run(q, false, true);
      markPlaying();
      warm((r.songs || []).slice(0, 6));   // the likeliest taps start sooner
    } catch (e) {   // no answer from the internet: your own songs still are one
      if (my !== seq) return;
      const own = await call('searchLocal', q, 30).catch(() => []); if (my !== seq) return;
      local = { q, list: own }; out.innerHTML = localBlock(q) + errBox(e.message); markPlaying(true); $('[data-retry]', out).onclick = () => run(q);
    }
  };
  // As you type: what people usually search for (YouTube Music's suggestions) and the results themselves, updating live.
  // Orbit 2.1: suggestions as full-width rows (YouTube Music style): a magnifier, the text with what you typed in normal
  // weight and the rest bold, and an ↖ on the right that puts the suggestion into the box to keep typing (no search).
  const suggest = async q => {
    const list = await call('suggest', q).catch(() => []);
    if (input.value.trim() !== q) return;
    const ql = q.toLowerCase();
    const mark = x => (x.toLowerCase().startsWith(ql) ? `<i>${esc(x.slice(0, q.length))}</i>${esc(x.slice(q.length))}` : esc(x));
    sugg.innerHTML = list.filter(x => x.toLowerCase() !== ql).slice(0, 6).map(x => `<div class="sg-row"><button class="sg-go" data-q="${esc(x)}">${OrbitTerm.px('search', 1.2)}<span>${mark(x)}</span></button><button class="sg-fill" data-fill="${esc(x)}" aria-label="Fill in ${esc(x)}">${OrbitTerm.px('fill', 1.2)}</button></div>`).join('');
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
    if (x) { buzz('light'); call('removeSearch', x.dataset.xq).catch(() => {}).then(showRecent); return; }   // the × removes just this one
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

let libFilter = 'all', libSort = 'recent', libGrid = false;   // filter: all | playlists | songs | albums | artists
try { libSort = localStorage.getItem('libSort') || 'recent'; libGrid = localStorage.getItem('libGrid') === '1'; } catch { /* private mode */ }
const LIB_SORTS = [['recent', 'Recents'], ['added', 'Recently added'], ['az', 'Alphabetical'], ['creator', 'Creator'], ['plays', 'Most played']];
// Edit: select several things at once (null when not selecting). Keys: liked, recent, pl:<id>, ar:<id>, al:<id>.
let libPicked = null;
// Orbit 3.0 Library (Riot A): LIBRARY with round pencil (Edit), stats, + and gear buttons; chips Playlists · Songs ·
// Albums · Artists (tap again for everything); a sort row (⇅ Recents opens the Sort by sheet) with a grid/list
// switch. Liked songs is pinned first on its magenta-to-blue tile; artists are round. Edit: Select all · N SELECTED ·
// Done, tick circles, and the floating action bar.
function LibraryScreen(body) {
  body.classList.add('tm', 'tm-lib');
  let shown = [], got = null;
  // get() reads the library; paint() draws it from what was read, so a chip, the sort and the view answer at once
  const draw = async () => { await get(); paint(); }, sigOf = () => JSON.stringify([got.map(x => [x.key, x.title, x.sub, x.pic ? x.pic.length + x.pic.slice(-24) : 0, x.plays]), libFilter === 'songs' ? [...liked] : 0]); let sig = '';
  const get = async () => {
    await refreshLibrary();
    const [artists, albums, st, counts] = await Promise.all([call('libraryArtists').catch(() => []), call('libraryAlbums').catch(() => []),
      libSort === 'plays' ? call('stats', null).catch(() => null) : null, libSort === 'plays' ? call('playCounts').catch(() => ({})) : null]);
    const items = [
      { key: 'liked', kind: 'playlists', title: 'Liked songs', sub: `Playlist · ${plural(liked.size, 'song')}`, icon: 'heartOn', glyph: 'liked', attrs: 'data-go="liked"', pin: 1, creator: 'You' },
      { key: 'recent', kind: 'playlists', title: 'Recently played', sub: 'Playlist · automatic', icon: 'clock', glyph: 'recent', attrs: 'data-go="recent"', pin: 1, creator: 'Orbit' },
      ...playlists.map(p => { const html = plArt(p); return { key: `pl:${p.id}`, pic: coverOk(p.cover) ? p.cover : (p.arts || []).find(safeImg) || '', kind: 'playlists', id: p.id, title: p.name, sub: `Playlist · ${plural(p.count, 'song')}`, html, icon: html ? null : 'queue', attrs: `data-go="playlist" data-arg="${p.id}"`, added: p.at || 0, creator: p.spotify ? 'Spotify' : 'You', offline: offlinePl.includes(p.id) }; }),
      ...albums.map(a => ({ key: `al:${a.id}`, kind: 'albums', id: a.id, title: a.title, sub: `Album · ${a.artist || ''}`, art: a.art, attrs: `data-go="album" data-arg="${esc(a.id)}"`, creator: a.artist || '' })),
      // 4.5: artists you follow come first (with "Following"), then the ones from your library
      ...follows().map(a => ({ key: `ar:${a.id}`, kind: 'artists', id: a.id, title: a.name, sub: 'Artist · Following', art: a.art, round: true, attrs: `data-go="artist" data-arg="${esc(a.id)}" data-name="${esc(a.name)}"`, added: a.at || 0, creator: a.name })),
      ...artists.filter(a => !isFollowing(a.id)).map(a => ({ key: `ar:${a.id}`, kind: 'artists', id: a.id, title: a.name, sub: 'Artist', art: a.art, round: true, attrs: `data-go="artist" data-arg="${esc(a.id)}" data-name="${esc(a.name)}"`, creator: a.name })),
    ];
    if (st) {   // Most played: your plays (artists and albums from your stats; a playlist counts its songs' plays)
      const ar = new Map(st.topArtists.map(x => [x.id, x.plays])), al = new Map(st.topAlbums.map(x => [x.id, x.plays]));
      for (const x of items) x.plays = x.kind === 'artists' ? ar.get(x.id) || 0 : x.kind === 'albums' ? al.get(x.id) || 0 : 0;
    }
    got = items;
  };
  const paint = () => {
    const keep = $('#lib-chips', body), chipsAt = keep ? keep.scrollLeft : 0;
    shown = got.filter(x => libFilter === 'all' || x.kind === libFilter);
    const pinFirst = (a, b) => (b.pin || 0) - (a.pin || 0);
    if (libSort === 'az') shown = [...shown].sort((a, b) => pinFirst(a, b) || a.title.localeCompare(b.title));
    if (libSort === 'added') shown = [...shown].sort((a, b) => pinFirst(a, b) || (b.added || 0) - (a.added || 0));
    if (libSort === 'creator') shown = [...shown].sort((a, b) => pinFirst(a, b) || a.creator.localeCompare(b.creator) || a.title.localeCompare(b.title));
    if (libSort === 'plays') shown = [...shown].sort((a, b) => pinFirst(a, b) || (b.plays || 0) - (a.plays || 0));
    const sub = x => esc(x.sub.replace(' · ', ', ').replace(/^(Playlist|Album|Artist), $/, '$1'));
    const picOf = x => x.art || x.pic || '';
    const sortName = (LIB_SORTS.find(([k]) => k === libSort) || LIB_SORTS[0])[1];
    const n = libPicked ? libPicked.size : 0;
    const T = OrbitTerm;
    body.innerHTML = `<div class="mhead">${libPicked
        ? `<div class="fl-head"><button class="bk lib-all" data-pick-all><span>${n && n === shown.length ? 'Select none' : 'Select all'}</span></button><b class="lib-n">${n} selected</b><button class="bk lib-done" data-edit><span>Done</span></button></div>`
        : `<div class="fl-head"><h1>Library</h1><button data-edit aria-label="Edit: select several">${T.px('pencil', 1.7)}</button><button data-stats aria-label="Your stats">${T.px('stats', 1.7)}</button><button data-new aria-label="Create">${T.px('plus', 1.7)}</button><button data-settings aria-label="Settings">${T.px('gear')}</button></div><div class="fl-shelf"></div>`}
      <div class="tchips" id="lib-chips">${[['playlists', 'Playlists'], ['songs', 'Songs'], ['albums', 'Albums'], ['artists', 'Artists']].map(([k, l]) => `<button class="chip ${libFilter === k ? 'on' : ''}" data-lf="${k}" aria-pressed="${libFilter === k}">${l}</button>`).join('')}</div>
      ${libFilter === 'songs' ? '' : `<div class="fl-bar">${bk(`Sort: ${sortName}`, 'data-sort')}${bk(libGrid ? 'List' : 'Covers', 'data-view-mode')}</div>`}</div>${libPicked ? '' : '<div class="lib-dl"></div>'}
      ${libFilter === 'songs' ? '<div class="lib-songs"></div>' : `<div class="lib-list ${libPicked ? 'picking' : ''} ${libGrid ? 'grid' : ''}">${shown.map((x, i) => (libPicked
        ? llRow(`class="ll ${libPicked.has(x.key) ? 'picked' : ''}" data-pick="${esc(x.key)}" aria-pressed="${libPicked.has(x.key)}"`, `<i class="ll-c">${T.px('tick', 1.2)}</i>`, llPic(x), esc(x.title), sub(x)).replace('class="ll" ', '')
        : llRow(x.attrs, i + 1, llPic(x), esc(x.title), sub(x)))).join('') || OrbitRest.blank('note', 'Nothing here yet', 'Save albums, follow artists or make a playlist and they show up here.', bk('Browse', 'data-tabto="search"'))}</div>`}`;
    sig = sigOf(); paintSigns(body); $('#lib-chips', body).scrollLeft = chipsAt; drawAll();
    { const sh = $('.fl-shelf', body); if (sh) OrbitFind.shelf(sh, shown.map(x => ({ ...x, pic: picOf(x) }))); }
    if (libFilter === 'songs') {   // Songs: your liked songs, as rows
      const box = $('.lib-songs', body);
      call('likes').then(list => { box.innerHTML = list.length ? `<section class="tsec">${th2('Songs you like', list.length)}${tlist(list, { from: ['playlist', 'Liked songs'] })}</section>` : OrbitRest.blank('heart', 'No liked songs yet', 'Tap the heart on any song and it lands here.', bk('Browse', 'data-tabto="search"')); markPlaying(); }).catch(e => { box.innerHTML = errBox(e.message); });
    }
    drawPickBar();
    $('#lib-chips', body).onclick = e => { const c = e.target.closest('[data-lf]'); if (c) { buzz('selection'); libFilter = libFilter === c.dataset.lf ? 'all' : c.dataset.lf; paint(); } };
    if ($('[data-sort]', body)) $('[data-sort]', body).onclick = () => sheet('<div class="sheet-title">Sort by</div>', LIB_SORTS.map(([k, l]) => [l, k, k === libSort ? 'checked' : '']), k => {
      if (!k || k === libSort) return;
      libSort = k; try { localStorage.setItem('libSort', k); } catch { /* private mode */ }
      if (k === 'plays') draw(); else paint();   // most played needs your stats
    }, 'float cancel');
    if ($('[data-view-mode]', body)) $('[data-view-mode]', body).onclick = () => { buzz('selection'); libGrid = !libGrid; try { localStorage.setItem('libGrid', libGrid ? '1' : '0'); } catch { /* private mode */ } paint(); };
    $('[data-edit]', body).onclick = () => { buzz('medium'); libPicked = libPicked ? null : new Set(); paint(); };
    const all = $('[data-pick-all]', body);
    if (all) all.onclick = () => { buzz('selection'); libPicked = libPicked.size === shown.length ? new Set() : new Set(shown.map(x => x.key)); paintPicks(); };
    if (libPicked && $('.lib-list', body)) {
      // a tap ticks it at once (no reload of the whole library)
      $('.lib-list', body).onclick = e => { const b = e.target.closest('[data-pick]'); if (!b) return; buzz('selection'); const k = b.dataset.pick; libPicked.has(k) ? libPicked.delete(k) : libPicked.add(k); paintPicks(); };
    }
    const on = (sel, fn) => { const b = $(sel, body); if (b) b.onclick = fn; };
    on('[data-stats]', () => go('stats'));
    on('[data-settings]', () => go('settings'));
    // The + sheet, like the desktop's New menu.
    on('[data-new]', () => sheet('<div class="sheet-title">Create</div>', [
      mi('Playlist', 'playlist', 'queue'),
      mi('Import from Spotify', 'spotify', 'download'),
      ...(current() ? [mi('Radio from what\'s playing', 'radio', 'live')] : [])], async act => {
      if (act === 'playlist') newPlaylist();
      if (act === 'spotify') spotifyImport();
      if (act === 'radio' && current()) send('radio', { track: current() });
    }, 'float'));
  };
  // Download all: every liked song and every playlist, then how far it is. Taking downloads off is in Settings.
  const drawAll = () => call('offlineState').then(st => {
    const box = $('.lib-dl', body); if (!box) return; const left = st.total - st.have; box.hidden = !st.total;
    const s = `${st.all}${st.total}${st.have}`; if (box.dataset.s === s) return; box.dataset.s = s;
    box.innerHTML = st.all && !left ? `<p>${OrbitTerm.px('tick', 1.6)}<b>All ${plural(st.total, 'song')} on this phone</b></p>`
      : `<button data-dl-all>${OrbitTerm.px('down', 1.7)}<b>${st.all ? 'Downloading' : 'Download all'}</b><small>${st.all ? `${st.have} of ${st.total}` : plural(left, 'song')}</small>${st.all ? `<i class="blocks" style="--p:${(st.have / st.total).toFixed(3)}"></i>` : ''}</button>`;
    const b = $('[data-dl-all]', box);
    if (b) b.onclick = async () => {
      if (!st.all && !await confirmBox(`Download ${plural(left, 'song')}?`, `About ${left * 3.6 >= 1000 ? `${(left * 3.6 / 1000).toFixed(1)} GB` : `${Math.max(1, Math.round(left * 3.6))} MB`}. Wi-Fi is best. Keep Orbit open or playing while it works.`, 'Download')) return;
      buzz('success'); await call('downloadAll'); await refreshOffline(); drawAll(); toast(NATIVE ? (st.all ? 'Fetching what is missing' : 'Downloading your library') : 'Downloads work in the iPhone app');
    };
  }).catch(() => {});
  const offl = () => { if (!body.isConnected) return removeEventListener('orbit-offline', offl); drawAll(); }; addEventListener('orbit-offline', offl);
  const paintPicks = () => {
    if (!libPicked) return;
    body.querySelectorAll('.lib-list [data-pick]').forEach(b => {
      const on = libPicked.has(b.dataset.pick);
      b.classList.toggle('picked', on); b.setAttribute('aria-pressed', on);
    });
    const n = libPicked.size, all = $('[data-pick-all]', body); if (all) all.firstElementChild.textContent = n && n === shown.length ? 'Select none' : 'Select all';
    const c = $('.lib-n', body); if (c) c.textContent = `${n} selected`;
    drawPickBar();
  };
  const drawPickBar = () => pickBar(libPicked, act => pickAction(act, () => load(body, draw)));
  const screen = body.closest('.screen');
  hideHeaderOnScroll(screen, '.mhead');
  pullToRefresh(screen, body, () => draw().catch(e => toast(e.message)));
  load(body, draw);
  // back in the Library: a like, a follow or a new song in a playlist shows, and the page stays where it was
  screen._fresh = async () => { if (!got || libPicked) return; await get(); if (libPicked || sigOf() === sig) return; const y = screen.scrollTop; paint(); screen.scrollTop = y; };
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
  const n = picked.size, lists = pickedLists(picked).length;
  el.innerHTML = `<span class="la-n">${n ? `${n} selected` : 'Select items'}</span><div class="la-btns">
    <button data-pick-act="play" ${n ? '' : 'disabled'}>${OrbitTerm.px('play', 1.6)}<b>Play</b></button>
    <button data-pick-act="queue" ${n ? '' : 'disabled'}>${OrbitTerm.px('queue', 1.6)}<b>Queue</b></button>
    <button data-pick-act="addto" ${n ? '' : 'disabled'}>${OrbitTerm.px('plus', 1.6)}<b>Playlist</b></button>
    <button data-pick-act="download" ${lists ? '' : 'disabled'}>${OrbitTerm.px('down', 1.6)}<b>Download</b></button>
    <button class="danger" data-pick-act="delete" ${lists ? '' : 'disabled'}>${OrbitTerm.px('bin', 1.6)}<b>Delete</b></button></div>`;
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
    if (act === 'download') {
      for (const id of lists) await call('setPlaylistOffline', id, true);
      await refreshOffline();
      toast(`Downloading ${plural(lists.length, 'playlist')}`);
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
  ? `<div class="st-pc"><b>${esc(st.host)}</b><small>${st.lastSync ? `Synced ${ago(st.lastSync)}` : 'Not synced yet'}</small></div>
     <p class="st-note">${st.pending ? `${plural(st.pending, 'change')} waiting: sent next time your PC is reachable. ` : ''}Likes, playlists and stats stay the same on both.${st.version && st.version < 3 ? ' Update Orbit on your PC for quicker, safer syncing.' : ''}</p>
     ${st.error ? `<p class="st-note bad">${esc(st.error)}</p>` : ''}${bgLine() ? `<p class="st-note">${esc(bgLine())}</p>` : ''}
     <div class="pt-btns">${bk('Sync now', 'data-sync')}${bk('Unlink', 'data-unlink')}</div>`
  : `<p class="st-note">Link Orbit on your PC to share likes, playlists and stats. Everything else works without it.</p><div class="pt-btns">${bk('Link a PC', 'data-link')}</div>`);
function pcActions(body, redraw) {
  const on = (sel, fn) => { const b = $(sel, body); if (b) b.onclick = fn; };
  on('[data-sync]', async () => { const lk = $('.st-link', body); if (lk) lk.sync(); toast('Syncing…'); const wait = new Promise(r => setTimeout(r, 1200)); const st = await call('syncNow').catch(e => ({ ok: false, problem: e.message })); await wait; toast(st.ok ? 'Synced' : st.problem); refreshLibrary(); redraw(); });
  on('[data-unlink]', async () => { if (await confirmBox('Unlink this PC?', 'Everything stays on this phone and on the PC. They just stop syncing.', 'Unlink')) { await call('unlinkPc'); redraw(); } });
  on('[data-link]', async () => {
    let host = '';
    host = await ask('PC address (Orbit on the PC: Settings › iPhone)', '', { caps: 'off', mode: 'url', action: 'Next' }); if (!host) return;
    // the PC shows "CODE @ address:port": pasted whole, both are taken from it
    const both = host.match(/([A-Za-z0-9-]{6,})\s*@\s*((?:https?:\/\/)?[\w.-]+(?::\d+)?)/);
    if (both) {
      host = both[2];
      toast('Linking…');
      try { await call('linkPc', host, both[1]); toast('Linked to your PC'); refreshLibrary(); } catch (e) { sheet(`<div class="sheet-title">Couldn't link<small>${esc(e.message)}</small></div>`, [['OK', 'ok']], () => {}); }
      return redraw();
    }
    host = host.replace(/\s+/g, '');
    const ok = await ask('Pairing code', '', { caps: 'characters', go: true, action: 'Link', busy: 'Linking to your PC…',
      check: async code => { await call('linkPc', host, code); return true; } });
    if (ok) { toast('Linked to your PC'); refreshLibrary(); }
    redraw();
  });
}

// Orbit 3.0 pages (Riot A). Each page's header takes its own cover's colour (--c, clamped like the seam).
const colourOf = (el, art, prop = '--c') => tintOf(art).then(c => { if (c && el.isConnected) el.style.setProperty(prop, seamHex(c)); });
const playRow = (k, extra = '') => `<div class="act-row">${extra}<button class="rbtn" data-shuffle="${k}" aria-label="Shuffle">${icon('shuffle')}</button><span class="sp"></span><button class="lime-play" data-play="${k}:0" aria-label="Play">${icon('play')}</button></div>`;
// Artist (Tour poster): a duotone header from the photo in the colour of your most played cover of theirs, the name
// huge and overhanging its bottom edge (shrunk to fit two lines), a "you: N plays" sticker, Shuffle, Radio and Play;
// Popular ranked by your plays first, then YouTube Music's own order (its views).
// Orbit 4.2 (Chroma-style artist names): the name as poster type, one of three treatments picked per artist: huge
// condensed caps fitted to the width, a script first name over huge caps, or caps with stacked echoes. Each letter rises
// in when the page opens; the fill takes the artist's colour.
function axName(name, force) {
  let h = 2166136261; for (const c of name) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const words = name.trim().split(/\s+/).filter(Boolean);
  const style = force != null ? force : words.length > 1 ? (h >>> 0) % 3 : [0, 2][(h >>> 0) % 2];
  let n = 0;
  const letters = w => [...w].map(ch => (ch === ' ' ? '<i class="sp">&nbsp;</i>' : `<i style="--i:${n++}">${esc(ch)}</i>`)).join('');
  const mega = w => `<span class="axw" data-text="${esc(w)}">${letters(w)}</span>`;
  // Orbit 4.4: three clean name styles (heavy caps, editorial serif, tight lowercase), no outlines, echoes or script
  const inner = (words.length > 3 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : words).map(mega).join('');
  return `<h1 class="ax-name axn-${style}" aria-label="${esc(name)}">${inner}</h1>`;
}
// each line of the name is sized to fill the width (short names get very big, long ones still fit)
function fitAxName(hero, max = 132) {
  const box = $('.ax-name', hero); if (!box) return;
  const run = () => {
    const W = Math.min(hero.clientWidth - 36, 560);
    box.querySelectorAll('.axw').forEach(w => {
      w.style.fontSize = '100px';
      const k = W / Math.max(1, w.scrollWidth);
      w.style.fontSize = `${Math.max(26, Math.min(max, Math.floor(100 * k)))}px`;
    });
  };
  run();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (hero.isConnected) run(); });
}
// Orbit 4.5: one hero controller for the artist and album pages. Only the decorative photo moves (a little slower than
// the page, so it seems to sit behind it) and a veil over it deepens; the name, the line under it and the buttons are
// ordinary page content and scroll with the page exactly (4.4 drifted and faded the name on its own, which is how
// "VIDEOCLUB" ended up under its own sub line). Transforms and opacity on two elements, once per frame, painted once at
// the start (a restored page is right at once), repainted on resize, and everything is removed with the page.
function heroScroll(body, hero, parts) {
  const scr = body.closest('.screen') || body, ph = $(parts.photo, hero), veil = parts.veil ? $(parts.veil, hero) : null;
  if (!ph) return () => {};
  let raf = 0, H = 0, gone = false;
  const paint = () => {
    raf = 0;
    if (!hero.isConnected) { dispose(); return; }
    H = H || ph.offsetHeight || 420;
    const y = scr.scrollTop;
    if (y <= 0) ph.style.transform = y < 0 ? `translate3d(0,${y.toFixed(1)}px,0) scale(${(1 - y / H).toFixed(3)})` : '';
    else ph.style.transform = `translate3d(0,${(Math.min(y, H) * 0.18).toFixed(1)}px,0)`;
    ph.style.opacity = String(1 - Math.max(0, Math.min(1, y / H)));
    if (veil) veil.style.opacity = '0';
  };
  const on = () => { if (!raf && !gone) raf = requestAnimationFrame(paint); };
  const resize = () => { H = 0; on(); };
  function dispose() { if (gone) return; gone = true; scr.removeEventListener('scroll', on); removeEventListener('resize', resize); if (raf) cancelAnimationFrame(raf); }
  scr.addEventListener('scroll', on, { passive: true });
  addEventListener('resize', resize, { passive: true });
  paint();
  return dispose;
}
// The page takes the artist's (or album's) colour: the screen's background blends from it at the top to the app's
// background further down, so the faded photo, the buttons and the list share one colour (Chroma's look).
function pageColour(body, colour) {
  const scr = body.closest('.screen'); if (!scr || !colour) return;
  scr.style.setProperty('--pc', colour); scr.classList.add('tinted');
}
// Orbit 4.5: artists you follow (on this phone): the round button on artist pages, and Library's Artists.
const FOLLOW_LS = 'orbit.follow.v1';
const follows = () => { try { return JSON.parse(localStorage.getItem(FOLLOW_LS) || '[]') || []; } catch { return []; } };
const isFollowing = id => follows().some(x => x.id === id);
function setFollow(a, on) {
  const l = follows().filter(x => x.id !== a.id);
  if (on) l.unshift({ id: a.id, name: a.name, art: a.art || null, at: Date.now() });
  try { localStorage.setItem(FOLLOW_LS, JSON.stringify(l.slice(0, 500))); } catch { /* full */ }
}
// Orbit 4.5 (Chroma's artist pages): the artist's photo fills the top of the page, edge to edge and slowly moving (a
// slow push-in and drift, so the portrait is alive rather than a still); it melts into the page's own colour, taken
// from the photo. Over its lower part: the artist's name (their real wordmark when a clean one exists, else type in
// the artist's own treatment), the audience line, and three buttons: i (about), a big white play/pause and follow.
// Then "You liked", Popular (each song's cover, its play count, the playing one marked) and the releases.
// The name is drawn once: the page waits up to 0.7 s for the wordmark check (instant from cache after the first
// visit) and shows whichever is ready, so nothing is painted over a moment later. The photo is YouTube Music's own
// at full size; it is never swapped for another source's picture after it appears.
function ArtistScreen(id) {
  return (body, setTitle) => load(body, async () => {
    body.classList.add('tm'); body.closest('.screen').classList.add('tm-screen'); ArtistTop.early(body, id);
    const [a, counts, mine, likes] = await Promise.all([call('artist', id), call('playCounts').catch(() => ({})), call('artistPlays', id).catch(() => 0), call('likes').catch(() => [])]);
    setTitle(a.name || '');
    const songs = (a.songs || []).slice();
    const liked = likes.filter(t => (t.artists || []).some(x => (x.id && x.id === id) || (x.name && a.name && x.name.toLowerCase() === a.name.toLowerCase())));
    const k = reg(songs, { from: ['artist', a.name] });
    const photo = bigArt(a.art) || (songs[0] && songs[0].art) || '';
    ArtistTop.fill(body, `${ArtistTop.html({ a, art: photo, key: k, mine, followed: isFollowing(id), esc })}
      <section class="tsec">${th2('Popular', liked.length ? `<button data-ax-liked>${liked.length} liked</button>` : '')}${tlist(songs.slice(0, 10), { from: ['artist', a.name] }, { stat: true })}</section>
      ${shelf('Albums and singles', (a.albums || []).map(x => card(x.title, x.year || '', x.art, `data-go="album" data-arg="${esc(x.id)}"`)).join('')) || `<section class="tsec">${th2('Albums and singles')}</section>`}`);
    const last = [...body.querySelectorAll('h2.th2')].find(h => /^Albums and singles/.test(h.textContent)); last.insertAdjacentHTML('beforeend', '<button data-ax-disco>All releases</button>');
    ArtistTop.wire($('.at', body), { a, id, art: photo, songs, key: k });
    if (window.OrbitMeta && a.name) window.OrbitMeta.discography(a.name).then(l => { const b = $('[data-ax-disco]', body); if (l && l.length && b) b.textContent = plural(l.length, 'release'); }).catch(() => {});
    const fb = $('[data-ar-follow]', body);
    fb.onclick = () => { const on = !isFollowing(id); setFollow(a, on); buzz(on ? 'success' : 'light'); fb.classList.toggle('on', on); fb.setAttribute('aria-pressed', on); $('span', fb).textContent = on ? 'Followed' : 'Follow'; toast(on ? `Following ${a.name}` : `Unfollowed ${a.name}`); };
    $('[data-ax-disco]', body).onclick = () => push(DiscographyScreen(a));
    const lk = $('[data-ax-liked]', body); if (lk) lk.onclick = () => push(ListScreen(`Liked, ${a.name}`, async () => liked, 'liked'));
    $('[data-ax-info]', body).onclick = () => push(ArtistInfoScreen(a, id));
  }, 'artist');
}
// the big button on an open artist page follows play and pause
function syncArtistPlay() { ArtistTop.sync(); }
// The artist's name as type, in their treatment: 0 heavy sans caps, 1 high-contrast serif caps, 2 bold italic lowercase,
// 3 script (Chroma's showcase has all four kinds). Sized so the longest line fills the width, never more than 2 lines.
function arName(name, t) {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [words.join(' ')];
  const T = t == null ? 0 : t;
  return `<h1 class="arn arn-${T}">${lines.map(l => `<span class="arl">${esc(T === 2 ? l.toLowerCase() : l)}</span>`).join('')}</h1>`;
}
function fitArName(box) {
  // Measure each line as an inline box so the width is the text's own width, then shrink until it fits (two passes,
  // because letter-spacing and kerning don't scale perfectly linearly).
  const run = () => {
    const W = Math.min(box.clientWidth || innerWidth - 48, 520) - 4;
    box.querySelectorAll('.arl').forEach(l => {
      l.style.display = 'inline-block';
      let fs = 100; l.style.fontSize = fs + 'px';
      for (let i = 0; i < 3; i++) {
        const w = l.getBoundingClientRect().width || 1;
        if (w <= W && i > 0) break;
        fs = Math.max(20, Math.min(84, Math.floor(fs * W / w)));
        l.style.fontSize = fs + 'px';
      }
      l.style.display = '';
    });
  };
  run();
  requestAnimationFrame(() => { if (box.isConnected) run(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (box.isConnected) run(); });
}

// Orbit Lab: Discography (from the artist page): every release from iTunes, newest first, with All / Albums / Singles
// and EPs chips. A tap opens the release in Orbit (found on YouTube Music by title; a toast when it isn't there).
// About an artist: their picture, the facts, your history with them, and a bar for every year they released something.
function ArtistInfoScreen(a, id) {
  return (body, setTitle) => load(body, async () => {
    setTitle(''); body.classList.add('tm', 'tm-ax'); body.closest('.screen').classList.add('tm-screen');
    const M = window.OrbitMeta, mine = await call('artistMine', id, a.name).catch(() => ({ plays: 0, ms: 0, first: 0, top: [] })), songs = mine.top || [];
    const when = ms => new Date(ms).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
    const facts = o => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
    const pic = bigArt(a.art) || (a.songs && a.songs[0] && a.songs[0].art) || '';
    body.innerHTML = `<div class="ax-pic"><canvas aria-hidden="true"></canvas></div><div class="ax-name"><span data-fit="54" data-h="116"><h1>${esc(a.name)}</h1></span></div>
      <section class="tsec">${th2('Who')}<dl class="ax-facts" data-who>${facts({ Listeners: (a.listeners || '').replace(/ monthly listeners?/i, ' a month') })}</dl></section>
      <section class="tsec">${th2('You and them')}${mine.plays ? `<dl class="ax-facts">${facts({ Plays: mine.plays.toLocaleString(), Listened: duration(mine.ms), 'First play': when(mine.first) })}</dl>` : '<p class="ax-none">You haven\'t played them yet.</p>'}</section>
      ${songs.length ? `<section class="tsec">${th2('Your most played')}${tlist(songs, { from: ['artist', a.name] }, { stat: true })}</section>` : ''}
      <section class="tsec" data-years hidden></section>`;
    const cv = $('.ax-pic canvas', body); if (pic) OrbitTerm.live(cv, () => OrbitTerm.dither(cv, pic, { cell: 3 })); OrbitTerm.fitted($('.ax-name', body));
    if (!M || !a.name) return;
    M.artistInfo(a.name).then(v => { const d = $('[data-who]', body); if (d && v) d.insertAdjacentHTML('beforeend', facts({ Genre: v.genre, From: v.country, Since: v.formed })); if (d && !d.children.length) d.closest('section').hidden = true; }).catch(() => {});
    M.discography(a.name).then(l => {
      const box = $('[data-years]', body), by = {}; (l || []).forEach(r => { if (+r.year) (by[r.year] ??= []).push(r); }); const ys = Object.keys(by).map(Number).sort((x, y) => x - y); if (!box || ys.length < 2) return;
      const all = []; for (let y = ys[0]; y <= ys[ys.length - 1]; y++) all.push(y); const top = Math.max(...ys.map(y => by[y].length)); box.hidden = false;
      box.innerHTML = `${th2('Releases by year', l.length)}<div class="ax-years">${all.map(y => `<i style="--h:${by[y] ? Math.max(.08, by[y].length / top) : 0}"></i>`).join('')}</div><p class="ax-ends"><span>${ys[0]}</span><span>${ys[ys.length - 1]}</span></p>${bk('See all releases', 'data-ax-all', 'wide')}`;
      $('[data-ax-all]', box).onclick = () => push(DiscographyScreen(a));
    }).catch(() => {});
  });
}
function DiscographyScreen(a) {
  return (body, setTitle) => {
    setTitle('Discography');
    let filter = 'all', list = [];
    const draw = () => {
      const rows = list.filter(r => filter === 'all' || (filter === 'albums' ? r.kind === 'Album' : r.kind !== 'Album'));
      body.classList.add('tm'); body.closest('.screen').classList.add('tm-screen');
      body.innerHTML = `<div class="tplain"><small>${esc(a.name)}</small><h1>Releases</h1><p>${plural(list.length, 'release')}</p></div>
        <div class="tchips dx-chips">${[['all', 'All'], ['albums', 'Albums'], ['singles', 'Singles and EPs']].map(([k, l]) => `<button class="chip${k === filter ? ' on' : ''}" data-dx="${k}">${l}</button>`).join('')}</div>
        <div class="dx-list">${rows.map((r, i) => `${!i || rows[i - 1].year !== r.year ? th2(String(r.year || 'No date')) : ''}<button class="dx-row" data-dxi="${list.indexOf(r)}"><span class="ln">${i + 1}</span>${img(r.art, 'dx-art')}<span class="meta"><span class="t">${esc(r.title)}</span><span class="s">${esc([r.kind, r.tracks ? plural(r.tracks, 'song') : ''].filter(Boolean).join(', '))}</span></span></button>`).join('') || '<p class="hint">Nothing found.</p>'}</div>`;
      body.querySelectorAll('[data-dx]').forEach(b => { b.onclick = () => { filter = b.dataset.dx; draw(); }; });
      body.querySelectorAll('[data-dxi]').forEach(b => { b.onclick = () => openRelease(list[+b.dataset.dxi]); });
    };
    async function openRelease(r) {
      const n = window.OrbitMeta.norm, mineYT = (a.albums || []).find(x => n(x.title) === n(r.title));
      if (mineYT) return go('album', mineYT.id);
      toast('Finding it…');
      try {
        const res = await call('searchSmart', `${r.title} ${a.name}`, 'albums');
        const hit = ((res && res.albums) || []).find(x => n(x.title) === n(r.title)) || ((res && res.albums) || []).find(x => n(x.title).startsWith(n(r.title)));
        if (hit) go('album', hit.id); else toast('Not on YouTube Music');
      } catch (e) { toast(e.message); }
    }
    load(body, async () => {
      list = window.OrbitMeta ? await window.OrbitMeta.discography(a.name) : [];
      if (!list.length) list = (a.albums || []).map(x => ({ title: x.title, year: x.year || '', date: String(x.year || ''), kind: 'Album', art: x.art, tracks: 0 })).sort((x, y) => String(y.date).localeCompare(String(x.date)));
      draw();
    });
  };
}

// Orbit 4.5 (Chroma's "Covers that move"): the album page opens on its cover, edge to edge under the status bar,
// alive (a slow push-in with a soft travelling light; with CD mode the disc slides out of its sleeve and turns while
// this album plays), melting into the page in the cover's colour. Over its lower part: the title as a wordmark, the
// artist, "Album · year · N songs", then shuffle, a white Play/Pause pill and +. The songs follow, numbered.
// The same cover goes to the player and the Lock Screen. (Albums with a real motion cover on Apple Music are not
// reachable from Orbit, so the motion is Orbit's own, made from the cover.)
function AlbumScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const [a, counts] = await Promise.all([call('album', id), call('playCounts').catch(() => ({}))]);
    setTitle(a.title || '');
    const total = (a.tracks || []).reduce((n, t) => n + (t.duration || 0), 0);
    const k = reg(a.tracks, { from: ['album', a.title] });
    const moving = !window.OrbitLab || window.OrbitLab.get('coverMotion') !== 'off';
    const cd = window.OrbitLab && window.OrbitLab.get('albumHero') === 'cd';
    const by = (a.artists || []).join(', ');
    const big = bigArt(a.art) || a.art;
    const mine = () => !!current() && (a.tracks || []).some(t => t.id === current().id);
    const plays = (a.tracks || []).reduce((n, t) => n + (counts[t.id] || 0), 0), best = mostPlayed(a.tracks || [], counts);
    body.innerHTML = `${pageTop({ cls: 'al', kind: 'Album', title: a.title || '', pic: `${img(big, '', true)}`,
        by: `<button data-al-artist>${esc(by)}</button>`, facts: fact('Year', esc(a.year)) + fact('Songs', `${(a.tracks || []).length}${total ? `, ${duration(total * 1000)}` : ''}`) + fact('Your plays', plays ? plays.toLocaleString() : '') + fact('Most played', best && esc(best.title)),
        btns: `${bk('Play', 'data-al-play')}${bk('Shuffle', `data-shuffle="${k}"`)}<button class="bk dots" data-al-add aria-label="Add this album">${OrbitTerm.px('plus')}</button>` })}
      <div class="pg-art" hidden></div>
      <div class="alb-tracks">${tlist(a.tracks, { from: ['album', a.title] }, { number: true, plays: counts, top: best ? counts[best.id] : 0 })}</div>`;
    const hero = paintTop(body, { url: safeImg(a.art), songs: a.tracks || [], key: k, plays: counts });
    hero.dataset.alSongs = k;
    window.OrbitAlbumArt($('.pg-art', body), a.tracks || [], safeImg(a.art), k);
    syncAlbumPlay();
    $('[data-al-play]', body).onclick = () => { if (mine()) { buzz('medium'); send('toggle'); } else play(a.tracks, 0); };
    $('[data-al-add]', body).onclick = () => sheet(`<div class="sheet-title">${esc(a.title)}<small>${esc(by)}</small></div>`,
      [['Add to queue', 'q'], ['Add to a playlist…', 'pl'], ['Play next', 'next']], key => {
        if (key === 'q') { a.tracks.forEach(t => send('addToQueue', { track: t })); toast('Added to queue'); }
        if (key === 'next') { a.tracks.slice().reverse().forEach(t => send('playNext', { track: t })); toast('Playing next'); }
        if (key === 'pl') addToPlaylistSheet(a.tracks);
      }, 'float');
    const ab = $('[data-al-artist]', body);
    if (ab) ab.onclick = () => { const ar = (a.tracks || []).flatMap(t => t.artists || []).find(x => x && x.id); if (ar) go('artist', ar.id); };
  }, 'album');
}
// Play/Pause on an open album page, and its disc turns only while that album plays (audit #9)
function syncAlbumPlay() {
  document.querySelectorAll('.pt.al').forEach(h => {
    const r = fromRef(`${h.dataset.alSongs || ''}:0`), mine = !!(r && current() && r.tracks.some(t => t.id === current().id));
    const on = mine && P.playing;
    h.classList.toggle('spinning', on);
    const b = $('[data-al-play]', h); if (!b) return;
    const k = on ? 'pause' : 'play';
    if (b.dataset.k !== k) { b.dataset.k = k; $('span', b).textContent = on ? 'Pause' : 'Play'; }
  });
}

// Liked songs, Recently played and charts: the Playlist header (colour flood); Liked has the gradient heart tile.
// Charts: ranks in display type (no movement marks: the chart data has none).
function ListScreen(title, fetchTracks, kind = 'list') {
  return (body, setTitle) => {
    setTitle(title);
    const draw = async () => {
      const tracks = await fetchTracks(), ids = tracks.map(t => t.id).join();
      if (kind === 'liked' || kind === 'recent') body.closest('.screen')._fresh = async () => { if ((await fetchTracks()).map(t => t.id).join() !== ids) load(body, draw); };
      const art = (tracks.find(t => safeImg(t.art)) || {}).art;
      const secs = tracks.reduce((n, t) => n + (+t.duration || 0), 0);
      const k = reg(tracks, { from: [kind === 'chart' ? 'chart' : 'playlist', title] });
      const counts = await call('playCounts').catch(() => ({})), plays = tracks.reduce((n, t) => n + (counts[t.id] || 0), 0), best = mostPlayed(tracks, counts);
      const from = [kind === 'chart' ? 'chart' : 'playlist', title];
      body.innerHTML = `${pageTop({ cls: 'pl', kind: kind === 'chart' ? 'Chart' : 'Playlist', title, pic: '<canvas aria-hidden="true"></canvas>',
          facts: fact('Songs', `${tracks.length}${secs ? `, ${duration(secs * 1000)}` : ''}`) + fact('Your plays', plays ? plays.toLocaleString() : '') + fact('Most played', best && esc(best.title)),
          btns: tracks.length ? `${bk('Play', `data-play="${k}:0"`)}${bk('Shuffle', `data-shuffle="${k}"`)}` : '' })}
        ${tracks.length ? longList(body, tracks, { from }) : OrbitRest.blank(kind === 'liked' ? 'heart' : 'planet', kind === 'liked' ? 'No liked songs yet' : 'Nothing here yet', kind === 'liked' ? 'Tap the heart on any song and it lands here.' : 'Songs show up here as you play them.', bk('Browse', 'data-tabto="search"'))}`;
      restRows(body); paintTop(body, { sign: kind === 'liked' ? 'liked' : kind === 'recent' ? 'recent' : 'chart', songs: tracks, key: k, plays: counts });
    };
    load(body, draw, 'list');
  };
}

// Playlist (Colour flood): a header in the playlist's cover colour, the cover centred with a strip of tape, the name
// big and overlapping (tap to rename), "You · N songs · time", then Download, Shuffle, ⋯ and the lime Play.
function PlaylistScreen(id) {
  return (body, setTitle) => {
    let drawn = ''; const sigOf = p => JSON.stringify([p.name, p.tracks.map(t => t.id), p.cover ? p.cover.length + p.cover.slice(-24) : 0]);
    const draw = async () => {
      const p = await call('playlist', id);
      if (!p || p.id == null) { body.innerHTML = OrbitRest.blank('note', 'This playlist is gone', 'It was deleted. Its songs are still in your library.', bk('Open Library', 'data-tabto="library"')); return; }
      setTitle(p.name);
      const art = coverOk(p.cover) && !p.cover.startsWith('data:') ? p.cover : (p.arts || [])[0] || (p.tracks.find(t => safeImg(t.art)) || {}).art;
      const redraw = () => load(body, draw);
      drawn = sigOf(p);
      const down = offlinePl.includes(p.id), got = downloadState(p.tracks);
      const secs = p.tracks.reduce((n, t) => n + (+t.duration || 0), 0);
      const dlLabel = down ? got.say : 'Download';
      const k = reg(p.tracks, { from: ['playlist', p.name] });
      const counts = await call('playCounts').catch(() => ({})), plays = p.tracks.reduce((n, t) => n + (counts[t.id] || 0), 0), best = mostPlayed(p.tracks, counts), own = coverOk(p.cover);
      body.innerHTML = `${pageTop({ cls: `pl${own ? ' own' : ''}`, kind: p.spotify ? 'Playlist from Spotify' : 'Playlist', title: p.name, rename: `data-pl-rename aria-label="Rename ${esc(p.name)}"`, picAttrs: 'data-pl-cover aria-label="Playlist cover"', pic: own ? plArt(p) : '<canvas aria-hidden="true"></canvas>',
          facts: fact('Songs', `${p.tracks.length}${secs ? `, ${duration(secs * 1000)}` : ''}`) + fact('Your plays', plays ? plays.toLocaleString() : '') + fact('Most played', best && esc(best.title)),
          btns: `${p.tracks.length ? `${bk('Play', `data-play="${k}:0"`)}${bk('Shuffle', `data-shuffle="${k}"`)}` : bk('Add songs', 'data-pl-add')}${p.tracks.length ? `<button class="bk dots" data-pl-add aria-label="Add songs">${OrbitTerm.px('plus')}</button>` : ''}<button class="bk dots${down ? ' on' : ''}" data-pl-dl aria-pressed="${down}" aria-label="${dlLabel}">${OrbitTerm.px(down && got.all ? 'tick' : 'down')}</button><button class="bk dots" data-pl-menu aria-label="Playlist options">${OrbitTerm.px('more')}</button>` })}
        ${p.tracks.length ? `${down ? `<div class="tbar"><small>${got.say}</small></div>` : ''}
          ${longList(body, p.tracks, { playlistId: id, from: ['playlist', p.name], refresh: () => load(body, draw), redraw: () => draw().catch(e => toast(e.message)) }, { grip: true })}` : OrbitRest.blank('note', 'Empty so far', 'Tap Add songs to search, or to pick from a few suggestions.')}`;
      restRows(body); paintTop(body, art ? { url: art, zoom: 1.24, songs: p.tracks, key: k, plays: counts } : { sign: 'note', songs: p.tracks, key: k, plays: counts });
      $('[data-pl-cover]', body).onclick = () => playlistCoverMenu(p, redraw);
      body.querySelectorAll('[data-pl-add]').forEach(b => { b.onclick = () => push(AddSongsScreen(id, redraw)); });
      const dl = $('[data-pl-dl]', body); if (dl) dl.onclick = () => { if (offlinePl.includes(p.id) && p.tracks.every(t => offlineIds.has(t.id))) { buzz('light'); toast('Already on this phone. Remove downloads in Settings.'); } else setPlaylistDownload(id).then(redraw); };
      $('[data-pl-rename]', body).onclick = async () => { if (await renamePlaylist(id, p.name)) redraw(); };
      $('[data-pl-menu]', body).onclick = () => sheet(`<div class="sheet-title">${esc(p.name)}</div>`, [mi('Rename', 'rename', 'pencil'), mi('Change the cover', 'cover', 'camera'), SEP, mi('Delete playlist', 'delete', 'trash', 'danger')], async act => {
        if (act === 'rename' && await renamePlaylist(id, p.name)) redraw();
        if (act === 'cover') playlistCoverMenu(p, redraw);
        if (act === 'delete' && await deletePlaylist(id)) back();
      }, 'float');
    };
    load(body, draw);
    body.closest('.screen')._fresh = async () => { const p = await call('playlist', id); if (drawn && p && sigOf(p) !== drawn) load(body, draw); };
    // While it downloads only the count moves. The page is drawn again just once, when downloading starts.
    const count = async () => {
      if (!body.isConnected) return removeEventListener('orbit-offline', count);
      await refreshOffline(); const dl = $('[data-pl-dl]', body); if (!dl) return;
      const down = offlinePl.includes(+id); if (String(down) !== dl.getAttribute('aria-pressed')) return draw().catch(() => {});
      const say = $('.tbar small', body); if (!down || !say) return;
      const p = await call('playlist', id), got = downloadState(p.tracks); if (say.textContent === got.say) return;
      say.textContent = got.say; dl.setAttribute('aria-label', got.say); dl.innerHTML = OrbitTerm.px(got.all ? 'tick' : 'down');
    };
    addEventListener('orbit-offline', count);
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
    el.innerHTML = `<form class="namer"><header><b>${esc(title)}</b><button type="button" class="sq" data-no aria-label="Close">${icon('close')}</button></header>
      <div class="nm-top"><div class="nm-pic"><canvas aria-hidden="true"></canvas></div><div class="nm-panel"><small>Playlist</small><span data-fit="44" data-h="96"><h1></h1></span></div></div>
      <input value="${esc(value)}" maxlength="100" autocapitalize="sentences" enterkeyhint="done" aria-label="Name"><button class="bk go">${`<span>${esc(action)}</span>`}</button></form>`;
    el.hidden = false; el.classList.add('open', 'full');
    const input = $('input', el);
    OrbitRest.naming(input, $('canvas', el), $('h1', el));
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
  try { return await call('spotifySignIn', client); } catch (e) { spotifyProblem(e.message); return null; }
}
async function spotifyLists() {
  try { const lists = (await call('spotifyPlaylists')).filter(p => p.count > 0); if (!lists.length) toast('No playlists with songs on that Spotify account'); return lists; }
  catch (e) { spotifyProblem(e.message); return []; }
}
// A long Spotify problem (the dashboard steps) goes in a sheet with a way out, not a toast that vanishes.
function spotifyProblem(msg) {
  sheet(`<div class="sheet-title">Spotify<small>${esc(msg)}</small></div>`, [['Import from a link instead', 'link'], ['Open Spotify dashboard', 'dash']], k => {
    if (k === 'link') spotifyLinkImport();
    if (k === 'dash') send('open', { url: 'https://developer.spotify.com/dashboard' });
  });
}
// Orbit 4.2: a public playlist or album link, no Spotify sign-in (Spotify.swift fromLink).
async function spotifyLinkImport() {
  if (!NATIVE) return toast('Spotify import works in the iPhone app');
  const got = await ask('Spotify playlist or album link', '', { caps: 'off', mode: 'url', go: true, action: 'Import', busy: 'Reading it from Spotify…',
    check: async url => call('spotifyLink', url) });
  if (!got || !got.tracks) return;
  await importSpotifyPlaylist({ id: got.id, name: got.name, image: got.image, preset: got.tracks });
}
async function spotifyImport() {
  const how = await new Promise(done => sheet(`<div class="sheet-title">Import from Spotify<small>Paste a link to any public playlist or album (no sign-in), or sign in to pick from your own playlists.</small></div>`,
    [['Import from a link', 'link'], ['Sign in and pick playlists', 'signin']], done));
  if (how === 'link') return spotifyLinkImport();
  if (how !== 'signin') return;
  const st = await spotifyConnect(); if (!st) return;
  const lists = await spotifyLists(); if (!lists.length) return;
  sheet(`<div class="sheet-title">Import from Spotify<small>Signed in as ${esc(st.name || 'you')}. Each song is matched on YouTube Music.</small></div>`,
    [['Import everything', '*'], ...lists.map(p => [`${p.id === 'liked' ? 'Liked Songs' : p.name}\n${plural(p.count, 'song')}`, p.id]), ['Sign out of Spotify', 'out', 'danger']],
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
  try { tracks = p.preset || await call('spotifyTracks', p.id); } catch (e) { if (!step) toast(`${label}: ${e.message}`); return { error: e.message }; }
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
// Orbit 3.0 Settings (Riot A, grouped): PLAYER, LIBRARY, DOWNLOADS, YOUR PC, ABOUT. Lime group labels over rounded
// cards; lime switches. (No app icon picker: alternate icons don't ship in this release.)
const APP_VERSION = (window.APP_INFO && window.APP_INFO.version) || '6.6.1';
// Orbit 4.4: Settings, rebuilt. One card per subject, each row a coloured icon, a short name and its value on the right
// (no paragraphs); switches where it is on/off. Everything that was experimental is gone or folded in.
function SettingsScreen(body, setTitle) {
  setTitle('Settings');
  body.classList.add('tm', 'tm-set');
  const row = (attr, label, sub, value = '', cls = '') => `<button class="st-row ${cls}" ${attr}><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><em>${esc(value)}</em></button>`;
  const sw = (key, on, label, sub) => `<button class="st-row" data-sw="${key}" role="switch" aria-checked="${on}"><span><b>${esc(label)}</b><small>${esc(sub)}</small></span><em class="${on ? 'on' : ''}">${on ? 'On' : 'Off'}</em></button>`;
  const sec = (k, title, inner) => `<section class="st-sec" data-sec="${k}">${th2(title)}${inner}</section>`;
  const mb = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
  const L = window.OrbitLab;
  const lab = (k, name, sub) => { const o = L.OPTIONS[k], c = o.choices.find(x => x[0] === L.raw(k)) || []; return row(`data-lab="${k}"`, name || o.label, sub || c[2] || '', L.labelOf(k)); };
  const draw = async () => {
    const [sp, off, pc] = await Promise.all([NATIVE ? call('spotifyStatus').catch(() => ({ signedIn: false })) : null, call('offlineState').catch(() => ({ ids: [], bytes: 0 })), call('pcStatus')]);
    const X = window.OrbitLyricExtras, R = OrbitRest, used = (off.bytes || 0) / 4e9 * 100;
    // a sideloaded app stops opening after seven days (Backup.swift reads the exact end)
    const left = window.orbitLeftovers || [];   // what Magneto's other sides kept (Backup.swift, Leftovers)
    const ends = window.orbitInstall && orbitInstall.ends, installRow = () => (ends ? sw('install', orbitInstall.remind, `Opens until ${new Date(ends).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`, 'Remind me a day before').replace('data-sw="install"', 'data-remind') : '');
    body.innerHTML = `<div class="st-plate"><px-pic kind="gear" cell="4"></px-pic><small>${window.SPUTNIK ? "Sputnik, the test app" : "Orbit for iPhone"}</small><h1>Settings</h1></div>
      <nav class="tchips st-tabs st-jump" aria-label="Parts of Settings">${[['look', 'Look'], ['lyrics', 'Lyrics'], ['library', 'Library'], ['pc', 'PC'], ['app', 'App']].map(([k, l]) => `<button class="chip" data-to="${k}">${l}</button>`).join('')}</nav>
      ${L.safeHtml()}
      ${sec('look', 'Look', sw('coverMotion', L.raw('coverMotion') !== 'off', 'Moving pictures', 'Landscapes and tiles move with the music') + lab('dockHide', 'Bottom bar') + lab('nightstand'))}
      ${sec('lyrics', 'Lyrics', lab('lockStyle') + sw('pop', popLyricsOn(), 'Pop-up lyrics', 'Words over the full player')
        + (X ? row('data-lyx-lang', 'Translate to', 'For lyrics in another language', X.langName(X.prefs().lang)) + row('data-genius', 'Genius notes', 'What a line means, from Genius', X.token() ? 'Connected' : 'Add token') : ''))}
      ${sec('library', 'Library', (sp && sp.signedIn ? row('data-sp="all"', 'Import from Spotify', sp.name ? `Signed in as ${sp.name}` : 'Everything at once', 'Import')
          + row('data-sp="pick"', 'Choose what to import', 'Pick playlists yourself', 'Choose') + row('data-sp="out"', 'Sign out of Spotify', '', 'Sign out', 'danger')
          : row('data-sp="in"', 'Import from Spotify', 'Playlists and liked songs', sp ? 'Sign in' : 'iPhone only'))
          + (sp ? row('data-sp="link"', 'Import a Spotify link', 'Any public playlist or album', 'Paste') : '')
          + row('data-manage', 'Downloads', `${plural(off.ids.length, 'song')} on this phone, ${mb(off.bytes || 0)}`, 'Manage') + `<div class="st-store" role="img" aria-label="${mb(off.bytes || 0)} of 4 GB"><i style="--n:${off.bytes ? Math.max(1, Math.round(used / 100 * 30)) : 0}"></i></div>`)}
      ${sec('pc', 'Your PC', `<div class="st-link"></div>${pcPanel(pc)}`)}
      ${sec('app', 'App', `<div class="st-row static"><span><b>Version</b></span><i>${esc(APP_VERSION)}</i></div><div class="st-row static"><span><b>Hears the music</b><small>${(window.OrbitEar && OrbitEar.progress()) || 'So the pictures can move with it'}</small></span><i>${window.OrbitEar ? OrbitEar.says() : 'No'}</i></div>${NATIVE ? installRow() + row('data-copy-all', 'Copy everything for Claude', 'What happened on this phone. No logins, and nothing is sent', 'Copy') + (window.SPUTNIK ? '' : row('data-backup', 'Back up', 'Playlists, covers, likes and plays, as one file', 'Save')) + row('data-bring', 'Use a backup', window.SPUTNIK ? 'Bring your library over from Orbit' : 'Replaces what is here; a copy is kept', 'Choose') + (left.length ? row('data-leftovers', `${left.join(' and ')} from Magneto`, `Still on this phone. Save a copy of ${left.length > 1 ? 'their libraries' : 'its library'}`, 'Save') : '') : ''}${row('data-lab-reset', 'Reset appearance', 'Your library is not touched', 'Reset', 'danger')}`)}
`;
    for (const [a, c] of [['copy-all', 'copyAll'], ['backup', 'backup'], ['bring', 'bringBackup'], ['leftovers', 'leftovers']]) { const b = $(`[data-${a}]`, body); if (b) b.onclick = () => { buzz('light'); send(c); }; }
    { const b = $('[data-remind]', body); if (b) b.onclick = () => { buzz('selection'); send('remind', { on: b.getAttribute('aria-checked') !== 'true' }); }; window.orbitReminding = on => { if (b && b.isConnected) { b.setAttribute('aria-checked', on); $('em', b).textContent = on ? 'On' : 'Off'; $('em', b).classList.toggle('on', on); } if (on) toast('Orbit reminds you a day before'); }; }
    $('[data-manage]', body).onclick = () => push(ManageDownloadsScreen);
    R.link($('.st-link', body), pc); R.jump(body, $('.st-jump', body));
    body.querySelectorAll('[data-sw]').forEach(b => { b.onclick = () => {
      const k = b.dataset.sw, on = b.getAttribute('aria-checked') !== 'true';
      buzz('selection');
      if (k === 'pop') setPopLyrics(on);
      if (k === 'coverMotion') L.set(k, on ? 'on' : 'off');
      b.setAttribute('aria-checked', on); $('em', b).textContent = on ? 'On' : 'Off'; $('em', b).classList.toggle('on', on);
    }; });
    body.querySelectorAll('[data-sp]').forEach(b => { b.onclick = async () => {
      const k = b.dataset.sp;
      if (k === 'in') { if (await spotifyConnect()) draw(); }
      if (k === 'link') spotifyLinkImport();
      if (k === 'all') spotifyImportAll();
      if (k === 'pick') spotifyImport();
      if (k === 'out') { await call('spotifySignOut').catch(() => {}); toast('Signed out of Spotify'); draw(); }
    }; });
    const gb = $('[data-genius]', body);
    if (gb) gb.onclick = () => {
      if (X.token()) return sheet('<div class="sheet-title">Genius</div>', [['Change token', 'change'], ['Disconnect', 'off', 'danger']], async k => {
        if (k === 'off') { X.setToken(''); X.set('gen', false); toast('Genius disconnected'); draw(); }
        if (k === 'change') { const v = await ask('Genius access token', '', { caps: 'none' }); if (v) { X.setToken(v); draw(); } }
      }, 'float');
      ask('Genius access token (genius.com/api-clients)', '', { caps: 'none' }).then(v => { if (v) { X.setToken(v); X.set('gen', true); toast('Genius notes on'); draw(); } });
    };
    const lb = $('[data-lyx-lang]', body);
    if (lb) lb.onclick = () => sheet('<div class="sheet-title">Translate to</div>', X.LANGS.map(([c, n]) => [n, c, c === X.prefs().lang ? 'checked' : '']), c => { if (c) { X.set('lang', c); draw(); } }, 'float tall opts');
    pcActions(body, draw);
    L.bindSettings(body, draw);
  };
  load(body, draw);
}
// Settings › Downloads: the one place that takes songs off the phone. They stay in the library and in their playlists.
function ManageDownloadsScreen(body, setTitle) {
  setTitle('Downloads'); body.classList.add('tm'); body.closest('.screen').classList.add('tm-screen');
  let tally = null; const sized = () => { if (!body.isConnected) return removeEventListener('orbit-offline', sized); if (tally) tally(); }; addEventListener('orbit-offline', sized);   // the space comes back a moment after a song goes
  const draw = async () => {
    tally = null;
    const [st, list] = await Promise.all([call('offlineState'), call('offlineTracks')]), pls = playlists.filter(p => st.playlists.includes(p.id));
    const mb = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`), line = (n, bytes) => `${plural(n, 'song')}, ${mb(bytes || 0)}. Removing one keeps it in your library.`, rm = (attr, what) => `<button class="md-x" ${attr} aria-label="Remove the download of ${esc(what)}">${OrbitTerm.px('close', 1.6)}</button>`;
    body.innerHTML = `<div class="tplain"><small>On this phone</small><h1>Downloads</h1><p>${line(st.ids.length, st.bytes)}</p></div>
      ${st.all ? '<div class="md-row"><span><b>Whole library</b><small>New songs download by themselves</small></span><button class="bk" data-stop-all><span>Stop</span></button></div>' : ''}
      ${pls.length ? `<section class="tsec">${th2('Playlists', pls.length)}${pls.map(p => `<div class="md-row"><span><b>${esc(p.name)}</b><small>${plural(p.count, 'song')}</small></span>${rm(`data-rm-pl="${p.id}"`, p.name)}</div>`).join('')}</section>` : ''}
      ${list.length ? `<section class="tsec">${th2('Songs', list.length)}${list.map(t => `<div class="md-row">${img(t.art, '', true)}<span><b>${esc(t.title)}</b><small>${esc(artistLine(t))}</small></span>${rm(`data-rm="${esc(t.id)}"`, t.title)}</div>`).join('')}${bk('Remove all downloads', 'data-rm-all', 'wide')}</section>` : OrbitRest.blank('planet', 'Nothing downloaded', 'Songs you play or download show up here.')}`;
    body.onclick = async e => {
      const b = e.target.closest('[data-rm],[data-rm-pl],[data-rm-all],[data-stop-all]'); if (!b) return; const d = b.dataset;
      if (d.rm != null) { buzz('light'); await call('removeDownloads', [d.rm]); const sec = b.closest('.tsec'); b.closest('.md-row').remove(); const left = sec.querySelectorAll('.md-row').length;
        if (!left) { await refreshOffline(); return draw(); }
        $('.th2 span', sec).textContent = left; tally = async () => { const s = await call('offlineState'); $('.tplain p', body).textContent = line(Math.min(left, s.ids.length), s.bytes); }; tally(); return refreshOffline(); }
      if (d.rmPl != null) { buzz('light'); await call('removeDownloads', { playlist: +d.rmPl }); toast('Download removed'); }
      if (d.stopAll != null) { await call('stopDownloadAll'); toast('New songs won\'t download by themselves'); }
      if (d.rmAll != null) { if (!await confirmBox('Remove every download?', 'The songs stay in your library and playlists. They need internet until you download them again.', 'Remove')) return; await call('removeDownloads', 'all'); buzz('warning'); toast('Downloads removed'); }
      await refreshOffline(); draw();
    };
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
// Downloads are only taken off the phone in Settings › Downloads.
const downloadItem = id => (offlinePl.includes(+id) ? [] : [['Download', 'download']]);
async function setPlaylistDownload(id) {
  if (!NATIVE) toast('Downloads work in the iPhone app');
  try { await call('setPlaylistOffline', id, true); await refreshOffline(); toast('Downloading: plays without internet once done'); } catch (e) { toast(e.message); }
}

// Add songs (a playlist's "Add to this playlist"), like Spotify's: search, or pick from suggestions made from what's in
// it (else what you play and like). Each row's + adds it at once and turns into a tick; the playlist redraws on the way back.
function AddSongsScreen(id, onDone) {
  return (body, setTitle) => {
    setTitle('Add songs'); body.classList.add('tm', 'tm-find', 'tm-add'); let put = [];
    const added = new Set();
    let inList = new Set();
    body.innerHTML = `<div class="search-row"><form class="searchbox" autocomplete="off"><span class="sb-lupe">${OrbitTerm.px('search', 1.6)}</span><input type="search" placeholder="Search for songs" aria-label="Search for songs" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"></form></div>
      <div class="add-to"><span class="add-pics" aria-hidden="true"></span><b aria-live="polite">Nothing added yet</b>${bk('Done', 'data-back')}</div><div class="add-list tsec"></div>`;
    const tray = () => { $('.add-to b', body).textContent = put.length ? `${plural(put.length, 'song')} added` : 'Nothing added yet'; $('.add-pics', body).innerHTML = put.slice(-4).map((t, i, a) => `<i class="${i === a.length - 1 ? 'new' : ''}">${img(t.art)}</i>`).join(''); };
    const out = $('.add-list', body), input = $('input', body);
    const row = (t, k, i) => { const on = inList.has(t.id) || added.has(t.id); return `<div class="trow add" data-id="${esc(t.id)}"><button class="trow-main" data-play="${k}:${i}"><span class="ln">${i + 1}</span>${img(t.art, 'art')}
      <span class="meta"><span class="t">${esc(t.title)}</span><span class="s">${esc(artistLine(t))}</span></span></button>
      <button class="add-btn ${on ? 'on' : ''}" data-add="${k}:${i}" aria-label="${on ? 'In this playlist' : `Add ${esc(t.title)}`}">${icon(on ? 'tick' : 'plus')}</button></div>`; };
    const show = (title, tracks) => { const k = reg(tracks); out.innerHTML = tracks.length ? `${th2(title, tracks.length)}${tracks.map((t, i) => row(t, k, i)).join('')}` : OrbitRest.blank('planet', 'No match', 'Try fewer words, or just the artist.'); markPlaying(); };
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
      b.classList.add('on'); b.innerHTML = icon('tick'); added.add(r.track.id); put.push(r.track); tray(); buzz('light');
      try { await call('addToPlaylist', id, r.track); refreshLibrary(); }
      catch (err) { b.classList.remove('on'); b.innerHTML = icon('plus'); added.delete(r.track.id); put = put.filter(t => t.id !== r.track.id); tray(); toast(err.message); }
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
  el.innerHTML = `<div class="cropper"><div class="crop-top"><button type="button" class="sq" data-no aria-label="Close">${icon('close')}</button><b>Move and scale</b><button class="bk go" data-use><span>Use</span></button></div>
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
// Orbit 3.0 Stats (Riot A, poster): Week · Month · Year · All time; "you listened for" and the minutes, huge, in lime;
// your top song as a mini slab; your top four artists as bars; when you listen, as 24 hour cells. All from your own
// history on this phone.
function StatsScreen(body, setTitle) {
  setTitle('Your stats'); body.classList.add('tm', 'tm-stats');
  let range = 30;
  const RANGES = [[7, 'Week', 'this week'], [30, 'Month', 'this month'], [365, 'Year', 'this year'], [0, 'All time', 'all time']];
  const draw = async () => {
    const st = await call('stats', range || null);
    const R = OrbitRest, label = RANGES.find(r => r[0] === range)[2];
    const chips = `<div class="tchips st-tabs" role="group" aria-label="Which time">${RANGES.map(([d, l]) => `<button class="chip ${d === range ? 'on' : ''}" data-range="${d}" aria-pressed="${d === range}">${l}</button>`).join('')}</div>`;
    if (!st.plays) body.innerHTML = `${chips}${R.blank('bars', `Nothing played ${label}`, 'Play a few songs and your numbers build up here by themselves.', bk('Browse', 'data-tabto="search"'))}`;
    else {
      const song = st.topSongs[0], k = reg(st.topSongs, { from: ['stats', 'Your top songs'] }), box = (t, b, n = '') => `<div class="st-box"><small>${t}</small><b>${esc(b)}</b><span>${esc(n)}</span></div>`;
      body.innerHTML = `${chips}<div class="st-hero"><button class="n-cov" data-play="${k}:0" aria-label="Play ${esc(song.title)}">${img(song.art, '', true)}</button><div class="n-panel"><small>You listened for</small><span data-fit="64" data-h="70"><h1></h1></span><p>${label === 'all time' ? 'since you started' : esc(label)}</p></div></div>
        <div class="st-nums">${[[st.plays.toLocaleString(), 'plays'], [st.uniqueSongs, 'songs'], [st.uniqueArtists, 'artists'], [st.streak, 'day streak']].map(([v, l]) => `<div><b>${esc(v)}</b><small>${l}</small></div>`).join('')}</div>
        <p class="st-top"><small>Top song</small><b>${esc(song.title)}</b><span>${plural(song.plays, 'play')}</span></p>
        <div class="pt-btns st-btns">${bk('Play top song', `data-play="${k}:0"`)}${bk('Make a poster', 'data-poster')}</div>
        <section class="tsec">${th2('When you listen')}<div class="st-week"></div></section>
        <div class="st-boxes">${st.bestDay ? box('Best day', R.date(st.bestDay.day), plural(st.bestDay.plays, 'play')) : ''}${st.sessions.longest ? box('Longest session', R.long(st.sessions.longest.ms), plural(st.sessions.longest.plays, 'song')) : ''}${box('Longest streak', plural(st.longestStreak, 'day'), `now ${st.streak}`)}${range ? box('New artists', st.newArtistCount, label) : box('Albums', st.uniqueAlbums, label)}</div>
        ${range === 365 || !range ? `<section class="tsec">${th2('Your year')}<div class="st-year"></div></section>` : ''}
        ${st.topArtists.length ? `<section class="tsec">${th2('Top artists')}${R.race(st.topArtists.slice(0, 8))}</section>` : ''}
        <section class="tsec">${th2('Top songs')}<div class="tlist">${tlist(st.topSongs, { from: ['stats', 'Your top songs'] })}</div>${st.topSongs.length > 5 ? bk(`Show all ${st.topSongs.length}`, 'data-all', 'wide') : ''}</section>
        <section class="tsec">${th2('On your wall')}<div class="st-wall">${st.topSongs.slice(0, 9).map((s, i) => `<button data-play="${k}:${i}" aria-label="Play ${esc(s.title)}, ${plural(s.plays, 'play')}">${img(s.art)}<span>${s.plays}</span></button>`).join('')}</div></section>`;
      const top = Math.max(...st.topSongs.map(s => s.plays)); body.querySelectorAll('.tlist .trow').forEach((r, i) => { const l = $('.len', r) || r.firstElementChild.appendChild(Object.assign(document.createElement('span'), { className: 'len' })); l.innerHTML = `${OrbitTerm.meter(st.topSongs[i].plays, top)}${st.topSongs[i].plays}`; });
      R.count($('.st-hero h1', body), Math.round(st.ms / 60000), () => OrbitTerm.fitted(body)); R.week($('.st-week', body), st); if ($('.st-year', body)) R.year($('.st-year', body), st.calendar); R.bars(body);
      const all = $('[data-all]', body); if (all) all.onclick = () => { $('.tlist', body).classList.add('all'); all.remove(); buzz('selection'); };
      $('[data-poster]', body).onclick = e => { const b = e.currentTarget; if (b.disabled) return; b.disabled = true; buzz('medium'); R.poster(st, label).catch(() => toast('Couldn\'t make the poster')).finally(() => { b.disabled = false; }); };
    }
    body.querySelectorAll('[data-range]').forEach(c => { c.onclick = () => { buzz('selection'); range = +c.dataset.range; load(body, draw); }; });
  };
  load(body, draw);
}

const ROOTS = { home: HomeScreen, search: SearchScreen, library: LibraryScreen };

// ---------------------------------------------------------------- song menu, sheets, prompts
// Orbit 2.1 order everywhere except the player's own ⋯ (unchanged): Like, Add to playlist, Add to queue, then where to go,
// and "Not this version" last. Songs by several artists: Go to artist asks which one.
// Orbit 3.0 (Riot Menus A): a floating sheet. Header: the art, title and artist, a heart on the right. Groups split by a
// line: Play next · Add to queue · Start radio | Add to playlist | Go to artist · Go to album | Not this version ·
// Hide from Home (Home only). The player's own ⋯ keeps its items (PR 12), with the slab's: Next metal, Automatic metal,
// Turn the slab around (the double tap, for VoiceOver and tap-only use).
const mi = (label, key, ic, style = '') => [label, key, style, `<span class="si-ic">${icon(ic)}</span>`];
const SEP = ['', '', 'sep'];
function songMenu(ref) {
  const r = fromRef(ref); if (!r || !r.track) return;
  const t = r.track, withId = (t.artists || []).filter(a => a && a.name);
  const goArtist = withId.length ? [mi(withId.length > 1 ? 'Go to artist…' : 'Go to artist', 'artist', 'user')] : [];
  const goAlbum = t.albumId ? [mi('Go to album', 'album', 'disc')] : [];
  const M = window.OrbitMonolith;
  const items = r.ctx.player
    ? [mi('Appearance…', 'labCustom', 'hanger'), mi(window.labSleepLabel ? window.labSleepLabel() : 'Sleep timer…', 'labSleep', 'clock'), mi('Nightstand', 'labNight', 'bulb'), SEP,
      mi('Add to queue', 'queue', 'queue'), mi('Add to playlist', 'addto', 'plus'), SEP, ...goArtist, ...goAlbum, SEP,
      mi(popLyricsOn() ? 'Turn off pop-up lyrics' : 'Turn on pop-up lyrics', 'pop', 'mic'), mi(`Look: ${window.OrbitVibe.NAMES[window.OrbitVibe.of(t)]}`, 'look', 'music'),
      ...(M && M.ok() && window.OrbitLab && window.OrbitLab.get('object') === 'monolith' ? [mi('Next metal', 'slabNext', 'swap'), ...(M.isManual(t) ? [mi('Automatic metal', 'slabAuto', 'refresh')] : []), mi(M.showingBack() ? 'Turn the slab to the front' : 'Turn the slab around', 'flip', 'flipIcon')] : [])]
    : [mi('Play next', 'next', 'playNext'), mi('Add to queue', 'queue', 'queue'), mi('Start radio', 'radio', 'live'), SEP,
      mi('Add to playlist', 'addto', 'plus'), ...(goArtist.length || goAlbum.length ? [SEP, ...goArtist, ...goAlbum] : []), SEP,
      ...(r.ctx.playlistId ? [mi('Remove from this playlist', 'remove', 'trash', 'danger')] : []),
      mi('Not this version', 'wrong', 'swap'), ...(r.ctx.home ? [mi('Hide from Home', 'hide', 'eyeOff')] : [])];
  const head = `<div class="sheet-head">${img(t.art)}<span><b>${esc(t.title)}</b><small>${artistLinks(t)}</small></span>
    <button class="sh-like ${liked.has(t.id) ? 'on' : ''}" data-key="like" aria-label="${liked.has(t.id) ? 'Remove from Liked songs' : 'Like'}">${icon(liked.has(t.id) ? 'heartOn' : 'heart')}</button></div>`;
  sheet(head, items, async act => {
    if (act === 'labCustom' && window.OrbitLab) window.OrbitLab.customise();
    if (act === 'labSleep' && window.labSleep) window.labSleep();
    if (act === 'labNight' && window.labNightstand) window.labNightstand(true);
    if (act === 'next') { send('playNext', { track: t }); toast('Plays next'); }
    if (act === 'queue') { send('addToQueue', { track: t }); toast('Added to queue'); }
    if (act === 'radio') { send('radio', { track: t }); toast('Starting radio'); }
    if (act === 'like') toggleLike(t);
    if (act === 'pop') { setPopLyrics(!popLyricsOn()); toast(popLyricsOn() ? 'Pop-up lyrics on' : 'Pop-up lyrics off'); }
    if (act === 'look') { const V = window.OrbitVibe, mine = V.chosen(t.id); setTimeout(() => sheet('<div class="sheet-title">Look of this song</div>', [['Automatic', 'auto', mine ? '' : 'checked'], ...V.KINDS.map(k => [V.NAMES[k], k, mine === k ? 'checked' : ''])], k => { if (k) V.choose(t, k === 'auto' ? null : k); }, 'float'), 220); }
    if (act === 'slabNext' && M) { const n = M.nextMaterial(); if (n) toast(n); }
    if (act === 'slabAuto' && M) { const n = M.autoMaterial(); if (n) toast(`Automatic metal: ${n}`); }
    if (act === 'flip' && M) M.flip();
    if (act === 'artist') pickArtist(t);
    if (act === 'album') go('album', t.albumId);
    if (act === 'addto') addToPlaylistSheet([t]);
    if (act === 'hide') {
      hiddenHome.add(t.id); call('hideOnHome', t.id, true).catch(() => {});
      document.querySelectorAll('#screens .screen').forEach(sc => sc.querySelectorAll('.tsec .trow, .shelf [data-play]').forEach(b => { if (b.dataset.id === t.id) { b.remove(); return; } const x = b.dataset.play && fromRef(b.dataset.play); if (x && x.track && x.track.id === t.id) b.remove(); }));
      toast('Hidden from Home', 'Undo', () => { hiddenHome.delete(t.id); call('hideOnHome', t.id, false).catch(() => {}); const h = stacks.home[0]; if (h && h.el._fresh) h.el._fresh(true).catch(() => {}); });
    }
    if (act === 'wrong') notThisVersion(t, r.ctx);
    if (act === 'remove') {
      const id = r.ctx.playlistId, again = () => { r.ctx.refresh && r.ctx.refresh(); refreshLibrary(); };
      try {
        const was = (await call('playlist', id)).tracks, at = was.findIndex(x => x.id === t.id), n = was.length; await call('removeFromPlaylist', id, t.id); again();
        toast('Removed from the playlist', 'Undo', async () => { try { await call('addToPlaylist', id, t); const last = (await call('playlist', id)).tracks.length - 1; if (at >= 0 && at < last && last < n) await call('movePlaylistTrack', id, last, at); again(); } catch (e) { toast(e.message); } });
      } catch (e) { toast(e.message); }
    }
  }, 'float');
}
// Go to artist: straight there for one artist; for several, a choice of each (with their names as the song lists them).
// An artist a song only names: the search's artist with that name. Two names in one ("A & B") that match nobody together
// are offered one by one.
async function artistByName(name) {
  const same = (a, b) => a.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === b.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const find = async n => { const r = await call('searchSmart', n, 'artists'); return (r.artists || []).find(a => a && a.id && same(a.name || '', n)); };
  const wait = setTimeout(() => toast(`Finding ${name}`), 150);
  try {
    const hit = await find(name); clearTimeout(wait); if (hit) return go('artist', hit.id);
    const parts = name.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i).filter(Boolean);
    if (parts.length > 1) return sheet('<div class="sheet-title">Go to artist</div>', parts.map(p => [p, p]), p => { if (p) artistByName(p); });
    toast(`Couldn't find a page for ${name}`);
  } catch (e) { clearTimeout(wait); toast(navigator.onLine ? e.message : 'You\'re offline'); }
}
function pickArtist(t) {
  const all = (t.artists || []).filter(a => a && a.name), open = a => (a.id ? go('artist', a.id) : artistByName(a.name));
  if (all.length === 1) return open(all[0]);
  if (all.length > 1) sheet('<div class="sheet-title">Go to artist</div>', all.map((a, i) => [a.name, String(i)]), i => { if (i) open(all[+i]); });
}
// Add to playlist, with each playlist's picture (its own cover or the automatic one). songs: one or many.
// Resolves true once added.
// Orbit 3.0 (Menus A): "ADD TO PLAYLIST". New playlist first (a lime square), then your playlists with their pictures
// and a tick circle each: several at once. For one song, the playlists that already have it start ticked, and unticking
// one takes the song out. Done applies it. Resolves true when something changed.
function addToPlaylistSheet(songs) {
  return new Promise(async resolve => {
    const one = songs.length === 1 ? songs[0] : null;
    const had = new Set();
    if (one) await Promise.all(playlists.map(p => call('playlist', p.id).then(x => { if (x && x.tracks.some(t => t.id === one.id)) had.add(String(p.id)); }).catch(() => {})));
    const on = new Set(had);
    const el = $('#sheet'), mine = ++sheetSeq;
    const row = p => { const h = plArt(p), k = String(p.id); return `<button class="sheet-item with-art ap-row ${on.has(k) ? 'ticked' : ''}" data-ap="${k}"><span class="si-art"><span class="lib-art ${h ? 'pl' : 'glyph'}">${h || icon('queue')}</span></span><span class="si-l">${esc(p.name)}<small>${plural(p.count, 'song')}</small></span><i class="tick-c">${icon('tick')}</i></button>`; };
    el.innerHTML = `<div class="sheet-card float tall ap"><i class="sheet-grab" aria-hidden="true"></i><button class="sh-x" data-ap="close" aria-label="Close">${icon('close')}</button><div class="sheet-title">Add to playlist${songs.length > 1 ? `<small>${plural(songs.length, 'song')}</small>` : ''}</div>
      <button class="sheet-item with-art" data-ap="new"><span class="si-art"><span class="lib-art g-new">${icon('plus')}</span></span><span class="si-l">New playlist</span></button>
      ${playlists.map(row).join('')}<button class="ap-done" data-ap="done">Done</button></div>`;
    el.hidden = false; buzz('soft');
    requestAnimationFrame(() => el.classList.add('open'));
    const close = () => { el.classList.remove('open'); setTimeout(() => { if (sheetSeq === mine) el.hidden = true; }, 200); };
    el.onclick = async e => {
      const b = e.target.closest('[data-ap]');
      if (!b) { if (e.target === el) { close(); resolve(false); } return; }
      const k = b.dataset.ap;
      if (k === 'close') { close(); return resolve(false); }
      if (k === 'new') { close(); const id = await newPlaylist(songs); if (id != null) { buzz('success'); toast(songs.length > 1 ? `Added ${plural(songs.length, 'song')} to your new playlist` : 'Added to your new playlist'); } return resolve(id != null); }
      if (k !== 'done') { buzz('selection'); on.has(k) ? on.delete(k) : on.add(k); b.classList.toggle('ticked', on.has(k)); return; }
      close();
      const add = [...on].filter(x => !had.has(x)), drop = one ? [...had].filter(x => !on.has(x)) : [];
      if (!add.length && !drop.length) return resolve(false);
      try {
        for (const pid of add) for (const t of songs) await call('addToPlaylist', +pid, t);
        for (const pid of drop) await call('removeFromPlaylist', +pid, one.id);
        buzz('success');
        const name = id => (playlists.find(p => String(p.id) === id) || {}).name || 'playlist';
        toast(add.length === 1 && !drop.length ? `Added to ${name(add[0])}` : add.length ? `Added to ${plural(add.length, 'playlist')}` : `Removed from ${drop.length === 1 ? name(drop[0]) : plural(drop.length, 'playlist')}`);
        refreshLibrary(); resolve(true);
      } catch (err) { toast(err.message); resolve(false); }
    };
  });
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
  sheet(`<div class="sheet-title">Pick the right version<small>${esc(t.title)}, ${esc(artistLine(t))}</small></div>`,
    list.map((v, i) => [`${v.title}\n${artistLine(v)}${v.duration ? `, ${clock(v.duration)}` : ''}${v.kind === 'video' ? ', video' : ''}`, String(i), 'with-art', img(v.art, 'si-img')]), async i => {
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
  // Orbit 3.0: style 'sep' is a divider line between groups (never two in a row, none at the ends); 'cancel' in cls adds the
  // full-width pill Cancel (the Sort by sheet), otherwise a tap outside closes it.
  const rows = items.filter((x, i, a) => !(x[2] === 'sep' && (i === 0 || i === a.length - 1 || a[i - 1][2] === 'sep')));
  el.innerHTML = `<div class="sheet-card ${cls.replace('opts', '')}"><i class="sheet-grab" aria-hidden="true"></i><button class="sh-x" data-key="" aria-label="Close">${icon('close')}</button>${headHtml}${rows.map(([label, key, style, art]) => (style === 'sep' ? '<i class="sheet-sep" aria-hidden="true"></i>' : `<button class="sheet-item ${style || ''}" data-key="${esc(key)}">${art ? `<span class="si-art">${art}</span>` : ''}<span class="si-l">${label.includes('\n') ? `${esc(label.split('\n')[0])}<small>${esc(label.split('\n').slice(1).join(' '))}</small>` : esc(label)}</span>${/checked/.test(style || '') ? `<span class="si-tick">${icon('tick')}</span>` : ''}</button>`)).join('')}${/cancel/.test(cls) ? '<button class="sheet-cancel" data-key="">Cancel</button>' : ''}</div>`;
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
function ask(title, value, opts = {}) {
  return new Promise(resolve => {
    const el = $('#sheet');
    sheetSeq++;
    el.innerHTML = `<form class="dialog"><b>${esc(title)}</b><input value="${esc(value)}" maxlength="100" autocapitalize="${opts.caps || 'sentences'}" autocorrect="off" spellcheck="false" enterkeyhint="${opts.go ? 'go' : 'done'}"${opts.mode ? ` inputmode="${opts.mode}"` : ''}><p class="dialog-msg" hidden></p><div><button type="button" class="btn" data-no>Cancel</button><button type="submit" class="btn primary">${esc(opts.action || 'Save')}</button></div></form>`;
    el.hidden = false; el.classList.add('open');
    const input = $('input', el), form = $('form', el), msg = $('.dialog-msg', el); el.querySelectorAll('.btn').forEach(b => { b.classList.add('bk'); b.innerHTML = `<span>${b.textContent}</span>`; });
    let busy = false, typedAt = 0;
    const close = () => { el.classList.remove('open'); el.hidden = true; };
    const done = v => { close(); resolve(v); };
    // Orbit 4.2: the keyboard closing moves the dialog, so a tap on Save used to land on the backdrop and cancel. Save now
    // fires on touch down (before the keyboard moves anything), and the backdrop ignores taps while you're typing.
    const submit = async () => {
      if (busy) return; const v = input.value.trim(); if (!v) { input.focus(); return; }
      if (!opts.check) { buzz('light'); return done(v); }
      busy = true; form.classList.add('busy'); msg.hidden = false; msg.className = 'dialog-msg'; msg.textContent = opts.busy || 'Working…';
      try { const r = await opts.check(v); buzz('success'); done(r === undefined ? v : r); }
      catch (e) { busy = false; form.classList.remove('busy'); msg.className = 'dialog-msg bad'; msg.textContent = (e && e.message) || 'That didn\'t work.'; buzz('warning'); }
    };
    setTimeout(() => input.focus(), 50);
    input.addEventListener('input', () => { typedAt = Date.now(); if (!busy) msg.hidden = true; });
    input.addEventListener('focus', () => { typedAt = Date.now(); });
    const save = $('button[type=submit]', el);
    save.addEventListener('pointerdown', e => { e.preventDefault(); submit(); });
    save.addEventListener('click', e => e.preventDefault());
    el.onclick = e => {
      if (e.target.closest('[data-no]')) return busy ? null : done(null);
      if (e.target === el && !busy && Date.now() - typedAt > 700 && document.activeElement !== input) done(null);
    };
    form.onsubmit = e => { e.preventDefault(); submit(); };
  });
}
function confirmBox(title, message, action) {
  return new Promise(resolve => sheet(`<div class="sheet-title">${esc(title)}<small>${esc(message)}</small></div>`, [[action, 'yes', 'danger'], ['Cancel', 'no']], k => resolve(k === 'yes'), 'float ask'));
}

// ---------------------------------------------------------------- mini player and the full player
// Orbit 3.0 dock (Riot B, the single pill): the song (round cover, title, play/pause) and the three tabs in one capsule.
// Nothing loaded: only the tabs, with their names. A 2 px line in the seam colour shows how far the song has played.
function drawMini() {
  const el = $('#mini'), t = current();
  el.hidden = !t;
  $('#dock').classList.toggle('has-song', !!t);
  if (!t) return;
  const pct = P.duration ? Math.min(100, P.position / P.duration * 100) : 0;
  if (el.dataset.id !== t.id) {
    el.dataset.id = t.id;
    el.innerHTML = `<span class="mini-art">${img(t.art, 'art')}</span><span class="meta"><span class="t"></span><span class="s">${esc(artistLine(t))}</span></span>
      <button class="mini-play" data-cmd="toggle" aria-label="Play or pause"></button>`;
  }
  // Orbit 4.5: written only when something changed (this runs on every update from the phone, several times a
  // second, and rewriting the dock each time kept the page busy while you scrolled)
  const tx = P.error ? P.error : P.loading ? `Loading ${t.title}` : t.title, tEl = $('.t', el);
  if (tEl.textContent !== tx) tEl.textContent = tx;
  tEl.classList.toggle('bad', !!P.error);
  const pk = P.playing ? 'pause' : 'play', mp = $('.mini-play', el);
  if (mp.dataset.k !== pk) { mp.dataset.k = pk; mp.innerHTML = OrbitTerm.px(pk); }
  const pr = (Math.max(0, Math.min(100, pct)) / 100).toFixed(3), pill = $('#pill');
  if (pill.dataset.pr !== pr) { pill.dataset.pr = pr; pill.style.setProperty('--prog', pr); }
}

// Pop-up lyrics (stage.js shows each synced line over the cover, or over Pulsar when the cover is hidden): on unless turned off.
const popLyricsOn = () => { try { return localStorage.getItem('popLyrics') !== 'off'; } catch { return true; } };
const setPopLyrics = on => { try { localStorage.setItem('popLyrics', on ? 'on' : 'off'); } catch { /* private mode */ } };
let npView = 'art', seeking = false, lyricsLines = [], lyricsLine = -2;
let lyricsRequest = 0, lyricsScrollPending = 0, lyricsLastScrollAt = -Infinity;
const lyricsCache = new Map();   // track id -> lyrics (or null when there are none)
{ const set = lyricsCache.set.bind(lyricsCache); lyricsCache.set = (k, v) => { if (!lyricsCache.has(k) && lyricsCache.size >= 80) lyricsCache.delete(lyricsCache.keys().next().value); return set(k, v); }; }   // 4.3: bounded
// Orbit 4.4: one lyrics lookup per song, shared by the Lyrics button, the karaoke view, pop-up lyrics, the Lock Screen and
// next-song prep. It starts when the song does; a failed lookup tries again once after 4 s; when it lands, whatever is
// showing for that song (the karaoke view's "Finding" state, the pop-up line) updates by itself. Before, each asked on
// its own and a slow first answer left karaoke and pop-up lyrics empty until the view was opened a second time.
const lyricsJobs = new Map(), lyricsLen = new Map();
function ensureLyrics(t) {
  if (!t || !t.id) return Promise.resolve(null);
  // 6.6.1: a song whose real length turns out to be another one (known once it plays) gets the lyrics of that length
  const len = +t.duration || 0, apart = n => n && len && Math.abs(n - len) > 2;
  if (lyricsCache.has(t.id) && !apart(lyricsLen.get(t.id))) return Promise.resolve(lyricsCache.get(t.id));
  if (lyricsJobs.has(t.id)) return lyricsJobs.get(t.id);
  const attempt = n => call('lyrics', t).catch(e => n ? new Promise(r => setTimeout(r, 4000)).then(() => attempt(n - 1)) : Promise.reject(e));
  const saved = window.OrbitEar && OrbitEar.lyrics ? OrbitEar.lyrics(t.id).catch(() => null) : Promise.resolve(null);   // kept with a downloaded song
  const fresh = s => attempt(1).then(ly => { if (ly && window.OrbitEar && OrbitEar.keepLyrics) OrbitEar.keepLyrics(t.id, ly, len).catch(() => {}); return ly || (s ? s.ly : null); }, e => { if (s) return s.ly; throw e; });
  const job = saved.then(s => (s && !s.old && !apart(s.len) ? s.ly : fresh(s))).then(ly => { lyricsCache.set(t.id, ly); if (lyricsLen.size > 400) lyricsLen.clear(); lyricsLen.set(t.id, len); if (!ly) setTimeout(() => { if (lyricsCache.get(t.id) === null) lyricsCache.delete(t.id); }, 10 * 60e3); lyricsLanded(t); return ly; });   // 4.5: "none" is asked again after 10 min
  lyricsJobs.set(t.id, job); job.finally(() => lyricsJobs.delete(t.id)).catch(() => {});
  return job;
}
function lyricsLanded(t) {
  if (!current() || current().id !== t.id) return;
  const box = $('.np-lyrics');
  if (npView === 'lyrics' && box && !box.querySelector('.ly, .lyx')) loadLyrics(t);
  if (window.stageSync) window.stageSync();
}
// Orbit 4.2: the slide starts at once (it runs on the compositor), and the player's own update waits until the slide
// is under way, so a tap on the mini player answers in the same frame instead of after the drawing work.
function openPlayer() {
  if (!current()) return;
  buzz('soft');
  const el = $('#player'), mini = $('#mini');
  if (mini) { mini.classList.add('tapped'); setTimeout(() => mini.classList.remove('tapped'), 220); }
  el.classList.add('open');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!el.classList.contains('open')) return;
    drawPlayer(); if (window.stageIdle) window.stageIdle();
    if (window.OrbitMonolith) requestAnimationFrame(() => { window.OrbitMonolith.layout(); window.OrbitMonolith.kick(); });
  }));
}
function closePlayer() { if ($('#player').classList.contains('open')) freshen(450); $('#player').classList.remove('open'); syncLyricsOrientation(); if (window.stageIdle) window.stageIdle(); }
let lyricsLandscape = false;
function syncLyricsOrientation() {
  const on = npView === 'lyrics' && $('#player').classList.contains('open');
  if (on === lyricsLandscape) return;
  lyricsLandscape = on;
  if (NATIVE) send('lyricsLandscape', { on });
}
function playerIcon(el, name) {
  if (el.dataset.icon === name) return;
  el.dataset.icon = name;
  el.innerHTML = icon(name);
}
function drawPlayer(force) {
  const el = $('#player'), t = current();
  if (!el.classList.contains('open') && !force) return;
  if (!t) { closePlayer(); return; }
  if (!el.dataset.built) {
    el.dataset.built = '1';
    // Orbit 3.0 (Riot, Now playing A refitted): a column. The top bar; the slab area takes the free space (flex: 1) with the
    // Monolith centred in it; the title, seek bar, controls and the utility row are pinned to the bottom. Idle and the
    // Lyrics view swap the bottom block for a compact strip (title, prev/pause/next, a thin seek line).
    el.innerHTML = `<div class="np-top"><button data-cmd="close" aria-label="Close">${icon('down')}</button><span class="np-label"><small class="np-from-k"></small><b class="np-from"></b></span><span class="np-head"><img class="nph-art" alt=""><span><b class="nph-t"></b><small class="nph-a np-a"></small></span></span><button data-cmd="np-more" aria-label="More">${icon('more')}</button></div>
      <div class="np-stage"></div>
      <div class="np-bottom">
        <div class="np-info"><span><b class="np-t"></b><span class="np-a"></span></span><button class="np-like" data-cmd="like" aria-label="Like"></button></div>
        <div class="np-seekwrap"><input class="np-seek" type="range" min="0" max="1000" value="0" aria-label="Position"></div>
        <div class="np-times"><span class="np-pos"></span><span class="np-msg"></span><span class="np-dur"></span></div>
        <div class="np-ctl"><button data-cmd="shuffle" class="np-shuffle" aria-label="Shuffle">${icon('shuffle')}</button><button data-cmd="previous" aria-label="Previous">${icon('prev')}</button>
          <button data-cmd="toggle" class="np-play" aria-label="Play or pause"></button><button data-cmd="next" aria-label="Next">${icon('next')}</button><button data-cmd="repeat" class="np-repeat" aria-label="Repeat"></button></div>
      </div>
      <div class="np-strip"><span class="nps-m"><b class="nps-t"></b><small class="nps-a np-a"></small></span>
        <span class="nps-c"><button data-cmd="previous" aria-label="Previous">${icon('prev')}</button><button data-cmd="toggle" class="nps-play" aria-label="Play or pause"></button><button data-cmd="next" aria-label="Next">${icon('next')}</button></span>
        <i class="nps-line" role="slider" aria-label="Position"><b></b></i></div>
      <div class="np-views"><button data-view="lyrics" aria-label="Lyrics">${icon('mic')}</button><button data-cmd="airplay" aria-label="AirPlay">${icon('airplay')}</button>
          <button data-view="queue" aria-label="Queue">${icon('queue')}</button></div>`;
    const seek = $('.np-seek', el);
    // the slab takes the card size that fits the free space (small phones shrink the slab, never the controls)
    const fit = () => {
      const st = $('.np-stage', el); if (!st) return;
      const h = st.clientHeight, w = st.clientWidth;
      if (h && w) el.style.setProperty('--np-card-size', `${Math.round(Math.max(120, Math.min(w - 44, 330, h / 1.5)))}px`); if (h && w) el.style.setProperty('--np-flat-size', `${Math.round(Math.max(140, Math.min(w - 40, 400, h - 24)))}px`);
      if (window.OrbitMonolith) window.OrbitMonolith.layout();
    };
    if (window.ResizeObserver) new ResizeObserver(fit).observe($('.np-stage', el));
    // Orbit 4.4: the compact strip's progress line scrubs too (Lyrics view and idle): touch it, drag, let go to jump there
    const line = $('.nps-line', el);
    const scrubAt = e => { const r = line.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))); };
    line.addEventListener('pointerdown', e => {
      if (!P.duration) return;
      e.preventDefault(); e.stopPropagation(); try { line.setPointerCapture(e.pointerId); } catch { /* old WebKit */ }
      seeking = true; line.classList.add('drag'); buzz('selection');
      const show = f => { $('.nps-line b', el).style.width = `${f * 100}%`; $('.np-pos', el).textContent = clock(f * P.duration); };
      show(scrubAt(e));
      const move = ev => show(scrubAt(ev));
      const up = ev => {
        line.removeEventListener('pointermove', move); line.removeEventListener('pointerup', up); line.removeEventListener('pointercancel', up);
        line.classList.remove('drag'); seeking = false;
        if (ev.type === 'pointerup') { const seconds = scrubAt(ev) * P.duration; P.position = seconds; posAt = performance.now(); send('seek', { seconds }); buzz('rigid'); if (npView === 'lyrics') { lyricsLine = -2; lightLyric(seconds, true); } }
      };
      line.addEventListener('pointermove', move); line.addEventListener('pointerup', up); line.addEventListener('pointercancel', up);
    });
    addEventListener('resize', fit);
    // Orbit 4.2 haptics: a tick every tenth of the song while scrubbing, a firmer one where you let go
    let seekTick = -1;
    seek.addEventListener('input', () => { const k = Math.floor(seek.value / 100); if (seekTick >= 0 && k !== seekTick) buzz('selection'); seekTick = k; });
    seek.addEventListener('change', () => { seekTick = -1; buzz('rigid'); });
    seek.oninput = () => { seeking = true; seek.style.setProperty('--p', `${seek.value / 10}%`); $('.np-pos', el).textContent = clock(seek.value / 1000 * P.duration); };
    seek.onchange = () => { seeking = false; const seconds = seek.value / 1000 * P.duration; P.position = seconds; posAt = performance.now(); send('seek', { seconds }); if (npView === 'lyrics') { lyricsLine = -2; lightLyric(seconds, true); } };
    // Capture a drag starting anywhere on the track, while retaining keyboard range input.
    let scrubPointer = null;
    const scrubMain = event => {
      const bounds = seek.getBoundingClientRect();
      seek.value = Math.round(Math.max(0, Math.min(1, (event.clientX - bounds.left) / Math.max(1, bounds.width))) * 1000);
      seek.dispatchEvent(new Event('input', { bubbles: true }));
    };
    seek.addEventListener('pointerdown', event => {
      if (!P.duration || scrubPointer !== null || event.button > 0) return;
      event.preventDefault(); event.stopPropagation();
      scrubPointer = event.pointerId;
      seek.setPointerCapture(event.pointerId);
      scrubMain(event);
    });
    seek.addEventListener('pointermove', event => { if (event.pointerId === scrubPointer) scrubMain(event); });
    const finishScrub = event => {
      if (event.pointerId !== scrubPointer) return;
      scrubPointer = null;
      if (event.type === 'pointerup') {
        scrubMain(event);
        seek.dispatchEvent(new Event('change', { bubbles: true }));
      } else { seeking = false; drawPlayer(); }
      if (seek.hasPointerCapture(event.pointerId)) seek.releasePointerCapture(event.pointerId);
    };
    seek.addEventListener('pointerup', finishScrub);
    seek.addEventListener('pointercancel', finishScrub);
    seek.addEventListener('lostpointercapture', finishScrub);
    el.addEventListener('click', e => { const v = e.target.closest('[data-view]'); if (v) { npView = npView === v.dataset.view ? 'art' : v.dataset.view; el.dataset.track = ''; drawPlayer(); if (window.stageIdle) window.stageIdle(); } });
  }
  el.classList.toggle('art-view', npView === 'art');
  el.classList.toggle('ly-view', npView === 'lyrics');
  syncLyricsOrientation();
  el.classList.toggle('q-view', npView === 'queue');
  const key = `${t.id}|${npView}|${P.queue.length}|${P.index}|${npView === 'queue' ? P.repeat + P.queue.slice(P.index + 1).map(x => x.id).join(',') : ''}`;
  const changed = el.dataset.track !== key;
  if (changed) {
    el.dataset.track = key;
    el.style.setProperty('--art', safeImg(t.art) ? `url("${safeImg(t.art)}")` : 'none');
    $('.np-t', el).textContent = t.title;
    $('.nps-t', el).textContent = t.title; $('.nph-t', el).textContent = t.title; { const hi = $('.nph-art', el), u = safeImg(t.art); if (u && hi.getAttribute('src') !== u) hi.src = u; }
    const from = playingFrom && playingFrom.id === t.id ? playingFrom : playingFrom && P.queue.some(x => x.id === playingFrom.id) ? playingFrom : null;
    $('.np-from-k', el).textContent = from ? `Playing from ${from.kind}` : 'Now playing';
    $('.np-from', el).textContent = from ? from.name : '';
    if (window.stageMeta) window.stageMeta();
    // Orbit 2.1: each artist's name is its own button: a tap opens that artist, not always the first one.
    el.querySelectorAll('.np-a').forEach(n => { n.innerHTML = (t.artists || []).filter(a => a && a.name).map(a => (a.id ? `<button class="np-an" data-artist-id="${esc(a.id)}">${esc(a.name)}</button>` : `<span class="np-an">${esc(a.name)}</span>`)).join('<span class="np-sep">, </span>'); });
    lyricsButton(t);
    const stage = $('.np-stage', el);
    if (npView !== 'lyrics' && window.OrbitLyrics) window.OrbitLyrics.coverBg(null);
    if (npView === 'queue') {
      // Orbit 3.0 Queue A: lime group labels, the song now as a mini slab, then what's next (hold to drag, swipe to
      // remove), then what autoplay adds (Player.swift marks them "autoplay"; picked by YouTube Music's radio for it).
      const up = P.queue.map((x, i) => [x, i]).slice(P.index + 1);
      const k = reg(P.queue), kept = $('.np-list', stage) ? $('.np-list', stage).scrollTop : 0;
      const firstAuto = up.findIndex(([x]) => x.source === 'autoplay');
      const mine = firstAuto < 0 ? up : up.slice(0, firstAuto), auto = firstAuto < 0 ? [] : up.slice(firstAuto);
      const then = P.repeat === 'all' ? 'Then your list plays again' : P.repeat === 'one' ? 'This song repeats' : `Similar to ${t.title}`;
      stage.innerHTML = `<div class="np-list"><h3 class="qg">Now playing</h3>
        <div class="q-now">${monoMini(t, 40)}<span class="meta"><span class="t">${esc(t.title)}</span><span class="s">${esc(artistLine(t))}</span></span></div>
        ${mine.length ? `<h3 class="qg">Next up · ${mine.length}</h3>${mine.map(([x, i]) => trow(x, k, i, { qi: i })).join('')}` : ''}
        <div class="q-auto"><span><h3 class="qg">${P.repeat === 'off' ? 'Autoplay' : 'Then'}</h3><small>${esc(then)}</small></span></div>
        ${auto.map(([x, i]) => trow(x, k, i, { qi: i })).join('')}</div>`;
      tintMonos(stage);
      $('.np-list', stage).scrollTop = kept;
    } else if (npView === 'lyrics') {
      if (window.OrbitLyrics) window.OrbitLyrics.coverBg(null);
      stage.innerHTML = `<div class="np-lyrics"><div class="ly-state loading"><i class="ly-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></i><b>Finding the lyrics…</b></div></div>`;
      loadLyrics(t);
    } else {
      // the cover is the Monolith (monolith.js, WebGL): the same canvas moves into each song's stage
      stage.innerHTML = `<div class="np-art"></div>
        <button class="np-uncover" data-cmd="uncover">${icon('music')}<span>Show cover</span></button>`;
      const art = $('.np-art', stage);
      if (!(window.OrbitMonolith && window.OrbitMonolith.attach(art, t))) art.innerHTML = `<div class="np-flat">${img(bigArt(t.art), '', true)}</div>`;
      if (seamFor === t.id) tintOf(t.art).then(c => window.OrbitMonolith && window.OrbitMonolith.setColour(c));
    }
    tintOf(t.art).then(c => { if (current() && current().id === t.id) el.style.setProperty('--tint', c || ''); });
    document.querySelectorAll('.np-views button').forEach(b => b.classList.toggle('on', b.dataset.view === npView));
  }
  playerIcon($('.np-like', el), liked.has(t.id) ? 'heartOn' : 'heart');
  $('.np-like', el).classList.toggle('on', liked.has(t.id));
  playerIcon($('.np-play', el), P.playing ? 'pause' : 'play');
  el.classList.toggle('playing', !!P.playing);
  playerIcon($('.nps-play', el), P.playing ? 'pause' : 'play');
  if (!seeking) $('.nps-line b', el).style.width = `${P.duration ? Math.min(100, P.position / P.duration * 100) : 0}%`;
  $('.np-shuffle', el).classList.toggle('on', P.shuffle);
  playerIcon($('.np-repeat', el), P.repeat === 'one' ? 'repeat1' : 'repeat');
  $('.np-repeat', el).classList.toggle('on', P.repeat !== 'off');
  if (!seeking) {
    $('.np-seek', el).value = P.duration ? Math.round(P.position / P.duration * 1000) : 0;
    $('.np-seek', el).style.setProperty('--p', `${$('.np-seek', el).value / 10}%`);
    $('.np-pos', el).textContent = clock(P.position);
  }
  $('.np-dur', el).textContent = clock(P.duration);
  $('.np-msg', el).textContent = P.error || (P.loading ? 'Loading…' : '');
  if (npView === 'lyrics') lightLyric();
  markPlaying();
}

// Orbit 4.3: the Lyrics button always stays (4.2 hid it and threw you back to the cover when a song had none, so the
// player flipped views between songs). The lyrics view shows its own states instead: finding, none (instrumental),
// not synced, couldn't reach (with Try again). The lookup still runs once per song, and its lines go to the Lock Screen.
async function lyricsButton(t) {
  const b = $('#player [data-view="lyrics"]'); if (!b) return;
  b.hidden = false;
  let ly = lyricsCache.get(t.id);
  if (ly === undefined) { b.classList.add('pending'); try { ly = await ensureLyrics(t); } catch { ly = null; } }
  if (!current() || current().id !== t.id) return;
  const has = !!(ly && ((ly.synced && ly.synced.length) || (ly.plain && ly.plain.some(Boolean))));
  b.classList.remove('pending'); b.classList.toggle('none', !has);
  lockLyrics(t, ly);
}
// Orbit Lab: the song's synced lines go to the Lock Screen once per song (Player.swift shows the line being sung under the
// title); off in Lab settings sends an empty list, which puts the artist back.
let lockSentFor = '';
const lockLinesOf = ly => (ly && Array.isArray(ly.synced) ? ly.synced.filter(l => Number.isFinite(Number(l.t))).slice(0, 500).map(l => ({ t: Number(l.t), text: String(l.text || '').replace(/<[^>]*>/g, '').trim().slice(0, 140) })) : []);
function lockLyrics(t, ly) {
  if (!NATIVE || !t) return;
  const style = window.OrbitLab ? window.OrbitLab.get('lockStyle') : 'cover', on = style !== 'off';
  const lines = on ? lockLinesOf(ly) : [];
  const key = `${t.id}|${style}|${lines.length}|${lines.length ? JSON.stringify([lines[0], lines[lines.length - 1]]) : ''}`;
  if (key === lockSentFor) return; lockSentFor = key;
  send('lockLyrics', { id: t.id, lines, style }); lockAhead();
}
// The page is frozen while the phone is locked, so the words of the next songs are handed over while it is still awake:
// one song at a time, up to 12 ahead, and not while a song is still loading.
const lockGiven = new Set(); let lockGoing = false;
async function lockAhead() {
  if (!NATIVE || lockGoing || (window.OrbitLab && window.OrbitLab.get('lockStyle') === 'off')) return; lockGoing = true;
  try {
    for (let n = 0; n < 12; n++) {
      const s = P.queue.slice(P.index + 1, P.index + 13).find(x => x && x.id && !lockGiven.has(x.id)); if (!s) break;
      for (let i = 0; i < 20 && P.loading; i++) await new Promise(r => setTimeout(r, 500));
      if (lockGiven.size > 50) lockGiven.clear(); lockGiven.add(s.id);
      const ly = await ensureLyrics(s).catch(() => null), lines = lockLinesOf(ly); if (lines.length) send('lockLyrics', { id: s.id, lines, ahead: true });
      await new Promise(r => setTimeout(r, 1200));
    }
  } finally { lockGoing = false; }
}
if (window.OrbitLab) window.OrbitLab.on(k => { if (k === 'lockStyle' && current()) lockLyrics(current(), lyricsCache.get(current().id)); });
// Karaoke in the full player: synced lyrics follow the song; tap a line to jump there.
const lyStateLoading = '<div class="ly-state loading"><i class="ly-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></i><b>Finding the lyrics…</b></div>';
// Orbit 4.3: your finger wins. While you scroll the lyrics yourself, and for 3 s after, they don't recentre.
let lyricsHeldUntil = 0;
async function loadLyrics(t) {
  const request = ++lyricsRequest;
  lyricsLines = []; lyricsLine = -2;
  let ly = null, failed = false;
  if (lyricsCache.has(t.id)) ly = lyricsCache.get(t.id);
  else {
    const b0 = $('.np-lyrics'); if (b0 && !b0.querySelector('.ly, .lyx')) b0.innerHTML = lyStateLoading;
    try { ly = await ensureLyrics(t); } catch { failed = true; }
  }
  // View and track may have changed while the network request was running.
  // An older response must never overwrite lyrics for the current song.
  const box = $('.np-lyrics');
  if (request !== lyricsRequest || !box || !current() || current().id !== t.id || npView !== 'lyrics') return;
  box.classList.remove('theatre');
  // Orbit Lab: a lyric theatre style takes the box (lyrics.js); Classic (3.0) and unsynced lyrics use the list below
  if (!failed && ly && window.OrbitLyrics && window.OrbitLyrics.mount(box, t, ly)) { lyricsLines = []; return; }
  lyricsLines = ly && Array.isArray(ly.synced) && ly.synced.length
    ? ly.synced.slice().filter(l => Number.isFinite(Number(l.t))).sort((x, y) => Number(x.t) - Number(y.t)) : [];
  if (failed) { box.innerHTML = `<div class="ly-state"><b>Couldn't reach the lyrics</b><small>Check the connection.</small><button class="btn" data-ly-retry>Try again</button></div>`; $('[data-ly-retry]', box).onclick = () => { lyricsCache.delete(t.id); box.innerHTML = lyStateLoading; loadLyrics(t); }; return; }
  else if (!ly || !((ly.synced && ly.synced.length) || (ly.plain && ly.plain.some(Boolean)))) { box.innerHTML = `<div class="ly-state none"><i class="ly-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></i><b>No lyrics for this one</b><small>Instrumental, or nobody has written them down yet.</small></div>`; return; }
  else if (lyricsLines.length) box.innerHTML = lyricsLines.map((l, k) => '<p class="ly" data-k="' + k + '">' + (l.text ? l.text.split(/(\s+)/).map(w => (/^\s*$/.test(w) ? w : '<span class="lw">' + esc(w) + '</span>')).join('') : '♪') + '</p>').join('');
  else box.innerHTML = (ly.plain || []).map(l => '<p class="ly plain">' + (esc(l) || '&nbsp;') + '</p>').join('') + '<p class="hint">Not synced to the song.</p>';
  box.ontouchstart = () => { lyricsHeldUntil = Infinity; };
  box.ontouchend = box.ontouchcancel = () => { lyricsHeldUntil = performance.now() + 3000; };
  box.onclick = e => {
    const p = e.target.closest('.ly[data-k]');
    if (!p || !lyricsLines[+p.dataset.k]) return;
    const seconds = Number(lyricsLines[+p.dataset.k].t);
    send('seek', { seconds });
    lyricsHeldUntil = 0;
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
  const seconds = Number.isFinite(position) ? position : songClock();
  // Upper-bound search: starts at the song's real playhead on first entry,
  // not at the first line, and continues to work for seeking backwards.
  let lo = 0, hi = lyricsLines.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (Number(lyricsLines[m].t) <= seconds + LYRIC_LEAD) lo = m + 1;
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
  // the sung words fill in the seam colour: the line's time split across its words by length
  if (i >= 0) {
    const ws = line.querySelectorAll('.lw');
    if (ws.length) {
      const t0 = Number(lyricsLines[i].t), t1 = i + 1 < lyricsLines.length ? Number(lyricsLines[i + 1].t) : t0 + 4;
      const f = Math.max(0, Math.min(1, (seconds - t0) / Math.max(.5, Math.min(t1 - t0, 8))));
      const total = [...ws].reduce((a, w) => a + w.textContent.length + 1, 0);
      let acc = 0;
      ws.forEach(w => { acc += w.textContent.length + 1; w.classList.toggle('on', acc / total <= f + .02 || f >= 1); });
    }
  }
  const now = performance.now();
  if (!immediate && now < lyricsHeldUntil) return;   // you're reading somewhere else: leave the scroll alone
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
  const el = e.target.closest('[data-back],[data-play],[data-menu],[data-go],[data-tab],[data-cmd],[data-link],[data-shuffle],[data-radio],[data-remove],[data-artist-id],[data-artist-name]');
  if (!el) return;
  const d = el.dataset;
  if (d.artistId || d.artistName) { buzz('light'); if (!$('#sheet').hidden) { const x = $('#sheet .sh-x'); if (x) x.click(); } return d.artistId ? go('artist', d.artistId) : artistByName(d.artistName); }
  if (d.back !== undefined) return back();
  if (d.tab) return switchTab(d.tab);
  if (d.remove !== undefined) return send('remove', { index: +d.remove });
  if (d.play) {
    const r = fromRef(d.play);
    if (r) {
      if (!el.closest('.np-list, .fp-list') && r.track) playingFrom = r.ctx.from ? { kind: r.ctx.from[0], name: r.ctx.from[1], id: r.track.id } : null;
      if (el.closest('.np-list, .fp-list')) send('jump', { index: r.i }); else play(r.tracks, r.i);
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
      const name = window.OrbitMonolith && window.OrbitMonolith.nextMaterial();
      if (name) { buzz('medium'); toast(name); }
      return null;
    }
    if (d.cmd === 'airplay') { if (NATIVE) send('airplay'); else toast('AirPlay is in the iPhone app'); return null; }
    if (d.cmd === 'np-artist') { const a = current() && (current().artists || []).find(x => x && x.id); return a ? go('artist', a.id) : null; }
    return send(d.cmd);
  }
  return null;
});
{
  const mini = $('#mini');
  let press = null, openedAt = -Infinity;
  mini.addEventListener('pointerdown', e => {
    press = !e.target.closest('button') && e.isPrimary ? { id:e.pointerId, x:e.clientX, y:e.clientY, at:performance.now() } : null;
  }, { passive:true });
  mini.addEventListener('pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) press = null;
  }, { passive:true });
  mini.addEventListener('pointercancel', () => { press = null; }, { passive:true });
  mini.addEventListener('pointerup', e => {
    const tap = press; press = null;
    if (!tap || tap.id !== e.pointerId || performance.now() - tap.at > 450 || e.target.closest('button')) return;
    openedAt = performance.now();
    openPlayer();
  }, { passive:true });
  mini.addEventListener('click', e => {
    if (e.detail === 0 && !e.target.closest('button') && performance.now() - openedAt > 400) openPlayer();
  });
}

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
  $('#tabs').innerHTML = [['home', 'Home'], ['search', 'Search'], ['library', 'Library']].map(([k, l]) => `<button data-tab="${k}" aria-label="${l}"><i>${OrbitTerm.px(k)}</i><span>${l}</span></button>`).join('');
  refreshLibrary().then(() => switchTab('home'), () => switchTab('home'));
  if (NATIVE) send('ready');
  { const left = window.orbitInstall && orbitInstall.ends ? (orbitInstall.ends - Date.now()) / 3600e3 : 99; if (left > 0 && left < 30) setTimeout(() => toast(`${window.SPUTNIK ? 'Sputnik' : 'Orbit'} stops opening in ${Math.max(1, Math.round(left))} hours. Install it again with Sideloadly.`), 3000); }
  // Orbit 4.3: iOS stopped the page (usually for memory) and Orbit reloaded it: back to where you were, and say so
  if (window.orbitRecovered) setTimeout(() => { restoreRoute(); toast('Orbit reloaded after iOS freed memory. Your place is kept.'); }, 400);
}
// stage.js and gestures.js load after this file: start once the page has them all.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
