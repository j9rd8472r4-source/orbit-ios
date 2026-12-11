'use strict';
// MARS (TARS in 4.8.0): Orbit's broadcast companion, its AI DJ. An hour of your music in four legs, with short spoken lines between them.
//  - the plan comes from your own listening (local.js tarsPlan): every pick has a real reason, shown in the console
//  - his lines are written here, from that plan and two settings only: humour and honesty (0-100, steps of 5).
//    Humour decides how often and how far he jokes; honesty how bluntly he states what your listening says. Neither
//    lets him invent facts: every number he says comes from the plan.
//  - 4.8.1: no voice. The app beeps each line (Tars.swift Beeper: over the opening of its song, music ducked, locked
//    too) while the page types it out as code. While he's on air the bar, the player and Home go lime (MARS mode).
//  - no microphone, no chat: you start a broadcast, tune him on his own display, end it. That's all.
// His body is an original design for Orbit: a stepped graphite monolith (a wide core between two hinged fins) with
// a working display in the core. Its poses (thinking, talking, on air) replace spinners.
(function () {
  const KEY = 'tars';
  const load = () => { try { return { humour: 75, honesty: 90, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { humour: 75, honesty: 90 }; } };
  let S = load();
  const saveS = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ } };

  // what the app last told us (Tars.swift push), plus the plan this page made
  let T = { onAir: false, speaking: false, text: '', spoken: [] };
  let plan = null, planning = false, lastLine = '';

  // ---------------------------------------------------------------- lines
  // Picks never repeat back to back. {n} style holes are filled from real facts only.
  const recentPicks = [];
  const pick = list => {
    const pool = list.filter(x => !recentPicks.includes(x));
    const p = (pool.length ? pool : list)[Math.floor(Math.random() * (pool.length ? pool : list).length)];
    recentPicks.push(p); if (recentPicks.length > 24) recentPicks.shift();
    return p;
  };
  const fill = (s, f) => s.replace(/\{(\w+)\}/g, (_, k) => (f[k] == null ? '' : String(f[k])));
  const lvl = v => (v < 35 ? 'low' : v < 70 ? 'mid' : 'high');
  const joke = (chance = 1) => Math.random() < (S.humour / 100) * 0.85 * chance;   // humour = how often
  const artistOf = t => ((t && t.artists) || []).map(a => a && a.name).filter(Boolean)[0] || 'someone';
  const words = n => (n === 1 ? 'one' : n === 2 ? 'two' : n === 3 ? 'three' : n === 4 ? 'four' : String(n));
  const daypart = h => (h < 5 ? 'late' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening');

  const L = {
    open: {
      late: ['It\'s late. I\'ll keep this efficient.', 'Late shift. Fine by me, I don\'t sleep.'],
      morning: ['Morning.', 'Good morning. Systems nominal.'],
      afternoon: ['Afternoon.', 'Good afternoon.'],
      evening: ['Evening.', 'Good evening.'],
    },
    brief: [
      'Broadcast is go. About {minutes} minutes, {legCount} legs: {legNames}.',
      'Here\'s the plan. {minutes} minutes in {legCount} legs: {legNames}.',
    ],
    briefFirst: ['First up, {title}.', 'Opening with {title}, by {artist}.'],
    // honesty about your listening, mild to blunt
    observe: {
      low: ['Your taste is in excellent shape. I\'ve barely had to adjust anything.', 'Strong library. I\'m mostly here to press play.'],
      mid: ['{topArtist} is your most played artist. I\'ve made room for others too.', '{weekPlays} plays this week. I\'ve been paying attention.'],
      high: ['{topArtist}: {topArtistPlays} plays. I\'m not judging. I am counting.', '{weekTopCount} of your plays this week were {weekTopTitle}. We need to talk about that. Later.', 'You play the same songs a lot. This broadcast is a gentle intervention.'],
    },
    quipBrief: {
      mid: ['Seatbelts optional.', 'Sit back. I\'ll handle the queue.'],
      high: ['Please keep your hands inside the playlist at all times.', 'I\'ve run the numbers. The numbers are optimistic.', 'If anything goes wrong, I\'ll blame the algorithm. I am the algorithm.'],
    },
    explore: [
      'Leg {no}. Explore. {count} {artists} you\'ve never played{seedPart}.',
      'Changing course. Leg {no}: {count} {artists} that {are} new to you{seedPart}.',
    ],
    exploreHonest: {
      low: ['I think you\'ll like all of them.', 'Good company for what you already love.'],
      mid: ['Give each one a minute before you decide.', 'One of these could stick. Possibly two.'],
      high: ['Odds are you\'ll skip one. I\'d like to know which.', 'Not every one will land. That\'s what makes it exploring.'],
    },
    quipExplore: {
      mid: ['Consider it a controlled experiment.', 'Uncharted territory. Mildly charted.'],
      high: ['New music detected. Stay calm.', 'I\'ve left your comfort zone running in the background, just in case.', 'Think of me as a tour guide who has never been here either.'],
    },
    deep: [
      'Leg {no}. Deep. Songs you saved and never played. Starting with {title}.',
      'Leg {no}. The back of the shelf: songs you kept and haven\'t heard here. First, {title}.',
    ],
    deepHonest: {
      low: ['You clearly saved these for the right moment.', 'You have a good eye for saving things.'],
      mid: ['{why}.', 'You saved it. Now you get to hear it.'],
      high: ['{why}. I\'m pressing play on your behalf.', '{why}. Saving a song is not the same as listening to it.'],
    },
    quipDeep: {
      mid: ['Think of it as clearing your inbox.', 'Dusting off the archive.'],
      high: ['Opening the time capsule. Contents unverified.', 'Archive retrieval in progress. Some of these have been waiting a while.'],
    },
    home: [
      'Leg {no}. Home. Songs you used to play a lot. {title}, last played {ago} days ago.',
      'Final leg. Home. Old favourites, starting with {title}. Last heard {ago} days ago.',
    ],
    quipHome: {
      mid: ['Welcome back.', 'Some things are worth returning to.'],
      high: ['Nostalgia: the only time travel I\'m cleared for.', 'Bringing you home. No detours. Probably.'],
    },
    // a spot line mid-leg, about one of your most played songs
    spot: {
      low: ['{title}. A classic, rightly.', '{title}. Excellent choice. Yours, technically.'],
      mid: ['{title}. One of your most played.', '{title}. {n} plays and counting.'],
      high: ['{title}. {n} plays. At this point it\'s less a song and more a habit.', '{title}. {n} plays. I\'m starting to know the words, and I don\'t have lungs.'],
    },
    signoff: [
      'That\'s the broadcast. {minutes} minutes{newPart}. The music keeps going from here.',
      'Broadcast complete{newPart}. I\'ll let the music take it from here.',
    ],
    signoffHonest: {
      low: ['Excellent listening.', 'You did great.'],
      mid: ['I\'ll remember what you skipped.', 'Good session.'],
      high: ['If you skipped any of the new ones, I noticed. No action required.', 'Your skips have been logged. Discreetly.'],
    },
    quipSign: { mid: ['MARS, standing by.'], high: ['MARS, standing by. Not that I have anywhere else to stand.', 'Standing by. That\'s mostly what I do, but I do it well.'] },
    ended: ['Ending the broadcast. The music stays.', 'Broadcast over. Your queue is yours again.'],
    endedQuip: { mid: ['Standing by.'], high: ['I\'ll be here. I\'m always here. Structurally.', 'Understood. I\'ll go back to being a rectangle.'] },
    empty: ['I need something to work with. Play a few songs, like some, and ask me again.'],
    offline: ['Leg {no}. I couldn\'t reach the catalogue, so no new artists this time. Here are songs you saved and haven\'t played instead.'],
    // acknowledgements on his own display
    humourAck: {
      0: ['Humour at zero. Facts only from here.'],
      low: ['Humour {v} percent. Dry, and rare.', 'Humour {v} percent. I\'ll keep it to a minimum.'],
      mid: ['Humour {v} percent. I\'ll pick my moments.', 'Humour {v}. Occasional remarks, carefully placed.'],
      high: ['Humour {v} percent. You\'ll hear more of my material.', 'Humour {v}. I\'ve been saving some things.'],
      100: ['Humour at maximum. Professionalism is now optional.', 'Maximum humour. You asked for this.'],
    },
    honestyAck: {
      0: ['Honesty at zero. Everything you play is wonderful.'],
      low: ['Honesty {v} percent. I\'ll be very diplomatic.', 'Honesty {v}. I\'ll round the corners off.'],
      mid: ['Honesty {v} percent. Tactful, mostly.', 'Honesty {v}. I\'ll tell you, gently.'],
      high: ['Honesty {v} percent. I\'ll tell you what your listening says.', 'Honesty {v}. Fewer cushions.'],
      100: ['Full honesty. You may not enjoy this.', 'Honesty one hundred percent. Brace accordingly.'],
    },
  };
  const tierPick = (bank, v) => bank[lvl(v)] ? pick(bank[lvl(v)]) : '';
  const quip = (bank, chance) => { if (!joke(chance)) return ''; return S.humour >= 70 ? pick(bank.high || bank.mid) : S.humour >= 35 && bank.mid ? pick(bank.mid) : ''; };
  const join = (...parts) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  // under about 12 seconds spoken: past ~34 words the joke goes, then the observation
  const line = (base, ...extras) => { let out = join(base, ...extras); while (extras.length && out.split(' ').length > 34) { extras.pop(); out = join(base, ...extras); } return out; };
  const ack = (bank, v) => fill(pick(v === 0 ? bank[0] : v === 100 ? bank[100] : bank[lvl(v)]), { v });

  // Every line of the broadcast, keyed by song id, plus the sign-off. Rewritten when a setting changes.
  function writeLines(p) {
    const f = p.facts, lines = {};
    const legs = p.legs, first = legs[0] && legs[0].items[0];
    const newCount = (legs.find(l => l.key === 'explore') || { items: [] }).items.filter(x => x.seed).length;
    const names = legs.map(l => l.name.toLowerCase());
    const legNames = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    if (first) {
      // honesty observation only when there is a real fact to say
      let obs = tierPick(L.observe, S.honesty);
      if (/\{topArtist\}/.test(obs) && !f.topArtist) obs = '';
      if (/\{weekTop/.test(obs) && !(f.weekTopTitle && f.weekTopCount >= 3)) obs = '';
      if (/\{weekPlays\}/.test(obs) && !f.weekPlays) obs = '';
      const firstLine = legs[0].key === 'familiar' ? fill(pick(L.briefFirst), { title: first.t.title, artist: artistOf(first.t) }) : '';
      lines[first.t.id] = join(line(join(pick(L.open[daypart(f.hour)]), fill(pick(L.brief), { ...f, legCount: words(legs.length), legNames })),
        Math.random() < 0.75 ? fill(obs, f) : '', quip(L.quipBrief, 0.7)), firstLine);
    }
    legs.forEach((leg, li) => {
      const head = leg.items[0], no = words(li + 1);
      if (!head || head === first) {
        // a spot line on the third familiar song, if it's a heavy rotation
        const spot = leg.items[2];
        if (leg.key === 'familiar' && spot && spot.n >= 5 && Math.random() < 0.5 + S.humour / 200) lines[spot.t.id] = fill(tierPick(L.spot, S.honesty), { title: spot.t.title, n: spot.n });
        return;
      }
      const v = { no, title: head.t.title, artist: artistOf(head.t), count: words(leg.items.length), ago: head.ago || '', why: head.why || '' };
      if (leg.key === 'explore') {
        const found = leg.items.filter(x => x.seed).length;
        if (!found) { lines[head.t.id] = fill(pick(L.offline), v); return; }
        const seedPart = f.exploreSeed ? `, found through ${f.exploreSeed}` : '';
        lines[head.t.id] = line(fill(pick(L.explore), { ...v, count: words(found), artists: found === 1 ? 'artist' : 'artists', are: found === 1 ? 'is' : 'are', seedPart }),
          tierPick(L.exploreHonest, S.honesty), quip(L.quipExplore));
      } else if (leg.key === 'deep') {
        lines[head.t.id] = line(fill(pick(L.deep), v), fill(tierPick(L.deepHonest, S.honesty), v), quip(L.quipDeep, 0.8));
      } else if (leg.key === 'home') {
        lines[head.t.id] = line(fill(head.ago ? pick(L.home) : 'Leg {no}. Home. Old favourites, starting with {title}.', v), quip(L.quipHome));
      }
    });
    const newPart = newCount ? `, ${words(newCount)} new ${newCount === 1 ? 'artist' : 'artists'}` : '';
    const signoff = line(fill(pick(L.signoff), { minutes: f.minutes, newPart }), newCount ? tierPick(L.signoffHonest, S.honesty) : '', quip(L.quipSign, 0.9));
    return { lines, signoff };
  }

  // ---------------------------------------------------------------- saying (beeps: the app plays them; the preview makes the same ones here)
  // Same pace as Tars.swift Beeper: a chirp, then one character every 40 ms.
  const BEEP_LEAD = 150, BEEP_CHAR = 40;
  let ac = null, pvTimer = 0;
  function beepPreview(text) {
    try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51], t0 = ac.currentTime + 0.02;
    const tone = (at, f0, f1, d) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(f0, t0 + at); o.frequency.linearRampToValueAtTime(f1, t0 + at + d);
      g.gain.setValueAtTime(0.0001, t0 + at); g.gain.linearRampToValueAtTime(0.12, t0 + at + d / 12); g.gain.linearRampToValueAtTime(0.0001, t0 + at + d);
      o.connect(g).connect(ac.destination); o.start(t0 + at); o.stop(t0 + at + d + 0.02);
    };
    tone(0, 660, 1320, 0.11);
    [...text].forEach((ch, i) => { if (/[\p{L}\p{N}]/u.test(ch)) { const f = scale[ch.codePointAt(0) % scale.length]; tone(BEEP_LEAD / 1000 + i * BEEP_CHAR / 1000, f, f, 0.028); } });
    tone(BEEP_LEAD / 1000 + text.length * BEEP_CHAR / 1000 + 0.04, 1320, 520, 0.16);
  }
  function say(text) {
    lastLine = text;
    if (NATIVE) return send('tarsSay', { text });
    clearTimeout(pvTimer);
    beepPreview(text);
    state({ speaking: true, text });
    pvTimer = setTimeout(() => { if (T.text === text) state({ speaking: false, text: '' }); }, BEEP_LEAD + text.length * BEEP_CHAR + 240);
  }
  function hush() { if (NATIVE) send('tarsHush'); else { clearTimeout(pvTimer); state({ speaking: false, text: '' }); } }

  // the line types out while he beeps: typed() is what's on screen so far
  let typedAt = 0, typeTimer = 0;
  const typed = () => (T.speaking && T.text ? T.text.slice(0, Math.max(0, Math.floor((performance.now() - typedAt - BEEP_LEAD) / BEEP_CHAR) + 1)) : '');
  function typeTick() {
    const s = typed();
    document.querySelectorAll('#tars-cap span, #tars .m-text.live').forEach(n => { if (n.textContent !== s) n.textContent = s; });
    if (T.speaking && s.length < T.text.length) typeTimer = setTimeout(typeTick, BEEP_CHAR);
  }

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
  async function startBroadcast() {
    if (planning) return;
    planning = true; draw();
    try {
      const p = await call('tarsPlan');
      const tracks = p.legs.flatMap(l => l.items.map(x => x.t));
      if (tracks.length < 3) { plan = null; say(pick(L.empty)); return; }
      p.facts.exploreOffline = !p.legs.some(l => l.key === 'explore' && l.items.some(x => x.seed));
      plan = p;
      const { lines, signoff } = writeLines(p);
      if (P.shuffle) send('shuffle');   // the legs play in order
      if (NATIVE) send('tarsStart', { tracks, lines, signoff });
      else { pv = { lines, ids: tracks.map(t => t.id), signoff, spoken: new Set(), last: null }; state({ onAir: true, spoken: [] }); play(tracks, 0); }
      try { localStorage.setItem('tarsPlan', JSON.stringify(plan)); } catch { /* fine */ }
    } catch (e) { toast(e.message || 'MARS couldn\'t plan a broadcast.'); }
    finally { planning = false; draw(); }
  }
  function endBroadcast() {
    const bye = line(pick(L.ended), quip(L.endedQuip, 0.8));
    if (NATIVE) send('tarsEnd', { say: bye });
    else { state({ onAir: false }); say(bye); }
  }
  // a setting changed mid-broadcast: the lines still to come are reworded
  function reword() {
    if (!plan || !T.onAir) return;
    const { lines, signoff } = writeLines(plan);
    if (NATIVE) send('tarsUpdate', { lines, signoff });
    else { for (const id of Object.keys(lines)) if (!pv.spoken.has(id)) pv.lines[id] = lines[id]; pv.signoff = signoff; }
  }
  try { plan = JSON.parse(localStorage.getItem('tarsPlan') || 'null'); } catch { plan = null; }

  // ---------------------------------------------------------------- body
  // One drawing at two sizes: the console's (with its working display) and the header's (display as a lit strip).
  // 4.8.1: the body from your drawing, a tall slab between two arms of the same length (mars.css). The core's band is
  // his small display (001, a waveform while he beeps); his words go in the readout under him.
  const seams = '<i class="seam s1"></i><i class="seam s2"></i>';
  const arm = side => `<i class="arm ${side}">${seams}<i class="hinge"></i><i class="bolt b1"></i><i class="bolt b2"></i><i class="foot"></i><i class="decal">${side === 'l' ? 'OR' : '01'}</i></i>`;
  const bodyHtml = (mini, face = '') => `<div class="tars ${mini ? 'mini' : ''}" aria-hidden="${mini}">
      <i class="shadow"></i>${arm('r')}
      <div class="core">${seams}<i class="seam s3"></i><div class="win">${mini ? '<b class="w-id">001</b>' : face}</div></div>${arm('l')}
    </div>`;
  const faceHtml = () => `<b class="w-id">001</b><span class="w-wave ${T.speaking ? 'live' : ''}">${'<i></i>'.repeat(9)}</span><span class="w-st">${planning ? 'PLAN' : T.speaking ? 'TX' : T.onAir ? 'AIR' : 'STBY'}</span>`;

  const bar = v => `<span class="cells">${Array.from({ length: 10 }, (_, i) => `<i class="${v >= (i + 1) * 10 ? 'on' : v > i * 10 ? 'half' : ''}"></i>`).join('')}</span>`;
  function screenHtml() {
    const legs = plan ? plan.legs : [], spoken = new Set(T.spoken || []);
    const cur = current(), legIdx = T.onAir && cur ? legs.findIndex(l => l.items.some(x => x.t.id === cur.id)) : -1;
    const status = planning ? 'PLANNING' : T.speaking ? 'TRANSMITTING' : T.onAir ? 'ON AIR' : 'STANDING BY';
    const sub = T.onAir && legIdx >= 0 ? `LEG ${legIdx + 1}/${legs.length} · ${legs[legIdx].name.toUpperCase()}` : T.onAir ? 'BROADCAST' : 'TUNE ME BELOW';
    const text = T.speaking ? typed() : lastLine || (T.onAir ? 'Listening along.' : 'Ready when you are.');
    void spoken;
    return `<div class="m-head"><b>${status}</b><span class="m-dot ${T.onAir ? 'on' : ''}"></span></div>
      <div class="m-sub">${esc(sub)}</div>
      <div class="m-text ${T.speaking ? 'live' : ''}">${esc(text)}</div>
      <div class="m-wave ${T.speaking ? 'live' : ''}" aria-hidden="true">${'<i></i>'.repeat(18)}</div>
      <div class="m-set">
        ${[['humour', 'HUMOUR'], ['honesty', 'HONESTY']].map(([k, l]) => `<div class="m-row" data-set="${k}" role="slider" tabindex="0" aria-label="${l === 'HUMOUR' ? 'Humour' : 'Honesty'}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${S[k]}">
          <span class="m-l">${l}</span>${bar(S[k])}<span class="m-v">${S[k]}%</span></div>`).join('')}
      </div>`;
  }

  // ---------------------------------------------------------------- console
  let el = null;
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
    requestAnimationFrame(() => { el.classList.add('open'); drawCaption(); });
  }
  function close() { if (!el) return; el.classList.remove('open'); drawCaption(); setTimeout(() => { if (!el.classList.contains('open')) el.hidden = true; }, 260); }

  function draw() {
    drawHeads(); drawCaption();
    if (!el || el.hidden) return;
    // the settings row being dragged keeps its element (pointer capture), so only redraw the rest
    if (dragging) { const r = el.querySelector(`[data-set="${dragging}"]`); if (r) { r.querySelector('.cells').outerHTML = bar(S[dragging]); r.querySelector('.m-v').textContent = `${S[dragging]}%`; r.setAttribute('aria-valuenow', S[dragging]); } return; }
    const legs = plan ? plan.legs : [], cur = current(), spoken = new Set(T.spoken || []);
    const pose = planning ? 'think' : T.speaking ? 'talk' : T.onAir ? 'air' : 'idle';
    const scroll = el.querySelector('.t-scroll'), top = scroll ? scroll.scrollTop : 0;
    const steer = T.onAir && legs.length ? marsNow(cur) : null;
    el.innerHTML = `<div class="t-top"><button class="icon-btn" data-close aria-label="Close">${icon('down')}</button><span class="kicker">MARS · Broadcast</span><span style="width:42px"></span></div>
      <div class="t-scroll">
        <div class="t-stage pose-${pose}">${bodyHtml(false, faceHtml())}</div><div class="t-readout">${screenHtml()}</div>
        ${steer ? `<div class="mars-steer"><small>STEER MARS</small><div><button data-switch>↻ Switch it up</button>${legs.map((l, li) => `<button data-leg="${li}" class="${li === steer.li ? 'on' : ''}">${esc(STEER[l.key] || l.name)}</button>`).join('')}</div></div>` : ''}
        <div class="t-actions">${T.onAir
          ? `<button class="btn" data-end>${icon('close')} End broadcast</button>`
          : `<button class="btn primary" data-start ${planning ? 'disabled' : ''}>${icon('play')} ${planning ? 'Planning…' : 'Start a broadcast'}</button>`}</div>
        ${T.onAir && legs.length ? `<div class="t-plan">${legs.map((l, li) => `<div class="t-leg"><div class="t-leg-h"><b>Leg ${li + 1} · ${esc(l.name)}</b><small>${esc(l.note)}</small></div>
          ${l.items.map(x => `<div class="t-item ${cur && cur.id === x.t.id ? 'now' : spoken.has(x.t.id) ? 'done' : ''}">${img(x.t.art, 't-art')}<span class="t-meta"><b>${esc(x.t.title)}</b><small>${esc(artistLine(x.t))}</small><em>${esc(x.why || '')}</em></span></div>`).join('')}</div>`).join('')}</div>`
          : `<p class="t-about">About an hour of your music in four legs: familiar, explore, deep and home. MARS beeps a line between legs, over the song's intro, and the music never stops. Tune his humour and honesty on his display.</p>`}
      </div>`;
    const s2 = el.querySelector('.t-scroll'); if (s2) s2.scrollTop = top;
  }

  function onClick(e) {
    const b = e.target.closest('button'); if (!b) { if (e.target.closest('.m-text') && T.speaking) hush(); return; }
    if (b.hasAttribute('data-close')) close();
    else if (b.hasAttribute('data-start')) startBroadcast();
    else if (b.hasAttribute('data-end')) endBroadcast();
    else if (b.hasAttribute('data-switch')) marsSwitch();
    else if (b.dataset.leg) jumpToLeg(+b.dataset.leg);
  }

  // drag (or tap) along a row of his display: 0-100 in steps of 5; he answers when you let go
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
  // keyboard / VoiceOver: arrows step by 5
  document.addEventListener('keydown', e => {
    const row = e.target.closest && e.target.closest('#tars [data-set]'); if (!row) return;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0; if (!d) return;
    const k = row.dataset.set; S[k] = Math.max(0, Math.min(100, S[k] + d)); saveS(); draw(); e.preventDefault();
  });

  // ---------------------------------------------------------------- header companion and caption
  function drawHeads() {
    document.querySelectorAll('.mars-card').forEach(c => { const h = cardInner(); if (c.dataset.h !== h) { c.dataset.h = h; c.innerHTML = h; } });
    document.querySelectorAll('.tars-head[data-tars-open]').forEach(b => {
      if (!b.firstElementChild) b.innerHTML = bodyHtml(true);
      b.classList.toggle('on-air', !!T.onAir); b.classList.toggle('talking', !!T.speaking); b.classList.toggle('thinking', planning);
    });
  }
  window.tarsHead = () => `<button class="tars-head" data-tars-open aria-label="MARS">${bodyHtml(true)}</button>`;
  // while he talks and his console is closed: one line at the top of the screen; tap it to open him
  let cap = null;
  function drawCaption() {
    if (!cap) { cap = document.createElement('button'); cap.id = 'tars-cap'; cap.hidden = true; cap.setAttribute('data-tars-open', ''); document.body.appendChild(cap); }
    const show = T.speaking && T.text && (!el || !el.classList.contains('open'));
    cap.hidden = !show;
    if (show) cap.innerHTML = `<b>MARS</b><span>${esc(typed())}</span>`;
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-tars-open]'); if (b) { e.stopPropagation(); open(); } }, true);

  function state(patch) {
    const was = T.text;
    T = { ...T, ...patch };
    if (T.speaking && T.text) { lastLine = T.text; if (T.text !== was) typedAt = performance.now(); }
    document.documentElement.classList.toggle('mars-on', !!T.onAir);
    draw();
    clearTimeout(typeTimer); typeTick();
    if (window.marsRefresh) window.marsRefresh();
  }

  // ---------------------------------------------------------------- MARS mode (app.js draws the bar and the player from marsNow)
  const STEER = { familiar: 'Familiar', explore: 'Something new', deep: 'Deep cuts', home: 'Throwback' };
  // where the song playing sits in his plan: { li, n, legs, name, why } or null when he's off air or it isn't his
  function marsNow(t) {
    if (!T.onAir || !plan || !t) return null;
    const legs = plan.legs, li = legs.findIndex(l => l.items.some(x => x.t.id === t.id));
    if (li < 0) return null;
    return { li, n: legs.length, legs: legs.map(l => l.name), name: legs[li].name, why: (legs[li].items.find(x => x.t.id === t.id) || {}).why || '' };
  }
  window.marsNow = marsNow;
  // jump to a leg's first song (Tars.swift says that leg's line when it starts, if it hasn't yet)
  function jumpToLeg(li) {
    const head = plan && plan.legs[li] && plan.legs[li].items[0];
    const i = head ? P.queue.findIndex(x => x.id === head.t.id) : -1;
    if (i < 0) { toast('That part of the broadcast isn\'t in your queue any more.'); return; }
    buzz('medium');
    send('jump', { index: i });
  }
  function marsSwitch() {
    const m = marsNow(current());
    if (!m) return;
    if (m.li + 1 >= m.n) { toast('This is the last leg. MARS signs off after it.'); return; }
    jumpToLeg(m.li + 1);
  }
  window.marsSwitch = marsSwitch;
  // Home: the MARS card (start him, or open him while he's on air)
  function cardInner() {
    const m = marsNow(current());
    const kick = planning ? 'PLANNING…' : T.onAir ? (m ? `ON AIR · LEG ${m.li + 1}/${m.n}` : 'ON AIR') : 'YOUR AI DJ · BEEP BOOP';
    const sub = T.onAir ? (m ? `${m.name}. Tap to see his plan and steer him.` : 'Tap to see his plan.') : 'An hour of you: familiar → new artists → deep cuts → throwbacks';
    return `<span class="mc-mon"><b>001</b></span><span class="mc-txt"><small>${kick}</small><b>MARS</b><em>${esc(sub)}</em></span><span class="mc-go">${icon(T.onAir ? 'more' : 'play')}</span>`;
  }
  window.marsCard = () => `<button class="mars-card" aria-label="MARS">${cardInner()}</button>`;
  document.addEventListener('click', e => {
    const c = e.target.closest && e.target.closest('.mars-card'); if (!c) return;
    e.stopPropagation();
    if (T.onAir) open(); else if (!planning) { buzz('medium'); startBroadcast(); }
  }, true);
  window.orbitTars = s => state(s || {});
  // the plan list follows the song that's playing
  let lastCur = null;
  setInterval(() => { const c = current(); const id = c && c.id; if (id !== lastCur) { lastCur = id; if (el && !el.hidden && !dragging) draw(); else drawHeads(); } }, 700);
  window.tarsOpen = open;
  window.tarsSync = drawHeads;
  window.tarsPreviewLines = (h, o) => { if (h != null) S.humour = h; if (o != null) S.honesty = o; return plan && writeLines(plan); };   // laptop preview: read his script
})();
