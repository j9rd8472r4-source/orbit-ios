'use strict';
// Orbit for iPhone, MARS the DJ on the page: his tile on Home, his place in the bar, his head over the cover in the full player, and the line he
// types when a new set starts. What he plays is in mars-mind.js, how he looks is in mars-art.js. The player itself stays as it is: he never
// covers the cover or the words, and he is only drawn where he can be seen.
(() => {
  const A = window.OrbitMarsArt, M = window.OrbitMarsMind, still = window.OrbitStill, { ease, mix, clamp } = A, pl = document.getElementById('player'), KEY = 'orbit.mars';
  const STANDS = true;   // false: for a new set he keeps his head over the cover and types his line in the song's panel, without standing up
  const AHEAD = 3;       // sets that wait in the queue: with the phone locked the page sleeps, and the music has to go on without it
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }, put = (e, t) => { if (e && e.textContent !== t) e.textContent = t; }, now = () => performance.now() / 1000;
  const own = (() => { try { const d = JSON.parse(localStorage.getItem(KEY) || '{}'); return { plays: Array.isArray(d.plays) ? d.plays : [], on: d.on || null }; } catch { return { plays: [], on: null }; } })();
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(own)); } catch { /* full: he only forgets what he played */ } };
  const open = () => pl.classList.contains('open'), pic = () => open() && npView === 'art';

  // ---- what he needs from Orbit
  const looks = () => { try { const v = JSON.parse(localStorage.getItem('orbit.vibes') || '{}'); return { ...v.found, ...v.mine }; } catch { return {}; } }, kinds = new Map();   // kinds: artist -> genre
  let modes = null, lib = null, libAt = 0, opening = false;
  const host = {
    state() { const t = current(); return { id: t ? t.id : '', index: P.index, queue: P.queue.map(x => x.id), at: P.loading ? 0 : songClock(), len: P.duration || t?.duration || 0, playing: P.playing }; },
    async pick(kind, used) {
      if (!lib || Date.now() - libAt > 6e4) { lib = await call('djLibrary'); libAt = Date.now(); } const seen = looks();
      // how a song feels: the look Orbit gave it when it heard it, or else what kind of music the artist makes (Apple is asked for a few at a time)
      let left = 6; const feel = async t => { if (seen[t.id]) return M.feelOf(seen[t.id]); const a = (t.artists || [])[0]?.name; if (!a) return ''; if (!kinds.has(a)) { if (left-- <= 0) return ''; const g = await Promise.race([window.OrbitMeta.artistGenre(a), new Promise(r => setTimeout(r, 4000, null))]); if (g == null) return ''; kinds.set(a, g); } return M.feelOf('', kinds.get(a)); };
      return M.pick(kind, lib, { used, his: own.plays, feel, fresh: s => call('djFresh', s.id), near: s => call('djNear', s.id) });
    },
    play: tracks => send('play', { tracks, index: 0 }), add: tracks => tracks.forEach(t => send('addToQueue', { track: t })), jump: i => send('jump', { index: i }),
    // shuffle and repeat mean nothing to a DJ: both go off, and come back when he stops
    modes(off) { const n = { off: 0, all: 1, one: 2 }; if (off) { modes = { shuffle: P.shuffle, repeat: P.repeat }; if (P.shuffle) send('shuffle'); for (let i = n[P.repeat]; i && i < 3; i++) send('repeat'); } else if (modes) { if (modes.shuffle && !P.shuffle) send('shuffle'); if (P.repeat === 'off') for (let i = 0; i < n[modes.repeat]; i++) send('repeat'); modes = null; } },
    mark(id, ago = 0) { own.plays.push([id, Date.now() - ago]); own.plays = own.plays.slice(-1500); store(); },
    say(what, kind) {
      if (what === 'none') toast(kind === 'new' ? 'MARS needs the internet to find new songs.' : flow.on ? 'MARS has nothing more like that. Try another one.' : 'Like or play some songs first, then MARS has something to work with.');
      if (what === 'set') { S.line = flow.line.text; S.lineAt = now(); S.stand = 0; S.cut = false; if (opening) { opening = false; requestAnimationFrame(() => { npView = 'art'; openPlayer(); }); } }
      if (what === 'stop') { S.line = ''; if (playingFrom?.kind === 'MARS') playingFrom = null; }
      if (what !== 'wait') { const k = flow.keep(); own.on = k && { ...k, modes, at: Date.now() }; store(); }
      dress(); wake();
    },
  };
  const flow = new M.Flow(host, { ahead: AHEAD }), begin = () => { if (flow.on || flow.busy) return; opening = true; flow.start(); };
  function ask() {
    const items = [['Just my favourites', 'repeat'], ['Something slow', 'slow'], ['Louder', 'loud'], ['Songs I forgot about', 'back'], ['New songs for me', 'new']];
    sheet('<div class="sheet-title">What do you want to hear?<small>MARS plays a new set</small></div>', [...items, ['', '', 'sep'], ['Stop MARS', 'stop', 'danger']], k => { if (k === 'stop') flow.stop(); else if (k) flow.ask(k); });
  }
  // one button: a tap is a new set, holding it asks what you want. (VoiceOver presses it as a normal button)
  function press(b) {
    let held = 0, long = false; const eat = e => { e.stopPropagation(); e.preventDefault(); }, done = () => { removeEventListener('pointerup', done, true); removeEventListener('pointercancel', done, true); setTimeout(() => { removeEventListener('click', eat, true); long = false; }, 80); };   // letting go isn't also a tap on what opened under the finger
    const up = () => { clearTimeout(held); b.classList.remove('down'); };
    b.addEventListener('pointerdown', e => { e.stopPropagation(); long = false; b.classList.add('down'); clearTimeout(held); held = setTimeout(() => { b.classList.remove('down'); if (flow.on) { long = true; addEventListener('click', eat, true); addEventListener('pointerup', done, true); addEventListener('pointercancel', done, true); ask(); } }, 420); });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, up); b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('click', e => { e.stopPropagation(); if (long) { long = false; return; } if (flow.busy) return; buzz('medium'); flow.on ? flow.change() : begin(); }); return b;
  }

  // ---- what he moves to: the beats and the drums Orbit hears in the song, or a steady count until it has heard them
  const S = { t: 0, beat: 0, kick: 0, lv: [0, 0, 0, 0, 0, 0], e: .6, A: '#ff6240', song: {}, play: false, live: true, talk: false, line: '', lineAt: -99, stand: 0, calm: false };
  let was = null, songId = '', turned = -9, duck = 1; const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join(''), covers = new Map();
  function coverOf(t) {
    let s = covers.get(t.id); if (s) return s; if (covers.size > 12) covers.delete(covers.keys().next().value); covers.set(t.id, s = { im: null, A: '#ff6240' }); const u = safeImg(t.art);
    if (u) { OrbitTerm.load(u).then(im => { s.im = im; }).catch(() => {}); window.OrbitCoverTones?.(u).then(c => { if (c) s.A = hex(c[0]); }).catch(() => {}); } return s;
  }
  let grid = null; function beatAt(t) {
    const e = window.OrbitEar?.now?.(); let g = grid && grid.e === e ? grid.g : null; if (e && !g) { try { g = e.beats?.(); } catch { /* not heard yet */ } if (g) grid = { e, g }; }
    if (!g || g.length < 9) return t * 1.9; let a = 0, b = g.length - 1; while (b - a > 1) { const m = a + b >> 1; if (g[m][0] <= t) a = m; else b = m; } return a + clamp((t - g[a][0]) / Math.max(.1, g[b][0] - g[a][0]));
  }
  function feelIt(dt) {
    const t = current(), at = songClock(), on = flow.on; S.t += dt; S.calm = still.matches; S.play = on && P.playing && !flow.busy; S.talk = !!S.line && now() - S.lineAt < S.line.length * .032;
    if (t) { const s = coverOf(t); if (t.id !== songId) { was = S.song; songId = t.id; turned = now(); S.song = s; } S.A = s.A; } S.e = mix(S.e, on ? flow.cur?.e ?? .6 : .5, 1 - Math.exp(-dt * 5)); if (P.playing && t) S.beat = beatAt(at);
    const d = S.play && !S.calm && window.OrbitEar ? window.OrbitEar.drive(at) : null, p = S.beat % 1; S.kick = S.play ? (d ? clamp(d.kick || 0) : Math.exp(-p * 4.5) * (.35 + .6 * S.e)) : 0;
    for (let i = 0; i < 6; i++) S.lv[i] = mix(S.lv[i], S.play && !S.calm ? clamp(.22 + .3 * S.e * (.5 + .5 * Math.sin(S.beat * Math.PI * [1, 2, .5, 4, 1.5, 3][i] + i * 2)) + S.kick * [.5, .3, .15, .4, .2, .3][i]) : .04, 1 - Math.exp(-dt * 14));
  }
  // while a song changes his beams turn over, one after the other
  const opts = () => { const c = (now() - turned) / 1.3; return { d: A.dance(S), c: flow.on && c < 1 && !S.calm ? c : null, from: was, to: S.song }; };
  const canvas = cls => { const c = mk('canvas', cls); c.setAttribute('aria-hidden', 'true'); return [c, c.getContext('2d')]; }, size = (c, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } };

  // ---- Home: the first tile, one red piece with a small night in it
  const tile = press(mk('button', 'mars-tile')), [tileCv, tileG] = canvas(), tileT = mk('b'); tile.type = 'button'; tileT.append(mk('span', '', 'MARS'), mk('small')); tile.append(tileCv, tileT);
  function home(h) { if (!h) return; h.prepend(tile); dress(); requestAnimationFrame(drawTile); }
  function drawTile() { const W = Math.ceil(tile.clientWidth / 2); if (!W) return; size(tileCv, W, 32); A.tile(tileG, S, W, 32, opts()); }

  // ---- the bar: close up, in the place of the small cover
  const [barCv, barG] = canvas('mars-bar'), bubble = mk('p', 'mars-say'); bubble.hidden = true; bubble.setAttribute('aria-live', 'polite');
  function drawBar() { const a = document.querySelector('#mini .mini-art'); if (!a) return; if (barCv.parentNode !== a) a.append(barCv); size(barCv, 22, 22); A.close(barG, S, 22, opts()); }

  // ---- the full player: his head over the edge of the cover. For a new set he stands up behind it, types his line, and is gone before anyone sings
  const btn = press(mk('button', 'mars-btn')), [head, headG] = canvas('mars-head'), [body, bodyG] = canvas('mars-up'), line = mk('p', 'mars-line'); btn.type = 'button'; btn.append(mk('b'), mk('small')); size(head, 64, 15);
  const first = { id: '', of: null, t: null }, firstWord = () => { const t = current(), ly = t && lyricsCache.get(t.id); if (!ly || !ly.synced?.length) return null; if (first.id !== t.id || first.of !== ly) Object.assign(first, { id: t.id, of: ly, t: window.OrbitLyrics.model(ly, P.duration || t.duration || 0)?.lines?.[0]?.t ?? null }); return first.t == null ? null : first.t - window.OrbitLyrics.offOf(t.id); };
  function type(box, on) { const t = on ? S.line : '', s = S.calm ? t : t.slice(0, Math.floor((now() - S.lineAt) / .032)); put(box, s); if (box.hidden !== !s) box.hidden = !s; }
  // only in the player's standard layout, where the cover stands under the picture
  const shown = () => pl.dataset.layout === 'horizon' && !pl.classList.contains('cover-off');
  function drawBig(dt) {
    const art = shown() && pl.querySelector('.fp-info .fp-art'), sky = pl.querySelector('.fp-stage > .fp-sky'); if (!art || !sky) { S.shown = false; for (const e of [head, body, line]) e.remove(); return; }
    if (head.parentNode !== art) art.append(head); if (body.parentNode !== sky.parentNode) sky.after(body, line);
    const sing = firstWord(), at = songClock(), soon = sing != null && !P.loading && at > sing - .8, old = now() - S.lineAt, show = !!S.line && old < S.line.length * .032 + 2.6 && !soon && at < 20;
    S.stand = clamp(S.stand + (show && STANDS ? 1 : -1) * dt / .32); const up = S.calm ? +(show && STANDS) : ease(S.stand), c = (now() - turned) / .7;
    duck = clamp(duck + (S.stand > .04 || (c < .45 && !S.calm) ? -1 : 1) * dt / .22); headG.clearRect(0, 0, 64, 15); if (duck > .01) A.headOver(headG, S, 64, 15, ease(duck));
    sky.classList.toggle('mars-hush', up > .02 && !soon); body.hidden = up < .01; if (up >= .01) {
      const Z = 3, h = sky.clientHeight, top = pl.querySelector('.fp-top').offsetHeight, H = Math.floor(Math.min(112, (h - top - 76) / Z)), W = Math.ceil(sky.clientWidth / Z), T = Math.ceil(H * 1.06) + 6, o = opts(); size(body, W, T); body.style.width = W * Z + 'px'; body.style.height = T * Z + 'px'; body.style.top = h - T * Z + 'px'; bodyG.clearRect(0, 0, W, T);
      A.figure(bodyG, S, { ...o, x: W / 2, y: T + 4 + (1 - up) * H - (up > .9 ? o.d.hop : 0), L: H, lean: up > .9 ? o.d.lean * .5 : 0 }); line.style.top = top + 6 + 'px'; }
    if (S.line && !show && old < S.line.length * .032 + 1.2) S.cut = true;   // the singing began before you could read it: it goes on in the song's panel
    S.shown = show && STANDS; type(line, S.shown && S.stand > .8);
  }
  // how much room his head takes at the bottom of the picture (retro-term.js keeps the words and the meters out of it)
  const room = box => (flow.on && shown() && box.parentNode?.classList.contains('fp-stage') && !/low|dimmed/.test(box.className) ? 44 : 0);

  // ---- the words and buttons that say he is on. Only touched when something changed
  function dress() {
    const on = flow.on, set = flow.cur, busy = flow.busy; document.documentElement.classList.toggle('mars-on', on); put(tileT.lastChild, busy ? 'finding songs' : on ? set.name : 'your DJ'); tile.setAttribute('aria-label', busy ? 'MARS is finding songs' : on ? 'MARS, play a new set. Hold to ask' : 'Start MARS, your DJ');
    if (!on) { for (const e of [barCv, btn, bubble, head, body, line]) e.remove(); pl.classList.remove('djing'); pl.querySelector('.mars-hush')?.classList.remove('mars-hush'); if (wasOn) { wasOn = false; if (pl.dataset.built) window.OrbitPlayer.again(); } return; }
    wasOn = true; put(btn.firstChild, busy ? 'Finding' : 'New set'); put(btn.lastChild, busy ? 'songs' : 'hold to ask'); btn.disabled = busy; btn.setAttribute('aria-label', 'New set. Hold to ask for something'); if (!bubble.isConnected) document.body.append(bubble);
    const t = current(), his = t && flow.sets.some(s => s.tracks.some(x => x.id === t.id)); if (his && (playingFrom?.kind !== 'MARS' || playingFrom.name !== set.name || playingFrom.id !== t.id)) playingFrom = { kind: 'MARS', name: set.name, id: t.id };
    const ctl = pl.querySelector('.fp-ctl'); if (!ctl) return; if (btn.parentNode !== ctl) ctl.append(btn); pl.classList.add('djing');
    if (his) { put(pl.querySelector('[data-from-k]'), 'Playing from MARS'); put(pl.querySelector('[data-from]'), set.name); put(pl.querySelector('.fp-panel [data-state]'), S.cut && S.line && now() - S.lineAt < 7 ? S.line : `MARS, ${flow.n + 1} of ${set.tracks.length}`); }
  }
  let wasOn = false;

  // ---- drawing, only where he is seen: 20 times a second while music plays, 15 when the phone is late, and nothing at all when he stands still
  let raf = 0, last = 0, slow = 0; const wake = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
  function frame(ms) {
    raf = 0; if (document.hidden || !flow.on) { if (!document.hidden && tile.offsetParent) drawTile(); return; } const gap = ms - last, dt = Math.min(.1, gap / 1000 || .05); last = ms; slow = gap > 75 && gap < 400 ? Math.min(40, slow + 2) : Math.max(0, slow - 1); feelIt(dt);
    if (open()) { if (pic()) drawBig(dt); if (!bubble.hidden) bubble.hidden = true; } else { S.stand = 0; if (!window.OrbitScrolling()) { drawBar(); if (tile.offsetParent) { const r = tile.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) drawTile(); } } type(bubble, !!S.line && now() - S.lineAt < S.line.length * .032 + 3.4); }
    if (P.playing || S.stand || S.line && now() - S.lineAt < 9 || now() - turned < 2) raf = window.OrbitBeat(frame, slow > 12 ? 58 : 42) || 1;
  }
  setInterval(() => { if (document.hidden && !flow.on) return; flow.step(); dress(); if (flow.on && performance.now() - last > 500) { raf = 0; wake(); } }, 500);
  // the app was closed or the page started again while he was on: he goes on, as long as his songs are still in the queue
  if (own.on) { const k = own.on; let n = 0; const t = setInterval(() => { if (flow.on || flow.busy || ++n > 20 || Date.now() - k.at > 12 * 36e5) return clearInterval(t); if (!current()) return; clearInterval(t); modes = k.modes; if (!flow.resume(k)) { modes = null; own.on = null; store(); } }, 500); }
  window.OrbitDJ = { get on() { return flow.on; }, skip() { if (!flow.on) return false; flow.step(); return flow.skip(); }, flow, home, room, start: begin, ask, stop: () => flow.stop() };
  home(document.querySelector('.home-feed .hp'));   // Home may be there already
})();
