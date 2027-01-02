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
// words together is left alone. -> Map: the line's time in ms -> [[word, time], ...]
function parseWords(file) {
  const out = new Map(), plain = v => { v = v.trim(); if (v[0] === '"') { try { return JSON.parse(v); } catch { return ''; } } return v[0] === "'" ? v.slice(1, -1).replace(/''/g, "'") : v; }; let gaps = 0, tight = 0;
  for (const part of (String(file || '').split(/\r?\nlines:/)[1] || '').split(/\n- text: /).slice(1)) {
    const at = /\n  start_ms: (\d+)/.exec(part), W = []; if (!at) continue;
    for (const m of part.matchAll(/\n  - text: (.*)\r?\n    start_ms: (\d+)/g)) for (const w of plain(m[1]).split(/\s+/).filter(Boolean)) W.push([w, +m[2] / 1000]);
    for (let i = 1; i < W.length; i++) { gaps++; if (W[i][1] - W[i - 1][1] < 0.07) tight++; }
    if (W.length) out.set(+at[1], W);
  }
  return gaps > 20 && tight < gaps * 0.2 ? out : new Map();
}

// Catalogue titles carry extras that lyric databases don't: "(feat. X)", "[Official Video]", "- Remastered 2011".
const cleanTitle = t => String(t || '')
  .replace(/\s*[([](feat\.?|ft\.?|with|prod\.?|official|lyric|audio|video|visuali[sz]er|remaster)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+[^-]*(remaster|version|edit|mix|live|mono|stereo)[^-]*$/i, '')
  .trim();

// cache: { get(key) -> {data, at} | null, set(key, data) } (main/db.js getCache/setCache)
function createLyrics({ cache, fetcher = fetch, userAgent = 'Orbit (personal music player)' }) {
  const get = async url => {
    const r = await fetcher(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`lyrics service ${r.status}`);
    return r.json();
  };
  const timed = d => { const L = parseLrc(d.syncedLyrics), W = d.hasWordSync ? parseWords(d.lyricsfile) : new Map(); for (const l of L) { const w = ([...W].find(([ms]) => Math.abs(ms / 1000 - l.t) < .015) || [])[1]; if (w && w.map(x => x[0]).join(' ') === l.text.split(/\s+/).join(' ')) l.w = w.map(x => x[1]); } return L; };   // l.w: a time for every word, good to a tenth of a second or so
  const shape = d => d && {
    synced: timed(d),
    plain: d.plainLyrics ? String(d.plainLyrics).split(/\r?\n/) : [],
    instrumental: !!d.instrumental,
  };

  return {
    // -> { synced: [{t, text}], plain: [line], instrumental } or null when LRCLIB has nothing. Network errors throw (nothing cached).
    async forTrack(track) {
      const key = `lyrics:${track.id}`;
      const hit = cache.get(key), had = hit && hit.data.found ? hit.data.lyrics : null;   // ones kept from before word times were read (no v) are asked for once more
      if (hit && (had ? hit.data.v === 2 || !(had.synced || []).length : Date.now() - hit.at < 864e5)) return hit.data.lyrics;
      if (had) {   // nobody waits for that: it is there the next time, and only if the lines are still the same ones
        ask(track).then(now => { const same = now && now.synced.length === had.synced.length && now.synced.every((l, i) => l.t === had.synced[i].t && l.text === had.synced[i].text); cache.set(key, { found: true, v: 2, lyrics: same ? now : had }); }).catch(() => {});
        return had;
      }
      const lyrics = await ask(track);
      cache.set(key, { found: !!lyrics, v: 2, lyrics });
      return lyrics;
    },
  };
  async function ask(track) {
      const title = cleanTitle(track.title), artist = ((track.artists || [])[0] || {}).name || '';
      const q = new URLSearchParams({ track_name: title, artist_name: artist });
      if (track.album) q.set('album_name', track.album);
      if (track.duration) q.set('duration', String(Math.round(track.duration)));
      let found = await get(`${API}/get?${q}`);
      if (!found) {   // looser: search by title + artist; prefer synced lyrics of about the same length
        const list = (await get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`)) || [];
        const close = x => !track.duration || !x.duration || Math.abs(x.duration - track.duration) <= 4;
        found = list.find(x => x.syncedLyrics && close(x)) || list.find(x => x.plainLyrics && close(x)) || null;
      }
      return shape(found);
  }
}

module.exports = { parseLrc, parseWords, cleanTitle, createLyrics };

;(window.OrbitCore = window.OrbitCore || {}).lyrics = module.exports;
})();
