// Everything the UI can ask the main process to do. The renderer calls these by name:
//   C('search', 'love story')  ->  api.search('love story')
// Only functions in this object are reachable from the UI (see ipcMain 'call' in main.js).
const fs = require('fs');
const path = require('path');
const { rankSearch, arrangeSearch } = require('../core/matcher');
const { createLyrics } = require('../core/lyrics');

// What the UI may see about a stream (never the raw URL or headers).
const strip = s => s && ({ recording: s.recording, provider: s.provider, kind: s.kind, confidence: s.confidence, codec: s.codec, abr: s.abr,
  format: s.format, size: s.size, duration: s.duration, mime: s.mime, candidateTitle: s.candidateTitle, channel: s.channel });

function createApi({ app, config, db, engine, proxy, prefetch, home, background, getPort, getWindow, dialog, shell, clipboard, benchFile }) {
  const w = () => engine.worker;
  const r = () => engine.resolver;
  const q = s => String(s).slice(0, 200);
  const warmedArtists = new Set();
  const lyrics = createLyrics({ cache: { get: k => db.getCache(k), set: (k, v) => db.setCache(k, v) }, userAgent: `${config?.brand?.name || 'Orbit'} (personal music player)` });
  return {
    // --- catalogue
    search: async s => rankSearch(String(s), await w().call('search', { q: q(s) })),
    // The search screen: songs + the service's top result (artist/song) + artists + albums, in one round trip.
    searchSmart: async (s, kind) => {
      if (kind === 'songs') return { top: null, artists: [], albums: [], ...arrangeSearch(String(s), await w().call('search', { q: q(s) }), null) };
      if (kind === 'artists' || kind === 'albums') return { songs: [], artist: null, ...(await w().call('search_all', { q: q(s), kind })) };   // only that kind, and more of it
      // A short, half-typed word ("kan") means what most people mean by it ("kanye west"), not the first obscure match:
      // take the service's most popular completion, and keep the literal results as extras behind it.
      let text = String(s);
      if (/^[^\s]{2,8}$/.test(text.trim())) {
        const sug = await w().call('suggest', { q: text.trim() }, 4000).catch(() => []);
        const pick = sug.find(x => x.toLowerCase().startsWith(text.trim().toLowerCase()) && x.toLowerCase() !== text.trim().toLowerCase());
        if (pick) text = pick;
      }
      const [songs, all] = await Promise.all([
        w().call('search', { q: q(text) }),
        w().call('search_all', { q: q(text) }).catch(() => ({ top: null, artists: [], albums: [] })),
      ]);
      return { ...all, ...arrangeSearch(text, songs, all.top), showing: text === String(s) ? null : text };
    },
    searchAudius: s => engine.providers.audius.search(q(s)),
    artist: id => w().call('artist', { id: String(id) }),
    album: id => w().call('album', { id: String(id) }),
    // Synced lyrics for the karaoke screen (core/lyrics.js, LRCLIB); null when there are none.
    lyrics: track => lyrics.forTrack(track),
    radio: id => w().call('radio', { id: String(id) }, 20000),

    libraryArtists: () => db.libraryArtists(), libraryAlbums: () => db.libraryAlbums(),

    // --- home feed (main/home.js)
    homeFeedCached: () => home.cached(),
    homeFeedRefresh: force => home.refresh(!!force),
    playlistTracks: id => w().call('playlist', { id: String(id).slice(0, 80) }, 20000),
    // News headlines open in the user's browser, but only links that came from a feed we fetched.
    // "Watch music video": opens the song on YouTube Music in the browser (it offers the Song / Video switch). Only a valid video id is accepted.
    openVideo: id => { if (!/^[A-Za-z0-9_-]{11}$/.test(String(id))) throw new Error('bad id'); return shell.openExternal(`https://music.youtube.com/watch?v=${id}`); },
    openExternal: url => { if (!home.isKnownLink(url)) throw new Error('link not allowed'); return shell.openExternal(String(url)); },
    copyLink: url => { if (!home.isKnownLink(url)) throw new Error('link not allowed'); clipboard.writeText(String(url)); },

    // --- playback
    prepare: track => { r().register(track); return proxy.urlFor(getPort(), track.id); },   // URL for <audio src>
    resolve: async track => { r().register(track); return strip(await r().get(track.id)); },
    prefetch: tracks => { tracks.forEach(t => r().register(t)); prefetch(tracks.map(t => t.id)); },
    // Background warm-up of songs you're likely to play (Home); low priority, capped per session (see main/prefetch.js).
    warm: tracks => { tracks.forEach(t => r().register(t)); prefetch.idle(tracks.map(t => t.id)); },
    // While a song plays, quietly prepare that artist's other popular songs (the likeliest next click); once per artist per launch.
    warmArtist: async id => {
      id = String(id); if (warmedArtists.has(id)) return; warmedArtists.add(id);
      const top = (await w().call('artist', { id })).songs.slice(0, 4);
      top.forEach(t => r().register(t)); prefetch.idle(top.map(t => t.id));
    },
    reportWrong: async track => { r().register(track); proxy.dropHead(track.id); return strip(await r().reportWrong(track.id)); },
    streamInfo: id => { const s = r().cache.get(id); return s ? strip(s) : null; },

    // --- engine
    engineVersion: () => w().call('version'),
    engineStatus: () => engine.status(),
    restartEngine: () => engine.restart(),
    updateEngine: () => engine.update(),

    // --- library (main/db.js)
    likes: () => db.likes(), likedIds: () => db.likedIds(), toggleLike: t => db.toggleLike(t),
    playlists: () => db.playlists(), playlist: id => db.playlist(id), createPlaylist: n => db.createPlaylist(n),
    renamePlaylist: (id, n) => db.renamePlaylist(id, n), deletePlaylist: id => db.deletePlaylist(id),
    addToPlaylist: (id, t) => db.addToPlaylist(id, t), removeFromPlaylist: (id, tid) => db.removeFromPlaylist(id, tid),
    addHistory: (t, ms) => db.addHistory(t, ms), setListened: (id, ms) => db.setListened(id, ms), stats: days => db.stats(days ? +days : null),
    recent: n => db.recent(n),
    // iPhone sync v3 (main/phone-server.js checks the arguments): one snapshot, one batch of changes, likes set not toggled.
    setLiked: (t, on) => db.setLiked(t, !!on),
    syncSnapshot: cursor => db.syncSnapshot(cursor),
    syncApply: (ops, device) => db.syncApply(ops, device),
    playlistCover: id => db.playlistCover(+id),   // a playlist's own cover, fetched by a phone when its coverHash changed
    historySince: ms => db.historySince(+ms || 0),   // plays after a moment (a linked iPhone copies the PC's plays for its stats)
    addSearch: s => db.addSearch(s), searches: () => db.searches(), removeSearch: s => db.removeSearch(q(s)), clearSearches: () => db.clearSearches(),
    prefs: () => db.prefs(), setPref: (k, v) => db.setPref(k, v),
    async exportLibrary() {
      const res = await dialog.showSaveDialog(getWindow(), { defaultPath: `${config.id}-backup-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (res.canceled) return null;
      fs.writeFileSync(res.filePath, JSON.stringify(db.exportAll(), null, 1));
      return res.filePath;
    },
    async importLibrary() {
      const res = await dialog.showOpenDialog(getWindow(), { filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
      if (res.canceled) return null;
      const text = fs.readFileSync(res.filePaths[0], 'utf8');
      if (text.length > 50e6) throw new Error('backup file too large');
      db.importAll(JSON.parse(text));
      return res.filePaths[0];
    },
    openDataFolder: () => shell.openPath(app.getPath('userData')),
    // Edit commands for the right-click menu in text fields (the page can't paste on its own).
    edit: action => { if (['cut', 'copy', 'paste', 'selectAll'].includes(action)) getWindow().webContents[action](); },
    // Keep the floating window buttons matching the light/dark theme.
    setWindowTheme: mode => {
      const pal = config.theme[mode === 'light' ? 'light' : 'dark'], w = getWindow();
      if (w && !w.isDestroyed() && w.setTitleBarOverlay) w.setTitleBarOverlay({ color: pal.bg, symbolColor: pal.text, height: config.window.titleBarHeight });
    },

    // --- benchmark mode (electron . --bench <file>)
    benchTracks: () => benchFile ? fs.readFileSync(benchFile, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')) : null,
    writeBench: (name, text) => { const f = path.join(path.dirname(benchFile), `${path.basename(benchFile, '.txt')}-${path.basename(String(name))}`); fs.writeFileSync(f, text); return f; },
    quit: () => app.quit(),

    // --- background (main/background.js): keep running in the tray, start at login
    background: () => (background ? background.status() : { trayMode: false, startAtLogin: false, packaged: false, login: { supported: false, on: false, blocked: false }, blocked: false }),
    setBackground: opts => (background ? background.set({ trayMode: opts && opts.trayMode, startAtLogin: opts && opts.startAtLogin }) : null),
  };
}

module.exports = { createApi };
