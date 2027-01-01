'use strict';
// Orbit for iPhone, what the moving pictures react to (the desktop's music-ear.js). The app reads the sound of any song that is on
// the phone (SongEar.swift); a streamed song gets there within moments, because Orbit saves every song you play. song-ear.js finds
// the drums, notes and openings in that, and beat-grid.js the beat. A score of the song from the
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
    now() { if (window.OrbitLab?.get('coverMotion') === 'off') return null; const t = current(); if (!t) return null; ear.live = t.id; const s = songs.get(t.id); return s && (s.file || !s.d || !P.duration || Math.abs(s.d - P.duration) < 3) ? s : null; },
  };
  // For Settings and the player's meters: does it hear the song that is playing?
  ear.says = () => { const t = current(); return !t ? 'Ready' : ear.now() ? 'Yes' : kept().includes(t.id) ? 'Getting this song ready' : 'As soon as this song is saved'; };

  // how many of the downloads are read
  ear.progress = () => { const l = kept(); return l.length ? `${l.filter(id => ready.has(id)).length} of ${l.length} downloads ready` : ''; };

  // A song is read once, and what is found is kept on the phone (IndexedDB, about 0.6 MB a song, the newest 700 and every download):
  // the one you are on first, then the next one, and the other downloads:
  // one after the other while nothing plays, one every 12 s while a downloaded song plays (its sound doesn't need the network). A streamed song is read from the copy Orbit
  // saves of every song you play, so it starts reacting a few seconds in; the next song in the queue is saved ahead (local.js, earFetch).
  const whys = new Map();   // why a download has no reading, for the log
  ear.why = () => kept().filter(id => !ready.has(id)).map(id => `${id}: ${tried.get(id) ? `tried ${tried.get(id)} times, ${whys.get(id) || 'no reason known'}` : 'not tried yet'}`);
  const ready = new Set(), kept = () => { try { return [...offlineIds]; } catch { return []; } };
  const store = new Promise(yes => { try { const q = indexedDB.open('orbit-ear', 1); q.onupgradeneeded = () => q.result.createObjectStore('songs', { keyPath: 'id' }); q.onsuccess = () => yes(q.result); q.onerror = () => yes(null); } catch { yes(null); } });
  const ask = async (mode, f) => { const db = await store; if (!db) return null; return new Promise(yes => { try { const q = f(db.transaction('songs', mode).objectStore('songs')); q.onsuccess = () => yes(q.result); q.onerror = () => yes(null); } catch { yes(null); } }); };
  const listed = ask('readonly', s => s.getAllKeys()).then(ids => (ids || []).forEach(id => ready.add(id)));
  // finding the drums, notes and beat in the numbers, in small steps so the page never stops for it; then the song is there
  const rest = () => new Promise(r => setTimeout(r, 16)), making = new Set();
  async function use(r) {
    if (songs.has(r.id) || making.has(r.id)) return; making.add(r.id);
    try {
      // the length iOS reports for these files can be twice the real one: what was read says how long it is, and it is the very file that plays
      const s = new Song(r.n / 50), step = 1000; s.file = true; for (let f = 0; f < r.n; f += step) { const n = Math.min(step, r.n - f); s.add(f, n, r.b.subarray(f * 24, (f + n) * 24), r.m.subarray(f / 2 * 49, (f + n) / 2 * 49)); await rest(); }
      s.beats(); await rest(); s.force(); await rest(); s.sections();
      if (r.tags) s.tags = r.tags; songs.set(r.id, s); while (songs.size > KEEP) songs.delete(songs.keys().next().value);
    } finally { making.delete(r.id); }
  }
  // a downloaded song's lyrics, saved with it, so they are there at once and without internet (app.js, ensureLyrics)
  // len: the length they were looked up for; old: from before 6.6.1, when the first entry found was taken (only used without internet)
  ear.lyrics = async id => { await listed; if (!ready.has(id)) return null; const r = await ask('readonly', s => s.get(id)); return r && r.ly ? { ly: r.ly, len: r.lyl || 0, old: r.lyv !== 3 } : null; };
  ear.keepLyrics = async (id, ly, len) => { await listed; if (!ly || !ready.has(id)) return; const o = await ask('readonly', s => s.get(id)); if (o) await ask('readwrite', s => s.put({ ...o, ly, lyv: 3, lyl: len || 0 })); };

  // the app reads the song's file in one go, away from the page (SongEar.swift): about a second for a whole song
  async function read(id) {
    const r = await fetch(`ear?id=${encodeURIComponent(id)}`).catch(() => null); if (!r || !r.ok) { whys.set(id, r ? "the phone couldn't read its file" : 'no answer from the app'); return null; }
    const buf = await r.arrayBuffer(), v = new DataView(buf); if (buf.byteLength < 16 || v.getUint32(0) !== 0x4f524245) { whys.set(id, `an answer of ${buf.byteLength} bytes`); return null; }   // "ORBE"
    const n = v.getInt32(12, true), k = 16 + n * 24, z = k + (n >> 1) * 49; if (n < 250 || buf.byteLength < z) { whys.set(id, `only ${(n / 50).toFixed(1)} s of sound in the file`); return null; }
    return { id, d: v.getFloat64(4, true), n, b: new Uint8Array(buf.slice(16, k)), m: new Uint8Array(buf.slice(k, z)) };
  }
  // who plays, as the phone's own recogniser hears it: [[seconds, [[name, how sure], ...]], ...] (SongEar.swift), once a song
  async function band(id) {
    const r = await fetch(`band?id=${encodeURIComponent(id)}`).catch(() => null), l = r && r.ok ? await r.json().catch(() => null) : null; if (!Array.isArray(l)) return;
    const s = songs.get(id); if (s) s.tags = l; const o = await ask('readonly', s => s.get(id)); if (o) { o.tags = l; await ask('readwrite', s => s.put(o)); }
  }
  // over the limit, readings of songs that are no longer on the phone go
  async function tidy() { if (ready.size <= 700) return; const ids = new Set(kept()), out = [...ready].filter(id => !ids.has(id) && !songs.has(id)).slice(0, ready.size - 700); for (const id of out) { ready.delete(id); await ask('readwrite', s => s.delete(id)); } }
  const asked = new Set(), named = new Set();
  let going = false, quiet = performance.now(), last = 0; const tried = new Map();
  async function work() {
    const now = performance.now(), t = current(), busy = P.playing || P.loading; if (busy) quiet = now; if (going || document.hidden) return; going = true;
    try {
      await listed; const ids = new Set(kept()), can = x => x && x.id && ids.has(x.id) && !ready.has(x.id) && (tried.get(x.id) || 0) < 3;
      // the song you are on comes first, and is shown the moment it is known
      if (t && !songs.has(t.id) && ready.has(t.id)) { const r = await ask('readonly', s => s.get(t.id)); if (r) await use(r); else ready.delete(t.id); }
      if (P.loading) return; let next = null; const after = P.queue[P.index + 1], fetchable = x => x && x.id && !ids.has(x.id) && !ready.has(x.id) && !asked.has(x.id);
      // not on the phone: saved now (the song that plays), or ahead (the next one, once this one is known and has played a little)
      if (fetchable(t) && P.playing && songClock() > 1) { asked.add(t.id); call('earFetch', t).catch(() => {}); }
      else if (fetchable(after) && P.playing && songClock() > 8 && (songs.has(t.id) || songClock() > 40)) { asked.add(after.id); call('earFetch', after).catch(() => {}); }
      if (t && songs.has(t.id) && !songs.get(t.id).tags && ids.has(t.id) && !named.has(t.id)) { named.add(t.id); await band(t.id); return; }
      if (can(t)) next = t; else if (now - last > (busy ? 12000 : 400)) { next = [P.queue[P.index + 1]].find(can) || null; if (!next && (now - quiet > 2500 || (P.playing && t && ids.has(t.id) && songs.has(t.id) && songClock() > 15)) && [...ids].some(id => !ready.has(id))) next = (await call('offlineTracks').catch(() => [])).find(can) || null; }
      if (!next) return; last = now; tried.set(next.id, (tried.get(next.id) || 0) + 1);
      const r = await read(next.id); if (!r) return; ready.add(r.id); if (current() && [current().id, (P.queue[P.index + 1] || {}).id].includes(r.id)) await use(r);
      await ask('readwrite', s => s.put(r)); call('earDone', r.id).catch(() => {}); tidy(); ensureLyrics(next).then(ly => ear.keepLyrics(r.id, ly, next.duration)).catch(() => {});
    } finally { going = false; }
  }
  setInterval(() => { work().catch(e => console.error(e)); }, 500); window.addEventListener('orbit-offline', () => { work().catch(() => {}); });
})();
