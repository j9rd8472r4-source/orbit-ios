const test = require('node:test');
const assert = require('node:assert');
const { parseLrc, cleanTitle, createLyrics } = require('../core/lyrics');

test('parseLrc: timestamps, repeated stamps, blank instrumental lines, sorted', () => {
  const lines = parseLrc('[ar:x]\n[00:12.50] Second\n[00:01.00][01:00] Chorus\n[00:30.2]\nno stamp');
  assert.deepStrictEqual(lines, [
    { t: 1, text: 'Chorus' }, { t: 12.5, text: 'Second' }, { t: 30.2, text: '' }, { t: 60, text: 'Chorus' },
  ]);
});

test('cleanTitle strips catalogue extras', () => {
  assert.strictEqual(cleanTitle('Get Lucky (feat. Pharrell Williams and Nile Rodgers)'), 'Get Lucky');
  assert.strictEqual(cleanTitle('Live Forever - Remastered'), 'Live Forever');
  assert.strictEqual(cleanTitle('Style [Official Video]'), 'Style');
  assert.strictEqual(cleanTitle('Stateside + Zara Larsson'), 'Stateside + Zara Larsson');
});

test('forTrack: falls back to search, prefers synced of a close length, caches', async () => {
  const store = new Map();
  const cache = { get: k => store.get(k) || null, set: (k, v) => store.set(k, { data: v, at: Date.now() }) };
  const urls = [];
  const fetcher = async url => {
    urls.push(url);
    if (url.includes('/get?')) return { status: 404, ok: false };
    return { status: 200, ok: true, json: async () => [
      { duration: 300, syncedLyrics: '[00:01.00] wrong length' },
      { duration: 201, plainLyrics: 'plain only' },
      { duration: 199, syncedLyrics: '[00:02.00] right one', plainLyrics: 'right one' },
    ] };
  };
  const ly = createLyrics({ cache, fetcher });
  const track = { id: 'abc', title: 'Song (feat. Y)', artists: [{ name: 'Band' }], duration: 200 };
  const got = await ly.forTrack(track);
  assert.deepStrictEqual(got.synced, [{ t: 2, text: 'right one' }]);
  assert.match(urls[0], /track_name=Song&artist_name=Band/);
  await ly.forTrack(track);
  assert.strictEqual(urls.length, 2, 'second call is served from the cache');
});

test('forTrack: a network error is not cached as "no lyrics"', async () => {
  const store = new Map();
  const cache = { get: k => store.get(k) || null, set: (k, v) => store.set(k, { data: v, at: Date.now() }) };
  const ly = createLyrics({ cache, fetcher: async () => { throw new Error('offline'); } });
  await assert.rejects(ly.forTrack({ id: 'x', title: 'a', artists: [] }));
  assert.strictEqual(store.size, 0);
});
