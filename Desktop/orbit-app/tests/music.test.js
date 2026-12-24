// What the hidden page hears in a song (desktop/preload-ytm.js, listen) and what Orbit makes of it (desktop/web/music-ear.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'desktop', f), 'utf8');

function ear() {
  const w = {}, P = { duration: 0 };
  vm.runInNewContext(['beat-grid', 'song-ear', 'music-ear'].map(n => read(`web/${n}.js`)).join('\n;'), { window: w, P, console });
  return w.OrbitEar;
}
// quiet music with a kick every half second and a snare between them; from `loudFrom` on everything is much fuller
function song(sec, loudFrom = 1e9) {
  const n = sec * 50, b = [], m = [];
  for (let i = 0; i < n; i++) {
    const full = i / 50 >= loudFrom, k = (i % 25) / 25, s = ((i + 12) % 25) / 25;
    for (let q = 0; q < 24; q++) { let v = full ? 150 : 110; if (q < 4) v = Math.max(v, 215 - k * 160); if (q > 8) v = Math.max(v, 205 - s * 190); b.push(v | 0); }
    if (i % 2 === 0) for (let q = 0; q < 49; q++) m.push(q === 20 && i % 50 < 8 ? 190 : 60);
  }
  return { id: 'aaaaaaaaaaa', d: sec, f: 0, n, b: String.fromCharCode(...b), m: String.fromCharCode(...m) };
}
const near = (list, t) => list.some(e => Math.abs(e.t - t) < .05);

test('drums are found where they are hit, also when the song arrives in parts', () => {
  const E = ear(), all = song(20), cut = 500;
  E.hear({ ...all, n: cut, b: all.b.slice(0, cut * 24), m: all.m.slice(0, cut / 2 * 49) });
  E.hear({ ...all, f: cut, n: all.n - cut, b: all.b.slice(cut * 24), m: all.m.slice(cut / 2 * 49) });
  const s = E.song('aaaaaaaaaaa');
  for (let t = 1; t < 19; t += .5) { assert.ok(near(s.kicks, t), `kick at ${t}`); assert.ok(near(s.snares, t + .26), `snare at ${t + .26}`); }
  assert.ok(s.kicks.length <= 41, `${s.kicks.length} kicks`);
  assert.ok(s.notes.length >= 15, `${s.notes.length} notes`);
});

test('the moment a song opens up is found once', () => {
  const E = ear(); E.hear(song(40, 20)); const s = E.song('aaaaaaaaaaa');
  assert.strictEqual(s.drops.length, 1); assert.ok(Math.abs(s.drops[0].t - 20) < .7);
  assert.ok(s.lift(10) < .2 && s.lift(30) > .8);
});

test('only the last songs are kept', () => {
  const E = ear(); for (let i = 0; i < 15; i++) E.hear({ ...song(4), id: `${i}`.padStart(11, 'x') });
  assert.strictEqual(E.song('0'.padStart(11, 'x')), null); assert.ok(E.song('14'.padStart(11, 'x')));
});
