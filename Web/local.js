'use strict';
// The phone's own Orbit: catalogue (phone/yt.js), library, history, Home and stats all live on the phone, so the app works
// anywhere: no PC needed. The PC is a nice extra: when one is linked and reachable, likes, playlists and plays sync both
// ways (see sync()), and a song YouTube won't give the phone directly is streamed through the PC instead.
//
// Same answers as the PC's API (main/api.js), so app.js calls orbitLocal.call(name, args) exactly as it called the PC.
// Storage: one JSON document. In the iPhone app the app keeps it in a file (saved through the `orbit` bridge, handed back
// as window.orbitSaved on launch); in the laptop preview, localStorage.
// HTTP goes through `net` (same-origin /net): the iPhone app does it natively, the preview through the PC.
(function () {
  const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit);
  const CODE = decodeURIComponent((location.hash.match(/code=([^&]+)/) || [])[1] || '');
  const KEY = 'orbitLibrary';
  const { computeStats } = window.OrbitCore.stats, Search = window.OrbitCore.search, Discover = window.OrbitCore.discover;
  const { parseFeed, matchArtists, newest, originalOf, pagePictures } = window.OrbitCore.news, { createLyrics } = window.OrbitCore.lyrics;

  // ---- HTTP (see the header). r: { url, method, headers, body, timeout }
  async function net(url, o = {}) {
    const r = await fetch(`net?r=${encodeURIComponent(JSON.stringify({ url, method: o.method || 'GET', headers: o.headers || {}, body: o.body, timeout: o.timeout || 20 }))}`,
      { headers: CODE ? { Authorization: `Bearer ${CODE}` } : {} });
    if (r.status === 599) throw new Error((await r.text()) || 'No connection.');   // the request itself failed (offline, timeout)
    return { status: r.status, ok: r.ok, json: () => r.json(), text: () => r.text() };
  }
  const yt = window.OrbitYT.createYT({ net });
  window.orbitFetch = net;   // Orbit Lab: meta.js (album covers, artist pictures and logos, discography)

  // ---- storage
  const blank = { v: 1, likes: [], playlists: [], history: [], searches: [], searchFx: { picks: {}, wrong: {} }, cache: {}, nextId: 1, pc: null, base: null };
  let D;
  try { D = NATIVE ? window.orbitSaved : JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { D = null; }
  D = { ...blank, ...(D && D.v === 1 ? D : {}) };
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const s = JSON.stringify(D);
      if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'save', data: s });
      else try { localStorage.setItem(KEY, s); } catch { /* full or private: the session still works */ }
      offlineKeep();
    }, 300);
    syncSoon();
  }

  // ---- offline: songs kept on the phone (the app's Downloads.swift keeps the files, one per song id). Every song you
  // play is kept automatically (the oldest-played make room once app.config.js offline.autoMB is used), and every song
  // of a playlist you downloaded is kept for as long as it's downloaded. One file per song serves every list, so a song
  // from downloaded playlist A plays offline in playlist C too.
  let offline = { ids: new Set(), bytes: 0, failed: {} }, keptSig = null;
  window.orbitOffline = st => {
    offline = { ids: new Set(Array.isArray(st && st.ids) ? st.ids : []), bytes: +(st && st.bytes) || 0, failed: (st && st.failed) || {} };
    window.dispatchEvent(new Event('orbit-offline'));
  };
  const offlinePlaylists = () => D.playlists.filter(p => (D.offlinePl || []).includes(p.id));
  // Everything to keep: downloaded playlists, and the whole library after Download all (Library). Songs whose download was
  // removed in Settings stay away until their playlist, or everything, is downloaded again.
  const libraryTracks = () => { const m = new Map(); for (const t of [...D.likes.map(l => l.t), ...D.playlists.flatMap(p => p.tracks)]) if (t && t.id && !m.has(t.id)) m.set(t.id, t); return m; };
  function offlineWanted() {
    const skip = new Set(D.offlineSkip || []), m = D.offlineAll ? libraryTracks() : new Map();
    for (const p of offlinePlaylists()) for (const t of p.tracks) if (!m.has(t.id)) m.set(t.id, t);
    for (const id of skip) m.delete(id);
    return m;
  }
  const borrowed = new Set();
  function offlinePost(want, front) {
    if (!NATIVE) return;
    const kept = [...offlineWanted().keys()];
    keptSig = kept.join(',');
    configP.then(cfg => {
      const o = cfg.offline || {};
      window.webkit.messageHandlers.orbit.postMessage({ cmd: 'offline', want: want.map(slim), front: !!front, kept, autoMB: o.autoMB ?? 2000, parallel: o.parallel ?? 2 });
    });
  }
  // after any change: a downloaded playlist that gained songs fetches them (and lost ones stop being kept)
  function offlineKeep() {
    const m = offlineWanted();
    if ([...m.keys()].join(',') === keptSig) return;
    offlinePost([...m.values()].filter(t => !offline.ids.has(t.id)));
  }
  const cacheGet = k => D.cache[k] || null;
  const cacheSet = (k, data) => {
    D.cache[k] = { data, at: Date.now() };
    const keys = Object.keys(D.cache);
    if (keys.length > 250) keys.sort((a, b) => D.cache[a].at - D.cache[b].at).slice(0, keys.length - 250).forEach(x => delete D.cache[x]);   // bounded
    save();
  };
  // Answers from the catalogue are reused for a while in memory (going back to a screen is instant).
  const memo = new Map();
  const ART_LS = 'orbit.artists.v2';   // 4.5: v2 (artist pages carry the audience line and play counts)
  let artStore = {}; try { artStore = JSON.parse(localStorage.getItem(ART_LS) || '{}') || {}; } catch { artStore = {}; }
  const remember = (key, ms, fn) => {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.p;
    const p = fn(); memo.set(key, { p, at: Date.now() }); p.catch(() => { if (memo.get(key)?.p === p) memo.delete(key); });
    if (memo.size > 400) memo.delete(memo.keys().next().value);   // going back to a screen reuses its answers
    return p;
  };

  // ---- library (shapes as main/db.js)
  // Playlist covers, like Spotify's: the first four different album covers in the playlist's order (by album, else by
  // picture). Remembered per playlist until its songs change (any change: adds, removes, moves, a PC sync), so drawing
  // the Library or a playlist never re-scans. The page lays them out as a 2x2 (or one cover when there are fewer).
  const artsMemo = new Map();
  function artsOf(p) {
    const sig = p.tracks.map(t => t.id).join(','), hit = artsMemo.get(p.id);
    if (hit && hit.sig === sig) return hit.arts;
    const seen = new Set(), arts = [];
    for (const t of p.tracks) {
      if (arts.length === 4) break;
      if (typeof t.art !== 'string' || !/^https:\/\//.test(t.art)) continue;
      const key = t.albumId || t.art.split('#')[0];
      if (seen.has(key)) continue;
      seen.add(key); arts.push(t.art);
    }
    artsMemo.set(p.id, { sig, arts });
    return arts;
  }
  const okCover = c => typeof c === 'string' && ((c.length < 2000 && /^https:\/\/[^\s"'<>]+$/.test(c)) || (c.length < 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c)));
  // A cover's fingerprint, the same function as the PC's (main/db.js coverHash): covers sync only when one side changed.
  const coverHash = c => { if (!c) return ''; let h = 0x811c9dc5; for (let i = 0; i < c.length; i++) { h ^= c.charCodeAt(i); h = Math.imul(h, 16777619); } return `${(h >>> 0).toString(36)}.${c.length}`; };
  const slim = t => ({ id: String(t.id), title: String(t.title || ''), artists: (t.artists || []).map(a => ({ name: a.name, id: a.id || null })), album: t.album || null, albumId: t.albumId || null, duration: t.duration ?? null, explicit: !!t.explicit, art: t.art || null, kind: t.kind || 'official', source: t.source || 'ytmusic' });
  const playlistById = id => D.playlists.find(p => p.id === +id);
  // Your music taste (core/discover.js): plays you listened to (30 s, or half a short song), likes and playlists, fading
  // with time (60-day half-life; this sitting's plays 45 min); quick skips count against an artist, loops count once a day.
  // Rebuilt when the library changes, at most once a minute otherwise.
  let tasteMemo = null;
  function musicTaste() {
    const k = `${D.history.length}|${D.likes.length}|${D.playlists.reduce((n, p) => n + p.tracks.length, 0)}|${Math.floor(Date.now() / 60e3)}`;
    if (!tasteMemo || tasteMemo.k !== k) {
      const p = Discover.profile({ history: D.history, likes: D.likes, playlists: D.playlists });
      const names = [...p.names.values()], titles = [...D.likes.map(l => l.t.title), ...D.history.slice(-600).map(h => h.t.title), ...D.playlists.flatMap(x => x.tracks.map(t => t.title))];
      const artistTaste = new Map([...p.long].map(([key, v]) => [Search.fold(p.names.get(key) || ''), v]));
      tasteMemo = { k, p, artistTaste, vocabulary: Search.vocabularyOf([...names, ...titles]) };
    }
    return tasteMemo;
  }
  function tasteArtists(n = 8) {
    const rep = new Map();   // each artist's most recent song of yours (its cover and radio seed)
    for (const t of [...D.history.slice(-3000).reverse().map(h => h.t), ...D.likes.map(l => l.t)]) { const k = Discover.artistKey(t); if (k && !rep.has(k)) rep.set(k, t); }
    return Discover.topArtists(musicTaste().p, n * 2).filter(a => rep.has(a.key)).slice(0, n)
      .map(a => { const t = rep.get(a.key), ar = t.artists[0]; return { id: ar.id || null, name: ar.name, weight: a.weight, track: t }; });
  }
  // What search ranking knows about you: likes, plays, playlists, artists you like, and your picks/"not this version"s.
  function searchCtx() {
    const m = musicTaste();
    return { liked: new Set(D.likes.map(l => l.t.id)), plays: m.p.plays, inPlaylists: new Set(D.playlists.flatMap(x => x.tracks.map(t => t.id))),
      artistTaste: m.artistTaste, picks: D.searchFx.picks, wrong: D.searchFx.wrong };
  }
  // Search answers are reused for 5 minutes (typing back and forth, going back to results); your ranking is applied fresh.
  const provider = {
    songs: q => remember(`ss:${Search.fold(q)}`, 5 * 60e3, () => yt.songs(q)),
    all: q => remember(`sa:${Search.fold(q)}`, 5 * 60e3, () => yt.searchAll(q)),
    suggest: q => remember(`sug:${String(q).toLowerCase()}`, 10 * 60e3, () => yt.suggest(String(q).slice(0, 100))),
    // a famous song missing from the song search: Apple's catalogue names its album, YouTube Music's album page has it
    original: (title, who) => remember(`so:${Search.fold(title)}|${Search.fold(who)}`, 5 * 60e3, () => Search.fromAlbum(title, who, { net, yt })),
    // the words of one found song, to recognise a half-remembered line (kept like any lyrics Orbit has shown)
    lyrics: async t => { const l = await lyrics.forTrack(slim(t)); return l ? (l.synced.length ? l.synced.map(x => x.text) : l.plain) : []; },
  };
  // A pick or a "not this version" for a query (bounded to the last 300 queries).
  function searchFeedback(kind, q, id, on = true) {
    const key = Search.plan(q).key, box = D.searchFx[kind];
    if (!key || !id) return;
    const entry = { ...(box[key] || {}) };
    if (on) entry[String(id)] = Date.now(); else delete entry[String(id)];
    if (Object.keys(entry).length) box[key] = entry; else delete box[key];
    const keys = Object.keys(box);
    if (keys.length > 300) keys.sort((a, b) => Math.max(...Object.values(box[a])) - Math.max(...Object.values(box[b]))).slice(0, keys.length - 300).forEach(k => delete box[k]);
    save();
  }
  function recent(n = 20) {
    const seen = new Set(), out = [];
    for (let i = D.history.length - 1; i >= 0 && out.length < n; i--) { const t = D.history[i].t; if (!seen.has(t.id)) { seen.add(t.id); out.push(t); } }
    return out;
  }
  const lyrics = createLyrics({ cache: { get: k => cacheGet(k), set: cacheSet }, fetcher: (u, o) => net(u, { headers: o.headers, timeout: o.timeout || 10 }) });

  // ---- audio: the song's own AAC link from YouTube, reused until shortly before it expires
  const streams = new Map();
  async function cachedStream(key, get) {
    const hit = streams.get(key);
    if (hit && hit.pending) return hit.pending;   // already being fetched (a prefetch): wait for that one
    if (hit && hit.expire * 1000 > Date.now() + 10 * 60e3) return hit;
    // Each fetch owns its entry: a late answer (or failure) from an older fetch never touches a newer one that replaced it.
    const entry = { pending: get() };
    streams.set(key, entry);
    try {
      const s = await entry.pending;
      if (streams.get(key) === entry) { streams.set(key, s); keepStreams(); }
      return s;
    } catch (e) { if (streams.get(key) === entry) streams.delete(key); throw e; }
  }
  // Guessed songs (lists on screen, a finger on a row, what's next, the last songs at launch) wait in ONE line, newest
  // first, at most 2 fetching at a time; nothing guessed starts while the song you chose is being fetched (it never
  // waits behind them). Was: every list sent up to 8 at once, so two lists made 16.
  const SPEC_MAX = 2, SPEC_QUEUE = 12;
  const YTM_ENGINE = window.orbitEngine === 'ytm';   // set by WebShell before any script runs
  let specActive = 0, chosen = 0;
  const specQ = [];
  const fresh = id => { const h = streams.get(String(id)); return !!h && (!!h.pending || h.expire * 1000 > Date.now() + 10 * 60e3); };
  function speculate(tracks) {
    if (YTM_ENGINE) return;   // the hidden site never plays a stream address: guessing them only costs data
    for (const t of [...(tracks || [])].reverse()) {
      if (!t || !t.id || fresh(t.id)) continue;
      const i = specQ.findIndex(x => x.id === t.id);
      if (i >= 0) specQ.splice(i, 1);
      specQ.unshift(t);
    }
    specQ.length = Math.min(specQ.length, SPEC_QUEUE);
    pumpSpec();
  }
  function pumpSpec() {
    while (!chosen && specActive < SPEC_MAX && specQ.length) {
      const t = specQ.shift();
      if (fresh(t.id)) continue;
      specActive++;
      streamFor(t).catch(() => {}).finally(() => { specActive--; pumpSpec(); });
    }
  }
  // The song you chose: straight to the front, past the guesses.
  async function chosenStream(t) {
    const i = specQ.findIndex(x => x.id === t.id); if (i >= 0) specQ.splice(i, 1);
    chosen++;
    try { return await streamFor(t); } finally { chosen--; pumpSpec(); }
  }
  // Song addresses outlive a relaunch (bounded, dropped 10 min before YouTube expires them), so the songs you played or
  // that were warmed last time start at once after reopening the app. An address that fails (it is tied to the network
  // you were on) is forgotten by the player (forgetStream) and fetched fresh.
  const SKEY = 'orbit-streams';
  try {
    for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(SKEY) || '{}'))) {
      if (v && typeof v.url === 'string' && /^https:\/\//.test(v.url) && v.expire * 1000 > Date.now() + 10 * 60e3) streams.set(k, v);
    }
  } catch { /* storage unavailable: memory only */ }
  let keepTimer = 0;
  function keepStreams() {
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => {
      const keep = [...streams].filter(([, v]) => v && v.url && v.expire * 1000 > Date.now() + 10 * 60e3).slice(-80);
      try { localStorage.setItem(SKEY, JSON.stringify(Object.fromEntries(keep))); } catch { /* full or private */ }
    }, 1500);
  }
  // A music video can run past its song (skits, an outro, silence: a 2:30 song showing 4:59). Like the desktop
  // (core/resolver.js), the official audio of the same song plays instead when there is one, and its real length goes
  // with the address for the player ("#orbit-duration=", Player.swift split). Looked up once per video.
  const officialFor = new Map();
  async function officialOf(t) {
    if (!t || t.kind !== 'video') return null;
    if (officialFor.has(t.id)) return officialFor.get(t.id);
    let found = null;
    try {
      const names = (t.artists || []).map(a => a && a.name).filter(Boolean).join(' ');
      found = window.OrbitCore.matcher.pickOfficial(t, await provider.songs(`${t.title} ${names}`.trim()));
    } catch { /* no lookup: the video itself plays */ }
    officialFor.set(t.id, found);
    return found;
  }
  // Orbit 2.1: the hidden YouTube Music engine prefers a song's "lyrics" upload: usually the cleanest full-length audio
  // (no skits, intros or outros, no muted music-video edits). Only a close match counts: the same title, the artist
  // named, "lyric" in its title, no live/cover/remix/sped-up/slowed/karaoke unless the song itself is one, and within
  // 2 s of the song's length (4.7.1; was 12 s). None found: the song's own id plays. Kept on the phone (500 songs), looked up once each.
  const LKEY = 'orbitLyricVideos2';   // 4.7.1: new key, so picks made under the old 12 s rule are looked up again
  let lyricVids = {};
  try { lyricVids = JSON.parse(localStorage.getItem(LKEY) || '{}') || {}; } catch { lyricVids = {}; }
  const lyricLookups = new Map();
  const VARIANT = /\b(live|cover|remix|sped ?up|slowed|reverb|nightcore|8d|karaoke|instrumental|acoustic|bass ?boost(ed)?|1 ?hour|loop|mashup|edit|version|clean|extended|tiktok)\b/i;
  // Orbit 3.0.1: uncensored first. needExplicit (the song has an explicit version): only a lyrics upload that says it's
  // explicit/uncensored/dirty counts (most lyrics uploads are the radio edit without saying so); none = the explicit
  // audio itself plays. Cached under its own key.
  const UNCENSORED = /\b(explicit|uncensored|dirty)\b/i, CENSORED = /\b(clean|censored|radio edit|radio version|kidz? bop)\b/i;
  async function lyricVideoOf(t, needExplicit = false) {
    if (!t || !t.id) return null;
    const id = String(t.id) + (needExplicit ? ':x' : '');
    if (Object.prototype.hasOwnProperty.call(lyricVids, id)) return lyricVids[id].v || null;
    if (lyricLookups.has(id)) return lyricLookups.get(id);
    const p = (async () => {
      const names = (t.artists || []).map(a => a && a.name).filter(Boolean);
      const title = String(t.title || '').replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/ig, '').trim();
      if (!title) return null;
      const list = await yt.videos(`${title} ${names[0] || ''} ${needExplicit ? 'explicit ' : ''}lyrics`.trim());
      const ft = Search.fold(title), fa = names.map(n => Search.fold(n)).filter(Boolean), own = VARIANT.test(t.title || '');
      const pick = list.find(v => {
        const vt = Search.fold(v.title), va = Search.fold((v.artists || []).map(a => a && a.name).join(' '));
        if (!/\blyric/i.test(v.title) || !vt.includes(ft)) return false;
        if (fa.length && !fa.some(a => vt.includes(a) || va.includes(a))) return false;
        if (!own && VARIANT.test(v.title.replace(/lyrics?( video)?/ig, '').replace(/\b(explicit|uncensored|dirty)( version)?\b/ig, ''))) return false;
        if (CENSORED.test(v.title)) return false;
        if (needExplicit && !(v.explicit || UNCENSORED.test(v.title))) return false;
        // Orbit 4.7.1: within 2 s of the song, both lengths known (was 12 s): a lyrics upload with a title card, an outro
        // or silence ran past the song's end, and its singing sat seconds away from the synced lyrics' timestamps.
        if (!(t.duration > 0 && v.duration > 0) || Math.abs(v.duration - t.duration) > 2) return false;
        return v.id !== String(t.id);
      });
      return pick ? pick.id : null;
    })();
    lyricLookups.set(id, p);
    try {
      const v = await p;
      lyricVids[id] = { v, at: Date.now() };
      const keys = Object.keys(lyricVids);
      if (keys.length > 500) keys.sort((a, b) => lyricVids[a].at - lyricVids[b].at).slice(0, keys.length - 500).forEach(k => delete lyricVids[k]);
      try { localStorage.setItem(LKEY, JSON.stringify(lyricVids)); } catch { /* full or private */ }
      return v;
    } catch { return null; }   // offline or a refused search: asked again next time, the song's own id plays now
    finally { lyricLookups.delete(id); }
  }
  // Orbit 3.0.1: the explicit (uncensored) release of a song when YouTube Music has one: the same title and artist,
  // within 8 s, marked explicit. The song itself when it already is, null when there's none (a clean-only song).
  // Kept on the phone (600 songs), looked up once each.
  const XKEY = 'orbitUncensored';
  let uncens = {};
  try { uncens = JSON.parse(localStorage.getItem(XKEY) || '{}') || {}; } catch { uncens = {}; }
  const uncensLookups = new Map();
  async function uncensoredOf(t) {
    if (!t || !t.id) return null;
    if (t.explicit) return t;
    const id = String(t.id);
    if (Object.prototype.hasOwnProperty.call(uncens, id)) return uncens[id].x || null;
    if (uncensLookups.has(id)) return uncensLookups.get(id);
    const p = (async () => {
      const names = (t.artists || []).map(a => a && a.name).filter(Boolean);
      const bare = x => Search.fold(String(x || '').replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/ig, '').replace(/\s*[([](explicit|clean|uncensored)[^)\]]*[)\]]/ig, ''));
      const ft = bare(t.title), fa = names.map(n => Search.fold(n)).filter(Boolean);
      if (!ft) return null;
      const list = await provider.songs(`${String(t.title || '')} ${names[0] || ''}`.trim());
      const hit = list.find(v => v && v.explicit && v.id && bare(v.title) === ft
        && (!fa.length || fa.some(a => (v.artists || []).some(x => Search.fold(x && x.name) === a)))
        && !(t.duration > 0 && v.duration > 0 && Math.abs(v.duration - t.duration) > 8));
      return hit ? slim(hit) : null;
    })();
    uncensLookups.set(id, p);
    try {
      const x = await p;
      uncens[id] = { x, at: Date.now() };
      const keys = Object.keys(uncens);
      if (keys.length > 600) keys.sort((a, b) => uncens[a].at - uncens[b].at).slice(0, keys.length - 600).forEach(k => delete uncens[k]);
      try { localStorage.setItem(XKEY, JSON.stringify(uncens)); } catch { /* full or private */ }
      return x;
    } catch { return null; }   // offline: asked again next time
    finally { uncensLookups.delete(id); }
  }
  // YouTube won't hand out this upload of a song, but the same recording is often there under another id (the single and the
  // album): same title, artist and wording, the same explicitness, within 2 s. At most two are tried.
  async function twinOf(t, e) {
    const M = window.OrbitCore.matcher, names = (t.artists || []).map(a => a && a.name).filter(Boolean).join(' ');
    const list = (await provider.songs(`${t.title} ${names}`.trim()).catch(() => [])).filter(s => s && t.duration > 0 && s.duration > 0 && Math.abs(s.duration - t.duration) <= 2 && !!s.explicit === !!t.explicit);
    const not = new Set([t.id]);
    for (let n = 0; n < 2; n++) { const s = M.pickOfficial(t, list, not); if (!s) break; not.add(s.id); try { return await cachedStream(s.id, () => yt.resolve(s.id)); } catch { /* the next one */ } }
    throw e;
  }
  // The length always goes with the address, and it is the audio's own (the stream says how long it is), not the
  // listing's: a listing can run long (the video's 4:59 for a 2:30 song), and the player then kept "playing" after the
  // music had ended. Saved copies of the song take the real length too.
  const streamFor = async t => {
    const o = await officialOf(t), x = o ? null : await uncensoredOf(t).catch(() => null), id = o ? o.id : x ? x.id : t.id;
    const s = await cachedStream(id, () => yt.resolve(id)).catch(async e => { if (e.network || e.bot) throw e; return twinOf(o || x || t, e); });
    const len = +s.duration > 0 ? +s.duration : o && o.duration > 0 ? +o.duration : 0;
    if (len) realLength(t.id, len);
    return len ? `${s.url}#orbit-duration=${len}` : s.url;
  };
  // Every saved copy of a song (likes, playlists, plays) takes its real length, so lists, totals and stats show it.
  function realLength(id, secs) {
    id = String(id); secs = Math.round(+secs);
    if (!id || !(secs > 0)) return;
    let changed = false;
    const fix = t => { if (t && t.id === id && Math.abs((+t.duration || 0) - secs) > 1) { t.duration = secs; changed = true; } };
    D.likes.forEach(l => fix(l.t));
    D.playlists.forEach(p => p.tracks.forEach(fix));
    D.history.forEach(h => fix(h.t));
    if (changed) save();
  }
  // ---- News pictures: only really high-resolution ones (like the PC: at least minImageWidth wide). Tries the feed's
  // picture at full size, then the article's own preview picture; none big enough = a text row, never a blurry photo.
  const probe = (url, minW) => new Promise(res => {
    const im = new Image(), t = setTimeout(() => res(null), 6000);
    im.onload = () => { clearTimeout(t); res(im.naturalWidth >= minW && im.naturalHeight >= minW * 0.5 ? url : null); };
    im.onerror = () => { clearTimeout(t); res(null); };
    im.src = url;
  });
  async function hdImage(item, minW) {
    const key = `newsImg:${item.link}`, hit = cacheGet(key);
    if (hit) return hit.data;
    let found = null;
    for (const u of [...new Set([item.image && originalOf(item.image), item.image].filter(Boolean))]) if ((found = await probe(u, minW))) break;
    if (!found) {
      try {
        const html = (await (await net(item.link, { timeout: 8 })).text()).slice(0, 400000);
        for (const u of pagePictures(html, item.link).slice(0, 3)) if ((found = await probe(u, minW))) break;
      } catch { return ''; }   // offline: try again next time
    }
    cacheSet(key, found || '');
    return found || '';
  }
  async function withHdImages(items, minW) {
    const out = items.map(i => ({ ...i, image: '' }));
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { while (next < items.length) { const k = next++; out[k].image = await hdImage(items[k], minW); } }));
    return out;
  }

  // ---- Home: the PC's main/home.js, phone-sized
  let homeInflight = null;
  // The iPhone app's Spotify requests (orbit://app/spotify, WebShell.swift); the preview has no Spotify.
  async function spotify(kind, extra = {}) {
    if (!NATIVE) throw new Error('Spotify import works in the iPhone app.');
    const r = await fetch(`orbit://app/spotify?${new URLSearchParams({ kind, ...extra })}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Spotify didn't answer.");
    return j;
  }
  const configP = fetch('phone-config.json').then(r => r.json()).catch(() => ({ home: { chartCountry: 'ZZ', refreshMinutes: 20, tasteArtists: 8, mixes: 3, newFromArtistsMax: 12, trendingMax: 14, trendingChart: 'Daily Top', news: { feeds: [], perFeed: 8, max: 14 } }, shelfTitles: {} }));
  const uniqueBy = (list, key) => { const seen = new Set(); return list.filter(x => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
  async function buildHome() {
    const { home: cfg, shelfTitles: titles = {} } = await configP;
    const taste = tasteArtists(cfg.tasteArtists), names = taste.map(t => t.name), now = new Date();
    const minYear = now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
    // "Because you played": the last song you actually listened to (not one you skipped past)
    const lastHeard = [...D.history].reverse().find(h => h.listened == null || h.listened >= 30e3);
    const seed = lastHeard ? lastHeard.t : recent(1)[0];
    const quiet = p => p.catch(() => null);
    const [world, news, newFrom, mixes, because] = await Promise.all([
      quiet(yt.world(cfg.chartCountry, cfg.trendingChart)),
      quiet(Promise.all((cfg.news.feeds || []).map(f => net(f.url, { timeout: 8 }).then(r => r.text()).then(x => parseFeed(x, { source: f.name, max: cfg.news.perFeed })).catch(() => [])))
        .then(async lists => {
          const items = await withHdImages(uniqueBy(newest(lists.flat()), i => i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 40)).slice(0, cfg.news.max), cfg.news.minImageWidth || 1200);
          return { all: items, mine: matchArtists(items, names).slice(0, 8), ok: lists.some(l => l.length) };
        })),
      Promise.all(taste.filter(a => a.id && /^UC/.test(a.id)).slice(0, 6).map(a => quiet(yt.artist(a.id).then(r => ({ a, r }))))),
      Promise.all(taste.slice(0, cfg.mixes).map(a => quiet(yt.radio(a.track.id).then(r => ({ a, r }))))),
      seed ? quiet(yt.radio(seed.id).then(r => ({ seed, r }))) : null,
    ]);
    if (!world && !(news && news.ok) && !mixes.some(Boolean) && !newFrom.some(Boolean) && !because) throw new Error("You're offline, so there's nothing new to show yet.");
    const shelves = [], add = (id, kind, items, extra = {}) => { if (items && items.length) shelves.push({ id, kind, title: titles[id] || id, items, ...extra }); };
    const prof = musicTaste().p, justHeard = new Set(D.history.filter(h => Date.now() - h.at < 3 * 3600e3).map(h => h.t.id));
    add('mixes', 'mixes', mixes.filter(Boolean).map(({ a, r }) => ({ id: `mix:${a.id || a.name}`, title: `${a.name} mix`, subtitle: 'Made for you', art: a.track.art,
      tracks: [a.track, ...Discover.rank(r, prof, { seed: a.track, perArtist: 6, n: 24 })] })).filter(m => m.tracks.length > 1));
    // New to you: artists you've never played, from the mixes' and "because" candidates, one song each
    const pool = [...mixes.filter(Boolean).flatMap(({ r }) => r), ...(because ? because.r : [])];
    add('discover', 'tracks', Discover.rank(pool, prof, { discovery: true, perArtist: 1, n: 14, exclude: justHeard }), { title: titles.discover || 'New to you' });
    const fresh = newFrom.filter(Boolean).flatMap(({ a, r }) => r.albums.filter(x => x.id && +x.year >= minYear).map(x => ({ id: x.id, title: x.title, subtitle: `${a.name} · ${x.year}`, art: x.art, weight: a.weight, year: +x.year })));
    add('newFromArtists', 'albums', uniqueBy(fresh.sort((x, y) => y.year - x.year || y.weight - x.weight), x => x.id).slice(0, cfg.newFromArtistsMax));
    if (news) add('newsMine', 'news', news.mine.map(i => ({ ...i, subtitle: `About ${i.matched.slice(0, 2).join(', ')}` })));
    if (world) {
      add('trending', 'tracks', world.trending.slice(0, cfg.trendingMax), { title: (titles.trending || 'Trending in {country}').replace('{country}', cfg.chartCountryName || cfg.chartCountry) });
      add('charts', 'playlists', world.charts);
    }
    if (because) add('because', 'tracks', Discover.rank(because.r, prof, { seed: because.seed, exclude: justHeard, perArtist: 2, n: 14 }), { title: `Because you played ${because.seed.title}` });
    if (news) add('news', 'news', news.all);
    // A source that failed this time keeps its shelf from the last good feed instead of vanishing.
    const prev = (cacheGet('homeFeed') || {}).data;
    if (prev) for (const old of prev.shelves) if (!shelves.some(s => s.id === old.id)) shelves.push({ ...old, stale: true });
    const order = ['mixes', 'discover', 'newFromArtists', 'newsMine', 'trending', 'charts', 'because', 'news'];
    shelves.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const feed = { generatedAt: Date.now(), taste: names, shelves };
    cacheSet('homeFeed', feed);
    return feed;
  }

  // ---- MARS: an hour-long broadcast from your own listening, in four legs (Web/mars.js talks between them).
  // Every pick carries a reason taken from your real history, likes and playlists: nothing invented.
  //  1 Familiar: your most-played songs of the last 90 days
  //  2 Explore:  artists you've never played, from the radio of a favourite (needs the internet; else unplayed saves)
  //  3 Deep:     songs you saved (liked or in a playlist) but have never played
  //  4 Home:     songs you played a lot more than a month ago and not in the last two weeks
  // Then the facts his lines may use (counts, top artist, time of day). Repeats across legs are never allowed.
  async function tarsPlan() {
    const now = Date.now(), DAY = 864e5, used = new Set(), works = new Set();
    const work = t => Discover.workKey(t);
    const take = (list, n) => { const out = []; for (const x of list) { if (out.length >= n) break; if (!x || !x.t || !x.t.id || used.has(x.t.id) || works.has(work(x.t))) continue; used.add(x.t.id); works.add(work(x.t)); out.push(x); } return out; };
    const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const plays = new Map();   // id -> { t, n, n90, first, last }
    for (const h of D.history) {
      if (!h || !h.t || !h.t.id || (h.listened != null && h.listened < 30e3)) continue;
      const p = plays.get(h.t.id) || { t: h.t, n: 0, n90: 0, nOld: 0, first: h.at, last: h.at };
      p.n++; if (now - h.at < 90 * DAY) p.n90++; if (now - h.at > 30 * DAY) p.nOld++;
      p.first = Math.min(p.first, h.at); p.last = Math.max(p.last, h.at); p.t = h.t;
      plays.set(h.t.id, p);
    }
    const liked = new Map(D.likes.map(l => [l.t.id, l.at]));
    const inPlaylist = new Map(); for (const pl of D.playlists) for (const t of pl.tracks) if (!inPlaylist.has(t.id)) inPlaylist.set(t.id, pl.name);
    const days = ms => Math.max(1, Math.round((now - ms) / DAY));

    const familiarPool = [...plays.values()].filter(p => p.n90 >= 2).sort((a, b) => b.n90 - a.n90).slice(0, 24);
    const familiar = take(shuffle(familiarPool.slice(0, 12)).concat(familiarPool.slice(12)), 4)
      .map(p => ({ t: p.t, why: `Played ${p.n} time${p.n === 1 ? '' : 's'}`, n: p.n }));
    // too few plays yet: liked songs stand in
    if (familiar.length < 4) familiar.push(...take(shuffle(D.likes.map(l => ({ t: l.t }))), 4 - familiar.length).map(x => ({ t: x.t, why: 'You liked it' })));

    let explore = [], exploreSeed = null;
    const seeds = familiar.map(x => x.t).concat(D.likes.slice(0, 5).map(l => l.t));
    for (const seed of seeds.slice(0, 3)) {
      if (explore.length >= 4) break;
      try {
        const list = await remember(`radio:${seed.id}`, 10 * 60e3, () => yt.radio(String(seed.id)));
        const ranked = Discover.rank(list, musicTaste().p, { discovery: true, perArtist: 1, n: 8, exclude: used });
        const got = take(ranked.map(t => ({ t })), 4 - explore.length);
        if (got.length && !exploreSeed) exploreSeed = seed;
        explore.push(...got.map(x => ({ t: x.t, why: `New to you · via ${seed.title}`, seed: seed.title })));
      } catch { /* offline: the saved songs below fill in */ }
    }

    const savedNeverPlayed = shuffle([...new Map([...D.likes.map(l => [l.t.id, l.t]), ...D.playlists.flatMap(pl => pl.tracks.map(t => [t.id, t]))]).values()].filter(t => !plays.has(t.id)));
    const deep = take(savedNeverPlayed.map(t => ({ t })), 3).map(x => ({ t: x.t, why: liked.has(x.t.id) ? `Liked ${days(liked.get(x.t.id))} days ago, never played` : `In ${inPlaylist.get(x.t.id)}, never played` }));
    if (explore.length < 4) explore.push(...take(savedNeverPlayed.map(t => ({ t })), 4 - explore.length).map(x => ({ t: x.t, why: 'Saved, never played' })));

    const homePool = [...plays.values()].filter(p => p.nOld >= 2 && now - p.last > 14 * DAY).sort((a, b) => b.nOld - a.nOld);
    const home = take(homePool.slice(0, 10), 3).map(p => ({ t: p.t, why: `Last played ${days(p.last)} days ago`, n: p.n, ago: days(p.last) }));
    if (home.length < 3) home.push(...take([...plays.values()].sort((a, b) => a.last - b.last), 3 - home.length).map(p => ({ t: p.t, why: `Last played ${days(p.last)} days ago`, ago: days(p.last) })));

    // about an hour: top up the familiar leg (then the home leg) from your favourites until it's ~55 minutes or more
    const secs = () => [familiar, explore, deep, home].flat().reduce((n, x) => n + (+x.t.duration || 210), 0);
    for (const p of familiarPool) { if (secs() >= 55 * 60 || familiar.length >= 7) break; const [x] = take([p], 1); if (x) familiar.push({ t: x.t, why: `Played ${x.n} time${x.n === 1 ? '' : 's'}`, n: x.n }); }
    for (const p of homePool) { if (secs() >= 55 * 60 || home.length >= 6) break; const [x] = take([p], 1); if (x) home.push({ t: x.t, why: `Last played ${days(x.last)} days ago`, n: x.n, ago: days(x.last) }); }
    const legs = [
      { key: 'familiar', name: 'Familiar', note: 'Favourites to settle in', items: familiar },
      { key: 'explore', name: 'Explore', note: 'New to you, same mood', items: explore },
      { key: 'deep', name: 'Deep', note: 'Saved, never played', items: deep },
      { key: 'home', name: 'Home', note: 'A nostalgic finish', items: home },
    ].filter(l => l.items.length);
    // about an hour: songs of unknown length count as 3.5 min
    const minutes = Math.round(legs.flatMap(l => l.items).reduce((s, x) => s + (+x.t.duration || 210), 0) / 60);
    const art = {}; for (const p of plays.values()) { const a = ((p.t.artists || [])[0] || {}).name; if (a) art[a] = (art[a] || 0) + p.n; }
    const topArtist = Object.entries(art).sort((a, b) => b[1] - a[1])[0];
    const week = D.history.filter(h => now - h.at < 7 * DAY);
    const weekTop = Object.entries(week.reduce((m, h) => { m[h.t.id] = (m[h.t.id] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1])[0];
    const facts = {
      plays: D.history.length, likes: D.likes.length, songs: plays.size, minutes,
      topArtist: topArtist ? topArtist[0] : null, topArtistPlays: topArtist ? topArtist[1] : 0,
      weekPlays: week.length, weekTopTitle: weekTop ? (week.find(h => h.t.id === weekTop[0]) || {}).t?.title : null, weekTopCount: weekTop ? weekTop[1] : 0,
      exploreSeed: exploreSeed ? exploreSeed.title : null, hour: new Date().getHours(),
    };
    return { legs: legs.map(l => ({ ...l, items: l.items.map(x => ({ ...x, t: slim(x.t) })) })), facts };
  }

  // ---- MARS steering (Web/mars.js): one replacement leg, built around the song that's playing.
  //  more: its radio, closest first · new: artists you've never played, from its radio · deep: saved, never played
  //  home: songs you played a lot, not lately. avoid: song ids already in the broadcast.
  async function marsLeg(kind, seed, avoid) {
    const now = Date.now(), DAY = 864e5, used = new Set(avoid || []), works = new Set();
    const work = t => Discover.workKey(t);
    const take = (list, n) => { const out = []; for (const x of list) { if (out.length >= n) break; if (!x || !x.t || !x.t.id || used.has(x.t.id) || works.has(work(x.t))) continue; used.add(x.t.id); works.add(work(x.t)); out.push(x); } return out; };
    const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const plays = new Map();
    for (const h of D.history) {
      if (!h || !h.t || !h.t.id || (h.listened != null && h.listened < 30e3)) continue;
      const p = plays.get(h.t.id) || { t: h.t, n: 0, nOld: 0, last: h.at };
      p.n++; if (now - h.at > 30 * DAY) p.nOld++; p.last = Math.max(p.last, h.at); p.t = h.t; plays.set(h.t.id, p);
    }
    const days = ms => Math.max(1, Math.round((now - ms) / DAY));
    const liked = new Map(D.likes.map(l => [l.t.id, l.at]));
    const inPlaylist = new Map(); for (const pl of D.playlists) for (const t of pl.tracks) if (!inPlaylist.has(t.id)) inPlaylist.set(t.id, pl.name);
    let out = [];
    if ((kind === 'more' || kind === 'new') && seed && seed.id) {
      if (seed.id) used.add(String(seed.id));
      try {
        const list = await remember(`radio:${seed.id}`, 10 * 60e3, () => yt.radio(String(seed.id)));
        if (kind === 'more') out = take(list.map(t => ({ t })), 5).map(x => ({ t: x.t, why: plays.has(x.t.id) ? `Like ${seed.title} · you've played it ${plays.get(x.t.id).n}×` : `Like ${seed.title}` }));
        else out = take(Discover.rank(list, musicTaste().p, { discovery: true, perArtist: 1, n: 10, exclude: used }).map(t => ({ t })), 4).map(x => ({ t: x.t, why: `New to you · via ${seed.title}`, seed: seed.title }));
      } catch { /* offline: falls through to your saves */ }
    }
    if (kind === 'deep' || (!out.length && kind === 'new')) {
      const saved = shuffle([...new Map([...D.likes.map(l => [l.t.id, l.t]), ...D.playlists.flatMap(pl => pl.tracks.map(t => [t.id, t]))]).values()].filter(t => !plays.has(t.id)));
      out = take(saved.map(t => ({ t })), 4).map(x => ({ t: x.t, why: liked.has(x.t.id) ? `Liked ${days(liked.get(x.t.id))} days ago, never played` : `In ${inPlaylist.get(x.t.id)}, never played` }));
    }
    if (kind === 'home' || (!out.length && kind === 'more')) {
      const pool = [...plays.values()].filter(p => p.nOld >= 2 && now - p.last > 14 * DAY).sort((a, b) => b.nOld - a.nOld);
      out = take(shuffle(pool.slice(0, 12)).concat(pool.slice(12)), 4).map(p => ({ t: p.t, why: `Last played ${days(p.last)} days ago`, n: p.n, ago: days(p.last) }));
    }
    return out.map(x => ({ ...x, t: slim(x.t) }));
  }

  // ---- the calls (main/api.js names)
  const calls = {
    // Search (core/search.js): the typed query, a short word's top completion, or ONE correction when the results are
    // weak (your own artist/song words first, then YouTube's suggestion), ranked with exact matches protected and your
    // likes, plays and picks breaking ties. typing: the last word is still being written (no correction lane).
    async searchSmart(s, kind, typing, exact) {
      s = String(s).slice(0, 200);
      const ctx = searchCtx();
      if (kind === 'artists' || kind === 'albums') return { songs: [], artist: null, ...(await remember(`sk:${kind}:${Search.fold(s)}`, 5 * 60e3, () => yt.searchAll(s, kind))) };
      const r = await Search.smartSearch(s, provider, { ctx, vocabulary: musicTaste().vocabulary, typing: !!typing, exact: !!exact });
      if (kind === 'songs') return { top: null, artists: [], albums: [], artist: null, songs: r.songs, showing: r.showing };
      return { songs: r.songs, artist: r.artist, artists: r.artists, albums: r.albums, showing: r.showing };
    },
    // Instant results from your own library (likes, playlists, plays) while the network answer is on its way.
    searchLocal(q, most = 4) {
      const pl = Search.plan(String(q).slice(0, 200), true);
      if (!pl.words.length) return [];
      const heads = pl.words.map(w => w.slice(0, 3));
      const pool = uniqueBy([...D.likes.map(l => l.t), ...D.playlists.flatMap(x => x.tracks), ...D.history.slice(-2000).reverse().map(h => h.t)], t => t.id)
        .filter(t => { const f = Search.fold(`${t.title} ${(t.artists || []).map(a => a.name).join(' ')}`); return heads.some(h => f.includes(h)); });
      // a song counts when it answers the search, or when every word typed so far starts a word of its title or artists
      const begins = t => { const ws = Search.fold(`${t.title} ${(t.artists || []).map(a => a.name).join(' ')}`).split(/[^\p{L}\p{N}]+/u); return pl.words.every(w => ws.some(x => x.startsWith(w))); }, typed = pl.words.join('').length >= 2;
      return Search.rankSongs(pl, pool, { ...searchCtx(), typing: true }).filter(t => t._rank.grade >= 2 || (typed && begins(t))).slice(0, most);
    },
    // You played this from the results for that query: it ranks first among equals next time (fades over 30 days).
    searchPicked(q, id) { searchFeedback('picks', q, id); searchFeedback('wrong', q, id, false); return null; },
    // "Not this version" (Undo: on = false): ranks lower for this query only.
    searchWrong(q, id, on = true) { searchFeedback('wrong', q, id, on !== false); if (on !== false) searchFeedback('picks', q, id, false); return null; },
    suggest: q => provider.suggest(q),   // as-you-type
    // Orbit 4.2: artist pages open at once from a saved copy (a week), refreshed in the background
    artist(id) {
      id = String(id);
      const fresh = remember(`artist:${id}`, 30 * 60e3, () => yt.artist(id).then(a => {
        artStore[id] = { at: Date.now(), a };
        const ks = Object.keys(artStore); if (ks.length > 40) delete artStore[ks[0]];
        try { localStorage.setItem(ART_LS, JSON.stringify(artStore)); } catch { /* full */ }
        return a;
      }));
      const c = artStore[id];
      if (c && c.a && Date.now() - c.at < 7 * 864e5) { fresh.catch(() => {}); return Promise.resolve(c.a); }
      return fresh;
    },
    // Orbit 5.1: the artist page's moving header. A few seconds of the artist's own music video, silent and looping
    // (like the moving artist pictures on music sites): one of their Popular songs that is a music video, else their
    // best-matching official video from search. -> { url, start, hls } or null (the still photo stays). The video chosen
    // is kept a week per artist; its address (~6 h) is asked for again after 4 h.
    artistClip(id, name, songs) {
      id = String(id || ''); name = String(name || '');
      if (!id || !name) return Promise.resolve(null);
      return remember(`clip:${id}`, 4 * 3600e3, async () => {
        const KEY = 'orbit.artistClip.v1';
        let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* none */ }
        const fold = x => Search.fold(String(x || ''));
        const theirs = t => (t.artists || []).some(a => (a.id && a.id === id) || fold(a.name) === fold(name));
        const bad = /\b(lyrics?|audio|visuali[sz]er|live|teaser|trailer|reaction|cover|karaoke|instrumental|8d|slowed|sped)\b/i;
        const ids = [];
        const keep = saved[id];
        if (keep && Date.now() - keep.at < 7 * 864e5) ids.push(keep.v);
        for (const t of (songs || []).slice(0, 10)) if (t && t.kind === 'video' && !bad.test(t.title || '')) ids.push(t.id);
        if (ids.length < 2) {
          const found = await yt.videos(`${name} official music video`).catch(() => []);
          found.filter(t => theirs(t) && !bad.test(t.title || '')).slice(0, 3).forEach(t => ids.push(t.id));
        }
        for (const v of [...new Set(ids)].slice(0, 3)) {
          const c = await yt.clip(v).catch(() => null);
          if (!c || !c.url) continue;
          saved[id] = { v, at: keep && keep.v === v ? keep.at : Date.now() };
          const ks = Object.keys(saved); if (ks.length > 80) delete saved[ks[0]];
          try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* full */ }
          // somewhere past the opening titles: a third of the way in, never in the last 20 s
          const len = c.duration || 0, start = len > 40 ? Math.min(len * 0.33, len - 20) : 0;
          return { url: c.url, start: Math.round(start * 10) / 10, hls: !!c.hls };
        }
        return null;
      });
    },
    album: id => remember(`album:${id}`, 60 * 60e3, () => yt.album(String(id))),
    radio: id => remember(`radio:${id}`, 10 * 60e3, () => yt.radio(String(id))).then(list => {
      const seed = list.find(t => t.id === id) || null, now = Date.now();
      const exclude = new Set(D.history.filter(h => now - h.at < 3 * 3600e3).map(h => h.t.id));
      exclude.delete(id);
      const opts = { seed, exclude, recentWorks: new Set(D.history.slice(-25).map(h => Discover.workKey(h.t))), perArtist: 3 };
      let ranked = Discover.rank(list, musicTaste().p, opts);
      if (ranked.length < 8) ranked = Discover.rank(list, musicTaste().p, { ...opts, perArtist: 50 });   // too few: relax variety, never eligibility
      return seed ? [seed, ...ranked] : ranked;
    }),
    playlistTracks: id => remember(`pl:${id}`, 30 * 60e3, () => yt.playlist(String(id))),
    lyrics: t => lyrics.forTrack(slim(t)),

    homeFeedCached: () => (cacheGet('homeFeed') || {}).data || null,
    async homeFeedRefresh(force) {
      const c = cacheGet('homeFeed'), { home } = await configP;
      if (!force && c && Date.now() - c.at < home.refreshMinutes * 60e3) return c.data;
      if (!homeInflight) homeInflight = buildHome().finally(() => { homeInflight = null; });
      return homeInflight;
    },

    likes: () => D.likes.map(l => l.t),
    likedIds: () => D.likes.map(l => l.t.id),
    toggleLike(t) {
      const i = D.likes.findIndex(l => l.t.id === t.id);
      if (i >= 0) D.likes.splice(i, 1); else D.likes.unshift({ t: slim(t), at: Date.now() });
      save(); return i < 0;
    },
    playlists: () => D.playlists.map(p => ({ id: p.id, name: p.name, count: p.tracks.length, cover: p.cover || null, arts: artsOf(p), at: p.at || 0, spotify: !!p.spotifyId })),
    playlist: id => { const p = playlistById(id); return p ? { id: p.id, name: p.name, tracks: p.tracks, cover: p.cover || null, arts: artsOf(p) } : { id: +id, name: '', tracks: [], arts: [] }; },
    // Your own picture for a playlist (a photo the page shrank to a JPEG, or one of its songs' covers); null: automatic again.
    setPlaylistCover(id, cover) {
      const p = playlistById(id);
      if (!p) return;
      if (cover == null || cover === '') delete p.cover;
      else if (okCover(cover)) p.cover = cover;
      else throw new Error("That picture can't be used.");
      save();
    },
    // Import from Spotify (app.js spotifyImport; the iPhone app signs in and reads, Spotify.swift).
    spotifyClient: async () => D.spotifyClient || ((await configP).spotify || {}).clientId || '',
    setSpotifyClient(id) { id = String(id || '').trim(); if (/^[0-9a-f]{32}$/i.test(id)) { D.spotifyClient = id; save(); return true; } return false; },
    spotifyStatus: () => spotify('status'),
    spotifySignIn: client => spotify('signin', { client: String(client || '') }),
    spotifySignOut: () => spotify('signout'),
    spotifyPlaylists: () => spotify('playlists').then(j => j.playlists || []),
    spotifyTracks: id => spotify('tracks', { id: String(id) }).then(j => j.tracks || []),
    spotifyLink: url => spotify('link', { url: String(url || '') }),
    // Spotify's Liked Songs go into Liked songs (newest first, as on Spotify); songs already liked stay where they are.
    addLikes(tracks) {
      const have = new Set(D.likes.map(l => l.t.id)), now = Date.now();
      const add = (tracks || []).filter(t => t && t.id && !have.has(t.id) && have.add(t.id));
      D.likes.unshift(...add.map((t, i) => ({ t: slim(t), at: now - i })));
      if (add.length) save();
      return add.length;
    },
    // A Spotify playlist as an Orbit playlist, with its cover. Importing it again updates the same playlist (by
    // Spotify ID) instead of making a second one.
    importPlaylist(spotifyId, name, cover, tracks) {
      let p = D.playlists.find(x => x.spotifyId && x.spotifyId === String(spotifyId));
      if (!p) { p = { id: D.nextId++, name: '', at: Date.now(), tracks: [], spotifyId: String(spotifyId) }; D.playlists.push(p); }
      p.name = String(name || 'Playlist').slice(0, 100);
      p.tracks = (tracks || []).filter(t => t && t.id).map(slim);
      if (okCover(cover)) p.cover = cover;
      save();
      return p.id;
    },
    // One imported song -> the same song on YouTube Music (core matcher), or null. Searches are cached like any other.
    async matchTrack(t) {
      const artists = (t.artists || []).map(String), q = `${t.title} ${artists[0] || ''}`.trim();
      return window.OrbitCore.matcher.pickSongMatch({ title: String(t.title || ''), artists, duration: +t.duration || 0 }, await provider.songs(q));
    },
    createPlaylist(name) { const p = { id: D.nextId++, name: String(name).slice(0, 100) || 'New playlist', at: Date.now(), tracks: [] }; D.playlists.push(p); save(); return p.id; },
    renamePlaylist(id, name) { const p = playlistById(id); if (p) { p.name = String(name).slice(0, 100); save(); } },
    deletePlaylist(id) { D.playlists = D.playlists.filter(p => p.id !== +id); D.offlinePl = (D.offlinePl || []).filter(x => x !== +id); save(); },
    // Download a playlist (on: true) or stop keeping it. Its songs play without internet from any list.
    setPlaylistOffline(id, on) {
      const p = playlistById(id); if (!p) return false;
      D.offlinePl = (D.offlinePl || []).filter(x => x !== p.id).concat(on ? [p.id] : []);
      if (on) { const ids = new Set(p.tracks.map(t => t.id)); D.offlineSkip = (D.offlineSkip || []).filter(x => !ids.has(x)); }
      keptSig = null; save(); return !!on;
    },
    // Library › Download all: every liked song and every playlist's songs, now and as they are added. Asked again, it
    // fetches whatever is still missing.
    downloadAll() { D.offlineAll = true; D.offlineSkip = []; keptSig = null; save(); return true; },
    stopDownloadAll() { D.offlineAll = false; keptSig = null; save(); return true; },
    // Settings › Downloads: takes the files off the phone. The songs stay in the library and in their playlists.
    // what: 'all', { playlist: id } or a list of song ids
    removeDownloads(what) {
      let ids;
      if (what === 'all') { ids = [...offline.ids]; D.offlineAll = false; D.offlinePl = []; D.offlineSkip = []; }
      else if (what && what.playlist != null) {
        const p = playlistById(what.playlist); if (!p) return 0;
        D.offlinePl = (D.offlinePl || []).filter(x => x !== p.id); const still = offlineWanted(); ids = p.tracks.map(t => t.id).filter(id => offline.ids.has(id) && !still.has(id));
      } else { ids = what; D.offlineSkip = [...new Set([...(D.offlineSkip || []), ...ids])]; }
      ids.forEach(id => offline.ids.delete(id)); keptSig = null; save();
      if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'offlineRemove', ids, all: what === 'all' });
      return ids.length;
    },
    // Saves a song now, before the others that are waiting, so the player can hear what is in it (music-ear.js). A song whose download
    // you removed is only borrowed: it goes again once it has been read, and never counts as played from here.
    earFetch(t) { if (!t || !t.id || offline.ids.has(t.id)) return; if ((D.offlineSkip || []).includes(t.id)) borrowed.add(t.id); offlinePost([t], true); },
    earDone(id) { if (borrowed.delete(id) && (D.offlineSkip || []).includes(id)) { if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'offlineRemove', ids: [id], all: false }); offline.ids.delete(id); } },
    // Orbit 3.0 (Home › Offline): the songs kept on this phone, newest plays first.
    offlineTracks() {
      const seen = new Set(), out = [];
      for (const t of [...D.history.slice().reverse().map(h => h.t), ...D.likes.map(l => l.t), ...D.playlists.flatMap(p => p.tracks)]) if (t && offline.ids.has(t.id) && !seen.has(t.id)) { seen.add(t.id); out.push(t); }
      return out;
    },
    // your plays of one artist: how many, for how long, since when, and your most played songs of theirs
    artistMine(id, name) {
      const n = String(name || '').toLowerCase(), by = new Map(); let plays = 0, ms = 0, first = 0;
      for (const h of D.history) {
        if (!h.t || !(h.listened == null || h.listened >= 30e3) || !(h.t.artists || []).some(a => a && ((a.id && a.id === id) || String(a.name || '').toLowerCase() === n))) continue;
        plays++; ms += h.listened || (h.t.duration || 0) * 1000; if (!first || h.at < first) first = h.at; const e = by.get(h.t.id); if (e) e.n++; else by.set(h.t.id, { t: h.t, n: 1 });
      }
      return { plays, ms, first, top: [...by.values()].sort((a, b) => b.n - a.n).slice(0, 5).map(e => ({ ...e.t, plays: `${e.n} ${e.n === 1 ? 'play' : 'plays'}` })) };
    },
    // plays of an artist's songs (any credited artist with this id), for the artist page's sticker
    artistPlays(id) { let n = 0; for (const h of D.history) if (h.t && (h.listened == null || h.listened >= 30e3) && (h.t.artists || []).some(a => a && a.id === id)) n++; return n; },
    offlineState: () => { const lib = [...libraryTracks().keys()]; return { ids: [...offline.ids], playlists: D.offlinePl || [], bytes: offline.bytes, failed: offline.failed, native: NATIVE, all: !!D.offlineAll, total: lib.length, have: lib.filter(id => offline.ids.has(id)).length }; },
    addToPlaylist(id, t) { const p = playlistById(id); if (p) { p.tracks.push(slim(t)); save(); } },
    // Drag-to-reorder (gestures.js) and Move up/down. Order stays on the phone: the PC sync matches songs, not their order.
    movePlaylistTrack(id, from, to) {
      const p = playlistById(id), n = p ? p.tracks.length : 0;
      if (!p || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n || from === to) return;
      p.tracks.splice(to, 0, p.tracks.splice(from, 1)[0]); save();
    },
    // Orbit 2.1 "Not this version": the chosen version takes the old one's place in the playlist.
    replaceInPlaylist(id, trackId, t) { const p = playlistById(id), i = p ? p.tracks.findIndex(x => x.id === trackId) : -1; if (i >= 0 && t && t.id) { p.tracks[i] = slim(t); save(); } return i >= 0; },
    // Other versions of a song (for "Not this version"): the same title and artist found on YouTube Music, this one left out.
    async versionsOf(t) {
      const names = (t.artists || []).map(a => a && a.name).filter(Boolean);
      const q = `${t.title || ''} ${names[0] || ''}`.trim(), ft = Search.fold(String(t.title || '').replace(/\s*[([].*$/, ''));
      const [songs, vids] = await Promise.all([provider.songs(q).catch(() => []), yt.videos(q).catch(() => [])]);
      const seen = new Set([String(t.id)]);
      return [...songs, ...vids].filter(v => v && !seen.has(v.id) && seen.add(v.id) && (!ft || Search.fold(v.title).includes(ft))).slice(0, 10);
    },
    removeFromPlaylist(id, trackId) { const p = playlistById(id), i = p ? p.tracks.findIndex(t => t.id === trackId) : -1; if (i >= 0) { p.tracks.splice(i, 1); save(); } },

    // Plays: kept on the phone (the newest 10000, the PC's included) and copied to the PC by sync().
    addHistory(t, ms) {
      const h = { id: D.nextId++, t: slim(t), at: Date.now(), startup: ms ?? null, listened: null };
      D.history.push(h); if (D.history.length > 10000) D.history.splice(0, D.history.length - 10000);
      if (!offline.ids.has(h.t.id) && !(D.offlineSkip || []).includes(h.t.id)) offlinePost([h.t], true);   // every song you play is kept for offline
      save(); return h.id;
    },
    setListened(id, ms) { const h = D.history.find(x => x.id === +id); if (h) { h.listened = Math.max(0, Math.round(+ms) || 0); save(); } },
    recent: n => recent(+n || 20),
    tarsPlan: () => tarsPlan(),
    marsLeg: (kind, seed, avoid) => marsLeg(kind, seed, avoid),
    stats: days => computeStats(D.history.map(h => ({ at: h.at, listened: h.listened, startup: h.startup, device: h.device === 'pc' ? null : 'iphone', t: h.t })), D.likes.map(l => l.at), days ? +days : null),
    // Orbit 3.0: plays per song from your own history (counted plays: heard 30 s or more, or not measured), for the
    // slab's back, album rows ("You: N plays"), the artist page's Popular order and stickers.
    playCounts() {
      const out = {};
      for (const h of D.history) if (h.t && h.t.id && (h.listened == null || h.listened >= 30e3)) out[h.t.id] = (out[h.t.id] || 0) + 1;
      return out;
    },
    songStats(id) {
      id = String(id); const per = new Map(); let mine = null;
      for (const h of D.history) {
        if (!h.t || !h.t.id || !(h.listened == null || h.listened >= 30e3)) continue;
        const e = per.get(h.t.id) || { plays: 0, ms: 0, first: h.at };
        e.plays++; e.ms += h.listened != null ? h.listened : (+h.t.duration || 0) * 1000; e.first = Math.min(e.first, h.at); per.set(h.t.id, e);
      }
      mine = per.get(id);
      if (!mine) return { plays: 0, ms: 0, rank: null, first: null };
      const rank = 1 + [...per.values()].filter(e => e.plays > mine.plays).length;
      return { plays: mine.plays, ms: mine.ms, rank, first: mine.first };
    },
    searches: () => D.searches.slice(0, 10),
    addSearch(q) { q = String(q).trim().slice(0, 200); if (!q) return; D.searches = [q, ...D.searches.filter(x => x !== q)].slice(0, 30); save(); },
    removeSearch(q) { D.searches = D.searches.filter(x => x !== q); save(); },
    clearSearches() { D.searches = []; save(); },
    // Songs you hid from Home (its ⋯ menu): left off Home's grid and shelves. Undo shows it again.
    hiddenHome: () => D.hiddenHome || [],
    hideOnHome(id, on = true) { id = String(id).slice(0, 64); D.hiddenHome = (D.hiddenHome || []).filter(x => x !== id).concat(on ? [id] : []).slice(-500); save(); return null; },
    libraryArtists: () => tasteArtists(40).filter(a => a.id).map(a => ({ id: a.id, name: a.name, art: a.track.art })),
    libraryAlbums() {
      const by = new Map();
      for (const t of [...D.history.slice(-800).reverse().map(h => h.t), ...D.likes.map(l => l.t)]) if (t.albumId && !by.has(t.albumId)) by.set(t.albumId, { id: t.albumId, title: t.album || 'Album', artist: ((t.artists || [])[0] || {}).name || '', art: t.art });
      return [...by.values()].slice(0, 40);
    },

    // The song's audio address: straight from YouTube; if that fails and a PC is linked, through the PC.
    async prepare(t) {
      try { return await chosenStream(t); } catch (e) {
        if (!D.pc) throw e;
        const path = await pc('prepare', [slim(t)]).catch(() => { throw e; });
        return `http://${D.pc.host}${path}?code=${encodeURIComponent(D.pc.code)}`;
      }
    },
    // The next songs' audio addresses, fetched ahead so a tap starts at once (a few at a time, the first at once).
    prefetch(tracks) { speculate((tracks || []).slice(0, 8)); return null; },
    // The hidden YouTube Music engine (Player.swift ytmStart): the id to play for this song, its lyrics video when there is one.
    lyricVideo: t => lyricVideoOf(t),
    // Orbit 3.0 (audit): the recording the hidden site should play, without fetching any stream address. A music video
    // becomes its song's official audio (officialOf, the same rule the normal engine uses), then that song's close
    // "lyrics" upload when there is one (Orbit 2.1). A catalogue song or a version you chose is itself the recording.
    async recordingFor(t) {
      if (!t || !t.id) return null;
      // Orbit 3.0.1: uncensored first. 6.6.1: a catalogue recording always plays itself; a lyrics upload, which may start up to
      // two seconds off and so push the lyrics out of time, only stands in for a video that has no catalogue recording.
      const o = await officialOf(t).catch(() => null), song = o || t;
      const x = await uncensoredOf(song).catch(() => null), base = x || song;
      const lv = base.kind === 'video' ? await lyricVideoOf(base, !!base.explicit).catch(() => null) : null;
      return lv || base.id;
    },
    // The player couldn't play this address (expired, or tied to another network): the next try fetches a new one.
    // The player found what really plays has another length than the listing: the library takes the real one.
    trackLength(id, secs) { realLength(id, secs); return null; },
    forgetStream(id) { const o = officialFor.get(String(id)), x = (uncens[String(id)] || {}).x; streams.delete(String(id)); if (o) streams.delete(o.id); if (x) streams.delete(x.id); keepStreams(); return null; },

    // ---- the optional PC link
    // error: only when it needs you (a changed code) or nothing has synced for a day; a PC that's off is normal.
    pcStatus: () => ({ linked: !!D.pc, host: D.pc ? D.pc.host : '', lastSync: D.lastSync || 0, pending: D.pc ? pending() : 0, version: D.pc ? D.pc.version || 0 : 0,
      error: lastError && (lastError.auth || Date.now() - (D.lastSync || 0) > 86400e3) ? lastError.message : '' }),
    async linkPc(host, code) {
      if (window.SPUTNIK) throw new Error('Sputnik is for tests: link the laptop in Orbit, so your real library stays as it is.');
      host = String(host).trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''); if (!/:\d+$/.test(host)) host += ':47800';
      code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!code) throw new Error('Type the pairing code shown in Orbit on the PC.');
      // the first request can fail while iOS is still asking for Local Network permission: try once more
      const ping = () => net(`http://${host}/api/ping`, { headers: { Authorization: `Bearer ${code}` }, timeout: 8 });
      let r = await ping().catch(() => null);
      if (!r || r.status === 0) { await new Promise(res => setTimeout(res, 1800)); r = await ping().catch(() => null); }
      if (!r || r.status === 0) throw new Error(`Couldn't reach your PC at ${host}. Keep Orbit open on the PC, use the same Wi-Fi, and allow Local Network for Orbit in iPhone Settings › Privacy.`);
      if (r.status === 401) throw new Error("That code isn't right. It's in Orbit on the PC: Settings › iPhone.");
      if (!r.ok) throw new Error(`The PC answered ${r.status}.`);
      const info = await r.json().catch(() => ({}));
      D.pc = { host, code, hosts: [...new Set([host, ...(info.addresses || [])])], instance: info.instance || null, version: +info.version || 2 };
      D.base = null; D.pcCursor = 0; D.pcCursor2 = null; D.outbox = null; save();
      return sync();
    },
    unlinkPc() { D.pc = null; D.base = null; D.outbox = null; D.pcCursor2 = null; save(); },
    // You pressed Sync now: the real outcome, even a miss the status line would keep quiet about.
    syncNow: () => sync().then(st => ({ ...st, ok: !lastError, problem: lastError ? lastError.message : '' })),
    // The app is going to the background (Orbit/WebShell.swift, inside iOS's extra seconds): write the library now, then sync.
    flush: () => { writeNow(); return calls.syncNow(); },
  };

  // ---- sync with the PC (when linked and reachable). The phone works without it: this only shares likes, playlists and
  // plays, quietly, whenever both can see each other. ORBIT_Phone_PC_Link_Research (2026-11-23), "middle" tier:
  //  - a PC with protocol 3 (ping.version) gets everything compared in one syncSnapshot and every change in syncApply
  //    batches. Each change has an op id the PC remembers, and the batch is saved on the phone (D.outbox) before it is
  //    sent: a lost answer, a crash or the app being closed mid-sync resends it, and nothing is applied twice.
  //  - likes are set (not toggled), plays carry their own id (<device>:<n>), the PC's plays are read with a (time, row)
  //    cursor, so two plays in one millisecond are both copied.
  //  - an older PC keeps the old call-by-call sync (legacySync), unchanged.
  async function pc(name, args = []) {
    const r = await net(`http://${D.pc.host}/api/call`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${D.pc.code}` }, body: JSON.stringify({ name, args }), timeout: 20 });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(body.error || `The PC answered ${r.status}.`), { status: r.status });
    return body.data;
  }
  // 3-way merge of two sets against their common past: [onlyHere -> add there | remove here, onlyThere -> add here | remove there]
  function merge(base, here, there) {
    const out = { addThere: [], delHere: [], addHere: [], delThere: [] };
    for (const k of here) if (!there.has(k)) (base.has(k) ? out.delHere : out.addThere).push(k);
    for (const k of there) if (!here.has(k)) (base.has(k) ? out.delThere : out.addHere).push(k);
    return out;
  }
  // This phone's id (for play ids and op ids): made once, kept in the library.
  // Which kind of device this is, for the PC's history: the iPhone app (default) or Orbit desktop (desktop/web/desktop.js).
  const MY_DEVICE = window.orbitDevice === 'desktop' ? 'desktop' : 'iphone';
  const deviceId = () => D.deviceId || (D.deviceId = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(36).padStart(2, '0')).join(''));
  const nextOp = () => `${deviceId()}.${D.opSeq = (D.opSeq || 0) + 1}`;

  // Which of the PC's addresses answers right now (home Wi-Fi, Tailscale...). The last good one first, alone and quick;
  // then all the others at once, the first real answer wins (it used to try them one by one, 3 s each). An answer only
  // counts if it is Orbit, and the same PC as before (its instance id): a different service on an old address is ignored.
  async function ping(host, timeout) {
    const r = await net(`http://${host}/api/ping`, { headers: { Authorization: `Bearer ${D.pc.code}` }, timeout });
    const body = await r.json().catch(() => ({}));
    if (r.status === 401 && /pairing code/i.test(body.error || '')) throw Object.assign(new Error("The PC's code has changed: unlink and link again."), { auth: true });
    if (!r.ok || body.app !== 'orbit') throw new Error('not Orbit');
    if (D.pc.instance && body.instance && body.instance !== D.pc.instance) throw new Error('a different PC');
    return { host, info: body };
  }
  async function reach() {
    const all = [...new Set([D.pc.host, ...(D.pc.hosts || [])])].slice(0, 8);
    let got = await ping(all[0], 2.5).catch(e => { if (e.auth) throw e; return null; });
    if (!got && all.length > 1) {
      got = await new Promise((resolve, reject) => {
        let left = all.length - 1, auth = null;
        for (const host of all.slice(1)) ping(host, 4).then(resolve, e => { if (e.auth) auth = e; if (--left === 0) (auth ? reject(auth) : resolve(null)); });
      });
    }
    if (!got) throw Object.assign(new Error("Can't reach the PC right now. It syncs by itself next time it can."), { offline: true });
    const { host, info } = got;
    D.pc.host = host;
    if (info.instance) D.pc.instance = info.instance;
    if (info.addresses) D.pc.hosts = [...new Set([host, ...info.addresses, ...(D.pc.hosts || [])])].slice(0, 8);
    D.pc.version = +info.version || 2;
    return info;
  }

  // The library file, written now (not on the usual delay) and without scheduling another sync.
  function writeNow() {
    clearTimeout(saveTimer);
    const s = JSON.stringify(D);
    if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'save', data: s }); else try { localStorage.setItem(KEY, s); } catch { /* ignore */ }
  }
  // When it last worked, and why not since. A miss (PC off, other network) is normal and not shown as a problem until
  // nothing has synced for a day; a changed code is shown at once.
  let syncing = null, syncTimer = 0, lastError = null;
  const pending = () => D.history.filter(x => !x.synced && x.device !== 'pc').length + ((D.outbox && D.outbox.ops.length) || 0);
  const syncSoon = (ms = 8000) => { clearTimeout(syncTimer); if (D.pc) syncTimer = setTimeout(sync, ms); };
  function sync() {
    if (!D.pc) return Promise.resolve(calls.pcStatus());
    if (!syncing) {
      syncing = (async () => {
        const info = await reach();
        await (info.version >= 3 ? syncV3() : legacySync());
        D.lastSync = Date.now(); lastError = null; writeNow();
      })().catch(e => { lastError = { message: e.message, auth: !!e.auth, offline: !!e.offline, at: Date.now() }; })
        .then(() => { syncing = null; return calls.pcStatus(); });
    }
    return syncing;
  }

  // The PC's plays since the cursor, for the phone's stats (its copies of the phone's own plays are skipped). A play still
  // going on the PC (no length yet, under 3 h old) waits for the next sync. Returns whether anything was added.
  function takePcPlays(rows) {
    let added = false;
    for (const r of rows) {
      if (r.listened == null && Date.now() - r.at < 3 * 3600e3) return { added, stop: true };
      D.pcCursor2 = { at: r.at, id: r.id };
      if (r.device === MY_DEVICE) continue;   // our own plays, copied back (the phone is 'iphone', Orbit desktop 'desktop')
      D.history.push({ id: D.nextId++, t: slim(r.t), at: r.at, startup: r.startup, listened: r.listened, device: 'pc', synced: true });
      added = true;
    }
    return { added, stop: false };
  }

  async function syncV3() {
    let changed = false;
    // 1. a batch left from last time (sent, but no answer kept): send it again first; the PC skips what it already has
    await flushOutbox();
    // 2. one snapshot (more pages only while there are more of the PC's plays)
    if (!D.pcCursor2) D.pcCursor2 = { at: +D.pcCursor || 0, id: D.pcCursor ? Number.MAX_SAFE_INTEGER : 0 };   // from the old cursor: nothing re-copied
    let snap = await pc('syncSnapshot', [D.pcCursor2]);
    for (let page = 0; ; page++) {
      const { added, stop } = takePcPlays(snap.history || []);
      changed = changed || added;
      if (stop || !snap.more || page >= 20) break;
      snap = await pc('syncSnapshot', [D.pcCursor2]);
    }
    if (changed) { D.history.sort((a, b) => a.at - b.at); if (D.history.length > 10000) D.history.splice(0, D.history.length - 10000); }
    // 3. compare with what both had last time; change the phone now, and collect what the PC needs
    const base = D.base || { likes: [], playlists: {} }, done = { likes: [], playlists: {}, covers: {} }, ops = [];
    const pcLikes = snap.likes || [], pcIds = new Set(pcLikes.map(t => t.id)), myIds = new Set(D.likes.map(l => l.t.id));
    const m = merge(new Set(base.likes), myIds, pcIds);
    for (const id of m.addThere) ops.push({ opId: nextOp(), op: 'like', t: slim(D.likes.find(l => l.t.id === id).t), on: true });
    for (const id of m.delThere) ops.push({ opId: nextOp(), op: 'like', t: slim(pcLikes.find(t => t.id === id)), on: false });
    if (m.delHere.length || m.addHere.length) changed = true;
    D.likes = D.likes.filter(l => !m.delHere.includes(l.t.id));
    for (const id of m.addHere) D.likes.push({ t: slim(pcLikes.find(t => t.id === id)), at: Date.now() });
    done.likes = D.likes.map(l => l.t.id);
    // playlists, matched by name; then the songs in each (a new one on the PC side is named by its create op)
    const byName = new Map((snap.playlists || []).map(p => [p.name, p]));
    const pm = merge(new Set(Object.keys(base.playlists)), new Set(D.playlists.map(p => p.name)), new Set(byName.keys()));
    for (const name of pm.addThere) { const opId = nextOp(); ops.push({ opId, op: 'plCreate', name }); byName.set(name, { id: `new:${opId}`, name, tracks: [] }); }
    for (const name of pm.delThere) { ops.push({ opId: nextOp(), op: 'plDelete', id: byName.get(name).id }); byName.delete(name); }
    if (pm.delHere.length || pm.addHere.length) changed = true;
    D.playlists = D.playlists.filter(p => !pm.delHere.includes(p.name));
    for (const name of pm.addHere) D.playlists.push({ id: D.nextId++, name, at: Date.now(), tracks: [] });
    const pcCovers = [...byName.values()].some(p => p.coverHash !== undefined);   // a PC from before 4.4 can't take covers
    const covered = new Set();
    for (const p of D.playlists) {
      const there = byName.get(p.name); if (!there) continue;
      const pcTracks = there.tracks || [];
      const tm = merge(new Set(base.playlists[p.name] || []), new Set(p.tracks.map(t => t.id)), new Set(pcTracks.map(t => t.id)));
      for (const id of tm.addThere) ops.push({ opId: nextOp(), op: 'plAdd', id: there.id, t: slim(p.tracks.find(t => t.id === id)) });
      for (const id of tm.delThere) ops.push({ opId: nextOp(), op: 'plRemove', id: there.id, trackId: id });
      if (tm.delHere.length || tm.addHere.length) changed = true;
      p.tracks = p.tracks.filter(t => !tm.delHere.includes(t.id)).concat(tm.addHere.map(id => slim(pcTracks.find(t => t.id === id))));
      done.playlists[p.name] = p.tracks.map(t => t.id);
      if (pcCovers && !covered.has(p.name)) { covered.add(p.name); await syncCover(p, there); }   // two lists of one name: the first one's cover
    }
    // Its own cover: the side that changed since last time wins. When both did, the PC's; the first time (nothing in
    // common yet), this one's. A PC without a cover only clears this one if it had this very cover and removed it.
    async function syncCover(p, there) {
      const mine = coverHash(p.cover), theirs = there.coverHash || '', was = (base.covers || {})[p.name];
      if (p.cover && !okCover(p.cover)) return;   // the PC would refuse it: it stays here
      done.covers[p.name] = mine;
      if (mine === theirs) return;
      if (theirs === was || (mine && (was === undefined || (!theirs && mine !== was)))) {
        ops.push({ opId: nextOp(), op: 'plCover', id: there.id, cover: p.cover || null });
        return;
      }
      const got = theirs ? await pc('playlistCover', [there.id]).catch(() => null) : null;
      if (coverHash(p.cover) !== mine) { delete done.covers[p.name]; return; }   // changed here meanwhile: that one goes next time
      if (theirs && !okCover(got)) { if (was === undefined) delete done.covers[p.name]; else done.covers[p.name] = was; return; }   // didn't arrive: next time
      if (got) p.cover = got; else delete p.cover;
      done.covers[p.name] = coverHash(p.cover); changed = true;
    }
    // 4. the phone's finished plays (the one playing now goes once it has ended)
    const plays = D.history.filter(x => !x.synced && x.device !== 'pc' && (x.listened != null || Date.now() - x.at > 3 * 3600e3));
    for (const h of plays) ops.push({ opId: `${deviceId()}.play.${h.id}`, op: 'play', playId: `${deviceId()}:${h.id}`, device: MY_DEVICE, t: slim(h.t), at: h.at, startup: h.startup ?? null, listened: h.listened ?? null });
    // 5. saved with the phone's own changes in one write, then sent; the common past moves only once all of it is in
    D.outbox = { ops, base: done, plays: plays.map(h => h.id) };
    writeNow();
    if (changed) window.dispatchEvent(new Event('orbit-synced'));   // app.js redraws the library
    await flushOutbox();
  }
  // Sends what's waiting in D.outbox, up to 100 changes per request, saving progress after each.
  async function flushOutbox() {
    const box = D.outbox;
    if (!box) return;
    while (box.ops.length) {
      // 100 changes per request, fewer when covers make it big (the request travels to the app inside an address, see net)
      let n = 0, size = 0;
      while (n < Math.min(100, box.ops.length)) {
        size += JSON.stringify(box.ops[n]).length;
        if (n && size > 5e5) break;
        n++;
      }
      const chunk = box.ops.slice(0, n);
      const results = await pc('syncApply', [chunk]);
      if (!Array.isArray(results) || results.length !== chunk.length) throw new Error('The PC gave an unexpected answer.');
      box.ops = box.ops.slice(chunk.length);
      writeNow();
    }
    const sent = new Set(box.plays || []);
    for (const h of D.history) if (sent.has(h.id)) h.synced = true;
    D.base = box.base;
    D.outbox = null;
    writeNow();
  }

  // The sync for a PC that hasn't been updated (protocol 2): call by call, as before.
  async function legacySync() {
    const base = D.base || { likes: [], playlists: {} }, done = { likes: [], playlists: {} };
    let changed = false;
    for (const r of await pc('historySince', [D.pcCursor || 0])) {
      if (r.listened == null && Date.now() - r.at < 3 * 3600e3) break;
      D.pcCursor = r.at;
      if (r.device === MY_DEVICE) continue;   // our own plays, copied back (the phone is 'iphone', Orbit desktop 'desktop')
      D.history.push({ id: D.nextId++, t: slim(r.t), at: r.at, startup: r.startup, listened: r.listened, device: 'pc', synced: true }); changed = true;
    }
    if (changed) { D.history.sort((a, b) => a.at - b.at); if (D.history.length > 10000) D.history.splice(0, D.history.length - 10000); }
    for (const h of D.history.filter(x => !x.synced && (x.listened != null || Date.now() - x.at > 3 * 3600e3)).slice(0, 200)) {
      const id = await pc('addHistory', [h.t, h.startup, h.at]);
      if (h.listened != null) await pc('setListened', [id, h.listened]);
      h.synced = true;
    }
    const pcLikes = await pc('likes'), pcIds = new Set(pcLikes.map(t => t.id)), myIds = new Set(D.likes.map(l => l.t.id));
    const m = merge(new Set(base.likes), myIds, pcIds);
    for (const id of [...m.addThere, ...m.delThere]) await pc('toggleLike', [m.addThere.includes(id) ? D.likes.find(l => l.t.id === id).t : pcLikes.find(t => t.id === id)]);
    if (m.delHere.length || m.addHere.length) changed = true;
    D.likes = D.likes.filter(l => !m.delHere.includes(l.t.id));
    for (const id of m.addHere) D.likes.push({ t: slim(pcLikes.find(t => t.id === id)), at: Date.now() });
    done.likes = D.likes.map(l => l.t.id);
    const pcLists = await pc('playlists'), byName = new Map(pcLists.map(p => [p.name, p]));
    const pm = merge(new Set(Object.keys(base.playlists)), new Set(D.playlists.map(p => p.name)), new Set(byName.keys()));
    for (const name of pm.addThere) byName.set(name, { id: await pc('createPlaylist', [name]), name });
    for (const name of pm.delThere) { await pc('deletePlaylist', [byName.get(name).id]); byName.delete(name); }
    if (pm.delHere.length || pm.addHere.length) changed = true;
    D.playlists = D.playlists.filter(p => !pm.delHere.includes(p.name));
    for (const name of pm.addHere) D.playlists.push({ id: D.nextId++, name, at: Date.now(), tracks: [] });
    for (const p of D.playlists) {
      const there = byName.get(p.name); if (!there) continue;
      const pcTracks = (await pc('playlist', [there.id])).tracks || [];
      const tm = merge(new Set(base.playlists[p.name] || []), new Set(p.tracks.map(t => t.id)), new Set(pcTracks.map(t => t.id)));
      for (const id of tm.addThere) await pc('addToPlaylist', [there.id, p.tracks.find(t => t.id === id)]);
      for (const id of tm.delThere) await pc('removeFromPlaylist', [there.id, id]);
      if (tm.delHere.length || tm.addHere.length) changed = true;
      p.tracks = p.tracks.filter(t => !tm.delHere.includes(t.id)).concat(tm.addHere.map(id => slim(pcTracks.find(t => t.id === id))));
      done.playlists[p.name] = p.tracks.map(t => t.id);
    }
    D.base = done;
    if (changed) window.dispatchEvent(new Event('orbit-synced'));
  }

  // When it syncs: at launch, when the app comes back to the front, 8 s after a change, when the network changes, and
  // when the app asks (a song ending while music plays in the background, the app going to the background, iOS's
  // background refresh: Orbit/WebShell.swift). While open, also every 5 minutes; never on a timer in the background.
  setTimeout(sync, 1500);
  setInterval(() => { if (!document.hidden) sync(); }, 5 * 60e3);
  let netKind = '';
  window.orbitNet = e => { const k = String((e && e.kind) || ''); if (netKind && k && k !== netKind) syncSoon(2000); netKind = k; };
  // Cold start: the visitor id YouTube's player wants (otherwise fetched in front of the first song) and the last songs'
  // addresses, now instead of on the first tap.
  // Orbit 3.0 (audit): with the hidden YouTube Music engine none of that is used (the site finds its own audio), so
  // only the downloads run, and a little later, so they don't compete with the first song's start.
  setTimeout(() => {
    if (YTM_ENGINE) return;
    if (typeof yt.warmup === 'function') yt.warmup().catch(() => {});   // (test stand-ins may not have it)
    speculate(D.history.slice(-4).reverse().map(h => h.t).filter(Boolean));
  }, 0);
  setTimeout(() => offlineKeep(), YTM_ENGINE ? 15000 : 0);   // downloaded playlists: anything still missing is fetched
  document.addEventListener('visibilitychange', () => { if (document.hidden) writeNow(); else sync(); });

  window.orbitLocal = {
    async call(name, args) {
      const fn = calls[name];
      if (!fn) throw new Error(`unknown call ${name}`);
      return fn(...(args || []));
    },
    _merge: merge,
  };
})();
