// The hidden YouTube Music player (port of ios/Orbit/HiddenYTM.swift). A window that is never shown loads
// music.youtube.com; Orbit's queue, history and buttons stay in web/desktop.js, this only
// plays one song id at a time and reports what the site's <video> does. Ads: ad and tracking requests never load
// (webRequest filter below), the injected script (ytm-inject.js) removes ad fields from the player's answers before the
// site reads them, and anything that still shows as an ad is muted and skipped. The site's media session (Windows' media
// flyout, keyboard media keys) shows Orbit's song: next/previous go to Orbit's queue.
// There are two such windows ("decks"): one plays, the other has the next song loaded, muted and paused at its start, so
// skipping, or a song ending, starts it at once. Then they swap. The window that was playing keeps its song until the
// next one is lined up, so going back is quick too.
// "Show the YouTube Music page" (desktop Settings) puts the window on screen to sign in (e.g. for Premium).
const { app, BrowserWindow, session, ipcMain } = require('electron');
const path = require('path');

const AD_PATTERNS = [
  '*://*.doubleclick.net/*', '*://*.googlesyndication.com/*', '*://*.googleadservices.com/*', '*://*.google-analytics.com/*',
  '*://*.googletagservices.com/*', '*://*.googletagmanager.com/*', '*://adservice.google.com/*', '*://*.adservice.google.com/*',
  '*://*.youtube.com/api/stats/ads*', '*://*.youtube.com/pagead/*', '*://*.youtube.com/ptracking*', '*://*.youtube.com/get_midroll_*',
  '*://*.youtube.com/youtubei/v1/log_event*', '*://*.youtube.com/api/stats/qoe*', '*://*.youtube.com/generate_204*',
];
const ALLOWED = ['youtube.com', 'google.com', 'gstatic.com', 'googleusercontent.com', 'ytimg.com', 'googlevideo.com', 'google.com.au', 'ggpht.com', 'youtube-nocookie.com'];

function createYTM({ partition, send, lyrics = null, onLog = () => {} }) {
  const ses = session.fromPartition(partition);
  // The page says which browser it really is. Until 5.1 it claimed to be Chrome 140; YouTube checks that, and when it didn't
  // believe it, it sent the first 20 seconds of a song and held back the rest (skipping hung, songs stopped part-way).
  // Only Orbit's own name and version are left out.
  ses.setUserAgent(ses.getUserAgent().replace(` ${app.getName()}/${app.getVersion()}`, ''));
  ses.webRequest.onBeforeRequest({ urls: AD_PATTERNS }, (_d, cb) => cb({ cancel: true }));
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media' || perm === 'fullscreen'));

  // ---- one hidden page. `on(deck, kind, message)` gets what it says.
  function createDeck(on) {
  let web = null, shown = false;
  let pendingId = null, pendingStart = 0, apiReady = false, navigating = false, sentId = null, fallbackFor = null, wantPlaying = false;
  let readyWait = null, prepared = false, meta = null, muted = false, lineUp = null, ready = null, lineUpTimer = 0;   // lineUp: the song being lined up; ready: the one that is

  // Nobody sees this page, but its endless animations (a loading circle that never goes away) were drawn at the screen's full rate, all
  // day. While it is hidden every animation plays once and stops. Those that end still end, in case the site waits for one.
  let calm = null;
  const settle = async () => {
    if (!web || web.isDestroyed()) return; const wc = web.webContents, key = calm; calm = null;
    try { if (key) await wc.removeInsertedCSS(key); if (!shown) calm = await wc.insertCSS('*,*::before,*::after{animation-iteration-count:1!important}', { cssOrigin: 'user' }); } catch { /* the page went away */ }
  };
  const run = js => { if (web && !web.isDestroyed()) web.webContents.executeJavaScript(js, true).catch(() => {}); };
  const state = s => { if (lineUp || ready) return lined(s); on(self, 'state', s); };

  function ensureWeb() {
    if (web && !web.isDestroyed()) return web;
    web = new BrowserWindow({
      width: 1280, height: 800, show: false, skipTaskbar: true, title: 'YouTube Music (Orbit)', autoHideMenuBar: true,
      webPreferences: { partition, preload: path.join(__dirname, 'preload-ytm.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    web.webContents.setAudioMuted(muted);
    web.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    web.webContents.on('will-navigate', (e, url) => { try { const h = new URL(url).hostname; if (!ALLOWED.some(d => h === d || h.endsWith(`.${d}`))) e.preventDefault(); } catch { e.preventDefault(); } });
    web.webContents.on('dom-ready', () => { calm = null; settle(); });
    web.webContents.on('did-finish-load', () => {
      navigating = false;
      const id = pendingId;
      if (!id || apiReady || sentId === id) return;
      setTimeout(() => { if (pendingId === id && !apiReady && !navigating && fallbackFor !== id) { fallbackFor = id; open(id); } }, 2000);
    });
    web.webContents.on('did-fail-load', (_e, code, desc, _url, isMain) => {
      if (!isMain || code === -3) return;   // -3: aborted by a newer navigation
      navigating = false;
      if (!pendingId) { prepared = false; return; }
      state({ id: pendingId, t: 0, d: 0, paused: true, ended: false, ad: false, event: 'error', message: desc || 'The page could not load.' });
    });
    web.webContents.on('render-process-gone', () => { apiReady = false; navigating = false; sentId = null; if (pendingId) open(pendingId); else prepared = false; });
    web.on('close', e => { if (shown) { e.preventDefault(); hide(); } });
    return web;
  }

  function open(id) {
    apiReady = false; navigating = true; sentId = id;
    clearTimeout(readyWait);
    const u = new URL('https://music.youtube.com/watch');
    u.searchParams.set('v', id);
    if (pendingStart > 1) u.searchParams.set('t', String(Math.floor(pendingStart)));
    ensureWeb().loadURL(u.toString()).catch(() => {});
  }
  function sendId(id, start) {
    sentId = id;
    web.webContents.executeJavaScript(`window.__orbit ? window.__orbit.load(${JSON.stringify(id)}, ${Number.isFinite(start) ? start : 0}) : 'none'`, true).then(r => {
      if (pendingId !== id || r === 'api') return;
      apiReady = false;
      if (fallbackFor !== id) { fallbackFor = id; open(id); }
    }).catch(() => {});
  }
  function waitForReady(id) {
    clearTimeout(readyWait);
    readyWait = setTimeout(() => { if (web && pendingId === id && !apiReady && fallbackFor !== id) { fallbackFor = id; open(id); } }, 8000);
  }
  function pageReady() {
    apiReady = true;
    clearTimeout(readyWait);
    if (meta) run(`window.__orbit && window.__orbit.setMeta(${JSON.stringify(meta)})`);
    if (!pendingId) return run('window.__orbit && window.__orbit.pause()');   // warm shell: silent
    if (sentId !== pendingId) sendId(pendingId, pendingStart);
    if (!wantPlaying) run('window.__orbit && window.__orbit.pause()');
  }
  function show() {
    shown = true; settle();
    const w = ensureWeb();
    w.setSkipTaskbar(false); w.show(); w.focus();
    if (!w.webContents.getURL()) w.loadURL('https://music.youtube.com/').catch(() => {});
  }
  function hide() {
    shown = false;
    if (!web || web.isDestroyed()) return;
    web.hide(); web.setSkipTaskbar(true);
    if (pendingId) { fallbackFor = pendingId; open(pendingId); } else web.loadURL('https://music.youtube.com/').catch(() => {});
  }

  // The song to line up has started (muted): stop it and put it back to its start. It keeps loading while it waits.
  function lined(s) {
    if (ready && s.id && s.id !== ready && !s.paused) return drop();   // the site moved on to a song of its own
    if (!lineUp) return;
    if (s.event === 'error' || s.id === lineUp && s.ad) return s.event === 'error' ? drop() : undefined;
    if (s.id !== lineUp || s.paused || !(s.t > 0)) return;
    ready = lineUp; lineUp = null; wantPlaying = false; clearTimeout(lineUpTimer);
    run('window.__orbit && (window.__orbit.pause(), window.__orbit.seek(0))');
  }
  function drop() { clearTimeout(lineUpTimer); lineUp = ready = null; pendingId = null; wantPlaying = false; run('window.__orbit && window.__orbit.pause()'); }
  function mute(v) { muted = v; if (web && !web.isDestroyed()) web.webContents.setAudioMuted(v); }

  // what the page heard in the song (preload-ytm.js, listen): 24 bands and 49 notes, as numbers
  function heard(m) {
    const n = +m.n, f = +m.f, d = +m.d || 0;
    if (!/^[A-Za-z0-9_-]{11}$/.test(String(m.id)) || !(n > 0 && n < 6000 && f >= 0 && f < 1e6) || typeof m.b !== 'string' || typeof m.m !== 'string' || m.b.length !== n * 24 || m.m.length !== n / 2 * 49) return;
    on(self, 'music', { id: m.id, d, f, n, b: m.b, m: m.m });
  }
  // the sound of a part of the song, for the lyrics (desktop/lyric-times.js)
  function sound(sender, m) {
    if (!web || web.isDestroyed() || sender !== web.webContents) return;
    if (!/^[A-Za-z0-9_-]{11}$/.test(String(m.id)) || !(m.t >= 0 && m.t < 36000) || !(m.pcm instanceof Int16Array) || m.pcm.length > 44100 * 2 * 60) return;
    on(self, 'sound', { id: m.id, d: +m.d || 0, t: +m.t, pcm: m.pcm });
  }
  function message(sender, m) {
    if (!web || web.isDestroyed() || sender !== web.webContents) return;
    if (m.remote === 'next' || m.remote === 'previous' || m.remote === 'play' || m.remote === 'pause') return on(self, 'remote', m.remote);
    if (m.event === 'ready') return pageReady();
    if (m.event === 'music') return heard(m);
    state({ id: String(m.id || ''), t: +m.t || 0, d: +m.d || 0, ...(m.at > 0 && { at: +m.at }), paused: m.paused !== false, ended: !!m.ended, ad: !!m.ad, event: String(m.event || 'tick'), message: m.message ? String(m.message).slice(0, 200) : undefined });
  }

  const commands = {
    prepare() {
      if (prepared) return;
      prepared = true;
      const w = ensureWeb();
      if (w.webContents.getURL() || navigating || pendingId) return;
      apiReady = false; navigating = true; sentId = null;
      w.loadURL('https://music.youtube.com/').catch(() => {});
    },
    load(id, start = 0) {
      if (!/^[A-Za-z0-9_-]{11}$/.test(String(id))) return;
      pendingId = id; pendingStart = +start || 0; wantPlaying = true; fallbackFor = null;
      const w = ensureWeb();
      if (apiReady) return sendId(id, pendingStart);
      if (navigating || w.webContents.isLoading()) return waitForReady(id);
      open(id);
    },
    reload(id, start = 0) {
      if (!/^[A-Za-z0-9_-]{11}$/.test(String(id))) return;
      pendingId = id; pendingStart = +start || 0; wantPlaying = true; fallbackFor = id; open(id);
    },
    play() { wantPlaying = true; run('window.__orbit && window.__orbit.play()'); },
    pause() { wantPlaying = false; run('window.__orbit && window.__orbit.pause()'); },
    seek(s) { if (Number.isFinite(+s)) run(`window.__orbit && window.__orbit.seek(${+s})`); },
    stop() { pendingId = null; wantPlaying = false; clearTimeout(readyWait); run('window.__orbit && window.__orbit.pause()'); },
    volume(v) { if (Number.isFinite(+v)) run(`window.__orbit && window.__orbit.volume(${Math.max(0, Math.min(1, +v))})`); },
    meta(m) {
      if (!m || typeof m !== 'object') return;
      meta = { title: String(m.title || '').slice(0, 300), artist: String(m.artist || '').slice(0, 300), album: String(m.album || '').slice(0, 300), art: /^https:\/\//.test(m.art || '') ? String(m.art).slice(0, 1000) : '' };
      run(`window.__orbit && window.__orbit.setMeta(${JSON.stringify(meta)})`);
    },
  };

  const self = {
    command(cmd, a, b) { if (Object.hasOwn(commands, cmd)) try { commands[cmd](a, b); } catch (e) { onLog(`ytm ${cmd}: ${e.message}`); } },
    message, sound, show, mute,
    has: id => ready === id,
    lineUp(id) {
      if (lineUp === id || ready === id) return;
      drop(); mute(true); lineUp = id; commands.load(id);
      lineUpTimer = setTimeout(() => { if (lineUp === id) drop(); }, 25000);
    },
    // it was playing until now: silent, and its song stays as it is
    rest(id) { mute(true); clearTimeout(readyWait); wantPlaying = false; lineUp = null; ready = apiReady ? id : null; run('window.__orbit && window.__orbit.pause()'); },
    // the lined-up song goes on air
    take(start) { ready = lineUp = null; pendingStart = start; wantPlaying = true; mute(false); run(`window.__orbit && (window.__orbit.seek(${start}), window.__orbit.play())`); },
    clear: drop,
    destroy() { shown = false; clearTimeout(lineUpTimer); if (web && !web.isDestroyed()) web.destroy(); web = null; },
  };
  return self;
  }

  // ---- the two together
  let live = null, spare = null, playingId = null, volume = null, meta = null;
  const on = (deck, kind, m) => { if (kind === 'remote') send('orbit:ytmRemote', m); else if (kind === 'music') send('orbit:ytmMusic', m); else if (kind === 'sound') lyrics && lyrics.sound(m); else if (deck === live) { if (lyrics && m.id && !m.ad) lyrics.now(m.id, m.t); send('orbit:ytmState', m); } };   // Windows may send a media key to either page
  live = createDeck(on);
  ipcMain.on('ytm:wantsSound', e => { e.returnValue = !!(lyrics && lyrics.able); });
  ipcMain.on('ytm:sound', (e, m) => { if (m && typeof m === 'object') { live.sound(e.sender, m); if (spare) spare.sound(e.sender, m); } });
  ipcMain.on('ytm:msg', (e, m) => { if (m && typeof m === 'object') { live.message(e.sender, m); if (spare) spare.message(e.sender, m); } });

  const isId = id => /^[A-Za-z0-9_-]{11}$/.test(String(id));
  const commands = {
    // the next song, while this one plays; anything else lined up before is dropped
    cue(id) {
      if (!isId(id) || id === playingId) return;
      if (!spare) { spare = createDeck(on); if (volume != null) spare.command('volume', volume); if (meta) spare.command('meta', meta); }
      spare.lineUp(id);
    },
    uncue() { if (spare) spare.clear(); },
    load(id, start = 0) {
      if (!isId(id)) return;
      if (lyrics) lyrics.wake(id);
      const last = playingId, at = Math.max(0, +start || 0); playingId = id;
      if (!spare || !spare.has(id) || last === id) return live.command('load', id, at);
      const was = live; live = spare; spare = was;
      was.rest(last); live.take(at);
    },
    volume(v) { volume = v; live.command('volume', v); if (spare) spare.command('volume', v); },
    meta(m) { meta = m; live.command('meta', m); if (spare) spare.command('meta', m); },
    reload(id, start) { if (isId(id)) playingId = id; live.command('reload', id, start); },
  };
  return {
    command(cmd, a, b) { if (Object.hasOwn(commands, cmd)) try { commands[cmd](a, b); } catch (e) { onLog(`ytm ${cmd}: ${e.message}`); } else live.command(cmd, a, b); },
    show: () => live.show(),
    destroy() { live.destroy(); if (spare) spare.destroy(); },
  };
}

module.exports = { createYTM };
