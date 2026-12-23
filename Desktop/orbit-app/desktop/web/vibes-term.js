'use strict';
// Orbit desktop, the look of a song. Every song gets one of seven looks, each with its own moving picture for the full player (the
// scenes below) and its own lettering for the words that pop up in it (OrbitVibe.STYLE, used by player-fx.js, with vibes-term.css).
//   still  slow and sad      moon over water          folk  acoustic         hills and fireflies
//   dream  R&B, hazy, night  a drive through a city   pop   pop, funk        sunburst and bouncing balls
//   rap    hip-hop           a wall of speakers       rock  rock, metal      stage lights and a crowd
//   club   dance, electronic a tunnel
// Which one: the genre Apple lists for the song (meta.js), what the music does (music-ear.js) and the words. It may be wrong, so the
// full player has a button to choose another for that song; the choice is kept.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), KEY = 'orbit.vibes';
  const NAMES = { still: 'Quiet', folk: 'Acoustic', dream: 'Dreamy', pop: 'Pop', rap: 'Rap', rock: 'Rock', club: 'Electronic' }, KINDS = Object.keys(NAMES);
  // grow: how much wider a syllable gets while it is held; font: weight and family; w: how wide a letter is when it can't be measured yet; cap: largest lettering, as part of the picture's
  // height; most: words shown at once; lead: how long before its moment a syllable sets off; hit: how hard the picture is struck;
  // fx: how much flies about; even: all rows one size; soft: words fade away instead of breaking into pixels
  const STYLE = {
    still: { font: '340 100px Fraunces', cap: .19, lh: 1.16, most: 8, chars: 38, lead: .16, hit: 0, fx: .12, even: 1, soft: 1, rows: 2, wide: 1.1 },
    folk: { font: '400 100px NanumPen', cap: .34, lh: .92, most: 7, chars: 34, lead: .04, hit: 0, fx: .25, even: 1, soft: 1, rows: 2 },
    dream: { font: '300 100px Unbounded', cap: .19, lh: 1.34, most: 6, chars: 30, lead: .14, hit: 0, fx: .4, even: 1, soft: 1, rows: 2, low: 1, wide: 1.12, grow: .22 },
    pop: { font: '400 100px BagelFat', cap: .42, lh: .98, most: 5, chars: 24, lead: .07, hit: .3, fx: .8, rows: 3 },
    rap: { font: '400 100px Anton', cap: .86, lh: 1.02, most: 4, chars: 18, lead: 0, hit: 1, fx: 1, rows: 2, up: 1 },
    rock: { font: '400 100px Protest', cap: .56, lh: .92, most: 5, chars: 24, lead: .06, hit: 1, fx: 1, rows: 3, up: 1 },
    club: { font: '900 100px Anybody', cap: .4, lh: .96, most: 4, chars: 20, lead: .03, hit: .5, fx: 1, rows: 3, up: 1, wide: 1.28, grow: .56 },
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
  window.OrbitVibe = {
    NAMES, KINDS, STYLE, of, wide, load, judge, sound, text, on: f => { on.add(f); return () => on.delete(f); }, get kind() { return now.kind; }, chosen: id => mine[id] || null,
    choose(t, k) { if (k) mine[t.id] = k; else { delete mine[t.id]; delete found[t.id]; now.id = ''; } keep(); of(t); say(); },
    // the syllables of a word: letters a to b, sung from t to e
    syl(w) { if (w.sy) return w.sy; const L = [...w.w], s = w.s?.length > 1 ? w.s : [[0, w.t]], end = w.t + w.d; return (w.sy = s.map(([a, t], i) => ({ a: i ? a : 0, b: s[i + 1]?.[0] ?? L.length, t: i ? t : w.t, e: Math.max(t + .06, s[i + 1]?.[1] ?? end) })).filter(q => q.b > q.a).map(q => ({ ...q, x: L.slice(q.a, q.b).join('') }))); },
  };

  // ======== the scenes, for album-term.js. e: the picture (w by h dots, e.out), A: the cover's colours, e.t: seconds of movement,
  // e.amt: 1 while playing, e.kick and e.flash: the last drum hits dying away, e.lift: how big the chorus is, e.hits: words and clicks
  window.OrbitScenes = ({ B8, mix, lift, sheet, still, BONE, INK }) => {
    const TAU = Math.PI * 2, rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1, bay = (x, y) => B8[y & 7][x & 7];
    const pen = e => { const { w, h } = e, o = e.out.data; return (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= w || y >= h) return; const j = (y * w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }; };
    const paint = (e, f) => { const { w, h } = e, b = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y, bay(x, y)), j = (y * w + x) * 4; b[j] = c[0]; b[j + 1] = c[1]; b[j + 2] = c[2]; b[j + 3] = 255; } return b; };
    const hear = (e, u) => (e.ear ? e.ear.band(e.et, u) : (.3 + .18 * Math.sin(u * 9 + e.t * 1.4) + .12 * Math.sin(u * 23 - e.t * 2.2)) * e.amt), fresh = (e, f) => { for (const q of e.hits) if (!q.used) { q.used = 1; f(q); } for (const n of e.notes || []) if (!n.used) { n.used = 1; f(null, n); } };
    const sat = c => Math.max(...c) - Math.min(...c), far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const lead = A => (sat(A.glow) > 40 ? lift(A.glow, 225) : [255, 98, 64]), side = e => e.near * (e.mx / e.c / e.w - .5);

    // the moon, wearing the cover, crosses the sky with the song; every syllable drops a ring on the water
    const moon = { cell: 2, make(e) { const { w, h, A } = e, hz = e.hz = h * .66 | 0, a = e.a = lead(A); e.out = sheet(e, w, h); e.rip = []; const c1 = mix(INK, a, .2), c2 = mix(INK, a, .34); e.bg = paint(e, (x, y, b) => { const k = y < hz ? (y / hz) ** 3 : (1 - (y - hz) / (h - hz)) ** 2 * .7; return k * .9 > b + .32 ? c2 : k * 1.05 > b ? c1 : INK; }); e.stars = Array.from({ length: w * h / 420 | 0 }, (_, i) => [rnd(i) * w | 0, rnd(i + 900) ** 1.5 * hz * .9 | 0, rnd(i + 50) * 6, rnd(i + 70)]); },
      draw(e) {
        const { w, h, hz, t, A, a } = e, o = e.out.data, put = pen(e); o.set(e.bg); const p = e.part, R = h * .2 * (1 + .05 * e.lift), cx = w * (.16 + .68 * p) + side(e) * -14, cy = h * (.36 - .11 * Math.sin(Math.PI * p)), pale = mix(BONE, a, .16), dim = mix(INK, a, .55);
        fresh(e, (q, n) => { if (q) { e.rip.push({ x: q.x * w, y: hz + (h - hz) * (.18 + .6 * Math.random()), t, p: q.p }); if (e.rip.length > 9) e.rip.shift(); } else e.glint = { u: n.n, t }; });
        for (const [x, y, f, z] of e.stars) { const l = z * .5 + .35 * Math.sin(t * 1.2 + f) + (e.glint && t - e.glint.t < .8 && Math.abs(x / w - e.glint.u) < .06 ? .8 : 0); if (l > .25) put(x, y, l > .7 ? BONE : mix(INK, BONE, .45)); }
        const G = R * 2.5; for (let y = Math.max(0, cy - G | 0); y < Math.min(hz, cy + G); y++) for (let x = Math.max(0, cx - G | 0); x < Math.min(w, cx + G); x++) { const q = Math.hypot(x - cx, y - cy); if (q < R) { const u = .5 + (x - cx) / R * .42, v = .5 + (y - cy) / R * .42, l = A.lv(u, v) * .8 + .42 - (q / R) ** 6 * .3; put(x, y, l > bay(x, y) ? pale : mix(pale, dim, .62)); } else if ((1 - (q - R) / (G - R)) ** 2 * (.42 + .3 * e.lift) > bay(x, y)) put(x, y, dim); }
        for (let y = hz; y < h; y++) { const k = (y - hz) / (h - hz), half = R * (.5 + 1.2 * k) * (.72 + .28 * Math.sin(y * 1.9 - t * 1.7)), mid = cx + Math.sin(y * .8 - t * 1.3) * (1 + 7 * k); for (let x = Math.max(0, mid - half | 0); x < Math.min(w, mid + half); x++) { const l = (1 - Math.abs(x - mid) / half) * (1.05 - .6 * k) * (.75 + .4 * Math.sin(y * 2.7 + t * 2)); if (l > bay(x, y)) put(x, y, l > .62 ? pale : dim); } const s = y * 57.3 + t * (5 + 9 * k), n = 3 + 5 * k; for (let i = 0; i < 5; i++) { const x = (rnd(y * 7 + i) * w + Math.sin(s * .05 + i) * 6) | 0, L = n * (.4 + .6 * Math.sin(t * .9 + y + i * 2)); for (let j = 0; j < L; j++) put(x + j, y, dim); } }
        e.rip = e.rip.filter(r => t - r.t < 3.6); for (const r of e.rip) { const g = t - r.t, k = (r.y - hz) / (h - hz); for (const d of [0, 7, 14]) { const q = g * 24 * (.5 + k) * (1 + r.p * .4) - d; if (q < 1) continue; const l = (1 - g / 3.6) * (d ? .7 : 1.1), n = q * 5 | 0; for (let i = 0; i < n; i++) { const an = i / n * TAU, x = r.x + Math.cos(an) * q, y = r.y + Math.sin(an) * q * .24; if (y > hz && l > bay(x | 0, y | 0)) put(x, y, d ? dim : pale); } } }
        e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    // hills at dusk: the sun goes down as the song goes on, the grass bends with every syllable, notes light the fireflies
    const hills = { cell: 2, make(e) { const { w, h, A } = e, a = e.a = lead(A), R = A.ramp; e.out = sheet(e, w, h); const s = [INK, mix(INK, a, .26), mix(INK, a, .46), mix(a, R[4], .3)]; e.bg = paint(e, (x, y, b) => { const k = clamp(y / (h * .74)) ** 1.7 * 2.7, i = Math.min(2, k | 0); return k - i > b ? s[i + 1] : s[i]; }); e.tone = [mix(INK, R[2], .5), mix(INK, R[1], .36), mix(INK, R[0], .2)]; e.edge = [mix(INK, R[4], .8), mix(INK, R[3], .55), mix(INK, R[2], .4)]; e.bend = new Float32Array(w); e.blade = Array.from({ length: w }, (_, i) => rnd(i * 3 + 1)); e.fly2 = Array.from({ length: 34 }, (_, i) => ({ x: rnd(i) * w, y: h * (.42 + .5 * rnd(i + 40)), f: rnd(i + 80) * 6, l: 0, n: rnd(i + 120) })); e.gust = []; },
      draw(e, dt) {
        const { w, h, t, a } = e, o = e.out.data, put = pen(e); o.set(e.bg); const par = side(e) * -1, sun = mix(BONE, a, .35), r = h * .17 * (1 + .06 * e.lift), sx = w * .74 + par * 10, sy = h * (.3 + .36 * e.part);
        for (let y = -r | 0; y <= r; y++) for (let x = -r | 0; x <= r; x++) if (x * x + y * y < r * r) put(sx + x, sy + y, (y + r) / r * .5 + .12 < bay(x + 64, y + 64) + .42 ? sun : mix(sun, a, .6));
        fresh(e, (q, n) => { if (q) e.gust.push({ x: q.x * w, t, p: q.p }); else for (const f of e.fly2) if (Math.abs(f.n - n.n) < .12) f.l = 1; }); e.gust = e.gust.filter(g => t - g.t < 1.8);
        for (let k = 0; k < 3; k++) { const base = h * [.6, .7, .83][k], amp = h * [.1, .085, .06][k], sp = (t * [1.2, 2.6, 5][k] + e.fly * .3 * (k + 1)) + par * [14, 26, 44][k]; for (let x = 0; x < w; x++) { const u = (x + sp) / w * 6.28, y0 = base - amp * (Math.sin(u * [1.1, 1.7, 1.3][k] + k * 2) + .5 * Math.sin(u * [2.7, 3.9, 3.1][k] + k)) - hear(e, x / w) * h * .035 * (3 - k) * .5 | 0; for (let y = Math.max(0, y0); y < h; y++) { const d = y - y0; put(x, y, d < 1 ? e.edge[k] : d < 9 && (1 - d / 9) * .6 > bay(x + (sp | 0), y) ? e.edge[k] : e.tone[k]); } } }
        const mx = e.mx / e.c, tip = mix(INK, e.A.ramp[3], .75); for (let x = 0; x < w; x += 2) { const b = e.blade[x], L = h * (.09 + .13 * b); let to = Math.sin(t * 1.4 + x * .045) * 2.4 * e.amt + Math.sin(t * 2.9 + x * .11) * 1.1 * e.amt; for (const g of e.gust) { const q = Math.abs(x - g.x) - (t - g.t) * 120; to += Math.sign(x - g.x || 1) * 9 * g.p * Math.exp(-q * q / 500) * (1 - (t - g.t) / 1.8); } if (e.near > .05) { const q = x - mx; if (Math.abs(q) < 26) to += Math.sign(q || 1) * (1 - Math.abs(q) / 26) * 11 * e.near; } e.bend[x] += (to - e.bend[x]) * Math.min(1, dt * 9 || 1); for (let i = 0; i < L; i++) { const k = i / L; put(x + e.bend[x] * k * k, h - 1 - i, k > .82 && b > .35 ? tip : k > .5 ? e.edge[2] : INK); } }
        for (const f of e.fly2) { f.l = Math.max(0, f.l - dt * 1.4); const x = f.x + Math.sin(t * .5 + f.f) * 12 + Math.sin(t * 1.3 + f.f * 3) * 4, y = f.y + Math.cos(t * .7 + f.f * 2) * 7, l = clamp(.5 * Math.sin(t * 1.6 + f.f * 5) + f.l * 1.4); if (l < .2) continue; put(x, y, BONE); if (l > .45) for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + p, y + q, sun); if (l > .85) for (const [p, q] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, 1], [1, -1], [-1, -1]]) put(x + p, y + q, a); }
        e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    // a slow drive through a city at night: the windows are the sound, and the street lamps swell as they pass
    const drive = { cell: 2, make(e) { const { w, h, A } = e, hz = e.hz = h * .62 | 0, a = e.a = lead(A); e.out = sheet(e, w, h); const s = [INK, mix(INK, a, .28), mix(INK, a, .6)]; e.bg = paint(e, (x, y, b) => { const k = (y < hz ? clamp(y / hz) ** 2.2 : (1 - (y - hz) / (h - hz)) ** 3 * .55) * 1.9, i = Math.min(1, k | 0); return k - i > b ? s[i + 1] : s[i]; }); const row = (n, lo, hi, seed) => { const out = []; let x = 0, i = 0; while (x < w * 1.6) { const bw = 10 + rnd(seed + i) * n | 0; out.push({ x, w: bw, h: h * (lo + (hi - lo) * rnd(seed + i + 300)) | 0, s: seed + i, roof: rnd(seed + i + 600) > .6 }); x += bw + (rnd(seed + i + 90) > .7 ? 3 : 0); i++; } out.full = x; return out; }; e.far = row(16, .1, .3, 10); e.nearB = row(26, .16, .46, 500); e.lamps = Array.from({ length: 12 }, (_, i) => ({ z: (i + .5) / 12, s: i & 1 ? 1 : -1, c: i % 3 })); e.glows = []; const v = [...A.vis].sort((p, q) => sat(q) - sat(p)); e.cols = [a, lift(v[1], 200), mix(BONE, a, .3)]; },
      draw(e, dt) {
        const { w, h, hz, t, a } = e, o = e.out.data, put = pen(e); o.set(e.bg); const mid = w * .5 + side(e) * -40; e.z = (e.z || 0) + dt * e.amt * (.16 + .2 * e.lift + .15 * e.kick);
        fresh(e, (q, n) => { if (q) { e.glows.push({ x: q.x * w, y: h * (.12 + .4 * Math.random()), r: h * (.05 + .07 * q.p), t, c: e.cols[e.glows.length % 3] }); if (e.glows.length > 8) e.glows.shift(); } });
        const disc = (cx, cy, r, c, l) => { for (let y = Math.max(0, cy - r | 0); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, cx - r | 0); x <= Math.min(w - 1, cx + r); x++) { const q = Math.hypot(x - cx, y - cy) / r; if (q <= 1 && l * (q > .82 ? 1.25 : .62) > bay(x, y)) put(x, y, c); } };
        e.glows = e.glows.filter(g => t - g.t < 2.6); for (const g of e.glows) { const k = (t - g.t) / 2.6; disc(g.x, g.y - k * 10, g.r * (1 + k * 1.6), g.c, Math.min(1, (t - g.t) * 7) * (1 - k) * .75); }
        for (const [list, sp, wall, lit, dim] of [[e.far, 1.6, mix(INK, a, .16), mix(INK, a, .55), .6], [e.nearB, 4, INK, e.cols[2], 1]]) for (const b of list) { const x0 = ((b.x - t * sp - e.fly * sp * .15) % list.full + list.full) % list.full - 30 + side(e) * sp * -5 | 0; if (x0 > w) continue; const top = hz - b.h, l = .42 + hear(e, clamp((x0 + b.w / 2) / w)) * .8; for (let x = x0; x < x0 + b.w; x++) for (let y = top; y < hz; y++) put(x, y, wall); if (b.roof) for (let i = 1; i < 6; i++) put(x0 + b.w / 2, top - i, i === 5 && (t * 1.2 + b.s) % 2 < 1 ? a : wall); for (let y = hz - 4; y > top + 2; y -= 4) for (let x = x0 + 2; x < x0 + b.w - 2; x += 3) { const r = rnd(b.s * 31 + (y - hz) * 7 + (x - x0)), up = (hz - y) / b.h < l; if (up ? r > .3 : r > .78) { put(x, y, up ? lit : mix(INK, lit, .4)); put(x, y + 1, up ? lit : mix(INK, lit, .3)); } } }
        for (let y = hz; y < h; y++) { const k = (y - hz + 1) / (h - hz), z = 1 / k, half = w * .62 * k, on = ((z * .9 + e.z * 7) % 1 + 1) % 1 < .5; for (const s of [-1, 1]) for (let i = 0; i < 1 + 3 * k; i++) put(mid + s * half + i, y, mix(INK, BONE, .3 + .3 * k)); if (on) for (let i = -2.4 * k; i <= 2.4 * k; i++) put(mid + i, y, BONE); for (let x = 0; x < w; x += 1) { const u = hear(e, x / w); if ((u * .7 - k * .55) * (.6 + .4 * Math.sin(x * .7 + y * 1.3 + t * 3)) > bay(x, y)) put(x, y, mix(INK, a, .5)); } }
        for (const L of e.lamps) { L.z -= dt * e.amt * (.1 + .12 * e.lift + .1 * e.kick); if (L.z <= .07) L.z += 1; } for (const L of [...e.lamps].sort((p, q) => q.z - p.z)) { const s = .1 / L.z, x = mid + L.s * w * .75 * s, y = hz - h * .42 * s, r = Math.max(1, h * .1 * s * (1 + .25 * e.kick)); if (x < -r || x > w + r) continue; const c = e.cols[L.c]; for (let q = y; q < hz + s * h * .2; q++) put(x, q, mix(INK, BONE, .25)); disc(x, y, r, c, .95); disc(x + Math.sin(t * 2 + L.z * 9) * 2, hz + (hz - y) * .7 + s * h * .3, r * .8, c, .34); }
        e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    // a sunburst in the cover's own colours that turns a notch on every beat, with the sound as a row of balls being juggled
    const burst = { cell: 2, make(e) { const { w, h, A } = e, cx = w / 2, cy = h * .56; e.out = sheet(e, w, h); e.an = new Float32Array(w * h); e.ra = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { e.an[y * w + x] = Math.atan2(y - cy, x - cx) / TAU + .5; e.ra[y * w + x] = Math.hypot(x - cx, y - cy) / h; } const v = A.pal.map(c => lift(c, 215)).sort((p, q) => sat(q) - sat(p)), c1 = sat(v[0]) > 45 ? v[0] : [255, 98, 64], c2 = v.slice(1).sort((p, q) => far(q, c1) - far(p, c1))[0]; e.c1 = c1; e.c2 = far(c1, c2) > 130 ? c2 : mix(c1, BONE, .62); e.c3 = mix(c1, INK, .3); e.turn = 0; e.rings = []; e.ball = Array.from({ length: 15 }, () => ({ y: 0, v: 0 })); },
      draw(e, dt) {
        const { w, h, t, c1, c2, c3 } = e, o = e.out.data, put = pen(e), N = 9; e.turn += dt * e.amt * (.05 + .7 * e.kick + .06 * e.lift); fresh(e, q => { if (q) { e.rings.push({ t, p: q.p }); if (e.rings.length > 5) e.rings.shift(); } }); const R = e.rings.map(r => [(t - r.t) * 1.5, .05 + .05 * r.p]).filter(r => r[0] < 1.5), sway = side(e) * .12, inn = .17 + .05 * e.kick + .04 * e.lift, wob = .02 + .05 * e.lift;
        for (let i = 0, y = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const r = e.ra[i]; let k = (e.an[i] + e.turn * .12 + sway * r + wob * Math.sin(r * 9 - t * 3)) * N * 2 & 1; for (const [q, d] of R) if (r > q && r < q + d) k ^= 1; let c = k ? c1 : c2; if (r < inn) c = r > inn - .025 ? INK : BONE; else if ((r - .72) * 1.15 > bay(x, y)) c = c3; const j = i * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }
        const n = e.ball.length, br = Math.min(w / n * .36, h * .085); e.ball.forEach((b, i) => { const u = hear(e, i / (n - 1)), goal = u * h * .42; if (goal > b.y + 2) b.v = Math.max(b.v, (goal - b.y) * 9); b.v -= dt * h * 3.2; b.y += b.v * dt; if (b.y < 0) { b.y = 0; b.v = Math.abs(b.v) * .4; } const sq = b.y < 2 ? 1.12 : 1, cx = (i + .5) * w / n, cy = h - br - 2 - b.y; for (let y = -br * 1.2 | 0; y <= br * 1.2; y++) for (let x = -br * 1.2 | 0; x <= br * 1.2; x++) { const q = Math.hypot(x / sq, y * sq) / br; if (q <= 1) put(cx + x, cy + y, q > .82 ? INK : x + y < -br * .5 && q < .7 ? BONE : i & 1 ? c1 : c2); } });
        e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    // a wall of speakers: every cone is one part of the sound, the kick drum pumps them all, and a light sweeps across
    const wall = { cell: 2, make(e) { const { w, h, A } = e, s = e.s = h / 2, n = Math.ceil(w / s) + 1; e.out = sheet(e, w, h); e.a = lead(A); e.off = (w - n * s) / 2; const q = e.q = new Float32Array(w * h), id = e.id = new Uint8Array(w * h); e.n = n; e.pump = new Float32Array(n * 2 + 2); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const cx = Math.max(0, Math.min(n - 1, Math.floor((x - e.off) / s))), cy = Math.min(1, y / s | 0), dx = (x - e.off - (cx + .5) * s) / s, dy = (y - (cy + .5) * s) / s, i = y * w + x; id[i] = cy * n + cx; q[i] = Math.max(Math.abs(dx), Math.abs(dy)) > .478 ? 9 : Math.abs(Math.abs(dx) - .42) < .022 && Math.abs(Math.abs(dy) - .42) < .022 ? 8 : Math.hypot(dx, dy); } e.beam = -1; },
      draw(e, dt) {
        const { w, h, t, a, A, n, s } = e, o = e.out.data, body = mix(INK, BONE, .1), rim = mix(INK, BONE, .34), cone = [mix(INK, a, .2), mix(INK, a, .5)], hot = mix(a, BONE, .35 + .5 * e.flash), bx = (Math.sin(t * .55) * .55 + .5) * w, mx = e.mx / e.c; fresh(e, q => { if (q) { const c = clamp((q.x * w - e.off) / s | 0, 0, n - 1); for (const k of [c, c + n]) e.pump[k] = Math.min(1.5, e.pump[k] + q.p * .8); } });
        for (let i = 0; i < n * 2; i++) { const to = Math.max(hear(e, (i % n + .5) / n) * .55 * (i < n ? 1 : .8), e.kick); e.pump[i] += (to - e.pump[i]) * Math.min(1, dt * (to > e.pump[i] ? 40 : 11)); }
        for (let i = 0, y = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let q = e.q[i], c; const k = e.id[i], p = e.pump[k], b = B8[y & 7][x & 7], light = .1 + .55 * Math.max(0, 1 - Math.abs(x + (y - h / 2) * .5 - bx) / (w * .16)) + (e.near > .05 ? .4 * e.near * Math.max(0, 1 - Math.abs(x - mx) / (w * .1)) : 0) + .22 * e.lift;
          if (q === 9) c = INK; else if (q === 8) c = rim; else if (q > .4) c = light > b + .2 ? rim : body; else if (q > .375) c = hot; else { const z = q / (1 + .3 * p); if (z > .305) c = z > .33 || (z * 90 & 1) ? INK : cone[0]; else if (z > .13) c = (z * 46 - p * 3 | 0) % 3 === 0 ? INK : light + p * .6 * (1 - z * 2) > b ? cone[1] : cone[0]; else { const u = ((x - e.off) / s % 1 + 1) % 1 - .5, v = y / s % 1 - .5, m = .5 / .13 / (1 + .3 * p); c = z > .118 ? hot : A.show(A.col(.5 + u * m, .5 + v * m)); } }
          const j = i * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }
        e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    // a stage: the lights swing, the crowd jumps with the drums, lightning on the snare, flames when it opens up
    const stage = { cell: 2, make(e) { const { w, h, A } = e, a = e.a = lead(A); e.out = sheet(e, w, h); e.bg = paint(e, (x, y, b) => (clamp(y / h - .35) * .75 > b ? mix(INK, a, .24) : INK)); e.crowd = [0, 1].map(r => Array.from({ length: w / (r ? 13 : 9) | 0 }, (_, i) => ({ x: (i + .5 + (rnd(i + r * 99) - .5) * .7) * (r ? 13 : 9), h: rnd(i + 7 + r * 50), f: rnd(i + 200) * 6, arm: rnd(i + 31 + r * 9), jump: 0 }))); e.bolts = []; e.heat = new Float32Array(w); },
      draw(e, dt) {
        const { w, h, t, a } = e, o = e.out.data, put = pen(e), pow = .85 + .4 * e.lift + .6 * e.kick; o.set(e.bg); const pale = mix(a, BONE, .55);
        for (let k = 0; k < 7; k++) { const x0 = w * (k + .5) / 7, an = Math.sin(t * (.7 + k * .13) + k * 1.7) * .75 + side(e) * 1.6, l = clamp(.25 + hear(e, k / 6)) * pow, c = k % 3 === 1 ? pale : a; for (let y = 0; y < h; y++) { const m = x0 + y * an, half = 2 + y * .16, f = l * (1.15 - y / h); for (let x = Math.max(0, m - half | 0); x <= Math.min(w - 1, m + half); x++) if (f * (1.1 - Math.abs(x - m) / half * .8) > B8[y & 7][x & 7]) { const j = (y * w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; } } for (let y = 0; y < 4; y++) for (let x = -4; x <= 4; x++) put(x0 + x, y, l > .4 ? BONE : c); }
        fresh(e, q => { if (q && q.p > .72) { let x = q.x * w, y = 0; const L = [[x, y]]; while (y < h * .8) { x += (Math.random() - .5) * 26; y += 5 + Math.random() * 9; L.push([x, y]); } e.bolts.push({ L, t }); if (e.bolts.length > 3) e.bolts.shift(); } }); e.bolts = e.bolts.filter(b => t - b.t < .28);
        for (const b of e.bolts) { if (((t - b.t) * 22 | 0) % 2) continue; b.L.forEach(([x1, y1], i) => { if (!i) return; const [x0, y0] = b.L[i - 1]; for (let k = 0; k <= 12; k++) for (const d of [0, 1, 2]) put(x0 + (x1 - x0) * k / 12 + d, y0 + (y1 - y0) * k / 12, d === 1 ? BONE : pale); }); }
        const fire = clamp(e.lift * 1.25 - .25) * h * .5 + e.kick * h * .16; if (fire > 3) for (let x = 0; x < w; x++) { const f = Math.max(0, Math.sin(x / w * TAU * 4 + .6)) ** 2, H = fire * f * (.55 + .45 * Math.sin(x * .8 + t * 17) * Math.sin(x * .31 - t * 11)); for (let i = 0; i < H; i++) { const k = i / H; if (1.2 - k > bay(x, (h - i + t * 40) | 0)) put(x, h * .86 - i, k < .3 ? BONE : k < .62 ? [255, 190, 120] : a); } }
        e.crowd.forEach((row, r) => { const c = r ? INK : mix(INK, a, .3), edge = r ? a : mix(INK, a, .62), R = r ? 5.4 : 3.6; for (const p of row) { const to = (e.kick * (.6 + .6 * p.h) + e.amt * .28 * Math.max(0, Math.sin(t * 5 + p.f))) * h * .085; p.jump += (to - p.jump) * Math.min(1, dt * 18 || 1); const y0 = h * (r ? .9 : .8) - p.h * h * .05 - p.jump, x = p.x; for (let y = -R | 0; y <= R; y++) for (let q = -R | 0; q <= R; q++) { const d = Math.hypot(q, y); if (d <= R) put(x + q, y0 + y, d > R - 1.3 && y < 1 ? edge : c); } for (let y = y0 + R - 1; y < h; y++) for (let q = -R * 1.5; q <= R * 1.5; q++) put(x + q, y, y < y0 + R + 1 ? edge : c); if (p.arm > .45) { const s = p.arm > .72 ? 1 : -1, L = h * (r ? .17 : .12), wave = Math.sin(t * 6 + p.f) * 3 * e.amt; for (let i = 0; i < L; i++) for (let q = -1; q <= 1; q++) put(x + s * R * 1.2 + q + wave * i / L, y0 + R - i, q === 1 ? edge : c); const hx = x + s * R * 1.2 + wave, hy = y0 + R - L; if (p.arm > .86) for (const q of [-2, 2]) for (let i = 0; i < 5; i++) put(hx + q, hy - i, edge); for (let y = -2; y <= 1; y++) for (let q = -2; q <= 2; q++) put(hx + q, hy + y, c); } } });
        if (e.flash > .5) for (let i = 0; i < w * h * .02; i++) put(Math.random() * w, Math.random() * h * .5, BONE); e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    // a tunnel you fly through: each side of it is one part of the sound, the kick throws you forward, notes fire beams
    const tunnel = { cell: 2, make(e) { const { w, h, A } = e, n = (w * 1.5 | 0) * (h * 1.5 | 0); e.out = sheet(e, w, h); e.W = w * 1.5 | 0; e.H = h * 1.5 | 0; e.d = new Float32Array(n); e.sg = new Uint8Array(n); e.gl = new Uint8Array(n); for (let y = 0; y < e.H; y++) for (let x = 0; x < e.W; x++) { const dx = (x - e.W / 2) / w * 2, dy = (y - e.H / 2) / h * 2, m = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx) * .72 + Math.abs(dy) * .72, .02), i = y * e.W + x, s = (Math.atan2(dy, dx) / TAU + .5) * 32; e.d[i] = 1 / m; e.sg[i] = s & 31; e.gl[i] = s % 1 < .05 + .03 / m ? 1 : 0; } e.a = lead(A); const v = [...A.vis].sort((p, q) => sat(q) - sat(p)); e.cols = [e.a, lift(far(v[1], e.a) > 90 ? v[1] : v[3], 170), mix(e.a, BONE, .55)]; e.z = 0; e.rays = []; e.px = e.W / 2; },
      draw(e, dt) {
        const { w, h, W, H, t, cols } = e, o = e.out.data; e.z += dt * e.amt * (1.1 + 2 * e.lift + 6 * e.kick); fresh(e, (q, n) => { e.rays.push({ a: n ? (n.n - .5) * 4 + (Math.random() < .5 ? 0 : Math.PI) : Math.random() * TAU, t }); if (e.rays.length > 9) e.rays.shift(); }); const lv = Array.from({ length: 32 }, (_, i) => hear(e, Math.abs(i - 16) / 16)), dark = cols.map(c => mix(INK, c, .3)), mid = cols.map(c => mix(INK, c, .62)), ox = clamp((W - w) / 2 - Math.sin(t * .5) * w * .09 - side(e) * w * .3, 0, W - w) | 0, oy = clamp((H - h) / 2 - Math.cos(t * .37) * h * .1, 0, H - h) | 0;
        for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) { const i = (y + oy) * W + x + ox, d = e.d[i], z = d * 1.6 + e.z, ring = Math.floor(z), f = z - ring, s = e.sg[i] + (ring & 1) * 1 & 31, k = (ring % 3 + 3) % 3, l = lv[s] * 1.25 * Math.min(1, 2.6 / d) + .3 * e.kick / d; let c; if (d > 13) c = BONE; else if (f < .07 * Math.min(1.6, d) || e.gl[i]) c = d < 5 ? mid[k] : dark[k]; else if (l > B8[y & 7][x & 7] + .34) c = cols[k]; else if (l > B8[y & 7][x & 7] * .7) c = dark[k]; else c = INK; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }
        const put = pen(e), cx = W / 2 - ox, cy = H / 2 - oy; e.rays = e.rays.filter(r => t - r.t < .5); for (const r of e.rays) { const g = (t - r.t) / .5; for (let q = w * g * .5; q < w * (g * .8 + .22); q++) for (const d of [0, 1]) put(cx + Math.cos(r.a) * q - Math.sin(r.a) * d, cy + Math.sin(r.a) * q + Math.cos(r.a) * d, d ? BONE : cols[2]); }
        e.g.putImageData(e.out, 0, 0);
      }, hit: () => -1 };

    return { still: moon, folk: hills, dream: drive, pop: burst, rap: wall, rock: stage, club: tunnel };
  };
  load('pop');
})();
