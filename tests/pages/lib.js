'use strict';
// Opens the app's real pages (Web/) in Chromium at iPhone size, with made-up music in place of the phone (demo*.js). Nothing is copied:
// the page is put together as it is asked for, so a test always sees the files as they are now.
const fs = require('fs'), path = require('path');
const WEB = path.join(__dirname, '..', '..', 'Web'), SIGNAL = path.join(__dirname, '..', '..', 'Signal', 'SignalWeb'), SHOTS = process.env.SHOTS || '';   // SHOTS=<folder>: also save the pictures the tests take
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.json': 'application/json' };

const page = () => fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')
  .replace('<script src="core-matcher.js">', '<script src="demo.js"></script>\n<script src="core-matcher.js">')
  .replace('<script src="slabs.js">', '<script src="demo-net.js"></script>\n<script src="slabs.js">')
  .replace('<script src="identity.js">', '<script src="demo-ear.js"></script>\n<script src="identity.js">');
const cover = name => { const h = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7); return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480"><rect width="480" height="480" fill="hsl(${h} 45% 28%)"/><circle cx="${120 + h % 240}" cy="200" r="130" fill="hsl(${(h + 150) % 360} 60% 60%)"/><path d="M0 400L160 260L300 380L480 220V480H0Z" fill="hsl(${(h + 60) % 360} 40% 14%)"/></svg>`; };

// The file behind a name: the page, a drawn cover, a test file or one of the app's own.
const file = name => {
  if (name === 'app.html') return { body: page(), contentType: 'text/html' };
  if (name.startsWith('img/')) return { body: cover(name), contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' } };
  const f = path.join(/^demo[\w-]*\.js$/.test(name) ? __dirname : WEB, name);
  return !name.includes('..') && fs.existsSync(f) && fs.statSync(f).isFile() ? { body: fs.readFileSync(f), contentType: TYPE[path.extname(f)] || 'application/octet-stream' } : { status: 404, body: '' };
};
// Signal's pages (https://signal.test): its own files first, then the shared sides.* from Web/, as the app does (Signal/WebShell.swift)
const video = id => { let n = 7; for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0; const r = () => (n = (n * 1103515245 + 12345) >>> 0) / 4294967296; return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="hsl(${n % 360} 24% 24%)"/>${Array.from({ length: 9 }, () => `<rect x="${Math.floor(r() * 16) * 20}" y="${Math.floor(r() * 9) * 20}" width="${40 + Math.floor(r() * 6) * 20}" height="${20 + Math.floor(r() * 5) * 20}" fill="hsl(${Math.floor(r() * 360)} 30% ${20 + Math.floor(r() * 45)}%)"/>`).join('')}</svg>`; };
const signalFile = name => {
  const f = [SIGNAL, WEB].map(d => path.join(d, name || 'index.html')).find((f, i) => !name.includes('..') && (!i || name.startsWith('sides') || name === 'CascadiaMono.woff2') && fs.existsSync(f)); if (!f) return { status: 404, body: '' };
  const body = fs.readFileSync(f); return { body: name === 'local.js' ? Buffer.concat([body, fs.readFileSync(path.join(__dirname, 'demo-signal.js'))]) : body, contentType: TYPE[path.extname(f)] || 'application/octet-stream' };
};
// The same pages over http on this computer only, for another browser engine (tests/webkit.py).
exports.serve = () => new Promise(done => { const s = require('http').createServer((q, r) => { const n = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1), x = n.startsWith('signal/') ? signalFile(n.slice(7)) : file(n); r.writeHead(x.status || 200, { 'content-type': x.contentType || 'text/plain', ...x.headers }); r.end(x.body); }); s.listen(0, '127.0.0.1', () => done(s)); });

let browser;
exports.close = async () => { if (browser) await browser.close(); browser = null; };
exports.open = async ({ w = 390, h = 844, wait = 1500, calm = false, scale = 1, side = 'orbit' } = {}) => {
  browser ||= await require('playwright').chromium.launch();
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, hasTouch: true, isMobile: true, reducedMotion: calm ? 'reduce' : 'no-preference' });
  const p = await context.newPage(), errors = [];
  await p.addInitScript(side => { window.appSides = side; }, side);
  p.on('pageerror', e => errors.push(String(e.stack || e).slice(0, 400)));
  p.on('console', m => m.type() === 'error' && !/404|ERR_/.test(m.text()) && errors.push(m.text().slice(0, 200)));
  await context.route('**/*', r => {
    const u = new URL(r.request().url()), name = decodeURIComponent(u.pathname).slice(1);
    if (side === 'signal') { const m = u.pathname.match(/\/vi(?:_webp)?\/([\w-]{11})/); return m ? r.fulfill({ body: video(m[1]), contentType: 'image/svg+xml' }) : u.host === 'signal.test' ? r.fulfill(signalFile(name)) : r.abort(); }
    if (u.host !== 'orbit.test') return r.abort();   // the tests never touch the internet
    return r.fulfill(file(name));
  });
  await p.goto(side === 'signal' ? 'https://signal.test/index.html?preview' : 'https://orbit.test/app.html'); await p.waitForTimeout(wait);
  const cdp = await context.newCDPSession(p), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), W = ms => p.waitForTimeout(ms);
  return { p, errors, W, w, h, ev: (f, a) => p.evaluate(f, a), done: () => context.close(),
    swipe: async (x, y, dx, dy, n = 8, ms = 16) => { await touch('touchStart', x, y); for (let i = 1; i <= n; i++) { await touch('touchMove', x + dx * i / n, y + dy * i / n); await W(ms); } await touch('touchEnd'); },
    hold: async (x, y) => { await touch('touchStart', x, y); await W(750); await touch('touchEnd'); },
    shot: async name => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`) }); } } };
};
