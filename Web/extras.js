'use strict';
// Orbit Lab extras: the sleep timer, Nightstand, beat haptics, tilt light, the dock options, the performance meter and
// the Stats exhibition and poster. Each one is independent of playback (nothing here sends a command except the sleep
// timer's own pause, which the app runs natively so it also works locked), and each has a plain fallback.
(function () {
  const L = () => window.OrbitLab;
  const player = document.getElementById('player');

  // ---------------------------------------------------------------- sleep timer
  // The app's Player.swift keeps the real timer (a Timer that runs in the background, or "stop after this song"); this
  // only remembers when it ends, for the label. In the laptop preview the page pauses by itself.
  let sleep = null;   // { until: ms } | { song: trackId }
  let webTimer = 0;
  function setSleep(v) {
    sleep = v; clearTimeout(webTimer);
    if (!v) send('sleep', {});
    else if (v.song) send('sleep', { endOfSong: true });
    else send('sleep', { minutes: (v.until - Date.now()) / 60000 });
    if (!NATIVE && v && v.until) webTimer = setTimeout(() => { if (P.playing) send('toggle'); sleep = null; }, v.until - Date.now());
  }
  window.labSleepLabel = () => {
    if (sleep && sleep.until) { const m = Math.max(0, Math.ceil((sleep.until - Date.now()) / 60000)); if (m > 0) return `Sleep timer · ${m} min left`; sleep = null; }
    if (sleep && sleep.song) return 'Sleep timer · end of this song';
    return 'Sleep timer…';
  };
  window.labSleep = () => {
    const on = !!sleep;
    sheet(`<div class="sheet-title">Sleep timer<small>${on ? esc(window.labSleepLabel()) : 'Music pauses by itself. Works with the screen locked.'}</small></div>`,
      [['15 minutes', '15'], ['30 minutes', '30'], ['45 minutes', '45'], ['1 hour', '60'], ['End of this song', 'song'], ...(on ? [['Turn off', 'off', 'danger']] : [])], k => {
        if (!k) return;
        if (k === 'off') { setSleep(null); toast('Sleep timer off'); return; }
        if (k === 'song') { const t = current(); setSleep({ song: t ? t.id : '' }); toast('Music stops after this song'); return; }
        setSleep({ until: Date.now() + (+k) * 60000 }); toast(`Sleep timer: ${k} min`);
      }, 'float');
  };
  // "end of this song" ends when the song changes (the app has paused by then)
  let lastId = null;
  setInterval(() => { const t = current(), id = t && t.id; if (id !== lastId) { if (sleep && sleep.song && lastId && sleep.song === lastId) sleep = null; lastId = id; } }, 1000);

  // ---------------------------------------------------------------- Nightstand
  // A dim clock for the bedside: the time, the song, the line being sung, a thin progress line. It moves a few pixels
  // every minute (no burn-in) and stops every renderer behind it. Tap to leave.
  let night = null, nightTimer = 0, untouched = performance.now();
  function nightDraw() {
    if (!night) return;
    const d = new Date(), t = current();
    night.querySelector('.ns-time').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '');
    night.querySelector('.ns-day').textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    night.querySelector('.ns-t').textContent = t ? t.title : '';
    night.querySelector('.ns-a').textContent = t ? artistLine(t) : '';
    const ly = t && lyricsCache.get(t.id), lines = ly && ly.synced || [], pos = songClock(), at = lyricClock();
    let i = -1; for (let k = 0; k < lines.length; k++) { if (lines[k].t <= at) i = k; else break; }
    night.querySelector('.ns-ly').textContent = i >= 0 ? String(lines[i].text || '').replace(/<[^>]*>/g, '') : '';
    night.querySelector('.ns-bar b').style.width = `${P.duration ? Math.min(100, pos / P.duration * 100) : 0}%`;
    if (d.getSeconds() === 0 || !night.dataset.moved) { night.dataset.moved = '1'; night.style.setProperty('--dx', `${Math.round(Math.random() * 24 - 12)}px`); night.style.setProperty('--dy', `${Math.round(Math.random() * 30 - 15)}px`); }
  }
  window.labNightstand = on => {
    if (on && !night) {
      night = document.createElement('div'); night.className = 'nightstand'; night.setAttribute('role', 'dialog'); night.setAttribute('aria-label', 'Nightstand. Tap to close.');
      night.innerHTML = '<div class="ns-in"><b class="ns-time"></b><span class="ns-day"></span><p class="ns-ly"></p><span class="ns-t"></span><span class="ns-a"></span><i class="ns-bar"><b></b></i></div>';
      document.body.append(night); player.classList.add('nightstand');
      night.onclick = () => window.labNightstand(false);
      nightDraw(); nightTimer = setInterval(nightDraw, 500);
      requestAnimationFrame(() => night.classList.add('on'));
    } else if (!on && night) {
      clearInterval(nightTimer); const n = night; night = null; n.classList.remove('on'); setTimeout(() => n.remove(), 400);
      player.classList.remove('nightstand'); untouched = performance.now();
      if (window.OrbitMonolith) window.OrbitMonolith.kick();
      if (window.stageSync) window.stageSync();
    }
  };
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { untouched = performance.now(); }, { passive: true, capture: true }));
  setInterval(() => {
    if (night || !L() || L().get('nightstand') !== 'auto') return;
    if (player.classList.contains('open') && P.playing && performance.now() - untouched > 5 * 60000) window.labNightstand(true);
  }, 10000);

  // ---------------------------------------------------------------- beat haptics (opt-in; measured tempo only)
  window.labBeat = (n, pace) => {
    if (!L() || L().get('beatHaptics') !== 'on' || !pace || !P.playing || n % 4 !== 0 || night) return;
    const pulse = window.stagePulse; if (!pulse || !pulse.measured || !player.classList.contains('open')) return;
    buzz('soft');
  };

  // ---------------------------------------------------------------- tilt light (opt-in)
  // The phone's tilt moves the slab's light and the background's parallax, never the slab. Listens only while Now playing
  // is open, low-passed, and only after iOS allowed it (Orbit Lab grants its own page; WebKit still asks once).
  let tiltOn = false, tx = 0, ty = 0, base = null;
  function onTilt(e) {
    if (e.beta == null) return;
    if (!base) base = [e.beta, e.gamma];
    const x = Math.max(-1, Math.min(1, (e.gamma - base[1]) / 25)), y = Math.max(-1, Math.min(1, (e.beta - base[0]) / 25));
    tx += (x - tx) * 0.12; ty += (y - ty) * 0.12;
    if (window.OrbitMonolith && window.OrbitMonolith.tilt) window.OrbitMonolith.tilt(tx, ty);
    if (window.OrbitScenes) window.OrbitScenes.tilt(tx, ty);
  }
  function tiltSync() {
    const want = !!(L() && L().get('tilt') === 'on' && player.classList.contains('open') && !document.hidden);
    if (want === tiltOn) return; tiltOn = want;
    if (want) { base = null; addEventListener('deviceorientation', onTilt); }
    else { removeEventListener('deviceorientation', onTilt); if (window.OrbitMonolith && window.OrbitMonolith.tilt) window.OrbitMonolith.tilt(0, 0); }
  }
  new MutationObserver(tiltSync).observe(player, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', tiltSync);
  if (L()) L().on((k, v) => {
    if (k === 'tilt' && v === 'on' && window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(r => { if (r !== 'granted') { toast('Tilt needs motion access'); } tiltSync(); }).catch(() => tiltSync());
    } else tiltSync();
    if (k === 'hud') hudSync();
  });

  // ---------------------------------------------------------------- the dock: hides while scrolling down (default)
  // Orbit 4.5: the class sits on the dock itself and is written only when it changes (it was on <html>, written on
  // every scroll event, which restyled the whole document while the page scrolled).
  let lastY = new WeakMap(), dockMin = false;
  const dockEl = document.getElementById('dock');
  const setMin = v => { if (v === dockMin) return; dockMin = v; if (dockEl) dockEl.classList.toggle('dock-min', v); };
  window.dockShow = () => setMin(false);
  document.addEventListener('scroll', e => {
    const el = e.target; if (!el || !el.classList || !el.classList.contains('screen')) return;
    if (!L() || L().get('dockHide') !== 'hide') { setMin(false); return; }
    const y = el.scrollTop, p = lastY.get(el) || 0;
    if (Math.abs(y - p) < 12) return;
    lastY.set(el, y);
    setMin(y > p && y > 120);
  }, { capture: true, passive: true });

  // ---------------------------------------------------------------- performance meter (opt-in)
  let hud = null, hudRaf = 0, frames = [], worst = 0;
  function hudLoop(now) {
    hudRaf = requestAnimationFrame(hudLoop);
    frames.push(now); while (frames.length && now - frames[0] > 1000) frames.shift();
    if (frames.length > 1) worst = Math.max(worst * 0.98, now - frames[frames.length - 2]);
    if (!hudLoop.at || now - hudLoop.at > 250) {
      hudLoop.at = now;
      const sc = window.OrbitScenes, mode = player.dataset.scene || '';
      hud.textContent = `${frames.length} fps · worst ${worst.toFixed(1)} ms${mode === 'gl' && sc ? ` · scene ${sc.ms().toFixed(1)} ms` : ''}${L() && L().safe ? ' · SAFE' : ''}`;
    }
  }
  function hudSync() {
    const want = !!(L() && L().get('hud') === 'on');
    if (want && !hud) { hud = document.createElement('div'); hud.className = 'lab-hud'; document.body.append(hud); hudRaf = requestAnimationFrame(hudLoop); }
    else if (!want && hud) { cancelAnimationFrame(hudRaf); hud.remove(); hud = null; }
  }
  hudSync();

  // ---------------------------------------------------------------- Stats: the exhibition wall and a poster
  // StatsScreen calls labStatsExtra(st, label) for HTML under its own page, then labStatsBind(body, st, label).
  window.labStatsExtra = st => {
    if (!st || !st.topSongs || !st.topSongs.length) return '';
    const k = reg(st.topSongs, { from: ['stats', 'Your top songs'] });
    const wall = st.topSongs.slice(0, 12).map((s, i) => `<button class="ex-item" data-play="${k}:${i}" style="--i:${i}">${monoMini(s, 92)}<span class="ex-n">${String(i + 1).padStart(2, '0')}</span><span class="ex-t">${esc(s.title)}</span><small>${plural(s.plays, 'play')}</small></button>`).join('');
    return `<h2 class="sh">Exhibition</h2><p class="ex-sub">Your most played, hung as slabs. Tap one to play it.</p><div class="ex-wall">${wall}</div>
      <button class="ex-poster" data-lab-poster>${icon('download')}<span>Make a poster</span></button>`;
  };
  window.labStatsBind = (body, st, label) => {
    const b = body.querySelector('[data-lab-poster]'); if (!b) return;
    b.onclick = async () => {
      buzz('medium'); b.disabled = true;
      try { const url = await poster(st, label); if (NATIVE) send('sharePoster', { png: url }); else { const a = document.createElement('a'); a.href = url; a.download = 'orbit-poster.png'; a.click(); } }
      catch (e) { toast("Couldn't make the poster"); }
      b.disabled = false;
    };
  };
  // the cover through the app's relay (same origin, so the canvas stays readable)
  const coverImg = url => new Promise(res => {
    if (!url) return res(null);
    const src = /^https:\/\//.test(url) ? `net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 15 }))}` : url;
    fetch(src).then(r => (r.ok ? r.blob() : null)).then(bl => (bl ? createImageBitmap(bl) : null)).then(res, () => res(null));
  });
  async function poster(st, label) {
    try { await Promise.all(['44px "Archivo Black"', '40px "Permanent Marker"', '600 30px "Space Grotesk"', '24px "JetBrains Mono"', 'italic 60px "Instrument Serif"'].map(f => document.fonts.load(f))); } catch { /* fallbacks */ }
    const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const seam = getComputedStyle(document.documentElement).getPropertyValue('--seam').trim() || '#ff3b2a';
    g.fillStyle = '#0d0c11'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#c8ff2e18'; for (let y = 12; y < H; y += 24) for (let x = 12; x < W; x += 24) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    g.fillStyle = '#c8ff2e'; g.font = '40px "Permanent Marker"'; g.fillText('you listened for', 80, 170);
    const mins = Math.round(st.ms / 60000).toLocaleString();
    g.font = '230px "Archivo Black"'; let fs = 230; while (g.measureText(mins).width > W - 160 && fs > 80) { fs -= 10; g.font = `${fs}px "Archivo Black"`; } g.fillText(mins, 72, 170 + fs * 0.95);
    let y = 170 + fs * 0.95 + 70; g.fillStyle = '#f6f2ea'; g.font = '600 44px "Space Grotesk"'; g.fillText(`minutes ${label}`, 80, y);
    // top song: its cover in a titanium frame with the seam line
    const top = st.topSongs[0]; y += 70;
    if (top) {
      const im = await coverImg(top.art), S = 420, x0 = 80;
      const gr = g.createLinearGradient(x0, y, x0 + S + 40, y + S + 140); gr.addColorStop(0, '#c9ccd1'); gr.addColorStop(.5, '#7d8187'); gr.addColorStop(1, '#b3b6bb'); g.fillStyle = gr; g.beginPath(); g.roundRect(x0, y, S + 40, S + 130, 14); g.fill();
      g.strokeStyle = seam; g.lineWidth = 4; g.shadowColor = seam; g.shadowBlur = 24; g.beginPath(); g.roundRect(x0 - 2, y - 2, S + 44, S + 134, 16); g.stroke(); g.shadowBlur = 0;
      if (im) { const side = Math.min(im.width, im.height); g.drawImage(im, (im.width - side) / 2, (im.height - side) / 2, side, side, x0 + 20, y + 20, S, S); } else { g.fillStyle = '#1a1820'; g.fillRect(x0 + 20, y + 20, S, S); }
      g.fillStyle = '#050506'; g.fillRect(x0 + 20, y + S + 34, S, 76);
      for (let i = 0; i < 24; i++) { const h = 10 + Math.abs(Math.sin(i * 1.7 + st.plays)) * 54; g.fillStyle = seam; g.globalAlpha = .55 + .45 * (h / 64); g.fillRect(x0 + 30 + i * (S - 20) / 24, y + S + 104 - h, (S - 20) / 24 - 5, h); } g.globalAlpha = 1;
      const tx = x0 + S + 80; g.fillStyle = '#c8ff2e'; g.font = '24px "JetBrains Mono"'; g.fillText('TOP SONG', tx, y + 40);
      g.fillStyle = '#f6f2ea'; g.font = 'italic 64px "Instrument Serif"'; wrap(g, top.title, tx, y + 110, W - tx - 60, 66, 4);
      g.fillStyle = '#9e98a8'; g.font = '600 30px "Space Grotesk"'; g.fillText(`${top.plays} plays`, tx, y + S + 100);
      y += S + 200;
    }
    g.fillStyle = '#c8ff2e'; g.font = '24px "JetBrains Mono"'; g.fillText('MOST PLAYED', 80, y); y += 30;
    st.topSongs.slice(0, 6).forEach((s, i) => { y += 76; g.fillStyle = i ? '#f6f2ea' : seam; g.font = '44px "Archivo Black"'; g.fillText(String(i + 1).padStart(2, '0'), 80, y); g.fillStyle = '#f6f2ea'; g.font = '600 38px "Space Grotesk"'; clip(g, s.title, 190, y, W - 400); g.fillStyle = '#9e98a8'; g.font = '24px "JetBrains Mono"'; g.textAlign = 'right'; g.fillText(`${s.plays}`, W - 80, y); g.textAlign = 'left'; });
    y += 90; const arts = (st.topArtists || []).slice(0, 3).map(a => a.name).join(' · ');
    if (arts) { g.fillStyle = '#c8ff2e'; g.font = '24px "JetBrains Mono"'; g.fillText('ARTISTS', 80, y); g.fillStyle = '#ff2e88'; g.font = '40px "Permanent Marker"'; clip(g, arts, 80, y + 64, W - 160); y += 110; }
    // hours strip
    const maxH = Math.max(1, ...st.byHour), cw = (W - 160) / 24; st.byHour.forEach((n, h) => { g.fillStyle = '#c8ff2e'; g.globalAlpha = Math.max(.08, n / maxH); g.fillRect(80 + h * cw, H - 230, cw - 6, 60); }); g.globalAlpha = 1;
    g.fillStyle = '#9e98a8'; g.font = '22px "JetBrains Mono"'; ['12a', '6a', '12p', '6p'].forEach((l, i) => g.fillText(l, 80 + i * 6 * cw, H - 140));
    g.fillStyle = '#f6f2ea'; g.font = '44px "Archivo Black"'; g.fillText('ORBIT', 80, H - 64); g.fillStyle = '#c8ff2e'; g.font = '30px "Permanent Marker"'; g.fillText('lab', 268, H - 66);
    g.fillStyle = '#9e98a8'; g.font = '22px "JetBrains Mono"'; g.textAlign = 'right'; g.fillText(`${st.plays.toLocaleString()} plays · ${st.uniqueSongs} songs · ${st.uniqueArtists} artists`, W - 80, H - 66); g.textAlign = 'left';
    return c.toDataURL('image/png');
  }
  function clip(g, s, x, y, max) { s = String(s); if (g.measureText(s).width <= max) return g.fillText(s, x, y); while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); g.fillText(s + '…', x, y); }
  function wrap(g, s, x, y, max, lh, rows) { const ws = String(s).split(' '); let line = '', r = 0; for (const w of ws) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > max && line) { if (r === rows - 1) { clip(g, line + ' ' + w, x, y + r * lh, max); return; } g.fillText(line, x, y + r * lh); r++; line = w; } else line = t; } g.fillText(line, x, y + r * lh); }
})();

// Orbit Lab: song progress 0..1 for the cassette spools
window.labProgress = () => (P.duration ? Math.min(1, Math.max(0, songClock() / P.duration)) : 0);
// Orbit Lab: Object changes rebuild the cover stage (Monolith, cassette, jewel case or flat picture)
if (window.OrbitLab) window.OrbitLab.on(k => {
  if ((k === 'object' || k === '*') && typeof npView !== 'undefined' && npView === 'art') { const p = $('#player'); if (p && current()) { p.dataset.track = ''; drawPlayer(); } }
});
