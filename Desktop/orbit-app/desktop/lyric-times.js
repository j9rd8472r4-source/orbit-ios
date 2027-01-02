// The exact time of every syllable, and the score the moving picture plays: starts desktop/lyric-ear.js when a song plays, hands it the
// sound and the words, and keeps what it finds, two small files per recording in the data folder (lyric-times\ and song-scores\).
// Without the models it does nothing. Times found by an older version are used until a line has been heard again; those of the first version
// were too often wrong and are not used.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const isId = id => /^[A-Za-z0-9_-]{11}$/.test(String(id)), VERSION = 3, SCORE = 1;

function createLyricTimes({ dataDir, fork, onBattery: battery = () => false, saver = null, away = () => false, send, log = () => {}, idle = 1800000 }) {
  const EAR = path.join(dataDir, 'ear'), DIR = path.join(dataDir, 'lyric-times'), SCORES = path.join(dataDir, 'song-scores'), hears = () => (fs.existsSync(path.join(EAR, 'mms-int8.onnx')) || fs.existsSync(path.join(EAR, 'beat-small.onnx'))) && fs.existsSync(path.join(EAR, 'node_modules', 'onnxruntime-node'));
  let child = null, off = false, idleTimer = 0, able = null, nowId = '', told = 0; const wanted = new Map(), scores = new Map();   // id -> { key, done }, and id -> the score as far as it is known
  let saving = false; const onBattery = () => battery() || saving;   // with energy saver on Windows holds the processor back as on battery, plugged in or not
  const enough = s => s.sung || onBattery() || !away();   // heard through the music is good enough until nobody uses the PC (lyric-ear.js, better())
  const file = id => path.join(DIR, `${id}.json`), can = () => !off && (able ??= hears());
  function start() {
    clearTimeout(idleTimer); idleTimer = setTimeout(stop, idle); if (child) return child;
    const c = child = fork(path.join(__dirname, 'lyric-ear.js'), [EAR]);
    c.on('message', m => { if (m.error) { log('lyric-ear: ' + m.error); if (m.fatal) { able = false; stop(); } } else if (m.score) scored(m); else if (m.id) found(m); });
    c.on('exit', () => { if (child === c) { child = null; for (const w of wanted.values()) w.given = false; } });
    return c;
  }
  function stop() { clearTimeout(idleTimer); const c = child; child = null; for (const w of wanted.values()) w.given = false; if (c) c.kill(); }
  function found(m) {
    const w = wanted.get(m.id); if (!w || w.key !== m.key) return;
    w.done = m.all && enough(m);
    // Line by line: what was just heard takes the place of what was kept, and the lines that were not reached this time stay. A kept line that
    // both listeners heard is only replaced by another such one. (A whole song kept by an older version once blocked every better result.)
    const had = read(m.id, m.key), same = !!had && had.v === VERSION, keep = same && had.both && !m.both, over = (a, b) => (keep ? { ...b, ...a } : { ...a, ...b }), full = Object.keys(m.lines).filter(i => m.lines[i].some(Boolean)), pick = o => Object.fromEntries(full.filter(i => o?.[i] != null).map(i => [i, o[i]])), old = had ? { ...had.bv } : {}; if (!keep) for (const i of full) delete old[i];
    const best = { v: VERSION, key: m.key, all: m.all || same && had.all, sung: m.all ? m.sung : same && had.sung, both: m.both || same && had.both, agree: m.agree ?? had?.agree, cuts: m.cuts?.length || !had ? m.cuts : same ? had.cuts : [], lines: over(had?.lines || {}, pick(m.lines)), how: over(had?.how || {}, pick(m.how)), bv: over(old, pick(m.bv)) };
    send({ id: m.id, ...best, spent: m.spent }); write(DIR, m.id, best);
  }
  function write(dir, id, what) { try { const f = path.join(dir, `${id}.json`); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f + '.new', JSON.stringify(what)); fs.renameSync(f + '.new', f); } catch (e) { log('lyric-times: ' + e.message); } }
  // the score: kept while it grows, and on disk. One made with the singer taken out is never replaced by one without
  function score(id) { if (scores.has(id)) return scores.get(id); let s = null; try { s = JSON.parse(fs.readFileSync(path.join(SCORES, `${id}.json`), 'utf8')); if (s.v !== SCORE) s = null; } catch { /* not heard yet */ } scores.set(id, s); while (scores.size > 12) scores.delete(scores.keys().next().value); return s; }
  function scored(m) { const had = score(m.id), s = { v: SCORE, ...m.score }; if (had && had.all && (!s.all || had.sung && !s.sung)) return; scores.set(m.id, s); if (s.all) write(SCORES, m.id, s); send({ id: m.id, score: s }); }
  const beats = () => fs.existsSync(path.join(EAR, 'beat-small.onnx')), settled = id => { if (!beats()) return true; const s = score(id); return !!s && s.all && (!wanted.get(id) || enough(s)); };
  function complete(id) { try { const s = JSON.parse(fs.readFileSync(file(id), 'utf8')); return s.v === VERSION && s.all && enough(s); } catch { return false; } }
  function read(id, key) { try { const s = JSON.parse(fs.readFileSync(file(id), 'utf8')); return s.v <= VERSION && s.v > 1 && s.key === key ? s : null; } catch { return null; } }
  return {
    get able() { return can(); },
    get working() { const w = child && Date.now() - told < 5000 && wanted.get(nowId); return !!w && w.given && !w.done; },   // listening to the song that plays: artists.js waits for it
    set off(v) { off = !!v; if (off) stop(); },
    // the words of a song: gives what is known already, and listens for the rest
    words(id, lines) {
      if (!isId(id) || !Array.isArray(lines) || !lines.length || lines.length > 400) return null;
      const L = lines.map(l => ({ i: l.i | 0, t: +l.t || 0, next: l.next == null ? null : +l.next, words: (l.words || []).slice(0, 80).map(w => String(w).slice(0, 60)) })), back = lines.map(l => (Array.isArray(l.bv) ? { bv: l.bv.slice(0, 40).map(w => String(w).slice(0, 60)), at: l.bv.slice(0, 40).map((_, k) => (Array.isArray(l.at) ? l.at[k] | 0 : 80)) } : null));
      const key = crypto.createHash('sha1').update(JSON.stringify(L)).digest('hex').slice(0, 16), had = read(id, key), final = !!(had && had.v === VERSION && had.all && enough(had));
      const same = wanted.get(id); L.forEach((l, k) => { if (back[k]) Object.assign(l, back[k]); }); if (!same || same.key !== key) { wanted.delete(id); wanted.set(id, { key, L, done: final, given: false }); while (wanted.size > 6) wanted.delete(wanted.keys().next().value); }
      give(id); return had;
    },
    sound(m) { const w = wanted.get(m.id); if (!can() || ((w ? w.done : complete(m.id) || score(m.id)?.words === false) && settled(m.id))) return; give(m.id); start().postMessage({ kind: 'sound', id: m.id, d: m.d, t: m.t, pcm: m.pcm }); },
    wake(id) { if (saver) saver().then(v => { saving = !!v; }, () => {}); if (can() && !(complete(id) && settled(id))) start(); },   // a song that still has to be heard was asked for: the listener takes a moment to open, and this way that is over when its sound comes
    now(id, t) { if (!child || !isId(id)) return; const ms = Date.now(); if (id === nowId && ms - told < 2000) return; nowId = id; told = ms; child.postMessage({ kind: 'now', id, t: +t || 0, battery: !!onBattery(), away: !!away() }); },
    look() { told = 0; if (child && nowId && !away()) child.postMessage({ kind: 'back' }); },   // the window came or went: the listener is told with the next word of where the song is, and when it came back at once
    score: id => (isId(id) ? score(id) : null),
    stop,
  };
  function give(id) { const w = wanted.get(id); if (!w || w.given || w.done || !can()) return; const c = start(); w.given = true; c.postMessage({ kind: 'words', id, key: w.key, lines: w.L }); }
}
module.exports = { createLyricTimes };
