// YouTube Music: catalogue via ytmusicapi, streams via yt-dlp — both run in the Python worker (worker/).
const { SourceError } = require('./errors');

// aac: streams for the iPhone app (AAC/m4a only; the desktop prefers Opus).
function ytmusicProvider(worker, { aac = false } = {}) {
  const fmt = aac ? { aac: true } : {};
  return {
    name: 'ytmusic',
    hosts: [/\.googlevideo\.com$/],
    formats: aac ? ['aac/m4a'] : ['opus/webm', 'aac/m4a'],
    search: q => worker.call('search', { q }, 15000),
    async resolve(track) {
      try {
        const s = await worker.call('resolve', { id: track.id, ...fmt }, 20000);
        return { ...s, mode: 'chunked' };
      } catch (e) { throw new SourceError(e.message, e.code || 'resolve_failed'); }
    },
    // Song-catalogue entries for the same title + artist (the resolver picks the official audio of a music video from these).
    official: track => worker.call('search', { q: `${(track.artists || []).map(a => a.name).join(' ')} ${track.title}` }, 15000),
    alternatives: track => worker.call('candidates', {
      title: track.title, artist: (track.artists || []).map(a => a.name).join(' '),
    }, 15000),
    resolveAlternative: async id => ({ ...(await worker.call('resolve', { id, ...fmt }, 20000)), mode: 'chunked' }),
  };
}

module.exports = { ytmusicProvider };
