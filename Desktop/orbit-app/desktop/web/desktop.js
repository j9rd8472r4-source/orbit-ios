'use strict';
// Orbit desktop 4.0: the iPhone app's native side, in the page. Loaded before every other script of the shared screens
// (desktop/shell.js puts it first in index.html), so they find what the iPhone app gives them:
//  - window.webkit.messageHandlers.orbit (the page's commands), window.orbitSaved (the library), window.orbitEngine
//  - the player (a port of ios/Orbit/Player.swift, hidden YouTube Music path): queue, attempts, recovery budget, autoplay,
//    history, sleep timer; the sound comes from the hidden YouTube Music window (desktop/ytm.js)
//  - the link to this PC's library (orbit.db, which the phone syncs with): linked once like a phone, synced every minute
//  - Settings › Your PC becomes "Pair your iPhone": a QR code for the phone's Camera, then the code and address to type
(function () {
  const D = window.orbitDesktop;
  if (!D) return;
  const info = D.info();
  window.orbitEngine = 'ytm';
  window.orbitDevice = 'desktop';
  window.orbitDesktopApp = true;
  window.APP_INFO = { version: info.version || '4.0.0', build: info.build || '' };
  try { window.orbitSaved = JSON.parse(D.library()); } catch { window.orbitSaved = null; }
  document.documentElement.classList.add('desktop');

  // ---------------------------------------------------------------- resting (5.0)
  // The window never slows down in the background (backgroundThrottling is off, so songs change on time), which also kept every
  // moving picture drawing while Orbit was minimised or closed to the tray. While it can't be seen, frames now wait here and run
  // when it comes back; the player, the phone link and saving use timers and carry on. window.orbitAsleep: for timers that draw.
  const frame = window.requestAnimationFrame.bind(window), unframe = window.cancelAnimationFrame.bind(window), held = new Map();
  let holdId = 0;
  window.orbitAsleep = false;
  window.requestAnimationFrame = f => { if (!window.orbitAsleep) return frame(f); held.set(--holdId, f); return holdId; };
  window.cancelAnimationFrame = id => { if (id < 0) held.delete(id); else unframe(id); };
  const rest = on => {
    if (window.orbitAsleep === !on) return;
    window.orbitAsleep = !on;
    document.documentElement.classList.toggle('asleep', !on);
    if (on && held.size) frame(t => { const ids = [...held.keys()]; for (const id of ids) { const f = held.get(id); held.delete(id); try { f?.(t); } catch (e) { console.error(e); } } });
  };
  D.onAwake?.(rest);
  for (const ev of ['pointermove', 'pointerdown', 'keydown']) window.addEventListener(ev, () => { if (window.orbitAsleep) rest(true); }, { capture: true, passive: true });   // someone is using the window, so it can be seen

  // The outline around a button is for moving with the Tab key only. A click, or a shortcut such as Space, never shows one.
  document.addEventListener('keydown', e => { if (e.key === 'Tab') document.documentElement.classList.add('by-tab'); }, true);
  for (const ev of ['pointerdown', 'wheel']) document.addEventListener(ev, () => document.documentElement.classList.remove('by-tab'), { capture: true, passive: true });

  const LINK = D.info().link || '127.0.0.1:47801';
  const call = (name, args = []) => window.orbitLocal.call(name, args);
  const js = v => JSON.parse(JSON.stringify(v));
  const now = () => Date.now();

  // ---------------------------------------------------------------- the player (Player.swift, YouTube Music path)
  const P = {
    queue: [], index: -1, playing: false, loading: false, position: 0, duration: 0, shuffle: false, repeat: 'off', error: '',
    attempt: 0, endCycle: 0, endedKey: '', wantPlay: true, queueSession: 0, radioBusy: '', radioSeeds: new Set(),
    recovered: false, terminal: false, progressAt: 0, attemptStart: 0, ids: new Map(), quietUntil: 0, ytmId: '',
    historyId: null, historyPending: null, listened: 0, lastTick: null, loadStarted: 0, watch: 0, warmTimer: 0,
    stopAfterSong: false, sleepTimer: 0, skipTo: null, parked: null, startAt: 0, timings: [], timingAttempt: -1, timingStart: 0,
  };
  try { P.timings = JSON.parse(localStorage.getItem('orbit.desk.timings') || '[]'); } catch { P.timings = []; }
  const ytm = (cmd, a, b) => D.ytm(cmd, a, b);
  const current = () => P.queue[P.index] || null;
  const upNext = () => (P.index >= 0 ? P.queue.slice(P.index + 1) : []);

  // Where the song is right now. The page's reports can reach Orbit late when the PC is busy or the window was minimised, so each
  // carries the moment it was measured (s.at, the same clock) and the time since then is added. Without it the lyrics ran late.
  const place = () => { const s = Number.isFinite(P.position) ? P.position : 0, late = P.playing && !P.loading && P.heardAt ? (now() - P.heardAt) / 1000 : 0; return late > 0 && late < 5 ? s + late : s; };
  let sentQueue = '\u0000', pushTimer = 0;
  function push() {
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = 0;
      const ids = P.queue.map(t => t.id).join(',');
      const s = { index: P.index, playing: P.playing, loading: P.loading, position: place(),
        duration: Number.isFinite(P.duration) ? P.duration : 0, shuffle: P.shuffle, repeat: P.repeat, error: P.error || '' };
      if (ids !== sentQueue) s.queue = js(P.queue);
      sentQueue = ids;
      if (window.orbitState) window.orbitState(s);
      nowPlaying(); keep();
    }, 60);
  }
  // The song in Windows' media flyout and on the keyboard's media keys (the hidden page's media session).
  let metaFor = '';
  function nowPlaying() {
    const t = current();
    if (!t || metaFor === t.id) return;
    metaFor = t.id;
    const artist = (t.artists || []).map(a => a && a.name).filter(Boolean).join(', ');
    ytm('meta', { title: t.title, artist, album: t.album || '', art: String(t.art || '').split('#')[0] });
    document.title = artist ? `${artist} - ${t.title}` : t.title;   // the window's name in the taskbar and Alt+Tab
  }

  // ---- where you were, for the next time Orbit opens (5.8, like Spotify): the queue and the song, paused at its second. Space or Play carries on.
  const QUEUE = 'orbit.desk.queue', SPOT = 'orbit.desk.spot', isSong = t => !!t && typeof t.title === 'string' && /^[A-Za-z0-9_-]{11}$/.test(t.id);
  let keptQueue = '', keptAt = 0, keptPlaying = null;
  function keep(now_) {
    const t = current(); if (!t) return;
    const near = Math.max(0, P.index - 200), key = `${near}:${P.queue.length}:${sentQueue}`, changed = key !== keptQueue;
    if (!now_ && !changed && keptPlaying === P.playing && now() - keptAt < 3000) return;
    try {
      if (changed) { localStorage.setItem(QUEUE, JSON.stringify(P.queue.slice(near, near + 1000))); keptQueue = key; }   // a very long queue: the part around the song
      localStorage.setItem(SPOT, JSON.stringify({ id: t.id, index: P.index - near, at: Math.round(place() * 10) / 10, duration: P.duration || 0, shuffle: P.shuffle, repeat: P.repeat }));
      keptAt = now(); keptPlaying = P.playing;
    } catch { /* full or private: Orbit just opens without a song */ }
  }
  function unpark() {
    try {
      const q = JSON.parse(localStorage.getItem(QUEUE) || '[]').filter(isSong), s = JSON.parse(localStorage.getItem(SPOT) || 'null');
      if (!s || !q.length) return;
      const i = q[s.index]?.id === s.id ? s.index : q.findIndex(t => t.id === s.id); if (i < 0) return;
      const d = +s.duration || +q[i].duration || 0, at = Math.max(0, +s.at || 0);
      P.queue = q; P.index = i; P.duration = d; P.position = d && at > d - 3 ? 0 : at; P.wantPlay = false; P.parked = { at: P.position };
      P.shuffle = !!s.shuffle; P.repeat = ['all', 'one'].includes(s.repeat) ? s.repeat : 'off';
    } catch { /* nothing usable was kept */ }
  }
  unpark();
  for (const ev of ['pagehide', 'beforeunload']) window.addEventListener(ev, () => keep(true));
  // its recording waits in the silent page, so Play starts at once
  async function warmParked() { const t = current(), p = P.parked; if (!t || !p) return; await findRecording(t); if (P.parked === p && current() === t) ytm('cue', P.ids.get(t.id) || t.id); }

  const shuffled = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // The queue is what you put in it, then the similar songs Orbit adds ("autoplay"). Yours always come first.
  const ownEnd = () => { const i = P.queue.findIndex((t, k) => k > P.index && t.source === 'autoplay'); return i < 0 ? P.queue.length : i; };
  function shuffleUpcoming() { const a = P.index + 1, z = ownEnd(); if (P.index >= 0 && a < z) P.queue = [...P.queue.slice(0, a), ...shuffled(P.queue.slice(a, z)), ...P.queue.slice(z)]; }

  function play(tracks, i = 0) {
    if (!Array.isArray(tracks) || !tracks[i]) return;
    P.queue = tracks.slice(0, 5000); P.index = i; P.queueSession++; P.radioSeeds.clear();
    if (P.shuffle) shuffleUpcoming();
    load();
  }
  function playNext(t) { if (P.index < 0) return play([t]); P.queue.splice(P.index + 1, 0, t); scheduleWarm(500); push(); }
  function addToQueue(t) { if (P.index < 0) return play([t]); P.queue.splice(ownEnd(), 0, t); scheduleWarm(500); push(); }
  function jump(i) { if (P.queue[i]) { P.index = i; load(); } }
  function move(from, to) {
    const c = P.index;
    if (!(from > c && to > c && P.queue[from] && P.queue[to] && from !== to)) return;
    P.queue.splice(to, 0, P.queue.splice(from, 1)[0]); scheduleWarm(500); push();
  }
  function remove(i) { if (i > P.index && P.queue[i]) { P.queue.splice(i, 1); scheduleWarm(500); push(); } }
  async function startRadio(seed) {
    play([seed]);
    const session = P.queueSession;
    const more = await call('radio', [seed.id]).catch(() => []);
    if (P.queueSession !== session) return;
    const known = new Set(P.queue.map(t => t.id)), fresh = (more || []).filter(t => !known.has(t.id));
    if (fresh.length) { P.queue.push(...fresh); scheduleWarm(500); push(); }
  }
  function toggleShuffle() { P.shuffle = !P.shuffle; if (P.shuffle) shuffleUpcoming(); scheduleWarm(500); push(); }
  function cycleRepeat() {
    P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat];
    if (P.repeat === 'all') { P.queue.length = ownEnd(); P.radioSeeds.clear(); }   // repeating your list: without the similar songs
    scheduleWarm(500); push();
  }

  function pause() {
    P.wantPlay = false;
    ytm('pause');
    if (P.loading || !P.loading) P.playing = false;
    push();
  }
  function resume() {
    if (!current()) return;
    P.wantPlay = true;
    if (P.parked) return load(P.parked.at);
    if (P.drop && P.drop.my === P.attempt) return pickUp(P.attempt);
    if (P.terminal && !P.loading) return load();   // the song failed for good: Play tries it afresh
    P.playing = true;
    ytm('play');
    push();
  }
  function toggle() {
    if (!current()) return;
    if (P.loading) return P.wantPlay ? pause() : resume();
    return P.playing ? pause() : resume();
  }
  function next() { if (window.OrbitDJ?.skip()) return; advance(false); }   // the DJ changes his set at the second skip in a row
  function previous() {
    if (P.position > 3 || P.index <= 0) return seek(0);
    P.index--; load();
  }
  function seek(s) {
    s = Math.max(0, +s || 0);
    if (P.parked) { P.parked.at = P.position = s; return push(); }   // not started yet: only the spot moves
    if (P.drop) P.drop.at = s;
    ytm('seek', s); P.quietUntil = now() + 1500;
    P.position = s; P.heardAt = 0; P.lastTick = null; P.skipTo = s; if (P.playing && !P.loading) watchSlow(P.attempt, s); push();
  }
  // Lyrics uploads now and then take 5 s or more to start, or to carry on after a skip; the song's own audio doesn't.
  // Nothing heard after 1.6 s: the song's own audio plays instead, from the same second, and from then on for this song.
  let slow = 0;
  function watchSlow(my, at) {
    clearTimeout(slow);
    const from = P.ytmId;
    slow = setTimeout(async () => {
      const t = current(), waiting = () => P.attempt === my && P.ytmId === from && P.wantPlay && !P.terminal && !P.drop && (P.loading || P.skipTo === at);
      if (!t || !waiting()) return;
      const own = await call('plainRecording', [t]).catch(() => null);
      if (!own || own === from || !waiting()) return;
      P.ids.set(t.id, own); P.ytmId = own; P.progressAt = now(); P.quietUntil = now() + 1500;
      if (P.loading) return ytm('load', own, at);
      P.drop = { my, at, tries: 0, timer: 0 }; pickUp(my);
    }, 1600);
  }
  function advance(auto) {
    if (P.index < 0) return;
    if (P.index + 1 < P.queue.length) { P.index++; load(); }
    else if (P.repeat === 'all' && P.queue.length) { P.index = 0; load(); }
    else autoplay(auto);
  }
  function trackEnded(my) {
    if (my !== P.attempt) return;
    const key = `${P.attempt}.${P.endCycle}`;
    if (P.endedKey === key) return;
    P.endedKey = key;
    if (P.repeat === 'one' && P.stopAfterSong) { P.stopAfterSong = false; return pause(); }
    if (P.repeat === 'one') {
      P.endCycle++; finishHistory(); P.historyPending = current(); P.loadStarted = now();
      seek(0); if (P.wantPlay) ytm('play');
    } else if (P.stopAfterSong) { P.stopAfterSong = false; advance(true); pause(); }
    else advance(true);
  }
  // End of the queue: similar songs, like Spotify (marked "autoplay" so the queue shows where your list ended).
  async function autoplay() {
    const seed = current();
    if (!seed) return;
    const session = P.queueSession;
    const take = (more, from) => {
      if (P.queueSession !== session || !current() || current().id !== seed.id) return true;
      const known = new Set(P.queue.map(t => t.id)), fresh = (more || []).filter(t => !known.has(t.id));
      if (!fresh.length) return false;
      P.radioSeeds.add(from);
      P.queue.push(...fresh.map(t => ({ ...t, source: 'autoplay' })));
      P.index++; load();
      return true;
    };
    const seeds = [seed, ...P.queue.slice().reverse().filter(t => t.id !== seed.id).slice(0, 4)].filter(t => !P.radioSeeds.has(t.id));
    for (const s of seeds) { const more = await call('radio', [s.id]).catch(() => []); if (take(more, s.id)) return; }
  }
  // The same songs, found while the last few of the queue play, so what comes next can always be seen.
  async function prepareRadio() {
    if (window.OrbitDJ?.on) return;   // MARS fills the queue himself, and takes similar songs in it for a list of yours, which ends him
    const seed = current();
    if (!seed || P.repeat !== 'off' || upNext().length > 3 || P.radioSeeds.has(seed.id) || P.radioBusy === seed.id) return;
    const session = P.queueSession;
    P.radioBusy = seed.id;
    const more = await call('radio', [seed.id]).catch(() => []);
    if (P.radioBusy === seed.id) P.radioBusy = '';
    if (P.queueSession !== session || !current() || current().id !== seed.id || P.repeat !== 'off') return;
    const known = new Set(P.queue.map(t => t.id)), fresh = (more || []).filter(t => !known.has(t.id));
    if (!fresh.length) return;
    P.radioSeeds.add(seed.id); P.queue.push(...fresh.map(t => ({ ...t, source: 'autoplay' }))); scheduleWarm(500); push();
  }
  // The next song's verified recording (official audio, uncensored, lyrics video) is found while this one plays.
  function scheduleWarm(ms) { clearTimeout(P.warmTimer); P.warmTimer = setTimeout(warmNext, ms); }
  function nextUp() {
    const u = upNext()[0]; if (u) return u;
    if (P.repeat === 'all' && P.queue.length > 1) return P.queue[0];
    return null;
  }
  // the exact time of every syllable is found while the song loads (desktop/lyric-ear.js); it needs the words for that
  window.OrbitRecording = id => P.ids.get(id) || id;
  if (D.wordSync) { const tell = () => D.wordSync(window.OrbitLab?.raw('wordSync') !== 'off').catch(() => {}); tell(); window.OrbitLab?.on(k => { if (k === 'wordSync') tell(); }); }
  const worded = new Set();
  async function wordsFor(t) {
    if (!D.lyricTimes || !t || window.OrbitLab?.raw('wordSync') === 'off' || worded.has(window.OrbitRecording(t.id))) return;
    if (worded.size > 40) worded.clear(); worded.add(window.OrbitRecording(t.id));
    let ly = lyricsCache.get(t.id); if (ly === undefined) { ly = await call('lyrics', t).catch(() => undefined); if (ly !== undefined) lyricsCache.set(t.id, ly); }
    if (ly) window.OrbitLyrics?.prepare(t, ly);
  }
  async function warmNext() {
    if (!current() || P.loading || P.parked) return;
    prepareRadio(); wordsFor(current());
    const n = nextUp();
    if (!n) return ytm('uncue');
    const my = P.attempt; await findRecording(n);
    if (my !== P.attempt || P.loading || nextUp() !== n) return;
    ytm('cue', P.ids.get(n.id) || n.id);   // loaded in the second hidden page, silent, so it starts at once
    wordsFor(n);
    const after = upNext()[1]; if (after) findRecording(after);   // two quick skips in a row: at least its recording is known
  }
  async function findRecording(t) {
    if (P.ids.has(t.id)) return;
    const found = await call('recordingFor', [t]).catch(() => null);
    if (typeof found === 'string' && /^[A-Za-z0-9_-]{11}$/.test(found)) { if (P.ids.size > 300) P.ids.clear(); P.ids.set(t.id, found); }
  }
  // Pointing at a song looks up its recording (what playing it does first), so a click on it starts at once. Looked up once
  // per song and kept, so this asks nothing extra for a song you then play. A pointer only passing over asks nothing.
  let aim = 0, aimed = null;
  const aimAt = (e, ms) => {
    const el = e.target.closest && e.target.closest('[data-play]');
    if (el === aimed && ms) return;
    aimed = el; clearTimeout(aim);
    const r = el && fromRef(el.dataset.play);
    if (r && r.track) aim = setTimeout(() => findRecording(r.track), ms);
  };
  document.addEventListener('pointerover', e => aimAt(e, 150), { passive: true });
  document.addEventListener('pointerdown', e => aimAt(e, 0), { passive: true });

  function load(at = 0) {
    const t = current();
    if (!t) return;
    const my = ++P.attempt; P.parked = null; P.startAt = at;
    P.endCycle = 0; if (P.drop) { clearTimeout(P.drop.timer); P.drop = null; }
    finishTiming('replaced'); finishHistory(); P.historyPending = null;
    P.wantPlay = true; P.loading = true; P.playing = true; P.error = ''; P.position = at; P.heardAt = 0; P.duration = t.duration || 0; P.loadStarted = now();
    push();
    beginTiming(my, t, 'ytm');
    P.recovered = false; P.terminal = false; P.skipTo = null; P.attemptStart = now(); P.progressAt = now(); P.quietUntil = now() + 1500;
    watchdog(my);
    const known = P.ids.get(t.id);
    if (known) { P.ytmId = known; wordsFor(t); ytm('load', known, at); return watchSlow(my, at); }
    P.ytmId = t.id;
    Promise.race([call('recordingFor', [t]).catch(() => null), new Promise(r => setTimeout(() => r(null), 1500))]).then(found => {
      if (P.attempt !== my || P.terminal) return;
      const ok = typeof found === 'string' && /^[A-Za-z0-9_-]{11}$/.test(found) ? found : null;
      if (ok) P.ids.set(t.id, ok);
      P.ytmId = ok || t.id; wordsFor(t); P.progressAt = now();
      ytm('load', P.ytmId, at); watchSlow(my, at);
    });
  }
  // Every 2 s while starting: 10 s with no sign of progress = the one recovery, or the end; 25 s after the tap = the end.
  function watchdog(my) {
    clearTimeout(P.watch);
    P.watch = setTimeout(() => {
      if (P.attempt !== my || !P.loading || P.terminal) return;
      if (!P.wantPlay) { P.progressAt = now(); P.attemptStart += 2000; return watchdog(my); }
      if (now() - P.attemptStart > 25000 || now() - P.progressAt > 10000) return fail("YouTube Music didn't start this song.", my);
      watchdog(my);
    }, 2000);
  }
  function fail(message, my) {
    const t = current();
    if (my !== P.attempt || P.terminal || !t) return;
    const failedIndex = P.index;
    if (!P.recovered && now() - P.attemptStart < 20000) {
      P.recovered = true;
      finishTiming('retried'); beginTiming(my, t, 'ytm-retry');
      P.ids.delete(t.id); P.ytmId = t.id; P.progressAt = now(); P.quietUntil = now() + 1500;
      ytm('reload', t.id, P.startAt);
      return watchdog(my);
    }
    P.terminal = true; clearTimeout(P.watch); ytm('stop');
    finishTiming('failed');
    P.loading = false; P.playing = false; P.error = message; push();
    setTimeout(() => { if (P.attempt === my && P.index === failedIndex && P.index + 1 < P.queue.length) { P.index++; load(); } }, 2000);
  }
  // Load the dropped song again where it stopped: in the page first, then with a fresh page, then on to the next song.
  function pickUp(my) {
    const d = P.drop, t = current();
    if (!d || d.my !== my || my !== P.attempt || !t || !P.wantPlay) return;
    clearTimeout(d.timer);
    if (++d.tries > 3) { P.drop = null; P.recovered = true; return fail('YouTube Music dropped this song.', my); }
    P.quietUntil = now() + 1500; P.playing = true;
    ytm(d.tries === 1 ? 'load' : 'reload', P.ytmId, d.at);
    d.timer = setTimeout(() => pickUp(my), 12000);
    push();
  }
  function onYtm(s) {
    const t = current();
    if (!t) { if (!s.paused && !s.ad) ytm('pause'); return; }
    const my = P.attempt;
    if (s.event === 'error') {
      if (String(s.message || '').startsWith('play:')) return;
      if (!s.id || s.id === P.ytmId) fail(s.message || "YouTube Music couldn't play this song.", my);
      return;
    }
    if (P.loading && (s.event === 'accepted' || s.event === 'loadedmetadata' || s.event === 'waiting' || (s.id === P.ytmId && s.d > 0))) P.progressAt = now();
    if (s.event === 'accepted') return;
    if (s.id !== P.ytmId) { if (!s.paused && !s.ad && !P.loading && !P.drop) ytm('pause'); return; }   // the site's own autoplay: Orbit picks the next song
    if (s.ad) return;
    if (s.d > 0 && Number.isFinite(s.d)) P.duration = s.d;
    const quiet = now() < P.quietUntil;
    if (P.loading) {
      if (!s.paused && s.t > 0) {
        clearTimeout(P.watch);
        P.loading = false; P.playing = true;
        markTiming(my, x => { x.readyMs = msSince(); }); markPlaying(my);
        P.historyPending = t; P.position = s.t; P.heardAt = s.at || 0;
        if (!P.wantPlay) { ytm('pause'); P.playing = false; }
        push(); scheduleWarm(1200);
      } else if (s.paused && s.d > 0 && !quiet) {
        if (P.wantPlay) ytm('play');
        else { clearTimeout(P.watch); P.loading = false; P.playing = false; P.historyPending = t; push(); }
      }
      return;
    }
    // YouTube's player now and then drops a song part-way (its stream fails, and it empties the video without an
    // "ended" or an "error"). Orbit notices and carries on from the same second instead of sitting silent.
    if (P.drop) {
      if (P.drop.my !== my) P.drop = null;
      else if (s.paused || !(s.d > 0) || s.t < P.drop.at - 4) return;
      else { clearTimeout(P.drop.timer); P.drop = null; P.playing = true; P.lastTick = null; }
    } else if (!(s.d > 0) && s.t === 0 && P.position > 1) {
      P.drop = { my, at: P.position, tries: 0, timer: 0 };
      if (P.playing) { P.wantPlay = true; pickUp(my); } else push();   // paused: it is picked up when you press play
      return;
    }
    if ((s.ended || s.event === 'ended') && !quiet) return trackEnded(my);
    if (s.event === 'playing') P.wantPlay = true; else if (s.event === 'pause' && !s.ended) P.wantPlay = false;
    const playing = !s.paused, tt = s.t;
    if (P.playing && P.lastTick != null && tt > P.lastTick && tt - P.lastTick < 2) P.listened += tt - P.lastTick;
    P.lastTick = tt; P.position = tt; P.heardAt = s.at || 0;
    if (P.skipTo != null && playing && tt > P.skipTo + 0.05) P.skipTo = null;
    if (P.historyPending && P.historyPending.id === t.id && playing && tt > 0.3) { const h = P.historyPending; P.historyPending = null; startHistory(h); }
    const still = !playing && !P.playing && tt === P.sentAt;   // paused: the page has nothing new to draw
    P.playing = playing; P.sentAt = tt;
    if (!still) push();
  }
  D.onYtmState(onYtm);
  D.onYtmRemote(r => { if (r === 'next') next(); else if (r === 'previous') previous(); else if (r === 'play') resume(); else if (r === 'pause') pause(); });

  // History: the desktop's own plays, in local.js (synced to orbit.db with device 'desktop', so the phone's stats see them).
  function startHistory(t) {
    const ms = now() - P.loadStarted;
    P.listened = 0; P.lastTick = null;
    call('addHistory', [t, ms]).then(id => { P.historyId = id; }).catch(() => {});
  }
  function finishHistory() {
    if (P.historyId == null) return;
    call('setListened', [P.historyId, Math.round(P.listened * 1000)]).catch(() => {});
    P.historyId = null;
  }

  // Start timings (Settings › Playback timings)
  const msSince = () => Math.round(performance.now() - P.timingStart);
  const saveTimings = () => { try { localStorage.setItem('orbit.desk.timings', JSON.stringify(P.timings.slice(-80))); } catch { /* ignore */ } };
  function beginTiming(my, t, via) { P.timingAttempt = my; P.timingStart = performance.now(); P.timings.push({ at: now(), id: t.id, title: t.title, via, outcome: 'pending' }); if (P.timings.length > 80) P.timings.splice(0, P.timings.length - 80); }
  function markTiming(my, f) { if (my === P.timingAttempt && P.timings.length) f(P.timings[P.timings.length - 1]); }
  function markPlaying(my) { const last = P.timings[P.timings.length - 1]; if (my !== P.timingAttempt || !last || last.outcome !== 'pending') return; last.playingMs = msSince(); last.outcome = 'playing'; saveTimings(); }
  function finishTiming(outcome) { const last = P.timings[P.timings.length - 1]; if (last && last.outcome === 'pending') { last.outcome = outcome; saveTimings(); } }

  function setSleep(minutes, endOfSong) {
    clearTimeout(P.sleepTimer);
    P.stopAfterSong = !!endOfSong;
    if (Number.isFinite(+minutes) && +minutes > 0) P.sleepTimer = setTimeout(() => pause(), +minutes * 60000);
  }

  // Volume: the phone has buttons for it; here the keyboard (Up/Down) and the bar's control.
  let volume = Math.max(0, Math.min(1, +(localStorage.getItem('orbit.desk.volume') ?? 0.8)));
  function setVolume(v) { volume = Math.max(0, Math.min(1, v)); localStorage.setItem('orbit.desk.volume', String(volume)); ytm('volume', volume); }
  setTimeout(() => ytm('volume', volume), 0);

  // ---------------------------------------------------------------- the page's commands (WebShell.swift's switch)
  const handlers = {
    ready() { sentQueue = '\u0000'; push(); if (window.orbitOffline) window.orbitOffline({ ids: [], bytes: 0 }); },
    shown() { setTimeout(() => { ytm('prepare'); warmParked(); }, 1200); },
    save(d) { D.save(d.data); },
    play(d) { play(d.tracks, d.index || 0); window.dispatchEvent(new Event('orbit-play')); },   // studio.js opens Now playing
    toggle, next, previous,
    seek(d) { seek(d.seconds); },
    jump(d) { jump(d.index); },
    remove(d) { remove(d.index); },
    move(d) { move(d.from, d.to); },
    playNext(d) { if (d.track) playNext(d.track); },
    addToQueue(d) { if (d.track) addToQueue(d.track); },
    radio(d) { if (d.track) startRadio(d.track); },
    shuffle: toggleShuffle,
    repeat: cycleRepeat,
    sleep(d) { setSleep(d.minutes, d.endOfSong); },
    open(d) { D.open(d.url); },
    copyText(d) { D.copy(d.text); },
    playbackTimings() { if (window.orbitPlaybackTimings) window.orbitPlaybackTimings(js(P.timings)); },
    async pickCover(d) { const data = await D.pickImage(); if (data && window.orbitCoverPicked) window.orbitCoverPicked({ id: d.id, data }); },
    async sharePoster(d) { const f = await D.savePng(d.png, `orbit-stats-${new Date().toISOString().slice(0, 10)}.png`); if (f) toastSoon('Poster saved'); },
    offline() {}, haptic() {}, airplay() {}, lockLyrics() {},
  };
  window.webkit = { messageHandlers: { orbit: { postMessage(m) {
    if (!m || typeof m.cmd !== 'string' || !Object.hasOwn(handlers, m.cmd)) return;
    try { const r = handlers[m.cmd](m); if (r && r.catch) r.catch(() => {}); } catch (e) { console.warn('orbit', m.cmd, e); }
  } } } };
  window.orbitDesktopPlayer = { P, toggle, next, previous, seek, setVolume, get volume() { return volume; } };

  function toastSoon(msg) { const el = document.getElementById('toast'); if (!el) return; el.textContent = msg; el.hidden = false; setTimeout(() => { el.hidden = true; }, 2600); }

  // ---------------------------------------------------------------- the link to this PC's library
  let pairing = null;
  async function ensureLinked() {
    pairing = await D.pairing().catch(() => null);
    if (!pairing || !window.orbitLocal) return;
    const st = await call('pcStatus').catch(() => null);
    const code = String(pairing.code || '').replace(/[^A-Z0-9]/gi, '');
    if (!st || !st.linked || st.host !== LINK || /code has changed/i.test(st.error || '')) {
      await call('linkPc', [LINK, code]).catch(e => console.warn('desktop link:', e.message));
      window.dispatchEvent(new Event('orbit-synced'));
    }
  }
  const syncNow = () => call('syncNow').then(st => { if (st && /code has changed/i.test(st.problem || '')) ensureLinked(); }).catch(() => {});
  setInterval(syncNow, 60000);
  window.addEventListener('focus', () => syncNow());

  // ---------------------------------------------------------------- Settings › "Pair your iPhone" (QR code first, then the code)
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = ms => { const s = Math.round((now() - ms) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
  function pairHtml(p) {
    if (!p) return '<p class="desk-p">Looking for the link…</p>';
    const addr = p.addresses || [];
    const lan = addr.filter(a => !a.tailscale), ts = addr.filter(a => a.tailscale);
    const status = !p.access ? '<span class="dot off"></span>iPhone access is off: the phone can\'t link or sync.'
      : p.on ? `<span class="dot on"></span>Ready. ${p.lastPhone ? `Your phone last ${p.lastPhone.what === 'sync' ? 'synced' : 'checked in'} ${ago(p.lastPhone.at)} (${esc(p.lastPhone.from)}).` : 'No phone has connected since Orbit started.'}`
      : `<span class="dot bad"></span>The link isn't running${p.error ? `: ${esc(String(p.error).replace(/\.$/, ''))}` : ''}. Orbit tries again every 20 s.`;
    return `<div class="desk-pairing">
      <p class="desk-status">${status}</p>
      ${p.qr && p.access && p.on ? `<div class="desk-qr">${p.qr}<div><b>Scan with your iPhone's Camera</b><p class="desk-p">It opens a page with your link line: tap Copy, then paste it in Orbit › Settings › Your PC › Link a PC. Or type the code below.</p></div></div>` : ''}
      <div class="desk-code"><small>Pairing code</small><b>${esc(p.code)}</b><button class="btn" data-copy="${esc(String(p.code).replace(/-/g, ''))}">Copy</button></div>
      <div class="desk-addr"><small>PC address</small>${lan.length ? lan.map(a => `<b>${esc(a.address)}</b>`).join('') : '<em>No network right now</em>'}${ts.length ? `<span class="ts">Tailscale (works away from home): ${ts.map(a => `<b>${esc(a.address)}</b>`).join(' ')}</span>` : ''}</div>
      ${lan[0] ? `<div class="desk-code"><small>One-step link (paste into the phone's address box)</small><b class="small">${esc(p.code)} @ ${esc(lan[0].address)}:${esc(String(p.port || 47800))}</b><button class="btn" data-copy="${esc(p.code)} @ ${esc(lan[0].address)}:${esc(String(p.port || 47800))}" data-copy-what="Link line">Copy</button></div>` : ''}
      <ol class="desk-steps"><li>Phone on the same Wi-Fi as this PC (or Tailscale on both).</li><li>Orbit on the phone › Settings › <b>Your PC</b> › <b>Link a PC</b>.</li><li>Type the address and the code above. Allow Local Network if iOS asks.</li></ol>
      <p class="desk-p">Linking copies this PC's playlists, liked songs and plays to the phone, then keeps both in sync.</p>
      <div class="desk-btns">
        <button class="btn" data-pair-act="access">${p.access ? 'Turn iPhone access off' : 'Turn iPhone access on'}</button>
        <button class="btn" data-pair-act="restart">Restart link</button>
        <button class="btn danger" data-pair-act="newCode">New code</button>
      </div>
      <p class="desk-p dim">New code disconnects every linked phone until you type the new one. Your library stays on both.</p>
    </div>`;
  }
  function wirePair(root, redraw) {
    root.querySelectorAll('[data-copy]').forEach(b => { b.onclick = () => { D.copy(b.dataset.copy); toastSoon((b.dataset.copyWhat || 'Code') + ' copied'); }; });
    root.querySelectorAll('[data-pair-act]').forEach(b => { b.onclick = async () => {
      const a = b.dataset.pairAct;
      if (a === 'newCode' && !window.confirm('Make a new pairing code? Linked phones stop syncing until you type it on them.')) return;
      pairing = await D.pairingAction(a, a === 'access' ? !(pairing && pairing.access) : false);
      if (a === 'newCode') ensureLinked();
      redraw();
    }; });
  }
  // The phone synced a change: this window follows at once. (Several requests in a row are one sync.)
  let follow = 0;
  D.onLibraryChanged?.(() => { clearTimeout(follow); follow = setTimeout(() => call('syncNow').catch(() => {}), 400); });

  // Settings › Library › Deleted playlists. Folded away and without a count: opening it loads the list.
  const DAY = 86400e3, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  window.OrbitDeleted = () => {
    const box = document.createElement('details'); box.className = 'desk-deleted'; box.innerHTML = '<summary>Deleted playlists</summary><div></div>';
    const out = box.lastChild;
    const draw = d => {
      const left = p => { const n = Math.ceil((p.expiresAt - now()) / DAY); return n <= 1 ? 'less than a day left' : `${n} days left`; };
      out.innerHTML = `<p class="desk-p">A playlist you delete, here or on your iPhone, is kept on this PC until its time runs out. Restoring one brings it back on every linked device.</p>
        <div class="dd-keep" role="group" aria-label="Keep deleted playlists for"><span>Keep for</span>${d.choices.map(n => `<button type="button" class="chip${n === d.keepDays ? ' on' : ''}" data-dd-keep="${n}" aria-pressed="${n === d.keepDays}">${n} days</button>`).join('')}<small>Counts from the next one you delete</small></div>
        ${d.lists.map(p => `<div class="dd-row">${p.art ? `<img src="${esc(p.art)}" alt="">` : '<i></i>'}<span><b>${esc(p.name)}</b><small>${plural(p.count, 'song')}, deleted ${ago(p.deletedAt)}${p.source === 'iphone' ? ' on your iPhone' : ' on this PC'}, ${left(p)}</small></span><button type="button" class="btn" data-dd-back="${p.id}" aria-label="Restore ${esc(p.name)}">Restore</button></div>`).join('') || '<p class="desk-p">No deleted playlists right now.</p>'}`;
    };
    const load = async (action, n) => { try { draw(await D.deleted(action, n)); } catch { out.innerHTML = '<p class="desk-p">Couldn\'t read the deleted playlists. Close this and open it again.</p>'; } };
    box.addEventListener('toggle', () => { if (box.open) load('list'); });
    out.addEventListener('click', async e => {
      const keep = e.target.closest('[data-dd-keep]'), back = e.target.closest('[data-dd-back]');
      if (keep) return load('keep', keep.dataset.ddKeep);
      if (!back || back.disabled) return;
      back.disabled = true;
      const r = await D.deleted('restore', back.dataset.ddBack).catch(() => null);
      if (r) await call('syncNow').catch(() => {});
      toastSoon(r ? `Restored ${r.name}` : 'That playlist couldn\'t be restored');
      load('list');
    });
    return box;
  };

  // Settings › Your PC: on the desktop, this is the pairing screen (the window's own link is internal).
  function patchSettings() {
    document.querySelectorAll('.set-pc:not([data-desk])').forEach(box => {
      box.dataset.desk = '1';
      const grp = box.closest('.set-grp, section, .grp');
      const title = grp && grp.querySelector('h2, h3, .grp-title');
      if (title && /your pc/i.test(title.textContent)) title.textContent = 'Pair your iPhone';
      const draw = () => { box.innerHTML = pairHtml(pairing); wirePair(box, draw); };
      draw();
    });
    document.querySelectorAll('.set-note').forEach(n => { if (/installs next to Orbit/.test(n.textContent)) n.textContent = 'Orbit for Windows: the same Orbit as on your phone, with this PC\'s library.'; });
  }
  D.onPairing(p => { pairing = p; document.querySelectorAll('.set-pc[data-desk]').forEach(b => { b.innerHTML = pairHtml(p); wirePair(b, () => { b.innerHTML = pairHtml(pairing); }); }); });

  // Keyboard: Space play/pause, Ctrl+Left/Right previous/next, Up/Down volume.
  document.addEventListener('keydown', e => {
    if (e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (e.ctrlKey && e.key === 'ArrowRight') next();
    else if (e.ctrlKey && e.key === 'ArrowLeft') previous();
    else if (e.key === 'ArrowUp') { e.preventDefault(); setVolume(volume + 0.05); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setVolume(volume - 0.05); }
  });

  document.addEventListener('DOMContentLoaded', () => {
    document.body.insertAdjacentHTML('afterbegin', '<div id="desk-drag"></div>');
    new MutationObserver(() => patchSettings()).observe(document.body, { childList: true, subtree: true });
    setTimeout(() => ensureLinked().then(() => syncNow()), 600);
  });
})();
