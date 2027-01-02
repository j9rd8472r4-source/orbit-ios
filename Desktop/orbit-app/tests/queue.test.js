// What comes next (desktop/web/desktop.js): your own songs first, then similar songs that Orbit adds as the queue runs low.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'web', 'desktop.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };

function player(more, window = {}) {
  const asked = [], P = { queue: [], index: -1, repeat: 'off', shuffle: false, queueSession: 0, radioSeeds: new Set(), radioBusy: '' };
  const code = cut('  const current = ', '  let sentQueue') + cut('  const shuffled = ', '  function jump(') + cut('  function toggleShuffle', '  function pause()') + cut('  // End of the queue: similar songs', '  // The next song\'s verified recording');
  const f = new Function('P', 'call', 'load', 'scheduleWarm', 'push', 'window', `${code}\nreturn { play, playNext, addToQueue, cycleRepeat, toggleShuffle, prepareRadio };`);
  return { P, asked, ...f(P, async (_, [id]) => { asked.push(id); return more; }, () => {}, () => {}, () => {}, window) };
}
const song = id => ({ id }), ids = P => P.queue.map(t => t.id).join('');

test('one song on its own gets similar songs behind it, asked for once', async () => {
  const x = player([song('a'), song('x'), song('y'), song('z'), song('w')]);
  x.play([song('a')]); await Promise.all([x.prepareRadio(), x.prepareRadio()]); await x.prepareRadio();
  assert.strictEqual(ids(x.P), 'axyzw'); assert.deepStrictEqual(x.asked, ['a']);
  assert.ok(x.P.queue.slice(1).every(t => t.source === 'autoplay'));
});

test('songs you add go before the similar ones, and shuffle keeps it that way', async () => {
  const x = player([song('x'), song('y')]); x.play([song('a')]); await x.prepareRadio();
  x.addToQueue(song('b')); x.addToQueue(song('c')); assert.strictEqual(ids(x.P), 'abcxy');
  x.toggleShuffle(); assert.strictEqual(ids(x.P).slice(3), 'xy');
});

test('a long queue asks for nothing, and repeating your list leaves the similar songs out', async () => {
  const x = player([song('x')]); x.play([...'abcdef'].map(song)); await x.prepareRadio(); assert.deepStrictEqual(x.asked, []);
  x.P.index = 4; await x.prepareRadio(); assert.strictEqual(ids(x.P), 'abcdefx');
  x.cycleRepeat(); assert.strictEqual(ids(x.P), 'abcdef'); await x.prepareRadio(); assert.strictEqual(ids(x.P), 'abcdef');
});

test('while MARS plays no similar songs are added: he fills the queue himself', async () => {
  const mars = { on: true }, p = player([song('x'), song('y')], { OrbitDJ: mars }); p.P.queue = [song('a')]; p.P.index = 0; await p.prepareRadio(); assert.equal(ids(p.P), 'a'); assert.equal(p.asked.length, 0);
  mars.on = false; await p.prepareRadio(); assert.equal(ids(p.P), 'axy');
});
