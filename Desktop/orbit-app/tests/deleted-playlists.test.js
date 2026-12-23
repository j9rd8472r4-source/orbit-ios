// node --test tests/  — deleted playlists: gone on every device, but this PC keeps a copy for a while (main/db.js), which
// Settings › Library can put back. The phone and the PC's own window are both the real local.js, over the real link.
const test = require('node:test');
const assert = require('node:assert');
const { createPhoneServer } = require('../main/phone-server');
const { same, song, T, pcSide, phoneSide } = require('./support/sides');

const DAY = 86400e3;
const names = async side => (await side.call('playlists')).map(p => p.name).sort();
const songsOf = async (side, name) => (await side.call('playlist', (await side.call('playlists')).find(p => p.name === name).id)).tracks.map(t => t.id);
// time moved on by `ms` while fn runs
async function later(ms, fn) { const real = Date.now; Date.now = () => real() + ms; try { return await fn(); } finally { Date.now = real; } }

// A PC with playlist Road, the phone, and the PC's own window on its own link (main.js does the same).
async function trio() {
  let changes = 0;
  const pc = await pcSide({ onChange: () => { changes++; } });
  const link = createPhoneServer({ api: { syncSnapshot: c => pc.db.syncSnapshot(c), syncApply: (o, d) => pc.db.syncApply(o, d), playlistCover: id => pc.db.playlistCover(id) },
    db: pc.db, engine: { phoneResolver: {} }, phoneProxy: {}, getProxyPort: () => 1, port: 0, host: '127.0.0.1', device: 'desktop' });
  const st = await link.start();
  const road = pc.db.createPlaylist('Road'); for (const n of [3, 1, 2]) pc.db.addToPlaylist(road, song(T(n)));
  const cover = 'data:image/jpeg;base64,AAAA'; pc.db.setPlaylistCover(road, cover);
  const phone = phoneSide(), win = phoneSide();
  await phone.call('linkPc', pc.host, pc.code); await win.call('linkPc', `127.0.0.1:${st.port}`, st.code);
  const drop = async (side, name) => { await side.call('deletePlaylist', (await side.call('playlists')).find(p => p.name === name).id); await side.call('syncNow'); };
  return { db: pc.db, phone, win, cover, drop, changes: () => changes, stop: async () => { await pc.phone.stop(); await link.stop(); } };
}

test('deleted on the phone: gone on the laptop too, kept there, and restored on both', async () => {
  const t = await trio();
  try {
    const before = t.changes();
    await t.drop(t.phone, 'Road');
    assert.ok(t.changes() > before, 'the window is told to sync');
    await t.win.call('syncNow');
    same(await names(t.phone), []); same(await names(t.win), []); same(t.db.playlists(), []);
    assert.ok(!JSON.stringify(t.db.syncSnapshot(null).playlists).includes('Road'), 'the phone is not told about the copy');
    const [kept] = t.db.deletedPlaylists().lists;
    same([kept.name, kept.count, kept.source, Math.round((kept.expiresAt - kept.deletedAt) / DAY)], ['Road', 3, 'iphone', 30]);

    assert.strictEqual(t.db.restorePlaylist(kept.id).name, 'Road');
    await t.win.call('syncNow'); await t.phone.call('syncNow');
    for (const side of [t.phone, t.win]) same(await songsOf(side, 'Road'), [T(3), T(1), T(2)]);
    assert.strictEqual(t.db.playlistCover(t.db.playlists()[0].id), t.cover);
    same(t.db.deletedPlaylists().lists, []);
    await t.phone.call('syncNow'); await t.win.call('syncNow');
    same(await names(t.phone), ['Road']);
  } finally { await t.stop(); }
});

test('deleted on the laptop is kept too; restored before the phone heard, nothing is lost', async () => {
  const t = await trio();
  try {
    await t.drop(t.win, 'Road');
    const [kept] = t.db.deletedPlaylists().lists;
    assert.strictEqual(kept.source, 'desktop');
    t.db.restorePlaylist(kept.id);
    await t.phone.call('syncNow'); await t.win.call('syncNow');
    same(await songsOf(t.phone, 'Road'), [T(3), T(1), T(2)]); same(await names(t.win), ['Road']);
  } finally { await t.stop(); }
});

test('a rename on the phone is not a deletion', async () => {
  const t = await trio();
  try {
    await t.phone.call('renamePlaylist', (await t.phone.call('playlists'))[0].id, 'Highway'); await t.phone.call('syncNow');
    same(t.db.playlists().map(p => [p.name, p.count]), [['Highway', 3]]);
    same(t.db.deletedPlaylists().lists, []);
  } finally { await t.stop(); }
});

test('the name was used again: the copy comes back beside it', async () => {
  const t = await trio();
  try {
    await t.drop(t.phone, 'Road');
    const id = t.db.createPlaylist('Road'); t.db.addToPlaylist(id, song(T(9)));
    assert.strictEqual(t.db.restorePlaylist(t.db.deletedPlaylists().lists[0].id).name, 'Road (restored)');
    await t.phone.call('syncNow');
    same(await names(t.phone), ['Road', 'Road (restored)']); same(await songsOf(t.phone, 'Road'), [T(9)]);
  } finally { await t.stop(); }
});

test('the time it is kept: 30 days unless changed, and a change leaves earlier copies alone', async () => {
  const { db, phone } = await pcSide();
  try {
    const add = n => { const id = db.createPlaylist(n); db.addToPlaylist(id, song(T(1))); db.deletePlaylist(id); };
    add('Long'); db.setKeepDays(7); add('Short');
    same(db.deletedPlaylists().keepDays, 7);
    await later(8 * DAY, () => same(db.deletedPlaylists().lists.map(p => p.name), ['Long']));
    const [long] = db.deletedPlaylists().lists;
    await later(31 * DAY, () => { assert.strictEqual(db.restorePlaylist(long.id), null); same(db.deletedPlaylists().lists, []); });
  } finally { await phone.stop(); }
});
