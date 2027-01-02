// From what the listeners heard to times that can be trusted. Two of them listen to the voice: one hears letters (A, Meta's MMS), one
// hears speech sounds (B, wav2vec2 espeak). Their mistakes have almost nothing to do with each other, so where they agree both are
// right, and where they don't something is wrong: those places are done again, and what still doesn't agree is shown more plainly.
// Then every syllable gets its weight (how hard it is sung). Moving each start to the nearest jump in the voice was tried and measured: it
// made the times worse, so it isn't done. The numbers below were set on 15 songs with hand-made times and checked on 9 others.
// Only maths: no files, no network, no Electron. Tested in tests/lyric-solve.test.js.
const { align, letters, phones, STEP, LETTERS, COLS } = require('./lyric-align'), { sounds, isVowel } = require('./lyric-sounds'), { TICK } = require('./lyric-shape');
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const AGREE = .06, APART = .16, TOWARDS = .6, GLIDE = .02, PULL = 6, ONE = .2;   // seconds apart that counts as the same, and as a mistake; how far to lean to B; a word that opens on a vowel is heard this much late

// ---- line times from the internet can belong to another version of the song: all late, or late from some point on
function sections(lines, heard) {   // heard: [{ t: the line's time, d: how far off it was found, w: how sure }]
  const H = heard.filter(h => h.w > 0), mode = L => { let b = 0, bn = -1; for (const h of L) { const n = L.reduce((s, q) => s + (Math.abs(q.d - h.d) < .35 ? q.w : 0), 0); if (n > bn) { bn = n; b = h.d; } } const near = L.filter(q => Math.abs(q.d - b) < .35); return { d: median(near.map(q => q.d)), n: near.length, part: near.length / L.length }; };
  if (H.length < 4) return null; const all = mode(H); let best = { score: all.n + 3, cut: [[-1e9, all]] };
  for (let i = 4; i <= H.length - 4; i++) { const a = mode(H.slice(0, i)), b = mode(H.slice(i)); if (Math.abs(a.d - b.d) > .45 && a.part > .6 && b.part > .6 && a.n + b.n > best.score) best = { score: a.n + b.n, cut: [[-1e9, a], [(H[i - 1].t + H[i].t) / 2, b]] }; }
  if (best.cut.reduce((s, c) => s + c[1].n, 0) < H.length * .55) return null;
  return best.cut.map(([t, m]) => ({ t, d: Math.abs(m.d) > .3 ? +m.d.toFixed(2) : 0 }));
}
// Only the start of the song has been heard, up to `sofar`: are the times late already? All lines are moved together, a bit at a time, and
// where the most words are heard, the words themselves say by how much. Two lines, and half of all, have to agree, or it can't be told (null).
// In 600 starts (15 songs with right and wrong times) that was right 321 times and wrong twice, and it never moved times that were right.
function late({ A, from, lines, sofar }) {
  const text = lines.flatMap(l => l.words), foreign = text.filter(w => sounds(w).known).length < text.length * .7; let best = null;
  for (let d = -5; d < 5.7; d += .4) {
    const L = lines.map(l => ({ ...l, t: l.t + d, next: l.next == null ? null : l.next + d })).filter(l => l.t < sofar - .3 && l.t > from - 1); if (!L.length) continue; let v = 0; const off = [];
    align(A, from, L, { slack: .55, star: 2.5, open: true, foreign }).forEach((r, n) => { const W = r.filter(Boolean); r.forEach((w, k) => { if (w) v += L[n].words[k].length * (w.p - .1); }); if (r[0] && W.reduce((s, w) => s + w.p, 0) / W.length > .1) off.push(r[0].t - (L[n].t - d)); });
    if (!best || v > best.v) best = { v, off, L };
  }
  if (!best || best.v < .05 * best.L.reduce((s, l) => s + l.words.join('').length, 0)) return null; const d = median(best.off); if (best.off.filter(x => Math.abs(x - d) < .45).length < Math.max(2, best.L.length / 2)) return null; return [{ t: -1e9, d: Math.abs(d) > .3 ? +d.toFixed(2) : 0 }];
}
// a line with the same words as one close by says nothing about how far off the times are: it fits in several places
const repeats = lines => { const W = lines.map(l => new Set(l.words.map(w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean))); return W.map((a, n) => { for (let i = Math.max(0, n - 4); i <= Math.min(W.length - 1, n + 4); i++) if (i !== n) { let c = 0; for (const w of a) if (W[i].has(w)) c++; if (c >= Math.max(1, Math.min(a.size, W[i].size) * .6)) return true; } return false; }); };
const shiftAt = (cuts, t) => { let d = 0; for (const c of cuts || []) if (t >= c.t) d = c.d; return d; };

// a line as it is written: the words in brackets back in their places, each bracket marked as one that may be left out
function written(l) {
  if (!l.bv?.length) return l; const words = [], opt = [], main = [], back = []; let b = 0, g = 0, was = -1; const at = k => l.at?.[k] ?? l.words.length;
  for (let k = 0; k <= l.words.length; k++) { for (; b < l.bv.length && (at(b) <= k || k === l.words.length); b++) { if (at(b) !== was) { g++; was = at(b); } back.push(words.length); words.push(l.bv[b]); opt.push(g); } if (k < l.words.length) { main.push(words.length); words.push(l.words[k]); opt.push(0); } }
  return { ...l, words, opt, main, back, said: l.words };
}
// side: what is heard in the singing without its middle, { A, B } like the voice itself: backing voices are usually spread to the sides and
// the lead is in the middle, so words sung right over the lead can be heard there.
// sofar: the song has been heard up to here, and a line that is still being sung may be given too. skip: see lyric-align.js
// A phrase in brackets counts when most of its words were heard by both listeners in the same place (a choir blurs some of them). A word the lead
// sings at that very moment proves nothing. Gives the words, the ones in doubt set between the others, or null.
const MOST = .6, bare = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// Two listeners that put a word within a twentieth of a second of each other are believed when only one of them is clear about it; `few` words at least.
function most(words, x, y, clear, lead, few = 9) {
  const W = words.map((w, k) => { const p = x[k], q = y[k]; if (!p || !q) return null; const d = Math.abs(p.t - q.t), tight = d <= .05 && Math.max(p.p, q.p) >= .1 && Math.min(p.p, q.p) >= .005; if (!(d <= .1 && Math.min(p.p, q.p) >= clear) && !tight) return null; const t = (p.t + q.t) / 2; if (lead.some(u => bare(u.word) === bare(w) && Math.abs(u.t - t) < .25)) return null; return { ...p, t, end: (p.end + q.end) / 2, sure: .7, clear: Math.min(p.p, q.p) >= clear, s: p.s.map((e, i) => (q.s[i] ? [e[0], (e[1] + q.s[i][1]) / 2, (e[2] + q.s[i][2]) / 2] : e)) }; });
  const sure = W.map((w, k) => (w ? k : -1)).filter(k => k >= 0); if (sure.length < words.length * MOST || sure.length < few && !sure.every(k => W[k].clear) || sure.reduce((n, k) => n + bare(words[k]).length, 0) < 4) return null;
  return W.map((w, k) => { if (w) return w; const a = sure.filter(i => i < k).pop(), b = sure.find(i => i > k), t = a == null ? W[b].t - .25 * (b - k) : b == null ? W[a].end + .25 * (k - a - 1) : W[a].t + (W[b].t - W[a].t) * (k - a) / (b - a); return { t, end: t + .22, rest: false, sure: .3, p: 0, s: [[0, t, t]] }; });
}
function solve({ A, B = null, from, lines: given0, shape = null, pitch = null, beats = null, cuts: given = null, whole = false, sofar = 1e9, skip, side = null }) {
  const lines = given0.map(written);
  const open = sofar < 1e8, ear = (L, which, o = {}) => (which === 'a' ? align(A, from, L, { foreign, pull: PULL, open, skip, ...o }) : align(B, from, L, { foreign, pull: PULL, open, skip, width: COLS, spell: phones, ...o })), again = repeats(given0);
  const text = given0.flatMap(l => l.words), foreign = text.filter(w => sounds(w).known).length < text.length * .7;
  // 1. where the lines are
  let cuts = given; if (!cuts && lines.length >= 4) {
    const wide = (slack, star) => { const w = B && !foreign ? 'b' : 'a', L = lines.map(l => ({ ...l })); return ear(L, w, { slack, star, pull: 0 }).map((r, n) => { const p = r.reduce((s, q) => s + (q?.p || 0), 0) / Math.max(1, r.length); return { t: lines[n].t, d: r[0] ? r[0].t - lines[n].t : 0, w: r[0] && p > .1 && !again[n] ? 1 : 0 }; }); };
    cuts = sections(lines, wide(3.6, 2.5)); if (!cuts && whole) cuts = sections(lines, wide(14, 2.5));
  }
  const L = lines.map(l => ({ ...l, t: l.t + shiftAt(cuts, l.t), next: l.next == null ? null : l.next + shiftAt(cuts, l.next - .01) }));
  // 2. both listen
  const a = ear(L, 'a', { star: 3 }), b = B ? ear(L, 'b', { star: 3 }) : null;
  const off = (p, q) => (p && q ? Math.abs(p.t - q.t) : 1), apart = (x, y) => x.reduce((s, w, k) => s + (w || y[k] ? Math.min(.6, off(w, y[k])) : 0), 0) / Math.max(1, x.length);
  if (b) {   // 3. do the lines they don't agree on again, held between the words around them that they do agree on
    const bad = L.map((l, n) => (l.next ?? 0) + .3 <= sofar && a[n].filter((w, k) => off(w, b[n][k]) > APART && (w || b[n][k])).length > Math.max(0, l.words.length * .2)), good = (n, k) => a[n][k] && off(a[n][k], b[n][k]) < AGREE;
    for (let n = 0; n < L.length; n++) {
      if (!bad[n]) continue; let z = n; while (bad[z + 1] && z - n < 3) z++;
      let lo = L[n].t - 3, hi = Math.min(L[z].next ?? 1e9, L[z].t + 12) + 3; for (let i = n - 1; i >= Math.max(0, n - 2); i--) for (let k = L[i].words.length - 1; k >= 0; k--) if (good(i, k)) { lo = Math.max(lo, a[i][k].end - .05); i = -1; break; } for (let i = z + 1; i <= Math.min(L.length - 1, z + 2); i++) for (let k = 0; k < L[i].words.length; k++) if (good(i, k)) { hi = Math.min(hi, a[i][k].t + .05); i = 1e9; break; }
      if (hi - lo < .5) { n = z; continue; }
      const some = L.slice(n, z + 1), i0 = Math.max(0, Math.floor((lo - .5 - from) / STEP)), cutA = A.subarray(i0 * LETTERS, Math.ceil((hi + .5 - from) / STEP) * LETTERS), cutB = B.subarray(i0 * COLS, Math.ceil((hi + .5 - from) / STEP) * COLS), f = from + i0 * STEP;
      const box = some.map((l, i) => ({ ...l, lo: Math.max(lo, l.t - 2.5), hi: Math.min(hi, Math.max(l.next ?? 0, l.t + 2) + 2.5) }));
      const tries = [[{ star: 0 }, box], [{ star: 2 }, box], [{ star: 5 }, box], [{ star: 2, way: 1 }, box], [{ star: 2 }, some.map(l => ({ ...l, lo, hi }))]];
      let had = some.reduce((s, _, i) => s + apart(a[n + i], b[n + i]), 0), was = had;
      for (const [o, ls] of tries) { const x = align(cutA, f, ls, { foreign, pull: PULL, skip, ...o }), y = align(cutB, f, ls, { foreign, pull: PULL, skip, width: COLS, spell: phones, ...o }), v = ls.reduce((s, _, i) => s + apart(x[i], y[i]), 0); if (v < had - .02 * some.length && v < was * .8) { had = v; x.forEach((r, i) => { a[n + i] = r; b[n + i] = y[i]; }); } }
      n = z;
    }
  }
  // 4. one time for every syllable
  const res = {}, how = {}, bv = {}, H = []; let sum = 0;
  L.forEach((l, n) => {
    let same = 0, seen = 0; const W0 = l.words.map((w, k) => {
      const p = a[n][k], q = b?.[n][k]; if (!p && !q) return null; const d = off(p, q); let r;
      if (!b) r = { ...p, sure: clamp(p.p * 1.6) }; else if (!p || !q) r = { ...(p || q), sure: .2 }; else {
        // far apart: the one with the clearer sound, and it says so
        const w = d <= APART ? TOWARDS : (q.p + .02) / (p.p + q.p + .04) > .4 ? 1 : 0, m = (x, y) => x + (y - x) * w, S = q.s.length >= p.s.length ? q.s : p.s;
        r = { t: m(p.t, q.t), end: m(p.end, q.end), rest: p.rest && q.rest, sure: clamp(1 - (d - .03) / .25), p: Math.max(p.p, q.p), s: S.map(e => { const u = p.s.find(x => x[0] === e[0]), v = q.s.find(x => x[0] === e[0]); return !u || !v ? e : [e[0], m(u[1], v[1]), m(u[2], v[2])]; }) };
      }
      if (!l.opt?.[k]) { seen++; if (d < .12 || !b) same++; } return r;
    });
    W0.forEach((w, k) => { if (!w) return; const open = sounds(l.words[k], 0, foreign).sounds[0]?.p; if (w.s.length && (isVowel(open) || open === 'Y')) { w.t -= GLIDE; w.s[0][1] -= GLIDE; } const after = W0.slice(k + 1).find(Boolean); w.end = Math.max(w.t + .05, Math.min(w.end, after ? Math.max(w.t + .05, after.t) : 1e9)); });
    // a bracket stands when it was read whole and, with two listeners, both put it in the same place
    if (l.back) for (const g of new Set(l.opt.filter(Boolean))) { const at = l.back.filter(k => l.opt[k] === g), P = at.map(k => W0[k]), ok = P.every(Boolean) && (b ? at.reduce((s, k) => s + Math.min(.5, off(a[n][k], b[n][k])), 0) / at.length < .15 : P.reduce((s, w) => s + w.p, 0) / P.length > ONE); part = !ok && b ? most(at.map(k => l.words[k]), at.map(k => a[n][k]), at.map(k => b[n][k]), .12, []) : null; at.forEach((k, z) => { (bv[l.i] ??= Array(l.back.length).fill(null))[l.back.indexOf(k)] = ok ? W0[k] : part ? part[z] : null; }); }
    const W = l.main ? l.main.map(k => W0[k]) : W0, said = l.said || l.words;
    order(W); res[l.i] = W; how[l.i] = !b ? (seen ? 2 : 0) : !seen || same < seen * .34 ? 0 : same < seen * .67 ? 1 : 2; sum += same / Math.max(1, said.length); W.forEach((w, k) => w && H.push({ w, word: said[k], line: n }));
  });
  if (shape) weigh(H, shape, pitch, beats, foreign);
  // 5. brackets that were not found in their turn: sung over the lead, perhaps. Only if both listeners hear them at the sides, in the same place
  const open2 = []; L.forEach((l, n) => {
    if (!l.back || !bv[l.i]) return; const W = res[l.i].filter(Boolean), nx = L[n + 1] && res[L[n + 1].i]?.find(Boolean), groups = [...new Set(l.opt.filter(Boolean))], lo = W.length ? W[0].t - (l.opt[0] ? 2.5 : .2) : l.t - .5, hi = (nx ? nx.t : l.next ?? l.t + 6) + 1.5;
    for (const g of groups) {
      const at = l.back.filter(k => l.opt[k] === g), put = at.map(k => l.back.indexOf(k)); if (bv[l.i][put[0]]) continue; open2.push({ i: l.i, lo, hi }); if (!b) continue;
      const i0 = Math.max(0, Math.floor((lo - .3 - from) / STEP)), i1 = Math.ceil((hi + .4 - from) / STEP), box = [{ words: at.map(k => l.words[k]), t: lo, next: null, lo, hi }], o = { foreign, star: 2 };
      const hear = (a, b) => [align(a.subarray(i0 * LETTERS, i1 * LETTERS), from + i0 * STEP, box, o)[0], align(b.subarray(i0 * COLS, i1 * COLS), from + i0 * STEP, box, { ...o, width: COLS, spell: phones })[0]], sure = q => q.reduce((s, w) => s + (w?.p || 0), 0) / q.length;
      const lead = [l, L[n + 1]].flatMap(q => (q ? res[q.i].map((w, k) => w && { t: w.t, word: (q.said || q.words)[k] }).filter(Boolean) : [])); let got = null;
      if (side?.B) { const [x, y] = hear(side.A, side.B), both = x.every(Boolean) && y.every(Boolean) && apart(x, y) <= .1 && Math.min(sure(x), sure(y)) >= .12; got = most(box[0].words, x, y, both ? 0 : .05, both ? [] : lead, 2); }
      if (!got) got = most(box[0].words, ...hear(A, B), .12, lead, 3);   // or in the voice itself, where the lead is holding a note or has stopped
      if (got) put.forEach((z, k) => { bv[l.i][z] = got[k]; });
    }
  });
  for (const i in bv) if (bv[i].some(Boolean)) order(bv[i]); else delete bv[i];
  return { lines: res, how, bv, missing: open2, cuts: cuts?.some(c => c.d) ? cuts : [], agree: b ? sum / Math.max(1, L.length) : null };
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
module.exports = { solve, late, sections, shiftAt, weigh };
