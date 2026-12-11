'use strict';
// MARS (Orbit 4.9): Orbit's AI DJ. An hour of your own music in four legs, like a radio DJ who knows your library.
//  - the plan comes from your own listening (local.js tarsPlan / marsLeg): every pick has a real reason
//  - he doesn't speak: his lines type out in code style (on his chest monitor and as a pop-up over any screen) to robot
//    blips, a chirp up at the start and a boop at the end (Tars.swift makes the sound, so it works with the phone locked)
//  - two settings shape his lines: humour and honesty (0-100, steps of 5), plus how often he talks
//  - steer him any time: switch it up (next leg), more like this, something new, deep cuts, throwback
// His body (mars-art.js) is a thick graphite slab with a standard monitor on his chest and two arms as long as he is.
// Tap the monitor: the page zooms into it, and that's where the broadcast lives (now playing, controls, legs, settings).
// While he's on air the app is in "MARS mode": the bottom bar, Now Playing and Home are marked in lime.
(function () {
  const KEY = 'tars';   // settings kept from 4.8
  const load = () => { try { return { humour: 75, honesty: 90, talk: 'leg', ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { humour: 75, honesty: 90, talk: 'leg' }; } };
  let S = load();
  const saveS = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ } };
  const ART = window.MARS_ART;

  // what the app last told us (Tars.swift push), plus the plan this page made
  let T = { onAir: false, speaking: false, text: '', spoken: [], seq: 0 };
  let plan = null, planning = false, lastLine = '';
  const log = [];   // his lines this session, newest last (shown on his monitor)

  // ---------------------------------------------------------------- lines
  const recentPicks = [];
  const pick = list => {
    const pool = list.filter(x => !recentPicks.includes(x));
    const p = (pool.length ? pool : list)[Math.floor(Math.random() * (pool.length ? pool : list).length)];
    recentPicks.push(p); if (recentPicks.length > 24) recentPicks.shift();
    return p;
  };
  const fill = (s, f) => s.replace(/\{(\w+)\}/g, (_, k) => (f[k] == null ? '' : String(f[k])));
  const lvl = v => (v < 35 ? 'low' : v < 70 ? 'mid' : 'high');
  const joke = (chance = 1) => Math.random() < (S.humour / 100) * 0.85 * chance;
  const artistOf = t => ((t && t.artists) || []).map(a => a && a.name).filter(Boolean)[0] || 'someone';
  const words = n => (n === 1 ? 'one' : n === 2 ? 'two' : n === 3 ? 'three' : n === 4 ? 'four' : String(n));
  const daypart = h => (h < 5 ? 'late' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening');

  // His voice: a cocky, competent radio host. Confident, a little smug, never mean, never inventing facts.
  const L = {
    open: {
      late: ['It\'s late. Good. Fewer distractions, better music.', 'Late shift. Lucky for you, I don\'t sleep.'],
      morning: ['Morning. I\'ve already done the hard part.', 'Good morning. Your soundtrack\'s ready.'],
      afternoon: ['Afternoon. Let\'s fix the rest of your day.', 'Good afternoon. I\'ve got this.'],
      evening: ['Evening. Let\'s make it a good one.', 'Good evening. Settle in.'],
    },
    brief: ['About {minutes} minutes, {legCount} legs: {legNames}. Trust me on the order.', 'Here\'s the plan. {minutes} minutes, {legCount} legs: {legNames}. Zero filler.'],
    briefFirst: ['First up, {title}.', 'Opening with {title}, by {artist}.'],
    observe: {
      low: ['Your library\'s in great shape. I barely had to touch it.', 'Good taste. I\'m mostly here to press play.'],
      mid: ['{topArtist} is your most played. I made room for a few others.', '{weekPlays} plays this week. I\'ve been paying attention.'],
      high: ['{topArtist}: {topArtistPlays} plays. I\'m not judging. I am counting.', '{weekTopCount} of your plays this week were {weekTopTitle}. We\'ll talk about that later.', 'You play the same songs a lot. Consider this a gentle intervention.'],
    },
    quipBrief: {
      mid: ['Sit back. I\'ve got the wheel.', 'Relax. This is what I\'m good at.'],
      high: ['I ran the numbers. The numbers say I\'m great at this.', 'If anything goes wrong, blame the algorithm. I am the algorithm.', 'Hands off the skip button. I\'ve got this one.'],
    },
    explore: ['Leg {no}. Explore. {count} {artists} you\'ve never played{seedPart}.', 'Changing course. Leg {no}: {count} {artists} that {are} new to you{seedPart}.'],
    exploreHonest: {
      low: ['I think you\'ll like every one of them.', 'They\'ll fit right in.'],
      mid: ['Give each one a minute before you decide.', 'One of these is going to stick. Maybe two.'],
      high: ['You\'ll probably skip one. I\'d like to know which, for science.', 'Not all of them will land. That\'s what exploring is.'],
    },
    quipExplore: {
      mid: ['Consider it a controlled experiment.', 'Mildly uncharted territory.'],
      high: ['New music incoming. Stay calm.', 'I left your comfort zone running in the background. Just in case.', 'I\'m a tour guide who\'s never been here either. Confidently.'],
    },
    deep: ['Leg {no}. Deep. Songs you saved and never played. Starting with {title}.', 'Leg {no}. The back of the shelf: things you kept and then ghosted. First, {title}.'],
    deepHonest: {
      low: ['You clearly saved these for the right moment.', 'You\'ve got a good eye for saving things.'],
      mid: ['{why}.', 'You saved it. Now you get to hear it.'],
      high: ['{why}. I\'m pressing play for you.', '{why}. Saving a song isn\'t the same as listening to it.'],
    },
    quipDeep: { mid: ['Think of it as clearing your inbox.', 'Dusting off the archive.'], high: ['Opening the time capsule. Contents unverified.', 'Archive retrieval in progress. I\'m very good at retrieval.'] },
    home: ['Leg {no}. Home. Songs you used to play all the time. {title}, last played {ago} days ago.', 'Final leg. Home. Old favourites, starting with {title}. Last heard {ago} days ago.'],
    quipHome: { mid: ['Welcome back.', 'Some things are worth coming back to.'], high: ['Nostalgia. The only time travel I\'m cleared for.', 'Bringing you home. No detours. Probably.'] },
    spot: {
      low: ['{title}. A classic, rightly.', '{title}. Excellent choice. Yours, technically.'],
      mid: ['{title}. One of your most played.', '{title}. {n} plays and counting.'],
      high: ['{title}. {n} plays. At this point it\'s less a song and more a habit.', '{title}. {n} plays. I know the words and I don\'t have lungs.'],
    },
    song: ['{title}, {artist}. {why}.', 'Now: {title}. {why}.', '{title}. {why}. You\'re welcome.'],
    signoff: ['That\'s the broadcast. {minutes} minutes{newPart}. The music keeps going from here.', 'Broadcast complete{newPart}. I\'ll let the music take it from here.'],
    signoffHonest: { low: ['Great listening.', 'You did great.'], mid: ['Good session. I\'ll remember what you skipped.', 'Solid hour. You\'re welcome.'], high: ['If you skipped any of the new ones, I noticed. No action required.', 'Your skips have been logged. Discreetly. Mostly.'] },
    quipSign: { mid: ['MARS, standing by.'], high: ['MARS, standing by. Not that I have anywhere else to stand.', 'Standing by. Mostly what I do. I do it very well.'] },
    ended: ['Ending the broadcast. The music stays.', 'Broadcast over. The queue\'s all yours again.'],
    endedQuip: { mid: ['Standing by.'], high: ['I\'ll be right here. I\'m always right here.', 'Understood. Going back to being a very handsome rectangle.'] },
    empty: ['I need something to work with. Play a few songs, like a few, and ask me again.'],
    offline: ['Leg {no}. I couldn\'t reach the catalogue, so no new artists this time. Here\'s stuff you saved and never played instead.'],
    steer: {
      switch: ['Switching it up. Keep up.', 'New direction. You\'ll thank me.'],
      more: ['More like {title}. Easy. Here\'s {next}.', 'You liked that? Say no more. {next}, coming up.'],
      new: ['Something new, off the back of {title}. Starting with {next}.', 'Fresh names, picked by me, so carefully. First, {next}.'],
      deep: ['Deep cuts. Songs you saved and never played. {next} first.', 'Raiding your saves. {next}, you kept it for a reason.'],
      home: ['Throwback time. {next}, last played {ago} days ago.', 'Taking you back. {next}.'],
      none: ['I\'ve got nothing new for that right now. Carrying on.'],
    },
    humourAck: {
      0: ['Humour off. Facts only.'], low: ['Humour {v}. Dry, and rare.', 'Humour {v}. I\'ll keep the jokes to a minimum.'],
      mid: ['Humour {v}. I\'ll pick my moments.', 'Humour {v}. Occasional remarks, carefully placed.'], high: ['Humour {v}. You\'ll be hearing more of my material.', 'Humour {v}. Good call. I\'ve been saving some things.'],
      100: ['Maximum humour. Professionalism is now optional.', 'Humour all the way up. You asked for this.'],
    },
    honestyAck: {
      0: ['Honesty off. Everything you play is wonderful.'], low: ['Honesty {v}. I\'ll be very diplomatic.', 'Honesty {v}. I\'ll round the corners off.'],
      mid: ['Honesty {v}. Tactful, mostly.', 'Honesty {v}. I\'ll tell you, gently.'], high: ['Honesty {v}. I\'ll tell you what your listening says about you.', 'Honesty {v}. Fewer cushions.'],
      100: ['Full honesty. You might not enjoy this.', 'Honesty all the way up. Brace yourself.'],
    },
    talkAck: { song: ['Every song, then. You won\'t get bored.'], leg: ['Once a leg. Quality over quantity.'], rare: ['Fine. I\'ll mostly let the music talk.'] },
  };
  const tierPick = (bank, v) => bank[lvl(v)] ? pick(bank[lvl(v)]) : '';
  const quip = (bank, chance) => { if (!joke(chance)) return ''; return S.humour >= 70 ? pick(bank.high || bank.mid) : S.humour >= 35 && bank.mid ? pick(bank.mid) : ''; };
  const join = (...parts) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const line = (base, ...extras) => { let out = join(base, ...extras); while (extras.length && out.split(' ').length > 38) { extras.pop(); out = join(base, ...extras); } return out; };
  const ack = (bank, v) => fill(pick(v === 0 ? bank[0] : v === 100 ? bank[100] : bank[lvl(v)]), { v });
  const why = x => String((x && x.why) || '').replace(/^./, c => c.toLowerCase());

  // Every line of the broadcast, keyed by song id, plus the sign-off. Rewritten when a setting changes.
  function writeLines(p) {
    const f = p.facts || {}, lines = {};
    const legs = p.legs, first = legs[0] && legs[0].items[0];
    const newCount = (legs.find(l => l.key === 'explore') || { items: [] }).items.filter(x => x.seed).length;
    const names = legs.map(l => l.name.toLowerCase());
    const legNames = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    if (first && !p.steered) {
      let obs = tierPick(L.observe, S.honesty);
      if (/\{topArtist\}/.test(obs) && !f.topArtist) obs = '';
      if (/\{weekTop/.test(obs) && !(f.weekTopTitle && f.weekTopCount >= 3)) obs = '';
      if (/\{weekPlays\}/.test(obs) && !f.weekPlays) obs = '';
      const firstLine = legs[0].key === 'familiar' ? fill(pick(L.briefFirst), { title: first.t.title, artist: artistOf(first.t) }) : '';
      lines[first.t.id] = join(line(join(pick(L.open[daypart(f.hour ?? new Date().getHours())]), fill(pick(L.brief), { ...f, legCount: words(legs.length), legNames })),
        S.talk !== 'rare' && Math.random() < 0.75 ? fill(obs, f) : '', quip(L.quipBrief, 0.7)), firstLine);
    }
    if (p.steered && first) lines[first.t.id] = p.steered;
    legs.forEach((leg, li) => {
      const head = leg.items[0], no = words(li + 1);
      if (S.talk === 'song') leg.items.forEach((x, i) => { if (i > 0 && x.why) lines[x.t.id] = fill(pick(L.song), { title: x.t.title, artist: artistOf(x.t), why: why(x) }); });
      if (!head || head === first || S.talk === 'rare') {
        const spot = leg.items[2];
        if (S.talk !== 'rare' && leg.key === 'familiar' && spot && spot.n >= 5 && Math.random() < 0.5 + S.humour / 200) lines[spot.t.id] = fill(tierPick(L.spot, S.honesty), { title: spot.t.title, n: spot.n });
        return;
      }
      const v = { no, title: head.t.title, artist: artistOf(head.t), count: words(leg.items.length), ago: head.ago || '', why: head.why || '' };
      if (leg.key === 'explore') {
        const found = leg.items.filter(x => x.seed).length;
        if (!found) { lines[head.t.id] = fill(pick(L.offline), v); return; }
        const seedPart = f.exploreSeed ? `, found through ${f.exploreSeed}` : '';
        lines[head.t.id] = line(fill(pick(L.explore), { ...v, count: words(found), artists: found === 1 ? 'artist' : 'artists', are: found === 1 ? 'is' : 'are', seedPart }), tierPick(L.exploreHonest, S.honesty), quip(L.quipExplore));
      } else if (leg.key === 'deep') {
        lines[head.t.id] = line(fill(pick(L.deep), v), fill(tierPick(L.deepHonest, S.honesty), v), quip(L.quipDeep, 0.8));
      } else if (leg.key === 'home') {
        lines[head.t.id] = line(fill(head.ago ? pick(L.home) : 'Leg {no}. Home. Old favourites, starting with {title}.', v), quip(L.quipHome));
      } else {
        lines[head.t.id] = `Leg ${no}. ${leg.name}. ${head.t.title}. ${why(head)}.`;
      }
    });
    const newPart = newCount ? `, ${words(newCount)} new ${newCount === 1 ? 'artist' : 'artists'}` : '';
    const signoff = line(fill(pick(L.signoff), { minutes: f.minutes || 60, newPart }), newCount ? tierPick(L.signoffHonest, S.honesty) : '', quip(L.quipSign, 0.9));
    return { lines, signoff };
  }

  // ---------------------------------------------------------------- his "voice": code-style typing + blips
  // The same timing as Tars.swift: 30 letters a second after a 0.55 s chirp, a pause at commas and full stops.
  function typeTimes(text) {
    const out = []; let t = 0.55;
    for (const ch of text) { out.push(t); t += 1 / 30; if ('.!?'.includes(ch)) t += 0.26; else if (ch === ',') t += 0.12; }
    return { times: out, end: t + 0.15 };
  }
  let typing = { text: '', start: 0, times: [] };
  function startTyping(text) { typing = { text, start: performance.now(), ...typeTimes(text) }; tick(); }
  function typedNow() {
    if (!typing.text) return '';
    const t = (performance.now() - typing.start) / 1000;
    let n = 0; while (n < typing.times.length && typing.times[n] <= t) n++;
    return typing.text.slice(0, n);
  }
  let raf = 0;
  function tick() {
    cancelAnimationFrame(raf);
    const txt = typedNow();
    document.querySelectorAll('[data-mars-type]').forEach(e => { if (e.textContent !== txt) e.textContent = txt; });
    if (typing.text && txt.length < typing.text.length) raf = requestAnimationFrame(tick);
  }
  // the laptop preview has no app: the page makes the blips itself (Web Audio), same notes as Tars.swift
  let actx = null;
  function previewBlips(text) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime + 0.02, { times, end } = typeTimes(text);
      const NOTES = [392, 440, 494, 523, 587, 659, 698, 784];
      const tone = (at, f0, f1, dur, vol = 0.12) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = 'square'; o.frequency.setValueAtTime(f0, t0 + at); o.frequency.linearRampToValueAtTime(f1, t0 + at + dur); g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur); o.connect(g).connect(actx.destination); o.start(t0 + at); o.stop(t0 + at + dur + 0.02); };
      tone(0.12, 660, 990, 0.07); tone(0.22, 990, 1320, 0.09);
      [...text].forEach((ch, i) => { if (/[a-z0-9]/i.test(ch) && i % 2 === 0) { const f = NOTES[(ch.toLowerCase().charCodeAt(0) * 7) % 8] * (ch === ch.toUpperCase() && /[a-z]/i.test(ch) ? 1.06 : 1); tone(times[i], f, f * 0.9, 0.042, 0.08); } });
      tone(end, 523, 392, 0.12); tone(end + 0.13, 392, 262, 0.22);
    } catch { /* no audio: the text still types */ }
  }
  function say(text) {
    text = String(text || '').trim(); if (!text) return;
    lastLine = text;
    if (NATIVE) return send('tarsSay', { text });
    if (el && el.classList.contains('open')) previewBlips(text);   // 4.9.1: beeps only on his page (Tars.swift tarsEar)
    state({ speaking: true, text, seq: (T.seq || 0) + 1 });
    clearTimeout(say.t); say.t = setTimeout(() => { if (T.text === text) state({ speaking: false }); }, typeTimes(text).end * 1000 + 1600);
  }
  function hush() { if (NATIVE) send('tarsHush'); else state({ speaking: false, text: '' }); }

  // Preview only: what Tars.swift does when a song starts.
  let pv = { lines: {}, ids: [], signoff: '', spoken: new Set(), last: null };
  if (!NATIVE) setInterval(() => {
    const t = current(); if (!T.onAir || !t || !P.playing || P.position < 0.3) return;
    if (t.id === pv.last) return;
    const prev = pv.last; pv.last = t.id;
    if (pv.ids.includes(t.id)) { if (!pv.spoken.has(t.id)) { pv.spoken.add(t.id); if (pv.lines[t.id]) say(pv.lines[t.id]); state({ spoken: [...pv.spoken] }); } }
    else if (prev && prev === pv.ids[pv.ids.length - 1]) { state({ onAir: false }); say(pv.signoff); }
  }, 400);

  // ---------------------------------------------------------------- broadcast
  const savePlan = () => { try { localStorage.setItem('tarsPlan', JSON.stringify(plan)); } catch { /* fine */ } };
  function go(p, lines, signoff) {
    const tracks = p.legs.flatMap(l => l.items.map(x => x.t));
    if (P.shuffle) send('shuffle');   // the legs play in order
    if (NATIVE) send('tarsStart', { tracks, lines, signoff });
    else { pv = { lines, ids: tracks.map(t => t.id), signoff, spoken: new Set(), last: null }; state({ onAir: true, spoken: [] }); play(tracks, 0); }
    plan = p; savePlan();
  }
  async function startBroadcast() {
    if (planning) return;
    planning = true; draw();
    try {
      const p = await call('tarsPlan');
      const tracks = p.legs.flatMap(l => l.items.map(x => x.t));
      if (tracks.length < 3) { plan = null; say(pick(L.empty)); return; }
      const { lines, signoff } = writeLines(p);
      log.length = 0;
      go(p, lines, signoff);
    } catch (e) { toast(e.message || 'MARS couldn\'t plan a broadcast.'); }
    finally { planning = false; draw(); }
  }
  function endBroadcast() {
    const bye = line(pick(L.ended), quip(L.endedQuip, 0.8));
    if (NATIVE) send('tarsEnd', { say: bye });
    else { state({ onAir: false }); say(bye); }
  }
  function reword() {
    if (!plan || !T.onAir) return;
    const { lines, signoff } = writeLines(plan);
    if (NATIVE) send('tarsUpdate', { lines, signoff });
    else { for (const id of Object.keys(lines)) if (!pv.spoken.has(id)) pv.lines[id] = lines[id]; pv.signoff = signoff; }
  }
  try { plan = JSON.parse(localStorage.getItem('tarsPlan') || 'null'); } catch { plan = null; }

  // where we are in the plan: the leg and item of the song that's playing
  const onAirNow = () => !!(T.onAir && plan && current() && plan.legs.some(l => l.items.some(x => x.t.id === current().id)));
  function where() {
    const c = current(); if (!plan || !c) return { li: -1, ii: -1 };
    for (let li = 0; li < plan.legs.length; li++) { const ii = plan.legs[li].items.findIndex(x => x.t.id === c.id); if (ii >= 0) return { li, ii, leg: plan.legs[li], item: plan.legs[li].items[ii] }; }
    return { li: -1, ii: -1 };
  }

  // Steering: jump to the next leg, or replace what's left with a new leg (then the legs you hadn't reached yet).
  const STEER = [['Switch it up\nNext leg, new direction', 'switch'], ['More like this\nStay close to this song', 'more'], ['Something new\nArtists you\'ve never played', 'new'], ['Deep cuts\nSaved, never played', 'deep'], ['Throwback\nOld favourites', 'home']];
  const STEER_NAMES = { more: 'More like this', new: 'Something new', deep: 'Deep cuts', home: 'Throwback' };
  async function steer(kind) {
    if (!kind || planning) return;
    if (!T.onAir || !plan) { if (kind === 'switch') return startBroadcast(); }
    const w = where(), c = current();
    if (kind === 'switch') {
      const next = plan && w.li >= 0 && plan.legs[w.li + 1];
      if (next && next.items[0]) {
        const idx = P.queue.findIndex(t => t.id === next.items[0].t.id);
        if (idx >= 0) { buzz('rigid'); say(pick(L.steer.switch)); setTimeout(() => send('jump', { index: idx }), 1400); return; }
      }
      kind = 'new';
    }
    planning = true; draw(); buzz('rigid');
    try {
      const items = await call('marsLeg', kind, c ? slimT(c) : null, plan ? plan.legs.flatMap(l => l.items.map(x => x.t.id)) : []);
      if (!items || !items.length) { say(pick(L.steer.none)); return; }
      const rest = plan && w.li >= 0 ? plan.legs.slice(w.li + 1).map(l => ({ ...l })) : [];
      const leg = { key: kind, name: STEER_NAMES[kind], note: kind === 'more' ? `Like ${c ? c.title : 'this'}` : (STEER.find(s => s[1] === kind) || ['', ''])[0].split('\n')[1], items };
      const p = { legs: [leg, ...rest], facts: plan ? plan.facts : {}, steered: '' };
      p.steered = fill(pick(L.steer[kind]), { title: c ? c.title : 'that', next: items[0].t.title, ago: items[0].ago || 'a lot of' });
      const { lines, signoff } = writeLines(p);
      go(p, lines, signoff);
    } catch (e) { toast(e.message || 'MARS couldn\'t change course.'); }
    finally { planning = false; draw(); }
  }
  const slimT = t => ({ id: t.id, title: t.title, artists: t.artists, album: t.album, duration: t.duration, art: t.art });
  function openSteer() {
    if (!T.onAir) { open(); return; }
    sheet(`<div class="mars-sh"><b>Steer MARS</b><small>// he'll say a line and change course</small></div>`, STEER, k => steer(k), 'mars-steer');
  }

  // ---------------------------------------------------------------- his page: the robot, and the broadcast inside his monitor
  let el = null, zoomed = false;
  const monRect = w => { const k = w / ART.W, [x, y, mw, mh] = ART.mon; return { x: x * k, y: y * k, w: mw * k, h: mh * k }; };
  const cells = v => `<span class="cells">${Array.from({ length: 10 }, (_, i) => `<i class="${v >= (i + 1) * 10 ? 'on' : v > i * 10 ? 'half' : ''}"></i>`).join('')}</span>`;
  const wave = n => `<span class="mw ${T.speaking ? 'live' : ''}">${'<i></i>'.repeat(n)}</span>`;
  function monHtml() {
    const w = where();
    const status = planning ? 'PLANNING' : T.speaking ? 'TRANSMITTING' : T.onAir ? 'ON AIR' : 'STANDING BY';
    return `<span class="mm-h"><b>MARS://</b><i class="${T.onAir ? 'on' : ''}"></i></span>${wave(14)}
      <span class="mm-f">${esc(T.onAir && w.leg ? `LEG ${w.li + 1} · ${w.leg.name.toUpperCase()}` : status === 'STANDING BY' ? 'TAP TO TUNE IN' : status)}</span>`;
  }
  function open() {
    if (!el) {
      el = document.createElement('section');
      el.id = 'tars'; el.setAttribute('aria-label', 'MARS');
      document.body.appendChild(el);
      el.addEventListener('click', onClick);
      el.addEventListener('pointerdown', onDown);
    }
    el.hidden = false;
    draw();
    // 4.9.1: straight into his monitor (no robot page in between); the beeps play only while it's open
    const z = el.querySelector('.m-zoom');
    zoomed = true; el.classList.add('zooming', 'zoomed'); z.style.clipPath = ''; z.hidden = false; drawZoom();
    if (NATIVE) send('tarsEar', { on: true });
    requestAnimationFrame(() => { el.classList.add('open'); drawCaption(); });
  }
  function close() {
    if (!el) return;
    el.classList.remove('open'); drawCaption();
    if (NATIVE) send('tarsEar', { on: false });
    setTimeout(() => { if (!el.classList.contains('open')) { el.hidden = true; zoomOut(true); } }, 260);
  }

  function zoomIn() {
    if (!el) open();
    const art = el.querySelector('.m-art'), z = el.querySelector('.m-zoom'); if (!art || !z) return;
    const r = art.getBoundingClientRect(), m = monRect(r.width);
    const s = innerWidth / m.w, cx = r.left + m.x + m.w / 2, cy = r.top + m.y + m.h / 2;
    art.style.transformOrigin = `${m.x + m.w / 2}px ${m.y + m.h / 2}px`;
    art.style.transform = `translate(${innerWidth / 2 - cx}px, ${innerHeight / 2 - cy}px) scale(${s})`;
    el.classList.add('zooming');
    const band = Math.max(0, (innerHeight - m.h * s) / 2);
    z.style.clipPath = `inset(${band}px 0 ${band}px 0)`;
    zoomed = true; buzz('soft');
    setTimeout(() => { el.classList.add('zoomed'); z.hidden = false; drawZoom(); requestAnimationFrame(() => requestAnimationFrame(() => { z.style.clipPath = 'inset(0 0 0 0)'; })); }, 380);
  }
  function zoomOut(instant) {
    if (!el) return;
    const art = el.querySelector('.m-art'), z = el.querySelector('.m-zoom');
    zoomed = false; el.classList.remove('zoomed');
    if (z) z.hidden = true;
    if (art) { if (instant) art.style.transition = 'none'; art.style.transform = ''; if (instant) requestAnimationFrame(() => { art.style.transition = ''; }); }
    el.classList.remove('zooming');
  }

  function draw() {
    drawHeads(); drawCaption(); decorate();
    if (!el || el.hidden) return;
    if (dragging) { const r = el.querySelector(`[data-set="${dragging}"]`); if (r) { r.querySelector('.cells').outerHTML = cells(S[dragging]); r.querySelector('.m-v').textContent = `${S[dragging]}%`; r.setAttribute('aria-valuenow', S[dragging]); } return; }
    if (!el.querySelector('.m-robot')) {
      el.innerHTML = `<div class="t-top"><button class="icon-btn" data-close aria-label="Close">${icon('down')}</button><span class="kicker">MARS · Broadcast</span><span style="width:42px"></span></div>
        <div class="m-robot"><div class="m-stage"><div class="m-art"><div class="m-svg"></div><button class="m-mon" data-zoom aria-label="Open his monitor"></button></div></div>
          <p class="m-hint"><span class="hand">tap his screen to tune in</span><small></small></p><div class="m-acts"></div></div>
        <div class="m-zoom" hidden></div>`;
    }
    const svgKey = T.onAir ? 'talk' : 'stand';
    const sv = el.querySelector('.m-svg');
    if (sv.dataset.k !== svgKey) { sv.dataset.k = svgKey; sv.innerHTML = svgKey === 'talk' ? ART.talk[0] : ART.stand; }
    const art = el.querySelector('.m-art'), mon = el.querySelector('.m-mon'), m = monRect(art.clientWidth || 300);
    mon.style.cssText = `left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px`;
    mon.innerHTML = monHtml();
    el.querySelector('.m-hint small').textContent = T.onAir ? 'He\'s on air. Tap his screen for the broadcast.' : 'About an hour of your music in four legs: favourites, new finds, forgotten saves and throwbacks. MARS types a line between legs, with beeps.';
    el.querySelector('.m-acts').innerHTML = T.onAir
      ? `<button class="btn primary" data-steer>${icon('shuffle')} Switch it up</button><button class="btn" data-end>${icon('close')} End</button>`
      : `<button class="btn primary" data-start ${planning ? 'disabled' : ''}>${icon('play')} ${planning ? 'Planning…' : 'Start a broadcast'}</button>`;
    if (zoomed) drawZoom();
    tick();
  }

  function drawZoom() {
    const z = el && el.querySelector('.m-zoom'); if (!z || z.hidden) return;
    const scroll = z.querySelector('.mz-scr'), top = scroll ? scroll.scrollTop : 0;
    const legs = plan ? plan.legs : [], w = where(), c = current(), spoken = new Set(T.spoken || []);
    const live = T.onAir && w.li >= 0;
    const status = planning ? 'PLANNING' : T.speaking ? 'TRANSMITTING' : T.onAir ? 'ON AIR' : 'STANDING BY';
    const past = log.slice(-3, T.speaking ? -1 : undefined).slice(-2);
    const nowText = T.speaking ? '' : (live ? '' : 'ready when you are.');
    const next = live ? legs.slice(w.li).flatMap((l, k) => l.items.slice(k === 0 ? w.ii + 1 : 0).map(x => ({ x, leg: l }))).slice(0, 3) : [];
    z.innerHTML = `<div class="mz-bez"><button data-close aria-label="Close">${icon('down')}</button><span>MARS · OR-001</span></div>
      <div class="mz-scr">
        <div class="mz-hd"><b>MARS://BROADCAST</b><span class="${T.onAir ? 'on' : ''}"><i></i>${status}</span></div>
        ${wave(26)}
        <div class="mz-log">${past.map(t => `<span class="ln dim">// ${esc(t)}</span>`).join('')}<span class="ln"><span class="p">&gt;</span> ${T.speaking ? '<span data-mars-type></span>' : esc(nowText)}<span class="cur"></span></span></div>
        ${live ? `<div class="mz-np"><small>NOW PLAYING · LEG ${w.li + 1} OF ${legs.length} · ${esc(w.leg.name.toUpperCase())}</small><b>${esc(c.title)}</b><small>${esc(artistLine(c))}</small>
            ${w.item && w.item.why ? `<em><span class="p">&gt;</span> ${esc(why(w.item))}</em>` : ''}<div class="mz-prog" data-prog></div></div>
          <div class="mz-ctl"><button data-cmd2="previous" aria-label="Previous">${icon('prev')}</button><button class="big" data-cmd2="toggle">${icon(P.playing ? 'pause' : 'play')} ${P.playing ? 'PAUSE' : 'PLAY'}</button><button data-cmd2="next" aria-label="Skip">${icon('next')}</button></div>
          <div class="mz-steer">${STEER.map(([l, k], i) => `<button data-steer-k="${k}" class="${i ? '' : 'wide'}">${esc(l.split('\n')[0])}<small>${esc(l.split('\n')[1])}</small></button>`).join('')}</div>
          <div class="mz-legs">${legs.map((l, li) => `<span class="${li < w.li ? 'done' : li === w.li ? 'now' : ''}">0${li + 1} ${esc(l.name.toUpperCase())}${li < w.li ? ' ✓' : li === w.li ? ' ◉' : ''} <small>${esc(l.note || '')}</small></span>`).join('')}</div>
          ${next.length ? `<div class="mz-next"><small>UP NEXT</small>${next.map(({ x }) => `<span>› ${esc(x.t.title)} · ${esc(artistOf(x.t))}<em>${esc(why(x))}</em></span>`).join('')}</div>` : ''}`
        : `<div class="mz-go"><button class="btn primary" data-start ${planning ? 'disabled' : ''}>${icon('play')} ${planning ? 'Planning…' : 'Start a broadcast'}</button></div>`}
        <div class="mz-set">
          ${[['humour', 'HUMOUR'], ['honesty', 'HONESTY']].map(([k, l]) => `<div class="m-row" data-set="${k}" role="slider" tabindex="0" aria-label="${l === 'HUMOUR' ? 'Humour' : 'Honesty'}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${S[k]}"><span class="m-l">${l}</span>${cells(S[k])}<span class="m-v">${S[k]}%</span></div>`).join('')}
          <div class="mz-talk"><span class="m-l">HE TALKS</span><span class="seg">${[['song', 'EVERY SONG'], ['leg', 'EVERY LEG'], ['rare', 'RARELY']].map(([k, l]) => `<button data-talk="${k}" class="${S.talk === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>
        </div>
        ${T.onAir ? '<div class="mz-end"><button class="btn" data-end>' + icon('close') + ' End broadcast</button></div>' : ''}
      </div>`;
    const s2 = z.querySelector('.mz-scr'); if (s2) s2.scrollTop = top;
    progress(); tick();
  }
  function progress() {
    const e = el && el.querySelector('[data-prog]'); if (!e) return;
    const f = P.duration ? Math.max(0, Math.min(1, P.position / P.duration)) : 0, n = Math.round(f * 16);
    e.textContent = `[${'■'.repeat(n)}${'□'.repeat(16 - n)}] ${clock(P.position)} / ${clock(P.duration)}`;
  }

  function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) close();
    else if (b.hasAttribute('data-zoom')) zoomIn();
    else if (b.hasAttribute('data-back')) zoomOut();
    else if (b.hasAttribute('data-start')) startBroadcast();
    else if (b.hasAttribute('data-end')) endBroadcast();
    else if (b.hasAttribute('data-steer')) openSteer();
    else if (b.dataset.steerK) steer(b.dataset.steerK);
    else if (b.dataset.cmd2) { buzz('light'); send(b.dataset.cmd2); setTimeout(draw, 250); }
    else if (b.dataset.talk) { S.talk = b.dataset.talk; saveS(); buzz('selection'); say(pick(L.talkAck[S.talk])); reword(); draw(); }
  }

  // drag (or tap) along a settings row: 0-100 in steps of 5; he answers when you let go
  let dragging = null;
  function onDown(e) {
    const row = e.target.closest('[data-set]'); if (!row) return;
    e.preventDefault();
    const k = row.dataset.set;
    const at = x => { const r = row.querySelector('.cells').getBoundingClientRect(); return Math.max(0, Math.min(100, Math.round(((x - r.left) / r.width) * 20) * 5)); };
    const before = S[k];
    dragging = k; row.classList.add('on'); row.setPointerCapture(e.pointerId);
    const move = ev => { const v = at(ev.clientX); if (v !== S[k]) { S[k] = v; if (NATIVE) send('haptic'); draw(); } };
    const up = () => {
      row.removeEventListener('pointermove', move); row.removeEventListener('pointerup', up); row.removeEventListener('pointercancel', up);
      dragging = null; saveS();
      if (S[k] !== before) { say(ack(k === 'humour' ? L.humourAck : L.honestyAck, S[k])); reword(); }
      draw();
    };
    move(e);
    row.addEventListener('pointermove', move); row.addEventListener('pointerup', up); row.addEventListener('pointercancel', up);
  }
  document.addEventListener('keydown', e => {
    const row = e.target.closest && e.target.closest('#tars [data-set]'); if (!row) return;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0; if (!d) return;
    const k = row.dataset.set; S[k] = Math.max(0, Math.min(100, S[k] + d)); saveS(); draw(); e.preventDefault();
  });

  // ---------------------------------------------------------------- Home: header button and card; the pop-up line
  function drawHeads() {
    const key = T.speaking || T.onAir ? 'miniTalk' : 'mini';
    document.querySelectorAll('[data-tars-open].tars-head').forEach(b => {
      if (b.dataset.k !== key) { b.dataset.k = key; b.innerHTML = ART[key]; }
      b.classList.toggle('on-air', !!T.onAir); b.classList.toggle('talking', !!T.speaking); b.classList.toggle('thinking', planning);
    });
    document.querySelectorAll('#mars-card').forEach(drawCard);
  }
  window.tarsHead = () => `<button class="tars-head" data-tars-open aria-label="MARS">${ART.mini}</button>`;
  window.marsCard = () => '<div id="mars-card"></div>';
  function drawCard(c) {
    const w = where(), on = onAirNow(), legs = plan ? plan.legs : [];
    const k = `${on}|${w.li}|${planning}|${legs.length}`;
    if (c.dataset.k === k) return; c.dataset.k = k;
    c.className = `mcard ${on ? 'on' : ''}`;
    c.innerHTML = `<button class="fig" data-mars-open aria-label="Open MARS">${on ? ART.talk[0] : ART.stand}</button>
      ${on ? `<div class="k"><i></i>ON AIR · LEG ${w.li + 1} OF ${legs.length}</div><h3>MARS</h3><div class="mc-legs">${legs.map((l, li) => `<i class="${li < w.li ? 'd' : li === w.li ? 'n' : ''}"></i>`).join('')}</div><small class="mc-leg">${esc(w.leg.name.toUpperCase())} · ${esc((w.leg.note || '').toUpperCase())}</small>
            <div class="row"><button class="go" data-mars-steer>${icon('shuffle')} Switch it up</button><button class="ghost" data-mars-open>Open</button></div>`
          : `<span class="stk">new</span><div class="k">YOUR AI DJ</div><h3>MARS</h3><p>An hour of your music: favourites, new finds, forgotten saves, throwbacks.</p><div class="row"><button class="go" data-mars-start ${planning ? 'disabled' : ''}>${icon('play')} ${planning ? 'Planning…' : 'Tune in'}</button></div>`}`;
  }
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-mars-start], [data-mars-steer], [data-mars-open], [data-tars-open], #mars-pop, .m-switch');
    if (!t) return;
    e.stopPropagation(); e.preventDefault();
    if (t.matches('[data-mars-start]')) { startBroadcast(); }
    else if (t.matches('[data-mars-steer], .m-switch')) openSteer();
    else if (t.matches('#mars-pop')) open();
    else open();
  }, true);

  // his line over any screen while his page is closed (or not zoomed in): code-style, typing, tap to open his monitor
  let cap = null, capSeq = -1;
  function drawCaption() {
    if (!cap) { cap = document.createElement('button'); cap.id = 'mars-pop'; cap.hidden = true; document.body.appendChild(cap); }
    const show = T.speaking && T.text && !(el && el.classList.contains('open') && zoomed);
    cap.hidden = !show;
    if (show && capSeq !== T.seq) { capSeq = T.seq; cap.innerHTML = `<span class="mp-fig" aria-hidden="true">${ART.mini}</span><span class="mp-t"><b>MARS</b><span data-mars-type></span></span>`; tick(); }
  }

  // ---------------------------------------------------------------- MARS mode: the bottom bar and Now Playing in lime
  function decorate() {
    const on = onAirNow(), w = on ? where() : null, legs = plan ? plan.legs : [];
    document.documentElement.classList.toggle('mars-on', on);
    const pill = document.getElementById('pill'), mini = document.getElementById('mini');
    if (pill) {
      pill.classList.toggle('mars', on);
      let segs = pill.querySelector('.m-segs');
      if (on) {
        const html = legs.map((l, li) => `<i class="${li < w.li ? 'd' : li === w.li ? 'n' : ''}" style="${li === w.li ? `--f:${Math.round(((w.ii + (P.duration ? P.position / P.duration : 0)) / Math.max(1, w.leg.items.length)) * 100)}%` : ''}"></i>`).join('');
        if (!segs) { pill.insertAdjacentHTML('beforeend', '<div class="m-segs" aria-hidden="true"></div>'); segs = pill.querySelector('.m-segs'); }
        if (segs.innerHTML !== html) segs.innerHTML = html;
      } else if (segs) segs.remove();
    }
    if (mini) {
      const meta = mini.querySelector('.meta');
      let sub = meta && meta.querySelector('.m-sub');
      if (on && meta) {
        const tx = `MARS · LEG ${w.li + 1} · ${w.leg.name.toUpperCase()}`;
        if (!sub) { meta.insertAdjacentHTML('beforeend', '<span class="m-sub"></span>'); sub = meta.querySelector('.m-sub'); }
        if (sub.textContent !== tx) sub.textContent = tx;
        if (pill && !pill.querySelector('.m-badge')) pill.insertAdjacentHTML('beforeend', '<i class="m-badge" aria-hidden="true"></i>');
      } else { if (sub) sub.remove(); const b = pill && pill.querySelector('.m-badge'); if (b) b.remove(); }
    }
    const pl = document.getElementById('player');
    if (pl && pl.dataset.built) {
      pl.classList.toggle('mars', on);
      const q = s => pl.querySelector(s);
      const put = (cls, where, ref, html) => { let e = q('.' + cls); if (!e) { const r = q(ref); if (!r) return null; r.insertAdjacentHTML(where, `<div class="${cls}"></div>`); e = q('.' + cls); } if (e.innerHTML !== html) e.innerHTML = html; return e; };
      if (on) {
        put('m-label', 'afterbegin', '.np-label', `<small>MARS BROADCAST</small><b>Leg ${w.li + 1} of ${legs.length} · ${esc(w.leg.name)}</b>`);
        put('m-why', 'afterend', '.np-info', w.item && w.item.why ? `<span class="p">&gt;</span> ${esc(why(w.item))}` : '');
        put('m-lbar', 'beforebegin', '.np-seekwrap', legs.map((l, li) => `<span class="${li < w.li ? 'd' : li === w.li ? 'n' : ''}">${esc(l.name.toUpperCase())}</span>`).join(''));
        if (!q('.m-switch')) { const v = q('.np-views'); if (v) v.insertAdjacentHTML('afterbegin', `<button class="m-switch" aria-label="Steer MARS">${ART.mini}</button>`); }
      } else pl.querySelectorAll('.m-label, .m-why, .m-lbar, .m-switch').forEach(e => e.remove());
    }
  }

  function state(patch) {
    const wasText = T.speaking ? T.text : '', wasSeq = T.seq;
    T = { ...T, ...patch };
    if (T.speaking && T.text && (T.text !== wasText || T.seq !== wasSeq)) {
      lastLine = T.text; if (log[log.length - 1] !== T.text) log.push(T.text); if (log.length > 20) log.shift();
      startTyping(T.text);
    }
    draw();
  }
  window.orbitTars = s => state(s || {});
  // the page follows the song that's playing; MARS mode follows the bar and the player as they redraw
  let lastCur = null;
  setInterval(() => {
    const c = current(), id = c && c.id;
    if (id !== lastCur) { lastCur = id; if (el && !el.hidden && !dragging) draw(); else { drawHeads(); decorate(); } }
    else { decorate(); if (zoomed) progress(); }
  }, 600);
  window.tarsOpen = open;
  window.tarsSync = () => { drawHeads(); decorate(); };
  window.marsSteer = openSteer;
  window.tarsPreviewLines = (h, o) => { if (h != null) S.humour = h; if (o != null) S.honesty = o; return plan && writeLines(plan); };
})();
