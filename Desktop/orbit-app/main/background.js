// Keep Orbit running in the tray (Settings › Background). With it on, closing the window only hides it: the library, the
// Python engine and the iPhone link keep running, a tray icon brings the window back, and "Quit" really stops everything.
// Start at login registers Orbit with Windows (installed app only: a run from source would register the Electron binary).
// Electron is passed in, so the rules here can be tested without a window (tests/background.test.js).
const path = require('path');

// Windows keeps the start-at-login entry in Run, and Task Manager's on/off switch for it in StartupApproved\Run (a binary
// value whose first byte is odd when switched off). Electron 45's getLoginItemSettings() returned nothing on this PC even
// with the entry present, so these are read directly (reg.exe; readReg is replaced in tests).
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
function regRead(key, name) {
  try {
    const out = require('child_process').execFileSync('reg', ['query', key, '/v', name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = /REG_\w+\s+(.*)$/m.exec(out);
    return m ? m[1].trim() : null;
  } catch { return null; }   // not there
}

function createBackground({ electron, app, config, db, projectRoot, showWindow, quit, phoneLine, readReg = regRead }) {
  let tray = null;   // a strong reference: a tray icon disappears once it is garbage-collected
  const prefs = () => { const p = db.prefs(); return { trayMode: !!p.trayMode, startAtLogin: !!p.startAtLogin }; };
  const packaged = () => !!app.isPackaged;
  // The login entry. Its name is what Task Manager › Startup apps shows (without it, Electron writes "electron.app.Electron").
  const ENTRY = { path: process.execPath, args: ['--background'], name: config.brand.name };

  // Windows can switch the entry off itself (Task Manager › Startup apps): blocked says so.
  function loginState() {
    if (!packaged()) return { supported: false, on: false, blocked: false };
    const run = readReg(RUN, ENTRY.name), approved = readReg(APPROVED, ENTRY.name);
    const on = !!run && run.toLowerCase().includes(ENTRY.path.toLowerCase());
    return { supported: true, on, blocked: on && !!approved && parseInt(approved.slice(0, 2), 16) % 2 === 1 };
  }

  function trayMenu() {
    const { Menu } = electron;
    return Menu.buildFromTemplate([
      { label: `Open ${config.brand.name}`, click: () => showWindow() },
      { label: phoneLine ? phoneLine() : '', enabled: false },
      { type: 'separator' },
      { label: `Quit ${config.brand.name} (stops the iPhone link too)`, click: () => quit() },
    ]);
  }

  function refreshTray() {
    if (!prefs().trayMode) { if (tray) { tray.destroy(); tray = null; } return; }
    const { Tray, nativeImage } = electron;
    if (!tray) {
      tray = new Tray(nativeImage.createFromPath(path.join(projectRoot, config.brand.icon)));
      tray.setToolTip(config.brand.name);
      tray.on('click', () => showWindow());
    }
    tray.setContextMenu(trayMenu());
  }

  // Settings change. Starting at login means running in the tray, so turning the tray off turns start at login off too.
  function set({ trayMode, startAtLogin } = {}) {
    const cur = prefs();
    const next = { trayMode: trayMode === undefined ? cur.trayMode : !!trayMode, startAtLogin: startAtLogin === undefined ? cur.startAtLogin : !!startAtLogin };
    if (!next.trayMode) next.startAtLogin = false;
    db.setPref('trayMode', next.trayMode);
    db.setPref('startAtLogin', next.startAtLogin);
    // Windows is changed only when this is asked for (or the tray goes off): an entry set elsewhere is left alone.
    if (packaged() && (startAtLogin !== undefined || !next.trayMode) && loginState().on !== next.startAtLogin) {
      app.setLoginItemSettings({ openAtLogin: next.startAtLogin, ...ENTRY });
    }
    refreshTray();
    return status();
  }

  // The checkbox shows what Windows has (the installed app); a run from source keeps the saved choice.
  function status() {
    const p = prefs(), login = loginState();
    const startAtLogin = packaged() ? login.on && p.trayMode : p.startAtLogin;
    return { trayMode: p.trayMode, startAtLogin, packaged: packaged(), login, blocked: login.blocked };
  }

  return {
    set, status, refreshTray,
    trayMode: () => prefs().trayMode,
    // Whether the window should be hidden rather than closed (and the app kept alive) when its close button is pressed.
    keepsRunning: () => prefs().trayMode,
    // Startup with --background: the window stays hidden until the tray icon (or Start menu) opens it.
    startsHidden: () => prefs().trayMode && process.argv.includes('--background'),
    destroy: () => { if (tray) { tray.destroy(); tray = null; } },
  };
}

module.exports = { createBackground, regRead };
