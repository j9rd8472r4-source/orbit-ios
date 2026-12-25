'use strict';
// How a word sounds (the desktop's lyric-sounds.js): its speech sounds, which letters make each of them, where its syllables begin and which
// one is stressed. English comes from the CMU Pronouncing Dictionary (sounds.gz, licence in FONT-LICENSES.txt); other words are read from
// their spelling. vibes-term.js uses it to cut and weigh the words. OrbitSounds.ready: when the dictionary is in (or can't be).
(() => {
const VOWELS = 'AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW'.split(' '), CONS = 'B CH D DH F G HH JH K L M N NG P R S SH T TH V W Y Z ZH'.split(' ');
const SOUNDS = [...VOWELS, ...CONS], isVowel = p => VOWELS.includes(p);   // the phoneme listener's columns, after the blank (lyric-ear.js)
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&()*+-./:;<=>?@[]^_{|}~';
let text = '';
const ready = (async () => {
  if (!window.DecompressionStream) return; const r = await fetch('sounds.gz'); if (!r.ok) return;   // iOS before 16.4 reads every word from its spelling
  text = new TextDecoder('latin1').decode(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); known.clear(); made.clear();
})().catch(() => {});
// its lines are in order, so a word is found by halving
function find(w) {
  let lo = 0, hi = text.length; while (lo < hi) { const m = lo + hi >> 1, a = text.lastIndexOf('\n', m - 1) + 1, z = text.indexOf(' ', a); if (z < 0) return null; const k = text.slice(a, z); if (k === w) { const e = text.indexOf('\n', z); return text.slice(z + 1, e < 0 ? text.length : e); } if (k < w) { const e = text.indexOf('\n', z); if (e < 0) return null; lo = e + 1; } else hi = a; } return null;
}
const decode = s => [...s].map(c => { const i = SIGNS.indexOf(c); return i < 45 ? { p: VOWELS[i / 3 | 0], s: i % 3 } : { p: CONS[i - 45] }; });
// sung words the dictionary doesn't have
const SUNG = { "'cause": 'K AH1 Z', "'cuz": 'K AH1 Z', "'til": 'T IH1 L', "'em": 'AH0 M', "'bout": 'B AW1 T', "'round": 'R AW1 N D', gimme: 'G IH1 M IY0', lemme: 'L EH1 M IY0', dunno: 'D AH0 N OW1', gotta: 'G AA1 T AH0', wanna: 'W AA1 N AH0', gonna: 'G AH1 N AH0', imma: 'AY1 M AH0', tryna: 'T R AY1 N AH0', finna: 'F IH1 N AH0', kinda: 'K AY1 N D AH0', outta: 'AW1 T AH0', oughta: 'AO1 T AH0', shoulda: 'SH UH1 D AH0', coulda: 'K UH1 D AH0', woulda: 'W UH1 D AH0', whatcha: 'W AH1 CH AH0', gotcha: 'G AA1 CH AH0', "y'all": 'Y AO1 L', whoa: 'W OW1', woah: 'W OW1', ooh: 'UW1', oooh: 'UW1', ohh: 'OW1', ahh: 'AA1', mmm: 'M', hmm: 'HH M', la: 'L AA1', na: 'N AA1', da: 'D AA1', doo: 'D UW1', ay: 'EY1', ayy: 'EY1', ayo: 'EY1 OW0', yeah: 'Y AE1', yea: 'Y EY1', nah: 'N AA1', uh: 'AH1', huh: 'HH AH1', ya: 'Y AH0' };
const known = new Map();
function lookup(w) {   // every way the dictionary says a word, the usual one first
  if (known.has(w)) return known.get(w); let r = null;
  if (Object.hasOwn(SUNG, w)) r = [SUNG[w].split(' ').map(x => (/\d/.test(x) ? { p: x.slice(0, -1), s: +x.slice(-1) } : { p: x }))];
  else if (/^[a-z][a-z']*$/.test(w)) { const d = find(w); if (d) r = d.split(' ').map(decode); }
  if (known.size > 5000) known.clear(); known.set(w, r); return r;
}
const add = (r, ...e) => r && r.map(q => [...q, ...e]);
function english(w) {
  let r = lookup(w); if (r) return r;
  const bare = w.replace(/^'+|'+$/g, ''); if (bare !== w && (r = lookup(bare))) return r;
  if (/in'?$/.test(w) && (r = lookup(w.replace(/in'?$/, 'ing')))) return r.map(q => [...q.slice(0, -1), { p: 'N' }]);   // lovin'
  const ends = (b, f) => { const q = lookup(b); return q && q.map(f); }, hiss = q => /^(S|Z|SH|ZH|CH|JH)$/.test(q[q.length - 1].p), deaf = q => /^(P|T|K|F|TH)$/.test(q[q.length - 1].p);
  const s = /^(.+?)'?s$/.exec(w); if (s && (r = ends(s[1], q => (hiss(q) ? [...q, { p: 'IH', s: 0 }, { p: 'Z' }] : [...q, { p: deaf(q) ? 'S' : 'Z' }])))) return r;
  if (/ed$/.test(w) && (r = lookup(w.slice(0, -2)) || lookup(w.slice(0, -1)))) return r.map(q => { const z = q[q.length - 1].p; return z === 'T' || z === 'D' ? [...q, { p: 'IH', s: 0 }, { p: 'D' }] : [...q, { p: deaf(q) || hiss(q) && z !== 'Z' ? 'T' : 'D' }]; });
  if (/ing$/.test(w) && (r = lookup(w.slice(0, -3)) || lookup(w.slice(0, -3) + 'e'))) return add(r, { p: 'IH', s: 0 }, { p: 'NG' });
  const long = w.replace(/(.)\1{2,}/g, '$1$1'), short = w.replace(/(.)\1+/g, '$1'); if (long !== w && (r = lookup(long) || lookup(short))) return r;   // sooooo
  for (let i = w.length - 3; i > 2; i--) { const a = lookup(w.slice(0, i)), b = a && lookup(w.slice(i)); if (b) return [[...a[0], ...b[0]]]; }   // two words in one
  return null;
}

// ---- which letters make each sound: the cheapest way to lay the sounds over the spelling
const SPELT = Object.fromEntries(Object.entries({
  AA: 'a o ah aa al au ea ho', AE: 'a au ai ea', AH: 'u o a e i ou oo ia io ea ai y ie au oe he', AO: 'o a au aw ou oa ough augh al oo', AW: 'ou ow ough au', AY: 'i y ie igh ye uy eye ei ai ig is ui', EH: 'e ea a ai ie ue eo ei u hei', ER: 'er ir ur or ar ear our re ere yr r eur err urr ure o', EY: 'a ai ay ei ey ea eigh et e aigh ee ae eh', IH: 'i y e a ui ee u o ie ea hi', IY: 'e ee ea y ie i ey ei eo ae eye', OW: 'o ow oa oe ough ou eau ew oh owe', OY: 'oi oy', UH: 'u oo ou o', UW: 'u oo ew ue ou o ui ough oe wo eu ooh ieu',
  B: 'b bb', CH: 'ch tch t c cc', D: 'd dd ld', DH: 'th the', F: 'f ff ph gh lf', G: 'g gg gh gu x', HH: 'h wh', JH: 'j g dg d gg', K: 'k c ck ch cc q qu x kh lk que', L: 'l ll', M: 'm mm mb mn lm', N: 'n nn kn gn mn pn', NG: 'ng n ngue', P: 'p pp', R: 'r rr wr rh', S: 's ss c sc st ps z x', SH: 'sh ti ci s ss ch si c sci t', T: 't tt bt pt th d', TH: 'th', V: 'v vv f', W: 'w wh u o', Y: 'y i j', Z: 'z zz s ss x', ZH: 's si g z ti',
}).map(([k, v]) => [k, new Set(v.split(' '))]));
function spread(w, P) {   // the place in the word where each sound begins
  const n = w.length, m = P.length, A = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(1e9)), from = A.map(r => new Int16Array(r.length).fill(-1)); A[0][0] = 0;
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const v = A[j][i]; if (v > 1e8) continue;
    if (i < n) { const c = v + (w[i] === 'e' && i === n - 1 ? .1 : /[a-z]/.test(w[i]) ? .7 : .05); if (c < A[j][i + 1]) { A[j][i + 1] = c; from[j][i + 1] = -2; } }   // a letter that is silent
    if (j < m) for (let k = 0; k <= 4 && i + k <= n; k++) { const q = w.slice(i, i + k), c = v + (k === 0 ? (P[j].p === 'Y' || P[j].p === 'W' || (P[j].p === 'S' && w[i - 1] === 'x') || (P[j].p === 'AH' && /^le?/.test(w.slice(i))) ? .4 : 1.6) : SPELT[P[j].p].has(q) ? .02 * (4 - k) : k > 1 && q[k - 1] === 'e' && !isVowel(P[j].p) && SPELT[P[j].p].has(q.slice(0, -1)) ? .15 : k === 1 ? 1.5 : 9); if (c < A[j + 1][i + k]) { A[j + 1][i + k] = c; from[j + 1][i + k] = k; } }
  }
  const at = new Array(m), len = new Array(m); let i = n, j = m; while (i > 0 || j > 0) { const k = from[j][i]; if (k === -2) i--; else { j--; i -= k; at[j] = i; len[j] = k; } }
  return { at, len, cost: A[m][n] / Math.max(1, m) };
}

// ---- syllables: one for each vowel, with as many of the consonants before it as can begin an English word
const START = new Set('P L|P R|P Y|B L|B R|B Y|T R|T W|D R|D W|K L|K R|K W|K Y|G L|G R|G W|F L|F R|F Y|TH R|SH R|S P|S T|S K|S M|S N|S W|S L|S F|HH Y|M Y|V Y|S P L|S P R|S P Y|S T R|S K R|S K W'.split('|'));
function cut(P) {
  const V = P.flatMap((x, i) => (isVowel(x.p) ? [i] : [])); if (!V.length) return [0]; const out = [0];
  for (let k = 1; k < V.length; k++) {
    const lo = V[k - 1] + 1, hi = V[k]; let c = hi; while (c > lo && P[c - 1].p !== 'NG' && (hi - c === 0 || START.has(P.slice(c - 1, hi).map(x => x.p).join(' ')))) c--;
    // a short stressed vowel keeps the first of two consonants, as it is written: mis-ter, not mi-ster
    if (hi - c > 1 && P[c].p === 'S' && c === lo && P[lo - 1].s === 1 && /^(AE|EH|IH|AH|AA|UH)$/.test(P[lo - 1].p)) c++;
    out.push(c);
  }
  return out;
}

// ---- other alphabets, one entry for each letter: what it is in Latin letters, and whether a syllable starts there
const KANA = { あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo', ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'o', ん: 'n', が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo', ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
const LETTER = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g', α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o', ß: 'ss', œ: 'oe', æ: 'ae', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', '’': "'", '`': "'", '&': 'and' };
const HEAD = 'g kk n d tt r m b pp s ss  j jj ch k t p h'.split(' '), MID = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' '), TAIL = ' k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ');
function latin(word) {   // [{ x: Latin letters, at: the letter they stand for, start: true when a syllable begins there (null: not known) }]
  const out = []; let i = 0;
  while (i < word.length) {
    const ch = String.fromCodePoint(word.codePointAt(i)), low = ch.toLowerCase(), code = low.codePointAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) { const n = code - 0xAC00; out.push({ x: HEAD[n / 588 | 0] + MID[(n % 588) / 28 | 0] + TAIL[n % 28], at: i, start: true }); }
    else if (code >= 0x3041 && code <= 0x30FF) {
      const h = code >= 0x30A1 && code <= 0x30F6 ? String.fromCharCode(code - 0x60) : low, last = out[out.length - 1];
      if (/[ゃゅょぁぃぅぇぉ]/.test(h) && last?.start) { last.x = last.x.replace(/[aeiou]$/, '') + (/(sh|ch|j)i?$/.test(last.x) ? KANA[h].slice(-1) : KANA[h]); out.push({ x: '', at: i, start: false }); }
      else out.push({ x: h === 'っ' ? '' : KANA[h] || '', at: i, start: !!KANA[h] && h !== 'ん' });
    } else out.push({ x: LETTER[low] ?? low.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z']/g, m => LETTER[m] ?? ''), at: i, start: null });
    i += ch.length;
  }
  return out;
}

// ---- a word that isn't in the dictionary, read letter by letter, the way most languages with Latin letters are written
const READ = [['tch', 'CH'], ['sch', 'SH'], ['sh', 'SH'], ['ch', 'CH'], ['th', 'TH'], ['ph', 'F'], ['ng', 'NG'], ['ck', 'K'], ['qu', 'K W'], ['zh', 'ZH'], ['kh', 'HH'], ['oo', 'UW'], ['ee', 'IY'], ['ou', 'UW'], ['ai', 'AY'], ['ay', 'AY'], ['ei', 'AY'], ['ey', 'EY'], ['au', 'AW'], ['ow', 'OW'], ['eu', 'OY'], ['ie', 'IY'], ['oi', 'OY'], ['oy', 'OY'], ['a', 'AA'], ['e', 'EH'], ['i', 'IY'], ['o', 'OW'], ['u', 'UW'], ['b', 'B'], ['c', 'K'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'HH'], ['j', 'JH'], ['k', 'K'], ['l', 'L'], ['m', 'M'], ['n', 'N'], ['p', 'P'], ['q', 'K'], ['r', 'R'], ['s', 'S'], ['t', 'T'], ['v', 'V'], ['w', 'W'], ['x', 'K S'], ['y', 'IY'], ['z', 'Z']];
function read(s) {
  const P = [], at = []; let i = 0;
  while (i < s.length) {
    if (s[i] === s[i - 1] && !/[aeiou]/.test(s[i])) { i++; continue; }
    if (s[i] === 'e' && i === s.length - 1 && s.length > 3 && /[^aeiou]/.test(s[i - 1]) && P.some(p => isVowel(p.p))) { i++; continue; }
    const r = READ.find(q => s.startsWith(q[0], i)); if (!r) { i++; continue; }
    let q = r[1]; if (r[0] === 'y' && /[aeiou]/.test(s[i + 1] || '')) q = 'Y'; if (r[0] === 'c' && /[eiy]/.test(s[i + 1] || '')) q = 'S'; for (const p of q.split(' ')) { P.push(isVowel(p) ? { p, s: P.some(x => isVowel(x.p)) ? 0 : 1 } : { p }); at.push(i); } i += r[0].length;
  }
  return { P, at };
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const number = n => (n < 20 ? [ONES[n]] : n < 100 ? [TENS[(n / 10 | 0) - 2], ...(n % 10 ? [ONES[n % 10]] : [])] : n < 1000 ? [ONES[n / 100 | 0], 'hundred', ...(n % 100 ? number(n % 100) : [])] : n >= 1100 && n < 2100 && n % 1000 >= 100 || n > 2009 && n < 2100 ? [...number(n / 100 | 0), ...(n % 100 ? number(n % 100) : ['hundred'])] : [...String(n)].map(d => ONES[+d]));

// Everything about a word: { sounds: [{ p, s, at }], cuts: where its syllables start, hits: where the vowel of each is, foreign }.
// Places count from the start of the word as it is written. `way` picks another pronunciation when there is one.
const made = new Map();
function sounds(word, way = 0, foreign = false) {
  const id = `${way}|${foreign ? 1 : 0}|${word}`; let r = made.get(id); if (r) return r;
  r = work(word, way, foreign); if (made.size > 4000) made.clear(); made.set(id, r); return r;
}
function work(word, way, foreign) {
  const low = word.toLowerCase().replace(/[’`]/g, "'"), num = /\d+/.exec(low);
  if (num) {   // digits: the words they are read as, laid over the digits
    const N = number(+num[0].slice(0, 6)).flatMap((n, k, a) => sounds(n).sounds.map(q => ({ ...q, at: num.index + Math.min(num[0].length - 1, Math.floor(k / a.length * num[0].length)) }))); if (num[0].length < low.length) { const a = low.slice(0, num.index), b = low.slice(num.index + num[0].length); if (a) N.unshift(...sounds(a, 0, foreign).sounds); if (b) N.push(...sounds(b, 0, foreign).sounds.map(q => ({ ...q, at: q.at + num.index + num[0].length }))); }
    return finish(N, word);
  }
  const L = latin(low), plain = L.map(q => q.x).join(''), own = L.some(q => q.start != null);
  if (!plain) return { sounds: [], cuts: [0], hits: [0], known: false };
  const place = []; for (const q of L) for (let k = 0; k < q.x.length; k++) place.push(q.at);
  const parts = low.split(/[-–—/.,!?;:"()…*]+/).filter(Boolean); if (!own && parts.length > 1) { let i = 0; const N = []; let all = true; for (const p of parts) { i = low.indexOf(p, i); const s = sounds(p, way, foreign); all = all && s.known; N.push(...s.sounds.map(q => ({ ...q, at: q.at + i }))); i += p.length; } return { ...finish(N, word), known: all }; }
  const says = own || foreign ? null : english(plain); let P, at, len, know = false;
  if (says) { P = says[Math.min(way, says.length - 1)]; ({ at, len } = spread(plain, P)); know = true; if (says.length > 1) know = says.length; } else { ({ P, at } = read(plain)); len = at.map(() => 1); }
  const S = P.map((q, i) => ({ ...q, at: place[Math.min(at[i], place.length - 1)] ?? 0, two: len[i] < 2 ? 0 : /^ck/.test(plain.slice(at[i])) ? 2 : /^(.)\1|^ld/.test(plain.slice(at[i])) ? 1 : 0, len: len[i] }));
  if (own) {   // each written block is a syllable
    const cuts = L.filter(q => q.start && q.x).map(q => q.at), hits = cuts.map(c => S.find(q => q.at === c && isVowel(q.p))?.at ?? c); return { sounds: S.map(({ two, len, ...q }) => q), cuts: cuts.length ? cuts : [0], hits, known: false };
  }
  return { ...finish(S, word), known: know };
}
function finish(S, word) {
  const C = cut(S), cuts = [], hits = [], first = [], vowel = [];
  C.forEach((c, k) => {
    if (!S.length) return; let a = k ? S[c].at + (isVowel(S[c].p) ? 0 : S[c].two || 0) : 0;   // run-ning
    if (k && isVowel(S[c].p) && c > 0) { while (a < word.length && !/\p{L}/u.test(word[a])) a++; }
    if (k && S[c - 1]?.p === 'ER' && S[c - 1].len > 1 && isVowel(S[c].p) && word[a - 1] === 'r') a--;   // a-round
    if (k && a <= cuts[cuts.length - 1]) return; cuts.push(a); const v = S.findIndex((q, i) => i >= c && isVowel(q.p)); hits.push(v >= 0 ? S[v].at : a); first.push(c); vowel.push(v >= 0 ? v : c);
  });
  return { sounds: S.map(({ two, len, ...q }) => q), cuts: cuts.length ? cuts : [0], hits: hits.length ? hits : [0], first, vowel, known: false };
}
window.OrbitSounds = { sounds, ready };
})();
