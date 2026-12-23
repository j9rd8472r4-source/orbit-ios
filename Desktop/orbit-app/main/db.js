// Local library: SQLite via Node's built-in node:sqlite (no native modules to compile).
// The library stores full track metadata, so it survives any source going away.
const { DatabaseSync } = require('node:sqlite');
const { computeStats } = require('../core/stats');

// Preferences that are never written to a backup file (the iPhone pairing code: anyone holding the file could use the link).
const SECRET_PREFS = new Set(['phoneCode']);

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS tracks (id TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS likes (track_id TEXT PRIMARY KEY, added_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS playlist_tracks (playlist_id INTEGER NOT NULL, pos REAL NOT NULL, track_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS history (track_id TEXT NOT NULL, played_at INTEGER NOT NULL, startup_ms INTEGER, listened_ms INTEGER);
CREATE TABLE IF NOT EXISTS searches (q TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS prefs (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS matches (track_id TEXT PRIMARY KEY, recording TEXT NOT NULL, confidence REAL, provider TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS bad_matches (track_id TEXT NOT NULL, recording TEXT NOT NULL, PRIMARY KEY (track_id, recording));
CREATE TABLE IF NOT EXISTS streams (track_id TEXT PRIMARY KEY, json TEXT NOT NULL, expire INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS deleted_playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, cover TEXT, created_at INTEGER NOT NULL, tracks TEXT NOT NULL, source TEXT, deleted_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sync_ops (op_id TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);
`;

// What a playlist cover may be: a JPEG data URL (under 400 KB, as the phone keeps them) or an https picture.
const okCover = c => typeof c === 'string' && ((c.length < 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(c)) || (c.length < 2000 && /^https:\/\/[^\s"'<>]+$/.test(c)));
// The cover's fingerprint, the same function as web/local.js coverHash (FNV-1a over the text, and its length); '' = none.
const coverHash = c => { if (!c) return ''; let h = 0x811c9dc5; for (let i = 0; i < c.length; i++) { h ^= c.charCodeAt(i); h = Math.imul(h, 16777619); } return `${(h >>> 0).toString(36)}.${c.length}`; };

const DAY = 86400e3, RENAME_WINDOW = 10 * 60e3;

function openDb(file, { keepDays = 30 } = {}) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  // Older libraries have no listened_ms (how long a play really lasted): add it in place, nothing is lost.
  if (!db.prepare('PRAGMA table_info(history)').all().some(c => c.name === 'listened_ms')) db.exec('ALTER TABLE history ADD COLUMN listened_ms INTEGER');
  // Which device played it ('iphone' for the phone app; NULL = this PC). Added in place; older plays count as PC.
  if (!db.prepare('PRAGMA table_info(history)').all().some(c => c.name === 'device')) db.exec('ALTER TABLE history ADD COLUMN device TEXT');
  // A play's id from the device that made it (the iPhone's "<device>:<n>"): sending the same play twice adds it once.
  if (!db.prepare('PRAGMA table_info(history)').all().some(c => c.name === 'play_id')) db.exec('ALTER TABLE history ADD COLUMN play_id TEXT');
  // A playlist's own cover (a 600 px JPEG data URL or an https picture; NULL = made from its songs), synced with the phone.
  if (!db.prepare('PRAGMA table_info(playlists)').all().some(c => c.name === 'cover')) db.exec('ALTER TABLE playlists ADD COLUMN cover TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS history_play_id ON history (play_id) WHERE play_id IS NOT NULL');
  const q = sql => db.prepare(sql);
  const now = () => Date.now();
  const parse = r => r && JSON.parse(r.json);
  const tx = fn => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  const saveTrack = t => q('INSERT INTO tracks (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json').run(t.id, JSON.stringify(t));
  const tracksFor = (sql, ...args) => q(sql).all(...args).map(parse);

  // --- deleted playlists: a whole copy (songs, order, cover) stays on this PC until its time is up, whichever device
  // deleted it. No phone call reads this, so the phone never sees that a copy exists.
  const keepFor = () => { const r = q("SELECT value FROM prefs WHERE key = 'deletedKeepDays'").get(), n = r ? +JSON.parse(r.value) : keepDays; return n > 0 ? n : keepDays; };
  const purgeDeleted = () => q('DELETE FROM deleted_playlists WHERE expires_at <= ?').run(now());
  function removeList(id, source) {
    const p = q('SELECT * FROM playlists WHERE id = ?').get(id);
    if (p) {
      const at = now();
      q('INSERT INTO deleted_playlists (name, cover, created_at, tracks, source, deleted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(p.name, p.cover ?? null, p.created_at, JSON.stringify(api.playlist(id).tracks), source ?? null, at, at + keepFor() * DAY);
    }
    q('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(id);
    q('DELETE FROM playlists WHERE id = ?').run(id);
  }
  // Sync matches playlists by name, so a rename arrives as "delete the old name, make the new one" with the same songs.
  // That is not a deletion: its copy is dropped. (The songs can arrive in a later batch, so this looks back a few minutes.)
  function dropRenamed() {
    const since = now() - RENAME_WINDOW, gone = q("SELECT id, tracks FROM deleted_playlists WHERE deleted_at > ? AND tracks <> '[]'").all(since);
    if (!gone.length) return;
    const key = ts => ts.map(t => t.id).sort().join();
    const fresh = new Set(q('SELECT id FROM playlists WHERE created_at > ?').all(since).map(p => key(api.playlist(p.id).tracks)));
    for (const g of gone) if (fresh.has(key(JSON.parse(g.tracks)))) q('DELETE FROM deleted_playlists WHERE id = ?').run(g.id);
  }

  const api = {
    // --- library
    likes: () => tracksFor('SELECT t.json FROM likes l JOIN tracks t ON t.id = l.track_id ORDER BY l.added_at DESC'),
    likedIds: () => q('SELECT track_id FROM likes').all().map(r => r.track_id),
    // Liked or not, as asked (sending it twice changes nothing, unlike a toggle).
    setLiked(t, on) {
      saveTrack(t);
      if (on) q('INSERT OR IGNORE INTO likes VALUES (?, ?)').run(t.id, now()); else q('DELETE FROM likes WHERE track_id = ?').run(t.id);
      return !!on;
    },
    toggleLike(t) {
      saveTrack(t);
      if (q('SELECT 1 FROM likes WHERE track_id = ?').get(t.id)) { q('DELETE FROM likes WHERE track_id = ?').run(t.id); return false; }
      q('INSERT INTO likes VALUES (?, ?)').run(t.id, now()); return true;
    },
    playlists: () => q(`SELECT p.id, p.name, COUNT(pt.track_id) AS count FROM playlists p LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id GROUP BY p.id ORDER BY p.created_at`).all(),
    createPlaylist: name => Number(q('INSERT INTO playlists (name, created_at) VALUES (?, ?)').run(String(name).slice(0, 100) || 'New playlist', now()).lastInsertRowid),
    renamePlaylist: (id, name) => q('UPDATE playlists SET name = ? WHERE id = ?').run(String(name).slice(0, 100), id),
    deletePlaylist: (id, source = 'desktop') => tx(() => removeList(id, source)),
    deletedPlaylists() {
      purgeDeleted();
      return { keepDays: keepFor(), lists: q('SELECT * FROM deleted_playlists ORDER BY deleted_at DESC, id DESC').all().map(r => {
        const ts = JSON.parse(r.tracks);
        return { id: r.id, name: r.name, count: ts.length, art: r.cover || (ts.find(t => t.art) || {}).art || null, source: r.source, deletedAt: r.deleted_at, expiresAt: r.expires_at };
      }) };
    },
    // Puts it back as it was, for every linked device (they pick it up at their next sync). If its name has been used
    // again since, it comes back as "<name> (restored)", because sync would otherwise mix the two.
    restorePlaylist: id => tx(() => {
      const r = q('SELECT * FROM deleted_playlists WHERE id = ? AND expires_at > ?').get(+id, now());
      if (!r) return null;
      const taken = n => !!q('SELECT 1 FROM playlists WHERE name = ?').get(n);
      let name = r.name;
      for (let n = 1; taken(name); n++) { const end = n > 1 ? ` (restored ${n})` : ' (restored)'; name = r.name.slice(0, 100 - end.length) + end; }
      const list = Number(q('INSERT INTO playlists (name, created_at, cover) VALUES (?, ?, ?)').run(name, r.created_at, r.cover ?? null).lastInsertRowid);
      JSON.parse(r.tracks).forEach((t, i) => { saveTrack(t); q('INSERT INTO playlist_tracks VALUES (?, ?, ?)').run(list, i + 1, t.id); });
      q('DELETE FROM deleted_playlists WHERE id = ?').run(r.id);
      return { id: list, name };
    }),
    setKeepDays: n => api.setPref('deletedKeepDays', Math.min(365, Math.max(1, Math.round(+n) || keepDays))),   // for playlists deleted from now on
    playlist: id => ({ ...q('SELECT id, name FROM playlists WHERE id = ?').get(id),
      tracks: tracksFor('SELECT t.json FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ? ORDER BY pt.pos', id) }),
    addToPlaylist: (id, t) => tx(() => {
      saveTrack(t);
      const max = q('SELECT COALESCE(MAX(pos), 0) AS m FROM playlist_tracks WHERE playlist_id = ?').get(id).m;
      q('INSERT INTO playlist_tracks VALUES (?, ?, ?)').run(id, max + 1, t.id);
    }),
    playlistCover: id => (q('SELECT cover FROM playlists WHERE id = ?').get(id) || {}).cover || null,
    setPlaylistCover: (id, cover) => q('UPDATE playlists SET cover = ? WHERE id = ?').run(okCover(cover) ? cover : null, id),
    removeFromPlaylist: (id, trackId) => q('DELETE FROM playlist_tracks WHERE rowid = (SELECT rowid FROM playlist_tracks WHERE playlist_id = ? AND track_id = ? LIMIT 1)').run(id, trackId),

    getTrack: id => parse(q('SELECT json FROM tracks WHERE id = ?').get(String(id))),
    rememberTrack: t => saveTrack(t),

    // --- history and searches
    // Returns the history row id; the player later reports how long the play lasted with setListened(id, ms).
    // playId (optional): the play's own id; a play already here is not added again (its row id is returned).
    addHistory: (t, ms, at = now(), device = null, playId = null) => {
      if (playId) { const had = q('SELECT rowid FROM history WHERE play_id = ?').get(String(playId)); if (had) return Number(had.rowid); }
      saveTrack(t);
      return Number(q('INSERT INTO history (track_id, played_at, startup_ms, device, play_id) VALUES (?, ?, ?, ?, ?)').run(t.id, at, ms ?? null, device, playId ? String(playId) : null).lastInsertRowid);
    },
    setListened: (id, ms) => q('UPDATE history SET listened_ms = ? WHERE rowid = ?').run(Math.max(0, Math.round(+ms) || 0), +id),

    // Listening stats (core/stats.js does the maths, shared with the iPhone app).
    stats(days = null, nowMs = now()) {
      const all = q('SELECT h.played_at AS at, h.listened_ms AS listened, h.startup_ms AS startup, h.device AS device, t.json FROM history h JOIN tracks t ON t.id = h.track_id ORDER BY h.played_at, h.rowid').all()
        .map(r => ({ ...r, t: JSON.parse(r.json) }));
      return computeStats(all, q('SELECT added_at FROM likes').all().map(r => r.added_at), days, nowMs);
    },
    // Plays after `ms`, oldest first, with their tracks (the iPhone app's sync).
    historySince: (ms, limit = 10000) => q('SELECT h.played_at AS at, h.listened_ms AS listened, h.startup_ms AS startup, h.device AS device, t.json FROM history h JOIN tracks t ON t.id = h.track_id WHERE h.played_at > ? ORDER BY h.played_at LIMIT ?').all(ms, limit)
      .map(r => ({ at: r.at, listened: r.listened, startup: r.startup, device: r.device, t: JSON.parse(r.json) })),
    // Plays after a cursor { at, id }: oldest first, ties on the same millisecond kept apart by row id (a cursor of time
    // alone skipped the second of two plays in one millisecond). Each row carries its id, for the next cursor.
    historyPage(cursor, limit = 500) {
      const c = cursor || {}, at = Number.isFinite(+c.at) ? +c.at : 0, id = Number.isFinite(+c.id) ? +c.id : 0;
      return q('SELECT h.rowid AS id, h.played_at AS at, h.listened_ms AS listened, h.startup_ms AS startup, h.device AS device, t.json FROM history h JOIN tracks t ON t.id = h.track_id WHERE h.played_at > ? OR (h.played_at = ? AND h.rowid > ?) ORDER BY h.played_at, h.rowid LIMIT ?')
        .all(at, at, id, limit).map(r => ({ id: r.id, at: r.at, listened: r.listened, startup: r.startup, device: r.device, t: JSON.parse(r.json) }));
    },

    // --- iPhone sync v3: everything the phone compares against in one answer, and all its changes in one request.
    syncSnapshot(cursor, limit = 500) {
      const history = api.historyPage(cursor, limit + 1);
      // coverHash, not the picture: a phone fetches a cover (playlistCover) only when it changed
      return { likes: api.likes(), playlists: api.playlists().map(p => ({ id: p.id, name: p.name, tracks: api.playlist(p.id).tracks, coverHash: coverHash(api.playlistCover(p.id)) })),
        history: history.slice(0, limit), more: history.length > limit };
    },
    // ops: [{ opId, op, ... }] (shapes checked by main/phone-server.js cleanOp). In one transaction; an op already applied
    // (its id is remembered for 60 days) returns its first result instead of running again, so a lost answer can be
    // retried safely. A playlist made earlier in the same batch is named by its ref ("new:<opId>").
    syncApply(ops, device = 'iphone') {
      // "new:<opId>" can also name a playlist made in an earlier batch (the phone sends 100 changes per request)
      const made = opId => { const r = q('SELECT result FROM sync_ops WHERE op_id = ?').get(opId); return r ? JSON.parse(r.result).id : undefined; };
      const refs = new Map(), list = id => (typeof id === 'string' && id.startsWith('new:') ? (refs.get(id) ?? made(id.slice(4))) : +id);
      const out = tx(() => ops.map(o => {
        const seen = q('SELECT result FROM sync_ops WHERE op_id = ?').get(o.opId);
        if (seen) { const r = JSON.parse(seen.result); if (o.op === 'plCreate') refs.set(`new:${o.opId}`, r.id); return r; }
        let r = { ok: true };
        if (o.op === 'play') { const id = api.addHistory(o.t, o.startup, o.at, o.device === 'desktop' ? 'desktop' : device, o.playId); if (o.listened != null) api.setListened(id, o.listened); r = { ok: true, id }; }
        else if (o.op === 'like') api.setLiked(o.t, o.on);
        else if (o.op === 'plCreate') { const id = api.createPlaylist(o.name); refs.set(`new:${o.opId}`, id); r = { ok: true, id }; }
        else if (o.op === 'plDelete') { const id = list(o.id); if (id) removeList(id, device); }
        else if (o.op === 'plAdd') { const id = list(o.id); if (id) { saveTrack(o.t); const max = q('SELECT COALESCE(MAX(pos), 0) AS m FROM playlist_tracks WHERE playlist_id = ?').get(id).m; q('INSERT INTO playlist_tracks VALUES (?, ?, ?)').run(id, max + 1, o.t.id); } else r = { ok: false, error: 'no such playlist' }; }
        else if (o.op === 'plCover') { const id = list(o.id); if (id) api.setPlaylistCover(id, o.cover); else r = { ok: false, error: 'no such playlist' }; }
        else if (o.op === 'plRemove') { const id = list(o.id); if (id) api.removeFromPlaylist(id, o.trackId); }
        else r = { ok: false, error: 'unknown op' };
        q('INSERT INTO sync_ops VALUES (?, ?, ?)').run(o.opId, JSON.stringify(r), now());
        return r;
      }));
      if (ops.some(o => /^pl(Create|Add|Delete)$/.test(o.op))) tx(dropRenamed);
      q('DELETE FROM sync_ops WHERE at < ?').run(now() - 60 * 86400e3);
      return out;
    },
    recent: (n = 20) => tracksFor('SELECT t.json FROM (SELECT track_id, MAX(played_at) m FROM history GROUP BY track_id ORDER BY m DESC LIMIT ?) h JOIN tracks t ON t.id = h.track_id ORDER BY h.m DESC', n),
    addSearch: s => { s = String(s).trim().slice(0, 200); if (s) q('INSERT INTO searches VALUES (?, ?) ON CONFLICT(q) DO UPDATE SET at = excluded.at').run(s, now()); },
    searches: () => q('SELECT q FROM searches ORDER BY at DESC LIMIT 10').all().map(r => r.q),
    removeSearch: s => q('DELETE FROM searches WHERE q = ?').run(String(s)),
    clearSearches: () => q('DELETE FROM searches').run(),

    // --- taste: the artists the user listens to most (plays count 1, likes count 3), each with a song to seed a mix from
    tasteArtists(n = 8) {
      const rows = [
        ...q('SELECT t.json, 1 AS w FROM history h JOIN tracks t ON t.id = h.track_id ORDER BY h.played_at DESC, h.rowid DESC LIMIT 800').all(),
        ...q('SELECT t.json, 3 AS w FROM likes l JOIN tracks t ON t.id = l.track_id').all(),
      ];
      const by = new Map();
      for (const r of rows) {
        const t = JSON.parse(r.json), a = (t.artists || [])[0];
        if (!a || !a.name) continue;
        const k = a.id || a.name, e = by.get(k) || { id: a.id || null, name: a.name, weight: 0, track: t }; // first seen = most recent play
        e.weight += r.w; by.set(k, e);
      }
      return [...by.values()].sort((x, y) => y.weight - x.weight).slice(0, n);
    },

    // --- library sidebar: artists and albums you've played or liked
    libraryArtists: (n = 40) => api.tasteArtists(n).filter(a => a.id).map(a => ({ id: a.id, name: a.name, art: a.track.art })),
    libraryAlbums(n = 40) {
      const rows = [...q('SELECT t.json FROM history h JOIN tracks t ON t.id = h.track_id ORDER BY h.played_at DESC, h.rowid DESC LIMIT 800').all(),
        ...q('SELECT t.json FROM likes l JOIN tracks t ON t.id = l.track_id').all()];
      const by = new Map();
      for (const r of rows) {
        const t = JSON.parse(r.json);
        if (t.albumId && !by.has(t.albumId)) by.set(t.albumId, { id: t.albumId, title: t.album || 'Album', artist: ((t.artists || [])[0] || {}).name || '', art: t.art });
      }
      return [...by.values()].slice(0, n);
    },

    // --- small JSON cache (home feed): stale data shows instantly while fresh data loads
    getCache: key => { const r = q('SELECT json, at FROM cache WHERE key = ?').get(key); return r ? { data: JSON.parse(r.json), at: r.at } : null; },
    setCache: (key, data) => q('INSERT OR REPLACE INTO cache VALUES (?, ?, ?)').run(key, JSON.stringify(data), now()),

    // --- preferences
    prefs: () => Object.fromEntries(q('SELECT key, value FROM prefs').all().map(r => [r.key, JSON.parse(r.value)])),
    setPref: (k, v) => q('INSERT INTO prefs VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(String(k), JSON.stringify(v)),

    // --- recording matches (resolver store)
    getMatch: id => q('SELECT recording, confidence FROM matches WHERE track_id = ?').get(id),
    saveMatch: (id, rec, conf, prov) => q('INSERT OR REPLACE INTO matches VALUES (?, ?, ?, ?, ?)').run(id, rec, conf, prov, now()),
    dropMatch: id => q('DELETE FROM matches WHERE track_id = ?').run(id),
    badMatches: id => q('SELECT recording FROM bad_matches WHERE track_id = ?').all(id).map(r => r.recording),
    addBad: (id, rec) => q('INSERT OR IGNORE INTO bad_matches VALUES (?, ?)').run(id, rec),
    getStream: id => parse(q('SELECT json FROM streams WHERE track_id = ? AND expire > ?').get(id, Math.floor(now() / 1000))),
    saveStream: (id, s) => q('INSERT OR REPLACE INTO streams VALUES (?, ?, ?)').run(id, JSON.stringify(s), s.expire),
    dropStream: id => q('DELETE FROM streams WHERE track_id = ?').run(id),

    // --- backup: everything that belongs to the user (no cached stream URLs, and no pairing secrets: a backup file is shared easily)

    exportAll: () => ({
      version: 1, exportedAt: new Date().toISOString(),
      tracks: q('SELECT json FROM tracks').all().map(parse),
      likes: q('SELECT * FROM likes').all(), playlists: q('SELECT * FROM playlists').all(),
      playlistTracks: q('SELECT * FROM playlist_tracks').all(), history: q('SELECT * FROM history').all(),
      prefs: q('SELECT * FROM prefs').all().filter(p => !SECRET_PREFS.has(p.key)), matches: q('SELECT * FROM matches').all(), badMatches: q('SELECT * FROM bad_matches').all(),
    }),
    importAll: data => tx(() => {
      if (!data || data.version !== 1) throw new Error('not a backup file from this app');
      for (const t of data.tracks || []) if (t && typeof t.id === 'string') saveTrack(t);
      for (const l of data.likes || []) q('INSERT OR IGNORE INTO likes VALUES (?, ?)').run(String(l.track_id), Number(l.added_at));
      const ids = new Map();
      for (const p of data.playlists || []) { ids.set(p.id, api.createPlaylist(p.name)); if (p.cover) api.setPlaylistCover(ids.get(p.id), p.cover); }
      for (const pt of data.playlistTracks || []) if (ids.has(pt.playlist_id)) q('INSERT INTO playlist_tracks VALUES (?, ?, ?)').run(ids.get(pt.playlist_id), Number(pt.pos), String(pt.track_id));
      for (const m of data.badMatches || []) api.addBad(String(m.track_id), String(m.recording));
      // listening history (so stats survive a restore); a play already present (same song, same moment) is not added twice
      for (const h of data.history || []) {
        if (typeof h.track_id !== 'string' || !Number.isFinite(+h.played_at)) continue;
        if (q('SELECT 1 FROM history WHERE track_id = ? AND played_at = ?').get(h.track_id, +h.played_at)) continue;
        q('INSERT INTO history (track_id, played_at, startup_ms, listened_ms, device) VALUES (?, ?, ?, ?, ?)').run(h.track_id, +h.played_at, h.startup_ms ?? null, h.listened_ms ?? null, h.device === 'iphone' || h.device === 'desktop' ? h.device : null);
      }
    }),
    close: () => db.close(),
  };
  purgeDeleted();
  return api;
}

module.exports = { openDb, coverHash };
