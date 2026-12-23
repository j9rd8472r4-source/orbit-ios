// Orbit desktop 4.0: the same screens as the iPhone app (web/, a copy of the repo's Web/), in an Electron window that
// plays the part of the iPhone app's native side (ios/Orbit/WebShell.swift):
//  - orbit://app/<file>  the bundled screens (index.html gets desktop.css and desktop.js added in front)
//  - orbit://app/net     the page's HTTP requests (YouTube Music, lyrics, awards, news, the PC link), made here so the
//                        browser's cross-site rules don't apply; https anywhere, plain http only to private addresses
//  - orbit://app/spotify answers "iPhone only" (Spotify import is not part of the desktop app)
//  - window.orbitDesktop (preload-app.js): the library file, the hidden YouTube Music player, files, clipboard, pairing
// Sound comes from a hidden YouTube Music window (ytm.js), driven by web/desktop.js (a port of Player.swift).
const { app, BrowserWindow, ipcMain, protocol, net, shell, clipboard, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { createYTM } = require('./ytm');

const WEB = path.join(__dirname, '..', 'web');
const HERE = __dirname;
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', jpg: 'image/jpeg' };
const PRIVATE_HTTP = /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|[\w-]+\.ts\.net)/i;

// Must run before app ready: orbit:// behaves like https (fetch, storage, secure context for WebGL/workers).
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'orbit', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
}

function createShell({ config, db, getPairing, phoneServer, onLog = () => {} }) {
  const dataDir = app.getPath('userData');
  const LIB = path.join(dataDir, 'desktop-library.json');
  let win = null, ytm = null;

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

  // ---- orbit://app/
  const serveFile = async name => {
    if (name === 'desktop.js' || name === 'desktop.css') return new Response(fs.readFileSync(path.join(HERE, 'web', name)), { headers: { 'Content-Type': TYPES[name.split('.').pop()], 'Cache-Control': 'no-store' } });
    if (!/^[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(name)) return new Response('Not found', { status: 404 });
    const file = path.join(WEB, name);
    if (!fs.existsSync(file)) return new Response('Not found', { status: 404 });
    let body = fs.readFileSync(file);
    if (name === 'index.html') {
      body = body.toString('utf8')
        .replace('</head>', '<link rel="stylesheet" href="desktop.css">\n</head>')
        .replace('<script src="core-matcher.js">', '<script src="desktop.js"></script>\n<script src="core-matcher.js">')
        .replace(/<title>[^<]*<\/title>/, `<title>${config.brand.name}</title>`);
    }
    return new Response(body, { headers: { 'Content-Type': TYPES[name.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store' } });
  };
  const relay = async (u, request) => {
    let r;
    try { r = JSON.parse(u.searchParams.get('r') || ''); } catch { return new Response('bad request', { status: 400 }); }
    if (!r || typeof r.url !== 'string' || !(/^https:\/\//i.test(r.url) || PRIVATE_HTTP.test(r.url))) return new Response('bad request', { status: 400 });
    const headers = {};
    for (const [k, v] of Object.entries(r.headers || {})) if (typeof v === 'string' && !/^(host|content-length|connection)$/i.test(k)) headers[k] = v;
    try {
      const res = await net.fetch(r.url, { method: r.method === 'POST' ? 'POST' : 'GET', headers, body: r.method === 'POST' ? String(r.body ?? '') : undefined,
        signal: AbortSignal.timeout(Math.min(60, +r.timeout || 20) * 1000), bypassCustomProtocolHandlers: true, redirect: 'follow' });
      const data = Buffer.from(await res.arrayBuffer());
      return new Response(data, { status: res.status, headers: { 'Content-Type': res.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': 'no-store' } });
    } catch (e) {
      return new Response(e && e.name === 'TimeoutError' ? 'Timed out.' : 'No connection.', { status: 599, headers: { 'Content-Type': 'text/plain' } });
    }
  };
  const handleProtocol = () => protocol.handle('orbit', request => {
    const u = new URL(request.url);
    if (u.host !== 'app') return new Response('Not found', { status: 404 });
    if (u.pathname === '/net') return relay(u, request);
    if (u.pathname === '/spotify') return new Response(JSON.stringify({ error: 'Spotify import works in the iPhone app.' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    return serveFile(u.pathname === '/' ? 'index.html' : u.pathname.slice(1));
  });

  // ---- IPC from the page (preload-app.js)
  const fromApp = e => win && !win.isDestroyed() && e.sender === win.webContents;
  ipcMain.on('orbit:library', e => { e.returnValue = fromApp(e) ? loadLibrary() : 'null'; });
  ipcMain.on('orbit:info', e => { e.returnValue = { version: app.getVersion ? config.desktopVersion || app.getVersion() : '', build: config.desktopBuild || '', name: config.brand.name }; });
  ipcMain.on('orbit:save', (e, s) => { if (fromApp(e)) saveLibrary(s); });
  ipcMain.on('orbit:ytm', (e, cmd, a, b) => { if (fromApp(e) && ytm) ytm.command(cmd, a, b); });
  ipcMain.handle('orbit:pairing', e => (fromApp(e) ? getPairing() : null));
  ipcMain.handle('orbit:pairingAction', async (e, action, on) => {
    if (!fromApp(e)) return null;
    if (action === 'newCode') phoneServer.newCode();
    else if (action === 'access') { db.setPref('phoneAccess', !!on); await (on ? phoneServer.start() : phoneServer.stop()); }
    else if (action === 'restart') { await phoneServer.stop(); await phoneServer.start(); }
    return getPairing();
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
    if (ok(color) && ok(symbol)) win.setTitleBarOverlay({ color, symbolColor: symbol, height: 34 });
  });

  function createWindow({ show = true, onClose } = {}) {
    const ink = '#0d0c11';   // Riot --bg
    win = new BrowserWindow({
      width: 1280, height: 860, minWidth: 900, minHeight: 640, backgroundColor: ink, title: config.brand.name, show: false,
      titleBarStyle: 'hidden', titleBarOverlay: { color: ink, symbolColor: '#f2efe6', height: 34 },
      icon: path.join(__dirname, '..', config.brand.icon), autoHideMenuBar: true,
      webPreferences: { preload: path.join(HERE, 'preload-app.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
        autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, spellcheck: false },
    });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('orbit://app/')) e.preventDefault(); });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('render-process-gone', () => { if (win && !win.isDestroyed()) win.reload(); });
    if (onClose) win.on('close', onClose);
    win.once('ready-to-show', () => { if (show) win.show(); });
    if (!ytm) ytm = createYTM({ partition: 'persist:ytm', send: (ch, m) => { if (win && !win.isDestroyed()) win.webContents.send(ch, m); }, onLog });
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
    destroy: () => { if (ytm) ytm.destroy(); },
  };
}

module.exports = { registerScheme, createShell };
