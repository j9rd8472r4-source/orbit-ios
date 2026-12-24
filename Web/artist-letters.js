'use strict';
// The artist's name in a font that suits them, kept in Orbit's blocky screen look. The font follows their vibe: the kind of music
// (Apple's genre), the era of their records, and how dark or colourful their covers are. The same artist always gets the same font.
// Some are display fonts drawn in square blocks, some are made of pixels already.
window.ArtistLetters = (() => {
  // name: [font, case (u = capitals, t = as written), longest line, weight, blocks? (else the font is made of pixels already), its vibe: [covers dark 0 to bright 1, grey 0 to colourful 1, year]]
  const F = {
    slab: ['Chango', 'u', 8, 400, 1, [.6, .8, 2012]], street: ['Bungee', 'u', 8, 400, 1, [.6, .5, 2016]], black: ['UnifrakturCook', 't', 9, 700, 1, [.3, .1, 2014]], marker: ['Permanent Marker', 'u', 8, 400, 1, [.35, .4, 1994]], wet: ['Rubik Wet Paint', 'u', 8, 400, 1, [.2, .2, 2022]], glitch: ['Rubik Glitch', 'u', 8, 400, 1, [.3, .2, 2018]],
    groove: ['Shrikhand', 't', 9, 400, 1, [.6, .7, 1980]], script: ['Yesteryear', 't', 9, 400, 1, [.6, .4, 1965]], lobster: ['Lobster', 't', 9, 400, 1, [.7, .5, 2020]], space: ['Orbitron', 'u', 8, 900, 1, [.4, .2, 2005]], wide: ['Audiowide', 'u', 8, 400, 1, [.5, .7, 1998]], rocker: ['New Rocker', 't', 9, 400, 1, [.3, .3, 2000]], mania: ['Metal Mania', 'u', 8, 400, 1, [.2, .3, 1988]],
    saloon: ['Rye', 'u', 8, 400, 1, [.5, .5, 1975]], lime: ['Limelight', 'u', 8, 400, 1, [.4, .2, 1955]], right: ['Righteous', 'u', 8, 400, 1, [.6, .6, 1970]], comic: ['Bangers', 'u', 8, 400, 1, [.7, 1, 2018]], spray: ['Sedgwick Ave Display', 't', 9, 400, 1, [.5, .6, 2004]], ops: ['Black Ops One', 'u', 8, 400, 1, [.3, .2, 1996]], creep: ['Creepster', 'u', 8, 400, 1, [.2, .6, 2019]],
    p8: ['Press Start 2P', 'u', 8, 400, 0, [.5, .6, 2010]], pSoft: ['Pixelify Sans', 't', 9, 700, 0, [.8, .5, 2023]], pGoth: ['Jacquard 12', 't', 9, 400, 0, [.2, .1, 2021]], pGoth2: ['Jacquard 24', 't', 9, 400, 0, [.3, .3, 1990]], pHand: ['Jacquarda Bastarda 9', 't', 9, 400, 0, [.5, .2, 1970]], pTube: ['Sixtyfour', 'u', 8, 400, 0, [.4, .5, 2000]], pWork: ['Workbench', 'u', 8, 400, 0, [.6, .3, 1999]], pTall: ['Jersey 10', 'u', 8, 400, 0, [.5, .4, 2008]], pWide: ['Silkscreen', 'u', 8, 700, 0, [.6, .2, 2008]], pDot: ['Handjet', 'u', 8, 800, 0, [.6, .8, 2022]],
    now: ['Term', 'u', 8, 700, 0] };
  for (const k in F) F[k].k = k;
  const KIND = [[/metal|hard rock/i, 'mania rocker black pGoth2 pGoth creep'], [/hip.?hop|rap|grime|drill/i, 'black street slab spray ops p8 pWide pGoth2 comic wet'], [/punk|alternative|indie|grunge|emo/i, 'wet marker glitch creep pGoth pTall pWork spray rocker'], [/rock/i, 'right marker slab rocker pTall groove'], [/r.?b|soul|funk|reggae|gospel|afro|latin/i, 'groove right script lobster pSoft comic slab'], [/electronic|dance|house|techno|ambient/i, 'space wide pTube pWork pDot glitch'], [/classical|opera|soundtrack/i, 'pHand script pGoth black lime'], [/jazz|blues|vocal|easy/i, 'lime script lobster pHand'], [/country|folk|singer|americana/i, 'saloon lobster groove marker'], [/pop/i, 'groove script lobster comic pSoft pDot right marker slab wide']];
  const num = s => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
  // chosen by hand, by what their music and records look and feel like
  const HAND = { 'ye': 'street', 'kanye west': 'street', 'thxsomch': 'wet', 'sabrina carpenter': 'groove', 'frank ocean': 'pTall', 'tyler, the creator': 'slab', 'boards of canada': 'pWork', 'kendrick lamar': 'black', 'playboi carti': 'pGoth2', 'mf doom': 'comic', 'travis scott': 'saloon', 'taylor swift': 'script', 'olivia rodrigo': 'spray', 'charli xcx': 'pWide', 'billie eilish': 'glitch', 'metallica': 'mania', 'deftones': 'rocker', 'nirvana': 'marker', 'daft punk': 'space', 'aphex twin': 'pTube', 'laufey': 'lime', 'dolly parton': 'lobster', 'ludwig van beethoven': 'pHand', 'bob marley & the wailers': 'right', 'the beatles': 'pSoft' };
  // everyone else. vibe: [brightness of their covers, how colourful, the middle year of their records]. The fonts for their kind of music,
  // closest first; one that fewer artists have is preferred, so two artists rarely look the same. used: { font: how many artists have it }.
  // The app must keep the answer per artist, so that it never changes later.
  const pick = (name, genre, vibe, used = {}, auto) => {
    if (/[^\u0000-\u024f\u2000-\u206f]/.test(name)) return F.now;
    const h = !auto && HAND[name.toLowerCase()]; if (h) return F[h];
    const l = (KIND.find(x => x[0].test(genre || '')) || [0, 'slab right pTall pSoft groove p8'])[1].split(' '), v = vibe || [.5, .5, 2012];
    const k = l.map(k => { const f = F[k][5]; return [k, Math.abs(f[0] - v[0]) * 1.2 + Math.abs(f[1] - v[1]) + Math.abs(f[2] - v[2]) / 30 + (num(name + k) % 100) / 400 + (used[k] || 0) * .8]; }).sort((a, b) => a[1] - b[1])[0][0];
    used[k] = (used[k] || 0) + 1; return F[k];
  };
  const rowsOf = (s, max, n) => { const o = []; for (const w of String(s).trim().split(/\s+/)) { const l = o[o.length - 1]; if (l && ((l + ' ' + w).length <= max || o.length >= n)) o[o.length - 1] = l + ' ' + w; else o.push(w); } return o; };
  const css = f => `${f[3]} 200px "${f[0]}", Term, DelaJP`;
  const ready = o => document.fonts.load(css(o.font || pick(o.name, o.genre, o.vibe)), o.name).catch(() => 0);
  // draws in coral into g (2 pixels a point), in the box x, y, w, h (points); the first line leaves room on both sides for the buttons
  function draw(g, o) {
    const f = o.font || pick(o.name, o.genre, o.vibe), name = f[1] === 'u' ? o.name.toUpperCase() : o.name, r = rowsOf(name, f[2], 3), gap = 6, B = 4, W = o.w, H = o.h;
    const big = document.createElement('canvas'); big.width = W * 2; big.height = H * 2; const b = big.getContext('2d', { willReadFrequently: true }); b.fillStyle = '#ff6240';
    // short words get lower rows, so "of" and "the" don't shout
    const wt = r.map(s => (r.length > 2 && s.length < 4 ? .55 : 1)), sum = wt.reduce((a, c) => a + c, 0); let y = 0;
    r.forEach((s, i) => { const rh = (H - gap * (r.length - 1)) * wt[i] / sum, side = i ? 0 : o.side, x = side, w = W - 2 * side; b.save(); b.font = css(f); const m = b.measureText(s), l = m.actualBoundingBoxLeft, tw = l + m.actualBoundingBoxRight, up = m.actualBoundingBoxAscent, th = up + m.actualBoundingBoxDescent, sx = w * 2 / tw, sy = rh * 2 / th, k = Math.min(sx, sy * 1.5), sv = Math.min(sy, k * 2.7); b.translate((x + (w - tw * k / 2) / 2) * 2, y * 2); b.scale(k, sv); b.fillText(s, l, up); b.restore(); y += rh + gap; });
    if (!f[4]) { g.drawImage(big, o.x * 2, o.y * 2); return; }
    const nx = Math.floor(W / B), ny = Math.floor(H / B), sm = document.createElement('canvas'); sm.width = nx; sm.height = ny; const q = sm.getContext('2d', { willReadFrequently: true }); q.imageSmoothingQuality = 'high';
    q.drawImage(big, 0, 0, nx, ny); const d = q.getImageData(0, 0, nx, ny).data; g.fillStyle = '#ff6240'; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (d[(j * nx + i) * 4 + 3] > 118) g.fillRect((o.x + i * B) * 2, (o.y + j * B) * 2, B * 2, B * 2);
  }
  const lines = (name, f) => rowsOf(name, f[2], 3).length;
  return { lines, draw, pick, ready, F, HAND };
})();
