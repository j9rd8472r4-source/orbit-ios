// The miniplayer window's bridge (desktop/shell.js openPip, web/pip.js): the song from the Orbit window, and the
// miniplayer's buttons and drag back to it.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbitPip', {
  cmd: c => ipcRenderer.send('orbit:pipCmd', String(c)),
  drag: what => ipcRenderer.send('orbit:pipDrag', String(what)),   // move or size, then go (the pointer moved), then end
  onState: cb => ipcRenderer.on('orbit:pipState', (_e, s) => cb(s)),
});
