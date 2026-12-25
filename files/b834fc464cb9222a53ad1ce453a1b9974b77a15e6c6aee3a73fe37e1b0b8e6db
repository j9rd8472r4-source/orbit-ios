'use strict';
// Orbit for iPhone, the words of the song in the full player's picture. A line is shown a few words at a time, set as large as it
// fits, and types itself out as it is sung: the letters of an old monitor behind a block cursor, with a dash for every letter to come.
// Auto (approved 2026-12-24) picks how hard syllables stand out, line by line and never two ways at once: rapped lines fill the sky
// behind the ridges with the hard syllable (Wall), sung lines with a big moment type it at double size (Double), quiet lines only
// glow (Now). Backing words come in smaller underneath. In a long part without singing the prompt takes over: voice.sleep(), the
// instruments as they come in, a signal bar, and the count back in. land-term.js draws the land for all of it.
(() => {
  const V = window.OrbitVibe, still = window.OrbitStill, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, ease = k => (k = clamp(k), k * k * (3 - 2 * k)), rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1, TAU = Math.PI * 2;
  const INK = [13, 13, 12], BONE = '#f3efe6', FONT = 'VT323, Term, DelaJP, monospace', STRONG = .7, LONG = 8, css = c => `rgb(${c.map(Math.round)})`, blend = (a, b, k) => css(a.map((v, i) => mix(v, b[i], k)));
  const SMALL = new Set("a an and are as at be been but by can cause cuz did do for from get got had has have he her his i i'd i'll i'm im in is it it's its just let like me my no not of oh on or our out she so than that that's the their them then there they this to too up us was we were what when who will with you you're your ya yeah uh de der die das und ich du ist la le les el los las un une ein eine y et en que es".split(' '));
  function sets(l, k) {   // the line in sets of a few words
    const have = (l.sets ??= {}); if (have[k]) return have[k]; const st = V.STYLE[k], out = []; let q = [], n = 0;
    const W = l.words.map(w => ({ w: w.w, t: w.t, d: w.d, sy: V.syl(w), n: [...w.w].length }));
    W.forEach((w, i) => { q.push(w); n += w.n + 1; const left = W.length - i - 1, next = W[i + 1]; if (left && (q.length >= st.most || n + next.n > st.chars || (left > 1 && q.length >= 2 && (/[,.!?;:]$/.test(w.w) || next.t - w.t - w.d > .7)))) { out.push(q); q = []; n = 0; } }); if (q.length) out.push(q);
    return (have[k] = out);
  }
  // how wide letters are at size 1. The letters of the old monitor are all the same width; other alphabets come from another font
  const widths = new Map(), pen = document.createElement('canvas').getContext('2d'), wide = s => { let v = widths.get(s); if (v == null) { pen.font = `100px ${FONT}`; v = pen.measureText(s).width / 100; if (widths.size > 3000) widths.clear(); widths.set(s, v); } return v; };
  document.fonts?.load('20px VT323').then(() => widths.clear()).catch(() => {});

  // rows as large as they fit. big(q): how much larger a piece is than the plain ones. Each row keeps room for the cursor after it
  function lay(ws, [x0, x1, y0, y1], big, most, cap) {
    const w = x1 - x0, h = y1 - y0, N = ws.length, room = ws.map(p => p.sy.reduce((s, q) => s + wide(q.x) * big(q), 0)), tall = ws.map(p => Math.max(...p.sy.map(big))), after = ws.map(p => .4 * big(p.sy[p.sy.length - 1])); let best = null;
    for (let m = 0; m < 1 << (N - 1); m++) { const R = [[0]]; for (let i = 1; i < N; i++) if (m >> (i - 1) & 1) R.push([i]); else R[R.length - 1].push(i); if (R.length > most) continue; const wd = r => r.reduce((s, i) => s + room[i], 0) + (r.length - 1) * .4 + after[r[r.length - 1]], th = r => Math.max(...r.map(i => tall[i])), b = Math.min(cap, w / Math.max(...R.map(wd)), h / (R.reduce((s, r) => s + th(r), 0) * .7 + .1 * th(R[R.length - 1]))); if (!best || b > best.b + 1) best = { b, R, wd, th }; }
    const { b, R, wd, th } = best; let y = y0 + (h - R.reduce((s, r) => s + th(r), 0) * .7 * b) / 2; const out = [];
    for (const r of R) { y += th(r) * .7 * b; let x = (x0 + x1 - wd(r) * b) / 2; for (const i of r) { for (const q of ws[i].sy) { const s = big(q) * b, n = [...q.x]; out.push({ q, L: n, x, y: y - .1 * b, s, w: wide(q.x) * s, from: r.length === 1 && q === ws[i].sy[0] ? .5 : 0 }); x += wide(q.x) * s; } x += .4 * b; } } out.top = Math.min(...out.map(p => p.y - p.s * .62)); out.bottom = y; return out;
  }
  const LOOKS = { Now: [() => 1, 2, 92], Double: [q => (q.m >= STRONG ? 2.1 : q.m >= .45 ? 1.35 : .9), 3, 74], Wall: [q => (q.m >= STRONG ? 1.45 : 1), 2, 80] };
  const typed = (p, t) => { const n = p.L.length, q = p.q; return t < q.t ? 0 : still.matches || t >= q.e ? n : Math.min(n, Math.ceil((t - q.t) / (q.e - q.t) * 2.2 * n + .01)); }, fade = (age, s) => (age < 0 ? 0 : Math.exp(-age / s));

  // room: () => the place for the words, [left, right, top, bottom] in points (retro-term.js knows where the readouts are)
  window.OrbitWords = (box, url, room) => {
    const cv = document.createElement('canvas'), g = cv.getContext('2d'), wv = document.createElement('canvas'), wg = wv.getContext('2d'), mv = document.createElement('canvas'), mg = mv.getContext('2d', { willReadFrequently: true }); cv.className = 'pw-pop'; wv.className = 'pw-wall'; for (const c of [cv, wv]) c.setAttribute('aria-hidden', 'true'); box.append(cv);
    let A = [255, 98, 64], seq = [], breaks = [], sig = '', kind = V.kind, at = -1, up = null, w = 0, h = 0, k = 1, walled = false, maskKey = '', lastAt = 0; window.OrbitCoverTones(url).then(c => { if (c) A = c[0]; });
    const size = () => { const W = box.clientWidth, H = box.clientHeight, z = Math.min(devicePixelRatio || 1, 2); if (w === W && h === H && k === z) return; w = W; h = H; k = z; for (const c of [cv, wv]) { c.width = W * k; c.height = H * k; } up = null; };
    const print = (c, s, x, y, z, col, glow = 0) => { c.font = `${z.toFixed(1)}px ${FONT}`; c.fillStyle = col; if (glow > .02) { c.shadowColor = css(A); c.shadowBlur = z * .45 * k * glow; } c.fillText(s, x, y); if (glow > .02) c.shadowBlur = 0; };

    // ---- what is up when: the sets of words, and the long parts between them, which are in the time of the sound (off: how far the words
    // are set apart from it)
    const sung = M => { const out = []; for (const l of M.lines || []) { const G = sets(l, kind), n = l.words.length, secs = Math.max(.4, (l.sungEnd ?? l.end) - l.t); G.forEach((ws, j) => { const z = ws[ws.length - 1], bv = j === G.length - 1 && l.bv || null; out.push({ ws, bv, t: ws[0].t, e: Math.max(z.t + z.d, bv ? bv.end : 0), pace: n / secs }); }); } return out; };
    // rapped or sung: the phone's recogniser when it has heard this line (SongEar.swift), else how fast the words come in a rap song
    const rapped = (s, c) => { let r = 0, v = 0; for (const [t, l] of (s && s.tags) || []) if (t > c.t - 1.2 && t < c.e + .6) for (const [id, p] of l) if (id === 'rapping') r = Math.max(r, p); else if (id === 'singing') v = Math.max(v, p); return Math.max(r, v) > .25 ? r > v * .8 : c.pace >= 3.2 && V.kind === 'rap'; };
    function set(M, s, len, off) {
      seq = sung(M); up = null; at = -1; breaks = []; const g0 = s && s.beats && s.beats(), beat = t => { if (!g0 || g0.length < 8) return .6; const i = Math.max(4, g0.findIndex(b => b[0] > t)), a = g0[Math.max(0, i - 4)], z = g0[Math.min(g0.length - 1, i + 3)], n = Math.min(g0.length - 1, i + 3) - Math.max(0, i - 4); let b = (z[0] - a[0]) / n; while (b < .42) b *= 2; while (b > .84) b /= 2; return b || .6; }, add = (kd, a, b) => breaks.push(window.OrbitBreak(kd, Math.max(0, a - off), Math.min(len, b - off), beat(b - off)));
      if (!seq.length) { const v = (s && s.tags || []).filter(q => q[1].some(([id, p]) => /^(singing|rapping|choir_singing)$/.test(id) && p > .5)).length; if (s && len > 20 && v < 3) add('all', 0, len); return; }
      if (seq[0].t >= LONG) add('in', 0, seq[0].t); let e = seq[0].e; for (const c of seq.slice(1)) { if (c.t - e >= LONG) add('mid', e, c.t); e = Math.max(e, c.e); } if (len - e >= LONG) add('out', e, len + off);
    }

    // ---- the prompt of a long part. Every line types itself out; the newest is white
    const SAY = { off: 'voice.sleep()', out: 'voice.off()', wait: n => `voice.sleep(${n})`, back: n => (n ? `voice.wake(${n})` : 'voice.wake()') };
    function prompt(B, t, S, head) {
      const z = Math.min(28, h * .066), F = B.players || [], f = S.f || 0, speed = mix(28, 48, f), L = [], on = (p, a) => p.name && L.push([a, p.name + ' on']), off = (p, a) => p.name && L.push([a, p.name + ' off']), N = F.length || 1; let sticky = null, p = clamp((t - B.t0) / Math.max(1, B.t1 - .1 - B.t0)), gone = window.OrbitLand.GONE;
      if (B.kind === 'all' || t > B.t1 + .1) return; const back = B.kind !== 'out' && t > B.c1 - .3 && B.c1 < B.t1, start = B.kind !== 'in' && t < B.t0 + .9;
      if (back) { const n = Math.ceil((B.t1 - t) / B.beat - 1e-6); if (B.slam && t > B.c1 + B.beat * .0) { F.forEach((q, i) => off(q, B.c1 + (N - 1 - i) * gone / N)); } sticky = [B.c1 - .3, SAY.back(t < B.c1 || n > 3 ? 0 : n)]; }
      else if (start) { L.push([B.c0, B.kind === 'out' ? SAY.out : SAY.off]); F.forEach((q, i) => on(q, B.c0 + .32 + i * 1.45 / N)); }
      else { sticky = [B.t0 + .9, B.kind === 'out' ? SAY.out : SAY.wait(Math.ceil(B.t1 - t))]; if (B.kind === 'in') { sticky[0] = 0; F.forEach(q => on(q, q.on[0])); } if (B.kind === 'out') F.forEach(q => off(q, q.on[1])); }
      const rows = L.filter(l => l[0] <= t && (start || t < l[0] + 2.4)).sort((a, b) => a[0] - b[0]).slice(start ? -6 : -3), y0 = head + z; let y = y0;
      const row = (l, white, cursor) => { const full = '> ' + l[1], s = l === sticky && t > l[0] + 1 ? full : full.slice(0, Math.ceil((t - l[0]) * speed)), wd = wide(full) * z; g.fillStyle = css(INK); g.fillRect(6, y - z * .64, wd + 14 + (cursor ? z * .4 : 0), z * .86); print(g, s, 12, y, z, white ? '#fff' : css(A)); if (cursor && (t * 3 % 1 < .6 || s.length < full.length)) { g.fillStyle = css(A); g.fillRect(14 + wide(s) * z, y - z * .52, z * .34, z * .58); } y += z * .86; };
      if (sticky) row(sticky, true, !rows.length); rows.forEach((l, i) => row(l, i === rows.length - 1 && !sticky, i === rows.length - 1));
      if (!start) signal(z, y + 3, B.kind === 'out' ? 1 - clamp((t - B.t0) / Math.max(1, B.t1 - B.t0)) : p, t, S);
    }
    // the signal: how far the part is, a line for every twelfth. The filled ones jump with the music
    function signal(z, y, p, t, S) { const q = Math.min(22, z), x = 12 + wide('  signal ') * q, n = 12; g.fillStyle = css(INK); g.fillRect(6, y - q * .5, x + n * 9, q + 4); print(g, '  signal ', 12, y + q * .26, q, css(A)); for (let i = 0; i < n; i++) { const v = S.hear ? clamp(S.hear(t, i / (n - 1)) + S.kick * .4 * rnd(i)) : 0, lit = i < Math.floor(p * n), now = i === Math.floor(p * n), H = lit ? 10 + 3 * Math.round(v * 2) : 3, hop = lit ? 0 : 3 * Math.round(v * 1.2); g.fillStyle = lit ? css(A) : now && (t * 3 % 1 < .5 || still.matches) ? BONE : blend(INK, A, .6); g.fillRect(x + i * 9, y + q * .5 - hop - (now ? 10 : H), 3, now ? 10 : H); } }

    // ---- Wall: the sky behind the ridges fills with the hard syllable, outwards from the word. The next one spreads over it, and the
    // last one burns out copy by copy. White runs along its edge at most three times a second, however fast the rapping is
    function wall(t, P, near, head) {
      const e = box.art, roof = P.top; if (!wv.parentNode) e.cv.after(wv); wg.setTransform(k, 0, 0, k, 0, 0); wg.clearRect(0, 0, w, h); walled = true; let lit = -9; const L = near.filter(q => q.m >= STRONG && t >= q.h).map(q => { const white = q.h - lit > .34; if (white) lit = q.h; return { q, white }; }).slice(-2), z = 30, rh = z * .66; if (!L.length) return;
      wg.save(); wg.beginPath(); wg.rect(0, 0, w, h); if (e.sun) wg.arc(e.sun.x * e.c, e.sun.y * e.c, e.sun.r * e.c + 3, 0, TAU); wg.clip('evenodd'); wg.font = `${z}px ${FONT}`; const spread = q => (t - q.h) * 2200;
      L.forEach(({ q, white }, i) => { const next = L[i + 1]?.q, x = q.x.replace(/[^\p{L}\p{N}']/gu, '') || q.x, cw = (wide(x) + .4) * z, mid = q => { const p = P.find(p => p.q === q); return p ? p.x + p.w / 2 : w / 2; }, cx = mid(q), nx = next && mid(next), left = t - Math.max(q.e, q.h + .25), fresh = 1.25 - .35 * clamp((t - q.h) / .3);
        for (let r = 0, y = roof - 6; y > head + 8; r++, y -= rh) for (let j = 0, X = (r % 2) * -cw / 2; X < w; j++, X += cw) { const d = Math.hypot(X + cw / 2 - cx, y - roof), n = rnd(r * 31 + j * 7 + q.t * 10); if (d > spread(q) || left > n * .45 || (next && Math.hypot(X + cw / 2 - nx, y - roof) < spread(next) + 40)) continue; wg.fillStyle = white && spread(q) - d < 110 ? '#fff' : blend(INK, A, clamp((.3 + .5 * n) * fresh * .8)); wg.fillText(x, X, y); } });
      wg.restore();
    }

    const noMask = () => { if (box.art) box.art.mask = null; maskKey = ''; };
    // the letters as pixels of the land, which falls into shadow behind them
    function mask(P, n, bv) {
      const e = box.art; if (!e || !e.S) return; const key = `${at}|${n}|${bv ? bv.length : 0}|${e.w}x${e.h}`; if (key === maskKey) return; maskKey = key; const W = e.w, H = e.h; if (mv.width !== W || mv.height !== H) { mv.width = W; mv.height = H; } else mg.clearRect(0, 0, W, H); mg.fillStyle = '#fff';
      P.forEach((p, i) => { mg.font = `${p.s / e.c}px ${FONT}`; const s = p.L.slice(0, n[i]).join(''); if (s) mg.fillText(s, p.x / e.c, p.y / e.c); if (n[i] < p.L.length) mg.fillRect((p.x + wide(s) * p.s) / e.c, (p.y - 3) / e.c, (p.w - wide(s) * p.s) / e.c, 1); }); if (bv) { mg.font = `${20 / e.c}px ${FONT}`; mg.fillText(bv, P.bvx / e.c, P.bvy / e.c); }
      const a = mg.getImageData(0, 0, W, H).data, d = new Uint8Array(W * H); let any = false; for (let i = 0; i < d.length; i++) if (a[i * 4 + 3] > 90) { d[i] = 1; any = true; } e.mask = any ? { W, H, d } : null;
    }

    const self = { el: cv, hole: null, clear() { g.clearRect(0, 0, cv.width, cv.height); if (walled) { wg.clearRect(0, 0, wv.width, wv.height); walled = false; } self.hole = null; noMask(); if (box.art) box.art.pause = null; up = null; at = -1; }, off() { self.clear(); cv.remove(); wv.remove(); },
      // before the land is drawn: is this a long part?
      plan(M, t, off) {
        size(); const s = window.OrbitEar && OrbitEar.song ? OrbitEar.song(current().id) : null, len = P.duration || current().duration || 0, k0 = V.of(current(), M), id = `${M.lines.length}|${M.lines[0]?.t}|${Math.round(len)}|${s ? s.version : ''}|${s && s.tags ? s.tags.length : 0}|${k0}|${off.toFixed(1)}`; if (id !== sig) { sig = id; kind = k0; set(M, s, len, off); }
        self.shift = off; t -= off;
        if (box.art) box.art.pause = breaks.find(b => t >= b.c0 - .1 && t < b.t1 + (b.kind === 'out' || b.kind === 'all' ? 9 : 1.2)) || null;
      },
      // after it: the letters of this moment. head: where the header ends
      draw(at0, head) {
        let t = at0 - (self.shift || 0);
        g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); if (walled) { wg.setTransform(k, 0, 0, k, 0, 0); wg.clearRect(0, 0, w, h); walled = false; } self.hole = null; g.textBaseline = 'alphabetic'; const e = box.art, S = e && e.S || {}, B = e && e.pause, s = S.s;
        if (B && t >= B.c0 && t < B.t1 - .02) { noMask(); up = null; at = -1; prompt(B, t, S, head); for (const [n, x, y, a] of S.labels || []) { const X = x * e.c, Y = y * e.c; g.globalAlpha = Math.min(1, a * 1.3); g.fillStyle = css(INK); g.fillRect(X, Y - 9, wide(n) * 19 + 8, 17); print(g, n, X + 4, Y + 5, 19, BONE); g.globalAlpha = 1; } return; }
        const hold = B && B.t1 > t; t = at0;
        let j = -1; if (at >= 0 && at < seq.length && seq[at].t <= t) j = at; while (j + 1 < seq.length && seq[j + 1].t <= t) j++;
        // the next words are set out as soon as these have been sung, so they can be read coming
        const n1 = seq[j + 1]; if (n1 && t > (seq[j]?.e ?? 0) + .08 && n1.t - t < .7 && !hold) j++; const c = seq[j], next = seq[j + 1], gap = next ? next.t - (c?.e ?? 0) : 0; if (!c || t > c.e + (gap > 3 ? .7 : 1.6)) { noMask(); up = null; at = -1; return; }
        const zone = room(), zk = zone.map(v => Math.round(v / 6)).join(); if (j !== at || !up || up.zk !== zk) {
          if (j !== at || !up) { const top = Math.max(...c.ws.flatMap(x => x.sy.map(q => q.m))), loud = s ? (s.band(c.t + .2, .4) + s.band(c.t + .2, .55)) / 2 - .5 : 0; c.look ??= !still.matches && rapped(s, c) ? 'Wall' : top + loud * .2 >= .8 ? 'Double' : 'Now'; }
          at = j; const z = [...zone]; if (c.bv) z[3] -= 22; up = lay(c.ws, z, ...LOOKS[c.look]); up.zk = zk; if (c.bv) { up.bv = c.bv.words.map(q => q.w); const all = up.bv.join(' '); up.bz = Math.min(20, (zone[1] - zone[0]) / wide(all)); up.bvx = (zone[0] + zone[1] - wide(all) * up.bz) / 2; up.bvy = up.bottom + 18; } maskKey = '';
        }
        const look = c.look, soft = look !== 'Wall', N = up.map(p => typed(p, t)); let bv = ''; if (up.bv) { bv = c.bv.words.filter(q => t >= q.t).map(q => q.w).join(' '); if (bv) print(g, bv, up.bvx, up.bvy, up.bz, css(A)); }
        if (look === 'Wall') { const was = seq[j - 1], near = [...(was && was.look === 'Wall' && c.t - was.e < 1 ? was.ws : []), ...c.ws].flatMap(x => x.sy); wall(t, up, near, head); }
        up.forEach((p, i) => {
          const q = p.q, n = N[i], strong = q.m >= STRONG, live = t >= q.t && t < q.e, age = t - q.h, s = p.L.slice(0, n).join('');
          if (n < p.L.length) { g.fillStyle = blend(INK, A, .75); for (let x = p.x + wide(s) * p.s, m = n; m < p.L.length; m++) { const cw = wide(p.L[m]) * p.s; g.fillRect(x + cw * .1, p.y - 2, cw * .74, Math.max(2, p.s * .05)); x += cw; } } if (!n) return;
          if (look === 'Double') { const f = fade(age, .4); if (strong && !still.matches) { const m = p.x + p.w * p.from; g.save(); g.translate(m, p.y); g.scale(1 + .06 * f, 1 + .34 * f); g.translate(-m, -p.y); } print(g, s, p.x, p.y, p.s, strong ? (live ? '#fff' : blend(A, [243, 239, 230], .25)) : live ? BONE : '#b5a79c', strong ? .25 + .45 * f : 0); if (strong && !still.matches) g.restore(); }
          else if (look === 'Wall') { if (strong) { g.fillStyle = css(INK); g.fillRect(p.x - 3, p.y - p.s * .62, p.w + 6, p.s * .68); } print(g, s, p.x, p.y, p.s, strong ? '#fff' : live ? BONE : '#d9b9a8', strong ? .15 + .4 * fade(age, .2) : 0); }
          else print(g, s, p.x, p.y, p.s, live ? '#fff' : '#ffd9c8', live ? .25 + .3 * fade(age, .2) * q.m : .12);
        });
        let z = 0; up.forEach((p, i) => { if (t >= p.q.t) z = i; }); const p = up[z], on = t >= p.q.t && t < p.q.e; if (on || still.matches || t % 1 < .5) { const m = on && !still.matches ? 1 + .3 * p.q.m * fade(t - p.q.h, .15) : 1, x = p.x + wide(p.L.slice(0, N[z]).join('')) * p.s; g.fillStyle = css(A); g.fillRect(x + p.s * .04, p.y - p.s * .56 * m, p.s * .33 * (on && !still.matches ? 1 + .35 * p.q.m * clamp((t - p.q.t) / (p.q.e - p.q.t)) : 1), p.s * .56 * m); }
        self.hole = [Math.min(...up.map(p => p.x)) - 12, up.top - 2, Math.max(...up.map(p => p.x + p.w + p.s * .4)) + 12, (up.bv ? up.bvy + 4 : up.bottom) + 2]; if (!still.matches) mask(up, N, bv); else noMask();
      } };
    Object.defineProperty(self, 'state', { get: () => ({ at, look: seq[at]?.look, up, breaks, seq }) }); return self;
  };
})();
