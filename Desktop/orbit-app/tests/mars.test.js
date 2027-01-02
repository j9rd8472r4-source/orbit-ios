// MARS, the DJ (desktop/web/mars-mind.js): what he picks from your library, and when he changes the set.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../desktop/web/mars-mind');
const DAY = 864e5, NOW = new Date(2027, 0, 20, 15).getTime();
const song = (id, artist = `Artist ${id}`) => ({ id, title: `Song ${id}`, artists: [{ name: artist }], duration: 200 });
const play = (t, days, listened = 120e3) => ({ t, at: NOW - days * DAY - 5 * 36e5, listened });
const lib = (history, liked = [], lists = []) => ({ history, likes: liked.map(t => ({ t, at: 0 })), playlists: lists.map(tracks => ({ tracks })) });
const ids = s => s.tracks.map(t => t.id).sort(), S = (...n) => n.map(x => song(x));
const o = (more = {}) => ({ now: NOW, rnd: () => .4, ...more });

test('on repeat: the songs of this week, and the line says which ones they are', async () => {
  const week = S('a', 'b', 'c', 'd').flatMap(t => [play(t, 1), play(t, 2)]), s = await M.pick('repeat', lib([...week, play(song('x'), 1)]), o());
  assert.deepStrictEqual(ids(s), ['a', 'b', 'c', 'd']); assert.match(s.line, /all week/);
  const month = S('a', 'b', 'c', 'd').flatMap(t => [play(t, 12), play(t, 14)]); assert.match((await M.pick('repeat', lib(month), o())).line, /this month/);
  assert.match((await M.pick('repeat', lib([], S('l', 'm', 'n', 'p')), o())).line, /liked/); assert.strictEqual(await M.pick('repeat', lib([]), o()), null);
});
test('songs he played, skipped songs and songs from the last hour are left out', async () => {
  const t = S('a', 'b', 'c', 'd', 'e', 'f'), h = t.flatMap(x => [play(x, 1), play(x, 2)]);
  assert.ok(!ids(await M.pick('repeat', lib(h), o({ used: new Set(['a']) }))).includes('a'));
  assert.ok(!ids(await M.pick('repeat', lib([...h, { t: t[1], at: NOW - 6e5, listened: 9e4 }]), o())).includes('b'));
  const his = [['c', h[4].at], ['c', h[5].at]]; assert.strictEqual(M.tally(h, his, NOW).has('c'), false, 'his own plays do not make a favourite');
  assert.strictEqual(M.tally([play(t[0], 1, 5000)], [], NOW).size, 0, 'a skip is not a play');
});
test('Christmas songs only in December', async () => {
  const h = [...S('a', 'b', 'c', 'd'), { ...song('x'), title: 'Winter Wonderland' }].flatMap(t => [play(t, 1), play(t, 2), play(t, 3)]); assert.ok(!ids(await M.pick('repeat', lib(h.slice(3)), o())).includes('x'));
  const dec = new Date(2026, 11, 20).getTime(), few = h.slice(6).map(p => ({ ...p, at: p.at - NOW + dec })); assert.ok(ids(await M.pick('repeat', lib(few), o({ now: dec }))).includes('x'));
});
test('throwbacks: a month you wore songs out, or songs left alone', async () => {
  const june = S('a', 'b', 'c', 'd').flatMap(t => [0, 1, 2].map(k => ({ t, at: new Date(2026, 5, 3 + k).getTime(), listened: 9e4 }))), s = await M.pick('back', lib(june), o());
  assert.match(s.line, /^back to june\. /); assert.match((await M.pick('back', lib(june), o({ now: NOW + 365 * DAY }))).line, /^back to june 2026\. /);
  const weeks = S('a', 'b', 'c').flatMap(t => [play(t, 22), play(t, 23)]); assert.match((await M.pick('back', lib(weeks), o())).line, /3 weeks/);
});
test('new to you: never a song you know, and your own saved songs without the internet', async () => {
  const h = S('a', 'b').flatMap(t => [play(t, 2), play(t, 3)]), fresh = async () => [song('a'), ...S('n1', 'n2', 'n3', 'n4', 'n5')];
  const s = await M.pick('new', lib(h), o({ fresh })); assert.ok(s.tracks.every(t => /^n/.test(t.id))); assert.match(s.line, /never played/);
  const off = await M.pick('new', lib(h, S('a', 's1', 's2', 's3', 's4')), o({ fresh: async () => { throw new Error('offline'); } })); assert.match(off.line, /saved these/); assert.ok(off.tracks.every(t => /^s/.test(t.id)));
});
test('loud and slow go by how the songs feel, and never make it up', async () => {
  const h = S('r1', 'r2', 'r3', 'r4', 'q1').flatMap(t => [play(t, 2), play(t, 3)]), feel = async t => (/^r/.test(t.id) ? 'loud' : 'slow');
  assert.deepStrictEqual(ids(await M.pick('loud', lib(h), o({ feel }))), ['r1', 'r2', 'r3', 'r4']); assert.strictEqual(await M.pick('slow', lib(h), o({ feel })), null);
  const near = async () => S('z1', 'z2', 'z3'); assert.deepStrictEqual(ids(await M.pick('slow', lib(h), o({ feel, near }))), ['q1', 'z1', 'z2', 'z3']);
  assert.deepStrictEqual([M.feelOf('rap', ''), M.feelOf('pop', 'Metal'), M.feelOf('', 'R&B/Soul'), M.feelOf('', 'Pop')], ['loud', '', 'slow', '']);
});

// a player that does what it is told at once
function desk(told = false) {
  const p = { queue: [], index: -1, at: 0 }, said = []; let clock = 0, n = 0;
  const host = { state: () => ({ id: p.queue[p.index]?.id || '', index: p.index, queue: p.queue.map(t => t.id), at: p.at, len: 200, playing: true }), pick: async kind => ({ kind, name: kind, e: .5, line: `${kind}.`, tracks: [1, 2, 3, 4].map(() => song(`s${++n}`)) }),
    play(t) { p.queue = [...t]; p.index = 0; p.at = 0; }, add(t) { p.queue.push(...t); }, jump(i) { p.index = i; p.at = 0; }, modes() {}, mark() {}, say: w => said.push(w) };
  const flow = new M.Flow(host, { told, clock: () => clock }), go = async (to, at = 0) => { p.at = at; flow.step(); p.index = to; p.at = 0; clock += 6000; flow.step(); await new Promise(r => setImmediate(r)); };
  return { p, flow, said, go, settle: () => new Promise(r => setImmediate(r)) };
}
test('the next set is in the queue before this one ends, and starts by itself with its own line', async () => {
  const { p, flow, go, settle } = desk(); await flow.start(); await settle(); assert.strictEqual(p.queue.length, 8); assert.match(flow.line.text, /^hey\. /);
  for (let i = 1; i < 4; i++) await go(i, 198); assert.strictEqual(flow.n, 3); const first = flow.kind; await go(4, 198);
  assert.notStrictEqual(flow.kind, first); assert.strictEqual(flow.line.text, `${flow.kind}.`); await settle(); assert.strictEqual(p.queue.length, 12, 'and the one after it is found');
});
test('two skips in a row change the set; a skip after listening does not', async () => {
  const { p, flow, go, settle } = desk(); await flow.start(); await settle(); await go(1, 5); assert.strictEqual(flow.skips, 1); p.at = 4; assert.strictEqual(flow.skip(), true); assert.strictEqual(p.index, 4); assert.match(flow.line.text, /^not feeling it/);
  await go(5, 90); assert.strictEqual(flow.skips, 0); assert.strictEqual(flow.skip(), false, 'Next works as always');
});
test('where every Next is told, a song that fails is not taken for a skip', async () => {
  const { p, flow, go, settle } = desk(true); await flow.start(); await settle(); await go(1, 2); await go(2, 2); assert.strictEqual(flow.skips, 0);
  p.at = 5; assert.strictEqual(flow.skip(), false); await go(3, 5); p.at = 5; assert.strictEqual(flow.skip(), true); assert.strictEqual(p.index, 4);
});
test('playing something else ends it, a song of your own in between does not', async () => {
  const { p, flow, go, settle } = desk(); await flow.start(); await settle(); p.queue.splice(1, 0, song('mine')); await go(1, 60); assert.strictEqual(flow.on, true); await go(2, 60); assert.strictEqual(flow.on, true);
  p.queue = [song('other')]; await go(0, 60); assert.strictEqual(flow.on, false);
});
test('asking gives that kind of set, and stop leaves the music alone', async () => {
  const { p, flow, settle } = desk(); await flow.start(); await settle(); await flow.ask('slow'); assert.strictEqual(flow.kind, 'slow'); assert.strictEqual(flow.line.text, 'you got it. slow.'); await settle();
  const q = p.queue.length; flow.stop(); assert.strictEqual(p.queue.length, q); assert.strictEqual(flow.on, false); assert.strictEqual(flow.skip(), false);
});
test('songs that went by while the phone was locked are his, and are not taken for skips', async () => {
  const { p, flow, settle } = desk(); const marks = []; flow.host.mark = (id, ago) => marks.push([id, ago || 0]); await flow.start(); await settle(); p.at = 5; flow.want = null; flow.step(); flow.seen = Date.now() - 6e5;
  p.index = 5; p.at = 12; flow.step(); await settle(); assert.strictEqual(flow.skips, 0); assert.strictEqual(flow.n, 1); assert.deepStrictEqual(marks.slice(1).map(m => m[0]).sort(), ['s2', 's3', 's4', 's5', 's6']); assert.strictEqual(marks.find(m => m[0] === 's4')[1], 412000);
});
test('a song that fails at once is not a skip', async () => { const { flow, go } = desk(); await flow.start(); await go(1, 0); await go(2, 0); assert.strictEqual(flow.skips, 0); });
test('he goes on after the page was closed, but only when his songs are still in the queue', async () => {
  const a = desk(); await a.flow.start(); await a.settle(); await a.go(1, 100); const k = JSON.parse(JSON.stringify(a.flow.keep())), b = desk(); b.p.queue = a.p.queue.slice(); b.p.index = 2; assert.strictEqual(b.flow.resume(k), true); assert.strictEqual(b.flow.n, 2); assert.strictEqual(b.flow.on, true);
  const c = desk(); c.p.queue = S('x', 'y'); c.p.index = 0; assert.strictEqual(c.flow.resume(k), false); assert.strictEqual(c.flow.on, false);
});
test('your own playlist ends it, also when some of his songs are in it', async () => {
  const { p, flow, go, settle } = desk(); await flow.start(); await settle(); await go(1, 100); const his = p.queue.slice(0, 8); p.queue = [...his, ...Array.from({ length: 20 }, (_, i) => song(`mine${i}`))]; p.index = 2; flow.step(); assert.strictEqual(flow.on, false);
  const b = desk(); await b.flow.start(); await b.settle(); await b.go(1, 100); b.p.queue = [b.p.queue[5], ...S('q', 'r')]; b.p.index = 0; b.flow.step(); assert.strictEqual(b.flow.on, false);
});
test('when there is nothing of what you ask for he says so, stays, and still lines up the next set', async () => {
  const { p, flow, said, settle } = desk(); await flow.start(); await settle(); const pick = flow.host.pick; flow.host.pick = async (k, u) => (k === 'slow' ? null : pick(k, u)); p.queue.length = 4; flow.sets.length = 1;
  await flow.ask('slow'); await settle(); await settle(); assert.ok(said.includes('none')); assert.strictEqual(flow.on, true); assert.strictEqual(p.queue.length, 8);
});
