// From what the listeners heard to times that can be trusted. Two of them listen to the voice: one hears letters (A, Meta's MMS), one
// hears speech sounds (B, wav2vec2 espeak). Their mistakes have almost nothing to do with each other, so where they agree both are
// right, and where they don't something is wrong: those places are done again, and what still doesn't agree is shown more plainly.
// Then every start is moved to the moment the voice really changes, and every syllable gets its weight (how hard it is sung).
// Only maths: no files, no network, no Electron. Tested in tests/lyric-solve.test.js.
const { align, letters, phones, STEP, LETTERS, COLS } = require('./lyric-align'), { sounds, isVowel } = require('./lyric-sounds'), { TICK } = require('./lyric-shape');
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const AGREE = .06, APART = .16, TOWARDS = .6;   // seconds apart that counts as the same, and as a mistake; how far to lean to B

// ---- line times from the internet can belong to another version of the song: all late, or late from some point on
function sections(lines, heard) {   // heard: [{ t: the line's time, d: how far off it was found, w: how sure }]
  const H = heard.filter(h => h.w > 0), mode = L => { let b = 0, bn = -1; for (const h of L) { const n = L.reduce((s, q) => s + (Math.abs(q.d - h.d) < .35 ? q.w : 0), 0); if (n > bn) { bn = n; b = h.d; } } const near = L.filter(q => Math.abs(q.d - b) < .35); return { d: median(near.map(q => q.d)), n: near.length, part: near.length / L.length }; };
  if (H.length < 4) return null; const all = mode(H); let best = { score: all.n + 3, cut: [[-1e9, all]] };
  for (let i = 4; i <= H.length - 4; i++) { const a = mode(H.slice(0, i)), b = mode(H.slice(i)); if (Math.abs(a.d - b.d) > .45 && a.part > .6 && b.part > .6 && a.n + b.n > best.score) best = { score: a.n + b.n, cut: [[-1e9, a], [(H[i - 1].t + H[i].t) / 2, b]] }; }
  if (best.cut.reduce((s, c) => s + c[1].n, 0) < H.length * .55) return null;
  return best.cut.map(([t, m]) => ({ t, d: Math.abs(m.d) > .3 ? +m.d.toFixed(2) : 0 }));
}
const shiftAt = (cuts, t) => { let d = 0; for (const c of cuts || []) if (t >= c.t) d = c.d; return d; };

function solve({ A, B = null, from, lines, shape = null, pitch = null, beats = null, cuts: given = null, whole = false }) {
  const ear = (L, which, o = {}) => (which === 'a' ? align(A, from, L, { foreign, ...o }) : align(B, from, L, { foreign, width: COLS, spell: phones, ...o }));
  const text = lines.flatMap(l => l.words), foreign = text.filter(w => sounds(w).known).length < text.length * .7;
  // 1. where the lines are
  let cuts = given; if (!cuts && lines.length >= 4) {
    const wide = (slack, star) => { const w = B && !foreign ? 'b' : 'a', L = lines.map(l => ({ ...l })); return ear(L, w, { slack, star }).map((r, n) => { const p = r.reduce((s, q) => s + (q?.p || 0), 0) / Math.max(1, r.length); return { t: lines[n].t, d: r[0] ? r[0].t - lines[n].t : 0, w: r[0] && p > .1 ? 1 : 0 }; }); };
    cuts = sections(lines, wide(3.6, 2.5)); if (!cuts && whole) cuts = sections(lines, wide(14, 2.5));
  }
  const L = lines.map(l => ({ ...l, t: l.t + shiftAt(cuts, l.t), next: l.next == null ? null : l.next + shiftAt(cuts, l.next - .01) }));
  // 2. both listen
  const a = ear(L, 'a', { star: 3 }), b = B ? ear(L, 'b', { star: 3 }) : null;
  const off = (p, q) => (p && q ? Math.abs(p.t - q.t) : 1), apart = (x, y) => x.reduce((s, w, k) => s + (w || y[k] ? Math.min(.6, off(w, y[k])) : 0), 0) / Math.max(1, x.length);
  if (b) {   // 3. do the lines they don't agree on again, held between the words around them that they do agree on
    const bad = L.map((l, n) => a[n].filter((w, k) => off(w, b[n][k]) > APART && (w || b[n][k])).length > Math.max(0, l.words.length * .2)), good = (n, k) => a[n][k] && off(a[n][k], b[n][k]) < AGREE;
    for (let n = 0; n < L.length; n++) {
      if (!bad[n]) continue; let z = n; while (bad[z + 1] && z - n < 3) z++;
      let lo = L[n].t - 3, hi = Math.min(L[z].next ?? 1e9, L[z].t + 12) + 3; for (let i = n - 1; i >= Math.max(0, n - 2); i--) for (let k = L[i].words.length - 1; k >= 0; k--) if (good(i, k)) { lo = Math.max(lo, a[i][k].end - .05); i = -1; break; } for (let i = z + 1; i <= Math.min(L.length - 1, z + 2); i++) for (let k = 0; k < L[i].words.length; k++) if (good(i, k)) { hi = Math.min(hi, a[i][k].t + .05); i = 1e9; break; }
      if (hi - lo < .5) { n = z; continue; }
      const some = L.slice(n, z + 1), i0 = Math.max(0, Math.floor((lo - .5 - from) / STEP)), cutA = A.subarray(i0 * LETTERS, Math.ceil((hi + .5 - from) / STEP) * LETTERS), cutB = B.subarray(i0 * COLS, Math.ceil((hi + .5 - from) / STEP) * COLS), f = from + i0 * STEP;
      const box = some.map((l, i) => ({ ...l, lo: Math.max(lo, l.t - 2.5), hi: Math.min(hi, Math.max(l.next ?? 0, l.t + 2) + 2.5) }));
      const tries = [[{ star: 0 }, box], [{ star: 2 }, box], [{ star: 5 }, box], [{ star: 2, way: 1 }, box], [{ star: 2 }, some.map(l => ({ ...l, lo, hi }))]];
      let had = some.reduce((s, _, i) => s + apart(a[n + i], b[n + i]), 0), was = had;
      for (const [o, ls] of tries) { const x = align(cutA, f, ls, { foreign, ...o }), y = align(cutB, f, ls, { foreign, width: COLS, spell: phones, ...o }), v = ls.reduce((s, _, i) => s + apart(x[i], y[i]), 0); if (v < had - .02 * some.length && v < was * .8) { had = v; x.forEach((r, i) => { a[n + i] = r; b[n + i] = y[i]; }); } }
      n = z;
    }
  }
  // 4. one time for every syllable, moved to where the voice changes
  const res = {}, how = {}, H = []; let sum = 0;
  L.forEach((l, n) => {
    let same = 0, seen = 0; const W = l.words.map((w, k) => {
      const p = a[n][k], q = b?.[n][k]; if (!p && !q) return null; const d = off(p, q); let r;
      if (!b) r = { ...p, sure: clamp(p.p * 1.6) }; else if (!p || !q) r = { ...(p || q), sure: .2 }; else {
        // far apart: the one with the clearer sound, and it says so
        const w = d <= APART ? TOWARDS : (q.p + .02) / (p.p + q.p + .04) > .4 ? 1 : 0, m = (x, y) => x + (y - x) * w, S = q.s.length >= p.s.length ? q.s : p.s;
        r = { t: m(p.t, q.t), end: m(p.end, q.end), rest: p.rest && q.rest, sure: clamp(1 - (d - .03) / .25), p: Math.max(p.p, q.p), s: S.map(e => { const u = p.s.find(x => x[0] === e[0]), v = q.s.find(x => x[0] === e[0]); return !u || !v ? e : [e[0], m(u[1], v[1]), m(u[2], v[2])]; }) };
      }
      seen++; if (d < .12 || !b) same++; return r;
    });
    W.forEach((w, k) => { if (!w) return; const after = W.slice(k + 1).find(Boolean); w.end = Math.max(w.t + .05, Math.min(w.end, after ? Math.max(w.t + .05, after.t) : 1e9)); if (shape) snap(w, shape, W.slice(0, k).filter(Boolean).pop()); });
    order(W); res[l.i] = W; how[l.i] = !b ? 2 : !seen || same < seen * .34 ? 0 : same < seen * .67 ? 1 : 2; sum += same / Math.max(1, l.words.length); W.forEach((w, k) => w && H.push({ w, word: l.words[k], line: n }));
  });
  if (shape) weigh(H, shape, pitch, beats, foreign);
  // 5. words in brackets: sung by someone else, somewhere between this line and the next
  const bv = {}; L.forEach((l, n) => {
    if (!l.bv?.length) return; const box = [{ words: l.bv, t: l.t, next: l.next, lo: l.t - .3, hi: Math.min(l.next ?? 1e9, l.t + 12) + .8 }], i0 = Math.max(0, Math.floor((box[0].lo - .5 - from) / STEP)), i1 = Math.ceil((box[0].hi + .5 - from) / STEP), f = from + i0 * STEP;
    const x = align(A.subarray(i0 * LETTERS, i1 * LETTERS), f, box, { foreign, star: 1.5 })[0], y = b && align(B.subarray(i0 * COLS, i1 * COLS), f, box, { foreign, width: COLS, spell: phones, star: 1.5 })[0], ok = y ? apart(x, y) < .15 : x.reduce((s, w) => s + (w?.p || 0), 0) / x.length > .3;
    if (!ok) return; bv[l.i] = x.map((w, k) => { const q = y?.[k]; if (!w || !q) return w && { ...w, sure: .5 }; const S = w.s.map((e, i) => (q.s[i] ? [e[0], (e[1] + q.s[i][1]) / 2, (e[2] + q.s[i][2]) / 2] : e)); return { ...w, t: S[0]?.[1] ?? w.t, s: S, sure: .8 }; }); order(bv[l.i]);
  });
  return { lines: res, how, bv, cuts: cuts?.some(c => c.d) ? cuts : [], agree: b ? sum / Math.max(1, L.length) : null };
}

// A start is moved to the sharpest change in the voice close by, but only when that stands out. After a pause the listeners come in
// late, so there the start is where the voice comes up out of the silence.
function snap(w, S, before) {
  const { flux, loud, from } = S, tick = t => Math.round(t / TICK) - from, time = i => (i + from) * TICK;
  const near = (t, back, fwd) => { const c = tick(t); let b = -1; const lo = Math.max(1, c - Math.round(back / TICK)), hi = Math.min(flux.length - 2, c + Math.round(fwd / TICK)); for (let i = lo; i <= hi; i++) if (b < 0 || flux[i] > flux[b]) b = i; if (b < 0) return t; const around = median(flux.subarray(Math.max(0, c - 40), c + 40)); return flux[b] > around * 1.5 && flux[b] > .02 ? time(b) : t; };
  w.s.forEach((s, i) => {
    let t = s[1]; const v = s[2] - s[1];
    if (!i && w.rest) { const c = tick(t + .03), top = Math.max(...loud.subarray(Math.max(0, c), c + 40)), lo = Math.max(0, tick(Math.max(before ? before.end : -1e9, t - .22))); let j = Math.min(c, loud.length - 1); while (j > lo && loud[j] > top - 26) j--; if (j > lo && c > 0 && j < c) t = Math.min(t + .03, time(j + 1)); else t = near(t, .03, .03); }
    else t = near(t, .03, .03);
    s[1] = t; s[2] = v < .015 ? t : Math.max(t, near(s[2], .03, .03));
  });
  w.t = w.s.length ? w.s[0][1] : w.t;
}
function order(W) { let t = -1; for (const w of W) { if (!w) continue; w.s = w.s.filter((s, i) => { s[1] = Math.max(s[1], t + .01); if (i && s[1] < t + .03) return false; s[2] = Math.max(s[1], s[2]); t = s[1]; return true; }); if (w.s.length) w.t = w.s[0][1]; w.end = Math.max(w.end, t + .05); } }

// ---- how hard each syllable is sung, against the lines around it: loudness, length, pitch, and whether it lands on a beat
const NOTE = f => 69 + 12 * Math.log2(f / 440);
function weigh(H, S, pitch, beats, foreign) {
  const Y = []; H.forEach(({ w, word, line }, n) => { const info = sounds(word, 0, foreign), nx = H[n + 1]?.line === line ? H[n + 1].w.t : 1e9; w.s.forEach((s, i) => {
    const e = i + 1 < w.s.length ? w.s[i + 1][1] : Math.min(w.end, nx), a = Math.round(s[2] / TICK) - S.from, b = Math.max(a + 6, Math.min(a + 60, Math.round(e / TICK) - S.from)); let top = -100; for (let j = Math.max(0, a - 2); j < b && j < S.loud.length; j++) top = Math.max(top, S.loud[j]);
    const f = []; if (pitch) for (let j = Math.max(0, Math.floor(s[1] / pitch.step) - pitch.from); j < Math.ceil(e / pitch.step) - pitch.from && j < pitch.hz.length; j++) if (pitch.sure[j] > .5) f.push([(j + pitch.from) * pitch.step, NOTE(pitch.hz[j])]);
    const k = info.cuts.indexOf(s[0]), v = info.vowel?.[k], said = v != null ? info.sounds[v]?.s : null;
    Y.push({ s, line, loud: top, len: e - s[1], sounds: v != null ? (info.first[k + 1] ?? info.sounds.length) - info.first[k] : 2, note: f.length > 2 ? median(f.map(q => q[1])) : null, f, said, e });
  }); });
  let lo = 0, hi = 0; Y.forEach((y, n) => {
    while (Y[lo].line < y.line - 4) lo++; while (hi < Y.length && Y[hi].line <= y.line + 4) hi++; const near = Y.slice(lo, hi), rank = (g, v) => { let b = 0, c = 0; for (const q of near) { const x = g(q); if (x == null) continue; c++; if (x < v) b++; else if (x === v) b += .5; } return c > 3 ? b / c : .5; };
    const usual = q => q.len / (.09 + .045 * q.sounds), L = rank(q => q.loud, y.loud), D = rank(usual, usual(y)) * .5 + .5 * clamp((y.len - .15) / .75); let P = .5; if (y.note != null) { const line = median(near.filter(q => q.line === y.line && q.note != null).map(q => q.note)), was = Y[n - 1]?.note; P = clamp(.4 + (y.note - line) / 14 + (was != null ? clamp((y.note - was) / 12, -.25, .35) : 0)); }
    let T = .5; if (beats?.length) { let b = null; for (const q of beats) if (!b || Math.abs(q[0] - y.s[2]) < Math.abs(b[0] - y.s[2])) b = q; const d = Math.abs(b[0] - y.s[2]); T = Math.exp(-((d / .07) ** 2)) * (b[1] === 1 ? 1 : .75); }
    y.w = .4 * L + .25 * D + .2 * P + .15 * T + (y.said === 1 ? .015 : y.said === 0 ? -.015 : 0);
  });
  // spread out so that the plainest syllables around are near 0 and the strongest near 1
  lo = hi = 0; Y.forEach(y => { while (Y[lo].line < y.line - 6) lo++; while (hi < Y.length && Y[hi].line <= y.line + 6) hi++; const v = Y.slice(lo, hi).map(q => q.w).sort((p, q) => p - q), a = v[v.length * .1 | 0], b = v[Math.min(v.length - 1, v.length * .95 | 0)]; y.s[3] = +clamp((y.w - a) / Math.max(.12, b - a)).toFixed(2); const bends = turns(y); if (bends) y.s[4] = bends; });
}
// a syllable sung over several notes: [[time, note]] for each of them, so a held word can bend with the voice
function turns(y) {
  if (y.f.length < 14) return null; const out = []; let cur = null, n = 0, t0 = 0;
  for (const [t, f] of y.f) { const k = Math.round(f); if (cur != null && Math.abs(f - cur) < .8) { n++; if (n === 5 && (!out.length || out[out.length - 1][1] !== cur)) out.push([+t0.toFixed(2), cur]); } else { cur = k; n = 1; t0 = t; } }
  return out.length > 1 ? out.slice(0, 12) : null;
}
module.exports = { solve, sections, shiftAt, snap, weigh };
