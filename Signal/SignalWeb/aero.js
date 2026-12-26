// Signal 2.34 "Dark Aerospace": the shared header decoration (the dark #13101E field, four straight diagonal streaks with
// thin dark separators, and a seeded procedural starfield) for Home, the watch page's status area, Profile's extended
// header and the status strip on every other screen. Geometry and star settings come from Nozza's approved reference
// pack (SIGNAL_Dark_Aerospace_Final.zip, implementation/*.json and *.mjs), scaled to the element's real size.
// Stars are seeded, so they never move or regenerate when the UI refreshes; they are only redrawn when the element's
// size changes. Decoration only: no network, no timers per frame, pointer-events none, hidden from VoiceOver.
(() => {
  const STREAKS = ['#FF2020', '#FFD500', '#00D975', '#00CFFF'];
  const HEADER = '#13101E', SEPARATOR = '#0A0812';
  const lcg = seed => { let n = seed >>> 0; return () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; }; };
  const inRects = (x, y, rects) => rects.some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);

  // ---- Home: implementation/01_user_selected_config.json starfield + 02_final_overrides.json stripe geometry
  const HOME_STARS = { seed: 47, density: 59, reach: 76, bias: 76, size: 1.6, variation: 50, brightness: 100, brightnessVariation: 75,
    fade: true, fadeStart: 41, fadeStrength: 85, clusters: true, clusterStrength: 45, clusterCount: 3, sparkle: true, sparkleFrequency: 10,
    sparkleSize: 2.8, glow: true, glowStrength: 35, tint: true, tintStrength: 30 };
  // 03_starfield_reference.mjs, in its 360 x 140 reference space (stripes from the approved screenshot's proportions)
  function homeStars(protectedRects) {
    const s = HOME_STARS, rand = lcg(s.seed), W = 360, H = 140;
    const geometry = { top: 542 / 712 * 360, bottom: 388 / 712 * 360, pitch: 53 / 712 * 360 };
    const centers = Array.from({ length: 8 }, () => ({ x: rand() * 240, y: rand() * 140 }));
    const points = Array.from({ length: 300 }, () => ({ x: rand(), y: rand(), size: rand(), alpha: rand(), special: rand(), tint: rand(), group: rand(), dx: rand(), dy: rand() }));
    const out = [];
    const leftAt = y => geometry.top + (geometry.bottom - geometry.top) * y / H;
    const rightAt = y => leftAt(y) + geometry.pitch * 4;
    const emit = (p, x, y) => {
      if (x <= 2 || x >= W - 2 || y <= 2 || y >= Math.min(H - 2, s.reach * 1.4)) return;
      if (x >= leftAt(y) && x <= rightAt(y)) return;
      if (inRects(x, y, protectedRects)) return;
      let a = s.brightness / 100 * (1 - s.brightnessVariation / 100 + p.alpha * s.brightnessVariation / 100);
      if (s.fade) a *= 1 - Math.max(0, Math.min(1, (y / (s.reach * 1.36) - s.fadeStart / 100) / (1 - s.fadeStart / 100))) * s.fadeStrength / 100;
      const r = s.size * (.65 * (1 - s.variation / 100) + (.15 + Math.pow(p.size, 2) * 1.2) * s.variation / 100);
      out.push({ x, y, r, a, color: s.tint && p.tint < s.tintStrength / 100 ? (p.group > .5 ? '#FFDFB5' : '#A6CAFF') : '#FFFFFF',
        sparkle: s.sparkle && p.special < s.sparkleFrequency / 100 ? s.sparkleSize : 0, glowR: r * 1.9, glowA: a * s.glowStrength / 100 * .22 });
    };
    for (const p of points.slice(0, Math.round(s.density * 2.4))) {
      let x = 3 + p.x * 354, y = 2 + Math.pow(p.y, 1 + s.bias / 45) * s.reach * 1.36;
      if (s.clusters && p.group < s.clusterStrength / 100) {
        const c = centers[Math.floor(p.tint * s.clusterCount)];
        x = c.x + (p.dx - .5) * (100 - s.clusterStrength * .75);
        y = (c.y + (p.dy - .5) * (100 - s.clusterStrength * .75)) * s.reach / 100;
      }
      if (x < leftAt(y) || x > rightAt(y)) emit(p, x, y);
    }
    // the exposed dark wedge right of the streaks gets its own seeded stars (the final amendment: both dark sides)
    for (let i = 0; i < Math.round(s.density * .22); i++) {
      const y = 2 + rand() * s.reach * 1.36, left = Math.max(2, rightAt(y) + 2);
      if (left >= W - 2) continue;
      const p = { size: rand(), alpha: rand(), special: rand(), tint: rand(), group: rand() };
      emit(p, left + rand() * (W - 2 - left), y);
    }
    return { W, H, stars: out };
  }

  // ---- Playback status area: 04_playback_user_selected_config.json + 06_playback_starfield_reference.mjs (360 x 44)
  const PLAY = { starDensity: 65, starSize: 1.1, stripePos: 265, stripeAngle: 28, stripeWidth: 27 };
  function playStars(protectedRects) {
    const rand = lcg(47), W = 360, H = 44;
    const points = Array.from({ length: 160 }, () => ({ x: rand() * W, y: rand() * H, r: .2 + Math.pow(rand(), 2) * 1.15, o: .25 + rand() * .75, sparkle: rand() < .08 }));
    const stars = points.slice(0, Math.round(PLAY.starDensity * 1.5)).filter(p => {
      const left = PLAY.stripePos - PLAY.stripeAngle * p.y / H, right = left + 4 * PLAY.stripeWidth;
      return !(p.x >= left && p.x <= right) && !inRects(p.x, p.y, protectedRects);
    }).map(p => ({ x: p.x, y: p.y, r: p.r * PLAY.starSize, a: p.o, color: '#FFFFFF', sparkle: p.sparkle ? 2 * PLAY.starSize : 0, glowR: p.r * PLAY.starSize * 2, glowA: p.o * .08 }));
    return { W, H, stars };
  }

  // ---- Profile extended header: 07_profile_approved_config.json + 08_profile_starfield_reference.mjs (360 x 224)
  function profileStars(protectedRects) {
    const r = lcg(47), W = 360, H = 224, stars = [];
    for (let i = 0; i < 190; i++) {
      const x = r() * 360, y = Math.pow(r(), 1.8) * 218, radius = .25 + Math.pow(r(), 2) * 1.15, opacity = .25 + r() * .75, sparkle = r() < .09;
      const left = 302 - 140 * y / 224;
      if (x >= left && x <= left + 112) continue;
      if (inRects(x, y, protectedRects)) continue;
      stars.push({ x, y, r: radius, a: opacity * (1 - y / 300), color: '#FFFFFF', sparkle: sparkle ? 2.6 : 0, glowR: radius * 2.2, glowA: opacity * .08 });
    }
    return { W, H, stars };
  }

  // Streak geometry per kind, in the element's own points: left edge at the top and bottom, the pitch and the separator.
  const GEOMETRY = {
    // 2.44 (Nozza: on iPad the streaks' angle was different): sized from a phone's width at most (s), and kept at the right
    // edge, so a wide screen keeps the phone's angle and streak width instead of stretching them flatter. On a phone
    // (w <= 440) these are exactly the old numbers.
    home: (w, h, s = Math.min(w, 440)) => ({ top: w - s * 170 / 712, bottom: w - s * 324 / 712, pitch: s * 53 / 712, line: s * 1.2 / 360 }),
    play: (w, h, s = Math.min(w, 440)) => ({ top: w - s * 95 / 360, bottom: w - s * 123 / 360, pitch: s * 27 / 360, line: s * 1.2 / 360 }),
    profile: (w, h, s = Math.min(w, 440)) => ({ top: w - s * 58 / 360, bottom: w - s * 198 / 360, pitch: s * 28 / 360, line: s * 1.6 / 360 }),
  };
  const STARS = { home: homeStars, play: playStars, profile: profileStars };
  // reference status-bar keep-outs (clock on the left, iOS indicators on the right), so the native glyphs stay readable
  const STATUS_KEEPOUT = (sat, w) => [{ x: 18, y: sat * .22, w: 96, h: sat * .62 }, { x: w - 112, y: sat * .22, w: 100, h: sat * .62 }];

  const f = n => Math.round(n * 100) / 100;
  function sparklePath(x, y, s) {
    const k = s * .22;
    return `M${f(x)} ${f(y - s)}L${f(x + k)} ${f(y - k)}L${f(x + s)} ${f(y)}L${f(x + k)} ${f(y + k)}L${f(x)} ${f(y + s)}L${f(x - k)} ${f(y + k)}L${f(x - s)} ${f(y)}L${f(x - k)} ${f(y - k)}Z`;
  }
  function satOf() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;height:var(--sat,env(safe-area-inset-top,0px));visibility:hidden;pointer-events:none';
    document.body.append(probe);
    const h = probe.getBoundingClientRect().height;
    probe.remove();
    return h;
  }

  // The real foreground (logo, buttons, avatar, text) measured inside the header, in that kind's reference space.
  function keepouts(el, kind, w, h, ref) {
    const box = el.getBoundingClientRect(), sx = ref.W / w, sy = ref.H / h, out = [];
    const pad = kind === 'home' ? 4 : 3;
    el.querySelectorAll('.signal-home-wordmark, button, h1, small, .vav, img').forEach(node => {
      if (node.closest('.aero-deco')) return;
      const r = node.getBoundingClientRect();
      if (!r.width || !r.height) return;
      out.push({ x: (r.left - box.left - pad) * sx, y: (r.top - box.top - pad) * sy, w: (r.width + pad * 2) * sx, h: (r.height + pad * 2) * sy });
    });
    for (const b of STATUS_KEEPOUT(satOf(), w)) out.push({ x: b.x * sx, y: b.y * sy, w: b.w * sx, h: b.h * sy });
    return out;
  }

  // Draws the decoration into el's .aero-deco layer at el's current size. Same size, same drawing: no flicker on refresh.
  function paint(el) {
    const kind = el.dataset.aero;
    if (!GEOMETRY[kind]) return;
    let deco = el.querySelector(':scope > .aero-deco');
    if (!deco) { deco = document.createElement('div'); deco.className = 'aero-deco'; deco.setAttribute('aria-hidden', 'true'); el.prepend(deco); }
    const w = Math.round(el.clientWidth), h = Math.round(el.clientHeight);
    if (!w || !h) return;
    const key = `${w}x${h}`;
    if (deco.dataset.key === key) { markBands(el, kind, w, h); return; }
    deco.dataset.key = key;
    const g = GEOMETRY[kind](w, h);
    const ref = { home: { W: 360, H: 140 }, play: { W: 360, H: 44 }, profile: { W: 360, H: 224 } }[kind];
    const field = STARS[kind](kind === 'play' && el.id === 'aero-status' ? [] : keepouts(el, kind, w, h, ref));
    const sx = w / field.W, sy = h / field.H, scale = Math.min(sx, 1.15);
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" focusable="false"><rect width="${w}" height="${h}" fill="${HEADER}" stroke="none"/>`;
    for (const s of field.stars) {
      const x = s.x * sx, y = s.y * sy;
      if (s.glowA > 0) svg += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s.glowR * scale)}" fill="${s.color}" stroke="none" opacity="${f(s.glowA)}"/>`;
      svg += s.sparkle ? `<path d="${sparklePath(x, y, s.sparkle * scale)}" fill="${s.color}" stroke="none" opacity="${f(Math.min(1, s.a + .15))}"/>`
        : `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s.r * scale)}" fill="${s.color}" stroke="none" opacity="${f(s.a)}"/>`;
    }
    // the four streaks, drawn over any glow that reaches their edges (no stars on the streaks), then the dark separators
    const lt = g.top, lb = g.bottom, p = g.pitch;
    STREAKS.forEach((c, i) => {
      svg += `<polygon points="${f(lt + i * p)},0 ${f(lt + (i + 1) * p)},0 ${f(lb + (i + 1) * p)},${h} ${f(lb + i * p)},${h}" fill="${c}" stroke="none"/>`;
    });
    for (let i = 0; i <= 4; i++) svg += `<line x1="${f(lt + i * p)}" y1="-1" x2="${f(lb + i * p)}" y2="${h + 1}" stroke="${SEPARATOR}" stroke-width="${f(g.line)}"/>`;
    deco.innerHTML = (window.bannerArt && window.bannerArt(kind, w, h, el)) || `${svg}</svg>`;
    markBands(el, kind, w, h);
  }

  // Header icons and category labels over the bright streaks turn ink (#101010); on the dark field they stay yellow.
  // (Profile's Accounts pill and account buttons are opaque, so they keep their own colours.)
  function markBands(el, kind, w, h) {
    if (window.bannerArt) return;   // no bright streaks to stay clear of
    const g = GEOMETRY[kind](w, h), box = el.getBoundingClientRect();
    if (kind === 'home') { fitMore(el, g, box, h); fitInside(el.querySelector('.vsr-chips button[data-vsr="unwatched"]'), g, box, h); }
    el.querySelectorAll('.head-btns button, .vtopics button').forEach(b => {
      const r = b.getBoundingClientRect();
      if (!r.width) return;
      const x = r.left + r.width / 2 - box.left, y = r.top + r.height / 2 - box.top;
      const left = g.top + (g.bottom - g.top) * y / h;
      b.classList.toggle('aero-on-band', x >= left && x <= left + 4 * g.pitch);
    });
  }

  // 2.36 (Nozza): Home's "More" sits wholly on the streaks. Its right end used to run past the cyan streak onto the dark
  // field, where its ink text was hard to read. It moves left just enough that the whole label (its lower right corner
  // is the closest point to the diagonal edge) stays inside the streaks with clearance; same type, colour and height.
  const MORE_CLEARANCE = 8;
  function fitMore(el, g, box, h) {
    const more = el.querySelector('.vtopics button[data-vfilter="More"]');
    if (!more) return;
    const r = more.getBoundingClientRect();
    if (!r.width) return;   // hidden for now: keep where it is
    const range = document.createRange(); range.selectNodeContents(more);
    const text = range.getBoundingClientRect().width ? range.getBoundingClientRect() : r;
    const current = +more.dataset.aeroShift || 0;   // measured with any shift already applied
    const edgeAt = y => g.top + (g.bottom - g.top) * y / h + 4 * g.pitch;   // the cyan streak's right edge
    const bottom = text.bottom - box.top, right = text.right - current - box.left;
    const shift = Math.round(Math.min(0, edgeAt(bottom) - MORE_CLEARANCE - right));
    if (shift === current) return;
    more.dataset.aeroShift = shift;
    if (shift) more.style.transform = `translateX(${shift}px)`; else more.style.removeProperty('transform');
  }

  // 2.39 (Nozza): the results' "Unwatched" sits wholly on the streaks too. Its left end ran onto the dark field (black
  // text there is unreadable), so it moves right just enough that its upper left corner (the closest point to the red
  // streak's left edge) clears it; if that would push its right end past the cyan streak, it centres in the band.
  function fitInside(label, g, box, h) {
    if (!label) return;
    const r = label.getBoundingClientRect();
    if (!r.width) return;
    const range = document.createRange(); range.selectNodeContents(label);
    const text = range.getBoundingClientRect().width ? range.getBoundingClientRect() : r;
    const current = +label.dataset.aeroShift || 0;
    const leftAt = y => g.top + (g.bottom - g.top) * y / h;
    const top = text.top - box.top, bottom = text.bottom - box.top;
    const left = text.left - current - box.left, right = text.right - current - box.left;
    let shift = Math.max(0, leftAt(top) + MORE_CLEARANCE - left);
    const room = leftAt(bottom) + 4 * g.pitch - MORE_CLEARANCE - right;
    if (shift > room) shift = Math.max(0, (shift + room) / 2);
    shift = Math.round(shift);
    if (shift === current) return;
    label.dataset.aeroShift = shift;
    if (shift) label.style.transform = `translateX(${shift}px)`; else label.style.removeProperty('transform');
  }

  const watched = new WeakSet();
  const resize = 'ResizeObserver' in window ? new ResizeObserver(entries => entries.forEach(e => paint(e.target))) : null;
  function attach(el) {
    if (!el || watched.has(el)) { if (el) paint(el); return; }
    watched.add(el);
    paint(el);
    if (resize) resize.observe(el);
    // fonts and the logo can settle a moment later: one more look (cheap, and a no-op when nothing moved)
    setTimeout(() => { const d = el.querySelector(':scope > .aero-deco'); if (d) d.dataset.key = ''; paint(el); }, 400);
  }

  // ---- the status strip: on screens whose own header doesn't cover the status bar (pushed pages, a scrolled-away
  // header) it keeps the clock and indicators on the dark aerospace field. Not on Shorts or the watch page.
  let strip = null, pending = 0, sat = null, scrolledAt = 0, afterScroll = 0;
  // the status bar's height (the strip's own height reads 0 while it's hidden, which hid it for good: fixed in 2.37)
  const statusHeight = () => (sat == null ? (sat = satOf()) : sat);
  if (typeof addEventListener === 'function') addEventListener('resize', () => { sat = null; });
  function check() {
    pending = 0;
    if (!strip) return;
    const screens = document.querySelectorAll('#screens > .screen:not([hidden])');
    const s = screens[screens.length - 1];
    let show = !!s;
    if (s && (s.classList.contains('shorts-screen') || s.classList.contains('watch-screen') || document.documentElement.classList.contains('watching'))) show = false;
    else if (s) {
      const head = s.querySelector('.aero-head, .aero-ext');
      // same size: only re-checks labels over the streaks. 2.44 (Nozza: Home's header wasn't smooth): not while the page is
      // scrolling, when measuring Home's labels forced a layout of the whole feed every frame; once it stops instead
      if (head && head.querySelector(':scope > .aero-deco') && Date.now() - scrolledAt > 220) paint(head);
      if (head) { const r = head.getBoundingClientRect(); if (r.bottom >= statusHeight() - 1 && r.top <= 1) show = false; }
    }
    if (strip.hidden === show) { strip.hidden = !show; if (show) paint(strip); }
  }
  const soon = () => { if (!pending) pending = requestAnimationFrame(check); };
  function start() {
    if (!window.VIDEO_ONLY || strip) return;
    strip = document.createElement('div');
    strip.id = 'aero-status';
    strip.dataset.aero = 'play';
    strip.setAttribute('aria-hidden', 'true');
    strip.hidden = true;
    document.body.append(strip);
    attach(strip);
    if (!window.appSides) document.addEventListener('scroll', () => { scrolledAt = Date.now(); soon(); clearTimeout(afterScroll); afterScroll = setTimeout(soon, 280); }, { capture: true, passive: true });
    document.addEventListener('transitionend', soon, true);
    document.addEventListener('click', () => setTimeout(soon, 60), true);
    setInterval(() => { if (!document.hidden) soon(); }, 700);
    // the bundled Inter arrives a moment after the first paint and widens the labels: look again once it's in
    if (document.fonts) { document.fonts.ready.then(soon); document.fonts.addEventListener('loadingdone', soon); }
    // headers drawn by the screens (Home, Profile, the watch page) are picked up as they're inserted
    const scan = root => {
      if (root.nodeType !== 1) return;
      if (root.matches('[data-aero]')) attach(root);
      root.querySelectorAll('[data-aero]').forEach(attach);
    };
    new MutationObserver(list => { for (const m of list) m.addedNodes.forEach(scan); soon(); })
      .observe(document.getElementById('screens') || document.body, { childList: true, subtree: true });
    scan(document.getElementById('screens') || document.body);
    soon();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else setTimeout(start, 0);

  window.signalAero = { attach, paint, check: soon, STREAKS, _test: { homeStars, playStars, profileStars, GEOMETRY } };
})();
