'use strict';
// Listening stats, built from your local history (db.stats): a #1 banner, the numbers, top artists/songs/albums,
// on repeat, forgotten favourites, new discoveries, when and how you listen (hours, weekdays, a heatmap, weeks,
// days, a year calendar), sessions and habits, PC vs iPhone. Time listened is real for plays recorded since tracking
// began; older plays count at full song length.

const STAT_RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days'], ['year', 'This year'], [0, 'All time']];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// 4325000 ms -> "1 h 12 min"; under an hour -> "42 min"; under a minute -> "< 1 min"
function fmtDuration(ms) {
  const min = Math.round(ms / 60000);
  if (min < 1) return '< 1 min';
  const h = Math.floor(min / 60);
  return h ? `${h.toLocaleString()} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}
const hourLabel = h => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
const dayDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = (k, opts = { month: 'short', day: 'numeric' }) => dayDate(k).toLocaleDateString(undefined, opts);
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const statDays = v => (v === 'year' ? Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 1)) / 864e5) + 1 : v || null);

VIEWS.stats = async function (_, alive) {
  S.statsRange = S.statsRange ?? 30;
  main.innerHTML = '<div class="skeleton" style="height:120px"></div>';
  const st = await C('stats', statDays(S.statsRange));
  if (!alive()) return;

  const chips = STAT_RANGES.map(([d, label]) => `<button class="chip ${d === S.statsRange ? 'on' : ''}" data-range="${d}">${label}</button>`).join('');
  const head = `<div class="h-head"><h1>Your listening</h1></div><div class="chips" id="st-range">${chips}</div>`;
  const wire = () => { $('#st-range').onclick = e => { const c = e.target.closest('[data-range]'); if (c) { S.statsRange = c.dataset.range === 'year' ? 'year' : +c.dataset.range; go('stats'); } }; };

  if (!st.plays) {
    main.innerHTML = `${head}<div class="empty">No plays in this period yet. Play some music and your stats will build up here.</div>`;
    return wire();
  }

  S.statsSongs = st.topSongs; S.statsArtists = st.topArtists;   // for the right-click menus (context.js)
  const card = (value, label, hint = '') => `<div class="stat-card" ${hint ? tipAttr(`<b>${esc(label)}</b><span>${esc(hint)}</span>`) : ''}><div class="stat-value ${String(value).length > 7 ? 'long' : ''}">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div>`;
  const art = (url, round) => (safeImg(url) ? `<img src="${esc(safeImg(url))}" alt="" loading="lazy" ${round ? 'class="round"' : ''}>` : '<div class="noart"></div>');
  const bars = (values, labelOf, cls = () => '') => { const max = Math.max(...values, 1); return values.map((n, i) => `<i ${tipAttr(esc(labelOf(i, n)))} class="${cls(i, n)}" style="height:${n ? Math.max(4, n / max * 100) : 1}%"></i>`).join(''); };
  const share = n => Math.round(n / st.plays * 100);

  const topA = st.topArtists[0], topS = st.topSongs[0];
  const maxArtist = Math.max(...st.topArtists.map(a => a.plays));
  const peakHour = st.byHour.indexOf(Math.max(...st.byHour));
  const peakDay = st.byWeekday.indexOf(Math.max(...st.byWeekday));
  const older = st.plays - st.measuredPlays;
  const hours = st.ms / 3600000;
  const avgActive = st.activeDays ? st.ms / st.activeDays : 0;
  const heatMax = Math.max(...st.heat.flat(), 1), calMax = Math.max(...st.calendar.map(d => d.plays), 1);
  const persona = st.habits.nightOwl >= 25 ? 'Night owl' : st.habits.earlyBird >= 20 ? 'Early bird' : st.habits.weekend >= 45 ? 'Weekend listener' : peakHour >= 9 && peakHour < 17 ? 'Daytime listener' : 'Evening listener';

  main.innerHTML = `${head}
    <section class="st-hero ambient" ${ambient(topA && topA.art)}>
      ${topA ? `<div class="st-hero-main ${topA.id ? 'link' : ''}" id="st-top-artist">${art(topA.art, true)}<div><div class="kind">Your #1 artist</div><div class="st-hero-name">${esc(topA.name)}</div>
        <div class="sub">${plural(topA.plays, 'play')} · ${fmtDuration(topA.ms)} · ${share(topA.plays)}% of your listening</div></div></div>` : ''}
      ${topS ? `<div class="st-hero-song" id="st-top-song" data-id="${esc(topS.id)}">${art(topS.art)}<div class="ellipsis"><div class="kind">Your #1 song</div><div class="r-title ellipsis">${esc(topS.title)}</div><div class="sub ellipsis">${esc(artistNames(topS))} · ${plural(topS.plays, 'play')}</div></div>${EQ}</div>` : ''}
    </section>

    <div class="stat-cards">
      ${card(st.plays.toLocaleString(), st.plays === 1 ? 'play' : 'plays')}
      ${card(fmtDuration(st.ms), 'listened')}
      ${card(st.activeDays.toLocaleString(), st.activeDays === 1 ? 'day with music' : 'days with music')}
      ${card(fmtDuration(avgActive), 'per listening day')}
      ${card(st.uniqueSongs.toLocaleString(), 'different songs')}
      ${card(st.uniqueArtists.toLocaleString(), 'artists')}
      ${card(st.uniqueAlbums.toLocaleString(), 'albums')}
      ${card(`${st.streak}`, 'day streak now', 'Days in a row with at least one play')}
      ${card(`${st.longestStreak}`, 'longest streak', 'Your longest run of days in a row with music, ever')}
      ${st.days ? card(st.newArtistCount.toLocaleString(), 'new artists', 'Artists you played for the first time in this period') : ''}
      ${st.completion != null ? card(`${Math.round(st.completion * 100)}%`, 'of each song heard', 'Average share of a song you listen to before moving on') : ''}
      ${card(st.skips.toLocaleString(), 'skips', 'Plays stopped within 30 seconds (and before half the song)')}
      ${card(st.likesAdded.toLocaleString(), 'songs liked')}
      ${card(`${share(st.devices.iphone)}%`, 'on iPhone')}
    </div>
    <p class="sub stat-note">${hours >= 1 ? `That's ${hours >= 48 ? `${(hours / 24).toFixed(1)} full days` : `${hours.toFixed(1)} hours`} of music, ${(n => (n <= 1 ? 'about one viewing' : `about ${n.toLocaleString()} back-to-back viewings`))(Math.round(st.ms / (194 * 60000)))} of Titanic. ` : ''}${st.bestDay ? `Biggest day: ${esc(fmtDay(st.bestDay.day, { weekday: 'long', month: 'long', day: 'numeric' }))}, ${plural(st.bestDay.plays, 'play')} (${fmtDuration(st.bestDay.ms)}).` : ''}</p>
    ${older ? `<p class="sub stat-note">${older} older ${older === 1 ? 'play is' : 'plays are'} counted at full song length, because listening time wasn't tracked back then.</p>` : ''}

    <h2>Your orbit</h2><p class="sub">Your top artists circle you: the closer and bigger, the more you play them. Hover one to pause it, click to open.</p>
    <div class="viz-box" id="viz-orbit"></div>

    <div class="stat-grid">
      <section><h2>Top artists</h2><div id="st-artists">${st.topArtists.map((a, i) => `<div class="stat-artist ${a.id ? 'link' : ''}" data-i="${i}">
        <span class="rank">${i + 1}</span>${art(a.art)}
        <div class="stat-meta"><div class="ellipsis"><strong>${esc(a.name)}</strong></div><div class="stat-bar"><i style="width:${Math.max(4, a.plays / maxArtist * 100)}%"></i></div></div>
        <div class="stat-num"><strong>${a.plays}</strong><span class="sub">${share(a.plays)}% · ${fmtDuration(a.ms)}</span></div></div>`).join('')}</div></section>

      <section><h2>Top songs</h2><div id="st-songs">${st.topSongs.map((s, i) => `<div class="srow" data-i="${i}" data-id="${esc(s.id)}">
        <span class="rank">${i + 1}</span>${art(s.art)}
        <div class="ellipsis"><div class="r-title ellipsis">${esc(s.title)}</div><div class="sub ellipsis">${esc(artistNames(s))}</div></div>
        ${EQ}<div class="stat-num"><strong>${s.plays}×</strong><span class="sub">${fmtDuration(s.ms)}</span></div></div>`).join('')}</div></section>
    </div>

    ${st.topAlbums.length ? `<h2>Top albums</h2><div class="grid" id="st-albums">${st.topAlbums.map((a, i) => `<div class="card" data-kind="album" data-eid="${esc(a.id)}" data-ename="${esc(a.title)}" data-i="${i}">
      ${art(a.art)}<div class="t ellipsis">${esc(a.title)}</div><div class="sub ellipsis">${esc(a.artist)} · ${plural(a.plays, 'play')}</div></div>`).join('')}</div>` : ''}

    <div class="stat-grid">
      ${st.repeats.length ? `<section><h2>On repeat</h2><p class="sub">Songs you couldn't stop playing in one day.</p><div id="st-repeats">${st.repeats.map((r, i) => `<div class="srow" data-i="${i}" data-id="${esc(r.song.id)}">
        <span class="rank">${i + 1}</span>${art(r.song.art)}<div class="ellipsis"><div class="r-title ellipsis">${esc(r.song.title)}</div><div class="sub ellipsis">${esc(fmtDay(r.day, { weekday: 'short', month: 'short', day: 'numeric' }))}</div></div>
        ${EQ}<div class="stat-num"><strong>${r.plays}×</strong><span class="sub">that day</span></div></div>`).join('')}</div></section>` : ''}
      ${st.forgotten.length ? `<section><h2>Forgotten favourites</h2><p class="sub">Played a lot, not in the last two months.</p><div id="st-forgotten">${st.forgotten.map((s, i) => `<div class="srow" data-i="${i}" data-id="${esc(s.id)}">
        <span class="rank">${i + 1}</span>${art(s.art)}<div class="ellipsis"><div class="r-title ellipsis">${esc(s.title)}</div><div class="sub ellipsis">${esc(artistNames(s))} · last ${esc(new Date(s.last).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }))}</div></div>
        ${EQ}<div class="stat-num"><strong>${s.plays}×</strong></div></div>`).join('')}</div></section>` : ''}
    </div>

    ${st.newArtists.length ? `<h2>New discoveries</h2><p class="sub">Artists you played for the first time in this period.</p><div class="st-artists-row" id="st-new">${st.newArtists.map((a, i) => `<div class="st-new ${a.id ? 'link' : ''}" data-i="${i}">${art(a.art, true)}<div class="ellipsis"><strong>${esc(a.name)}</strong></div><div class="sub">${plural(a.plays, 'play')} · since ${esc(new Date(a.first).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</div></div>`).join('')}</div>` : ''}

    <h2>When you listen</h2>
    <div class="stat-grid">
      <div class="stat-chart"><div class="st-chart-title">Around the clock</div><div id="viz-clock"></div>
        <p class="sub">Most around ${esc(hourLabel(peakHour))}.</p></div>
      <div class="stat-chart"><div class="st-chart-title">By weekday</div><div class="bars wide" role="img" aria-label="Plays by day of the week">${bars(st.byWeekday, (d, n) => `${WEEKDAYS[d]}: ${plural(n, 'play')}`, d => (d === peakDay ? 'peak' : ''))}</div>
        <div class="bar-axis spread">${WEEKDAYS.map(d => `<span>${d}</span>`).join('')}</div>
        <p class="sub">${esc(['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][peakDay])} are your biggest day.</p></div>
    </div>
    <div class="stat-chart"><div class="st-chart-title">Day and hour</div>
      <div class="st-heat" role="img" aria-label="Plays by weekday and hour">${st.heat.map((row, d) => `<span class="st-heat-day">${WEEKDAYS[d]}</span>${row.map((n, h) => `<i ${tipAttr(`<b>${WEEKDAYS[d]} ${hourLabel(h)}</b><span>${plural(n, 'play')}</span>`)} style="opacity:${n ? 0.18 + 0.82 * n / heatMax : 1}" class="${n ? 'on' : ''}"></i>`).join('')}`).join('')}</div>
      <div class="st-heat-axis"><span></span><span>${hourLabel(0)}</span><span>${hourLabel(6)}</span><span>${hourLabel(12)}</span><span>${hourLabel(18)}</span><span>${hourLabel(23)}</span></div></div>

    <h2>How much</h2>
    <div class="stat-grid">
      <div class="stat-chart"><div class="st-chart-title">Listening time per week</div><div id="viz-weeks"></div>
        <div class="bar-axis"><span>${esc(fmtDay(st.weekly[0].start))}</span><span>this week</span></div></div>
      <div class="stat-chart"><div class="st-chart-title">Plays per day</div><div id="viz-days"></div>
        <div class="bar-axis"><span>${esc(fmtDay(st.daily[0].day))}</span><span>today</span></div></div>
    </div>
    <div class="stat-chart"><div class="st-chart-title">Your year in music</div>
      <div class="st-cal" role="img" aria-label="Plays per day over the last year">${st.calendar.map(d => `<i ${tipAttr(`<b>${esc(fmtDay(d.day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</b><span>${plural(d.plays, 'play')}</span>`)} style="opacity:${d.plays ? 0.2 + 0.8 * d.plays / calMax : 1}" class="${d.plays ? 'on' : ''}"></i>`).join('')}</div>
      <div class="bar-axis"><span>${esc(fmtDay(st.calendar[0].day, { month: 'short', year: 'numeric' }))}</span><span>Less <b class="st-key"></b><b class="st-key on" style="opacity:.5"></b><b class="st-key on"></b> More</span><span>today</span></div></div>

    <h2>Habits</h2>
    <div class="stat-cards">
      ${card(persona, 'your listening type')}
      ${card(st.sessions.count.toLocaleString(), st.sessions.count === 1 ? 'session' : 'sessions', 'Plays less than 30 minutes apart count as one session')}
      ${card(fmtDuration(st.sessions.avgMs), 'per session')}
      ${st.sessions.longest ? card(fmtDuration(st.sessions.longest.ms), 'longest session', `${new Date(st.sessions.longest.start).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${st.sessions.longest.plays} songs`) : ''}
      ${card(`${st.habits.nightOwl}%`, 'after 10 pm', 'Plays between 10 pm and 4 am')}
      ${card(`${st.habits.earlyBird}%`, 'before 9 am', 'Plays between 5 and 9 am')}
      ${card(`${st.habits.weekend}%`, 'on weekends')}
      ${card(`${(st.plays / Math.max(1, st.uniqueSongs)).toFixed(1)}×`, 'plays per song', 'How often you come back to the same song')}
    </div>

    <h2>Where you listen</h2>
    <div class="stat-chart"><div class="st-split"><i style="flex:${st.devices.pc || 0.0001}"></i><i class="phone" style="flex:${st.devices.iphone || 0.0001}"></i></div>
      <div class="bar-axis"><span>This PC · ${plural(st.devices.pc, 'play')} (${share(st.devices.pc)}%)</span><span>iPhone · ${plural(st.devices.iphone, 'play')} (${share(st.devices.iphone)}%)</span></div></div>

    <p class="sub stat-note">${st.firstEver ? `First song ever played here: ${esc(st.firstEver.title)}${st.firstEver.artists && st.firstEver.artists.length ? ` by ${esc(artistNames(st.firstEver))}` : ''}, ${esc(new Date(st.firstEver.at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }))}. ` : ''}${st.medianStartupMs != null ? `Typical wait from click to sound: ${(st.medianStartupMs / 1000).toFixed(1)} s.` : ''}</p>`;

  const toArtist = a => a && a.id && go('artist', a.id);
  vizOrbit($('#viz-orbit'), st.topArtists, i => toArtist(st.topArtists[i]));
  vizClock($('#viz-clock'), st.byHour, hourLabel);
  vizWave($('#viz-weeks'), st.weekly.map(w => ({ v: w.ms, tip: `<b>Week of ${esc(fmtDay(w.start))}</b><span>${fmtDuration(w.ms)} · ${plural(w.plays, 'play')}</span>` })), 'Listening time per week');
  vizWaveform($('#viz-days'), st.daily.map(d => ({ v: d.plays, tip: `<b>${esc(fmtDay(d.day, { weekday: 'short', month: 'short', day: 'numeric' }))}</b><span>${plural(d.plays, 'play')}</span>` })), 'Plays per day');
  $('#st-artists').onclick = e => { const r = e.target.closest('.stat-artist'); if (r) toArtist(st.topArtists[+r.dataset.i]); };
  $('#st-songs').onclick = e => { const r = e.target.closest('.srow'); if (r) playContext(st.topSongs, +r.dataset.i); };
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on('#st-top-artist', () => toArtist(topA));
  on('#st-top-song', () => playContext(st.topSongs, 0));
  on('#st-albums', e => { const c = e.target.closest('.card'); if (c) go('album', st.topAlbums[+c.dataset.i].id); });
  on('#st-repeats', e => { const r = e.target.closest('.srow'); if (r) { const list = st.repeats.map(x => x.song); playContext(list, +r.dataset.i); } });
  on('#st-forgotten', e => { const r = e.target.closest('.srow'); if (r) playContext(st.forgotten, +r.dataset.i); });
  on('#st-new', e => { const r = e.target.closest('.st-new'); if (r) toArtist(st.newArtists[+r.dataset.i]); });
  wire();
  hydrateIcons(main); highlightPlaying();
};
