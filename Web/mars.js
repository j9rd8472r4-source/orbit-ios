'use strict';
// MARS (Orbit 4.9): Orbit's AI DJ. An hour of your own music in four legs, like a radio DJ who knows your library.
//  - the plan comes from your own listening (local.js tarsPlan / marsLeg): every pick has a real reason
//  - he doesn't speak: his lines type out in code style (on his chest monitor and as a pop-up over any screen) to robot
//    blips, a chirp up at the start and a boop at the end (Tars.swift makes the sound, so it works with the phone locked)
//  - two settings shape his lines: humour and honesty (0-100, steps of 5), plus how often he talks
//  - steer him any time: switch it up (next leg), more like this, something new, deep cuts, throwback
// His body (mars-art.js) is a thick graphite slab with a standard monitor on his chest; it lives on Home (the header
// button and the card). Any way in opens straight onto his monitor: his page, where the broadcast lives.
// 4.9.1: he only beeps while his page is open; elsewhere his lines pop up silently in an Orbit banner. While he's on
// air ("MARS mode") the marks are quiet ones in Orbit's own controls.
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

  // His voice (4.9.2): sarcastic and edgy. Dry, smug, roasts your listening habits, never cruel, never crude, and
  // never invents a fact: every number and reason comes from your own library.
  const L = {
    open: {
      late: ['Oh good, you\'re awake. Bold choice. Let\'s make it worth it.', 'It\'s late. Normal people are asleep. You have me.'],
      morning: ['Morning. I\'ve been up for hours. I don\'t sleep, so that\'s not a flex, just a fact.', 'Morning. Coffee\'s your job. Music\'s mine.'],
      afternoon: ['Afternoon. Let\'s rescue whatever\'s left of your day.', 'Afternoon. You look like you need this. I can\'t see you. I just know.'],
      evening: ['Evening. Put the phone down. Ironic, I know.', 'Evening. Let\'s pretend today went great.'],
    },
    brief: ['{minutes} minutes, {legCount} legs: {legNames}. Don\'t question the order.', 'Here\'s the plan. {minutes} minutes, {legCount} legs: {legNames}. Zero filler. You\'re welcome in advance.'],
    briefFirst: ['First up, {title}.', 'Opening with {title}, by {artist}.'],
    observe: {
      low: ['Your library\'s fine. Suspiciously fine.', 'Decent taste. I\'ll allow it.'],
      mid: ['{topArtist} is your most played. Shocking. Truly.', '{weekPlays} plays this week. I counted. Of course I counted.'],
      high: ['{topArtist}: {topArtistPlays} plays. That\'s not a favourite, that\'s a dependency.', '{weekTopCount} plays of {weekTopTitle} this week. Are you okay?', 'You play the same twelve songs on loop. This is an intervention.'],
    },
    quipBrief: {
      mid: ['Sit back. Touch nothing.', 'Relax. I\'m better at this than you.'],
      high: ['I ran the numbers. The numbers say I\'m a genius.', 'If it goes wrong, blame the algorithm. Spoiler: I am the algorithm.', 'Hands off the skip button. I can see you hovering.'],
    },
    explore: ['Leg {no}. Explore. {count} {artists} you\'ve never played{seedPart}.', 'Leg {no}. Leaving your comfort zone: {count} {artists} that {are} new to you{seedPart}.'],
    exploreHonest: {
      low: ['You\'ll like them. Probably.', 'They\'ll fit right in.'],
      mid: ['Give each one a full minute. I know that\'s hard for you.', 'One of these will stick. Try to act surprised.'],
      high: ['You\'ll skip at least one. I\'m keeping score.', 'Not all of them will land. Neither did your last three playlists.'],
    },
    quipExplore: {
      mid: ['Consider it a controlled experiment. You\'re the rat.', 'New music. Try not to panic.'],
      high: ['New artists incoming. Your comfort zone has been notified.', 'I\'d say brace yourself, but these are pretty chill. Unlike you.', 'Exploring. Mostly so you stop playing the same album.'],
    },
    deep: ['Leg {no}. Deep. Songs you saved and never played. Starting with {title}.', 'Leg {no}. The graveyard of good intentions: things you saved and ghosted. First, {title}.'],
    deepHonest: {
      low: ['You saved these for a reason. Allegedly.', 'You do have a good eye for saving things.'],
      mid: ['{why}.', 'You saved it. Now you actually have to listen to it.'],
      high: ['{why}. Saving a song isn\'t listening to it. Common mistake.', '{why}. It\'s been waiting. Patiently. Unlike me.'],
    },
    quipDeep: { mid: ['Clearing your backlog. Someone had to.', 'Dusting off the archive. It\'s mostly dust.'], high: ['Opening the time capsule. No refunds.', 'Archive retrieval. I\'m extremely good at retrieval. You\'re extremely good at forgetting.'] },
    home: ['Leg {no}. Home. Songs you used to play to death. {title}, last played {ago} days ago.', 'Final leg. Home. Old favourites, starting with {title}. Abandoned {ago} days ago.'],
    quipHome: { mid: ['Welcome back. It missed you. I didn\'t.', 'Some things are worth coming back to.'], high: ['Nostalgia. Cheaper than therapy.', 'Bringing you home. Try not to cry on the screen.'] },
    spot: {
      low: ['{title}. A classic. Fine.', '{title}. Great choice. Yours, technically.'],
      mid: ['{title}. One of your most played. As if you didn\'t know.', '{title}. {n} plays and counting.'],
      high: ['{title}. {n} plays. At this point it\'s a personality trait.', '{title}. {n} plays. I know every word and I don\'t even have a mouth.'],
    },
    song: ['{title}, {artist}. {why}.', 'Now: {title}. {why}.', '{title}. {why}. Don\'t skip it.'],
    signoff: ['That\'s the broadcast. {minutes} minutes{newPart}. You can go back to your own picks. Good luck.', 'Broadcast complete{newPart}. The music keeps going. My genius doesn\'t, for now.'],
    signoffHonest: { low: ['Great listening.', 'You did great. Mostly.'], mid: ['Not bad. I logged every skip.', 'Solid hour. You\'re welcome.'], high: ['You skipped the new stuff. I saw that. I see everything.', 'Your skips have been logged and will be used against you.'] },
    quipSign: { mid: ['MARS, standing by.'], high: ['MARS, standing by. Not like I can sit.', 'Standing by. It\'s what I do. I\'m incredible at it.'] },
    ended: ['Ending the broadcast. Fine. The music stays.', 'Broadcast over. The queue\'s all yours. Try not to ruin it.'],
    endedQuip: { mid: ['Standing by.'], high: ['I\'ll be right here. Where else would I go.', 'Cool. Back to being a very handsome rectangle.'] },
    empty: ['I can\'t DJ an empty library. Play some songs, like a few, then come back.'],
    offline: ['Leg {no}. Couldn\'t reach the catalogue, so no new artists. Here\'s stuff you saved and ignored instead.'],
    steer: {
      switch: ['Switching it up. Keep up.', 'New direction. You\'ll thank me. Eventually.'],
      more: ['More like {title}. Predictable, but fine. Here\'s {next}.', 'You liked that? Shocking. {next}, coming up.'],
      new: ['Something new, off the back of {title}. Starting with {next}. Be brave.', 'Fresh names, hand picked, by me, obviously. First, {next}.'],
      deep: ['Deep cuts. Songs you saved and ghosted. {next} first.', 'Raiding your saves. {next}. You kept it for a reason. Probably.'],
      home: ['Throwback. {next}, last played {ago} days ago. Rude.', 'Taking you back. {next}. Try to act cool.'],
      none: ['Got nothing new for that. Even I have limits. Carrying on.'],
    },
    humourAck: {
      0: ['Humour off. Facts only. Boring, but fine.'], low: ['Humour {v}. Dry, and rare.', 'Humour {v}. I\'ll hold back. It\'ll hurt.'],
      mid: ['Humour {v}. I\'ll pick my moments.', 'Humour {v}. Occasional sarcasm, carefully placed.'], high: ['Humour {v}. Bad news for your ego.', 'Humour {v}. Finally. I\'ve been holding back.'],
      100: ['Maximum humour. Nothing is safe. Least of all your playlists.', 'Humour all the way up. You did this to yourself.'],
    },
    honestyAck: {
      0: ['Honesty off. Everything you play is wonderful. Sure.'], low: ['Honesty {v}. I\'ll be very diplomatic. Painfully.', 'Honesty {v}. I\'ll sand the edges off.'],
      mid: ['Honesty {v}. Tactful, mostly.', 'Honesty {v}. I\'ll tell you, gently.'], high: ['Honesty {v}. I\'ll tell you what your listening says about you. It\'s not great.', 'Honesty {v}. Cushions removed.'],
      100: ['Full honesty. You might not survive this.', 'Honesty all the way up. Brace yourself.'],
    },
    talkAck: { song: ['Every song? Bold. You asked for it.'], leg: ['Once a leg. Quality over quantity.'], rare: ['Fine. I\'ll let the music talk. It\'s not as funny as me.'] },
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
    if (isOpen()) previewBlips(text);   // like the app: beeps only on his page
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
    sheet(`<div class="mars-sh"><b>Steer MARS</b><small>He'll say a line and change course</small></div>`, STEER, k => steer(k), 'mars-steer');
  }

  // ---------------------------------------------------------------- his page: the whole screen is his monitor
  // The header button, the Home card and his pop-up all open straight onto his monitor. Everything on it is his
  // terminal: his lines, what's playing, the controls, steering, the legs and his settings are all keys on his screen,
  // so using it is talking to him. It fits one screen, no scrolling. He only beeps while it's open.
  let el = null;
  const isOpen = () => !!(el && el.classList.contains('open'));
  const wave = n => `<span class="mw ${T.speaking ? 'live' : ''}">${'<i></i>'.repeat(n)}</span>`;
  const cells = v => `<span class="cells">${Array.from({ length: 10 }, (_, i) => `<i class="${v >= (i + 1) * 10 ? 'on' : v > i * 10 ? 'half' : ''}"></i>`).join('')}</span>`;
  const STEER_KEYS = [['switch', 'SWITCH IT UP', 'next leg'], ['more', 'MORE LIKE THIS', ''], ['new', 'SOMETHING NEW', ''], ['deep', 'DEEP CUTS', ''], ['home', 'THROWBACK', '']];
  function beeps(on) { if (NATIVE) send('tarsBeeps', { on }); }
  // off the moment his screen isn't visible (app in the background, phone locked); back on when you return to it
  document.addEventListener('visibilitychange', () => beeps(!document.hidden && isOpen()));
  function open() {
    if (!el) {
      el = document.createElement('section');
      el.id = 'tars'; el.setAttribute('aria-label', 'MARS');
      document.body.appendChild(el);
      el.addEventListener('click', onClick);
      el.addEventListener('pointerdown', onDown);
    }
    el.hidden = false; built = '';
    draw(); beeps(true);
    requestAnimationFrame(() => { el.classList.add('open'); drawCaption(); });
    buzz('soft');
  }
  function close() {
    if (!el) return; el.classList.remove('open'); beeps(false); drawCaption();
    setTimeout(() => { if (!el.classList.contains('open')) el.hidden = true; }, 280);
  }

  let built = '';
  function draw() {
    drawHeads(); drawCaption(); decorate();
    if (!el || el.hidden) return;
    if (dragging) { const r = el.querySelector(`[data-set="${dragging}"]`); if (r) { r.querySelector('.cells').outerHTML = cells(S[dragging]); r.querySelector('.m-v').textContent = String(S[dragging]).padStart(3, '0'); r.setAttribute('aria-valuenow', S[dragging]); } return; }
    const legs = plan ? plan.legs : [], w = where(), c = current();
    const live = !!(T.onAir && w.li >= 0 && c);
    const status = planning ? 'PLANNING' : T.speaking ? 'TRANSMITTING' : T.onAir ? 'ON AIR' : 'STANDING BY';
    const key = JSON.stringify([live, w.li, w.ii, c && c.id, planning, T.onAir, P.playing, legs.length, S.talk, S.humour, S.honesty, log.length, log[log.length - 1], T.speaking, T.seq]);
    if (key === built) { tick(); return; }
    built = key;
    const past = log.slice(-4, T.speaking ? -1 : undefined).slice(-3);
    el.innerHTML = `<div class="mb-top"><button data-close aria-label="Close">${icon('down')}<span>EXIT</span></button><span class="mb-led ${T.onAir ? 'on' : ''}"></span><span>MARS · OR-001</span></div>
      <div class="ms ${live ? 'live' : ''}">
        <div class="mz-hd"><b>MARS://BROADCAST</b><span class="${T.onAir ? 'on' : ''}"><i></i>${status}</span></div>
        ${wave(30)}
        <div class="mz-log"><div>${past.map(t => `<span class="ln dim">// ${esc(t)}</span>`).join('')}<span class="ln"><span class="p">&gt;</span> ${T.speaking ? '<span data-mars-type></span>' : esc(live ? 'listening.' : planning ? 'planning your hour...' : 'ready when you are.')}<span class="cur"></span></span></div></div>
        ${live ? `<div class="ms-np"><small>NOW PLAYING · LEG ${w.li + 1}/${legs.length} · ${esc(w.leg.name.toUpperCase())}</small>
            <b>${esc(c.title)}</b><span>${esc(artistLine(c))}</span>${w.item && w.item.why ? `<em><span class="p">&gt;</span> ${esc(why(w.item))}</em>` : ''}
            <div class="ms-prog"><span class="bar"><i data-prog></i></span><span data-time></span></div></div>
          <div class="ms-ctl"><button data-cmd2="previous" aria-label="Previous">${icon('prev')}</button><button class="hot" data-cmd2="toggle">${icon(P.playing ? 'pause' : 'play')}${P.playing ? 'PAUSE' : 'PLAY'}</button><button data-cmd2="next" aria-label="Skip">${icon('next')}</button></div>
          <div class="ms-steer"><small>STEER &gt;</small>${STEER_KEYS.map(([k, l]) => `<button data-steer-k="${k}" class="${k === 'switch' ? 'hot' : ''}" ${planning ? 'disabled' : ''}>${l}</button>`).join('')}</div>
          <div class="ms-legs">${legs.map((l, li) => `<span class="${li < w.li ? 'd' : li === w.li ? 'n' : ''}" style="${li === w.li ? `--f:${Math.round(((w.ii + (P.duration ? P.position / P.duration : 0)) / Math.max(1, w.leg.items.length)) * 100)}%` : ''}"><i></i>${li + 1} ${esc(l.name.toUpperCase())}</span>`).join('')}</div>`
        : `<div class="ms-pitch"><p>&gt; about an hour of your music, four legs:<br>&nbsp; familiar · explore · deep · home</p>
            <button class="hot big" data-start ${planning ? 'disabled' : ''}>${icon('play')}${planning ? 'PLANNING...' : 'START A BROADCAST'}</button></div>`}
        <div class="ms-set">
          ${[['humour', 'HUMOUR'], ['honesty', 'HONESTY']].map(([k, l]) => `<div class="m-row" data-set="${k}" role="slider" tabindex="0" aria-label="${l}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${S[k]}"><span class="m-l">${l}</span>${cells(S[k])}<span class="m-v">${String(S[k]).padStart(3, '0')}</span></div>`).join('')}
          <div class="m-row talk"><span class="m-l">TALKS</span><span class="seg">${[['song', 'EVERY SONG'], ['leg', 'EVERY LEG'], ['rare', 'RARELY']].map(([k, l]) => `<button data-talk="${k}" class="${S.talk === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>
        </div>
      </div>
      <div class="mb-bot">${T.onAir ? `<button data-end>${icon('close')}<span>END BROADCAST</span></button>` : '<span>BEEPS ON WHILE THIS SCREEN IS OPEN</span>'}<span class="mb-grill"><i></i><i></i><i></i><i></i></span></div>`;
    progress(); tick();
  }
  function progress() {
    if (!el || el.hidden) return;
    const f = P.duration ? Math.max(0, Math.min(1, P.position / P.duration)) : 0;
    const b = el.querySelector('[data-prog]'); if (b) b.style.width = `${f * 100}%`;
    const t = el.querySelector('[data-time]'); if (t) t.textContent = `${clock(P.position)} / ${clock(P.duration)}`;
  }

  function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) close();
    else if (b.hasAttribute('data-start')) startBroadcast();
    else if (b.hasAttribute('data-end')) endBroadcast();
    else if (b.dataset.steerK) steer(b.dataset.steerK);
    else if (b.dataset.cmd2) { buzz('light'); send(b.dataset.cmd2); setTimeout(() => { built = ''; draw(); }, 250); }
    else if (b.dataset.talk) { S.talk = b.dataset.talk; saveS(); buzz('selection'); say(pick(L.talkAck[S.talk])); reword(); built = ''; draw(); }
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
      built = ''; draw();
    };
    move(e);
    row.addEventListener('pointermove', move); row.addEventListener('pointerup', up); row.addEventListener('pointercancel', up);
  }
  document.addEventListener('keydown', e => {
    const row = e.target.closest && e.target.closest('#tars [data-set]'); if (!row) return;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0; if (!d) return;
    const k = row.dataset.set; S[k] = Math.max(0, Math.min(100, S[k] + d)); saveS(); built = ''; draw(); e.preventDefault();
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
  // the card is a cousin of Home's "pick up where you left off" card: same shape, his lime, his figure on the right
  function drawCard(c) {
    const w = where(), on = onAirNow(), legs = plan ? plan.legs : [];
    const k = `${on}|${w.li}|${planning}|${legs.length}`;
    if (c.dataset.k === k) return; c.dataset.k = k;
    c.className = `hero-card mcard ${on ? 'on' : ''}`;
    c.setAttribute('data-mars-open', '');
    c.innerHTML = on
      ? `<span class="hand hc-k">mars is on air</span><b class="hc-t">${esc(w.leg.name)}</b>
         <div class="mc-legs">${legs.map((l, li) => `<i class="${li < w.li ? 'd' : li === w.li ? 'n' : ''}"></i>`).join('')}</div>
         <div class="hc-row"><button class="hc-play" data-mars-steer aria-label="Switch it up">${icon('swap')}</button><span class="hc-a">Leg ${w.li + 1} of ${legs.length}</span></div>
         <span class="fig">${ART.talk[0]}</span>`
      : `<span class="hand hc-k">your ai dj</span><b class="hc-t">MARS</b>
         <div class="hc-row"><button class="hc-play" data-mars-start aria-label="Tune in" ${planning ? 'disabled' : ''}>${icon('play')}</button><span class="hc-a">${planning ? 'Planning…' : 'Tune in'}</span></div>
         <span class="fig">${ART.stand}</span>`;
  }
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-mars-start], [data-mars-steer], [data-mars-open], [data-tars-open], #mars-pop, .m-switch');
    if (!t) return;
    e.stopPropagation(); e.preventDefault();
    if (t.matches('[data-mars-start]')) { startBroadcast(); }
    else if (t.matches('[data-mars-steer], .m-switch')) openSteer();
    else open();
  }, true);

  // his line over any screen while his page is closed: an Orbit banner (his face, his name, the line typing out),
  // silent; tap it to open his monitor
  let cap = null, capSeq = -1;
  function drawCaption() {
    if (!cap) { cap = document.createElement('button'); cap.id = 'mars-pop'; cap.hidden = true; document.body.appendChild(cap); }
    const show = T.speaking && T.text && !isOpen();
    cap.hidden = !show;
    if (show && capSeq !== T.seq) { capSeq = T.seq; cap.innerHTML = `<span class="mp-face">${ART.miniTalk}</span><span class="mp-tx"><b>MARS</b><span><span data-mars-type></span><span class="cur"></span></span></span>`; tick(); }
  }

  // ---------------------------------------------------------------- MARS mode: the bottom bar and Now Playing
  // Quiet marks in Orbit's own controls: the leg progress under the bar, "MARS · leg" in place of the artist, the
  // player's label says where it's playing from, and the shuffle button (legs play in order) becomes Steer.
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
        const tx = `MARS · ${w.leg.name}`;
        if (!sub) { meta.insertAdjacentHTML('beforeend', '<span class="m-sub"></span>'); sub = meta.querySelector('.m-sub'); }
        if (sub.textContent !== tx) sub.textContent = tx;
      } else if (sub) sub.remove();
    }
    const pl = document.getElementById('player');
    if (pl && pl.dataset.built) {
      pl.classList.toggle('mars', on);
      const q = s => pl.querySelector(s);
      const put = (cls, where, ref, html) => { let e = q('.' + cls); if (!e) { const r = q(ref); if (!r) return null; r.insertAdjacentHTML(where, `<div class="${cls}"></div>`); e = q('.' + cls); } if (e.innerHTML !== html) e.innerHTML = html; return e; };
      if (on) {
        put('m-label', 'afterbegin', '.np-label', `<small>Playing from MARS</small><b>Leg ${w.li + 1} of ${legs.length} · ${esc(w.leg.name)}</b>`);
        put('m-why', 'afterend', '.np-info', w.item && w.item.why ? esc(w.item.why) : '');
        if (!q('.m-switch')) { const sh = q('.np-shuffle'); if (sh) sh.insertAdjacentHTML('beforebegin', `<button class="m-switch" aria-label="Steer MARS">${icon('swap')}</button>`); }
      } else pl.querySelectorAll('.m-label, .m-why, .m-switch').forEach(e => e.remove());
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
    if (id !== lastCur) { lastCur = id; if (isOpen()) draw(); else { drawHeads(); decorate(); } }
    else { decorate(); if (isOpen()) { draw(); progress(); } }
  }, 600);
  window.tarsOpen = open;
  window.tarsSync = () => { drawHeads(); decorate(); };
  window.marsSteer = openSteer;
  window.tarsPreviewLines = (h, o) => { if (h != null) S.humour = h; if (o != null) S.honesty = o; return plan && writeLines(plan); };
})();
