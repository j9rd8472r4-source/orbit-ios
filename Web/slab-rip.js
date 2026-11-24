'use strict';
// Changing a slab's design: the slab itself spins like a coin. Spreading two fingers turns it towards edge-on (its thick
// side wall showing); let go past a little way, or flick, and it spins on: at edge-on the design changes, and it lands
// facing you in the new design with a small overshoot. Not far enough: it springs back.
// No copies, overlays, clip paths or blur (the old tear made a dozen extra layers per gesture and WebKit on iPhone left
// stale ones on screen): only the card's `rotate`/`scale` properties change, which combine with the finger-turn
// transform (gestures.js) instead of replacing it. Style only: audio, track and playback position are never touched.
(function () {
  let active = null;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const track = () => (typeof current === 'function' ? current() : null);
  const engine = () => window.OrbitSlabs;
  const cardEl = () => document.querySelector('#player .np-art > .np-card');
  const buzz = style => { try { window.webkit.messageHandlers.orbit.postMessage({ cmd: 'haptic', style }); } catch (_) {} };
  const set = (a, deg, sc) => { a.angle = deg; a.card.style.rotate = 'y ' + deg.toFixed(2) + 'deg'; a.card.style.scale = sc.toFixed(4);
    engine().light(a.card, a.card._rx || 0, (a.card._ry || 0) + deg, false); };   // the light follows the spin
  const dip = deg => 1 - 0.05 * Math.sin(Math.abs(deg) * Math.PI / 180);   // a little smaller edge-on, as if lifted

  function applyStyle(card, style) {
    if (!card || !style || !engine()) return;
    engine().paint(card, style);
    card.dataset.auto = '0';
  }
  function clean() {
    const a = active; if (!a) return;
    active = null;
    cancelAnimationFrame(a.raf);
    a.card.style.rotate = ''; a.card.style.scale = '';
    engine().light(a.card, a.card._rx || 0, a.card._ry || 0);
    a.card.classList.remove('slab-spinning');
  }
  // The new design goes on at edge-on (or at once if the spin is cut short).
  function swap(a) {
    if (a.swapped) return;
    a.swapped = true;
    engine().paint(a.card, a.to);
    a.card.dataset.auto = '0';
    if (a.save) { const t = track(); if (t && engine().key(t) === a.trackId) engine().setOverride(t, a.to.id); }
    buzz('medium');
  }
  // A spin still running when the next one starts lands at once, so quick repeats never lose a change.
  function settle() {
    const a = active; if (!a) return;
    if (a.committed) swap(a);
    clean();
  }
  function begin(song, opts = {}) {
    settle();
    const card = cardEl();
    if (!card || !song || !engine()) return false;
    const from = engine().byId.get(card.dataset.slab) || engine().forTrack(song);
    active = { card, trackId: engine().key(song), from, to: opts.to || engine().next(song, 1, from.id), save: opts.save !== false,
      angle: 0, peak: 0, raf: 0, committed: false, swapped: false };
    card.classList.add('slab-spinning');
    return true;
  }
  // Fingers apart by spreadPx: turn up to 72° (it only changes design once released).
  function progress(spreadPx) {
    const a = active; if (!a || a.committed) return false;
    if (!track() || engine().key(track()) !== a.trackId) { clean(); return false; }
    const px = Number(spreadPx) || 0;
    a.peak = Math.max(a.peak, px);
    const p = clamp((px - 6) / 70, 0, 1), deg = 72 * (1 - (1 - p) * (1 - p));
    cancelAnimationFrame(a.raf);
    set(a, deg, dip(deg));
    return true;
  }
  function animate(a, from, to, ms, ease, done) {
    cancelAnimationFrame(a.raf);
    const start = performance.now();
    const frame = now => {
      if (active !== a) return;
      const k = clamp((now - start) / ms, 0, 1), deg = from + (to - from) * ease(k);
      set(a, deg, dip(deg));
      if (k < 1) a.raf = requestAnimationFrame(frame); else { a.raf = 0; done(); }
    };
    a.raf = requestAnimationFrame(frame);
  }
  const easeIn = k => k * k;
  const springOut = k => 1 - Math.exp(-6.5 * k) * Math.cos(9 * k);   // lands with one small overshoot
  const easeOut = k => 1 - Math.pow(1 - k, 3);
  // Let go: spin through to the new design, or spring back. velocity is the pinch's scale per second (UIKit).
  function finish(velocity = 0) {
    const a = active; if (!a) return false;
    if (!track() || engine().key(track()) !== a.trackId) { clean(); return false; }
    const far = a.angle >= 22, flick = Number(velocity) >= 0.9 && a.peak >= 8;
    if (!far && !flick) { cancel(); return false; }
    a.committed = true;
    if (reduced()) { swap(a); clean(); return true; }
    const left = Math.max(0, 90 - a.angle);
    animate(a, a.angle, 90, 70 + left * 1.6, easeIn, () => {
      swap(a);
      animate(a, -90, 0, 480, springOut, () => { if (active === a) clean(); });
    });
    return true;
  }
  function cancel() {
    const a = active; if (!a) return;
    if (a.committed) return;
    if (a.angle < 0.5 || reduced()) { clean(); return; }
    animate(a, a.angle, 0, 220, easeOut, () => { if (active === a) clean(); });
  }
  // The RIP / NEXT button and Next slab design: the same spin, start to finish.
  function cycle() {
    const song = track();
    if (!song || !begin(song)) return false;
    active.peak = 99;   // a deliberate tap: always goes through, from face-on
    return finish(2);
  }
  // An automatic change (the song's analysis arrived): the same spin, not saved as your choice.
  function spinTo(style) {
    const song = track();
    if (!song || !style || !begin(song, { to: style, save: false })) return false;
    active.peak = 99;   // a deliberate tap: always goes through, from face-on
    return finish(2);
  }
  window.OrbitSlabRip = Object.freeze({ begin, progress, finish, cancel, clear: settle, applyStyle, cycle, spinTo });
})();
