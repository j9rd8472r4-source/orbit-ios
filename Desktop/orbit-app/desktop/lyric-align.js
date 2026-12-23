// When is each syllable sung? Given how likely every letter is in each 20 ms of a song (desktop/lyric-ear.js listens for that) and
// the words with rough line times, this finds the one path through the letters that fits best (CTC forced alignment), and cuts
// words into syllables. Only maths: no files, no network, no Electron. Tested in tests/lyric-align.test.js.
const STEP = 0.02, LETTERS = 31;
const VOCAB = { a: 4, b: 20, c: 23, d: 16, e: 6, f: 27, g: 17, h: 18, i: 5, j: 25, k: 14, l: 15, m: 13, n: 7, o: 8, p: 21, q: 29, r: 12, s: 11, t: 10, u: 9, v: 24, w: 22, x: 30, y: 19, z: 26, "'": 28 };
const SPELL = { ß: 'ss', œ: 'oe', æ: 'ae', ø: 'o', ł: 'l', đ: 'd', '’': "'", '`': "'", '&': 'and' };
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const number = n => n < 20 ? ONES[n] : n < 100 ? TENS[(n / 10 | 0) - 2] + (n % 10 ? ONES[n % 10] : '') : n < 1000 ? ONES[n / 100 | 0] + 'hundred' + (n % 100 ? number(n % 100) : '') : [...String(n)].map(d => ONES[d]).join('');

// the letters that are sung in a word, each with the place in the word it belongs to
function letters(word) {
  const out = []; let i = 0;
  while (i < word.length) {
    const num = /^\d+/.exec(word.slice(i));
    if (num) { const s = number(+num[0].slice(0, 6)); [...s].forEach((c, k) => out.push({ c: VOCAB[c], at: i + Math.floor(k / s.length * num[0].length) })); i += num[0].length; continue; }
    const ch = String.fromCodePoint(word.codePointAt(i)), low = ch.toLowerCase(), plain = SPELL[low] ?? low.normalize('NFD').replace(/[̀-ͯ]/g, '');
    for (const c of plain) if (VOCAB[c] != null) out.push({ c: VOCAB[c], at: i });
    i += ch.length;
  }
  return out;
}

// where each syllable of a word starts, as places in the word: one per group of vowels, with the consonant before it
const ODD = { someone: [0, 4], anyone: [0, 2, 3], everyone: [0, 4, 5], quiet: [0, 3], poem: [0, 2], lion: [0, 2], being: [0, 2], going: [0, 2], doing: [0, 2], seeing: [0, 3], idea: [0, 1, 3], real: [0], fire: [0] };
function syllables(word) {
  const odd = ODD[word.toLowerCase().replace(/[^\p{L}]+$/u, '')]; if (odd) return odd;
  const w = word.toLowerCase().normalize('NFC'), vowel = i => /[aeiouyàâäáãåèéêëìíîïòóôöõùúûüœæøýÿ]/.test(w[i] || '') && !(w[i] === 'y' && /[aeiou]/.test(w[i + 1] || '')) && !(w[i] === 'u' && w[i - 1] === 'q'), at = [];
  for (let i = 0; i < w.length; i++) if (vowel(i)) { const from = i; while (vowel(i + 1)) i++; at.push([from, i]); }
  // a silent e at the end (love, makes, loved) is not a syllable of its own, but "table" and "wanted" have one
  const last = at[at.length - 1], tail = last ? w.slice(last[0]).replace(/[^\p{L}]+$/u, '') : '';
  if (at.length > 1 && last[0] - at[at.length - 2][1] > 1 && (tail === 'e' && !/[^aeiouy]le$/.test(w.slice(0, last[1] + 1)) || tail === 'es' && !/(s|z|x|ch|sh|c|g)es/.test(w.slice(last[0] - 2)) || tail === 'ed' && !/[td]ed/.test(w.slice(last[0] - 1)))) at.pop();
  // nor is one in the middle: some-thing, lone-ly, state-ment, ev-ery
  for (let k = at.length - 2; k > 0; k--) if (at[k][0] === at[k][1] && w[at[k][0]] === 'e' && at[k][0] - at[k - 1][1] === 2 && (/^e(thing|times?|body|where|one|day|how|ly|ment|ments|less|ful|ness|self)\b/.test(w.slice(at[k][0])) || /^every/.test(w) && at[k][0] === 2)) { at.splice(k, 1); }
  const cuts = [0];
  for (let k = 1; k < at.length; k++) {
    const a = at[k - 1][1] + 1, b = at[k][0]; let c = b - 1;                      // one consonant goes with the next vowel
    if (b - a >= 2 && /^(ch|sh|th|ph|wh|ck|[bcdfgkpt][rl]|s[ptkc])$/.test(w.slice(b - 2, b)) && w.slice(b - 2, b) !== 'ck' && w.slice(b - 2, b) !== 'tl') c = b - 2;
    if (b === a) c = b;
    while (c > cuts[cuts.length - 1] && !/[\p{L}]/u.test(w[c] || '')) c++;
    if (c > cuts[cuts.length - 1]) cuts.push(c);
  }
  return cuts;
}

// lines: [{ t, next, words: ['...'] }] with t good to within `slack` seconds. E: log-likelihoods, LETTERS for each step, starting at `from` s.
// Gives for each line [{ t, end, s: [[place in the word, time]], p }] (null for a word nothing was heard for); p is how sure it is, 0 to 1.
function align(E, from, lines, { slack = .9, longest = 12 } = {}) {
  const T = E.length / LETTERS | 0, S = [], words = [];
  lines.forEach((l, n) => {
    const lo = l.t - slack, hi = Math.min(l.next ?? 1e9, l.t + longest) + slack; let some = false;
    l.words.forEach((w, k) => { const ls = letters(w), x = { n, k, w, ls, p: S.length + 1 }; words.push(x); ls.forEach((q, i) => { S.push({ v: 0, lo, hi, cost: some || i ? .05 : 0 }); S.push({ v: q.c, lo, hi, cost: 0 }); some = true; }); });
  });
  if (!S.length || !T) return lines.map(l => l.words.map(() => null));
  S.push({ v: 0, lo: -1e9, hi: 1e9, cost: 0 });
  const N = S.length, NO = -1e18, back = new Uint8Array(N * T); let A = new Float64Array(N).fill(NO), B = new Float64Array(N), first = 0; A[0] = 0;
  for (let t = 0; t < T; t++) {
    const now = from + t * STEP, o = t * LETTERS; B.fill(NO); while (first < N - 1 && S[first].hi < now - 3) first++;
    for (let s = Math.max(0, first - 2); s < N; s++) {
      const st = S[s]; if (st.lo > now + .1 && st.v) break;
      let v = A[s], k = 0; if (s > 0 && A[s - 1] > v) { v = A[s - 1]; k = 1; } if (s > 1 && st.v && S[s - 2].v !== st.v && A[s - 2] > v) { v = A[s - 2]; k = 2; }
      if (v <= NO / 2) continue; B[s] = v + E[o + st.v] - st.cost - (st.v && (now < st.lo || now > st.hi) ? 6 : 0); back[t * N + s] = k;
    }
    [A, B] = [B, A];
  }
  let s = N - 1; if (A[N - 2] > A[s]) s = N - 2; if (A[s] <= NO / 2) return lines.map(l => l.words.map(() => null));
  const at = new Float64Array(N).fill(-1), stop = new Float64Array(N).fill(-1), best = new Float64Array(N).fill(-50);
  for (let t = T - 1; t >= 0 && s >= 0; t--) { at[s] = t; if (stop[s] < 0) stop[s] = t; best[s] = Math.max(best[s], E[t * LETTERS + S[s].v]); s -= back[t * N + s]; }
  const out = lines.map(l => l.words.map(() => null)), LEAD = .012;   // letters peak a little after the sound starts
  for (const x of words) {
    if (!x.ls.length || at[x.p] < 0) continue;
    const time = i => from + at[x.p + 2 * i] * STEP - LEAD, cuts = syllables(x.w), syl = []; let sure = 0; x.ls.forEach((_, i) => { sure += Math.exp(best[x.p + 2 * i]); });
    for (const c of cuts) { const i = c ? x.ls.findIndex(q => q.at >= c) : 0; if (i >= 0 && (!syl.length || time(i) > syl[syl.length - 1][1] + .03)) syl.push([c, time(i)]); }
    out[x.n][x.k] = { t: time(0), end: from + (stop[x.p + 2 * (x.ls.length - 1)] + 1) * STEP, s: syl, p: sure / x.ls.length };
  }
  return out;
}
module.exports = { align, letters, syllables, STEP, LETTERS };
