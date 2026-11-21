'use strict';
// Stage on the phone: the desktop's full-screen waves (Ribbons, Pulsar, Warp) behind the song's name, coloured by the cover.
// Open it from the full player's Stage button. Touch and drag bends the lines.
// Honest note: on the phone the audio plays natively, so these visuals run from a simulated spectrum (smooth motion with a
// steady beat that starts and stops with the music), not from analysing the sound as the desktop Stage does.
(function () {
  const SCENES = [['ribbons', 'Ribbons'], ['pulsar', 'Pulsar'], ['warp', 'Warp']];
  let scene = 'ribbons', raf = 0, last = 0, t = 0, energy = 0, bend = null, wasPlaying = false, hist = [], stars = null, cw = 0, ch = 0, dpr = 1;
  try { scene = localStorage.getItem('stageScene') || scene; } catch { /* private mode */ }

  const el = document.createElement('section');
  el.id = 'stage'; el.hidden = true;
  el.innerHTML = `<canvas></canvas>
    <div class="st-top"><button data-st-close aria-label="Close the Stage">${icon('down')}</button>
      <div class="st-scenes">${SCENES.map(([k, l]) => `<button data-scene="${k}">${l}</button>`).join('')}</div></div>
    <div class="st-meta"><small class="st-album"></small><h1 class="st-title"></h1><div class="st-artist"></div></div>
    <div class="st-bottom">
      <input class="st-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
      <div class="st-times"><span class="st-pos">0:00</span><span class="st-dur">0:00</span></div>
      <div class="st-ctl"><button data-cmd="shuffle" class="st-shuffle" aria-label="Shuffle">${icon('shuffle')}</button><button data-cmd="previous" aria-label="Previous">${icon('prev')}</button>
        <button data-cmd="toggle" class="st-play" aria-label="Play or pause"></button><button data-cmd="next" aria-label="Next">${icon('next')}</button><button data-cmd="like" class="st-like" aria-label="Like"></button></div>
    </div>`;
  document.body.append(el);
  const cv = el.querySelector('canvas'), g = cv.getContext('2d');

  const colour = () => (document.getElementById('player').style.getPropertyValue('--tint') || getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#ff3322').trim();
  const bone = () => getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#ece6d6';
  const bpm = () => { const id = (current() || { id: 'x' }).id; let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 92 + h % 50; };

  function size() {
    dpr = Math.min(devicePixelRatio || 1, 2); cw = innerWidth; ch = innerHeight;
    cv.width = cw * dpr; cv.height = ch * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // Simulated spectrum: smooth drifting bands, bigger in the middle, with a beat kick in the low bands.
  const beatAt = () => Math.pow(Math.max(0, Math.cos(t * Math.PI * 2 * bpm() / 60)), 8);
  const band = (i, n, beat) => {
    const u = i / (n - 1), env = Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 1.4);
    const drift = 0.5 + 0.5 * Math.sin(t * (0.8 + u * 1.9) + i * 1.7) * Math.sin(t * 0.43 + i * 0.9);
    return energy * env * (0.25 + 0.55 * drift + 0.5 * beat * (1 - u) * (1 - u));
  };

  // The spectrum at position u (0..1), smoothly interpolated between the 16 bands (no steps).
  const bandAt = (u, beat) => { const f = Math.max(0, Math.min(0.9999, u)) * 15, i = Math.floor(f), k = f - i, s = k * k * (3 - 2 * k); return band(i, 16, beat) * (1 - s) + band(i + 1 > 15 ? 15 : i + 1, 16, beat) * s; };

  function ribbons(c, b) {
    const N = 8, steps = Math.ceil(cw / 7);
    g.lineJoin = 'round';
    for (let k = 0; k < N; k++) {
      const base = ch * (0.3 + 0.4 * k / (N - 1)), amp = ch * 0.07 * (1 + (k % 3) * 0.3);
      g.beginPath();
      for (let s = 0; s <= steps; s++) {
        const x = s * 7, u = s / steps, a = bandAt(u, b);
        let y = base + Math.sin(u * 7 + t * (0.9 + k * 0.17) + k) * amp * (0.35 + a * 1.4) - a * amp * 1.6;
        if (bend) y += 70 * Math.exp(-(((x - bend.x) / 70) ** 2)) * Math.exp(-(((base - bend.y) / 90) ** 2)) * -1;
        s ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = k % 2 ? bone() : c; g.globalAlpha = 0.14; g.lineWidth = 9; g.stroke();
      g.globalAlpha = 0.9; g.lineWidth = 1.6; g.stroke();
    }
    g.globalAlpha = 1;
  }

  function pulsar(c, b, dt) {
    const LINES = 34, PTS = 64, STEP = 70;
    if (energy > 0.05 && !wasPlaying) { hist = []; }                       // play: a fresh stack, filled at once
    wasPlaying = energy > 0.05;
    if (!P.playing) hist.forEach(a => { const k = Math.exp(-dt / 0.09); for (let i = 0; i < a.length; i++) a[i] *= k; });   // pause: falls flat quickly
    if (P.playing) {
      const snap = () => Float32Array.from({ length: PTS }, (_, i) => bandAt(i / (PTS - 1), b) * (0.72 + Math.random() * 0.56));
      while (hist.length < LINES + 1) hist.unshift(snap());
      if (!pulsar.at || performance.now() - pulsar.at > STEP) { pulsar.at = performance.now(); hist.push(snap()); hist.shift(); }
    } else while (hist.length < LINES + 1) hist.unshift(new Float32Array(PTS));
    const H = ch * 0.62, yF = ch * 0.5 + H / 2, sp = H / LINES;
    for (let k = 0; k < hist.length; k++) {
      const pos = hist.length - 1 - k, base = yF - pos * sp, u = 1 - pos / LINES, snap = hist[k];
      if (u <= 0) continue;
      g.beginPath();
      for (let i = 0; i < PTS; i++) {
        const x = i / (PTS - 1) * cw;
        let y = base - snap[i] * sp * 5 * (1 + 0.3 * u);
        if (bend) y -= 40 * Math.exp(-(((x - bend.x) / 60) ** 2)) * Math.exp(-(((base - bend.y) / (sp * 4)) ** 2));
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.lineTo(cw, ch); g.lineTo(0, ch); g.closePath();
      g.fillStyle = 'rgba(7,7,7,.92)'; g.fill();                            // each ridge hides the ones behind it
      g.strokeStyle = u > 0.6 ? c : bone(); g.globalAlpha = Math.min(1, 0.25 + 0.9 * u); g.lineWidth = 0.8 + 1.5 * u; g.stroke();
    }
    g.globalAlpha = 1;
  }

  function warp(c, b, dt) {
    if (!stars) stars = Array.from({ length: 200 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
    const speed = (0.12 + energy * (1.3 + b * 1.2)) * dt, cx = cw / 2 + (bend ? (bend.x - cw / 2) * 0.3 : 0), cy = ch / 2 + (bend ? (bend.y - ch / 2) * 0.3 : 0);
    g.strokeStyle = c; g.lineCap = 'round';
    for (const s of stars) {
      const px = cx + s.x / s.z * cw * 0.35, py = cy + s.y / s.z * cw * 0.35;
      s.z -= speed;
      if (s.z <= 0.02) { s.x = Math.random() * 2 - 1; s.y = Math.random() * 2 - 1; s.z = 1; continue; }
      const x = cx + s.x / s.z * cw * 0.35, y = cy + s.y / s.z * cw * 0.35;
      g.globalAlpha = Math.min(1, (1 - s.z) * 1.4); g.lineWidth = 0.6 + (1 - s.z) * 2.4;
      g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (now - frame.drawn < 20) return;   // about 45 fps: smooth without draining the battery
    frame.drawn = now; t += dt;
    const target = P.playing ? 1 : 0;
    energy += (target - energy) * (1 - Math.exp(-dt * (target ? 5 : 16)));   // starts quickly, falls flat in about a third of a second
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = scene === 'pulsar' ? '#070707' : 'rgba(7,7,7,.28)';       // the trail the other scenes leave behind
    g.fillRect(0, 0, cw, ch);
    const c = colour(), b = beatAt() * energy;
    if (scene === 'ribbons') ribbons(c, b); else if (scene === 'pulsar') pulsar(c, b, dt); else warp(c, b, dt);
  }
  frame.drawn = 0;

  function meta() {
    const tr = current(); if (!tr) return;
    el.querySelector('.st-title').textContent = tr.title;
    el.querySelector('.st-artist').textContent = artistLine(tr);
    el.querySelector('.st-album').textContent = tr.album || '';
  }
  function setScene(k) {
    scene = k; try { localStorage.setItem('stageScene', k); } catch { /* ignore */ }
    el.querySelectorAll('[data-scene]').forEach(b => b.classList.toggle('on', b.dataset.scene === k));
    hist = []; stars = null; wasPlaying = false; g.fillStyle = '#070707'; g.fillRect(0, 0, cw, ch);
  }
  // Transport: the controls fade away after a few seconds of playing so the visuals own the screen; any touch brings them back.
  const seek = el.querySelector('.st-seek'); let seeking = false, quietTimer = 0;
  function wake() { el.classList.remove('quiet'); clearTimeout(quietTimer); if (P.playing && !seeking) quietTimer = setTimeout(() => el.classList.add('quiet'), 4000); }
  function sync() {
    if (el.hidden) return;
    el.querySelector('.st-play').innerHTML = icon(P.playing ? 'pause' : 'play');
    el.querySelector('.st-shuffle').classList.toggle('on', !!P.shuffle);
    const like = el.querySelector('.st-like'), on = current() && liked.has(current().id);
    like.innerHTML = icon(on ? 'heartOn' : 'heart'); like.classList.toggle('on', !!on);
    if (!seeking) { seek.value = P.duration ? Math.round(P.position / P.duration * 1000) : 0; el.querySelector('.st-pos').textContent = clock(P.position); }
    el.querySelector('.st-dur').textContent = clock(P.duration);
    seek.style.setProperty('--p', seek.value / 10 + '%');
    if (!P.playing) wake();
  }
  seek.oninput = () => { seeking = true; el.querySelector('.st-pos').textContent = clock(seek.value / 1000 * P.duration); seek.style.setProperty('--p', seek.value / 10 + '%'); };
  seek.onchange = () => { seeking = false; send('seek', { seconds: seek.value / 1000 * P.duration }); wake(); };
  ['pointerdown', 'pointermove', 'keydown'].forEach(ev => el.addEventListener(ev, wake, { passive: true }));
  window.stageSync = sync;
  window.openStage = () => {
    if (!current()) return;
    closePlayer(); size(); meta(); setScene(scene);
    el.hidden = false; sync(); wake(); requestAnimationFrame(() => el.classList.add('open'));
    if (!raf) raf = requestAnimationFrame(frame);
  };
  window.closeStage = () => {
    el.classList.remove('open');
    setTimeout(() => { el.hidden = true; cancelAnimationFrame(raf); raf = 0; }, 250);
  };
  window.stageMeta = () => { meta(); sync(); };   // app.js calls this when the song changes
  el.addEventListener('click', e => {
    if (e.target.closest('[data-st-close]')) closeStage();
    const s = e.target.closest('[data-scene]'); if (s) setScene(s.dataset.scene);
  });
  const move = e => { const p = e.touches ? e.touches[0] : e; bend = { x: p.clientX, y: p.clientY }; };
  cv.addEventListener('pointerdown', move); cv.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') move(e); });
  cv.addEventListener('pointerup', () => { bend = null; }); cv.addEventListener('pointercancel', () => { bend = null; });
  addEventListener('resize', () => { if (!el.hidden) size(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!el.hidden && !raf) raf = requestAnimationFrame(frame); });
})();
