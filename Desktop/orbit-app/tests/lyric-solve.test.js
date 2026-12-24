// Two listeners, one answer (desktop/lyric-solve.js): made-up songs where it is known what was sung when.
const test = require('node:test'), assert = require('node:assert');
const { solve, sections } = require('../desktop/lyric-solve'), { letters, phones, LETTERS, COLS, STEP } = require('../desktop/lyric-align');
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
test('a hook that is sung again and again stays at its own repeats', () => {
  // each line is sung where it should be, and once more, clearer, a little later
  const at = [2, 5, 8, 11, 14, 17], L = at.map((t, i) => ({ i, t: t + (i % 3 - 1) * .2, next: at[i + 1] ?? null, words: ['rock'] })), sung = at.flatMap(t => [['rock', t], ['rock', t + .8]]);
  const make = (W, spell) => { const E = said(sung, W, spell, 20); for (const t of at) for (let k = Math.round(t / STEP) - 1; k < (t + .5) / STEP; k++) for (let c = 1; c < W; c++) if (E[k * W + c] > -1) E[k * W + c] = -.8; return E; }, x = { A: make(LETTERS, letters), from: 0 };
  for (const B of [null, make(COLS, phones)]) { const r = solve({ ...x, B, lines: L, whole: true }); assert.deepEqual(r.cuts, []); at.forEach((t, i) => assert.ok(Math.abs(r.lines[i][0].t - t) < .1, `${i}: ${r.lines[i][0].t}`)); }
});
