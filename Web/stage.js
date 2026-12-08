'use strict';
// The ground behind the full player (Orbit 4.4: Pulsar removed; the shader backgrounds draw in scenes.js). It also shows each synced lyric line as it is sung ("pop-up lyrics": over the cover, or floating in Pulsar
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
    if (!cv) return; groundKey = '';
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

  // Orbit 4.4: Pulsar is gone (Nozza). When no shader background draws (off, unsupported, safe mode), the ground is the
  // cover's colour as a soft glow over the dark page, painted only when the song, colour or size changes.
  let groundKey = '';
  function ground() {
    const c = colour(), k = `${c}|${cw}x${ch}`;
    if (k === groundKey) return; groundKey = k;
    const rgb = rgbOf(c);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0d0c11'; g.fillRect(0, 0, cw, ch);
    const gr = g.createRadialGradient(cw * 0.5, ch * 0.34, 10, cw * 0.5, ch * 0.34, Math.max(cw, ch) * 0.8);
    gr.addColorStop(0, rgba(rgb, 0.34)); gr.addColorStop(0.55, rgba(rgb, 0.1)); gr.addColorStop(1, 'rgba(13,12,17,0)');
    g.fillStyle = gr; g.fillRect(0, 0, cw, ch);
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
    if (now - (frame.popAt || 0) > 90) { frame.popAt = now; popLyrics(); }
    const scened = window.OrbitScenes ? window.OrbitScenes.frame(dt) : false;
    cv.style.visibility = scened ? 'hidden' : '';
    if (fadeEl) fadeEl.style.display = 'none';
    if (scened) { groundKey = ''; return; }
    ground();
  }
  frame.drawn = 0;
  const start = () => { if (!raf && player.classList.contains('open') && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };

  // Pop-up lyrics: the line being sung pops in, holds, and fades before the next (synced lyrics only; not while the
  // Lyrics or Queue view is open). Uses the lyrics app.js already fetched for the Lyrics button.
  // Orbit 4.4: pop-up lyrics, in step with the lyrics view: the line in the same bold type, under the artwork, each word
  // filling in as it is sung (CSS transitions timed from the lyric model, so no per-frame work), the next line faint
  // beneath it. Shown in the cover view only, and only for synced lyrics.
  let popModel = null, popFor = '';
  function popLyrics() {
    const box = player.querySelector('.np-pop'), tr = current();
    if (!box || !tr) return;
    const ly = typeof lyricsCache !== 'undefined' ? lyricsCache.get(tr.id) : null;
    const on = popLyricsOn() && npView === 'art' && ly && ly.synced && ly.synced.length && window.OrbitLyrics;
    if (player.classList.contains('has-pop') !== !!on) { player.classList.toggle('has-pop', !!on); if (window.OrbitMonolith) requestAnimationFrame(() => window.OrbitMonolith.layout()); }
    if (!on) { if (popLine !== -2) { box.classList.remove('show'); box.innerHTML = ''; popLine = -2; } return; }
    if (popFor !== tr.id || !popModel) { popFor = tr.id; popModel = window.OrbitLyrics.model(ly, tr.duration || P.duration); }
    const M = popModel, pos = (typeof songClock === 'function' ? songClock() : P.position) || 0;
    let i = -1; for (let k = 0; k < M.lines.length && M.lines[k].t <= pos + 0.15; k++) i = k;
    const ln = M.lines[i], live = ln && pos < ln.end + 1.2;
    const key = live ? i : -1;
    if (key === popLine) return;
    popLine = key;
    if (!live) { box.classList.remove('show'); return; }
    const nx = M.lines[i + 1];
    box.classList.remove('go');
    box.innerHTML = `<p class="pp-l" dir="auto">${ln.words.map(w => `<span class="w" style="transition-delay:${Math.max(0, w.t - pos).toFixed(2)}s;transition-duration:${Math.max(0.12, w.d).toFixed(2)}s">${esc(w.w)} </span>`).join('')}</p>${nx && nx.t - ln.end < 4 ? `<p class="pp-n" dir="auto">${esc(nx.text)}</p>` : ''}`;
    box.classList.add('show');
    void box.offsetWidth; box.classList.add('go');
  }
  window.stagePopReset = () => { popModel = null; popFor = ''; popLine = -2; };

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
  const idleView = () => npView === 'art';   // 4.4: the lyrics view keeps its controls (full-screen lyrics, like a real karaoke view)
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
    const toggleIdle = () => {
    const on = !player.classList.contains('quiet');
    clearTimeout(quietTimer); clearTimeout(pillTimer);
    setQuiet(on);
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit) window.webkit.messageHandlers.orbit.postMessage({ cmd: 'haptic', style: 'soft' });
    if (on) player.classList.add('pill-off'); else { player.classList.remove('pill-off'); idle(); }
  };
  player.addEventListener('click', e => {
    if (!player.classList.contains('open') || !idleView() || !inZone(e.target, e.clientY)) return;
    // Orbit 4.4: answers on the tap itself (no wait for a possible double tap; flipping the slab is in ⋯ and by drag)
    if (window.coverIsHidden && window.coverIsHidden() && npView === 'art') return;
    toggleIdle();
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
  window.stageMeta = () => { popLine = -2; popModel = null; groundKey = ''; if (coverHidden) window.coverShown(true); };
  new MutationObserver(() => { if (ensure()) { popLyrics(); start(); } }).observe(player, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', start);
})();
