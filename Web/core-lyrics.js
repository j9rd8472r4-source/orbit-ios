(function () {
var module = { exports: {} };
// Song lyrics from LRCLIB (lrclib.net): a free, open lyrics database with time-synced (LRC) lyrics. No key needed.
// Results are cached in the local database: found lyrics for good, misses for a day (LRCLIB grows over time).
const API = 'https://lrclib.net/api';

// "[01:02.34] line" -> { t: 62.34, text: 'line' }. Several stamps on one line repeat it; lines without a stamp are dropped.
function parseLrc(lrc) {
  const out = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push({ t: +m[1] * 60 + +m[2], text });
  }
  return out.sort((a, b) => a.t - b.t);
}

// LRCLIB also has word times for many songs (its "lyricsfile"). They are made in many ways and some are poor, so a file that squeezes many
// words together is left alone. -> [[word, time], ...] in order
function parseWords(file) {
  const out = [], plain = v => { v = v.trim(); if (v[0] === '"') { try { return JSON.parse(v); } catch { return ''; } } return v[0] === "'" ? v.slice(1, -1).replace(/''/g, "'") : v; }; let gaps = 0, tight = 0;
  for (const part of (String(file || '').split(/\r?\nlines:/)[1] || '').split(/\n- text: /).slice(1)) {
    const at = /\n  start_ms: (\d+)/.exec(part), W = []; if (!at) continue;
    for (const m of part.matchAll(/\n  - text: (.*)\r?\n    start_ms: (\d+)/g)) for (const w of plain(m[1]).split(/\s+/).filter(Boolean)) W.push([w, +m[2] / 1000]);
    for (let i = 1; i < W.length; i++) { gaps++; if (W[i][1] - W[i - 1][1] < 0.07) tight++; }
    out.push(...W);
  }
  return gaps > 20 && tight < gaps * 0.2 ? out : [];
}

// Catalogue titles carry extras that lyric databases don't: "(feat. X)", "[Official Video]", "- Remastered 2011".
const cleanTitle = t => String(t || '')
  .replace(/\s*[([](feat\.?|ft\.?|with|prod\.?|official|lyric|audio|video|visuali[sz]er|remaster)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+[^-]*(remaster|version|edit|mix|live|mono|stereo)[^-]*$/i, '')
  .trim();

// LRCLIB often has a dozen entries for one song, made by ear for different uploads; the first one can sit seconds off. The entry
// to trust is the one most others agree with line by line (within half a second, and the closer the more it counts); between equals, the one closest in length.
const wordsOf = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function choose(list, length) {
  const all = (list || []).filter(x => x && x.syncedLyrics).map(x => { const at = new Map(), lines = parseLrc(x.syncedLyrics); for (const l of lines) { const k = wordsOf(l.text); if (k.length > 3 && !at.has(k)) at.set(k, l.t); } return { x, at, n: lines.length, off: length && x.duration ? Math.abs(x.duration - length) : 1, votes: 0 }; }).filter(c => c.n).slice(0, 24);
  // a video of the song with an intro is a few seconds longer, and so are its times: with two or more of the song's own length, only those
  const same = length ? all.filter(c => c.off <= 1.5) : []; if (same.length > 1) all.splice(0, all.length, ...same);
  for (const a of all) for (const b of all) {
    if (a === b) continue; const d = []; for (const [k, t] of a.at) if (b.at.has(k)) d.push(Math.abs(b.at.get(k) - t));
    const mid = d.length >= Math.min(5, a.at.size) && d.length ? d.sort((p, q) => p - q)[d.length >> 1] : 9; if (mid <= .5) a.votes += 1 - mid;
  }
  return all.length ? all.sort((a, b) => b.votes - a.votes || a.off - b.off)[0].x : null;
}

// Puts a file's word times on the lines. Its lines and theirs are often cut differently and sit a few tenths apart (on Blinding Lights 1 line of
// 35 had the same time), so the words are matched one by one through the whole song, each only to one sung at about that moment.
// Only the spacing inside a line is taken: checked against the sound, the files often run late or early as a whole, and the lines were the
// better of the two (Espresso: 56% of words within a tenth of a second this way, 2% when the lines were moved to the file). A file whose
// lines wander against the lyrics' own is a poor one. -> new lines with l.w, a time for every word, or null
const WANDER = .15;   // seconds
const tokens = text => text.split(/(\([^)]+\))/).flatMap(p => (/^\([^)]+\)$/.test(p) ? p.slice(1, -1) : p).split(/\s+/).filter(Boolean));
function fit(lines, file) {
  const A = [], F = file.map(([w, t]) => [wordsOf(w), t]).filter(f => f[0]), L = lines.map(l => ({ ...l }));
  L.forEach((l, n) => { const W = tokens(l.text), end = Math.min(l.t + 6, (L[n + 1] || { t: l.t + 6 }).t); l.n = W.length; W.forEach((w, i) => { const k = wordsOf(w); if (k) A.push({ k, n, i, t: l.t + (end - l.t) * .8 * i / W.length }); }); });
  const a = A.length, b = F.length; if (a < 8 || b < 8 || a * b > 4e6) return null;
  const S = new Float32Array((a + 1) * (b + 1)), at = (i, j) => i * (b + 1) + j, ids = new Map(), id = k => { if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); }, AK = Int32Array.from(A, x => id(x.k)), FK = Int32Array.from(F, f => id(f[0])), AT = Float64Array.from(A, x => x.t), FT = Float64Array.from(F, f => f[1]);
  const worth = (i, j) => { if (AK[i] !== FK[j]) return 0; const d = Math.abs(AT[i] - FT[j]); return d < 3 ? 1 - d * .1 : 0; };
  for (let i = a - 1; i >= 0; i--) for (let j = b - 1; j >= 0; j--) { const w = worth(i, j); S[at(i, j)] = Math.max(S[at(i + 1, j)], S[at(i, j + 1)], w ? w + S[at(i + 1, j + 1)] : 0); }
  let hits = 0; const late = []; for (let i = 0, j = 0; i < a && j < b;) { const w = worth(i, j); if (w && S[at(i, j)] === Math.fround(w + S[at(i + 1, j + 1)])) { const l = L[A[i].n]; (l.w ??= Array(l.n).fill(null))[A[i].i] = F[j][1]; if (!A[i].i) late.push(F[j][1] - l.t); hits++; i++; j++; } else if (S[at(i, j)] === S[at(i + 1, j)]) i++; else j++; }
  if (hits < a * .7 || late.length < 4) return null; const mid = v => v.sort((p, q) => p - q)[v.length >> 1], off = mid(late); if (mid(late.map(v => Math.abs(v - off))) > WANDER) return null;
  L.forEach((l, n) => {
    const W = l.w, had = W ? W.filter(v => v != null).length : 0, size = l.n; delete l.n; if (had < size * .6 || !had) { delete l.w; return; }
    for (let i = 0; i < size; i++) { if (W[i] != null) continue; let z = i; while (z < size && W[z] == null) z++; const to = z < size ? W[z] : null, from = i ? W[i - 1] : to - .25 * z, gap = to == null ? .28 : (to - from) / (z - i + (i ? 1 : 0)); for (let q = i; q < z; q++) W[q] = i ? from + gap * (q - i + 1) : from + gap * q; i = z; }
    const first = W[0]; l.w = W.map(v => Math.round((l.t + Math.max(0, v - first)) * 1000) / 1000);
  });
  return L;
}
// The word times to use: LRCLIB keeps them per entry, so the file most entries agree with is taken, and none that disagrees with the lines chosen
function timed(x, list, length) {
  const lines = parseLrc(x.syncedLyrics), seen = new Set(), all = [x, ...(list || []).filter(y => y && y.id !== x.id)].filter(y => y.syncedLyrics).slice(0, 24), near = lrc => { const m = new Map(); for (const l of lrc) { const k = wordsOf(l.text); if (k.length > 3 && !m.has(k)) m.set(k, l.t); } return m; }, ears = all.map(y => near(parseLrc(y.syncedLyrics))); let best = null;
  for (const y of all) { if (!y.hasWordSync || seen.has(y.lyricsfile)) continue; seen.add(y.lyricsfile); const W = parseWords(y.lyricsfile); if (!W.length) continue;
    const at = near([...String(y.lyricsfile).matchAll(/\n- text: (.*)\r?\n  start_ms: (\d+)/g)].map(m => ({ text: m[1].replace(/''/g, "'"), t: +m[2] / 1000 }))), ok = ears.map(e => { const d = []; for (const [k, t] of at) if (e.has(k)) d.push(Math.abs(e.get(k) - t)); return d.length >= Math.min(5, e.size) && d.length > 0 && d.sort((p, q) => p - q)[d.length >> 1] <= .6; }), votes = ok.filter(Boolean).length, off = length && y.duration ? Math.abs(y.duration - length) : 1;
    if (votes >= ears.length / 2 && (!best || votes > best.votes || (votes === best.votes && off < best.off))) best = { W, votes, off }; }
  return (best && fit(lines, best.W)) || lines;
}

// cache: { get(key) -> {data, at} | null, set(key, data) } (main/db.js getCache/setCache)
function createLyrics({ cache, fetcher = fetch, userAgent = 'Orbit (personal music player)' }) {
  // Orbit 4.4: /get can take well over 8 s on a song LRCLIB hasn't looked up before (it asks other sources), which used to
  // throw, cache nothing and leave the karaoke view and pop-up lyrics empty until you opened them again. Now the fast
  // cached lookup goes first, the slow /get and the /search run together with longer time limits, a synced result wins
  // over a plain one, and two asks for the same song share one lookup.
  const get = async (url, timeout = 10) => {
    const r = await fetcher(url, { headers: { 'User-Agent': userAgent }, timeout, signal: AbortSignal.timeout(timeout * 1000 + 500) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`lyrics service ${r.status}`);
    return r.json();
  };
  const shape = (d, list, length) => d && {
    synced: timed(d, list, length),
    plain: d.plainLyrics ? String(d.plainLyrics).split(/\r?\n/) : [],
    instrumental: !!d.instrumental,
  };
  const inflight = new Map();

  async function lookup(track) {
    const title = cleanTitle(track.title), artist = ((track.artists || [])[0] || {}).name || '';
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    if (track.album) q.set('album_name', track.album);
    if (track.duration) q.set('duration', String(Math.round(track.duration)));
    const close = x => !track.duration || !x.duration || Math.abs(x.duration - track.duration) <= 4;
    // 6.6.1: the quick lookup's answer is compared with the other entries of the song (choose), which gets 2.5 s in all
    const errs = [], began = Date.now(), wait = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
    const loose = get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`, 12).catch(e => { errs.push(e); return undefined; });
    const cached = await get(`${API}/get-cached?${q}`, 6).catch(() => undefined);
    if (cached && cached.instrumental && !cached.syncedLyrics) return { x: cached };
    // x: the entry to show, list: the others of this song (they may have the word times)
    const compare = async x => { const more = await Promise.race([loose, wait(2500 - (Date.now() - began))]), list = (Array.isArray(more) ? more : []).filter(y => y.id !== x.id && close(y)); return { x: choose([x, ...list], track.duration) || x, list: [x, ...list] }; };
    if (cached && cached.syncedLyrics) return compare(cached);
    // Orbit 4.5 (audit #6): the first good answer wins at once. A synced search result whose length matches the song
    // (within 4 s) or the exact lookup's synced (or instrumental) answer, whichever comes first; nobody waits for the
    // slower request. An instrumental answer is an answer. One overall budget (20 s), not stacked waits.
    const exact = get(`${API}/get?${q}`, 18).catch(e => { errs.push(e); return undefined; });
    let ex, list = [];
    let cap; const first = await new Promise(res => {
      let left = 2;
      const done = () => { if (--left === 0) res(null); };
      exact.then(v => { ex = v; if (v && (v.syncedLyrics || v.instrumental)) res(v); done(); });
      loose.then(v => { list = v || []; const s = choose(list.filter(close), track.duration); if (s) res(s); done(); });
      cap = setTimeout(() => res(null), 20000);
    });
    clearTimeout(cap);
    if (first) return first.syncedLyrics ? compare(first) : { x: first };
    const plain = (ex && ex.plainLyrics && ex) || (cached && cached.plainLyrics && cached) || list.find(x => x.plainLyrics && close(x)) || null;
    // nothing, and a request failed: unknown, not "no lyrics" (thrown, so it isn't cached as missing and is retried)
    if (!plain && errs.length) throw errs[0];
    return { x: plain };
  }

  return {
    // -> { synced: [{t, text}], plain: [line], instrumental } or null when LRCLIB has nothing. Network errors throw (nothing cached).
    async forTrack(track) {
      // 6.6.1: lyrics3, with the length they were looked up for. The real length of a song is often only known once it plays (a
      // video swapped for its catalogue recording): more than 2 s off means other lyrics, so they are looked up again.
      const key = `lyrics3:${track.id}`, hit = cache.get(key), old = hit || cache.get(`lyrics2:${track.id}`);
      if (hit && (hit.data.found || Date.now() - hit.at < 864e5) && !(hit.data.len && track.duration && Math.abs(hit.data.len - track.duration) > 2)) return hit.data.lyrics;
      if (inflight.has(key)) return inflight.get(key);
      const job = lookup(track).then(found => { const lyrics = shape(found.x, found.list, track.duration); cache.set(key, { found: !!lyrics, lyrics, len: track.duration || 0 }); return lyrics; })
        .catch(e => { if (old && old.data && old.data.lyrics) return old.data.lyrics; throw e; });   // a throw is never cached; without internet the lyrics from before still show
      inflight.set(key, job); job.finally(() => inflight.delete(key)).catch(() => {});
      return job;
    },
  };
}

module.exports = { choose, timed, parseWords, parseLrc, cleanTitle, createLyrics };

;(window.OrbitCore = window.OrbitCore || {}).lyrics = module.exports;
})();
