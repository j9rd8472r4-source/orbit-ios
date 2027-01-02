// The hidden page that makes the artists' moving pictures (web/artist-maker.js): hands it its jobs and the port to desktop/artist-eye.js.
const { contextBridge, ipcRenderer } = require('electron');
ipcRenderer.on('maker:port', e => window.postMessage('eye', 'orbit://app', e.ports));
contextBridge.exposeInMainWorld('orbitMaker', {
  ready: () => ipcRenderer.send('maker:ready'),
  onJob: cb => ipcRenderer.on('maker:job', (_e, j) => cb(j)),
  done: (n, files, error) => ipcRenderer.send('maker:done', n, files, error),   // files: { name: bytes }
  say: s => ipcRenderer.send('maker:say', String(s).slice(0, 300)),
  calm: () => ipcRenderer.invoke('maker:calm'),   // waits while a song is starting
});
