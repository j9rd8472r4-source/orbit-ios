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

const wordsOf = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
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
  const get = async url => {
    const r = await fetcher(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`lyrics service ${r.status}`);
    return r.json();
  };
  const shape = (d, list, length) => d && {
    synced: timed(d, list, length),
    plain: d.plainLyrics ? String(d.plainLyrics).split(/\r?\n/) : [],
    instrumental: !!d.instrumental,
  };

  return {
    // -> { synced: [{t, text}], plain: [line], instrumental } or null when LRCLIB has nothing. Network errors throw (nothing cached).
    async forTrack(track) {
      const key = `lyrics:${track.id}`;
      const hit = cache.get(key), had = hit && hit.data.found ? hit.data.lyrics : null;   // ones kept from before word times were read (no v) are asked for once more
      if (hit && (had ? hit.data.v === 3 || !(had.synced || []).length : Date.now() - hit.at < 864e5)) return hit.data.lyrics;
      if (had) {   // nobody waits for that: it is there the next time, and only if the lines are still the same ones
        ask(track).then(now => { const same = now && now.synced.length === had.synced.length && now.synced.every((l, i) => l.t === had.synced[i].t && l.text === had.synced[i].text); cache.set(key, { found: true, v: 3, lyrics: same ? now : had }); }).catch(() => {});
        return had;
      }
      const lyrics = await ask(track);
      cache.set(key, { found: !!lyrics, v: 3, lyrics });
      return lyrics;
    },
  };
  async function ask(track) {
      const title = cleanTitle(track.title), artist = ((track.artists || [])[0] || {}).name || '';
      const q = new URLSearchParams({ track_name: title, artist_name: artist });
      if (track.album) q.set('album_name', track.album);
      if (track.duration) q.set('duration', String(Math.round(track.duration)));
      // the other entries of the song may have the word times when this one doesn't; nobody waits long for those
      const close = x => !track.duration || !x.duration || Math.abs(x.duration - track.duration) <= 4, others = get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`), list = others.then(x => (Array.isArray(x) ? x.filter(close) : []), () => []);
      let found = await get(`${API}/get?${q}`);
      if (!found) {   // looser: search by title + artist; prefer synced lyrics of about the same length
        const all = (await others) || [];
        found = all.find(x => x.syncedLyrics && close(x)) || all.find(x => x.plainLyrics && close(x)) || null;
      }
      return shape(found, found && found.syncedLyrics ? await Promise.race([list, new Promise(f => setTimeout(f, 700, []))]) : [], track.duration);
  }
}

module.exports = { parseLrc, parseWords, timed, cleanTitle, createLyrics };

;(window.OrbitCore = window.OrbitCore || {}).lyrics = module.exports;
})();
