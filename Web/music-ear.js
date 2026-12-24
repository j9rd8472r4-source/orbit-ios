'use strict';
// Orbit for iPhone, what the moving pictures react to (the desktop's music-ear.js). A song's sound is measured before it is heard
// (ear-measure.js), for downloaded songs only; song-ear.js finds the drums, notes and openings in that, and beat-grid.js the beat. A score of the song from the
// laptop (its beat, the singer's loudness and pitch) can be handed to ear.score and then takes over; the phone doesn't get one yet.
// window.OrbitEar.now() is the song that is playing, or null when nothing is known about it. Everything stays in memory.
//
// drive(t) is all a picture needs. Each part of the music has one job, and always the same one:
//   pulse  the beat     steady motion that arrives on it        open   the section   the whole scene opens or closes
//   low    kick, bass   weight: push, swell, sink               snare  the snare     a short, sharp accent
//   voice  the singer   the one thing the eye follows, brighter when louder; pitch: 0 low to 1 high
//   warm   the chords   slow drift of colour, -1 to 1           step   bars gone by, moving mostly on the first beat
// No more than three parts lead at a time (lead), and the song's force decides how: a calm song swells slowly, a hard one hits and is
// gone. Everything is worked out from the place in the song, so a skip or a pause can never leave the picture out of step.
(() => {
  const KEEP = 12, Song = window.OrbitSong, songs = new Map(), clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), codes = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const G = window.OrbitGrid, mixN = (a, b, k) => a + (b - a) * k, bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  // t: now, at: the moment, wind: seconds of gathering before it, fall: seconds to fade after it
  const hit = (t, at, wind, fall) => (t < at - wind ? 0 : t < at ? ((t - at + wind) / wind) ** 2 : Math.exp(-(t - at) / fall));

  Object.assign(Song.prototype, {
    // what the listening process found
    take(S) {
      this.score = S; this.grid = S.beats?.length > 8 ? S.beats : null; this.settled = !!S.all; this.both = this.slow = null; if (this.grid) this.gridSure = 1; this.sung = null;
      if (S.kicks) { const inside = t => S.clean.some(([a, b]) => t >= a && t < b), pick = (mine, theirs, make) => mine.filter(e => !e.clean && !inside(e.t)).concat(theirs.map(make)).sort((x, y) => x.t - y.t); this.pure = () => { this.kicks = pick(this.kicks, S.kicks, ([t, v]) => ({ t, v, clean: 1 })); this.snares = pick(this.snares, S.snares, ([t, v]) => ({ t, v, clean: 1 })); this.notes = pick(this.notes, S.notes, ([t, n, v]) => ({ t, n, v, clean: 1 })); }; this.pure(); }
      if (S.voice) { const v = bytes(S.voice), p = bytes(S.pitch), loud = [...v].filter(x => x > 90).sort((a, b) => a - b), top = loud[loud.length * .95 | 0] || 200, notes = [...p].filter(x => x).sort((a, b) => a - b), lo = notes[notes.length * .05 | 0] || 90, hi = Math.max(lo + 14, notes[notes.length * .95 | 0] || 130); let last = .4;
        const loudness = Float32Array.from(v, x => clamp((x - top + 84) / 84) ** 1.3), high = Float32Array.from(p, x => (last = x ? clamp((x - lo) / (hi - lo)) : last)); this.sung = { rate: S.rate, loud: smooth(loudness, 1), high: smooth(high, 3) }; }
      this.version++; this.plan = null;
    },
    // the beat, worked out here from how sharply the bands jump, until there is something better. Again every few seconds of new music
    beats() {
      if (this.grid && this.settled) return this.grid; const n = this.has.length; let end = n; while (end && !this.has[end - 1]) end--;
      // it takes a while, so not at every new piece: again when there is a third more
      if (end < 400 || end < (this.ownAt || 0) * 1.33 && !(end === n && this.ownAt < n)) { if (!this.grid) return this.own || null; if (this.both) return this.both; const a = this.grid[0][0] - .3, z = this.grid[this.grid.length - 1][0] + .3; return (this.both = [...(this.own || []).filter(b => b[0] < a), ...this.grid, ...(this.own || []).filter(b => b[0] > z)]); } this.ownAt = end; this.both = this.slow = null;
      const env = new Float32Array(end), lows = new Float32Array(end); for (let i = 2; i < end; i++) if (this.has[i] && this.has[i - 2]) { let u = 0, l = 0; for (let k = 0; k < 24; k++) { const d = Math.max(0, this.at(i, k) - this.at(i - 2, k)); u += d * (k < 4 ? 2 : 1); if (k < 4) l += d; } env[i] = u; lows[i] = l; }
      const { beats, sure } = G.track(env); if (!this.grid) this.gridSure = sure; const at = t => { const c = Math.round(t * 50); let m = 0; for (let j = c - 2; j <= c + 2; j++) m = Math.max(m, lows[j] || 0); return m; }, top = [...beats.map(at)].sort((a, b) => a - b)[beats.length * .9 | 0] || 1; this.own = sure > .3 ? G.bars(beats, i => clamp(at(beats[i]) / top) * .6) : null; return this.beats();
    },
    // where the scene changes: the openings, moved to the first beat of the bar they belong to, the biggest four of them full size
    sections() {
      if (this.plan?.of === this.version) return this.plan; const g = this.beats(), L = this.drops.map(e => ({ t: G.nearest(g, e.t, 1.1, true) ?? e.t, v: e.v })); for (const t of this.choruses || []) { const at = G.nearest(g, t, 1.4, true) ?? t, had = L.find(e => Math.abs(e.t - at) < 6); if (had) had.v = Math.min(1, had.v + .25); else L.push({ t: at, v: .5, soft: true }); }
      const big = [...L].sort((a, b) => b.v - a.v).slice(0, 4); L.sort((a, b) => a.t - b.t).forEach(e => { e.big = big.includes(e); }); return (this.plan = { of: this.version, list: L, lead: new Map() });
    },
    // the chorus is what comes back: the first line of every stretch of two lines or more that is sung again later
    words(M) {
      if (this.wordsOf === M && this.wordsAt === M.version) return; this.wordsOf = M; this.wordsAt = M.version; const K = M.lines.map(l => l.text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '')), n = K.length, seen = new Map(); K.forEach((k, i) => { if (i + 1 < n && k.length > 5) { const id = `${k}|${K[i + 1]}`; seen.set(id, [...(seen.get(id) || []), i]); } });
      const again = K.map((k, i) => (seen.get(`${k}|${K[i + 1]}`)?.length || 0) > 1), out = []; for (let i = 0; i < n; i++) if (again[i] && !again[i - 1]) { let z = i; while (again[z + 1]) z++; if (z - i >= 1 || M.lines[i + 1]?.t - M.lines[i].t > 4) out.push(M.lines[i].t); } this.choruses = out; this.version++;
    },
    // how much each part stands out in the bar around t against the rest of the song; the three that do most lead, the others step back
    lead(t, F) {
      const plan = this.sections(), g = this.beats(), j = Math.floor(t / 2); if (plan.lead.has(j)) return plan.lead.get(j); const a = j * 2 - 1, b = a + 4, count = k => this.between(k, a, b).reduce((s, e) => s + e.v, 0), mean = f => { let s = 0; for (let q = a; q < b; q += .2) s += f(q); return s / 20; }, voice = this.sung ? mean(q => this.singer(q).loud) : 0;
      const P = [['pulse', g ? .45 + .35 * this.gridSure * (1 - Math.abs(F - .5)) : 0], ['low', clamp(count('kicks') / 5) * .6 + mean(q => this.bass(q)) * .5 - (F < .35 ? .35 : 0)], ['voice', voice * 1.1 + (F < .4 ? .25 : 0)], ['snare', clamp(count('snares') / 4) * .75 * (.4 + F) - (F < .35 ? .4 : 0)], ['notes', clamp(count('notes') / 9) * .7 * (1 - .8 * voice)]].sort((x, y) => y[1] - x[1]);
      const r = { pulse: .25, low: .25, voice: .4, snare: .15, notes: .15 }; P.slice(0, 3).forEach(([k, v]) => { if (v > .12) r[k] = 1; }); if (plan.lead.size > 400) plan.lead.clear(); plan.lead.set(j, r); return r;
    },
    // a calm song counted fast moves on every other beat
    pace(calm) { const g = this.beats(); if (!g || calm < .6) return g; if (this.slow?.of !== g) { const iv = []; for (let i = 1; i < g.length; i++) iv.push(g[i][0] - g[i - 1][0]); this.slow = { of: g, g: G.median(iv) < .56 && g.some(b => b[1] === 4) ? g.filter(b => b[1] & 1) : g }; } return this.slow.g; },
    openings(a, b) { return this.sections().list.filter(e => e.t > a && e.t <= b); },
    singer(t) { const s = this.sung; if (!s) return { loud: 0, high: .4 }; const x = clamp(t * s.rate, 0, s.loud.length - 1.001), i = x | 0, k = x - i; return { loud: mixN(s.loud[i], s.loud[i + 1] ?? 0, k), high: mixN(s.high[i], s.high[i + 1] ?? 0, k) }; },
    // the strongest of the hits around t
    peak(kind, t, wind, fall) { let m = 0; for (const e of this.between(kind, t - fall * 4, t + wind)) m = Math.max(m, e.v * hit(t, e.t, wind, fall)); return m; },
    drive(t, F = .5) {
      const calm = 1 - clamp((F - .2) / .45), wind = mixN(.06, .6, calm), fall = mixN(.12, 1.5, calm), g = this.pace(calm), at = G.place(g, t), A = this.lead(t - 1, F), B = this.lead(t + 1, F), u = (t - 1) / 2 % 1, w = k => mixN(A[k], B[k], clamp(u < 0 ? u + 1 : u)), d = { force: F, calm, lead: Object.fromEntries(Object.keys(A).map(k => [k, w(k)])) };
      d.pulse = 0; d.beat = at; d.step = 0; if (at) { const n = g[at.i + 1][0], p = g[at.i][0], win = Math.min(wind, at.len * .5), fa = Math.min(fall, at.len * .45); d.pulse = Math.max(hit(t, p, win, fa) * (g[at.i][1] === 1 ? 1 : .72), hit(t, n, win, fa) * (g[at.i + 1][1] === 1 ? 1 : .72)) * w('pulse') * mixN(1, .5, calm); const b = at.bar; d.step = b < .35 ? 1 - (1 - b / .35) ** 3 : 1; }
      const kick = this.peak('kicks', t, Math.min(wind, .12), Math.min(fall, .35)), bass = this.bass(t); d.low = clamp(kick * mixN(1, .22, calm) + bass * mixN(.22, .4, calm)) * w('low'); d.kick = kick * w('low') * (1 - calm); d.snare = this.flash(t) * w('snare') * (1 - calm) ** .7;
      const s = this.singer(t); d.voice = s.loud * w('voice'); d.pitch = s.high; d.sings = !!this.sung;
      // the scene opens a moment before the section does, and lands on its first beat
      let open = this.lift(t); for (const e of this.sections().list) { const q = t - e.t; if (q > -1.2 && q < 6) open = Math.max(open, q < 0 ? (1 + q / 1.2) ** 3 * e.v * .8 : e.v * (1 - q / 6)); } d.open = clamp(open);
      let hi = 0, lo = 0; if (this.has[Math.round(t * 50)]) for (let q = -2; q <= 2; q += .5) { hi += this.band(t + q, .62); lo += this.band(t + q, .25); } d.warm = clamp((lo - hi) / 5, -1, 1); return d;
    },
    // snares as light: never more than three bright flashes in a second, whatever the drummer does
    flash(t) { let last = -9, m = 0; for (const e of this.between('snares', t - 1.2, t)) { if (e.t - last < .34) continue; last = e.t; m = Math.max(m, e.v * hit(t, e.t, .04, .12)); } return m; },
  });
  const smooth = (a, r) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) { s += a[j]; n++; } o[i] = s / n; } return o; };
  const early = new Map();   // scores that came before the song's own sound did

  const ear = window.OrbitEar = {
    live: null, Song,
    // how hard the picture may hit right now, gliding from one value to the next; in between when the song hasn't been heard
    force() { const s = ear.now(), t = performance.now(), dt = Math.min(1, (t - (ear.fAt || t)) / 1000), to = s ? s.power(songClock()) : .35; if (ear.fId !== ear.live) { ear.fId = ear.live; ear.f = to; } ear.fAt = t; ear.f += (to - ear.f) * Math.min(1, dt / 1.5); return ear.f; },
    hear(m) { let s = songs.get(m.id); if (!s) s = new Song(m.d); songs.delete(m.id); songs.set(m.id, s); while (songs.size > KEEP) songs.delete(songs.keys().next().value); s.add(m.f, m.n, codes(m.b), codes(m.m)); s.pure?.(); if (!s.d) s.d = m.d; if (!s.score && early.has(m.id)) { s.take(early.get(m.id)); early.delete(m.id); } },
    score(m) { const s = songs.get(m.id); if (s) s.take(m.score); else { early.set(m.id, m.score); while (early.size > 4) early.delete(early.keys().next().value); } },
    // what moves the picture right now, or null
    drive(t) { const s = ear.now(); return s ? s.drive(t, ear.force()) : null; },
    song: id => songs.get(id) || null,
    now() { if (window.OrbitLab?.get('coverMotion') === 'off') return null; const t = current(); if (!t) return null; ear.live = t.id; const s = songs.get(t.id); return s && (!s.d || !P.duration || Math.abs(s.d - P.duration) < 3) ? s : null; },
  };
  // For Settings: does it hear the song that is playing, and how many downloaded songs are ready?
  ear.says = () => { const ids = kept(), n = ids.filter(id => ready.has(id)).length; return !current() ? (ids.length ? `${n} of ${ids.length} downloads ready` : 'Downloaded songs only') : ear.now() ? 'Yes' : ids.includes(current().id) ? 'Not yet: getting this song ready while nothing plays' : 'Downloaded songs only'; };
  window.orbitMusic = m => { if (m.event === 'ear') return; try { ear.hear(m); } catch (e) { console.error(e); } };

  // Downloaded songs are listened to once, while nothing plays, and what is found is kept on the phone (IndexedDB, about 0.6 MB a
  // song). Playing one then only reads that. Nothing ever listens while a song plays: on a real iPhone the sound paused.
  const ready = new Set(), kept = () => { try { return [...offlineIds]; } catch { return []; } };
  const store = new Promise(yes => { try { const q = indexedDB.open('orbit-ear', 1); q.onupgradeneeded = () => q.result.createObjectStore('songs', { keyPath: 'id' }); q.onsuccess = () => yes(q.result); q.onerror = () => yes(null); } catch { yes(null); } });
  const ask = async (mode, f) => { const db = await store; if (!db) return null; return new Promise(yes => { try { const q = f(db.transaction('songs', mode).objectStore('songs')); q.onsuccess = () => yes(q.result); q.onerror = () => yes(null); } catch { yes(null); } }); };
  const listed = ask('readonly', s => s.getAllKeys()).then(ids => (ids || []).forEach(id => ready.add(id)));
  function use(r) { let s = songs.get(r.id); if (s) return; s = new Song(0); songs.set(r.id, s); while (songs.size > KEEP) songs.delete(songs.keys().next().value); s.add(0, r.n, r.b, r.m); }
  // a downloaded song's lyrics, saved with it, so they are there at once and without internet (app.js, ensureLyrics)
  ear.lyrics = async id => { await listed; if (!ready.has(id)) return null; const r = await ask('readonly', s => s.get(id)); return r && r.ly || null; };

  // the measuring itself: in a worker, or here in small steps when the phone has no worker for us
  let job = null, worker = null; const todo = [], here = window.OrbitMeasure(r => got(r));
  function got(r) { if (!job || r.id !== job.id) return; const end = r.f + r.n; if (end > job.cap) return; job.b.set(codes(r.b), r.f * 24); job.m.set(codes(r.m), r.f / 2 * 49); job.have += r.n; job.n = Math.max(job.n, end); }
  try { const w = new Worker('ear-worker.js'); w.onmessage = e => { if (e.data.up) worker = w; else if (e.data.done) { if (job && e.data.done === job.key) job.left--; } else got(e.data); }; w.onerror = () => { worker = null; }; } catch { /* no worker */ }
  let key = 0;
  // the app hands over a song's sound in 2.5 second pieces (SongEar.swift)
  window.orbitSound = m => {
    try {
      if (!job || m.id !== job.id) return; if (P.playing || P.loading || document.hidden) { tried.delete(job.id); job = null; todo.length = 0; return; }   // you pressed play: later
      job.at = performance.now(); const raw = codes(atob(m.pcm)), x = new Float32Array(raw.length >> 1); for (let i = 0; i < x.length; i++) { const v = raw[2 * i] | raw[2 * i + 1] << 8; x[i] = (v > 32767 ? v - 65536 : v) / 32768; }
      job.end = m.t + x.length / 22050; job.left++; const p = { id: m.id, d: m.d, t: m.t, x, k: job.key }; if (worker) worker.postMessage(p, [x.buffer]); else todo.push(p);
    } catch (e) { console.error(e); }
  };
  setInterval(() => { const p = todo.shift(); if (!p || !job || p.k !== job.key) return; if (!job.hold || !p.t) job.hold = { id: p.id, dur: p.d, hold: null, t0: 0 }; here(job.hold, p.t, p.x); job.left--; }, 250);

  let quiet = performance.now(), tried = new Map(), shown = '';
  setInterval(async () => {
    const now = performance.now(), t = current(), busy = P.playing || P.loading || document.hidden; if (busy) quiet = now;
    if (t && t.id !== shown) { shown = t.id; await listed; if (!songs.has(t.id) && ready.has(t.id)) { const r = await ask('readonly', s => s.get(t.id)); if (r) use(r); } }
    if (job) {
      if (now - job.at < 2500 || (job.left > 0 && now - job.at < 90000)) return; const j = job; job = null; todo.length = 0;
      if (j.end > 5 && j.have > j.end * 50 * .95) { const r = { id: j.id, n: j.n, b: j.b.slice(0, j.n * 24), m: j.m.slice(0, (j.n >> 1) * 49) }; await ask('readwrite', s => s.put(r)); ready.add(j.id); if (current() && current().id === j.id) use(r); const ly = await ensureLyrics(j.track).catch(() => null); if (ly) { r.ly = ly; await ask('readwrite', s => s.put(r)); } }
      return;
    }
    if (busy || now - quiet < 2500) return; await listed; if (job) return;
    const ids = kept(), open = x => x && ids.includes(x.id) && !ready.has(x.id) && (tried.get(x.id) || 0) < 3; if (!ids.some(id => !ready.has(id))) return;
    const track = open(t) ? t : (await call('offlineTracks').catch(() => [])).find(open), next = track && track.id; if (!next || job || P.playing || P.loading) return;
    tried.set(next, (tried.get(next) || 0) + 1); const cap = 50 * 60 * 15; job = { id: next, track, key: ++key, b: new Uint8Array(cap * 24), m: new Uint8Array(cap / 2 * 49), cap, have: 0, n: 0, end: 0, left: 0, at: now }; send('listen', { id: next });
  }, 500);
})();
