'use strict';
// Tests only, loaded after local.js.
(() => {   // after local.js: answers that would come from YouTube Music, from the same made-up songs
  const { T, feed, names, aid, alb } = window.demo, real = window.orbitLocal.call.bind(window.orbitLocal);
  const by = n => T.filter(t => t.artists[0].name === n), hit = (s, q) => s.toLowerCase().includes(String(q).trim().toLowerCase());
  const mock = {
    homeFeedRefresh: () => feed, homeFeedCached: () => feed, recordingFor: () => null, prepare: t => { window.demoNow = () => t; return t.id; }, artistClip: () => null, pcStatus: () => ({ linked: true, host: 'Laptop', lastSync: window.demoSync || Date.now() - 4 * 60000, pending: 0, version: 3 }), linkPc: () => null, syncNow: () => { window.demoSync = Date.now(); return { ok: true }; }, lyrics: t => { const L = ["Streetlights fold into the rain", "I left the window half awake", "Every station plays your name", "And the radiator hums in key", "Hold the note, hold the line", "We were almost out of time", "Turn the dial a little slow", "There's a song we used to know", "Carry me over the static", "Carry me home"], d = t.duration || 200, o = []; for (let i = 0, x = 9; x < d - 8; i++, x += 5.5 + i % 3) o.push({ t: x, text: L[i % L.length] }); return { synced: o }; }, lyricVideo: () => null, prefetch: () => null,
    offlineState: async () => { const r = await real('offlineState', []); return { ...r, ids: [...new Set([...(r.ids || []), ...window.demo.pick(1, 21, 18, 6, 19, 16).map(t => t.id)])], bytes: 412e6 }; },
    offlineTracks: () => window.demo.pick(1, 21, 18, 6, 19, 16),
    radio: id => { const i = T.findIndex(t => t.id === id); return [...T.slice(i), ...T.slice(0, i)]; },
    suggest: q => T.filter(t => hit(t.title, q)).map(t => t.title.toLowerCase()),
    searchSmart: (q, cat = 'all') => { const only = r => (cat === 'all' ? r : { songs: cat === 'songs' ? r.songs : [], artists: cat === 'artists' ? [...(r.artist ? [r.artist] : []), ...(r.artists || [])] : [], albums: cat === 'albums' ? r.albums : [] }); return only((q => { const songs = T.filter(t => hit(t.title + ' ' + t.artists[0].name, q)), ar = names.filter(n => hit(n, q)).map(n => ({ id: aid(n), name: n, art: by(n)[0].art })); return { songs: songs.length ? songs : T.slice(0, 8), artist: ar[0] || null, artists: ar, albums: (songs.length ? songs : T.slice(0, 5)).map(t => ({ ...alb(T.indexOf(t)), year: '2026', artists: [t.artists[0].name] })), showing: null }; })(q)); },
    artist: id => { const n = names.find(x => aid(x) === id) || names[0], s = by(n); return { id, name: n, art: s[0].art, songs: s, albums: s.map(t => ({ ...alb(T.indexOf(t)), year: '2026' })), singles: [], related: names.filter(x => x !== n).slice(0, 5).map(x => ({ id: aid(x), name: x, art: by(x)[0].art })), description: '' }; },
    album: id => { const i = T.findIndex(t => t.albumId === id), t = T[i]; return { id, title: t.album, artists: t.artists.map(a => a.name), year: '2026', art: t.art, tracks: [t, ...by(t.artists[0].name).filter(x => x !== t)] }; },
    playlistTracks: id => { const k = +String(id).slice(-1) || 0; return [...T.slice(k * 5), ...T.slice(0, k * 5)]; },
  };
  window.orbitLocal.call = async (name, args) => (mock[name] ? mock[name](...(args || [])) : real(name, args));
})();
