// The miniplayer window's bridge (desktop/shell.js openPip, web/pip.js): the song from the Orbit window, and the
// miniplayer's buttons and drag back to it.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbitPip', {
  cmd: c => ipcRenderer.send('orbit:pipCmd', String(c)),
  move: (x, y) => ipcRenderer.send('orbit:pipMove', +x, +y),
  onState: cb => ipcRenderer.on('orbit:pipState', (_e, s) => cb(s)),
});
