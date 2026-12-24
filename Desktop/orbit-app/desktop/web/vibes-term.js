'use strict';
// Orbit desktop, the look of a song. Every song gets one of seven looks: still (slow and sad), folk (acoustic), dream (R&B, hazy), pop,
// rap, rock and club (dance). The picture in the full player is the same land for all of them, and its shape is never changed; the look
// sets the weather and the light around it (OrbitDress below) and how hard the words in it hit (OrbitVibe.STYLE, used by player-fx.js).
// Which one: the genre Apple lists for the song (meta.js), what the music does (music-ear.js) and the words. It may be wrong, so the
// full player has a button to choose another for that song; the choice is kept.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), KEY = 'orbit.vibes';
  const NAMES = { still: 'Quiet', folk: 'Acoustic', dream: 'Dreamy', pop: 'Pop', rap: 'Rap', rock: 'Rock', club: 'Electronic' }, KINDS = Object.keys(NAMES);
  // One lettering, VT323, the letters of an old computer screen (retro-term.js types them out, vibes-term.css makes them glow). One line
  // at a time, as large as the free part of the picture allows.
  // font: weight and family to measure with; wide: how much wider than measured; cap: largest lettering, as part of the height it may
  // use; most: words shown at once; lead: how long before its moment a syllable sets off; hit: how hard the picture is struck; fx: how
  // much flies about; even: all rows one size; soft: words don't break into pixels when they go
  const look = (hit, fx) => ({ font: '400 100px VT323', cap: 1.06, lh: .86, rows: 1, even: 1, soft: 1, most: 4, chars: 15, lead: .05, hit, fx });
  const STYLE = { still: look(0, .04), folk: look(0, .08), dream: look(0, .12), pop: look(.15, .24), rap: look(.5, .3), rock: look(.5, .3), club: look(.25, .3) };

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
  window.OrbitVibe = {
    NAMES, KINDS, STYLE, of, wide, load, judge, sound, text, on: f => { on.add(f); return () => on.delete(f); }, get kind() { return now.kind; }, chosen: id => mine[id] || null,
    choose(t, k) { if (k) mine[t.id] = k; else { delete mine[t.id]; delete found[t.id]; now.id = ''; } keep(); of(t); say(); },
    // the syllables of a word: letters a to b, sung from t to e. h: the moment its vowel comes, which is when it is felt to land;
    // m: how hard it is sung against the ones around it, 0 to 1; bend: the notes it moves over, when there are several
    syl(w) { if (w.sy) return w.sy; const L = [...w.w], s = w.s?.length ? w.s : [[0, w.t]], end = w.t + w.d; return (w.sy = s.map(([a, t, h, m, bend], i) => ({ m: m ?? .5, h: Math.max(i ? t : w.t, h ?? t), bend, a: i ? a : 0, b: s[i + 1]?.[0] ?? L.length, t: i ? t : w.t, e: Math.max(t + .06, s[i + 1]?.[1] ?? end) })).filter(q => q.b > q.a).map(q => ({ ...q, x: L.slice(q.a, q.b).join('') }))); },
  };

  // ======== the dress of a song. The full player always shows the same land: the queue as ridges, and the song as a record planet that
  // crosses the sky (album-term.js, ridges; player-fx.js, sky). Around it: weather that suits the song, light on the horizon that is the
  // sound itself, and what Orbit hears (notes, the singer, the bar).
  //   still  snow            folk  fireflies                  dream  slow twinkling stars       pop  squares that jump on the beat
  //   rap    embers          rock  rain, and embers in it     club   streaks of stars
  window.OrbitDress = ({ B8, mix, lift, BONE, INK }) => {
    const rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1, bay = (x, y) => B8[y & 7][x & 7], sat = c => Math.max(...c) - Math.min(...c), WARM = [255, 206, 120], HOT = [255, 190, 120];
    const pen = (e, o) => (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= e.w || y >= e.h) return; const j = (y * e.w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }, SQ = [[0, 0], [1, 0], [0, 1], [1, 1]], PLUS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    // squares that rise from the bottom and thin out on the way
    const embers = (e, o, n) => { const put = pen(e, o); for (let i = 0; i < n; i++) { const v = .5 + rnd(i + 9), y = 1 - (rnd(i + 60) + (e.up2 || 0) * v) % 1; if (y * 1.4 < bay(i, i * 3)) continue; const x = rnd(i) * e.w + Math.sin(e.t * 2 + i) * 3; for (const [p, q] of SQ) put(x + p, y * e.h + q, v > 1.1 ? HOT : e.a); } };
    const weather = {
      still: { back(e, o, dt) { e.fall = (e.fall || 0) + dt * (3 + 14 * e.voice); const put = pen(e, o); for (let i = 0; i < 110; i++) { const z = .4 + rnd(i) * .8, y = (rnd(i + 90) * e.h + e.fall * z) % (e.h * .72), x = rnd(i + 40) * e.w + Math.sin(e.t * .5 + i) * 4, c = mix(INK, BONE, .35 + .5 * z * (.6 + .4 * e.voice)); if (z > .95) for (const [p, q] of SQ) put(x + p, y + q, c); else put(x, y, c); } } },
      folk: { front(e, o) { const put = pen(e, o); for (let i = 0; i < 38; i++) { const x = rnd(i) * e.w + Math.sin(e.t * .5 + i * 2) * 8, y = e.h * (.4 + .5 * rnd(i + 40)) + Math.cos(e.t * .7 + i) * 4, l = Math.sin(e.t * 1.5 + i * 5) + .8 * e.voice + 1.2 * e.kick; if (l < .1) continue; put(x, y, BONE); if (l > .5) for (const [p, q] of PLUS) put(x + p, y + q, WARM); } } },
      dream: { back(e, o) { const put = pen(e, o); for (let i = 0; i < 60; i++) { const z = .3 + rnd(i), x = ((rnd(i + 30) * e.w - e.t * 3 * z) % e.w + e.w) % e.w, y = rnd(i + 70) * e.h * .6 + Math.sin(e.t * .4 + i) * 3, l = .5 * Math.sin(e.t * .8 + i * 3) + .5 * z + .6 * e.voice; if (l < .35) continue; put(x, y, mix(INK, BONE, Math.min(1, l))); if (l > .8) for (const [p, q] of PLUS) put(x + p, y + q, e.a); if (l > 1.15) for (const [p, q] of PLUS) put(x + 2 * p, y + 2 * q, mix(INK, e.a, .6)); } } },
      pop: { front(e, o, dt) { const put = pen(e, o); e.hop = Math.max(e.kick, (e.hop || 0) - dt * 2.2); e.fall = (e.fall || 0) + dt * 5; for (let i = 0; i < 44; i++) { const z = .4 + rnd(i + 9), y = (rnd(i + 60) * e.h + e.fall * z) % e.h - e.hop * e.h * .14 * z, x = rnd(i) * e.w + Math.sin(e.t * 1.3 + i) * 2, c = i % 3 === 0 ? BONE : i % 3 === 1 ? e.a : HOT; for (const [p, q] of SQ) if (z > .8 || !q) put(x + p, y + q, c); } } },
      rap: { front(e, o) { embers(e, o, 34); }, back(e, o, dt) { e.up2 = (e.up2 || 0) + dt * (.07 + .5 * e.kick); } },
      rock: { front(e, o) { embers(e, o, 26); }, back(e, o, dt) { e.up2 = (e.up2 || 0) + dt * (.12 + .7 * e.kick); e.go2 = (e.go2 || 0) + dt * (60 + 130 * e.kick + 60 * e.lift); const put = pen(e, o), c = mix(INK, BONE, .3 + .5 * e.flash); for (let i = 0; i < 70; i++) { const z = .6 + rnd(i) * .6, L = 3 + 6 * z, y = (rnd(i + 70) * e.h + e.go2 * z) % (e.h * .75), x = ((rnd(i + 5) * e.w * 1.3 - y * .35) % e.w + e.w) % e.w; for (let q = 0; q < L; q++) put(x + q * .35, y - q, c); } } },
      club: { back(e, o, dt) { e.go2 = (e.go2 || 0) + dt * (25 + 170 * e.kick + 60 * e.lift); const put = pen(e, o); for (let i = 0; i < 44; i++) { const z = .4 + rnd(i), x = e.w * 1.2 - (rnd(i + 5) * e.w * 1.2 + e.go2 * z) % (e.w * 1.3), y = rnd(i + 70) * e.h * .56, L = 5 + 14 * z * (.3 + e.kick); for (let q = 0; q < L; q++) if (1 - q / L > bay(x + q | 0, y | 0)) put(x + q, y, q < 2 ? BONE : mix(INK, e.a, .8)); } } },
    };
    // the light on the horizon is the sound itself: every column stands as high as its part of the spectrum, bass on the left. How bright
    // it is follows the part of the music that carries this look; the quiet one glows paler
    const LIGHT = { still: [.28, e => e.voice, .6], folk: [.3, e => .3 + .7 * e.voice], dream: [.3, e => .25 + .75 * e.voice, .25], pop: [.24, e => Math.max(e.kick, .7 * e.voice)], rap: [.22, e => Math.max(e.kick, .6 * e.voice)], rock: [.22, e => Math.max(e.kick, .8 * e.flash, .5 * e.voice)], club: [.24, e => Math.max(e.kick, .7 * e.low)] };
    const glow = (k, e, o) => {
      const [base, f, pale] = LIGHT[k], c = pale ? mix(e.a, BONE, pale) : e.a, H = Math.min(e.h, e.top + 6 | 0), l = f(e), dark = mix(INK, c, .34), mid = mix(INK, c, .62), hot = mix(c, BONE, .35);
      for (let x = 0; x < e.w; x++) { const v = e.ear ? e.ear.band(e.et, (x >> 2 << 2) / e.w) : .3; e.col[x] += (v - e.col[x]) * (v > e.col[x] ? .5 : .16); const up = H * clamp(base + (.18 + .62 * l) * e.col[x] + .22 * e.lift, .1, .92); for (let y = Math.max(0, H - up | 0); y < H; y++) { const k = 1 - (H - y) / up, b = bay(x, y); if (k * 1.5 * (.55 + .5 * l) > b) { const j = (y * e.w + x) * 4, q = k - .82 + .3 * l > b ? hot : k - .4 > b ? mid : dark; o[j] = q[0]; o[j + 1] = q[1]; o[j + 2] = q[2]; } } }
    };
    // what Orbit hears, drawn into the picture. Which of these stand out follows what leads the song just then (music-ear.js, drive().lead)
    const heard = {
      // struck notes become stars, placed by pitch and joined up in the order they were played
      back(e, o, d) { const put = pen(e, o), k = .35 + .65 * d.lead.notes; for (const n of e.notes || []) if (!n.used) { n.used = 1; e.con.push({ x: e.w * (.06 + .88 * n.n), y: e.h * (.44 - .38 * n.n + .08 * Math.sin(n.n * 40 + e.con.length)), t: e.t, v: n.v }); } e.con = e.con.filter(n => e.t - n.t < 2.6).slice(-9);
        e.con.forEach((n, i) => { const l = (1 - (e.t - n.t) / 2.6) * k, p = e.con[i - 1]; if (p) { const L = Math.max(Math.abs(n.x - p.x), Math.abs(n.y - p.y)); for (let q = 2; q < L - 1; q += 2) if (l * .9 > bay(q, i)) put(p.x + (n.x - p.x) * q / L, p.y + (n.y - p.y) * q / L, mix(INK, BONE, .5)); } if (l < .08) return; put(n.x, n.y, BONE); const r = 1 + Math.round(2 * n.v * l * (e.t - n.t < .25 ? 1.6 : 1)); for (let q = 1; q <= r; q++) for (const [a, b] of [[q, 0], [-q, 0], [0, q], [0, -q]]) put(n.x + a, n.y + b, q === r ? e.a : BONE); }); },
      // the singer's melody is a line of light that streams out of the planet, as high as they sing and as bright as they are loud;
      // a moon runs along the ring once a bar and comes past the front on the first beat
      front(e, o, d) {
        const put = pen(e, o), s = e.sun; if (!s) return; const T = e.et, k = .45 + .55 * d.lead.voice; if (e.mel.length && T < e.mel[0][0]) e.mel = []; if (!e.mel.length || T - e.mel[0][0] > .028) e.mel.unshift([T, d.pitch, d.voice]); if (e.mel.length > 170) e.mel.length = 170;
        let py = null; const x0 = s.x; for (let i = 0; i < e.mel.length; i++) { const [a, p, v] = e.mel[i], dx = (T - a) * 30, y = s.y + (.42 - p) * e.h * .55 * clamp(dx / 26); if (dx < s.r * 1.1) { py = y; continue; } for (const side of [-1, 1]) { const x = x0 + side * dx; if (x < 0 || x >= e.w || v < .1) continue; const l = v * k * (1 - dx / (e.w * .75)) * 1.6, lo = Math.min(y, py ?? y), hi = Math.max(y, py ?? y); for (let q = lo | 0; q <= hi; q++) { if (l > bay(x, q) * .7) put(x, q, l > .75 ? BONE : e.a); if (l > .5 && l - .3 > bay(x, q + 1)) put(x, q + 1, e.a); } } py = y; }
        const B = d.beat && e.ear.beats?.()?.[d.beat.i]; if (B) { const a = ((B[1] - 1 + d.beat.k) / 4) * Math.PI * 2 + Math.PI / 2, r = s.r / 1.15 * 1.72, x = Math.cos(a) * r, y = Math.sin(a) * r * .26, on = d.pulse > .5; if (Math.sin(a) > -.35) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (on || !(i && j)) put(s.x + x * .95 + y * .3 + i, s.y + y * .95 - x * .3 + j, on && B[1] === 1 ? e.a : BONE); }
      },
    };
    const dress = k => ({ make(e) { e.con = []; e.mel = []; e.col = new Float32Array(e.w); },
      back(e, o, dt) { e.now2 = e.ear ? window.OrbitEar.drive(e.et, window.OrbitEar.force()) : null; glow(k, e, o); weather[k].back?.(e, o, dt); if (e.now2) heard.back(e, o, e.now2); },
      front(e, o, dt) { weather[k].front?.(e, o, dt); if (e.now2) heard.front(e, o, e.now2); } });
    const all = Object.fromEntries(KINDS.map(k => [k, dress(k)])); return { of: k => all[k] || null, tint(e) { e.a = sat(e.A.glow) > 40 ? lift(e.A.glow, 225) : [255, 98, 64]; } };
  };
  load('pop');
})();
