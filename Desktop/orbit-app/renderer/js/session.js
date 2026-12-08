'use strict';
// Saves and restores the playback session (queue, position) across restarts.

function saveSession() {
  if (!S.queue.length) return;
  const from = Math.max(0, S.index - 20);
  C('setPref', 'session', { queue: S.queue.slice(from, from + 200), index: S.index - from, position: audio.currentTime || 0, shuffle: S.shuffle, repeat: S.repeat });
}
setInterval(saveSession, CONFIG.playback.sessionSaveMs);
addEventListener('beforeunload', saveSession);
