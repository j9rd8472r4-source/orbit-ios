'use strict';
// Stage on the phone: full-screen visuals (Ribbons, Pulsar, Warp) behind the song's name, coloured by the cover.
// Open it from the full player's Stage button. Touch and drag bends the lines.
// Honest note: on the phone the audio plays natively (AVPlayer), so the page can't hear it. These visuals run from a
// simulated spectrum with a steady pulse per song (it starts and stops with the music), not from analysing the sound as
// the desktop Stage does. The readout says so: "PULSE ~N BPM" is the Stage's own pulse, and "READS AS" comes from the
// cover's colour and that pulse.
(function () {
  const SCENES = [['ribbons', 'Ribbons'], ['pulsar', 'Pulsar'], ['warp', 'Warp']];
  let scene = 'ribbons', raf = 0, last = 0, t = 0, energy = 0, bend = null, wasPlaying = false, hist = [], stars = null, cw = 0, ch = 0, dpr = 1;
  let lastBeatN = -1, flash = 0, line = 0.45, lineKick = 0;
  const head = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };   // Warp: where the tunnel is turning (-1..1 each way)
  try { scene = localStorage.getItem('stageScene') || scene; } catch { /* private mode */ }

  const el = document.createElement('section');
  el.id = 'stage'; el.hidden = true;
  el.innerHTML = `<canvas></canvas>
    <div class="st-top"><button data-st-close aria-label="Close the Stage">${icon('down')}</button>
      <div class="st-scenes">${SCENES.map(([k, l]) => `<button data-scene="${k}">${l}</button>`).join('')}</div></div>
    <div class="st-hud" aria-hidden="true"><b class="st-vibe"></b><span class="st-bpm"><i class="st-dot"></i><span></span></span></div>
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
  const songHash = () => { const id = (current() || { id: 'x' }).id; let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const bpm = () => 92 + songHash() % 50;
  const rgbOf = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); if (m) return [+m[1], +m[2], +m[3]]; const h = /^#?([0-9a-f]{6})$/i.exec(c); return h ? [0, 2, 4].map(i => parseInt(h[1].slice(i, i + 2), 16)) : [255, 51, 34]; };
  const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  // a second colour for the scenes: the cover colour turned a third of the way round the wheel
  const shift = ([r, gg, b]) => [gg, b, r].map((v, i) => Math.round(v * 0.6 + [r, gg, b][i] * 0.4));

  function size() {
    dpr = Math.min(devicePixelRatio || 1, 2); cw = innerWidth; ch = innerHeight;
    cv.width = cw * dpr; cv.height = ch * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // Simulated spectrum: smooth drifting bands, bigger in the middle, with a beat kick in the low bands.
  const beatPhase = () => t * bpm() / 60;
  const beatAt = () => Math.pow(Math.max(0, Math.cos(beatPhase() * Math.PI * 2)), 8);
  const band = (i, n, beat) => {
    const u = i / (n - 1), env = Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 1.4);
    const drift = 0.5 + 0.5 * Math.sin(t * (0.8 + u * 1.9) + i * 1.7) * Math.sin(t * 0.43 + i * 0.9);
    return energy * env * (0.25 + 0.55 * drift + 0.5 * beat * (1 - u) * (1 - u));
  };
  // The spectrum at position u (0..1), smoothly interpolated between the 16 bands (no steps).
  const bandAt = (u, beat) => { const f = Math.max(0, Math.min(0.9999, u)) * 15, i = Math.floor(f), k = f - i, s = k * k * (3 - 2 * k); return band(i, 16, beat) * (1 - s) + band(i + 1 > 15 ? 15 : i + 1, 16, beat) * s; };

  // Ribbons: twisting bands of light. Each ribbon is a filled band whose width swells and pinches along its length (the
  // twist), glowing where ribbons cross; the beat brightens their edges and throws a spark off each crest.
  function ribbons(c, b) {
    const N = 6, step = 6, steps = Math.ceil(cw / step), c1 = rgbOf(c), c2 = shift(c1), cb = rgbOf(bone());
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < N; k++) {
      const col = k % 3 === 0 ? c1 : k % 3 === 1 ? c2 : cb, base = ch * (0.28 + 0.44 * k / (N - 1)), amp = ch * 0.085 * (1 + (k % 3) * 0.25);
      const top = [], bot = [];
      let crest = null;
      for (let s = 0; s <= steps; s++) {
        const x = s * step, u = s / steps, a = bandAt(u, b);
        let y = base + Math.sin(u * 5.5 + t * (0.55 + k * 0.13) + k * 1.3) * amp * (0.45 + a * 1.2) + Math.sin(u * 13 - t * 0.9 + k) * amp * 0.18 - a * amp * 1.3;
        if (bend) y -= 80 * Math.exp(-(((x - bend.x) / 80) ** 2)) * Math.exp(-(((base - bend.y) / 110) ** 2));
        const twist = Math.sin(u * 3.2 + t * (0.7 + k * 0.05) + k * 2.1), w = (4 + 26 * Math.abs(twist)) * (0.55 + a * 1.1 + b * 0.25);
        top.push([x, y - w]); bot.push([x, y + w]);
        if (!crest || y < crest[1]) crest = [x, y - w];
      }
      const grad = g.createLinearGradient(0, 0, cw, 0);
      grad.addColorStop(0, rgba(col, 0)); grad.addColorStop(0.25, rgba(col, 0.2 + 0.12 * b)); grad.addColorStop(0.75, rgba(col, 0.2 + 0.12 * b)); grad.addColorStop(1, rgba(col, 0));
      g.beginPath(); top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]); g.closePath();
      g.fillStyle = grad; g.fill();
      g.lineWidth = 1.2 + b * 1.4; g.strokeStyle = rgba(col, 0.55 + 0.4 * b);
      g.beginPath(); top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      if (flash > 0.05 && crest) {
        const r = 10 + 30 * flash, sp = g.createRadialGradient(crest[0], crest[1], 0, crest[0], crest[1], r);
        sp.addColorStop(0, rgba(cb, 0.8 * flash)); sp.addColorStop(1, rgba(col, 0));
        g.fillStyle = sp; g.fillRect(crest[0] - r, crest[1] - r, r * 2, r * 2);
      }
    }
    g.globalCompositeOperation = 'source-over';
  }

  // Pulsar: ridges stacked into the distance. The line where they turn from colour to plain rides the music: the beat
  // kicks it up the stack and it sinks back between beats, drifting slowly with the song.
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
    // where colour starts (0 = the front ridge, 1 = the back): slow drift + the beat's kick, easing back down
    const drift = 0.32 + 0.22 * Math.sin(t * 0.21 + songHash() % 7) + 0.1 * Math.sin(t * 0.57);
    lineKick += (0 - lineKick) * (1 - Math.exp(-dt * 3.2));
    line += (Math.min(0.95, drift + lineKick * energy) - line) * (1 - Math.exp(-dt * 9));
    const H = ch * 0.62, yF = ch * 0.5 + H / 2, sp = H / LINES, c1 = rgbOf(c);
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
      const depth = pos / LINES, lit = depth <= line, edge = Math.max(0, 1 - Math.abs(depth - line) * LINES / 2);   // the ridges at the line glow brightest
      g.strokeStyle = lit ? rgba(c1, 1) : bone(); g.globalAlpha = Math.min(1, 0.25 + 0.9 * u + edge * 0.5); g.lineWidth = 0.8 + 1.5 * u + edge * 1.6; g.stroke();
    }
    g.globalAlpha = 1;
  }

  // Warp: flying through a field of particles at a steady speed. The tunnel turns, left/right or up/down, a few bars at a
  // time; on the beat every particle flares brighter instead of rushing faster.
  function warp(c, b, dt) {
    if (!stars) stars = Array.from({ length: 240 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z: Math.random() }));
    const now = beatPhase();
    if (now >= head.next) {   // a new turn every 4 or 8 beats: one axis at a time, sometimes back to straight
      const pick = Math.random();
      if (pick < 0.4) { head.tx = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.5); head.ty = 0; }
      else if (pick < 0.8) { head.ty = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.4); head.tx = 0; }
      else { head.tx = 0; head.ty = 0; }
      head.next = Math.ceil(now) + (Math.random() < 0.5 ? 4 : 8);
    }
    const ease = 1 - Math.exp(-dt * 1.4);
    head.x += (head.tx - head.x) * ease; head.y += (head.ty - head.y) * ease;
    const speed = (0.1 + energy * 0.32) * dt, fov = cw * 0.38, c1 = rgbOf(c), cb = rgbOf(bone());
    const cx = cw / 2 - head.x * cw * 0.3 + (bend ? (bend.x - cw / 2) * 0.3 : 0), cy = ch / 2 - head.y * ch * 0.25 + (bend ? (bend.y - ch / 2) * 0.3 : 0);
    const glow = 0.35 + 0.65 * (b + flash * 0.6) * energy;
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const s of stars) {
      const px = cx + s.x / s.z * fov, py = cy + s.y / s.z * fov;
      s.z -= speed;
      // turning: the field slides against the turn, nearer particles faster (parallax)
      s.x -= head.x * dt * 0.5 * (1 - s.z * 0.6); s.y -= head.y * dt * 0.5 * (1 - s.z * 0.6);
      if (s.z <= 0.02 || Math.abs(s.x) > 2.2 || Math.abs(s.y) > 2.2) { s.x = Math.random() * 2 - 1 + head.x * 0.8; s.y = Math.random() * 2 - 1 + head.y * 0.8; s.z = 1; continue; }
      const x = cx + s.x / s.z * fov, y = cy + s.y / s.z * fov, near = 1 - s.z, col = (s.x * 7 + s.y * 13) % 1 > 0.5 ? c1 : cb;
      g.globalAlpha = Math.min(1, near * 1.2) * (0.55 + 0.45 * glow);
      g.strokeStyle = rgba(col, 1); g.lineWidth = 0.5 + near * 2.2;
      g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
      const r = (1 + near * 5) * (0.6 + glow * 1.6);   // the shine: a soft halo on each particle, swelling on the beat
      const halo = g.createRadialGradient(x, y, 0, x, y, r);
      halo.addColorStop(0, rgba(cb, 0.9)); halo.addColorStop(0.35, rgba(col, 0.55)); halo.addColorStop(1, rgba(col, 0));
      g.fillStyle = halo; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  // The readout (like the desktop's): the Stage's pulse and what the song reads as, from the cover's colour and that pulse.
  function vibe() {
    const [r, gg, b] = rgbOf(colour()), mx = Math.max(r, gg, b) / 255, mn = Math.min(r, gg, b) / 255, light = (mx + mn) / 2, warm = r > b;
    const fast = bpm() >= 118;
    return fast ? (light > 0.55 ? 'ELECTRIC' : warm ? 'HEAVY' : 'BRIGHT') : light > 0.55 ? 'AIRY' : warm ? 'WARM' : 'DEEP';
  }
  const hudVibe = el.querySelector('.st-vibe'), hudBpm = el.querySelector('.st-bpm span'), hudDot = el.querySelector('.st-dot');
  function hud() {
    hudVibe.textContent = energy > 0.3 ? `READS AS ${vibe()}` : 'LISTENING…';
    hudBpm.textContent = `PULSE ~${bpm()} BPM`;
    hudDot.style.opacity = (0.25 + 0.75 * flash).toFixed(2);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (now - frame.drawn < 20) return;   // about 45 fps: smooth without draining the battery
    frame.drawn = now; t += dt;
    const target = P.playing ? 1 : 0;
    energy += (target - energy) * (1 - Math.exp(-dt * (target ? 5 : 16)));   // starts quickly, falls flat in about a third of a second
    const n = Math.floor(beatPhase() + 0.5);
    if (n !== lastBeatN) { lastBeatN = n; if (P.playing) { flash = 1; lineKick = 0.35 + (n % 4 === 0 ? 0.2 : 0); } }   // each beat (the bar's first a bit harder)
    flash *= Math.exp(-dt * 6);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = scene === 'pulsar' ? '#070707' : scene === 'warp' ? 'rgba(7,7,7,.34)' : 'rgba(7,7,7,.3)';   // the trail the other scenes leave behind
    g.fillRect(0, 0, cw, ch);
    const c = colour(), b = beatAt() * energy;
    if (scene === 'ribbons') ribbons(c, b); else if (scene === 'pulsar') pulsar(c, b, dt); else warp(c, b, dt);
    hud();
  }
  frame.drawn = 0;

  function meta() {
    const tr = current(); if (!tr) return;
    el.querySelector('.st-title').textContent = tr.title;
    el.querySelector('.st-artist').textContent = artistLine(tr);
    el.querySelector('.st-album').textContent = tr.album || '';
    head.next = 0; lastBeatN = -1;
  }
  function setScene(k) {
    scene = k; try { localStorage.setItem('stageScene', k); } catch { /* ignore */ }
    el.querySelectorAll('[data-scene]').forEach(b => b.classList.toggle('on', b.dataset.scene === k));
    hist = []; stars = null; wasPlaying = false; head.x = head.y = head.tx = head.ty = 0; head.next = 0; g.fillStyle = '#070707'; g.fillRect(0, 0, cw, ch);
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
