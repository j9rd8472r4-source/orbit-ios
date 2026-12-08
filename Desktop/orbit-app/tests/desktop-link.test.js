// Orbit desktop 4.0: the desktop window syncs with orbit.db like a phone, but its plays are marked 'desktop' (so the
// phone's stats include them and the window doesn't copy its own plays back). The phone's plays stay 'iphone'.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { openDb } = require('../main/db');

const T = { id: 'abcdefghijk', title: 'Song', artists: [{ name: 'A' }], album: null, albumId: null, duration: 180, explicit: false, art: null, kind: 'official', source: 'ytmusic' };

test('desktop and phone plays keep their device; unknown devices count as the phone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-desk-'));
  const db = openDb(path.join(dir, 'x.db'));
  db.syncApply([
    { opId: 'd.1', op: 'play', playId: 'd:1', t: T, at: Date.now() - 5000, startup: 100, listened: 1000, device: 'desktop' },
    { opId: 'p.1', op: 'play', playId: 'p:1', t: T, at: Date.now() - 4000, startup: 100, listened: 1000 },
  ]);
  const rows = db.syncSnapshot(null).history.map(r => r.device);
  assert.deepStrictEqual(rows, ['desktop', 'iphone']);
  db.close();
});
