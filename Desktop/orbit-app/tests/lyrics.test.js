const test = require('node:test');
const assert = require('node:assert');
const { parseLrc, parseWords, timed, cleanTitle, createLyrics } = require('../core/lyrics');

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

// eight made-up lines, and a file of word times for them
const LINES = ['first made up line', 'second made up line', 'third made up line', 'fourth made up line', 'fifth (oh) made up line', 'sixth made up line', 'seventh made up line', 'eighth made up line'], plainOf = x => x.replace(/[()]/g, '');
const lrc = LINES.map((x, i) => `[00:${10 + i * 5}.00]${x}`).join('\n'), file = (shift, step = .4, wander = 0) => `version: '1.0'\nlines:\n` + LINES.map((x, i) => `- text: ${plainOf(x)}\n  start_ms: ${Math.round((10 + i * 5 + shift + (i % 2 ? wander : -wander)) * 1000)}\n  words:\n` + plainOf(x).split(' ').map((w, k) => `  - text: '${w} '\n    start_ms: ${Math.round((10 + i * 5 + shift + (i % 2 ? wander : -wander) + k * step) * 1000)}`).join('\n')).join('\n') + '\n';
const entry = (id, more) => ({ id, duration: 200, syncedLyrics: lrc, ...more }), worded = (id, ...a) => entry(id, { hasWordSync: true, lyricsfile: file(...a) }), near = (a, b) => assert.ok(a && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < .002), JSON.stringify(a));

test('the spacing of the words is taken from a file that runs early, and the lines stay where they are', () => {
  const L = timed(worded(1, -.3), [], 200); near(L[0].w, [10, 10.4, 10.8, 11.2]); near(L[4].w, [30, 30.4, 30.8, 31.2, 31.6]); assert.deepStrictEqual(L.map(l => l.t), LINES.map((_, i) => 10 + i * 5));
});
test('a file that squeezes words, wanders against the lines or belongs to other lyrics is left alone', () => {
  for (const x of [worded(1, 0, .03), worded(1, 0, .4, .3), worded(1, 2.5)]) assert.ok(timed(x, [], 200).every(l => !l.w)); assert.deepStrictEqual(parseWords(''), []); assert.deepStrictEqual(parseWords(undefined), []);
});
const service = (get, search) => async url => { const r = url.includes('/get?') ? get : search; if (r instanceof Error) throw r; return { status: 200, ok: true, json: async () => r }; };
test('another entry of the song may have the word times; without them nobody waits long', async () => {
  const song = { id: 'x', title: 'X', duration: 200 }, none = { get: () => null, set() {} };
  near((await createLyrics({ cache: none, fetcher: service(entry(1), [entry(1), worded(2, .1)]) }).forTrack(song)).synced[0].w, [10, 10.4, 10.8, 11.2]);
  assert.strictEqual((await createLyrics({ cache: none, fetcher: service(entry(1), new Error('down')) }).forTrack(song)).synced[0].w, undefined);
  const t = Date.now(), slow = async url => (url.includes('/get?') ? { status: 200, ok: true, json: async () => entry(1) } : new Promise(() => {})); await createLyrics({ cache: none, fetcher: slow }).forTrack(song); assert.ok(Date.now() - t < 1500);
});
test('a song kept from before is shown at once, and gets its word times for the next time', async () => {
  const old = { found: true, lyrics: { synced: parseLrc(lrc), plain: [], instrumental: false } }, store = new Map([['lyrics:x', { data: old, at: 0 }]]);
  const L = createLyrics({ cache: { get: k => store.get(k) || null, set: (k, v) => store.set(k, { data: v, at: Date.now() }) }, fetcher: service(worded(1, 0), []) }), song = { id: 'x', title: 'X', duration: 200 };
  assert.strictEqual(await L.forTrack(song), old.lyrics); await new Promise(r => setTimeout(r, 30)); near((await L.forTrack(song)).synced[0].w, [10, 10.4, 10.8, 11.2]);
});
