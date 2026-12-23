'use strict';
// Pulsar, always behind the full player (Orbit 1.2: the Stage is no longer a separate screen, and Ribbons and Warp are
// gone). It also shows each synced lyric line as it is sung ("pop-up lyrics": over the cover, or floating in Pulsar
// when the cover is hidden), and keeps the cover's shown/hidden state (gestures.js pinches it away and back).
// Honest note: on the phone the audio plays natively (AVPlayer), so the page can't hear it live. Pulsar's spectrum is
// simulated; its pulse uses the tempo VibeAnalyzer measured from the downloaded file when there is one, otherwise a
// decorative steady pulse. The readout shows only measured descriptions (slabs.js readout), never the decoration.
(function () {
  const player = document.getElementById('player');
  let raf = 0, last = 0, t = 0, energy = 0, hist = [], wasPlaying = false, cw = 0, ch = 0, dpr = 1, cv = null, g = null;
  let fadeEl = null, fadeKey = '', fadeOp = -1;
  let lastBeatN = -1, flash = 0, line = 0.45, lineKick = 0, sparks = [], phase = 0;
  let popLine = -2, popTimer = 0, coverHidden = false, glowHue = 0, qk = 0;
  try { coverHidden = localStorage.getItem('coverHidden') === '1'; } catch { /* private mode */ }

  const colour = () => (player.style.getPropertyValue('--tint') || getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#ff3322').trim();
  const bone = () => getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#ece6d6';
  const songHash = () => { const id = (current() || { id: 'x' }).id; let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  // A decorative pulse only. Never report this as measured BPM.
  const visualPulse = () => 94 + songHash() % 26;
  const rgbOf = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); if (m) return [+m[1], +m[2], +m[3]]; const h = /^#?([0-9a-f]{6})$/i.exec(c); return h ? [0, 2, 4].map(i => parseInt(h[1].slice(i, i + 2), 16)) : [255, 51, 34]; };
  const rgba = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));

  // The canvas and the lyric line live inside the player, which app.js builds on first open (and the stage area is
  // redrawn on every song change): put them back whenever they're missing.
  function ensure() {
    if (!player.dataset.built) return false;
    // alpha:false: an opaque canvas (it is painted edge to edge every frame), so it is never composited as see-through.
    if (!cv || !cv.isConnected) { cv = document.createElement('canvas'); cv.className = 'np-bg'; cv.setAttribute('aria-hidden', 'true'); player.prepend(cv); g = cv.getContext('2d', { alpha: false }); size(); }
    // The fade under the controls is a page element, not canvas paint (see the end of pulsar()).
    if (!fadeEl || !fadeEl.isConnected) { fadeEl = document.createElement('div'); fadeEl.className = 'np-fade'; fadeEl.setAttribute('aria-hidden', 'true'); cv.after(fadeEl); fadeKey = ''; fadeOp = -1; }
    const stage = player.querySelector('.np-stage');
    if (stage && !stage.querySelector('.np-pop')) { const p = document.createElement('div'); p.className = 'np-pop'; p.setAttribute('aria-live', 'off'); stage.append(p); popLine = -2; }
    player.classList.toggle('cover-off', coverHidden);
    return true;
  }
  function size() {
    if (!cv) return;
    dpr = Math.min(devicePixelRatio || 1, 1.5); cw = innerWidth; ch = innerHeight;   // 3.0.2: 1.5x (thin lines on a dark ground; a third less to fill)
    cv.width = cw * dpr; cv.height = ch * dpr;
  }

  // Simulated spectrum: smooth drifting bands, bigger in the middle, a beat kick in the low bands.
  // The pulse follows the song's measured tempo when VibeAnalyzer found one (halved above 150 so a 70/140 doubt never
  // flashes twice as fast); otherwise the steady decorative pulse. The phase accumulates, so a new reading never jumps.
  const pulseBpm = () => { const s = current(), m = s && window.OrbitSlabs && window.OrbitSlabs.tempo(s);
    if (!m) return visualPulse(); let b = m.bpm; while (b > 150) b /= 2; return b; };
  const beatPhase = () => phase;
  const beatAt = () => Math.pow(Math.max(0, Math.cos(beatPhase() * Math.PI * 2)), 8);
  const band = (i, n, beat) => {
    const u = i / (n - 1), env = Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 1.4);
    const drift = 0.5 + 0.5 * Math.sin(t * (0.8 + u * 1.9) + i * 1.7) * Math.sin(t * 0.43 + i * 0.9);
    return energy * env * (0.25 + 0.55 * drift + 0.5 * beat * (1 - u) * (1 - u));
  };
  const bandAt = (u, beat) => { const f = Math.max(0, Math.min(0.9999, u)) * 15, i = Math.floor(f), k = f - i, s = k * k * (3 - 2 * k); return band(i, 16, beat) * (1 - s) + band(i + 1 > 15 ? 15 : i + 1, 16, beat) * s; };

  // Pulsar: ridges stacked into the distance, narrowing towards the horizon like a landscape. The front ones take the
  // cover's colour, fading to bone further back; the line where colour starts rides the beat up the stack and sinks back
  // between beats; the ridge on that line glows; each beat throws sparks off the front ridge's peaks. With the cover
  // hidden it fills more of the screen. The bottom fades out under the controls so they stay readable.
  function pulsar(dt, pace = 1) {
    const LINES = 40, PTS = 72, STEP = pace ? 64 / pace : 1e9, b = beatAt() * energy * (pace ? 1 : 0);
    if (energy > 0.05 && !wasPlaying) hist = [];
    wasPlaying = energy > 0.05;
    if (!P.playing) hist.forEach(a => { const k = Math.exp(-dt / 0.09); for (let i = 0; i < a.length; i++) a[i] *= k; });
    const snap = () => Float32Array.from({ length: PTS }, (_, i) => bandAt(i / (PTS - 1), b) * (0.72 + Math.random() * 0.56));
    if (P.playing) {
      while (hist.length < LINES + 1) hist.unshift(snap());
      if (!pulsar.at || performance.now() - pulsar.at > STEP) { pulsar.at = performance.now(); hist.push(snap()); hist.shift(); }
    } else while (hist.length < LINES + 1) hist.unshift(new Float32Array(PTS));
    // Push the glowing ridge boundary farther into the distance, so more
    // colour/shape is visible around the upper half of the physical slab.
    const drift = 0.57 + 0.12 * Math.sin(t * 0.21 + songHash() % 7) + 0.07 * Math.sin(t * 0.57);
    lineKick += (0 - lineKick) * (1 - Math.exp(-dt * 3.2));
    line += (Math.min(0.95, drift + lineKick * energy) - line) * (1 - Math.exp(-dt * 9));
    const c1 = rgbOf(colour()), cb = rgbOf(bone());
    // Pulsar runs behind the cover and the idle player details.
    // measured from the player's own top: the canvas moves with the player while it slides open, closed or is dragged
    const py = player.getBoundingClientRect().top;
    const st = player.querySelector('.np-stage'), sr = st && st.getBoundingClientRect();
    const r = sr ? { top: sr.top - py, bottom: sr.bottom - py } : { top: ch * 0.1, bottom: ch * 0.62 };
    // runs on under the song's name (the text has a shadow), fading out only just above the play controls
    // Orbit 3.0.1: the seek bar's place, or the compact strip's in Lyrics and Queue (a hidden seek bar measured 0 and
    // pulled every ridge up into the top band: the 3.0 "bugged waves")
    const sk = player.querySelector('.np-seek'), skr = sk && sk.getBoundingClientRect();
    const strip = player.querySelector('.np-strip'), str = strip && strip.getBoundingClientRect();
    const cr = skr && skr.height > 0 ? { top: skr.top - py } : str && str.height > 0 ? { top: str.top - py } : { top: r.bottom + 120 };
    const ir = { top: cr.top - 60 };
    // Extend the visual field into the large empty area above the cover.
    // Keep the top readout legible and let the ridges travel BEHIND artwork.
    const safeTop = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 47);
    // The waveform should occupy the entire Now Playing stage, including
    // above the slab, instead of starting halfway down a tall iPhone screen.
    const top = Math.max(28, safeTop - 12);
    const frontNormal = Math.min(ch - 20, cr.top + 24);
    const frontIdle = ch + 18;
    const front = frontNormal + (frontIdle - frontNormal) * qk, span = Math.max(80, front - top);
    let crest = null;
    for (let k = 0; k < hist.length; k++) {
      const pos = hist.length - 1 - k, depth = pos / LINES;
      if (depth > 1) continue;
      const u = 1 - depth;   // every ridge full width (narrowing towards the top looked worse)
      const base = top + span * (1 - Math.pow(depth, 0.85)), amp = (span / LINES) * 6 * (0.6 + 0.7 * u), row = hist[k];
      g.beginPath();
      for (let i = 0; i < PTS; i++) {
        const x = (i / (PTS - 1)) * cw, y = Math.max(0, base - row[i] * amp);   // edge to edge, never outside the canvas
        i ? g.lineTo(x, y) : g.moveTo(x, y);
        if (pos === 0 && (!crest || y < crest[1])) crest = [x, y];
      }
      g.lineTo(cw, ch); g.lineTo(0, ch); g.closePath();
      g.fillStyle = 'rgba(13,12,17,.94)'; g.fill();                       // each ridge hides the ones behind it
      const lit = depth <= line, glow = Math.max(0, 1 - Math.abs(depth - line) * LINES / 2.5);
      const col = lit ? mix(c1, cb, Math.max(0, depth / Math.max(line, 0.01) - 0.55) * 0.6)
        : mix(cb, [Math.round(c1[0]*.40+33),Math.round(c1[1]*.40+33),Math.round(c1[2]*.40+33)], depth);
      g.strokeStyle = rgba(col, Math.min(1, 0.45 + 0.55 * u + glow * 0.45));
      g.lineWidth = 0.7 + 1.6 * u * u + glow * 1.8;
      g.stroke();
      if (glow > 0.3) { g.strokeStyle = rgba(c1, 0.18 * glow); g.lineWidth = 7 * glow; g.stroke(); }   // the beat line's glow
    }
    // sparks: thrown up from the front ridge's peak on each beat, falling back as they fade
    if (flash > 0.95 && crest && energy > 0.3) for (let i = 0; i < 10; i++) sparks.push({ x: crest[0] + (Math.random() - 0.5) * 60, y: crest[1], vx: (Math.random() - 0.5) * 90, vy: -60 - Math.random() * 120, life: 1 });
    g.globalCompositeOperation = 'lighter';
    sparks = sparks.filter(p => (p.life -= dt * 1.4) > 0);
    for (const p of sparks) {
      p.vy += 160 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const r = 1.2 + 2.8 * p.life, h = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3);
      h.addColorStop(0, rgba(cb, 0.9 * p.life)); h.addColorStop(0.4, rgba(c1, 0.5 * p.life)); h.addColorStop(1, rgba(c1, 0));
      // kept inside the canvas: no fill ever reaches past its edges (see the fade below)
      const x0 = Math.max(0, p.x - r * 3), y0 = Math.max(0, p.y - r * 3), x1 = Math.min(cw, p.x + r * 3), y1 = Math.min(ch, p.y + r * 3);
      if (x1 > x0 && y1 > y0) { g.fillStyle = h; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
    }
    g.globalCompositeOperation = 'source-over';
    // The ridge field now starts higher, and the fade only protects controls,
    // not the entire area beneath the cover.
    // The fade under the controls. It was canvas paint, a near-black rectangle drawn on past the canvas's bottom edge,
    // and on iPhone exactly that region showed as a flat white block below the front ridge (screen recordings: the
    // white's top edge was always the front ridge, and only while this fill was showing). Now it is a page element
    // whose shape changes only when the layout does and whose opacity follows idle; the canvas draws only in bounds.
    if (fadeEl) {
      const f0 = Math.round(Math.max(top + 90, ir.top + 10)), solid = Math.max(1, Math.round(frontNormal + 28 - f0));
      const k = f0 + ',' + solid;
      if (k !== fadeKey) { fadeKey = k; fadeEl.style.top = f0 + 'px';
        fadeEl.style.background = `linear-gradient(rgba(13,12,17,0) 0px, rgba(13,12,17,.8) ${Math.round(solid * 0.6)}px, #0d0c11 ${solid}px)`; }
      const op = Math.round((1 - qk) * 50) / 50;
      if (op !== fadeOp) { fadeOp = op; fadeEl.style.opacity = String(op); }
    }
  }

  // Audio labels come only from a measured or manually corrected vibe record.
  function readout() {
    const pl=document.getElementById('player'); if(pl&&(pl.classList.contains('q-view')||pl.classList.contains('ly-view')))return;
    const song=current(), info=window.OrbitSlabs && song ? window.OrbitSlabs.readout(song) : {title:'NO AUDIO READ YET',sub:'VISUALS ARE DECORATIVE'};
    const y=(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat'))||47)+58;
    g.font='700 10px -apple-system,"Segoe UI",sans-serif';
    g.textBaseline='middle';
    g.fillStyle=rgba(rgbOf(colour()),.85);g.fillText(info.title.slice(0,48),34,y);
    if(!info.sub)return;
    g.fillStyle='rgba(236,230,214,.55)';g.fillText(info.sub.slice(0,48),34,y+15);
    g.beginPath();g.arc(25,y+15,3,0,Math.PI*2);
    g.fillStyle=rgba(rgbOf(colour()),.25+.55*flash);g.fill();
  }

  function frame(now) {
    raf = 0;
    if (!player.classList.contains('open') || document.hidden || !ensure()) return;   // closed or hidden: stops until opened
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (now - frame.drawn < 20) return;   // about 45 fps: smooth without draining the battery
    // Orbit Lab: Motion (Full / Gentle / Still) slows or stops what moves by itself; the beat phase keeps its tempo
    const pace = window.OrbitLab ? window.OrbitLab.pace() : 1;
    frame.drawn = now; t += dt * pace; phase += dt * pulseBpm() / 60;
    qk += ((player.classList.contains('quiet') && P.playing ? 1 : 0) - qk) * (1 - Math.exp(-dt * 3.5));
    const target = P.playing ? 1 : 0;
    energy += (target - energy) * (1 - Math.exp(-dt * (target ? 5 : 16)));
    const n = Math.floor(beatPhase() + 0.5);
    if (n !== lastBeatN) { lastBeatN = n; if (P.playing && pace) { flash = 1; lineKick = 0.35 + (n % 4 === 0 ? 0.2 : 0); if (n % 4 === 0) glowHue = (glowHue + 17) % 360; } }
    // Orbit 3.0: the Monolith (monolith.js) reads the same pulse for its seam and pillars. measured: the tempo came from
    // VibeAnalyzer; otherwise this is the decorative pulse (never shown as measured).
    window.stagePulse = { playing: !!P.playing, energy: energy * (pace ? 1 : 0.5), beatN: pace ? n : 0, measured: !!(current() && window.OrbitSlabs && window.OrbitSlabs.tempo(current())) };
    if (window.labBeat) window.labBeat(n, pace);
    if (window.OrbitMonolith && P.playing) window.OrbitMonolith.kick();
    flash *= Math.exp(-dt * 6);
    // Orbit Lab: a WebGL background (scenes.js), Still art or Black draws instead of Pulsar; Pulsar is the fallback
    const scened = window.OrbitScenes ? window.OrbitScenes.frame(dt) : false;
    cv.style.visibility = scened ? 'hidden' : '';
    if (fadeEl) fadeEl.style.display = scened ? 'none' : '';
    if (scened) return;
    if (!pace) { const k = `${(current() || {}).id}|${P.playing}|${cw}x${ch}`; if (frame.stillKey === k && frame.stillN > 3) return; if (frame.stillKey !== k) { frame.stillKey = k; frame.stillN = 0; } frame.stillN++; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0d0c11'; g.fillRect(0, 0, cw, ch);
    pulsar(dt * (pace || 1), pace);
    readout();
  }
  frame.drawn = 0;
  const start = () => { if (!raf && player.classList.contains('open') && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  // Pop-up lyrics: the line being sung pops in, holds, and fades before the next (synced lyrics only; not while the
  // Lyrics or Queue view is open). Uses the lyrics app.js already fetched for the Lyrics button.
  function popLyrics() {
    const box = player.querySelector('.np-pop'), tr = current();
    if (!box || !tr) return;
    const ly = typeof lyricsCache !== 'undefined' ? lyricsCache.get(tr.id) : null, lines = ly && ly.synced ? ly.synced : [];
    if (!popLyricsOn() || npView !== 'art' || !lines.length) { if (popLine !== -2) { box.classList.remove('show'); popLine = -2; } return; }
    let i = -1;
    while (i + 1 < lines.length && lines[i + 1].t <= P.position + 0.2) i++;
    if (i === popLine) return;
    popLine = i;
    clearTimeout(popTimer);
    const text = i >= 0 ? (lines[i].text || '').trim() : '';
    box.classList.remove('show');
    if (!text) return;
    void box.offsetWidth;   // restart the pop
    // each word its own span, popping in after the one before
    const words = text.split(/\s+/);
    box.innerHTML = words.map((w, k) => `<span class="w${k === words.length - 1 ? ' last' : ''}" style="--i:${k}">${esc(w)}</span>`).join(' ');
    box.classList.add('show');
    const next = lines[i + 1], hold = next ? Math.max(0.8, Math.min(5, next.t - lines[i].t - 0.35)) : 4;
    popTimer = setTimeout(() => box.classList.remove('show'), hold * 1000);
  }

  // The cover, hidden or shown (gestures.js: pinch it closed to hide it, pinch open or double tap to bring it back;
  // the "Show cover" button too). Remembered.
  window.coverShown = show => {
    coverHidden = !show;
    try { localStorage.setItem('coverHidden', coverHidden ? '1' : '0'); } catch { /* ignore */ }
    player.classList.toggle('cover-off', coverHidden);
    if (window.OrbitMonolith) setTimeout(() => window.OrbitMonolith.kick(), 0);
  };
  window.coverIsHidden = () => coverHidden;

  // Idle: while playing, the extra controls fade after 4 s without a touch (the cover and compact details stay), and
  // "Show cover" (cover hidden) fades after 2 s. A tap brings the controls back first; with the controls up, a tap brings
  // "Show cover" back. Paused: everything stays.
  let quietTimer = 0, pillTimer = 0;
  const moving = '.np-stage, .np-info, .np-seek, .np-times, .np-ctl';
  // 3.0.2: idle is a class switch only. The CSS transitions (opacity and transform, .25 s) do the movement on the
  // compositor; the old FLIP pass measured every part twice and animated on top of the CSS, which made taps feel late.
  function setQuiet(on) {
    if (player.classList.contains('quiet') === on) return;
    player.classList.toggle('quiet', on);
  }
  // Idle in the cover view and in Lyrics (not in Queue: that's a list you're using).
  // Orbit 2.1: idle comes on after 4 s untouched whether the song plays or is paused, and a tap in the idle zone
  // switches it on and off by hand (Nozza's marked screenshots):
  //  - controls showing: the slab area, from under the top bar to the title: the slab itself and the space around it
  //  - idle: everything above the seek bar (cover, background, title)
  // Buttons, the seek bar, lyric lines and the queue keep their own taps. On the cover a single tap waits 280 ms so a
  // double tap still flips it, and a drag still turns it (a drag makes no tap).
  const idleView = () => npView === 'art' || npView === 'lyrics';
  function idle() {
    clearTimeout(quietTimer); clearTimeout(pillTimer);
    if (!idleView() || !player.classList.contains('open')) { setQuiet(false); player.classList.remove('pill-off'); return; }
    quietTimer = setTimeout(() => { if (idleView() && player.classList.contains('open')) setQuiet(true); }, 4000);
    pillTimer = setTimeout(() => player.classList.add('pill-off'), 2000);
  }
  const rect = sel => { const el = player.querySelector(sel); return el && el.offsetParent !== null ? el.getBoundingClientRect() : null; };
  function inZone(t, y) {
    if (!t || !t.closest || !t.closest('#player') || t.closest('button, input, a, .np-list, .ly, .np-seek, .np-top')) return false;
    const top = rect('.np-top'), info = rect('.np-info'), seek = rect('.np-seek');
    if (player.classList.contains('quiet')) return !seek || y < seek.top - 6;
    // Orbit 3.0: the slab area, from under the top bar down to the title (the controls are pinned below it)
    const lo = top ? top.bottom : 0, hi = info ? info.top : innerHeight;
    return y > lo && y < hi;
  }
  // Touching the cover itself (turning it, pinching it away or back, changing its design) is playing with the cover,
  // not asking for the controls: idle stays as it is. So does every finger of a gesture that began on it.
  const down = new Set(); let onCoverGesture = false;
  const coverTouch = e => !!(e.target && e.target.closest && (e.target.closest('.np-art') || (coverHidden && e.target.closest('.np-stage'))));
  player.addEventListener('pointerdown', e => {
    if (!down.size) onCoverGesture = npView === 'art' && coverTouch(e);
    down.add(e.pointerId);
    if (onCoverGesture) return;
    if (idleView() && inZone(e.target, e.clientY)) return;   // the tap (click) below decides
    // 3.0.2: in idle, the compact controls (previous, play/pause, next, the seek bar) work without leaving idle
    if (player.classList.contains('quiet') && e.target.closest && e.target.closest('.np-ctl, .np-seekwrap, .np-seek, .np-times, .np-strip')) return;
    if (player.classList.contains('quiet')) { setQuiet(false); idle(); player.classList.add('pill-off'); return; }
    player.classList.remove('pill-off'); idle();
  }, { capture: true, passive: true });
  // Desktop: moving the mouse brings the controls back, and they fade again once it rests.
  let movedAt = 0;
  player.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || down.size || e.timeStamp - movedAt < 200) return;
    movedAt = e.timeStamp; setQuiet(false); player.classList.remove('pill-off'); idle();
  }, { passive: true });
  let tapTimer = 0;
  const toggleIdle = () => {
    const on = !player.classList.contains('quiet');
    clearTimeout(quietTimer); clearTimeout(pillTimer);
    setQuiet(on);
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'haptic', style: 'soft' });
    if (on) player.classList.add('pill-off'); else { player.classList.remove('pill-off'); idle(); }
  };
  player.addEventListener('click', e => {
    if (!player.classList.contains('open') || !idleView() || !inZone(e.target, e.clientY)) return;
    const onCover = npView === 'art' && coverTouch(e);
    if (!onCover) { clearTimeout(tapTimer); tapTimer = 0; return toggleIdle(); }
    if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; return; }   // second tap: gestures.js flips the cover
    tapTimer = setTimeout(() => { tapTimer = 0; toggleIdle(); }, 230);   // 3.0.2: was 280 ms (the double tap window is 240)
  });
  const lift = e => { down.delete(e.pointerId); if (!down.size && onCoverGesture) { onCoverGesture = false; if (!player.classList.contains('quiet')) idle(); } };
  player.addEventListener('pointerup', lift, { capture: true, passive: true });
  player.addEventListener('pointercancel', lift, { capture: true, passive: true });
  let wasOn = null;
  setInterval(() => { if (P.playing !== wasOn) { wasOn = P.playing; idle(); } }, 500);
  window.stageIdle = idle;

  // app.js calls these: stageSync on every player update, stageMeta when the song changes.
  window.stageSync = () => { if (ensure()) { popLyrics(); start(); } };
  // a new song always starts with its cover showing
  window.stageMeta = () => { popLine = -2; sparks = []; hist = []; if (coverHidden) window.coverShown(true); };
  new MutationObserver(() => { if (ensure()) { popLyrics(); start(); } }).observe(player, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', start);
})();
