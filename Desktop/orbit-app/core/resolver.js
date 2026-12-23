// Turns a catalogue track into a playable stream: cache -> remembered match -> provider -> verified failover.
const { rankCandidates, pickOfficial, verifyResolved, CONFIDENT } = require('./matcher');
const { providerFor } = require('./providers');

const now = () => Math.floor(Date.now() / 1000);

class Resolver {
  // store: {getMatch, saveMatch, badMatches, getStream, saveStream} (see main/db.js)
  // matching: {confident, acceptable, lengthToleranceSec, maxAlternatives} from app.config.js (defaults if omitted)
  constructor({ providers, store, emit = () => {}, matching = {} }) {
    Object.assign(this, { providers, store, emit });
    this.m = { confident: CONFIDENT, acceptable: undefined, lengthToleranceSec: undefined, maxAlternatives: 3, ...matching };
    this.cache = new Map();     // track.id -> stream
    this.inflight = new Map();  // track.id -> Promise<stream>
    this.tracks = new Map();    // track.id -> track metadata (registered by the UI)
  }

  register(track) { if (track && track.id) this.tracks.set(track.id, track); return track; }

  fresh(s) { return s && s.expire - now() > 300; }

  get(id) {
    const hit = this.cache.get(id);
    if (this.fresh(hit)) return Promise.resolve(hit);
    if (this.inflight.has(id)) return this.inflight.get(id);
    const p = this._resolve(id).finally(() => this.inflight.delete(id));
    this.inflight.set(id, p);
    return p;
  }

  async refresh(id) { this.cache.delete(id); this.store.dropStream(id); return this.get(id); }

  async _resolve(id) {
    const track = this.tracks.get(id);
    if (!track) throw Object.assign(new Error('unknown track'), { code: 'unavailable' });
    const persisted = this.store.getStream(id);
    if (this.fresh(persisted)) { this.cache.set(id, persisted); this.emit('resolve', { id, cached: 'disk', ms: 0, recording: persisted.recording }); return persisted; }

    const provider = providerFor(this.providers, track);
    const attempts = [];
    const t0 = Date.now();
    const remembered = this.store.getMatch(id);
    const bad = new Set(this.store.badMatches(id));

    // 0) a music video may have skits/talking in it: prefer the official audio of the same song when one exists.
    //    Its length is checked against its own catalogue length, not the (possibly padded) video's.
    let official = null, want = track;
    if (track.kind === 'video' && !remembered && provider.official) {
      try { official = pickOfficial(track, await provider.official(track), bad); } catch { /* no lookup: play the video itself */ }
      if (official) want = { ...track, duration: official.duration };
    }

    // 1) the catalogue's own recording (unless the user flagged it), or a previously verified substitute
    const primaryId = official ? official.id : remembered ? remembered.recording : (bad.has(id) ? null : id);
    if (primaryId) {
      try {
        const s = primaryId === id ? await provider.resolve(track) : await provider.resolveAlternative(primaryId);
        const v = verifyResolved(want, s.duration, this.m.lengthToleranceSec);
        attempts.push({ recording: primaryId, ok: v.ok, ms: s.ms, delta: v.delta });
        if (v.ok) return this._done(id, { ...s, recording: primaryId, provider: provider.name, confidence: remembered ? remembered.confidence : 1, kind: official ? 'official' : remembered ? 'substitute' : 'catalogue' }, attempts, t0);
        this.emit('warn', { id, msg: `resolved length differs by ${v.delta}s; looking for the original recording` });
      } catch (e) {
        attempts.push({ recording: primaryId, ok: false, error: e.code || e.message });
        if (!provider.alternatives) throw this._fail(id, e, attempts);
      }
    }

    // 2) failover: alternative uploads, accepted only if they verifiably match length/title/artist
    if (!provider.alternatives) throw this._fail(id, new Error('no alternatives'), attempts);
    const ranked = rankCandidates(track, await provider.alternatives(track), new Set([...bad, id]), this.m.acceptable);
    for (const c of ranked.slice(0, this.m.maxAlternatives)) {
      try {
        const s = await provider.resolveAlternative(c.id);
        const v = verifyResolved(track, s.duration, this.m.lengthToleranceSec);
        attempts.push({ recording: c.id, ok: v.ok, score: c.match.score, ms: s.ms, delta: v.delta });
        if (!v.ok) continue;
        this.store.saveMatch(id, c.id, c.match.score, provider.name);
        return this._done(id, { ...s, recording: c.id, provider: provider.name, confidence: c.match.score,
          kind: c.match.score >= this.m.confident ? 'substitute' : 'uncertain', candidateTitle: c.title }, attempts, t0);
      } catch (e) { attempts.push({ recording: c.id, ok: false, error: e.code || e.message }); }
    }
    throw this._fail(id, Object.assign(new Error('no verified recording found'), { code: 'unavailable' }), attempts);
  }

  _done(id, s, attempts, t0) {
    this.cache.set(id, s);
    this.store.saveStream(id, s);
    this.emit('resolve', { id, ms: Date.now() - t0, attempts, recording: s.recording, kind: s.kind, confidence: s.confidence, codec: s.codec, abr: s.abr, provider: s.provider });
    return s;
  }

  _fail(id, e, attempts) {
    this.emit('resolve-failed', { id, error: e.message, attempts });
    return Object.assign(e, { attempts });
  }

  // User says "wrong song": never use this recording for this track again.
  async reportWrong(id) {
    const s = this.cache.get(id) || this.store.getStream(id);
    if (s) this.store.addBad(id, s.recording);
    this.store.dropMatch(id);
    return this.refresh(id);
  }
}

module.exports = { Resolver };
