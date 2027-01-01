'use strict';
// Orbit for iPhone, the full player in the pixel look: now playing (three layouts by data-player on the page: horizon,
// cover, rings), the queue, Connect and the lyrics. Loaded after app.js and gestures.js; it takes the place of
// the old player's drawing. Everything it shows comes from the song, the queue and Orbit's own numbers.
(() => {
  const T = OrbitTerm, el = document.getElementById('player'), doc = document.documentElement, still = window.OrbitStill;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), layout = () => doc.dataset.player || 'horizon';
  const len = () => P.duration || (current() && current().duration) || 0, mins = s => { const m = Math.round(s / 60), h = m / 60 | 0; return h ? `${h} h ${m % 60} min` : `${m} min`; };
  const put = (s, v, r = el) => { const x = $(s, r); if (x && x.textContent !== v) x.textContent = v; };
  let counts = {}, view = '', drag = null, sig = '', nextSig = '', lineAt = -2, idleTimer = 0, linked = null;
  const upcoming = () => P.queue.slice(P.index + 1), cmd = (c, label, ic, cls = '') => `<button data-cmd="${c}" class="${cls}" aria-label="${label}">${T.px(ic)}</button>`;

  function build() {
    el.dataset.built = '1'; el.classList.add('fp');
    el.innerHTML = `<div class="fp-top">${cmd('close', 'Close the player', 'chev')}<span><small data-from-k></small><b data-from></b></span>${cmd('np-more', 'More', 'more')}</div>
      <div class="fp-stage"></div>
      <div class="fp-prog"><div class="fp-seek" role="slider" tabindex="0" aria-label="Place in the song" aria-valuemin="0" aria-valuemax="100"><i class="blocks"></i></div><div class="fp-times"><time data-at></time><span data-msg aria-live="polite"></span><time data-len></time></div></div>
      <div class="fp-ctl">${cmd('shuffle', 'Shuffle', 'shuffle', 'fp-shuffle')}${cmd('previous', 'Previous', 'prev')}<button data-cmd="toggle" class="fp-play" aria-label="Play or pause"></button>${cmd('next', 'Next', 'next')}<button data-cmd="repeat" class="fp-repeat" aria-label="Repeat">${T.px('repeat')}<i>1</i></button></div>
      <nav class="fp-views">${[['lyrics', 'Lyrics', 'mic'], ['queue', 'Queue', 'queue'], ['connect', 'Connect', 'devices']].map(([k, l, i]) => `<button data-pane="${k}" aria-pressed="false">${T.px(i)}<span>${l}</span></button>`).join('')}</nav>`;
    const s = $('.fp-seek', el), at = e => { const r = s.getBoundingClientRect(); return clamp((e.clientX - r.left - 16) / (r.width - 32)); };
    s.addEventListener('pointerdown', e => { if (!len()) return; e.stopPropagation(); s.setPointerCapture(e.pointerId); drag = at(e); seeking = true; buzz('selection'); s.classList.add('drag'); tick(); });
    s.addEventListener('pointermove', e => { if (drag == null) return; const was = drag * 20 | 0; drag = at(e); if ((drag * 20 | 0) !== was) buzz('selection'); tick(); });
    const up = e => { if (drag == null) return; const p = drag; drag = null; seeking = false; s.classList.remove('drag'); if (e.type === 'pointerup') { $$('.fp-sky', el).forEach(b => { if (b.art) b.art.hold = [p, performance.now() + 900]; }); jump(p * len()); } tick(); };
    s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
    s.addEventListener('keydown', e => { const d = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (d) { e.preventDefault(); jump(clamp(songClock() + d, 0, len())); } });
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-pane]'); if (b) { show(npView === b.dataset.pane ? 'art' : b.dataset.pane); buzz('light'); return; }
      const j = e.target.closest('[data-jump]'); if (j) { buzz('light'); send('jump', { index: +j.dataset.jump }); return; }
      if (e.target.closest('.fp-art') && npView === 'art') { buzz('medium'); send('toggle'); }
    });
    el.addEventListener('pointerdown', () => { if (!isQuiet()) wake(); }, { capture: true, passive: true }); el.addEventListener('keydown', wake, { capture: true, passive: true });
    el.addEventListener('click', e => {
      if (isQuiet()) { e.stopPropagation(); e.preventDefault(); buzz('light'); return wake(); }
      const s = npView === 'art' && $('.fp-sky', el), r = s && s.getBoundingClientRect(); if (!r || e.target.closest('button,a,input,.fp-info,.fp-prog,.fp-ctl,.fp-views') || e.clientY < r.top || e.clientY > r.bottom) return;
      clearTimeout(idleTimer); buzz('light'); quiet(true);
    }, true);
  }
  const jump = s => { P.position = s; posAt = performance.now(); send('seek', { seconds: s }); buzz('rigid'); lineAt = -2; };
  function show(v) { npView = v; lineAt = -2; drawPlayer(true); }

  // ---- left alone for 7 seconds, or after a tap on the picture: the buttons fold away and the picture takes their room. Then the
  // whole player is one big target: a tap anywhere brings the buttons back and does nothing else.
  const isQuiet = () => el.classList.contains('quiet'), quiet = on => {
    if (isQuiet() === on) return; const was = el.classList.contains('open') && npView === 'art' && !still.matches ? spots() : null;
    slides.forEach(a => a.cancel()); slides = []; el.classList.toggle('quiet', on); if (was) slide(was, spots(), on);
  };
  // Everything takes its new place at once, so the page and the picture are laid out a single time; then the pieces are slid there
  // from where they were, which the phone does by itself, however busy the page is. A tap halfway carries on from where they are.
  let slides = []; const PARTS = ['.fp-info', '.fp-prog', '.fp-ctl', '.fp-views', '.fp-art', '.fp-like'];
  const spots = () => PARTS.map(s => { const x = $(s, el); return x && x.getBoundingClientRect(); });
  function slide(was, now, on) {
    const ms = 220, run = (i, from, to = {}, time = ms) => { const x = $(PARTS[i], el); if (x) slides.push(x.animate([from, { ...Object.fromEntries(Object.keys(from).map(k => [k, { transform: 'none', opacity: 1, clipPath: 'inset(0 0 0 0)', boxShadow: '0 0 0 0 #ff6240' }[k]])), ...to }], { duration: time, easing: 'cubic-bezier(.2,.8,.3,1)' })); };
    const [a, b] = [was[0], now[0]], strip = layout() === 'horizon'; if (!a || !b) return;
    const less = Math.round(a.height - b.height), dy = a.top - b.top;
    run(0, { transform: `translateY(${dy}px)`, ...(strip && less > 0 ? { boxShadow: `0 ${less}px 0 0 #ff6240` } : strip && less < 0 ? { clipPath: `inset(0 0 ${-less}px 0)` } : {}) });
    run(1, { transform: `translateY(${was[1].top - now[1].top}px)` }); if (!on) [2, 3].forEach(i => run(i, { transform: 'translateY(28px)', opacity: 0 }));
    const A = was[4], B = now[4]; if (A && B && A.width && B.width && layout() !== 'rings') { const inInfo = strip; slides.push($('.fp-art', el).animate([{ transformOrigin: '0 0', transform: `translate(${A.left - B.left}px,${A.top - B.top - (inInfo ? dy : 0)}px) scale(${A.width / B.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.8,.3,1)' })); }
    if (was[5] && now[5]) run(5, { transform: `translateY(${was[5].top - now[5].top - dy}px)` });
    const p = $('.fp-panel', el); if (p) slides.push(p.animate([{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1 }], { duration: ms }));
  }
  // the picture always reaches down to the bar: set out again the moment its height changes, whatever changed it (folding, a tap halfway, a new song)
  const follow = b => { if (b._follow) return; let h = b.clientHeight; b._follow = new ResizeObserver(() => { if (b.clientHeight && b.clientHeight !== h) { h = b.clientHeight; clear(b); } }); b._follow.observe(b); };
  const $$ = (s, r) => [...r.querySelectorAll(s)], relay = () => $$('.fp-sky', el).forEach(b => clear(b));
  // the planet's highest point stays under the clock and the song's name
  const clear = b => { follow(b); const e = b.art, h = b.clientHeight; if (!e || !h) return; const top = parseFloat(getComputedStyle(doc).getPropertyValue('--sat')) || 0; const land = e.kind === 'land', R = land ? Math.min(b.clientWidth * .17, h * (isQuiet() ? .125 : .1)) : 0; e.sunR = R; e.idle = isQuiet(); e.sunY = clamp((top + (b.classList.contains('low') ? 26 : land ? (isQuiet() ? 24 : 54) + R : 84)) / h, .2, .5); e.topAt = Math.max(.58, e.sunY + .25); e.lowAt = b.classList.contains('low') ? 0 : Math.min(.42, e.sunY + .06); if (b.classList.contains('low')) e.from = .13; e.roof = e.sunY - .02; if (e.kind === 'land') e.sun = null; b.lay(); b.go(); };
  function wake() {
    clearTimeout(idleTimer); quiet(false);
    if (npView === 'art' && el.classList.contains('open')) idleTimer = setTimeout(() => { if (npView === 'art' && P.playing && el.classList.contains('open') && drag == null && $('#sheet').hidden) quiet(true); }, 7000);
  }
  // The cover can be put away (pinch it, as before); "Show cover" or spreading two fingers brings it back.
  let off = false; window.coverIsHidden = () => off; window.coverShown = v => { off = !v; el.classList.toggle('cover-off', off); if (layout() === 'cover') { view = ''; drawPlayer(true); } else relay(); };
  window.stageIdle = () => { quiet(false); wake(); };

  // ---- the picture: the song now and the ones after it are the ridges. It is only for looking at (player-term.css), so a
  // thumb that lands on it can't skip or change the song
  function skyline(box, o = {}) {
    const t = current(), base = P.index, ts = P.queue.slice(base, base + 14);
    T.world(box, ts, t.art, 'q', { plays: counts, dress: true, kind: box.classList.contains('low') || box.classList.contains('dimmed') ? 'ridges' : 'land', play: i => { if (i) send('jump', { index: base + i }); }, ...o }).then(e => { if (e) clear(box); });
  }
  // the song's look changed (vibes-term.js): the land on screen is dressed again
  window.OrbitVibe.on(() => $$('.fp-sky', el).forEach(b => { if (b.art) clear(b); }));
  // ---- the words in the picture, under the planet, while the song plays (words-term.js). Turned off from the menu or Settings.
  // The readouts of what Orbit hears go over it, and the words keep to the room between them (retro-term.js).
  let words = null, hud = null, model = null, asked = null;
  const modelOf = t => {
    const len = P.duration || t.duration || 0; if (model && model.id === t.id && !(model.len && len && Math.abs(model.len - len) > 2)) return model.M;
    if (!asked || asked.id !== t.id || (asked.len && len && Math.abs(asked.len - len) > 2)) {
      const mine = asked = { id: t.id, len }, M0 = (M = null) => { if (asked === mine) model = { id: t.id, len, M }; return asked === mine; };
      Promise.all([ensureLyrics({ ...t, duration: len || t.duration }), Promise.race([window.OrbitSounds.ready, new Promise(r => setTimeout(r, 1500))])]).then(([ly]) => { const M = ly && ly.synced && ly.synced.length ? window.OrbitVibe.guess(window.OrbitLyrics.model(ly, len)) : null; if (M0(M && M.lines.length ? M : null)) lockLyrics(t, ly); },
        () => { if (M0()) setTimeout(() => { if (model && model.id === t.id && !model.M) { model = null; asked = null; } }, 20000); });
    }
    return null;
  };
  const safeTop = () => parseFloat(getComputedStyle(doc).getPropertyValue('--sat')) || 0;
  const undo = () => { if (words) { words.off(); words = null; } };
  // It runs around each picture of the land (e.before: is this a long part without words, e.after: draw them), so the phone puts the
  // land, the words and the readouts up in one go.
  const sing = () => setTimeout(sing, step());
  function step(led) {
    const open = el.classList.contains('open') && !document.hidden, t = open && current(), box = t && npView === 'art' && $('.fp-sky', el), e = box && box.art;
    if (!open) return 400;
    if (t) window.OrbitVibe.of(t, model && model.id === t.id ? model.M : null);
    if (!e) { undo(); hud = null; if (t) modelOf(t); return 200; }
    if (!led) { e.after ??= () => { e.led = performance.now(); step('after'); }; e.before ??= () => step('before'); if (performance.now() - (e.led || 0) < 90) return 60; }   // the land is leading
    if (!popLyricsOn()) undo(); else if (!words || words.box !== box || words.id !== t.id) { undo(); words = window.OrbitWords(box, safeImg(t.art), () => window.OrbitZone(box)); words.box = box; words.id = t.id; }
    if (!hud || hud.box !== box) hud = window.OrbitRetro(box);
    const M = modelOf(t), L = M || (model && model.id === t.id ? (words && (words.none ||= { lines: [] })) : null), at = lyricClock() + window.OrbitLyrics.offOf(t.id), head = isQuiet() ? 0 : $('.fp-top', el).offsetHeight; e.headAt = Math.max(head, safeTop()) / box.clientHeight;
    const Z = window.OrbitRetro.measures(box); if (Z) e.end = Z.floor / Z.H;
    if (words && L && led !== 'after') words.plan(L, at, Math.round((at - songClock()) * 10) / 10); if (led === 'before') return 0;
    const busy = !!(e.over || e.peek >= 0), drag = e.drag != null, d = P.playing && window.OrbitEar && window.OrbitEar.drive ? window.OrbitEar.drive(songClock()) : null;
    if (words) { words.el.classList.toggle('hush', busy || drag); if (L) words.draw(at, Math.max(head, safeTop())); else words.clear(); }
    hud.step(words && words.hole, busy || drag, d, head, M); window.OrbitEgg?.step(box, t, busy || drag, Z);
    return P.playing || drag ? 60 : 150;
  }
  setTimeout(sing, 1500);
  const info = t => `<div class="fp-panel"><small data-state></small><span data-fit="44" data-h="${layout() !== 'horizon' ? 64 : artistLine(t).length > 20 ? 54 : 72}"><h1>${esc(t.title)}</h1></span><p class="fp-by">${artistLinks(t)}</p></div>`;
  // A new song's title and artist start under marker strokes, like a secret file, and the strokes pull away from left to right,
  // line by line, in about half a second. They only lie on top: the names under them can be tapped all along.
  let veiled = '', inked = false;
  function veil() {
    veiled = (current() || {}).id; const p = $('.fp-stage .fp-panel', el); if (!p || still.matches || npView !== 'art' || !el.classList.contains('open')) return;
    $$('.fp-ink', p).forEach(x => x.remove()); const o = p.getBoundingClientRect(), box = document.createElement('div'), lines = []; box.className = 'fp-ink'; box.setAttribute('aria-hidden', 'true');
    for (const n of $$('h1,.fp-by', p)) {
      const g = document.createRange(); g.selectNodeContents(n);
      for (const r of g.getClientRects()) {
        if (r.width < 4 || r.right < o.left || r.left > o.right || r.top > o.bottom) continue;
        const l = lines.find(q => Math.abs(q.y + q.h / 2 - r.top - r.height / 2) < r.height * .4); if (l) { l.x = Math.min(l.x, r.left); l.r = Math.max(l.r, r.right); } else lines.push({ x: r.left, r: r.right, y: r.top, h: r.height });
      }
    }
    const each = Math.min(110, 330 / Math.max(1, lines.length));
    lines.forEach((l, i) => { const b = document.createElement('i'), x = Math.max(o.left + 6, l.x - 5); b.style.cssText = `left:${x - o.left}px;top:${l.y - o.top + l.h * .1}px;width:${Math.min(o.right - 4, l.r + 6) - x}px;height:${l.h * .8}px;animation-delay:${Math.round(140 + i * each)}ms`; box.append(b); });
    p.append(box); setTimeout(() => box.remove(), 140 + lines.length * each + 420);
  }
  const heart = '<button class="fp-like" data-cmd="like"></button>', uncover = `<button class="bk fp-uncover" data-cmd="uncover"><span>Show cover</span></button>`;
  function art(st, t) {
    const L = layout(), pic = `<div class="fp-art" role="button" aria-label="Play or pause"><img src="${safeImg(bigArt(t.art)) || safeImg(t.art)}" alt=""><canvas aria-hidden="true"></canvas></div>`;
    if (L === 'horizon') st.innerHTML = `<div class="fp-sky"></div>${uncover}<div class="fp-info">${pic}${info(t)}${heart}</div>`;
    if (L === 'cover') st.innerHTML = `${off ? '<div class="fp-sky"></div>' : `<div class="fp-pic"><canvas aria-hidden="true"></canvas>${pic}</div>`}${uncover}<div class="fp-info">${info(t)}${heart}</div>`;
    if (L === 'rings') { st.innerHTML = `<div class="fp-rings"><canvas class="rb" aria-hidden="true"></canvas>${pic}<canvas class="rf" aria-hidden="true"></canvas><div class="fp-moons"></div></div>${uncover}<div class="fp-info">${info(t)}${heart}</div>`; rings($('.fp-rings', st), t); }
    if ($('.fp-sky', st)) skyline($('.fp-sky', st));
    const gl = $('.fp-pic > canvas', st); if (gl) T.live(gl, () => T.glow(gl, t.art));
    const cv = $('.fp-art canvas', st); if (cv) T.live(cv, () => T.dither(cv, safeImg(t.art), { cell: 3 }));
    T.fitted(st);
  }

  // ---- Rings: the cover is the planet. The inner ring is the song (drag its moon to move through it), the small covers on the
  // outer ring are the next songs. The ring's dots jump with the music.
  function rings(box, t) {
    const back = $('.rb', box), front = $('.rf', box), moons = $('.fp-moons', box), next = upcoming().slice(0, 5), cell = 3, A = -.3, ca = Math.cos(A), sa = Math.sin(A); let hold = null, raf = 0, last = 0, turn = 0, amt = 0;
    moons.innerHTML = next.map((x, i) => `<button data-jump="${P.index + 1 + i}" aria-label="Play ${esc(x.title)}">${img(x.art)}</button>`).join('');
    const geo = () => { const W = box.clientWidth, H = box.clientHeight, s = $('.fp-art', box).offsetWidth; return { W, H, cx: W / 2, cy: H * .5, a: Math.min(W * .5 - 14, s * .95), b: s * .3, oa: W * .5 - 24, ob: Math.min(H * .44, s * .74) }; };
    const spot = (g, a, x = g.a, y = g.b) => [g.cx + Math.cos(a) * x * ca - Math.sin(a) * y * sa, g.cy + Math.cos(a) * x * sa + Math.sin(a) * y * ca];
    const stars = Array.from({ length: 90 }, () => [Math.random(), Math.random(), Math.random()]);
    function draw(ms) {
      raf = 0; if (!box.isConnected) return; if (!el.classList.contains('open') || document.hidden) { raf = setTimeout(() => requestAnimationFrame(draw), 400); return; }
      if (ms - last < 32) { raf = requestAnimationFrame(draw); return; } const dt = Math.min(.1, (ms - last) / 1000 || .03); last = ms; const g = geo(); if (!g.W) { raf = requestAnimationFrame(draw); return; }
      amt += ((P.playing && !still.matches ? 1 : 0) - amt) * Math.min(1, dt * 4); turn += dt * amt * .07;
      const w = Math.ceil(g.W / cell), h = Math.ceil(g.H / cell), now = songClock(), ear = P.playing && window.OrbitEar ? window.OrbitEar.now() : null, p = hold ?? T.part(), N = 150;
      const cs = [back, front].map(c => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d'); x.clearRect(0, 0, w, h); return x; });
      const dot = (x, X, Y, r, c) => { x.fillStyle = c; x.fillRect(Math.round(X / cell - r / 2), Math.round(Y / cell - r / 2), r, r); };
      for (const [x, y, z] of stars) dot(cs[0], ((x + turn * z * .4) % 1) * g.W, y * g.H, 1, `rgba(243,239,230,${.12 + z * .4})`);
      for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2, [x, y] = spot(g, a, g.oa, g.ob); if (i % 2) dot(cs[0], x, y, 1, '#4a463e'); }
      for (let i = 0; i < N; i++) {   // starts at the top of the back and runs once around
        const k = i / N, a = k * Math.PI * 2 - Math.PI / 2, jump = amt * (ear ? ear.band(now, Math.abs(k * 2 - 1)) ** 1.5 * 16 : 3 * Math.max(0, Math.sin(now * 5 + i * .5))), f = 1 + jump / g.a, [x, y] = spot(g, a, g.a * f, g.b * f + jump * .6);
        dot(cs[+(Math.sin(a) > 0)], x, y, Math.sin(a) > 0 ? 3 : 2, k <= p ? (jump > 7 ? '#ffb39f' : '#ff6240') : '#6a655a');
      }
      const a = p * Math.PI * 2 - Math.PI / 2, [mx, my] = spot(g, a), c = cs[+(Math.sin(a) > 0)], R = hold == null ? 4 : 6; box.moon = [mx, my];
      for (let y = -R - 1; y <= R + 1; y++) for (let x = -R - 1; x <= R + 1; x++) { const q = Math.hypot(x, y); if (q <= R + 1) dot(c, mx + x * cell, my + y * cell, 1, q > R ? '#0d0d0c' : q < 1.2 ? '#ff6240' : '#f3efe6'); }
      [...moons.children].forEach((b, i) => { const m = turn + .5 + i / Math.max(1, next.length) * Math.PI * 2, [x, y] = spot(g, m, g.oa, g.ob), z = Math.sin(m); b.style.transform = `translate(${x - 22}px,${y - 22}px) scale(${(.82 + .18 * z).toFixed(3)})`; b.style.zIndex = z > 0 ? 3 : 0; });
      raf = amt < .01 && hold == null && !P.playing ? setTimeout(() => requestAnimationFrame(draw), 200) : requestAnimationFrame(draw);
    }
    const near = e => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const angle = e => { const g = geo(), [x, y] = near(e), X = x - g.cx, Y = y - g.cy, a = Math.atan2((-X * sa + Y * ca) / g.b, (X * ca + Y * sa) / g.a) + Math.PI / 2; return clamp((a / (Math.PI * 2) + 1) % 1); };
    box.addEventListener('pointerdown', e => { const [x, y] = near(e); if (!box.moon || Math.hypot(x - box.moon[0], y - box.moon[1]) > 30) return; e.stopPropagation(); hold = T.part(); box.held = true; box.setPointerCapture(e.pointerId); buzz('selection'); }, true);
    box.addEventListener('pointermove', e => { if (hold == null) return; let p = angle(e); if (Math.abs(p - hold) > .5) p = hold > .5 ? 1 : 0; hold = p; put('[data-at]', clock(p * len())); });
    const up = e => { if (hold == null) return; const p = hold; if (e.type === 'pointerup') jump(p * len()); setTimeout(() => { hold = null; box.held = false; }, 120); }; box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    box.addEventListener('click', e => { if (box.held) { e.stopPropagation(); e.preventDefault(); } }, true); raf = requestAnimationFrame(draw);
  }

  // ---- the queue
  function queue(st, t) {
    const up = P.queue.map((x, i) => [x, i]).slice(P.index + 1), k = reg(P.queue), old = $('.fp-list', st), kept = old ? old.scrollTop : 0, a = up.findIndex(([x]) => x.source === 'autoplay'), mine = a < 0 ? up : up.slice(0, a), auto = a < 0 ? [] : up.slice(a);
    const total = up.reduce((s, [x]) => s + (x.duration || 0), 0), row = ([x, i], n) => trow(x, k, i, { qi: i }).replace(/<span class="ln">\d+/, `<span class="ln">${n + 1}`);
    const then = P.repeat === 'all' ? 'Then this list plays again' : P.repeat === 'one' ? 'This song repeats until you turn repeat off' : `Then songs similar to ${t.title}`;
    if (!old) st.innerHTML = '<div class="fp-sky low"></div><div class="fp-now"></div><div class="fp-list"></div>';
    if (st.dataset.for !== t.id || !old) { st.dataset.for = t.id; const o = $('.fp-sky', st), n = document.createElement('div'); n.className = 'fp-sky low'; o.replaceWith(n); skyline(n); }
    $('.fp-now', st).innerHTML = `${img(t.art)}<span><b>${esc(t.title)}</b><small>${artistNames(t)}</small></span><time data-left></time>`;
    $('.fp-list', st).innerHTML = `${mine.length ? `<h2 class="th2">Next up<span>${mine.length}, ${mins(mine.reduce((s, [x]) => s + (x.duration || 0), 0))}</span></h2>${mine.map(row).join('')}` : '<p class="fp-none">Nothing else is queued.</p>'}
      ${auto.length ? `<h2 class="th2">Similar songs<span>${auto.length}</span></h2>${auto.map((x, n) => row(x, mine.length + n)).join('')}` : ''}<p class="fp-then">${esc(then)}</p>`;
    $('.fp-list', st).dataset.total = total; $('.fp-list', st).scrollTop = kept;
  }

  // ---- Connect: where the music plays, and the laptop
  function connect(st, t) {
    const L = linked, ago = s => { const m = Math.round((Date.now() - s) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
    st.innerHTML = `<div class="fp-con"><div class="cn-pic" aria-hidden="true"><div class="cn-phone"><img src="${safeImg(t.art)}" alt=""><i class="blocks"></i></div><div class="cn-dots"><i></i><i></i><i></i><i></i><i></i></div><div class="cn-lap${L && L.linked ? '' : ' none'}"><div><canvas></canvas></div><i></i></div></div>
      <h2 class="th2">Playing on</h2><div class="cn-row lit"><i></i><span><b>This iPhone</b><small>${P.playing ? 'Playing here' : 'Paused'}</small></span></div>
      <button class="cn-row" data-cmd="airplay"><i class="air">${T.px('airplay')}</i><span><b>Speakers and headphones</b><small>AirPlay and Bluetooth</small></span>${T.px('go', 1.4)}</button>
      <h2 class="th2">Your laptop</h2>${L && L.linked ? `<div class="cn-row"><i class="${L.problem ? 'bad' : ''}"></i><span><b>${esc(L.host || 'Orbit on your PC')}</b><small data-sync-say>${L.problem ? esc(L.problem) : L.lastSync ? `Synced ${ago(L.lastSync)}` : 'Not synced yet'}${L.pending ? `, ${L.pending} waiting` : ''}</small></span><button class="bk" data-syncnow><span>Sync</span></button></div><p class="cn-say">Likes, playlists and plays stay the same on both. Each one plays its own music.</p>`
        : `<div class="cn-row"><i class="off"></i><span><b>No laptop linked</b><small>Keeps likes, playlists and plays the same</small></span><button class="bk" data-pair><span>Link</span></button></div>`}</div>`;
    const cv = $('.cn-lap canvas', st); T.live(cv, () => T.dither(cv, safeImg(t.art), { cell: 2 }));
    const s = $('[data-syncnow]', st); if (s) s.onclick = async () => { if (s.disabled) return; s.disabled = true; buzz('light'); el.classList.add('syncing'); put('[data-sync-say]', 'Syncing'); const r = await call('syncNow').catch(e => ({ problem: e.message })); setTimeout(() => { el.classList.remove('syncing'); if (r && r.problem) toast(r.problem); else buzz('success'); refreshLibrary(); check(true); }, 900); };
    const b = $('[data-pair]', st); if (b) b.onclick = () => { closePlayer(); go('settings'); };
  }
  const check = force => call('pcStatus').catch(() => null).then(x => { const s = JSON.stringify(x); if (!force && s === JSON.stringify(linked)) return; linked = x; if (npView === 'connect') { view = ''; drawPlayer(); } });

  // ---- lyrics: lyrics.js draws them (translation, readings and notes included); songs without line times are a plain list
  async function lyrics(st, t) {
    st.innerHTML = '<div class="fp-sky dimmed"></div><div class="fp-ly"><p class="wait">Finding the lyrics</p></div>'; skyline($('.fp-sky', st));
    let ly = null, failed = false; try { ly = await ensureLyrics(t); } catch { failed = true; }
    const box = $('.fp-ly', st); if (!box || !current() || current().id !== t.id || npView !== 'lyrics') return;
    if (ly && ly.synced && ly.synced.length && window.OrbitLyrics.mount(box, t, ly)) return;
    box.innerHTML = ly && ly.plain ? ly.plain.map(l => `<p>${esc(l) || '&nbsp;'}</p>`).join('') : `<p class="wait">${failed ? "Couldn't get the lyrics. Check your internet." : 'No lyrics for this song'}</p>${failed ? '<button class="bk" data-ly-again><span>Try again</span></button>' : ''}`;
    const b = $('[data-ly-again]', box); if (b) b.onclick = () => { buzz('light'); lyrics(st, t); };
  }

  // ---- twice a second and on every change: only what is different is written
  function tick() {
    const t = current(); if (!t || !el.dataset.built) return; const d = len(), at = drag != null ? drag * d : songClock(), p = d ? clamp(at / d) : 0, s = $('.fp-seek', el);
    s.style.setProperty('--p', p); $$('.fp-sky', el).forEach(b => { if (!b.art) return; const v = drag != null ? p : null; if (b.art.scrub !== v) { b.art.scrub = v; b.go(); } }); s.setAttribute('aria-valuenow', Math.round(p * 100)); s.setAttribute('aria-valuetext', `${clock(at)} of ${clock(d)}`); const ring = $('.fp-rings', el); if (!ring || !ring.held) put('[data-at]', clock(at)); put('[data-len]', clock(d)); put('[data-msg]', P.error || (P.loading ? 'Loading' : ''));
    if (npView === 'queue') { const l = $('.fp-list', el); if (l) put('[data-left]', P.repeat === 'off' && P.playing ? `${clock(at)} / ${clock(d)}` : `${clock(at)} / ${clock(d)}`); }
  }
  setInterval(() => { if (el.classList.contains('open') && !document.hidden) tick(); }, 250);

  drawPlayer = function (force) {
    const t = current(); if (!el.classList.contains('open') && !force) return; if (!t) { closePlayer(); return; }
    if (!el.dataset.built) { build(); call('playCounts').then(c => { counts = c || {}; view = ''; drawPlayer(); }).catch(() => {}); }
    if (!['art', 'queue', 'lyrics', 'connect'].includes(npView)) npView = 'art';
    const st = $('.fp-stage', el), v = `${npView}|${npView === 'art' ? layout() : ''}`, q = P.queue.slice(P.index).map(x => x.id).join(), key = npView === 'queue' ? `${v}|${P.repeat}|${q}` : npView === 'connect' ? `${v}|${t.id}|${P.playing}` : layout() === 'rings' && npView === 'art' ? `${v}|${q.slice(0, 90)}` : `${v}|${t.id}`;
    if (npView !== 'art') el.classList.remove('quiet');
    if (el.dataset.view !== npView) { if (npView === 'connect') check(); if (el.dataset.view === 'queue') st.innerHTML = ''; el.dataset.view = npView; el.dataset.layout = layout(); }
    if (view !== key) {
      const change = view && view.split('|')[0] !== npView, fresh = veiled !== t.id; view = key; sig = ''; el.dataset.layout = layout(); ({ art, queue, connect, lyrics })[npView](st, t); if (change && !still.matches) st.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      const f = playingFrom && P.queue.some(x => x.id === playingFrom.id) ? playingFrom : null; put('[data-from-k]', f ? `Playing from ${f.kind}` : t.album ? 'Album' : ''); put('[data-from]', f ? f.name : t.album || '');
      el.querySelectorAll('[data-pane]').forEach(b => b.setAttribute('aria-pressed', b.dataset.pane === npView)); ensureLyrics(t).then(ly => lockLyrics(t, ly)).catch(() => {}); inked = fresh;
    } else if (npView === 'art' && $('.fp-sky', st) && nextSig && nextSig !== q) { const o = $('.fp-sky', st), n = document.createElement('div'); n.className = o.className; o.replaceWith(n); skyline(n); }
    nextSig = q;
    const s = `${P.playing}${P.shuffle}${P.repeat}${liked.has(t.id)}${npView}${t.id}`;
    if (s !== sig || force) {
      sig = s; $('.fp-play', el).innerHTML = T.px(P.playing ? 'pause' : 'play', 2); el.classList.toggle('playing', !!P.playing); $('.fp-shuffle', el).setAttribute('aria-pressed', !!P.shuffle); const r = $('.fp-repeat', el); r.setAttribute('aria-pressed', P.repeat !== 'off'); r.classList.toggle('one', P.repeat === 'one');
      const h = $('.fp-like', el); if (h) { h.innerHTML = T.px(liked.has(t.id) ? 'heartOn' : 'heart'); h.setAttribute('aria-pressed', liked.has(t.id)); h.setAttribute('aria-label', liked.has(t.id) ? 'Remove from Liked songs' : 'Like'); }
      const c = counts[t.id] || 0; put('[data-state]', `${P.playing ? 'Now playing' : 'Paused'}${c ? `, ${c} ${c === 1 ? 'play' : 'plays'}` : ''}`); if (!isQuiet()) wake();
    }
    tick(); markPlaying(); if (inked) { inked = false; veil(); }
  };
  new MutationObserver(() => { if (!el.classList.contains('open')) veiled = ''; else if (!veiled) requestAnimationFrame(() => requestAnimationFrame(() => { if (!veiled) veil(); })); }).observe(el, { attributes: true, attributeFilter: ['class'] });
  window.OrbitPlayer = { again() { view = ''; drawPlayer(true); }, layout: v => { doc.dataset.player = v; view = ''; if (npView !== 'art') npView = 'art'; quiet(false); drawPlayer(true); }, show };
  // a finger on the ring's moon isn't also a swipe of the player
  window.OrbitPlayerHeld = () => { const r = $('.fp-rings', el); return !!(r && r.held); };
})();
