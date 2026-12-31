// The hidden YouTube Music page (desktop/ytm.js). Orbit's script below runs in the page's own world before the site's
// scripts (the same script as ios/Orbit/HiddenYTM.swift, plus Orbit's song in the media session) and can only send small
// state messages back (ytm:msg, checked again in ytm.js). Sandboxed preload: no Node here, only Electron's bridge.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('__orbitHost', {
  sound: ipcRenderer.sendSync('ytm:wantsSound') === true ? (id, d, t, pcm) => { try { ipcRenderer.send('ytm:sound', { id: String(id), d: +d, t: +t, pcm }); } catch { /* not cloneable */ } } : null,
  post: m => { try { ipcRenderer.send('ytm:msg', JSON.parse(JSON.stringify(m))); } catch { /* not cloneable */ } } });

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
  // Orbit doesn't let the site's log requests out (ytm.js). The site kept each one that failed and tried them all again, for ever: 3,667 of
  // them had piled up, read over and over. They are answered here instead, and what had piled up is thrown away.
  const LOG = /^(https:\/\/[\w.]+)?\/youtubei\/v1\/log_event/, send = window.fetch;
  window.fetch = function (r) { return LOG.test(String((r && r.url) || r).replace('https://music.youtube.com', '')) ? Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })) : send.apply(this, arguments); };
  setTimeout(async () => {
    try {
      for (const d of await indexedDB.databases()) {
        if (!/^(LogsDatabaseV2|ServiceWorkerLogsDatabase)/.test(d.name)) continue;
        const q = indexedDB.open(d.name, d.version);
        q.onupgradeneeded = () => q.transaction.abort();   // it went away meanwhile: leave it to the site
        q.onsuccess = () => { const db = q.result; db.onversionchange = () => db.close(); try { const names = [...db.objectStoreNames], t = names.length && db.transaction(names, 'readwrite'); if (t) { for (const n of names) t.objectStore(n).clear(); t.oncomplete = t.onabort = () => db.close(); } else db.close(); } catch (e) { db.close(); } };
      }
    } catch (e) { /* only tidying */ }
  }, 6000);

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
    post(Object.assign({ event, id: currentId(), t: v ? v.currentTime : 0, d: v ? v.duration : 0, at: v && !v.paused && !v.seeking && v.readyState > 2 ? Date.now() : 0, paused: v ? v.paused : true, ended: v ? v.ended : false, ad: adShowing() }, extra || {}));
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

// Listening: the song's own sound, as the page loads it (about 20 seconds before it is heard, and all of the lined-up song's
// start). It is decoded in memory, 50 times a second the loudness of 24 bands is measured, 25 times a second that of 49 notes,
// and those numbers go to Orbit (event 'music', web/music-ear.js finds the beats in them). When exact lyrics are on, the sound goes to
// desktop/lyric-ear.js as well, on this PC and in memory only. The sound is never kept.
function listen() {
  const MSP = window.MediaSource && window.MediaSource.prototype, SBP = window.SourceBuffer && window.SourceBuffer.prototype;
  if (!MSP || !SBP || !window.OfflineAudioContext || window.__orbitEar) return;
  window.__orbitEar = true;
  const SR = 22050, HOP = 441, PAD = 2048, BANDS = 24, LOW = 45, NOTES = 49;
  const audio = new WeakSet(), jobs = [];
  let buf = new Uint8Array(0), song = null, busy = false;

  const add = MSP.addSourceBuffer;
  MSP.addSourceBuffer = function (type) { const b = add.apply(this, arguments); if (/^audio\/webm/.test(type)) audio.add(b); return b; };
  const append = SBP.appendBuffer;
  SBP.appendBuffer = function (d) {
    try { if (audio.has(this)) take(d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); } catch (e) { buf = new Uint8Array(0); }
    return append.apply(this, arguments);
  };

  // --- WebM: a head (EBML, Info, Tracks), then clusters of about ten seconds, each with its own time
  const join = parts => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
  const HEAD = 0x1A45DFA3, SEGMENT = 0x18538067, INFO = 0x1549A966, TRACKS = 0x1654AE6B, CLUSTER = 0x1F43B675;
  function element(b, at) {   // { id, from, size } of the element at `at`, or null when more bytes are needed
    if (at + 1 > b.length) return null;
    const il = Math.clz32(b[at]) - 23; if (il > 4) throw new Error('not webm');
    if (at + il + 1 > b.length) return null;
    let id = 0; for (let i = 0; i < il; i++) id = id * 256 + b[at + i];
    const sl = Math.clz32(b[at + il]) - 23; if (sl > 8) throw new Error('not webm');
    if (at + il + sl > b.length) return null;
    let size = b[at + il] & (255 >> sl), all = size === (255 >> sl); for (let i = 1; i < sl; i++) { const x = b[at + il + i]; size = size * 256 + x; all = all && x === 255; }
    return { id, from: at + il + sl, size: all ? Infinity : size };
  }
  const uint = (b, e) => { let v = 0; for (let i = 0; i < e.size; i++) v = v * 256 + b[e.from + i]; return v; };
  function children(b, from, to, f) { while (from < to) { const e = element(b, from); if (!e || f(e) === false) return; from = e.from + e.size; } }
  const videoId = () => { try { return document.getElementById('movie_player').getVideoData().video_id || ''; } catch (e) { return ''; } };

  function take(d) {
    const first = d.length > 3 ? ((d[0] << 24 | d[1] << 16 | d[2] << 8 | d[3]) >>> 0) : 0;
    buf = first === HEAD || first === CLUSTER ? d.slice() : join([buf, d]);   // a skip starts again at a cluster
    let at = 0;
    for (;;) {
      const e = element(buf, at); if (!e) break;
      if (e.id === SEGMENT) { at = e.from; continue; }
      if (e.size === Infinity) throw new Error('open element');
      const end = e.from + e.size; if (end > buf.length) break;
      const raw = () => buf.slice(at, end);
      if (e.id === HEAD) song = { id: videoId(), head: [raw(), new Uint8Array([0x18, 0x53, 0x80, 0x67, 1, 255, 255, 255, 255, 255, 255, 255])], scale: 1e6, dur: 0, done: new Set(), hold: null, t0: 0 };
      else if (song && e.id === INFO) {
        song.head.push(raw()); let ticks = 0;
        children(buf, e.from, end, c => { if (c.id === 0x2AD7B1) song.scale = uint(buf, c); if (c.id === 0x4489) { const v = new DataView(buf.buffer, buf.byteOffset + c.from, c.size); ticks = c.size === 8 ? v.getFloat64(0) : v.getFloat32(0); } });
        song.dur = ticks * song.scale / 1e9;
      } else if (song && e.id === TRACKS) song.head.push(raw());
      else if (song && e.id === CLUSTER) {
        let t = 0; children(buf, e.from, end, c => { if (c.id === 0xE7) { t = uint(buf, c) * song.scale / 1e9; return false; } });
        if (!song.done.has(t)) { song.done.add(t); jobs.push({ song, t, data: join([...song.head, raw()]) }); next(); }
      }
      at = end;
    }
    buf = buf.slice(at);
  }

  async function next() {
    if (busy) return; busy = true;
    while (jobs.length) {
      const j = jobs.shift(), s = j.song; s.id = s.id || videoId(); const copy = window.__orbitHost.sound && s.id ? j.data.slice().buffer : null;
      try {
        const a = await new OfflineAudioContext(1, 1, SR).decodeAudioData(j.data.buffer), x = a.getChannelData(0).slice();
        for (let c = 1; c < a.numberOfChannels; c++) { const y = a.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += y[i]; }
        if (a.numberOfChannels > 1) for (let i = 0; i < x.length; i++) x[i] /= a.numberOfChannels;
        measure(s, j.t, x);
      } catch (e) { /* this part stays unheard */ }
      // the sound itself, for matching the lyrics to the voice (desktop/lyric-ear.js); it stays in memory there too
      if (copy) try {
        const a = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(copy), l = a.getChannelData(0), r = a.getChannelData(a.numberOfChannels > 1 ? 1 : 0), o = new Int16Array(l.length * 2);
        for (let i = 0; i < l.length; i++) { o[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767; o[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
        window.__orbitHost.sound(s.id, s.dur, j.t, o);
      } catch (e) { /* this part stays unheard */ }
      await new Promise(r => setTimeout(r, 30));
    }
    busy = false;
  }

  // --- how loud each band and note is
  function fft(n) {
    const bits = Math.log2(n), rev = new Uint16Array(n), co = new Float64Array(n / 2), si = new Float64Array(n / 2), win = new Float32Array(n), re = new Float64Array(n), im = new Float64Array(n), mag = new Float32Array(n / 2);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / n); }
    for (let i = 0; i < n / 2; i++) { co[i] = Math.cos(2 * Math.PI * i / n); si[i] = -Math.sin(2 * Math.PI * i / n); }
    return (x, from) => {
      for (let i = 0; i < n; i++) { re[rev[i]] = x[from + i] * win[i]; im[i] = 0; }
      for (let len = 2; len <= n; len *= 2) { const h = len / 2, step = n / len; for (let i = 0; i < n; i += len) for (let k = 0, w = 0; k < h; k++, w += step) { const p = i + k, q = p + h, a = re[q] * co[w] - im[q] * si[w], b = re[q] * si[w] + im[q] * co[w]; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b; } }
      for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]) * 4 / n;
      return mag;
    };
  }
  const quick = fft(1024), fine = fft(4096), level = p => Math.max(0, Math.min(255, Math.round((10 * Math.log10(p + 1e-11) + 100) * 2.4)));
  const edge = Array.from({ length: BANDS + 1 }, (_, k) => 40 * Math.pow(10500 / 40, k / BANDS) / (SR / 1024));
  const span = Array.from({ length: BANDS }, (_, k) => { const a = Math.max(1, Math.round(edge[k])); return [a, Math.max(a + 1, Math.round(edge[k + 1]))]; });
  const note = Array.from({ length: NOTES }, (_, k) => { const f = 440 * Math.pow(2, (LOW + k - 69) / 12) / (SR / 4096); return [Math.round(f * .974), Math.round(f * 1.027)]; });

  function measure(s, t, x) {
    // carry on from the part before when this one follows it, so nothing is lost where they meet
    const gap = s.hold ? Math.round((t - s.t0) * SR) - s.hold.length : NaN;
    if (Math.abs(gap) < 1200) {
      const o = new Float32Array(s.hold.length + gap + x.length); o.set(gap < 0 ? s.hold.subarray(0, s.hold.length + gap) : s.hold); o.set(x, s.hold.length + gap);
      const a = s.hold[s.hold.length - 1]; for (let i = 0; i < gap; i++) o[s.hold.length + i] = a + (x[0] - a) * (i + 1) / (gap + 1);
      s.hold = o;
    } else { s.hold = new Float32Array(PAD + x.length); s.hold.set(x, PAD); s.t0 = t - PAD / SR; }
    const h = s.hold; let f = Math.ceil((s.t0 + PAD / SR) * 50 - 1e-6); if (f % 2) f++;   // frame number: 50 a second, notes on the even ones
    const n = Math.floor(((s.t0 + (h.length - PAD) / SR) * 50 - f) / 2) * 2; if (n < 2) return;
    let b = '', m = '', c = 0;
    for (let i = 0; i < n; i++) {
      c = Math.round(((f + i) / 50 - s.t0) * SR); if (c - PAD < 0) c = PAD; if (c + PAD > h.length) c = h.length - PAD;
      let g = quick(h, c - 512); for (const [p, q] of span) { let e = 0; for (let k = p; k < q; k++) e += g[k] * g[k]; b += String.fromCharCode(level(e)); }
      if (i % 2 === 0) { g = fine(h, c - PAD); for (const [p, q] of note) { let e = 0; for (let k = p; k <= q; k++) if (g[k] > e) e = g[k]; m += String.fromCharCode(level(e * e)); } }
    }
    const cut = Math.max(0, Math.round(((f + n) / 50 - s.t0) * SR) - PAD); s.hold = h.slice(cut); s.t0 += cut / SR;
    if (s.id) window.__orbitHost.post({ event: 'music', id: s.id, d: s.dur, f, n, b, m });
  }
}

for (const func of [inject, listen]) {
  if (contextBridge.executeInMainWorld) contextBridge.executeInMainWorld({ func });
  else webFrame.executeJavaScript(`(${func.toString()})()`);
}
