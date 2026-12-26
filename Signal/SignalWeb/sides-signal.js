// Signal inside Magneto: the Trace in the banner, the tuning wheel as the bottom bar, and the song from Orbit at its left. Drawn once
// in two-point pixels; only the wheel's pointer moves, when you change tabs. The icons row and the melting banner are Orbit's (sides.js).
(() => {
  const root = document.documentElement, U = 2, Y = '#ffff00', D1 = '#9a9a00', D2 = '#55550a', D3 = '#2c2c0a', BONE = '#f3efe6';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], dither = (x, y, l) => BAYER[(y & 3) * 4 + (x & 3)] < l * 16;
  const pen = (w, h) => { const c = document.createElement('canvas'); c.width = Math.ceil(w / U); c.height = Math.ceil(h / U); const g = c.getContext('2d'); return { c, W: c.width, H: c.height, dot: (x, y, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), 1, 1); }, box: (x, y, a, b, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), a, b); } }; };

  // The banner (aero.js asks for it): one smooth burst between the word SIGNAL and the bell, thinning out to nothing at both ends.
  window.bannerArt = (kind, w, h, el) => {
    if (kind === 'play') return '<i></i>';
    const o = pen(w, h), at = el.getBoundingClientRect(), left = el.querySelector('.signal-home-wordmark, .topbar-title, .vtop > button'), right = el.querySelector('.head-btns');
    if (!left) return '<i></i>';
    const words = document.createRange(); words.selectNodeContents(left);   // a title's box runs to the edge: its words end sooner
    const a = left.matches('.topbar-title') ? words.getBoundingClientRect() : left.getBoundingClientRect(), b = right && right.getBoundingClientRect();
    const x0 = Math.ceil((a.right - at.left) / U) + 2, x1 = Math.min(b && b.width ? Math.floor((b.left - at.left) / U) + 2 : o.W - 8, x0 + 80), mid = Math.round((a.top + a.height / 2 - at.top) / U) - 1;
    if (x1 - x0 < 18) return '<i></i>';   // no room for a wave
    const n = x1 - x0; let was = 0;
    for (let i = 0; i <= n; i++) { const e = Math.sin(Math.PI * i / n) ** 2, v = Math.round(Math.sin((i - n / 2) * .86 + 1.57) * e * 9); for (let y = Math.min(v, was); y <= Math.max(v, was); y++) o.dot(x0 + i, mid + y, e < .02 ? D3 : e < .07 ? D2 : e < .16 ? D1 : Y); was = v; }
    return `<img alt="" src="${o.c.toDataURL()}" style="width:${o.W * U}px;height:${o.H * U}px">`;
  };

  // The ribbed tuning wheel of a pocket radio, seen side on, with a pointer above and below your tab at n
  const wheel = (o, x0, x1, n) => {
    const { H, dot, box } = o, w = x1 - x0, c = (x0 + x1) / 2, wide = w > 90;
    box(x0, 0, w, H, '#0a0a09');
    for (let i = -40; i <= 40; i++) { const t = i / (wide ? 40 : 18) * Math.PI / 2; if (Math.abs(t) > 1.5) continue; const x = c + Math.sin(t) * (w / 2 - 1), l = Math.cos(t), col = l > .8 ? '#8a877d' : l > .5 ? '#55534c' : '#2e2d29'; box(x, 2, l > .6 ? 2 : 1, 7, col); box(x, H - 7, l > .6 ? 2 : 1, 5, col); dot(x, 2, l > .6 ? BONE : col); }
    box(x0, 10, w, 1, '#33322e'); box(x0, H - 9, w, 1, '#33322e');
    for (let y = 11; y < H - 9; y++) for (let x = x0; x < x1; x++) { const e = Math.abs(x - c) / (w / 2); if (dither(x, y, .55 * (1 - e * e))) dot(x, y, '#22221d'); const d = Math.abs(x - n); if (d < 12 && dither(x, y, .8 * (1 - d / 12))) dot(x, y, D2); }
    for (let i = 0; i < 5; i++) { box(n - 5 + i, 1 + i, 10 - i * 2, 1, Y); box(n - 5 + i, H - 2 - i, 10 - i * 2, 1, Y); }
    box(n - 1, 5, 2, 5, Y); box(n - 1, H - 9, 2, 3, Y);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const tabs = $('#tabs'), calm = matchMedia('(prefers-reduced-motion: reduce)'); let at = null, raf = 0;
    tabs.insertAdjacentHTML('beforebegin', '<div id="songbar" aria-hidden="true"></div><div id="songstrip"><img alt=""><button class="m" aria-label="Open the song in Orbit"><b></b><small></small></button><button class="c"></button></div>');
    const bar = $('#songbar'), strip = $('#songstrip');
    const draw = () => {
      cancelAnimationFrame(raf);
      const on = $('button.on', tabs), r = on && on.getBoundingClientRect(); if (!r || !r.width) return;
      const to = (r.left + r.width / 2) / U, o = pen(innerWidth, 73);
      if (at === null || calm.matches) at = to;
      at = Math.abs(to - at) < .8 ? to : at + (to - at) * .38;
      wheel(o, root.classList.contains('song') ? Math.floor(tabs.getBoundingClientRect().left / U) - 1 : 0, o.W, Math.round(at));
      o.c.style.width = `${o.W * U}px`; o.c.style.height = `${o.H * U}px`; bar.replaceChildren(o.c);
      if (at !== to) raf = requestAnimationFrame(draw);
    };
    new MutationObserver(draw).observe(tabs, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    // with or without a song, Shorts hidden or back from a video: the tabs have moved, so the pointer starts at its place
    let was = ''; const look = () => { const now = ['song', 'watching', 'no-shorts'].map(c => root.classList.contains(c)).join(); if (now !== was) { was = now; at = null; setTimeout(draw, 0); } };
    new MutationObserver(look).observe(root, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', () => { at = null; draw(); }); draw(); setTimeout(draw, 400);

    // The song (Signal/WebShell.swift sendSong): { title, artist, art, playing }, or null
    window.signalSong = s => {
      const had = root.classList.contains('song'); root.classList.toggle('song', !!s);
      if (s) {
        const img = $('img', strip), art = safeImg(s.art); if (img.getAttribute('src') !== art) img.src = art;
        $('b', strip).textContent = s.title; $('small', strip).textContent = s.artist;
        const c = $('.c', strip), k = String(s.playing); if (c.dataset.on !== k) { c.dataset.on = k; c.innerHTML = icon(s.playing ? 'pause' : 'play'); c.setAttribute('aria-label', s.playing ? 'Pause the song' : 'Play the song'); }
      }
      if (had !== !!s && typeof scheduleVideoLayout === 'function') scheduleVideoLayout();
    };
    $('.m', strip).onclick = () => send('songOpen'); $('.c', strip).onclick = () => send('songToggle');
  });
})();
