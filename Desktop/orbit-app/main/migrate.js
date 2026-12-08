// When the app is renamed its `id` changes, and with it the data folder (%APPDATA%\<id>) and the database file (<id>.db).
// This moves the old ones to the new names the first time the renamed app starts, so the library (playlists, likes, history,
// settings) carries over. It never overwrites an existing new folder and never deletes anything it can't first move.
const fs = require('fs');
const path = require('path');

// Returns { moved: 'old-id' | null, error?: string }. `fsApi` is injectable for tests.
function migrateUserData({ appData, id, legacyIds = [], fsApi = fs }) {
  const target = path.join(appData, id);
  if (fsApi.existsSync(target)) return { moved: null };                    // already migrated, or a fresh install
  for (const old of legacyIds) {
    const source = path.join(appData, old);
    if (!fsApi.existsSync(source)) continue;
    try {
      fsApi.renameSync(source, target);
      // the SQLite database and its journal files are named after the id
      for (const ext of ['.db', '.db-wal', '.db-shm']) {
        const from = path.join(target, `${old}${ext}`);
        if (fsApi.existsSync(from)) fsApi.renameSync(from, path.join(target, `${id}${ext}`));
      }
      return { moved: old };
    } catch (e) {
      // e.g. the old app is still running and holds the folder: leave everything as it was; the new app starts empty this time
      return { moved: null, error: e.message };
    }
  }
  return { moved: null };
}

module.exports = { migrateUserData };
