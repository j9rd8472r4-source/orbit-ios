// Signal inside Magneto: the Trace in the banner, the tuning wheel as the bottom bar, and the song from Orbit at its left. The wheel,
// the icons row and the melting banner are Orbit's (sides.js).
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

  document.addEventListener('DOMContentLoaded', () => {
    const tabs = $('#tabs');
    tabs.insertAdjacentHTML('beforebegin', '<div id="songbar" aria-hidden="true"></div><div id="songstrip"><i class="far"><i></i></i><img alt=""><button class="m" aria-label="Open the song in Orbit"><b></b><small></small></button><button class="c"></button></div>');
    const bar = $('#songbar'), strip = $('#songstrip');
    const again = sidesWheel(bar, tabs, () => root.classList.contains('song'));
    // with or without a song, Shorts hidden or back from a video: the tabs have moved, so the pointer starts at its place
    let was = ''; const look = () => { const now = ['song', 'watching', 'no-shorts'].map(c => root.classList.contains(c)).join(); if (now !== was) { was = now; setTimeout(again, 0); } };
    new MutationObserver(look).observe(root, { attributes: true, attributeFilter: ['class'] });

    // The song (Signal/WebShell.swift sendSong): { title, artist, art, playing, at, length }, or null; the line above it moves by itself
    let now = null, from = 0; const line = () => { if (now && !document.hidden) $('.far i', strip).style.width = `${now.length ? Math.min(100, (now.at + (now.playing ? (Date.now() - from) / 1000 : 0)) / now.length * 100) : 0}%`; }; setInterval(line, 1000);
    window.signalSong = s => {
      now = s; from = Date.now(); line();
      const had = root.classList.contains('song'); root.classList.toggle('song', !!s);
      if (s) {
        const img = $('img', strip), art = safeImg(s.art); if (img.getAttribute('src') !== art) img.src = art;
        $('b', strip).textContent = s.title; $('small', strip).textContent = s.artist;
        const c = $('.c', strip), k = String(s.playing); if (c.dataset.on !== k) { c.dataset.on = k; c.innerHTML = sidesPx(s.playing ? 'pause' : 'play'); c.setAttribute('aria-label', s.playing ? 'Pause the song' : 'Play the song'); }
      }
      if (had !== !!s && typeof scheduleVideoLayout === 'function') scheduleVideoLayout();
    };
    $('.m', strip).onclick = () => send('songOpen'); $('.c', strip).onclick = () => send('songToggle');
  });
})();
