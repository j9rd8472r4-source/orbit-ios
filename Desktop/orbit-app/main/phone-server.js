// Phone access: lets the Orbit iPhone app use this PC's catalogue, streams and library, over Wi-Fi or Tailscale.
// Off until switched on in Settings. Every request must carry the pairing code shown there; 10 wrong codes from one
// address lock that address out for 10 minutes. The phone gets AAC streams (engine.phoneResolver) through their own
// loopback proxy, which this server forwards.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// The phone's screens (phone/), served at /app/ to the iPhone app's web view and to the laptop preview.
// They hold no data (everything comes through /api/call with the code), so they're served without it.
const APP_DIR = path.join(__dirname, '..', 'phone');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
// app.config.js theme (dark) as CSS variables, so the phone uses the same palette as the desktop.
const themeCss = config => {
  const th = (config && config.theme) || {}, pal = th.dark || {};
  const vars = { bg: pal.bg, panel: pal.panel, 'panel-2': pal.panel2, line: pal.line, text: pal.text, sub: pal.sub, dim: pal.dim, accent: th.accent, 'on-accent': th.onAccent, bad: th.bad };
  if (config?.signal) vars['signal-unread'] = config.signal.unreadDot;
  const css = v => Object.entries(v).filter(([, x]) => x).map(([k, x]) => `--${k}:${x}`).join(';');
  const sig = config?.signal || {};
  return `:root{${css(vars)}}\n` + (sig.accent ? `.video-only{${css({ accent: sig.accent, 'on-accent': sig.onAccent, 'signal-deep': sig.accentDeep, 'signal-soft': sig.accentSoft, 'signal-hot': sig.accentHot, bg: sig.palette?.bg, panel: sig.palette?.panel, 'panel-2': sig.palette?.panel2, line: sig.palette?.line, text: sig.palette?.text, sub: sig.palette?.sub, dim: sig.palette?.dim })}}\n` : '');
};

// Files made from app.config.js and the shared core code, served next to phone/ (and copied into the iPhone app by
// ios/sync-web.js, which bundles the screens so the app works without a PC).
const CORE = ['matcher', 'stats', 'news', 'lyrics', 'search', 'discover'];   // pure modules the phone's own backend (phone/local.js) reuses
function phoneFiles(config) {
  const tiles = ((config && config.text && config.text.browseTiles) || []).map(t => ({ label: t.label, query: t.query, color: t.color, icon: t.icon, rotate: t.rotate }));
  const files = {
    'theme.css': themeCss(config),
    'tiles.json': JSON.stringify(tiles),
    'phone-config.json': JSON.stringify({ home: config?.home || null, shelfTitles: config?.text?.shelfTitles || {}, signal: config?.signal || null, offline: config?.offline || null, slabs: config?.slabs || null, spotify: config?.spotify || null }),
  };
  // CommonJS file -> a script that puts its exports on window.OrbitCore.<name>
  for (const n of CORE) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'core', `${n}.js`), 'utf8');
    files[`core-${n}.js`] = `(function () {\nvar module = { exports: {} };\n${src}\n;(window.OrbitCore = window.OrbitCore || {}).${n} = module.exports;\n})();\n`;
  }
  return files;
}

// The laptop preview's /app/net: the phone page's HTTP requests (YouTube Music, lyrics, news; the iPhone app does these
// natively). https anywhere, plain http only to this network or Tailscale (a linked PC). Answers with the upstream status
// and body; 599 when the request itself failed.
const PRIVATE_HTTP = /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|[\w-]+\.ts\.net)/i;
async function relay(res, raw) {
  let r;
  try { r = JSON.parse(raw || ''); } catch { r = null; }
  if (!r || typeof r.url !== 'string' || !(/^https:\/\//i.test(r.url) || PRIVATE_HTTP.test(r.url))) { res.writeHead(400); return res.end('bad request'); }
  try {
    const up = await fetch(r.url, { method: r.method === 'POST' ? 'POST' : 'GET', headers: r.headers || {}, body: r.method === 'POST' ? String(r.body ?? '') : undefined,
      signal: AbortSignal.timeout(Math.min(60, +r.timeout || 20) * 1000), redirect: 'follow' });
    const body = Buffer.from(await up.arrayBuffer());
    const retryAfter = up.headers.get('retry-after');
    res.writeHead(up.status, { ...(retryAfter ? { 'Retry-After': retryAfter } : {}), 'Content-Type': up.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) { res.writeHead(599, { 'Content-Type': 'text/plain' }); res.end(e.name === 'TimeoutError' ? 'Timed out.' : 'No connection.'); }
}

const PORT = 47800;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L: easy to type on a phone
const MAX_FAILS = 10, LOCK_MS = 10 * 60 * 1000, MAX_BODY = 4_000_000;   // a batch can carry a playlist cover (a JPEG of up to 400 KB)

// What the phone may ask for: catalogue, Home feed and the library. Nothing that touches the PC itself (files, settings, engine).
const CALLS = new Set(['searchSmart', 'artist', 'album', 'radio', 'playlistTracks', 'homeFeedCached', 'homeFeedRefresh',
  'likes', 'likedIds', 'toggleLike', 'playlists', 'playlist', 'createPlaylist', 'renamePlaylist', 'deletePlaylist',
  'addToPlaylist', 'removeFromPlaylist', 'addHistory', 'setListened', 'recent', 'searches', 'addSearch', 'removeSearch', 'clearSearches',
  'libraryArtists', 'libraryAlbums', 'lyrics', 'stats', 'historySince', 'setLiked', 'syncSnapshot', 'syncApply', 'playlistCover']);
const TRACK_ARGS = { toggleLike: [0], setLiked: [0], addToPlaylist: [1], addHistory: [0], lyrics: [0] };
// Sync v3 (ping version 3): the phone sends all its changes in one syncApply, each with an op id the PC remembers, so a
// retried request changes nothing twice; it reads everything it compares against with one syncSnapshot.
const PROTOCOL = 3, FEATURES = ['snapshot', 'apply', 'setLiked', 'playId', 'cursor'], MAX_OPS = 200;   // argument positions that hold a track

const fail = (status, message) => Object.assign(new Error(message), { status });
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);

// A track from the phone is stored in the library and handed to the resolver: keep only known fields, with sane sizes.
function cleanTrack(t) {
  if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !/^[A-Za-z0-9_:-]{1,64}$/.test(t.id)) throw fail(400, 'bad track');
  return {
    id: t.id,
    title: str(t.title, 300) || '',
    artists: (Array.isArray(t.artists) ? t.artists : []).slice(0, 10).map(a => ({
      name: str(a && a.name, 200) || '', ...(a && typeof a.id === 'string' && a.id.length <= 64 ? { id: a.id } : {}),
    })),
    album: str(t.album, 300) ?? null,
    albumId: str(t.albumId, 64) ?? null,
    duration: Number.isFinite(+t.duration) && t.duration !== null ? +t.duration : null,
    explicit: !!t.explicit,
    art: typeof t.art === 'string' && /^https:\/\//.test(t.art) ? t.art.slice(0, 1000) : null,
    kind: t.kind === 'video' ? 'video' : 'official',
    source: t.source === 'audius' ? 'audius' : 'ytmusic',
  };
}

// A history cursor { at, id } (the last play the phone has seen), or nothing.
function cleanCursor(c) {
  if (c == null) return null;
  if (typeof c !== 'object' || !Number.isFinite(+c.at) || !Number.isFinite(+c.id)) throw fail(400, 'bad cursor');
  return { at: +c.at, id: +c.id };
}
// One change from the phone. Only these shapes; anything else is refused before the database sees it.
const OPS = new Set(['play', 'like', 'plCreate', 'plDelete', 'plAdd', 'plRemove', 'plCover']);
const opId = v => { if (typeof v !== 'string' || !/^[A-Za-z0-9_:.-]{1,80}$/.test(v)) throw fail(400, 'bad op id'); return v; };
const listRef = v => { if (Number.isInteger(v) && v > 0) return v; if (typeof v === 'string' && /^new:[A-Za-z0-9_:.-]{1,80}$/.test(v)) return v; throw fail(400, 'bad playlist'); };
const num = (v, lo, hi) => (v == null ? null : Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
function cleanOp(o) {
  if (!o || typeof o !== 'object' || !OPS.has(o.op)) throw fail(400, 'bad op');
  const out = { opId: opId(o.opId), op: o.op };
  if (o.op === 'play') {
    const at = +o.at;
    Object.assign(out, { playId: opId(o.playId), t: cleanTrack(o.t), at: at > 1.5e12 && at <= Date.now() + 60e3 ? at : Date.now(),
      startup: num(o.startup, 0, 600e3), listened: num(o.listened, 0, 86400e3), device: o.device === 'desktop' ? 'desktop' : 'iphone' });
  } else if (o.op === 'like') Object.assign(out, { t: cleanTrack(o.t), on: !!o.on });
  else if (o.op === 'plCreate') Object.assign(out, { name: (typeof o.name === 'string' ? o.name : '').slice(0, 100) || 'New playlist' });
  else if (o.op === 'plDelete') out.id = listRef(o.id);
  else if (o.op === 'plAdd') Object.assign(out, { id: listRef(o.id), t: cleanTrack(o.t) });
  else if (o.op === 'plCover') {
    const c = o.cover;
    if (c != null && !(typeof c === 'string' && ((c.length < 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c)) || (c.length < 2000 && /^https:\/\/[^\s"'<>]+$/.test(c))))) throw fail(400, 'bad cover');
    Object.assign(out, { id: listRef(o.id), cover: c ?? null });
  } else if (o.op === 'plRemove') { out.id = listRef(o.id); if (typeof o.trackId !== 'string' || !/^[A-Za-z0-9_:-]{1,64}$/.test(o.trackId)) throw fail(400, 'bad track id'); out.trackId = o.trackId; }
  return out;
}

// Any other argument must be a plain value.
function cleanValue(v) {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') return v.slice(0, 300);
  throw fail(400, 'bad argument');
}

const newCode = () => Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const pretty = c => `${c.slice(0, 5)}-${c.slice(5)}`;
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// IPv4 addresses the phone can use. 100.64.0.0/10 is Tailscale's range (works from anywhere, encrypted).
function addresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal)
    .map(a => ({ address: a.address, tailscale: /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address) }))
    .sort((a, b) => b.tailscale - a.tailscale);
}

function createPhoneServer({ api, db, engine, phoneProxy, getProxyPort, config = null, port = PORT, host = '0.0.0.0', emit = () => {}, onWarm = null, onPhone = () => {}, onChange = () => {}, device = 'iphone', logFile = null }) {
  let lastPhone = null;
  let server = null, error = null;
  let busy = Promise.resolve();   // start/stop queue (see start below)
  const queued = fn => (busy = busy.then(fn, fn));
  const strikes = new Map();   // remote address -> { n, until }

  const code = () => {
    let c = db.prefs().phoneCode;
    if (!c) { c = newCode(); db.setPref('phoneCode', c); }
    return c;
  };
  // This PC's own id: the phone checks it, so a different PC (or service) answering on a known address isn't taken for this one.
  const instanceId = () => { let id = db.prefs().phoneInstance; if (!id) { id = crypto.randomBytes(9).toString('base64url'); db.setPref('phoneInstance', id); } return id; };
  const authorised = given => {
    const a = Buffer.from(norm(given)), b = Buffer.from(code());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  async function call(name, args) {
    if (!Array.isArray(args) || args.length > 4) throw fail(400, 'bad arguments');
    const resolver = engine.phoneResolver;
    // The phone plays /stream/<id>; registering the track tells the resolver what to look for.
    if (name === 'prepare') {
      const t = cleanTrack(args[0]);
      if (db.rememberTrack) try { db.rememberTrack(t); } catch { /* the stream still works without the copy */ }
      return `/stream/${encodeURIComponent(resolver.register(t).id)}`;
    }
    if (name === 'prefetch') {
      const ts = (Array.isArray(args[0]) ? args[0] : []).slice(0, 12).map(cleanTrack);
      warm(ts); if (onWarm) onWarm(ts);   // songs the phone is about to play get warmed on the PC's own player too
      return null;
    }
    if (!CALLS.has(name)) throw fail(404, `unknown call ${String(name).slice(0, 40)}`);
    if (name === 'syncSnapshot') return api.syncSnapshot(cleanCursor(args[0]));
    if (name === 'syncApply') {
      if (!Array.isArray(args[0]) || args[0].length > MAX_OPS) throw fail(400, `send at most ${MAX_OPS} changes at a time`);
      const done = api.syncApply(args[0].map(cleanOp), device);
      if (args[0].length) onChange();
      return done;
    }
    // Plays from the phone are marked as such (Stats shows PC vs iPhone).
    // A synced play keeps the moment it was played (3rd argument), if it's believable; otherwise now.
    if (name === 'addHistory') { const at = +args[2]; return db.addHistory(cleanTrack(args[0]), cleanValue(args[1] ?? null), at > 1.5e12 && at <= Date.now() ? at : undefined, 'iphone'); }
    if (name === 'deletePlaylist') { const r = db.deletePlaylist(cleanValue(args[0]), device); onChange(); return r; }
    const tracks = TRACK_ARGS[name] || [];
    return api[name](...args.map((a, i) => (tracks.includes(i) ? cleanTrack(a) : cleanValue(a))));
  }

  function readJson(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(fail(413, 'request too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(fail(400, 'bad json')); } });
      req.on('error', reject);
    });
  }

  const send = (res, status, body) => {
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  // AVPlayer can't add headers, so streams carry the code in the query string.
  // Background warming: songs the phone is likely to play next get resolved and their first chunk fetched, three at a time,
  // so a tap starts at once instead of waiting about 8 s. Each song is warmed at most once an hour (stream links last longer).
  const warmQ = [], warmedAt = new Map(); let warming = 0;
  function warm(tracks) {
    const now = Date.now();
    for (const t of tracks) { if ((warmedAt.get(t.id) || 0) > now - 3600e3 || warmQ.length >= 30) continue; warmedAt.set(t.id, now); warmQ.push(t); }
    if (warmedAt.size > 400) for (const [k, v] of warmedAt) if (v < now - 3600e3) warmedAt.delete(k);
    pump();
  }
  function pump() {
    while (warming < 3 && warmQ.length) {
      const t = warmQ.shift(), resolver = engine.phoneResolver; warming++;
      if (db.rememberTrack) try { db.rememberTrack(t); } catch { /* ignore */ }
      resolver.register(t);
      resolver.get(t.id).then(() => phoneProxy.prefetchHead && phoneProxy.prefetchHead(t.id)).catch(() => {}).finally(() => { warming--; pump(); });
    }
  }

  function pipeStream(req, res, id) {
    // After Orbit restarts it has forgotten which song this id is: take it back from the library copy.
    const resolver = engine.phoneResolver;
    if (resolver.tracks && !resolver.tracks.has(id) && db.getTrack) { const known = db.getTrack(id); if (known) resolver.register(known); }
    const up = http.get(phoneProxy.urlFor(getProxyPort(), id), { headers: req.headers.range ? { range: req.headers.range } : {} }, r => {
      const headers = {};
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers[h]) headers[h] = r.headers[h];
      res.writeHead(r.statusCode, headers);
      r.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    res.on('close', () => up.destroy());
  }

  function serveApp(res, pathname) {
    if (pathname === '/app') { res.writeHead(301, { Location: '/app/' }); return res.end(); }
    const name = pathname.slice('/app/'.length) || 'index.html';
    const headers = type => ({ 'Content-Type': type, 'Cache-Control': 'no-store' });   // a change shows on the next launch
    const made = phoneFiles(config)[name];   // theme.css, tiles.json, phone-config.json, core-*.js
    if (made != null) { res.writeHead(200, headers(TYPES[path.extname(name)] || 'application/json')); return res.end(made); }
    if (!/^[A-Za-z0-9_-]+\.(html|js|css|png|svg)$/.test(name)) return send(res, 404, { error: 'Not found.' });
    fs.readFile(path.join(APP_DIR, name), (err, data) => {
      if (err) return send(res, 404, { error: 'Not found.' });
      res.writeHead(200, headers(TYPES[path.extname(name)]));
      res.end(data);
    });
  }

  function pairPage(res, hostHeader) {
    const where = /^[\w.-]{1,100}:\d{1,5}$/.test(String(hostHeader)) ? hostHeader : `${(addresses()[0] || {}).address || 'this-pc'}:${port}`;
    const line = `${pretty(code())} @ ${where}`, name = (config && config.brand && config.brand.name) || 'Orbit';
    const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Link ${esc(name)}</title>
<style>body{margin:0;padding:28px 22px;font:17px/1.45 -apple-system,system-ui,sans-serif;background:#0d0c11;color:#f2efe6}h1{font-size:26px;margin:0 0 14px}
ol{padding-left:22px}li{margin:6px 0}input{box-sizing:border-box;width:100%;margin:14px 0 10px;padding:14px;border-radius:12px;border:1px solid #ffffff30;background:#000;color:#c8ff2e;font:600 18px ui-monospace,monospace}
button{width:100%;padding:14px;border:0;border-radius:99px;background:#c8ff2e;color:#000;font:700 17px system-ui,sans-serif}small{display:block;margin-top:16px;color:#9a97a3}</style></head>
<body><h1>Link ${esc(name)} to this PC</h1><input id="l" readonly value="${esc(line)}" aria-label="Link line"><button id="c">Copy</button>
<ol><li>Tap <b>Copy</b>.</li><li>Open ${esc(name)} › Settings › <b>Your PC</b> › <b>Link a PC</b>.</li><li>Paste it into the address box and tap Next.</li></ol>
<small>Keep this to yourself: the code lets a phone use this PC's library.</small>
<script>c.onclick=()=>{l.focus();l.setSelectionRange(0,999);let ok=false;try{ok=document.execCommand('copy')}catch(e){}c.textContent=ok?'Copied':'Select the line and copy it'}</script></body></html>`);
  }

  async function handle(req, res) {
    const url0 = req.url || '/';
    if (req.method === 'GET' && (url0 === '/app' || (url0.startsWith('/app/') && !url0.startsWith('/app/net')) || url0.startsWith('/app?'))) return serveApp(res, new URL(url0, 'http://phone').pathname);
    const who = req.socket.remoteAddress || '?';
    const s = strikes.get(who) || { n: 0, until: 0 };
    if (s.until > Date.now()) return send(res, 429, { error: 'Too many wrong codes. Try again in a few minutes.' });
    const url = new URL(req.url, 'http://phone');
    const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || url.searchParams.get('code');
    if (!authorised(given)) {
      s.n += 1;
      if (s.n >= MAX_FAILS) { s.n = 0; s.until = Date.now() + LOCK_MS; emit('log', { src: 'phone', msg: `locked out ${who} after ${MAX_FAILS} wrong codes` }); }
      strikes.set(who, s);
      return send(res, 401, { error: 'Wrong pairing code.' });
    }
    strikes.delete(who);
    // The last phone that got in (not this PC's own window): the desktop's pairing screen shows it.
    if (!/^(::ffff:)?127\.|^::1$/.test(who)) { lastPhone = { at: Date.now(), from: who.replace(/^::ffff:/, ''), what: url.pathname === '/api/call' ? 'sync' : 'ping' }; onPhone(lastPhone); }
    // The page the desktop's QR code opens in the phone's Camera/Safari: the one-step link line to paste into Orbit.
    if (req.method === 'GET' && url.pathname === '/pair') return pairPage(res, req.headers.host);
    if (req.method === 'GET' && url.pathname === '/app/net') return relay(res, url.searchParams.get('r'));
    // Every address this PC answers on (home network and Tailscale): a linked phone keeps them all and reconnects by itself.
    if (req.method === 'GET' && url.pathname === '/api/ping') return send(res, 200, { app: 'orbit', version: PROTOCOL, features: FEATURES, instance: instanceId(), addresses: host === '0.0.0.0' ? addresses().map(a => `${a.address}:${port}`) : [`${host}:${port}`] });
    if (req.method === 'POST' && url.pathname === '/api/call') {
      const { name, args } = await readJson(req);
      return send(res, 200, { data: (await call(name, args ?? [])) ?? null });
    }
    const m = /^\/stream\/([A-Za-z0-9_:%-]{1,96})$/.exec(url.pathname);
    if (req.method === 'GET' && m) return pipeStream(req, res, decodeURIComponent(m[1]));
    send(res, 404, { error: 'Not found.' });
  }

  const status = () => ({
    on: !!server, port, error, code: pretty(code()), addresses: server ? addresses() : [], lastPhone,
  });

  return {
    status,
    warm: tracks => warm(tracks.filter(Boolean).slice(0, 8).map(cleanTrack)),   // the PC warmed these: warm them for the phone too
    // Starts and stops run one at a time, in order: a stop waits until the old socket is really closed, so a start right
    // after it can't fail with "port in use" (it used to return before the close, and the next bind raced it).
    start: () => queued(() => new Promise(resolve => {
      if (server) return resolve(status());
      error = null;
      const srv = http.createServer((req, res) => {
        // Every request from another device (the phone), one line in phone-link.log: when linking "does nothing", this
        // shows whether the phone reached the PC at all, and what it was told.
        if (logFile && !/^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress || '')) {
          const t0 = Date.now();
          res.on('finish', () => { try { fs.appendFileSync(logFile, `${new Date(t0).toISOString()} ${String(req.socket.remoteAddress).replace(/^::ffff:/, '')} ${req.method} ${String(req.url).split('?')[0].slice(0, 60)} -> ${res.statusCode} ${Date.now() - t0}ms\n`); } catch { /* ignore */ } });
        }
        return handle(req, res).catch(e => send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the PC.' }));
      });
      srv.once('error', e => { error = e.code === 'EADDRINUSE' ? `Port ${port} is in use by another program.` : e.message; server = null; resolve(status()); });
      srv.listen(port, host, () => { server = srv; port = srv.address().port; resolve(status()); });
    })),
    // Stop also ends open connections (an iPhone's stream included): a quit must not leave a socket behind.
    stop: () => queued(() => new Promise(resolve => {
      const srv = server;
      server = null;
      if (!srv) return resolve(status());
      srv.close(() => resolve(status()));
      srv.closeAllConnections();
    })),
    newCode: () => { db.setPref('phoneCode', newCode()); strikes.clear(); return status(); },
  };
}

module.exports = { phoneFiles, createPhoneServer, cleanTrack, PORT };
