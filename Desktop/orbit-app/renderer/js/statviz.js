'use strict';
// Figures for the Stats page (views/stats.js), drawn as SVG from your data and styled by CSS variables (.viz-* in
// style.css) so they match the app: your top artists in orbit around you, a listening clock, light-trail wave lines
// and an audio waveform. Hover anything for a readout; artists in the orbit open their page when clicked.

// One hover readout for everything with data-tip (the attribute holds escaped HTML).
const vizTip = (() => {
  const tip = document.createElement('div');
  tip.className = 'viz-tip'; tip.hidden = true;
  document.body.append(tip);
  return {
    show(html, x, y) {
      tip.innerHTML = html; tip.hidden = false;
      const r = tip.getBoundingClientRect();
      tip.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, x + 16))}px`;
      tip.style.top = `${Math.max(8, y - r.height - 14)}px`;
    },
    hide() { tip.hidden = true; },
  };
})();
document.addEventListener('mousemove', e => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (t && main.contains(t)) vizTip.show(t.dataset.tip, e.clientX, e.clientY);
  else if (!(e.target.closest && e.target.closest('.viz-hover'))) vizTip.hide();
});
const tipAttr = html => `data-tip="${esc(html)}"`;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Your orbit: the top artists circle you, closer and bigger the more you play them. Hover pauses the motion.
function vizOrbit(el, artists, onPick) {
  const list = artists.slice(0, 9);
  if (!list.length) { el.innerHTML = ''; return; }
  const W = 720, H = 350, cx = W / 2, cy = 172, tilt = 0.36, max = Math.max(...list.map(a => a.plays), 1);
  const rings = [{ r: 130, speed: 0.16 }, { r: 222, speed: 0.1 }, { r: 318, speed: 0.065 }];
  const ringOf = i => (i < 2 ? 0 : i < 5 ? 1 : 2);
  const perRing = [2, 3, 4];
  const total = list.reduce((s, a) => s + a.plays, 0);
  const planets = list.map((a, i) => {
    const ring = ringOf(i), slot = i - [0, 2, 5][ring];
    return { a, i, ring, angle: (slot / perRing[ring]) * Math.PI * 2 + ring * 0.9, size: 14 + 26 * Math.sqrt(a.plays / max) };
  });
  el.innerHTML = `<svg class="viz viz-orbit" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your top artists, in orbit around you">
    <defs>
      <radialGradient id="vo-core"><stop offset="0" style="stop-color:var(--accent);stop-opacity:1"/><stop offset=".55" style="stop-color:var(--accent);stop-opacity:.35"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></radialGradient>
      <clipPath id="vo-round" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>
      <filter id="vo-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    ${rings.map(g => `<ellipse class="vo-ring" cx="${cx}" cy="${cy}" rx="${g.r}" ry="${g.r * tilt}"/>`).join('')}
    <circle cx="${cx}" cy="${cy}" r="78" fill="url(#vo-core)" class="vo-pulse"/>
    <circle cx="${cx}" cy="${cy}" r="26" class="vo-core"/>
    <text x="${cx}" y="${cy + 5}" class="vo-you">YOU</text>
    <g class="vo-planets">${planets.map(p => `<g class="vo-planet" data-i="${p.i}" ${tipAttr(`<b>#${p.i + 1} ${esc(p.a.name)}</b><span>${plural(p.a.plays, 'play')} · ${Math.round(p.a.plays / total * 100)}% of your top ${list.length} · ${fmtDuration(p.a.ms)}</span>`)}>
      <circle class="vo-halo" r="${p.size + 7}" filter="url(#vo-glow)"/>
      ${safeImg(p.a.art) ? `<image href="${esc(safeImg(p.a.art))}" x="${-p.size}" y="${-p.size}" width="${p.size * 2}" height="${p.size * 2}" clip-path="url(#vo-round)" preserveAspectRatio="xMidYMid slice"/>` : `<circle r="${p.size}" class="vo-blank"/>`}
      <circle class="vo-rim" r="${p.size}"/>
      <text class="vo-name" y="${p.size + 16}">${esc(p.a.name)}</text></g>`).join('')}</g>
  </svg>`;
  const svg = el.querySelector('svg'), layer = svg.querySelector('.vo-planets');
  const nodes = [...layer.children];
  let paused = false, last = performance.now();
  svg.addEventListener('mouseover', e => { paused = !!e.target.closest('.vo-planet'); });
  svg.addEventListener('mouseleave', () => { paused = false; });
  layer.addEventListener('click', e => { const g = e.target.closest('.vo-planet'); if (g) onPick(+g.dataset.i); });
  const place = () => {
    planets.forEach((p, k) => {
      const r = rings[p.ring].r, x = cx + r * Math.cos(p.angle), y = cy + r * tilt * Math.sin(p.angle);
      const depth = 0.78 + 0.3 * (Math.sin(p.angle) + 1) / 2;   // nearer (lower) planets look bigger
      nodes[k].setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${depth.toFixed(3)})`);
      nodes[k].style.opacity = (0.55 + 0.45 * (Math.sin(p.angle) + 1) / 2).toFixed(2);
      nodes[k].classList.toggle('far', Math.sin(p.angle) < -0.35);   // names of planets behind the core fade, so the nearer ones stay readable
    });
    [...nodes].sort((a, b) => Math.sin(planets[+a.dataset.i].angle) - Math.sin(planets[+b.dataset.i].angle)).forEach(n => layer.append(n));
  };
  place();
  if (calm()) return;
  const step = now => {
    if (!el.isConnected) return;   // the page changed: stop
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused) planets.forEach(p => { p.angle += rings[p.ring].speed * dt; });
    place();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- Listening clock: 24 wedges around a dial, longer when you listen more at that hour.
function vizClock(el, byHour, label) {
  const S = 320, c = S / 2, r0 = 58, r1 = 142, max = Math.max(...byHour, 1), peak = byHour.indexOf(max);
  const pt = (r, a) => `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
  const wedge = (h, n) => {
    const a0 = (h / 24) * Math.PI * 2 - Math.PI / 2 + 0.012, a1 = ((h + 1) / 24) * Math.PI * 2 - Math.PI / 2 - 0.012;
    const rr = r0 + 4 + (r1 - r0 - 4) * (n / max);
    return `<path class="vc-wedge ${h === peak ? 'peak' : ''} ${n ? '' : 'none'}" style="--d:${h * 22}ms" d="M ${pt(r0, a0)} L ${pt(rr, a0)} A ${rr} ${rr} 0 0 1 ${pt(rr, a1)} L ${pt(r0, a1)} A ${r0} ${r0} 0 0 0 ${pt(r0, a0)} Z" ${tipAttr(`<b>${label(h)}</b><span>${plural(n, 'play')}</span>`)}/>`;
  };
  const tick = h => { const a = (h / 24) * Math.PI * 2 - Math.PI / 2; return `<text class="vc-label" x="${c + (r1 + 14) * Math.cos(a)}" y="${c + (r1 + 14) * Math.sin(a) + 4}">${label(h)}</text>`; };
  el.innerHTML = `<svg class="viz viz-clock" viewBox="-14 -14 ${S + 28} ${S + 28}" role="img" aria-label="Plays by hour of the day">
    <circle cx="${c}" cy="${c}" r="${r1}" class="vc-guide"/><circle cx="${c}" cy="${c}" r="${(r0 + r1) / 2}" class="vc-guide"/>
    ${byHour.map((n, h) => wedge(h, n)).join('')}
    <circle cx="${c}" cy="${c}" r="${r0 - 6}" class="vc-face"/>
    <text x="${c}" y="${c - 2}" class="vc-big">${label(peak)}</text><text x="${c}" y="${c + 18}" class="vc-small">PEAK HOUR</text>
    ${[0, 6, 12, 18].map(tick).join('')}
  </svg>`;
}

// ---- Light-trail wave: a glowing line with fading echoes (the Stage's look). Hover for each point.
// points: [{ v, tip }]
function vizWave(el, points, aria) {
  const n = points.length;
  if (n < 2) { el.innerHTML = ''; return; }
  const W = 640, H = 200, pad = 14, max = Math.max(...points.map(p => p.v), 1);
  const X = i => pad + i * (W - pad * 2) / (n - 1), Y = v => H - pad - (v / max) * (H - pad * 2 - 12);
  const pts = points.map((p, i) => [X(i), Y(p.v)]);
  const curve = (dy = 0) => pts.reduce((d, [x, y], i) => {
    if (!i) return `M ${x} ${y + dy}`;
    const [x0, y0] = pts[i - 1], [xp, yp] = pts[i - 2] || pts[i - 1], [xn, yn] = pts[i + 1] || [x, y];
    const c1 = [x0 + (x - xp) / 6, y0 + (y - yp) / 6 + dy], c2 = [x - (xn - x0) / 6, y - (yn - y0) / 6 + dy];
    return `${d} C ${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${x.toFixed(1)} ${(y + dy).toFixed(1)}`;
  }, '');
  const line = curve();
  el.innerHTML = `<svg class="viz viz-wave viz-hover" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(aria)}">
    <defs>
      <linearGradient id="vw-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.32"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient>
      <filter id="vw-glow" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="5"/></filter>
    </defs>
    <path d="${line} L ${X(n - 1)} ${H} L ${X(0)} ${H} Z" fill="url(#vw-fill)"/>
    ${[18, 12, 6].map((dy, k) => `<path d="${curve(dy)}" class="vw-echo" style="opacity:${0.12 + k * 0.1}"/>`).join('')}
    <path d="${line}" class="vw-glow" filter="url(#vw-glow)"/>
    <path d="${line}" class="vw-line"/>
    <line class="vw-cross" y1="0" y2="${H}" style="display:none"/><circle class="vw-dot" r="5" style="display:none"/>
  </svg>`;
  // (SVG elements ignore the hidden attribute, so the marker is shown and hidden with display.)
  const svg = el.querySelector('svg'), cross = svg.querySelector('.vw-cross'), dot = svg.querySelector('.vw-dot');
  const marker = on => { cross.style.display = dot.style.display = on ? '' : 'none'; };
  svg.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((x - pad) / ((W - pad * 2) / (n - 1)))));
    cross.setAttribute('x1', pts[i][0]); cross.setAttribute('x2', pts[i][0]);
    dot.setAttribute('cx', pts[i][0]); dot.setAttribute('cy', pts[i][1]); marker(true);
    vizTip.show(points[i].tip, e.clientX, e.clientY);
  });
  svg.addEventListener('mouseleave', () => { marker(false); vizTip.hide(); });
}

// ---- Waveform: one mirrored bar per day, like a track's waveform; today is the playhead.
// days: [{ v, tip }]
function vizWaveform(el, days, aria) {
  const max = Math.max(...days.map(d => d.v), 1);
  el.innerHTML = `<div class="viz-waveform" role="img" aria-label="${esc(aria)}">${days.map((d, i) => `<i style="--h:${d.v ? Math.max(6, d.v / max * 100) : 3}%;--d:${i * 8}ms" class="${d.v ? '' : 'none'} ${i === days.length - 1 ? 'today' : ''}" ${tipAttr(d.tip)}></i>`).join('')}</div>`;
}
