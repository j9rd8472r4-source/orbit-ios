'use strict';
// MARS (Orbit 5.0): Orbit's AI DJ, rebuilt from Nozza's beam sketches (design rounds 1-19).
//  - His body: four flush beams of one metal on one continuous joint at their exact middle (mars-figure.js, design v1).
//    The top two screens are his interface: green = Mars, blue = the music. He has no buttons; you touch his screens.
//  - He lives top right on Home. Tap him (or Tune in on his card) and he slides down the edge of the screen to the
//    bottom bar (with sparks, a scrape, a slam and a ta-da), and the mix starts when he lands.
//  - One endless mix, Spotify DJ simple: songs picked a few at a time from your own listening (local.js tarsPlan,
//    marsLeg), a short TEXT line every few songs (no voice, no blips, the music is never ducked or interrupted).
//    Tap green: switch it up. Hold green: pick a vibe (Chill, Hype, Throwbacks, New to you, Focus) or Stop Mars.
//    Tap blue: pause or play. Skips and saves teach the picks (local.js already learns from both).
//  - On the bar he dances to the song's mood (VibeAnalyzer energy and tempo via OrbitSlabs): hype, upbeat, chill, sad.
//    He stays rigid (no beam changes size): only whole-body moves, and his outer beams swing forward and back on the
//    middle hinge as arms. Each mood brings a prop in front of him (DJ booth, pads, record player, umbrella) and,
//    on Home, its own stage (concert lights, notes, amber haze, rain).
//  - While he's on air the bar is his ("Mini Mars"), and Now Playing is his screen: the phosphor CRT player. Going
//    from it to a normal page (artist, album) "unplugs": the tube switches off and the signal zips back into him.
// Rules from the design rounds: one metal, sharp corners, beams flush; never the side-on walk; no typing.
(function () {
  const M = window.Mars7; if (!M) return;
  const D = M.DES.v1, LB = 700, BW = LB / D.ratio, FG = M.frontGeo(600, 900, LB, BW, 16);
  const SBX = {}; D.screens.forEach(sc => { if (!sc.deco) SBX[sc.k] = M.screenBox(FG, sc); });
  const { sin, cos, abs, PI, min, max } = Math;
  const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const sm = x => x * x * (3 - 2 * x);
  const pulse = (x, a, d) => { const k = (x - a) / d; return k < 0 || k > 1 ? 0 : sin(PI * k); };
  const backOut = x => { const c = 1.9; x = clamp(x); return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
  const f1 = x => (+x).toFixed(1);
  const pts = a => a.map(q => f1(q[0]) + ',' + f1(q[1])).join(' ');
  const rnd = Math.random;

  // ---------------------------------------------------------------- settings (kept from 4.8/4.9: how often he talks)
  const KEY = 'tars';
  const load = () => { try { return { talk: 'leg', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { talk: 'leg' }; } };
  const SET = load();
  const saveSet = () => { try { localStorage.setItem(KEY, JSON.stringify(SET)); } catch { /* private mode */ } };
  const TALK = { rare: ['RARELY', 6], leg: ['SOMETIMES', 3], song: ['A LOT', 1] };

  // ---------------------------------------------------------------- what the app told us (Tars.swift push)
  let T = { onAir: false, speaking: false, text: '', seq: 0 };
  // the mix this page is running: ids it has sent, songs waiting to be added, which kind of pick comes next, the vibe
  let mix = null, busy = false, pending = null;

  // ---------------------------------------------------------------- his lines (text only, short, his voice)
  const recent = [];
  const pick = list => { const pool = list.filter(x => !recent.includes(x)); const p = (pool.length ? pool : list)[Math.floor(rnd() * (pool.length ? pool : list).length)]; recent.push(p); if (recent.length > 24) recent.shift(); return p; };
  const fill = (s, f) => s.replace(/\{(\w+)\}/g, (_, k) => (f[k] == null ? '' : String(f[k])));
  const artistOf = t => ((t && t.artists) || []).map(a => a && a.name).filter(Boolean)[0] || 'someone';
  const why = x => String((x && x.why) || '').replace(/^./, c => c.toLowerCase()).replace(/\.$/, '');
  const daypart = h => (h < 5 ? 'late' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening');
  const LN = {
    open: { late: ['It\'s late. Good. Fewer distractions.', 'Late shift. Lucky for you, I don\'t sleep.'], morning: ['Morning. I\'m Mars.', 'Good morning. I\'ve done the hard part.'],
      afternoon: ['Afternoon. Let\'s fix the rest of your day.', 'Afternoon. I\'m Mars.'], evening: ['Evening. I\'m Mars.', 'Evening. Settle in.'] },
    first: ['Starting with one you love: {title}.', 'First up, {title}. Trust me.', 'Opening with {title}, by {artist}.'],
    song: ['{title}. {why}.', 'Next: {title}. {why}.', '{title}, {artist}. {why}.'],
    fresh: ['New to you: {title}. Give it a minute.', 'Here\'s {title}. Never played it. Now you have.', '{title}. I ran the numbers. The numbers like this one.'],
    switch: ['Switching it up. Keep up.', 'New direction. You\'ll thank me.', 'Changing lanes. Hold on.'],
    switched: ['Here\'s {title}.', '{title}, coming up.', 'Starting with {title}.'],
    vibe: { chill: ['Turning it down. Breathe.'], hype: ['Fine. Let\'s wake the neighbours.'], home: ['Back to when you had questionable taste.'], new: ['Brand new to you, coming up.'], focus: ['Heads down. I\'ll keep it steady.'] },
    pause: ['Holding. I\'ll be right here.'], resume: ['Back on air.'],
    saved: ['Saved. Good call.'], unsaved: ['Unsaved. Bold.'],
    ended: ['Ending the mix. The music stays.', 'Mix over. The queue\'s all yours again.'],
    empty: ['I need something to work with. Play a few songs, like a few, and tap me again.'],
    none: ['I\'ve got nothing new for that right now. Carrying on.'],
    failed: ['Couldn\'t reach the music. Try me again in a minute.'],
    signoff: ['That\'s me for now. The music keeps going.'],
  };
  function lineFor(x) {
    const t = x.t, f = { title: t.title, artist: artistOf(t), why: why(x) };
    if (x.seed || /^new to you/i.test(x.why || '')) return fill(pick(LN.fresh), f);
    return f.why ? fill(pick(LN.song), f) : fill('{title}, {artist}.', f);
  }

  // say: text only. In the app Tars.swift keeps the line (and shows it with the phone locked); here it's typed out.
  function say(text) {
    text = String(text || '').trim(); if (!text) return;
    if (NATIVE) return send('tarsSay', { text });
    state({ speaking: true, text, seq: (T.seq || 0) + 1 });
    clearTimeout(say.t); say.t = setTimeout(() => { if (T.text === text) state({ speaking: false }); }, (0.7 + text.length / 30 + 2.4) * 1000);
  }

  // Preview only (no app): what Tars.swift does when a song starts.
  let pv = { lines: {}, ids: new Set(), last: null, lastId: null, spoken: new Set() };
  if (!NATIVE) setInterval(() => {
    const t = current(); if (!T.onAir || !t || !P.playing || P.position < 0.3 || t.id === pv.last) return;
    const prev = pv.last; pv.last = t.id;
    if (pv.ids.has(t.id)) { if (!pv.spoken.has(t.id)) { pv.spoken.add(t.id); if (pv.lines[t.id]) say(pv.lines[t.id]); } }
    else if (prev && prev === pv.lastId) { state({ onAir: false }); say(pick(LN.signoff)); }
  }, 400);

  // ---------------------------------------------------------------- the mix
  const slimT = t => ({ id: t.id, title: t.title, artists: t.artists, album: t.album, albumId: t.albumId, duration: t.duration, art: t.art });
  const KINDS = ['more', 'new', 'home', 'deep'];
  // lines: every Nth song gets one (how often he talks); the first song of a start always does
  function linesFor(items, firstLine) {
    const every = (TALK[SET.talk] || TALK.leg)[1], lines = {};
    items.forEach((x, i) => { mix.n++; if (i === 0 && firstLine) lines[x.t.id] = firstLine; else if (mix.n % every === 0) lines[x.t.id] = lineFor(x); });
    return lines;
  }
  // interleave the plan's legs (familiar, new, saves, throwbacks) so the mix moves between them a song at a time
  function interleave(legs) {
    const out = [], qs = legs.map(l => l.items.slice()); let left = true;
    while (left) { left = false; for (const q of qs) if (q.length) { out.push(q.shift()); left = true; } }
    return out;
  }
  // a vibe filters by measured energy where it's known (unknown songs sit in the middle)
  const VIBE_E = { chill: .25, focus: .4, hype: .85 };
  function byVibe(items, vibe) {
    const target = VIBE_E[vibe]; if (target == null) return items;
    const e = x => { const v = window.OrbitSlabs && OrbitSlabs.energy(x.t); return v == null ? .5 : v; };
    return items.slice().sort((a, b) => abs(e(a) - target) - abs(e(b) - target));
  }
  function startWith(items, firstLine, keep = []) {
    const tracks = items.map(x => x.t);
    mix = { ids: new Set(tracks.map(t => t.id)), pool: keep, k: mix ? mix.k : 0, vibe: mix ? mix.vibe : null, n: 0, seed: tracks[0] };
    const lines = linesFor(items, firstLine);
    if (P.shuffle) send('shuffle');   // the mix plays in order
    if (NATIVE) send('tarsStart', { tracks, lines, signoff: pick(LN.signoff) });
    else { pv = { lines, ids: new Set(mix.ids), last: null, lastId: tracks[tracks.length - 1].id, spoken: new Set() }; state({ onAir: true }); play(tracks, 0); }
  }
  function append(items) {
    items = items.filter(x => x && x.t && !mix.ids.has(x.t.id)); if (!items.length) return;
    items.forEach(x => mix.ids.add(x.t.id));
    const lines = linesFor(items), tracks = items.map(x => x.t);
    if (NATIVE) send('tarsAppend', { tracks, lines });
    else { tracks.forEach(t => { pv.ids.add(t.id); send('addToQueue', { track: t }); }); Object.assign(pv.lines, lines); pv.lastId = tracks[tracks.length - 1].id; }
  }
  async function fetchKind(kind, n = 5) {
    const c = current();
    try { return (await call('marsLeg', kind, c ? slimT(c) : null, mix ? [...mix.ids] : [])) || []; } catch { return []; }
  }
  // keep a few songs ahead: from what's left of the plan first, then a new pick (kinds take turns)
  // `want` (5.1) overrides how many songs to keep ahead; leaving the app asks for 16 (window.orbitWillBackground)
  async function ensureAhead(want) {
    if (!T.onAir || !mix || busy || ensureAhead.going) return;
    // keep plenty queued: once Orbit is in the background the page is frozen and can't add more, and the mix (and his
    // screen) would end when the queue runs out. Going to the background tops it up to about an hour.
    const ahead = P.queue.length - P.index - 1; want = want ?? (document.visibilityState === 'hidden' ? 16 : 8); if (ahead >= want) return;
    ensureAhead.going = true;
    try {
      const need = want - ahead, items = mix.pool.splice(0, need), seen = new Set(items.map(x => x.t.id));
      for (let tries = 0; items.length < need && tries < KINDS.length; tries++) {
        const got = await fetchKind(KINDS[mix.k++ % KINDS.length]);
        byVibe(got.filter(x => !mix.ids.has(x.t.id) && !seen.has(x.t.id)), mix.vibe).slice(0, need - items.length).forEach(x => { seen.add(x.t.id); items.push(x); });
      }
      if (items.length && T.onAir) append(items);
    } finally { ensureAhead.going = false; }
  }
  window.orbitWillBackground = () => ensureAhead(16);
  // start: he's on his way down; the plan loads meanwhile and the music starts when he lands
  async function begin() {
    if (busy) return; busy = true; pending = null;
    try {
      const p = await call('tarsPlan');
      const items = interleave(p.legs || []);
      if (items.length < 3) { pending = { fail: pick(LN.empty) }; return; }
      const first = items[0], hour = (p.facts && p.facts.hour) ?? new Date().getHours();
      const open = `${pick(LN.open[daypart(hour)])} ${fill(pick(LN.first), { title: first.t.title, artist: artistOf(first.t) })}`;
      mix = null;
      pending = { go: () => startWith(items.slice(0, 6), open, items.slice(6)) };
    } catch (e) { pending = { fail: pick(LN.failed) }; }
    finally { busy = false; landedCheck(); }
  }
  function landedCheck() {
    if (!pending || !stage || stage.actor.where !== 'bar') return;
    const p = pending; pending = null;
    if (p.go) p.go();
    else { say(p.fail); setTimeout(() => { if (!T.onAir) stage.home(); }, 2600); }
  }
  // tap green: switch it up now (a new kind of pick, starting straight away)
  async function switchUp(vibe) {
    if (!T.onAir || busy) return;
    busy = true; buzz('rigid'); stage.reacting = 1;
    try {
      if (vibe !== undefined) mix.vibe = vibe === 'home' || vibe === 'new' ? null : vibe;
      let items = [];
      if (vibe === 'home' || vibe === 'new') items = await fetchKind(vibe);
      else if (vibe) { const got = (await Promise.all(['more', 'deep', 'home'].map(k => fetchKind(k)))).flat(); items = byVibe([...new Map(got.map(x => [x.t.id, x])).values()], vibe); }
      else for (let tries = 0; !items.length && tries < KINDS.length; tries++) items = await fetchKind(KINDS[++mix.k % KINDS.length]);
      items = items.filter(x => !(current() && x.t.id === current().id)).slice(0, 5);
      if (!items.length) { say(pick(LN.none)); return; }
      const head = vibe ? pick(LN.vibe[vibe]) : pick(LN.switch);
      startWith(items, `${head} ${fill(pick(LN.switched), { title: items[0].t.title })}`);
    } finally { busy = false; }
  }
  function stopMix() {
    vibes(false);
    const bye = pick(LN.ended);
    if (NATIVE) send('tarsEnd', { say: bye }); else { state({ onAir: false }); say(bye); }
    mix = null; pending = null;
  }

  // ---------------------------------------------------------------- mood: the song's feel picks his dance and prop
  const MOODS = { hype: ['rage', 128], upbeat: ['shuffle', 112], chill: ['chill', 88], sad: ['sad', 66] };
  function moodOf(t) {
    const S = window.OrbitSlabs; if (!t || !S) return mix && mix.vibe === 'chill' ? 'chill' : mix && mix.vibe === 'hype' ? 'hype' : 'upbeat';
    const e = S.energy(t), tp = S.tempo(t);
    let m = 'upbeat';
    if (e != null) m = e > .68 && (!tp || tp.bpm >= 100) ? 'hype' : e < .28 ? 'sad' : e < .45 ? 'chill' : 'upbeat';
    else if (tp) m = tp.bpm >= 132 ? 'hype' : tp.bpm < 84 ? 'chill' : 'upbeat';
    if (mix && mix.vibe === 'chill' && m === 'hype') m = 'upbeat';
    if (mix && mix.vibe === 'hype' && e == null) m = 'hype';
    return m;
  }
  function bpmOf(t, mood) {
    const tp = t && window.OrbitSlabs && OrbitSlabs.tempo(t); let b = tp && tp.confident ? tp.bpm : MOODS[mood][1];
    if ((mood === 'chill' || mood === 'sad') && b > 120) b /= 2; if (mood === 'hype' && b < 90) b *= 2;
    return clamp(b, 56, 176);
  }

  // ---------------------------------------------------------------- where he goes
  // The moves were designed on a 390 x 844 phone. Here, design space maps to the screen with x anchored right and
  // y stretched so his spot on Home and the top of the bar land where they really are (one affine map for everything).
  const GEO = { dx: 0, a: 1, b: 0, W: 390, H: 844, pillTop: 776, homeFx: 318 };
  const X = x => x + GEO.dx, Y = y => GEO.a * y + GEO.b, iX = x => x - GEO.dx, iY = y => (y - GEO.b) / GEO.a;
  let HOME = { x: 299.4, y: 8, w: 37.3, h: 70 }, C1 = [349, 126];
  const BAR = { x: 302, y: 652, w: 66, h: 124 };
  const boxAt = (fx, fy, k) => { const ww = lerp(HOME.w, BAR.w, k), hh = lerp(HOME.h, BAR.h, k); return { x: fx - ww / 2, y: fy - hh, w: ww, h: hh }; };
  const vis = r => r && r.width > 0 && r.bottom > 0 && r.top < innerHeight;
  function measure() {
    const W = innerWidth, H = innerHeight, pill = document.getElementById('pill'), dock = document.getElementById('dock');
    GEO.W = W; GEO.H = H; GEO.dx = W - 390;
    if (pill && !(dock && dock.classList.contains('dock-min'))) { const r = pill.getBoundingClientRect(); if (r.height) GEO.pillTop = r.top - (stage ? stage.barY || 0 : 0); }
    const hb = document.querySelector('.tars-head'), hr = hb && hb.getBoundingClientRect();
    const homeFy = vis(hr) ? hr.bottom - 1 : (GEO.homeFy || 70), homeFx = vis(hr) ? hr.left + hr.width / 2 : W - 72;
    GEO.homeFy = homeFy;
    GEO.a = clamp((GEO.pillTop - homeFy) / (776 - 78), .7, 1.6); GEO.b = GEO.pillTop - GEO.a * 776;
    const fx = iX(homeFx); HOME = { x: fx - 70 * BAR.w / BAR.h / 2, y: 78 - 70, w: 70 * BAR.w / BAR.h, h: 70 };   // same shape as on the bar: he only scales on the way
    const card = document.querySelector('#mars-card'), cr = card && card.getBoundingClientRect();
    C1 = vis(cr) && cr.top > homeFy && cr.top < H * .45 ? [iX(cr.right) - 25, iY(cr.top)] : [fx + 31, 126];
  }

  // ---------------------------------------------------------------- the moves (all from the design rounds)
  // RULE: he is rigid. No beam changes length, nothing scales. Only whole-body moves (slide x, lift y, tip onto a foot
  // corner: ox 0 = left corner, 1 = right) and the arms (outer beams) swinging forward/back on the middle hinge.
  const MOVES = {
    breathe: t => ({ r: 1.2 * sin(t * .8), ox: .5 }),
    wait: t => { const c = t % 7, tip = c > 1 && c < 2.6 ? sin(PI * (c - 1) / 1.6) : 0, glance = c > 4 && c < 6 ? sm(clamp((c - 4) * 2)) * (1 - sm(clamp((c - 5.5) * 2))) : 0;
      return tip ? { r: -2.2 * tip, ox: 0 } : { r: 3 * glance, ox: 1, x: .012 * glance }; },
    shuffle: b => { const beat = Math.floor(b), ph = b - beat, dir = beat % 4 < 2 ? 1 : -1, go = sm(clamp(ph / .55)), snap = ph > .55 ? sin((ph - .55) * 22) * (1 - ph) * .9 : 0;
      const pos = (beat % 4 < 2 ? (beat % 2) : 2 - (beat % 2)) * .05 - .05, x = pos + dir * .05 * go, hop = beat % 4 === 3 ? sin(PI * ph) : 0;
      return { x, r: dir * (5 * sin(PI * clamp(ph / .55)) - 2.5 * snap), ox: dir > 0 ? 0 : 1, y: -.05 * hop }; },
    chill: b => { const h = b / 2, ph = h % 1, side = Math.floor(h) % 2 ? 1 : -1, lean = sm(clamp(ph / .6)) * (1 - sm(clamp((ph - .75) / .25)));
      return { r: side * 3.5 * lean, ox: side > 0 ? 0 : 1, x: .012 * side * lean }; },
    sad: b => { const q = b / 4, ph = q % 1, side = Math.floor(q) % 2 ? 1 : -1, sw = sin(PI * clamp(ph / .7)) ** 2;
      return { r: side * 2 * sw, ox: .5, x: .006 * side * sw, calm: 1 }; },
    // Rage (hype): low, slouched swagger, tips onto a corner and hangs there, then jumps and stomps on beat 4
    rage: b => { const beat = Math.floor(b), ph = b - beat, k = beat % 4, nod = -.014 * pulse(ph, 0, .22), side = Math.floor(b / 4) % 2 ? 1 : -1;
      if (k < 2) return { r: side * (8 + 1.5 * sin(PI * ph)), ox: side > 0 ? 0 : 1, y: nod };
      if (k === 2) return { r: side * 8 * (1 - sm(ph)) - side * 6 * sm(ph), ox: side > 0 ? 0 : 1, y: nod };
      const hop = ph < .7 ? sin(PI * ph / .7) : 0; return { y: -.14 * hop, r: -side * 6 * (1 - ph), ox: .5, impact: ph > .7 && ph < .78 ? 1.6 : 0, ring: 1 }; },
  };
  MOVES.upbeat = MOVES.shuffle;
  // with a prop in front of him: arms [left, right] in degrees, + = the bottom end swings forward toward you
  const PROPMOVE = {
    hype: b => { const beat = Math.floor(b), ph = b - beat, bar = Math.floor(b / 4) % 4, nod = -.016 * pulse(ph, 0, .25);
      if (bar === 2) { const p = pulse(ph, 0, .5); return { y: nod - (beat % 4 === 3 ? .05 * sin(PI * ph) : 0), r: sin(PI * b), ox: .5, arms: [115 + 20 * p, 115 + 20 * p], impact: beat % 4 === 3 && ph > .9 ? 1.1 : 0, ring: 1 }; }
      const sc = sin(2 * PI * b * 2); return { y: nod, r: -1 + .6 * sin(PI * b / 2), ox: .5, arms: [50 + 8 * sc, bar === 3 ? 40 + 70 * pulse(ph, 0, .4) : 38 + 6 * pulse(ph, 0, .3)], scratch: sc }; },
    upbeat: b => { const beat = Math.floor(b), ph = b - beat, hit = pulse(ph, 0, .35), Lh = beat % 2 === 0;
      return { y: -.022 * pulse(ph, .45, .5), r: .8 * sin(PI * b / 2), ox: .5, arms: [Lh ? 62 - 22 * hit : 50, Lh ? 50 : 62 - 22 * hit], pad: ph < .3 ? (Lh ? 0 : 1) : -1 }; },
    chill: b => { const ph = b % 1; return { r: -1 + .7 * sin(PI * b / 4), ox: .5, y: -.004 * pulse(ph, 0, .4), arms: [42 - 5 * pulse(ph, 0, .3), 12 + 6 * sin(PI * b / 4)] }; },
    sad: b => ({ r: 1.2 * sin(PI * b / 4), ox: .5, arms: [82 + 2 * sin(PI * b / 2), 4 + 3 * sin(PI * b / 4)], calm: 1 }),
  };
  const blendMv = (a, p, k) => ({ ...a, ...(k > .5 ? p : {}), x: lerp(a.x || 0, p.x || 0, k), y: lerp(a.y || 0, p.y || 0, k), r: lerp(a.r || 0, p.r || 0, k), ox: k > .5 ? (p.ox ?? .5) : (a.ox ?? .5),
    arms: [(p.arms || [0, 0])[0] * k, (p.arms || [0, 0])[1] * k], impact: k > .5 ? p.impact : a.impact });

  // ---------------------------------------------------------------- tap and hold (0.45 s) on his glass
  function gest(el, h) {
    let p = null;
    el.addEventListener('pointerdown', e => { e.stopPropagation(); p = { x: e.clientX, y: e.clientY }; p.tm = setTimeout(() => { if (p) { p.held = true; buzz('rigid'); h.hold && h.hold(e); el.classList.add('held'); setTimeout(() => el.classList.remove('held'), 300); } }, 450); });
    el.addEventListener('pointermove', e => { if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { clearTimeout(p.tm); p.moved = true; } });
    el.addEventListener('pointerup', e => { e.stopPropagation(); if (!p) return; clearTimeout(p.tm); const q = p; p = null; if (!q.held && !q.moved && h.tap) { h.tap(e); el.classList.add('tapd'); setTimeout(() => el.classList.remove('tapd'), 220); } });
    el.addEventListener('pointercancel', () => { if (p) clearTimeout(p.tm); p = null; });
    el.addEventListener('click', e => e.stopPropagation());
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  const W7 = n => '<i></i>'.repeat(n);
  function wave(el, t, amp) { el.querySelectorAll('.wv i').forEach((c, i) => { c.style.height = (12 + amp * 85 * (0.5 + 0.5 * sin(i * 1.7 + t * 11) * sin(i * .6 + t * 6.3))).toFixed(0) + '%'; }); }

  // ---------------------------------------------------------------- him (the figure that travels and dances)
  class Actor {
    constructor(root, st) {
      this.st = st; const el = this.el = document.createElement('div'); el.className = 'm-actor'; el.hidden = true;
      el.innerHTML = '<div class="tf"><div class="svgw"></div><div class="scrn sg"><div class="wv">' + W7(7) + '</div><b class="gly"></b></div><div class="scrn sbl"><div class="ic"></div></div></div>';
      root.appendChild(el); this.tf = el.firstChild; this.svgw = this.tf.firstChild; this.sg = this.tf.children[1]; this.sb = this.tf.children[2];
      gest(this.sg, { tap: () => this.where === 'bar' && switchUp(), hold: () => this.where === 'bar' && T.onAir && vibes(true) });
      gest(this.sb, { tap: () => { if (this.where !== 'bar' || !T.onAir) return; const was = P.playing; send('toggle'); say(pick(was ? LN.pause : LN.resume)); } });
      this.where = 'home'; this.box = { ...HOME }; this.arm = [0, 0];
    }
    go(t) { this.ev1 = this.ev2 = 0; this.where = 'travel'; this.t0 = t; this.el.hidden = false; }
    back(t) { this.where = 'back'; this.t0 = t; }
    // THE EDGE SLIDE (~6 s), with weight and character; his green screen shows a glyph face the whole way.
    // notice -> peek over the drop -> gulp -> wind up -> hop onto his card's corner -> teeter -> fall -> grind down the
    // screen edge (sparks, a glowing scrape; he settles in, cool) -> brace -> kick off -> corner-first hit -> slam -> ta-da.
    travel(t) { const r = this.travel0(t); if (r.mv && r.mv.arms) r.mv.arms = r.mv.arms.map(a => a * 1.3); return r; }
    travel0(t) {
      const k = t - this.t0, st = this.st, g = 2600;
      const TT = [.32, .62, .3, .34, .44, .42, .26, 1.0, .26, .46, .13, .7, .9];
      const C0 = [HOME.x + HOME.w / 2, 78], E = 372 - BAR.w * .32, W0 = max(C1[1] + 120, 262), W1 = 680, B = [335, 776];
      let q = k, i = 0; while (i < TT.length && q > TT[i]) { q -= TT[i]; i++; }
      const u = i < TT.length ? q / TT[i] : 1, Z = y => clamp((y - 78) / 698);
      if (i === 0) return { box: { ...HOME }, mv: { y: -.1 * sin(PI * u), face: '!', arms: [-28 * sin(PI * u), -28 * sin(PI * u)] } };
      if (i === 1) return { box: { ...HOME }, mv: { r: 12 * sm(clamp(u * 3)) - 2 * sm(clamp((u - .8) * 5)), ox: 1, face: u < .5 ? 'o_o' : 'O_O', arms: [8 * sm(u), -22 * sm(clamp(u * 2)) + 8 * sm(clamp((u - .7) * 4))] } };
      if (i === 2) return { box: { ...HOME }, mv: { r: 10 + sin(u * 60) * 1.5, ox: 1, face: '…', arms: [-6 + sin(u * 70) * 2, -14 + sin(u * 70 + 1) * 2] } };
      if (i === 3) return { box: { ...HOME }, mv: { r: lerp(10, -7, sm(u)), ox: u < .5 ? 1 : 0, face: '>_<', arms: [lerp(0, 34, sm(u)), lerp(-14, 34, sm(u))] } };
      if (i === 4) { const x = lerp(C0[0], C1[0], u), y = lerp(C0[1], C1[1], u) - 4 * 34 * u * (1 - u);
        if (!this.ev1) this.ev1 = 1; return { box: boxAt(x, y, Z(y)), mv: { r: lerp(-7, 4, sm(u)), ox: .5, face: '^o^', arms: [lerp(34, -30, sm(clamp(u * 2))), lerp(34, -30, sm(clamp(u * 2)))] } }; }
      if (i === 5) { if (this.ev1 === 1) { this.ev1 = 2; st.impact(.25, C1[0], C1[1]); }
        const wob = sin(u * PI * 3) * (1 - u) * 3, tip = 16 * u * u; return { box: boxAt(C1[0], C1[1], Z(C1[1])), mv: { r: tip + wob, ox: 1, face: u < .6 ? '-_-' : 'o_O', arms: [32 * sin(u * u * PI * 7), -32 * sin(u * u * PI * 7)] } }; }
      if (i === 6) { const x = lerp(C1[0], E, sm(u)), y = C1[1] + .5 * g * (u * TT[6]) ** 2 + (W0 - C1[1] - .5 * g * TT[6] ** 2) * u; return { box: boxAt(x, y, Z(y)), mv: { r: lerp(16, -4, sm(u)), ox: .5, face: '!!', arms: [-30 + 7 * sin(t * 45), -30 + 7 * sin(t * 45 + 1.7)] } }; }
      if (i === 7) { const e = 1 - (1 - u) * (1 - u) * (1 - .35 * u), y = lerp(W0, W1, e), v = (1 - u) * (1.4 - .4 * u), cool = sm(clamp((u - .25) * 3));
        st.grind(E + BAR.w * .32, y, v); return { box: boxAt(E, y, Z(y)), mv: { r: -4 - 6 * cool + sin(t * 70) * .6 * v, ox: .5, shake: .9 * v, face: u < .25 ? 'x_x' : 'B)', arms: [lerp(-28 + 7 * sin(t * 40), -16, cool), lerp(-28 + 7 * sin(t * 40 + 2), 16, cool)] } }; }
      if (i === 8) { const v = .25 * (1 - u); if (u < .5) st.grind(E + BAR.w * .32, W1, v);
        return { box: boxAt(E, W1, Z(W1)), mv: { r: -10 - 3 * sm(u), ox: 1, shake: .4 * (1 - u), face: '>:)', arms: [lerp(-16, 20, sm(u)), lerp(16, 30, sm(u))] } }; }
      if (i === 9) { if (!this.ev2) { this.ev2 = 1; st.kick(E + BAR.w * .32, W1 - 30); }
        const x = lerp(E, B[0], sm(u)), y = lerp(W1, B[1], u * u) - 4 * 58 * u * (1 - u), z = Z(y);
        st.streak(x, y - boxAt(x, y, z).h * .5, u); return { box: boxAt(x, y, z), mv: { r: lerp(-13, 14, sm(u)), ox: .5, face: 'YA', arms: [lerp(20, -32, sm(clamp(u * 3))), lerp(30, -32, sm(clamp(u * 3)))] } }; }
      if (i === 10) { if (this.ev2 === 1) { this.ev2 = 2; st.impact(.55, B[0] + BAR.w * .45, B[1]); }
        return { box: { ...BAR }, mv: { r: 14 * (1 - u * u), ox: 1, face: '>.<', arms: [lerp(-32, 34, sm(u)), lerp(-32, 34, sm(u))] } }; }
      if (i === 11) { if (this.ev2 === 2) { this.ev2 = 3; st.impact(1.15, B[0] - BAR.w * .2, B[1], true); buzz('heavy'); }
        const rock = sin(u * PI * 3.4) * (1 - u) ** 1.8 * 6; return { box: { ...BAR }, mv: { r: -rock, ox: rock > 0 ? 1 : 0, face: '@_@', arms: [34 * (1 - u) ** 1.4 * cos(u * PI * 4), 34 * (1 - u) ** 1.4 * cos(u * PI * 4 + .6)] } }; }
      if (i === 12) { const hop = u < .6 ? sin(PI * u / .6) : 0;
        if (u > .6 && this.ev2 === 3) { this.ev2 = 4; st.impact(.3, B[0], B[1]); st.sparkle(B[0] - 4, B[1] - BAR.h * .72); }
        return { box: { ...BAR }, mv: { y: -.08 * hop, r: u < .6 ? 4 * sin(PI * u / .6) : 0, ox: .5, face: u > .6 ? '★' : '^_^', arms: [-30 * sm(clamp(u * 2.5)) * (1 - sm(clamp((u - .85) / .15))), -30 * sm(clamp(u * 2.5)) * (1 - sm(clamp((u - .85) / .15)))] } }; }
      this.ev1 = this.ev2 = 0;
      return { box: { ...BAR }, mv: { r: 0 }, done: true };
    }
    // design-space box -> screen box (his feet map through GEO; he keeps his size)
    real(b) { const fx = X(b.x + b.w / 2), fy = Y(b.y + b.h); return { x: fx - b.w / 2, y: fy - b.h, w: b.w, h: b.h }; }
    // a point in his own drawing space -> screen pixels (through his body transform)
    map(lx, ly) { const b = this.rb, vb = this.vb, mv = this.mv || {}; if (!vb || !b) return [0, 0]; const s = b.w / vb[2];
      const px = b.x + (lx - vb[0]) * s, py = b.y + (ly - vb[1]) * s, ox = b.x + (mv.ox ?? .5) * b.w, oy = b.y + b.h;
      const r = (mv.r || 0) * PI / 180, c = cos(r), sn = sin(r), dx = px - ox, dy = py - oy;
      return [ox + (mv.x || 0) * b.h + dx * c - dy * sn, oy + (mv.y || 0) * b.h + dx * sn + dy * c]; }
    // the end of an arm: i = 0 (left) or 3 (right); end = 1 bottom, -1 top
    hand(i, end) { const ar = (this.mv && this.mv.arms) || [0, 0], th = -(i === 0 ? ar[0] : ar[1]) * PI / 180, jx = FG.cx + (i - 1.5) * BW, jy = FG.ground - LB / 2, ly = end * LB / 2, Zl = ly * sin(th);
      return this.map(jx + Zl * -.55 * .14, jy + ly * cos(th) + Zl * -.36 * .42); }
    frame(t, dt) {
      const st = this.st; let box, mv;
      if (this.where === 'travel') { const r = this.travel(t); box = r.box; mv = r.mv; if (r.done) { this.where = 'bar'; st.arrived(); } }
      else if (this.where === 'back') {
        const k = t - this.t0;
        if (k < .3) { box = { ...BAR }; mv = { r: 0, y: -.2 * sin(PI * k / .3), face: '-_-' }; this.el.style.opacity = 1 - k / .3; }
        else if (k < .6) { box = { ...HOME }; mv = { r: 0 }; this.el.style.opacity = (k - .3) / .3; }
        else { this.where = 'home'; this.el.hidden = true; this.el.style.opacity = ''; st.atHome(); return; }
      } else if (this.where === 'home') return;
      else {
        box = { ...BAR };
        const mood = st.mood, b = st.beat(t);
        mv = !P.playing || !T.onAir ? MOVES.wait(t) : (MOVES[MOODS[mood][0]] || MOVES.shuffle)(b);
        const pk = (st.pk || {})[mood] || 0; if (pk > 0 && P.playing) mv = blendMv(mv, PROPMOVE[mood](b), sm(pk));
        if (T.speaking && P.playing) mv = { ...mv, x: (mv.x || 0) * .4, y: (mv.y || 0) * .4, r: (mv.r || 0) * .4, impact: 0 };   // calmer while a line is up
        if (st.reacting > 0) { const k = st.reacting; mv = { ...mv, y: (mv.y || 0) - .06 * sin(PI * (1 - k)), face: '!' }; st.reacting = max(0, k - dt * 2.2); }
        if (mv.impact && !this.imp) { this.imp = 1; st.impact(mv.impact * .5, BAR.x + BAR.w * (mv.ox ?? .5), BAR.y + BAR.h, mv.ring); } if (!mv.impact) this.imp = 0;
      }
      // arms: soft limit and smoothing, so they never snap
      { const tgt = (mv.arms || [0, 0]).map(a => clamp(a, -70, 150)), k = 1 - Math.exp(-dt * 16); this.arm = this.arm.map((v, i) => v + (tgt[i] - v) * k); mv = { ...mv, arms: this.arm }; }
      // 5.0.1 smoothness: his element keeps one size (his size on the bar) and only moves and scales by transform, so
      // a frame never relayouts the page, and his drawing space never changes, so a pose that repeats isn't redrawn.
      const r0 = this.real(box), bw0 = BAR.w, bh0 = BAR.h, k = r0.h / bh0, rw = bh0 * k * bw0 / bh0;
      this.box = box; this.mv = mv; const rb = this.rb = { x: r0.x + r0.w / 2 - rw / 2, y: r0.y, w: rw, h: r0.h };
      const e = this.el.style; if (!this.sized) { this.sized = 1; e.left = e.top = '0px'; e.width = bw0 + 'px'; e.height = bh0 + 'px'; e.transformOrigin = '0 0'; }
      e.transform = `translate3d(${f1(rb.x)}px,${f1(rb.y)}px,0) scale(${k.toFixed(4)})`;
      this.tf.style.transformOrigin = `${((mv.ox ?? .5) * 100).toFixed(0)}% 100%`; if (mv.shake) st.shk = max(st.shk || 0, mv.shake);
      this.tf.style.transform = `translate(${((mv.x || 0) * bh0).toFixed(1)}px,${((mv.y || 0) * bh0).toFixed(1)}px) rotate(${(mv.r || 0).toFixed(1)}deg)`;
      const asp = bw0 / bh0; let fH = LB * 1.04, fW = fH * asp; if (fW < BW * 4.3) { fW = BW * 4.3; fH = fW / asp; }
      const vb = this.vb = [FG.cx - fW / 2, FG.ground + 8 - fH, fW, fH];
      const onBar = this.where === 'bar', face = mv.face && this.where !== 'bar' ? mv.face : mv.face === '!' ? '!' : '';
      this.sg.classList.toggle('face', !!face); if (this.sg.lastChild.textContent !== face) this.sg.lastChild.textContent = face;
      // redraw only when the pose actually changed (arms to half a degree, his scanning bands at 20 steps a second)
      const arms = (mv.arms || [0, 0]).map(a => Math.round(a * 2) / 2), mode = T.speaking && onBar ? 'talk' : 'idle', tq = Math.round(t * 20) / 20, key = `${arms}|${mode}|${tq}`;
      if (key !== this.drawn) { this.drawn = key; this.svgw.innerHTML = M.render({ design: 'v1', pose: 'front', mode, arms, noGround: true, lite: true, W: 600, H: 900, L: LB, vb, par: 'none', overlay: true }, tq); }
      // his two live screens sit over the drawn glass (the inner pair never swings)
      const s = bw0 / vb[2], jy = FG.ground - LB / 2;
      [[this.sg, 'g'], [this.sb, 'b']].forEach(([d, k]) => { const sc = D.screens.find(x => x.k === k), bx = SBX[k];
        const y0 = jy + (sc.u[0] - .5) * LB, y1 = jy + (sc.u[1] - .5) * LB;
        d.style.left = f1((bx.x - vb[0]) * s) + 'px'; d.style.top = f1((y0 - vb[1]) * s) + 'px'; d.style.width = f1(bx.w * s) + 'px'; d.style.height = f1((y1 - y0) * s) + 'px'; });
      const c = current(), art = c && safeImg(c.art) ? smallArt(safeImg(c.art)) : '';
      if (this.sbArt !== art) { this.sbArt = art; this.sb.style.backgroundImage = art ? `url("${art}")` : ''; }
      wave(this.sg, t, T.speaking ? .9 : P.playing && T.onAir ? (st.mood === 'sad' ? .18 : st.mood === 'chill' ? .3 : .45) : .1);
      const ic = onBar && !P.playing ? '▶' : ''; if (this.sb.firstChild.textContent !== ic) this.sb.firstChild.textContent = ic;
      this.el.classList.toggle('live', onBar);
    }
  }

  // ---------------------------------------------------------------- props: one per mood, standing in front of him
  const INK = '#17171c', MET = '#b9b7b2', MT = '#d4d2cd', MS = '#8b8883', GOLD = '#d9a441';
  function box3(x, y, wd, h, d, f = MET, ft = MT, fs = MS, sw = 1.3) { const [dx, dy] = d, y0 = y - h;
    return `<polygon points="${pts([[x, y0], [x + dx, y0 + dy], [x + dx, y + dy], [x, y]])}" fill="${fs}" stroke="${INK}" stroke-width="${sw}"/>` +
      `<polygon points="${pts([[x, y0], [x + wd, y0], [x + wd + dx, y0 + dy], [x + dx, y0 + dy]])}" fill="${ft}" stroke="${INK}" stroke-width="${sw}"/>` +
      `<rect x="${f1(x)}" y="${f1(y0)}" width="${f1(wd)}" height="${f1(h)}" fill="${f}" stroke="${INK}" stroke-width="${sw}"/>`; }
  function platter(cx, cy, rx, ry, th, lab) {
    let s = `<ellipse cx="${f1(cx)}" cy="${f1(cy + 1)}" rx="${f1(rx + 2.5)}" ry="${f1(ry + 1.2)}" fill="${MS}" stroke="${INK}" stroke-width="1.2"/><ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="#0b0b0e" stroke="${INK}" stroke-width="1"/>`;
    for (const k of [.82, .64]) s += `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx * k)}" ry="${f1(ry * k)}" fill="none" stroke="#ffffff22" stroke-width=".7"/>`;
    s += `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx * .34)}" ry="${f1(ry * .34)}" fill="${lab}"/>`;
    const mx = cx + rx * .72 * cos(th), my = cy + ry * .72 * sin(th); return s + `<rect x="${f1(mx - 1.6)}" y="${f1(my - .8)}" width="3.2" height="1.6" fill="#f6f2ea"/>`; }
  function deck(k, st) { // hype: a DJ booth rises out of the bar in front of him
    const oy = (1 - backOut(k)) * 46; let s = `<g clip-path="url(#m-barclip)"><g transform="translate(0 ${f1(oy)})">`;
    s += box3(290, 776, 90, 38, [-10, -6]) + platter(305, 735, 13, 2.4, st.th0, '#c8ff2e') + platter(350, 735, 13, 2.4, st.th1, '#ff2e88');
    for (const [x, y] of [[324, 733.5], [331, 733.5], [324, 736.5], [331, 736.5]]) s += `<ellipse cx="${x}" cy="${y}" rx="1.8" ry=".9" fill="${INK}"/>`;
    s += `<rect x="298" y="742" width="74" height="16" fill="#0b0b0e" stroke="${INK}" stroke-width="1"/>`;
    for (let c = 0; c < 8; c++) for (let i = 0; i < 4; i++) { const lv = c % 2 ? st.lev[1] : st.lev[0], on = i < lv * (3 + (c * 7 % 3)); s += `<rect x="${302 + c * 8.5}" y="${754 - i * 3.5}" width="6" height="2.4" fill="${on ? (i > 2 ? '#ff2e88' : i > 1 ? '#ffd23a' : '#c8ff2e') : '#24242a'}"/>`; }
    s += `<text x="335" y="770" text-anchor="middle" font-family="Space Grotesk, sans-serif" font-weight="600" font-size="8" fill="${GOLD}" letter-spacing=".3em">MARS</text>`;
    return s + `<rect x="290" y="773" width="90" height="2" fill="#ff2e88" opacity="${f1(.5 + .5 * st.beatP)}"/></g></g>`; }
  function pads(k, st) { // upbeat: a pad controller in front of him
    const sy = max(.02, backOut(k)); let s = `<g transform="translate(0 776) scale(1 ${f1(sy)}) translate(0 -776)">`;
    s += box3(292, 776, 86, 34, [-8, -5]) + `<rect x="296" y="746" width="78" height="26" fill="#0b0d10" stroke="${INK}" stroke-width="1"/>`;
    const cols = ['#c8ff2e', '#ff2e88', '#4fb4ff', '#ffd23a'];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const hit = (st.pad === 0 && c < 2 && r === (st.pb % 2)) || (st.pad === 1 && c >= 2 && r === (st.pb % 2)), seq = st.seq === r * 4 + c;
      const col = cols[(c + r) % 4], op = hit ? 1 : seq ? .75 : k < 1 && abs(k * 8 - c - r * 2) < 1.2 ? .9 : .18;
      s += `<rect x="${298 + c * 19}" y="${748 + r * 12}" width="17" height="10" fill="${hit ? '#ffffff' : col}" opacity="${f1(op)}"/>`;
      if (hit) s += `<rect x="${295 + c * 19}" y="${745 + r * 12}" width="23" height="16" fill="${col}" opacity=".35"/>`; }
    return s + '</g>'; }
  function vinyl(t, k, st) { // chill: a crate with a record player and a mug
    const ox = -(1 - sm(clamp(k))) * 80; let s = `<g transform="translate(${f1(ox)} 0)" opacity="${f1(clamp(k * 3))}">`;
    s += box3(290, 776, 90, 24, [-10, -6], '#7a5232', '#94683f', '#5e3e25');
    for (const x of [312, 335, 358]) s += `<line x1="${x}" y1="752" x2="${x}" y2="776" stroke="#3e2816" stroke-width="1"/>`;
    s += box3(294, 752, 60, 7, [-7, -4]) + platter(318, 743, 12, 2.2, st.th0, '#ffb35a');
    const nd = st.needle; s += `<line x1="345" y1="742" x2="${f1(lerp(338, 326, nd))}" y2="${f1(lerp(738, 743, nd))}" stroke="${INK}" stroke-width="1.4"/><circle cx="345" cy="742" r="1.8" fill="${MS}" stroke="${INK}" stroke-width=".8"/>`;
    s += box3(362, 752, 10, 11, [-3, -2], '#f2efe8', '#fffdf8', '#cfcac0', 1) + `<path d="M372 744 q4 0 4 3 q0 3 -4 3" fill="none" stroke="${INK}" stroke-width="1.1"/>`;
    for (let i = 0; i < 3; i++) { const ph = (t * .35 + i / 3) % 1, x0 = 365 + i * 2.5, y0 = 738 - ph * 40;
      s += `<path d="M${f1(x0)} ${f1(y0 + 10)} q${f1(4 * sin(t + i))} -5 0 -10" fill="none" stroke="#ffffff" stroke-opacity="${f1(.45 * sin(PI * ph))}" stroke-width="1.6" stroke-linecap="round"/>`; }
    return s + '</g>'; }
  function umbrella(k, st) { // sad: an umbrella held out in front of him, over his head
    const [hx, hy] = st.hand, e = backOut(k), R = 56 * max(.07, e), cx = hx + 20, cy = hy - 128, ry = 30 * max(.25, e);
    let s = `<line x1="${f1(hx)}" y1="${f1(hy)}" x2="${f1(cx)}" y2="${f1(cy - ry)}" stroke="${INK}" stroke-width="2.2"/><path d="M${f1(hx)} ${f1(hy)} q-1 7 -6 6 q-4 -1 -3 -5" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`;
    let sc = ''; const n = 6; for (let i = n - 1; i >= 0; i--) { const x0 = cx - R + 2 * R * i / n, x1 = cx - R + 2 * R * (i + 1) / n; sc += ` Q${f1((x0 + x1) / 2)} ${f1(cy - 5 * e)} ${f1(x0)} ${f1(cy)}`; }
    s += `<path d="M${f1(cx - R)} ${f1(cy)} A${f1(R)} ${f1(ry)} 0 0 1 ${f1(cx + R)} ${f1(cy)}${sc}Z" fill="#101a2e" stroke="${INK}" stroke-width="1.6"/>`;
    for (let i = 1; i < n; i++) { const x = cx - R + 2 * R * i / n; s += `<line x1="${f1(cx)}" y1="${f1(cy - ry)}" x2="${f1(x)}" y2="${f1(cy)}" stroke="#4fb4ff" stroke-opacity=".35" stroke-width=".8"/>`; }
    s += `<path d="M${f1(cx - R)} ${f1(cy)} A${f1(R)} ${f1(ry)} 0 0 1 ${f1(cx + R)} ${f1(cy)}" fill="none" stroke="#9fd6ff" stroke-opacity=".5" stroke-width="1" transform="translate(0 2)"/>`;
    s += `<line x1="${f1(cx)}" y1="${f1(cy - ry)}" x2="${f1(cx)}" y2="${f1(cy - ry - 7)}" stroke="${INK}" stroke-width="2"/>`;
    st.umb = { x: cx, y: cy, R, ry };
    return s; }

  // ---------------------------------------------------------------- the stage: his layer over the app
  class Stage {
    constructor() {
      const mf = this.moodfx = document.createElement('div'); mf.className = 'mars-moodfx'; const dock = document.getElementById('dock');
      if (dock && dock.parentNode) dock.parentNode.insertBefore(mf, dock); else document.body.appendChild(mf);   // under the bar, over the page
      const el = this.el = document.createElement('div'); el.id = 'mars-layer';
      el.innerHTML = `<canvas class="m-pfx"></canvas><div class="m-grp"><svg class="m-props"></svg></div><div class="m-bub"><span class="p">&gt;</span> <span class="m-say"></span></div><b class="m-zip"></b>`;
      document.body.appendChild(el);
      this.cv = el.querySelector('.m-pfx'); this.grp = el.querySelector('.m-grp'); this.propsEl = el.querySelector('.m-props'); this.bub = el.querySelector('.m-bub'); this.sayEl = el.querySelector('.m-say');
      this.actor = new Actor(this.grp, this);
      this.P = []; this.marks = []; this.shk = 0; this.barY = 0; this.barV = 0; this.mood = 'upbeat'; this.pk = { hype: 0, upbeat: 0, chill: 0, sad: 0 }; this.parr = {};
      this.pst = { th0: 0, th1: 0, lev: [0, 0], needle: 0 }; this.reacting = 0; this.line = ''; this.ci = 0;
      this.resize(); addEventListener('resize', () => { this.resize(); measure(); });
    }
    resize() { const dpr = this.dpr = min(2, devicePixelRatio || 1); this.cv.width = Math.round(innerWidth * dpr); this.cv.height = Math.round(innerHeight * dpr); this.cx = this.cv.getContext('2d'); }
    // a beat clock for the current song's mood (time based; the tempo comes from the song when it was measured)
    beat(t) { return t * this.bpm / 60; }
    // ---- weight: particles, the scrape mark, shake, the bar dipping under him (all in design space)
    impact(str, x, y, ring) {
      this.shk = max(this.shk, 7 * str); if (y > 700) this.barV += 260 * str;
      if (ring) { this.P.push({ k: 'ring', x, y, rx: 10, ry: 3, gx: 340, gy: 26, life: .5, age: 0 }); this.flash = 1; }
      const n = Math.round(26 * str + 4);
      for (let i = 0; i < n; i++) { const d = i % 2 ? 1 : -1, sp = (40 + rnd() * 190) * (.4 + str); this.P.push({ k: 'dust', x: x + d * rnd() * 20, y: y - 2, vx: d * sp, vy: -rnd() * 60 * str - 10, r: 3 + rnd() * 6 * (.5 + str), life: .6 + rnd() * .7 * (.5 + str), age: 0 }); }
      if (str > .8) for (let i = 0; i < 14; i++) { const a = -PI * rnd(); this.P.push({ k: 'chip', x, y: y - 3, vx: cos(a) * (120 + rnd() * 200), vy: sin(a) * (160 + rnd() * 200), life: .5 + rnd() * .4, age: 0 }); }
      kick();
    }
    grind(x, y, v) {
      const n = Math.round(v * 5 + rnd() * 1.5);
      for (let i = 0; i < n; i++) { const a = -PI / 2 - .25 - rnd() * 1.1, sp = 160 + rnd() * 420 * v; this.P.push({ k: 'spark', x: x - 1, y: y - 2, px: x, py: y, vx: cos(a) * sp, vy: sin(a) * sp * .8, life: .25 + rnd() * .5, age: 0 }); }
      if (rnd() < v) this.P.push({ k: 'smoke', x: x - 4, y: y - 6, vx: -10 - rnd() * 20, vy: -30 - rnd() * 30, r: 4, life: 1 + rnd() * .6, age: 0 });
      const last = this.marks[this.marks.length - 1]; if (!last || abs(last.y - y) > 2) this.marks.push({ x: x + 1, y, heat: 1 });
    }
    kick(x, y) { this.shk = max(this.shk, 4);
      for (let i = 0; i < 18; i++) this.P.push({ k: 'dust', x, y: y + (rnd() - .5) * 60, vx: -(40 + rnd() * 160), vy: (rnd() - .5) * 80, r: 2 + rnd() * 4, life: .6, age: 0 });
      for (let i = 0; i < 8; i++) { const a = PI + (rnd() - .5) * 1.4; this.P.push({ k: 'chip', x, y, vx: cos(a) * 220, vy: sin(a) * 220 - 80, life: .5, age: 0 }); }
      this.P.push({ k: 'ring', x, y, rx: 4, ry: 30, gx: 40, gy: 120, life: .4, age: 0 }); }
    streak(x, y, u) { if (u > .92 || rnd() > .8) return; for (let i = 0; i < 2; i++) this.P.push({ k: 'streak', x: x + (rnd() - .5) * 30, y: y + (rnd() - .5) * 60, life: .22, age: 0 }); }
    sparkle(x, y) { for (let i = 0; i < 14; i++) { const a = rnd() * 2 * PI, sp = 40 + rnd() * 120; this.P.push({ k: 'star', x, y, vx: cos(a) * sp, vy: sin(a) * sp - 40, s: 3 + rnd() * 4, life: .7 + rnd() * .4, age: 0 }); } }
    // ---- the mood stages (on Home only): drawn behind the particles, driven by the beat
    env(c, dt, t, onHome) {
      const on = onHome && this.actor.where === 'bar' && P.playing && T.onAir, mood = this.mood;
      const md = this.bpm, b = t * md / 60, beat = Math.floor(b), nb = beat !== this.lastBeat; this.lastBeat = beat;
      this.strobe = max(0, (this.strobe || 0) - dt * 6); this.envA = clamp((this.envA || 0) + (on ? dt : -dt) * 1.5); const A = this.envA;
      const mf = this.moodfx; if (mf.dataset.mood !== (A > 0 ? mood : '')) mf.dataset.mood = A > 0 ? mood : ''; mf.style.opacity = A.toFixed(3); mf.style.setProperty('--st', this.strobe.toFixed(3));
      if (A <= 0) return false;
      const x0 = iX(0), x1 = iX(GEO.W), y0 = iY(0), y1 = iY(GEO.H), ww = x1 - x0, mx = BAR.x + BAR.w / 2, my = BAR.y + BAR.h * .4;
      if (mood === 'hype') {
        if (on && nb) { this.strobe = beat % 4 === 3 ? 1 : .35; this.hue = (this.hue || 0) + 1; if (beat % 8 === 7) for (const x of [x0 + 24, x1 - 24]) for (let i = 0; i < 26; i++) { const a = -PI / 2 + (rnd() - .5) * .5, sp = 380 + rnd() * 320; this.P.push({ k: 'spark', x, y: 790, px: x, py: 790, vx: cos(a) * sp, vy: sin(a) * sp, life: .6 + rnd() * .4, age: 0 }); } }
        const cols = [[255, 46, 136], [200, 255, 46], [79, 180, 255]];
        c.save(); c.globalCompositeOperation = 'lighter';
        [[x0 + ww * .13, 0], [x0 + ww * .5, 1], [x0 + ww * .87, 2]].forEach(([x, n]) => { const col = cols[(n + (this.hue || 0)) % 3], ang = PI / 2 + .55 * sin(t * (1.1 + n * .3) + n * 2), len = 900, sp = .16, top = y0 - 10;
          const gr = c.createLinearGradient(x, top, x + cos(ang) * len, top + sin(ang) * len); gr.addColorStop(0, `rgba(${col},${.42 * A})`); gr.addColorStop(1, `rgba(${col},0)`);
          c.fillStyle = gr; c.beginPath(); c.moveTo(x, top); c.lineTo(x + cos(ang - sp) * len, top + sin(ang - sp) * len); c.lineTo(x + cos(ang + sp) * len, top + sin(ang + sp) * len); c.closePath(); c.fill();
          c.fillStyle = `rgba(${col},${.9 * A})`; c.fillRect(x - 9, top + 6, 18, 10); });
        c.restore();
        if (on && rnd() < dt * 5) this.P.push({ k: 'smoke', x: x0 + rnd() * ww, y: 768, fog: 1, vx: (rnd() - .5) * 30, vy: -8 - rnd() * 14, r: 30 + rnd() * 30, life: 2.5, age: 0 });
      } else if (mood === 'upbeat') {
        if (on && nb && beat % 2 === 0) this.P.push({ k: 'note', x: mx + (rnd() - .5) * 50, y: my - 60, vx: (rnd() - .5) * 40, vy: -50 - rnd() * 30, ch: '♪♫♬'[beat % 3], col: beat % 4 ? '200,255,46' : '255,46,136', life: 2, age: 0 });
        if (on && rnd() < dt * 3) this.P.push({ k: 'star', x: x0 + 20 + rnd() * (ww - 40), y: 400 + rnd() * 340, vx: 0, vy: -10, s: 2 + rnd() * 3, life: 1, age: 0 });
      } else if (mood === 'chill') {
        this.orbs = this.orbs || Array.from({ length: 16 }, () => ({ x: x0 + rnd() * ww, y: y0 + rnd() * (y1 - y0), r: 14 + rnd() * 40, v: 6 + rnd() * 12, ph: rnd() * 6 }));
        c.save(); c.globalCompositeOperation = 'lighter';
        for (const o of this.orbs) { o.y -= o.v * dt; if (o.y < y0 - o.r) { o.y = y1 + o.r; o.x = x0 + rnd() * ww; } const x = o.x + 14 * sin(t * .4 + o.ph);
          const gr = c.createRadialGradient(x, o.y, 0, x, o.y, o.r); gr.addColorStop(0, `rgba(255,190,120,${.22 * A})`); gr.addColorStop(1, 'rgba(255,190,120,0)'); c.fillStyle = gr; c.beginPath(); c.arc(x, o.y, o.r, 0, 2 * PI); c.fill(); }
        c.restore();
      } else if (mood === 'sad') {
        if (on) for (let i = 0; i < dt * 90; i++) this.P.push({ k: 'rain', x: x0 - 20 + rnd() * (ww + 40), y: y0 - 20 - rnd() * 40, vx: -40, vy: 620 + rnd() * 160, life: 2, age: 0, floor: rnd() < .75 ? 784 : 300 + rnd() * 480 });
      }
      return true;
    }
    // ---- props: the old one sinks when the mood changes (or he's paused), then the new one arrives
    props(dt, t) {
      const on = this.actor.where === 'bar' && P.playing && T.onAir, mood = this.mood, pk = this.pk, arr = this.parr;
      const other = Object.keys(pk).some(m => m !== mood && pk[m] > 0);
      for (const m in pk) { const tgt = on && m === mood && !other ? 1 : 0; pk[m] = clamp(pk[m] + (tgt ? dt / .8 : -dt / .35)); if (pk[m] === 0) arr[m] = 0; }
      const any = Object.values(pk).some(v => v > .05); this.el.classList.toggle('propon', any);
      if (!any) { if (this.propsHad) { this.propsEl.innerHTML = ''; this.propsHad = false; } return; }
      this.propsHad = true;
      const b = this.beat(t), beat = Math.floor(b), ph = b - beat, mv = this.actor.mv || {}, st = this.pst;
      st.beatP = pulse(ph, 0, .35); st.th0 += dt * 3.5; st.th1 += mv.scratch != null && pk.hype > .9 ? (mv.scratch - (st.lsc || 0)) * 9 : dt * 3.5; st.lsc = mv.scratch || 0;
      st.lev = [.4 + .6 * st.beatP, .3 + .7 * pulse((b + .5) % 1, 0, .35)];
      st.pad = mv.pad ?? -1; st.pb = Math.floor(beat / 2); st.seq = Math.floor(b * 2) % 8; st.needle = clamp(st.needle + (pk.chill > .9 ? dt * 1.5 : -dt * 3));
      let front = '';
      if (pk.hype) front += deck(pk.hype, st);
      if (pk.upbeat) front += pads(pk.upbeat, st);
      if (pk.chill) front += vinyl(t, pk.chill, st);
      if (pk.sad) { const h = this.actor.hand(0, 1); st.hand = [iX(h[0]), iY(h[1])]; front += umbrella(pk.sad, st); } else st.umb = null;
      this.propsEl.setAttribute('viewBox', `0 0 ${GEO.W} ${GEO.H}`);
      this.propsEl.innerHTML = `<defs><clipPath id="m-barclip"><rect x="-400" y="-200" width="1200" height="976"/></clipPath></defs><g transform="matrix(1 0 0 ${GEO.a.toFixed(4)} ${f1(GEO.dx)} ${f1(GEO.b)})">${front}</g>`;
      for (const m in pk) if (pk[m] >= 1 && !arr[m]) { arr[m] = 1;
        if (m === 'hype') { this.impact(.7, 335, 776, true); for (const x of [292, 378]) for (let i = 0; i < 18; i++) { const a = -PI / 2 + (rnd() - .5) * .8, sp = 220 + rnd() * 260; this.P.push({ k: 'spark', x, y: 738, px: x, py: 738, vx: cos(a) * sp, vy: sin(a) * sp, life: .5 + rnd() * .4, age: 0 }); } }
        if (m === 'upbeat') { this.impact(.25, 335, 776); this.sparkle(335, 742); }
        if (m === 'chill') this.impact(.15, 335, 776);
        if (m === 'sad' && st.umb) for (let i = 0; i < 24; i++) { const a = PI + PI * rnd(); this.P.push({ k: 'chip', x: st.umb.x + cos(a) * st.umb.R, y: st.umb.y + sin(a) * st.umb.ry, vx: cos(a) * 160, vy: sin(a) * 120 - 40, life: .5, age: 0, blue: 1 }); } }
      if (pk.upbeat > .9 && st.pad >= 0 && st.lpad !== beat) { st.lpad = beat; this.P.push({ k: 'note', x: st.pad ? 360 : 308, y: 742, vx: (rnd() - .5) * 50, vy: -70, ch: '♪♫♬'[beat % 3], col: beat % 2 ? '255,46,136' : '200,255,46', life: 1.6, age: 0 }); }
      if (pk.hype > .9 && mv.scratch != null && rnd() < dt * 14) { const hx = rnd() < .5 ? 305 : 350, hy = 734; this.P.push({ k: 'spark', x: hx, y: hy - 2, px: hx, py: hy, vx: (rnd() - .5) * 160, vy: -120 - rnd() * 160, life: .3, age: 0 }); }
    }
    // ---- particles (design space through the GEO map)
    pstep(dt, t, onHome) {
      const c = this.cx, d = this.dpr, Gv = 1500;
      if (!this.P.length && !this.marks.length && !this.envA && !(onHome && T.onAir && P.playing && this.actor.where === 'bar')) { if (this.drawn) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.cv.width, this.cv.height); this.drawn = false; } return false; }
      this.drawn = true;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.cv.width, this.cv.height);
      c.setTransform(d, 0, 0, d * GEO.a, d * GEO.dx, d * GEO.b);
      this.env(c, dt, t, onHome);
      for (let i = 1; i < this.marks.length; i++) { const a = this.marks[i - 1], b = this.marks[i]; b.heat -= dt * .55; const h = max(0, b.heat); if (b.heat <= -.6) continue;
        c.strokeStyle = h > .55 ? `rgba(255,${200 + 55 * h | 0},${120 + 120 * h | 0},${.4 + .6 * h})` : h > 0 ? `rgba(255,${110 + 160 * h | 0},40,${.25 + .7 * h})` : `rgba(40,36,34,${.7 + b.heat})`;
        c.lineWidth = h > 0 ? 2.4 : 1.6; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
      if (this.marks.length && this.marks.every(p => p.heat <= -.6)) this.marks = [];
      const rx = iX(GEO.W) - 4;
      c.save(); c.globalCompositeOperation = 'lighter';
      for (const p of this.P) { p.age += dt; const f = p.age / p.life; if (f >= 1) continue;
        if (p.k === 'spark') { p.px = p.x; p.py = p.y; p.vy += Gv * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.x > rx) { p.x = rx; p.vx *= -.4; }
          const hot = 1 - f; c.strokeStyle = `rgba(255,${180 + 75 * hot | 0},${60 + 150 * hot * hot | 0},${hot})`; c.lineWidth = 1.6 * hot + .4; c.beginPath(); c.moveTo(p.px, p.py); c.lineTo(p.x, p.y); c.stroke(); }
        else if (p.k === 'chip') { p.vy += Gv * dt; p.x += p.vx * dt; p.y += p.vy * dt; c.fillStyle = p.blue ? `rgba(170,210,255,${.8 * (1 - f)})` : `rgba(255,210,140,${1 - f})`; c.fillRect(p.x, p.y, 2, 2); } }
      c.restore();
      const U = this.pst.umb;
      for (const p of this.P) { const f = p.age / p.life; if (f >= 1) continue;
        if (p.k === 'ring') { c.strokeStyle = `rgba(233,230,223,${.55 * (1 - f) ** 1.5})`; c.lineWidth = 3 * (1 - f) + .5; c.beginPath(); c.ellipse(p.x, p.y, p.rx + p.gx * sm(f), p.ry + p.gy * sm(f), 0, 0, 2 * PI); c.stroke(); }
        if (p.k === 'star') { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 2; p.vy *= 1 - dt * 2; const a = (1 - f) * (.6 + .4 * sin(p.age * 30)), r = p.s * (1 - f * .5); c.fillStyle = `rgba(255,226,150,${a})`; c.fillRect(p.x - r, p.y - .7, 2 * r, 1.4); c.fillRect(p.x - .7, p.y - r, 1.4, 2 * r); }
        if (p.k === 'note') { p.x += p.vx * dt + sin(p.age * 5) * .6; p.y += p.vy * dt; c.font = '700 20px sans-serif'; c.fillStyle = `rgba(${p.col},${1 - f})`; c.fillText(p.ch, p.x, p.y); }
        if (p.k === 'rain') { p.x += p.vx * dt; p.y += p.vy * dt;
          if (U && !p.drip && abs(p.x - U.x) < U.R) { const yc = U.y - U.ry * Math.sqrt(max(0, 1 - ((p.x - U.x) / U.R) ** 2)); if (p.y >= yc && p.y < U.y + 6) { p.age = p.life; this.P.push({ k: 'chip', x: p.x, y: yc, vx: (p.x - U.x) * 2 + (rnd() - .5) * 40, vy: -50 - rnd() * 40, life: .25, age: 0, blue: 1 }); if (rnd() < .12) this.P.push({ k: 'rain', drip: 1, x: U.x + (p.x > U.x ? U.R - 2 : -U.R + 2), y: U.y + 2, vx: 0, vy: 260, life: 2, age: 0, floor: 784 }); } }
          if (p.y >= p.floor) { p.age = p.life; if (p.floor > 760) { this.P.push({ k: 'ring', x: p.x, y: p.floor + 2, rx: 1, ry: .4, gx: 9, gy: 2.5, life: .35, age: 0 }); for (let j = 0; j < 2; j++) this.P.push({ k: 'chip', x: p.x, y: p.floor, vx: (rnd() - .5) * 90, vy: -60 - rnd() * 60, life: .25, age: 0, blue: 1 }); } }
          c.strokeStyle = 'rgba(160,200,255,.45)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * .025, p.y - p.vy * .025); c.stroke(); }
        if (p.k === 'streak') { c.strokeStyle = `rgba(233,230,223,${.35 * (1 - f)})`; c.lineWidth = 1.5; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + 18, p.y - 26); c.stroke(); } }
      for (const p of this.P) { const f = p.age / p.life; if (f >= 1 || (p.k !== 'dust' && p.k !== 'smoke')) continue;
        p.vx *= 1 - dt * (p.k === 'dust' ? 3.2 : 1); p.vy = p.k === 'dust' ? p.vy * (1 - dt * 3) - 18 * dt : p.vy * (1 - dt * 1.5); p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * (p.k === 'dust' ? 16 : 22);
        c.fillStyle = p.k === 'dust' ? `rgba(206,200,190,${.32 * (1 - f) ** 1.4})` : `rgba(${p.fog ? '150,120,170' : '120,115,110'},${(p.fog ? .08 : .22) * (1 - f)})`; c.beginPath(); c.arc(p.x, p.y, p.r, 0, 2 * PI); c.fill(); }
      this.P = this.P.filter(p => p.age < p.life); if (this.P.length > 900) this.P.splice(0, this.P.length - 900);
      return true;
    }
    weight(dt) {
      this.barV += (-this.barY * 900 - this.barV * 18) * dt; this.barY += this.barV * dt; if (abs(this.barY) < .05 && abs(this.barV) < .5) { this.barY = 0; this.barV = 0; }
      this.flash = max(0, (this.flash || 0) - dt * 2.5);
      const pill = document.getElementById('pill');
      if (pill) { const tr = this.barY ? `0 ${this.barY.toFixed(2)}px` : ''; if (pill.style.translate !== tr) pill.style.translate = tr; pill.style.setProperty('--mfl', this.flash.toFixed(3)); }
      this.shk = max(0, this.shk - dt * 22);
      const sx = (rnd() - .5) * this.shk, sy = (rnd() - .5) * this.shk, tf = this.shk ? `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)` : '';
      if (this.grp.style.transform !== tf) this.grp.style.transform = tf;
      return !!(this.barY || this.shk || this.flash);
    }
    // ---- his line: typed out in the bubble by him (and on his player's line), 30 letters a second
    typeStep(dt) {
      if (this.line !== (T.speaking ? T.text : this.line)) { this.line = T.text; this.ci = 0; }
      const show = T.speaking && !!this.line && this.actor.where === 'bar' && !np.isOpen();
      this.el.classList.toggle('talking', show);
      if (this.ci <= this.line.length) { this.ci += dt * 30; const txt = this.line.slice(0, Math.floor(this.ci)); if (this.sayEl.textContent !== txt) this.sayEl.textContent = txt; np.line(txt, this.ci <= this.line.length); return true; }
      return false;
    }
    place() { // the bubble sits to his left, above the bar (higher when a prop is up)
      const prop = this.el.classList.contains('propon'), right = GEO.W - X(prop ? 278 : 296), bottom = GEO.H - Y(prop ? 698 : 766);
      const s = this.bub.style, r = f1(right) + 'px', bt = f1(bottom) + 'px'; if (s.right !== r) s.right = r; if (s.bottom !== bt) s.bottom = bt;
    }
    // ---- moments
    go() { measure(); this.actor.go(now()); this.el.classList.add('on'); vibes(false); kick(); draw(); }
    arrived() { buzz('soft'); landedCheck(); draw(); }
    home() { if (this.actor.where === 'home' || this.actor.where === 'back') return; vibes(false); np.close(true); this.actor.back(now()); kick(); }
    atHome() { this.el.classList.remove('on'); draw(); }
    // ---- one frame
    frame(t, dt) {
      const a = this.actor, onHome = homeVisible(), c = current();
      if (c && c.id !== this.songId) { this.songId = c.id; this.mood = moodOf(c); this.bpm = bpmOf(c, this.mood); this.orbs = null; }
      if (!this.bpm) this.bpm = MOODS[this.mood][1];
      this.el.classList.toggle('away', a.where === 'bar' && dockAway());
      const npOpen = np.isOpen();
      if (!npOpen && a.where !== 'home') a.frame(t, dt);
      let busyNow = a.where === 'travel' || a.where === 'back' || (a.where === 'bar' && !npOpen);
      this.props(dt, t);
      busyNow = this.pstep(dt, t, onHome && !npOpen) || busyNow;
      busyNow = this.weight(dt) || busyNow;
      busyNow = this.typeStep(dt) || busyNow;
      this.place();
      if (npOpen) { np.tick(); busyNow = true; }
      return busyNow;
    }
  }

  // ---------------------------------------------------------------- his player: the phosphor CRT screen
  const PIX = {
    play: ['X....', 'XX...', 'XXX..', 'XXXX.', 'XXX..', 'XX...', 'X....'], pause: ['XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX', 'XX.XX'],
    next: ['X...X', 'XX..X', 'XXX.X', 'XXXXX', 'XXX.X', 'XX..X', 'X...X'], prev: ['X...X', 'X..XX', 'X.XXX', 'XXXXX', 'X.XXX', 'X..XX', 'X...X'],
    hfull: ['.X.X.', 'XXXXX', 'XXXXX', 'XXXXX', '.XXX.', '..X..', '.....'], hollow: ['.X.X.', 'X.X.X', 'X...X', 'X...X', '.X.X.', '..X..', '.....'],
    down: ['.....', 'X...X', '.X.X.', '..X..', '.....', '.....', '.....'], dots: ['.....', '.....', 'X.X.X', '.....', '.....', '.....', '.....'],
  };
  const ico = (n, s = 3) => { const g = PIX[n], hh = g.length, ww = g[0].length; let r = ''; g.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'X') r += `<rect x="${x}" y="${y}" width="1" height="1"/>`; })); return `<svg class="px" viewBox="0 0 ${ww} ${hh}" width="${ww * s}" height="${hh * s}" shape-rendering="crispEdges" fill="currentColor">${r}</svg>`; };
  const KEYB = (attr, icon, lab, hold, cls = '') => `<span class="key ${cls}" ${attr}><i class="lamp"></i>${icon}<small>${lab}</small>${hold ? `<em>HOLD ${hold}</em>` : ''}</span>`;
  // the cover as two-tone ordered dither (needs the picture's pixels: through the app's relay, else CORS, else a tint)
  // Sharper since 5.0.1: the cover is dithered at the size it is shown (the visible crop of the screen, about 3 css px a
  // dot instead of 13), from a 600 px source, with the levels stretched first so the picture reads. Same two blues.
  const DITH = new Map();
  const B8 = (() => { const m = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21]; return m.map(v => (v + .5) / 64); })();
  const artMid = u => String(u || '').replace(/=w\d+-h\d+[^/?#]*$/, '=w600-h600-l90-rj').replace(/=s\d+[^/?#]*$/, '=s600').replace(/\/(\d{2,4})x(\d{2,4})(bb|cc|sr)?\.(jpg|png|webp)$/, '/600x600$3.$4');
  function dither(url, cb) {
    if (!url) return cb('');
    const W = innerWidth || 390, H = innerHeight || 844, cols = 132, rows = Math.round(cols * H / W), key = url + '|' + rows;
    if (DITH.has(key)) return cb(DITH.get(key));
    const im = new Image();
    const fail = () => { DITH.set(key, ''); cb(''); };
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = cols; c.height = rows; const x = c.getContext('2d', { willReadFrequently: true });
        // object-fit: cover, centred, the same crop the screen shows
        const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = max(cols / iw, rows / ih), dw = iw * k, dh = ih * k;
        x.imageSmoothingQuality = 'high'; x.drawImage(im, (cols - dw) / 2, (rows - dh) / 2, dw, dh);
        const d = x.getImageData(0, 0, cols, rows), N = cols * rows, L = new Float32Array(N), hist = new Uint32Array(256);
        for (let i = 0; i < N; i++) { const p = i * 4, l = d.data[p] * .3 + d.data[p + 1] * .59 + d.data[p + 2] * .11; L[i] = l; hist[l | 0]++; }
        // stretch 2%..98% to full range, then a light unsharp so edges survive the dither
        let lo = 0, hi = 255, acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > N * .02) { lo = v; break; } }
        acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > N * .02) { hi = v; break; } }
        const span = max(24, hi - lo);
        for (let y = 0; y < rows; y++) for (let xx = 0; xx < cols; xx++) {
          const i = y * cols + xx, l0 = L[i], nb = (L[i - (xx > 0)] + L[i + (xx < cols - 1)] + L[i - (y > 0) * cols] + L[i + (y < rows - 1) * cols]) / 4;
          const l = clamp(((l0 + (l0 - nb) * .6) - lo) / span), on = l > B8[(xx & 7) + (y & 7) * 8], p = i * 4;
          d.data[p] = on ? 79 : 6; d.data[p + 1] = on ? 180 : 16; d.data[p + 2] = on ? 255 : 26; d.data[p + 3] = 255;
        }
        x.putImageData(d, 0, 0); const u = c.toDataURL(); DITH.set(key, u); if (DITH.size > 30) DITH.delete(DITH.keys().next().value); cb(u);
      } catch { fail(); }
    };
    const viaCors = () => { im.crossOrigin = 'anonymous'; im.onerror = fail; im.src = url; };
    if (NATIVE) fetch(`net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 15 }))}`)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error('no picture')))).then(b => { const u = URL.createObjectURL(b); im.onloadend = () => URL.revokeObjectURL(u); im.onerror = viaCors; im.src = u; }).catch(viaCors);
    else viaCors();
  }
  const fm = x => { x = max(0, x || 0); return `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`; };
  const np = (() => {
    let el = null, open = false, songId = null, scrub = null, lastLed = -1;
    const q = s => el.querySelector(s), qa = r => el.querySelectorAll(`[data-r="${r}"]`);
    function build() {
      el = document.createElement('section'); el.id = 'mars-np'; el.hidden = true; el.setAttribute('aria-label', 'MARS');
      el.innerHTML = `<div class="np n-fn2" data-fr="phos"><img class="full" data-r="dfull" alt=""><div class="shade"></div><div class="pzd">PAUSED</div>
        <div class="ptop"><b data-close aria-label="Close">${ico('down', 3)}</b><span>MARS · <em data-r="st">ON AIR</em></span><b data-menu aria-label="More">${ico('dots', 3)}</b></div>
        <div class="stack"><div class="m-big" data-r="tibig"></div><span class="by"><span data-r="ar" data-artist></span><span data-r="dot"> · </span><span data-r="al"></span></span>
          <div class="line" data-g><div class="l1"><span class="p">$</span> <span data-r="say"></span></div><div class="l2"><span>NEXT ▸ <b data-r="nx"></b></span><em>TAP: SWITCH · HOLD: VIBE</em></div></div>
          <div class="led" data-z><span data-r="led"></span><b class="bubt" data-r="bubt"></b></div><div class="tm"><span data-r="pos"></span><span data-r="dur"></span></div>
          <div class="row">${KEYB('data-pv', ico('prev', 2), 'BACK', '−10S')}${KEYB('data-pp', '<i data-r="ppi"></i>', '<span data-r="ppl">PAUSE</span>', '', 'main')}${KEYB('data-nx', ico('next', 2), 'NEXT', '+10S')}${KEYB('data-save', '<i data-r="svi"></i>', '<span data-r="svt">SAVE</span>', '', 'sv')}${KEYB('data-g', '<b class="mk">M</b>', 'SWITCH', 'VIBE', 'mars')}</div></div>
        <div class="menu"><div class="h"><span>MARS@ORBIT:~$ MENU</span><span data-menu>✕</span></div><span data-artist>&gt; GO TO ARTIST</span><span data-album>&gt; GO TO ALBUM</span><span data-talk>&gt; HE TALKS: <b data-r="talkf"></b></span><span data-stopm>&gt; STOP MARS</span></div>
        <div class="scanl"></div><div class="frm"></div><div class="crtx"><i class="roll"></i><i class="glare"></i></div></div>`;
      document.body.appendChild(el);
      const all = (s, h) => el.querySelectorAll(s).forEach(x => gest(x, h));
      const seek = d => { if (P.duration) send('seek', { seconds: clamp(P.position + d, 0, P.duration - 1) }); };
      all('[data-g]', { tap: () => switchUp(), hold: () => vibes(true) });
      all('[data-pp]', { tap: () => send('toggle') });
      all('[data-nx]', { tap: () => send('next'), hold: () => seek(10) });
      all('[data-pv]', { tap: () => send('previous'), hold: () => seek(-10) });
      all('[data-save]', { tap: async () => { const c = current(); if (!c) return; await toggleLike(c); say(pick(liked.has(c.id) ? LN.saved : LN.unsaved)); refresh(true); } });
      all('[data-close]', { tap: () => close() });
      all('[data-menu]', { tap: () => { q('.np').classList.toggle('menu-on'); refresh(true); } });
      all('[data-artist]', { tap: () => { const c = current(); q('.np').classList.remove('menu-on'); if (c && (c.artists || []).some(a => a && a.id)) unplug(() => pickArtist(c)); } });
      all('[data-album]', { tap: () => { const c = current(); q('.np').classList.remove('menu-on'); if (c && c.albumId) unplug(() => go('album', c.albumId)); } });
      all('[data-talk]', { tap: () => { const ks = Object.keys(TALK); SET.talk = ks[(ks.indexOf(SET.talk) + 1) % ks.length]; saveSet(); refresh(true); } });
      all('[data-stopm]', { tap: () => { q('.np').classList.remove('menu-on'); stopMix(); } });
      const z = q('[data-z]'), at = e => { const r = z.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, .999); };
      z.addEventListener('pointerdown', e => { e.stopPropagation(); scrub = { x: e.clientX, f: at(e) }; z.setPointerCapture && z.setPointerCapture(e.pointerId); z.classList.add('drag'); });
      z.addEventListener('pointermove', e => { if (!scrub) return; if (abs(e.clientX - scrub.x) > 6) scrub.moved = true; scrub.f = at(e); });
      z.addEventListener('pointerup', e => { e.stopPropagation(); z.classList.remove('drag'); if (!scrub) return; const f = at(e); scrub = null; if (P.duration) send('seek', { seconds: f * P.duration }); });
      z.addEventListener('pointercancel', () => { scrub = null; z.classList.remove('drag'); });
      // swipe down anywhere on his screen = back (capture phase, so a drag that starts on a key still counts; a moved
      // drag never fires the key's tap). Follows the finger 1:1 and closes on distance or a flick.
      let sw = null;
      const swEnd = e => {
        if (!sw) return; const s0 = sw; sw = null; if (!s0.on) return;
        const dy = max(0, e.clientY - s0.y), v = (e.clientY - s0.vy) / max(1, performance.now() - s0.vt);
        el.style.transition = 'translate .2s cubic-bezier(.2,.8,.2,1), opacity .2s';
        if (dy > 120 || (v > .45 && dy > 36)) {
          el.style.translate = `0 ${innerHeight}px`; el.style.opacity = '.4'; buzz('soft');
          setTimeout(() => { close(true); el.style.transition = el.style.translate = el.style.opacity = ''; el.style.background = ''; }, 200);
        } else { el.style.translate = '0 0'; el.style.opacity = ''; setTimeout(() => { if (!sw) { el.style.transition = el.style.translate = ''; el.style.background = ''; } }, 220); }
      };
      el.addEventListener('pointerdown', e => {
        if (e.target.closest('[data-z]') || el.firstElementChild.classList.contains('menu-on')) return;
        sw = { x: e.clientX, y: e.clientY, vy: e.clientY, vt: performance.now(), on: false };
      }, true);
      el.addEventListener('pointermove', e => {
        if (!sw) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
        if (!sw.on) { if (dy > 10 && dy > abs(dx) * 1.2) { sw.on = true; sw.y = e.clientY; el.style.transition = 'none'; el.style.background = 'transparent'; } else if (abs(dx) > 14 || dy < -14) { sw = null; } return; }
        const d = max(0, e.clientY - sw.y); el.style.translate = `0 ${d.toFixed(1)}px`;
        // velocity over the last stretch of the drag, not the whole of it
        const now = performance.now(); if (now - sw.vt > 90) { sw.vy = e.clientY; sw.vt = now; }
      }, true);
      el.addEventListener('pointerup', swEnd, true); el.addEventListener('pointercancel', swEnd, true);
    }
    function refresh(force) {
      if (!el) return; const c = current(); if (!c) return;
      const n = el.firstElementChild;
      if (force || songId !== c.id) {
        songId = c.id; lastLed = -1;
        const ws = String(c.title || '').split(/\s+/).filter(Boolean).slice(0, 6), m = max(4, ...ws.map(x => x.length)), big = q('[data-r="tibig"]');
        big.style.fontSize = min(74, 348 / (m * .62)).toFixed(0) + 'px'; big.innerHTML = ws.map(x => `<span>${esc(x)}</span>`).join('');
        qa('ar').forEach(e => { e.textContent = artistOf(c); }); const al = c.album && (c.album.name || c.album) || '';
        qa('al').forEach(e => { e.textContent = typeof al === 'string' ? al : ''; }); qa('dot').forEach(e => { e.hidden = !al || typeof al !== 'string'; });
        const img0 = q('[data-r="dfull"]'), url = safeImg(c.art) ? artMid(safeImg(c.art)) : '', id = c.id;
        img0.classList.remove('raw'); img0.removeAttribute('src');
        dither(url, u => { if (songId !== id) return; if (u) img0.src = u; else if (url) { img0.src = url; img0.classList.add('raw'); } });
        q('[data-album]').hidden = !c.albumId;
      }
      const nx = P.queue[P.index + 1]; qa('nx').forEach(e => { const tx = nx ? nx.title : '…'; if (e.textContent !== tx) e.textContent = tx; });
      const pk = P.playing ? 'pause' : 'play'; qa('ppi').forEach(e => { if (e.dataset.k !== pk) { e.dataset.k = pk; e.innerHTML = ico(pk); } }); qa('ppl').forEach(e => { e.textContent = P.playing ? 'PAUSE' : 'PLAY'; });
      const sv = liked.has(c.id); qa('svi').forEach(e => { const k = sv ? 'hfull' : 'hollow'; if (e.dataset.k !== k) { e.dataset.k = k; e.innerHTML = ico(k, 2); } }); qa('svt').forEach(e => { e.textContent = sv ? 'SAVED' : 'SAVE'; });
      qa('st').forEach(e => { e.textContent = P.playing ? 'ON AIR' : 'PAUSED'; }); qa('talkf').forEach(e => { e.textContent = (TALK[SET.talk] || TALK.leg)[0]; });
      n.classList.toggle('paused', !P.playing); el.querySelectorAll('.key.sv').forEach(e => e.classList.toggle('lit', sv)); el.querySelectorAll('.key.main').forEach(e => e.classList.toggle('lit', P.playing));
      n.dataset.m2 = stage ? stage.mood : 'upbeat';
    }
    function tick() {
      if (!open) return; refresh();
      const f = scrub ? scrub.f : P.duration ? clamp(P.position / P.duration) : 0, pct = (f * 100).toFixed(2) + '%', mm = 28, g = Math.round(f * mm);
      if (g !== lastLed) { lastLed = g; qa('led').forEach(e => { e.innerHTML = Array.from({ length: mm }, (_, i) => `<i class="${i < g ? 'on' : ''}"></i>`).join(''); }); }
      qa('bubt').forEach(e => { e.style.left = pct; e.textContent = fm(f * P.duration); });
      qa('pos').forEach(e => { const tx = fm(scrub ? f * P.duration : P.position); if (e.textContent !== tx) e.textContent = tx; }); qa('dur').forEach(e => { const tx = fm(P.duration); if (e.textContent !== tx) e.textContent = tx; });
      el.querySelectorAll('.key.mars').forEach(e => e.classList.toggle('lit', T.speaking && (performance.now() / 333 | 0) % 2 === 0));
    }
    function openIt() {
      if (!current()) return; if (!el) build();
      clearTimeout(openIt.t); el.hidden = false; el.classList.remove('off', 'unplug'); void el.offsetWidth; el.classList.add('on'); open = true;
      buzz('soft'); refresh(true); np.line(stage ? stage.sayEl.textContent : '', false); kick();
    }
    function close(quick) {
      if (!el || !open) return; open = false; el.classList.remove('on'); el.firstElementChild.classList.remove('menu-on');
      if (quick) { el.hidden = true; return; }
      el.classList.add('off'); clearTimeout(openIt.t); openIt.t = setTimeout(() => { if (!open) { el.hidden = true; el.classList.remove('off', 'unplug'); } }, 600); kick();
    }
    // leaving his screen for a normal page: the tube switches off, the signal zips back into him on the bar, his green
    // screen blips, and the page is there underneath
    function unplug(then) {
      if (!el || !open) { then(); return; }
      const zip = stage.el.querySelector('.m-zip'), a = stage.actor, r = a.sg.getBoundingClientRect();
      zip.style.setProperty('--zx', f1(r.left + r.width / 2 - innerWidth / 2) + 'px'); zip.style.setProperty('--zy', f1(r.top + r.height / 2 - innerHeight / 2) + 'px');
      el.classList.add('unplug'); close();
      stage.el.classList.remove('zipping'); void stage.el.offsetWidth; stage.el.classList.add('zipping'); clearTimeout(unplug.t); unplug.t = setTimeout(() => stage.el.classList.remove('zipping'), 1400);
      setTimeout(then, 380);
    }
    return { open: openIt, close, tick, unplug, isOpen: () => open, line: (txt, cur) => { if (el) el.querySelectorAll('[data-r="say"]').forEach(e => { e.innerHTML = esc(txt) + (cur ? '<span class="cur"></span>' : ''); }); } };
  })();

  // ---------------------------------------------------------------- vibes (hold his green screen)
  const VIBES = [['chill', 'CHILL'], ['hype', 'HYPE'], ['home', 'THROWBACKS'], ['new', 'NEW TO YOU'], ['focus', 'FOCUS']];
  let vEl = null;
  function vibes(on) {
    if (on && !vEl) {
      vEl = document.createElement('div'); vEl.id = 'mars-vibes'; vEl.hidden = true;
      vEl.innerHTML = `<div class="hd"><span>MARS@ORBIT:~$ PICK A VIBE</span><span data-vx>✕</span></div><div class="grid">${VIBES.map(([k, l]) => `<span data-v="${k}">${l}</span>`).join('')}</div><span class="stop" data-stop>STOP MARS</span>`;
      document.body.appendChild(vEl);
      gest(vEl.querySelector('[data-vx]'), { tap: () => vibes(false) });
      vEl.querySelectorAll('[data-v]').forEach(b => gest(b, { tap: () => { vibes(false); switchUp(b.dataset.v); } }));
      gest(vEl.querySelector('[data-stop]'), { tap: () => stopMix() });
      vEl.addEventListener('pointerdown', e => e.stopPropagation());
    }
    if (!vEl) return;
    if (on) { vEl.style.bottom = f1(np.isOpen() ? 120 : GEO.H - GEO.pillTop + 150) + 'px'; vEl.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', !!mix && mix.vibe === b.dataset.v)); }
    vEl.hidden = !on;
  }
  // a tap anywhere else closes the vibes
  document.addEventListener('pointerdown', e => { if (vEl && !vEl.hidden && !vEl.contains(e.target)) vibes(false); }, { passive: true });

  // ---------------------------------------------------------------- Home: his spot top right, and his card
  function headSvg(onAir) {
    if (onAir) return '<span class="mh-air">● ON AIR</span>';
    return `<span class="mh-fig">${M.render({ design: 'v1', pose: 'front', mode: 'idle', noGround: true, W: 600, H: 900, L: LB, vb: [FG.cx - BW * 2.6, FG.ground + 8 - LB * 1.04, BW * 5.2, LB * 1.04], par: 'xMidYMax meet' }, 0)}</span>`;
  }
  window.tarsHead = () => `<button class="tars-head" data-tars-open aria-label="MARS, your AI DJ">${headSvg(false)}</button>`;
  window.marsCard = () => '<div id="mars-card"></div>';
  let figCache = '';
  const cardFig = () => figCache || (figCache = M.render({ design: 'v1', pose: 'front', mode: 'idle', noGround: true, W: 600, H: 900, L: LB, vb: [FG.cx - BW * 2.6, FG.ground + 8 - LB * 1.04, BW * 5.2, LB * 1.04], par: 'xMidYMax meet' }, 0));
  function drawHome() {
    const away = !!(stage && stage.actor.where !== 'home'), on = T.onAir || away, k = T.onAir ? 'on' : away ? 'away' : busy ? 'busy' : 'idle';
    // his spot: him (idle), empty while he's out, "ON AIR" while the mix is on
    document.querySelectorAll('.tars-head').forEach(b => { const hk = T.onAir ? 'on' : away ? 'away' : 'idle'; if (b.dataset.k !== hk) { b.dataset.k = hk; b.innerHTML = hk === 'away' ? '' : headSvg(T.onAir); b.classList.toggle('on-air', on); } });
    document.querySelectorAll('#mars-card').forEach(c => {
      if (c.dataset.k === k) return; c.dataset.k = k; c.className = `mcard ${on ? 'on' : ''}`;
      c.innerHTML = on
        ? `<div class="k"><i></i>YOUR AI DJ · ON AIR</div><h3>MARS</h3><p>He&rsquo;s down on the bar. Tap his green screen to switch it up, or hold it to pick a vibe. Tap his blue screen to pause.</p>`
        : `<span class="fig" aria-hidden="true">${cardFig()}</span><div class="k">YOUR AI DJ</div><h3>MARS</h3><p>One endless mix of your music, picked a song at a time. He&rsquo;ll drop a line now and then.</p><div class="row"><button class="go" data-mars-tune>${icon('play')} Tune in</button></div>`;
    });
  }
  function homeVisible() { const h = document.querySelector('.tars-head'); if (!h) return false; const r = h.getBoundingClientRect(); return r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > -200 && !document.querySelector('#player.open'); }
  const dockAway = () => { const d = document.getElementById('dock'); return !!(d && d.classList.contains('dock-min')); };
  function tuneIn() {
    if (T.onAir || busy || !stage) return;
    if (stage.actor.where !== 'home') return;
    buzz('rigid'); begin(); stage.go();
  }
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-tars-open], [data-mars-tune]');
    if (!t) return;
    e.stopPropagation(); e.preventDefault();
    tuneIn();
  }, true);

  // ---------------------------------------------------------------- Mini Mars: the bar is his while he's on air
  function decorate() {
    const on = !!(T.onAir && stage && stage.actor.where === 'bar') || !!(stage && stage.actor.where === 'travel');
    document.documentElement.classList.toggle('mars-on', on);
    const pill = document.getElementById('pill'), mini = document.getElementById('mini');
    if (pill) pill.classList.toggle('mars', on);
    const meta = mini && mini.querySelector('.meta');
    let sub = meta && meta.querySelector('.m-sub');
    if (on && meta) { const tx = T.onAir ? (P.playing ? '● MARS · ON AIR' : '○ MARS · PAUSED') : '● MARS · TUNING IN'; if (!sub) { meta.insertAdjacentHTML('beforeend', '<span class="m-sub"></span>'); sub = meta.querySelector('.m-sub'); } if (sub.textContent !== tx) sub.textContent = tx; }
    else if (sub) sub.remove();
  }
  // Now Playing is his screen while he's on air
  const normalOpen = window.openPlayer;
  window.openPlayer = function () { if (T.onAir && stage && stage.actor.where === 'bar') return np.open(); return normalOpen.apply(this, arguments); };

  // ---------------------------------------------------------------- state from the app
  function state(patch) {
    const was = T.onAir;
    T = { ...T, ...patch };
    if (was && !T.onAir) { mix = null; vibes(false); if (stage) stage.home(); }   // the mix ended (or you played something else)
    if (T.onAir) resume();
    draw(); kick();
  }
  // Back on air without having travelled here: iOS reloaded the page while Orbit was in the background (it does that
  // to save memory), or the state came before the page was ready. Put him straight back on the bar and pick the mix
  // up from the queue that's playing, so his screen stays his screen.
  const MIXKEY = 'orbit.mars.mix';
  function resume() {
    if (!mix && !pending && !busy) {
      let sv = {}; try { sv = JSON.parse(localStorage.getItem(MIXKEY) || '{}'); } catch {}
      mix = { ids: new Set(P.queue.map(t => t.id)), pool: [], k: sv.k | 0, vibe: sv.vibe || null, n: 0, seed: current() };
    }
    if (stage && stage.actor.where === 'home') { measure(); stage.actor.where = 'bar'; stage.actor.el.hidden = false; stage.el.classList.add('on'); }
  }
  window.orbitTars = s => state(s || {});
  function draw() { drawHome(); decorate(); }

  // ---------------------------------------------------------------- the frame loop (only while there's something to move)
  let stage = null, raf = 0, lastT = 0, scrollAt = 0;
  const now = () => performance.now() / 1000;
  function kick() { if (!raf && stage) raf = requestAnimationFrame(loop); }
  document.addEventListener('scroll', () => { scrollAt = performance.now(); }, { capture: true, passive: true });
  // 60 fps while he travels; 30 while he dances; 20 while he waits; 10 while a page is scrolling (the page comes first).
  // Below 60 the next frame is asked for by a timer, so the phone isn't woken every refresh for nothing.
  function fpsNow() { const w = stage.actor.where; return w === 'travel' || w === 'back' ? 60 : performance.now() - scrollAt < 250 ? 10 : P.playing || np.isOpen() ? 30 : 20; }
  function loop(ms) {
    raf = 0; const t = ms / 1000, dt = clamp(t - (lastT || t), 0, .1); lastT = t;
    if (!stage.frame(t, dt)) { lastT = 0; return; }
    const fps = fpsNow();
    if (fps >= 60) raf = requestAnimationFrame(loop);
    else raf = setTimeout(() => { raf = requestAnimationFrame(loop); }, max(0, 1000 / fps - 12));
  }
  function boot() {
    if (stage) return; stage = new Stage(); measure(); if (T.onAir) resume(); draw();
    // coming back to the app: ask for his state again (the page may have missed it) and catch up straight away
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') { ensureAhead(); return; } if (NATIVE) send('tarsState'); if (T.onAir) resume(); measure(); draw(); kick(); });
    let savedMix = '';
    // the page follows the song that's playing
    let lastCur = null;
    setInterval(() => {
      const c = current(), id = c && c.id;
      if (id !== lastCur) { lastCur = id; ensureAhead(); }
      if (stage.actor.where !== 'travel') measure();
      draw(); if (T.onAir && stage.actor.where === 'bar') kick();
      if (mix) { const m = JSON.stringify({ vibe: mix.vibe, k: mix.k }); if (m !== savedMix) { savedMix = m; try { localStorage.setItem(MIXKEY, m); } catch {} } }
    }, 600);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.tarsSync = () => { if (stage) { measure(); draw(); } };
  window.tarsOpen = () => np.open();
  window.marsSteer = () => switchUp();
})();
