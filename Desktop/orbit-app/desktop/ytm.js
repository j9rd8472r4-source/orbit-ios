// The hidden YouTube Music player (port of ios/Orbit/HiddenYTM.swift). A window that is never shown loads
// music.youtube.com; Orbit's queue, history and buttons stay in web/desktop.js, this only
// plays one song id at a time and reports what the site's <video> does. Ads: ad and tracking requests never load
// (webRequest filter below), the injected script (ytm-inject.js) removes ad fields from the player's answers before the
// site reads them, and anything that still shows as an ad is muted and skipped. The site's media session (Windows' media
// flyout, keyboard media keys) shows Orbit's song: next/previous go to Orbit's queue.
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

function createYTM({ partition, send, onLog = () => {} }) {
  const ses = session.fromPartition(partition);
  // The page says which browser it really is. Until 5.1 it claimed to be Chrome 140; YouTube checks that, and when it didn't
  // believe it, it sent the first 20 seconds of a song and held back the rest (skipping hung, songs stopped part-way).
  // Only Orbit's own name and version are left out.
  ses.setUserAgent(ses.getUserAgent().replace(` ${app.getName()}/${app.getVersion()}`, ''));
  ses.webRequest.onBeforeRequest({ urls: AD_PATTERNS }, (_d, cb) => cb({ cancel: true }));
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media' || perm === 'fullscreen'));

  let web = null, shown = false;
  let pendingId = null, pendingStart = 0, apiReady = false, navigating = false, sentId = null, fallbackFor = null, wantPlaying = false;
  let readyWait = null, prepared = false, meta = null;

  const run = js => { if (web && !web.isDestroyed()) web.webContents.executeJavaScript(js, true).catch(() => {}); };
  const state = s => send('orbit:ytmState', s);

  function ensureWeb() {
    if (web && !web.isDestroyed()) return web;
    web = new BrowserWindow({
      width: 1280, height: 800, show: false, skipTaskbar: true, title: 'YouTube Music (Orbit)', autoHideMenuBar: true,
      webPreferences: { partition, preload: path.join(__dirname, 'preload-ytm.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    web.webContents.setAudioMuted(false);
    web.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    web.webContents.on('will-navigate', (e, url) => { try { const h = new URL(url).hostname; if (!ALLOWED.some(d => h === d || h.endsWith(`.${d}`))) e.preventDefault(); } catch { e.preventDefault(); } });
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
    shown = true;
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

  ipcMain.on('ytm:msg', (e, m) => {
    if (!web || web.isDestroyed() || e.sender !== web.webContents || !m || typeof m !== 'object') return;
    if (m.remote === 'next' || m.remote === 'previous' || m.remote === 'play' || m.remote === 'pause') return send('orbit:ytmRemote', m.remote);
    if (m.event === 'ready') return pageReady();
    state({ id: String(m.id || ''), t: +m.t || 0, d: +m.d || 0, paused: m.paused !== false, ended: !!m.ended, ad: !!m.ad, event: String(m.event || 'tick'), message: m.message ? String(m.message).slice(0, 200) : undefined });
  });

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

  return {
    command(cmd, a, b) { if (Object.hasOwn(commands, cmd)) try { commands[cmd](a, b); } catch (e) { onLog(`ytm ${cmd}: ${e.message}`); } },
    show,
    destroy() { shown = false; if (web && !web.isDestroyed()) web.destroy(); web = null; },
  };
}

module.exports = { createYTM };
