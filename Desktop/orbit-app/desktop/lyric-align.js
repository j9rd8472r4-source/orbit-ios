// When is each syllable sung? Given how likely every letter (or speech sound) is in each 20 ms of a song, which desktop/lyric-ear.js
// listens for, and the words with rough line times, this finds the one path that fits best (CTC forced alignment). Only maths: no
// files, no network, no Electron. Tested in tests/lyric-align.test.js. What is done with the answers is in lyric-solve.js.
const { sounds, latin, number, SOUNDS } = require('./lyric-sounds');
const STEP = 0.02, LETTERS = 31, COLS = SOUNDS.length + 1, COL = new Map(SOUNDS.map((p, i) => [p, i + 1]));
const VOCAB = { a: 4, b: 20, c: 23, d: 16, e: 6, f: 27, g: 17, h: 18, i: 5, j: 25, k: 14, l: 15, m: 13, n: 7, o: 8, p: 21, q: 29, r: 12, s: 11, t: 10, u: 9, v: 24, w: 22, x: 30, y: 19, z: 26, "'": 28 };

// what is listened for in a word, in order: { c: which column, at: the place in the word, y: which syllable, v: true for its vowel }
const mark = (T, cuts, hits) => { let y = 0; for (const q of T) { while (y < cuts.length - 1 && q.at >= cuts[y + 1]) y++; q.y = y; q.v = q.at >= hits[y]; } return T; };
function letters(word, way = 0, foreign = false) {
  const out = []; let i = 0;
  for (const part of word.split(/(\d+)/)) {
    if (/^\d/.test(part)) { const s = number(+part.slice(0, 6)).join(''); [...s].forEach((c, k) => out.push({ c: VOCAB[c], at: i + Math.floor(k / s.length * part.length) })); }
    else for (const q of latin(part)) for (const c of q.x) if (VOCAB[c] != null) out.push({ c: VOCAB[c], at: i + q.at });
    i += part.length;
  }
  const s = sounds(word, way, foreign); return mark(out, s.cuts, s.hits);
}
function phones(word, way = 0, foreign = false) {
  const s = sounds(word, way, foreign), T = s.sounds.map(q => ({ c: COL.get(q.p), at: q.at })); if (!s.first) return mark(T, s.cuts, s.hits);
  T.forEach((q, i) => { let y = 0; while (y < s.first.length - 1 && i >= s.first[y + 1]) y++; q.y = y; q.v = i >= s.vowel[y]; }); return T;
}
const syllables = word => sounds(word).cuts;

// lines: [{ t, next, words: ['...'] }] with t good to within `slack` seconds. E: log-likelihoods, `width` for each step, starting at `from` s.
// Gives for each line [{ t, end, s: [[place in the word, start, vowel]], p }] (null for a word nothing was heard for); p is how sure
// the listener is, 0 to 1. star: between lines, anything else may be sung (ad-libs); the number is how much less likely that has to be.
// pull: how much a line would rather start near its own time, for each second away from it: a line that is sung again and again fits
// every repeat about as well, and only its time says which one it is.
// Letters are heard as short spikes; measured on real songs, a sound starts where its spike does, and lasts until the next one.
const REST = .3;
function align(E, from, lines, { slack = .9, longest = 12, width = LETTERS, spell = letters, star = 0, way = 0, foreign = false, pull = 0 } = {}) {
  const T = E.length / width | 0, S = [], words = [], none = () => lines.map(l => l.words.map(() => null));
  lines.forEach((l, n) => {
    const lo = (l.lo ?? l.t - slack), hi = l.hi ?? Math.min(l.next ?? 1e9, l.t + longest) + slack; let some = false;
    l.words.forEach((w, k) => { const ls = spell(w, way, foreign), x = { n, k, w, ls, p: S.length + 1 }; words.push(x); ls.forEach((q, i) => { S.push({ v: 0, lo, hi, cost: some || i ? .05 : 0, star: !!star && !some && !i }); S.push({ v: q.c, lo, hi, cost: 0, home: some ? null : l.t }); some = true; }); });
  });
  if (!S.length || !T) return none();
  S.push({ v: 0, lo: -1e9, hi: 1e9, cost: 0, star: !!star });
  let any = null; if (star) { any = new Float32Array(T); for (let t = 0; t < T; t++) { let m = -99; for (let c = 1; c < width; c++) m = Math.max(m, E[t * width + c]); any[t] = m - star; } }
  const N = S.length, NO = -1e18, back = new Uint8Array(N * T); let A = new Float64Array(N).fill(NO), B = new Float64Array(N).fill(NO), first = 0, end = 1; A[0] = 0;
  const V = Int32Array.from(S, s => s.v), LO = Float64Array.from(S, s => s.lo), HI = Float64Array.from(S, s => s.hi);
  for (let t = 0; t < T; t++) {
    const now = from + t * STEP, o = t * width; while (first < N - 1 && HI[first] < now - 3) first++;
    const a = Math.max(0, first - 2), z = Math.min(N, end + 2); let top = end;
    for (let s = a; s < z; s++) {
      const c = V[s], P = pull && c && S[s].home != null ? pull * Math.min(3, Math.max(0, Math.abs(now - S[s].home) - .35)) : 0; if (LO[s] > now + .1 && c) { B[s] = NO; if (s >= end) break; continue; }
      let v = A[s], k = 0; if (s > 0 && A[s - 1] - P > v) { v = A[s - 1] - P; k = 1; } if (s > 1 && c && V[s - 2] !== c && A[s - 2] - P > v) { v = A[s - 2] - P; k = 2; }
      if (v <= NO / 2) { B[s] = NO; continue; }
      const e = S[s].star ? Math.max(E[o], any[t]) : E[o + c]; B[s] = v + e - S[s].cost - (c && (now < LO[s] || now > HI[s]) ? 6 : 0); back[t * N + s] = k; if (s >= top) top = s + 1;
    }
    for (let s = Math.max(0, a - 2); s < a; s++) B[s] = NO;
    end = top; const q = A; A = B; B = q;
  }
  let s = N - 1; if (A[N - 2] > A[s]) s = N - 2; if (!(A[s] > NO / 2)) return none();
  const at = new Float64Array(N).fill(-1), stop = new Float64Array(N).fill(-1), best = new Float64Array(N).fill(-50);
  for (let t = T - 1; t >= 0 && s >= 0; t--) { at[s] = t; if (stop[s] < 0) stop[s] = t; best[s] = Math.max(best[s], E[t * width + V[s]]); s -= back[t * N + s]; }
  // a sound lasts until the next one, unless there is a real pause between them
  let last = null; for (const x of words) for (let i = 0; i < x.ls.length; i++) {
    const q = x.p + 2 * i, z = { a: at[q] - .6, b: stop[q] + 1.6, rest: true }; if (at[q] < 0) continue;
    if (last) { const gap = at[q] - last.stop - 1; if (gap <= REST / STEP) { z.a = at[q]; last.z.b = z.a; z.rest = false; } } x.ls[i].z = z; last = { stop: stop[q], z };
  }
  const out = none(), time = f => from + f * STEP;
  for (const x of words) {
    if (!x.ls.length || !x.ls[0].z) continue; const syl = [], y1 = x.ls[x.ls.length - 1].y; let sure = 0; x.ls.forEach((_, i) => { sure += Math.exp(best[x.p + 2 * i]); });
    const cuts = sounds(x.w, way, foreign).cuts; for (let y = 0; y <= y1; y++) { const f = x.ls.find(q => q.y === y && q.z), v = x.ls.find(q => q.y === y && q.v && q.z) || f; if (f) syl.push([cuts[y] ?? 0, time(f.z.a), Math.max(time(f.z.a), time(v.z.a))]); }
    out[x.n][x.k] = { t: time(x.ls[0].z.a), end: time((x.ls[x.ls.length - 1].z || x.ls[0].z).b), rest: x.ls[0].z.rest, s: syl, p: sure / x.ls.length };
  }
  return out;
}
module.exports = { align, letters, phones, syllables, STEP, LETTERS, COLS, COL };
