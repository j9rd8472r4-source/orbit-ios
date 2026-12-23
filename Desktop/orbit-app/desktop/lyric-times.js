// The exact time of every syllable: starts desktop/lyric-ear.js when a song with lyrics plays, hands it the sound and the words,
// and keeps what it finds, one small file per recording in the data folder (lyric-times\). Without the models it does nothing.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const isId = id => /^[A-Za-z0-9_-]{11}$/.test(String(id)), VERSION = 1;

function createLyricTimes({ dataDir, fork, onBattery = () => false, send, log = () => {}, idle = 1800000 }) {
  const EAR = path.join(dataDir, 'ear'), DIR = path.join(dataDir, 'lyric-times'), hears = () => fs.existsSync(path.join(EAR, 'mms-int8.onnx')) && fs.existsSync(path.join(EAR, 'node_modules', 'onnxruntime-node'));
  let child = null, off = false, idleTimer = 0, able = null, nowId = '', told = 0; const wanted = new Map();   // id -> { key, done }
  const file = id => path.join(DIR, `${id}.json`), can = () => !off && (able ??= hears());
  function start() {
    clearTimeout(idleTimer); idleTimer = setTimeout(stop, idle); if (child) return child;
    const c = child = fork(path.join(__dirname, 'lyric-ear.js'), [EAR]);
    c.on('message', m => { if (m.error) { log('lyric-ear: ' + m.error); if (m.fatal) { able = false; stop(); } } else if (m.id) found(m); });
    c.on('exit', () => { if (child === c) { child = null; for (const w of wanted.values()) w.given = false; } });
    return c;
  }
  function stop() { clearTimeout(idleTimer); const c = child; child = null; for (const w of wanted.values()) w.given = false; if (c) c.kill(); }
  function found(m) {
    const w = wanted.get(m.id); if (!w || w.key !== m.key) return;
    const best = { v: VERSION, key: m.key, all: m.all, sung: m.sung, off: m.off, lines: m.lines }; w.done = m.all && (m.sung || onBattery());
    send({ id: m.id, ...best, spent: m.spent });
    // a whole song heard without the music in the way is final; a part of one never replaces more than it has
    const had = read(m.id, m.key); if (had && (had.all && !m.all || had.sung && !m.sung && had.all || Object.keys(had.lines).length > Object.keys(m.lines).length)) return;
    try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(file(m.id) + '.new', JSON.stringify(best)); fs.renameSync(file(m.id) + '.new', file(m.id)); } catch (e) { log('lyric-times: ' + e.message); }
  }
  function complete(id) { try { const s = JSON.parse(fs.readFileSync(file(id), 'utf8')); return s.v === VERSION && s.all && (s.sung || onBattery()); } catch { return false; } }
  function read(id, key) { try { const s = JSON.parse(fs.readFileSync(file(id), 'utf8')); return s.v === VERSION && s.key === key ? s : null; } catch { return null; } }
  return {
    get able() { return can(); },
    set off(v) { off = !!v; if (off) stop(); },
    // the words of a song: gives what is known already, and listens for the rest
    words(id, lines) {
      if (!isId(id) || !Array.isArray(lines) || !lines.length || lines.length > 400) return null;
      const L = lines.map(l => ({ i: l.i | 0, t: +l.t || 0, next: l.next == null ? null : +l.next, words: (l.words || []).slice(0, 80).map(w => String(w).slice(0, 60)) }));
      const key = crypto.createHash('sha1').update(JSON.stringify(L)).digest('hex').slice(0, 16), had = read(id, key), final = !!(had && had.all && (had.sung || onBattery()));
      const same = wanted.get(id); if (!same || same.key !== key) { wanted.delete(id); wanted.set(id, { key, L, done: final, given: false }); while (wanted.size > 6) wanted.delete(wanted.keys().next().value); }
      give(id); return had;
    },
    sound(m) { const w = wanted.get(m.id); if (!can() || (w ? w.done : complete(m.id))) return; give(m.id); start().postMessage({ kind: 'sound', id: m.id, d: m.d, t: m.t, pcm: m.pcm }); },
    now(id, t) { if (!child || !isId(id)) return; const ms = Date.now(); if (id === nowId && ms - told < 2000) return; nowId = id; told = ms; child.postMessage({ kind: 'now', id, t: +t || 0, battery: !!onBattery() }); },
    stop,
  };
  function give(id) { const w = wanted.get(id); if (!w || w.given || w.done || !can()) return; const c = start(); w.given = true; c.postMessage({ kind: 'words', id, key: w.key, lines: w.L }); }
}
module.exports = { createLyricTimes };
