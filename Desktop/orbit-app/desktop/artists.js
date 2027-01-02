'use strict';
// The moving pictures for the artist page: made once per artist on this PC, in the background, and kept in the data folder (artists\).
// First comes what Apple has ready (artist-ready.js): that is only fetched, also on battery. The rest of this is for artists it has nothing for.
// Who does what: this file decides what is made and when, and keeps the files; a hidden page (web/artist-maker.js) makes them; a process of its
// own (artist-eye.js) finds faces and outlines. Both are opened when there is something to make and closed two minutes after the last of it.
// The sound and the words come first: everything runs at the lowest priority on at most two cores, a clip rests while a song starts and waits for
// the lyric listener, and nothing is made ahead on battery. Without the models it does nothing, and the page has the name alone.
const fs = require('fs'), path = require('path'), os = require('os');
const NEED = ['face_detection_yunet_2023mar.onnx', 'rvm_mobilenetv3_fp32.onnx'], SAME = ['face-same.onnx', 'face_recognition_sface_2021dec.onnx'], KEEP = 2e9, AGAIN = 14 * 864e5, VERSION = 1, DEEP = 2;   // DEEP: how thoroughly Apple was searched; raised, everybody it had nothing for is asked about once more
const isId = id => /^[A-Za-z0-9_-]{4,64}$/.test(String(id)), web = u => typeof u === 'string' && /^https:\/\//.test(u) && u.length < 2000;

function createArtists({ dataDir, ready: apple = null, fork, openPage, channel, saving = async () => false, saver = saving, metered = async () => false, away = () => false, listening = () => false, log = () => {}, idle = 120000, patience = 600000, look = 5000 }) {
  const DIR = path.join(dataDir, 'artists'), EAR = path.join(dataDir, 'ear'), there = f => fs.existsSync(path.join(EAR, 'artist', f));
  const LOG = path.join(DIR, 'log.txt'), say = log; log = s => { say(s); try { fs.mkdirSync(DIR, { recursive: true }); if (fs.existsSync(LOG) && fs.statSync(LOG).size > 200000) fs.renameSync(LOG, `${LOG}.old`); fs.appendFileSync(LOG, `${new Date().toISOString().slice(0, 19)} ${s}\n`); } catch { /* only on the screen, then */ } };   // what was made, put aside or refused, and why
  const able = () => NEED.every(there) && SAME.some(there) && fs.existsSync(path.join(EAR, 'node_modules', 'onnxruntime-node'));
  let eye = null, page = null, ready = false, n = 0, rest = 0, until = 0; const jobs = new Map(), queue = [];   // n -> job; waiting until the page is there
  let boost = false;
  const file = (id, kind, ext) => path.join(DIR, `${id}.${kind}.${ext}`);
  const read = (id, kind) => { try { const m = JSON.parse(fs.readFileSync(file(id, kind, 'json'), 'utf8')); return m.v === VERSION ? m : null; } catch { return null; } };
  const had = (id, kind) => { const m = read(id, kind); return m && m.none ? (Date.now() - m.at < AGAIN && (kind !== 'ready' || m.deep === DEEP) ? m : null) : m; };   // none: nothing usable was found; tried again after two weeks
  // everything at the lowest priority, but a step above the ordinary while somebody looks at a page that waits for its photo: on battery Windows
  // slows hidden work about ten times at any priority below that, and a photo took longer than 40 s. It is two cores for a few seconds
  function pace() {
    const P = os.constants.priority, now = [...jobs.values()].some(j => j.kind === 'photo' && !j.ahead) || boost ? P.PRIORITY_ABOVE_NORMAL : P.PRIORITY_LOW;
    for (const pid of [() => eye?.pid, () => page?.webContents.getOSProcessId()]) try { const n = pid(); if (n) os.setPriority(n, now); } catch { /* as it is */ }
  }
  let stopped = false;   // put aside, not failed
  function open() {
    clearTimeout(rest); stopped = false; if (page) return; ready = false;
    const c = eye = fork(path.join(__dirname, 'artist-eye.js'), [EAR]); c.on('spawn', () => { if (eye === c) pace(); }); const w = page = openPage(), early = setInterval(() => { if (ready || page !== w) clearInterval(early); else pace(); }, 250);   // the page's own process is only there once it starts to load
    c.on('exit', () => { if (eye === c) { log('artists: the eye closed'); close(); } });
    w.on('closed', () => { if (page === w) { page = null; close(); } }); w.webContents.on('render-process-gone', () => { if (page === w) close(); });
  }
  function close() { clearTimeout(rest); const c = eye, w = page; eye = page = null; ready = boost = false; stopped = true; for (const j of jobs.values()) j.end(null); jobs.clear(); queue.length = 0; if (c) c.kill(); if (w && !w.isDestroyed()) w.destroy(); }
  const mine = e => page && !page.isDestroyed() && e.sender === page.webContents;
  function onReady(e) { if (!mine(e) || ready) return; const { port1, port2 } = channel(); eye.postMessage('port', [port1]); page.webContents.postMessage('maker:port', null, [port2]); ready = true; pace(); for (const m of queue.splice(0)) page.webContents.send('maker:job', m); }
  // the clips of artists that were opened, until they are made: when Orbit is closed first, the next time. They are made on battery too, slowly
  // at the lowest priority while the PC is used and quicker while nobody touches it. With energy saver on only the latter, and put aside at once
  const TODO = path.join(DIR, 'todo.json'), room = async () => (boost = away() && await saving()) || !await saver(); let todo = null, tick = 0; const told = new Map();
  const list = () => { if (!todo) { try { todo = JSON.parse(fs.readFileSync(TODO, 'utf8')).filter(x => isId(x?.id) && typeof x.name === 'string'); } catch { todo = []; } } return todo; };
  const keep = l => { todo = l.slice(-60); try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(TODO, JSON.stringify(todo)); } catch { /* only for now, then */ } };
  function later(o) {
    keep([...list().filter(x => x.id !== o.id), o]); watch(); if (!told.has(o.id)) { let end; const p = new Promise(r => { end = r; }); told.set(o.id, { p, end }); } return told.get(o.id).p;
  }
  function watch() { if (!tick && list().length && able()) { tick = setInterval(next, look); tick.unref?.(); } }
  async function next() {
    if (!list().length) { clearInterval(tick); tick = 0; return; } if (jobs.size || Date.now() < until || listening() || !await room() || jobs.size) return;
    const o = todo[todo.length - 1], got = had(o.id, 'ready'); if (got && !got.none) { keep(todo.filter(x => x !== o)); told.get(o.id)?.end(null); told.delete(o.id); return; } const m = had(o.id, 'clip') || await make('clip', o), t = told.get(o.id); if (!m && !had(o.id, 'clip')) { if (o.failed = (o.failed || 0) + !stopped) keep(o.failed > 2 ? todo.filter(x => x !== o) : [o, ...todo.filter(x => x !== o)]); return; }
    keep(todo.filter(x => x.id !== o.id)); told.delete(o.id); t?.end(had(o.id, 'clip'));
  }
  function make(kind, o) {
    const key = `${o.id}.${kind}`; for (const j of jobs.values()) if (j.key === key) { if (j.ahead && !o.ahead) { j.ahead = false; pace(); } return j.going; } const k = ++n, m = { n: k, kind, id: o.id, name: o.name, art: o.art, more: o.more, photo: !!had(o.id, 'photo') && !had(o.id, 'photo').none }; let end;
    const going = new Promise(r => { end = r; }); jobs.set(k, { key, id: o.id, kind, name: o.name, ahead: !!o.ahead, going, end }); open(); pace(); if (ready) page.webContents.send('maker:job', m); else queue.push(m); return going;
  }
  function onDone(e, k, files, error) {
    const j = mine(e) && jobs.get(k); if (!j) return; jobs.delete(k); pace(); if (!jobs.size) rest = setTimeout(close, idle); let m = null;
    try {
      if (files && files.meta) { fs.mkdirSync(DIR, { recursive: true }); for (const ext of ['webp', 'mp4']) if (files[ext]) { const f = file(j.id, j.kind, ext); fs.writeFileSync(`${f}.new`, files[ext]); fs.renameSync(`${f}.new`, f); } m = { v: VERSION, name: j.name, ...files.meta, at: Date.now() }; } else if (error === 'nothing') m = { v: VERSION, none: true, at: Date.now() };
      if (m) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file(j.id, j.kind, 'json'), JSON.stringify(m)); tidy(); }
    } catch (x) { log(`artists: ${x.message}`); m = null; }
    log(`artists: ${j.name}, ${j.kind}: ${error || `${m?.score} in ${Math.round((m?.took || 0) / 1000)} s`}`); j.end(m);
  }
  // What Apple has ready. Every artist who may be opened gets an opener: the first seconds of their video, light (<id>.open.mp4, 1 to 2 MB), which plays
  // as soon as their page is there. The sharpest version comes in behind it, piece by piece, and is kept whole (<id>.ready.mp4) for the next time.
  // Asked once at a time for each artist; no answer isn't remembered
  const asking = new Map(), once = (k, f) => { if (!asking.has(k)) asking.set(k, f().catch(x => { log(`artists: ${k}: ${x.message}`); return null; }).finally(() => asking.delete(k))); return asking.get(k); };
  const write = async (f, d) => { await fs.promises.mkdir(DIR, { recursive: true }); await fs.promises.writeFile(`${f}.new`, d); await fs.promises.rename(`${f}.new`, f); }, drop = (id, ...l) => { for (const k of l) fs.rmSync(file(id, k, 'mp4'), { force: true }); };
  const sharp = id => fs.existsSync(file(id, 'ready', 'mp4')), opens = id => fs.existsSync(file(id, 'open', 'mp4'));
  // kept by an older version, or for a smaller screen, or by a PC without HEVC: the address is known, so only what to play is asked again. That waits for a
  // moment when nobody looks, as long as there is something that plays
  const fits = (m, o) => { const px = m?.wide || m?.band ? o.px : o.side; return !!m?.plan && !(px > m.plan.px * 1.15 && m.plan.best.w < px) && !!o.hevc === !!m.hevc; };
  const lookUp = (id, name, o) => once(`${id} ready`, async () => {
    const t = Date.now(), was = read(id, 'ready'), old = was && !was.none ? was : null, size = x => Math.max(600, Math.min(7680, x ? +o.px || 1920 : +o.side || 1080)), fresh = old && Date.now() - old.at < AGAIN ? { wide: old.wide, ...(old.band ? { band: true } : {}), list: old.list } : null;
    const r = fresh || await apple.look(name, !!o.calm); if (!r && old?.plan) { await write(file(id, 'ready', 'json'), JSON.stringify({ ...old, at: Date.now() })); return old; }
    const plan = r && await apple.plan(r.list, size(r.wide || r.band), !!o.hevc), m = plan ? { v: VERSION, kind: 'ready', name, ...r, hevc: !!o.hevc, plan, at: Date.now() } : { v: VERSION, none: true, deep: DEEP, at: Date.now() };
    if (old && (!old.plan || old.list !== m.list || old.plan.best.url !== plan?.best.url)) { drop(id, 'ready', 'open'); forget(id); } await write(file(id, 'ready', 'json'), JSON.stringify(m)); log(`artists: ${name}, ready-made: ${plan ? `${r.wide ? 'their video' : 'a moving cover'}, ${plan.best.w} wide` : 'nothing'} in ${Date.now() - t} ms`); return m;
  });
  // pieces on their way, by `<id>.<best|light>.<number>`; each starts with the description, so that it can be played by itself
  const urgent = new Set(), rush = p => { urgent.add(p); p.finally(() => urgent.delete(p)); return p; }, clear = async () => { while (urgent.size) await Promise.all(urgent); };   // somebody may open them any moment: the large downloads stand still meanwhile
  const coming = new Map(), forget = id => { for (const k of coming.keys()) if (k.startsWith(`${id}.`)) coming.delete(k); };
  function bring(id, m, kind, k) {
    const key = `${id}.${kind}.${k}`, s = m.plan[kind]; if (!coming.has(key)) { const l = apple.part(s.url, k ? s.pieces[k].a : 0, s.pieces[k].b, kind === 'best' && (k || m.plan.light) ? clear : null); coming.set(key, l); l.done.catch(x => { if (coming.get(key) === l) coming.delete(key); log(`artists: ${m.name}, piece ${k}: ${x.message}`); if (x.message === 'gone') { fs.rmSync(file(id, 'ready', 'json'), { force: true }); drop(id, 'ready', 'open'); } }); }   // Apple has another one now: looked up again the next time
    return coming.get(key);
  }
  const light = m => (m.plan.light ? 'light' : 'best');
  const opener = (id, m) => (sharp(id) || opens(id) ? Promise.resolve(true) : once(`${id} opener`, async () => { const l = bring(id, m, light(m), 0); await write(file(id, 'open', 'mp4'), await l.done); if (m.plan.light || !asking.has(`${id} video`)) coming.delete(`${id}.${light(m)}.0`); tidy(); return true; }));
  // the sharpest, from the second piece on, since the first is playing by then. Openers go first, then who is
  // open now; those opened before wait for them
  let front = ''; const whole = (id, m) => (sharp(id) ? Promise.resolve(true) : once(`${id} video`, async () => {
    const t = Date.now(), p = m.plan.best.pieces, l = []; for (const k of [...p.keys()].slice(m.plan.light ? 1 : 0).concat(m.plan.light ? 0 : [])) { await clear(); while (front !== id && asking.has(`${front} video`)) await asking.get(`${front} video`); try { l[k] = await bring(id, m, 'best', k).done; } catch (x) { forget(id); throw x; } }
    await write(file(id, 'ready', 'mp4'), Buffer.concat(l)); forget(id); log(`artists: ${m.name}, video: ${((p[p.length - 1].b + 1) / 1e6).toFixed(1)} MB in ${Date.now() - t} ms`); tidy(); return true;
  }));
  /** One piece for the page: { head, size, got, n, more, failed }, from the disk or still coming in. `head`: the description that goes before it. */
  async function piece(name) {
    const x = /^([A-Za-z0-9_-]{4,64})\.(best|light)\.(\d{1,3})$/.exec(name), id = x?.[1], kind = x?.[2], k = +x?.[3], m = x && read(id, 'ready'), s = m?.plan?.[kind], p = s?.pieces[k]; if (!p) return null;
    const from = async (f, a, b) => { const h = await fs.promises.open(f); try { const d = Buffer.alloc(s.head + b - a + 1); await h.read(d, 0, s.head, 0); await h.read(d, s.head, b - a + 1, a); return { got: d, n: d.length, size: d.length }; } finally { await h.close(); } };
    if (kind === 'best' && sharp(id)) return from(file(id, 'ready', 'mp4'), p.a, p.b); if (k === 0 && kind === light(m) && opens(id)) return from(file(id, 'open', 'mp4'), p.a, p.b);
    const l = bring(id, m, kind, k); if (kind === 'light' && k) l.done.then(() => coming.delete(name), () => {}); if (!k) return l; let first = coming.get(`${id}.head.${kind}`); if (!first) coming.set(`${id}.head.${kind}`, first = apple.part(s.url, 0, s.head - 1)); return { live: l, head: await first.done };
  }
  // when it is full the sharp versions go first, of the artists not opened for the longest, then the rest of them
  function tidy() {
    const by = new Map(); let all = 0; for (const f of fs.readdirSync(DIR)) { if (!/\.(clip|photo|ready|open)\./.test(f)) continue; const s = fs.statSync(path.join(DIR, f)), id = f.split('.')[0], x = by.get(id) || { at: 0, f: [] }; x.at = Math.max(x.at, s.mtimeMs); x.f.push([f, s.size]); by.set(id, x); all += s.size; }
    const l = [...by.values()].sort((a, b) => a.at - b.at); for (const big of [true, false]) for (const x of l) for (const [f, size] of x.f) { if (all <= KEEP) return; if (big !== f.endsWith('.ready.mp4')) continue; fs.rmSync(path.join(DIR, f), { force: true }); all -= size; }
  }
  const shown = (id, m) => { if (!m || m.none) return null; const t = new Date(); fs.utimes(file(id, m.kind, 'json'), t, t, () => {}); return { ...m, src: `artist/${id}.${m.kind}`, full: m.kind === 'ready' && sharp(id), video: m.kind !== 'photo' }; };
  return {
    get able() { return able(); },
    get busy() { return jobs.size; },
    /** kind: kept (what is there already: their video, a clip, a moving cover, a photo; `unsure` while Apple wasn't asked yet), ready (what Apple has:
     *  known at once or looked up; `px` and `hevc` say what the screen can show; `ahead`: answers when the opener is kept, `whole`: when all of it is),
     *  photo, clip (made when they aren't there), have (is there nothing left to make?) */
    async ask(kind, o) {
      const id = String(o?.id || ''); if (!isId(id)) return null; const clip = had(id, 'clip'), photo = had(id, 'photo'); const r = apple && had(id, 'ready'), first = r && (r.none || r.plan) ? r : null, name = typeof o.name === 'string' ? o.name.trim().slice(0, 120) : '';
      if (kind === 'kept') { const m = shown(id, first) || shown(id, clip) || shown(id, photo);   // whatever Apple has goes before anything made here
        return m && { ...m, unsure: !!apple && !first }; } if (kind === 'have') return !!first && !first.none || !!(first || !apple) && !!(clip && photo);
      if (kind === 'ready') {
        if (!apple || first?.none || (o.ahead && await metered())) return null; if (o.calm) while (asking.has(`${front} video`)) await asking.get(`${front} video`); let m = first; if (!(m && (o.hevc || !m.hevc) && !o.ahead) && !fits(m, o)) m = name ? await (o.calm ? lookUp(id, name, o) : rush(lookUp(id, name, o))) : null; if (!m || m.none) return null; const going = o.calm ? opener(id, m) : rush(opener(id, m)); if (!o.ahead && !o.hint) { front = id; whole(id, m); } else if (o.ahead) await (o.whole ? going.then(() => whole(id, m)) : going);
        if (first && !m.wide && name && Date.now() - m.at > AGAIN) lookUp(id, name, o); return shown(id, m);   // a cover now, their own video perhaps later
      }
      if (kind !== 'photo' && kind !== 'clip') return null; const got = kind === 'clip' ? clip : photo; if (got) return shown(id, got); if (!able() || typeof o.name !== 'string' || !o.name.trim()) return null; if (o.ahead && await saving()) return null;   // not remembered: asked again the next time
      if (kind === 'clip' && !o.ahead) return shown(id, await later({ id, name: o.name.trim().slice(0, 120), art: web(o.art) ? o.art : '', more: (Array.isArray(o.more) ? o.more : []).filter(web).slice(0, 5) }));
      return shown(id, await make(kind, { id, ahead: !!o.ahead, name: o.name.trim().slice(0, 120), art: web(o.art) ? o.art : '', more: (Array.isArray(o.more) ? o.more : []).filter(web).slice(0, 5) }));
    },
    file(name) { const m = /^([A-Za-z0-9_-]{4,64})\.(clip|photo)\.(webp|mp4)$/.exec(name); return m ? file(m[1], m[2], m[3]) : null; },
    piece,
    giveWay(ms = 4000) { until = Date.now() + ms; },   // a song was asked for
    /** Answers when there is room for a little more work on a clip: not while a song starts, the lyric listener works, or somebody uses a PC that saves
     *  energy. After long enough the whole thing closes instead, and the clip is made another time. */
    async calm(e) {
      if (!mine(e)) return; const w = page, t = Date.now(), was = boost;
      while (page === w && (!await room() || Date.now() < until || listening())) { if (was && !boost) pace(); if (Date.now() - t > patience) { log('artists: no room now, another time'); close(); return; } await new Promise(r => setTimeout(r, 250)); }
      if (page === w && was !== boost) pace();
    },
    watch, log: s => log(s),
    onReady, onDone, onSay(e, s) { if (mine(e)) log(`artists: ${s}`); }, stop() { clearInterval(tick); tick = 0; close(); },
  };
}
module.exports = { createArtists };
