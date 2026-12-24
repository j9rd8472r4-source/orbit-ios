// The beat grid, and what the picture is told to do with it (desktop/web/beat-grid.js, song-ear.js, music-ear.js).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm'), G = require('../desktop/web/beat-grid');
const w = {}; vm.runInNewContext(['beat-grid', 'song-ear', 'music-ear'].map(n => fs.readFileSync(path.join(__dirname, `../desktop/web/${n}.js`), 'utf8')).join('\n;'), { window: w, performance, P: {}, songClock: () => 0, console, atob, Uint8Array, Float32Array });
test('a steady beat is found, at its own speed', () => {
  for (const bpm of [84, 100, 128]) { const fps = 50, per = 60 / bpm, env = new Float32Array(fps * 40); for (let i = 0; i < 40 / per; i++) env[Math.round((.3 + i * per) * fps)] = 1; const { beats, sure } = G.track(env, fps), gap = G.median(beats.slice(1).map((t, i) => t - beats[i])); assert.ok(Math.abs(gap - per) < .02, `${bpm}: ${60 / gap}`); assert.ok(sure > .3); }
});
test('a missed beat is put back, a long silence is not filled', () => { const T = Array.from({ length: 20 }, (_, i) => i * .5).filter((_, i) => i !== 9); assert.equal(G.mend(T).length, 20); assert.equal(G.mend([...T, 30, 30.5, 31]).filter(t => t > 10 && t < 30).length, 0); });
test('counting twice as fast for a while is put right', () => { const T = []; for (let t = 0; t < 40; t += t > 10 && t < 16 ? .33 : .66) T.push(t); const g = G.mend(T); assert.ok(g.slice(1).filter((t, i) => Math.abs(t - g[i] - .66) > .02).length <= 2); });
test('bars start on the beat that sounds like it', () => { const g = G.bars(Array.from({ length: 32 }, (_, i) => i * .5), i => (i % 4 === 2 ? .9 : .1)); assert.ok(g.every(([, p], i) => p === (i + 2) % 4 + 1)); });
const beats = Array.from({ length: 80 }, (_, i) => [i * .5, i % 4 + 1]), made = more => { const s = new w.OrbitEar.Song(40), n = 2000, b = new Uint8Array(n * 24).fill(120); s.add(0, n, b, new Uint8Array(1000 * 49)); s.take({ beats, ...more }); return s; };
test('the pulse is there on the beat, not after it, and gone in between', () => { const s = made(); for (const F of [.5, .9]) { const on = s.drive(10, F).pulse, off = s.drive(10.3, F).pulse; assert.ok(on > .6 * on + off, `${on} ${off}`); assert.ok(s.drive(9.9, F).pulse < on); } });
test('at most three parts lead at once, and every number is a number', () => { const s = made(); for (let t = 0; t < 39; t += .37) { const d = s.drive(t, .6); for (const [k, v] of Object.entries({ ...d.lead, pulse: d.pulse, low: d.low, voice: d.voice, open: d.open, warm: d.warm })) assert.ok(Number.isFinite(v), `${k} at ${t}`); assert.ok(Object.values(s.lead(t, .6)).filter(v => v === 1).length <= 3); } });
test('a calm song never gets a blow', () => { const s = made({ clean: [[0, 40]], kicks: beats.map(b => [b[0], 1]), snares: beats.map(b => [b[0] + .25, 1]), notes: [] }); for (let t = 5; t < 15; t += .05) { const d = s.drive(t, .15); assert.equal(d.kick, 0); assert.ok(d.snare < .05); } assert.ok(s.drive(10, .9).kick > .5); });
test('the singer is followed, and never more than three bright flashes a second', () => {
  const v = Buffer.alloc(1000, 1), p = Buffer.alloc(1000); for (let i = 250; i < 500; i++) { v[i] = 230; p[i] = 100 + i % 50; } const s = made({ rate: 25, voice: v.toString('base64'), pitch: p.toString('base64'), clean: [[0, 40]], kicks: [], notes: [], snares: Array.from({ length: 300 }, (_, i) => [i * .1, 1]) });
  assert.ok(s.drive(15, .5).voice > .5); assert.ok(s.drive(5, .5).voice < .05);
  let n = 0, up = false; for (let t = 20; t < 24; t += .01) { const f = s.flash(t) > .5; if (f && !up) n++; up = f; } assert.ok(n <= 12, String(n));
});
test('where the score has no beat yet, the one worked out here carries on', () => {
  const s = new w.OrbitEar.Song(40), n = 2000, b = new Uint8Array(n * 24).fill(120); for (let i = 0; i < n; i += 25) for (let k = 0; k < 24; k++) b[i * 24 + k] = 200; s.add(0, n, b, new Uint8Array(1000 * 49)); s.take({ beats: beats.slice(0, 40), all: false });
  for (const t of [10, 30]) { let top = 0; for (let q = 0; q < .5; q += .02) top = Math.max(top, s.drive(t + q, .6).pulse); assert.ok(top > .3, `${t}: ${top}`); }
});
test('a calm song that is counted fast moves on every other beat', () => { const s = made(); assert.equal(s.pace(1).length, 40); assert.equal(s.pace(0).length, 80); });
