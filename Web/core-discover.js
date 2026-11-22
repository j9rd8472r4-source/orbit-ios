(function () {
var module = { exports: {} };
// Music recommendations on the phone (pure: no I/O). Follows ORBIT_Search_and_Discovery_Research (Nov 2026,
// engineering/discovery_implementation.md, research/music_recommendations.md):
//  - a listening profile from your own plays and likes: qualified plays count (30 s, or half of a short song), quick
//    skips count against an artist a little, likes and playlists count most; long-term taste fades by half every 60
//    days, this sitting's taste (plays less than 45 min apart) by half every 45 minutes
//  - continuation (Up next / autoplay / song radio / mixes): YouTube Music's radio supplies the candidates; they are
//    scored .40 seed fit (its own order) + .30 this sitting + .20 long taste + .07 new-artist bonus + .03 popularity,
//    minus recent skips, with songs you just heard and other versions of the same song left out, then picked greedily
//    for variety (score - .2 x similarity to what's already picked, at most N per artist)
//  - discovery: the same candidates, keeping only artists you've never played
// No other listeners' data, audio analysis or collaborative filtering: Orbit has one listener's data, which the research
// says is too sparse for that.

const MIN = 60e3, DAY = 864e5;
const QUALIFIED_MS = 30e3, SKIP_MS = 10e3;

const fold = s => String(s ?? '').normalize('NFKC').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/\s+/g, ' ').trim();
const artistKey = t => { const a = ((t && t.artists) || [])[0]; return a ? (a.id || fold(a.name)) : ''; };
// The song itself, whatever the version: "Creep (Acoustic)" and "Creep - Live" are the same work as "Creep".
const workKey = t => `${fold(String((t && t.title) || '').replace(/[([].*?[)\]]/g, ' ').split(/\s[-–—|]\s/)[0].replace(/\b(feat|ft|featuring)\.?\s.*$/i, ''))}|${artistKey(t)}`;

// history: [{ t, at, listened (ms or null) }] oldest first; likes: [{ t, at }]; playlists: [{ tracks }]
function profile({ history = [], likes = [], playlists = [] }, now = Date.now()) {
  const long = new Map(), session = new Map(), skips = new Map(), names = new Map(), plays = new Map();
  const bump = (m, k, v) => { if (k) m.set(k, (m.get(k) || 0) + v); };
  // this sitting: walk back from now while plays are less than 45 minutes apart
  let sessionStart = now;
  for (let i = history.length - 1; i >= 0; i--) { if (sessionStart - history[i].at > 45 * MIN) break; sessionStart = history[i].at; }
  const dayCount = new Map();   // repeats of one song in one day count once (a loop isn't 20x the taste)
  for (const h of history.slice(-3000)) {
    const t = h.t || {}, k = artistKey(t);
    if (!k) continue;
    names.set(k, ((t.artists || [])[0] || {}).name || '');
    const dur = (t.duration || 0) * 1000, heard = h.listened;
    const qualified = heard == null ? true : heard >= Math.min(QUALIFIED_MS, dur ? dur / 2 : QUALIFIED_MS);
    const skipped = heard != null && heard < SKIP_MS && (!dur || dur > 60e3);
    const p = plays.get(t.id) || { n: 0, last: 0 };
    if (qualified) { p.n++; p.last = Math.max(p.last, h.at); }
    plays.set(t.id, p);
    if (skipped) { if (now - h.at < 30 * DAY) bump(skips, k, 1); continue; }
    if (!qualified) continue;
    const dk = `${t.id}|${Math.floor(h.at / DAY)}`;
    if (dayCount.has(dk)) continue;
    dayCount.set(dk, 1);
    bump(long, k, Math.pow(0.5, (now - h.at) / (60 * DAY)));
    if (h.at >= sessionStart) bump(session, k, Math.pow(0.5, (now - h.at) / (45 * MIN)));
  }
  for (const l of likes) { const k = artistKey(l.t); if (k) { names.set(k, ((l.t.artists || [])[0] || {}).name || ''); bump(long, k, 2 * Math.max(0.35, Math.pow(0.5, (now - (l.at || now)) / (180 * DAY)))); } }
  for (const p of playlists) for (const t of p.tracks || []) { const k = artistKey(t); if (k) { names.set(k, ((t.artists || [])[0] || {}).name || ''); bump(long, k, 0.5); } }
  const norm = m => { const max = Math.max(0, ...m.values()); return new Map([...m].map(([k, v]) => [k, max ? v / max : 0])); };
  return { long: norm(long), session: norm(session), skips, names, plays, known: new Set([...long.keys(), ...skips.keys()]) };
}

// The artists you like most, strongest first: [{ key, name, weight }]
function topArtists(prof, n = 8) {
  return [...prof.long].sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, weight]) => ({ key, name: prof.names.get(key) || '', weight }));
}

// candidates: the service's list, best first. opts: { seed (track), exclude (Set of ids: the queue, recent plays),
// recentWorks (Set of workKeys), perArtist, n, discovery (only artists you've never played), weights }
function rank(candidates, prof, opts = {}) {
  const W = opts.weights || { seed: 0.40, session: 0.30, taste: 0.20, novel: 0.07, pop: 0.03 };
  const exclude = opts.exclude || new Set(), works = new Set(opts.recentWorks || []);
  if (opts.seed) works.add(workKey(opts.seed));
  const seen = new Set(), list = [];
  candidates.forEach((t, i) => {
    if (!t || !t.id || seen.has(t.id) || exclude.has(t.id) || (opts.seed && t.id === opts.seed.id)) return;
    seen.add(t.id);
    const wk = workKey(t);
    if (works.has(wk)) return;   // another version of a song you just heard (or of the seed)
    const k = artistKey(t);
    if (opts.discovery && prof.known.has(k)) return;
    const seedFit = 1 - i / Math.max(1, candidates.length);
    const skipPenalty = Math.min(0.3, 0.1 * (prof.skips.get(k) || 0));
    const s = W.seed * seedFit + W.session * (prof.session.get(k) || 0) + W.taste * (prof.long.get(k) || 0)
      + W.novel * (prof.known.has(k) ? 0 : 1) + W.pop * 0.5 - skipPenalty;
    list.push({ t, k, wk, album: t.albumId || null, s });
  });
  // variety: greedy, score - .2 x similarity to what's picked (same artist .9, same album 1), at most perArtist each
  const perArtist = opts.perArtist || 3, n = opts.n || list.length, picked = [], count = new Map(), pickedWorks = new Set();
  while (picked.length < n && list.length) {
    let bi = -1, best = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if ((count.get(c.k) || 0) >= perArtist || pickedWorks.has(c.wk)) continue;
      const sim = picked.reduce((m, p) => Math.max(m, c.album && p.album === c.album ? 1 : p.k === c.k ? 0.9 : 0), 0);
      const v = c.s - 0.2 * sim;
      if (v > best) { best = v; bi = i; }
    }
    if (bi < 0) break;
    const [c] = list.splice(bi, 1);
    picked.push(c); count.set(c.k, (count.get(c.k) || 0) + 1); pickedWorks.add(c.wk);
  }
  return picked.map(c => c.t);
}

module.exports = { profile, topArtists, rank, workKey, artistKey };

;(window.OrbitCore = window.OrbitCore || {}).discover = module.exports;
})();
