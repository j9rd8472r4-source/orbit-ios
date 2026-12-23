// Music source registry + the contract every provider implements.
//
// ADDING A SOURCE: create core/providers/<name>.js exporting a factory that returns an object with:
//   name        string, also stored as track.source on its search results
//   hosts       RegExp[] of hostnames its stream URLs may use (the proxy refuses anything else)
//   search(q)   -> Track[]   Track = {id, title, artists:[{name,id?}], album?, albumId?, duration, art, source}
//   resolve(t)  -> Stream    Stream = {url, headers, mime, size?, expire, availableAt?, codec, abr, duration, ms,
//                                     mode: 'chunked' (range-param CDN, needs size) | 'passthrough' (plain HTTP)}
//   official(t)   -> Track[]  (optional: catalogue songs matching a music-video track; the resolver plays the official audio instead)
//   alternatives(t) -> Candidate[]  (optional: other uploads of the same song, for failover)
//   resolveAlternative(id) -> Stream (optional, with alternatives)
// then add it to createProviders() below. Errors should be SourceError with .code:
//   'unavailable' (permanent for this recording) | 'resolve_failed' | 'timeout' | 'network'.

const { SourceError } = require('./errors');
const { ytmusicProvider } = require('./ytmusic');
const { audiusProvider } = require('./audius');

// aac: the iPhone app's set (AAC streams; Audius is already MP3).
function createProviders({ worker, config, aac = false }) {
  return { ytmusic: ytmusicProvider(worker, { aac }), audius: audiusProvider({ appName: `${config.id}-personal` }) };
}

// Which provider owns a track (tracks remember their source; old ones default to ytmusic).
function providerFor(providers, track) {
  return providers[track.source] || providers.ytmusic;
}

// Every stream host any provider may use, for the proxy's allow-list.
function allowedHosts(providers) {
  return Object.values(providers).flatMap(p => p.hosts || []);
}

module.exports = { createProviders, providerFor, allowedHosts, SourceError, ytmusicProvider, audiusProvider };
