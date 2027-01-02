// Orbit desktop 4.0: the same screens as the iPhone app (web/, a copy of the repo's Web/), in an Electron window that
// plays the part of the iPhone app's native side (ios/Orbit/WebShell.swift):
//  - orbit://app/<file>  the bundled screens (index.html gets desktop.css and desktop.js added in front, and the
//                        Studio layout last: studio.css/studio.js, the sidebar, player bar and Now playing panel, then
//                        the terminal look of 5.0: PAGE_CSS and PAGE_JS below)
//  - orbit://app/net     the page's HTTP requests (YouTube Music, lyrics, awards, news, the PC link), made here so the
//                        browser's cross-site rules don't apply; https anywhere, plain http only to private addresses
//  - orbit://app/spotify answers "iPhone only" (Spotify import is not part of the desktop app)
//  - window.orbitDesktop (preload-app.js): the library file, the hidden YouTube Music player, files, clipboard, pairing
// Sound comes from a hidden YouTube Music window (ytm.js), driven by web/desktop.js (a port of Player.swift).
const { app, BrowserWindow, ipcMain, protocol, net, shell, clipboard, dialog, nativeImage, powerMonitor, utilityProcess, MessageChannelMain, screen, nativeTheme } = require('electron');
const { createTaskbar } = require('./taskbar');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createYTM } = require('./ytm');
const { createLyricTimes } = require('./lyric-times');
const { createArtists } = require('./artists');
const { createReady } = require('./artist-ready');
const { createEnergy } = require('./energy');

const WEB = path.join(__dirname, '..', 'web');
const HERE = __dirname;
// The files of desktop/web that make up the page, in the order they load. The look (5.0) is one file per part of the app:
// home-* Home and the side panels, album-term the moving pictures, pages-term playlists, albums and artists, player-* the full
// player, find-term search, Browse and the library, rest-term stats, settings, menus and the empty and error screens, mars-* the DJ,
// artist-* the artist page's poster.
const PAGE_CSS = ['desktop', 'studio', 'home-next', 'home-looks', 'home-term', 'pages-term', 'lists-term', 'player-term', 'vibes-term', 'find-term', 'rest-term', 'egg-term', 'mars-term', 'artist-stage'];
const PAGE_JS = ['studio', 'home-next', 'home-looks', 'cover-load', 'home-term', 'vibes-term', 'album-term', 'pages-term', 'beat-grid', 'song-ear', 'music-ear', 'retro-term', 'player-fx', 'player-term', 'side-term', 'find-term', 'rest-term', 'egg-term', 'mars-art', 'mars-mind', 'mars-term', 'artist-fonts', 'artist-pick', 'artist-letters', 'artist-stage'];
const OWN = new Set(['desktop.js', 'lyrics-term.js', 'mini-term.js', 'mini-term.css', 'pip.html', 'pip.js', 'orbit-mark.svg', 'CascadiaMono.woff2', 'CascadiaSym.woff2', 'DelaJP.woff2', 'VT323.woff2', 'VT323ext.woff2', 
  'artist-maker.html', 'artist-maker.js', 'artist-rules.js', ...fs.readdirSync(path.join(HERE, 'web')).filter(n => /^F-\w+\.woff2$/.test(n)),   // the letters of artist-fonts.js
  'egg-motion.js', 'egg-puppet.js', ...['head', 'body', 'fist', 'shoe', 'arm', 'arm-in', 'leg', 'leg-in', 'limp', 'head-dead', 'head-ooh'].map(n => `egg-${n}.png`),
  ...PAGE_CSS.map(n => `${n}.css`), ...PAGE_JS.map(n => `${n}.js`)]);
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', jpg: 'image/jpeg' };
const PRIVATE_HTTP = /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|[\w-]+\.ts\.net)/i;

// Must run before app ready: orbit:// behaves like https (fetch, storage, secure context for WebGL/workers).
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'orbit', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);
}

function createShell({ config, db, getPairing, linkPort, phoneServer, onLog = () => {} }) {
  const dataDir = app.getPath('userData');
  const LIB = path.join(dataDir, 'desktop-library.json');
  let win = null, ytm = null, pip = null;

  // ---- the library (local.js's D): one JSON file, written atomically; a damaged file is set aside, never thrown away
  const loadLibrary = () => {
    try { const s = fs.readFileSync(LIB, 'utf8'); JSON.parse(s); return s; } catch (e) {
      if (e.code !== 'ENOENT') try { fs.renameSync(LIB, path.join(dataDir, `desktop-library-damaged-${Date.now()}.json`)); } catch { /* ignore */ }
      return 'null';
    }
  };
  let saveChain = Promise.resolve();
  const saveLibrary = s => {
    if (typeof s !== 'string' || s.length > 80e6) return;
    saveChain = saveChain.then(() => fs.promises.writeFile(`${LIB}.tmp`, s).then(() => fs.promises.rename(`${LIB}.tmp`, LIB))).catch(e => onLog(`library save: ${e.message}`));
  };

  // ---- orbit://app/  (each file is read from disk once; Orbit is restarted by an update)
  const files = new Map();
  const readFile = name => {
    if (files.has(name)) return files.get(name);
    const file = OWN.has(name) ? path.join(HERE, 'web', name) : path.join(WEB, name);
    if (!fs.existsSync(file)) return null;
    let body = fs.readFileSync(file);
    if (name === 'index.html') {
      body = body.toString('utf8')
        .replace('<html lang="en">', '<html lang="en" data-look="g" data-sides="on" data-list="editor">')
        .replace('</head>', `${PAGE_CSS.map(n => `<link rel="stylesheet" href="${n}.css">\n`).join('')}</head>`)
        .replace('</body>', `${PAGE_JS.map(n => `<script src="${n}.js"></script>\n`).join('')}</body>`)
        .replace('<script src="core-matcher.js">', '<script src="desktop.js"></script>\n<script src="core-matcher.js">')
        .replace('<script src="lab.js">', '<script src="lyrics-term.js"></script>\n<script src="lab.js">')
        .replace(/<title>[^<]*<\/title>/, `<title>${config.brand.name}</title>`);
    }
    files.set(name, body);
    return body;
  };
  const serveFile = async name => {
    const body = /^[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(name) ? readFile(name) : null;
    if (!body) return new Response('Not found', { status: 404 });
    return new Response(body, { headers: { 'Content-Type': TYPES[name.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' } });
  };
  // Covers the page has read lately (their pixels are drawn in several places): kept here so each is downloaded once.
  const COVER = /^https:\/\/([\w-]+\.)*(googleusercontent\.com|ggpht\.com|ytimg\.com|mzstatic\.com|scdn\.co)\//i, covers = new Map();
  let coverBytes = 0;
  const keepCover = (url, type, data) => {
    if (covers.has(url) || data.length > 3e6) return;
    covers.set(url, { type, data }); coverBytes += data.length;
    for (const [k, c] of covers) { if (coverBytes <= 48e6 && covers.size <= 600) break; covers.delete(k); coverBytes -= c.data.length; }
  };
  // ...and on disk, so Home has its covers at once the next time Orbit opens. The oldest go when there are too many.
  const COVERS = path.join(dataDir, 'covers'), KEEP = 3000;
  const coverFile = url => path.join(COVERS, crypto.createHash('sha1').update(url).digest('hex'));
  const imageType = b => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : '');
  const savedCover = async url => { try { const data = await fs.promises.readFile(coverFile(url)), type = imageType(data); return type ? { type, data } : null; } catch { return null; } };
  const saveCover = (url, data) => { if (!imageType(data)) return; const f = coverFile(url), tmp = `${f}.${process.pid}.tmp`; fs.promises.mkdir(COVERS, { recursive: true }).then(() => fs.promises.writeFile(tmp, data)).then(() => fs.promises.rename(tmp, f)).catch(() => {}); };
  const tidyCovers = async () => {
    try {
      const names = await fs.promises.readdir(COVERS); if (names.length <= KEEP) return;
      const all = await Promise.all(names.map(async n => ({ f: path.join(COVERS, n), at: (await fs.promises.stat(path.join(COVERS, n))).mtimeMs })));
      for (const x of all.sort((a, b) => a.at - b.at).slice(0, all.length - KEEP)) await fs.promises.unlink(x.f);
    } catch { /* no covers yet */ }
  };
  setTimeout(tidyCovers, 60000).unref?.();
  const coverReply = c => new Response(c.data, { headers: { 'Content-Type': c.type, 'Cache-Control': 'no-store' } });
  const relay = async (u, request) => {
    let r;
    try { r = JSON.parse(u.searchParams.get('r') || ''); } catch { return new Response('bad request', { status: 400 }); }
    if (!r || typeof r.url !== 'string' || !(/^https:\/\//i.test(r.url) || PRIVATE_HTTP.test(r.url))) return new Response('bad request', { status: 400 });
    const isCover = r.method !== 'POST' && COVER.test(r.url), had = isCover && covers.get(r.url);
    if (had) { covers.delete(r.url); covers.set(r.url, had); return coverReply(had); }   // most recent last
    const saved = isCover && await savedCover(r.url);
    if (saved) { keepCover(r.url, saved.type, saved.data); return coverReply(saved); }
    const headers = {};
    for (const [k, v] of Object.entries(r.headers || {})) if (typeof v === 'string' && !/^(host|content-length|connection)$/i.test(k)) headers[k] = v;
    try {
      const res = await net.fetch(r.url, { method: r.method === 'POST' ? 'POST' : 'GET', headers, body: r.method === 'POST' ? String(r.body ?? '') : undefined,
        signal: AbortSignal.timeout(Math.min(60, +r.timeout || 20) * 1000), bypassCustomProtocolHandlers: true, redirect: 'follow' });
      const data = Buffer.from(await res.arrayBuffer()), type = res.headers.get('content-type') || 'application/octet-stream';
      if (isCover && res.ok && /^image\//i.test(type)) { keepCover(r.url, type, data); saveCover(r.url, data); }
      return new Response(data, { status: res.status, headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
    } catch (e) {
      return new Response(e && e.name === 'TimeoutError' ? 'Timed out.' : 'No connection.', { status: 599, headers: { 'Content-Type': 'text/plain' } });
    }
  };
  const artistFile = async (name, range) => {   // a video is asked for in parts
    const l = artists.live(name); if (l) {   // still coming in: each part is sent as soon as it is there
      const m = /^bytes=(\d+)-(\d*)$/.exec(range || ''), a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], l.size - 1) : l.size - 1; if (a > b) return new Response(null, { status: 416 }); let at = a, off = false;
      const body = new ReadableStream({ async pull(c) { while (!off && !l.failed && l.n <= at) await l.more(); if (off) return; if (l.n <= at) return c.error(new Error('cut off')); const to = Math.min(l.n, b + 1, at + 262144); c.enqueue(new Uint8Array(l.got.subarray(at, to))); at = to; if (at > b) c.close(); }, cancel() { off = true; } });
      return new Response(body, { status: m ? 206 : 200, headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'Content-Length': String(b - a + 1), ...(m ? { 'Content-Range': `bytes ${a}-${b}/${l.size}` } : {}) } });
    }
    try {
      const f = artists.file(name), d = await fs.promises.readFile(f), m = /^bytes=(\d+)-(\d*)$/.exec(range || ''), a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], d.length - 1) : d.length - 1, headers = { 'Content-Type': f.endsWith('mp4') ? 'video/mp4' : 'image/webp', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'Content-Length': String(b - a + 1) };
      if (a > b) return new Response(null, { status: 416 }); return m ? new Response(d.subarray(a, b + 1), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${a}-${b}/${d.length}` } }) : new Response(d, { headers });
    } catch { return new Response('Not found', { status: 404 }); }
  };
  const handleProtocol = () => protocol.handle('orbit', request => {
    const u = new URL(request.url);
    if (u.host !== 'app') return new Response('Not found', { status: 404 });
    if (u.pathname === '/net') return relay(u, request);
    if (u.pathname === '/spotify') return new Response(JSON.stringify({ error: 'Spotify import works in the iPhone app.' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname.startsWith('/artist/')) return artistFile(u.pathname.slice(8), request.headers.get('range'));
    return serveFile(u.pathname === '/' ? 'index.html' : u.pathname.slice(1));
  });

  // ---- IPC from the page (preload-app.js)
  const fromApp = e => win && !win.isDestroyed() && e.sender === win.webContents;
  ipcMain.on('orbit:library', e => { e.returnValue = fromApp(e) ? loadLibrary() : 'null'; });
  ipcMain.on('orbit:info', e => { e.returnValue = { version: app.getVersion ? config.desktopVersion || app.getVersion() : '', build: config.desktopBuild || '', name: config.brand.name, link: `127.0.0.1:${linkPort}` }; });
  ipcMain.on('orbit:save', (e, s) => { if (fromApp(e)) saveLibrary(s); });
  const toWin = (ch, m) => { if (win && !win.isDestroyed()) win.webContents.send(ch, m); };
  const lyrics = createLyricTimes({ dataDir, send: m => toWin(m.score ? 'orbit:songScore' : 'orbit:lyricTimes', m), log: onLog, onBattery: () => powerMonitor.isOnBatteryPower(), saver: () => energy.saver(), away: () => (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) && powerMonitor.getSystemIdleTime() >= 60, fork: (f, args) => utilityProcess.fork(f, args, { serviceName: 'Orbit lyrics', stdio: 'ignore' }) });
  ipcMain.handle('orbit:lyricTimes', (e, id, lines) => (fromApp(e) ? lyrics.words(id, lines) : null));
  ipcMain.handle('orbit:songScore', (e, id) => (fromApp(e) ? lyrics.score(id) : null));
  ipcMain.handle('orbit:wordSync', (e, on) => { if (fromApp(e)) lyrics.off = !on; return lyrics.able; });
  ipcMain.on('orbit:ytm', (e, cmd, a, b) => { if (!fromApp(e) || !ytm) return; if (cmd === 'load') artists.giveWay(); ytm.command(cmd, a, b); });
  // the moving pictures of artists: a hidden page makes them, and only while there is something to make (artists.js)
  const energy = createEnergy({ onBattery: () => powerMonitor.isOnBatteryPower(), log: s => artists.log(s) });
  const artists = createArtists({ dataDir, log: onLog, ready: createReady({ fetch: (u, o) => net.fetch(u, { ...o, bypassCustomProtocolHandlers: true }) }), saving: energy.saving, saver: energy.saver, away: () => powerMonitor.getSystemIdleTime() >= 40, listening: () => lyrics.working, channel: () => new MessageChannelMain(), fork: (f, args) => utilityProcess.fork(f, args, { serviceName: 'Orbit artists', stdio: 'ignore' }),
    openPage: () => { const w = new BrowserWindow({ show: false, width: 200, height: 200, skipTaskbar: true, focusable: false, webPreferences: { preload: path.join(HERE, 'preload-maker.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } }); w.webContents.on('will-navigate', e => e.preventDefault()); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.loadURL('orbit://app/artist-maker.html'); return w; } });
  setTimeout(() => artists.watch(), 90000).unref?.();
  ipcMain.handle('orbit:artist', (e, kind, o) => (fromApp(e) ? artists.ask(kind, o) : null)); ipcMain.on('maker:ready', artists.onReady); ipcMain.on('maker:done', artists.onDone); ipcMain.on('maker:say', artists.onSay); ipcMain.handle('maker:calm', e => artists.calm(e));
  ipcMain.handle('orbit:pairing', e => (fromApp(e) ? getPairing() : null));
  ipcMain.handle('orbit:pairingAction', async (e, action, on) => {
    if (!fromApp(e)) return null;
    if (action === 'newCode') phoneServer.newCode();
    else if (action === 'access') { db.setPref('phoneAccess', !!on); await (on ? phoneServer.start() : phoneServer.stop()); }
    else if (action === 'restart') { await phoneServer.stop(); await phoneServer.start(); }
    return getPairing();
  });
  // Deleted playlists (Settings › Library): this PC's copies, never sent to the phone
  const { choices } = config.deletedPlaylists;
  ipcMain.handle('orbit:deleted', (e, action, n) => {
    if (!fromApp(e)) return null;
    if (action === 'restore') return db.restorePlaylist(+n);
    if (action === 'keep' && choices.includes(+n)) db.setKeepDays(+n);
    return { ...db.deletedPlaylists(), choices: [...choices] };
  });
  ipcMain.handle('orbit:open', (e, url) => { if (fromApp(e) && /^https:\/\//.test(String(url))) shell.openExternal(String(url)); });
  ipcMain.handle('orbit:copy', (e, text) => { if (fromApp(e)) clipboard.writeText(String(text).slice(0, 200000)); });
  ipcMain.handle('orbit:savePng', async (e, dataUrl, name) => {
    if (!fromApp(e) || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) return null;
    const res = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('pictures'), String(name || 'orbit-poster.png').replace(/[^\w.-]/g, '_')), filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (res.canceled) return null;
    fs.writeFileSync(res.filePath, Buffer.from(dataUrl.split(',')[1], 'base64'));
    return res.filePath;
  });
  ipcMain.handle('orbit:pickImage', async e => {
    if (!fromApp(e)) return null;
    const res = await dialog.showOpenDialog(win, { filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }], properties: ['openFile'] });
    if (res.canceled || !res.filePaths[0]) return null;
    const img = nativeImage.createFromPath(res.filePaths[0]);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize(), side = Math.min(width, height);
    const square = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 600, height: 600, quality: 'best' });
    return `data:image/jpeg;base64,${square.toJPEG(85).toString('base64')}`;
  });
  ipcMain.handle('orbit:showYtm', e => { if (fromApp(e) && ytm) ytm.show(); });
  ipcMain.on('orbit:titleBar', (e, color, symbol) => {
    if (!fromApp(e) || !win.setTitleBarOverlay) return;
    const ok = c => /^#[0-9a-f]{6}$/i.test(String(c));
    if (ok(color) && ok(symbol)) win.setTitleBarOverlay({ color, symbolColor: symbol, height: 48 });
  });

  // ---- the miniplayer (4.5): a small always-on-top window with the cover; buttons on hover; dragged by its picture, resized by its
  // edges or its corner. Its place and size are kept for the next time.
  // On a screen scaled by 125 or 175 %, reading a window's size and setting it again rounds it up a little. setPosition does that inside
  // Electron, many times a second in a drag, so the window grew while it was moved (until 5.8). The size here is ours: it only changes when
  // the person resizes, and every move sets the same one.
  const PIP = { w: 300, h: 379, minW: 220, minH: 112, max: 900 };
  let pipSize = null, pipDrag = null, pipKeep = 0;
  const pipPlace = () => {
    const b = db.prefs().pipBounds, n = v => Number.isFinite(v), lim = (v, a, z) => Math.round(Math.min(z, Math.max(a, v)));
    if (!b || !n(b.width) || !n(b.height)) return { width: PIP.w, height: PIP.h };
    const size = { width: lim(b.width, PIP.minW, PIP.max), height: lim(b.height, PIP.minH, PIP.max) };
    // the screen it was on may be gone: only a place where enough of it can still be seen and grabbed
    const seen = n(b.x) && n(b.y) && screen.getAllDisplays().some(({ workArea: a }) => Math.min(a.x + a.width, b.x + size.width) - Math.max(a.x, b.x) >= 80 && Math.min(a.y + a.height, b.y + size.height) - Math.max(a.y, b.y) >= 60);
    return seen ? { ...size, x: Math.round(b.x), y: Math.round(b.y) } : size;
  };
  const keepPip = () => { clearTimeout(pipKeep); pipKeep = setTimeout(() => { if (!pipUp()) return; const [x, y] = pip.getPosition(); db.setPref('pipBounds', { x, y, ...pipSize }); }, 300); };
  const toMain = (ch, m) => { if (win && !win.isDestroyed()) win.webContents.send(ch, m); };
  const pipUp = () => pip && !pip.isDestroyed();
  const fromPip = e => pipUp() && e.sender === pip.webContents;
  function openPip() {
    if (pipUp()) { pip.show(); return; }
    const place = pipPlace(); pipSize = { width: place.width, height: place.height }; pipDrag = null;
    pip = new BrowserWindow({
      ...place, minWidth: PIP.minW, minHeight: PIP.minH, maxWidth: PIP.max, maxHeight: PIP.max, resizable: true, maximizable: false, minimizable: false, fullscreenable: false, frame: false,
      alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#0d0d0c', title: `${config.brand.name} miniplayer`, show: false,
      icon: path.join(__dirname, '..', config.brand.icon),
      webPreferences: { preload: path.join(HERE, 'preload-pip.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    pip.setAlwaysOnTop(true, 'floating');
    pip.webContents.on('will-navigate', e => e.preventDefault());
    pip.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pip.once('ready-to-show', () => pip.show());
    pip.on('resized', () => { const [width, height] = pip.getSize(); pipSize = { width, height }; keepPip(); });   // by the window's own edges
    pip.on('closed', () => { pip = null; pipDrag = null; clearTimeout(pipKeep); toMain('orbit:pipClosed'); });
    pip.loadURL('orbit://app/pip.html');
  }
  ipcMain.on('orbit:pip', (e, open) => { if (!fromApp(e)) return; if (open) openPip(); else if (pipUp()) pip.close(); });
  ipcMain.on('orbit:pipState', (e, s) => { if (fromApp(e) && pipUp()) pip.webContents.send('orbit:pipState', s); });
  ipcMain.on('orbit:pipCmd', (e, cmd) => {
    if (!fromPip(e)) return;
    if (cmd === 'close') pip.close();
    else if (cmd === 'show') { if (win && !win.isDestroyed()) { win.show(); win.focus(); } }
    else if (/^(toggle|next|previous|ready)$/.test(cmd)) toMain('orbit:pipCmd', cmd);
  });
  // a drag of the picture ('move') or of the corner ('size'): start, then moves, then end. Measured from where the pointer was at the start
  ipcMain.on('orbit:pipDrag', (e, what) => {
    if (!fromPip(e)) return;
    if (what === 'end') { if (pipDrag) keepPip(); pipDrag = null; return; }
    const p = screen.getCursorScreenPoint();
    if (what === 'move' || what === 'size') { const [x, y] = pip.getPosition(); pipDrag = { what, p, x, y, ...pipSize }; return; }
    if (what !== 'go' || !pipDrag) return;
    const d = pipDrag, dx = p.x - d.p.x, dy = p.y - d.p.y, lim = (v, a) => Math.round(Math.min(PIP.max, Math.max(a, v)));
    if (d.what === 'size') pipSize = { width: lim(d.width + dx, PIP.minW), height: lim(d.height + dy, PIP.minH) };
    pip.setBounds({ x: d.what === 'size' ? d.x : d.x + dx, y: d.what === 'size' ? d.y : d.y + dy, ...pipSize });
  });

  const taskbar = createTaskbar({ nativeImage, nativeTheme, getWindow: () => win, onCommand: cmd => toMain('orbit:pipCmd', cmd) });
  ipcMain.on('orbit:nowPlaying', (e, s) => { if (fromApp(e)) taskbar.set(s); });

  function createWindow({ show = true, onClose } = {}) {
    const ink = '#050505';   // the look's darkest ground (home-term.css --studio-ground)
    win = new BrowserWindow({
      width: 1280, height: 860, minWidth: 900, minHeight: 640, backgroundColor: ink, title: config.brand.name, show: false,
      titleBarStyle: 'hidden', titleBarOverlay: { color: ink, symbolColor: '#f3efe6', height: 48 },
      icon: path.join(__dirname, '..', config.brand.icon), autoHideMenuBar: true,
      webPreferences: { preload: path.join(HERE, 'preload-app.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
        autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, spellcheck: false },
    });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('orbit://app/')) e.preventDefault(); });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('render-process-gone', () => { if (win && !win.isDestroyed()) win.reload(); });
    if (onClose) win.on('close', onClose);
    win.once('ready-to-show', () => { if (show) win.show(); });
    // minimised or closed to the tray: the page stops drawing (web/desktop.js "resting"); the music goes on
    const awake = () => { lyrics.look(); if (win && !win.isDestroyed()) win.webContents.send('orbit:awake', win.isVisible() && !win.isMinimized()); };
    // A maximised window comes back with 'maximize', not 'restore', so every way back is listened for.
    for (const ev of ['minimize', 'restore', 'hide', 'show', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus']) win.on(ev, awake);
    win.on('show', () => taskbar.draw());   // Windows forgets the buttons when the window was hidden
    if (!ytm) ytm = createYTM({ partition: 'persist:ytm', lyrics, send: toWin, onLog });
    win.loadURL('orbit://app/index.html');
    if (process.env.APP_DEV_SCRIPT) win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, +(process.env.APP_DEV_WAIT || 4000)));
      let out;
      try { out = await win.webContents.executeJavaScript(fs.readFileSync(process.env.APP_DEV_SCRIPT, 'utf8')); } catch (err) { out = { error: String(err) }; }
      if (process.env.APP_SHOT) fs.writeFileSync(process.env.APP_SHOT, (await win.webContents.capturePage()).toPNG());
      fs.writeFileSync(process.env.APP_DEV_OUT || 'dev-out.json', JSON.stringify(out, null, 1));
      if (process.env.APP_DEV_QUIT) app.quit();
    });
    return win;
  }

  return {
    handleProtocol,
    createWindow,
    window: () => win,
    destroy: () => { lyrics.stop(); artists.stop(); if (ytm) ytm.destroy(); if (pipUp()) pip.destroy(); },
  };
}

module.exports = { registerScheme, createShell };
