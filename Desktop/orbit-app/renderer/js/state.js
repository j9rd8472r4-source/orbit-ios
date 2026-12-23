'use strict';
// Shared app state (queue, playback, library cache, diagnostics counters).

const S = {
  queue: [], index: -1, manualEnd: -1, original: null, shuffle: false, repeat: 'off',
  liked: new Set(), view: null, history: [], prefs: {},
  play: null, // {track, clickAt, startupMs, waits, resolved}
  diag: { log: [], fallbacks: 0, interruptions: 0, lastResolve: null },
};
const current = () => S.queue[S.index];
// A user-toggleable feature: the user's saved choice if any, else the default in app.config.js `features`.
const feature = k => (S.prefs[k] ?? CONFIG.features[k]) !== false;
