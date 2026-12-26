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
  // Count simultaneous requests separately. Only completed requests enter the recent history.
  const pendingReq = new Map(), recentReq = new Map();
  // 3.8: a cold start sent ~8 page loads in 12 s and then a stream lookup (the one YouTube's bot check refused). For the
  // first 90 s after launch Home asks for its own page only (the rest comes later, spaced, or when you open it), and the
  // first stream lookup waits until YouTube requests have been quiet for 4 s (6 s at most).
  const launchedAt = Date.now(), STARTUP_MS = 90e3;
  const starting = () => Date.now() - launchedAt < STARTUP_MS;
  let lastRequestAt = 0;
  function requestSeen(key, kind) {
    if (!kind) return;
    lastRequestAt = Date.now();
    const pending = pendingReq.get(key) || 0;
    const previous = recentReq.get(key);
    if (pending) bump('reqOverlap');
    else if (previous && Date.now() - previous.at < 120e3) bump(previous.ok ? 'reqDup' : 'reqRetry');
    pendingReq.set(key, pending + 1);
  }
  function requestFinished(key, kind, ok) {
    if (!kind) return;
    const remaining = pendingReq.get(key) - 1;
    if (remaining) pendingReq.set(key, remaining);
    else pendingReq.delete(key);
    recentReq.delete(key);
    recentReq.set(key, { at: Date.now(), ok });
    if (recentReq.size > 300) recentReq.delete(recentReq.keys().next().value);
    if (!ok) bump('reqFailed');
    lastRequestAt = Date.now();
  }
  const waitingRequests = [], sharedRequests = new Map();
  let activeRequests = 0, activeOptional = 0;
  function drainRequests() {
    while (activeRequests < 3) {
      const index = waitingRequests.findIndex(job => job.priority === 0 || (activeRequests < 2 && (job.priority === 1 || !activeOptional)));
      if (index < 0) return;
      const [job] = waitingRequests.splice(index, 1);
      activeRequests++;
      if (job.priority === 2) activeOptional++;
      const finish = () => {
        activeRequests--;
        if (job.priority === 2) activeOptional--;
        drainRequests();
      };
      job.run().then(value => { finish(); job.resolve(value); }, error => { finish(); job.reject(error); });
    }
  }
  function queueRequest(priority, key, run) {
    const pending = key && sharedRequests.get(key);
    if (pending) return pending;
    const promise = new Promise((resolve, reject) => {
      waitingRequests.push({ priority, run, resolve, reject });
      waitingRequests.sort((a, b) => a.priority - b.priority);
      drainRequests();
    });
    if (key) {
      sharedRequests.set(key, promise);
      const remove = () => { if (sharedRequests.get(key) === promise) sharedRequests.delete(key); };
      promise.then(remove, remove);
    }
    return promise;
  }
  async function net(url, o = {}) {
    if (!window.VIDEO_ONLY || !/^https:\/\/(?:www\.|music\.)?youtube\.com\//.test(url)) return sendNetRequest(url, o);
    const player = url.includes('/v1/player?');
    const shareable = /\/v1\/(?:player|browse|next|search)\?/.test(url);
    const key = shareable ? JSON.stringify([url, o.method, o.headers, o.body, o.route, videoNetworkEpoch]) : null;
    const response = await queueRequest(o.priority ?? (player ? 0 : 1), key, async () => {
      if (player && o.shouldSend && !o.shouldSend()) throw new DOMException('Playback was superseded.', 'AbortError');
      return sendNetRequest(url, o);
    });
    const copy = response.clone?.() || response;
    return { status: copy.status, ok: copy.ok, route: copy.route, routeEstimated: copy.routeEstimated, retryAfter: copy.retryAfter, json: () => copy.json(), text: () => copy.text() };
  }
  async function sendNetRequest(url, o = {}) {
    o.onSend?.();
    const kind = countRequest(url), key = `${url}|${o.body ? String(o.body).slice(0, 4000) : ''}`;
    requestSeen(key, kind);
    let r;
    try {
      r = await fetch(`net?r=${encodeURIComponent(JSON.stringify({ url, method: o.method || 'GET', headers: o.headers || {}, body: o.body, timeout: o.timeout || 20, ...(o.route ? { route: o.route } : {}) }))}`,
      { headers: CODE ? { Authorization: `Bearer ${CODE}` } : {} });
    } catch (e) { requestFinished(key, kind, false); throw e; }
    requestFinished(key, kind, r.ok);
    if (r.status === 599) { throw new Error((await r.text()) || 'No connection.'); }   // the request itself failed (offline, timeout)
    // 3.10: route 'cell' = the app sent it over mobile data (Wi-Fi was up too); otherwise the phone's current connection
    return { status: r.status, ok: r.ok, retryAfter: r.headers?.get('Retry-After'), route: r.headers?.get('X-Signal-Route') || '', routeEstimated: r.headers?.get('X-Signal-Route-Estimated') === '1', json: () => r.json(), text: () => r.text(), clone: typeof r.clone === 'function' ? () => { const c = r.clone(); return { status: c.status, ok: c.ok, retryAfter: c.headers.get('Retry-After'), route: c.headers.get('X-Signal-Route') || '', routeEstimated: c.headers.get('X-Signal-Route-Estimated') === '1', json: () => c.json(), text: () => c.text() }; } : null };
  }
  // 3.10 (point 2): YouTube's visitor id is kept in the saved data between launches (yt.js createYT)
  const yt = window.OrbitYT.createYT({ net });
  const videoYT = window.OrbitYT.createYT({ net, playerVisitorOnly: true, visitorStore: { get: () => D.vPlayerVisitor || '', set: v => { if (D.vPlayerVisitor !== v) { D.vPlayerVisitor = v || ''; save(); } } } });
  // Signal only: native code reads WebKit's signed-in cookies. The page gets data, never cookies or auth headers.
  const signedReads = new Map();
  function signed(kind, id = "", extra = null) {
    // Share only identical reads in this account generation. Mutations must remain distinct.
    if (!['status', 'page', 'pageMore', 'next', 'subs'].includes(kind)) return sendSignedRequest(kind, id, extra);
    const generation = accountGeneration;
    const key = JSON.stringify([generation, kind, id, extra]);
    let job = signedReads.get(key);
    if (!job) {
      job = sendSignedRequest(kind, id, extra).then(data => {
        if (generation !== accountGeneration) throw new DOMException('Account changed.', 'AbortError');
        return JSON.stringify(data);
      });
      signedReads.set(key, job);
      const clear = () => { if (signedReads.get(key) === job) signedReads.delete(key); };
      job.then(clear, clear);
    }
    // Parsers may annotate their result: give each reader its own object.
    return job.then(data => JSON.parse(data));
  }
  async function sendSignedRequest(kind, id = "", extra = null) {
    const generation = accountGeneration;
    const counted = kind !== 'status' ? countRequest('signed', kind === 'next' ? (extra?.continuation ? 'Comments / next page' : 'Watch page') : kind === 'page' ? ({ FEplaylist_aggregation: 'Playlists', FEhistory: 'History', FEwhat_to_watch: 'Home', FEsubscriptions: 'Subscriptions' }[id] || 'Browse') : kind === 'subs' ? 'Subscriptions' : 'Other account activity') : null, key = `signed|${kind}|${id}|${extra ? JSON.stringify(extra).slice(0, 4000) : ''}`;
    requestSeen(key, counted);
    let r;
    try { r = await fetch(`orbit://app/signed?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}${extra ? `&data=${encodeURIComponent(JSON.stringify(extra))}` : ""}`); }
    catch (e) { requestFinished(key, counted, false); throw e; }
    requestFinished(key, counted, r.ok);
    const data = await r.json().catch(() => ({}));
    if (generation !== accountGeneration) throw new DOMException('Account changed.', 'AbortError');
    if (!r.ok) {
      // (2.27) the account is kept for hours: a request that says you're no longer signed in makes the next one ask again
      if (kind !== 'status' && /sign-in cookie|signed-in account|answered 401/i.test(data.error || '')) { acct = null; if (D) { D.vAcct = null; save(); } }
      throw new Error(data.error || 'YouTube account unavailable.');
    }
    return data;
  }
  const signal = () => NATIVE && !!window.VIDEO_ONLY;
  // Every request Signal sends to YouTube, counted by kind (Signal 2.17, from the block-reliability research's measurement
  // plan): stream lookups (the player endpoint, the one YouTube's bot check refuses), page loads (search, watch pages,
  // Home, channels, signed-in pages), original-title lookups and subscription feeds. Counts only: no ids, titles or URLs.
  // Shown in You › Player, so it's visible whether the request cuts really cut.
  function countRequest(url, pageLabel) {
    if (!window.VIDEO_ONLY) return null;
    const u = String(url);
    const kind = u === 'signed' ? 'reqPages' : /youtubei\/v1\/player/.test(u) ? 'reqStreams' : /youtube\.com\/oembed/.test(u) ? 'reqTitles'
      : /\/live_chat\/get_live_chat(?:\?|$)/.test(u) ? 'reqChat' : /youtube\.com\/feeds\//.test(u) ? 'reqFeeds' : /youtube\.com\//.test(u) ? 'reqPages' : /^https:\/\/sponsor\.ajay\.app\//.test(u) ? 'reqSegments' : null;
    if (kind) try {
      if (kind !== 'reqSegments') {
        const now = Date.now();
        D.vRequestTimes = (D.vRequestTimes || []).filter(t => t > now - 3600e3);
        D.vRequestTimes.push(now);
      }
      if (kind === 'reqPages') {
        const a = window.APP_INFO || {};
        const key = a.version ? `${a.version}+${a.build || ''}` : 'preview';
        const counts = ((D.vPageCounts ||= {})[key] ||= {});
        const label = pageLabel || (/youtubei\/v1\/search/.test(u) ? 'Search' : /youtubei\/v1\/next/.test(u) ? 'Watch / related' : /youtubei\/v1\/browse/.test(u) ? 'Browse' : 'Other pages');
        counts[label] = (counts[label] || 0) + 1;
      }
      bump(kind);
    } catch { /* counts are best effort (the library may not be loaded yet) */ }
    return kind;
  }
  // Who's signed in: asked once and kept on the phone for 6 hours (2.27; was 5 minutes in memory, so every launch and
  // every 5 minutes cost a request); forgotten the moment you sign in or out (video.js signalAccountChanged) or a signed
  // request says you're signed out. No sign-in cookie at all costs no request (GoogleSignIn.check answers locally).
  const ACCT_MS = 6 * 3600e3;
  let acct = null, acctAt = 0, accountGeneration = 0, accountCheckError = null;
  let recommendationEpoch = 0, signedHome = null, signedHomeRequest = null;
  const homeImpressions = new Map();
  const clearRecommendations = () => { recommendationEpoch++; signedHome = null; signedHomeRequest = null; homeImpressions.clear(); };
  const account = () => {
    if (!signal()) return Promise.resolve(null);
    const k = D.vAcct, now = Date.now();
    if (!acct && k?.name && now >= k.at && now - k.at < ACCT_MS) { acct = Promise.resolve(k.name ? { name: k.name } : null); acctAt = k.at; }
    if (!acct || now - acctAt > ACCT_MS) {
      const at = acctAt = now, generation = accountGeneration;
      acct = signed('status').then(a => {
        if (generation !== accountGeneration) return null;
        accountCheckError = null;
        if (a?.name && D.vAcct && D.vAcct.name !== a.name) { dropSigned(); clearRecommendations(); }
        D.vAcct = { name: String((a && a.name) || '').slice(0, 200), at }; save(); return a && a.name ? a : null; }, e => {
        if (generation !== accountGeneration) return null;
        accountCheckError = null;
        // signed out for sure: kept like a name; a failed request (offline, refused): asked again in 5 minutes
        if (/sign-in cookie|signed-in account/i.test((e && e.message) || '')) { D.vAcct = { name: '', at }; save(); } else { accountCheckError = e; acctAt = now - ACCT_MS + 5 * 60e3; }
        return null;
      });
    }
    return acct;
  };
  async function accountForAction() {
    const found = await calls.vProfileAccount(true);
    if (!found && accountCheckError) throw new Error('Could not verify your YouTube account. Please try again.');
    return found;
  }
  async function signedPage(id) {
    const j = await signed('page', id);
    return { videos: window.OrbitYT.signedVideos(j), channels: window.OrbitYT.signedChannels(j), playlists: window.OrbitYT.signedPlaylists(j), shorts: window.OrbitYT.signedShorts(j), more: window.OrbitYT.moreToken(j) };
  }

  // ---- storage
  const blank = { v: 1, likes: [], playlists: [], history: [], searches: [], searchFx: { picks: {}, wrong: {} }, cache: {}, nextId: 1, pc: null, base: null, subs: [], watched: [], savedVideos: [], vsearches: [], vAutoplay: true };
  let D;
  try { D = NATIVE ? window.orbitSaved : JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { D = null; }
  D = { ...blank, ...(D && D.v === 1 ? D : {}) };
  let saveTimer = 0, volatileTimer = 0;
  const volatileKeys = new Set(['cache', 'vLog', 'vStats', 'vBuilds', 'vSession', 'vRequestTimes', 'vPageCounts']);
  function saveVolatile() {
    if (!(NATIVE && window.VIDEO_ONLY)) return save();
    if (volatileTimer) return;
    volatileTimer = setTimeout(() => {
      volatileTimer = 0;
      const data = JSON.stringify(Object.fromEntries([...volatileKeys].map(key => [key, D[key] ?? null])));
      window.webkit.messageHandlers.orbit.postMessage({ cmd: 'saveVolatile', data });
    }, 2500);
  }
  // Where you are in the video comes in every few seconds. Writing everything down each time costs a long moment on a big
  // library, so that alone waits up to 15 s; any other change, or leaving the app, writes it straight away.
  let progressTimer = 0;
  function saveSoon() { if (!progressTimer) progressTimer = setTimeout(save, 15e3); }
  function saveWaiting() { if (progressTimer || saveTimer) writeAll(); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveWaiting(); });
  window.addEventListener('pagehide', saveWaiting);
  function writeAll() {
      clearTimeout(saveTimer); clearTimeout(progressTimer); saveTimer = progressTimer = 0;
      const s = JSON.stringify(D, NATIVE && window.VIDEO_ONLY
        ? (key, value) => volatileKeys.has(key) ? undefined : value : null);
      if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'save', data: s });
      else try { localStorage.setItem(KEY, s); } catch { /* full or private: the session still works */ }
  }
  function save() {
    clearTimeout(saveTimer); clearTimeout(progressTimer); progressTimer = 0;
    saveTimer = setTimeout(writeAll, 300);
    if (NATIVE && window.VIDEO_ONLY) saveVolatile();
    syncSoon();
  }
  const cacheGet = k => D.cache[k] || null;
  const cacheSet = (k, data) => {
    D.cache[k] = { data, at: Date.now() };
    const keys = Object.keys(D.cache);
    if (keys.length > 250) keys.sort((a, b) => D.cache[a].at - D.cache[b].at).slice(0, keys.length - 250).forEach(x => delete D.cache[x]);   // bounded
    saveVolatile();
  };
  // Answers from the catalogue are reused for a while in memory (going back to a screen is instant).
  const memo = new Map();
  // 3.2: answers reused from memory or the phone (hit) vs asked for (miss), for Diagnostics' cache hit rate
  const cacheCount = hit => { if (window.VIDEO_ONLY) try { bump(hit ? 'cacheHit' : 'cacheMiss'); } catch { /* best effort */ } };
  const remember = (key, ms, fn) => {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < ms) { cacheCount(true); return hit.p; }
    cacheCount(false);
    const p = fn(); memo.set(key, { p, at: Date.now() }); p.catch(() => { if (memo.get(key)?.p === p) memo.delete(key); });
    if (memo.size > 400) memo.delete(memo.keys().next().value);   // going back to a screen reuses its answers
    return p;
  };
  // (2.27) Like remember, but kept on the phone too, so a relaunch inside `ms` sends nothing. Signed-in answers use
  // 'signal:' keys, all dropped when the account changes (dropSigned).
  const kept = (key, ms, fn) => {
    const c = cacheGet(key), now = Date.now();
    if (c && now >= c.at && now - c.at < ms) { cacheCount(true); return Promise.resolve(c.data); }
    return remember(key, ms, () => fn().then(d => { cacheSet(key, d); return d; }));
  };
  const forget = key => { memo.delete(key); if (D.cache[key]) { delete D.cache[key]; save(); } };
  const dropComments = () => { for (const k of [...memo.keys()]) if (k.startsWith('vcomments:')) memo.delete(k); };   // yours shows next time
  // 3.0 (Nozza): watch pages are kept 6 hours (was 30 minutes, memory only); the last 10 also on the phone, so reopening a
  // video after a relaunch sends nothing. Your like or a subscription change drops the pages it affects.
  const WATCH_KEEP_MS = 6 * 3600e3, WATCH_KEEP_N = 10;
  const dropWatch = test => { const W = D.wcache || {}; for (const id of Object.keys(W)) if (test(id, W[id].data)) { delete W[id]; memo.delete(`vwatch:${id}`); } save(); };
  const dropSigned = () => { dropComments(); D.wcache = {}; for (const k of [...memo.keys()]) if (k.startsWith('vwatch:')) memo.delete(k); for (const k of Object.keys(D.cache)) if (k.startsWith('signal:')) delete D.cache[k]; for (const k of [...memo.keys()]) if (k.startsWith('signal:')) memo.delete(k); };
  // Sponsor segments (vSegments): the kinds skipped, and the lookups already made
  const SEGMENT_KINDS = ['sponsor', 'selfpromo', 'interaction'];
  const segCache = new Map();
  // SponsorBlock's answer -> [{ from, to, category }] for this video: the hash lookup answers for every video sharing the
  // prefix (only this one's are kept); skip segments of a known kind, at least a second long, in order, overlaps merged.
  function parseSegments(body, id) {
    const rows = Array.isArray(body) ? body : [];
    const mine = rows.some(r => r && r.videoID) ? rows.filter(r => r && r.videoID === id).flatMap(r => r.segments || []) : rows;
    const list = mine.filter(s => s && Array.isArray(s.segment) && SEGMENT_KINDS.includes(s.category) && (s.actionType || 'skip') === 'skip')
      .map(s => ({ from: +s.segment[0], to: +s.segment[1], category: s.category }))
      .filter(s => isFinite(s.from) && isFinite(s.to) && s.from >= 0 && s.to - s.from >= 1)
      .sort((a, b) => a.from - b.from);
    const out = [];
    for (const s of list) {
      const last = out[out.length - 1];
      if (last && s.from <= last.to + 0.5) { last.to = Math.max(last.to, s.to); continue; }
      out.push({ ...s });
    }
    return out.slice(0, 40);
  }
  async function sha256Prefix(id) {
    try {
      const c = window.crypto || (typeof crypto !== 'undefined' ? crypto : null);
      if (!c || !c.subtle) return '';
      const h = new Uint8Array(await c.subtle.digest('SHA-256', new TextEncoder().encode(id)));
      return Array.from(h.slice(0, 2), b => b.toString(16).padStart(2, '0')).join('');
    } catch { return ''; }
  }
  // (2.27) your YouTube history (blue dots, Music / Live picks): 15 minutes, kept on the phone (was 2, in memory)
  const signedHistory = () => kept('signal:history', 15 * 60e3, () => signedPage('FEhistory').then(page => page.videos.slice(0, 120)));
  // your subscriptions' latest uploads (Home, Subs, Live) and your Shorts: one request each per 20 / 30 minutes
  const signedSubsFeed = () => kept('signal:homeSubs', 20 * 60e3, () => signedPage('FEsubscriptions').then(p => ({ videos: (p.videos || []).slice(0, 60) })));
  const signedShorts = () => kept('signal:homeShorts', 30 * 60e3, () => signedPage('FEshorts').then(p => ({ shorts: (p.shorts || []).slice(0, 40) })));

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
  const lyrics = createLyrics({ cache: { get: k => cacheGet(k), set: cacheSet }, fetcher: (u, o) => net(u, { headers: o.headers, timeout: 8 }) });

  // ---- audio: the song's own AAC link from YouTube, reused until shortly before it expires
  // (videos use the same cache: their HLS address, key "v:<id>")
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
      if (streams.get(key) === entry) { streams.set(key, s); if (!key.startsWith('v:')) keepStreams(); }
      return s;
    } catch (e) { if (streams.get(key) === entry) streams.delete(key); throw e; }
  }
  // Guessed songs (lists on screen, a finger on a row, what's next, the last songs at launch) wait in ONE line, newest
  // first, at most 2 fetching at a time; nothing guessed starts while the song you chose is being fetched (it never
  // waits behind them). Was: every list sent up to 8 at once, so two lists made 16.
  const SPEC_MAX = 2, SPEC_QUEUE = 12;
  let specActive = 0, chosen = 0;
  const specQ = [];
  const fresh = id => { const h = streams.get(String(id)); return !!h && (!!h.pending || h.expire * 1000 > Date.now() + 10 * 60e3); };
  function speculate(tracks) {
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
      const keep = [...streams].filter(([k, v]) => !k.startsWith('v:') && v && v.url && v.expire * 1000 > Date.now() + 10 * 60e3).slice(-80);
      try { localStorage.setItem(SKEY, JSON.stringify(Object.fromEntries(keep))); } catch { /* full or private */ }
    }, 1500);
  }
  const streamFor = async t => (await cachedStream(t.id, () => yt.resolve(t.id))).url;
  // YouTube sometimes asks Signal to confirm it's not a bot (on that network). Signed in or not, the phone player is refused
  // then: the video says so and can be tried again later. (Signed in, YouTube refuses the phone player's request outright.)
  const BLOCKED = "YouTube won't play this video right now. Try again in a few minutes.";
  // A sign-in challenge pauses stream lookups on the current connection type.
  // Repeated refusals within six hours extend the pause from 30 to 60 to 120 minutes.
  let rateLimitFallbackMinutes = 5;
  const PLAYERS = ['signal', 'signalOnly', 'youtube', 'youtubeWifi'], REFUSAL_HOLD = 30 * 60e3, REFUSAL_WINDOW = 6 * 3600e3;
  // 2.29: 'signalOnly' is the same as 'signal' now (a refusal no longer opens YouTube's player in either)
  const playerMode = () => (PLAYERS.includes(D.vPlayer) && D.vPlayer !== 'signalOnly' ? D.vPlayer : 'signal');
  const refusalsHere = (net = holdNet()) => (Array.isArray(D.vRefusals) ? D.vRefusals : []).filter(r => r && Date.now() - r.at < REFUSAL_WINDOW && (!r.net || !net || r.net === net)).length;
  const holdMs = () => REFUSAL_HOLD * 2 ** Math.max(0, Math.min(2, (D.vRefused && D.vRefused.n ? D.vRefused.n : 1) - 1));
  // YouTube's player didn't start on this phone (it stayed black): for a day, no video is sent to it by itself
  const embedBroken = () => !!D.vEmbedFail && Date.now() - D.vEmbedFail < 24 * 3600e3;
  const refusalHold = () => ['signal', 'youtubeWifi'].includes(playerMode()) && !!D.vRefused && Date.now() - D.vRefused.at < holdMs();
  function pausedUntil() {
    const refusal = refusalHold() ? D.vRefused.at + holdMs() : 0;
    const rate = D.vRateUntil > Date.now() ? D.vRateUntil : 0;
    return Math.max(refusal, rate);
  }
  const holding = () => pausedUntil() > Date.now();
  const wifiEmbed = () => playerMode() === 'youtubeWifi' && netKind === 'wifi';
  // 2.29: YouTube's player only when you chose it. A refusal (or the wait after one) says so on the video, with the
  // details (video.js diagnostics box), instead of sending you to YouTube's player (it never started on Nozza's phone).
  const useEmbed = () => playerMode() === 'youtube' || wifiEmbed();
  // The network kind from the app (WebShell.swift: wifi | cell | other). A different kind = a different connection, so
  // a remembered refusal no longer applies.
  let netKind = '';
  let videoNetworkEpoch = 0;
  // 3.10: Wi-Fi and mobile data both up ("split"): stream lookups go over mobile data (CellRoute.swift), so refusals and
  // the wait after one belong to mobile data, whatever the phone streams the video over.
  let splitNet = false;
  let lookupKind = '';
  // 3.20: a refusal holds only the network it came over. With Wi-Fi and mobile data both up, a held mobile data sends the
  // lookups over Wi-Fi (and the reverse) until its wait is over; only when every network is held does Signal wait.
  const holdActive = h => !!h && Date.now() - h.at < REFUSAL_HOLD * 2 ** Math.max(0, Math.min(2, (h.n || 1) - 1));
  const netHeld = net => ['signal', 'youtubeWifi'].includes(playerMode()) && holdActive((D.vNetworkHolds || {})[net]);
  const lookupNets = () => (splitNet ? ['cell', 'wifi'] : [netKind || 'other']);
  const holdNet = () => {
    const preferred = lookupKind || (splitNet ? 'cell' : netKind);
    if (!splitNet || !netHeld(preferred)) return preferred;
    return lookupNets().find(n => !netHeld(n)) || preferred;
  };
  const syncHold = () => { const h = (D.vNetworkHolds || {})[holdNet()] || null; if (D.vRefused !== h) { D.vRefused = h; save(); } };
  window.orbitNet = e => {
    const kind = String((e && e.kind) || '');
    const split = !!(e && e.split);
    const priorLookup = holdNet();
    lookupKind = ['cell', 'wifi', 'other'].includes(e?.lookup) ? e.lookup : '';
    const splitChanged = split !== splitNet;
    if (splitChanged) { splitNet = split; logEv('net', { split }); }
    // a stream address from the last network may not play on this one: the next video asks again
    if (splitChanged || (netKind && kind && kind !== netKind)) {
      videoNetworkEpoch++;
      for (const k of streams.keys()) if (k.startsWith('v:')) streams.delete(k);
    }
    if (kind && kind !== netKind) logEv('net', { to: kind, from: netKind || null });
    netKind = kind;
    if (kind) {
      const holds = D.vNetworkHolds || (D.vNetworkHolds = {});
      if (D.vRefused) holds[D.vRefused.net || kind] = D.vRefused;
      const hold = holds[holdNet()] || null;
      if (D.vRefused !== hold || priorLookup !== holdNet()) { D.vRefused = hold; save(); }
    }

  };
  // ---- 2.29 diagnostics: a log of what happened (last 200 events, on this phone only), and per network the last time
  // YouTube played or refused. Shown in Settings › Diagnostics and on a video that fails; "Copy" puts it on the clipboard.
  const startedAtIso = new Date().toISOString();
  function logEv(ev, extra = {}) {
    try {
      const log = Array.isArray(D.vLog) ? D.vLog : (D.vLog = []);
      log.push({ t: Date.now(), ev, net: netKind || '?', mode: playerMode(), ...extra });
      if (log.length > 200) log.splice(0, log.length - 200);
      saveVolatile();
    } catch { /* never break playback over a log line */ }
  }
  function netSeen(what, net) {
    const k = net || netKind || 'other', n = D.vNet = D.vNet && typeof D.vNet === 'object' ? D.vNet : {};
    n[k] = { ...(n[k] || {}), [what]: Date.now() };
  }
  // Playback counts, on this phone only (no titles or ids): what played where, and how often YouTube refused. You > Player.
  const COUNTS = ['signal', 'refused', 'refusedWifi', 'youtube', 'youtubeFailed', 'opened', 'started', 'startMs', 'signalFailed', 'slowStart', 'age', 'unavailable', 'network',
    'videoOpens', 'heldOpens', 'videoLookups', 'missingFormat', 'rateLimited', 'mediaForbidden', 'nativeStartFailed', 'nativeInterrupted',
    'reqStreams', 'reqPreviews', 'reqPages', 'reqTitles', 'reqFeeds', 'reqSegments', 'reqChat', 'sponsorSkips', 'watchSec',
    'reqFailed', 'reqDup', 'reqRetry', 'cacheHit', 'cacheMiss', 'reqOverlap',   // 3.2: request quality
    'reqReports', 'reportsAccepted', 'reportsFailed', 'cellLookups', 'cellAll', 'downloads'];
  // 3.1: the phone's own calendar day (it was UTC, so Melbourne mornings counted as the day before)
  const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function bump(name, by = 1) {
    if (!COUNTS.includes(name)) return;
    const s = D.vStats = D.vStats && typeof D.vStats === 'object' ? D.vStats : {}, k = dayKey();
    s[k] = s[k] || {}; s[k][name] = (s[k][name] || 0) + by;
    for (const old of Object.keys(s).sort().slice(0, -14)) delete s[old];   // two weeks
    // 3.2 (Nozza): builds ship several times a day, so every count is also kept under the build that made it (version and
    // build number, from the app), for the last 40 builds, and in the current measurement session (reset by hand)
    const a = window.APP_INFO || {}, bk = a.version ? `${a.version}+${a.build || ''}` : 'preview';
    const B = D.vBuilds = D.vBuilds && typeof D.vBuilds === 'object' ? D.vBuilds : {}, now = Date.now();
    const e = B[bk] = B[bk] || { v: String(a.version || 'preview'), b: String(a.build || ''), first: now, c: {} };
    e.last = now; e.c[name] = (e.c[name] || 0) + by;
    const ks = Object.keys(B); if (ks.length > 40) ks.sort((x, y) => B[x].first - B[y].first).slice(0, ks.length - 40).forEach(x => delete B[x]);
    const S = D.vSession = D.vSession && typeof D.vSession === 'object' && D.vSession.c ? D.vSession : { at: now, build: bk, c: {} };
    S.c[name] = (S.c[name] || 0) + by;
    saveVolatile();
  }
  const refused = (epoch, requestNet) => {
    const net = requestNet || netKind;
    bump('refused'); if (net === 'wifi') bump('refusedWifi');
    // A response from Wi-Fi can arrive after a switch to mobile data (or vice versa).
    if (epoch !== videoNetworkEpoch) return;
    const existing = D.vNetworkHolds?.[net];
    if (existing && Date.now() - existing.at < REFUSAL_HOLD * 2 ** Math.max(0, Math.min(2, (existing.n || 1) - 1))) return;
    const n = refusalsHere(net) + 1;
    D.vRefusals = [...(Array.isArray(D.vRefusals) ? D.vRefusals : []).filter(r => r && Date.now() - r.at < REFUSAL_WINDOW), { at: Date.now(), net }].slice(-10);
    const hold = { at: Date.now(), net, n };
    (D.vNetworkHolds ||= {})[net] = hold;
    // 3.10: only the connection the next lookup will use is held (a refused Wi-Fi fallback doesn't stop mobile data).
    // 3.20: with both up, the next lookup moves to the other one (holdNet), so the hold shown is that one's (usually none)
    save();
    syncHold();
    logEv('hold', { n, net, minutes: Math.round(holdMs() / 60e3) });
  };
  // What a failed stream request means, and what the page offers for it (video.js showProblem). Only a refusal (the bot
  // check) holds Signal's player; an age gate, YouTube's "unavailable" and a failed connection don't say anything about the
  // connection, so they never hold it.
  //   refused      the bot check: YouTube's player instead (the hold above)
  //   age          an age gate: Open on YouTube
  //   unavailable  YouTube's own answer (removed, private, no stream): Open on YouTube
  //   network      the request itself failed: Try again
  const problem = (message, kind) => Object.assign(new Error(message), { kind });
  const explainStream = e => {
    if (e.bot) return problem(BLOCKED, 'refused');
    if (e.age) return problem('This video is age-restricted. Open it in YouTube.', 'age');
    if (e.network) return problem("Couldn't reach YouTube. Check your connection.", 'network');
    if (e.missingFormat) return problem(e.message, 'missingFormat');
    if (e.rateLimited) return problem(e.message, 'rateLimited');
    return problem(e.message || "This video can't play.", 'unavailable');
  };
  // 3.10: notes for the app's player in the stream address's #fragment (never sent to YouTube; VideoPlayer.swift
  // StreamHints): route=cell (looked up over mobile data: its opening seconds come over mobile data too), and YouTube's
  // own watch-report addresses (point 3: the app sends them with the real position).
  function withHints(s) {
    const parts = [];
    if (s.route === 'cell') parts.push('route=cell');
    if (s.tracking && s.tracking.playback) parts.push(`pb=${encodeURIComponent(s.tracking.playback)}`);
    if (s.tracking && s.tracking.watchtime) parts.push(`wt=${encodeURIComponent(s.tracking.watchtime)}`);
    return parts.length ? `${String(s.url).split('#')[0]}#${parts.join('&')}` : s.url;
  }
  async function resolveVideo(id, source, attempt, other = false) {
    const epoch = videoNetworkEpoch, requestNet = netKind, t0 = Date.now();
    bump('videoLookups');
    try {
      // 3.20: over mobile data unless it's held (then over Wi-Fi), see holdNet
      const s = await videoYT.vstream(id, splitNet && holdNet() === 'cell', phase => logEv(phase, { id, attempt }), {
        priority: source === 'Play' ? 0 : 1,
        shouldSend: source === 'Play' ? () => foregroundVideoId === id : undefined,
      });
      const used = s.route || requestNet;
      if (used === 'cell' && splitNet) bump('cellLookups');
      logEv('lookup', { id, attempt, ok: true, ms: Date.now() - t0, source, live: s.live || undefined, route: used || undefined, routeEstimated: s.routeEstimated || !s.route });
      const wasRefused = used === 'wifi' && D.vNet && D.vNet.wifi && (D.vNet.wifi.refused || 0) > (D.vNet.wifi.ok || 0);
      netSeen('ok', used); save();
      if (wasRefused) { logEv('wifiBack'); s.wifiBack = true; }
      s.url = withHints(s);
      delete s.route; delete s.tracking;
      return s;
    } catch (e) {
      if (e.name === "AbortError") throw e;
      const p = explainStream(e);
      const used = e.route || requestNet;
      p.raw = String(e.message || '').slice(0, 300);   // YouTube's own words
      logEv('lookup', { id, attempt, recentRequests: [1, 5, 60].map(m => (D.vRequestTimes || []).filter(t => t > Date.now() - m * 60000).length), ok: false, ms: Date.now() - t0, kind: p.kind, msg: p.raw, source, route: used || undefined, routeEstimated: e.routeEstimated || !e.route });
      if (p.kind === 'refused') {
        netSeen('refused', used); refused(epoch, used);
        // 3.20: refused on one network with the other one up and not held: the same lookup goes over the other one at
        // once, so the video still plays and nothing is shown (one extra lookup, only after a refusal)
        if (!other && splitNet && epoch === videoNetworkEpoch && used && holdNet() !== used && !netHeld(holdNet())) {
          logEv('lookupOther', { id, from: used, to: holdNet() });
          return resolveVideo(id, source, attempt, true);
        }
      }
      else if (p.kind === 'rateLimited') {
        const raw = String(e.retryAfter ?? '').trim();
        const seconds = /^\d+$/.test(raw);
        const end = seconds ? Date.now() + Number(raw) * 1000 : /GMT$/i.test(raw) ? Date.parse(raw) : NaN;
        const fallback = rateLimitFallbackMinutes;
        const until = Number.isFinite(end) ? Math.max(end, Date.now()) : Date.now() + fallback * 60000;
        D.vRateUntil = Math.max(D.vRateUntil || 0, until);
        save();
        bump(p.kind);
      } else if (p.kind === 'missingFormat') bump(p.kind);
      throw p;
    }
  }
  // 3.8: the first lookup after a launch never lands in the middle of the startup page loads
  const SETTLE_MS = 4000, SETTLE_MAX_MS = 6000, wait = ms => new Promise(r => setTimeout(r, ms));
  let firstLookup = true;
  // null when there's nothing to wait for (the lookup then starts at once, on the connection of the tap)
  function settleFirstLookup() {
    if (!firstLookup) return null;
    firstLookup = false;
    if (!starting() || (![...pendingReq.values()].some(n => n > 0) && Date.now() - lastRequestAt >= SETTLE_MS)) return null;
    return settle();
  }
  async function settle() {
    const until = Date.now() + SETTLE_MAX_MS;
    for (let i = 0; i < 6; i++) {
      const busy = [...pendingReq.values()].some(n => n > 0), quietFor = Date.now() - lastRequestAt;
      if (!busy && quietFor >= SETTLE_MS) return;
      const left = until - Date.now();
      if (left <= 0) return;
      if (i === 0) logEv('settle', { ms: Math.min(left, busy ? 1000 : SETTLE_MS - quietFor) });
      await wait(Math.min(left, busy ? 1000 : SETTLE_MS - quietFor));
    }
  }
  const foregroundVideoLookups = new Set();
  let foregroundVideoId = null;
  async function videoStream(id, source, attempt) {
    // A background wait owns no cache entry. A tap can start the request during that wait.
    if (source !== 'Play' && !streams.has('v:' + id)) await settleFirstLookup();
    if (source === 'Play') { firstLookup = false; foregroundVideoId = id; }
    const lookup = cachedStream('v:' + id, () => resolveVideo(id, source, attempt));
    if (source !== 'Play') return lookup;
    foregroundVideoLookups.add(lookup);
    try { return await lookup; } finally { foregroundVideoLookups.delete(lookup); }
  }
  function previewStream(id) {
    const key = `v:${id}`;
    const stream = streams.get(key);
    return !useEmbed() && stream?.url && fresh(key) && !stream.live
      ? { url: stream.url, duration: stream.duration || null } : null;
  }

  // ---- videos (the Video tab): subscriptions, watch history with resume points, and a feed made from them on the phone
  // (signed out, YouTube's own Home is empty). Shapes: yt.js "A video".
  // 2.25: members-only videos YouTube told us about when one was opened (its reason says "members"/"Join this channel"):
  // marked on every card from then on, even where YouTube's list had no badge.
  // Experimental 0.6 (Nozza: the mark must always be there): every list that carries YouTube's badge teaches them too
  // (vMembersLearn), and a channel's own members-only list fills in the cards YouTube sent without one (vMembersCheck).
  // A video can be opened to everyone later, so what isn't seen again for two weeks is forgotten.
  const MEMBERS_TTL = 14 * 864e5, MEMBERS_MAX = 3000;
  const knownMembers = id => { const at = D.vMembers && D.vMembers[id]; return !!at && Date.now() - at < MEMBERS_TTL; };
  // A members-only video never comes with a view count (a normal one always does): with none, it isn't trusted until checked
  const maybeMembers = v => !!v && !v.members && !v.views && !!v.ago && !v.live && !v.soon && !v.short && !(D.vMembersNot && Date.now() - D.vMembersNot[v.id] < MEMBERS_TTL);
  function learnMembers(ids, at = Date.now()) {
    const M = D.vMembers && typeof D.vMembers === 'object' ? D.vMembers : (D.vMembers = {});
    let changed = false;
    for (const id of ids || []) if (/^[\w-]{11}$/.test(String(id)) && !(at - M[id] < 864e5)) { delete M[id]; M[id] = at; changed = true; }
    if (!changed) return;
    const keys = Object.keys(M);
    if (keys.length > MEMBERS_MAX) keys.sort((a, b) => M[a] - M[b]).slice(0, keys.length - MEMBERS_MAX).forEach(id => delete M[id]);
    save();
  }
  const vslim = v => ({ id: String(v.id), title: String(v.title || '').slice(0, 300), channel: String(v.channel || ''), channelId: v.channelId || null, channelArt: v.channelArt || null, art: v.art || null, duration: v.duration ?? null, views: v.views || '', ago: v.ago || '', live: !!v.live, members: !!v.members || knownMembers(v.id), soon: v.soon ? String(v.soon).slice(0, 80) : '' });
  // 3.22: your playlists (D.vLists) and the videos the app has downloaded for them (the app says which: vOfflineState)
  let offlineIds = new Set();
  const vLists = () => (Array.isArray(D.vLists) ? D.vLists : (D.vLists = []));
  const vListOf = id => vLists().find(l => l.id === id) || null;
  const listName = n => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const listSummary = l => ({ id: l.id, name: l.name, count: l.videos.length, art: (l.videos[0] && l.videos[0].art) || null, firstId: (l.videos[0] && l.videos[0].id) || null,
    arts: l.videos.slice(0, 4).map(v => v.id), offline: !!l.offline, saved: l.videos.filter(v => offlineIds.has(v.id)).length, seconds: l.videos.reduce((n, v) => n + (+v.duration || 0), 0), updated: l.updated || 0 });
  // A downloaded video plays from the phone: no lookup. The app's player takes this address as "the copy on the phone".
  const offlineUrl = id => `https://offline.signal.invalid/${id}`;
  const agoText = ms => { const m = (Date.now() - ms) / 60000; return !ms ? '' : m < 60 ? `${Math.max(1, Math.round(m))} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2 * 1440 ? 'yesterday' : m < 30 * 1440 ? `${Math.round(m / 1440)} days ago` : m < 365 * 1440 ? `${Math.round(m / 43200)} mo ago` : `${Math.round(m / 525600)} y ago`; };
  const watchedOf = id => D.watched.find(w => w.v.id === id);
  // Where to start: where you stopped, unless that was the very start or the end.
  const resumeAt = w => (w && w.pos > 15 && w.dur && w.pos < w.dur - 20 ? Math.floor(w.pos) : 0);
  const finished = w => w && w.dur && w.pos >= w.dur * 0.9;
  async function pool(items, n, fn) { const out = []; let k = 0; await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i]).catch(() => null); } })); return out; }
  // The parts of the video Home that come from the phone itself: always current (the rest is cached).
  const liveParts = () => ({ resume: D.watched.filter(w => resumeAt(w) > 0).slice(0, 12).map(w => ({ ...w.v, pos: w.pos, dur: w.dur })), subs: D.subs.map(s => ({ id: s.id, name: s.name, art: s.art })) });
  // Home never opens on the same videos twice: what topped the last refreshes moves down (oldest-shown first) and
  // unseen ones come up. The first 10 of each refresh count as shown. D.vShown: id -> when, bounded.
  function freshFirst(list) {
    if (window.VIDEO_ONLY) {
      const stale = Date.now() - 3 * 86400e3;
      return list.slice().sort((a, b) => (homeImpressions.get(a.id) > stale ? homeImpressions.get(a.id) : 0) - (homeImpressions.get(b.id) > stale ? homeImpressions.get(b.id) : 0));
    }
    const shown = D.vShown || (D.vShown = {}), stale = Date.now() - 3 * 86400e3;
    const isNew = v => !(shown[v.id] > stale);
    const out = [...list.filter(isNew), ...list.filter(v => !isNew(v)).sort((a, b) => shown[a.id] - shown[b.id])];
    const now = Date.now();
    out.slice(0, 10).forEach((v, i) => { shown[v.id] = now - i; });
    const keys = Object.keys(shown);
    if (keys.length > 800) keys.sort((a, b) => shown[a] - shown[b]).slice(0, keys.length - 800).forEach(k => delete shown[k]);
    save();
    return out;
  }
  // "Not interested" / "Don't recommend channel" (a video's menu): kept on the phone, left out of Home's suggestions and
  // Shorts (not subscriptions or search, like YouTube).
  const nope = () => D.vNope || (D.vNope = { videos: [], channels: [] });
  const keepOut = l => (l || []).filter(v => v && !nope().videos.includes(v.id) && !(v.channelId && nope().channels.includes(v.channelId)));
  const homeOut = h => (h ? { ...h, forYou: keepOut(h.forYou), shorts: keepOut(h.shorts) } : h);
  // Up next: what you've already finished goes to the end.
  const unwatchedFirst = l => [...(l || []).filter(v => !finished(watchedOf(v.id))), ...(l || []).filter(v => finished(watchedOf(v.id)))];
  // ---- Signal's taste (taste.js): what you watch on purpose ranks Home and Up next, on the phone. Without taste.js (the
  // Videos app) the old order stays.
  const T = window.OrbitTaste;
  const taste = () => D.taste || (D.taste = T.newProfile());
  // You › Learn from watching (off = the research's "temporary mode"): nothing you do changes the profile; dislikes and
  // "not interested" still apply. Each refresh (pull, coming back, clearing) changes the "something new" pick once.
  const learning = () => !!T && D.vLearn !== false;
  let reshuffle = 0;
  const tasteCtx = (anchor, subs = []) => ({
    now: Date.now(), profile: taste(), anchor, seed: Math.floor(Date.now() / (20 * 60e3)) + reshuffle,   // "something new" pick: same for 20 min
    subs: new Set([...D.subs, ...(signedHome?.value?.subs || []), ...subs].map(s => s && s.id).filter(Boolean)),
    finished: new Map(D.watched.filter(finished).map(w => [w.v.id, w.at])),
  });
  // ---- Home's candidate pool (2.17). Home used to re-sort one page from YouTube (signed in: ~25 videos picked from what you
  // watch in YouTube's own app, since Signal doesn't report watches), so every refresh showed the same few videos in a new
  // order. Now every list Signal already loaded for you goes into a pool kept on the phone for 3 days: YouTube's Home pages
  // (and the pages you scrolled to), the Up next of every video you opened, your subscriptions' uploads and the signed-out
  // mix. Home ranks the fresh page together with this pool, so it follows what you watch in Signal, and a refresh has
  // plenty of unseen candidates. No request is made for it: it reuses answers Signal already had.
  //   D.vInv: id -> { v, src: 'home' | 'related' | 'subs' | 'mix', rank: place in its list, anchor: the video it was next to, at }
  const INV_MAX = 600, INV_TTL = 3 * 864e5;
  const inventory = () => (D.vInv && typeof D.vInv === 'object' && !Array.isArray(D.vInv) ? D.vInv : (D.vInv = {}));
  function harvest(list, src, anchor = null) {
    if (!T || !window.VIDEO_ONLY) return;
    const I = inventory(), now = Date.now();
    (list || []).slice(0, 40).forEach((v, i) => {
      if (!v || !/^[\w-]{11}$/.test(String(v.id)) || v.short || v.live) return;
      const old = I[v.id];
      I[v.id] = { v: vslim(v), src, rank: old && old.src === src && now - old.at < INV_TTL ? Math.min(old.rank, i) : i, anchor: anchor || (old && old.anchor) || null, at: now };
    });
    const ids = Object.keys(I);
    for (const id of ids) if (now - I[id].at > INV_TTL) delete I[id];
    const left = Object.keys(I);
    if (left.length > INV_MAX) left.sort((a, b) => I[a].at - I[b].at).slice(0, left.length - INV_MAX).forEach(id => delete I[id]);
    save();
  }
  // The pool as Home candidates: Up next of videos you really watched (taste counted them) ranks like YouTube's own Home;
  // Up next of videos you only opened, and older finds, count a little less (src: the place YouTube's order is read from).
  function poolCandidates(exclude) {
    if (!T) return [];
    const I = inventory(), now = Date.now(), counted = new Set((taste().counted || []).map(k => k.split(':')[1]));
    const done = new Set(D.watched.filter(finished).map(w => w.v.id));
    return Object.values(I).filter(e => e && e.v && now - e.at < INV_TTL && !exclude.has(e.v.id) && !done.has(e.v.id))
      .map(e => ({ e, src: e.rank + (e.src === 'related' && !counted.has(e.anchor) ? 8 : 0) + Math.floor((now - e.at) / 864e5) * 4 }))
      // 3.19: only leftovers that were near the top of their list pad Home (was any 120): weak ones made the end of Home
      // feel worse and worse; the end now loads fresh pages instead (vHomeMore)
      .filter(x => x.src < 16).sort((a, b) => a.src - b.src).slice(0, 60).map(({ e, src }) => ({ ...e.v, src }));
  }
  const withPool = list => { const have = new Set((list || []).map(v => v && v.id)); return [...(list || []), ...poolCandidates(have)]; };
  // Cards you really saw on Home (half on screen for 0.75 s) are remembered for a day, whether or not learning is paused
  // (D.vExposed: id -> [times, last]). On each refresh they step back, more for each time you saw them, so a refresh
  // brings cards you haven't seen to the top. Redraws between refreshes keep their order.
  function exposed(id) {
    const E = D.vExposed && typeof D.vExposed === 'object' ? D.vExposed : (D.vExposed = {}), now = Date.now(), o = E[id];
    E[id] = [o && now - o[1] < 864e5 ? o[0] + 1 : 1, now];
    const keys = Object.keys(E);
    if (keys.length > 1000) keys.sort((a, b) => E[a][1] - E[b][1]).slice(0, keys.length - 1000).forEach(k => delete E[k]);
  }
  // Home's first eight cards are remembered (D.vLastTop). A refresh (reshuffle changes) makes those step back and shuffles
  // close cards; redraws in between keep the same order. A page of "more" doesn't count as the top.
  let shownFor = -1, shownSet = new Set();
  const rankHome = (list, subs, more = false) => {
    if (!T) return window.OrbitYT.diversify(freshFirst(list));
    if (shownFor !== reshuffle) { shownFor = reshuffle; shownSet = new Set(Array.isArray(D.vLastTop) ? D.vLastTop : []); }
    const out = T.rank('home', list, { ...tasteCtx(null, subs), shown: shownSet, shuffle: reshuffle > 0, exposed: D.vExposed || {} });
    if (!more && out.length > 8) { const top = out.slice(0, 8).map(v => v.id); if (String(top) !== String(D.vLastTop)) { D.vLastTop = top; save(); } }
    return out;
  };
  const rankNext = (list, anchor) => (T ? T.rank('watch', list, tasteCtx(anchor)) : unwatchedFirst(list));
  // Watching on purpose = real playing time (a seek or a stall adds nothing): 30 s, or 40% of a short video, 5 s at least.
  // Autoplayed videos and Shorts count for this sitting only; previews never get here.
  const playing = new Map();   // id -> { video, kind, last, sec, done }
  let vHomeInflight = null;
  const HOME_KEEP_MS = 20 * 60e3;   // (2.27) Home is reused this long across launches (signed in: was 2 minutes; guest: 10)
  // 3.8: the parts of a signed-in Home that a cold start leaves for later (see vHomeRefresh)
  const keptCopy = key => (cacheGet(key) || {}).data ?? null;
  const keptFresh = (key, ms) => { const c = cacheGet(key); return !!c && Date.now() >= c.at && Date.now() - c.at < ms; };
  const saveSignedHome = () => { const v = signedHome.value; cacheSet('signal:home', { ...v, forYou: v.forYou.slice(0, 80), latest: v.latest.slice(0, 60) }); };
  const EXTRA_GAP_MS = 15e3;
  let extrasRun = null, extrasTimer = null;
  // Your subscriptions' videos, your channel list and (if YouTube's Home had none) Shorts, one after another. `spaced`:
  // 15 s between the ones that really ask YouTube (the background fill); opening Subs asks without waiting.
  function homeExtras(spaced) {
    if (extrasRun) return extrasRun;
    const epoch = recommendationEpoch;
    extrasRun = (async () => {
      const steps = [
        ['latest', 'signal:homeSubs', 20 * 60e3, () => signedSubsFeed().then(s => s?.videos || [])],
        ['subs', 'signal:subs', 30 * 60e3, () => calls.subs()],
        ['shorts', 'signal:homeShorts', 30 * 60e3, () => signedShorts().then(s => s?.shorts || [])],
      ];
      let asked = false;
      for (const [field, key, ms, get] of steps) {
        if (field === 'shorts' && signedHome?.value?.shorts?.length) continue;
        const network = !keptFresh(key, ms);
        if (network && asked && spaced) await wait(EXTRA_GAP_MS);
        while (network && spaced && foregroundVideoLookups.size) await Promise.allSettled([...foregroundVideoLookups]);
        if (epoch !== recommendationEpoch) return null;
        let got;
        try { got = network && spaced ? await queueRequest(2, null, get) : await get(); } catch { continue; }
        asked = asked || network;
        if (epoch !== recommendationEpoch || !signedHome) return null;
        signedHome.value = { ...signedHome.value, [field]: got };
      }
      if (epoch !== recommendationEpoch || !signedHome) return null;
      signedHome.value = { ...signedHome.value, partial: false };
      saveSignedHome();
      return homeOut(signedHome.value);
    })().finally(() => { extrasRun = null; });
    return extrasRun;
  }
  function laterHomeExtras() {
    if (extrasTimer || extrasRun) return;
    extrasTimer = setTimeout(() => { extrasTimer = null; homeExtras(true).catch(() => {}); }, Math.max(0, launchedAt + STARTUP_MS - Date.now()));
  }
  // A subscription's public feed, kept on the phone for 30 minutes (only its 6 newest), so relaunching doesn't fetch every
  // feed again (2.17; was 15 minutes in memory, 6 at a time).
  const feedOf = id => {
    const c = cacheGet(`vfeed:${id}`);
    if (c && Date.now() - c.at < 30 * 60e3) return Promise.resolve(c.data);
    return remember(`vfeed:${id}`, 15 * 60e3, () => yt.vfeed(id).then(list => { cacheSet(`vfeed:${id}`, (list || []).slice(0, 6)); return list; }));
  };
  // 3.19: signed out, Home used to stop after one batch, padded at the bottom with older leftovers, so the further you
  // scrolled the weaker it got. Now its end loads more like YouTube's: the Up next of the next video you watched (finished
  // ones first). One page load per ~15 cards, and none when that watch page is still kept on the phone (6 hours).
  const GUEST_MORE_MAX = 8;
  const guestSeeds = () => {
    const list = (D.watched || []).slice(0, 80);
    const ids = [...new Set([...list.filter(finished), ...list].map(w => w.v.id))];
    return ids.slice(2);   // Home's own batch already used the latest two
  };
  const guestSeed = n => guestSeeds()[n] || null;
  const guestMore = n => (window.VIDEO_ONLY && !signedHome && n < GUEST_MORE_MAX && guestSeed(n) ? `guest:${n}` : null);
  async function buildVideoHome() {
    const epoch = recommendationEpoch;
    const keep = (D.watched || []).slice(0, 300);
    const { resume, subs } = liveParts();
    // Latest from your subscriptions (their public feeds, 6 at a time).
    const feeds = await pool(D.subs.slice(0, 60), 3, s => feedOf(s.id));
    const art = new Map(D.subs.map(s => [s.id, s.art]));
    const latest = feeds.flat().filter(Boolean).sort((a, b) => b.at - a.at).slice(0, 50).map(v => ({ ...v, channelArt: art.get(v.channelId) || null, ago: agoText(v.at) }));
    // For you: what YouTube suggests next to the last few videos you watched, mixed together, minus what you've seen.
    // Seeds: the last two you watched plus three picked at random from the last 25, so each refresh draws on different ones.
    // Seeds: your 3 latest, one video from each of your 3 most-watched channels, and 2 more from the last 40 at random (so each
    // refresh draws on different ones); plus your 2 latest searches. Videos you watched most of count first.
    const ids = [...new Set(keep.map(w => w.v.id))];
    const byChannel = new Map(); keep.slice(0, 120).forEach(w => { const k = w.v.channelId || w.v.channel; if (k) byChannel.set(k, [...(byChannel.get(k) || []), w]); });
    const topChannelSeeds = [...byChannel.values()].sort((a, b) => b.length - a.length).slice(0, 3).map(list => (list.find(finished) || list[0]).v.id);
    // with taste.js: also the past videos closest to your lasting interests (topics that came back on different days)
    const lasting = T ? T.interests(taste(), Date.now()).durable : {};
    const tasteSeeds = T ? [...new Map(keep.slice(0, 150).map(w => [w.v.id, w.v])).values()]
      .map(v => [v.id, T.topics(v).reduce((sum, t) => sum + (lasting[t] || 0), 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]) : [];
    // (2.27) 6 seeds, 3 at a time (was 9, 6 at a time)
    const seeds = [...new Set([...ids.slice(0, 2), ...tasteSeeds.slice(0, 2), ...topChannelSeeds.slice(0, 1), ...ids.slice(2, 40).sort(() => Math.random() - 0.5).slice(0, 1)])].slice(0, 6);
    const [lists, searched] = await Promise.all([
      pool(seeds, 3, id => remember(`vwatch:${id}`, 30 * 60e3, () => yt.vwatch(id)).then(w => w.related)),
      pool((D.vsearches || []).slice(0, 2), 2, q => remember(`vsearch:${String(q).toLowerCase()}`, 15 * 60e3, () => yt.vsearch(q)).then(r => r.videos.slice(0, 10))),
    ]);
    const seen = new Set(keep.filter(finished).map(w => w.v.id).concat(latest.map(v => v.id))), mix = [];
    const fromSubs = latest.filter(v => v.at && Date.now() - v.at < 7 * 864e5);
    for (let i = 0; i < 16; i++) for (const l of [...lists, searched[0], fromSubs, searched[1]]) { const v = l && l[i]; if (v && !v.short && !v.live && !seen.has(v.id)) { seen.add(v.id); mix.push(T ? { ...v, src: i } : v); } }
    // with taste.js the candidates are kept (ranked as they're shown, so cards you've seen move down); src = place in its source
    if (T) harvest(mix, 'mix');
    const home = { generatedAt: Date.now(), resume, latest, forYou: T ? mix.slice(0, 150) : window.OrbitYT.diversify(mix).slice(0, 60), subs };
    if (epoch === recommendationEpoch) cacheSet('vHome', home);
    return home;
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
  configP.then(c => { if (c?.signal?.rateLimitFallbackMinutes > 0) rateLimitFallbackMinutes = c.signal.rateLimitFallbackMinutes; });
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

  // ---- the calls (main/api.js names)
  const calls = {
    vAbandonPlay(id) { if (foregroundVideoId === id) foregroundVideoId = null; },
    // Search (core/search.js): the typed query, a short word's top completion, or ONE correction when the results are
    // weak (your own artist/song words first, then YouTube's suggestion), ranked with exact matches protected and your
    // likes, plays and picks breaking ties. typing: the last word is still being written (no correction lane).
    async searchSmart(s, kind, typing, exact) {
      s = String(s).slice(0, 200);
      const ctx = searchCtx();
      if (kind === 'songs') return { top: null, artists: [], albums: [], artist: null, songs: Search.arrange(s, await provider.songs(s), null, { ...ctx, typing: !!typing }).songs };
      if (kind === 'artists' || kind === 'albums') return { songs: [], artist: null, ...(await remember(`sk:${kind}:${Search.fold(s)}`, 5 * 60e3, () => yt.searchAll(s, kind))) };
      const r = await Search.smartSearch(s, provider, { ctx, vocabulary: musicTaste().vocabulary, typing: !!typing, exact: !!exact });
      return { songs: r.songs, artist: r.artist, artists: r.artists, albums: r.albums, showing: r.showing };
    },
    // Instant results from your own library (likes, playlists, plays) while the network answer is on its way.
    searchLocal(q) {
      const pl = Search.plan(String(q).slice(0, 200), true);
      if (!pl.words.length) return [];
      const heads = pl.words.map(w => w.slice(0, 3));
      const pool = uniqueBy([...D.likes.map(l => l.t), ...D.playlists.flatMap(x => x.tracks), ...D.history.slice(-2000).reverse().map(h => h.t)], t => t.id)
        .filter(t => { const f = Search.fold(`${t.title} ${(t.artists || []).map(a => a.name).join(' ')}`); return heads.some(h => f.includes(h)); });
      return Search.rankSongs(pl, pool, { ...searchCtx(), typing: true }).filter(t => t._rank.grade >= 2).slice(0, 4);
    },
    // You played this from the results for that query: it ranks first among equals next time (fades over 30 days).
    searchPicked(q, id) { searchFeedback('picks', q, id); searchFeedback('wrong', q, id, false); return null; },
    // "Not this version" (Undo: on = false): ranks lower for this query only.
    searchWrong(q, id, on = true) { searchFeedback('wrong', q, id, on !== false); if (on !== false) searchFeedback('picks', q, id, false); return null; },
    suggest: q => provider.suggest(q),   // as-you-type
    artist: id => remember(`artist:${id}`, 30 * 60e3, () => yt.artist(String(id))),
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
    playlists: () => D.playlists.map(p => ({ id: p.id, name: p.name, count: p.tracks.length, cover: p.cover || null, arts: artsOf(p) })),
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
    createPlaylist(name) { const p = { id: D.nextId++, name: String(name).slice(0, 100) || 'New playlist', at: Date.now(), tracks: [] }; D.playlists.push(p); save(); return p.id; },
    renamePlaylist(id, name) { const p = playlistById(id); if (p) { p.name = String(name).slice(0, 100); save(); } },
    deletePlaylist(id) { D.playlists = D.playlists.filter(p => p.id !== +id); save(); },
    addToPlaylist(id, t) { const p = playlistById(id); if (p) { p.tracks.push(slim(t)); save(); } },
    // Drag-to-reorder (gestures.js) and Move up/down. Order stays on the phone: the PC sync matches songs, not their order.
    movePlaylistTrack(id, from, to) {
      const p = playlistById(id), n = p ? p.tracks.length : 0;
      if (!p || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n || from === to) return;
      p.tracks.splice(to, 0, p.tracks.splice(from, 1)[0]); save();
    },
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
      try { return await chosenStream(t); } catch (e) {
        if (!D.pc) throw e;
        const path = await pc('prepare', [slim(t)]).catch(() => { throw e; });
        return `http://${D.pc.host}${path}?code=${encodeURIComponent(D.pc.code)}`;
      }
    },
    // The next songs' audio addresses, fetched ahead so a tap starts at once (a few at a time, the first at once).
    prefetch(tracks) { speculate((tracks || []).slice(0, 8)); return null; },
    // The player couldn't play this address (expired, or tied to another network): the next try fetches a new one.
    forgetStream(id) { streams.delete(String(id)); streams.delete(`v:${id}`); keepStreams(); return null; },   // a video's address that failed

    // ---- videos (the Video tab)
    vSearchMore: token => remember(`vsearchmore:${token}`, 15 * 60e3, () => yt.vsearchMore(String(token))),   // 3.1: the next page, as you scroll
    vSuggest: q => remember(`vsug:${String(q).toLowerCase()}`, 10 * 60e3, () => yt.vsuggest(String(q).slice(0, 100))),
    vSearchAgain(q) { memo.delete(`vsearch:${String(q).toLowerCase()}`); return calls.vSearch(q); },   // 2.42: pulled down on Results
    vSearch: q => remember(`vsearch:${String(q).toLowerCase()}`, 15 * 60e3, () => yt.vsearch(String(q).slice(0, 200))).then(r => {
      // the first result's picture, for the search page's rows (the last 40 searches)
      const art = r && r.videos && r.videos[0] && r.videos[0].art, k = String(q).trim().toLowerCase();
      if (art && k && (D.vsearchArt || {})[k] !== art) {
        const m = { ...(D.vsearchArt || {}) }; delete m[k]; m[k] = art;
        D.vsearchArt = Object.fromEntries(Object.entries(m).slice(-40)); save();
      }
      // 2.31: which results you've watched (the results' Unwatched chip; from this phone, no request)
      return { ...r, watched: (r.videos || []).filter(v => watchedOf(v.id)).map(v => v.id) };
    }),
    // The search page (video.js openSearch): your past searches for an empty field; as you type, the past ones that match
    // and YouTube's suggestions (one suggestion request per pause in typing, cached), each with the picture Signal knows.
    async vSearchPanel(q) {
      q = String(q || '').trim().toLowerCase().slice(0, 100);
      const art = D.vsearchArt || {}, row = s => ({ q: String(s), art: art[String(s).toLowerCase()] || null });
      const past = D.vsearches.filter(s => !q || s.toLowerCase().includes(q)).slice(0, q ? 3 : 15).map(row);
      if (Array.from(q).length < 3) return { past, suggestions: [] };
      const seen = new Set(past.map(p => p.q.toLowerCase()));
      const sug = await calls.vSuggest(q).catch(() => []);
      return { past, suggestions: (sug || []).filter(s => s && !seen.has(String(s).toLowerCase())).slice(0, 10).map(row) };
    },
    // Signed in, the watch page and comments come as you see them on YouTube: your like, your subscription, your
    // comment / reply / like buttons (and your own Up next). Signed out, YouTube's public ones.
    vWatch: id => remember(`vwatch:${id}`, WATCH_KEEP_MS, async () => {
      const who = (await account()) ? 'signed' : 'guest', W = D.wcache || (D.wcache = {}), c = W[id], now = Date.now();
      if (c && c.who === who && now >= c.at && now - c.at < WATCH_KEEP_MS) return c.data;
      const w = who === 'guest' ? await yt.vwatch(String(id)) : window.OrbitYT.watchPage(String(id), await signed('next', '', { videoId: String(id) }));
      W[id] = { data: w, at: now, who };
      const ids = Object.keys(W);
      if (ids.length > WATCH_KEEP_N) ids.sort((a, b) => W[a].at - W[b].at).slice(0, ids.length - WATCH_KEEP_N).forEach(x => delete W[x]);
      save();
      return w;
    }).then(w => { harvest(w.related, 'related', String(id)); return { ...w, related: rankNext(window.VIDEO_ONLY ? keepOut(w.related) : w.related, w) }; }),
    // (2.27) the first page starts from the watch page already loaded (its comments token): one request, not two
    vComments: (id, token) => remember(`vcomments:${id}:${token || ''}`, 5 * 60e3, async () => {
      if (!token) {
        token = (await calls.vWatch(String(id))).commentsToken;
        if (!token) return { comments: [], count: '', more: null, off: true, sorts: {} };
      }
      if (!await account()) return yt.vcomments(String(id), token);
      return window.OrbitYT.commentsPage(await signed('next', '', { continuation: String(token) }));
    }),
    // 2.31: one page of a live stream's chat (only while its panel is open; video.js waits as long as YouTube asks, 6 s at least)
    vLiveChat: token => yt.vlivechat(String(token || '')),
    // 3.19: chatting with your account. The chat is followed signed out (vLiveChat); this page is asked once, when you
    // start typing, for the chat box (signed out or not allowed: why). Sending is one request per message, like YouTube.
    async vLiveChatBox(token) {
      if (!await accountForAction()) return { signedIn: false };
      const r = window.OrbitYT.liveChat(await signed('chatPage', '', { continuation: String(token || '') }));
      return { signedIn: true, sendParams: r.sendParams, restricted: r.restricted, more: r.more };
    },
    async vLiveChatSend(params, text) {
      const t = String(text || '').trim().slice(0, 200);
      if (!t || !params) throw new Error("YouTube didn't offer a chat box here.");
      const r = window.OrbitYT.liveChat(await signed('chatSend', '', { params: String(params), text: t }));
      return { messages: r.messages };
    },
    // Your account's actions (Signal, signed in). Each throws with YouTube's reason if it fails.
    async vRate(id, rating) { if (!await accountForAction()) throw new Error('Sign in to YouTube to like videos.'); await signed('rate', String(id), { rating }); dropWatch(x => x === String(id));
      if (T) {
        const v = (watchedOf(String(id)) || {}).v || { id: String(id) };
        if (rating === 'like' && learning()) T.observe(taste(), { kind: 'like', video: v, at: Date.now() });
        T.dislike(taste(), String(id), rating === 'dislike'); save();
      }
      return rating;
    },
    async vComment(params, text) { if (!params) throw new Error('Sign in to YouTube to comment.'); await signed('comment', '', { params, text: String(text).slice(0, 10000) }); dropComments(); return true; },
    async vReply(params, text) { if (!params) throw new Error('Sign in to YouTube to reply.'); await signed('reply', '', { params, text: String(text).slice(0, 10000) }); dropComments(); return true; },
    async vCommentAction(token) { if (!token) throw new Error('Sign in to YouTube to rate comments.'); await signed('commentAction', '', { token }); return true; },
    vRelated: token => remember(`vrel:${token}`, 30 * 60e3, () => yt.vrelated(String(token))).then(r => window.VIDEO_ONLY ? { ...r, videos: keepOut(r.videos) } : r),
    vAllowedRecommendations: videos => keepOut(videos),
    // HARD RULE (Nozza, 2026-12-26): autoplay never goes to a members-only video, nor to one that might be.
    vMayAutoplay: (v, inARow) => (!v || v.members || knownMembers(v.id) || maybeMembers(v) ? false : T ? T.mayAutoplay(v, tasteCtx(), +inARow || 0) : !v.live),
    vChannel: id => remember(`vchan:${id}`, 30 * 60e3, () => yt.vchannel(String(id))),
    vChannelSorted: (id, token) => remember(`vchansort:${token}`, 30 * 60e3, () => yt.vchannelSorted(String(id), String(token))),
    vChannelPlaylists: id => remember(`vchanpl:${id}`, 30 * 60e3, () => yt.vchannelPlaylists(String(id))),
    vChannelShows: (id, params) => remember(`vshows:${id}`, 30 * 60e3, () => yt.vshows(String(id), String(params || ''))),
    vShow: (id, params) => remember(`vshow:${id}:${params || ''}`, 30 * 60e3, () => yt.vshow(String(id), String(params || ''))),
    vShowMore: token => remember(`vshowmore:${token}`, 30 * 60e3, () => yt.vshowMore(String(token || ''))),
    vChannelPosts: id => remember(`vchanpo:${id}`, 30 * 60e3, () => yt.vchannelPosts(String(id))),
    vPostComments: (detail, token) => remember(`vpostc:${detail}:${token || ''}`, 60e3, () => yt.vpostComments(String(detail || ''), token || null)),
    // Home's muted preview of the card you stop on: just the stream (not added to your history, unlike vPlay)
    vPreview: id => previewStream(String(id)),
    // Sponsor segments (Signal 2.20): the parts of a video its viewers marked as a sponsor read, self-promotion or a
    // like/subscribe reminder, from SponsorBlock's public database (sponsor.ajay.app, not YouTube). One request per video
    // you open (never for previews or Shorts), remembered for 12 hours; asked by the first 4 characters of the video id's
    // SHA-256 (SponsorBlock's private lookup: the server never learns which video). Off in You › Player = no request.
    async vSegments(id) {
      id = String(id || '');
      if (!/^[A-Za-z0-9_-]{11}$/.test(id) || D.vSponsors === false) return [];
      const hit = segCache.get(id);
      if (hit && Date.now() - hit.at < 12 * 3600e3) return hit.list;
      const cats = encodeURIComponent(JSON.stringify(SEGMENT_KINDS));
      const prefix = await sha256Prefix(id);
      const url = prefix ? `https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=${cats}&actionType=skip`
        : `https://sponsor.ajay.app/api/skipSegments?videoID=${id}&categories=${cats}&actionType=skip`;
      let list = [];
      try {
        const r = await net(url, { timeout: 8 });
        if (r.ok) list = parseSegments(await r.json(), id);
        else if (r.status !== 404) throw new Error(String(r.status));   // 404: nobody marked anything in it
      } catch { return []; }   // a failed lookup isn't remembered: the next open asks again
      segCache.set(id, { at: Date.now(), list });
      if (segCache.size > 200) segCache.delete(segCache.keys().next().value);
      return list;
    },
    setVSponsors(on) { D.vSponsors = !!on; save(); return D.vSponsors; },
    vSponsorsOn: () => D.vSponsors !== false,
    // 3.10: counts the app reports itself (WatchReports, the mobile-data fallback in VideoPlayer.swift)
    vNativeCount(name) { if (['reqReports', 'reportsAccepted', 'reportsFailed', 'cellAll'].includes(name)) { bump(name); if (name === 'cellAll') logEv('cellAll'); } return true; },
    vSkipped() { bump('sponsorSkips'); },
    // Blue dots on Subscriptions: channels with a video you haven't seen (per channel: the video ids seen; see yt.js newUploads).
    async vSubDots(videos) {
      const watched = new Set((D.watched || []).map(w => w.v.id));
      if (await account()) for (const v of await signedHistory().catch(() => [])) watched.add(v.id);
      return window.OrbitYT.newUploads(videos, window.VIDEO_ONLY ? {} : D.vChanSeen || {}, watched).dots;
    },
    // A channel's videos were looked at (its page opened, or one of its videos was watched): they're no longer new.
    vSeenChannel(channelId, ids) {
      if (!/^UC[\w-]{22}$/.test(String(channelId || ''))) return false;
      const seen = D.vChanSeen || (D.vChanSeen = {});
      seen[channelId] = [...new Set([...(ids || []).map(String), ...(seen[channelId] || [])])].slice(0, 40);
      save(); return true;
    },
    vDestination: id => remember(`vdest:${id}`, 60 * 60e3, () => yt.vdestination(String(id))),
    // Home › Music and Live made from what you watch (YouTube's own topic pages are the same for everyone). null = nothing
    // to go on yet (the page then shows YouTube's page).
    // Music: YouTube's "up next" for your recent music videos (signed in, those are your account's), music only, minus what
    // you've seen; then more from the artists you watch most. Live: live now from your subscriptions, then live streams about
    // the channels you watch most (YouTube's live-only search, kept only when the stream is about that channel).
    // (2.27) built once per 20 minutes, from fewer lookups (Music: 3 watch pages + 2 artist searches, was 5 + 3; Live:
    // 3 live searches, was 6, and the subscriptions feed Home already has)
    vTasteTopic: name => remember(`vtopic:${name}`, 20 * 60e3, () => calls.tasteTopic(String(name))),
    async tasteTopic(name) {
      const isMusic = v => /\b(official (music )?video|official audio|lyrics?|lyric video|visuali[sz]er|mv|ft\.|feat\.|remix|acoustic|live session|cover|music video)\b/i.test(v.title || '') || /vevo|- topic$|records|\bmusic\b/i.test(v.channel || '');
      const signedIn = !!(await account());
      const seen = [...(D.watched || []).slice(0, 150).map(w => w.v), ...(signedIn ? await signedHistory().catch(() => []) : [])];
      const watched = new Set(seen.map(v => v.id));
      const lead = ch => String(ch || '').split(/\s+(?:and|&|x|feat\.?|ft\.?)\s+|,\s*/i)[0].trim();
      const topChannels = (list, n) => { const c = new Map(); list.forEach(v => { const ch = lead(v.channel); if (ch) c.set(ch, (c.get(ch) || 0) + 1); }); return [...c].sort((a, b) => b[1] - a[1]).slice(0, n).map(([ch]) => ch); };
      const mix = (lists, keep, max) => { const out = [], ids = new Set(); for (let i = 0; i < 40 && out.length < max; i++) for (const l of lists) { const v = l && l[i]; if (v && !ids.has(v.id) && keep(v)) { ids.add(v.id); out.push(v); } } return out; };
      if (name === 'Music') {
        const seeds = seen.filter(isMusic);
        if (!seeds.length) return null;
        const related = await pool([...new Map(seeds.map(v => [v.id, v])).values()].slice(0, 3), 2, v => calls.vWatch(v.id).then(w => w.related).catch(() => []));
        const picks = mix(related, v => isMusic(v) && !watched.has(v.id) && !v.short && !v.live, 30);
        const used = new Set(picks.map(v => v.id));
        const artists = (await pool(topChannels(seeds, 2), 1, a => calls.vSearch(a).then(r => ({ title: `More from ${a}`, videos: r.videos.filter(v => !watched.has(v.id) && !v.live) })).catch(() => null)))
          .map(s => s && { ...s, videos: s.videos.filter(v => !used.has(v.id) && used.add(v.id)).slice(0, 12) });
        return [{ title: 'Picked from your music', videos: picks }, ...artists.filter(s => s && s.videos.length)].filter(s => s.videos.length);
      }
      if (name === 'Live') {
        const subsLive = signedIn ? ((await signedSubsFeed().catch(() => ({ videos: [] }))).videos || []).filter(v => v.live) : [];
        const stop = new Set('this that with from your what when have just they them their about into than then were will would there video videos official full part episode live stream streams highlights review reaction best most first last ever every like more only over some time year years 2024 2025 2026 really players player fight fights game games play playing world against without people thing things make made watch why how'.split(' '));
        // topics: words in the titles of 2+ of your non-music videos from 2+ different channels (e.g. "hoi4"), most shared first
        const words = new Map();
        seen.slice(0, 120).filter(v => !isMusic(v)).forEach(v => new Set(String(v.title || '').toLowerCase().match(/[a-z0-9]{4,}/g) || []).forEach(w => { if (!stop.has(w)) { const e = words.get(w) || new Set(); e.add(lead(v.channel) || v.id); words.set(w, e); } }));
        const topics = [...words].filter(([, chans]) => chans.size >= 2).sort((a, b) => b[1].size - a[1].size).slice(0, 3).map(([w]) => w);
        const queries = [...new Set([...topics.slice(0, 2), ...topChannels(seen.filter(v => !isMusic(v)), 2)])].slice(0, 3);
        // a stream counts only if its title or channel holds the whole name / topic it was found for ("tame impala", not "tame")
        const about = (v, q) => `${v.title} ${v.channel}`.toLowerCase().includes(q.toLowerCase());
        const found = await pool(queries, 2, q => remember(`vlive:${q}`, 20 * 60e3, () => yt.vsearch(q, 'EgJAAQ==')).then(r => r.videos.filter(v => v.live && about(v, q))).catch(() => []));
        const shelves = [{ title: 'Live from your subscriptions', videos: subsLive }, { title: 'Live for you', videos: mix(found, v => !subsLive.some(x => x.id === v.id), 30) }].filter(s => s.videos.length);
        return shelves.length ? shelves : null;
      }
      return null;
    },
    vChannelTab: (id, params, home = false) => remember(`vchantab2:${id}:${home ? 'home:' : ''}${params || ''}`, 30 * 60e3, () => yt.vchannelTab(String(id), String(params || ''), !!home)),
    vPlaylist: id => remember(`vpl:${id}`, 30 * 60e3, () => yt.vplaylist(String(id))),
    // The Shorts feed: your account's Shorts (signed in), Shorts from channels you watch, and YouTube's own Shorts results,
    // mixed; then more of YouTube's with `token`. Works without an account.
    // (2.27) the first page is built once per 10 minutes, from 2 searches (was 3) and the Shorts Home already has
    vShorts: token => (token ? yt.vshorts(null, String(token)) : remember('vshorts:first', 10 * 60e3, () => calls.shortsFirst())),
    async shortsFirst() {
      const names = [...new Set(D.watched.slice(0, 40).map(w => w.v.channel).filter(Boolean))].slice(0, 1);
      const [mine, base, ...topics] = await Promise.all([
        account().then(a => (a ? signedShorts().then(p => p.shorts) : [])).catch(() => []),
        yt.vshorts('shorts').catch(() => ({ shorts: [], more: null })),
        ...names.map(n => yt.vshorts(`${n} shorts`).then(r => r.shorts).catch(() => [])),
      ]);
      const lists = [mine, ...topics, base.shorts], seen = new Set(), shorts = [];
      for (let i = 0; i < 40; i++) for (const l of lists) { const s = l[i]; if (s && !seen.has(s.id)) { seen.add(s.id); shorts.push(s); } }
      return { shorts, more: base.more };
    },
    // Starting a video: its stream address and where to start; it goes to the top of your history.
    async vPlay(v, how = {}) {
      v = vslim(v);
      if (!how.continued) bump('videoOpens');
      if (T) {
        // the video before it, left within 10 s of real playing (it did play: a failed load or a stall has no progress)
        const before = [...playing.values()].pop();
        if (learning() && before && before.video.id !== v.id && before.kind === 'play' && !before.done && before.last != null && before.sec >= 1 && before.sec < 10) {
          T.quit(taste(), before.video, Date.now()); save();
        }
        playing.delete(v.id); playing.set(v.id, { video: v, kind: how.auto ? 'auto' : how.short ? 'short' : 'play', last: null, sec: 0, done: false });
        if (playing.size > 40) playing.delete(playing.keys().next().value);
      }
      // YouTube's player only when you chose it (2.29): no stream request at all. A refusal, or the wait after one, is said
      // on the video with the details (video.js diagnostics box); a retry respects the same deadline.
      let s = null;
      const why = playerMode() === 'youtube' || wifiEmbed() ? 'chosen' : '';
      const fail = (e, kind) => {
        e.kind = kind || e.kind;
        const time = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        if (e.kind === 'refused') e.message = `YouTube asked for sign-in at ${time(Date.now())}.`;
        else if (e.kind === 'held') e.message = `Signal paused stream requests until ${time(pausedUntil())}.`;
        else if (e.kind === 'rateLimited') e.message = 'YouTube asked Signal to slow down (HTTP 429).';
        else if (e.kind === 'missingFormat') e.message = "YouTube didn't send a version of this video Signal can play.";
        e.diag = calls.vDiagFor(v.id, e);
        logEv('play', { id: v.id, ok: false, kind: e.kind, msg: e.raw || e.message });
        return e;
      };
      // 3.20: the wait applies only when every network is held, and never to a video whose stream is already on the
      // phone (it needs no request)
      // 3.22: downloaded (a playlist you keep offline): it plays from the phone, with no request and no wait
      if (offlineIds.has(v.id) && !v.live) {
        logEv('play', { id: v.id, ok: true, player: 'offline' });
        const old = watchedOf(v.id);
        const w = { v: { ...(old ? old.v : {}), ...v }, at: Date.now(), pos: old ? old.pos : 0, dur: (old && old.dur) || v.duration || 0 };
        D.watched = [w, ...D.watched.filter(x => x.v.id !== v.id)].slice(0, 500);
        save();
        return { url: offlineUrl(v.id), start: resumeAt(old), live: false, duration: w.dur, offline: true, storyboard: null, captions: null };
      }
      syncHold();
      if (!why && holding() && !fresh('v:' + v.id)) { if (!how.continued) bump('heldOpens'); throw fail(problem('held', 'held')); }
      if (!why) try { s = await videoStream(v.id, how.auto ? 'Autoplay' : 'Play', how.attempt); } catch (e) {
        if (/members|join this channel/i.test(e.raw || e.message || '')) { learnMembers([v.id]); e.members = true; e.kind = 'members'; e.message = 'Members only. Join the channel on YouTube to watch it.'; }
        if (!['refused', 'missingFormat', 'rateLimited'].includes(e.kind)) bump(e.kind);   // (those were counted at the lookup)
        throw fail(e);   // the page says what happened and what to do
      }
      logEv('play', { id: v.id, ok: true, player: s ? 'signal' : 'youtube' });
      const old = watchedOf(v.id);
      const w = { v: { ...(old ? old.v : {}), ...v }, at: Date.now(), pos: old ? old.pos : 0, dur: (s && s.duration) || (old && old.dur) || v.duration || 0 };
      D.watched = [w, ...D.watched.filter(x => x.v.id !== v.id)].slice(0, 500);
      if (v.channelId && D.vChanSeen && D.vChanSeen[v.channelId]) D.vChanSeen[v.channelId] = [...new Set([v.id, ...D.vChanSeen[v.channelId]])].slice(0, 40);
      save();
      if (!s) return { embed: true, why, start: v.live ? 0 : resumeAt(old), duration: w.dur };
      bump('signal');
      const wifiBack = !!s.wifiBack; delete s.wifiBack;
      return { wifiBack, url: s.url, start: s.live ? 0 : resumeAt(old), live: s.live, duration: w.dur, storyboard: s.storyboard || null, captions: s.captions || null };
    },
    // 2.41: autoplay's next video, got ready as you leave the app (video.js prepareAutoNext): its stream through the same
    // cache as a play, so if you come back first and autoplay plays it, no second lookup is made
    async vAutoStream(v) {
      v = vslim(v);
      if (offlineIds.has(v.id) && !v.live) return { url: offlineUrl(v.id), start: resumeAt(watchedOf(v.id)), live: false };
      syncHold();
      if (playerMode() === 'youtube' || wifiEmbed() || (holding() && !fresh('v:' + v.id))) return null;
      const s = await videoStream(v.id, 'Autoplay');
      return { url: s.url, start: s.live ? 0 : resumeAt(watchedOf(v.id)), live: !!s.live };
    },
    vProgress(id, pos, dur) {
      const w = watchedOf(String(id));
      // 2.44 (Diagnostics stats): time actually watched, on this phone only: per day, per channel and per hour of the
      // day, from the ~5 s progress reports (a bigger jump is a seek, not watching). No requests.
      const lastPos = w ? w.pos : null;
      if (w) { w.pos = Math.max(0, +pos || 0); if (+dur > 0) w.dur = +dur; }
      const watchedStep = lastPos == null ? 0 : (+pos || 0) - lastPos;
      if (watchedStep > 0 && watchedStep <= 12) {
        bump('watchSec', watchedStep);
        const W = D.vWatch = D.vWatch && typeof D.vWatch === 'object' ? D.vWatch : { total: 0, since: Date.now(), by: {}, hours: [] };
        W.total += watchedStep;
        const ch = (w.v && w.v.channel) || '';
        if (ch) { W.by[ch] = (W.by[ch] || 0) + watchedStep; if (Object.keys(W.by).length > 400) { const keep = Object.entries(W.by).sort((a, b) => b[1] - a[1]).slice(0, 300); W.by = Object.fromEntries(keep); } }
        const h = new Date().getHours(); W.hours[h] = (W.hours[h] || 0) + watchedStep;
      }
      if (w) saveSoon();
      const p = learning() && playing.get(String(id));
      if (!p || p.done) return;
      const at = +pos || 0, step = p.last == null ? 0 : at - p.last, d = +dur || 0;
      if (step > 0 && step <= 12) p.sec += step;   // reports come every ~5 s: a bigger jump is a seek
      p.last = at;
      if (p.sec >= Math.max(5, Math.min(30, d > 0 ? d * 0.4 : 30))) { p.done = true; T.observe(taste(), { kind: p.kind, video: p.video, at: Date.now() }); save(); }
    },
    async vHistory(localOnly = false) {
      const local = D.watched.slice(0, 200).map(w => ({ ...w.v, pos: w.pos, dur: w.dur, at: w.at }));
      if (localOnly || !await account()) return local;
      const remote = await signedHistory().catch(() => []);
      return [...local, ...remote.filter(v => !local.some(w => w.id === v.id))].slice(0, 200);
    },
    vRemoveHistory(id) { D.watched = D.watched.filter(w => w.v.id !== id); save(); },
    vSaved: () => D.savedVideos.slice(),
    vToggleSaved(v) {
      v = vslim(v);
      const had = D.savedVideos.some(x => x.id === v.id);
      D.savedVideos = had ? D.savedVideos.filter(x => x.id !== v.id) : [v, ...D.savedVideos].slice(0, 500);
      save(); return !had;
    },
    // ---- 3.22: your own playlists, kept on this phone (D.vLists). No YouTube requests at all, except a stream lookup
    // for each video of a playlist you download (vOfflineNext, one at a time, spaced out).
    vLists: () => vLists().map(listSummary),
    vList(id) { const l = vListOf(id); return l ? { ...listSummary(l), videos: l.videos.map(v => ({ ...v, offline: offlineIds.has(v.id) })) } : null; },
    vListCreate(name, v) {
      const l = { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: listName(name) || 'New playlist', videos: v ? [vslim(v)] : [], offline: false, created: Date.now(), updated: Date.now() };
      D.vLists = [l, ...vLists()].slice(0, 200);
      save(); return l.id;
    },
    vListRename(id, name) { const l = vListOf(id), n = listName(name); if (!l || !n) return false; l.name = n; l.updated = Date.now(); save(); return true; },
    vListDelete(id) { D.vLists = vLists().filter(l => l.id !== id); save(); return true; },
    // true: added; false: it was already in the playlist
    vListAdd(id, v) {
      const l = vListOf(id); if (!l || !v || !v.id) return false;
      if (l.videos.some(x => x.id === v.id)) return false;
      l.videos = [...l.videos, vslim(v)].slice(0, 2000); l.updated = Date.now(); save(); return true;
    },
    vListRemove(id, videoId) { const l = vListOf(id); if (!l) return false; l.videos = l.videos.filter(x => x.id !== videoId); l.updated = Date.now(); save(); return true; },
    vListMove(id, from, to) {
      const l = vListOf(id); if (!l || from === to || from < 0 || to < 0 || from >= l.videos.length || to >= l.videos.length) return false;
      const [v] = l.videos.splice(from, 1); l.videos.splice(to, 0, v); l.updated = Date.now(); save(); return true;
    },
    vListOrder(id, ids) {   // the whole new order after a drag
      const l = vListOf(id); if (!l) return false;
      const by = new Map(l.videos.map(v => [v.id, v])), next = (ids || []).map(x => by.get(x)).filter(Boolean);
      if (next.length !== l.videos.length) return false;
      l.videos = next; l.updated = Date.now(); save(); return true;
    },
    vListOffline(id, on) { const l = vListOf(id); if (!l) return false; l.offline = !!on; l.updated = Date.now(); save(); return true; },
    vListsWith: videoId => vLists().filter(l => l.videos.some(v => v.id === videoId)).map(l => l.id),
    // Downloads: the videos of every downloaded playlist, in order, and which are already on the phone (the app says,
    // through window.signalOffline -> vOfflineState)
    vOfflineWanted() { const seen = new Set(), out = []; for (const l of vLists()) if (l.offline) for (const v of l.videos) if (!seen.has(v.id)) { seen.add(v.id); out.push(v); } return out; },
    vOfflineState(ids) { offlineIds = new Set((ids || []).map(String)); return true; },
    vOfflineHas: id => offlineIds.has(String(id)),
    vOfflineCellular: () => !!D.vOfflineCell,
    vSetOfflineCellular(on) { D.vOfflineCell = !!on; save(); return D.vOfflineCell; },
    // The next video to download: its stream address (one lookup, counted like a play's), or null when there's nothing to
    // do or Signal is waiting after a refusal. `skip`: ids that failed this session.
    async vOfflineNext(skip = []) {
      const no = new Set(skip.map(String));
      const v = calls.vOfflineWanted().find(x => !offlineIds.has(x.id) && !no.has(x.id) && !x.live);
      if (!v) return null;
      syncHold();
      if (holding()) return { wait: Math.max(60e3, pausedUntil() - Date.now()) };
      const s = await videoStream(v.id, 'Download');
      if (s.live) return { skip: v.id };
      bump('downloads');
      logEv('download', { id: v.id });
      return { v, url: s.url };
    },
    vClearHistory() { D.watched = []; delete D.cache.vHome; delete D.vShown; delete D.taste; delete D.vInv; delete D.vExposed; delete D.vLastTop; playing.clear(); clearRecommendations(); save(); },
    vResume: ids => Object.fromEntries((ids || []).map(id => [id, watchedOf(id)]).filter(([, w]) => w && w.dur).map(([id, w]) => [id, Math.min(1, w.pos / w.dur)])),
    // (2.27) your channel list: once per 30 minutes, kept on the phone (it was asked for on every Home, Subs and channel
    // page); subscribing or unsubscribing here asks again next time
    async subs() {
      if (!await account()) return D.subs;
      return kept('signal:subs', 30 * 60e3, async () => {
        const fromGuide = window.OrbitYT.signedChannels(await signed('subs'));
        return fromGuide.length ? fromGuide : (await signedPage('FEchannels')).channels;
      });
    },
    async subscribe(ch) {
      if (!/^UC[\w-]{22}$/.test((ch && ch.id) || '')) return false;
      if (await accountForAction()) { await signed('subscribe', ch.id); dropWatch((x, w) => w && w.channelId === ch.id); forget('signal:subs'); forget('signal:homeSubs'); return true; }
      if (!D.subs.some(s => s.id === ch.id)) D.subs.unshift({ id: ch.id, name: String(ch.name || '').slice(0, 200), art: ch.art || null, at: Date.now() });
      save(); return true;
    },
    async unsubscribe(id) { if (await accountForAction()) { await signed('unsubscribe', id); dropWatch((x, w) => w && w.channelId === id); forget('signal:subs'); forget('signal:homeSubs'); return false; } D.subs = D.subs.filter(s => s.id !== id); save(); return false; },
    vAccount: account,
    vActionAccount: accountForAction,
    async vProfileAccount(force = false) {
      const previous = acct, generation = accountGeneration;
      const found = await account();
      if (found || !previous || generation !== accountGeneration || !signal()) return found;
      if (!force && Date.now() - acctAt < 60000) return null;
      if (acct === previous) acct = null;
      return account();
    },
    // (2.27) reused for 5 minutes (your subscriptions' feed: shared with Home); `fresh` (the refresh button) asks again
    vSignedPage: async (id, fresh) => {
      if (!await account()) throw new Error('Sign in to YouTube first.');
      id = String(id);
      if (id === 'FEsubscriptions') { if (fresh) forget('signal:homeSubs'); return signedSubsFeed(); }
      if (fresh) memo.delete(`signal:pg:${id}`);
      const epoch = recommendationEpoch;
      const page = await remember(`signal:pg:${id}`, 5 * 60e3, () => signedPage(id));
      if (id === 'FEplaylist_aggregation' && epoch === recommendationEpoch) cacheSet('signal:playlistCount', (page.playlists || []).length);
      return page;
    },
    vPlaylistCount: () => cacheGet('signal:playlistCount')?.data ?? null,
    vSearches: () => D.vsearches.slice(0, 10),
    addVSearch(q) { q = String(q).trim().slice(0, 200); if (!q) return; D.vsearches = [q, ...D.vsearches.filter(x => x !== q)].slice(0, 30); if (learning()) T.observe(taste(), { kind: 'search', q, at: Date.now() }); save(); },
    removeVSearch(q) { D.vsearches = D.vsearches.filter(x => x !== q); if (D.vsearchArt) delete D.vsearchArt[String(q).toLowerCase()]; save(); },
    // Original titles: YouTube translates titles into the app's language; its oEmbed answer is always the creator's own
    // title. Looked up once per video (kept on the phone, bounded). Returns { id: title }.
    // 2.17: video.js asks only for titles of cards that come on screen (it used to ask for every card drawn, up to 150 per
    // Home), 2 at a time, at most 60 lookups in 10 minutes, and none while YouTube is refusing this connection.
    // 2.27: at most 20 in 10 minutes (was 60), one at a time.
    // 3.0 (Nozza): never asks YouTube any more; answers only from titles kept by earlier versions.
    async vTitles(ids) {
      const keep = D.vTitles || {};
      const want = [...new Set((ids || []).map(String))].filter(id => /^[\w-]{11}$/.test(id));
      return Object.fromEntries(want.filter(id => keep[id]).map(id => [id, keep[id]]));
    },
    // Dislikes: YouTube hides them; Return YouTube Dislike (what the browser extensions use) estimates them from archived
    // counts and its users' votes. Only the video id is sent.
    vVotes: id => remember(`ryd:${id}`, 30 * 60e3, async () => {
      if (!/^[\w-]{11}$/.test(String(id))) return null;
      const r = await net(`https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(id)}`, { timeout: 8 });
      if (!r.ok) return null;
      const j = await r.json(), num = x => (Number.isFinite(+x) && x !== null ? +x : null);
      return { likes: num(j.likes), dislikes: num(j.dislikes) };
    }),
    vSettings: () => ({ learn: D.vLearn !== false, autoplay: D.vAutoplay !== false, icon: D.vIcon || 'AppIcon', hideShorts: !!D.vHideShorts, player: playerMode() }),
    setVPlayer(mode) { if (PLAYERS.includes(mode)) { D.vPlayer = mode; save(); } return playerMode(); },
    vCount(name) { if (name === 'youtube' && D.vEmbedFail) D.vEmbedFail = null; bump(String(name)); return null; },   // it played: it works again
    vMembersKnown: () => Object.keys(D.vMembers || {}).filter(knownMembers),
    vMembersLearn: ids => { learnMembers(ids); return true; },
    // Cards without a badge and without a view count: their channels' members-only lists say which they are. At most three
    // channels at a time, one request each, and not again for 12 hours. -> the ids that are members-only
    async vMembersCheck(videos) {
      const list = (videos || []).filter(v => v && /^[\w-]{11}$/.test(String(v.id)) && /^UC[\w-]{22}$/.test(String(v.channelId)));
      const asked = D.vMembersCh && typeof D.vMembersCh === 'object' ? D.vMembersCh : (D.vMembersCh = {}), now = Date.now();
      const due = [...new Set(list.map(v => v.channelId))].filter(c => !(now - (asked[c] || {}).at < 12 * 3600e3)).slice(0, 3);
      for (const c of due) {
        const r = await yt.vmembers(c).catch(() => null);
        if (!r) continue;
        learnMembers(r.ids);
        asked[c] = { at: now, all: r.all };
      }
      // not in the channel's whole list: an ordinary video after all
      const not = D.vMembersNot && typeof D.vMembersNot === 'object' ? D.vMembersNot : (D.vMembersNot = {});
      for (const v of list) if (!knownMembers(v.id) && (asked[v.channelId] || {}).all) not[v.id] = now;
      for (const [o, max] of [[asked, 200], [not, 600]]) { const k = Object.keys(o), at = x => o[x].at || o[x]; if (k.length > max) k.sort((a, b) => at(a) - at(b)).slice(0, k.length - max).forEach(x => delete o[x]); }
      if (list.length) save();
      return { members: list.filter(v => knownMembers(v.id)).map(v => v.id), clear: list.filter(v => not[v.id]).map(v => v.id) };
    },

    vEmbedFailed() { D.vEmbedFail = Date.now(); save(); return null; },   // the start check: Signal's player once more
    // a deliberate video's time from the tap to its first picture (video.js): kept as a sum, so the panel shows an average
    vTiming(ms) { if (+ms >= 0 && +ms < 120e3) { bump('started'); bump('startMs', Math.round(+ms)); } return null; },
    // The last 7 days' counts, the network kind, and whether videos are being held in YouTube's player (and until when).
    // ---- 2.29 diagnostics
    // What the box on a failed video shows: what happened, YouTube's words, the connection, the wait, today's counts.
    vDiagFor(id, e = {}) {
      const today = (D.vStats || {})[dayKey()] || {}, here = (D.vNet || {})[netKind] || {};
      return {
        at: Date.now(), id: String(id || ''), kind: e.kind || '', message: e.message || '', raw: e.raw || '', net: netKind || '?', mode: playerMode(),
        heldUntil: pausedUntil(), refusalsInRow: refusalHold() ? D.vRefused.n || 1 : refusalsHere(),
        lastOkHere: here.ok || 0, lastRefusedHere: here.refused || 0,
        today: { lookups: today.videoLookups || 0, refused: today.refused || 0, previews: today.reqPreviews || 0, pages: today.reqPages || 0 },
        app: window.APP_INFO || null,
      };
    },
    // Everything (Settings › Diagnostics): the app, settings, the state of each connection, the wait, caches, per-day counts
    // for the 14 days kept, and the event log. Ids of videos are included (they stay on this phone unless you copy them).
    async vDiagnostics() {
      const days = Object.keys(D.vStats || {}).sort().reverse();
      const firstReportDay = dayKey(new Date(new Date().setDate(new Date().getDate() - 6)));
      const currentReportDays = days.filter(day => day >= firstReportDay).map(day => D.vStats[day]);
      const W = D.vWatch || { total: 0, by: {}, hours: [] };
      const top = Object.entries(W.by || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, sec]) => ({ name, sec: Math.round(sec), art: ((D.watched.find(x => x.v && x.v.channel === name) || {}).v || {}).channelArt || '' }));
      return {
        watchReports: Object.fromEntries(['reqReports', 'reportsAccepted', 'reportsFailed'].map(name =>
          [name, currentReportDays.reduce((sum, day) => sum + (+day[name] || 0), 0)])),
        watch: { total: Math.round(W.total || 0), since: W.since || null, top, hours: Array.from({ length: 24 }, (_, i) => Math.round((W.hours || [])[i] || 0)), videos: D.watched.length },
        labels: (await configP)?.signal?.diagnosticLabels || {},
        now: Date.now(), startedAt: startedAtIso, app: window.APP_INFO || null, ua: (typeof navigator !== 'undefined' && navigator.userAgent) || '',
        tz: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } })(),
        net: netKind || '?', mode: playerMode(), modeStored: D.vPlayer || 'signal',
        hold: holding() ? { until: pausedUntil(), net: netKind, active: true } : null,
        refusals: (D.vRefusals || []).slice(),
        networks: D.vNet || {},
        recentRequests: [1, 5, 60].map(minutes => (D.vRequestTimes || []).filter(t => t > Date.now() - minutes * 60000).length),
        settings: { autoplay: D.vAutoplay !== false, sponsors: D.vSponsors !== false, hideShorts: !!D.vHideShorts, learn: D.vLearn !== false, icon: D.vIcon || 'AppIcon' },
        account: D.vAcct ? { signedIn: !!D.vAcct.name, checkedAt: D.vAcct.at } : null,
        caches: { kept: Object.keys(D.cache || {}).length, memo: memo.size, streams: [...streams.keys()].filter(k => k.startsWith('v:')).length, titles: Object.keys(D.vTitles || {}).length,
          titleLookups10m: (D.vTitleQ || []).filter(t => Date.now() - t < 10 * 60e3).length, home: (cacheGet('signal:home') || cacheGet('vHome') || {}).at || 0, members: Object.keys(D.vMembers || {}).length },
        library: { watched: (D.watched || []).length, saved: (D.savedVideos || []).length, subs: (D.subs || []).length, searches: (D.vsearches || []).length },
        days: days.map(d => ({ day: d, ...D.vStats[d] })),
        // 3.2: per build (oldest first) and the measurement session; only what was counted on this phone
        builds: Object.entries(D.vBuilds || {}).map(([key, x]) => ({ key, pages: D.vPageCounts?.[key], v: x.v, b: x.b, first: x.first, last: x.last, c: { ...x.c } })).sort((x, y) => x.first - y.first),
        build: (window.APP_INFO || {}).version ? `${window.APP_INFO.version}+${window.APP_INFO.build || ''}` : 'preview',
        session: D.vSession ? { at: D.vSession.at, build: D.vSession.build, c: { ...D.vSession.c } } : null,
        sessions: (D.vSessions || []).slice(),
        log: (D.vLog || []).slice().reverse(),
      };
    },
    vLogEvent(ev, extra) { if (/^[a-zA-Z]{2,24}$/.test(String(ev))) logEv(String(ev), extra && typeof extra === 'object' ? JSON.parse(JSON.stringify(extra).slice(0, 600)) : {}); return null; },
    vClearLog() { D.vLog = []; save(); return null; },
    // 3.2: start a new measurement session; the old one is kept (last 20) and nothing else is deleted
    vResetSession() {
      if (D.vSession && D.vSession.c && Object.keys(D.vSession.c).length) D.vSessions = [...(D.vSessions || []), { ...D.vSession, end: Date.now() }].slice(-20);
      const a = window.APP_INFO || {};
      D.vSession = { at: Date.now(), build: a.version ? `${a.version}+${a.build || ''}` : 'preview', c: {} }; save();
      return { ...D.vSession };
    },
    vPlaybackStats() {
      const since = dayKey(new Date().setDate(new Date().getDate() - 6)), out = Object.fromEntries(COUNTS.map(c => [c, 0]));
      for (const [k, day] of Object.entries(D.vStats || {})) if (k >= since) for (const c of COUNTS) out[c] += +day[c] || 0;
      return { ...out, net: netKind, mode: playerMode(), heldUntil: pausedUntil(), heldFor: refusalHold() ? holdMs() : Math.max(0, pausedUntil() - Date.now()), heldNet: holding() ? netKind : '' };
    },
    setVHideShorts(on) { D.vHideShorts = !!on; save(); return D.vHideShorts; },
    setVIcon(name) { if (/^[A-Za-z]{2,20}$/.test(name || '')) { D.vIcon = name; save(); } return D.vIcon; },
    setVLearn(on) { D.vLearn = !!on; save(); return D.vLearn; },
    setVAutoplay(on) { D.vAutoplay = !!on; save(); return D.vAutoplay; },
    // 2.45: Settings › Look › Customisation, the motion style picked for each control (motion.js has the defaults)
    vAppearance: () => ({ ...D.vAppearance }),
    setVAppearance(toolbar, comments) {
      const next = {};
      if (['inverted', 'broadcast', 'split'].includes(toolbar)) next.toolbar = toolbar;
      if (['accentRail', 'yellowMasthead', 'broadcastTerminal'].includes(comments)) next.comments = comments;
      D.vAppearance = next;
      save();
      return { ...next };
    },
    vFx: () => Object.assign({}, D.vFx || {}),
    setVFx(map) { const out = {}; for (const [k, v] of Object.entries(map || {})) if (/^[a-z]{2,6}$/.test(k) && /^[a-z]{2,12}$/.test(v)) out[k] = v; D.vFx = out; save(); return Object.assign({}, out); },
    async vHomeMore(token) {
      const epoch = recommendationEpoch;
      // 3.19: signed out, the end of Home brings the Up next of another video you watched (see guestMore)
      if (/^guest:\d+$/.test(String(token || ''))) {
        const n = +String(token).slice(6), id = guestSeed(n);
        if (!id) return { videos: [], more: null };
        const w = await calls.vWatch(id).catch(() => null);
        if (epoch !== recommendationEpoch || !w) return { videos: [], more: guestMore(n + 1) };
        const done = new Set(D.watched.filter(finished).map(x => x.v.id));
        const list = keepOut((w.related || []).filter(v => v && !v.short && !v.live && !done.has(v.id)).slice(0, 20));
        return { videos: T ? rankHome(list, undefined, true) : list, more: guestMore(n + 1) };
      }
      if (!token || !await account() || epoch !== recommendationEpoch) return { videos: [], more: null };
      const j = await signed('pageMore', '', { continuation: String(token) });
      if (epoch !== recommendationEpoch) return { videos: [], more: null };
      harvest(window.OrbitYT.signedVideos(j), 'home');
      return { videos: rankHome(keepOut(window.OrbitYT.signedVideos(j).filter(v => !v.short)), undefined, true), more: window.OrbitYT.moreToken(j) };
    },
    async vHomeExtras() {
      if (!signal() || !signedHome || !await account()) return null;
      return signedHome.value.partial ? homeExtras(false) : homeOut(signedHome.value);
    },
    // 3.19: signed out, Signal's Home is the guest one (vHome). This used to look only for the signed-in copy, find none and
    // return nothing, so every launch and refresh signed out drew the grey loading cards before the feed.
    vHomeCached: () => {
      const signedCopy = signal() ? signedHome?.value || (D.vAcct?.name !== '' ? (cacheGet('signal:home') || {}).data : null) : null;
      if (signedCopy) return homeOut(signedCopy);
      const h = (cacheGet('vHome') || {}).data;
      return h ? homeOut({ ...h, ...liveParts(), forYou: T ? rankHome(withPool(h.forYou || [])) : h.forYou, more: guestMore(0) }) : null;
    },
    vHomeImpression(id, epoch) {
      if (epoch !== recommendationEpoch || !/^[\w-]{11}$/.test(id)) return;
      homeImpressions.delete(id);
      homeImpressions.set(id, Date.now());
      exposed(id);
      if (learning()) T.sawCard(taste(), id, Date.now());
      save();
      if (homeImpressions.size > 800) homeImpressions.delete(homeImpressions.keys().next().value);
    },
    vRecommendationEpoch: () => recommendationEpoch,
    vNotInterested(id, channelId) {
      const n = nope();
      if (channelId && /^UC[\w-]{22}$/.test(channelId)) n.channels = [channelId, ...n.channels.filter(x => x !== channelId)].slice(0, 500);
      else if (/^[\w-]{11}$/.test(String(id))) n.videos = [String(id), ...n.videos.filter(x => x !== id)].slice(0, 2000);
      save(); return true;
    },
    vUndoNotInterested(id, channelId) { const n = nope(); n.videos = n.videos.filter(x => x !== id); if (channelId) n.channels = n.channels.filter(x => x !== channelId); save(); return true; },
    async vHomeRefresh(force) {
      if (force) reshuffle++;
      const epoch = recommendationEpoch;
      if (await account() && epoch === recommendationEpoch) {
        // (2.27) a launch or a return within 20 minutes reuses the Home kept on the phone (was 2 minutes, in memory; every
        // launch asked for it again); pulling down asks again
        if (!signedHome) { const c = cacheGet('signal:home'); if (c && Date.now() >= c.at) signedHome = { value: c.data, at: c.at }; }
        if (!force && signedHome && Date.now() - signedHome.at < HOME_KEEP_MS) { if (signedHome.value.partial) laterHomeExtras(); return homeOut(signedHome.value); }
        if (signedHomeRequest) return signedHomeRequest;
        const lean = !force && starting();
        const request = signedHomeRequest = (async () => {
          // Only YouTube's Home page is asked for again on every refresh; your subscriptions' videos (20 minutes), your channel
          // list and Shorts (30 minutes) are reused, kept on the phone (2.17: a pull to refresh was 4 requests, now 1;
          // 2.27: kept across launches).
          // 3.8: in the first 90 s after launch, Home is the only request: the other three use whatever copy the phone has
          // (any age) and are fetched later, one at a time (homeExtras), or at once if you open Subs.
          const home = await signedPage('FEwhat_to_watch').catch(() => null);
          const [subscriptions, channels, shorts] = lean
            ? [keptCopy('signal:homeSubs'), keptCopy('signal:subs') || [], keptCopy('signal:homeShorts')]
            : await Promise.all([signedSubsFeed().catch(() => null), calls.subs().catch(() => []), home?.shorts?.length ? null : signedShorts().catch(() => null)]);
          const partial = lean && (!keptFresh('signal:homeSubs', 20 * 60e3) || !keptFresh('signal:subs', 30 * 60e3) || (!home?.shorts?.length && !keptFresh('signal:homeShorts', 30 * 60e3)));
          if (home && epoch === recommendationEpoch) { harvest(home.videos, 'home'); harvest((subscriptions?.videos || []).slice(0, 20), 'subs'); }
          if (epoch !== recommendationEpoch) return null;
          if (!home && signedHome) return homeOut(signedHome.value);
          // Keep guest watch history out of a signed-in slate.
          const value = { generatedAt: Date.now(), resume: [], subs: channels, latest: subscriptions?.videos || [],
            forYou: rankHome(keepOut(withPool([...(home?.videos || []), ...(T ? (subscriptions?.videos || []).slice(0, 6).map((v, i) => ({ ...v, src: 12 + i })) : [])].filter(v => !v.short))), channels),
            more: home?.more || null,
            shorts: home?.shorts.length ? home.shorts : shorts?.shorts || [], partial };
          if (home) { signedHome = { value, at: Date.now() }; saveSignedHome(); }
          if (partial) laterHomeExtras();
          return homeOut(value);
        })();
        try { return await request; } finally { if (signedHomeRequest === request) signedHomeRequest = null; }
      }
      if (epoch !== recommendationEpoch) return null;
      const c = cacheGet('vHome');
      if (!force && c && Date.now() - c.at < HOME_KEEP_MS) return homeOut({ ...c.data, ...liveParts(), forYou: T ? rankHome(withPool(c.data.forYou || [])) : c.data.forYou, more: guestMore(0) });
      if (!vHomeInflight) vHomeInflight = buildVideoHome().finally(() => { vHomeInflight = null; });
      const h = await vHomeInflight;
      return epoch === recommendationEpoch ? homeOut({ ...h, forYou: T ? rankHome(withPool(h.forYou)) : h.forYou, more: guestMore(0) }) : null;
    },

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
  // Cold start: the visitor id YouTube's player wants (otherwise fetched in front of the first song) and the last songs'
  // addresses, now instead of on the first tap.
  setTimeout(() => {
    if (window.VIDEO_ONLY) { logEv('launch', { version: (window.APP_INFO || {}).version || null, build: (window.APP_INFO || {}).build || null }); }
    const warmClient = window.VIDEO_ONLY ? videoYT : yt;
    if (typeof warmClient.warmup === 'function') warmClient.warmup().catch(() => {});   // (test stand-ins may not have it)
    if (!window.VIDEO_ONLY) speculate(D.history.slice(-4).reverse().map(h => h.t).filter(Boolean));   // Signal: no song lookups at launch
  }, 0);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { sync(); } });

  window.orbitLocal = {
    async call(name, args) {
      const fn = calls[name];
      if (!fn) throw new Error(`unknown call ${name}`);
      return fn(...(args || []));
    },
    _merge: merge,
    signalConfig: () => configP.then(config => config.signal),
    forgetAccount: () => { accountGeneration++; acct = null; D.vAcct = null; memo.clear(); dropSigned(); clearRecommendations(); save(); },
  };
})();
