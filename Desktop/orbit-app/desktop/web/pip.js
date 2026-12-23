'use strict';
// Starts the miniplayer in its own window: mini-term.js draws it, preload-pip.js carries the song in and the buttons and drags out.
window.OrbitMini(document.getElementById('mini'), {
  onState: f => window.orbitPip.onState(s => { document.title = s && s.t ? `${s.t} \u00b7 Orbit` : 'Orbit miniplayer'; f(s); }),
  cmd: c => window.orbitPip.cmd(c),
  move: (x, y) => window.orbitPip.move(x, y),
  at: () => [window.screenX, window.screenY],
});
