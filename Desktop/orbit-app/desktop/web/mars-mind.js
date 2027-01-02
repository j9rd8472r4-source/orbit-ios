'use strict';
// MARS, Orbit's DJ: what he plays and when. No page and no drawing in here (mars-term.js has those), so it is tested with plain Node and the
// same file is used on the iPhone.
//   Start: one line, then a set of four songs that belong together, then a line and the next set, for as long as you listen.
//   "New set" starts the next set now. Two skips in a row do the same. Playing anything else ends it.
// The sets go into Orbit's own queue, and the next one is already in it while this one plays. So songs follow each other without a gap, also
// with the window closed or the phone locked, and nothing here has to run for the music to go on.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.OrbitMarsMind = make(); })(this, () => {
  const DAY = 864e5, SIZE = 4;
  const KINDS = {   // e: how lively he is, 0 to 1
    repeat: { name: 'on repeat', e: .75 }, new: { name: 'new to you', e: .55 }, loud: { name: 'loud', e: 1 }, back: { name: 'throwbacks', e: .6 }, slow: { name: 'slow ones', e: .3 },
  };
  const ORDER = ['repeat', 'new', 'loud', 'back', 'slow'], MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const LOUD = /hip.?hop|rap|trap|drill|metal|punk|rock|dance|electro|house|techno|dubstep|edm|drum|hardcore|grunge/i, SLOW = /r&b|soul|singer|songwriter|folk|acoustic|ambient|classical|jazz|chill|blues|piano|easy listening|new age/i;
  const XMAS = /christmas|xmas|santa|jingle|mistletoe|snowman|sleigh|silent night|holy night|winter wonderland|feliz navidad|weihnacht|reindeer/i;   // only in December
  const first = t => String((t.artists || [])[0]?.name || '').toLowerCase();
  const work = t => `${String(t.title || '').toLowerCase().replace(/\s*[([].*$/, '').replace(/\s+-\s.*$/, '').trim()}|${first(t)}`;
  const mixUp = (a, rnd) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const some = (list, top, rnd) => [...mixUp(list.slice(0, top), rnd), ...list.slice(top)];   // the best ones, in another order each time

  // Every song you played for real, with how often and when. Plays he started himself don't count, or he would only hear his own taste.
  function tally(history, his = [], now = Date.now()) {
    const own = new Map(); for (const [id, at] of his) { if (!own.has(id)) own.set(id, []); own.get(id).push(at); }
    const by = new Map();
    for (const h of history) {
      const t = h && h.t; if (!t || !t.id || (h.listened != null && h.listened < 30e3)) continue; if (own.get(t.id)?.some(at => Math.abs(at - h.at) < 6e5)) continue;
      let p = by.get(t.id); if (!p) by.set(t.id, p = { t, n: 0, week: 0, month: 0, old: 0, last: 0, when: {} });
      const ago = now - h.at, d = new Date(h.at), m = d.getFullYear() * 12 + d.getMonth(); p.t = t; p.n++; if (ago < 7 * DAY) p.week++; if (ago < 30 * DAY) p.month++; else p.old++; p.last = Math.max(p.last, h.at); p.when[m] = (p.when[m] || 0) + 1;
    }
    return by;
  }

  // One set, or null when your library has nothing for it. lib: { history, likes, playlists }. o.used: what he has already played.
  // o.fresh(seed): songs by artists you never played, from that song's radio. o.near(seed): that radio. o.feel(track): 'loud', 'slow' or ''.
  async function pick(kind, lib, o) {
    const { now = Date.now(), used = new Set(), his = [], rnd = Math.random, feel = async () => '', fresh = async () => [], near = async () => [] } = o, by = tally(lib.history, his, now), plays = [...by.values()], works = new Set();
    const usable = t => t && t.id && t.title && !used.has(t.id) && (new Date(now).getMonth() === 11 || !XMAS.test(`${t.title} ${t.album || ''}`)), lately = id => { const p = by.get(id); return p && now - p.last < 36e5; };
    const take = (list, n = SIZE, each = 1) => { const out = [], who = {}; works.clear(); for (const t of list) { if (out.length >= n) break; const a = first(t), w = work(t); if (!usable(t) || lately(t.id) || works.has(w) || (who[a] || 0) >= each) continue; who[a] = (who[a] || 0) + 1; works.add(w); out.push(t); } return out; };
    const four = list => { let out = []; for (const each of [1, 2, 9]) { out = take(list, SIZE, each); if (out.length === SIZE) break; } return out; };
    const songs = l => l.map(p => p.t), set = (tracks, line) => (tracks.length >= 3 ? { kind, name: KINDS[kind].name, e: KINDS[kind].e, tracks, line } : null);
    const liked = lib.likes.map(l => l.t), saved = [...new Map([...liked, ...lib.playlists.flatMap(p => p.tracks || [])].filter(Boolean).map(t => [t.id, t])).values()];
    if (kind === 'repeat') {
      const top = (k, min) => songs(some(plays.filter(p => p[k] >= min).sort((a, b) => b[k] - a[k]), 10, rnd));
      return set(four(top('week', 2)), 'you had these on repeat all week.') || set(four(top('month', 2)), 'you keep coming back to these this month.')
        || set(four(top('n', 2)), 'the ones you play the most.') || set(four(mixUp(liked, rnd)), 'all songs you liked.') || set(four(songs(plays.sort((a, b) => b.last - a.last))), 'some you played lately.') || set(four(mixUp(saved, rnd)), 'straight out of your playlists.');
    }
    if (kind === 'back') {
      // the month you wore them out, when there is one; otherwise songs you left alone for a while
      const old = plays.filter(p => p.n >= 2 && now - p.last > 30 * DAY), months = {}; for (const p of old) { const [m, n] = Object.entries(p.when).sort((a, b) => b[1] - a[1])[0]; if (n >= 2) (months[m] = months[m] || []).push(p); }
      const big = Object.entries(months).filter(([, l]) => l.filter(p => usable(p.t)).length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 3); const [m, l] = big[Math.floor(rnd() * big.length)] || [];
      if (l) { const y = Math.floor(m / 12), was = set(four(songs(l.sort((a, b) => b.n - a.n))), `back to ${MONTHS[m % 12]}${new Date(now).getFullYear() * 12 + new Date(now).getMonth() - m < 11 ? '' : ` ${y}`}. you wore these out.`); if (was) return was; }
      const long = four(songs(some(plays.filter(p => p.n >= 2 && now - p.last > 14 * DAY).sort((a, b) => b.n - a.n), 12, rnd)));
      return set(long, `you have not played these in ${Math.max(2, Math.floor(Math.min(...long.map(t => now - by.get(t.id).last)) / (7 * DAY)))} weeks.`);
    }
    if (kind === 'new') {
      const seeds = mixUp(songs(plays.slice().sort((a, b) => b.month - a.month || b.n - a.n)).filter(usable).slice(0, 8), rnd).concat(mixUp(liked.filter(usable), rnd)).slice(0, 3);
      for (const s of seeds) { const l = (await fresh(s).catch(() => [])).filter(t => !by.has(t.id)), got = four([...l.filter(t => t.kind !== 'video'), ...l.filter(t => t.kind === 'video')]); if (got.length === SIZE) return { ...set(got, `you have never played these. they go with ${String(s.artists?.[0]?.name || s.title).toLowerCase()}.`), seed: s.title }; }
      return set(four(mixUp(saved.filter(t => !by.has(t.id)), rnd)), 'you saved these and never played them.');
    }
    // loud or slow: your own songs with that feel, then what is close to one of them
    const pool = take([...songs(some(plays.sort((a, b) => b.n - a.n), 30, rnd)), ...mixUp(saved, rnd)], 24, 3), hit = [];
    for (let i = 0; i < pool.length && hit.length < SIZE + 2; i += 6) { const f = await Promise.all(pool.slice(i, i + 6).map(t => feel(t).catch(() => ''))); f.forEach((v, k) => v === kind && hit.push(pool[i + k])); }
    let got = four(hit); if (got.length && got.length < SIZE) got = four([...got, ...(await near(got[0]).catch(() => []))]);
    const h = new Date(now).getHours(); return set(got, kind === 'loud' ? 'time to get loud.' : h >= 21 || h < 5 ? 'it is late. slowing it down.' : 'slowing it down now.');
  }
  const feelOf = (look, genre) => (/^(rock|rap|club)$/.test(look) ? 'loud' : /^(still|folk|dream)$/.test(look) ? 'slow' : look ? '' : SLOW.test(genre || '') ? 'slow' : LOUD.test(genre || '') ? 'loud' : '');

  // ---- the flow. host: state() { id, queue: [ids], at, len, playing }, pick(kind, used), play(tracks), add(tracks), jump(index), modes(off), mark(id), say(what)
  class Flow {
    // told: the player calls skip() for every Next there is. Otherwise a skip is also seen from how long the song before it played
    constructor(host, { ahead = 1, told = false, clock = () => performance.now() } = {}) { Object.assign(this, { host, ahead, told, clock, on: false, busy: false, sets: [], cur: null, song: '', n: 0, line: null, skips: 0, used: new Set(), want: null, turn: 0, filling: 0, hello: false, was: null, seen: 0, pressed: false }); }
    get kind() { return this.cur?.kind || null; }
    async start(kind) { if (this.on || this.busy) return; this.used.clear(); this.skips = 0; this.hello = true; await this.fetch(kind, ''); }
    stop() { if (!this.on && !this.busy) return; this.turn++; const was = this.on; this.on = this.busy = false; this.sets = []; this.cur = this.line = this.want = null; this.song = ''; if (was) this.host.modes(false); this.host.say('stop'); }
    after(kind) { const i = ORDER.indexOf(kind), h = new Date().getHours(), l = [...ORDER.slice(i + 1), ...ORDER.slice(0, i + 1)]; return h >= 23 || h < 5 ? [...l.filter(k => k !== 'loud'), 'loud'] : l; }
    async find(kinds) { for (const k of kinds) { const s = await this.host.pick(k, this.used).catch(() => null); if (s) return s; } return null; }
    // a set that has to be looked for first
    async fetch(kind, before) {
      const my = ++this.turn; this.busy = true; this.host.say('wait'); const rest = this.after(this.kind || 'slow'); let s = await this.find(kind ? [kind] : rest); if (my !== this.turn) return;
      if (!s && kind && this.on) { this.used = new Set(this.cur.tracks.map(t => t.id)); s = await this.find([kind]); if (my !== this.turn) return; }   // heard them all: then again
      if (!s && kind && !this.on) s = await this.find(rest); if (my !== this.turn) return; this.busy = false;
      if (!s) { this.host.say('none', kind); if (this.on) this.fill(); return; } if (!this.on) { this.on = true; this.host.modes(true); }
      this.sets = [s]; this.expect(s.tracks[0].id); this.enter(s, before); this.host.play(s.tracks); this.fill();
    }
    expect(id) { this.want = { id, until: this.clock() + 5000 }; this.song = id; this.was = null; }   // the player needs a moment to report the song just asked for
    enter(s, before = '', id = s.tracks[0].id) { this.cur = s; this.n = 0; for (const t of s.tracks) this.used.add(t.id); this.line = { text: (this.hello ? 'hey. ' : before) + s.line, at: this.clock() }; this.hello = false; this.host.mark(id); this.host.say('set'); }
    // the next sets go into the queue while this one plays
    async fill() {
      const my = this.turn; if (this.filling === my && my) return; this.filling = my;
      try { while (this.on && my === this.turn && this.sets.length - 1 - this.sets.indexOf(this.cur) < this.ahead) {
        const s = await this.find(this.after(this.sets[this.sets.length - 1].kind)); if (my !== this.turn || !this.on) return; if (!s) { if (this.used.size > 60) { this.used = new Set(this.cur.tracks.map(t => t.id)); continue; } return; }
        if (this.want == null && !this.mine(this.host.state())) return; for (const t of s.tracks) this.used.add(t.id); this.sets.push(s); this.host.add(s.tracks); } } finally { if (this.filling === my) this.filling = 0; }
    }
    // is this still his queue? Most of what he put in from this set on is there, and most of what is still to come is his. (A playlist of
    // yours can well have a few of his songs in it)
    mine(st) { const i = this.sets.indexOf(this.cur), put = this.sets.slice(i).flatMap(s => s.tracks), all = new Set(this.sets.flatMap(s => s.tracks.map(t => t.id))), has = new Set(st.queue), rest = st.queue.slice(Math.max(0, st.index)); return put.filter(t => has.has(t.id)).length * 2 >= put.length && rest.filter(id => all.has(id)).length * 2 >= rest.length; }
    change(kind, before = '') {
      if (!this.on) return this.start(kind); if (this.busy) return; this.skips = 0; const st = this.host.state(), next = this.sets[this.sets.indexOf(this.cur) + 1], at = next ? st.queue.lastIndexOf(next.tracks[0].id) : -1;
      if (!kind && at >= 0 && st.id !== next.tracks[0].id) { this.expect(next.tracks[0].id); this.enter(next, before); this.host.jump(at); this.fill(); return; }
      return this.fetch(kind, before);
    }
    ask(kind) { return this.change(kind, 'you got it. '); }
    // Next was pressed. True: he took care of it
    skip() { if (!this.on) return false; if (this.busy) return true; const st = this.host.state(); if (this.want) return false; if (st.at >= 30) { this.skips = 0; return false; } if (this.skips >= 1) { this.change(null, 'not feeling it. '); return true; } this.skips = 1; this.pressed = true; return false; }
    // called twice a second, and when the song changes
    step() {
      if (!this.on || this.busy) return; const st = this.host.state(); if (!st.id) return;
      if (this.want) { if (st.id !== this.want.id && this.clock() < this.want.until) return; this.want = null; }
      if (!this.mine(st)) return this.stop();
      if (st.id !== this.song) {
        const w = this.was, i = this.sets.indexOf(this.cur), s = [this.cur, ...this.sets.slice(i + 1), ...this.sets.slice(0, i)].find(q => q.tracks.some(t => t.id === st.id)); if (!s && !this.sets.slice(i).some(q => q.tracks.some(t => st.queue.includes(t.id)))) return this.stop();
        const gap = Date.now() - this.seen > 5000; if (this.pressed) this.pressed = false; else if (!this.told) this.skips = !gap && w && w.at >= 1 && w.at < 30 && !(w.len && w.len - w.at < 8) ? this.skips + 1 : 0; if (gap) this.passed(st); this.song = st.id; this.was = null; if (!s) return this.host.say('song');   // a song you put in yourself: he carries on after it
        if (this.skips >= 2) return this.change(null, 'not feeling it. '); if (s !== this.cur) this.enter(s, '', st.id); else this.host.mark(st.id); this.n = s.tracks.findIndex(t => t.id === st.id); this.host.say('song'); this.fill();
      } else if (st.at > 30) this.skips = 0;
      this.was = { at: st.at, len: st.len }; this.seen = Date.now();
    }
    // the phone was locked, or the window asleep, while songs went by: those were his too
    passed(st) {
      const l = this.sets.flatMap(s => s.tracks), a = l.findIndex(t => t.id === this.song), b = l.findIndex(t => t.id === st.id); let ago = (st.at || 0) * 1000;
      for (let i = b - 1; a >= 0 && i > a; i--) { ago += (l[i].duration || 200) * 1000; this.used.add(l[i].id); this.host.mark(l[i].id, ago); }
    }
    // To go on after the page was closed: what to keep, and picking it up again when his songs are still in the queue
    keep() { return this.on && !this.busy ? { sets: this.sets.slice(Math.max(0, this.sets.indexOf(this.cur))), song: this.song, used: [...this.used] } : null; }
    resume(k) {
      if (this.on || this.busy || !k?.sets?.length) return false; const st = this.host.state(), s = k.sets.find(q => q.tracks.some(t => t.id === st.id)); if (!s) return false;
      Object.assign(this, { on: true, sets: k.sets, cur: s, song: k.song, used: new Set(k.used), want: null, seen: 0, was: null, skips: 0, pressed: false, turn: this.turn + 1, n: s.tracks.findIndex(t => t.id === st.id), line: null });
      if (!this.mine(st)) { this.on = false; this.cur = null; this.sets = []; return false; }
      if (st.id !== k.song) this.passed(st); this.song = st.id; this.host.say('song'); this.fill(); return true;
    }
  }
  return { KINDS, ORDER, SIZE, tally, pick, feelOf, Flow };
});
