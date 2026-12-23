// Two listeners, one answer (desktop/lyric-solve.js): made-up songs where it is known what was sung when.
const test = require('node:test'), assert = require('node:assert');
const { solve, sections, snap } = require('../desktop/lyric-solve'), { letters, phones, LETTERS, COLS, STEP } = require('../desktop/lyric-align'), { TICK } = require('../desktop/lyric-shape');
function said(words, width, spell, seconds) { const n = Math.round(seconds / STEP), E = new Float32Array(n * width).fill(-9); for (let t = 0; t < n; t++) E[t * width] = -.01; for (const [w, at] of words) spell(w).forEach((c, i) => { const t = Math.round((at + i * .06) / STEP) * width; E[t] = -6; E[t + c.c] = -.05; }); return E; }
const song = [['hello', 2], ['again', 2.7], ['stay', 5], ['tonight', 5.6]], lines = [{ i: 0, t: 2, next: 5, words: ['hello', 'again'] }, { i: 1, t: 5, next: null, words: ['stay', 'tonight'] }];
const both = (x = song) => ({ A: said(x, LETTERS, letters, 9), B: said(x, COLS, phones, 9), from: 0 });
test('where both listeners agree, the time stands and the line is trusted', () => {
  const r = solve({ ...both(), lines }); assert.deepEqual([r.how[0], r.how[1]], [2, 2]); assert.ok(r.agree > .9);
  for (const [i, k, t] of [[0, 0, 2], [0, 1, 2.7], [1, 0, 5], [1, 1, 5.6]]) assert.ok(Math.abs(r.lines[i][k].t - t) < .05, `${i} ${k}: ${r.lines[i][k].t}`);
});
test('where they hear different things, the line says so instead of pretending', () => {
  const B = said([['hello', 3.6], ['again', 4.2], ['stay', 5], ['tonight', 5.6]], COLS, phones, 9), r = solve({ ...both(), B, lines }); assert.ok(r.how[0] < 2); assert.equal(r.how[1], 2);
});
test('line times from another version are moved, also when only the second half is off', () => {
  const L = Array.from({ length: 12 }, (_, i) => ({ t: i * 4, d: i < 6 ? 0 : 1.5, w: 1 })), c = sections(L, L); assert.equal(c.length, 2); assert.equal(c[0].d, 0); assert.equal(c[1].d, 1.5); assert.ok(c[1].t > 20 && c[1].t < 24);
});
test('a start moves to the moment the voice changes, and only when there is one', () => {
  const n = 400, flux = new Float32Array(n).fill(.01), loud = new Float32Array(n).fill(-20); flux[204] = 1; const w = { t: 1, end: 1.4, rest: false, s: [[0, 1, 1.08]] }; snap(w, { from: 0, flux, loud }, null); assert.ok(Math.abs(w.t - 204 * TICK) < 1e-6);
  const v = { t: .5, end: .9, rest: false, s: [[0, .5, .58]] }; snap(v, { from: 0, flux, loud }, null); assert.equal(v.t, .5);
});
