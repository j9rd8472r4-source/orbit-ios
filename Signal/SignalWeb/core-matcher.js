(function () {
var module = { exports: {} };
// Recording matcher: decides whether an alternative upload is the same studio recording.
// Pure functions only, no I/O, so this ports unchanged to any future JS runtime (or as a spec for Dart/Swift).

const VARIANT_WORDS = ['live', 'remix', 'cover', 'karaoke', 'instrumental', 'sped up', 'slowed', 'reverb',
  'nightcore', '8d', 'acoustic', 'demo', 'extended', 'mashup', 'bass boosted', 'reaction', 'tutorial',
  'piano version', 'orchestral', 'loop', '1 hour', 'full album', 'concert', 'session',
  'originally performed', 'originally by', 'made famous', 'tribute', 'lullaby', 'workout', 'parody', 'in the style of'];

function norm(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9Ѐ-ӿ぀-ヿ一-鿿가-힯 ]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// Strip decorations uploaders add ("(Official Video)", "[HD]", "| Lyrics") but keep variant markers detectable.
function coreTitle(s) {
  return norm(String(s || '').replace(/\((official|audio|video|lyric|visuali[sz]er|hd|hq|4k|remaster)[^)]*\)/gi, ' ')
    .replace(/\[(official|audio|video|lyric|visuali[sz]er|hd|hq|4k|remaster)[^\]]*\]/gi, ' ')
    .replace(/\b(feat|ft)\.?\s[^()\-|]*/gi, ' '));
}

function tokens(s) { return new Set(norm(s).split(' ').filter(Boolean)); }

// Share of the wanted tokens that appear in the candidate (recall, not Jaccard: uploads add noise words).
function coverage(want, have) {
  const w = tokens(want), h = tokens(have);
  if (!w.size) return 0;
  let n = 0;
  for (const t of w) if (h.has(t)) n++;
  return n / w.size;
}

function durationScore(want, have) {
  if (!want || !have) return 0.5; // unknown: neutral, never a confident match on its own
  const d = Math.abs(want - have);
  if (d <= 2) return 1;
  if (d <= 4) return 0.85;
  if (d <= 8) return 0.45;
  return 0;
}

function variantPenalty(target, candText) {
  const t = ` ${norm(target.title)} ${norm(target.album)} `, c = ` ${norm(candText)} `;
  const hits = VARIANT_WORDS.filter(w => c.includes(` ${w} `) && !t.includes(` ${w} `));
  return { penalty: Math.min(0.6, hits.length * 0.35), hits };
}

// target: {title, artists:[{name}], album, duration}; cand: {title, channel, duration}
function scoreCandidate(target, cand) {
  const artistNames = (target.artists || []).map(a => a.name || a).join(' ');
  const title = coverage(coreTitle(target.title), cand.title);
  const artist = Math.max(coverage(artistNames, cand.channel), coverage(artistNames, cand.title));
  const dur = durationScore(target.duration, cand.duration);
  const { penalty, hits } = variantPenalty(target, `${cand.title} ${cand.channel}`);
  const score = Math.max(0, 0.45 * dur + 0.35 * title + 0.2 * artist - penalty);
  return { score: +score.toFixed(3), title, artist, dur, variants: hits };
}

// Defaults; app.config.js `matching` overrides them via the Resolver.
const CONFIDENT = 0.8, ACCEPTABLE = 0.6, LENGTH_TOLERANCE_SEC = 5;

function rankCandidates(target, cands, exclude = new Set(), acceptable = ACCEPTABLE) {
  return cands.filter(c => !exclude.has(c.id))
    .map(c => ({ ...c, match: scoreCandidate(target, c) }))
    .filter(c => c.match.dur > 0 && c.match.score >= acceptable) // never accept a clearly different length
    .sort((a, b) => b.match.score - a.match.score);
}

// A music video can carry skits, talking or other padding the album track doesn't have. Given a song search for the
// same title + artist, return the official audio of that exact song (or null). Length is deliberately not compared:
// the video may be the padded one. Every word of the titles must line up, so a different song or a cover never matches.
function pickOfficial(track, songs, exclude = new Set()) {
  const names = (track.artists || []).map(a => a.name || a).join(' ');
  return (songs || []).find(s => s.kind === 'official' && s.id !== track.id && !exclude.has(s.id)
    && coverage(coreTitle(s.title), track.title) === 1
    && coverage(coreTitle(track.title), `${names} ${s.title}`) === 1
    && coverage((s.artists || []).map(a => a.name).join(' '), `${names} ${track.title}`) >= 0.5
    && !variantPenalty(s, track.title).hits.length && !variantPenalty(track, s.title).hits.length) || null;
}

// Check that what a provider actually resolved is the length the catalogue promised.
function verifyResolved(target, resolvedDuration, toleranceSec = LENGTH_TOLERANCE_SEC) {
  if (!target.duration || !resolvedDuration) return { ok: true, delta: null };
  const delta = Math.abs(target.duration - resolvedDuration);
  return { ok: delta <= toleranceSec, delta };
}

// Re-rank catalogue search results: the service ranks by popularity, which can bury the exact title.
// Stable: within the same relevance bucket the service's order is kept.
function rankSearch(query, songs) {
  const q = norm(query), qt = new Set(q.split(' ').filter(Boolean));
  return songs.map((s, i) => {
    const names = (s.artists || []).map(a => a.name);
    const title = norm(coreTitle(s.title)), tt = title.split(' ').filter(Boolean);
    const artistTokens = new Set(names.flatMap(n => norm(n).split(' ')));
    const cov = coverage(q, `${s.title} ${names.join(' ')}`);                       // share of the query's words found
    const artistHit = names.some(n => norm(n) && ` ${q} `.includes(` ${norm(n)} `)); // someone else's cover can't win
    const { hits } = variantPenalty({ title: query, album: '' }, s.title);
    // Exact and phrase matches first: "bad guy" should beat "Bad Guys (Remix)" and "Bad Guy Bad Guy Bad Guy".
    const exact = title === q ? 0.5 : (` ${title} `).includes(` ${q} `) ? 0.2 : 0;
    // Words in the title the query didn't ask for make it a looser match (not the artist's name, which is expected).
    // A word repeated in the title ("bad guy bad guy") counts as extra too.
    const seen = new Set();
    const extraWords = tt.filter(w => { const odd = (!qt.has(w) || seen.has(w)) && !artistTokens.has(w); seen.add(w); return odd; }).length;
    const extra = extraWords / Math.max(1, tt.length);
    const rel = cov + exact + (artistHit ? 0.25 : 0) - (hits.length ? 0.3 : 0) - 0.5 * extra;
    return { s, i, rel };
  }).sort((a, b) => b.rel - a.rel || a.i - b.i).map(x => x.s);
}

// Combine the song list with the service's "Top result" (what YouTube Music itself would show first):
//   artist -> the query names an artist: that artist's songs go first, and the UI shows their profile on top
//   song   -> pin that exact song first
//   video  -> a music video; pin the official audio of the same title + artist if it's in the list,
//             otherwise pin the video itself (some hits only exist as an official video), never a cover
// Returns { songs, artist (top artist or null), topSong (pinned song or null) }.
function arrangeSearch(query, songs, top) {
  let list = rankSearch(query, songs);
  if (!top) return { songs: list, artist: null, topSong: null };
  if (top.type === 'artist') {
    const isTheirs = s => (s.artists || []).some(a => a.id === top.id || norm(a.name) === norm(top.name));
    list = [...list.filter(isTheirs), ...list.filter(s => !isTheirs(s))];
    return { songs: list, artist: top, topSong: null };
  }
  const topArtists = (top.artists || []).map(norm);
  const found = list.find(s => s.id === top.id) ||
    list.find(s => coverage(coreTitle(top.title), s.title) >= 0.75 && (s.artists || []).some(a => topArtists.includes(norm(a.name))));
  let pinned = found || top.song || null;
  // The service's "Top result" is sometimes a worse match than its own first song ("bad guy" -> "Bad Guys"): then don't pin it.
  const rel = s => coverage(norm(query), `${s.title} ${(s.artists || []).map(a => a.name).join(' ')}`);
  if (pinned && list[0] && rel(pinned) < rel(list[0])) pinned = null;
  if (!pinned) return { songs: list, artist: null, topSong: null };
  return { songs: [pinned, ...list.filter(s => s.id !== pinned.id)], artist: null, topSong: pinned };
}

// A song from another catalogue (an imported Spotify playlist) -> the same song among YouTube Music song results, or null.
// Spotify's " - Remastered 2011" style suffixes are set aside; then most of the title's words, an artist and the length
// must agree, and a live / remix / cover version is never taken for a song that isn't one.
function pickSongMatch(target, songs) {
  const title = String(target.title || '').replace(/\s+-\s+[^-]*\b(remaster(ed)?|mono|stereo|deluxe|bonus track|single version|radio edit|\d{4} mix)\b.*$/i, '');
  const want = { ...target, title };
  const names = (target.artists || []).map(a => a.name || a).filter(Boolean);
  let best = null;
  for (const s of songs || []) {
    if (!s || !s.id) continue;
    const t = coverage(coreTitle(title), s.title), back = coverage(coreTitle(s.title), title);
    const theirs = (s.artists || []).map(a => a.name || a).filter(Boolean);
    let artist = 0;
    for (const n of names) for (const m of theirs) artist = Math.max(artist, coverage(n, m), coverage(m, n));
    const dur = durationScore(target.duration, s.duration);
    if (t < 0.75 || artist < 0.5 || dur === 0 || variantPenalty(want, s.title).hits.length) continue;
    const score = 0.4 * t + 0.2 * back + 0.25 * artist + 0.15 * dur;
    if (!best || score > best.score) best = { song: s, score };
  }
  return best && best.score >= 0.7 ? best.song : null;
}

module.exports = { pickSongMatch, arrangeSearch, rankSearch, norm, coreTitle, coverage, durationScore, scoreCandidate, rankCandidates, pickOfficial, verifyResolved, CONFIDENT, ACCEPTABLE };

;(window.OrbitCore = window.OrbitCore || {}).matcher = module.exports;
})();
