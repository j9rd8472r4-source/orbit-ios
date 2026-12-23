// The hidden YouTube Music page (desktop/ytm.js). Orbit's script below runs in the page's own world before the site's
// scripts (the same script as ios/Orbit/HiddenYTM.swift, plus Orbit's song in the media session) and can only send small
// state messages back (ytm:msg, checked again in ytm.js). Sandboxed preload: no Node here, only Electron's bridge.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('__orbitHost', { post: m => { try { ipcRenderer.send('ytm:msg', JSON.parse(JSON.stringify(m))); } catch { /* not cloneable */ } } });

function inject() {
  if (window.__orbit) return;
  const post = m => { try { window.__orbitHost.post(m); } catch (e) { /* ignore */ } };

  // 1. Ads removed from the player's answers before the site reads them.
  const AD = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams'];
  const prune = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 5) return o;
    if (Array.isArray(o)) { for (const x of o) prune(x, depth + 1); return o; }
    for (const k of AD) if (k in o) { try { delete o[k]; } catch (e) { /* ignore */ } }
    for (const k of ['playerResponse', 'response', 'playerConfig']) if (o[k] && typeof o[k] === 'object') prune(o[k], depth + 1);
    return o;
  };
  const looksAd = o => o && typeof o === 'object' && (('adPlacements' in o) || ('playerAds' in o) || ('adSlots' in o) || ('playerResponse' in o));
  const parse = JSON.parse;
  JSON.parse = function () { const r = parse.apply(this, arguments); try { if (looksAd(r)) prune(r, 0); } catch (e) { /* ignore */ } return r; };
  const rjson = Response.prototype.json;
  Response.prototype.json = function () { return rjson.call(this).then(r => { try { if (looksAd(r)) prune(r, 0); } catch (e) { /* ignore */ } return r; }); };
  const rtext = Response.prototype.text;
  Response.prototype.text = function () {
    const url = this.url || '';
    return rtext.call(this).then(t => {
      if (!/\/youtubei\/v1\/(player|next)/.test(url) || (t.indexOf('adPlacements') < 0 && t.indexOf('playerAds') < 0 && t.indexOf('adSlots') < 0)) return t;
      try { return JSON.stringify(prune(parse(t), 0)); } catch (e) { return t; }
    });
  };
  let initial;
  try { Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get: () => initial, set: v => { initial = prune(v, 0); } }); } catch (e) { /* ignore */ }

  // 2. The page always counts as visible and in use (no "paused, continue listening?").
  try {
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' });
  } catch (e) { /* ignore */ }
  for (const t of ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'blur']) {
    window.addEventListener(t, e => e.stopImmediatePropagation(), true);
    document.addEventListener(t, e => e.stopImmediatePropagation(), true);
  }

  const player = () => document.getElementById('movie_player');
  const video = () => document.querySelector('#movie_player video') || document.querySelector('video');
  const currentId = () => {
    try { const p = player(); const d = p && p.getVideoData && p.getVideoData(); if (d && d.video_id) return d.video_id; } catch (e) { /* ignore */ }
    try { return new URL(location.href).searchParams.get('v') || ''; } catch (e) { return ''; }
  };
  const adShowing = () => { const p = player(); return !!(p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'))); };

  let wantPlay = /[?&]v=/.test(location.search), adWas = false, readySent = false, vol = 1;   // the home page (warm shell) stays silent
  const report = (event, extra) => {
    const v = video();
    post(Object.assign({ event, id: currentId(), t: v ? v.currentTime : 0, d: v ? v.duration : 0, paused: v ? v.paused : true, ended: v ? v.ended : false, ad: adShowing() }, extra || {}));
  };

  // 3. Orbit's song in the media session (Windows' media flyout, keyboard media keys), not the site's.
  let meta = null, MS = null;
  const applyMeta = () => {
    try {
      if (!meta || !navigator.mediaSession || !window.MediaMetadata) return;
      const art = meta.art ? [{ src: meta.art, sizes: '544x544', type: 'image/jpeg' }] : [];
      MS.call(navigator.mediaSession, new window.MediaMetadata({ title: meta.title, artist: meta.artist, album: meta.album, artwork: art }));
    } catch (e) { /* ignore */ }
  };
  try {
    const d = Object.getOwnPropertyDescriptor(MediaSession.prototype, 'metadata');
    if (d && d.set) {
      MS = d.set;
      Object.defineProperty(MediaSession.prototype, 'metadata', { configurable: true, get: d.get, set(v) { if (!meta) d.set.call(this, v); } });
    }
  } catch (e) { /* ignore */ }

  // 4. Orbit's controls.
  window.__orbit = {
    load(id, start) {
      wantPlay = true;
      const p = player();
      if (!p || !p.loadVideoById) return 'none';
      try { p.loadVideoById({ videoId: id, startSeconds: start || 0 }); } catch (e) { return 'none'; }
      report('accepted', { want: id });
      setTimeout(() => { const v = video(); if (v && v.paused && wantPlay) v.play().catch(() => {}); }, 400);
      return 'api';
    },
    play() { wantPlay = true; const v = video(); if (v) v.play().catch(e => report('error', { message: `play: ${e.name}` })); },
    pause() { wantPlay = false; const v = video(); if (v) v.pause(); },
    seek(s) { const v = video(); if (v && isFinite(s)) v.currentTime = s; },
    keepGoing() { const v = video(); if (v && wantPlay && v.paused && !v.ended) v.play().catch(() => {}); },
    volume(x) { vol = Math.max(0, Math.min(1, +x)); const v = video(); if (v && !adShowing()) v.volume = vol; },
    setMeta(m) { meta = m; applyMeta(); },
  };

  // 5. What the <video> does, to Orbit (media events don't bubble, so they're caught on the way down).
  for (const t of ['playing', 'pause', 'ended', 'error', 'waiting', 'loadedmetadata']) {
    document.addEventListener(t, e => { if (e.target && e.target.tagName === 'VIDEO') report(t, t === 'error' && e.target.error ? { message: `media error ${e.target.error.code}` } : null); }, true);
  }
  // sound has started (a new song, or after a skip): said at once, not at the next half-second tick
  document.addEventListener('playing', e => { if (e.target && e.target.tagName === 'VIDEO') for (const ms of [60, 180]) setTimeout(() => report('tick'), ms); }, true);

  // 6. Every quarter second: report, skip any ad that slipped through, keep Orbit's volume, keep "you're there".
  let n = 0;
  setInterval(() => {
    const v = video();
    const ad = adShowing();
    if (v && ad) {
      v.muted = true;
      if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.1) v.currentTime = v.duration;
      for (const b of document.querySelectorAll('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button[id^="skip-button"]')) { try { b.click(); } catch (e) { /* ignore */ } }
    } else if (v && adWas) v.muted = false;
    if (ad && !adWas) report('ad');
    adWas = ad;
    if (v && !ad) { if (v.muted) v.muted = false; if (Math.abs(v.volume - vol) > 0.01) v.volume = vol; }
    if (!readySent) { const p = player(); if (p && typeof p.loadVideoById === 'function') { readySent = true; post({ event: 'ready' }); } }
    if (++n % 2 === 0 && v) report('tick');
    if (n % 8 === 0) applyMeta();
    if (n % 20 === 0) {
      window._lact = Date.now();
      for (const b of document.querySelectorAll('ytmusic-you-there-renderer button, tp-yt-paper-dialog ytmusic-you-there-renderer #button')) { try { b.click(); } catch (e) { /* ignore */ } }
    }
  }, 250);

  // 7. Media keys and the flyout's next/previous go to Orbit's queue, not the site's.
  if (navigator.mediaSession) {
    const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
    navigator.mediaSession.setActionHandler = (a, h) => {
      if (a === 'nexttrack') return set(a, () => post({ remote: 'next' }));
      if (a === 'previoustrack') return set(a, () => post({ remote: 'previous' }));
      return set(a, h);
    };
    const bind = () => { try { set('nexttrack', () => post({ remote: 'next' })); set('previoustrack', () => post({ remote: 'previous' })); } catch (e) { /* ignore */ } };
    document.addEventListener('DOMContentLoaded', bind);
    bind();
  }
}

if (contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func: inject });
else webFrame.executeJavaScript(`(${inject.toString()})()`);
