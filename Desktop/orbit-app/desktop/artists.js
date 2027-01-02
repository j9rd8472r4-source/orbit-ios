'use strict';
// The moving pictures for the artist page: made once per artist on this PC, in the background, and kept in the data folder (artists\).
// Who does what: this file decides what is made and when, and keeps the files; a hidden page (web/artist-maker.js) makes them; a process of its
// own (artist-eye.js) finds faces and outlines. Both are opened when there is something to make and closed two minutes after the last of it.
// The sound and the words come first: everything runs at the lowest priority on at most two cores, a clip rests while a song starts and waits for
// the lyric listener, and nothing is made ahead on battery. Without the models it does nothing, and the page has the name alone.
const fs = require('fs'), path = require('path'), os = require('os');
const NEED = ['face_detection_yunet_2023mar.onnx', 'rvm_mobilenetv3_fp32.onnx'], SAME = ['face-same.onnx', 'face_recognition_sface_2021dec.onnx'], KEEP = 400e6, AGAIN = 14 * 864e5, VERSION = 1;
const isId = id => /^[A-Za-z0-9_-]{4,64}$/.test(String(id)), web = u => typeof u === 'string' && /^https:\/\//.test(u) && u.length < 2000;

function createArtists({ dataDir, fork, openPage, channel, saving = async () => false, listening = () => false, log = () => {}, idle = 120000, patience = 120000 }) {
  const DIR = path.join(dataDir, 'artists'), EAR = path.join(dataDir, 'ear'), there = f => fs.existsSync(path.join(EAR, 'artist', f));
  const able = () => NEED.every(there) && SAME.some(there) && fs.existsSync(path.join(EAR, 'node_modules', 'onnxruntime-node'));
  let eye = null, page = null, ready = false, n = 0, rest = 0, until = 0; const jobs = new Map(), queue = [];   // n -> job; waiting until the page is there
  const file = (id, kind, ext) => path.join(DIR, `${id}.${kind}.${ext}`);
  const read = (id, kind) => { try { const m = JSON.parse(fs.readFileSync(file(id, kind, 'json'), 'utf8')); return m.v === VERSION ? m : null; } catch { return null; } };
  const had = (id, kind) => { const m = read(id, kind); return m && m.none ? (Date.now() - m.at < AGAIN ? m : null) : m; };   // none: nothing usable was found; tried again after two weeks
  // everything at the lowest priority, but a step above the ordinary while somebody looks at a page that waits for its photo: on battery Windows
  // slows hidden work about ten times at any priority below that, and a photo took longer than 40 s. It is two cores for a few seconds
  function pace() {
    const P = os.constants.priority, now = [...jobs.values()].some(j => j.kind === 'photo' && !j.ahead) ? P.PRIORITY_ABOVE_NORMAL : P.PRIORITY_LOW;
    for (const pid of [() => eye?.pid, () => page?.webContents.getOSProcessId()]) try { const n = pid(); if (n) os.setPriority(n, now); } catch { /* as it is */ }
  }
  function open() {
    clearTimeout(rest); if (page) return; ready = false;
    const c = eye = fork(path.join(__dirname, 'artist-eye.js'), [EAR]); c.on('spawn', () => { if (eye === c) pace(); }); const w = page = openPage(), early = setInterval(() => { if (ready || page !== w) clearInterval(early); else pace(); }, 250);   // the page's own process is only there once it starts to load
    c.on('exit', () => { if (eye === c) { log('artists: the eye closed'); close(); } });
    w.on('closed', () => { if (page === w) { page = null; close(); } }); w.webContents.on('render-process-gone', () => { if (page === w) close(); });
  }
  function close() { clearTimeout(rest); const c = eye, w = page; eye = page = null; ready = false; for (const j of jobs.values()) j.end(null); jobs.clear(); queue.length = 0; if (c) c.kill(); if (w && !w.isDestroyed()) w.destroy(); }
  const mine = e => page && !page.isDestroyed() && e.sender === page.webContents;
  function onReady(e) { if (!mine(e) || ready) return; const { port1, port2 } = channel(); eye.postMessage('port', [port1]); page.webContents.postMessage('maker:port', null, [port2]); ready = true; pace(); for (const m of queue.splice(0)) page.webContents.send('maker:job', m); }
  function make(kind, o) {
    const key = `${o.id}.${kind}`; for (const j of jobs.values()) if (j.key === key) { if (j.ahead && !o.ahead) { j.ahead = false; pace(); } return j.going; } const k = ++n, m = { n: k, kind, id: o.id, name: o.name, art: o.art, more: o.more, photo: !!had(o.id, 'photo') && !had(o.id, 'photo').none }; let end;
    const going = new Promise(r => { end = r; }); jobs.set(k, { key, id: o.id, kind, name: o.name, ahead: !!o.ahead, going, end }); open(); pace(); if (ready) page.webContents.send('maker:job', m); else queue.push(m); return going;
  }
  function onDone(e, k, files, error) {
    const j = mine(e) && jobs.get(k); if (!j) return; jobs.delete(k); pace(); if (!jobs.size) rest = setTimeout(close, idle); let m = null;
    try {
      if (files && files.meta) { fs.mkdirSync(DIR, { recursive: true }); for (const ext of ['webp', 'mp4']) if (files[ext]) { const f = file(j.id, j.kind, ext); fs.writeFileSync(`${f}.new`, files[ext]); fs.renameSync(`${f}.new`, f); } m = { v: VERSION, ...files.meta, at: Date.now() }; } else if (error === 'nothing') m = { v: VERSION, none: true, at: Date.now() };
      if (m) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file(j.id, j.kind, 'json'), JSON.stringify(m)); tidy(); }
    } catch (x) { log(`artists: ${x.message}`); m = null; }
    log(`artists: ${j.name}, ${j.kind}: ${error || `${m?.score} in ${Math.round((m?.took || 0) / 1000)} s`}`); j.end(m);
  }
  // the artists not opened for the longest go first
  function tidy() {
    const by = new Map(); let all = 0; for (const f of fs.readdirSync(DIR)) { const s = fs.statSync(path.join(DIR, f)), id = f.split('.')[0], x = by.get(id) || { at: 0, size: 0, f: [] }; x.at = Math.max(x.at, s.mtimeMs); x.size += s.size; x.f.push(f); by.set(id, x); all += s.size; }
    for (const x of [...by.values()].sort((a, b) => a.at - b.at)) { if (all <= KEEP) break; for (const f of x.f) fs.rmSync(path.join(DIR, f), { force: true }); all -= x.size; }
  }
  const shown = (id, m) => { if (!m || m.none) return null; const t = new Date(); fs.utimes(file(id, m.kind, 'json'), t, t, () => {}); return { ...m, src: `artist/${id}.${m.kind}`, video: m.kind === 'clip' }; };
  return {
    get able() { return able(); },
    get busy() { return jobs.size; },
    /** kind: kept (what is there already, a clip before a photo), photo, clip (made when they aren't there), have (is there nothing left to make?) */
    async ask(kind, o) {
      const id = String(o?.id || ''); if (!isId(id)) return null; const clip = had(id, 'clip'), photo = had(id, 'photo'); if (kind === 'kept') return shown(id, clip) || shown(id, photo); if (kind === 'have') return !!(clip && photo);
      if (kind !== 'photo' && kind !== 'clip') return null; const got = kind === 'clip' ? clip : photo; if (got) return shown(id, got); if (!able() || typeof o.name !== 'string' || !o.name.trim()) return null; if ((kind === 'clip' || o.ahead) && await saving()) return null;   // not remembered: asked again the next time
      return shown(id, await make(kind, { id, ahead: !!o.ahead, name: o.name.trim().slice(0, 120), art: web(o.art) ? o.art : '', more: (Array.isArray(o.more) ? o.more : []).filter(web).slice(0, 5) }));
    },
    file(name) { const m = /^([A-Za-z0-9_-]{4,64})\.(clip|photo)\.(webp|mp4)$/.exec(name); return m ? file(m[1], m[2], m[3]) : null; },
    giveWay(ms = 4000) { until = Date.now() + ms; },   // a song was asked for
    /** Answers when there is room for a little more work on a clip: not while a song starts, the lyric listener works or energy is saved.
     *  After long enough the whole thing closes instead, and the clip is made another time. */
    async calm(e) {
      if (!mine(e)) return; const w = page, t = Date.now(); let save = await saving();
      while (page === w && (save || Date.now() < until || listening())) { if (Date.now() - t > (save ? patience : patience * 5)) { log('artists: no room now, another time'); close(); return; } await new Promise(r => setTimeout(r, 200)); save = await saving(); }
    },
    onReady, onDone, onSay(e, s) { if (mine(e)) log(`artists: ${s}`); }, stop: close,
  };
}
module.exports = { createArtists };
