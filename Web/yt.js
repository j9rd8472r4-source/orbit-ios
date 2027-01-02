'use strict';
// YouTube Music straight from the phone, with no PC: search, suggestions, artists, albums, radio, charts and the song's
// audio address. It speaks YouTube Music's own web API (the one music.youtube.com uses), like the PC's Python engine does.
// Works in the phone page and in Node (tests). `net(url, { method, headers, body })` does the HTTP: on the iPhone the app
// itself (no browser CORS limits), in the laptop preview Orbit on the PC (main/phone-server.js /net).
//
// Audio: the "visionOS" client answers with plain AAC (itag 140) links that AVPlayer plays as they are; it needs the visitor
// id YouTube hands out with any answer. Links last about 6 hours. This is the part YouTube changes most often: when it stops
// working, the phone falls back to the PC (if linked) while the PC's engine (yt-dlp) is updated.
(function (root) {
  const WEB = { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en' };
  const VISION = {
    clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471', hl: 'en',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  };
  const FILTER = { songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D', artists: 'EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D', albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D', videos: 'EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D' };
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/, BROWSE_ID = /^[A-Za-z0-9_-]{5,80}$/;

  // ---- reading the answers: they are deeply nested "renderers"; these pull out what Orbit needs, tolerating missing parts
  const all = (o, key, out = []) => { if (o && typeof o === 'object') { if (key in o) out.push(o[key]); for (const v of Object.values(o)) all(v, key, out); } return out; };
  const text = x => {
    if (typeof x === 'string') return x;
    if (!x || typeof x !== 'object') return '';
    if (typeof x.simpleText === 'string') return x.simpleText;
    if (x.simpleText) return text(x.simpleText);
    if (Array.isArray(x.runs)) return x.runs.map(r => text(r.text)).join('');
    return typeof x.content === 'string' ? x.content : '';
  };
  const page = run => { const b = run && run.navigationEndpoint && run.navigationEndpoint.browseEndpoint; return b ? { id: b.browseId, type: ((b.browseEndpointContextSupportedConfigs || {}).browseEndpointContextMusicConfig || {}).pageType || '' } : null; };
  const secs = s => { if (!/^\d+(:\d\d){1,2}$/.test(s || '')) return null; return s.split(':').reduce((n, p) => n * 60 + +p, 0); };
  // A sharp picture: googleusercontent pictures asked for at `size` px; video frames at YouTube's largest (1280x720).
  // Some pictures only exist at the sizes YouTube listed, so the listed one rides along after "#orig=" (never sent to the
  // server): the page falls back to it if the sharp one won't load (app.js).
  const thumb = (o, size = 800) => {
    const list = all(o, 'thumbnails').find(l => Array.isArray(l) && l.length);
    if (!list) return null;
    const url = list[list.length - 1].url || '', vid = /^https:\/\/i\d?\.ytimg\.com\/vi\/([\w-]{11})\//.exec(url);
    const sharp = vid ? `https://i.ytimg.com/vi/${vid[1]}/maxresdefault.jpg` : /googleusercontent/.test(url) ? url.replace(/=(w\d+-h\d+|s\d+).*$/, `=w${size}-h${size}-l90-rj`) : url;
    return sharp === url ? url : `${sharp}#orig=${encodeURIComponent(url)}`;
  };
  const cols = r => (r.flexColumns || []).map(c => (c.musicResponsiveListItemFlexColumnRenderer || {}).text || {});
  const explicit = r => JSON.stringify(r.badges || r.subtitleBadges || []).includes('EXPLICIT');
  const watchOf = r => all(r, 'watchEndpoint').find(w => w && VIDEO_ID.test(w.videoId || '')) || null;
  const kindOf = w => (((w || {}).watchEndpointMusicSupportedConfigs || {}).watchEndpointMusicConfig || {}).musicVideoType === 'MUSIC_VIDEO_TYPE_ATV' || !w ? 'official' : 'video';
  // "Artist • Album • 3:45" (or "Song • Artist • ...") -> artists, album, duration
  function byline(runs, album) {
    const out = { artists: [], album: album ? album.name : null, albumId: album ? album.id : null, duration: null, year: null };
    for (const r of runs || []) {
      const p = page(r), t = (r.text || '').trim();
      if (p && /ARTIST|USER_CHANNEL/.test(p.type)) out.artists.push({ name: t, id: p.id });
      else if (p && /ALBUM/.test(p.type)) { out.album = t; out.albumId = p.id; }
      else if (secs(t) != null) out.duration = secs(t);
      else if (/^\d{4}$/.test(t)) out.year = +t;
    }
    if (!out.artists.length) {   // unlinked artist names: the first plain part that isn't the row type, a count or a separator
      const plain = (runs || []).map(r => (r.text || '').trim()).filter(t => t && t !== '•' && !/^(Song|Video|Single|EP|Album|Episode)$/.test(t) && !/views|plays|monthly|subscribers|^\d/.test(t) && secs(t) == null);
      if (plain[0]) out.artists = [{ name: plain[0], id: null }];
    }
    return out;
  }
  // A song row (search, artist top songs, album and playlist rows). `album`: the album page the row is on.
  function songOf(r, album, art) {
    const w = watchOf(r), id = (r.playlistItemData && r.playlistItemData.videoId) || (w && w.videoId);
    if (!id || !VIDEO_ID.test(id)) return null;
    const c = cols(r), b = byline((c[1] || {}).runs, album);
    if (b.duration == null) b.duration = secs(text(all(r.fixedColumns || [], 'text')[0]));   // album rows keep the length apart
    if (!b.artists.length && album && album.artists) b.artists = album.artists;
    // Orbit 4.5: the play count YouTube Music shows on artist pages ("1.2B plays"), for the Popular list
    const pc = c.map(x => text(x)).concat(((c[1] || {}).runs || []).map(x => x.text || '')).find(t => /^[\d.,]+\s*[KMB]?\s+(plays|views)$/i.test((t || '').trim()));
    return { id, title: text(c[0]), artists: b.artists, album: b.album, albumId: b.albumId, duration: b.duration, explicit: explicit(r), art: thumb(r.thumbnail) || art || null, kind: kindOf(w), source: 'ytmusic', ...(pc ? { plays: pc.trim().replace(/\s+(plays|views)$/i, '') } : {}) };
  }
  const rowPage = r => page({ navigationEndpoint: r.navigationEndpoint }) || page(((cols(r)[0] || {}).runs || [])[0]);
  const artistOf = r => { const p = rowPage(r); return p && /ARTIST/.test(p.type) ? { id: p.id, name: text(cols(r)[0]), art: thumb(r.thumbnail, 640) } : null; };
  const albumOf = r => {
    const p = rowPage(r); if (!p || !/ALBUM/.test(p.type)) return null;
    const b = byline((cols(r)[1] || {}).runs);
    return { id: p.id, title: text(cols(r)[0]), artists: b.artists.map(a => a.name), year: b.year, art: thumb(r.thumbnail, 640) };
  };
  const twoRow = r => {
    const p = page({ navigationEndpoint: r.navigationEndpoint }) || page(((r.title || {}).runs || [])[0]);
    const sub = ((r.subtitle || {}).runs || []).map(x => x.text);
    return p && { id: p.id, type: p.type, title: text(r.title), subtitle: sub.join(''), year: +(sub.find(t => /^\d{4}$/.test(t)) || 0) || null, art: thumb(r.thumbnailRenderer, 640) };
  };

  const frame = (id, image) => {
    const base = `https://i.ytimg.com/vi/${id}/`;
    const listed = all(image || {}, 'thumbnails').concat(all(image || {}, 'sources')).flat()
      .filter(t => t?.width >= 1280 && t.height >= 720 && /^https:\/\/i\d?\.ytimg\.com\//.test(t.url));
    const hd = listed.sort((a, b) => a.width - b.width)[0]?.url || base + 'maxresdefault.jpg';
    return [...new Set([hd, base + 'sddefault.jpg', base + 'hqdefault.jpg', base + 'mqdefault.jpg'])]
      .reduceRight((fallback, url) => fallback ? `${url}#orig=${encodeURIComponent(fallback)}` : url);
  };
  function createYT({ net, gl = 'AU' }) {
    let visitor = '';
    async function api(ep, body) {
      const r = await net(`https://music.youtube.com/youtubei/v1/${ep}?prettyPrint=false`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://music.youtube.com', Referer: 'https://music.youtube.com/', ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}) },
        body: JSON.stringify({ context: { client: { ...WEB, gl, ...(visitor ? { visitorData: visitor } : {}) } }, ...body }),
      });
      if (r.status !== 200) throw new Error(`YouTube Music answered ${r.status}`);
      const j = await r.json();
      if (!visitor && j.responseContext && j.responseContext.visitorData) visitor = j.responseContext.visitorData;
      return j;
    }
    const rows = j => all(j, 'musicResponsiveListItemRenderer');
    // The visionOS player answer (see the header): AAC links for songs.
    // The visitor id YouTube's player wants comes with any answer. One request for it at a time, shared by everyone
    // waiting (the launch warm-up and the first song used to send one each); a failure isn't remembered.
    let visitorP = null;
    const ensureVisitor = () => (visitor ? Promise.resolve() : (visitorP = visitorP || yt.suggest('a').catch(() => {}).finally(() => { visitorP = null; })));
    async function player(id, cant) {
      if (!VIDEO_ID.test(id)) throw new Error('bad id');
      if (!visitor) await ensureVisitor();   // known: no wait at all
      const r = await net('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': VISION.userAgent, 'X-YouTube-Client-Name': '101', 'X-YouTube-Client-Version': VISION.clientVersion, ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}) },
        body: JSON.stringify({ context: { client: { ...VISION, gl, visitorData: visitor } }, videoId: id, contentCheckOk: true, racyCheckOk: true }),
      }).catch(err => { err.network = true; throw err; });   // the request itself failed: offline, timeout
      const j = await r.json().catch(() => ({}));
      const st = j.playabilityStatus || {};
      if (st.status !== 'OK') {
        // e.bot = YouTube's bot check on this connection; e.age = an age gate. Anything else is YouTube's own answer.
        const reason = st.reason || '', e = new Error(reason || `${cant} (${st.status || r.status}).`);
        e.bot = st.status === 'LOGIN_REQUIRED' && /\bbot\b/i.test(reason);
        e.age = st.status === 'LOGIN_REQUIRED' && !e.bot && /\bage\b/i.test(reason);
        throw e;
      }
      return j;
    }
    const yt = {
      warmup: () => ensureVisitor(),
      // What people usually mean by a half-typed query, most popular first ("kan" -> "kanye west").
      async suggest(q) {
        const j = await api('music/get_search_suggestions', { input: String(q).slice(0, 100) });
        return all(j, 'searchSuggestionRenderer').map(s => text(s.suggestion)).filter(Boolean).slice(0, 5);
      },
      async songs(q) { return rows(await api('search', { query: q, params: FILTER.songs })).map(r => songOf(r)).filter(Boolean); },
      // Videos only (user uploads included): used to find a song's lyrics video for the hidden YouTube Music engine.
      async videos(q) { return rows(await api('search', { query: q, params: FILTER.videos })).map(r => songOf(r)).filter(Boolean); },
      // Unfiltered search: the service's own "Top result" plus artists and albums (the PC's search_all), or one kind only.
      async searchAll(q, kind) {
        if (kind === 'artists' || kind === 'albums') {
          const list = rows(await api('search', { query: q, params: FILTER[kind] })).map(kind === 'artists' ? artistOf : albumOf).filter(Boolean);
          return { top: null, artists: kind === 'artists' ? list : [], albums: kind === 'albums' ? list : [] };
        }
        const j = await api('search', { query: q });
        let top = null;
        const card = all(j, 'musicCardShelfRenderer')[0];
        if (card) {
          const run = ((card.title || {}).runs || [])[0], p = page(run), w = watchOf({ x: run });
          if (p && /ARTIST/.test(p.type)) top = { type: 'artist', id: p.id, name: text(card.title), art: thumb(card.thumbnail, 640) };
          else if (w) {
            const b = byline((card.subtitle || {}).runs);
            const s = { id: w.videoId, title: text(card.title), artists: b.artists, album: b.album, albumId: b.albumId, duration: b.duration, explicit: explicit(card), art: thumb(card.thumbnail), kind: kindOf(w), source: 'ytmusic' };
            top = { type: s.kind === 'video' ? 'video' : 'song', id: w.videoId, title: s.title, artists: b.artists.map(a => a.name), song: s };
          }
        }
        const rs = rows(j);
        const uniq = (l, k) => [...new Map(l.map(x => [x[k], x])).values()];
        return { top, songs: rs.map(r => songOf(r)).filter(s => s && s.kind === 'official' && s.artists.length), artists: uniq(rs.map(artistOf).filter(Boolean), 'id').slice(0, 6), albums: uniq(rs.map(albumOf).filter(Boolean), 'id').slice(0, 8) };
      },
      async artist(id) {
        if (!BROWSE_ID.test(id)) throw new Error('bad id');
        const j = await api('browse', { browseId: id });
        const h = j.header && (j.header.musicImmersiveHeaderRenderer || j.header.musicVisualHeaderRenderer || j.header.musicHeaderRenderer) || {};
        const shelf = all(j, 'musicShelfRenderer')[0];
        const albums = all(j, 'musicCarouselShelfRenderer').filter(c => /album|single|ep/i.test(text(all(c.header, 'title')[0])))
          .flatMap(c => (c.contents || []).map(x => x.musicTwoRowItemRenderer && twoRow(x.musicTwoRowItemRenderer)))
          .filter(a => a && /ALBUM/.test(a.type)).map(a => ({ id: a.id, title: a.title, year: a.year, art: a.art }));
        // Orbit 4.5: the audience line ("26.1M monthly audience") for the artist page's sub line
        const aud = text(h.monthlyListenerCount) || text(all(h, 'subscriberCountText')[0]) || '';
        return { id, name: text(h.title), art: thumb(h.thumbnail, 1440), about: text(h.description).slice(0, 3000), listeners: aud.replace(/monthly audience/i, 'monthly listeners').trim(), songs: shelf ? rows(shelf).map(r => songOf(r)).filter(Boolean) : [], albums };
      },
      async album(id) {
        if (!BROWSE_ID.test(id)) throw new Error('bad id');
        const j = await api('browse', { browseId: id });
        const h = all(j, 'musicResponsiveHeaderRenderer')[0] || all(j, 'musicDetailHeaderRenderer')[0] || {};
        const artistRuns = ((h.straplineTextOne || h.subtitle || {}).runs || []);
        const artists = byline(artistRuns).artists;
        const year = +(((h.subtitle || {}).runs || []).map(r => r.text).find(t => /^\d{4}$/.test(t)) || 0) || null;
        const art = thumb(h.thumbnail || j.background);
        const meta = { id, name: text(h.title), artists };
        const tracks = rows(all(j, 'musicShelfRenderer')[0] || j).map(r => songOf(r, meta, art)).filter(Boolean);
        return { id, title: text(h.title), artists: artists.map(a => a.name), year, art, tracks };
      },
      // A song plus similar songs (YouTube Music's own radio for it).
      async radio(id) {
        if (!VIDEO_ID.test(id)) throw new Error('bad id');
        const j = await api('next', { videoId: id, playlistId: `RDAMVM${id}`, isAudioOnly: true });
        return all(j, 'playlistPanelVideoRenderer').map(v => {
          if (!VIDEO_ID.test(v.videoId || '')) return null;
          const b = byline((v.longBylineText || {}).runs);
          return { id: v.videoId, title: text(v.title), artists: b.artists, album: b.album, albumId: b.albumId, duration: secs(text(v.lengthText)), explicit: explicit(v), art: thumb(v.thumbnail), kind: kindOf(watchOf(v)), source: 'ytmusic' };
        }).filter(Boolean).slice(0, 25);
      },
      async playlist(id, limit = 50) {
        id = String(id).replace(/^VL/, '');
        if (!BROWSE_ID.test(id)) throw new Error('bad id');
        return rows(await api('browse', { browseId: `VL${id}` })).map(r => songOf(r)).filter(Boolean).slice(0, limit);
      },
      // The country's chart playlists, and the songs of the one whose title starts with `trendingChart` (the PC's op_world).
      async world(country, trendingChart = 'Daily Top') {
        const j = await api('browse', { browseId: 'FEmusic_charts', formData: { selectedValues: [country] } });
        const charts = all(j, 'musicTwoRowItemRenderer').map(twoRow).filter(c => c && /PLAYLIST/.test(c.type)).map(c => ({ id: c.id.replace(/^VL/, ''), title: c.title, art: c.art }));
        const pick = charts.find(c => c.title.toLowerCase().startsWith(trendingChart.toLowerCase())) || charts[0];
        return { charts, trending: pick ? await yt.playlist(pick.id, 25).catch(() => []) : [] };
      },
      // Orbit 5.1: a short silent moving picture for artist pages: the video's own picture only (no sound track), at most
      // 480p in H.264 (any iPhone decodes it in hardware), or the HLS stream when that's all there is.
      // -> { url, expire (s), duration } or null.
      async clip(id) {
        const j = await player(id, "This video can't play");
        const sd = j.streamingData || {}, fmts = (sd.adaptiveFormats || []).filter(x => x.url && /^video\/mp4/.test(x.mimeType || '') && /avc1/.test(x.mimeType || ''));
        const pick = fmts.filter(x => (x.height || 0) <= 480).sort((a, b) => (b.height || 0) - (a.height || 0))[0] || fmts.sort((a, b) => (a.height || 0) - (b.height || 0))[0];
        const url = pick ? pick.url : sd.hlsManifestUrl || null;
        if (!url) return null;
        const expire = +new URL(url).searchParams.get('expire') || Math.floor(Date.now() / 1000) + 3600;
        const ms = pick && +pick.approxDurationMs, len = ms > 0 ? ms / 1000 : +((j.videoDetails || {}).lengthSeconds) || null;
        return { url, expire, duration: len, hls: !pick };
      },
      // The song's AAC audio address (AVPlayer plays it directly) -> { url, expire (s), duration }
      async resolve(id) {
        const j = await player(id, "This song can't play");
        const fmts = (j.streamingData || {}).adaptiveFormats || [];
        const f = fmts.find(x => x.itag === 140 && x.url) || fmts.find(x => /^audio\/mp4/.test(x.mimeType || '') && x.url);
        if (!f) throw new Error('No AAC audio for this song.');
        const expire = +new URL(f.url).searchParams.get('expire') || Math.floor(Date.now() / 1000) + 3600;
        return { url: f.url, expire, duration: +f.approxDurationMs > 0 ? Math.round(+f.approxDurationMs) / 1000 : null };   // this audio's own length (ms precise)
      },
    };
    return yt;
  }

  const out = { createYT, _test: { byline, secs, thumb } };
  if (typeof module === 'object' && module.exports) module.exports = out; else root.OrbitYT = out;
})(typeof window !== 'undefined' ? window : globalThis);
