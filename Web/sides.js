// Magneto, the page's part (this page and Signal's both load it; Signal has its own colours in SignalWeb/sides-signal.css):
// - the icons row at the top left of Home, which turns the app into another side (the app spreads it, Orbit/Sides.swift)
// - the top banner that melts away as you scroll down and comes back on a swipe up
// - resting while another side covers this page
// - the bottom bar's tuning wheel and its pixel icons, one size on every side (Splashdown has its own copy in splash.css and app.js)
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

// ---- the bottom bar: 65 points and the home line, on every side. Icons on an 11 by 11 grid, as OrbitTerm.px
const SIDE_ICONS = { gear: '....###.... .#..###..#. ..#######.. ..##...##.. ###.....### ###.....### ###.....### ..##...##.. ..#######.. .#..###..#. ....###....', home: '.....#..... ....###.... ...#####... ..##...##.. .##.....##. ##.......## .#.......#. .#.......#. .#..###..#. .#..###..#. .#..###..#.', search: '..####..... .##..##.... ##....##... #......#... #......#... ##....##... .##..###... ..####.##.. ........##. .........## ..........#', library: '##.##...... ##.##.##... ##.##.##... ##.##..##.. ##.##..##.. ##.##..##.. ##.##...##. ##.##...##. ##.##...##. ##.##....## ##.##....##', person: '....###.... ...#####... ...#####... ...#####... ....###.... ........... ..#######.. .#########. ########### ########### ...........', bell: '.....#..... ...#####... ..#.....#.. ..#.....#.. ..#.....#.. ..#.....#.. ..#.....#.. .#.......#. ########### ........... ....###....', shorts: '..#######.. ..#.....#.. ..#.....#.. ..#.#...#.. ..#.##..#.. ..#.###.#.. ..#.##..#.. ..#.#...#.. ..#.....#.. ..#.....#.. ..#######..', play: '..##....... ..####..... ..######... ..########. ..######### ..########. ..######... ..####..... ..##....... ........... ...........', pause: '.###...###. .###...###. .###...###. .###...###. .###...###. .###...###. .###...###. .###...###. .###...###. .###...###. ...........' };
const sidesPx = k => `<svg class="px" viewBox="0 0 11 11" shape-rendering="crispEdges" aria-hidden="true"><path d="${SIDE_ICONS[k].split(' ').map((r, y) => [...r.matchAll(/#+/g)].map(m => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`).join('')).join('')}"/></svg>`;

// The ribbed tuning wheel of a pocket radio, seen side on, in two-point pixels, lit in yellow under your tab. Drawn into `host`, behind
// `tabs`; only the pointer moves, when you change tabs. `song()` says whether a song stands at the left. Returns "draw it again".
const sidesWheel = (host, tabs, song) => {
  const U = 2, Y = '#ffff00', GLOW = '#55550a', BONE = '#f3efe6', BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], dither = (x, y, l) => BAYER[(y & 3) * 4 + (x & 3)] < l * 16;
  const cv = document.createElement('canvas'), g = cv.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)'); host.replaceChildren(cv); let at = null, raf = 0;
  const box = (x, y, a, b, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), a, b); };
  const paint = n => {
    const W = Math.ceil(innerWidth / U), H = Math.ceil(host.offsetHeight / U); if (!H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv.style.width = `${W * U}px`; cv.style.height = `${H * U}px`; }
    const x0 = song() ? Math.floor((innerWidth - 131) / U) : 0, w = W - x0, c = (x0 + W) / 2, wide = w > 90;
    box(0, 0, W, H, '#050505'); box(x0, 0, w, H, '#0a0a09');
    for (let i = -40; i <= 40; i++) { const t = i / (wide ? 40 : 18) * Math.PI / 2; if (Math.abs(t) > 1.5) continue; const x = c + Math.sin(t) * (w / 2 - 1), l = Math.cos(t), col = l > .8 ? '#8a877d' : l > .5 ? '#55534c' : '#2e2d29'; box(x, 2, l > .6 ? 2 : 1, 7, col); box(x, H - 7, l > .6 ? 2 : 1, 5, col); box(x, 2, 1, 1, l > .6 ? BONE : col); }
    box(x0, 10, w, 1, '#33322e'); box(x0, H - 9, w, 1, '#33322e');
    for (let y = 11; y < H - 9; y++) for (let x = x0; x < W; x++) { const e = Math.abs(x - c) / (w / 2), d = Math.abs(x - n); if (d < 12 && dither(x, y, .8 * (1 - d / 12))) box(x, y, 1, 1, GLOW); else if (dither(x, y, .55 * (1 - e * e))) box(x, y, 1, 1, '#22221d'); }
    for (let i = 0; i < 5; i++) { box(n - 5 + i, 1 + i, 10 - i * 2, 1, Y); box(n - 5 + i, H - 2 - i, 10 - i * 2, 1, Y); }
    box(n - 1, 5, 2, 5, Y); box(n - 1, H - 9, 2, 3, Y);
  };
  const draw = () => {
    cancelAnimationFrame(raf);
    const on = tabs.querySelector('button.on'), r = on && on.getBoundingClientRect(); if (!r || !r.width) return;
    const to = (r.left + r.width / 2) / U;
    if (at === null || calm.matches) at = to;
    at = Math.abs(to - at) < .8 ? to : at + (to - at) * .38;
    paint(Math.round(at));
    if (at !== to) raf = requestAnimationFrame(draw);
  };
  const again = () => { at = null; draw(); };   // the tabs have moved: the pointer starts at its place
  new MutationObserver(draw).observe(tabs, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', again); draw(); setTimeout(draw, 400);
  return again;
};
document.addEventListener('DOMContentLoaded', () => {   // Orbit's own bar (Signal's: SignalWeb/sides-signal.js)
  const dock = document.getElementById('dock'), tabs = document.getElementById('tabs'); if (!dock || !tabs) return;
  const host = document.createElement('div'); host.id = 'wheel'; host.setAttribute('aria-hidden', 'true'); document.getElementById('pill').prepend(host);
  let was = dock.classList.contains('has-song'); const again = sidesWheel(host, tabs, () => dock.classList.contains('has-song'));
  new MutationObserver(() => { const now = dock.classList.contains('has-song'); if (now !== was) { was = now; again(); } }).observe(dock, { attributes: true, attributeFilter: ['class'] });
});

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
