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
  const shape = d => d && {
    synced: parseLrc(d.syncedLyrics),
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
    const cached = await get(`${API}/get-cached?${q}`, 6).catch(() => undefined);
    if (cached && cached.syncedLyrics) return cached;
    const errs = [];
    const exact = get(`${API}/get?${q}`, 22).catch(e => { errs.push(e); return undefined; });
    const loose = get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`, 12).catch(e => { errs.push(e); return undefined; });
    const list = (await loose) || [];
    const synced = list.find(x => x.syncedLyrics && close(x));
    const ex = await exact;
    if (ex && ex.syncedLyrics) return ex;
    if (synced) return synced;
    const plain = (ex && ex.plainLyrics && ex) || (cached && cached.plainLyrics && cached) || list.find(x => x.plainLyrics && close(x)) || null;
    if (!plain && errs.length >= 2) throw errs[0];   // nothing answered: a network problem, not "no lyrics" (nothing cached)
    return plain;
  }

  return {
    // -> { synced: [{t, text}], plain: [line], instrumental } or null when LRCLIB has nothing. Network errors throw (nothing cached).
    async forTrack(track) {
      const key = `lyrics2:${track.id}`;   // 4.4: lyrics2 (4.3 kept a plain-only answer for good even when a synced one existed)
      const hit = cache.get(key);
      if (hit && (hit.data.found || Date.now() - hit.at < 864e5)) return hit.data.lyrics;
      if (inflight.has(key)) return inflight.get(key);
      const job = lookup(track).then(found => { const lyrics = shape(found); cache.set(key, { found: !!lyrics, lyrics }); return lyrics; });
      inflight.set(key, job); job.finally(() => inflight.delete(key)).catch(() => {});
      return job;
    },
  };
}

module.exports = { parseLrc, cleanTitle, createLyrics };

;(window.OrbitCore = window.OrbitCore || {}).lyrics = module.exports;
})();
