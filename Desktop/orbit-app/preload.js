// Bridge between the sandboxed UI and the main process. Exposes window.app:
//   app.call(name, ...args)  -> functions listed in main/api.js
//   app.onDiag(cb)           -> diagnostics events
//   app.config               -> app.config.js (read once, synchronously, before any UI script runs)
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('app', {
  call: (name, ...args) => ipcRenderer.invoke('call', name, args),
  onDiag: cb => ipcRenderer.on('diag', (_e, d) => cb(d)),
  config: ipcRenderer.sendSync('config'),
});

// Dev aid (APP_OFFLINE=1): make the page believe it is offline, before any page script runs.
if (ipcRenderer.sendSync('devflags').offline) webFrame.executeJavaScript("Object.defineProperty(Navigator.prototype, 'onLine', { get() { return false; } })");
