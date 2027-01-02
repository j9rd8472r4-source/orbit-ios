// The Orbit window's bridge (desktop/shell.js). Exposes window.orbitDesktop to web/desktop.js, which plays the part of
// the iPhone app's native side for the shared screens.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbitDesktop', {
  library: () => ipcRenderer.sendSync('orbit:library'),
  info: () => ipcRenderer.sendSync('orbit:info'),
  save: s => ipcRenderer.send('orbit:save', String(s)),
  ytm: (cmd, a, b) => ipcRenderer.send('orbit:ytm', String(cmd), a, b),
  onYtmState: cb => ipcRenderer.on('orbit:ytmState', (_e, s) => cb(s)),
  onMusic: cb => ipcRenderer.on('orbit:ytmMusic', (_e, m) => cb(m)),   // what the hidden page hears in a song
  lyricTimes: (id, lines) => ipcRenderer.invoke('orbit:lyricTimes', String(id), lines),   // the exact time of every syllable (lyric-times.js)
  onLyricTimes: cb => ipcRenderer.on('orbit:lyricTimes', (_e, m) => cb(m)),
  songScore: id => ipcRenderer.invoke('orbit:songScore', String(id)),   // the beat, the singer and the drums of a song (song-score.js)
  artist: (kind, o) => ipcRenderer.invoke('orbit:artist', String(kind), o),   // the moving picture for an artist page (artists.js)
  onSongScore: cb => ipcRenderer.on('orbit:songScore', (_e, m) => cb(m)),
  wordSync: on => ipcRenderer.invoke('orbit:wordSync', !!on),
  onYtmRemote: cb => ipcRenderer.on('orbit:ytmRemote', (_e, r) => cb(r)),
  showYtm: () => ipcRenderer.invoke('orbit:showYtm'),
  pairing: () => ipcRenderer.invoke('orbit:pairing'),
  pairingAction: (action, on) => ipcRenderer.invoke('orbit:pairingAction', String(action), !!on),
  onPairing: cb => ipcRenderer.on('orbit:pairingChanged', (_e, p) => cb(p)),
  onLibraryChanged: cb => ipcRenderer.on('orbit:libraryChanged', () => cb()),   // the phone just synced a change
  deleted: (action, n) => ipcRenderer.invoke('orbit:deleted', String(action || 'list'), +n || 0),   // playlists kept after deleting: list, restore, keep (days)
  open: url => ipcRenderer.invoke('orbit:open', String(url)),
  copy: text => ipcRenderer.invoke('orbit:copy', String(text)),
  savePng: (dataUrl, name) => ipcRenderer.invoke('orbit:savePng', String(dataUrl), String(name || '')),
  pickImage: () => ipcRenderer.invoke('orbit:pickImage'),
  titleBar: (color, symbol) => ipcRenderer.send('orbit:titleBar', String(color), String(symbol)),
  onAwake: cb => ipcRenderer.on('orbit:awake', (_e, on) => cb(!!on)),   // false while the window is minimised or in the tray
  // the miniplayer (preload-pip.js, web/pip.html): open or close it, send it the song, hear its buttons
  pip: open => ipcRenderer.send('orbit:pip', !!open),
  pipState: s => ipcRenderer.send('orbit:pipState', s),
  nowPlaying: s => ipcRenderer.send('orbit:nowPlaying', s),   // for the buttons on Orbit's taskbar picture (taskbar.js), which answer as onPipCmd
  onPipCmd: cb => ipcRenderer.on('orbit:pipCmd', (_e, c) => cb(String(c))),
  onPipClosed: cb => ipcRenderer.on('orbit:pipClosed', () => cb()),
});
