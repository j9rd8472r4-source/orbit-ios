(function () {
var module = { exports: {} };
'use strict';
// Listening stats for the last `days` days (null = all time), from the play history. Pure (no database), so the PC
// (main/db.js) and the iPhone app (phone/local.js, its own history) compute exactly the same figures.
// all: every play, oldest first: { at (ms), listened (ms|null), startup (ms|null), device ('iphone'|null), t (track) }
// likeTimes: when each liked song was liked (ms).
// Time listened uses the real listened time where it was recorded; older plays (before this was tracked) count at the
// song's full length, so they are an upper estimate. Some figures always look at all of history: the year calendar,
// streaks, forgotten favourites, when artists were first played.
function computeStats(all, likeTimes = [], days = null, nowMs = Date.now()) {
  const since = days ? nowMs - days * 864e5 : 0;
  const rows = all.filter(r => r.at >= since);
  const pad = n => String(n).padStart(2, '0');
  const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const dayNum = key => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };   // DST-proof day index
  const msOf = r => r.listened ?? (r.t.duration ? r.t.duration * 1000 : 180000);
  const artistOf = r => (r.t.artists || [])[0];
  // most plays first; ties: more listening time, then the more recently played
  const top = (map, n) => [...map.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms || b.last - a.last).slice(0, n);

  const artists = new Map(), songs = new Map(), albums = new Map(), perDay = new Map(), perDayMs = new Map();
  const byHour = new Array(24).fill(0), byWeekday = new Array(7).fill(0), heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
  let totalMs = 0, measured = 0, completionSum = 0, completionN = 0, skips = 0, phone = 0, night = 0, early = 0, weekend = 0;
  const startups = [], repeat = new Map();
  for (const r of rows) {
    const t = r.t, ms = msOf(r), d = new Date(r.at), k = dayKey(r.at), wd = (d.getDay() + 6) % 7, h = d.getHours();
    if (r.listened != null) {
      measured++;
      if (t.duration) { completionSum += Math.min(1, r.listened / (t.duration * 1000)); completionN++; }
      if (r.listened < 30000 && (!t.duration || r.listened < t.duration * 500)) skips++;
    }
    totalMs += ms;
    if (r.startup != null) startups.push(r.startup);
    if (r.device === 'iphone') phone++;
    if (h >= 22 || h < 4) night++;
    if (h >= 5 && h < 9) early++;
    if (wd >= 5) weekend++;
    byHour[h]++; byWeekday[wd]++; heat[wd][h]++;
    perDay.set(k, (perDay.get(k) || 0) + 1);
    perDayMs.set(k, (perDayMs.get(k) || 0) + ms);
    const rk = `${t.id}|${k}`; repeat.set(rk, (repeat.get(rk) || 0) + 1);
    const a = artistOf(r);
    if (a && a.name) { const key = a.id || a.name, e = artists.get(key) || { id: a.id || null, name: a.name, plays: 0, ms: 0, last: 0, art: t.art }; e.plays++; e.ms += ms; e.last = Math.max(e.last, r.at); if (!e.art) e.art = t.art; artists.set(key, e); }
    const s = songs.get(t.id) || { id: t.id, title: t.title, artists: t.artists, art: t.art, albumId: t.albumId, album: t.album, duration: t.duration, source: t.source, kind: t.kind, plays: 0, ms: 0, last: 0 }; s.plays++; s.ms += ms; s.last = Math.max(s.last, r.at); songs.set(t.id, s);
    if (t.albumId) { const al = albums.get(t.albumId) || { id: t.albumId, title: t.album || 'Album', artist: a ? a.name : '', art: t.art, plays: 0, ms: 0, last: 0 }; al.plays++; al.ms += ms; al.last = Math.max(al.last, r.at); albums.set(t.albumId, al); }
  }

  // plays per day for the chart: the last 30 days (or 90 for all time), oldest first, empty days included
  const span = days ? Math.min(days, 90) : 90, daily = [];
  for (let i = span - 1; i >= 0; i--) { const k = dayKey(nowMs - i * 864e5); daily.push({ day: k, plays: perDay.get(k) || 0 }); }
  // listening time per week (newest last): up to a year for long ranges
  const weeksN = Math.max(4, Math.min(52, Math.ceil((days || 182) / 7))), weekly = [];
  for (let w = weeksN - 1; w >= 0; w--) {
    let ms = 0, plays = 0;
    for (let i = 0; i < 7; i++) { const k = dayKey(nowMs - (w * 7 + i) * 864e5); ms += perDayMs.get(k) || 0; plays += perDay.get(k) || 0; }
    weekly.push({ start: dayKey(nowMs - (w * 7 + 6) * 864e5), ms, plays });
  }

  // all-history figures: streaks, the year calendar, forgotten favourites, first plays of each artist
  const allPerDay = new Map(), firstOfArtist = new Map(), allSongs = new Map();
  for (const r of all) {
    const k = dayKey(r.at); allPerDay.set(k, (allPerDay.get(k) || 0) + 1);
    const a = artistOf(r);
    if (a && a.name && !firstOfArtist.has(a.id || a.name)) firstOfArtist.set(a.id || a.name, r.at);
    const s = allSongs.get(r.t.id) || { ...r.t, plays: 0, last: 0 }; s.plays++; s.last = r.at; allSongs.set(r.t.id, s);
  }
  const dayNums = [...allPerDay.keys()].map(dayNum).sort((x, y) => x - y);
  let longestStreak = 0, run = 0;
  dayNums.forEach((n, i) => { run = i && n === dayNums[i - 1] + 1 ? run + 1 : 1; longestStreak = Math.max(longestStreak, run); });
  let streak = 0, cursor = nowMs;   // consecutive days with a play, counting back from today (or yesterday if nothing yet today)
  if (!allPerDay.has(dayKey(cursor))) cursor -= 864e5;
  while (allPerDay.has(dayKey(cursor))) { streak++; cursor -= 864e5; }
  // calendar: 53 weeks of columns, Monday on top, ending this week
  const today = new Date(nowMs), back = 52 * 7 + (today.getDay() + 6) % 7, calendar = [];
  for (let i = back; i >= 0; i--) { const k = dayKey(nowMs - i * 864e5); calendar.push({ day: k, plays: allPerDay.get(k) || 0 }); }
  const forgotten = [...allSongs.values()].filter(s => s.plays >= 3 && s.last < nowMs - 60 * 864e5).sort((a, b) => b.plays - a.plays).slice(0, 8);
  const newArtists = days ? [...artists.entries()].filter(([k]) => (firstOfArtist.get(k) || 0) >= since)
    .map(([k, e]) => ({ ...e, first: firstOfArtist.get(k) })).sort((a, b) => b.plays - a.plays || b.first - a.first) : [];

  // listening sessions: plays less than 30 minutes apart (after the previous one ended) belong together
  const sessions = [];
  for (const r of rows) {
    const cur = sessions[sessions.length - 1];
    if (cur && r.at <= cur.end + 30 * 60000) { cur.ms += msOf(r); cur.plays++; cur.end = Math.max(cur.end, r.at + msOf(r)); }
    else sessions.push({ start: r.at, end: r.at + msOf(r), ms: msOf(r), plays: 1 });
  }
  const longestSession = sessions.reduce((b, x) => (!b || x.ms > b.ms ? x : b), null);
  const repeats = [...repeat.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([key, n]) => { const [id, day] = key.split('|'); return { song: songs.get(id), day, plays: n }; });
  const bestKey = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0];
  startups.sort((x, y) => x - y);
  const pct = n => (rows.length ? Math.round(n / rows.length * 100) : 0);
  return {
    days, plays: rows.length, ms: totalMs, measuredPlays: measured, uniqueSongs: songs.size, uniqueArtists: artists.size, uniqueAlbums: albums.size,
    streak, longestStreak, activeDays: perDay.size,
    topArtists: top(artists, 10), topSongs: top(songs, 10), topAlbums: top(albums, 8), byHour, byWeekday, heat, daily, weekly, calendar,
    bestDay: bestKey ? { day: bestKey[0], plays: bestKey[1], ms: perDayMs.get(bestKey[0]) } : null,
    completion: completionN ? completionSum / completionN : null, skips,
    devices: { pc: rows.length - phone, iphone: phone },
    habits: { nightOwl: pct(night), earlyBird: pct(early), weekend: pct(weekend) },
    sessions: { count: sessions.length, avgMs: sessions.length ? totalMs / sessions.length : 0, longest: longestSession },
    repeats, forgotten, newArtists: newArtists.slice(0, 12), newArtistCount: newArtists.length,
    likesAdded: likeTimes.filter(t => t >= since).length,
    medianStartupMs: startups.length ? startups[Math.floor(startups.length / 2)] : null,
    firstPlay: rows.length ? rows[0].at : null,
    firstEver: all.length ? { title: all[0].t.title, artists: all[0].t.artists, at: all[0].at } : null,
  };
}

module.exports = { computeStats };

;(window.OrbitCore = window.OrbitCore || {}).stats = module.exports;
})();
