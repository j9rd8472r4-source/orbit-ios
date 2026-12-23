const test = require('node:test');
const assert = require('node:assert');
const D = require('../core/discover');

const now = Date.UTC(2026, 10, 22, 12);
const tr = (id, title, artist, extra = {}) => ({ id, title, artists: [{ name: artist, id: `UC${artist}` }], duration: 200, ...extra });
const play = (t, minsAgo, listenedSec = 200) => ({ t, at: now - minsAgo * 60e3, listened: listenedSec * 1000 });

test('profile: qualified plays and likes build taste, quick skips count against, loops count once a day', () => {
  const a = tr('a', 'A', 'Ash'), b = tr('b', 'B', 'Bee'), c = tr('c', 'C', 'Cee');
  const history = [
    ...Array.from({ length: 20 }, (_, i) => play(a, 600 + i * 4)),   // one song looped 20x this morning
    play(b, 300), play(b, 2 * 1440), play(b, 3 * 1440),              // three different days
    play(c, 20, 3), play(c, 10, 4),                                  // skipped twice just now
  ].sort((x, y) => x.at - y.at);
  const p = D.profile({ history, likes: [{ t: b, at: now }] }, now);
  assert.ok(p.long.get('UCBee') > p.long.get('UCAsh'), 'three days + a like beat one long loop');
  assert.strictEqual(p.skips.get('UCCee'), 2);
  assert.ok(!p.long.get('UCCee'), 'skips are not taste');
  assert.strictEqual(D.topArtists(p, 1)[0].name, 'Bee');
});

test('continuation: no repeats, no other versions of the seed, artists capped, skipped artists sink, variety', () => {
  const seed = tr('s', 'Creep', 'Radiohead');
  const cands = [
    seed, tr('v1', 'Creep (Acoustic)', 'Radiohead'), tr('r1', 'Karma Police', 'Radiohead'), tr('r2', 'No Surprises', 'Radiohead'),
    tr('r3', 'High and Dry', 'Radiohead'), tr('r4', 'Fake Plastic Trees', 'Radiohead'), tr('x1', 'Song X', 'Skipper'),
    tr('m1', 'Bittersweet Symphony', 'The Verve'), tr('m2', 'Wonderwall', 'Oasis'), tr('m3', 'Zombie', 'The Cranberries'),
  ];
  const history = [play(tr('x0', 'Old', 'Skipper'), 30, 3), play(tr('x9', 'Older', 'Skipper'), 25, 2), play(tr('m3', 'Zombie', 'The Cranberries'), 15)];
  const p = D.profile({ history }, now);
  const out = D.rank(cands, p, { seed, exclude: new Set(['m3']), perArtist: 2, n: 8 }).map(t => t.id);
  assert.ok(!out.includes('s') && !out.includes('v1'), 'the seed and its other versions are out');
  assert.ok(!out.includes('m3'), 'just heard: out');
  assert.strictEqual(out.filter(id => id.startsWith('r')).length, 2, 'at most two per artist');
  assert.ok(out.indexOf('x1') > out.indexOf('m1') && out.indexOf('x1') > out.indexOf('m2'), 'an artist you keep skipping sinks');
});

test('discovery: only artists you have never played', () => {
  const p = D.profile({ history: [play(tr('a', 'A', 'Known'), 60)] }, now);
  const out = D.rank([tr('a2', 'A2', 'Known'), tr('n1', 'N1', 'New One'), tr('n2', 'N2', 'New Two')], p, { discovery: true, perArtist: 1 });
  assert.deepStrictEqual(out.map(t => t.id), ['n1', 'n2']);
});

test('workKey: versions of one song share a key; different artists do not', () => {
  assert.strictEqual(D.workKey(tr('1', 'Creep (Acoustic)', 'Radiohead')), D.workKey(tr('2', 'Creep - Live at Glastonbury', 'Radiohead')));
  assert.notStrictEqual(D.workKey(tr('1', 'Creep', 'Radiohead')), D.workKey(tr('2', 'Creep', 'TLC')));
});
