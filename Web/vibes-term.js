'use strict';
// The look of a song (the desktop's vibes-term.js, with guess() for songs whose syllables haven't been timed). Every song gets one of seven looks: still (slow and sad), folk (acoustic), dream (R&B, hazy), pop,
// rap, rock and club (dance). The picture in the full player is the same land for all of them; the look dresses it (OrbitDress below)
// and sets the lettering of the words in it (OrbitVibe.STYLE, used by words-term.js, with words-term.css).
// Which one: the genre Apple lists for the song (meta.js), what the music does (music-ear.js) and the words. It may be wrong, so the
// full player has a button to choose another for that song; the choice is kept.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), KEY = 'orbit.vibes';
  const NAMES = { still: 'Quiet', folk: 'Acoustic', dream: 'Dreamy', pop: 'Pop', rap: 'Rap', rock: 'Rock', club: 'Electronic' }, KINDS = Object.keys(NAMES);
  // One typeface, Fraunces italic, which goes from thin to black. A syllable is set as heavy and as large as it is sung (its m), so a line
  // can be read the way it sounds. The loud looks set it larger, in rows of different sizes, and use more of its weight.
  // font: weight and family to measure with; wide: how much wider than measured; cap: largest lettering, as part of the picture's height;
  // most: words shown at once; lead: how long before its moment a syllable sets off; hit: how hard the picture is struck; fx: how much
  // flies about; even: all rows one size; soft: words fade away instead of breaking into pixels
  const calm = { font: '600 100px Fraunces', lh: 1.02, even: 1, soft: 1, rows: 2, hit: 0, wide: 1.06 }, loud = { font: '800 100px Fraunces', lh: .98, rows: 3, wide: 1.1 };
  const STYLE = {
    still: { ...calm, cap: .25, most: 7, chars: 32, lead: .12, fx: .12 },
    folk: { ...calm, cap: .27, most: 7, chars: 32, lead: .07, fx: .25 },
    dream: { ...calm, cap: .27, most: 6, chars: 28, lead: .1, fx: .4 },
    pop: { ...loud, cap: .42, most: 5, chars: 24, lead: .05, hit: .3, fx: .8 },
    rap: { ...loud, cap: .5, most: 5, chars: 24, lead: .02, hit: 1, fx: 1 },
    rock: { ...loud, cap: .52, most: 5, chars: 24, lead: .03, hit: 1, fx: 1 },
    club: { ...loud, cap: .38, most: 4, chars: 20, lead: .03, hit: .5, fx: 1 },
  };

  // ---- the shape of the ridges in each look
  const TAU = Math.PI * 2, rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
  // where along the line to read (block), and how high it stands there. v: 0 to about 1.6, u: 0 to 1 across, i: which line, k: the beat
  const SHAPE = {
    block: (kind, x) => (kind === 'rap' ? (x / 7 | 0) * 7 + 3 : kind === 'club' ? (x / 3 | 0) * 3 : x),
    high: {
      still: (v, u, i, t) => (i < 3 ? v * .62 : .05 + .035 * Math.sin(u * 34 + i * 2.1 - t * 1.3) + v * .06),
      folk: (v, u, i, t) => v * .55 + .16 + .13 * Math.sin(u * (5 + i % 3) + i * 1.7 + t * .12),
      dream: (v, u, i, t) => v * .42 + .24 + .2 * Math.sin(u * 7 + i * .55 - t * .7) + .08 * Math.sin(u * 15 - i + t * .5),
      pop: (v, u, i, t, k) => v * .8 * (1 + (i & 1 ? .42 : -.12) * k) + .16 * Math.abs(Math.sin(u * 14 + i)) * (.4 + k),
      rap: (v, u, i, t, k) => Math.round((v * 1.05 + .1 * k) * 9) / 9,
      rock: (v, u, i, t, k) => v * (.8 + .2 * k) + (Math.abs(((u * 23 + rnd(i) * 7) % 1) - .5) * .42 + Math.abs(((u * 61 + i * .37) % 1) - .5) * .2) * (.35 + v),
      club: (v, u, i, t, k) => (v * .75 + .22 + .1 * k) * Math.min(1, Math.abs(u - .5) * 2.7) ** 1.3 * 1.25,
    },
  };

  // ---- which look a song gets
  let mine = {}, found = {}; try { ({ mine = {}, found = {} } = JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* start again */ }
  const keep = () => { const k = Object.keys(found); if (k.length > 3000) k.slice(0, 500).forEach(x => delete found[x]); try { localStorage.setItem(KEY, JSON.stringify({ mine, found })); } catch { /* storage is full: work it out again next time */ } };
  const SAD = /^(alone|lonely|cry|crying|cried|tears?|goodbye|miss|missing|lost|broken|hurts?|sorry|gone|empty|cold|pain|die|died|dying|fade|fading|without|sad|leave|leaving|rain|grave|ghost)$/, UP = /^(dance|dancing|party|tonight|hands|jump|move|club|dj|bass|drop|beat|shake|yeah|baby|love|summer|fun)$/, HARD = /^(money|cash|bitch\w*|nigg\w*|fuck\w*|shit|gang|hoes?|whip|drip|glock|racks|bands|plug|flex|trap|rap|homie|ayy?|skrt)$/;
  // the words: how many a second, and what they are about
  function text(M) { if (!M?.lines?.length) return null; let n = 0, s = 0, sad = 0, up = 0, hard = 0; for (const l of M.lines) { n += l.words.length; s += Math.max(.5, (l.sungEnd ?? l.end) - l.t); for (const w of l.words) { const c = w.w.toLowerCase().replace(/[^\p{L}]/gu, ''); if (SAD.test(c)) sad++; else if (UP.test(c)) up++; else if (HARD.test(c)) hard++; } } return { pace: n / Math.max(1, s), sad: sad / n, up: up / n, hard: hard / n, n }; }
  // the music: force, drum hits a second, struck notes a second, and how much of it is bass
  function sound(id) { const s = window.OrbitEar?.song(id); if (!s?.has.length) return null; let secs = 0, low = 0, high = 0; for (let i = 0; i < s.has.length; i += 5) if (s.has[i]) { secs += .1; for (let k = 0; k < 4; k++) low += s.at(i, k) / 4; for (let k = 12; k < 22; k++) high += s.at(i, k) / 10; } if (secs < 12) return null; s.force(); return { secs, force: s.whole, drums: (s.kicks.length + s.snares.length) / secs, notes: s.notes.length / secs, bass: (low - high) / (secs * 10) / 2.4 }; }
  function judge(genre, a, x) {
    const g = (genre || '').toLowerCase(), f = a?.force ?? null, F = f ?? .45, sad = x ? x.sad > .022 && x.sad > x.up : false, slow = f != null && f < .27, soft = f != null && f < .4;
    if (/hip.?hop|rap|trap|drill|grime/.test(g)) return slow || (soft && x && x.pace < 1.9) ? 'dream' : 'rap';
    if (/metal|punk|hard rock|grunge|hardcore/.test(g)) return slow ? 'still' : 'rock';
    if (/dance|electro|house|techno|dubstep|trance|garage|drum|edm|bass/.test(g)) return slow || (soft && a.drums < 1.2) ? 'dream' : 'club';
    if (/r&b|soul|chill|lo-?fi|jazz|downtempo|ambient|trip/.test(g)) return slow && sad ? 'still' : (F > .66 || (F > .54 && a?.drums > 2.6)) && !/ambient|chill|jazz/.test(g) ? 'pop' : 'dream';
    if (/classical|piano|instrumental|new age|vocal|soundtrack|score/.test(g)) return F > .62 ? 'rock' : 'still';
    if (/folk|country|singer|acoustic|bluegrass|americana|blues/.test(g)) return slow && sad ? 'still' : F > .68 ? 'rock' : 'folk';
    if (/rock|alternative|indie|emo|shoegaze/.test(g)) return slow ? (sad || a.drums < .8 ? 'still' : 'folk') : soft ? 'dream' : F > .5 ? 'rock' : a ? 'folk' : 'rock';
    if (/pop|funk|disco|latin|reggae|k-|j-|world|afro|christian|holiday|children/.test(g)) return x && x.pace > 3.3 && x.hard > .01 ? 'rap' : slow ? 'still' : soft ? (a.drums < 1 && a.notes > 1.5 ? 'folk' : 'dream') : 'pop';
    if (x && x.hard > .012) return 'rap'; if (!a) return x && x.pace > 3.4 ? 'rap' : sad ? 'still' : 'pop';
    if (slow) return a.notes > 1.6 && !sad ? 'folk' : 'still'; if (soft) return 'dream'; if (x && x.pace > 3.2) return 'rap'; if (F > .7) return a.bass > 14 ? 'club' : 'rock'; return 'pop';
  }
  const on = new Set(), now = { id: '', kind: 'pop', sure: false, since: 0, genre: null, M: null };
  const say = () => on.forEach(f => f(now.kind));
  // Asked for all the time while a song is up. The look may change while the genre and the sound are still coming in, and is settled
  // from then on, so it never changes in the middle of a song.
  function of(t, M) {
    if (!t) return now.kind; if (M) now.M = M; const ms = performance.now();
    if (now.id !== t.id) { Object.assign(now, { id: t.id, sure: false, since: ms, genre: null, M: M || null, at: 0 }); const id = t.id; if (!mine[id] && !found[id]) Promise.resolve(window.OrbitMeta?.genre?.(t)).then(g => { if (now.id === id) { now.genre = g || ''; now.at = 0; } }, () => { if (now.id === id) now.genre = ''; }); }
    let k = mine[t.id] || found[t.id]; if (!k) {
      if (now.sure || ms - now.at < 700) k = now.kind; else { now.at = ms; const a = sound(t.id), done = now.genre != null && a && a.secs > 45 && (now.M || ms - now.since > 6000), late = ms - now.since > 15000; k = judge(now.genre, a, text(now.M)); if (done || late) { now.sure = true; if (done) { found[t.id] = k; keep(); } } }
    }
    if (k !== now.kind) { now.kind = k; load(k); say(); } return k;
  }
  const load = k => { const f = STYLE[k].font.replace(/(\S+)$/, '"$1"'); return document.fonts.load(f, 'Aa').then(() => { widths.clear(); }).catch(() => {}); };
  // letter widths, so a row fits before it is drawn
  const widths = new Map(), g2 = document.createElement('canvas').getContext('2d'); const wide = (k, w) => { const id = k + w; let v = widths.get(id); if (v == null) { g2.font = `${STYLE[k].font}, Term, DelaJP, sans-serif`; v = g2.measureText(w).width / 100 * (STYLE[k].wide || 1); widths.set(id, v); } return v; };
  const LIGHT = /^(a|an|and|are|as|at|be|been|but|by|can|cause|cuz|do|did|for|from|get|got|had|has|have|he|her|his|i|i'd|i'll|i'm|im|in|is|it|it's|its|just|let|like|me|my|no|not|of|oh|on|or|our|out|she|so|than|that|that's|the|their|them|then|there|they|this|to|too|up|us|was|we|were|what|when|who|will|with|you|you're|your|ya|yeah|uh|de|der|die|das|et|le|la|les|el|los|un|une|y|en|que|es)$/;
  function cut(w) {   // "forever" to for, e, ver: every part has a vowel, and a silent e stays with the part before it
    if (w.length < 5 || !/^[\x21-\x7e]+$/.test(w)) return [w]; const P = w.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]+$|[^aeiouy](?=[^aeiouy]))?/gi); if (!P || P.join('') !== w) return [w];
    for (let i = P.length - 1; i > 0; i--) if (/^[^aeiouyl]+e[sd]?[^a-z]*$/i.test(P[i]) || P[i].length < 2) P.splice(i - 1, 2, P[i - 1] + P[i]); return P;
  }
  window.OrbitVibe = {
    NAMES, KINDS, STYLE, SHAPE, of, wide, load, judge, sound, text, on: f => { on.add(f); return () => on.delete(f); }, get kind() { return now.kind; }, chosen: id => mine[id] || null,
    choose(t, k) { if (k) mine[t.id] = k; else { delete mine[t.id]; delete found[t.id]; now.id = ''; } keep(); of(t); say(); },
    // the syllables of a word: letters a to b, sung from t to e. h: the moment its vowel comes, which is when it is felt to land;
    // m: how hard it is sung against the ones around it, 0 to 1; bend: the notes it moves over, when there are several
    // Lyrics only say when a line starts. Until exact times come along, a word is cut at its vowels and gets a likely weight: small
    // words light, the word that carries the line and the first part of a word heavy. M: the model from lyrics.js
    guess(M) {
      if (M.guessed) return M; M.guessed = true;
      for (const l of M.lines) { const long = Math.max(...l.words.map(w => w.w.length)); l.words.forEach((w, i) => {
        if (w.s?.length) return; const word = w.w.toLowerCase().replace(/[^\p{L}']/gu, ''), base = LIGHT.test(word) ? .16 : .46 + (w.w.length === long ? .24 : 0) + (i === l.words.length - 1 ? .2 : 0), P = cut(w.w), all = P.reduce((s, x) => s + x.length + 1, 0); let a = 0, t = w.t;
        w.s = P.map((x, k) => { const at = a, d = w.d * (x.length + 1) / all, t0 = t; a += [...x].length; t += d; return [at, t0, t0 + Math.min(.06, d * .3), clamp(base + (P.length > 1 ? (k ? -.14 : .1) : 0), .08, 1)]; });
      }); }
      return M;
    },
    syl(w) { if (w.sy) return w.sy; const L = [...w.w], s = w.s?.length ? w.s : [[0, w.t]], end = w.t + w.d; return (w.sy = s.map(([a, t, h, m, bend], i) => ({ m: m ?? .5, h: Math.max(i ? t : w.t, h ?? t), bend, a: i ? a : 0, b: s[i + 1]?.[0] ?? L.length, t: i ? t : w.t, e: Math.max(t + .06, s[i + 1]?.[1] ?? end) })).filter(q => q.b > q.a).map(q => ({ ...q, x: L.slice(q.a, q.b).join('') }))); },
  };

  // ======== the dress of a song. The full player always shows the same land: the queue as ridges, and the song as a record planet that
  // crosses the sky (album-term.js, ridges; player-fx.js, sky). The song's look changes the shape of the ridges, the sky behind the
  // planet and what is in front. The cover in the side panel uses the same shapes (side-term.js).
  //   still  far hills over calm water, the planet mirrored in it        folk  dusk, dark hills, grass and fireflies
  //   dream  a slow swell under northern lights                          pop   a sunburst that turns with the beat, hopping hills
  //   rap    ridges cut in blocks, rings of bass round the planet        rock  jagged peaks, a storm, embers
  //   club   a valley of light lines that runs towards you, a warp sky
  window.OrbitDress = ({ B8, mix, lift, BONE, INK }) => {
    const bay = (x, y) => B8[y & 7][x & 7], sat = c => Math.max(...c) - Math.min(...c), lead = A => (sat(A.glow) > 40 ? lift(A.glow, 225) : [255, 98, 64]);
    const pen = (e, o) => { const { w, h } = e; return (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= w || y >= h) return; const j = (y * w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }; };
    // every point of the sky, down to where the ridges begin
    const over = (e, o, f) => { const { w } = e, H = Math.min(e.h, e.top + 4 | 0); for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const c = f(x, y, bay(x, y)); if (c) { const j = (y * w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; } } };
    const fresh = (e, f) => { for (const q of e.hits) if (!q.used) { q.used = 1; f(q); } for (const n of e.notes || []) if (!n.used) { n.used = 1; f(null, n); } }, sun = e => e.sun || { x: e.w / 2, y: e.h * .3, r: e.h * .18 };
    const D = {
      still: { make(e) { e.rip = []; }, back(e, o) { const a = e.a, c = mix(INK, a, .3), g = .3 + .35 * e.voice + .25 * e.lift; over(e, o, (x, y, b) => ((y / e.top) ** 3 * g > b ? c : null)); },
        front(e, o) {
          const { w, h, t, a } = e, put = pen(e, o), hz = e.base(3) | 0, s = sun(e), dim = mix(INK, a, .55), pale = mix(BONE, a, .2);
          fresh(e, (q, n) => { if (q) e.rip.push({ x: q.x * w, y: hz + (h - hz) * (.25 + .6 * Math.random()), t, p: q.p }); else e.rip.push({ x: n.n * w, y: hz + (h - hz) * .15, t, p: n.v * .4 }); if (e.rip.length > 10) e.rip.shift(); });
          for (let y = hz; y < h; y++) { const k = (y - hz) / (h - hz), half = s.r * (.45 + .9 * k) * (.7 + .3 * Math.sin(y * 1.9 - t * 1.7)) * (1 + .35 * e.voice), m = s.x + Math.sin(y * .8 - t * 1.3) * (1 + 5 * k); for (let x = m - half | 0; x < m + half; x++) { const l = (1 - Math.abs(x - m) / half) * (1.15 - .6 * k) * (.7 + .4 * Math.sin(y * 2.7 + t * 2) + .4 * e.voice); if (l > bay(x, y)) put(x, y, l > .7 ? pale : dim); } }
          e.rip = e.rip.filter(r => t - r.t < 3.4); for (const r of e.rip) { const g = t - r.t, k = (r.y - hz) / (h - hz); for (const d of [0, 6]) { const q = g * 15 * (.5 + k) * (1 + r.p * .5) - d; if (q < 1) continue; const l = (1 - g / 3.4) * (d ? .7 : 1.15), n = q * 6 | 0; for (let i = 0; i < n; i++) { const an = i / n * TAU, x = r.x + Math.cos(an) * q, y = r.y + Math.sin(an) * q * .26; if (y > hz && l > bay(x | 0, y | 0)) put(x, y, d ? dim : pale); } } }
        } },
      folk: { solid: .5, make(e) { const { w, h } = e; e.bend = new Float32Array(w); e.bugs = Array.from({ length: 26 }, (_, i) => ({ x: rnd(i) * w, y: h * (.36 + .5 * rnd(i + 40)), f: rnd(i + 80) * 6, n: rnd(i + 120), l: 0 })); e.gust = []; },
        back(e, o) { const a = e.a, s = [mix(INK, a, .22), mix(INK, a, .42), mix(a, BONE, .12)], u = sun(e); over(e, o, (x, y, b) => { const k = (y / e.top) ** 1.6 * (1.35 + .4 * e.lift) + .7 * e.voice * Math.max(0, 1 - Math.hypot(x - u.x, y - u.y) / (e.h * .62)), i = Math.min(2, k | 0); return k - i > b ? s[i] : i ? s[i - 1] : null; }); },
        front(e, o, dt) {
          const { w, h, t, a } = e, put = pen(e, o), tip = mix(INK, e.A.ramp[3], .8), mid = mix(INK, e.A.ramp[2], .45), glow = mix(BONE, a, .3), mx = e.mx / e.c;
          fresh(e, (q, n) => { if (q) e.gust.push({ x: q.x * w, t, p: q.p }); else for (const f of e.bugs) if (Math.abs(f.n - n.n) < .13) f.l = 1; }); e.gust = e.gust.filter(g => t - g.t < 1.8);
          for (let x = 0; x < w; x++) { const b = rnd(x * 3 + 1), L = h * (.05 + .13 * b * b + .02 * Math.sin(x * .09)); let to = (Math.sin(t * 1.4 + x * .06) * 1.6 + Math.sin(t * 2.9 + x * .15) * .7) * e.amt; for (const g of e.gust) { const q = Math.abs(x - g.x) - (t - g.t) * 80; to += Math.sign(x - g.x || 1) * 6 * g.p * Math.exp(-q * q / 240) * (1 - (t - g.t) / 1.8); } if (e.near > .05 && Math.abs(x - mx) < 18) to += Math.sign(x - mx || 1) * (1 - Math.abs(x - mx) / 18) * 7 * e.near; e.bend[x] += (to - e.bend[x]) * Math.min(1, dt * 9 || 1); for (let i = 0; i < L; i++) { const k = i / L; put(x + e.bend[x] * k * k, h - 1 - i, k > .8 && b > .4 ? tip : k > .5 ? mid : INK); } }
          for (const f of e.bugs) { f.l = Math.max(0, f.l - dt * 1.3); const x = f.x + Math.sin(t * .5 + f.f) * 9, y = f.y + Math.cos(t * .7 + f.f * 2) * 5, l = .5 * Math.sin(t * 1.6 + f.f * 5) + f.l * 1.4 + .25 * e.lift; if (l < .2) continue; put(x, y, BONE); if (l > .45) for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + p, y + q, glow); if (l > .9) for (const [p, q] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) put(x + p, y + q, a); }
        } },
      dream: { back(e, o) { const { w, t, top } = e, cs = [mix(INK, e.a, .5), mix(INK, e.b, .5)], pw = .4 + .5 * e.voice + .4 * e.lift, Y = [0, 1].map(k => Float32Array.from({ length: w }, (_, x) => top * (.62 - .2 * k + .16 * Math.sin(x * .025 + t * .3 + k * 2) + .07 * Math.sin(x * .07 - t * .5 + k)))), P = [0, 1].map(k => Float32Array.from({ length: w }, (_, x) => pw * (.6 + .4 * Math.sin(x * .19 + t * .9 + k * 3 + 2 * Math.sin(x * .03 - t * .2))))); over(e, o, (x, y, b) => { for (const k of [0, 1]) { const d = Y[k][x] - y; if (d < 0 || d > top * .55) continue; if (P[k][x] * (1 - d / (top * .55)) ** 1.5 > b) return cs[k]; } return null; }); } },
      pop: { make(e) { e.turn = 0; }, back(e, o, dt) { const s = sun(e), c1 = mix(INK, e.a, .5), c2 = mix(INK, e.b, .3), pw = .5 + .3 * e.lift + .3 * e.kick; e.turn += dt * e.amt * (.12 + 1.5 * e.kick + .2 * e.lift); over(e, o, (x, y, b) => { const dx = x - s.x, dy = y - s.y, q = Math.hypot(dx, dy) / e.w, ray = ((Math.atan2(dy, dx) / TAU + .5) * 14 + e.turn + q * .8) % 2 < 1; return pw * (1.15 - q * 1.1) > b ? (ray ? c1 : c2) : null; }); } },
      rap: { make(e) { e.boom = []; e.was = 0; }, back(e, o) { const { t, a, w } = e, s = sun(e), c = mix(INK, a, .6), haze = mix(INK, a, .28); if (e.kick > .5 && e.was < .5) { e.boom.push(t); if (e.boom.length > 5) e.boom.shift(); } e.was = e.kick; e.boom = e.boom.filter(b => t - b < 1.4); const R = e.boom.map(b => [s.r * 1.2 + (t - b) * w * .42, 1 - (t - b) / 1.4]); over(e, o, (x, y, b) => { const q = Math.hypot(x - s.x, y - s.y); for (const [r, l] of R) if (q > r && q < r + 5 && l * 1.15 > b) return c; return (y / e.top) ** 2.5 * (.35 + .6 * e.low) > b ? haze : null; }); } },
      rock: { make(e) { e.bolt = null; e.sparks = Array.from({ length: 42 }, (_, i) => ({ x: rnd(i), y: rnd(i + 60), v: .5 + rnd(i + 90), f: rnd(i + 20) * 6 })); },
        back(e, o) { const { t, w, a, top } = e, lit = mix(INK, a, .3 + .5 * e.flash), low = mix(INK, a, .34), pale = mix(a, BONE, .6); over(e, o, (x, y, b) => { const c = .5 + .3 * Math.sin(x * .05 + t * .35 + Math.sin(y * .13)) + .22 * Math.sin(x * .13 - t * .5 + y * .2); if (c * (1 - y / (top * .75)) * (.75 + .5 * e.flash + .3 * e.lift) > b) return lit; return (y / top) ** 4 * (.5 + .5 * e.lift + .4 * e.kick) > b ? low : null; });
          if (e.flash > .7 && (!e.bolt || t - e.bolt.t > .5)) { let x = w * (.1 + .8 * Math.random()), y = 0; const L = [[x, y]]; while (y < top) { x += (Math.random() - .5) * 16; y += 3 + Math.random() * 6; L.push([x, y]); } e.bolt = { L, t }; } if (e.bolt && t - e.bolt.t < .22) { const put = pen(e, o); e.bolt.L.forEach(([x1, y1], i) => { if (!i) return; const [x0, y0] = e.bolt.L[i - 1]; for (let k = 0; k <= 10; k++) for (const d of [0, 1]) put(x0 + (x1 - x0) * k / 10 + d, y0 + (y1 - y0) * k / 10, d ? BONE : pale); }); } },
        front(e, o, dt) { const put = pen(e, o), { w, h, a, t } = e, hot = [255, 190, 120]; for (const s of e.sparks) { s.y -= dt * s.v * e.amt * (.16 + .5 * e.lift + .5 * e.kick); if (s.y < 0) { s.y += 1; s.x = Math.random(); } const x = s.x * w + Math.sin(t * 2 + s.f) * 3, y = s.y * h; if (s.y * 1.3 > bay(x | 0, s.f * 9 | 0)) put(x, y, s.v > 1.1 ? hot : a); } } },
      club: { make(e) { e.z = 0; }, back(e, o, dt) { const { w, top, t } = e, cx = w / 2, cy = top * .98, C = [mix(INK, e.a, .62), mix(INK, e.b, .55), mix(INK, e.a, .3)]; e.z += dt * e.amt * (.7 + 1.4 * e.lift + 3.5 * e.kick); over(e, o, (x, y, b) => { const dx = (x - cx) / w * 2, dy = (y - cy) / top * 1.05, m = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * .72, .03), z = 1.1 / m + e.z, k = Math.floor(z), f = z - k; if (f < .07 * Math.min(2, 1 / m) && m * 1.5 + .2 + .4 * e.kick > b) return C[k & 1]; const s = (Math.atan2(dy, dx) / TAU + .5) * 24, l = e.ear ? e.ear.band(e.et, Math.abs((s | 0) - 12) / 12) : .2; return l * .7 * Math.min(1, m * 2.2) > b + .12 ? C[2] : null; }); },
        front(e, o) { const { w, h, a } = e, put = pen(e, o), y0 = e.top + 2, c = mix(INK, a, .5), hi = mix(a, BONE, .4 * e.kick); for (let i = -9; i <= 9; i++) for (let y = y0 | 0; y < h; y++) { const k = (y - y0) / (h - y0), x = w / 2 + i * (w * .012 + w * .13 * k); if ((.35 + .5 * k + .4 * e.low) > bay(x | 0, y)) put(x, y, k > .7 && e.kick > .3 ? hi : c); } } },
    };
    return { of: k => D[k] || null, tint(e) { e.a = lead(e.A); const far = c => Math.abs(c[0] - e.a[0]) + Math.abs(c[1] - e.a[1]) + Math.abs(c[2] - e.a[2]); e.b = e.A.vis.map(c => lift(c, 200)).sort((p, q) => far(q) + sat(q) * .7 - far(p) - sat(p) * .7)[0]; } };
  };
  load('pop');
})();
