'use strict';
// Orbit Lab: metadata from public, documented sources, through the app's relay (window.orbitFetch from local.js).
//  - Official album covers: YouTube's video thumbnails (i.ytimg.com) are never shown when Apple's iTunes Search API
//    has the song's album (artist + title, matched by name). Found covers replace the thumbnail in the page at once
//    and on the track itself (so the queue, the Monolith and the Lock Screen get it too).
//  - Artist pictures and logos: TheAudioDB (free public key). Wide photo for the page header, the logo for the name.
//  - Discography: every album, EP and single from iTunes, newest first.
// Everything is cached in localStorage (covers for good, artists and discographies for a day). No match = left alone.
(function () {
  const LS = 'orbit.meta.v2', DAY = 864e5;
  let C = {}; try { C = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch { C = {}; }
  let saveT = 0; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { const keys = Object.keys(C); if (keys.length > 4000) keys.slice(0, keys.length - 3000).forEach(k => delete C[k]); localStorage.setItem(LS, JSON.stringify(C)); } catch { /* full */ } }, 800); };
  const net = () => window.orbitFetch;
  async function getJSON(url) {
    const n = net(); if (!n) throw new Error('no net');
    const r = await n(url, { timeout: 15 }); if (!r.ok) throw new Error('http ' + r.status);
    return r.json();
  }
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
  const clean = t => String(t || '').replace(/\s*[([][^)\]]*(official|video|audio|lyric|visuali[sz]er|\bmv\b|\bhd\b|4k|remaster|explicit|clean)[^)\]]*[)\]]/gi, '').replace(/\s*-\s*(official|lyric|audio).*$/i, '').trim();
  const firstArtist = t => ((t && t.artists) || []).map(a => (a && a.name) || a).filter(Boolean)[0] || '';
  const isThumb = u => /ytimg\.com/.test(String(u || ''));
  const big = u => String(u || '').replace(/\/\d+x\d+bb\./, '/1200x1200bb.');

  // ---- a small queue: at most 3 lookups at a time
  const q = []; let busy = 0;
  const run = () => { while (busy < 3 && q.length) { const [fn, res] = q.shift(); busy++; fn().then(res, () => res(null)).finally(() => { busy--; run(); }); } };
  const queued = fn => new Promise(res => { q.push([fn, res]); run(); });

  // ---- official covers
  const pending = new Map();   // key -> [tracks]
  async function lookupCover(artist, title) {
    const j = await getJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${title}`)}&entity=song&limit=15`);
    const a = norm(artist), t = norm(title), rs = (j && j.results) || [];
    const artistOk = r => { const n = norm(r.artistName); return a && (n.includes(a) || a.includes(n)); };
    const VAR = /\b(remix|mix|feat|ft|with|version|live|acoustic|sped|slowed|instrumental|karaoke|edit|demo|reprise)\b/i;
    const want = VAR.test(title);
    // prefer the original album over remixes, features and singles
    const score = r => {
      const tn = norm(r.trackName), cn = String(r.collectionName || '');
      let s = tn === t ? 0 : 1;
      if (!want && VAR.test(String(r.trackName || ''))) s += 4;
      if (!want && VAR.test(cn)) s += 2;
      if (/-\s*(single|ep)$/i.test(cn) || (r.trackCount || 99) <= 3) s += 1;
      if (/compilation|greatest|hits|best of/i.test(cn)) s += 1;
      return s;
    };
    const titleOk = r => { const n = norm(r.trackName); return n === t || n.startsWith(t) || t.startsWith(n) || n.includes(t); };
    const hit = rs.filter(r => artistOk(r) && titleOk(r)).sort((x, y) => score(x) - score(y))[0];
    const g = (hit || rs.find(artistOk) || {}).primaryGenreName; if (g) C['g:' + a + '|' + t] = g;   // the song's genre comes with the same answer
    return hit && hit.artworkUrl100 ? big(hit.artworkUrl100) : '';
  }
  function swapInPage(oldUrl, url) {
    if (!oldUrl || !url) return;
    document.querySelectorAll('img').forEach(im => { if (im.getAttribute('src') === oldUrl) im.src = im.loading === 'lazy' ? url.replace(/\/1200x1200bb\./, '/300x300bb.') : url; });
    document.querySelectorAll('[data-tint-art]').forEach(el => { if (el.dataset.tintArt === oldUrl) el.dataset.tintArt = url; });
    // 4.3: blurred backdrops and labels drawn from the old picture (style="--art:url(...)") follow too, in every view
    document.querySelectorAll('[style*="url("]').forEach(el => { const st = el.getAttribute('style'); if (st && st.includes(oldUrl)) el.setAttribute('style', st.split(oldUrl).join(url)); });
  }
  function apply(t, url) {
    if (!t || !url || t.art === url) return;
    const old = t.art; t.ytArt = old; t.art = url; swapInPage(old, url);
    try {
      if (typeof current === 'function' && current() && current().id === t.id) {
        const pl = document.getElementById('player');
        if (pl && pl.classList.contains('open') && typeof npView !== 'undefined' && npView === 'art') { pl.dataset.track = ''; drawPlayer(); }
        if (typeof seamFor !== 'undefined') { seamFor = null; syncSeam(); }
      }
    } catch { /* page not ready */ }
  }
  function fix(list) {
    for (const t of list || []) {
      if (!t || !isThumb(t.art)) continue;
      const artist = firstArtist(t), title = clean(t.title); if (!artist || !title) continue;
      const key = 'c:' + norm(artist) + '|' + norm(title);
      if (typeof C[key] === 'string' && C[key]) { apply(t, C[key]); continue; }
      if (C[key] && typeof C[key] === 'object' && Date.now() - C[key].at < 60000) continue;
      if (pending.has(key)) { pending.get(key).push(t); continue; }
      pending.set(key, [t]);
      queued(() => lookupCover(artist, title)).then(url => {
        C[key] = url || { at: Date.now() }; save();
        for (const x of pending.get(key) || []) if (url) apply(x, url);
        pending.delete(key);
      });
    }
    return list;
  }

  // what kind of music a song is, as Apple files it; '' when it isn't known
  async function genre(t) {
    const artist = firstArtist(t), title = clean(t.title); if (!artist || !title) return ''; const key = 'g:' + norm(artist) + '|' + norm(title); if (typeof C[key] === 'string') return C[key];
    await queued(() => lookupCover(artist, title)); if (typeof C[key] !== 'string') C[key] = ''; save(); return C[key];
  }

  // the same for an artist: null when Apple didn't answer, so it can be asked again
  async function artistGenre(name) {
    const key = 'ag:' + norm(name); if (typeof C[key] === 'string') return C[key];
    const j = await queued(() => getJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=5`)); if (!j || !j.results) return null;
    C[key] = (j.results.find(r => norm(r.artistName) === norm(name)) || {}).primaryGenreName || ''; save(); return C[key];
  }

  // ---- artists: picture, logo (TheAudioDB) and discography (iTunes)
  async function artistInfo(name) {
    const key = 'a:' + norm(name); const hit = C[key];
    if (hit && Date.now() - hit.at < DAY) return hit.v;
    const v = await queued(async () => {
      const j = await getJSON(`https://www.theaudiodb.com/api/v1/json/123/search.php?s=${encodeURIComponent(name)}`);
      const a = j && j.artists && j.artists.find(x => norm(x.strArtist) === norm(name));
      if (!a) return {};
      const https = u => (u ? String(u).replace(/^http:/, 'https:') : '');
      return { logo: https(a.strArtistLogo), clear: https(a.strArtistClearart), cutout: https(a.strArtistCutout), wide: https(a.strArtistWideThumb), fan: https(a.strArtistFanart), thumb: https(a.strArtistThumb), genre: a.strGenre || '', formed: a.intFormedYear || a.intBornYear || '', country: a.strCountry || '', bio: (a.strBiographyEN || '').slice(0, 1200) };
    }) || {};
    C[key] = { at: Date.now(), v }; save();
    return v;
  }
  async function discography(name) {
    const key = 'd:' + norm(name); const hit = C[key];
    if (hit && Date.now() - hit.at < DAY) return hit.v;
    const v = await queued(async () => {
      const s = await getJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=5`);
      const art = ((s && s.results) || []).find(r => norm(r.artistName) === norm(name)) || ((s && s.results) || [])[0];
      if (!art) return [];
      const j = await getJSON(`https://itunes.apple.com/lookup?id=${art.artistId}&entity=album&limit=200`);
      const seen = new Set(), out = [];
      for (const r of ((j && j.results) || []).filter(x => x.wrapperType === 'collection')) {
        const title = String(r.collectionName || '').replace(/\s*-\s*(Single|EP)$/i, '');
        const k = norm(title).replace(/ (deluxe|expanded|anniversary|edition|version|remastered|bonus).*$/, '');
        if (seen.has(k)) continue; seen.add(k);
        const kind = /- Single$/i.test(r.collectionName) || r.trackCount <= 3 ? 'Single' : /- EP$/i.test(r.collectionName) || r.trackCount <= 6 ? 'EP' : 'Album';
        out.push({ title, kind, year: (r.releaseDate || '').slice(0, 4), date: r.releaseDate || '', art: big(r.artworkUrl100), tracks: r.trackCount || 0 });
      }
      out.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return out;
    }) || [];
    C[key] = { at: Date.now(), v }; save();
    return v;
  }

  // ---- Orbit 4.3: an album's extra art (TheAudioDB): the disc (transparent CD art, for CD mode) and the back cover
  async function albumInfo(artist, title) {
    const key = 'al:' + norm(artist) + '|' + norm(title); const hit = C[key];
    if (hit && Date.now() - hit.at < DAY * 3) return hit.v;
    const v = await queued(async () => {
      const j = await getJSON(`https://www.theaudiodb.com/api/v1/json/123/searchalbum.php?s=${encodeURIComponent(artist)}&a=${encodeURIComponent(clean(title))}`);
      const list = (j && j.album) || [];
      const a = list.find(x => norm(x.strAlbum) === norm(clean(title))) || list[0];
      if (!a) return {};
      const https = u => (u ? String(u).replace(/^http:/, 'https:') : '');
      return { cd: https(a.strAlbumCDart), back: https(a.strAlbumBack), year: a.intYearReleased || '', genre: a.strGenre || '' };
    }) || {};
    C[key] = { at: Date.now(), v }; save();
    return v;
  }

  window.OrbitMeta = { fix, genre, artistGenre, isThumb, artistInfo, albumInfo, discography, clean, norm };
})();
