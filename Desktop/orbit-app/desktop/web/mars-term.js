'use strict';
// Orbit desktop, MARS the DJ on the page: his tile on Home, his place in the bar, his head over the cover in the full player, and the line he
// types when a new set starts. What he plays is in mars-mind.js, how he looks is in mars-art.js. The player itself stays as it is: he never
// covers the cover or the words, and he only draws where he can be seen.
(() => {
  const A = window.OrbitMarsArt, M = window.OrbitMarsMind, N = window.OrbitHomeNext, $ = (s, e = document) => e.querySelector(s), still = matchMedia('(prefers-reduced-motion: reduce)'), { ease, mix, clamp } = A;
  const STANDS = true;   // false: for a new set he keeps his head over the cover and types his line, without standing up
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }, put = (e, t) => { if (e && e.textContent !== t) e.textContent = t; }, now = () => performance.now() / 1000;
  const own = (() => { try { const d = JSON.parse(localStorage.getItem('orbit.mars') || '{}'); return { plays: Array.isArray(d.plays) ? d.plays : [] }; } catch { return { plays: [] }; } })();
  const kinds = new Map();   // artist -> genre
  const D = () => window.orbitDesktopPlayer.P;

  // ---- what he needs from Orbit
  const looks = () => { try { const v = JSON.parse(localStorage.getItem('orbit.vibes') || '{}'); return { ...v.found, ...v.mine }; } catch { return {}; } };
  let modes = null, lib = null, libAt = 0;
  const host = {
    state() { const p = D(), t = p.queue[p.index]; return { id: t ? t.id : '', index: p.index, queue: p.queue.map(x => x.id), at: p.position || 0, len: p.duration || t?.duration || 0, playing: p.playing }; },
    async pick(kind, used) {
      if (!lib || Date.now() - libAt > 6e4) { lib = await call('djLibrary'); libAt = Date.now(); } const seen = looks();
      // how a song feels: the look Orbit gave it when it heard it, or else what kind of music the artist makes (Apple is asked for a few at a time)
      let left = 6; const feel = async t => { if (seen[t.id]) return M.feelOf(seen[t.id]); const a = (t.artists || [])[0]?.name; if (!a) return ''; if (!kinds.has(a)) { if (left-- <= 0) return ''; const g = await Promise.race([window.OrbitMeta.artistGenre(a), new Promise(r => setTimeout(r, 4000, null))]); if (g == null) return ''; kinds.set(a, g); } return M.feelOf('', kinds.get(a)); };
      return M.pick(kind, lib, { used, his: own.plays, feel, fresh: s => call('djFresh', s.id), near: s => call('djNear', s.id) });
    },
    play: tracks => send('play', { tracks, index: 0 }), add: tracks => tracks.forEach(t => send('addToQueue', { track: t })), jump: i => send('jump', { index: i }),
    // shuffle and repeat mean nothing to a DJ: both go off, and come back when he stops
    modes(off) { const p = D(), n = { off: 0, all: 1, one: 2 }; if (off) { modes = { shuffle: p.shuffle, repeat: p.repeat }; if (p.shuffle) send('shuffle'); for (let i = n[p.repeat]; i && i < 3; i++) send('repeat'); } else if (modes) { if (modes.shuffle && !p.shuffle) send('shuffle'); if (p.repeat === 'off') for (let i = 0; i < n[modes.repeat]; i++) send('repeat'); modes = null; } },
    mark(id) { own.plays.push([id, Date.now()]); own.plays = own.plays.slice(-1500); try { localStorage.setItem('orbit.mars', JSON.stringify(own)); } catch { /* full: he only forgets what he played */ } },
    say(what, kind) {
      if (what === 'none') toast(kind === 'new' ? 'MARS needs the internet to find new songs.' : flow.on ? 'MARS has nothing more like that. Try another one.' : 'Like or play some songs first, then MARS has something to work with.');
      if (what === 'set') { S.line = flow.line.text; S.lineAt = now(); S.stand = 0; if (bigger) { bigger = false; setTimeout(() => window.OrbitStudio.openBig(), 250); } }
      if (what === 'stop') { S.line = ''; if (playingFrom?.kind === 'MARS') playingFrom = null; }
      dress();
    },
  };
  const flow = new M.Flow(host, { ahead: 1, told: true }); let bigger = false;
  const begin = () => { if (flow.on || flow.busy) return; bigger = true; flow.start(); };
  function ask() {
    const items = [['Just my favourites', 'repeat'], ['Something slow', 'slow'], ['Louder', 'loud'], ['Songs I forgot about', 'back'], ['New songs for me', 'new']];
    sheet(`<div class="sheet-title">What do you want to hear?<small>MARS plays a new set</small></div>`, [...items, ['', '', 'sep'], ['Stop MARS', 'stop', 'danger']], k => { if (k === 'stop') flow.stop(); else if (k) flow.ask(k); }, 'float');
  }
  // one button: a click is a new set, holding it (or a right click) asks what you want
  function press(b) {
    let held = 0, long = false; b.addEventListener('pointerdown', e => { if (e.button) return; long = false; clearTimeout(held); held = setTimeout(() => { long = true; if (flow.on) ask(); }, 420); });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, () => clearTimeout(held)); b.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); clearTimeout(held); if (flow.on && !long) ask(); });
    b.addEventListener('click', e => { e.stopPropagation(); if (long) { long = false; return; } flow.on ? flow.change() : begin(); }); return b;
  }

  // ---- what he moves to: the beats and the drums Orbit hears in the song, or a steady count until it has heard them
  const S = { t: 0, beat: 0, kick: 0, lv: [0, 0, 0, 0, 0, 0], e: .6, A: '#ff6240', song: {}, play: false, live: true, talk: false, line: '', lineAt: -99, stand: 0, calm: false, pos: 0 };
  let was = null, songId = '', turned = -9, duck = 1; const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join(''), covers = new Map();
  function coverOf(t) {
    let s = covers.get(t.id); if (s) return s; if (covers.size > 20) covers.delete(covers.keys().next().value); covers.set(t.id, s = { im: null, A: '#ff6240' }); const u = safeImg(t.art);
    if (u) { window.OrbitPix.load(u).then(im => { s.im = im; }); window.OrbitCoverTones(u).then(c => { if (c) s.A = hex(c[0]); }); } return s;
  }
  function beatAt(t) { let g = null; try { g = window.OrbitEar?.now()?.beats?.(); } catch { /* not heard yet */ } if (!g || g.length < 9) return t * 1.9; let a = 0, b = g.length - 1; while (b - a > 1) { const m = a + b >> 1; if (g[m][0] <= t) a = m; else b = m; } return a + clamp((t - g[a][0]) / Math.max(.1, g[b][0] - g[a][0])); }
  function feelIt(dt) {
    const t = current(), at = songClock(); S.t += dt; S.calm = still.matches; S.play = flow.on ? P.playing && !flow.busy : hover; S.talk = !!S.line && now() - S.lineAt < S.line.length * .032;
    if (t) { const s = coverOf(t); if (t.id !== songId) { was = S.song; songId = t.id; turned = now(); S.song = s; } S.A = s.A; } const k = !flow.on ? .5 : flow.cur?.e ?? .6; S.e = mix(S.e, k, 1 - Math.exp(-dt * 5)); S.beat = P.playing && t ? beatAt(at) : S.beat + dt * 1.8;
    const d = P.playing && !still.matches ? window.OrbitEar?.drive(at) : null, p = S.beat % 1, kick = d ? clamp(d.kick || 0) : Math.exp(-p * 4.5) * (.35 + .6 * S.e); S.kick = S.play ? kick : 0;
    for (let i = 0; i < 6; i++) S.lv[i] = mix(S.lv[i], S.play ? clamp(.22 + .3 * S.e * (.5 + .5 * Math.sin(S.beat * Math.PI * [1, 2, .5, 4, 1.5, 3][i] + i * 2)) + S.kick * [.5, .3, .15, .4, .2, .3][i]) : .04, 1 - Math.exp(-dt * 14));
  }
  // while a song changes his beams turn over, one after the other
  const opts = () => { const c = (now() - turned) / 1.3; return { d: A.dance(S), c: flow.on && c < 1 && !still.matches ? c : null, from: was, to: S.song }; };

  // ---- Home: the first tile, one red piece with a small night in it
  const tile = press(mk('button', 'mars-tile')), tileCv = mk('canvas'), tileG = tileCv.getContext('2d'), tileT = mk('span'); tile.type = 'button'; tileCv.setAttribute('aria-hidden', 'true'); tileT.append(mk('b', '', 'MARS'), mk('small')); tile.append(tileCv, tileT);
  let hover = false; tile.onpointerenter = () => { hover = true; wake(); }; tile.onpointerleave = () => { hover = false; };
  const C = 1.5, drawHome = N.draw; N.draw = (el, m) => { drawHome(el, m); $('.hn-quick', el)?.prepend(tile); dress(); };
  function drawTile() { const W = Math.ceil(tile.clientWidth / C), H = Math.ceil(tile.clientHeight / C); if (!W || !H) return; if (tileCv.width !== W || tileCv.height !== H) { tileCv.width = W; tileCv.height = H; } A.tile(tileG, S, W, H, opts()); }

  // ---- the bar: close up, in the place of the small cover. Shuffle and repeat make room for his button
  const barCv = mk('canvas', 'mars-bar'), barG = barCv.getContext('2d'), btn = press(mk('button', 'mars-btn')), bubble = mk('p', 'mars-say'); btn.type = 'button'; barCv.setAttribute('aria-hidden', 'true'); btn.append(mk('b'), mk('small')); bubble.hidden = true; bubble.setAttribute('aria-live', 'polite');
  function drawBar() { const Z = 22; if (barCv.width !== Z) barCv.width = barCv.height = Z; A.close(barG, S, Z, opts()); }

  // ---- the full player: his head over the edge of the cover. For a new set he stands up behind it, types his line, and is gone before anyone sings
  const head = mk('canvas', 'mars-head'), headG = head.getContext('2d'), body = mk('canvas', 'mars-up'), bodyG = body.getContext('2d'), line = mk('p', 'mars-line'); head.width = 64; head.height = 15; for (const c of [head, body]) c.setAttribute('aria-hidden', 'true');
  const firstWord = () => { const t = current(), ly = t && lyricsCache.get(t.id); if (!ly) return null; if (firstWord.id !== t.id || firstWord.of !== ly) { firstWord.id = t.id; firstWord.of = ly; firstWord.t = window.OrbitLyrics?.model(ly, t.duration || P.duration, t)?.lines?.[0]?.t ?? null; } return firstWord.t == null ? null : firstWord.t - window.OrbitLyrics.offOf(t.id); };
  function type(box, on) { const t = on ? S.line : '', s = still.matches ? t : t.slice(0, Math.floor((now() - S.lineAt) / .032)); if (box.textContent !== s) box.textContent = s; box.hidden = !s; }
  // words of the song that come near him make him duck
  function clear(stage, r) { const w = $('.fp-pop > :not(.out)', stage); if (!w) return true; for (const e of w.querySelectorAll('em > span,small > b')) { const q = e.getBoundingClientRect(); if (q.width && q.left < r.right + 20 && q.right > r.left && q.bottom > r.top - 10 && q.top < r.bottom) return false; } return true; }
  function drawBig(fp, dt) {
    const stage = $('.fp-stage', fp), cov = $('.fp-cov', fp), sz = cov.clientWidth; if (!sz) return; if (head.parentNode !== stage) stage.append(body, line, head);
    const sing = firstWord(), at = songClock(), soon = sing != null && !P.loading && at > sing - .8, old = now() - S.lineAt, show = !!S.line && old < S.line.length * .032 + 2.6 && !soon && !fp.classList.contains('with-words');
    S.stand = clamp(S.stand + (show && STANDS ? 1 : -1) * dt / .36); const up = still.matches ? +(show && STANDS) : ease(S.stand), c = (now() - turned) / .7, r = { left: 0, right: 0, top: 0, bottom: 0 }, box = stage.getBoundingClientRect(); Object.assign(r, { left: box.left, right: box.left + sz, bottom: box.bottom, top: box.bottom - sz * 15 / 64 });
    duck = clamp(duck + (S.stand > .04 || (c < .45 && !still.matches) || fp.classList.contains('with-words') || !clear(stage, r) ? -1 : 1) * dt / .22); head.style.width = sz + 'px'; headG.clearRect(0, 0, 64, 15); if (duck > .01) A.headOver(headG, S, 64, 15, ease(duck));
    // he stands up where his head was, as wide as the cover
    const Z = 3, H = Math.min(150, Math.floor(box.height / Z * .8), Math.floor(sz / Z / .74)), W = Math.ceil(sz * 1.25 / Z), T = Math.ceil(H * 1.06) + 6; body.hidden = up < .01; if (up >= .01) { if (body.width !== W || body.height !== T) { body.width = W; body.height = T; body.style.width = W * Z + 'px'; body.style.height = T * Z + 'px'; } bodyG.clearRect(0, 0, W, T); const o = opts(); A.figure(bodyG, S, { ...o, x: sz / Z / 2, y: T + 4 + (1 - up) * H - (up > .9 ? o.d.hop : 0), L: H, lean: up > .9 ? o.d.lean * .5 : 0 }); line.style.left = sz * 1.06 + 'px'; line.style.bottom = Math.round(T * Z * .5) + 'px'; }
    S.shown = show; type(line, show && (S.stand > .8 || !STANDS));
  }

  // ---- the words and buttons that say he is on. Only touched when something changed
  function dress() {
    const on = flow.on, f = $('.studio-transport'), set = flow.cur; document.documentElement.classList.toggle('mars-on', on); put($('small', tile), flow.busy ? 'finding songs' : on ? set.name : 'your DJ'); tile.setAttribute('aria-label', on ? 'MARS, new set' : 'Start MARS, your DJ'); tile.title = on ? 'Click for a new set, hold to ask' : 'Start MARS, your DJ'; tile.classList.toggle('on', on);
    if (!f) return; const art = $('.studio-track-art', f), row = $('.studio-transport-buttons', f); put($('b', btn), flow.busy ? 'Finding' : 'New set'); put($('small', btn), flow.busy ? 'songs' : 'hold to ask'); btn.title = 'Click for a new set, hold to ask for something'; btn.disabled = flow.busy;
    if (on) { if (barCv.parentNode !== art.parentNode) art.after(barCv); if (btn.parentNode !== row) row.append(btn); if (bubble.parentNode !== document.body) document.body.append(bubble); const t = current(); if (t && flow.sets.some(s => s.tracks.some(x => x.id === t.id)) && (playingFrom?.kind !== 'MARS' || playingFrom.set !== set.name || playingFrom.id !== t.id)) playingFrom = { kind: 'MARS', name: `MARS, ${set.name}`, set: set.name, id: t.id }; }
    else { barCv.remove(); btn.remove(); bubble.remove(); head.remove(); body.remove(); line.remove(); }
    const fp = $('.studio-np .fp'); if (fp) { if (on) { put($('.fp-panel > small', fp), !S.shown && S.line && now() - S.lineAt < 6 ? S.line : `MARS, ${set.name}, ${flow.n + 1} of ${set.tracks.length}`); if (!$('.mars-more', fp)) { const b = mk('button', 'pg-b mars-more'); b.type = 'button'; b.onclick = e => { e.stopPropagation(); ask(); }; b.append(mk('span', '', 'Ask MARS')); $('.pg-btns', fp)?.prepend(b); } } else $('.mars-more', fp)?.remove(); }
  }

  // ---- drawing, only where he is seen: 24 times a second while he is on, and standing still otherwise
  let raf = 0, last = 0, tiled = 0; const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function frame(ms) {
    raf = 0; if (window.orbitAsleep || document.hidden) return; const dt = Math.min(.1, (ms - last) / 1000 || .04); last = ms; feelIt(dt); const on = flow.on, np = $('.studio-np:not([hidden])'), fp = np && $('.fp', np), home = tile.isConnected && tile.offsetParent && !np && !$('#player.open');
    if (on) { drawBar(); if (fp) drawBig(fp, dt); type(bubble, !fp && !!S.line && now() - S.lineAt < S.line.length * .032 + 3.4); }
    if (home && (on || hover || ms - tiled > 1000)) { const r = tile.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) { tiled = ms; drawTile(); } }
    if (on ? P.playing || S.stand || S.line && now() - S.lineAt < 9 || now() - turned < 2 : hover) raf = window.OrbitBeat(frame, 34) || 1;
  }
  setInterval(() => { flow.step(); dress(); if (window.orbitAsleep || document.hidden) { raf = 0; return; } if (flow.on || tile.isConnected) { if (performance.now() - last > 400) { raf = 0; wake(); } } }, 500);
  // (desktop.js asks here first when Next is pressed, on the page, on the keyboard or in the taskbar)
  window.OrbitDJ = { get on() { return flow.on; }, skip() { if (!flow.on) return false; flow.step(); return flow.skip(); }, flow, start: begin, ask, stop: () => flow.stop() };
})();
