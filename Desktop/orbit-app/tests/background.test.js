// node --test tests/  — the tray and start-at-login rules (main/background.js), the backup's secret rule (main/db.js),
// and the iPhone server's start/stop ordering (main/phone-server.js). Electron is replaced by small fakes.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createBackground } = require('../main/background');
const { openDb } = require('../main/db');
const { createPhoneServer } = require('../main/phone-server');

// reg: the two registry values Windows uses (Run: the entry; Approved: Task Manager's switch, first byte odd = off)
function fakes({ packaged = true, reg = {}, argv = [] } = {}) {
  const prefs = {};
  const db = { prefs: () => ({ ...prefs }), setPref: (k, v) => { prefs[k] = v; } };
  const loginCalls = [];
  const regs = { Run: { ...(reg.Run || {}) }, Approved: { ...(reg.Approved || {}) } };
  const readReg = (key, name) => (regs[/StartupApproved/.test(key) ? 'Approved' : 'Run'][name] ?? null);
  const app = {
    isPackaged: packaged,
    setLoginItemSettings: o => { loginCalls.push(o); if (o.openAtLogin) regs.Run[o.name] = `"${o.path}" ${o.args.join(' ')}`; else delete regs.Run[o.name]; },
  };
  const trays = [];
  class Tray {
    constructor(icon) { this.icon = icon; this.menu = null; this.destroyed = false; trays.push(this); }
    setToolTip() {} on(ev, fn) { this.clicked = fn; } setContextMenu(m) { this.menu = m; } destroy() { this.destroyed = true; }
  }
  const electron = { Tray, Menu: { buildFromTemplate: t => t }, nativeImage: { createFromPath: p => ({ p }) } };
  const config = { brand: { name: 'Orbit', icon: 'assets/icon.ico' } };
  let shown = 0, quit = 0;
  const bg = createBackground({ electron, app, config, db, projectRoot: '/app', showWindow: () => shown++, quit: () => quit++, phoneLine: () => 'iPhone access: off', readReg });
  // argv is read by startsHidden(): swap it for the test's duration
  const saved = process.argv;
  process.argv = ['electron', '.', ...argv];
  return { bg, prefs, app, loginCalls, regs, trays, get shown() { return shown; }, get quit() { return quit; }, restore: () => { process.argv = saved; } };
}

test('tray is off by default: closing quits, no tray icon, no login item', () => {
  const f = fakes();
  try {
    assert.deepStrictEqual(f.bg.status(), { trayMode: false, startAtLogin: false, packaged: true, login: { supported: true, on: false, blocked: false }, blocked: false });
    assert.strictEqual(f.bg.keepsRunning(), false);
    assert.strictEqual(f.trays.length, 0);
    assert.strictEqual(f.loginCalls.length, 0);
  } finally { f.restore(); }
});

test('tray on: creates the icon once, the window stays alive, the menu shows the link state and Quit', () => {
  const f = fakes();
  try {
    f.bg.set({ trayMode: true });
    assert.strictEqual(f.trays.length, 1);
    assert.ok(f.trays[0].icon.p.endsWith(path.join('assets', 'icon.ico')));
    assert.strictEqual(f.bg.keepsRunning(), true);
    f.bg.set({ trayMode: true });   // again: still one icon
    assert.strictEqual(f.trays.length, 1);
    const labels = f.trays[0].menu.map(i => i.label);
    assert.deepStrictEqual(labels.slice(0, 2), ['Open Orbit', 'iPhone access: off']);
    assert.ok(labels.some(l => /^Quit Orbit/.test(l)));
    f.trays[0].menu.find(i => /^Quit Orbit/.test(i.label)).click();
    assert.strictEqual(f.quit, 1);
  } finally { f.restore(); }
});

test('turning the tray off removes the icon and turns start at login off with it', () => {
  const f = fakes();
  try {
    f.bg.set({ trayMode: true, startAtLogin: true });
    assert.deepStrictEqual(f.loginCalls.at(-1), { openAtLogin: true, path: process.execPath, args: ['--background'], name: 'Orbit' });
    assert.strictEqual(f.bg.status().startAtLogin, true, 'read back from the registry');
    const st = f.bg.set({ trayMode: false });
    assert.strictEqual(st.startAtLogin, false);
    assert.strictEqual(f.trays[0].destroyed, true);
    assert.strictEqual(f.loginCalls.at(-1).openAtLogin, false);
    assert.strictEqual(f.regs.Run.Orbit, undefined, 'the entry is gone');
  } finally { f.restore(); }
});

test('start at login needs the tray, and is only registered by the installed app', () => {
  const f = fakes();
  try {
    assert.strictEqual(f.bg.set({ startAtLogin: true }).startAtLogin, false, 'no tray, no login item');
    assert.strictEqual(f.loginCalls.length, 0);
  } finally { f.restore(); }
  const dev = fakes({ packaged: false });
  try {
    dev.bg.set({ trayMode: true, startAtLogin: true });
    assert.strictEqual(dev.loginCalls.length, 0, 'a run from source must not register the Electron binary');
    assert.deepStrictEqual(dev.bg.status().login, { supported: false, on: false, blocked: false });
  } finally { dev.restore(); }
});

test('Windows can block the entry: the status says so', () => {
  const f = fakes({ reg: { Run: { Orbit: `"${process.execPath}" --background` }, Approved: { Orbit: '030000003AF2A2D1' } } });
  try {
    f.bg.set({ trayMode: true });
    assert.strictEqual(f.bg.status().blocked, true);
    // Task Manager switched back on (first byte even): not blocked
    f.regs.Approved.Orbit = '020000000000000000000000';
    assert.strictEqual(f.bg.status().blocked, false);
    // an entry left by another copy of Orbit (a different exe) doesn't count as this one's
    f.regs.Run.Orbit = '"D:\Old\Orbit.exe" --background';
    assert.strictEqual(f.bg.status().login.on, false);
  } finally { f.restore(); }
});

test('--background with the tray on starts with no window; without the tray it shows one', () => {
  const quiet = fakes({ argv: ['--background'] });
  try {
    quiet.bg.set({ trayMode: true });
    assert.strictEqual(quiet.bg.startsHidden(), true);
  } finally { quiet.restore(); }
  const loud = fakes({ argv: ['--background'] });
  try {
    assert.strictEqual(loud.bg.startsHidden(), false, 'no tray: the window opens as before');
  } finally { loud.restore(); }
});

test('backups never carry the iPhone pairing code', () => {
  const db = openDb(':memory:');
  db.setPref('phoneCode', 'SECRET12345');
  db.setPref('theme', 'dark');
  const backup = db.exportAll();
  assert.ok(!backup.prefs.some(p => p.key === 'phoneCode'), 'phoneCode is left out');
  assert.ok(backup.prefs.some(p => p.key === 'theme'), 'other preferences are kept');
  assert.ok(!JSON.stringify(backup).includes('SECRET12345'));
  assert.strictEqual(db.prefs().phoneCode, 'SECRET12345', 'the code itself is still there for the link');
  db.close();
});

test('iPhone server: a stop followed at once by a start rebinds the same port (no "in use")', async () => {
  const prefs = {};
  const db = { prefs: () => prefs, setPref: (k, v) => { prefs[k] = v; } };
  const phone = createPhoneServer({ api: {}, db, engine: { phoneResolver: {} }, phoneProxy: {}, getProxyPort: () => 1, port: 0 });
  const first = await phone.start();
  assert.ok(first.on && first.port > 0);
  const port = first.port;
  phone.stop();                       // not awaited on purpose: the start must wait its turn
  const again = await phone.start();
  try {
    assert.ok(again.on, `restart failed: ${again.error}`);
    assert.strictEqual(again.port, port);
  } finally { await phone.stop(); }
});

test('registry reader: a value that is there, and one that is not (real reg.exe)', { skip: process.platform !== 'win32' }, () => {
  const { regRead } = require('../main/background');
  assert.strictEqual(regRead('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer', 'NoSuchValueOrbitTest'), null);
  assert.ok(regRead('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders', 'Desktop'), 'reads an existing value');
});
