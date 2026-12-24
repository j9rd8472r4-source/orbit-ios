'use strict';
// Gestures for Orbit's music screens (loaded after app.js; uses their globals: P, send, current, npView,
// drawPlayer, stacks, tab, back, songMenu, sheet, toast, fromRef, pullToRefresh…).
//  - full player: drag down (off the cover) to minimise (it follows the finger, snaps back if you don't go far enough);
//    the cover is yours to play with: drag it to turn it in 3D, flick it to spin, double tap to flip it (the song's details
//    are on the back), pinch it closed to hide it and see Pulsar (pinch open, double tap or Show cover brings it back); the
//    cover sideways for next/previous, the queue opens from its button only; pull the queue or lyrics down to go back to the cover
//  - mini player: drag up to open the full player, swipe sideways for next/previous
//  - back: drag from the left edge; the screen follows the finger with the previous one underneath
//  - song rows: swipe right to add to the queue, left to like (in the queue: left removes); hold for the menu
//  - hold albums, artists, playlists, mixes: Play / Shuffle / Add to queue / Open
//  - drag the handle on queue rows and playlist rows to reorder
// One drag at a time: a recognizer claims a touch once it has moved AXIS px in a direction it wants, and owns it until
// the finger lifts, so scrolling, seeking, skipping and closing never fight. Every gesture also has a button (close, ⋯,
// next, Queue, ×, Move up/down), so VoiceOver and tap-only use lose nothing. Reduce Motion: finishes jump, no glide.
(() => {
  // Orbit 5.1 (Nozza: gestures more responsive everywhere): a drag picks its direction after 6 px (was 10), a lighter
  // flick finishes it (0.35 px/ms, was 0.5), and the back swipe starts from a wider edge (32 px, was 24).
  const AXIS = 6;       // px a finger moves before a drag picks its direction
  const FLICK = 0.35;   // px/ms: a release this fast finishes the gesture even if it was short
  const EDGE = 32;      // px from the left edge reserved for the back swipe
  const ease = 'cubic-bezier(.2, .9, .25, 1)';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const haptic = (style = 'light') => { if (NATIVE) send('haptic', { style }); };
  // A faster release gets a shorter finish (velocity-aware), 160-420 ms.
  const dur = v => (motion.matches ? 0 : Math.round(Math.max(140, Math.min(320, 300 - Math.abs(v) * 160))));   // 5.1: was 160-420 ms
  // Resistance past a limit: the further you pull, the less it moves (iOS rubber band).
  const rubber = (d, limit) => Math.sign(d) * limit * (1 - 1 / (Math.abs(d) / limit * 0.55 + 1));
  function glide(el, transform, v, extra = '') {
    const ms = dur(v);
    el.style.transition = ms ? `transform ${ms}ms ${ease}, opacity ${ms}ms ${ease}${extra}` : 'none';
    el.style.transform = transform;
    return ms;
  }
  const canNext = () => P.index < P.queue.length - 1 || (P.repeat === 'all' && P.queue.length > 1);
  const canPrev = () => P.index > 0;
  const previousTrack = () => send('jump', { index: P.index - 1 });   // a swipe means the song before, not "restart"

  // ------------------------------------------------------------ one owner per touch, taps never eaten by accident
  let owner = null, dragEnded = 0;
  document.addEventListener('touchstart', () => { owner = null; }, { capture: true, passive: true });
  // The click a finished drag or hold would make is swallowed (it would otherwise tap whatever is under the finger).
  window.addEventListener('click', e => {
    if (Date.now() - dragEnded < 250) { dragEnded = 0; e.stopPropagation(); e.preventDefault(); }   // 5.1: was 350 ms
  }, true);

  // begin(e, x, y) -> ctx | null; accept(ctx, axis 'x'|'y', dx, dy) -> claim?; move(ctx, dx, dy); end(ctx, dx, dy, vx, vy)
  function recognizer(el, r) {
    let g = null;
    el.addEventListener('touchstart', e => {
      // A second finger fires touchstart BEFORE touchmove. The previous
      // recognizer used to drop g immediately, stranding a dragged player.
      if (e.touches.length !== 1) {
        if (g && g.on) {
          if (g.ctx.mode === 'close') settlePlayer(true, 0);
          else if (g.ctx.mode === 'spin') spin.grab();
          else if (g.ctx.stage) {
            g.ctx.stage.style.transition = '';
            g.ctx.stage.style.transform = '';
            g.ctx.stage.style.opacity = '';
          }
        }
        g = null; owner = null; return;
      }
      g = null;
      const p = e.touches[0], ctx = r.begin(e, p.clientX, p.clientY);
      // 4.3: remember the scroller under the finger, so a soft recognizer can step aside once the page scrolls
      const sc = r.soft && e.target.closest ? e.target.closest('.screen, .fp-list, .sheet-card') : null;
      if (ctx) g = { ctx, x: p.clientX, y: p.clientY, dx: 0, dy: 0, on: false, sc, st: sc ? sc.scrollTop : 0, s: [[e.timeStamp, p.clientX, p.clientY]] };
    }, { passive: true });
    // Orbit 4.4: on the document (back swipe, row swipes) the touchmove listener is passive. A non-passive one there
    // made iOS hold every scroll on every page until the page answered, which is the scroll that stops mid-finger.
    // The player and mini player keep their own non-passive listeners (they don't scroll).
    const passive = el === document;
    el.addEventListener('touchmove', e => {
      if (!g) return;
      if (owner && owner !== g) { g = null; return; }                       // another recognizer has this touch
      if (e.touches.length !== 1) {
        // The new second finger belongs to the pinch tear, NOT the one-finger
        // close/queue/rotate gesture. Ending a close here could leave the
        // player half translated and show the underlying light screen.
        if (g.on) {
          if (g.ctx.mode === 'close') settlePlayer(true, 0);
          else if (g.ctx.mode === 'spin') spin.grab();
          else if (g.ctx.stage) {
            g.ctx.stage.style.transition = '';
            g.ctx.stage.style.transform = '';
            g.ctx.stage.style.opacity = '';
          }
        }
        g = null; owner = null; return;
      }
      const p = e.touches[0], dx = p.clientX - g.x, dy = p.clientY - g.y;
      if (!g.on) {
        // 4.3 arbitration: a soft recognizer (song-row swipes) needs a clearly sideways start (further, and at least 2:1),
        // and never claims once the page under it has begun to scroll. Vertical scrolling always wins a diagonal.
        if (Math.hypot(dx, dy) < (r.min || AXIS)) return;
        const scrolled = g.sc && Math.abs(g.sc.scrollTop - g.st) > 2;
        const axis = Math.abs(dx) > Math.abs(dy) * (r.ratio || 1) ? 'x' : Math.abs(dy) > Math.abs(dx) ? 'y' : '';
        if (scrolled || !axis || !r.accept(g.ctx, axis, dx, dy)) { g = null; return; }
        g.on = true; owner = g; cancelHold();
      } else if (r.soft && (Math.abs(dy) > 26 && Math.abs(dy) > Math.abs(dx) * 0.8 || (g.sc && Math.abs(g.sc.scrollTop - g.st) > 14))) {
        // the finger turned vertical (or the page scrolled): give the touch back to scrolling and undo the swipe
        r.end(g.ctx, 0, 0, 0, 0); owner = null; g = null; return;
      }
      if (e.cancelable && !r.soft && !passive) e.preventDefault();
      g.s.push([e.timeStamp, p.clientX, p.clientY]);
      while (g.s.length > 2 && e.timeStamp - g.s[0][0] > 100) g.s.shift();
      g.dx = dx; g.dy = dy;
      r.move(g.ctx, dx, dy);
    }, { passive });
    const up = e => {
      if (!g) return;
      if (g.on) {
        const a = g.s[0], b = g.s[g.s.length - 1], t = Math.max(16, b[0] - a[0]);
        const resting = e.timeStamp - b[0] > 80;   // the finger stopped before lifting: no flick
        r.end(g.ctx, g.dx, g.dy, resting ? 0 : (b[1] - a[1]) / t, resting ? 0 : (b[2] - a[2]) / t);
        dragEnded = Date.now();
      }
      g = null;
    };
    el.addEventListener('touchend', up, { passive: true });
    // 4.3: a cancelled touch (a call, a system gesture, Control Centre) rolls back: it never completes an action
    el.addEventListener('touchcancel', () => { if (g && g.on) { r.end(g.ctx, 0, 0, 0, 0); dragEnded = Date.now(); } if (owner === g) owner = null; g = null; }, { passive: true });
  }

  // ------------------------------------------------------------ hold for a menu
  let hold = null, held = false, liftedAt = 0;
  function cancelHold() { if (hold) { clearTimeout(hold.t); hold = null; } }
  document.addEventListener('touchstart', e => {
    cancelHold(); held = false;
    if (e.touches.length !== 1 || !e.target.closest) return;
    const el = e.target.closest('[data-play], [data-go], .fp-list .trow, .fp-info, #mini');
    if (!el || e.target.closest('[data-grip], input, .btn, .actions, .fp-top, .fp-ctl, .fp-like, .mini-play, #tabs')) return;
    const open = holdMenu(el);
    if (!open) return;
    const p = e.touches[0];
    hold = { x: p.clientX, y: p.clientY, t: setTimeout(() => { hold = null; held = true; haptic('medium'); open(); }, 450) };
  }, { passive: true });
  document.addEventListener('touchmove', e => { if (hold && (!e.touches.length || Math.hypot(e.touches[0].clientX - hold.x, e.touches[0].clientY - hold.y) > 10)) cancelHold(); }, { passive: true });
  document.addEventListener('scroll', cancelHold, { capture: true, passive: true });
  const lift = () => { cancelHold(); if (held) { held = false; liftedAt = Date.now(); } };
  document.addEventListener('touchend', lift, { passive: true });
  document.addEventListener('touchcancel', lift, { passive: true });
  window.addEventListener('click', e => { if (Date.now() - liftedAt < 400) { liftedAt = 0; e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('#screens [data-play], #screens [data-go], .fp-list')) e.preventDefault(); });

  const songHead = t => `<div class="sheet-head">${img(t.art)}<span><b>${esc(t.title)}</b><small>${esc(artistLine(t))}</small></span></div>`;
  function holdMenu(el) {
    const qrow = el.closest('.fp-list .trow');
    if (qrow) return qrow.dataset.qi != null ? () => queueMenu(+qrow.dataset.qi) : null;
    if (el.matches('.fp-info, #mini')) return current() ? () => songMenu(`${reg([current()], { player: true })}:0`) : null;   // the song playing: the same menu as its three dots
    if (el.closest('#player')) return null;
    const d = el.dataset;
    if (d.play) {
      const r = fromRef(d.play);
      if (!r) return null;
      if (d.mix === undefined) return r.track ? () => songMenu(d.play) : null;
      const title = (el.querySelector('.ct') || {}).textContent || 'Mix';
      return () => collectionMenu(title, async () => r.tracks);
    }
    const fetchers = {
      album: id => call('album', id).then(a => a.tracks), chart: id => call('playlistTracks', id), playlist: id => call('playlist', +id).then(p => p.tracks),
      liked: () => call('likes'), recent: () => call('recent', 60), artist: id => call('artist', id).then(a => a.songs),
    };
    const f = fetchers[d.go];
    if (!f) return null;
    const title = (el.querySelector('.ct, .lib-t b, b') || {}).textContent || '';
    return () => collectionMenu(title, () => f(d.arg), d.go === 'playlist' ? +d.arg : null);
  }
  // Held album, artist, mix or playlist: a tap already opens or plays it, so the menu has only what a tap can't do.
  // Your own playlists (playlistId) also rename, download and delete here.
  function collectionMenu(title, fetchTracks, playlistId = null) {
    const mine = playlistId != null;
    sheet(`<div class="sheet-title">${esc(title)}</div>`, [['Add to queue', 'queue'], ...(mine ? [['Rename', 'rename'], ...downloadItem(playlistId), ['Delete playlist', 'delete', 'danger']] : [])], async act => {
      if (!act) return;
      if (act === 'rename') return renamePlaylist(playlistId, title);
      if (act === 'delete') return deletePlaylist(playlistId);
      if (act === 'download') return setPlaylistDownload(playlistId);
      try {
        const tracks = (await fetchTracks()) || [];
        if (!tracks.length) { toast('Nothing to play here yet.'); return; }
        if (act === 'queue') { const some = tracks.slice(0, 100); some.forEach(t => send('addToQueue', { track: t })); toast(`Added ${plural(some.length, 'song')} to the queue`); }
      } catch (e) { toast(e.message); }
    });
  }
  function queueMenu(i) {
    const t = P.queue[i];
    if (!t || i <= P.index) return;
    sheet(songHead(t), [['Play now', 'jump'], ...(i > P.index + 1 ? [['Play next', 'next']] : []), ['Remove from queue', 'remove', 'danger']], act => {
      if (act === 'jump') send('jump', { index: i });
      if (act === 'next') send('move', { from: i, to: P.index + 1 });
      if (act === 'remove') send('remove', { index: i });
    });
  }

  // ------------------------------------------------------------ full player and mini player
  const player = $('#player'), mini = $('#mini');
  const openNow = () => player.classList.contains('open');
  const at = el => { const m = getComputedStyle(el).transform; return m && m !== 'none' ? new DOMMatrix(m).m42 || 0 : 0; };   // where it is right now, mid-animation too
  let settleTimer = 0;
  function dragPlayer(y, opacity = '') {
    clearTimeout(settleTimer);
    player.classList.add('dragging');
    player.style.transition = 'none';
    player.style.transform = `translateY(${y}px)`;
    player.style.opacity = opacity;
  }
  function settlePlayer(open, v) {
    clearTimeout(settleTimer);
    if (open) drawPlayer(true);
    const ms = dur(v);
    player.style.transition = ms ? `transform ${ms}ms ${ease}, opacity ${ms}ms` : 'none';
    player.style.transform = ''; player.style.opacity = '';
    player.classList.toggle('open', open);
    player.classList.remove('dragging');
    settleTimer = setTimeout(() => { player.style.transition = ''; }, ms + 40);
  }

  // Orbit 3.0.1: the 2.x finger feel back on the Monolith (Nozza: "revert the manual card rotation"). Turned by the
  // finger any way, spinning on after a flick (slowing down), then settling face front. The back is only a deliberate
  // double tap (monolith.js flip). Reduce Motion: no flick spin.
  const spin = (() => {
    let rx = 0, ry = 0, wx = 0, wy = 0, base = { rx: 0, ry: 0 }, raf = 0;
    const apply = moving => { if (window.OrbitMonolith && window.OrbitMonolith.turn) window.OrbitMonolith.turn(rx, ry, moving); };
    window.orbitSpinReset = () => { cancelAnimationFrame(raf); raf = 0; rx = ry = wx = wy = 0; };
    function run() {
      cancelAnimationFrame(raf);
      let last = performance.now();
      const step = now => {
        const dt = Math.min(48, now - last); last = now;
        ry += wy * dt; rx += wx * dt;
        wy *= Math.pow(0.9962, dt); wx *= Math.pow(0.994, dt);   // friction
        if (Math.abs(wy) + Math.abs(wx) < 0.05) {
          wy = wx = 0;
          const ty = Math.round(ry / 360) * 360, k = Math.min(1, dt / 70);
          ry += (ty - ry) * k; rx += (0 - rx) * k;
          if (Math.abs(ty - ry) < 0.3 && Math.abs(rx) < 0.3) { ry = 0; rx = 0; apply(false); raf = 0; return; }
        }
        apply(true); raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
    return {
      grab() { cancelAnimationFrame(raf); raf = 0; base = { rx, ry }; },
      drag(dx, dy) { ry = base.ry + dx * 0.55; rx = Math.max(-70, Math.min(70, base.rx - dy * 0.45)); apply(true); },
      release(vx, vy) { wy = motion.matches ? 0 : vx * 0.55; wx = motion.matches ? 0 : -vy * 0.3; run(); },
      flip() {
        cancelAnimationFrame(raf); raf = 0; wx = wy = 0;
        ry = 0; rx = 0; apply(false);
        if (window.OrbitMonolith) window.OrbitMonolith.flip();
      },
    };
  })();

  // Slab gesture: track the FIRST finger, not the second finger's event target.
  // WKWebView reports the target of the newly landed finger on touchstart;
  // the second finger frequently lands outside the artwork. The old handler
  // silently ignored those real pinches. Work with Touch identifiers instead.
  let pinch = null, coverTouchId = null;
  const gap = ts => Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
  const onCover = (touch, art, margin = 24) => {
    if (!touch || !art) return false;
    const r = art.getBoundingClientRect();
    return touch.clientX >= r.left - margin && touch.clientX <= r.right + margin
      && touch.clientY >= r.top - margin && touch.clientY <= r.bottom + margin;
  };
  // Native iOS pinch is delivered by a UIPinchGestureRecognizer in WebShell.
  // WebKit can suppress the second DOM touch even with touch-action:none, so
  // on iPhone UIKit owns the scale; DOM touch remains the desktop/PWA fallback.
  let nativePinch = null;
  // velocity: UIKit's pinch scale per second (WebShell.swift), so a quick flick counts even with little travel.
  // Orbit 3.0: pinch in hides the slab (Pulsar alone), pinch out brings it back. The old pinch-out design change is gone.
  window.orbitNativePinch = (phase, scale, x, y) => {
    if (phase === 'begin') {
      nativePinch = null;
      if (!openNow() || npView !== 'art') return false;
      const art = $('.fp-art', player);
      if (!art) return false;
      const hidden = !!(window.coverIsHidden && window.coverIsHidden());
      const point = { clientX: Number(x), clientY: Number(y) };
      if (!(hidden ? onCover(point, $('.fp-stage', player), 80) : onCover(point, art, 90))) return false;
      nativePinch = { hidden, spread: 0, art, mode: null };
      dragEnded = Date.now();
      return true;
    }
    const p = nativePinch;
    if (!p) return false;
    const value = Number(scale);
    if (Number.isFinite(value)) {
      p.spread = Math.max(-170, Math.min(270, (value - 1) * 205));
      if (phase === 'move' && !p.hidden && p.spread < -8) {
        p.mode = 'hide'; p.art.style.transition = 'none';
        p.art.style.transform = 'scale(' + Math.max(.45, 1 + p.spread / 190) + ')';
        p.art.style.opacity = String(Math.max(.35, 1 + p.spread / 260));
      }
    }
    if (phase === 'move') return true;
    nativePinch = null;
    p.art.style.transition = p.art.style.transform = p.art.style.opacity = '';
    if (phase === 'end') {
      if (p.hidden && p.spread > 25) { window.coverShown(true); haptic(); }
      else if (!p.hidden && p.spread <= -35) { window.coverShown(false); haptic('medium'); }
    }
    dragEnded = Date.now();
    return true;
  };

  player.addEventListener('touchstart', e => {
    if (window.orbitHasNativePinch) return;
    if (!openNow() || npView !== 'art') return;
    const art = $('.fp-art', player);
    if (!art) return;
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      // Remember the origin even while stage.js wakes up and repositions the
      // art from its quiet/idle position under the first finger.
      coverTouchId = onCover(touch, art) ? touch.identifier : null;
      return;
    }
    if (e.touches.length !== 2 || pinch) return;
    const ts = [...e.touches], hidden = !!(window.coverIsHidden && window.coverIsHidden());
    const startedOnArt = ts.some(t => t.identifier === coverTouchId)
      || ts.some(t => onCover(t, art))
      || !!(e.target.closest && e.target.closest('.fp-art'));
    // If the cover was hidden, a spread anywhere in the stage can restore it.
    if (!hidden && !startedOnArt) return;
    if (hidden && !ts.some(t => onCover(t, $('.fp-stage', player), 40))) return;
    pinch = {
      art, hidden, d0: gap(ts), d: gap(ts), spread: 0, mode: null,
      start: ts.map(t => ({ id:t.identifier, x:t.clientX, y:t.clientY })),
      began: Date.now()
    };
    // One-finger spin recognizers must not own the second finger.
    dragEnded = Date.now();
  }, { passive:true });

  player.addEventListener('touchmove', e => {
    if (window.orbitHasNativePinch) return;
    const p = pinch;
    if (!p || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const ts = p.start.map(start => [...e.touches].find(t => t.identifier === start.id));
    if (ts.some(t => !t)) return;
    const now = performance.now(), d = gap(ts);
    if (p.t) p.v = ((d - p.d) / p.d0) / Math.max(0.008, (now - p.t) / 1000);   // scale per second, like UIKit's
    p.d = d; p.t = now;
    p.spread = p.d - p.d0; // physical px, not a ratio (works for wide initial pinches)
    if (p.hidden) return;
    if (p.spread < -8) {
      p.mode = 'hide';
      p.art.style.transition = 'none';
      p.art.style.transform = 'scale(' + Math.max(.74, Math.min(1, 1 + p.spread / 240)) + ')';
    }
  }, { passive:false });

  function endPinch(e, cancelled = false) {
    if (window.orbitHasNativePinch) return;
    const p = pinch;
    if (!p) return;
    // Continue until one of our two fingers lifts, regardless of unrelated touches.
    if (!cancelled && p.start.every(start =>
      [...e.touches].some(t => t.identifier === start.id))) return;
    pinch = null; coverTouchId = null;
    p.art.style.transition = '';
    p.art.style.transform = '';
    p.art.style.opacity = '';
    if (!cancelled) {
      if (p.hidden && p.spread > 25) { window.coverShown(true); haptic(); }
      else if (!p.hidden && p.spread < -35) { window.coverShown(false); haptic('medium'); }
    }
    dragEnded = Date.now();
  }
  player.addEventListener('touchend', e => endPinch(e), { passive:true });
  player.addEventListener('touchcancel', e => endPinch(e,true), { passive:true });
  player.addEventListener('touchend', e => {
    if (e.touches.length === 0) coverTouchId = null;
  }, { passive:true });

  // Double tap: the cover flips; with the cover hidden, a double tap anywhere on the stage brings it back.
  let lastTap = 0;
  player.addEventListener('click', e => {
    if (!openNow() || npView !== 'art' || !e.target.closest('.fp-stage') || e.target.closest('button')) return;
    const now = Date.now(), second = now - lastTap < 240;
    lastTap = second ? 0 : now;
    if (!second) return;
    if (window.coverIsHidden && window.coverIsHidden()) { window.coverShown(true); haptic(); }   // 4.4: no double-tap flip (a single tap toggles compact view at once)
  });

  recognizer(player, {
    begin(e, x, y) {
      if (!openNow() && !player.classList.contains('dragging')) return null;
      if (e.target.closest('.fp-seek, input') || window.OrbitPlayerHeld()) return null;   // the seek bar is never a skip or a close
      if (e.target.closest('.lyx .rd')) return null;          // 4.5: full-screen lyrics scroll by hand (lyrics.js)
      // the slab itself (not the whole stage the WebGL canvas fills): off it, a drag closes or opens the queue as in 2.x
      const art = e.target.closest('.fp-art'), box = art && window.OrbitMonolith && window.OrbitMonolith.box ? window.OrbitMonolith.box() : null;
      const onSlab = art && (!box || onCover({ clientX: x, clientY: y }, { getBoundingClientRect: () => box }, 24));
      return { base: at(player), list: e.target.closest('.fp-list, .fp-ly'), art: null, skip: npView === 'art' ? e.target.closest('.fp-art, .fp-info') && $('.fp-info', player) : null, stage: $('.fp-stage', player) };
    },
    accept(c, axis, dx, dy) {
      // Orbit 5.1 (Nozza: "a scroll down being back"): pulling down closes the player from anywhere, the cover too. On the
      // cover a sideways or upward drag still turns it.
      if (c.art && !(axis === 'y' && dy > 0) && !(window.coverIsHidden && window.coverIsHidden())) { c.mode = 'spin'; spin.grab(); return true; }
      if (window.OrbitPlayerHeld()) return false;
      if (axis === 'x') { if (!c.skip) return false; c.mode = 'skip'; return true; }   // the cover and the title: a sideways swipe changes the song
      if (c.list && (dy < 0 || c.list.scrollTop > 0)) return false;   // the list scrolls
      if (npView !== 'art') { if (dy < 0) return false; c.mode = 'stage'; return true; }   // pull the queue / lyrics down: back to the cover
      if (dy < 0) return false;   // the queue opens from its button only
      c.mode = 'close'; return true;
    },
    move(c, dx, dy) {
      if (c.mode === 'close') { const y = c.base + dy; dragPlayer(y < 0 ? rubber(y, 50) : y); return; }
      if (c.mode === 'stage') {
        const d = Math.max(0, dy), shown = d;
        if (!c.armed !== !(Math.abs(d) > 80)) { c.armed = Math.abs(d) > 80; if (c.armed) haptic(); }
        c.stage.style.transition = 'none';
        c.stage.style.transform = `translateY(${shown}px)`;
        c.stage.style.opacity = 1 - Math.min(0.5, Math.abs(d) / 320);
        return;
      }
      if (c.mode === 'skip') { const ok = dx < 0 ? canNext() : canPrev(), d = ok ? dx : rubber(dx, 30); for (const x of [c.skip, $('.fp-pic', player)]) if (x) { x.style.transition = 'none'; x.style.transform = `translateX(${d}px)`; } return; }
      if (c.mode === 'spin') spin.drag(dx, dy);
    },
    end(c, dx, dy, vx, vy) {
      if (c.mode === 'close') {
        const y = c.base + dy, close = (y > innerHeight * 0.16 && vy > -0.2) || (vy > FLICK && dy > 24);   // 5.1: was a quarter of the screen
        if (close) haptic();
        settlePlayer(!close, vy);
        return;
      }
      if (c.mode === 'stage') {
        const go = dy > 80 || vy > FLICK;
        if (go) { npView = 'art'; player.dataset.track = ''; drawPlayer(); }
        glide(c.stage, '', go ? 0 : vy); c.stage.style.opacity = '';
        return;
      }
      if (c.mode === 'skip') {
        const ok = (dx < 0 ? canNext() : canPrev()) && (Math.abs(dx) > 90 || (Math.abs(vx) > FLICK && Math.abs(dx) > 30)); for (const x of [c.skip, $('.fp-pic', player)]) if (x) glide(x, '', ok ? 0 : vx);
        if (ok) { haptic(); if (dx < 0) send('next'); else previousTrack(); } return;
      }
      if (c.mode === 'spin') spin.release(vx, vy);
    },
  });

  recognizer(mini, {
    begin: () => (current() && !openNow() ? { w: mini.offsetWidth, top: mini.getBoundingClientRect().top } : null),
    accept(c, axis, dx, dy) {
      if (axis === 'y') { if (dy > 0) return false; c.mode = 'open'; drawPlayer(true); return true; }
      c.mode = 'skip'; return true;
    },
    move(c, dx, dy) {
      // the full player rises from the mini player's top edge, under the finger, fading in over the first few px
      if (c.mode === 'open') { dragPlayer(Math.max(0, c.top + dy), String(Math.min(1, -dy / 60))); return; }
      const ok = dx < 0 ? canNext() : canPrev(), d = ok ? dx : rubber(dx, 30);
      mini.style.transition = 'none';
      mini.style.transform = `translateX(${d}px)`;
      mini.style.opacity = 1 - Math.min(0.6, Math.abs(d) / c.w);
    },
    end(c, dx, dy, vx, vy) {
      if (c.mode === 'open') {
        const open = (-dy > 56 && vy < 0.3) || (vy < -FLICK && dy < -16);   // 5.1: was 80 px
        if (open) haptic();
        settlePlayer(open, vy);
        return;
      }
      const ok = dx < 0 ? canNext() : canPrev();
      if (!(ok && (Math.abs(dx) > c.w * 0.3 || (Math.abs(vx) > FLICK && Math.abs(dx) > 40)))) { glide(mini, '', vx); mini.style.opacity = ''; return; }
      haptic();
      const ms = glide(mini, `translateX(${Math.sign(dx) * c.w}px)`, vx);
      mini.style.opacity = '0';
      if (dx < 0) send('next'); else previousTrack();
      setTimeout(() => {   // the new song slides in from the other side
        mini.style.transition = 'none';
        mini.style.transform = `translateX(${-Math.sign(dx) * 40}%)`;
        requestAnimationFrame(() => { glide(mini, '', 0); mini.style.opacity = ''; });
      }, ms);
    },
  });

  // ------------------------------------------------------------ back: the screen follows the finger from the left edge
  let backTimer = 0, backFinish = null;   // the last swipe's settle, finished at once if a new swipe starts first
  // Orbit 4.4: swipe right from anywhere on a page goes back (not only from the edge), except where a sideways swipe
  // means something else: song rows (queue/like), shelves that scroll sideways, chips, sliders, inputs. From the very
  // edge it always goes back. While it is held, the page can't scroll under the finger.
  recognizer(document, {
    soft: true, min: 10, ratio: 1.8,   // soft: never claims a touch once the page under it has begun to scroll (5.1: was 18 px, 2.4:1)
    begin(e, x) {
      if (backFinish) { clearTimeout(backTimer); const f = backFinish; backFinish = null; f(); }
      const s = stacks[tab];
      if (s.length < 2 || openNow() || !$('#sheet').hidden || !e.target.closest || !e.target.closest('#screens')) return null;
      if (x > EDGE) return null;   // page content belongs to native scrolling; navigation starts at the edge
      const top = s[s.length - 1];
      return { top, under: s[s.length - 2] };
    },
    accept: (c, axis, dx) => axis === 'x' && dx > 0,
    move(c, dx) {
      const w = innerWidth, d = Math.max(0, dx), u = c.under.el;
      if (!c.shown) {
        // Orbit 4.5: the page's overflow is never switched off here (4.4 did, and a swipe that turned vertical left the
        // page unable to scroll until the swipe had settled: the scroll that "stops" mid-finger)
        c.shown = true;
        u.hidden = false;
        if (c.under.y != null) u.scrollTop = c.under.y;
        u.classList.add('swipe-under'); c.top.el.classList.add('swiping');
      }
      c.top.el.style.transition = u.style.transition = 'none';
      c.top.el.style.transform = `translateX(${d}px)`;
      u.style.transform = `translateX(${-28 + 28 * d / w}%)`;
      u.style.filter = `brightness(${0.6 + 0.4 * d / w})`;
    },
    end(c, dx, dy, vx) {
      if (!c.shown) return;
      const w = innerWidth, done = dx > w * 0.28 || (vx > FLICK && dx > 30), u = c.under.el;
      const ms = glide(c.top.el, done ? `translateX(${w}px)` : '', vx);
      glide(u, done ? 'translateX(0)' : 'translateX(-28%)', vx, `, filter ${dur(vx)}ms`);
      u.style.filter = done ? 'brightness(1)' : 'brightness(.6)';
      if (!done) {   // a cancelled swipe puts everything back at once: nothing waits for a timer
        for (const el of [c.top.el, u]) { el.style.transition = el.style.transform = el.style.filter = ''; el.classList.remove('swiping', 'swipe-under'); }
        u.hidden = true; return;
      }
      backFinish = () => {
        for (const el of [c.top.el, u]) { el.style.transition = el.style.transform = el.style.filter = ''; el.classList.remove('swiping', 'swipe-under'); }
        if (done) { haptic(); back(); } else u.hidden = true;
      };
      backTimer = setTimeout(() => { const f = backFinish; backFinish = null; if (f) f(); }, ms + 20);
    },
  });

  // ------------------------------------------------------------ pop-ups: pull down to close, from anywhere on them. A long one that is
  // scrolled goes back to its top first.
  recognizer($('#sheet'), {
    begin(e) { const c = e.target.closest('.sheet-card'); return c && !e.target.closest('input, textarea, .crop-frame, [data-grip]') ? { c, top: c.scrollTop <= 0 && !under(e.target, c) } : null; },
    accept: (g, axis, dx, dy) => g.top && axis === 'y' && dy > 0,
    move(g, dx, dy) { g.c.style.transition = 'none'; g.c.style.transform = `translateY(${Math.max(0, dy)}px)`; },
    end(g, dx, dy, vx, vy) {
      const x = $('.sh-x', g.c), shut = x && (dy > Math.min(110, g.c.offsetHeight * .3) || (vy > FLICK && dy > 24));
      if (!shut) { glide(g.c, '', vy); return; }
      haptic(); glide(g.c, 'translateY(100%)', vy); x.click();
    },
  });
  // a list inside the pop-up that has been scrolled keeps the finger
  function under(n, top) { for (; n && n !== top; n = n.parentElement) if (n.scrollTop > 0) return true; return false; }

  // ------------------------------------------------------------ to the top: a tap on a page's header (or beside the clock)
  document.addEventListener('click', e => {
    if (openNow() || !$('#sheet').hidden || !e.target.closest || e.target.closest('button, a, input')) return;
    const s = stacks[tab][stacks[tab].length - 1], sat = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0;
    if (s && s.el.scrollTop > 0 && (e.clientY < sat || e.target.closest('.topbar'))) { haptic(); s.el.scrollTo({ top: 0, behavior: motion.matches ? 'auto' : 'smooth' }); }
  });
  // ------------------------------------------------------------ the keyboard goes away when you scroll what it covers
  let typeY = 0;
  document.addEventListener('touchstart', e => { typeY = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchmove', e => { const a = document.activeElement; if (a && a.matches('#screens input') && !e.target.closest('input') && Math.abs(e.touches[0].clientY - typeY) > 12) a.blur(); }, { passive: true });

  // ------------------------------------------------------------ song rows: swipe for a quick action
  function rowActions(row) {
    const ref = row.querySelector('[data-play]'), r = ref && fromRef(ref.dataset.play);
    if (!r || !r.track) return null;
    const t = r.track;
    if (row.closest('.fp-list')) {
      const i = +row.dataset.qi;
      return { left: { label: 'Remove', run: () => send('remove', { index: i }) },
        right: i > P.index + 1 ? { label: 'Play next', run: () => send('move', { from: i, to: P.index + 1 }) } : null };
    }
    return { right: { label: 'Add to queue', run: () => { send('addToQueue', { track: t }); toast('Added to queue'); } },
      left: { label: liked.has(t.id) ? 'Unlike' : 'Like', run: () => toggleLike(t) } };
  }
  recognizer(document, {
    soft: true, min: 16, ratio: 2,
    begin(e, x) {
      const row = e.target.closest('.trow');
      if (x < EDGE || !row || e.target.closest('[data-grip], .row-scroll, .more, input, .fp-ctl')) return null;
      if (row.closest('.fp-list') && row.dataset.qi == null) return null;   // the song playing now stays put
      return { row };
    },
    accept(c, axis) {
      if (axis !== 'x') return false;
      c.acts = rowActions(c.row);
      if (!c.acts) return false;
      c.parts = [...c.row.children];
      return true;
    },
    move(c, dx) {
      const act = dx > 0 ? c.acts.right : c.acts.left;
      const d = !act ? rubber(dx, 24) : Math.abs(dx) > 110 ? Math.sign(dx) * (110 + rubber(Math.abs(dx) - 110, 40)) : dx;
      if (!c.bg) { c.bg = document.createElement('i'); c.bg.className = 'swipe-act'; c.row.prepend(c.bg); }
      c.bg.className = `swipe-act ${d > 0 ? 'l' : 'r'}`;
      c.bg.textContent = act ? act.label : '';
      c.bg.style.width = `${Math.abs(d)}px`;
      const armed = !!act && Math.abs(dx) >= 72;
      if (armed !== !!c.armed) { c.armed = armed; if (armed) haptic(); }
      c.bg.classList.toggle('armed', armed);
      for (const p of c.parts) { p.style.transition = 'none'; p.style.transform = `translateX(${d}px)`; }
    },
    end(c, dx, dy, vx) {
      const act = dx > 0 ? c.acts.right : c.acts.left;
      const run = act && (Math.abs(dx) >= 72 || (Math.abs(vx) > FLICK && Math.abs(dx) > 40) && Math.sign(vx) === Math.sign(dx));
      let ms = 0;
      for (const p of c.parts) ms = glide(p, '', vx);
      if (c.bg) { c.bg.style.transition = `width ${ms}ms ${ease}`; c.bg.style.width = '0'; const bg = c.bg; setTimeout(() => bg.remove(), ms + 20); }
      if (run) act.run();
    },
  });

  // ------------------------------------------------------------ drag handles: reorder the queue and playlists
  let ro = null;
  function layoutReorder() {
    const dy = ro.y - ro.y0 + (ro.scroller.scrollTop - ro.st0);
    ro.row.style.transform = `translateY(${dy}px)`;
    const slot = Math.max(0, Math.min(ro.rows.length - 1, ro.from + Math.round(dy / ro.h)));
    if (slot !== ro.slot) { ro.slot = slot; haptic(); }
    ro.rows.forEach((r, k) => {
      if (r === ro.row) return;
      const s = ro.from < slot && k > ro.from && k <= slot ? -ro.h : ro.from > slot && k < ro.from && k >= slot ? ro.h : 0;
      r.style.transform = s ? `translateY(${s}px)` : '';
    });
  }
  // Holding a row near the top or bottom edge scrolls the list, faster the closer it is.
  function autoScroll() {
    if (!ro) return;
    const r = ro.scroller.getBoundingClientRect(), bottom = ro.scroller.matches('.screen') ? r.bottom - 150 : r.bottom;   // a screen's bottom sits under the mini player and tabs
    const v = ro.y < r.top + 70 ? -(r.top + 70 - ro.y) / 5 : ro.y > bottom - 70 ? (ro.y - bottom + 70) / 5 : 0;
    if (v) { ro.scroller.scrollTop += Math.max(-16, Math.min(16, v)); layoutReorder(); }
    requestAnimationFrame(autoScroll);
  }
  document.addEventListener('touchstart', e => {
    const grip = e.touches.length === 1 && e.target.closest && e.target.closest('[data-grip]');
    if (!grip) return;
    const row = grip.closest('.trow'), rows = [...row.parentElement.children].filter(n => n.matches('.trow') && n.querySelector('[data-grip]'));
    const scroller = row.closest('.fp-list, .screen');
    ro = { row, rows, grip, scroller, from: rows.indexOf(row), slot: rows.indexOf(row), h: row.offsetHeight, y0: e.touches[0].clientY, y: e.touches[0].clientY, st0: scroller.scrollTop };
    owner = ro; cancelHold();
    row.classList.add('lifted');
    rows.forEach(r => { if (r !== row) r.classList.add('shifting'); });
    haptic('medium');
    requestAnimationFrame(autoScroll);
  }, { passive: true });
  document.addEventListener('touchmove', e => {   // passive: the handle has touch-action: none, so nothing scrolls under it
    if (!ro) return;
    ro.y = e.touches[0].clientY;
    layoutReorder();
  }, { passive: true });
  const drop = cancelled => {
    if (!ro) return;
    const { row, rows, grip, from, slot } = ro;
    ro = null; dragEnded = Date.now();
    rows.forEach(r => { r.classList.remove('shifting'); r.style.transform = ''; });
    row.classList.remove('lifted');
    if (cancelled === true || slot === from) return;   // Orbit 4.5: an interrupted drag (a call, Control Centre) changes nothing
    const fromIdx = +grip.dataset.grip, toIdx = +rows[slot].querySelector('[data-grip]').dataset.grip;
    if (slot > from) rows[slot].after(row); else rows[slot].before(row);   // where it was dropped, at once
    if (row.closest('.fp-list')) { send('move', { from: fromIdx, to: toIdx }); return; }
    const r = fromRef(row.querySelector('[data-play]').dataset.play);
    if (r && r.ctx.playlistId != null) call('movePlaylistTrack', r.ctx.playlistId, fromIdx, toIdx).then(() => r.ctx.redraw && r.ctx.redraw()).catch(err => toast(err.message));
  };
  document.addEventListener('touchend', () => drop(false), { passive: true });
  document.addEventListener('touchcancel', () => drop(true), { passive: true });

  // Orbit 4.5: the native two-finger pinch (for the Monolith) is only switched on while the full player is open with
  // the Monolith cover. Everywhere else no recognizer outside the page watches your fingers.
  if (NATIVE) {
    let pinch = null;
    const syncPinch = () => {
      const on = $('#player').classList.contains('open') && !!window.OrbitLab && window.OrbitLab.get('object') === 'monolith';
      if (on !== pinch) { pinch = on; send('pinchOn', { on }); }
    };
    new MutationObserver(syncPinch).observe($('#player'), { attributes: true, attributeFilter: ['class'] });
    if (window.OrbitLab && window.OrbitLab.on) window.OrbitLab.on(k => { if (k === 'object') syncPinch(); });
    syncPinch();
  }
})();
