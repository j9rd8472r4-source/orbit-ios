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
  const { arrangeSearch } = window.OrbitCore.matcher, { computeStats } = window.OrbitCore.stats;
  const { parseFeed, matchArtists, newest, originalOf, pagePictures } = window.OrbitCore.news, { createLyrics } = window.OrbitCore.lyrics;

  // ---- HTTP (see the header). r: { url, method, headers, body, timeout }
  async function net(url, o = {}) {
    const r = await fetch(`net?r=${encodeURIComponent(JSON.stringify({ url, method: o.method || 'GET', headers: o.headers || {}, body: o.body, timeout: o.timeout || 20 }))}`,
      { headers: CODE ? { Authorization: `Bearer ${CODE}` } : {} });
    if (r.status === 599) throw new Error((await r.text()) || 'No connection.');   // the request itself failed (offline, timeout)
    return { status: r.status, ok: r.ok, json: () => r.json(), text: () => r.text() };
  }
  const yt = window.OrbitYT.createYT({ net });

  // ---- storage
  const blank = { v: 1, likes: [], playlists: [], history: [], searches: [], cache: {}, nextId: 1, pc: null, base: null };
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
    }, 300);
    syncSoon();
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
  const remember = (key, ms, fn) => {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.p;
    const p = fn(); memo.set(key, { p, at: Date.now() }); p.catch(() => memo.delete(key));
    if (memo.size > 120) memo.delete(memo.keys().next().value);
    return p;
  };

  // ---- library (shapes as main/db.js)
  const slim = t => ({ id: String(t.id), title: String(t.title || ''), artists: (t.artists || []).map(a => ({ name: a.name, id: a.id || null })), album: t.album || null, albumId: t.albumId || null, duration: t.duration ?? null, explicit: !!t.explicit, art: t.art || null, kind: t.kind || 'official', source: t.source || 'ytmusic' });
  const playlistById = id => D.playlists.find(p => p.id === +id);
  function tasteArtists(n = 8) {
    const by = new Map();
    const add = (t, w) => { const a = (t.artists || [])[0]; if (!a || !a.name) return; const k = a.id || a.name, e = by.get(k) || { id: a.id || null, name: a.name, weight: 0, track: t }; e.weight += w; by.set(k, e); };
    D.history.slice(-800).reverse().forEach(h => add(h.t, 1));
    D.likes.forEach(l => add(l.t, 3));
    return [...by.values()].sort((x, y) => y.weight - x.weight).slice(0, n);
  }
  function recent(n = 20) {
    const seen = new Set(), out = [];
    for (let i = D.history.length - 1; i >= 0 && out.length < n; i--) { const t = D.history[i].t; if (!seen.has(t.id)) { seen.add(t.id); out.push(t); } }
    return out;
  }
  const lyrics = createLyrics({ cache: { get: k => cacheGet(k), set: cacheSet }, fetcher: (u, o) => net(u, { headers: o.headers, timeout: 8 }) });

  // ---- audio: the song's own AAC link from YouTube, reused until shortly before it expires
  const streams = new Map();
  async function streamFor(t) {
    const hit = streams.get(t.id);
    if (hit && hit.pending) return (await hit.pending).url;   // already being fetched (a prefetch): wait for that one
    if (hit && hit.expire * 1000 > Date.now() + 10 * 60e3) return hit.url;
    const p = yt.resolve(t.id);
    streams.set(t.id, { pending: p });
    try { const s = await p; streams.set(t.id, s); return s.url; } catch (e) { streams.delete(t.id); throw e; }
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
  const configP = fetch('phone-config.json').then(r => r.json()).catch(() => ({ home: { chartCountry: 'ZZ', refreshMinutes: 20, tasteArtists: 8, mixes: 3, newFromArtistsMax: 12, trendingMax: 14, trendingChart: 'Daily Top', news: { feeds: [], perFeed: 8, max: 14 } }, shelfTitles: {} }));
  const uniqueBy = (list, key) => { const seen = new Set(); return list.filter(x => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
  async function buildHome() {
    const { home: cfg, shelfTitles: titles = {} } = await configP;
    const taste = tasteArtists(cfg.tasteArtists), names = taste.map(t => t.name), now = new Date();
    const minYear = now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
    const seed = recent(1)[0];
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
    add('mixes', 'mixes', mixes.filter(Boolean).map(({ a, r }) => ({ id: `mix:${a.id || a.name}`, title: `${a.name} mix`, subtitle: 'Made for you', art: a.track.art,
      tracks: uniqueBy([a.track, ...r.filter(t => t.id !== a.track.id)], t => t.id).slice(0, 25) })).filter(m => m.tracks.length > 1));
    const fresh = newFrom.filter(Boolean).flatMap(({ a, r }) => r.albums.filter(x => x.id && +x.year >= minYear).map(x => ({ id: x.id, title: x.title, subtitle: `${a.name} · ${x.year}`, art: x.art, weight: a.weight, year: +x.year })));
    add('newFromArtists', 'albums', uniqueBy(fresh.sort((x, y) => y.year - x.year || y.weight - x.weight), x => x.id).slice(0, cfg.newFromArtistsMax));
    if (news) add('newsMine', 'news', news.mine.map(i => ({ ...i, subtitle: `About ${i.matched.slice(0, 2).join(', ')}` })));
    if (world) {
      add('trending', 'tracks', world.trending.slice(0, cfg.trendingMax), { title: (titles.trending || 'Trending in {country}').replace('{country}', cfg.chartCountryName || cfg.chartCountry) });
      add('charts', 'playlists', world.charts);
    }
    if (because) add('because', 'tracks', uniqueBy(because.r.filter(t => t.id !== because.seed.id), t => t.id).slice(0, 14), { title: `Because you played ${because.seed.title}` });
    if (news) add('news', 'news', news.all);
    // A source that failed this time keeps its shelf from the last good feed instead of vanishing.
    const prev = (cacheGet('homeFeed') || {}).data;
    if (prev) for (const old of prev.shelves) if (!shelves.some(s => s.id === old.id)) shelves.push({ ...old, stale: true });
    const order = ['mixes', 'newFromArtists', 'newsMine', 'trending', 'charts', 'because', 'news'];
    shelves.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const feed = { generatedAt: Date.now(), taste: names, shelves };
    cacheSet('homeFeed', feed);
    return feed;
  }

  // ---- the calls (main/api.js names)
  const SHORT = /^[^\s]{2,8}$/;
  const calls = {
    async searchSmart(s, kind) {
      s = String(s).slice(0, 200);
      if (kind === 'songs') return { top: null, artists: [], albums: [], ...arrangeSearch(s, await yt.songs(s), null) };
      if (kind === 'artists' || kind === 'albums') return { songs: [], artist: null, ...(await yt.searchAll(s, kind)) };
      // A short, half-typed word ("kan") means what most people mean by it ("kanye west"): the most popular completion.
      let text = s;
      if (SHORT.test(s.trim())) {
        const sug = await yt.suggest(s.trim()).catch(() => []), low = s.trim().toLowerCase();
        text = sug.find(x => x.toLowerCase().startsWith(low) && x.toLowerCase() !== low) || s;
      }
      const [songs, all] = await Promise.all([yt.songs(text), yt.searchAll(text).catch(() => ({ top: null, artists: [], albums: [] }))]);
      return { ...all, ...arrangeSearch(text, songs, all.top), showing: text === s ? null : text };
    },
    suggest: q => remember(`sug:${String(q).toLowerCase()}`, 10 * 60e3, () => yt.suggest(String(q).slice(0, 100))),   // as-you-type
    artist: id => remember(`artist:${id}`, 30 * 60e3, () => yt.artist(String(id))),
    album: id => remember(`album:${id}`, 60 * 60e3, () => yt.album(String(id))),
    radio: id => remember(`radio:${id}`, 10 * 60e3, () => yt.radio(String(id))),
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
    playlists: () => D.playlists.map(p => ({ id: p.id, name: p.name, count: p.tracks.length })),
    playlist: id => { const p = playlistById(id); return p ? { id: p.id, name: p.name, tracks: p.tracks } : { id: +id, name: '', tracks: [] }; },
    createPlaylist(name) { const p = { id: D.nextId++, name: String(name).slice(0, 100) || 'New playlist', at: Date.now(), tracks: [] }; D.playlists.push(p); save(); return p.id; },
    renamePlaylist(id, name) { const p = playlistById(id); if (p) { p.name = String(name).slice(0, 100); save(); } },
    deletePlaylist(id) { D.playlists = D.playlists.filter(p => p.id !== +id); save(); },
    addToPlaylist(id, t) { const p = playlistById(id); if (p) { p.tracks.push(slim(t)); save(); } },
    removeFromPlaylist(id, trackId) { const p = playlistById(id), i = p ? p.tracks.findIndex(t => t.id === trackId) : -1; if (i >= 0) { p.tracks.splice(i, 1); save(); } },

    // Plays: kept on the phone (the newest 10000, the PC's included) and copied to the PC by sync().
    addHistory(t, ms) {
      const h = { id: D.nextId++, t: slim(t), at: Date.now(), startup: ms ?? null, listened: null };
      D.history.push(h); if (D.history.length > 10000) D.history.splice(0, D.history.length - 10000);
      save(); return h.id;
    },
    setListened(id, ms) { const h = D.history.find(x => x.id === +id); if (h) { h.listened = Math.max(0, Math.round(+ms) || 0); save(); } },
    recent: n => recent(+n || 20),
    stats: days => computeStats(D.history.map(h => ({ at: h.at, listened: h.listened, startup: h.startup, device: h.device === 'pc' ? null : 'iphone', t: h.t })), D.likes.map(l => l.at), days ? +days : null),
    searches: () => D.searches.slice(0, 10),
    addSearch(q) { q = String(q).trim().slice(0, 200); if (!q) return; D.searches = [q, ...D.searches.filter(x => x !== q)].slice(0, 30); save(); },
    removeSearch(q) { D.searches = D.searches.filter(x => x !== q); save(); },
    clearSearches() { D.searches = []; save(); },
    libraryArtists: () => tasteArtists(40).filter(a => a.id).map(a => ({ id: a.id, name: a.name, art: a.track.art })),
    libraryAlbums() {
      const by = new Map();
      for (const t of [...D.history.slice(-800).reverse().map(h => h.t), ...D.likes.map(l => l.t)]) if (t.albumId && !by.has(t.albumId)) by.set(t.albumId, { id: t.albumId, title: t.album || 'Album', artist: ((t.artists || [])[0] || {}).name || '', art: t.art });
      return [...by.values()].slice(0, 40);
    },

    // The song's audio address: straight from YouTube; if that fails and a PC is linked, through the PC.
    async prepare(t) {
      try { return await streamFor(t); } catch (e) {
        if (!D.pc) throw e;
        const path = await pc('prepare', [slim(t)]).catch(() => { throw e; });
        return `http://${D.pc.host}${path}?code=${encodeURIComponent(D.pc.code)}`;
      }
    },
    // The next songs' audio addresses, fetched ahead so a tap starts at once (a few at a time).
    prefetch(tracks) { (tracks || []).slice(0, 6).forEach((t, i) => setTimeout(() => streamFor(t).catch(() => {}), i * 250)); return null; },

    // ---- the optional PC link
    pcStatus: () => ({ linked: !!D.pc, host: D.pc ? D.pc.host : '', lastSync: D.lastSync || 0, error: syncError }),
    async linkPc(host, code) {
      host = String(host).trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''); if (!/:\d+$/.test(host)) host += ':47800';
      code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const r = await net(`http://${host}/api/ping`, { headers: { Authorization: `Bearer ${code}` }, timeout: 8 });
      if (r.status === 401) throw new Error("That code isn't right. It's in Orbit on the PC: Settings › iPhone.");
      if (!r.ok) throw new Error(`The PC answered ${r.status}.`);
      const info = await r.json().catch(() => ({}));
      D.pc = { host, code, hosts: [...new Set([host, ...(info.addresses || [])])] }; D.base = null; D.pcCursor = 0; save();
      return sync();
    },
    unlinkPc() { D.pc = null; D.base = null; save(); },
    syncNow: () => sync(),
  };

  // ---- sync with the PC (when linked and reachable). Plays are copied over once; likes, playlists and their songs are
  // merged against what both sides had at the last sync, so an add or a removal on either side reaches the other.
  async function pc(name, args = []) {
    const r = await net(`http://${D.pc.host}/api/call`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${D.pc.code}` }, body: JSON.stringify({ name, args }), timeout: 15 });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `The PC answered ${r.status}.`);
    return body.data;
  }
  // 3-way merge of two sets against their common past: [onlyHere -> add there | remove here, onlyThere -> add here | remove there]
  function merge(base, here, there) {
    const out = { addThere: [], delHere: [], addHere: [], delThere: [] };
    for (const k of here) if (!there.has(k)) (base.has(k) ? out.delHere : out.addThere).push(k);
    for (const k of there) if (!here.has(k)) (base.has(k) ? out.delThere : out.addHere).push(k);
    return out;
  }
  // Which of the PC's addresses answers right now (home Wi-Fi, Tailscale...): tried quickly, the last good one first.
  async function reach() {
    for (const host of [...new Set([D.pc.host, ...(D.pc.hosts || [])])]) {
      const r = await net(`http://${host}/api/ping`, { headers: { Authorization: `Bearer ${D.pc.code}` }, timeout: 3 }).catch(() => null);
      if (r && r.status === 401) throw new Error("The PC's code has changed: unlink and link again.");
      if (r && r.ok) {
        const info = await r.json().catch(() => ({}));
        D.pc.host = host; if (info.addresses) D.pc.hosts = [...new Set([host, ...info.addresses, ...(D.pc.hosts || [])])].slice(0, 8);
        return true;
      }
    }
    throw new Error("Can't reach the PC right now. It syncs by itself next time it can.");
  }
  let syncing = null, syncTimer = 0, syncError = '';
  const syncSoon = () => { clearTimeout(syncTimer); if (D.pc) syncTimer = setTimeout(sync, 8000); };
  function sync() {
    if (!D.pc) return Promise.resolve(calls.pcStatus());
    if (!syncing) syncing = doSync().then(() => { syncError = ''; }, e => { syncError = e.message; }).then(() => { syncing = null; return calls.pcStatus(); });
    return syncing;
  }
  async function doSync() {
    await reach();
    const base = D.base || { likes: [], playlists: {} }, done = { likes: [], playlists: {} };
    let changed = false;
    // the PC's own plays, for the phone's stats (the phone's plays the PC already has come back marked iphone: skipped).
    // A play still going on the PC (no length yet, under 3 h old) waits for the next sync.
    for (const r of await pc('historySince', [D.pcCursor || 0])) {
      if (r.listened == null && Date.now() - r.at < 3 * 3600e3) break;
      D.pcCursor = r.at;
      if (r.device === 'iphone') continue;
      D.history.push({ id: D.nextId++, t: slim(r.t), at: r.at, startup: r.startup, listened: r.listened, device: 'pc', synced: true }); changed = true;
    }
    if (changed) { D.history.sort((a, b) => a.at - b.at); if (D.history.length > 10000) D.history.splice(0, D.history.length - 10000); }
    // plays (finished ones: the current one is copied once it has ended)
    for (const h of D.history.filter(x => !x.synced && (x.listened != null || Date.now() - x.at > 3 * 3600e3)).slice(0, 200)) {
      const id = await pc('addHistory', [h.t, h.startup, h.at]);
      if (h.listened != null) await pc('setListened', [id, h.listened]);
      h.synced = true;
    }
    // likes
    const pcLikes = await pc('likes'), pcIds = new Set(pcLikes.map(t => t.id)), myIds = new Set(D.likes.map(l => l.t.id));
    const m = merge(new Set(base.likes), myIds, pcIds);
    for (const id of [...m.addThere, ...m.delThere]) await pc('toggleLike', [m.addThere.includes(id) ? D.likes.find(l => l.t.id === id).t : pcLikes.find(t => t.id === id)]);
    if (m.delHere.length || m.addHere.length) changed = true;
    D.likes = D.likes.filter(l => !m.delHere.includes(l.t.id));
    for (const id of m.addHere) D.likes.push({ t: slim(pcLikes.find(t => t.id === id)), at: Date.now() });
    done.likes = D.likes.map(l => l.t.id);
    // playlists, matched by name; then the songs in each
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
    D.base = done; D.lastSync = Date.now();
    clearTimeout(saveTimer); const s = JSON.stringify(D);   // save without scheduling another sync
    if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'save', data: s }); else try { localStorage.setItem(KEY, s); } catch { /* ignore */ }
    if (changed) window.dispatchEvent(new Event('orbit-synced'));   // app.js redraws the library
  }
  // In the background, like Spotify: on launch, whenever the app comes back to the front, and every 2 minutes.
  setTimeout(sync, 1500); setInterval(sync, 2 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  window.orbitLocal = {
    async call(name, args) {
      const fn = calls[name];
      if (!fn) throw new Error(`unknown call ${name}`);
      return fn(...(args || []));
    },
    _merge: merge,
  };
})();
