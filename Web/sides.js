// Magneto, the page's part (this page and Signal's both load it; Signal has its own colours in SignalWeb/sides-signal.css):
// - the icons row at the top left of Home, which turns the app into another side (the app spreads it, Orbit/Sides.swift)
// - the top banner that melts away as you scroll down and comes back on a swipe up
// - resting while another side covers this page
// `window.appSides` is this page's side; without it (Sputnik) there is no row.
const SIDES = [['orbit', 'Orbit, music'], ['signal', 'Signal, video'], ['splashdown', 'Splashdown, Reddit']];
const sidesRow = () => (!window.appSides ? '' : `<span class="side-marks" role="group" aria-label="Sides of the app">${SIDES.map(([id, name]) => `<button data-side="${id}" aria-pressed="${id === window.appSides}" aria-label="${name}"><img src="sides-${id}.png" alt=""></button>`).join('')}</span>`);
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.side-marks [data-side]'); if (!b) return;
  e.stopPropagation();
  if (b.dataset.side === window.appSides) return;
  const r = b.getBoundingClientRect(), app = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit;
  if (app) app.postMessage({ cmd: 'side', to: b.dataset.side, x: r.x + r.width / 2, y: r.y + r.height / 2 });
}, true);

// One class changes when the direction changes, and the fade is a plain opacity transition: nothing is moved while you scroll (moving
// headers by script shook on the phone).
(() => {
  const DOWN = 14, UP = 36, seen = new WeakMap();
  const pinned = ':is(.st-jump, .search-row, .searchbox, .add-to):not([hidden])';   // pages with their own bar under the header keep it
  const headOf = s => [...s.querySelectorAll('.vhead, .mhead, .topbar')].find(h => h.closest('.screen') === s && !h.closest('.aero-ext'));
  addEventListener('scroll', e => {
    const s = e.target; if (!s.classList || !s.classList.contains('screen')) return;
    let m = seen.get(s);
    if (!m || (m.h ? !m.h.isConnected : Date.now() - m.at > 1000)) {
      const h = s.querySelector(pinned) ? null : headOf(s);
      m = { h, at: Date.now(), turn: 0, last: 0, away: false }; seen.set(s, m);
      if (h) h.classList.add('meltable');
    }
    if (!m.h) return;
    const y = Math.max(0, Math.min(s.scrollTop, s.scrollHeight - s.clientHeight)), down = y > m.last;
    if (down !== m.down) { m.down = down; m.turn = m.last; }
    m.last = y;
    const away = y < 10 ? false : down ? m.away || y - m.turn > DOWN : m.away && m.turn - y < UP, float = y >= 10;
    if (away !== m.away) { m.away = away; m.h.classList.toggle('melt', away); }
    if (float !== m.float) { m.float = float; m.h.classList.toggle('float', float); }
  }, { capture: true, passive: true });
})();

// Covered by another side, this page still runs (it finds the next songs), but draws nothing: for its own code it is the same as the
// app being out of sight.
(() => {
  if (window.appSides !== 'orbit') return;
  let covered = false, held = new Map(), next = 1e9;
  const ask = window.requestAnimationFrame.bind(window), drop = window.cancelAnimationFrame.bind(window);
  const away = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => covered || away.call(document) });
  window.requestAnimationFrame = f => { if (!covered) return ask(f); held.set(++next, f); return next; };
  window.cancelAnimationFrame = id => { if (!held.delete(id)) drop(id); };
  window.orbitCovered = on => {
    if (on === covered) return;
    covered = on;
    document.documentElement.classList.toggle('covered', on);
    if (!on) { const all = [...held.values()]; held.clear(); all.forEach(f => ask(f)); }
    document.dispatchEvent(new Event('visibilitychange'));
  };
})();
