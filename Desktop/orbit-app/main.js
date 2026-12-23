// Main process entry: wires the modules together. Behaviour lives in main/*.js and core/*.js;
// settings live in app.config.js.
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, session, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { config } = require('./main/config');
const { openDb } = require('./main/db');
const { createEngine } = require('./main/engine');
const { createProxy } = require('./main/proxy');
const { createPrefetcher } = require('./main/prefetch');
const { createApi } = require('./main/api');
const { createPhoneServer } = require('./main/phone-server');
const { createBackground } = require('./main/background');
const { createHome } = require('./main/home');
const { migrateUserData } = require('./main/migrate');
const { allowedHosts } = require('./core/providers');
const { registerScheme, createShell } = require('./desktop/shell');
const { qrSvg } = require('./core/qr');

// Orbit desktop 4.0: the window shows the iPhone app's screens (web/, desktop/). `--classic` opens the old desktop screens.
const CLASSIC = process.argv.includes('--classic');
if (!CLASSIC) registerScheme();

// Data folder comes from config.id, not package.json, so renaming the app never moves the library.
// (An explicit --user-data-dir, used by tests, still wins.)
if (!app.commandLine.hasSwitch('user-data-dir')) {
  migrateUserData({ appData: app.getPath('appData'), id: config.id, legacyIds: config.legacyIds });   // after a rename, bring the old library along
  app.setPath('userData', path.join(app.getPath('appData'), config.id));
}
app.setName(config.brand.name);
if (process.platform === 'win32') app.setAppUserModelId('app.orbit.desktop');   // the taskbar groups and badges Orbit under its own icon
// One Orbit at a time: a second start (the icon clicked again) hands over to the first and ends at once. app.quit()
// wasn't enough: the before-quit handler below delays quitting, so a second copy could still open its own window.
if (!app.requestSingleInstanceLock()) process.exit(0);

let win, port, desk = null;
// Window and shutdown, shared by every way Orbit is started or quit (set up in app.whenReady below).
let showWindow = () => {};
let phoneLineText = () => '';
let shuttingDown = null, teardown = async () => {}, keepRunningNow = () => false;
const quitting = () => !!shuttingDown;
const benchFile = (() => { const i = process.argv.indexOf('--bench'); return i > 0 ? path.resolve(process.argv[i + 1] || 'bench/tracks.txt') : null; })();
const emit = (type, data) => { if (win && !win.isDestroyed()) win.webContents.send('diag', { type, t: Date.now(), ...data }); };

app.whenReady().then(async () => {
  const db = openDb(path.join(app.getPath('userData'), `${config.id}.db`), config.deletedPlaylists);
  // Tray and start at login (main/background.js). The window is optional from here on: the engine and the iPhone link run without it.
  const background = createBackground({ electron: { Tray, Menu, nativeImage }, app, config, db, projectRoot: __dirname,
    showWindow: () => showWindow(), quit: () => app.quit(), phoneLine: () => phoneLineText() });
  keepRunningNow = () => background.keepsRunning();
  const engine = createEngine({ config, db, emit, execDir: path.dirname(process.execPath) });
  const proxy = createProxy({
    resolver: { get: id => engine.resolver.get(id), refresh: id => engine.resolver.refresh(id) },
    hosts: allowedHosts(engine.providers), tuning: config.streaming, emit,
  });
  port = await proxy.listen();
  const rawPrefetch = createPrefetcher({ resolve: id => engine.resolver.get(id), prefetchHead: id => proxy.prefetchHead(id), concurrency: config.streaming.prefetchConcurrency, maxQueued: config.streaming.prefetchQueue, idleConcurrency: config.streaming.warmConcurrency, idleBudget: config.streaming.warmTracks });
  // Whatever the PC warms is also warmed for the iPhone (and the reverse, via createPhoneServer's onWarm).
  let phone = null;
  const mirror = ids => { if (phone && phone.status().on) phone.warm(ids.map(id => engine.resolver.tracks.get(id))); };
  const prefetch = ids => { rawPrefetch(ids); mirror(ids); };
  prefetch.idle = ids => { rawPrefetch.idle(ids); mirror(ids); };
  // Home feed: world + personal data and music news. Feed URLs come from app.config.js and must be https.
  const fetchText = async url => {
    if (!/^https:\/\//.test(url)) throw new Error('feeds must use https');
    const res = await fetch(url, { headers: { 'User-Agent': `${config.brand.name}/personal (RSS reader)`, Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`feed ${res.status}`);
    return (await res.text()).slice(0, 3_000_000);   // resource limit
  };
  // First `max` bytes of an https URL (an article page, or the header of a picture to read its size). Stops reading early.
  const fetchBytes = async (url, max, { range = false } = {}) => {
    if (!/^https:\/\//.test(url)) throw new Error('https only');
    const res = await fetch(url, {
      headers: { 'User-Agent': `${config.brand.name}/personal (RSS reader)`, Accept: range ? 'image/*' : 'text/html', ...(range ? { Range: `bytes=0-${max - 1}` } : {}) },
      signal: AbortSignal.timeout(8000), redirect: 'follow',
    });
    if (!res.url.startsWith('https://')) throw new Error('redirected away from https');
    if (!res.ok) throw new Error(`fetch ${res.status}`);
    if (range && !/^image\//i.test(res.headers.get('content-type') || '')) throw new Error('not an image');
    const chunks = [];
    let got = 0;
    for await (const c of res.body) { chunks.push(c); got += c.length; if (got >= max) break; }   // never download a whole page or photo
    return Buffer.concat(chunks).subarray(0, max);
  };
  const noNetwork = async () => { throw new Error('ENOTFOUND (APP_OFFLINE test)'); };
  const home = process.env.APP_OFFLINE
    ? createHome({ worker: { call: noNetwork }, db, config, fetchText: noNetwork, fetchBytes: noNetwork })
    : createHome({ worker: { call: (...a) => engine.worker.call(...a) }, db, config, fetchText, fetchBytes });
  const api = createApi({ app, config, db, engine, proxy, prefetch, home, background, getPort: () => port, getWindow: () => win, dialog, shell, clipboard, benchFile });

  // iPhone app access (Settings > iPhone): its own AAC stream proxy, and a LAN server that's off until the user turns it on.
  const phoneProxy = createProxy({
    resolver: { get: id => engine.phoneResolver.get(id), refresh: id => engine.phoneResolver.refresh(id) },
    hosts: allowedHosts(engine.providers), tuning: config.streaming, emit,
  });
  const phonePort = await phoneProxy.listen();
  // Dev aid: ORBIT_PORT=<n> moves both link servers (n and n + 1), so a test copy can run beside the installed Orbit.
  const linkPort = +process.env.ORBIT_PORT || 47800;
  // The phone changed the library: the window syncs at once instead of at its next turn.
  const phoneChanged = () => { const w = desk && desk.window(); if (w && !w.isDestroyed()) w.webContents.send('orbit:libraryChanged'); };
  phone = createPhoneServer({ api, db, engine, phoneProxy, getProxyPort: () => phonePort, config, emit, port: linkPort, onPhone: () => pairingChanged(), onChange: phoneChanged, logFile: path.join(app.getPath('userData'), 'phone-link.log'),
    onWarm: ts => { ts.forEach(t => engine.resolver.register(t)); rawPrefetch(ts.map(t => t.id)); } });
  if (db.prefs().phoneAccess) phone.start();
  // The desktop window's own link to this library (desktop/web/desktop.js links to it like a phone does, same protocol),
  // on this PC only, always on: the window's likes, playlists and plays live in orbit.db, which the phone syncs with.
  const deskLink = createPhoneServer({ api, db, engine, phoneProxy, getProxyPort: () => phonePort, config, emit, port: linkPort + 1, host: '127.0.0.1', device: 'desktop' });
  deskLink.start().then(st => { if (!st.on) deskLink.start(); });
  // Pairing for the phone (desktop Settings › Pair your iPhone, and the tray): what to type on the phone, and whether it works.
  // The QR code the pairing sheet shows first: the phone's Camera opens this PC's /pair page (main/phone-server.js) with the link line.
  const pairQr = st => {
    const a = st.addresses.find(x => !x.tailscale) || st.addresses[0];
    try { return a && st.code ? qrSvg(`http://${a.address}:${st.port}/pair?code=${String(st.code).replace(/[^A-Z0-9]/gi, '')}`) : null; } catch { return null; }
  };
  const getPairing = () => {
    const st = phone.status(), p = db.prefs();
    return { access: !!p.phoneAccess, on: st.on, error: st.error, code: st.code, port: st.port,
      addresses: st.addresses.map(a => ({ address: a.address, tailscale: a.tailscale })), lastPhone: st.lastPhone || null, deskLink: deskLink.status().on,
      qr: pairQr(st) };
  };
  const pairingChanged = () => { const w = desk && desk.window(); if (w && !w.isDestroyed()) w.webContents.send('orbit:pairingChanged', getPairing()); };
  // The link server must be running whenever iPhone access is on: it was found off once (2026-12-08) with access on.
  // Checked every 20 s and started again if it isn't listening (a busy port at login, a sleeping network adapter...).
  setInterval(async () => {
    if (db.prefs().phoneAccess && !phone.status().on) { await phone.start(); pairingChanged(); }
    if (!deskLink.status().on) deskLink.start();
  }, 20000).unref();
  desk = CLASSIC ? null : createShell({ config, db, getPairing, linkPort: linkPort + 1, phoneServer: { start: () => phone.start(), stop: () => phone.stop(), newCode: () => phone.newCode() }, onLog: msg => emit('log', { src: 'desktop', msg }) });
  if (desk) desk.handleProtocol();
  phoneLineText = () => { const st = phone.status(); if (!st.on) return 'iPhone access: off'; const a = st.addresses[0]; return a ? `Pair iPhone: ${a.address}  code ${st.code}` : 'iPhone access: on, no network'; };
  // Everything stops here, once, however Orbit is quit (tray Quit, Settings, closing the last window, Windows shutting down).
  teardown = async () => { background.destroy(); if (desk) desk.destroy(); await deskLink.stop(); await phone.stop(); engine.stop(); proxy.close(); phoneProxy.close(); db.close(); };
  // iPhone preview: the phone app's screens (phone/) in a window the exact size of the phone's screen, playing audio itself.
  const PHONES = {
    '16pro': { name: 'iPhone 16 Pro', w: 402, h: 874, top: 62, bottom: 34 },
    '16promax': { name: 'iPhone 16 Pro Max', w: 440, h: 956, top: 62, bottom: 34 },
    '16': { name: 'iPhone 16', w: 393, h: 852, top: 59, bottom: 34 },
  };
  let previewWin = null;
  Object.assign(api, {
    phoneStatus: () => ({ ...phone.status(), devices: Object.entries(PHONES).map(([id, d]) => ({ id, name: d.name, w: d.w, h: d.h })), device: db.prefs().phoneDevice || '16pro' }),
    setPhoneAccess: on => { db.setPref('phoneAccess', !!on); return on ? phone.start() : phone.stop(); },
    newPhoneCode: () => phone.newCode(),
    openPhonePreview: device => {
      const st = phone.status();
      if (!st.on) throw new Error('Turn on iPhone access first.');
      const id = Object.hasOwn(PHONES, device) ? device : '16pro', d = PHONES[id];
      db.setPref('phoneDevice', id);
      if (previewWin && !previewWin.isDestroyed()) previewWin.close();
      previewWin = new BrowserWindow({
        useContentSize: true, width: d.w, height: d.h, resizable: false, maximizable: false, autoHideMenuBar: true,
        title: `${config.brand.name} · iPhone preview (${d.name})`, backgroundColor: config.theme.dark.bg, icon: path.join(__dirname, config.brand.icon),
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' },
      });
      previewWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
      previewWin.webContents.on('will-navigate', e => e.preventDefault());
      previewWin.loadURL(`http://127.0.0.1:${st.port}/app/?preview=1&sat=${d.top}&sab=${d.bottom}#code=${encodeURIComponent(db.prefs().phoneCode)}`);
      return d.name;
    },
  });

  // Remote content is untrusted: no permissions, and no navigation away from the app.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  // Dev aid: APP_OFFLINE=1 behaves as if there were no network: Home's feed calls fail and navigator.onLine is false (see preload.js).
  ipcMain.on('devflags', e => { e.returnValue = { offline: !!process.env.APP_OFFLINE }; });
  ipcMain.on('config', e => { e.returnValue = config; });
  ipcMain.handle('call', async (_e, name, args) => {
    if (!Object.hasOwn(api, name)) throw new Error(`unknown call ${name}`);
    return api[name](...(args || []));
  });

  // No native title bar: the window buttons float over the page (the UI provides the drag area).
  const { titleBarHeight, ...winSize } = config.window;
  const pal = config.theme[config.theme.default];
  const createWindow = () => {
    if (desk) {
      win = desk.createWindow({ onClose: e => { if (!quitting() && background.keepsRunning()) { e.preventDefault(); win.hide(); } } });
      // The hidden YouTube Music player (and the miniplayer) are windows too, so window-all-closed never came and the
      // music played on after Orbit's window was closed. Closing it quits, unless the tray keeps Orbit running.
      win.on('closed', () => { if (!quitting() && !background.keepsRunning()) app.quit(); });
      return;
    }
    win = new BrowserWindow({
      ...winSize, backgroundColor: pal.bg, title: config.brand.name,
      titleBarStyle: 'hidden', titleBarOverlay: { color: pal.bg, symbolColor: pal.text, height: titleBarHeight },
      icon: path.join(__dirname, config.brand.icon), autoHideMenuBar: true, show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // With the tray on, the close button hides the window (music and the iPhone link carry on); a real quit still closes it.
    win.on('close', e => { if (!quitting() && background.keepsRunning()) { e.preventDefault(); win.hide(); } });
    win.once('ready-to-show', () => win.show());
    if (process.env.APP_SHOT) screenshotForDev(win);
    // Dev aid: APP_DEV_SCRIPT=flow.js APP_DEV_OUT=result.json runs an async UI script after load and saves what it returns.
    if (process.env.APP_DEV_SCRIPT) win.webContents.once('did-finish-load', async () => {
      let out;
      try { out = await win.webContents.executeJavaScript(fs.readFileSync(process.env.APP_DEV_SCRIPT, 'utf8')); } catch (e) { out = { error: String(e) }; }
      fs.writeFileSync(process.env.APP_DEV_OUT || 'dev-out.json', JSON.stringify(out, null, 1));
    });
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: benchFile ? { bench: '1' } : {} });
  };
  showWindow = () => {
    if (!win || win.isDestroyed()) return createWindow();
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
  };
  // Started at login (--background) with the tray on: no window until the tray icon or the Start menu opens one.
  if (!background.startsHidden()) createWindow();
  background.refreshTray();
});

// Quitting runs the teardown once: the phone server's socket closes before the process ends.
let quitDone = false;
app.on('before-quit', e => {
  if (quitDone) return;
  e.preventDefault();
  if (!shuttingDown) shuttingDown = teardown().catch(err => console.error('shutdown:', err)).finally(() => { quitDone = true; app.quit(); });
});
// Closing the last window quits, unless the tray keeps Orbit running.
app.on('window-all-closed', () => { if (!quitting() && !keepRunningNow()) app.quit(); });


app.on('second-instance', () => showWindow());

// Dev aid: APP_SHOT=out.png [APP_SHOT_QUERY="song"] [APP_SHOT_PLAY=1] [APP_SHOT_SCROLL=<px>] saves a screenshot of the running UI.
function screenshotForDev(w) {
  w.webContents.once('did-finish-load', async () => {
    const q = process.env.APP_SHOT_QUERY;
    await new Promise(r => setTimeout(r, 2500)); // let boot() finish first (it opens Home)
    if (q) await w.webContents.executeJavaScript(`go('search', ${JSON.stringify(q)})`);
    if (process.env.APP_SHOT_VIEW) await w.webContents.executeJavaScript(`go(${JSON.stringify(process.env.APP_SHOT_VIEW)})`);   // e.g. stats
    await new Promise(r => setTimeout(r, q ? 9000 : 3000));
    if (process.env.APP_SHOT_PLAY) {
      await w.webContents.executeJavaScript(`document.querySelector('.row').click()`);
      await new Promise(r => setTimeout(r, 6000));
    }
    if (process.env.APP_SHOT_WAIT) await new Promise(r => setTimeout(r, +process.env.APP_SHOT_WAIT));   // e.g. let a song start playing first
    if (process.env.APP_SHOT_VIEW) { await w.webContents.executeJavaScript(`go(${JSON.stringify(process.env.APP_SHOT_VIEW)})`); await new Promise(r => setTimeout(r, 1500)); }   // again, in case a restored session moved us
    if (process.env.APP_SHOT_SCROLL) { await w.webContents.executeJavaScript(`document.querySelector('#main').scrollTop = ${+process.env.APP_SHOT_SCROLL}`); await new Promise(r => setTimeout(r, 600)); }
    fs.writeFileSync(process.env.APP_SHOT, (await w.webContents.capturePage()).toPNG());
  });
}
