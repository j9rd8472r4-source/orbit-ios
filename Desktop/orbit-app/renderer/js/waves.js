'use strict';
// Live waves: the song's real spectrum and waveform (Web Audio analyser on both playback decks) drawn as light-painted ribbons.
//   * centre of the screen = bass, edges = treble: each ribbon's height at a point is the strength of that frequency band
//   * the white trace is the actual waveform; beats (spectral flux) kick the ribbons; the tempo sets the speed
//   * colour follows how the song sounds (dark/heavy -> bright/airy) blended with the album artwork's colour
//   * the cursor bends the strands; in Stage (V) a click sends a shockwave along them
// The scenes themselves (ribbons, black hole, pulsar, warp) are in scenes.js. Also draws the player's "listened so far" trace and sets the --vibe / --vibe2 CSS colours the rest of the UI uses.
// Tuning: app.config.js `waves`. If the analyser can't start, playback is untouched and the waves just idle.

const Waves = (() => {
  const W = CONFIG.waves, root = document.documentElement;
  const cv = $('#wave'), g = cv.getContext('2d'), tr = $('#trace'), tg = tr.getContext('2d');
  const NB = W.bands, TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

  // ---- audio graph: both decks -> analyser -> speakers (element volume still applies, so crossfades are unchanged) ----
  let ac, an, freq, wav, ready = false;
  try {
    ac = new AudioContext(); an = ac.createAnalyser(); an.fftSize = W.fftSize; an.smoothingTimeConstant = W.smoothing;
    for (const d of decks) ac.createMediaElementSource(d).connect(an);
    an.connect(ac.destination);
    freq = new Uint8Array(an.frequencyBinCount); wav = new Uint8Array(an.fftSize); ready = true;
  } catch (e) { dlog('warn', 'waves: audio analysis unavailable (' + e.message + ')'); }
  onDeck('playing', () => { if (ac && ac.state !== 'running') ac.resume(); });

  // log-spaced band edges (bin index), bass bands at the start
  const maxBin = ready ? Math.min(freq.length - 1, 700) : 700, edge = [1];
  for (let b = 1; b <= NB; b++) edge[b] = Math.min(maxBin, Math.max(edge[b - 1] + 1, Math.round(Math.pow(maxBin, b / NB))));

  // ---- analysis state ----
  const spec = new Float32Array(NB), prevRaw = new Float32Array(NB);
  const V = { energy: 0, bright: .5, bassy: .4, punch: .3, bpm: 0 };   // slow-moving "how does this song feel"
  const F = { rms: 0, bass: 0, mid: 0, high: 0, kick: 0 };             // fast, per frame
  let age = 0, fluxAvg = 0, lastBeat = 0, peak = .5, rmsPeak = .2;
  const beats = [];
  const slow = (cur, x, dt) => cur + (x - cur) * (1 - Math.exp(-dt / clamp(age, 1.5, 9)));

  function analyse(dt, now) {
    if (ready) { an.getByteFrequencyData(freq); an.getByteTimeDomainData(wav); }
    const playing = ready && !audio.paused;
    let flux = 0, lvl = 0;
    for (let b = 0; b < NB; b++) {
      let mx = 0, s = 0; const a = edge[b], z = Math.max(edge[b + 1], a + 1);
      for (let i = a; i < z; i++) { const v = (ready ? freq[i] : 0) / 255; s += v; if (v > mx) mx = v; }
      const m = .5 * mx + .5 * s / (z - a);
      spec[b] += (m - spec[b]) * (1 - Math.exp(-dt * (m > spec[b] ? 40 : 7)));   // fast attack, slow release
      flux += Math.max(0, m - prevRaw[b]); prevRaw[b] = m; lvl = Math.max(lvl, spec[b]);
    }
    peak = Math.max(lvl, peak - dt * .05);
    const band = (a, z) => { let s = 0; for (let i = a; i < z; i++) s += freq[i]; return s / ((z - a) * 255); };
    let rms = 0, wsum = 0, csum = 0;
    if (ready) {
      for (let i = 0; i < wav.length; i += 2) { const v = (wav[i] - 128) / 128; rms += v * v; }
      rms = Math.sqrt(rms / (wav.length / 2));
      F.bass = band(1, 10); F.mid = band(10, 93); F.high = band(93, 465);
      for (let i = 1; i < maxBin; i++) { wsum += freq[i]; csum += freq[i] * i; }
    }
    F.rms += (rms - F.rms) * (1 - Math.exp(-dt * 14)); rmsPeak = Math.max(F.rms, rmsPeak - dt * .03);
    F.kick *= Math.exp(-dt * 7);
    // beat = a spike of new spectral energy well above its recent average
    fluxAvg += (flux - fluxAvg) * (1 - Math.exp(-dt / .6));
    if (playing && flux > fluxAvg * 1.45 + .03 && now - lastBeat > 190) {
      if (lastBeat) { const iv = now - lastBeat; if (iv < 1000) { beats.push(iv); if (beats.length > 14) beats.shift(); } }
      lastBeat = now; F.kick = 1;
    }
    if (playing && rms > .012 && wsum > 0) {
      age += dt;
      const cen = Math.log(Math.max(1, csum / wsum)) / Math.log(maxBin);   // spectral centroid on a log scale, 0..1
      V.bright = slow(V.bright, clamp((cen - .3) / .42), dt);
      V.energy = slow(V.energy, clamp(rms * 3.4), dt);
      V.bassy = slow(V.bassy, F.bass / (F.bass + F.mid + F.high + .001), dt);
      V.punch = slow(V.punch, clamp(flux / (fluxAvg + .08) / 3), dt);
      if (beats.length > 5) {
        let bpm = 60000 / [...beats].sort((a, b) => a - b)[beats.length >> 1];
        while (bpm < 80) bpm *= 2; while (bpm > 170) bpm /= 2;
        V.bpm = V.bpm ? V.bpm + (bpm - V.bpm) * .1 : bpm;
      }
    }
  }

  // ---- colour: sound -> hue, steered by the artwork ----
  const lerpHue = (a, b, t) => (a + (((b - a + 540) % 360) - 180) * t + 360) % 360;
  const hueFor = x => { const st = W.hueStops, p = clamp(x) * (st.length - 1), i = Math.min(st.length - 2, p | 0); return lerpHue(st[i], st[i + 1], p - i); };
  let hue = W.hueStops[0], artHue = null, sat = 60, lastVars = 0, lastHue = -99;
  // mood: slow + quiet + dark reads as sad (cold, muted, dimmer, slower); loud + punchy + bassy as aggressive (hot, saturated);
  // bright + energetic as lively (neon). Derived from the audio itself; the catalogue gives no genre.
  const mood = { sad: 0, aggr: 0, lively: 0 };
  function steerColour(dt, now) {
    if (age > 1) {
      const calm = clamp(1 - V.energy * 2.3), slowT = V.bpm ? clamp((112 - V.bpm) / 45) : .35;
      const tgt = { sad: clamp(calm * (.4 + .6 * slowT) * (1.15 - V.bright)), aggr: clamp((V.energy * 1.7 - .45) * (V.punch * 1.8 + V.bassy * 1.2)),
        lively: clamp((V.energy * 1.4 - .2) * V.bright + (V.bpm > 108 && V.bpm < 145 ? V.energy * .5 : 0)) };
      const km = 1 - Math.exp(-dt * .5);
      for (const k in mood) mood[k] += (tgt[k] - mood[k]) * km;
    }
    let target = hueFor(V.bright + (V.bassy - .4) * -.25);
    if (artHue != null) target = lerpHue(target, artHue, W.artWeight * (1 - mood.sad * .4));
    target = lerpHue(target, 222, mood.sad * .8); target = lerpHue(target, 358, mood.aggr * .55);
    hue = lerpHue(hue, target, 1 - Math.exp(-dt * .9));
    sat += (clamp((40 + V.energy * 40) * (1 - mood.sad * .5) + mood.aggr * 10 + mood.lively * 10, 16, 96) - sat) * .05;
    if (now - lastVars > 500 && Math.abs(hue - lastHue) > 1.5) {   // setting a variable on <html> restyles the whole page, so not too often
      lastVars = now; lastHue = hue; vibeCss = `hsl(${hue | 0} ${sat | 0}% ${(58 - mood.sad * 10) | 0}%)`;
      root.style.setProperty('--vibe', vibeCss);
      root.style.setProperty('--vibe2', `hsl(${((hue + W.hueGap) % 360) | 0} ${sat | 0}% ${(60 - mood.sad * 10) | 0}%)`);
    }
  }
  let vibeCss = '';
  // dominant hue of the artwork (needs CORS-readable pixels; if the picture's host refuses, the sound alone picks the colour)
  function sampleArt(url) {
    return new Promise(done => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onerror = () => done(null);
      im.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 24;
          const x = c.getContext('2d'); x.drawImage(im, 0, 0, 24, 24);
          const px = x.getImageData(0, 0, 24, 24).data, hist = new Float32Array(36); let tot = 0;
          for (let i = 0; i < px.length; i += 4) {
            const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn;
            if (d < .12 || mx < .18) continue;
            const h = mx === r ? ((gg - b) / d + 6) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
            const w = (d / mx) * mx; hist[Math.floor(h * 6) % 36] += w; tot += w;
          }
          done(tot < 1 ? null : hist.indexOf(Math.max(...hist)) * 10 + 5);
        } catch (e) { done(null); }
      };
      im.src = url;
    });
  }

  // ---- interaction ----
  const M = { x: innerWidth / 2, y: innerHeight / 2, s: 0 }, shocks = [];   // starts mid-screen so scenes that follow the cursor stay neutral
  addEventListener('pointermove', e => { M.x = e.clientX; M.y = e.clientY; M.s = isStage() ? 1 : .5; M.moved = true; });
  cv.addEventListener('pointerdown', e => { shocks.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (shocks.length > 6) shocks.shift(); });

  // ---- drawing ----
  let w = 0, h = 0, dpr = 1, deckH = 96, steps = 0, env = new Float32Array(2048), bg = '#070707', bgAt = 0;
  function resize() {
    w = innerWidth; h = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, 1.25, Math.sqrt(4e6 / (w * h)));   // never a huge canvas: big GPU surfaces are where drivers misbehave
    cv.width = w * dpr; cv.height = h * dpr;
    deckH = $('#player').getBoundingClientRect().height || 96;
    steps = Math.min(env.length - 1, Math.ceil(w / 5));
  }
  addEventListener('resize', resize);
  const isStage = () => root.dataset.stage === '1';

  // ---- scenes (scenes.js): which one is showing is remembered in prefs ----
  const names = Object.keys(SCENES);
  let cur = null, shown = null;
  const sceneName = () => cur || (SCENES[S.prefs.scene] ? S.prefs.scene : (SCENES[W.defaultScene] ? W.defaultScene : names[0]));
  function markScene(n) { shown = n; document.querySelectorAll('#stage-scenes button').forEach(b => b.classList.toggle('on', b.dataset.scene === n)); }
  function setScene(n) {
    if (!SCENES[n]) return;
    cur = n; S.prefs.scene = n; C('setPref', 'scene', n).catch(() => {}); markScene(n);
  }
  $('#stage-scenes').innerHTML = names.map((n, i) => `<button class="chip" data-scene="${n}">${i + 1} · ${SCENES[n].label}</button>`).join('');
  $('#stage-scenes').onclick = e => { const b = e.target.closest('[data-scene]'); if (b) setScene(b.dataset.scene); };

  // Settings > Waves: 'off' draws nothing behind the screens (Stage still works), 'faint' is quieter, 'normal' is the default
  const level = () => S.prefs.wavesLevel || 'normal';
  function applyLevel() { const l = level(); root.style.setProperty('--wave-opacity', l === 'off' ? 0 : l === 'faint' ? W.ambientOpacity * .5 : W.ambientOpacity); }
  function draw(dt, now) {
    const stage = isStage(), light = root.dataset.theme === 'light', name = sceneName(), sc = SCENES[name];
    if (!stage && level() === 'off') { if (!cv.dataset.off) { g.clearRect(0, 0, cv.width, cv.height); cv.dataset.off = 1; } return; }
    delete cv.dataset.off;
    if (shown !== name) markScene(name);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (sc.fade >= 1) { g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, w, h); }
    else { g.globalCompositeOperation = 'destination-out'; g.fillStyle = `rgba(0,0,0,${stage ? sc.fade * .62 : sc.fade})`; g.fillRect(0, 0, w, h); }   // fade = light trails
    g.globalCompositeOperation = light || sc.add === false ? 'source-over' : 'lighter';
    const usable = stage ? h - deckH : h, cy = usable / 2, A = usable * (stage ? .29 : .24);
    const live = ready && !audio.paused, norm = 1 / Math.max(.4, peak), idle = .06 + .02 * Math.sin(now / 900);
    // envelope: bass in the middle, treble toward the edges, tapered to nothing at both ends
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, d = Math.abs(2 * u - 1), p = Math.pow(d, .8) * (NB * .9), j = p | 0, f = p - j;
      const v = (spec[j] * (1 - f) + spec[Math.min(NB - 1, j + 1)] * f) * (1 + (p / NB) * 2.2);
      env[i] = Math.pow(Math.sin(Math.PI * u), 1.5) * (idle + (live ? 1.2 * norm * v : 0));
    }
    if (now - bgAt > 1000) { bgAt = now; bg = getComputedStyle(root).getPropertyValue('--bg').trim() || bg; }
    const lt = light ? 38 : 60 - mood.sad * 14, h2 = (hue + W.hueGap) % 360;
    const spd = clamp(.55 + V.energy * 1.1 + mood.aggr * .3 - mood.sad * .35, .3, 1.8), dim = clamp(1 - mood.sad * .38 + mood.lively * .1, .5, 1.1);
    const col = (hh, ss, ll, a) => `hsla(${hh | 0},${ss | 0}%,${ll | 0}%,${a})`;
    const c1 = a => col(hue, sat, lt, a * dim), c2 = a => col(h2, sat, lt + 4, a * dim);
    const bone = a => (light ? `rgba(12,12,11,${a * dim})` : `rgba(255,248,230,${a * dim})`);
    const R = W.mouseRadius * w, ms = M.s;
    if (!stage) M.s *= Math.exp(-dt * .9); else M.s = Math.max(M.moved ? .5 : 0, M.s * Math.exp(-dt * .25));   // in Stage the cursor's pull stays, but only once you have actually moved it
    for (let k = shocks.length - 1; k >= 0; k--) if (now - shocks[k].t > 2600) shocks.splice(k, 1);

    if (sc.bloom && F.kick > .05 && !light) {   // beat bloom
      const gr = g.createRadialGradient(w / 2, cy, 0, w / 2, cy, usable * .75);
      gr.addColorStop(0, c1(F.kick * (stage ? .16 : .09))); gr.addColorStop(1, c1(0));
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    if (stage && F.kick > .2 && name !== 'pulsar') g.translate((Math.random() - .5) * F.kick * 5, (Math.random() - .5) * F.kick * 5);

    // what the cursor and clicks add to a strand at pixel x (used by the line-based scenes)
    const disturb = (x, fan) => {
      let y = 0;
      if (ms > .02) { const gx = Math.exp(-(((x - M.x) / R) ** 2)); y += (M.y - cy) * gx * .85 * ms * fan + Math.sin((x - M.x) / 20 - now / 90) * gx * A * .12 * ms; }
      for (const s of shocks) {
        const age = (now - s.t) / 1000, dist = Math.abs(x - s.x), front = age * 760;
        y += Math.sin((dist - front) / 17) * 150 * Math.exp(-(((dist - front) / 90) ** 2)) * Math.exp(-age * 1.5) * fan;
      }
      return y;
    };
    sc.draw({ g, w, h, cx: w / 2, cy, usable, A, dt, now, stage, light, live, F, V, spec, wav, ready, env, steps, NB, hue, sat, lt, hue2: h2, mood, spd, dim, q, col, c1, c2, bone, bg, M, ms, shocks,
      disturb, P: W.passes, norm, rmsPeak });
  }

  // ---- the player's "listened so far" trace: one bar per slice of the song, as tall as the loudness heard there ----
  const traces = new Map(); let curTrace = new Float32Array(W.traceBars), curId = null, lastTrace = 0, trW = 0, trH = 0;
  let lineAt = -9999, lineCss = '#333', accCss = '#f33';
  function drawTrace(now) {
    if (now - lastTrace < 90) return; lastTrace = now;
    const d = audio.duration, N = W.traceBars;
    let bi = -1;
    if (isFinite(d) && d > 0) { bi = Math.min(N - 1, Math.floor(audio.currentTime / d * N)); if (!audio.paused) curTrace[bi] = Math.max(curTrace[bi], clamp(F.rms * 3.2)); }
    const cw = tr.clientWidth, ch = tr.clientHeight; if (!cw) return;
    if (cw !== trW || ch !== trH) { trW = cw; trH = ch; tr.width = cw * dpr; tr.height = ch * dpr; }
    tg.setTransform(dpr, 0, 0, dpr, 0, 0); tg.clearRect(0, 0, cw, ch);
    if (now - lineAt > 1000) { lineAt = now; const cs = getComputedStyle(root); lineCss = cs.getPropertyValue('--line').trim(); accCss = cs.getPropertyValue('--accent').trim(); }
    const dim = lineCss, on = vibeCss || accCss;
    const bw = cw / N;
    // Stretch the loudest bar to full height and push quiet ones down, so the song's dynamics show.
    let top = 0.05; for (let i = 0; i < N; i++) if (curTrace[i] > top) top = curTrace[i];
    for (let i = 0; i < N; i++) {
      const v = curTrace[i] / top, played = i <= bi, bh = Math.max(2, Math.pow(v, 1.6) * ch * .95);
      tg.fillStyle = played ? on : dim;
      tg.fillRect(i * bw, (ch - bh) / 2, Math.max(1, bw - 1), played || v ? bh : 2);
    }
  }

  // ---- Stage: the full-screen view ----
  function stage(on) {
    on = on ?? !isStage();
    const was = isStage();
    root.dataset.stage = on ? '1' : ''; $('#stage').hidden = !on;
    if (on && ac && ac.state !== 'running') ac.resume();
    if (!on && was && flyer) flyPhoto(false);   // closing the Stage puts the cover back in the bar
  }

  // Clicking the player bar's cover lifts it off, tilts it and opens it out in the middle of the Stage (its own
  // proportions, nothing cropped). Only the cover does this: the Stage button and V open the Stage without it.
  // Clicking the enlarged cover sends it back to the bar and leaves the Stage open. It follows the bar, so a track change updates it.
  const barArt = $('#np-art'); let flyer = null, flyAnims = [], landed = false;
  const FLY_EASE = 'cubic-bezier(.16,1,.3,1)', LANDED = 'rotate(-3deg) skewX(-4deg)', SHADOW = '16px 16px 0 var(--live)';
  const px = r => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  // Where the full picture goes: as large as fits above the deck, centred, keeping the picture's own proportions.
  function stageRect() {
    const n = barArt._nat || { w: 1, h: 1 }, ar = n.w / n.h, deckH = $('#player').getBoundingClientRect().height || 96;
    const maxW = Math.min(innerWidth * .62, 1100), maxH = Math.max(200, innerHeight - deckH - 150);
    const width = Math.round(Math.min(maxW, maxH * ar)), height = Math.round(width / ar);
    return { left: Math.round((innerWidth - width) / 2), top: Math.round((innerHeight - deckH - height) / 2), width, height };
  }
  new MutationObserver(() => {   // a new song while the Stage is open: show its picture
    if (!flyer || !landed || flyer.dataset.src === barArt.style.backgroundImage) return;
    flyer.dataset.src = flyer.style.backgroundImage = barArt.style.backgroundImage;
    Object.assign(flyer.style, px(stageRect()));
  }).observe(barArt, { attributes: true, attributeFilter: ['style'] });
  function flyPhoto(on) {
    flyAnims.forEach(a => a.cancel()); flyAnims = [];
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (on) {
      if (barArt.hidden || !barArt.style.backgroundImage) return;
      const from = barArt.getBoundingClientRect(), to = stageRect(), cropped = barArt._nat ? { size: barArt.style.backgroundSize, pos: barArt.style.backgroundPosition } : { size: '100% 100%', pos: '50% 50%' };
      flyer?.remove(); landed = false;
      flyer = document.createElement('div');
      flyer.id = 'flyer'; flyer.setAttribute('role', 'button'); flyer.setAttribute('aria-label', 'Hide the cover'); flyer.title = 'Hide the cover';
      flyer.onclick = () => flyPhoto(false);
      flyer.dataset.src = flyer.style.backgroundImage = barArt.style.backgroundImage;
      Object.assign(flyer.style, px(to), { backgroundSize: '100% 100%', backgroundPosition: '50% 50%', transform: LANDED, boxShadow: SHADOW });
      document.body.append(flyer);
      barArt.style.visibility = 'hidden';
      const settle = () => { landed = true; if (flyer) flyAnims.push(flyer.animate([{ transform: LANDED }, { transform: 'translateY(-9px) rotate(-2deg) skewX(-4deg)' }], { duration: 3400, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' })); };
      if (calm) { landed = true; return; }
      const open = flyer.animate([
        { ...px(from), backgroundSize: cropped.size, backgroundPosition: cropped.pos, transform: 'none', boxShadow: '4px 4px 0 var(--live)', offset: 0 },
        { transform: 'translateY(-34px) rotate(-8deg) skewX(-7deg)', offset: .45 },
        { ...px(to), backgroundSize: '100% 100%', backgroundPosition: '50% 50%', transform: LANDED, boxShadow: SHADOW, offset: 1 },
      ], { duration: 820, easing: FLY_EASE });
      flyAnims.push(open);
      open.onfinish = settle;
    } else if (flyer) {
      const el = flyer, to = barArt.getBoundingClientRect();
      flyer = null; landed = false;
      const done = () => { el.remove(); barArt.style.visibility = ''; };
      if (calm) return done();
      const cropped = barArt._nat ? { size: barArt.style.backgroundSize, pos: barArt.style.backgroundPosition } : { size: '100% 100%', pos: '50% 50%' };
      const back = el.animate([
        { transform: LANDED, boxShadow: SHADOW },
        { ...px(to), backgroundSize: cropped.size, backgroundPosition: cropped.pos, transform: 'none', boxShadow: '4px 4px 0 var(--live)' },
      ], { duration: 560, easing: 'cubic-bezier(.7,0,.3,1)', fill: 'forwards' });
      back.onfinish = done;
    }
  }
  // Clicking an artist's name (Stage or the player bar) opens their page; Stage closes first so the page is actually visible.
  const openArtist = e => { const a = e.target.closest('[data-artist]'); if (a) { stage(false); go('artist', a.dataset.artist); } };
  $('#stage-artist').onclick = openArtist; $('#np-artist').onclick = openArtist;
  $('#btn-stage').onclick = () => stage(); $('#stage-close').onclick = () => stage(false);
  // The cover opens the Stage with the cover enlarged; on an open Stage it shows or hides the enlarged cover.
  $('#np-art').onclick = () => { if (!isStage()) stage(true); flyPhoto(!flyer); };
  $('#np-art').style.cursor = 'pointer';
  addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key.toLowerCase() === W.stageKey) stage();
    else if (e.key.toLowerCase() === W.sceneKey) setScene(names[(names.indexOf(sceneName()) + 1) % names.length]);
    else if (isStage() && /^[1-9]$/.test(e.key) && names[+e.key - 1]) setScene(names[+e.key - 1]);
    else if (e.key === 'Escape' && isStage()) stage(false);
  });
  function vibeLabel() {
    // Fixed cut-offs put nearly every song in one bucket, so judge this song against what you usually play (slow running averages, remembered).
    const e = V.energy / Math.max(.15, base.e) * .45, b = .5 + (V.bright - base.b) * 1.6;
    return e > .55 ? (b > .5 ? 'ELECTRIC' : 'HEAVY') : e > .35 ? (b > .55 ? 'BRIGHT' : 'WARM') : (b > .5 ? 'AIRY' : 'DEEP');
  }
  const base = { e: .35, b: .5 };
  try { Object.assign(base, JSON.parse(localStorage.getItem('vibeBase') || '{}')); } catch { /* first run */ }
  setInterval(() => {
    if (age < 5 || !V.energy) return;
    base.e += (V.energy - base.e) * .02; base.b += (V.bright - base.b) * .02;
    try { localStorage.setItem('vibeBase', JSON.stringify(base)); } catch { /* ignore */ }
  }, 5000);
  let lastHud = 0;
  function hud(now) {
    if (!isStage() || now - lastHud < 100) return; lastHud = now;
    $('#hud-vibe').textContent = age > 1.5 ? `READS AS ${vibeLabel()}` : 'LISTENING…';
    $('#hud-bpm').textContent = V.bpm ? `~${Math.round(V.bpm)} BPM` : '— BPM';
    $('#hb-bass').style.transform = `scaleY(${clamp(F.bass * 1.6)})`; $('#hb-mid').style.transform = `scaleY(${clamp(F.mid * 2.2)})`; $('#hb-high').style.transform = `scaleY(${clamp(F.high * 4)})`;
  }

  // ---- loop ----
  // q (0.4..1) is the quality the scenes scale their particle counts / resolution by: it drops if frames get slow and recovers when they don't
  let last = 0, raf = 0, q = 1, qAt = 0;
  const perf = { frame: 16, draw: 0, get q() { return q; } };
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const raw = now - last, dt = Math.min(.05, raw / 1000 || .016); last = now;
    if (raw < 250) perf.frame += (raw - perf.frame) * .05;
    const t0 = performance.now();
    analyse(dt, now); steerColour(dt, now); draw(dt, now); drawTrace(now); hud(now);
    perf.draw += (performance.now() - t0 - perf.draw) * .1;
    if (now - qAt > 1500) { qAt = now; if (perf.frame > 26) q = Math.max(.4, q * .8); else if (perf.frame < 19 && q < 1) q = Math.min(1, q * 1.1); }
  }
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(frame); });
  addEventListener('load', applyLevel); setTimeout(applyLevel, 1500);   // prefs are read at startup (boot.js)
  resize(); raf = requestAnimationFrame(frame);

  // ---- called by the player whenever the current song (or its details) change ----
  let curTrack = null;
  function track(t) {
    if (t) {
      $('#stage-title').textContent = t.title; $('#stage-artist').innerHTML = (t.artists || []).map(a => a.id ? `<a data-artist="${esc(a.id)}">${esc(a.name)}</a>` : esc(a.name)).join(', ');
      $('#stage-kicker').textContent = t.album || CONFIG.brand.name;
    }
    if (!t || (curTrack && curTrack.id === t.id)) return;
    curTrack = t; age = 0; beats.length = 0; V.bpm = 0; lastBeat = 0;
    traces.set(curId, curTrace); curId = t.id; curTrace = traces.get(t.id) || new Float32Array(W.traceBars);
    if (traces.size > 30) traces.delete(traces.keys().next().value);
    artHue = null;
    const url = safeImg(t.art);
    if (url) sampleArt(url).then(hh => { if (curTrack === t) artHue = hh; });
  }
  return { track, stage, perf, scene: sceneName, applyLevel, setScene };
})();
