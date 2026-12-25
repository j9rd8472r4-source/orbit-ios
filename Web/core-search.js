(function () {
var module = { exports: {} };
// Search ranking for the phone (pure: no I/O, no DOM). Follows ORBIT_Search_and_Discovery_Research (Nov 2026):
//  - normalise once, the same way on both sides (full-width letters, accents, punctuation, "&")
//  - match query words to title/artist words forgivingly: exact, the last word as a prefix, one typo in 4-7 letters,
//    two in 8+ (restricted Damerau: an adjacent swap counts as one), split/joined words ("radio head" = "radiohead")
//  - an evidence grade first (3 exact, 2 strong, 1 partial, 0 weak), so popularity or your habits can only reorder
//    results that match equally well, never lift a weak match over the song you typed
//  - then S = .57T + .25V + .20P + .04G + .40F + .03M + .30K - .60W, K = fame (see scoreS) (text, version fit,
//    your preference, the service's own
//    order, a past pick for this query, locale (neutral here), "not this version" for this query)
//  - 6.2: fame. The play counts YouTube Music lists decide between songs that match equally well, and a song everybody
//    knows may pass a barely played one whose title happens to be what you typed (see lead())
//  - 6.2: half-remembered lyrics. The service finds the candidates; their lyrics are looked up (p.lyrics) and the song
//    that really has the typed words goes first. Nothing is indexed: only the few candidates of this search are read.
// The service (YouTube Music) finds the candidates; this only reorders and judges them.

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
const OTHER_VERSION = /\b(?!(album|hits|single|original|radio|explicit|clean|studio|lp|ep|main)\b)\w+ version\b/;
function versionsOf(song) {
  // "(Single Mix)", "- Radio Edit": the release itself, not somebody's remix
  const { deco } = splitTitle(String(song.title || '').replace(/(\b(single|album|original|radio|main|video)\s+(mix|edit|version)\b|[([]\s*edit\s*[)\]])/gi, ''));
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
// S, the research's deterministic score (all features 0..1), plus fame (0..1).
// What you did for this very query (picked it, or "not this version") outweighs fame; liking a song counts for about a
// hundred times its plays.
function scoreS(f) { return 0.57 * f.T + 0.25 * f.V + 0.20 * f.P + 0.04 * f.G + 0.40 * f.F + 0.03 * f.M + 0.30 * (f.K || 0) - 0.60 * f.W; }
// "1.2B" / "345K" / 1200 -> a number; null when the service listed none
function playCount(v) {
  if (typeof v === 'number') return v;
  const m = /^([\d.,]+)\s*([KMB])?/i.exec(String(v || '').trim());
  return m ? parseFloat(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1) : null;
}
const fame = n => (n == null ? null : Math.max(0, Math.min(1, (Math.log10(n + 1) - 3) / 6)));   // 1,000 plays: 0, a billion: 1
const isPlain = s => [...versionsOf(s)].every(v => HARMLESS.has(v));

// ctx (all optional): { liked: Set<id>, plays: Map<id, {n, last}>, inPlaylists: Set<id>, artistTaste: Map<name, 0..1>,
//   picks: { [queryKey]: { [id]: at } }, wrong: { [queryKey]: { [id]: at } }, topId, now, typing }
// Returns the songs reordered, each with ._rank = { grade, S }. Stable: ties keep the service's order.
// The same recording on the single and on the album has two ids but one title, artist and play count.
const recording = s => `${s.title}|${(s.artists || []).map(a => a && a.name)}|${s.plays}`;
// You settled this one yourself: picked for this very query, liked, or played more than once.
const settled = (q, s, ctx) => !!s && (!!((ctx.picks || {})[q.key] || {})[s.id]
  || (s._rank.grade >= 2 && ((ctx.liked && ctx.liked.has(s.id)) || (((ctx.plays && ctx.plays.get(s.id)) || {}).n || 0) >= 2)));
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
  const known = songs.some(s => playCount(s.plays) != null);
  const n = songs.length, picks = (ctx.picks || {})[q.key] || {}, wrong = (ctx.wrong || {})[q.key] || {};
  const wrongToo = new Map(songs.filter(s => wrong[s.id] && s.plays).map(s => [recording(s), wrong[s.id]]));
  return songs.map((s, i) => {
    const j = judge(q, s), no = wrong[s.id] || wrongToo.get(recording(s));
    const play = ctx.plays && ctx.plays.get(s.id);
    const artist = ((s.artists || [])[0] || {}).name;
    const P = Math.min(1, (ctx.liked && ctx.liked.has(s.id) ? 0.45 : 0)
      + (play ? 0.3 * Math.min(1, Math.log1p(play.n) / Math.log1p(20)) * Math.max(0.25, decay(play.last, 60, now)) : 0)
      + (ctx.inPlaylists && ctx.inPlaylists.has(s.id) ? 0.15 : 0)
      + (artist && ctx.artistTaste ? 0.1 * (ctx.artistTaste.get(fold(artist)) || 0) : 0));
    const G = s.id === ctx.topId ? 1 : n > 1 ? 1 - i / n : 0.5;
    const F = picks[s.id] ? decay(picks[s.id], 30, now) : 0;
    const W = no ? 0.75 * decay(no, 30, now) : 0;
    const K = known ? fame(playCount(s.plays)) ?? 0.3 : 0;   // no count listed: neither famous nor unknown
    const hinted = ctx.hint && ctx.hint.size && words(artist).some(w => w.length >= 3 && ctx.hint.has(w)) ? 0.015 : 0;
    const S = hinted + scoreS({ T: j.T, V: j.V, P, G, F, M: 1, W, K }) + (s.id === ctx.topId ? 0.03 : 0);   // the service's top result beats up to about four times its plays
    return { s, i, grade: j.grade, S };
  }).sort((a, b) => b.grade - a.grade || b.S - a.S || a.i - b.i)
    .map(x => Object.assign({}, x.s, { _rank: { grade: x.grade, S: Math.round(x.S * 1e4) / 1e4 } }));
}

// Which song leads. The text match alone puts "Today Is Gonna Be the Day" by nobody above Wonderwall, so a song the
// service itself lists at the top may take first place when far more people play it. Never over a song that is yours
// (liked, played, picked for this query), over one whose artist was typed, or as a version nobody asked for.
const FAR = 15, FAMOUS = 2e7;   // at least 15 times the plays, and at least 20 million
function lead(q, ranked, listed, topSong, ctx = {}) {
  const first = ranked[0];
  if (!first) return ranked;
  if (settled(q, first, ctx)) return ranked;
  const no = (ctx.wrong || {})[q.key] || {}, refused = new Set(listed.filter(s => no[s.id]).map(recording)), wrong = s => no[s.id] || refused.has(recording(s));
  const j = judge(q, first), credited = new Set((first.artists || []).flatMap(a => words(a && a.name))), own = new Set(splitTitle(first.title).core);
  // ("We Found Love in a Hopeless Place" is also an act's name: the artist counts unless the service's top result is another song.)
  const byArtist = first._rank.grade >= 2 && q.words.some(w => w.length >= 3 && !MINOR.has(w) && credited.has(w) && !own.has(w));
  if (byArtist && (!topSong || topSong.id === first.id)) return ranked;
  if (j.asked.size) return ranked;
  const seen = new Set(), heads = (byArtist ? [topSong] : [topSong, ...listed.slice(0, 3)]).filter(s => s && !seen.has(s.id) && seen.add(s.id) && !wrong(s) && isPlain(s));
  const mine = playCount(first.plays);
  const better = heads.find(s => {
    if (s.id === first.id) return false;
    // no title fits: the service's own first answer, unless one or two words were typed and only another song has them
    if (first._rank.grade < 2) return q.words.length > 2 || first._rank.grade <= (ranked.find(x => x.id === s.id) || { _rank: { grade: 0 } })._rank.grade;
    const n = playCount(s.plays);
    // on top, and by the artist people type with these words: a song can be well known without 20 million plays
    if (s === topSong && n != null && n >= 5 * (mine ?? 1e6) && ctx.hint && (s.artists || []).some(a => words(a && a.name).some(w => w.length >= 3 && ctx.hint.has(w)))) return true;
    if (s === topSong && n >= 1e6 && mine != null && mine < 1e4) return true;   // next to nobody plays the exact title
    return n != null && n >= FAMOUS && n >= FAR * (mine ?? 1e6);
  });
  if (!better || (first._rank.grade < 2 && heads[0] && heads[0].id === first.id)) return ranked;
  // the same song by whoever is known best for it: Eurythmics' "Sweet Dreams", not the cover listed above it
  const core = titleKey(better), known = ranked.filter(s => !wrong(s) && isPlain(s) && titleKey(s) === core)
    .sort((a, b) => (playCount(b.plays) || 0) - (playCount(a.plays) || 0))[0];
  const star = known && (playCount(known.plays) || 0) >= (better === topSong ? 4 : 2) * (playCount(better.plays) ?? Infinity) ? known : better;
  const at = ranked.findIndex(s => s.id === star.id);
  return at < 1 ? ranked : [ranked[at], ...ranked.slice(0, at), ...ranked.slice(at + 1)];
}

// ---------------------------------------------------------------- half-remembered lyrics
const SAME = { gonna: 'going to', wanna: 'want to', gotta: 'got to', cause: 'because', cuz: 'because', coz: 'because', til: 'until', till: 'until', em: 'them', ya: 'you', u: 'you', ur: 'your', r: 'are', im: 'i m', dont: 'don t', cant: 'can t', wont: 'won t', ive: 'i ve', youre: 'you re', thats: 'that s', its: 'it s', didnt: 'didn t', aint: 'ain t' };
// "99" is sung "ninety nine", "1999" "nineteen ninety nine"
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const spoken = w => {
  if (!/^(\d{1,2}|[1-9]00|1[1-9]\d\d)$/.test(w)) return w;
  const n = +w, two = k => (k < 20 ? ONES[k] : TENS[Math.floor(k / 10) - 2] + (k % 10 ? ` ${ONES[k % 10]}` : ''));
  if (n < 1000) return n < 100 ? two(n) : `${ONES[n / 100]} hundred`;
  return `${two(Math.floor(n / 100))} ${n % 100 ? two(n % 100) : 'hundred'}`;
};
const sung = s => words(String(s || '').replace(/(\w)in['’](?!\w)/g, '$1ing')).flatMap(w => (SAME[w] || spoken(w)).split(' '));
// How much of what was typed is sung in one place of these lyrics: 0..1 and the line it is on. One pass over the song
// (local alignment): words may be wrong, missing or extra, but have to come in order.
function sungIn(query, lines) {
  const q = sung(query), text = (lines || []).flatMap((l, i) => sung(l).map(w => ({ w, i })));
  if (q.length < 3 || !text.length) return { score: 0, line: '' };
  const memo = new Map(), like = (a, b) => { if (a === b) return 1; const k = `${a} ${b}`; if (!memo.has(k)) memo.set(k, wordMatch(a, b, false)); return memo.get(k); };
  let prev = new Array(q.length + 1).fill(0), from = new Array(q.length + 1).fill(-1), best = 0, line = -1;
  text.forEach(({ w, i }) => {
    const cur = [0], src = [-1];
    for (let k = 1; k <= q.length; k++) {
      const m = like(q[k - 1], w), a = prev[k - 1] + (m || -0.5), b = prev[k] - 0.4, c = cur[k - 1] - 0.4, v = Math.max(0, a, b, c);
      cur[k] = v; src[k] = v === 0 ? -1 : v === a ? (prev[k - 1] > 0 ? from[k - 1] : i) : v === b ? from[k] : src[k - 1];
      if (v > best) { best = v; line = src[k]; }
    }
    prev = cur; from = src;
  });
  return { score: best / q.length, line: line >= 0 ? String(lines[line]).trim() : '' };
}
// Two titles that are the same song: "Girls Just Wanna Have Fun" is "Girls Just Want to Have Fun".
const titleKey = s => sung(splitTitle(s.title).core.join(' ')).join('');
// A music video's title without the uploader's extras: "Gnarls Barkley - Crazy (Official Video) [4K Remaster]" is "Crazy".
function tidy(s) {
  if (!s || s.kind !== 'video') return s;
  let t = String(s.title || '').replace(/\s*[([][^)\]]*\b(official|video|lyrics?|audio|visuali[sz]er|hd|hq|4k)\b[^)\]]*[)\]]/gi, '').trim();
  const m = /^(.+?)\s+[-–—|]\s+(.+)$/.exec(t), by = (s.artists || []).map(a => fold(a && a.name));
  if (m && by.some(a => a && (fold(m[1]).includes(a) || a.includes(fold(m[1]))))) t = m[2];
  return t && t !== s.title ? { ...s, title: t } : s;
}
const SUNG = 0.7;   // "seven of ten words in order": a real memory of the line, not a coincidence
// Reads the lyrics of the likeliest few (the service's order first) and puts the song that has the words on top, the
// best known one if several do (covers sing the same words). wait: what isn't answered by then doesn't count.
async function byLyrics(q, found, listed, p, wait = 2500) {
  const seen = new Set(), key = s => titleKey(s) + '|' + compact(((s.artists || [])[0] || {}).name);
  const few = [found.songs[0], found.topSong, ...listed].filter(s => s && isPlain(s) && !seen.has(key(s)) && seen.add(key(s))).slice(0, 8);
  const need = sung(q.raw).length < 5 ? 0.9 : SUNG;   // three or four words turn up in any song: they have to be right
  const hits = []; let sure = () => {};
  await Promise.race([
    Promise.all(few.map((s, i) => Promise.resolve().then(() => p.lyrics(s)).then(lines => { const h = sungIn(q.raw, lines); if (h.score >= need) hits.push({ s, i, ...h }); if (i < 2 && h.score >= 0.9 && playCount(s.plays) >= 1e8) sure(); }).catch(() => {}))),
    new Promise(r => { sure = r; }),   // the likeliest, famous, and word for word: no need to hear from the others
    new Promise(r => setTimeout(r, wait)),
  ]);
  if (!hits.length) return found;
  // How well the words fit, and how well the song is known (ten times the plays is worth one wrong word in ten); the
  // service's own top result counts as four times as well known.
  const top = found.topSong, value = h => h.score + 0.1 * Math.log10((playCount(h.s.plays) ?? 1e6) * (top && h.s.id === top.id ? 4 : 1) + 1);
  let w = hits.sort((a, b) => value(b) - value(a) || a.i - b.i)[0];
  // Only a cover was listed ("Smells Like Teen Spirit" by Malia J)? Its title finds the one everybody knows.
  const n = playCount(w.s.plays);
  if ((n ?? 0) < 1e8) {
    const title = fold(w.s.title.replace(/[([]?\b(feat|ft)\..*$/i, '')), by = top && w.s.id === top.id;
    let star = await famousOf(title, w.s, p, by ? FAR : 1);
    // the music video is on top but the song itself wasn't listed: from its album
    if (!star && w.s.kind === 'video' && p.original) star = await p.original(title, w.s.artists.map(a => a.name).join(' ')).catch(() => null);
    // the same title can be another song ("Blue"): it has to have the words too
    const h = star && await Promise.race([Promise.resolve().then(() => p.lyrics(star)).then(l => sungIn(q.raw, l)).catch(() => null), new Promise(r => setTimeout(r, wait * 0.8))]);
    if (h && h.score >= SUNG) w = { ...w, s: star };
  }
  const known = found.songs.find(s => s.id === w.s.id) || w.s;
  return { ...found, artist: null, songs: [{ _rank: { grade: 0, S: 0 }, ...known, sung: w.line }, ...found.songs.filter(s => s.id !== w.s.id)] };
}

// The best known plain song of exactly this title, if it has at least `times` the plays of the one in hand; else null.
async function famousOf(text, than, p, times) {
  const core = titleKey(than);
  const list = await p.songs(text).catch(() => []);
  const top = list.filter(s => isPlain(s) && titleKey(s) === core).sort((a, b) => (playCount(b.plays) || 0) - (playCount(a.plays) || 0))[0];
  return top && top.id !== than.id && (playCount(top.plays) || 0) >= times * (playCount(than.plays) ?? 1e6) ? top : null;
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
// p: { songs(q), all(q) -> { top, songs, artists, albums }, suggest(q) -> [strings], and optional: lyrics(song) -> [lines],
// original(title, artist words) -> the song from its own album }
// (each may be cached by the caller)
// opts: { ctx (rankSongs), vocabulary (Set of your words), typing }
// Lanes, in order of cost:
//  1. the query as typed (always; its exact matches are protected: a correction never replaces a grade-3 hit)
//  2. a short single word ("kan"): YouTube's top completion is searched alongside, used only if the word itself has no
//     exact song or artist ("abba" stays ABBA, "kan" becomes Kanye West)
//  3. three words or more that are no well-known song's title: the lyrics of the likeliest songs are read (byLyrics)
//  4. weak results (no grade 2+) on a submitted search: ONE corrected query: from your own words first (artists and
//     songs you know), else YouTube's suggestion; kept only if it finds something better
// Returns { songs, artist, artists, albums, showing (the query actually shown, if not the typed one), lanes }
// The song called `title` by the artist named in `who`, taken from its album page. net and yt are passed in.
async function fromAlbum(title, who, { net, yt }) {
  const want = compact(title), named = new Set(words(who)), is = t => compact(splitTitle(t).core.join(' ')) === want;
  const r = await net(`https://itunes.apple.com/search?term=${encodeURIComponent(`${title} ${who}`)}&entity=song&limit=15`, { timeout: 8 });
  const hit = ((await r.json()).results || []).find(x => is(x.trackName) && words(x.artistName).some(w => w.length >= 3 && named.has(w)) && isPlain({ title: x.trackName, artists: [{ name: x.artistName }] }));
  if (!hit) return null;
  const album = String(hit.collectionName || '').replace(/ - (Single|EP)$/i, ''), artist = fold(hit.artistName);
  const page = (await yt.searchAll(`${album} ${hit.artistName}`, 'albums')).albums.find(a => (a.artists || []).some(n => artist.includes(fold(n))) && titleKey(a) === compact(splitTitle(album).core.join(' ')));
  if (!page) return null;
  return (await yt.album(page.id)).tracks.find(t => is(t.title) && isPlain(t)) || null;
}
// The title fits, but nobody plays this one, and people who type these words go on with more ("one dance" -> "one dance
// drake"): that search is asked for the same title. (YouTube sometimes leaves the original out of the short query.)
async function wellKnown(raw, found, p) {
  const first = found.songs[0], n = first && playCount(first.plays), low = fold(raw);
  if (!first || found.artist || first._rank.grade < 3 || (n != null && n >= 5e8) || titleKey(first) !== sung(raw).join('')) return found;
  const sug = await p.suggest(raw).catch(() => []), top = found.topSong;
  let more = sug.find(x => fold(x).startsWith(`${low} `) && !words(x).some(w => QWORD.has(w) || w === 'lyrics'));
  // the top result is a music video of that title, by someone people do type with it: that's who ("danger zone kenny loggins")
  const star0 = top && top.kind === 'video' && titleKey(top) === titleKey(first) && (top.artists || []).map(a => a && a.name).find(a => words(a).some(w => w.length >= 3 && sug.some(x => words(x).includes(w))));
  if (star0) more = `${raw} ${star0}`;
  if (!more || (first.artists || []).some(a => words(a && a.name).some(w => w.length >= 3 && words(more.slice(raw.length)).includes(w)))) return found;
  // A song people do know leads already: only an artist the whole list lacks is worth another look ("cruel summer"
  // without Taylor Swift), and three times the plays.
  const who = words(more.slice(raw.length)).filter(w => w.length >= 3 && !MINOR.has(w)), quiet = n == null || n < FAMOUS / 2;
  if (!quiet && (!who.length || found.listed.some(s => (s.artists || []).some(a => words(a && a.name).some(w => who.includes(w)))))) return found;
  const other = quiet && p.original ? Promise.resolve().then(() => p.original(raw, more.slice(raw.length))).catch(() => null) : null;   // asked alongside
  const star = await famousOf(more, first, p, quiet ? FAR : 3);
  // Not in any song list ("One Dance" by Drake is missing from YouTube's song search altogether): Apple says which
  // album it's on, and the album page has it. Only when the artist is the one people type after the title.
  if (!star && other) {
    const s = await other;
    return s ? { ...found, songs: [{ ...s, _rank: first._rank }, ...found.songs.filter(x => x.id !== s.id)] } : found;
  }
  return star && playCount(star.plays) >= FAMOUS ? { ...found, songs: [{ ...star, _rank: first._rank }, ...found.songs.filter(s => s.id !== star.id)] } : found;
}
// Could these words be a line of a song? Not when they already name a song people know, or a song and its artist.
function maybeSung(q, first) {
  if (sung(q.raw).length < 3) return false;
  if (!first) return true;
  if (titleKey(first).startsWith(sung(q.raw).join('')) && playCount(first.plays) >= FAMOUS) return false;   // the start of its title
  if (first._rank.grade < 2) return true;
  const n = playCount(first.plays), title = new Set(splitTitle(first.title).core);
  if (q.words.some(w => !title.has(w) && (first.artists || []).some(a => words(a && a.name).includes(w)))) return false;
  return n != null && n < FAMOUS;
}
const SHORT = /^[^\s]{2,8}$/;
async function smartSearch(query, p, opts = {}) {
  const raw = String(query).slice(0, 200).trim(), ctx = opts.ctx || {};
  const run = async text => {
    // hint: who people name after this title ("dreams fleetwood mac"), a small nudge between equally known songs. Usually
    // cached from typing; never waited for longer than the results themselves take.
    let sug = [];
    if (words(text).length <= 4) p.suggest(text).then(l => { sug = l; }, () => {});
    const [songs, all] = await Promise.all([p.songs(text), p.all(text).catch(() => ({ top: null, artists: [], albums: [] }))]);
    const f = fold(text), own = new Set(words(text)), more = sug.find(x => fold(x).startsWith(`${f} `) || fold(x).endsWith(` ${f}`)), hint = new Set(more ? words(more).filter(w => !own.has(w) && !QWORD.has(w)) : []);
    return arrange(text, songs, all, { ...ctx, hint, typing: !!opts.typing && text === raw });
  };
  const lanes = ['typed'];
  if (opts.exact) return { ...(await run(raw)), showing: null, lanes };   // "search for what I typed"
  if (SHORT.test(raw) && !/^\d+$/.test(raw)) {
    const low = fold(raw);
    let decided = false;   // the typed word turned out exact: a completion that hasn't started yet never starts
    const sugs = p.suggest(raw).catch(() => []);
    const other = sugs.then(list => list.find(x => fold(x).startsWith(low) && fold(x) !== low) || null).catch(() => null)
      .then(c => (c && !decided ? run(c).then(r => ({ r, c })).catch(() => null) : null));
    const typed = await run(raw);
    // the word is exact when the service itself reads it that way: its top result is an artist or song of that name
    // (songs that merely share the word, e.g. obscure tracks called "Kan", don't block the completion). Exact: shown at
    // once, without waiting for the completion's searches.
    // An artist of that name counts only if people search for them ("kan" is on nobody's mind but Kanye's), and so does a
    // well-known song the service puts first ("espreso").
    const star = typed.songs[0], n = star && star._rank.grade >= 1 ? playCount(star.plays) : null;
    const known = n != null && n >= FAMOUS && !typed.artist && (star._rank.grade === 3 || (typed.topSong && typed.topSong.id === star.id));
    const exact = known || (typed.artist && fold(typed.artist.name) === low && (await sugs).some(x => fold(x) === low)) || (typed.topSong && fold(splitTitle(typed.topSong.title).core.join(' ')) === low);
    if (exact) {
      decided = true;
      const done = settled(plan(raw), star, ctx) || (ctx.wrong || {})[plan(raw).key] ? typed : await wellKnown(raw, typed, p);
      return { ...done, showing: null, lanes };
    }
    const alt = await other;
    if (alt && (bestGrade(alt.r.songs) >= bestGrade(typed.songs) || alt.r.artist)) return { ...alt.r, showing: alt.c, lanes: ['typed', 'completion'] };
    return { ...typed, showing: null, lanes };
  }
  // A submitted search that might need correcting: YouTube's suggestion is asked for alongside (usually already cached
  // from typing), so a weak result doesn't wait for it afterwards.
  const local = !opts.typing && raw.length >= 4 && opts.vocabulary ? correct(raw, opts.vocabulary) : null;
  const sugP = !opts.typing && raw.length >= 4 && !local ? p.suggest(raw).catch(() => []) : null;
  let typed = await run(raw);
  // nothing more to look for when you settled it yourself, or refused an answer to this very query
  const own = settled(plan(raw), typed.songs[0], ctx) || !!Object.keys((ctx.wrong || {})[plan(raw).key] || {}).length;
  if (!opts.typing && !own && p.lyrics && maybeSung(plan(raw), typed.songs[0])) {
    typed = await byLyrics(plan(raw), typed, typed.listed, p, opts.lyricWait);
    if (typed.songs[0] && typed.songs[0].sung) return { ...typed, showing: null, lanes: ['typed', 'lyrics'] };
  }
  // Half a title ("how to sa") that matches nothing people play: what they usually go on to type.
  if (opts.typing && !own && raw.length >= 5 && (playCount((typed.songs[0] || {}).plays) ?? 0) < FAMOUS / 2) {
    const c = (await p.suggest(raw).catch(() => []))[0], low = fold(raw);
    const alt = c && fold(c).startsWith(low) && fold(c) !== low && await run(c).catch(() => null), star = alt && alt.songs[0];
    if (star && star._rank.grade >= 2 && playCount(star.plays) >= FAMOUS) return { ...alt, showing: null, lanes: ['typed', 'completion'] };
  }
  if (!own) typed = await wellKnown(raw, typed, p);
  // One slip in the name of a song everybody plays, and the service understood it ("californicatiom"): nothing to correct.
  const lead1 = typed.songs[0], got = lead1 && lead1._rank.grade === 1 && playCount(lead1.plays) >= FAMOUS && lead1.id === (typed.listed[0] || {}).id;
  if (opts.typing || got || bestGrade(typed.songs) >= 2 || typed.artist || raw.length < 4) return { ...typed, showing: null, lanes };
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
  // Everything found, in the service's own order: the songs-only list and the songs of the mixed answer.
  const ids = new Set(), listed = [...(songs || []), ...((all && all.songs) || [])].filter(s => s && !ids.has(s.id) && ids.add(s.id));
  // The top result is often the music video: the same song in the list stands in for it (it has the album's sound).
  const same = (a, b) => titleKey(a) === titleKey(b) && (a.artists || []).some(x => (b.artists || []).some(y => fold(x.name) === fold(y.name)));
  let topSong = top && top.type !== 'artist' ? tidy(top.song || null) : null;
  if (topSong) topSong = listed.find(s => s.id === topSong.id) || listed.find(s => isPlain(s) && same(s, topSong)) || topSong;
  const list = topSong && !ids.has(topSong.id) ? [topSong, ...listed] : listed;
  let ranked = rankSongs(q, list, { ...ctx, topId: topSong ? topSong.id : null });
  // "clint eastwood" is a singer nobody plays here and a Gorillaz song everybody knows: then the song is the answer.
  if (artist) {
    const by = s => (s.artists || []).some(a => a.id === artist.id || fold(a.name) === fold(artist.name)), most = f => Math.max(0, ...ranked.filter(f).map(s => playCount(s.plays) || 0));
    const called = most(s => !by(s) && isPlain(s) && titleKey(s) === sung(text).join(''));
    if (called >= FAMOUS && called >= FAR * most(by)) { all = { ...all, artists: [artist, ...((all && all.artists) || []).filter(a => a.id !== artist.id)] }; artist = null; }
  }
  if (artist) {
    const theirs = s => (s.artists || []).some(a => a.id === artist.id || fold(a.name) === fold(artist.name));
    // Only the artist's name was typed ("abba"): their songs are the exact matches. Otherwise their songs go first
    // among equally good matches, never ahead of a better-graded one.
    const artistOnly = q.words.every(x => words(artist.name).some(w => wordMatch(x, w, q.typing) > 0)) || compact(artist.name) === q.compact;
    ranked = ranked.map((s, i) => ({ s, i, k: (artistOnly && theirs(s) ? 3 : s._rank.grade) * 2 + (theirs(s) ? 1 : 0) })).sort((a, b) => b.k - a.k || a.i - b.i).map(x => x.s);
  } else ranked = lead(q, ranked, listed, topSong, ctx);
  // The same recording from the single and from the album, one row (your own copy, ranked higher, is the one kept)
  const twice = new Set();
  ranked = ranked.filter(s => { const k = recording(s); return !s.plays || (!twice.has(k) && twice.add(k)); });
  return { songs: ranked, listed, artist, topSong, artists: (all && all.artists) || [], albums: (all && all.albums) || [] };
}

module.exports = { smartSearch, arrange, fold, words, compact, osa, wordMatch, splitTitle, versionsOf, plan, judge, scoreS, rankSongs, playCount, lead, sungIn, fromAlbum, bestGrade, correct, vocabularyOf, QUALIFIERS };

;(window.OrbitCore = window.OrbitCore || {}).search = module.exports;
})();
