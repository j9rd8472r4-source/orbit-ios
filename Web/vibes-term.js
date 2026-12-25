'use strict';
// The look of a song (the desktop's vibes-term.js, with guess() for songs whose syllables haven't been timed). Every song gets one of seven looks: still (slow and sad), folk (acoustic), dream (R&B, hazy), pop,
// rap, rock and club (dance). The picture in the full player is the same land for all of them; the look dresses it (dress-term.js)
// and sets the lettering of the words in it (OrbitVibe.STYLE, used by words-term.js, with words-term.css).
// Which one: the genre Apple lists for the song (meta.js), what the music does (music-ear.js) and the words. It may be wrong, so the
// full player has a button to choose another for that song; the choice is kept.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), KEY = 'orbit.vibes';
  const NAMES = { still: 'Quiet', folk: 'Acoustic', dream: 'Dreamy', pop: 'Pop', rap: 'Rap', rock: 'Rock', club: 'Electronic' }, KINDS = Object.keys(NAMES);
  // The words are set in VT323, the letters of an old monitor, and typed out as they are sung (retro-term.js).
  // font: weight and family to measure with; wide: how much wider than measured; most: words shown at once, chars: letters; rows: one
  // more than this at most; lead: how long before its moment a syllable sets off
  const face = { font: '400 100px VT323', lh: .9, even: 1, soft: 1, rows: 1, most: 4, chars: 15, lead: .05, wide: 1.02 };
  const STYLE = { still: face, folk: face, dream: face, pop: face, rap: face, rock: face, club: face };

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
    NAMES, KINDS, STYLE, of, wide, load, judge, sound, text, on: f => { on.add(f); return () => on.delete(f); }, get kind() { return now.kind; }, chosen: id => mine[id] || null,
    choose(t, k) { if (k) mine[t.id] = k; else { delete mine[t.id]; delete found[t.id]; now.id = ''; } keep(); of(t); say(); },
    // the syllables of a word: letters a to b, sung from t to e. h: the moment its vowel comes, which is when it is felt to land;
    // m: how hard it is sung against the ones around it, 0 to 1; bend: the notes it moves over, when there are several
    // Lyrics only say when a line starts. Until exact times come along, a word is cut and weighed by how it is pronounced (word-sounds.js):
    // small words light, the word that carries the line heavy, and in every word the stressed part over the others. M: the model from lyrics.js
    guess(M) {
      if (M.guessed) return M; M.guessed = true; const S = window.OrbitSounds;
      for (const l of M.lines) { const long = Math.max(...l.words.map(w => w.w.length)); l.words.forEach((w, i) => {
        if (w.s?.length) return; const word = w.w.toLowerCase().replace(/[^\p{L}']/gu, ''), base = LIGHT.test(word) ? .16 : .5 + (w.w.length === long ? .2 : 0) + (i === l.words.length - 1 ? .16 : 0); let P, H = null;
        try { const r = S && S.sounds(w.w); if (r && r.known && r.cuts.length) { P = r.cuts.map((a, k) => w.w.slice(k ? a : 0, r.cuts[k + 1] ?? w.w.length)); if (P.every(Boolean)) H = r.vowel.map(v => r.sounds[v]?.s ?? 0); else P = null; } } catch {} P ??= cut(w.w);
        const all = P.reduce((s, x) => s + x.length + 1, 0), top = H ? Math.max(0, H.indexOf(1)) : 0; let a = 0, t = w.t;
        w.s = P.map((x, k) => { const at = a, d = w.d * (x.length + 1) / all, t0 = t; a += [...x].length; t += d; return [at, t0, t0 + Math.min(.06, d * .3), clamp(P.length < 2 ? base : k === top ? base + .1 : H && H[k] === 2 ? base * .7 : base * .5, .08, 1)]; });
      }); }
      return M;
    },
    syl(w) { if (w.sy) return w.sy; const L = [...w.w], s = w.s?.length ? w.s : [[0, w.t]], end = w.t + w.d; return (w.sy = s.map(([a, t, h, m, bend], i) => ({ m: m ?? .5, h: Math.max(i ? t : w.t, h ?? t), bend, a: i ? a : 0, b: s[i + 1]?.[0] ?? L.length, t: i ? t : w.t, e: Math.max(t + .06, s[i + 1]?.[1] ?? end) })).filter(q => q.b > q.a).map(q => ({ ...q, x: L.slice(q.a, q.b).join('') }))); },
  };

  load('pop');
})();
