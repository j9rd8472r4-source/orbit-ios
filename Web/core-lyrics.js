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

// LRCLIB often has a dozen entries for one song, made by ear for different uploads; the first one can sit seconds off. The entry
// to trust is the one most others agree with line by line (within half a second); between equals, the one closest in length.
const wordsOf = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function choose(list, length) {
  const all = (list || []).filter(x => x && x.syncedLyrics).map(x => { const at = new Map(), lines = parseLrc(x.syncedLyrics); for (const l of lines) { const k = wordsOf(l.text); if (k.length > 3 && !at.has(k)) at.set(k, l.t); } return { x, at, n: lines.length, off: length && x.duration ? Math.abs(x.duration - length) : 1, votes: 0 }; }).filter(c => c.n).slice(0, 24);
  for (const a of all) for (const b of all) {
    if (a === b) continue; const d = []; for (const [k, t] of a.at) if (b.at.has(k)) d.push(Math.abs(b.at.get(k) - t));
    if (d.length >= Math.min(5, a.at.size) && d.length && d.sort((p, q) => p - q)[d.length >> 1] <= .5) a.votes++;
  }
  return all.length ? all.sort((a, b) => b.votes - a.votes || a.off - b.off)[0].x : null;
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
    // 6.6.1: the quick lookup's answer is compared with the other entries of the song (choose), which gets 2.5 s in all
    const errs = [], began = Date.now(), wait = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
    const loose = get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`, 12).catch(e => { errs.push(e); return undefined; });
    const cached = await get(`${API}/get-cached?${q}`, 6).catch(() => undefined);
    if (cached && cached.instrumental && !cached.syncedLyrics) return cached;
    if (cached && cached.syncedLyrics) { const more = await Promise.race([loose, wait(2500 - (Date.now() - began))]); return choose([cached, ...(Array.isArray(more) ? more : []).filter(x => x.id !== cached.id && close(x))], track.duration) || cached; }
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
    if (first) return first;
    const plain = (ex && ex.plainLyrics && ex) || (cached && cached.plainLyrics && cached) || list.find(x => x.plainLyrics && close(x)) || null;
    // nothing, and a request failed: unknown, not "no lyrics" (thrown, so it isn't cached as missing and is retried)
    if (!plain && errs.length) throw errs[0];
    return plain;
  }

  return {
    // -> { synced: [{t, text}], plain: [line], instrumental } or null when LRCLIB has nothing. Network errors throw (nothing cached).
    async forTrack(track) {
      // 6.6.1: lyrics3, with the length they were looked up for. The real length of a song is often only known once it plays (a
      // video swapped for its catalogue recording): more than 2 s off means other lyrics, so they are looked up again.
      const key = `lyrics3:${track.id}`, hit = cache.get(key), old = hit || cache.get(`lyrics2:${track.id}`);
      if (hit && (hit.data.found || Date.now() - hit.at < 864e5) && !(hit.data.len && track.duration && Math.abs(hit.data.len - track.duration) > 2)) return hit.data.lyrics;
      if (inflight.has(key)) return inflight.get(key);
      const job = lookup(track).then(found => { const lyrics = shape(found); cache.set(key, { found: !!lyrics, lyrics, len: track.duration || 0 }); return lyrics; })
        .catch(e => { if (old && old.data && old.data.lyrics) return old.data.lyrics; throw e; });   // a throw is never cached; without internet the lyrics from before still show
      inflight.set(key, job); job.finally(() => inflight.delete(key)).catch(() => {});
      return job;
    },
  };
}

module.exports = { choose, parseLrc, cleanTitle, createLyrics };

;(window.OrbitCore = window.OrbitCore || {}).lyrics = module.exports;
})();
