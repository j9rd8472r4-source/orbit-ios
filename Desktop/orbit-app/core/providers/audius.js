// Audius: a public, free, artist-uploaded catalogue with an open API. Fully permitted; independent-music coverage.
const { SourceError } = require('./errors');

const API = 'https://api.audius.co/v1';

// appName: identifies this app to Audius (their API asks for one); derived from app.config.js id.
function audiusProvider({ appName = 'personal-player' } = {}) {
  const APP = encodeURIComponent(appName);
  async function get(path) {
    const r = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}app_name=${APP}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new SourceError(`audius ${r.status}`, r.status === 404 ? 'unavailable' : 'network');
    return (await r.json()).data;
  }
  const art = t => t.artwork && (t.artwork['480x480'] || t.artwork['150x150']);
  return {
    name: 'audius',
    hosts: [/(^|\.)audius\.co$/, /\.audius\.(co|org)$/],
    formats: ['mp3'],
    async search(q) {
      const data = await get(`/tracks/search?query=${encodeURIComponent(q)}&limit=10`);
      return (data || []).filter(t => t.is_streamable !== false).map(t => ({
        id: `audius:${t.id}`, title: t.title, artists: [{ name: t.user && t.user.name }], album: null,
        duration: t.duration, art: art(t), kind: 'official', source: 'audius',
      }));
    },
    async resolve(track) {
      const id = track.id.replace(/^audius:/, '');
      if (!/^[A-Za-z0-9]+$/.test(id)) throw new SourceError('bad id', 'unavailable');
      return { url: `${API}/tracks/${id}/stream?app_name=${APP}`, headers: {}, mime: 'audio/mpeg', mode: 'passthrough',
        expire: Math.floor(Date.now() / 1000) + 3600, codec: 'mp3', abr: 320, duration: track.duration, ms: 0 };
    },
  };
}

module.exports = { audiusProvider };
