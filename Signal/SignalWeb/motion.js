// Signal 2.45 motion pack (Nozza's design round, 2.12.2026): the tap animations on the real Subscribe, Like, Dislike and
// Save buttons, ported from the approved reference (fxlib.js BTNFX) and sized to each real button instead of the
// reference's 330 x 39 pill. They start on touch-down with ease-out curves; turning something off plays the lighter
// version (no particles); iOS Reduce Motion means None. Only transform and opacity move; particles are short-lived
// elements removed when they finish. Nothing here asks YouTube for anything or touches audio.
// The choices (Settings › Look › Customisation) live in local.js (D.vFx) and are cached here as SFX.prefs.
(() => {
  const DEFAULTS = { sub: 'overload', like: 'overload', save: 'overload', pn: 'warp', pp: 'hyper', auto: 'none', cc: 'none', fs: 'none', seek: 'hyper', spd: 'ff', sb: 'tab', buf: 'streak' };
  // how long each style runs (ms): [Subscribe, icons]
  const MS = { nova: [520, 460], beacon: [380, 380], eclipse: [600, 500], warp: [340, 280], orbit: [720, 620], lift: [620, 520], hyper: [420, 320],
    boom: [400, 320], trail: [460, 360], sling: [480, 400], glitch: [420, 360], shatter: [560, 440], mosh: [560, 440], static: [520, 420],
    crt: [600, 480], overload: [620, 500], broadcast: [380, 380], iris: [460, 460], wipe: [480, 480], pinch: [560, 560], flip: [560, 560], roll: [440, 440], none: [1, 1] };
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const cl = x => x < 0 ? 0 : x > 1 ? 1 : x, seg = (u, a, b) => cl((u - a) / (b - a));
  const eio = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, eo = t => 1 - (1 - t) ** 3, ei = t => t * t * t;
  const back = t => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
  const back3 = t => { const c = 3; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
  const STREAK = ['#FF2020', '#FFD500', '#00D975', '#00CFFF'];
  const hr = n => { const x = Math.sin(n * 127.1 + .3) * 43758.5453; return x - Math.floor(x); };

  /* particles (as the reference) */
  function el(layer, cls, css) { const d = document.createElement('i'); d.className = cls; d.style.cssText = css; layer.appendChild(d); return d; }
  function play(d, kf, dur, delay, ease) { const a = d.animate(kf, { duration: dur, delay: delay || 0, easing: ease || 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' }); a.onfinish = () => d.remove(); }
  function burst(L, x, y, n, r0, r1, dur, delay, big) { for (let i = 0; i < n; i++) { const a = Math.PI * 2 * i / n + Math.random() * .5, r = r0 + Math.random() * (r1 - r0), s = (big ? 2 : 1.5) + Math.random() * (big ? 2.2 : 1.5), c = i % 3 ? '#FFFF00' : '#FFFFFF'; const d = el(L, 'sfx-pt', `left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;background:${c};box-shadow:0 0 4px ${c}`); play(d, [{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r}px) scale(.3)`, opacity: 0 }], dur * (.8 + Math.random() * .4), delay); } }
  function ring(L, x, y, r0, r1, dur, delay, w) { const d = el(L, 'sfx-pt', `left:${x}px;top:${y}px;width:${r1 * 2}px;height:${r1 * 2}px;border:${w || 1.3}px solid #FFFF00`); play(d, [{ transform: `translate(-50%,-50%) scale(${r0 / r1})`, opacity: .9 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], dur, delay); }
  function sparkle(L, x, y, s, delay, dur) { const d = el(L, 'sfx-spk', `left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;background:#fff;filter:drop-shadow(0 0 3px #FFFF00)`); play(d, [{ transform: 'scale(0) rotate(0deg)', opacity: 0 }, { transform: 'scale(1) rotate(45deg)', opacity: 1, offset: .4 }, { transform: 'scale(0) rotate(90deg)', opacity: 0 }], dur || 520, delay, 'ease-out'); }
  function streak(L, x, y, w, c, dx, dur, delay) { const d = el(L, 'sfx-pt', `left:${x}px;top:${y}px;width:${w}px;height:2px;border-radius:1px;background:${c}`); play(d, [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${dx}px)`, opacity: 0 }], dur, delay, 'cubic-bezier(.2,.7,.4,1)'); }
  function puff(L, x, y, n, spread, dy, dur, delay) { for (let i = 0; i < n; i++) { const s = 5 + Math.random() * 7, d = el(L, 'sfx-pt', `left:${x + (Math.random() - .5) * spread - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;background:#d9d6e8`); play(d, [{ transform: 'translate(0,0) scale(.4)', opacity: .85 }, { transform: `translate(${(Math.random() - .5) * spread * .8}px,${dy * (.6 + Math.random() * .6)}px) scale(1.5)`, opacity: 0 }], dur, delay + i * 25); } }
  function line(L, x, y, a, len, d0, d1, c, dur, delay, w) { w = w || 2; const d = el(L, 'sfx-pt', `left:${x}px;top:${y - w / 2}px;width:${len}px;height:${w}px;border-radius:2px;background:${c};transform-origin:0 50%`); const r = `rotate(${a}rad)`; play(d, [{ transform: `${r} translateX(${d0}px) scaleX(.15)`, opacity: 0 }, { opacity: 1, offset: .2 }, { transform: `${r} translateX(${d1}px) scaleX(1)`, opacity: 0 }], dur, delay, 'cubic-bezier(.3,.6,.4,1)'); }
  function pill(L, x, y, w, h, c, kf, dur, delay, ease) { const d = el(L, 'sfx-pt', `left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${h / 2}px;background:${c}`); play(d, kf, dur, delay, ease); }
  function ghost(L, sv, color, kf, dur, delay, ease) { const S = sv.getBoundingClientRect().width || 24, c = sv.cloneNode(true); c.removeAttribute('class'); c.style.cssText = `position:absolute;left:${-S / 2}px;top:${-S / 2}px;width:${S}px;height:${S}px;opacity:0;overflow:visible;fill:${sv.style.fill || 'none'};stroke:${sv.style.stroke || 'currentColor'}`; if (color) { c.style.fill = 'none'; c.style.stroke = color; c.querySelectorAll('*').forEach(p => { if (p.getAttribute('stroke')) p.setAttribute('stroke', color); if (p.getAttribute('fill') && p.getAttribute('fill') !== 'none') p.setAttribute('fill', 'none'); }); } L.appendChild(c); const a = c.animate(kf, { duration: dur, delay: delay || 0, fill: 'forwards', easing: ease || 'linear' }); a.onfinish = () => c.remove(); }
  function ellipse(L, x, y, c, bw, w0, h0, w1, h1, dur, delay) { const d = el(L, 'sfx-pt', `left:${x}px;top:${y}px;border:${bw}px solid ${c};transform:translate(-50%,-50%)`); play(d, [{ width: w0 + 'px', height: h0 + 'px', opacity: 1 }, { width: w1 + 'px', height: h1 + 'px', opacity: 0 }], dur, delay); }
  function shake(t, amp, dur, delay) { if (Array.isArray(t)) return t.forEach(x => shake(x, amp, dur, delay)); if (t) t.animate([0, -1, .8, -.5, .25, 0].map(k => ({ transform: `translateX(${k * amp}px)` })), { duration: dur, delay: delay || 0 }); }
  function blocks(L, x0, y0, w, h, cols, rows, col, spread, dur, delay, cx, cy) { const cw = w / cols, rh = h / rows; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x = x0 + c * cw, y = y0 + r * rh, rnd = Math.random(), color = rnd < .12 ? STREAK[(c + r) % 4] : rnd < .2 ? '#fff' : col; const d = el(L, 'sfx-pt', `left:${x}px;top:${y}px;width:${cw + .5}px;height:${rh + .5}px;border-radius:0;background:${color}`); const dx = (x + cw / 2 - cx) * spread * .012 + (Math.random() - .5) * spread, dy = (y + rh / 2 - cy) * spread * .05 + (Math.random() - .5) * spread * .8; play(d, [{ transform: 'translate(0,0) rotate(0) scale(1)', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) rotate(${(Math.random() - .5) * 360}deg) scale(.3)`, opacity: 0 }], dur * (.7 + Math.random() * .5), delay + Math.random() * 50); } }
  function noise(L, x0, y0, w, h, n, dur, delay, cols) { for (let i = 0; i < n; i++) { const s = 1 + Math.random() * 2.5, d = el(L, 'sfx-pt', `left:${x0}px;top:${y0}px;width:${s * (Math.random() < .3 ? 4 : 1)}px;height:${s}px;border-radius:0;background:${cols[i % cols.length]}`); const kf = [0, 1, 2, 3, 4].map(k => ({ transform: `translate(${Math.random() * w}px,${Math.random() * h}px)`, opacity: k === 4 ? 0 : (Math.random() < .75 ? 1 : 0), easing: 'steps(1)' })); play(d, kf, dur, delay + Math.random() * 40, 'linear'); } }
  function tears(L, x0, y0, w, h, n, dur, delay) { for (let i = 0; i < n; i++) { const y = y0 + Math.random() * h, d = el(L, 'sfx-pt', `left:${x0 + Math.random() * w * .4}px;top:${y}px;width:${Math.min(30, w * .1) + Math.random() * w * .5}px;height:${1 + Math.random() * 3}px;border-radius:0;background:${['#FFFF00', '#fff', '#00CFFF', '#FF2020'][i % 4]}`); const k = Math.max(.5, w / 330); play(d, [{ transform: 'translateX(0)', opacity: 1, easing: 'steps(1)' }, { transform: `translateX(${(Math.random() - .5) * 80 * k}px)`, opacity: 1, easing: 'steps(1)' }, { transform: `translateX(${(Math.random() - .5) * 120 * k}px)`, opacity: 0 }], dur, delay + i * 25, 'linear'); } }
  function staticCv(e, amt) {
    const { W, H } = e, cw = Math.round(W * 2), ch = Math.round(H * 2);
    if (!e.cv) { e.cv = document.createElement('canvas'); e.cv.width = cw; e.cv.height = ch; e.cv.style.cssText = `position:absolute;inset:0;width:${W}px;height:${H}px;pointer-events:none`; e.clip.appendChild(e.cv); e.cx = e.cv.getContext('2d'); }
    const c = e.cx; c.clearRect(0, 0, cw, ch); if (amt <= .01) return;
    const cols = ['#ffffff', '#FFFF00', '#8a8698', '#00CFFF', '#FF2020']; c.globalAlpha = Math.min(1, amt * 1.2);
    const n = Math.floor(amt * 700 * (W * H) / (330 * 39));
    for (let i = 0; i < n; i++) { c.fillStyle = cols[i % 7 < 4 ? 0 : i % 5]; c.fillRect(Math.random() * cw, Math.random() * ch, 2 + Math.random() * 5, 2 + Math.random() * 3); }
    for (let i = 0; i < Math.floor(amt * 4); i++) { c.fillStyle = i % 2 ? '#FFFF00' : '#ffffff'; c.fillRect(0, Math.random() * ch, cw, 2 + Math.random() * 8); }
    c.globalAlpha = 1;
  }
  function glab(u, e, st, amp) { amp = amp || 5; const t = 1 - eo(seg(u, st, 1)); e.grp.style.opacity = u > st && u < st + .3 ? (Math.floor(u * 30) % 3 === 0 ? 0 : 1) : (u >= st + .3 ? 1 : 0); e.grp.style.textShadow = t > .01 ? `${(-amp * t).toFixed(1)}px 0 #FF2020,${(amp * t).toFixed(1)}px 0 #00CFFF` : 'none'; e.grp.style.transform = `translateX(${(u > st && u < 1 ? (hr(Math.floor(u * 24)) - .5) * 6 * t : 0).toFixed(1)}px)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, st + .15, 1))); }
  function ylOff(u, e, s) { if (s.target) { e.yl.style.opacity = u > 0 ? 0 : 1; } else { e.yl.style.opacity = u < .08 ? 1 : u < .5 ? (Math.floor(u * 30) % 2 ? 1 : .2) : 0; } }
  function rgbRing(e, amp, dur) { const { W, H, IN } = e; [['#FF2020', -amp], ['#00CFFF', amp]].forEach(([c, dx], i) => { const d = el(e.fx, 'sfx-pt', `left:-1.3px;top:-1.3px;width:${W + 2 * IN + 2.6}px;height:${H + 2 * IN + 2.6}px;border:1.3px solid ${c};border-radius:${(H + 2 * IN + 2.6) / 2}px`); play(d, [{ transform: `translate(${dx}px,${i ? 1 : -1}px)`, opacity: .9, easing: 'steps(1)' }, { transform: `translate(${-dx * .6}px,0)`, opacity: .7, easing: 'steps(1)' }, { transform: `translate(${dx * .4}px,0)`, opacity: 0 }], dur, i * 30, 'linear'); }); }

  // The reference drew a 330 x 39 pill with its ring 4.35 px out; here W x H is the real button's yellow area and IN how far
  // its outer yellow ring sits outside it. X(x) and Y(y) move a point of the reference's effect box onto this one (points
  // inside scale, points beyond an edge keep their distance from it); K scales lengths along the button, never below half.
  function geo(e) {
    const { W, H, IN } = e, RW = 338.7, RH = 47.7, FW = W + 2 * IN, FH = H + 2 * IN;
    e.X = x => x < 0 ? x : x > RW ? x - RW + FW : x * FW / RW;
    e.Y = y => y < 0 ? y : y > RH ? y - RH + FH : y * FH / RH;
    e.iy = y => IN + y * H / 39;   // a y inside the reference's pill
    e.K = Math.max(.5, W / 330); e.h = H / 39; e.cx = W / 2 + IN; e.cy = H / 2 + IN; e.FW = FW; e.FH = FH;
  }

  /* Subscribe: u runs 0 (Subscribe) .. 1 (Subscribed) */
  const SUB = {
    nova: { a(u, e, s) { const { W, H } = e, ox = s.ox ?? W / 2, oy = s.oy ?? H / 2, R = Math.hypot(Math.max(ox, W - ox), Math.max(oy, H - oy)) + 2; e.yl.style.clipPath = `circle(${(R * (1 - eio(seg(u, 0, .5)))).toFixed(2)}px at ${ox}px ${oy}px)`; e.grp.style.transform = `scale(${.92 + .08 * eo(seg(u, .5, 1))})`; e.grp.style.opacity = seg(u, .35, .6); e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .6, 1))); },
      fx(s, e) { const x = (s.ox ?? e.W / 2) + e.IN, y = (s.oy ?? e.H / 2) + e.IN, t = s.ms * .5; burst(e.fx, x, y, 14, 24, 64, 520, t, 1); ring(e.fx, x, y, 2, 40, 520, t); sparkle(e.fx, x, y, 14, t - 60, 300); } },
    beacon: { a(u, e) { const a = eo(seg(u, 0, .45)); e.yl.style.opacity = 1 - a; e.yl.style.transform = `scale(${1 - .04 * a})`; e.grp.style.opacity = eo(seg(u, .15, .6)); e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .3, .85))); },
      fx(s, e) { e.rings.forEach((r, i) => r.animate([{ inset: '-1.3px', opacity: .9 }, { inset: '-14px', opacity: 0 }], { duration: 650, delay: i * 120, easing: 'cubic-bezier(.2,.6,.3,1)' })); [[30, -10], [300, -12], [345, 30], [-8, 40], [170, 60], [90, -14]].forEach(([x, y], i) => sparkle(e.fx, e.X(x), e.Y(y), 7 + (i % 3) * 2, 120 + i * 55, 480)); } },
    eclipse: { a(u, e) { const { W, H } = e, k = eio(u), x = -.62 * H + k * (W / 2 + .62 * H), r = .564 * H + ei(seg(u, .35, 1)) * Math.max(.58 * W, 1.2 * H); const m = `radial-gradient(circle ${r.toFixed(1)}px at ${x.toFixed(1)}px ${H / 2}px,transparent ${Math.max(0, r - 1.2).toFixed(1)}px,#000 ${(r + .6).toFixed(1)}px)`; e.yl.style.webkitMaskImage = m; e.yl.style.maskImage = m; e.grp.style.opacity = seg(u, .55, .85); e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .7, 1))); },
      fx(s, e) { sparkle(e.fx, e.W + e.IN - 6, e.cy, 18, s.ms * .72, 520); ring(e.fx, e.W + e.IN - 6, e.cy, 1, 10, 420, s.ms * .72); } },
    warp: { a(u, e) { const k = eo(u); e.yl.style.transformOrigin = 'left center'; e.yl.style.transform = `translateX(${(k * 115).toFixed(2)}%) scaleX(${1 + .7 * Math.sin(Math.PI * cl(u * 1.1))})`; e.yl.style.opacity = 1 - seg(u, .5, .85); e.grp.style.opacity = seg(u, .2, .45); e.grp.style.transform = `translateX(${(-(1 - back(seg(u, .2, 1))) * 18).toFixed(2)}px)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .35, .9))); },
      fx(s, e) { for (let i = 0; i < 10; i++) streak(e.fx, e.X(-10 + Math.random() * 120), e.iy(5 + ((i * 7) % 30)), (30 + Math.random() * 50) * e.K, STREAK[i % 4], (260 + Math.random() * 80) * e.W / 330, 260, i * 14); } },
    orbit: { a(u, e) { e.sat.style.offsetDistance = (u * 100).toFixed(2) + '%'; e.sat.style.opacity = (u > 0 && u < 1) ? Math.min(seg(u, 0, .06), 1 - seg(u, .9, 1)) : 0; e.yl.style.opacity = 1 - eo(seg(u, .72, .9)); e.grp.style.opacity = seg(u, .75, .92); e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .8, 1))); },
      fx(s, e) { sparkle(e.fx, e.cx, -1, 14, s.ms * .86, 420); } },
    lift: { a(u, e) { const sh = seg(u, 0, .2) < 1 ? Math.sin(u * 170) * 1.4 * Math.sin(Math.PI * seg(u, 0, .2)) : 0; e.yl.style.transform = `translate(${sh.toFixed(2)}px,${(-ei(seg(u, .2, .85)) * 125).toFixed(2)}%)`; e.grp.style.opacity = seg(u, .55, .8); e.grp.style.transform = `translateY(${(-(1 - back(seg(u, .55, 1))) * 12).toFixed(2)}px)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .7, 1))); },
      fx(s, e) { puff(e.fx, e.cx, e.FH, 9, 180 * e.K, 22, 560, s.ms * .22); } },
    shatter: { a(u, e, s) { ylOff(u, e, s); glab(u, e, .3); },
      fx(s, e) { const { W, H, IN } = e; blocks(e.fx, IN, IN, W, H, Math.max(8, Math.round(22 * W / 330)), 3, '#FFFF00', 70 * e.K, 620, 0, e.cx, e.cy); burst(e.fx, e.cx, e.cy, 16, 30, 90 * e.K, 560, 20, 1); sparkle(e.fx, e.X(60), e.Y(10), 14, 60, 360); sparkle(e.fx, e.X(290), e.Y(40), 12, 120, 360); } },
    mosh: { a(u, e, s) { ylOff(u, e, s); glab(u, e, .4); },
      fx(s, e) { const { W, H, IN } = e, cw = W / 20; for (let i = 0; i < 20; i++) { const c = i % 7 === 3 ? '#00CFFF' : i % 7 === 5 ? '#FF2020' : '#FFFF00'; const d = el(e.fx, 'sfx-pt', `left:${IN + i * cw}px;top:${IN}px;width:${cw + .5}px;height:${H}px;border-radius:0;background:${c};transform-origin:50% 0`); play(d, [{ transform: 'translateY(0) scaleY(1)', opacity: 1 }, { transform: `translateY(${10 + Math.random() * 20}px) scaleY(${1.2 + Math.random() * .6})`, opacity: .9 }, { transform: `translateY(${25 + Math.random() * 35}px) scaleY(${1.5 + Math.random()})`, opacity: 0 }], 380 + Math.random() * 220, Math.random() * 70, 'steps(5)'); } noise(e.fx, IN, IN, W, H, 40, 420, 0, ['#fff', '#fff', '#FFFF00', '#8a8698']); tears(e.fx, IN, IN, W, H, 6, 300, 40); } },
    static: { a(u, e, s) { staticCv(e, Math.sin(Math.PI * u) ** .6 * (s.target ? 1 : .5)); const k = seg(u, .15, .55); if (u > 0 && u < .55) { e.yl.style.transform = `translateX(${((hr(Math.floor(u * 30)) - .5) * 16).toFixed(1)}px)`; e.yl.style.opacity = (1 - k) * (Math.floor(u * 40) % 3 ? 1 : .3); } else { e.yl.style.transform = 'none'; e.yl.style.opacity = u >= .55 ? 0 : 1; } glab(u, e, .5, 6); },
      fx(s, e) { const { W, H, IN } = e; tears(e.fx, IN, IN, W, H, 8, 340, 30); noise(e.fx, -20, -14, W + 50, H + 39, 24, 460, 0, ['#fff', '#FFFF00', '#00CFFF']); } },
    crt: { a(u, e) { const k1 = eio(seg(u, 0, .22)), k2 = eio(seg(u, .2, .36)); e.yl.style.transform = `scale(${(1 - k2 * .98).toFixed(3)},${(1 - k1 * .94).toFixed(3)})`; e.yl.style.background = u > .12 && u < 1 ? '#fff' : ''; e.ylt.style.opacity = 1 - seg(u, 0, .12); e.yl.style.opacity = 1 - seg(u, .34, .4); glab(u, e, .6, 6); },
      fx(s, e) { const t = s.ms; sparkle(e.fx, e.cx, e.cy, 26, t * .3, 380); ring(e.fx, e.cx, e.cy, 2, 46 * e.h, 420, t * .34); for (let i = 0; i < 18; i++) { const left = i % 2 === 0, y = e.iy(4 + hr(i) * 31), w = (30 + hr(i + 5) * 70) * e.K, c = i % 5 === 0 ? STREAK[i % 4] : i % 2 ? '#FFFF00' : '#fff'; streak(e.fx, left ? -80 : e.FW + 60, y, w, c, left ? e.cx + 30 : -(e.FW + 90 - e.cx), t * .32, t * .42 + i * 8); } burst(e.fx, e.cx, e.cy, 10, 20, 50, 400, t * .62); } },
    overload: { a(u, e, s) { ylOff(u, e, s); staticCv(e, Math.sin(Math.PI * seg(u, 0, .7)) ** .6 * (s.target ? 1 : .4)); glab(u, e, .4, 9); },
      fx(s, e) { const { W, H, IN } = e; blocks(e.fx, IN, IN, W, H, Math.max(8, Math.round(22 * W / 330)), 3, '#FFFF00', 90 * e.K, 680, 0, e.cx, e.cy); burst(e.fx, e.cx, e.cy, 24, 30, 110 * e.K, 620, 30, 1); shake(e.sb, 6, 320, 0); rgbRing(e, 6, 360); tears(e.fx, IN, IN, W, H, 8, 320, 60); pill(e.fx, IN, IN, W, H, '#fff', [{ opacity: .8 }, { opacity: 0 }], 140, 0, 'steps(2)'); [[40, -8], [300, 52], [170, -14], [330, 6]].forEach(([x, y], i) => sparkle(e.fx, e.X(x), e.Y(y), 14, 80 + i * 60, 360)); } },
    hyper: { a(u, e) { const k = eo(seg(u, 0, .45)); e.yl.style.transform = `scale(${(1 + .18 * k).toFixed(3)})`; e.yl.style.opacity = 1 - k; e.grp.style.opacity = seg(u, .25, .5); e.grp.style.transform = `scale(${(1 + .35 * (1 - eo(seg(u, .25, 1)))).toFixed(3)})`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .4, .95))); },
      fx(s, e) { const { W, H, IN } = e; pill(e.fx, IN, IN, W, H, '#fff', [{ opacity: .95 }, { opacity: 0 }], 260, 0, 'ease-out'); for (let i = 0; i < 28; i++) { const a = Math.random() * Math.PI * 2; line(e.fx, e.cx, e.cy, a, (30 + Math.random() * 80) * e.K, (15 + Math.random() * 30) * e.K, (200 + Math.random() * 120) * e.K, i % 5 ? '#fff' : STREAK[i % 4], 380 + Math.random() * 160, Math.random() * 60, 1.5); } } },
    boom: { a(u, e) { const k = eo(u); e.yl.style.transformOrigin = 'left center'; e.yl.style.transform = `translateX(${(k * 130).toFixed(2)}%) scaleX(${(1 + 1.4 * Math.sin(Math.PI * cl(u * 1.2))).toFixed(3)})`; e.yl.style.opacity = 1 - seg(u, .35, .6); const t = 1 - eo(seg(u, .2, 1)); e.grp.style.opacity = seg(u, .15, .35); e.grp.style.textShadow = t > .01 ? `${(-4 * t).toFixed(2)}px 0 #FF2020,${(4 * t).toFixed(2)}px 0 #00CFFF` : 'none'; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .3, .85))); },
      fx(s, e) { ellipse(e.fx, e.FW - .7, e.cy, '#FFFF00', 2.5, 6, 24 * e.h, 70, 130 * e.h, 420, 40); ellipse(e.fx, e.FW - .7, e.cy, '#fff', 1.3, 6, 24 * e.h, 90, 160 * e.h, 420, 100); shake(e.sb, 4, 240, 50); for (let i = 0; i < 8; i++) streak(e.fx, e.X(-20 + Math.random() * 80), e.iy(4 + ((i * 5) % 31)), (40 + Math.random() * 60) * e.K, i % 2 ? '#fff' : '#FFFF00', 380 * e.W / 330, 220, i * 10); } },
    trail: { a(u, e) { const h = e.h, bx = -110 * h + eo(u) * (e.W + 140 * h), on = u > 0 && u < 1; e.bands.style.opacity = on ? 1 : 0; e.bands.style.transform = `translateX(${bx.toFixed(1)}px) skewX(-32.6deg)`; e.yl.style.clipPath = `inset(0 0 0 ${Math.max(0, bx + 40 * h).toFixed(1)}px)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .3, .7))); },
      fx(s, e) { sparkle(e.fx, e.W + e.IN - 4, e.cy, 16, s.ms * .7, 420); } },
    sling: { a(u, e) { let tx, sx; if (u < .2) { const k = eo(seg(u, 0, .2)); tx = -7 * k; sx = 1 - .12 * k; } else { const k = eo(seg(u, .2, .75)); tx = -7 + 137 * k; sx = .88 + 1.5 * Math.sin(Math.PI * k); } e.yl.style.transformOrigin = 'left center'; e.yl.style.transform = `translateX(${tx.toFixed(2)}%) scaleX(${sx.toFixed(3)})`; e.yl.style.opacity = 1 - seg(u, .5, .75); e.grp.style.opacity = seg(u, .35, .5); e.grp.style.transform = `translateX(${(-(1 - back3(seg(u, .35, 1))) * 46 * e.K).toFixed(2)}px)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .5, 1))); },
      fx(s, e) { const t = s.ms * .2; [.45, .28, .14].forEach((op, i) => pill(e.clip, 0, 0, e.W, e.H, '#FFFF00', [{ transform: 'translateX(-7%)', opacity: op }, { transform: 'translateX(110%)', opacity: 0 }], 300, t + 40 * (i + 1), 'cubic-bezier(.3,.6,.4,1)')); for (let i = 0; i < 6; i++) streak(e.fx, e.X(-10 + Math.random() * 60), e.iy(6 + ((i * 7) % 27)), (50 + Math.random() * 50) * e.K, STREAK[i % 4], 320 * e.W / 330, 260, t + i * 15); shake(e.sb, 3, 200, t + 120); } },
    glitch: { a(u, e) { if (u > 0 && u < .55) { const f = Math.floor(u * 28), r = hr(f), r2 = hr(f + 9), top = Math.round(r * 70), bot = Math.max(0, Math.round(100 - top - 15 - r2 * 40)); e.yl.style.clipPath = r2 > .25 ? `inset(${top}% 0 ${bot}% 0)` : 'none'; e.yl.style.transform = `translateX(${((r - .5) * 26 * e.K).toFixed(1)}px)`; e.yl.style.opacity = u > .4 ? (f % 2 ? 0 : .7) : 1; } else { e.yl.style.clipPath = 'none'; e.yl.style.transform = 'none'; e.yl.style.opacity = u >= .55 ? 0 : 1; }
      const t = 1 - eo(seg(u, .35, 1)); e.grp.style.opacity = u > .35 && u < .7 ? (Math.floor(u * 30) % 3 === 0 ? 0 : 1) : (u >= .7 ? 1 : 0); e.grp.style.textShadow = t > .01 ? `${(-5 * t).toFixed(1)}px 0 #FF2020,${(5 * t).toFixed(1)}px 0 #00CFFF` : 'none'; e.grp.style.transform = `translateX(${(u > .35 && u < 1 ? (hr(Math.floor(u * 24)) - .5) * 6 * t : 0).toFixed(1)}px)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .55, 1))); },
      fx(s, e) { const { W, H, IN } = e; pill(e.clip, 0, 0, W, H, '#FF2020', [{ transform: 'translateX(-7px)', opacity: .4 }, { transform: 'translateX(-12px)', opacity: 0 }], 170, 0, 'steps(4)'); pill(e.clip, 0, 0, W, H, '#00CFFF', [{ transform: 'translateX(7px)', opacity: .4 }, { transform: 'translateX(12px)', opacity: 0 }], 170, 30, 'steps(4)'); for (let i = 0; i < 5; i++) { const y = IN + hr(i + 3) * (H - 3); const d = el(e.fx, 'sfx-pt', `left:${IN + hr(i) * W * .6}px;top:${y}px;width:${(40 + hr(i + 7) * 90) * e.K}px;height:2px;border-radius:0;background:${i % 2 ? '#fff' : '#FFFF00'}`); play(d, [{ opacity: 1 }, { opacity: 0 }], 160, i * 40 + 20, 'steps(3)'); } } }
  };
  SUB.broadcast = { a: SUB.beacon.a, fx(s, e) { e.rings.forEach((r, i) => r.animate([{ inset: '-1.3px', opacity: .9 }, { inset: '-13px', opacity: 0 }], { duration: 650, delay: i * 110, easing: 'cubic-bezier(.2,.6,.3,1)' })); } };
  SUB.iris = { a: SUB.nova.a };
  SUB.wipe = { a(u, e, s) { const k = eio(u) * 100; e.yl.style.clipPath = s.target ? `inset(0 0 0 ${k}%)` : `inset(0 ${k}% 0 0)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .22, .55))); } };
  SUB.pinch = { a(u, e) { const k = eio(seg(u, 0, .6)); e.yl.style.clipPath = `inset(${(k * e.H / 2).toFixed(2)}px ${(k * e.W / 2).toFixed(2)}px round ${e.H / 2}px)`; e.ylt.style.opacity = 1 - seg(u, 0, .3); const t = seg(u, .4, 1); e.grp.style.opacity = seg(u, .4, .6); e.grp.style.transform = `scale(${.8 + .2 * back(t)})`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .55, 1))); } };
  SUB.flip = { a(u, e) { const a = 180 * eio(u); e.yl.style.transform = `rotateX(${-a}deg)`; e.dk.style.transform = `rotateX(${180 - a}deg)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .6, 1))); } };
  SUB.roll = { a(u, e) { const k = eio(u) * 100; e.yl.style.transform = `translateY(${-k}%)`; e.dk.style.transform = `translateY(${100 - k}%)`; e.ck.setAttribute('stroke-dashoffset', 1 - eo(seg(u, .55, 1))); } };
  SUB.none = { a(u, e) { e.yl.style.opacity = u > 0 ? 0 : 1; e.ck.setAttribute('stroke-dashoffset', u > 0 ? 0 : 1); } };

  /* Like, Dislike, Save: u runs 0 (outline) .. 1 (filled yellow). e.icw holds both glyphs; e.o is the outline, e.f the fill */
  const ICN = {
    nova: { a(u, e) { const sc = u < .4 ? 1 - .3 * eio(seg(u, 0, .4)) : .7 + .3 * back(seg(u, .4, 1)); e.icw.style.transform = `scale(${sc.toFixed(3)})`; e.f.style.opacity = seg(u, .38, .44); }, fx(s, e) { const t = s.ms * .4; burst(e.fx, 0, 0, 8, 14, 28, 440, t); ring(e.fx, 0, 0, 4, 22, 420, t); } },
    beacon: { a(u, e) { e.f.style.opacity = eo(seg(u, 0, .6)); e.icw.style.transform = `scale(${(1 + .1 * Math.sin(Math.PI * u)).toFixed(3)})`; }, fx(s, e) { ring(e.fx, 0, 0, 12, 28, 560, 0); ring(e.fx, 0, 0, 12, 28, 560, 130); sparkle(e.fx, 15, -13, 7, 140, 420); sparkle(e.fx, -16, 9, 6, 220, 420); } },
    eclipse: { a(u, e) { const S = e.S, k = eio(u), x = k * 30 - 4, r = 4 + k * 22; const m = `radial-gradient(circle ${r.toFixed(1)}px at ${(S - x).toFixed(1)}px ${(S - x).toFixed(1)}px,transparent ${(r - .6).toFixed(1)}px,#000 ${(r + .6).toFixed(1)}px)`; const m2 = u >= 1 ? 'none' : u <= 0 ? 'linear-gradient(transparent,transparent)' : m; e.f.style.opacity = u > 0 ? 1 : 0; e.f.style.webkitMaskImage = m2; e.f.style.maskImage = m2; }, fx(s, e) { sparkle(e.fx, -12, -12, 11, s.ms * .75, 420); } },
    warp: { a(u, e) { const j = Math.sin(Math.PI * eo(seg(u, 0, .7))); e.icw.style.transform = `translateX(${(j * 5).toFixed(2)}px) scaleX(${(1 + j * .25).toFixed(3)})`; e.f.style.opacity = seg(u, .05, .2); }, fx(s, e) { for (let i = 0; i < 4; i++) streak(e.fx, -18 - i * 3, -8 + i * 6, 12 + i * 3, STREAK[i], -22, 240, i * 18); } },
    orbit: { a(u, e) { const a = -Math.PI / 2 + u * Math.PI * 2; e.sat.style.transform = `translate(${(Math.cos(a) * 19).toFixed(2)}px,${(Math.sin(a) * 19).toFixed(2)}px)`; e.sat.style.opacity = (u > 0 && u < 1) ? Math.min(seg(u, 0, .08), 1 - seg(u, .9, 1)) : 0; e.f.style.opacity = eo(seg(u, .78, .95)); e.icw.style.transform = `scale(${(1 + .12 * Math.sin(Math.PI * seg(u, .78, 1))).toFixed(3)})`; } },
    lift: { a(u, e) { const h = u < .5 ? -eo(seg(u, 0, .5)) * 9 : -(1 - eio(seg(u, .5, .9))) * 9; e.icw.style.transform = `translateY(${h.toFixed(2)}px)`; e.f.style.opacity = seg(u, .45, .55); }, fx(s, e) { puff(e.fx, 0, 12, 4, 14, 12, 420, 0); } },
    shatter: { a(u, e) { e.o.style.opacity = u > 0 && u < .35 ? 0 : 1; e.f.style.opacity = u >= .35 ? 1 : u > .12 ? Math.floor(u * 30) % 2 : 0; }, fx(s, e) { blocks(e.fx, -12, -12, 24, 24, 4, 4, '#fff', 36, 420, 0, 0, 0); ghost(e.fx, e.f, null, [{ transform: 'translateX(-4px)', opacity: .6, easing: 'steps(1)' }, { transform: 'translateX(3px)', opacity: .4, easing: 'steps(1)' }, { transform: 'translateX(0)', opacity: 0 }], 240, 120); burst(e.fx, 0, 0, 6, 12, 26, 360, 40); } },
    mosh: { a(u, e) { e.f.style.opacity = seg(u, .1, .2); e.icw.style.transform = `translateY(${(u > 0 && u < .6 ? (hr(Math.floor(u * 20)) - .3) * 5 : 0).toFixed(1)}px)`; }, fx(s, e) { [3, 7, 12].forEach((dy, i) => ghost(e.fx, e.f, null, [{ transform: 'translateY(0)', opacity: .7 }, { transform: `translateY(${dy}px)`, opacity: 0 }], 300, i * 40, 'steps(3)')); ghost(e.fx, e.o, '#FF2020', [{ transform: 'translateX(-3px)', opacity: .8 }, { transform: 'translateX(-3px)', opacity: 0 }], 200, 0, 'steps(3)'); ghost(e.fx, e.o, '#00CFFF', [{ transform: 'translateX(3px)', opacity: .8 }, { transform: 'translateX(3px)', opacity: 0 }], 200, 20, 'steps(3)'); } },
    static: { a(u, e) { e.f.style.opacity = u <= 0 ? 0 : u < .5 ? (Math.floor(u * 24) % 3 ? .3 : 1) : 1; }, fx(s, e) { noise(e.fx, -18, -18, 36, 36, 22, 360, 0, ['#fff', '#FFFF00', '#8a8698']); } },
    crt: { a(u, e) { const sy = u < .35 ? 1 - .9 * eio(seg(u, 0, .35)) : .1 + .9 * back(seg(u, .35, 1)); e.icw.style.transform = `scaleY(${sy.toFixed(3)})`; e.f.style.opacity = u >= .35 ? 1 : 0; }, fx(s, e) { const t = s.ms * .3; sparkle(e.fx, 0, 0, 12, t - 40, 260); for (let i = 0; i < 6; i++) { const l = i % 2 === 0; streak(e.fx, l ? -40 : 30, -8 + i * 3, 14, i % 3 ? '#FFFF00' : '#fff', l ? 32 : -42, t * .9, t + i * 12); } } },
    overload: { a(u, e) { e.o.style.opacity = u > 0 && u < .4 ? 0 : 1; e.f.style.opacity = u >= .4 ? 1 : u > .15 ? Math.floor(u * 30) % 2 : 0; }, fx(s, e) { blocks(e.fx, -12, -12, 24, 24, 5, 5, '#fff', 46, 480, 0, 0, 0); burst(e.fx, 0, 0, 10, 14, 34, 420, 30, 1); shake(e.b, 4, 260, 0); ghost(e.fx, e.f, '#FF2020', [{ transform: 'translateX(-4px)', opacity: .9 }, { transform: 'translateX(-6px)', opacity: 0 }], 260, 60, 'steps(4)'); ghost(e.fx, e.f, '#00CFFF', [{ transform: 'translateX(4px)', opacity: .9 }, { transform: 'translateX(6px)', opacity: 0 }], 260, 90, 'steps(4)'); } },
    hyper: { a(u, e) { e.icw.style.transform = `scale(${(1 + .35 * Math.sin(Math.PI * eo(u))).toFixed(3)})`; e.f.style.opacity = seg(u, 0, .1); }, fx(s, e) { for (let i = 0; i < 10; i++) line(e.fx, 0, 0, Math.PI * 2 * i / 10 + Math.random() * .3, 8 + Math.random() * 8, 6, 34, i % 3 ? '#fff' : STREAK[i % 4], 320, 0, 1.5); } },
    boom: { a(u, e) { const d = Math.sin(Math.PI * seg(u, 0, .5)); e.icw.style.transform = `translateX(${(d * 7).toFixed(2)}px) scaleX(${(1 + d * .35).toFixed(3)})`; e.f.style.opacity = seg(u, .05, .2); }, fx(s, e) { ellipse(e.fx, 16, 0, '#FFFF00', 1.5, 3, 10, 18, 44, 340, 50); shake(e.b, 2.5, 200, 80); } },
    trail: { a(u, e) { e.icw.style.transform = `scale(${(1 + .12 * Math.sin(Math.PI * u)).toFixed(3)})`; e.f.style.opacity = seg(u, .2, .4); }, fx(s, e) { STREAK.forEach((c, i) => { const d = el(e.fx, 'sfx-pt', `left:-34px;top:-22px;width:6px;height:44px;border-radius:0;background:${c}`); play(d, [{ transform: `translateX(${i * 6}px) skewX(-32.6deg)`, opacity: 1 }, { transform: `translateX(${58 + i * 6}px) skewX(-32.6deg)`, opacity: 0 }], 320, 0, 'cubic-bezier(.2,.6,.4,1)'); }); } },
    sling: { a(u, e) { let tx, sx; if (u < .25) { const k = eo(seg(u, 0, .25)); tx = -5 * k; sx = 1 - .1 * k; } else { const k = seg(u, .25, 1); tx = -5 + 5 * back3(k); sx = .9 + .1 * eo(k) + .3 * Math.sin(Math.PI * seg(u, .25, .6)); } e.icw.style.transform = `translateX(${tx.toFixed(2)}px) scaleX(${sx.toFixed(3)})`; e.f.style.opacity = seg(u, .25, .35); }, fx(s, e) { const t = s.ms * .25; [.5, .25].forEach((op, i) => ghost(e.fx, e.f, null, [{ transform: 'translateX(-5px)', opacity: op }, { transform: 'translateX(-22px)', opacity: 0 }], 260, t + 40 * i, 'ease-out')); } },
    glitch: { a(u, e) { const f = Math.floor(u * 20); e.icw.style.transform = `translateX(${(u > 0 && u < 1 ? (hr(f) - .5) * 8 * (1 - u) : 0).toFixed(1)}px)`; e.f.style.opacity = u <= 0 ? 0 : u < .6 ? (f % 2 ? 1 : 0) : 1; }, fx(s, e) { ghost(e.fx, e.o, '#FF2020', [{ transform: 'translateX(-3px)', opacity: .8 }, { transform: 'translateX(-5px)', opacity: 0 }], 220, 0, 'steps(4)'); ghost(e.fx, e.o, '#00CFFF', [{ transform: 'translateX(3px)', opacity: .8 }, { transform: 'translateX(5px)', opacity: 0 }], 220, 30, 'steps(4)'); } },
    none: { a(u, e) { e.f.style.opacity = u > 0 ? 1 : 0; } }
  };

  /* driver (the reference's): p moves toward target over ms, a() draws each frame, fx fires once when turning on */
  function makeAnim(ms, apply, onOn, done, alive = () => true) {
    const s = { p: 0, target: 0, ms, raf: 0, last: 0 };
    s.step = now => { if (!alive()) { s.raf = 0; return; } const dt = Math.min(64, now - s.last); s.last = now; const d = s.target > s.p ? 1 : -1; s.p = cl(s.p + d * dt / s.ms); if ((d > 0 && s.p >= s.target) || (d < 0 && s.p <= s.target)) s.p = s.target; apply(s.p, s); if (s.p !== s.target) s.raf = requestAnimationFrame(s.step); else { s.raf = 0; done(s); } };
    s.set = (v, fire = true) => { if (s.target === v) { if (!s.raf) done(s); return; } s.target = v; if (v && fire && onOn) onOn(s); if (!s.raf) { s.last = performance.now() - 16; s.step(performance.now()); } };
    s.snap = v => { cancelAnimationFrame(s.raf); s.raf = 0; s.p = s.target = v; apply(v, s); };
    return s;
  }

  const prefs = Object.assign({}, DEFAULTS);
  const activeEffects = new Set();
  function ownEffect(btn, layer, s) {
    s.dispose = () => {
      clearTimeout(s.safety); cancelAnimationFrame(s.anim?.raf); s.mo?.disconnect();
      for (const animation of layer.getAnimations?.({ subtree: true }) || []) animation.cancel();
      layer.remove(); activeEffects.delete(s);
      if (btn._sfx === s) {
        btn.classList.remove('sfx-busy'); btn._sfx = null;
        if (btn.dataset.sfxw) { btn.style.width = ''; delete btn.dataset.sfxw; }
      }
    };
    activeEffects.add(s);
    return () => { if (btn.isConnected && !document.hidden && !btn.closest('[hidden]')) return true; s.dispose(); return false; };
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const s of [...activeEffects]) s.dispose(); });
  still.addEventListener?.('change', () => { if (still.matches) for (const s of [...activeEffects]) s.dispose(); });
  const styleOf = k => still.matches ? 'none' : (prefs[k] || DEFAULTS[k]);
  const CHECK = '<svg class="sfx-ck" viewBox="-1.5 -1.5 18 14"><path d="M0 6l5 5 10-11" pathLength="1" fill="none" stroke="#FFFF00" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1"/></svg>';

  // Subscribe: an overlay laid over the button (a sibling, so the button's own label and state are untouched) plays the
  // change; it follows the button if the page moves, and leaves once the button shows the state the animation ended on.
  function subAnim(btn, on, pt) {
    const id = styleOf('sub');
    let s = btn._sfx;
    if (s) { s.want = on; s.anim.set(on ? 1 : 0, on); return; }
    if (id === 'none' || !btn.parentElement) return;
    const cs = getComputedStyle(btn), bw = parseFloat(cs.borderLeftWidth) || 0;
    // the button may change width when its label changes: hold it at the wider of the two while the overlay is up
    const wasOn = btn.classList.contains('on'), txt = btn.textContent, w0 = btn.offsetWidth;
    btn.classList.toggle('on', !wasOn); btn.textContent = wasOn ? 'Subscribe' : 'Subscribed';
    const w1 = btn.offsetWidth; btn.classList.toggle('on', wasOn); btn.textContent = txt;
    if (!btn.style.width && Math.abs(w1 - w0) > .5) { btn.style.width = Math.max(w0, w1) + 'px'; btn.dataset.sfxw = '1'; }
    const W = btn.clientWidth, H = btn.clientHeight;
    // the outer yellow ring is a box-shadow: 2.5 px of dark, then 1.3 px of yellow, outside the button's border
    const IN = bw + 2.5;
    const ov = document.createElement('span');
    ov.className = 'sfx-sub'; ov.setAttribute('aria-hidden', 'true');
    ov.style.cssText = `width:${btn.offsetWidth}px;height:${btn.offsetHeight}px;font:${cs.font};letter-spacing:${cs.letterSpacing}`;
    const r = H / 2, w2 = W + 2 * IN + 1.3, h2 = H + 2 * IN + 1.3, rr = h2 / 2, x0 = -.65, f2 = n => n.toFixed(2);
    ov.innerHTML = `<span class="sfx-inner${id === 'flip' ? ' sfx-p3d' : ''}" style="left:${bw}px;top:${bw}px;width:${W}px;height:${H}px;border-radius:${r}px"><span class="sfx-face sfx-dk"><span class="sfx-grp">${CHECK}<span>Subscribed</span></span></span><span class="sfx-face sfx-yl"><span>Subscribe</span></span><span class="sfx-bands" style="width:${96 * H / 39}px;top:${-12 * H / 39}px;bottom:${-12 * H / 39}px"><i style="background:#FF2020"></i><i style="background:#FFD500"></i><i style="background:#00D975"></i><i style="background:#00CFFF"></i></span><span class="sfx-clip"></span></span>`
      + `<span class="sfx-frame" style="left:${bw - IN}px;top:${bw - IN}px;width:${W + 2 * IN}px;height:${H + 2 * IN}px"><span class="sfx-ring"></span><span class="sfx-ring"></span><span class="sfx-sat" style="offset-path:path('M${f2(x0 + w2 / 2)} ${x0} H${f2(x0 + w2 - rr)} A${f2(rr)} ${f2(rr)} 0 0 1 ${f2(x0 + w2 - rr)} ${f2(x0 + h2)} H${f2(x0 + rr)} A${f2(rr)} ${f2(rr)} 0 0 1 ${f2(x0 + rr)} ${x0} Z')"></span><span class="sfx-fx"></span></span>`;
    btn.after(ov); btn.classList.add('sfx-busy');
    // centred on the button and scaled with it, so the press-in (scale .96 while held) carries the overlay along
    const place = () => {
      const a = btn.getBoundingClientRect(), k = a.width / (btn.offsetWidth || 1);
      if (Math.abs((parseFloat(ov.style.scale) || 1) - k) > .002) ov.style.scale = k.toFixed(4);
      const b = ov.getBoundingClientRect(), dx = (a.left + a.right - b.left - b.right) / 2, dy = (a.top + a.bottom - b.top - b.bottom) / 2;
      if (Math.abs(dx) > .2 || Math.abs(dy) > .2) { ov.style.left = (parseFloat(ov.style.left) || 0) + dx + 'px'; ov.style.top = (parseFloat(ov.style.top) || 0) + dy + 'px'; }
    };
    place();
    const q = c => ov.querySelector(c);
    const e = { W, H, IN, yl: q('.sfx-yl'), ylt: q('.sfx-yl span'), dk: q('.sfx-dk'), grp: q('.sfx-grp'), ck: q('.sfx-ck path'), clip: q('.sfx-clip'), bands: q('.sfx-bands'), rings: ov.querySelectorAll('.sfx-ring'), fx: q('.sfx-fx'), sat: q('.sfx-sat'), sb: [btn, ov] };
    geo(e);
    const [ms] = MS[id] || MS.overload, map = SUB[id] || SUB.overload;
    s = btn._sfx = { want: on, ov };
    const alive = ownEffect(btn, ov, s);
    const finish = () => {
      // done when the button really shows the state the overlay ended on (the tap's click lands after touch-down)
      if (btn._sfx !== s || s.anim.raf || btn.classList.contains('on') !== !!s.want) return;
      s.dispose();
    };
    s.anim = makeAnim(ms, (u, st) => { place(); map.a(u, e, st); }, st => map.fx && map.fx(st, e), finish, alive);
    s.anim.ox = pt ? Math.min(W, Math.max(0, pt[0])) : W / 2; s.anim.oy = pt ? Math.min(H, Math.max(0, pt[1])) : H / 2;
    s.mo = new MutationObserver(finish); s.mo.observe(btn, { attributes: true, attributeFilter: ['class'] });
    s.safety = setTimeout(() => { s.want = btn.classList.contains('on'); s.anim.snap(s.want ? 1 : 0); finish(); }, 4000);
    s.anim.snap(wasOn ? 1 : 0);
    s.anim.set(on ? 1 : 0, on);
  }

  // Like, Dislike, Save: the glyph is copied twice into a wrapper over the real one (outline and yellow fill) for the
  // change; the real glyph is hidden meanwhile and shows its real state again afterwards.
  function iconAnim(btn, on, kind) {
    const id = styleOf(kind === 'save' ? 'save' : 'like');
    if (id === 'none') return;
    let s = btn._sfx;
    if (s) { s.want = on; s.anim.set(on ? 1 : 0, on); return; }
    const real = btn.querySelector(':scope > svg');
    if (!real) return;
    const S = real.getBoundingClientRect().width || 24;
    const w = document.createElement('span');
    w.className = 'sfx-icw'; w.setAttribute('aria-hidden', 'true');
    w.style.cssText = `width:${S}px;height:${S}px;margin:${-S / 2}px 0 0 ${-S / 2}px`;
    const o = real.cloneNode(true), f = real.cloneNode(true);
    o.setAttribute('class', 'sfx-o'); f.setAttribute('class', 'sfx-f');
    o.style.cssText = 'fill:none'; f.style.cssText = 'fill:#FFFF00;stroke:#FFFF00;opacity:0';
    w.append(o, f);
    const sat = document.createElement('span'); sat.className = 'sfx-osat'; const fx = document.createElement('span'); fx.className = 'sfx-ifx';
    w.append(sat, fx);
    btn.appendChild(w); btn.classList.add('sfx-busy');
    const e = { b: btn, o, f, icw: w, fx, sat, S };
    const [, ims] = MS[id] || MS.overload, map = ICN[id] || ICN.overload;
    s = btn._sfx = { want: on };
    const alive = ownEffect(btn, w, s);
    const finish = () => {
      if (btn._sfx !== s || s.anim.raf || btn.classList.contains('on') !== !!s.want) return;
      s.dispose();
    };
    s.anim = makeAnim(ims, u => map.a(u, e), st => map.fx && map.fx(Object.assign(st, { ms: ims }), e), finish, alive);
    s.mo = new MutationObserver(finish); s.mo.observe(btn, { attributes: true, attributeFilter: ['class'] });
    s.safety = setTimeout(() => { s.want = btn.classList.contains('on'); s.anim.snap(s.want ? 1 : 0); finish(); }, 4000);
    s.anim.snap(btn.classList.contains('on') ? 1 : 0);
    s.anim.set(on ? 1 : 0, on);
  }

  // Touch-down starts the change the tap will make; if the touch turns into a scroll (pointercancel) or slides off, it
  // plays back. Unsubscribing asks first, so that one plays when the button actually changes (SFX.subChanged).
  let pressed = null;
  document.addEventListener('pointerdown', ev => {
    if (ev.button > 0 || !window.VIDEO_ONLY) return;
    const sub = ev.target.closest('.wsub[data-vsub], .ch-sub[data-vsub]');
    if (sub && !sub.classList.contains('on') && !/Subscribed/.test(sub.textContent)) {
      const r = sub.getBoundingClientRect(), bw = parseFloat(getComputedStyle(sub).borderLeftWidth) || 0;
      subAnim(sub, true, [ev.clientX - r.left - bw, ev.clientY - r.top - bw]);
      pressed = { el: sub, kind: 'sub', was: false };
      return;
    }
    const ic = ev.target.closest('.watch .wicons [data-vaction="like"], .watch .wicons [data-vaction="dislike"], .watch .wicons [data-vaction="save"]');
    if (ic) {
      const kind = ic.dataset.vaction;
      if (kind !== 'save' && !SFX.signedIn) return;   // signed out, the tap asks to sign in and nothing changes
      const was = ic.classList.contains('on');
      iconAnim(ic, !was, kind);
      // liking a disliked video (or the reverse) takes the other one off: it plays the lighter version
      if (!was && kind !== 'save') { const other = ic.parentElement.querySelector(`[data-vaction="${kind === 'like' ? 'dislike' : 'like'}"]`); if (other && other.classList.contains('on')) iconAnim(other, false, kind); }
      pressed = { el: ic, kind, was };
    }
  }, true);
  const undo = () => {
    const p = pressed; pressed = null;
    if (!p || !p.el._sfx) return;
    if (p.kind === 'sub') subAnim(p.el, p.was); else iconAnim(p.el, p.was, p.kind);
    const other = p.kind !== 'sub' && p.kind !== 'save' && p.el.parentElement.querySelector(`[data-vaction="${p.kind === 'like' ? 'dislike' : 'like'}"]`);
    if (other && other._sfx) iconAnim(other, other.classList.contains('on'), p.kind);
  };
  document.addEventListener('pointercancel', undo, true);
  document.addEventListener('click', () => { pressed = null; }, true);
  document.addEventListener('pointerup', ev => { if (pressed && !pressed.el.contains(document.elementFromPoint(ev.clientX, ev.clientY))) setTimeout(() => { if (pressed) undo(); }, 0); }, true);

  window.SFX = {
    DEFAULTS, prefs, signedIn: false,
    // 3.19: the screen changed (a page opened or closed, a tab, full screen): effects still running end at once. They
    // used to finish where the button had been, a ghost hovering for half a second over the next screen.
    clearAll() { for (const s of [...activeEffects]) s.dispose(); },
    styleOf,
    set(p) {
      Object.keys(DEFAULTS).forEach(k => { prefs[k] = (p && typeof p[k] === 'string') ? p[k] : DEFAULTS[k]; });
      // 3.0: the player draws its own controls, so it gets the player choices (Orbit/PlayerFX.swift; Reduce Motion is read there)
      if (typeof NATIVE !== 'undefined' && NATIVE) { const pl = {}; ['pn', 'pp', 'auto', 'cc', 'fs', 'seek', 'spd', 'sb', 'buf'].forEach(k => { pl[k] = prefs[k]; }); send('playerFx', { prefs: pl }); }
    },
    // a Subscribe button changed (toggleSub): animate it if the change didn't start from a touch (unsubscribing, or undoing a failure)
    subChanged(btn, on) { if (btn && btn._sfx) { btn._sfx.want = on; btn._sfx.anim.set(on ? 1 : 0, on); } else if (btn && btn.isConnected && !on) subAnim(btn, false); },
    subAnim, iconAnim
  };
  if (typeof call === 'function') call('vFx').then(p => SFX.set(p)).catch(() => {});
})();
