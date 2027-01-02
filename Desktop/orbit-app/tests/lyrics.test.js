const test = require('node:test');
const assert = require('node:assert');
const { parseLrc, parseWords, cleanTitle, createLyrics } = require('../core/lyrics');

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

test('word times from the source are taken for the words they belong to, and a squeezed file is not', () => {
  const file = gap => `version: '1.0'\nlines:\n${Array.from({ length: 8 }, (_, i) => `- text: Honey, it's (so) good\n  start_ms: ${i * 4000 + 10450}\n  end_ms: ${i * 4000 + 13000}\n  words:\n${['\'Honey, \'', '"it\'s "', "'(so) '", 'good'].map((w, k) => `  - text: ${w}\n    start_ms: ${i * 4000 + 10450 + k * gap}`).join('\n')}`).join('\n')}\n`;
  const W = parseWords(file(400)); assert.strictEqual(W.size, 8); assert.deepStrictEqual(W.get(10450), [['Honey,', 10.45], ["it's", 10.85], ['(so)', 11.25], ['good', 11.65]]);
  assert.strictEqual(parseWords(file(30)).size, 0); assert.strictEqual(parseWords('').size, 0); assert.strictEqual(parseWords(undefined).size, 0);
});

test('forTrack puts the word times on their lines', async () => {
  const lyricsfile = `version: '1.0'\nlines:\n${Array.from({ length: 12 }, (_, i) => `- text: one two three\n  start_ms: ${i * 3000 + 1230}\n  words:\n  - text: 'one '\n    start_ms: ${i * 3000 + 1230}\n  - text: 'two '\n    start_ms: ${i * 3000 + 1700}\n  - text: three\n    start_ms: ${i * 3000 + 2100}`).join('\n')}`;
  const ly = await createLyrics({ cache: { get: () => null, set() {} }, fetcher: async () => ({ status: 200, ok: true, json: async () => ({ hasWordSync: true, lyricsfile, syncedLyrics: '[00:01.23]one two three\n[00:04.23]something else' }) }) }).forTrack({ id: 'x', title: 'X', artists: [] });
  assert.deepStrictEqual(ly.synced[0].w, [1.23, 1.7, 2.1]); assert.strictEqual(ly.synced[1].w, undefined);
});

test('a song kept from before is shown at once, and gets its word times for the next time', async () => {
  const old = { found: true, lyrics: { synced: [{ t: 1, text: 'one two' }], plain: [], instrumental: false } }, store = new Map([['lyrics:x', { data: old, at: 0 }]]); let asked = 0;
  const words = Array.from({ length: 24 }, (_, i) => `- text: one two\n  start_ms: ${1000 + i * 2000}\n  words:\n  - text: 'one '\n    start_ms: ${1000 + i * 2000}\n  - text: two\n    start_ms: ${1500 + i * 2000}`).join('\n');
  const L = createLyrics({ cache: { get: k => store.get(k) || null, set: (k, v) => store.set(k, { data: v, at: Date.now() }) }, fetcher: async () => { asked++; return { status: 200, ok: true, json: async () => ({ hasWordSync: true, syncedLyrics: '[00:01.00]one two', lyricsfile: `version: '1.0'\nlines:\n${words}` }) }; } });
  assert.strictEqual(await L.forTrack({ id: 'x', title: 'X' }), old.lyrics); await new Promise(r => setTimeout(r, 20));
  assert.deepStrictEqual((await L.forTrack({ id: 'x', title: 'X' })).synced[0].w, [1, 1.5]); assert.strictEqual(asked, 1);
});
