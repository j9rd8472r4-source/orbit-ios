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
  const shape = d => d && {
    synced: parseLrc(d.syncedLyrics),
    plain: d.plainLyrics ? String(d.plainLyrics).split(/\r?\n/) : [],
    instrumental: !!d.instrumental,
  };

  return {
    // -> { synced: [{t, text}], plain: [line], instrumental } or null when LRCLIB has nothing. Network errors throw (nothing cached).
    async forTrack(track) {
      const key = `lyrics:${track.id}`;
      const hit = cache.get(key);
      if (hit && (hit.data.found || Date.now() - hit.at < 864e5)) return hit.data.lyrics;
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
      const lyrics = shape(found);
      cache.set(key, { found: !!lyrics, lyrics });
      return lyrics;
    },
  };
}

module.exports = { parseLrc, cleanTitle, createLyrics };

;(window.OrbitCore = window.OrbitCore || {}).lyrics = module.exports;
})();
