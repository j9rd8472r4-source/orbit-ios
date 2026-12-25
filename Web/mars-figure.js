/* Orbit 5.0: MARS's body (Web/mars.js draws him with it). Four flush beams of one metal on one continuous joint at
   their exact vertical middle; design v1 (Twin, scanning bands). render(st, t) returns an SVG string: st.arms swings
   the outer beams forward and back on the middle hinge, drawn as real 3D boxes. (The design rounds' other builds stay
   in the table; the app only uses v1.) */
'use strict';
(function () {
  const PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs;
  const f1 = v => Math.round(v * 10) / 10;
  const BR = { M: [1, 3, 4], A: [1], R: [1, 2, 3, 5], S: [2, 3, 4] };
  const nz = (i, t) => 0.5 + 0.5 * sin(i * 1.7 + t * 9) * sin(i * 0.63 + t * 5.3 + 1.1);
  const hx = h => { const v = parseInt(h.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
  const shade = (h, k) => { const [r, g, b] = hx(h); const c = x => Math.max(0, Math.min(255, Math.round(k >= 1 ? x + (255 - x) * (k - 1) : x * k))); return `rgb(${c(r)},${c(g)},${c(b)})`; };

  const FIN = {
    inked: { name: 'Inked', fills: ['#b9b7b2', '#b9b7b2', '#b9b7b2', '#b9b7b2'], ln: '#0b0b0c', lw: 3.4, fw: 1.1, fn: 'rgba(0,0,0,.36)', band: '#1b1a1d', gold: '#c58a32', grain: true, hi: 0.32, sideK: 0.7, capK: 1.18 },
    riot: { name: 'Riot', fills: ['#e2ded6', '#b6b2aa', '#a19d95', '#ccc8c0'], ln: '#0d0c11', lw: 3.8, fw: 1.2, fn: 'rgba(13,12,17,.42)', band: '#0d0c11', gold: '#e3a43a', halftone: true, drop: true, hi: 0.4, sideK: 0.64, capK: 1.2, tape: true },
    lit: { name: 'Lit', fills: ['#cfd0d3', '#a4a6ab', '#93959a', '#b8babf'], ln: '#17171c', lw: 2, fw: 0.8, fn: 'rgba(0,0,0,.22)', band: '#141418', gold: '#e0ad5a', smooth: true, glow: true, hi: 0.5, sideK: 0.62, capK: 1.15 },
  };


  // six body designs, all Inked, all four flush beams on one joint at .5. deco fractions are of L from the top.
  // six builds: proportions (ratio = beam length / width) and where his screens are, how big, and what they're for.
  // screens: b = first..last beam it spans (inner pair always moves together, so a screen may span them), u = top..bottom (fraction of L)
  // one metal for every beam (Nozza: same metal, no shades or tints). Detail is cut into it: seams, ribs, black bands, the joint.
  // one metal, sharp corners, flush. The black bands are screens too (Nozza): band screens run the full beam width, no bezel.
  const outer = { strips: 4, seams: [.06, .3, .7, .94], ribs: [[.2, .25], [.76, .81]] }, outer2 = { strips: 3, seams: [.1, .34, .66, .9], ribs: [[.27, .32], [.84, .88]] };
  const T = (r, b1, b2, s, o1, o2) => ({ ratio: r, deco: [o1 || outer, b1, b2, o2 || outer2], screens: s });
  // the two top screens are the interface. Lower bands are decoration only (deco: 1), switched off (off: 1), or absent.
  const G = (u, x) => ({ b: [1, 1], u, k: 'g', ...(x || {}) }), B = (u, x) => ({ b: [2, 2], u, k: 'b', ...(x || {}) });
  const band = (b, u, k, x) => ({ b, u, k, band: 1, deco: 1, ...(x || {}) });
  const oB = { strips: 4, seams: [.06, .3, .94], ribs: [[.2, .25], [.8, .85]] }, oB2 = { strips: 3, seams: [.1, .34, .9], ribs: [[.27, .32], [.84, .88]] };
  const DES = {
    v1: T(7.1, { seams: [.04], label: .79 }, { seams: [.04, .95] }, [G([.12, .44]), B([.1, .46]), band([1, 1], [.85, .91], 'dscan'), band([2, 2], [.62, .7], 'dvu')]),
    v2: T(5.8, { seams: [.04], label: .8 }, { seams: [.04, .95] }, [G([.11, .45]), B([.11, .45]), band([1, 1], [.86, .92], 'doff', { off: 1 }), band([2, 2], [.62, .7], 'doff', { off: 1 })]),
    v3: T(7.1, { seams: [.03], label: .8 }, { seams: [.03, .95] }, [G([.05, .46]), B([.05, .46])]),
    v4: T(5.8, { seams: [.04], label: .78 }, { seams: [.04, .95] }, [G([.07, .38]), B([.17, .46]), band([1, 1], [.84, .9], 'dwave'), band([2, 2], [.6, .68], 'dwave')], oB, oB2),
    v5: T(6.4, { seams: [.03], label: .8 }, { seams: [.03, .95] }, [G([.09, .45], { ins: .05 }), B([.09, .45], { ins: .05 }), band([1, 2], [.86, .9], 'dvu')]),
    v6: T(5.8, { seams: [.04], label: .8 }, { seams: [.04, .95] }, [G([.1, .45], { insR: 0 }), B([.1, .45], { insL: 0 }), band([1, 2], [.62, .67], 'doff', { off: 1 })], oB, oB2),
  };

  // what's on each beam, in fractions of L from the top. The joint is always at .5 (his exact middle).
  const DECO = [
    { strips: 4, seams: [.06, .3, .7, .94], ribs: [[.2, .25], [.76, .81]] },
    { strips: 0, seams: [.04], screen: [.12, .44, 'g'], plate: [.56, .78], label: .76, bands: [[.84, .91]] },
    { strips: 0, seams: [.07], screen: [.1, .46, 'b'], bands: [[.62, .7]], seams2: [.95] },
    { strips: 3, seams: [.1, .34, .66, .9], ribs: [[.27, .32], [.84, .88]] },
  ];

  function braille(word, s) {
    const out = [];
    [...word].forEach((ch, i) => (BR[ch] || []).forEach(d => out.push([i * s * 2.7 + (d > 3 ? s : 0), ((d - 1) % 3) * s])));
    return out;
  }

  function glass(kind, x, y, w, h, t, amp, drawContent) {
    let s = `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="#07090a"/>`;
    if (!drawContent) return s;
    if (kind === 'g') {
      const n = Math.max(5, Math.floor(h / 6)), cx = x + w / 2;
      for (let i = 0; i < n; i++) {
        const yy = y + 5 + i * (h - 10) / (n - 1), l = (0.08 + amp * nz(i, t)) * (w - 10);
        s += `<line x1="${f1(cx - l / 2)}" y1="${f1(yy)}" x2="${f1(cx + l / 2)}" y2="${f1(yy)}" stroke="#7fe35a" stroke-width="${f1(Math.max(1.2, h / 70))}" stroke-linecap="round"/>`;
      }
    } else {
      const cols = 3, cw = (w - 10) / cols, n = Math.max(6, Math.floor(h / 5));
      for (let c = 0; c < cols; c++) {
        const lvl = 0.25 + amp * nz(c + 7, t * .8), x0 = x + 5 + c * cw;
        for (let i = 0; i < n; i++) {
          const on = (n - i) / n < lvl + .1, yy = y + 5 + i * (h - 10) / (n - 1);
          s += `<line x1="${f1(x0 + 2)}" y1="${f1(yy)}" x2="${f1(x0 + cw - 3)}" y2="${f1(yy)}" stroke="#4fb4ff" stroke-width="${f1(Math.max(1.1, h / 80))}" opacity="${on ? 1 : .15}"/>`;
        }
      }
    }
    return s;
  }

  // one beam: centre (x,y) = its joint point, angle a (deg, about the joint), front width w, depth vector D
  function beam(b, F, t, o) {
    const r = b.a * PI / 180, c = cos(r), s = sin(r), w = b.w, L = b.L, D = b.D;
    const P = (lx, ly) => [b.x + lx * c - ly * s, b.y + lx * s + ly * c];
    const add = q => [q[0] + D[0], q[1] + D[1]];
    const pt = q => `${f1(q[0])},${f1(q[1])}`;
    const fill = F.fills[b.i], side = shade(fill, F.sideK), cap = shade(fill, F.capK);
    const dd0 = b.deco || DECO[b.i];
    const d = b.side ? { strips: 2, seams: [.08, .92], ribs: dd0.ribs, bands: (dd0.bands || []).concat(dd0.sb || []), rust: dd0.rust, hazard: dd0.hazard, dust: dd0.dust } : dd0;
    let out = '';
    const edges = [
      { a: [w / 2, -L / 2], b: [w / 2, L / 2], n: [c, s], long: 1 },
      { a: [-w / 2, -L / 2], b: [-w / 2, L / 2], n: [-c, -s], long: 1 },
      { a: [-w / 2, -L / 2], b: [w / 2, -L / 2], n: [s, -c], long: 0 },
      { a: [-w / 2, L / 2], b: [w / 2, L / 2], n: [-s, c], long: 0 },
    ];
    // ARMS (round 19): an outer beam swinging toward you / away on the middle hinge, drawn as a real 3D box in the same
    // oblique projection (depth unit u = D / dd). sw > 0: the bottom end swings toward you.
    if (b.sw) {
      const dd = -D[0] / .55, ux = D[0] / dd, uy = D[1] / dd, th = -b.sw * PI / 180, cs = cos(th), sn = sin(th);
      const KX = .14, KY = .42, Pp = (lx, ly, lz) => { const z = lz, Y = ly * cs - z * sn, Zl = ly * sn, Z = z * cs; return [b.x + lx + Z * ux + Zl * ux * KX, b.y + Y + Z * uy + Zl * uy * KY]; };
      const rn = (nx, ny, nz) => [nx, ny * cs - nz * sn, ny * sn + nz * cs], vis = n => -n[0] * ux - n[1] * uy + n[2] < -1e-6;
      const W2 = w / 2, L2 = L / 2;
      const faces = [
        { n: [-1, 0, 0], c: [[-W2, -L2, 0], [-W2, L2, 0], [-W2, L2, dd], [-W2, -L2, dd]], f: side, sideFace: 1 },
        { n: [1, 0, 0], c: [[W2, -L2, 0], [W2, L2, 0], [W2, L2, dd], [W2, -L2, dd]], f: side, sideFace: 1 },
        { n: [0, -1, 0], c: [[-W2, -L2, 0], [W2, -L2, 0], [W2, -L2, dd], [-W2, -L2, dd]], f: cap },
        { n: [0, 1, 0], c: [[-W2, L2, 0], [W2, L2, 0], [W2, L2, dd], [-W2, L2, dd]], f: cap },
        { n: [0, 0, 1], c: [[-W2, -L2, dd], [W2, -L2, dd], [W2, L2, dd], [-W2, L2, dd]], f: shade(fill, .8) },
      ];
      for (const fc of faces) { if (!vis(rn(...fc.n)) || (fc.sideFace && b.hideSide && fc.n[0] < 0 && b.i !== 0)) continue;
        const pts = fc.c.map(q => Pp(...q).map(f1).join(',')).join(' ');
        out += `<polygon points="${pts}" fill="${fc.f}" stroke="${F.ln}" stroke-width="${f1(F.lw * .75)}" stroke-linejoin="miter"/>`;
        if (fc.sideFace || fc.n[2]) out += `<polygon points="${pts}" fill="url(#ss)"/>`;
        if (fc.sideFace && fc.n[0] < 0) { const q = Pp(-W2, 0, dd / 2), R = dd * .34 * Math.hypot(ux, uy); out += `<circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(R)}" fill="${shade(fill, .9)}" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.6)}"/>`; } }
      b.mtx = [1, 0, ux * sn * KX, cs + uy * sn * KY, b.x, b.y];
      b.frontVis = vis(rn(0, 0, -1));
    }
    if (!b.sw) for (const e of edges) {
      if (e.n[0] * D[0] + e.n[1] * D[1] <= 0.01) continue;
      if (e.long && b.hideSide) continue;
      const A = P(...e.a), B = P(...e.b);
      out += `<polygon points="${pt(A)} ${pt(B)} ${pt(add(B))} ${pt(add(A))}" fill="${e.long ? side : cap}" stroke="${F.ln}" stroke-width="${f1(F.lw * .75)}" stroke-linejoin="miter"/>`;
      if (e.long) out += `<polygon points="${pt(A)} ${pt(B)} ${pt(add(B))} ${pt(add(A))}" fill="url(#ss)"/>`;
      if (F.halftone && e.long) out += `<polygon points="${pt(A)} ${pt(B)} ${pt(add(B))} ${pt(add(A))}" fill="url(#ht)" opacity=".5"/>`;
      const lerp = (u, v) => [A[0] + (B[0] - A[0]) * u + D[0] * v, A[1] + (B[1] - A[1]) * u + D[1] * v];
      if (e.long) {
        for (const [u0, u1] of (d.bands || []).concat(b.side ? [] : (d.sb || []))) out += `<polygon points="${pt(lerp(u0, 0))} ${pt(lerp(u1, 0))} ${pt(lerp(u1, 1))} ${pt(lerp(u0, 1))}" fill="${F.band}"/>`;
        for (const [u0, u1] of (d.ribs || [])) for (let u = u0; u <= u1; u += 0.007) out += `<line x1="${f1(lerp(u, 0)[0])}" y1="${f1(lerp(u, 0)[1])}" x2="${f1(lerp(u, 1)[0])}" y2="${f1(lerp(u, 1)[1])}" stroke="${F.fn}" stroke-width=".7"/>`;
        // the joint's axle cap shows on an outside face
        const q = lerp(.5, .5), R = Math.hypot(...D) * .34;
        out += `<polygon points="${pt(lerp(.485, 0))} ${pt(lerp(.515, 0))} ${pt(lerp(.515, 1))} ${pt(lerp(.485, 1))}" fill="${shade(fill, .45)}"/>`;
        out += `<circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(R)}" fill="${shade(fill, .9)}" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.6)}"/><circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(R * .4)}" fill="${F.ln}"/>`;
      } else {
        for (let k = 1; k < 4; k++) {
          const u = k / 4, a1 = lerp(u, 0), a2 = lerp(u, 1), b1 = lerp(0, u), b2 = lerp(1, u);
          out += `<line x1="${f1(a1[0])}" y1="${f1(a1[1])}" x2="${f1(a2[0])}" y2="${f1(a2[1])}" stroke="${F.fn}" stroke-width="${F.fw}"/><line x1="${f1(b1[0])}" y1="${f1(b1[1])}" x2="${f1(b2[0])}" y2="${f1(b2[1])}" stroke="${F.fn}" stroke-width="${F.fw}"/>`;
        }
      }
    }
    // front face, local coords, origin = the joint
    const Y = f => -L / 2 + f * L, X0 = -w / 2;
    let g = `<rect x="${f1(X0)}" y="${f1(-L / 2)}" width="${f1(w)}" height="${f1(L)}" fill="${F.smooth ? `url(#lg${b.i})` : fill}"/>`;
    if (F.grain) g += `<rect x="${f1(X0)}" y="${f1(-L / 2)}" width="${f1(w)}" height="${f1(L)}" fill="url(#gr)" opacity=".3"/>`;
    g += `<rect x="${f1(X0)}" y="${f1(-L / 2)}" width="${f1(w)}" height="${f1(L)}" fill="url(#sf)"/><rect x="${f1(X0)}" y="${f1(-L / 2)}" width="${f1(w)}" height="${f1(L)}" fill="url(#se)"/>`;
    if (F.hi) g += `<rect x="${f1(X0 + w * .06)}" y="${f1(-L / 2 + 4)}" width="${f1(w * .07)}" height="${f1(L - 8)}" fill="#fff" opacity="${F.hi * .55}"/>`;
    const n = d.strips || 0;
    for (let k = 1; k < n; k++) { const x = X0 + w * k / n; g += `<line x1="${f1(x)}" y1="${f1(-L / 2)}" x2="${f1(x)}" y2="${f1(L / 2)}" stroke="${F.fn}" stroke-width="${F.fw}"/>`; }
    for (const f of [...(d.seams || []), ...(d.seams2 || [])]) g += `<line x1="${f1(X0)}" y1="${f1(Y(f))}" x2="${f1(-X0)}" y2="${f1(Y(f))}" stroke="${F.fn}" stroke-width="${F.fw}"/>`;
    for (const [u0, u1] of (d.bands || [])) g += `<rect x="${f1(X0)}" y="${f1(Y(u0))}" width="${f1(w)}" height="${f1(Y(u1) - Y(u0))}" fill="${F.band}"/>`;
    for (const [u0, u1] of (d.ribs || [])) {
      for (let x = X0 + 1.6; x < -X0 - 1; x += 2.2) g += `<line x1="${f1(x)}" y1="${f1(Y(u0))}" x2="${f1(x)}" y2="${f1(Y(u1))}" stroke="${F.fn}" stroke-width=".75"/>`;
      g += `<line x1="${f1(X0)}" y1="${f1(Y(u0))}" x2="${f1(-X0)}" y2="${f1(Y(u0))}" stroke="${F.fn}" stroke-width="${F.fw}"/><line x1="${f1(X0)}" y1="${f1(Y(u1))}" x2="${f1(-X0)}" y2="${f1(Y(u1))}" stroke="${F.fn}" stroke-width="${F.fw}"/>`;
    }

    for (const [u0, u1] of (d.grille || [])) { const sp = w * .13; for (let y = Y(u0) + sp * .6; y < Y(u1); y += sp) for (let k = 0; k < 5; k++) g += `<circle cx="${f1(X0 + w * (.14 + k * .18))}" cy="${f1(y)}" r="${f1(w * .032)}" fill="${F.band}" opacity=".85"/>`; g += `<rect x="${f1(X0 + w * .06)}" y="${f1(Y(u0))}" width="${f1(w * .88)}" height="${f1(Y(u1) - Y(u0))}" rx="${f1(w * .05)}" fill="none" stroke="${F.fn}" stroke-width="${F.fw}"/>`; }
    for (const [u0, u1] of (d.hazard || [])) g += `<rect x="${f1(X0)}" y="${f1(Y(u0))}" width="${f1(w)}" height="${f1(Y(u1) - Y(u0))}" fill="url(#hz)"/><line x1="${f1(X0)}" y1="${f1(Y(u1))}" x2="${f1(-X0)}" y2="${f1(Y(u1))}" stroke="${F.ln}" stroke-width="${F.fw * 1.4}"/>`;
    for (const [u0, u1, c, r] of (d.tiles || [])) { for (let k = 1; k < c; k++) g += `<line x1="${f1(X0 + w * k / c)}" y1="${f1(Y(u0))}" x2="${f1(X0 + w * k / c)}" y2="${f1(Y(u1))}" stroke="${F.fn}" stroke-width="${F.fw}"/>`; for (let k = 0; k <= r; k++) { const y = Y(u0) + (Y(u1) - Y(u0)) * k / r; g += `<line x1="${f1(X0)}" y1="${f1(y)}" x2="${f1(-X0)}" y2="${f1(y)}" stroke="${F.fn}" stroke-width="${F.fw}"/>`; } }
    for (const [u0, u1] of (d.rust || [])) g += `<rect x="${f1(X0)}" y="${f1(Y(u0))}" width="${f1(w)}" height="${f1(Y(u1) - Y(u0))}" fill="#a9471f"/><rect x="${f1(X0)}" y="${f1(Y(u0))}" width="${f1(w)}" height="${f1(Y(u1) - Y(u0))}" fill="url(#gr)" opacity=".7"/><line x1="${f1(X0)}" y1="${f1(Y(u0))}" x2="${f1(-X0)}" y2="${f1(Y(u0))}" stroke="${F.ln}" stroke-width="${F.fw * 1.4}"/>`;
    for (const [u0, u1] of (d.vents || [])) for (let y = Y(u0); y < Y(u1); y += w * .11) g += `<rect x="${f1(X0 + w * .2)}" y="${f1(y)}" width="${f1(w * .6)}" height="${f1(w * .045)}" rx="${f1(w * .02)}" fill="${F.band}"/>`;
    for (const [u, txt] of (d.stencil || [])) g += `<text x="0" y="${f1(Y(u))}" text-anchor="middle" font-family="Archivo Black, sans-serif" font-size="${f1(w * .3)}" fill="${F.band}" opacity=".7">${txt}</text>`;
    if (d.foil) { const [u0, u1] = d.foil; g += `<rect x="${f1(X0 + w * .08)}" y="${f1(Y(u0))}" width="${f1(w * .84)}" height="${f1(Y(u1) - Y(u0))}" fill="#c9a14a" stroke="${F.ln}" stroke-width="${F.fw}"/>`; for (let k = 0; k < 9; k++) { const y = Y(u0) + (Y(u1) - Y(u0)) * (k + .5) / 9; g += `<path d="M${f1(X0 + w * .1)} ${f1(y)} l${f1(w * .25)} ${f1(-w * .06)} l${f1(w * .2)} ${f1(w * .08)} l${f1(w * .3)} ${f1(-w * .05)}" stroke="${k % 2 ? '#f3d98b' : '#8a6a25'}" stroke-width=".9" fill="none"/>`; } }
    for (const kb of (d.knobs || [])) g += `<circle cx="0" cy="${f1(Y(kb))}" r="${f1(w * .22)}" fill="${shade(fill, .82)}" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.6)}"/><circle cx="0" cy="${f1(Y(kb))}" r="${f1(w * .15)}" fill="none" stroke="${F.fn}" stroke-width="${F.fw}" stroke-dasharray="1.5 2"/><line x1="0" y1="${f1(Y(kb))}" x2="${f1(w * .1)}" y2="${f1(Y(kb) - w * .12)}" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.8)}" stroke-linecap="round"/>`;
    for (const f of (d.bolts || [])) g += `<circle cx="${f1(-w * .3)}" cy="${f1(Y(f))}" r="${f1(w * .045)}" fill="${shade(fill, .7)}" stroke="${F.ln}" stroke-width="${F.fw}"/><circle cx="${f1(w * .3)}" cy="${f1(Y(f))}" r="${f1(w * .045)}" fill="${shade(fill, .7)}" stroke="${F.ln}" stroke-width="${F.fw}"/>`;
    for (const [u, col, dx] of (d.lamps || [])) g += `<circle cx="${f1((dx || -.3) * w)}" cy="${f1(Y(u))}" r="${f1(w * .05)}" fill="${col}" stroke="${F.ln}" stroke-width="${F.fw}"/><circle cx="${f1((dx || -.3) * w)}" cy="${f1(Y(u))}" r="${f1(w * .12)}" fill="${col}" opacity=".18"/>`;
    if (d.plate) g += `<rect x="${f1(X0 + w * .1)}" y="${f1(Y(d.plate[0]))}" width="${f1(w * .8)}" height="${f1(Y(d.plate[1]) - Y(d.plate[0]))}" fill="#fff" opacity=".16"/>`;
    if (d.screen) {
      const [u0, u1, kind] = d.screen, ins = w * .08;
      g += `<rect x="${f1(X0 + ins - 3)}" y="${f1(Y(u0) - 3)}" width="${f1(w - ins * 2 + 6)}" height="${f1(Y(u1) - Y(u0) + 6)}" rx="${f1(w * .04)}" fill="${d.bezel || F.ln}" stroke="${F.ln}" stroke-width="${F.fw * 1.4}"/>`;
      if (d.boltBezel) [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => { g += `<circle cx="${f1(sx * (w / 2 - ins * .45))}" cy="${f1(sy < 0 ? Y(u0) - ins * .3 : Y(u1) + ins * .3)}" r="${f1(w * .03)}" fill="${shade(fill, .7)}" stroke="${F.ln}" stroke-width=".8"/>`; });
      g += glass(kind, X0 + ins, Y(u0), w - ins * 2, Y(u1) - Y(u0), t + b.i * .7, b.amp, !o.overlay);
      if (!o.overlay) g += `<rect x="${f1(X0 + ins)}" y="${f1(Y(u0))}" width="${f1(w - ins * 2)}" height="${f1((Y(u1) - Y(u0)) * .3)}" fill="#fff" opacity=".05"/>`;
    }
    if (d.label != null) {
      const sz = w * .36, dots = braille('MARS', w * .07);
      g += `<g transform="translate(${f1(X0 + w * .46)} ${f1(Y(d.label))}) rotate(-90)"><text x="0" y="0" font-family="Space Grotesk, sans-serif" font-weight="500" font-size="${f1(sz)}" fill="${d.labelDark ? '#2a1f0c' : F.gold}">MARS</text>`;
      g += dots.map(([dx, dy]) => `<circle cx="${f1(dx * 1.12)}" cy="${f1(w * .12 + dy)}" r="${f1(w * .028)}" fill="${d.labelDark ? '#2a1f0c' : F.gold}"/>`).join('') + '</g>';
    }
    // the continuous joint at his exact middle: a hinge strip with knuckles, same height on every beam
    const jh = w * .12;
    g += `<rect x="${f1(X0)}" y="${f1(-jh / 2)}" width="${f1(w)}" height="${f1(jh)}" fill="${shade(fill, .5)}"/>`;
    for (let k = 0; k < 4; k++) if ((k + b.i) % 2 === 0) g += `<rect x="${f1(X0 + k * w / 4)}" y="${f1(-jh / 2)}" width="${f1(w / 4)}" height="${f1(jh)}" fill="${shade(fill, .78)}"/>`;
    g += `<line x1="${f1(X0)}" y1="${f1(-jh / 2)}" x2="${f1(-X0)}" y2="${f1(-jh / 2)}" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.4)}"/><line x1="${f1(X0)}" y1="${f1(jh / 2)}" x2="${f1(-X0)}" y2="${f1(jh / 2)}" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.4)}"/>`;
    if (d.dust) g += `<rect x="${f1(X0)}" y="${f1(Y(.7))}" width="${f1(w)}" height="${f1(L * .3)}" fill="url(#du)"/>`;
    if (b.dim) g += `<rect x="${f1(X0)}" y="${f1(-L / 2)}" width="${f1(w)}" height="${f1(L)}" fill="#000" opacity="${b.dim}"/>`;
    g += `<rect x="${f1(X0)}" y="${f1(-L / 2)}" width="${f1(w)}" height="${f1(L)}" fill="none" stroke="${F.ln}" stroke-width="${f1(F.lw * (b.outer ? 1 : .6))}" stroke-linejoin="miter"/>`;
    if (b.sw) { if (b.frontVis) out += `<g transform="matrix(${b.mtx.map(v => v.toFixed(4)).join(' ')})">${g}</g>`; }
    else out += `<g transform="translate(${f1(b.x)} ${f1(b.y)}) rotate(${f1(b.a)})">${g}</g>`;
    return out;
  }

  // silhouette hexagon of a box (for the hard drop shadow)
  function hull(b) {
    const r = b.a * PI / 180, c = cos(r), s = sin(r), P = (lx, ly) => [b.x + lx * c - ly * s, b.y + lx * s + ly * c], D = b.D;
    const q = [P(-b.w / 2, -b.L / 2), P(b.w / 2, -b.L / 2), P(b.w / 2, b.L / 2), P(-b.w / 2, b.L / 2)];
    const all = [...q, ...q.map(p => [p[0] + D[0], p[1] + D[1]])];
    const cx = all.reduce((a, p) => a + p[0], 0) / 8, cy = all.reduce((a, p) => a + p[1], 0) / 8;
    // convex hull by angle sort (good enough for a box)
    const hullPts = convex(all);
    return hullPts.map(p => `${f1(p[0])},${f1(p[1])}`).join(' ');
  }
  function convex(p) {
    p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }

  // ---------------------------------------------------------------- poses
  // front: four beams flush side by side, joint line straight across; idle breath = a 1px bob, talk = tiny pivot nods
  function front(g, t, mode, fth, arms, piv) {
    const { cx, ground, L, w } = g, dd = w * .62, D = [-dd * .55, -dd * .36];
    const bob = mode === 'idle' ? sin(t * 1.6) * L * .004 : mode === 'talk' ? abs(sin(t * 5)) * -L * .006 : 0;
    // legs swinging toward / away from you, seen from the front: each beam pivots on the joint, so it foreshortens (cos)
    // and its ends slide along the depth axis (sin). The lowest foot stays on the ground.
    const th = (fth || [0, 0, 0, 0]).map(a => a * PI / 180), Ls = th.map(a => L * cos(a));
    const jy = ground - Math.max(...Ls) / 2 + bob;
    return [0, 1, 2, 3].map(i => ({ i, x: cx + (i - 1.5) * w + D[0] * sin(th[i]) * .9, y: jy + D[1] * sin(th[i]) * .9, a: 0, w, L: Ls[i], D, outer: i === 0 || i === 3, hideSide: i !== 0, a: 0, sw: i === 0 && arms ? arms[0] : i === 3 && arms ? arms[1] : 0 }))
      // shoulder hinge: the outer beams pivot at their top end instead of the middle joint
      .map(b => { if (piv !== 'top' || !b.outer || !b.a) return b; const r = b.a * PI / 180, px = b.x, py = b.y - b.L / 2; return { ...b, x: px - sin(r) * b.L / 2, y: py + cos(r) * b.L / 2 }; })
      // arms: his outer beams swing on the same joint, in the plane, so they never change size. Their tops tuck behind
      // the inner pair (his body), so they're drawn first.
      .sort((p, q) => { const k = b => !b.outer ? 1 : b.sw > 0 ? 2 : 0; return k(p) - k(q) || q.i - p.i; }); // draw right to left so each beam's left side face tucks under its neighbour... (only beam 0 shows a side)
  }
  // side: we see the beams edge-on, stacked in depth, all pivoting on the one joint. Outer pair and inner pair alternate.
  function side(g, t, st) {
    // his gait: the inner pair is his body, they rock slowly and in sync. The outer pair are the legs, in sync with each
    // other: a long slow stance, then a quick swing forward.
    const { ground, L } = g, d = g.w * .62, aA = (st.stride || 26) * PI / 180, aB = 7 * PI / 180, T = st.period || 1.5;
    const p = ((t / T) % 1 + 1) % 1, sf = .66;
    const ease = x => x < .5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
    let thA = p < sf ? -aA + 2 * aA * (p / sf) : aA - 2 * aA * ease((p - sf) / (1 - sf));
    let thB = aB * sin(2 * PI * p + PI * .35);
    if (st.th) { thA = st.th[0] * PI / 180; thB = st.th[1] * PI / 180; } // a pose given directly (dances, jumps)
    const reach = th => (L / 2) * cos(th) + (d / 2) * abs(sin(th));
    const hubY = ground - Math.max(reach(thA), reach(thB));
    const v = (2 * aA * (L / 2)) / (sf * T) * .82, hubX = (g.x0 || 0) + v * t;
    const D = [g.w * .5, -g.w * .3];
    return { hubX, hubY, v, list: [3, 2, 1, 0].map((i, n) => ({ i, side: true, x: hubX, y: hubY, a: ((i === 0 || i === 3) ? thA : thB) * 180 / PI, w: d, L, D, dz: 3 - n, outer: true, dim: 0 })) };
  }

  function defs(F, W) {
    let s = '<defs><pattern id="hz" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="12" fill="#d39b3a"/><rect width="6" height="12" fill="#161719"/></pattern><linearGradient id="du" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a6a44" stop-opacity="0"/><stop offset="1" stop-color="#9a6a44" stop-opacity=".55"/></linearGradient>';
    if (F.grain) s += `<filter id="grf"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .5 0"/></filter><pattern id="gr" width="140" height="140" patternUnits="userSpaceOnUse"><rect width="140" height="140" filter="url(#grf)"/></pattern>`;
    // 5.0.1 SOLID: one key light from the upper left. Faces get a light falloff (bright top-left, darker toward the floor),
    // sides fall into shade toward the floor, and the contact shadow is soft. Pure gradients, so it stays cheap to draw.
    s += '<linearGradient id="sf" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".38" stop-color="#fff" stop-opacity="0"/><stop offset=".78" stop-color="#000" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>'
      + '<linearGradient id="ss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".08"/><stop offset=".6" stop-color="#000" stop-opacity=".18"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></linearGradient>'
      + '<linearGradient id="se" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".82" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>'
      + '<radialGradient id="cs"><stop offset="0" stop-color="#000" stop-opacity=".7"/><stop offset=".55" stop-color="#000" stop-opacity=".32"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>';
    if (F.halftone) s += `<pattern id="ht" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="1.1" fill="#0d0c11"/></pattern>`;
    if (F.smooth) F.fills.forEach((c, i) => { s += `<linearGradient id="lg${i}" x1="0" x2="1"><stop offset="0" stop-color="${shade(c, 1.18)}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, .8)}"/></linearGradient>`; });
    if (F.glow) s += `<filter id="gl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>`;
    return s + '</defs>';
  }

  // geometry of the front pose for a given figure box, so pages can lay live HTML over his screens
  function frontGeo(W, H, L, w, pad) { return { cx: W / 2, ground: H - (pad == null ? 16 : pad), L, w }; }
  function screenBox(g, sc) {
    const ins = sc.band ? 0 : g.w * (sc.ins || .08), iL = sc.insL != null ? g.w * sc.insL : ins, iR = sc.insR != null ? g.w * sc.insR : ins, top = g.ground - g.L, x0 = g.cx + (sc.b[0] - 2) * g.w + iL, x1 = g.cx + (sc.b[1] - 1) * g.w - iR;
    return { x: x0, y: top + sc.u[0] * g.L, w: x1 - x0, h: (sc.u[1] - sc.u[0]) * g.L, seams: Array.from({ length: sc.b[1] - sc.b[0] }, (_, k) => (g.cx + (sc.b[0] + k - 1) * g.w - x0) / (x1 - x0)) };
  }

  // st: {fin, pose:'front'|'side', mode, W, H, L, w, travel, overlay, vb:[x,y,w,h]}
  function render(st, t) {
    const DS = DES[st.design || 'v1'], F = { ...FIN[st.fin || 'inked'], ...DS.f, ...(st.lite ? { grain: false } : {}) }, W = st.W, H = st.H;   // lite: no grain filter (the app redraws him every frame; at his size it doesn't show)
    if (st.design) st = { ...st, w: st.L / DS.ratio * (st.wk || 1) };
    const g = frontGeo(W, H, st.L, st.w, st.pad);
    const amp = st.mode === 'talk' ? .85 : st.mode === 'think' ? .45 + .3 * sin(t * 4) : st.mode === 'walk' ? .3 : .14;
    const tt = st.mode === 'idle' ? t * .3 : t;
    let list, extra = '', under = '';
    if (st.pose === 'side') {
      let r; const v = side(g, 1, st).v;
      if (st.travel) { r = side({ ...g, x0: -st.L * .45 }, t % ((W + st.L * 1.1) / v), st); list = r.list; }
      else {
        r = side(g, t, st); const off = W / 2 - r.hubX; list = r.list.map(b => ({ ...b, x: b.x + off })); r.hubX += off;
        const gap = st.L * .2, sh = (((r.hubX - off) % gap) + gap) % gap;
        if (!st.noGround) for (let x = -sh; x < W + gap; x += gap) under += `<line x1="${f1(x)}" y1="${g.ground + 7}" x2="${f1(x + gap * .4)}" y2="${g.ground + 7}" stroke="#ffffff22" stroke-width="2.5" stroke-linecap="round"/>`;
      }
      // the shared axle drawn through everything
      const R = st.w * .24, hb0 = list[list.length - 1], hb = { x: hb0.x - hb0.D[0] * 1.5, y: hb0.y - hb0.D[1] * 1.5 };
      extra += `<circle cx="${f1(hb.x)}" cy="${f1(hb.y)}" r="${f1(R)}" fill="${shade(F.fills[0], .85)}" stroke="${F.ln}" stroke-width="${f1(F.lw * .8)}"/><circle cx="${f1(hb.x)}" cy="${f1(hb.y)}" r="${f1(R * .55)}" fill="none" stroke="${F.ln}" stroke-width="${f1(F.fw * 1.4)}"/><circle cx="${f1(hb.x)}" cy="${f1(hb.y)}" r="${f1(R * .2)}" fill="${F.gold}"/>`;
      // depth: shift each beam along D by its depth slot so they read as four flush beams
      list = list.map(b => ({ ...b, x: b.x + b.D[0] * (b.dz - 1.5), y: b.y + b.D[1] * (b.dz - 1.5) }));
      const shx = list.reduce((a, b) => a + b.x, 0) / 4;
      under += `<ellipse cx="${f1(shx)}" cy="${g.ground + 2}" rx="${f1(st.L * .42)}" ry="${f1(st.w * .2)}" fill="#000" opacity=".45"/>`;
    } else {
      list = front(g, t, st.mode, st.fth, st.arms, st.piv);
      // soft shadow cast down-right from the key light, plus a tight dark line where the feet touch the floor
      under += `<ellipse cx="${f1(g.cx + st.w * .35)}" cy="${f1(g.ground + st.w * .06)}" rx="${f1(st.w * 3.1)}" ry="${f1(st.w * .42)}" fill="url(#cs)"/>`
        + `<rect x="${f1(g.cx - st.w * 2.05)}" y="${f1(g.ground - 1)}" width="${f1(st.w * 4.1)}" height="${f1(st.w * .07 + 2)}" fill="#000" opacity=".55"/>`;
      if (st.talkLines && st.mode === 'talk') {
        const x0 = g.cx - st.w * 2.25, x1 = g.cx + st.w * 2.1, y0 = g.ground - st.L * 1.02;
        [[x0, y0 + 10, -1], [x1, y0 + 6, 1], [x0 - 4, g.ground - 20, -1], [x1 + 4, g.ground - 26, 1]].forEach(([x, y, d], k) => {
          const on = sin(t * 7 + k * 1.7) > -.2;
          if (on) extra += `<path d="M${f1(x)} ${f1(y)} l${d * 10} ${-6} M${f1(x)} ${f1(y + 8)} l${d * 13} ${-1}" stroke="${F.ln === '#17171c' ? '#ffffff55' : '#f6f2ea'}" stroke-width="2.2" stroke-linecap="round"/>`;
        });
      }
    }
    const bs = list.map(b => ({ ...b, amp, deco: { ...DS.deco[b.i], sb: DS.screens.filter(sc => sc.band && sc.b[0] <= b.i && sc.b[1] >= b.i).map(sc => sc.u) } }));
    const vb = st.vb || [0, 0, W, H];
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(f1).join(' ')}" width="100%" height="100%" preserveAspectRatio="${st.par || 'xMidYMax meet'}">` + defs(F, W) + under;
    if (st.backdrop) {
      const bw = st.w * 6.6, bh = st.L * .45, by = g.ground - st.L * .72;
      s += `<rect x="${f1(g.cx - bw / 2)}" y="${f1(by)}" width="${f1(bw)}" height="${f1(bh)}" fill="#050506"/>`;
      const dots = braille('MARS', st.w * .075);
      s += `<text x="${f1(g.cx + bw / 2 - st.w * .25)}" y="${f1(by + bh * .78)}" text-anchor="end" font-family="Space Grotesk, sans-serif" font-weight="500" font-size="${f1(st.w * .42)}" fill="${F.gold}">MARS</text>`;
      s += dots.map(([dx, dy]) => `<circle cx="${f1(g.cx + bw / 2 - st.w * 1.55 + dx * 1.05)}" cy="${f1(by + bh * .84 + dy)}" r="${f1(st.w * .03)}" fill="${F.gold}"/>`).join('');
    }
    if (F.drop) s += bs.map(b => `<polygon points="${hull(b)}" fill="#000" opacity=".55" transform="translate(${f1(st.w * .16)} ${f1(st.w * .16)})"/>`).join('');
    s += bs.map(b => beam(b, F, tt, st)).join('');
    if (st.pose !== 'side') for (const sc of DS.screens) {
      const sb = screenBox(g, sc), lw = F.lw;
      if (sc.bare) continue;
      if (sc.off) { s += `<rect x="${f1(sb.x)}" y="${f1(sb.y)}" width="${f1(sb.w)}" height="${f1(sb.h)}" fill="#08090b"/><polygon points="${f1(sb.x + sb.w * .55)},${f1(sb.y)} ${f1(sb.x + sb.w * .7)},${f1(sb.y)} ${f1(sb.x + sb.w * .5)},${f1(sb.y + sb.h)} ${f1(sb.x + sb.w * .35)},${f1(sb.y + sb.h)}" fill="#ffffff10"/>`; continue; }
      const bz = sc.band ? 0 : (sc.bz || 4); s += `<rect x="${f1(sb.x - bz)}" y="${f1(sb.y - bz)}" width="${f1(sb.w + bz * 2)}" height="${f1(sb.h + bz * 2)}" fill="${F.ln}"/>`;
      if (sc.bz) s += `<rect x="${f1(sb.x - bz + 2)}" y="${f1(sb.y - bz + 2)}" width="${f1(sb.w + bz * 2 - 4)}" height="${f1(bz * .5)}" fill="#ffffff18"/>`;
      s += glass(['g', 'ticker', 'q1', 'gs', 'sst', 'steer', 'tk2', 'set', 'dscan', 'dwave'].includes(sc.k) ? 'g' : 'b', sb.x, sb.y, sb.w, sb.h, tt + sb.x * .01, amp, !st.overlay);
      if (!st.overlay) sb.seams.forEach(f => { const x = sb.x + f * sb.w; s += `<line x1="${f1(x)}" y1="${f1(sb.y - 4)}" x2="${f1(x)}" y2="${f1(sb.y + sb.h + 4)}" stroke="#ffffff30" stroke-width="1.2"/>`; });
    }
    if (F.glow && st.pose !== 'side') {
      [1, 2].forEach(i => { const sb = screenBox(g, i, DS); s += `<rect x="${f1(sb.x)}" y="${f1(sb.y)}" width="${f1(sb.w)}" height="${f1(sb.h)}" fill="${i === 1 ? '#7fe35a' : '#4fb4ff'}" opacity="${f1(.16 + amp * .14)}" filter="url(#gl)" style="mix-blend-mode:screen"/>`; });
    }
    if (F.tape && st.pose !== 'side') {
      const x = g.cx - st.w * .5, y = g.ground - st.L * .985;
      s += `<g transform="rotate(-6 ${f1(x)} ${f1(y)})"><rect x="${f1(x - st.w * .4)}" y="${f1(y)}" width="${f1(st.w * .8)}" height="${f1(st.w * .3)}" fill="#e3a43a" stroke="#0d0c11" stroke-width="2"/><text x="${f1(x)}" y="${f1(y + st.w * .23)}" text-anchor="middle" font-family="Permanent Marker" font-size="${f1(st.w * .22)}" fill="#0d0c11">M-01</text></g>`;
    }
    return mergeLines(s + extra + '</svg>');
  }
  // 5.0.1: runs of <line>s with the same paint become one <path> (his ribs and seams were ~170 elements a frame; now
  // about 20), so the phone has far less to parse and draw each frame. Looks identical.
  const LINE = /<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"([^>]*?)\/>/g;
  function mergeLines(svg) {
    let out = '', last = 0, run = null;
    const flush = () => { if (run) { out += `<path d="${run.d}"${run.a} fill="none"/>`; run = null; } };
    for (const m of svg.matchAll(LINE)) {
      const gap = svg.slice(last, m.index);
      if (gap) { flush(); out += gap; }
      const seg = `M${m[1]} ${m[2]}L${m[3]} ${m[4]}`;
      if (run && run.a === m[5]) run.d += seg; else { flush(); run = { a: m[5], d: seg }; }
      last = m.index + m[0].length;
    }
    flush(); return out + svg.slice(last);
  }

  window.Mars7 = { render, FIN, DES, frontGeo, screenBox, braille };
})();
