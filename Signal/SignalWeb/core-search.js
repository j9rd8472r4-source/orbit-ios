(function () {
var module = { exports: {} };
// Search ranking for the phone (pure: no I/O, no DOM). Follows ORBIT_Search_and_Discovery_Research (Nov 2026):
//  - normalise once, the same way on both sides (full-width letters, accents, punctuation, "&")
//  - match query words to title/artist words forgivingly: exact, the last word as a prefix, one typo in 4-7 letters,
//    two in 8+ (restricted Damerau: an adjacent swap counts as one), split/joined words ("radio head" = "radiohead")
//  - an evidence grade first (3 exact, 2 strong, 1 partial, 0 weak), so popularity or your habits can only reorder
//    results that match equally well, never lift a weak match over the song you typed
//  - then S = .57T + .25V + .07P + .04G + .04F + .03M - .20W (text, version fit, your preference, the service's own
//    order, a past pick for this query, locale (neutral here), "not this version" for this query)
// The service (YouTube Music) finds the candidates; this only reorders and judges them. Lyrics search is deliberately
// absent: Orbit has no licence to index lyrics (see the research's rights section).

// ---------------------------------------------------------------- normalising and words
// NFKC folds full-width/compatibility letters; Latin accents are dropped (other scripts keep their marks: Thai vowels are marks).
function fold(s) {
  return String(s ?? '').normalize('NFKC').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
const words = s => { const f = fold(s); return f ? f.split(' ') : []; };
const compact = s => fold(s).replace(/ /g, '');

// Version words: a song is a "live"/"remix"/... version when its decorations say so: "(Live)", "[Remix]", " - Acoustic".
const QUALIFIERS = {
  live: ['live', 'concert', 'unplugged'], remix: ['remix', 'rmx', 'mix', 'edit', 'bootleg'], acoustic: ['acoustic', 'stripped'],
  instrumental: ['instrumental', 'karaoke'], remaster: ['remaster', 'remastered'], cover: ['cover'], sped: ['sped', 'speed', 'nightcore'],
  slowed: ['slowed', 'reverb'], demo: ['demo'], extended: ['extended'], clean: ['clean'], explicit: ['explicit'],
};
const QWORD = new Map(Object.entries(QUALIFIERS).flatMap(([k, ws]) => ws.map(w => [w, k])));
// Accepted in place of the plain recording when nobody asked for a version (a remaster is the same performance).
const HARMLESS = new Set(['remaster', 'explicit', 'clean']);

// The title split into its core ("Night Tram") and its decorations ("(Live at X)", "- Remastered 2011", "feat. Y").
function splitTitle(title) {
  const t = String(title || '');
  const deco = [];
  let core = t.replace(/[([](.*?)[)\]]/g, (_, x) => { deco.push(x); return ' '; });
  const dash = core.split(/\s[-–—|]\s/);
  if (dash.length > 1) { deco.push(...dash.slice(1)); core = dash[0]; }
  core = core.replace(/\b(feat|ft|featuring)\.?\s.*$/i, ' ');
  return { core: words(core), deco: words(deco.join(' ')) };
}
// Which versions a song is (from its decorations and its kind), e.g. Set { 'live' }
const COVERISH = /\b(karaoke|tribute|covers?|in the style of|originally|made (famous|popular)|popularized|perfo\w* by|backing track|lullab\w*|for babies|rockabye|lullapop|8 ?bit|music box|hardstyle|phonk|lo ?fi|reggae flip|flip|nightcore)\b/;
// "<something> version" is another arrangement, unless it names the original release
const OTHER_VERSION = /\b(?!(album|single|original|radio|explicit|clean|studio|lp|ep|main)\b)\w+ version\b/;
function versionsOf(song) {
  const { deco } = splitTitle(song.title);
  const v = new Set(deco.map(w => QWORD.get(w)).filter(Boolean));
  const artists = fold((song.artists || []).map(a => (a && a.name) || '').join(' '));
  const d = deco.join(' ');
  if (/^(ugc|cover)$/i.test(song.kind || '') || COVERISH.test(d) || COVERISH.test(artists) || deco[0] === 'by') v.add('cover');
  else if (OTHER_VERSION.test(d) && !v.size) v.add('cover');
  return v;
}

// ---------------------------------------------------------------- forgiving word match
// Restricted Damerau-Levenshtein (optimal string alignment), stopping early past `max`.
function osa(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array(b.length + 1), prev = new Array(b.length + 1), cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i; let best = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v; if (v < best) best = v;
    }
    if (best > max) return max + 1;
    for (let j = 0; j <= b.length; j++) { prev2[j] = prev[j]; prev[j] = cur[j]; }
  }
  return prev[b.length];
}
const typoBudget = n => (n >= 8 ? 2 : n >= 4 ? 1 : 0);   // short words must be exact (or a prefix)
// How well one query word matches one word of a song: 1 exact, .9 prefix of the word being typed, .8 / .65 typos.
function wordMatch(q, w, last) {
  if (q === w) return 1;
  if (last && q.length >= 2 && w.startsWith(q)) return 0.9;
  const budget = typoBudget(Math.min(q.length, w.length));
  if (!budget || /^\d+$/.test(q)) return 0;   // numbers ("1999", "22") are never "corrected"
  const d = osa(q, w, budget);
  if (d > budget) return 0;   // osa() reports "over budget" as budget + 1
  return d === 0 ? 1 : d === 1 ? 0.8 : 0.65;
}

// ---------------------------------------------------------------- one song against the query
// Text relevance T, grade, version fit V. `q` is plan(query).
function judge(q, song) {
  const title = splitTitle(song.title), artists = (song.artists || []).map(a => (a && a.name) || '').filter(Boolean);
  const aWords = artists.flatMap(words), tWords = title.core.length ? title.core : words(song.title);
  const all = [...tWords.map(w => ['t', w]), ...aWords.map(w => ['a', w]), ...title.deco.map(w => ['d', w])];
  const n = q.words.length;
  if (!n) return { grade: 0, T: 0, V: 0.5 };
  // best match for every query word (and joined/split words), and which song words it explains
  const used = new Map();   // "t:i" / "a:i" -> best score
  const qScore = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const qw = q.words[i], last = i === n - 1 && q.typing;
    let best = 0, key = null;
    all.forEach(([f, w], k) => { const m = wordMatch(qw, w, last); if (m > best) { best = m; key = `${f}:${k}`; } });
    // "mirrorcircuit" = "mirror circuit"; "radio head" = "radiohead"
    for (let k = 0; k + 1 < all.length; k++) if (all[k][0] === all[k + 1][0] && all[k][1] + all[k + 1][1] === qw && 0.9 > best) { best = 0.9; key = `${all[k][0]}:${k}`; used.set(`${all[k + 1][0]}:${k + 1}`, 0.9); }
    if (i + 1 < n) { const joined = qw + q.words[i + 1]; all.forEach(([f, w], k) => { if (w === joined && 0.9 > best) { best = 0.9; key = `${f}:${k}`; qScore[i + 1] = Math.max(qScore[i + 1], 0.9); } }); }
    qScore[i] = Math.max(qScore[i], best);
    if (key) used.set(key, Math.max(used.get(key) || 0, best));
  }
  const tCov = tWords.length ? tWords.reduce((s, _, k) => s + (used.get(`t:${k}`) || 0), 0) / tWords.length : 0;
  const tStart = tWords.length;
  const aHits = aWords.map((_, k) => used.get(`a:${tStart + k}`) || 0);
  // the artist counts when the query names them: share of that artist's words typed (best credited artist)
  let aCov = 0, offset = 0;
  for (const name of artists) {
    const len = words(name).length, s = aHits.slice(offset, offset + len), hit = s.filter(Boolean);
    if (len && hit.length) aCov = Math.max(aCov, 0.85 * hit.reduce((x, y) => x + y, 0) / hit.length + 0.15 * hit.length / len);
    offset += len;
  }
  const explained = qScore.reduce((s, x) => s + x, 0) / n;   // how much of what was typed this song explains
  const matched = qScore.filter(Boolean);
  const quality = matched.length ? matched.reduce((s, x) => s + x, 0) / matched.length : 0;
  // order: the title's words appear in the typed order
  const pos = tWords.map((w, k) => (used.get(`t:${k}`) ? q.words.findIndex(x => wordMatch(x, w, true) > 0) : -1)).filter(x => x >= 0);
  const ordered = pos.every((x, k) => !k || x >= pos[k - 1]) ? 1 : 0.5;
  // compact forms for scripts without spaces ("星 の 窓" = "星の窓") and run-together typing
  const qc = q.compact, tc = compact(tWords.join(' ')), ac = artists.map(compact);
  const compactTitle = !!qc && (qc === tc || ac.some(a => qc === tc + a || qc === a + tc));
  // T: .55 title + .30 artist (only when typed) + .10 coverage/order + .05 evidence quality, renormalised
  const artistTyped = aCov > 0;
  let T = (0.55 * tCov + (artistTyped ? 0.30 * aCov : 0) + 0.10 * (0.6 * explained + 0.4 * ordered) + 0.05 * quality) / (artistTyped ? 1 : 0.70);
  T *= 0.5 + 0.5 * explained;   // words typed that this song doesn't have (another artist's name) count against it
  if (compactTitle) T = Math.max(T, 0.98);
  T = Math.min(1, T);
  // version fit: what was asked (qualifier words the song's own core title doesn't contain) against what the song is
  const asked = new Set(q.words.filter(w => QWORD.has(w) && !tWords.includes(w)).map(w => QWORD.get(w)));
  const is = versionsOf(song);
  if (q.artistWords && q.artistWords.size) {
    const credited = new Set(aWords);
    const borrowed = q.words.some(w => q.artistWords.has(w) && !credited.has(w) && [...tWords, ...title.deco].includes(w));
    if (borrowed) is.add('cover');
  }
  const plain = [...is].every(v => HARMLESS.has(v));
  let V;
  if (asked.size) V = [...asked].some(v => is.has(v)) ? 1 : plain ? 0.3 : 0.1;
  else V = !plain ? 0.3 : is.has('clean') ? 0.85 : 0.95;   // a remaster is the same performance; a clean edit isn't the original
  // grade: exact title (and the artist exactly, when typed), strong, partial, weak
  const exactTitle = compactTitle || (tWords.length > 0 && tWords.every((_, k) => used.get(`t:${k}`) === 1));
  // while typing, the half-written last word counts as written when it starts a word of the song ("ripti" -> "Riptide")
  const full = v => (q.typing && v === 0.9 ? 1 : v);
  const tCovG = tWords.length ? tWords.reduce((s, _, k) => s + full(used.get(`t:${k}`) || 0), 0) / tWords.length : 0;
  const explainedG = qScore.reduce((s, x) => s + full(x), 0) / n;
  let grade = 0;
  if (exactTitle && explained >= 0.999 && quality === 1) grade = 3;
  else if (tCovG >= 0.99 && explainedG >= 0.75) grade = 2;
  else if (aCov >= 0.95 && tCovG >= 0.5 && explainedG >= 0.75) grade = 2;
  else if (explainedG >= 0.4) grade = 1;
  // an asked-for version missing, or an unasked-for live/remix/cover: never in the exact group
  if ((asked.size && V < 1) || (!asked.size && !plain)) grade = Math.min(grade, 2);
  return { grade, T, V, asked, is };
}

// What the person typed, prepared once. typing: the last word may still be half-written.
function plan(query, typing = false) {
  const w = words(String(query).slice(0, 200)).slice(0, 24);
  return { raw: String(query), words: w, compact: w.join(''), key: w.join(' '), typing };
}

// ---------------------------------------------------------------- ranking a list
const DAY = 864e5;
const decay = (at, halfLifeDays, now) => (at ? Math.pow(0.5, Math.max(0, now - at) / (halfLifeDays * DAY)) : 0);
// S, the research's deterministic score (all features 0..1).
function scoreS(f) { return 0.57 * f.T + 0.25 * f.V + 0.07 * f.P + 0.04 * f.G + 0.04 * f.F + 0.03 * f.M - 0.20 * f.W; }

// ctx (all optional): { liked: Set<id>, plays: Map<id, {n, last}>, inPlaylists: Set<id>, artistTaste: Map<name, 0..1>,
//   picks: { [queryKey]: { [id]: at } }, wrong: { [queryKey]: { [id]: at } }, topId, now, typing }
// Returns the songs reordered, each with ._rank = { grade, S }. Stable: ties keep the service's order.
const MINOR = new Set(['the', 'and', 'los', 'las', 'les', 'die', 'der', 'feat']);
function rankSongs(query, songs, ctx = {}) {
  const q0 = typeof query === 'string' ? plan(query, ctx.typing) : query, now = ctx.now || Date.now();
  // The typed words that name an artist: those of a listed song that reads the query as its own title + its credited
  // artist ("flowers MILEY" from Flowers / Miley Cyrus; "afirca TOTO" from Africa / Toto). A cover act named after the
  // song ("Espresso Collective") doesn't qualify: the rest of the query isn't its title.
  const artistWords = new Set();
  for (const s of songs) {
    const credited = new Set((s.artists || []).flatMap(a => words(a && a.name)));
    const A = q0.words.filter(w => w.length >= 3 && !MINOR.has(w) && credited.has(w)), rest = q0.words.filter(w => !credited.has(w));
    const core = splitTitle(s.title).core;
    if (A.length && rest.length && rest.every(w => core.some(t => wordMatch(w, t, q0.typing && w === q0.words[q0.words.length - 1]) > 0))) A.forEach(w => artistWords.add(w));
  }
  const q = { ...q0, artistWords };
  const n = songs.length, picks = (ctx.picks || {})[q.key] || {}, wrong = (ctx.wrong || {})[q.key] || {};
  return songs.map((s, i) => {
    const j = judge(q, s);
    const play = ctx.plays && ctx.plays.get(s.id);
    const artist = ((s.artists || [])[0] || {}).name;
    const P = Math.min(1, (ctx.liked && ctx.liked.has(s.id) ? 0.45 : 0)
      + (play ? 0.3 * Math.min(1, Math.log1p(play.n) / Math.log1p(20)) * Math.max(0.25, decay(play.last, 60, now)) : 0)
      + (ctx.inPlaylists && ctx.inPlaylists.has(s.id) ? 0.15 : 0)
      + (artist && ctx.artistTaste ? 0.1 * (ctx.artistTaste.get(fold(artist)) || 0) : 0));
    const G = s.id === ctx.topId ? 1 : n > 1 ? 1 - i / n : 0.5;
    const F = picks[s.id] ? decay(picks[s.id], 30, now) : 0;
    const W = wrong[s.id] ? 0.75 * decay(wrong[s.id], 30, now) : 0;
    const S = scoreS({ T: j.T, V: j.V, P, G, F, M: 1, W });
    return { s, i, grade: j.grade, S };
  }).sort((a, b) => b.grade - a.grade || b.S - a.S || a.i - b.i)
    .map(x => Object.assign({}, x.s, { _rank: { grade: x.grade, S: Math.round(x.S * 1e4) / 1e4 } }));
}

// The best grade in a ranked list (weak results: worth one corrected search).
const bestGrade = ranked => ranked.reduce((g, s) => Math.max(g, (s._rank || {}).grade || 0), 0);

// One corrected query from words the phone already knows (your artists and songs): each query word with no exact
// match in the vocabulary is replaced by its nearest vocabulary word within the typo budget. null: nothing to correct.
function correct(query, vocabulary) {
  const q = words(query);
  if (!q.length) return null;
  const vocab = vocabulary instanceof Set ? vocabulary : new Set(vocabulary);
  let changed = false;
  const out = q.map(w => {
    if (vocab.has(w) || w.length < 4 || /^\d+$/.test(w) || QWORD.has(w)) return w;
    let best = null, bestD = typoBudget(w.length) + 1;
    for (const v of vocab) { if (Math.abs(v.length - w.length) > 2) continue; const d = osa(w, v, bestD - 1); if (d < bestD) { bestD = d; best = v; } }
    if (best) { changed = true; return best; }
    return w;
  });
  return changed ? out.join(' ') : null;
}
// The words of a list of names/titles, for correct().
const vocabularyOf = names => new Set(names.flatMap(words).filter(w => w.length >= 3));

// ---------------------------------------------------------------- the whole search (the provider is passed in)
// p: { songs(q), all(q) -> { top, artists, albums }, suggest(q) -> [strings] } (each may be cached by the caller)
// opts: { ctx (rankSongs), vocabulary (Set of your words), typing }
// Lanes, in order of cost:
//  1. the query as typed (always; its exact matches are protected: a correction never replaces a grade-3 hit)
//  2. a short single word ("kan"): YouTube's top completion is searched alongside, used only if the word itself has no
//     exact song or artist ("abba" stays ABBA, "kan" becomes Kanye West)
//  3. weak results (no grade 2+) on a submitted search: ONE corrected query: from your own words first (artists and
//     songs you know), else YouTube's suggestion; kept only if it finds something better
// Returns { songs, artist, artists, albums, showing (the query actually shown, if not the typed one), lanes }
const SHORT = /^[^\s]{2,8}$/;
async function smartSearch(query, p, opts = {}) {
  const raw = String(query).slice(0, 200).trim(), ctx = opts.ctx || {};
  const run = async text => {
    const [songs, all] = await Promise.all([p.songs(text), p.all(text).catch(() => ({ top: null, artists: [], albums: [] }))]);
    return arrange(text, songs, all, { ...ctx, typing: !!opts.typing && text === raw });
  };
  const lanes = ['typed'];
  if (opts.exact) return { ...(await run(raw)), showing: null, lanes };   // "search for what I typed"
  if (SHORT.test(raw) && !/^\d+$/.test(raw)) {
    const low = fold(raw);
    let decided = false;   // the typed word turned out exact: a completion that hasn't started yet never starts
    const other = p.suggest(raw).then(list => list.find(x => fold(x).startsWith(low) && fold(x) !== low) || null).catch(() => null)
      .then(c => (c && !decided ? run(c).then(r => ({ r, c })).catch(() => null) : null));
    const typed = await run(raw);
    // the word is exact when the service itself reads it that way: its top result is an artist or song of that name
    // (songs that merely share the word, e.g. obscure tracks called "Kan", don't block the completion). Exact: shown at
    // once, without waiting for the completion's searches.
    const exact = (typed.artist && fold(typed.artist.name) === low) || (typed.topSong && fold(splitTitle(typed.topSong.title).core.join(' ')) === low);
    if (exact) { decided = true; return { ...typed, showing: null, lanes }; }
    const alt = await other;
    if (alt && (bestGrade(alt.r.songs) >= bestGrade(typed.songs) || alt.r.artist)) return { ...alt.r, showing: alt.c, lanes: ['typed', 'completion'] };
    return { ...typed, showing: null, lanes };
  }
  // A submitted search that might need correcting: YouTube's suggestion is asked for alongside (usually already cached
  // from typing), so a weak result doesn't wait for it afterwards.
  const local = !opts.typing && raw.length >= 4 && opts.vocabulary ? correct(raw, opts.vocabulary) : null;
  const sugP = !opts.typing && raw.length >= 4 && !local ? p.suggest(raw).catch(() => []) : null;
  const typed = await run(raw);
  if (opts.typing || bestGrade(typed.songs) >= 2 || typed.artist || raw.length < 4) return { ...typed, showing: null, lanes };
  let fix = local;
  if (!fix) {
    const sug = await (sugP || p.suggest(raw).catch(() => []));
    fix = sug.find(x => fold(x) !== fold(raw)) || null;
  }
  if (!fix) return { ...typed, showing: null, lanes };
  const fixed = await run(fix).catch(() => null);
  if (fixed && (bestGrade(fixed.songs) > bestGrade(typed.songs) || (fixed.artist && !typed.artist))) return { ...fixed, showing: fix, lanes: ['typed', 'corrected'] };
  return { ...typed, showing: null, lanes };
}

// The songs ranked, plus the service's top result: an artist named by the query gets the profile card and their songs
// lead (within the same grade); a top song counts as the most popular candidate (G = 1).
function arrange(text, songs, all, ctx) {
  const q = plan(text, ctx.typing), top = all && all.top;
  let artist = null;
  if (top && top.type === 'artist') {
    const name = words(top.name), hit = name.length && name.every(w => q.words.some(x => wordMatch(x, w, q.typing) > 0)) || compact(top.name) === q.compact;
    if (hit) artist = top;
  }
  const topSong = top && top.type !== 'artist' ? top.song || null : null;
  const list = topSong && !(songs || []).some(s => s.id === topSong.id) ? [topSong, ...(songs || [])] : songs || [];
  let ranked = rankSongs(q, list, { ...ctx, topId: topSong ? topSong.id : null });
  if (artist) {
    const theirs = s => (s.artists || []).some(a => a.id === artist.id || fold(a.name) === fold(artist.name));
    // Only the artist's name was typed ("abba"): their songs are the exact matches. Otherwise their songs go first
    // among equally good matches, never ahead of a better-graded one.
    const artistOnly = q.words.every(x => words(artist.name).some(w => wordMatch(x, w, q.typing) > 0)) || compact(artist.name) === q.compact;
    ranked = ranked.map((s, i) => ({ s, i, k: (artistOnly && theirs(s) ? 3 : s._rank.grade) * 2 + (theirs(s) ? 1 : 0) })).sort((a, b) => b.k - a.k || a.i - b.i).map(x => x.s);
  }
  return { songs: ranked, artist, topSong, artists: (all && all.artists) || [], albums: (all && all.albums) || [] };
}

module.exports = { smartSearch, arrange, fold, words, compact, osa, wordMatch, splitTitle, versionsOf, plan, judge, scoreS, rankSongs, bestGrade, correct, vocabularyOf, QUALIFIERS };

;(window.OrbitCore = window.OrbitCore || {}).search = module.exports;
})();
