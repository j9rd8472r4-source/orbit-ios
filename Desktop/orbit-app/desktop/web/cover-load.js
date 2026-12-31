'use strict';
// Orbit desktop, covers on their way in. Any picture that is not there within a moment shows moving pixels, then a tiny version
// of itself in big pixels, and the real one dissolves in when it has arrived. One that is there at once shows none of this.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)'), B8 = window.OrbitHomeNext.looks.B8, WAIT = 120, root = document.documentElement;
  // the patterns, drawn once: a drift of coral dots, and three stages of a dissolve
  const tile = (w, h, cell, on) => { const c = document.createElement('canvas'); c.width = w * cell; c.height = h * cell; const g = c.getContext('2d', { willReadFrequently: true }); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const f = on(x, y); if (f) { g.fillStyle = f; g.fillRect(x * cell, y * cell, cell, cell); } } return `url(${c.toDataURL()})`; };
  root.style.setProperty('--px-wait', tile(8, 32, 4, (x, y) => (.5 - .42 * Math.cos(y / 32 * Math.PI * 2) > B8[y & 7][x] + .28 ? '#7a2f1f' : '#171614')));
  [.34, .6, .84].forEach((k, i) => root.style.setProperty(`--px-m${i + 1}`, tile(8, 8, 4, (x, y) => (B8[y][x] < k ? '#000' : ''))));
  // the smallest version its server has
  const tiny = src => { const u = src.split('#')[0]; return /googleusercontent\.com|ggpht\.com/.test(u) && /=w\d+-h\d+/.test(u) ? u.replace(/=w\d+-h\d+/, '=w16-h16') : /mzstatic\.com/.test(u) ? u.replace(/\/\d+x\d+bb\./, '/30x30bb.') : /ytimg\.com\/vi\//.test(u) ? u.replace(/\/[^/]*$/, '/default.jpg') : ''; };
  const ready = im => im.complete && im.naturalWidth > 0;
  const clear = im => { im.classList.remove('px-slow'); im.style.backgroundImage = ''; };
  const seen = new IntersectionObserver(list => {
    for (const { target: im, isIntersecting } of list) {
      if (!isIntersecting) continue; seen.unobserve(im); if (im.complete || !im.isConnected) continue;
      im.classList.add('px-slow'); const src = im.src, small = tiny(src); if (!small || small === src) continue;
      const t = new Image(); t.onload = () => { if (!im.complete && im.src === src && t.naturalWidth) { im.style.setProperty('background-image', `url("${small}")`, 'important'); im.classList.add('px-tiny'); } }; t.src = small;
    }
  });
  let fresh = [], timer = 0;
  const check = () => { timer = 0; const list = fresh; fresh = []; for (const im of list) if (im.isConnected && im.getAttribute('src') && !im.complete) seen.observe(im); };
  const watch = im => { fresh.push(im); if (!timer) timer = setTimeout(check, WAIT); };
  new MutationObserver(list => { for (const m of list) { if (m.type === 'attributes') { if (m.target.tagName === 'IMG') watch(m.target); continue; } for (const n of m.addedNodes) { if (n.tagName === 'IMG') watch(n); else if (n.firstElementChild) for (const im of n.getElementsByTagName('img')) watch(im); } } }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  document.querySelectorAll('img').forEach(watch);
  document.addEventListener('load', e => {
    const im = e.target; if (im.tagName !== 'IMG') return; seen.unobserve(im); if (!im.classList.contains('px-slow') || !ready(im)) return;
    im.classList.remove('px-tiny'); clear(im); if (still.matches) return; im.classList.add('px-in'); setTimeout(() => im.classList.remove('px-in'), 260);
  }, true);
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') { e.target.classList.remove('px-tiny'); clear(e.target); } }, true);
})();
