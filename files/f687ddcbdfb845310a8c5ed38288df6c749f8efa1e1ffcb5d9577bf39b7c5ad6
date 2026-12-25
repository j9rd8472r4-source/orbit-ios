'use strict';
// What goes on around the land in the full player (the desktop's background, approved 2026-12-24). The ridges and the planet are always
// the same. The song's look (vibes-term.js) sets the weather and the light on the horizon, and what Orbit hears in the song is drawn
// into the sky: struck notes are stars, the singer's melody is a line of light out of the planet, a moon keeps the beat on its ring.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  window.OrbitDress = ({ B8, mix, lift, BONE, INK }) => {
    const some = (e, n) => Math.round(n * clamp(e.w * e.h / 60000, .34, 1));   // a phone's picture is smaller: fewer of everything
    const rnd = i => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1, bay = (x, y) => B8[y & 7][x & 7], sat = c => Math.max(...c) - Math.min(...c), WARM = [255, 206, 120], HOT = [255, 190, 120];
    const pen = (e, o) => (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= e.w || y >= e.h) return; const j = (y * e.w + x) * 4; o[j] = c[0]; o[j + 1] = c[1]; o[j + 2] = c[2]; }, SQ = [[0, 0], [1, 0], [0, 1], [1, 1]], PLUS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    // squares that rise from the bottom and thin out on the way
    const embers = (e, o, n) => { const put = pen(e, o); for (let i = 0; i < n; i++) { const v = .5 + rnd(i + 9), y = 1 - (rnd(i + 60) + (e.up2 || 0) * v) % 1; if (y * 1.4 < bay(i, i * 3)) continue; const x = rnd(i) * e.w + Math.sin(e.t * 2 + i) * 3; for (const [p, q] of SQ) put(x + p, y * e.h + q, v > 1.1 ? HOT : e.a); } };
    const weather = {
      still: { back(e, o, dt) { e.fall = (e.fall || 0) + dt * (3 + 14 * e.voice); const put = pen(e, o); for (let i = 0; i < some(e, 110); i++) { const z = .4 + rnd(i) * .8, y = (rnd(i + 90) * e.h + e.fall * z) % (e.h * .72), x = rnd(i + 40) * e.w + Math.sin(e.t * .5 + i) * 4, c = mix(INK, BONE, .35 + .5 * z * (.6 + .4 * e.voice)); if (z > .95) for (const [p, q] of SQ) put(x + p, y + q, c); else put(x, y, c); } } },
      folk: { front(e, o) { const put = pen(e, o); for (let i = 0; i < some(e, 38); i++) { const x = rnd(i) * e.w + Math.sin(e.t * .5 + i * 2) * 8, y = e.h * (.4 + .5 * rnd(i + 40)) + Math.cos(e.t * .7 + i) * 4, l = Math.sin(e.t * 1.5 + i * 5) + .8 * e.voice + 1.2 * e.kick; if (l < .1) continue; put(x, y, BONE); if (l > .5) for (const [p, q] of PLUS) put(x + p, y + q, WARM); } } },
      dream: { back(e, o) { const put = pen(e, o); for (let i = 0; i < some(e, 60); i++) { const z = .3 + rnd(i), x = ((rnd(i + 30) * e.w - e.t * 3 * z) % e.w + e.w) % e.w, y = rnd(i + 70) * e.h * .6 + Math.sin(e.t * .4 + i) * 3, l = .5 * Math.sin(e.t * .8 + i * 3) + .5 * z + .6 * e.voice; if (l < .35) continue; put(x, y, mix(INK, BONE, Math.min(1, l))); if (l > .8) for (const [p, q] of PLUS) put(x + p, y + q, e.a); if (l > 1.15) for (const [p, q] of PLUS) put(x + 2 * p, y + 2 * q, mix(INK, e.a, .6)); } } },
      pop: { front(e, o, dt) { const put = pen(e, o); e.hop = Math.max(e.kick, (e.hop || 0) - dt * 2.2); e.fall = (e.fall || 0) + dt * 5; for (let i = 0; i < some(e, 44); i++) { const z = .4 + rnd(i + 9), y = (rnd(i + 60) * e.h + e.fall * z) % e.h - e.hop * e.h * .14 * z, x = rnd(i) * e.w + Math.sin(e.t * 1.3 + i) * 2, c = i % 3 === 0 ? BONE : i % 3 === 1 ? e.a : HOT; for (const [p, q] of SQ) if (z > .8 || !q) put(x + p, y + q, c); } } },
      rap: { front(e, o) { embers(e, o, some(e, 34)); }, back(e, o, dt) { e.up2 = (e.up2 || 0) + dt * (.07 + .5 * e.kick); } },
      rock: { front(e, o) { embers(e, o, some(e, 26)); }, back(e, o, dt) { e.up2 = (e.up2 || 0) + dt * (.12 + .7 * e.kick); e.go2 = (e.go2 || 0) + dt * (60 + 130 * e.kick + 60 * e.lift); const put = pen(e, o), c = mix(INK, BONE, .3 + .5 * e.flash); for (let i = 0; i < some(e, 70); i++) { const z = .6 + rnd(i) * .6, L = 3 + 6 * z, y = (rnd(i + 70) * e.h + e.go2 * z) % (e.h * .75), x = ((rnd(i + 5) * e.w * 1.3 - y * .35) % e.w + e.w) % e.w; for (let q = 0; q < L; q++) put(x + q * .35, y - q, c); } } },
      club: { back(e, o, dt) { e.go2 = (e.go2 || 0) + dt * (25 + 170 * e.kick + 60 * e.lift); const put = pen(e, o); for (let i = 0; i < some(e, 44); i++) { const z = .4 + rnd(i), x = e.w * 1.2 - (rnd(i + 5) * e.w * 1.2 + e.go2 * z) % (e.w * 1.3), y = rnd(i + 70) * e.h * .56, L = 5 + 14 * z * (.3 + e.kick); for (let q = 0; q < L; q++) if (1 - q / L > bay(x + q | 0, y | 0)) put(x + q, y, q < 2 ? BONE : mix(INK, e.a, .8)); } } },
    };
    // the light on the horizon is the sound itself: every column stands as high as its part of the spectrum, bass on the left. How bright
    // it is follows the part of the music that carries this look; the quiet one glows paler
    const LIGHT = { still: [.28, e => e.voice, .6], folk: [.3, e => .3 + .7 * e.voice], dream: [.3, e => .25 + .75 * e.voice, .25], pop: [.24, e => Math.max(e.kick, .7 * e.voice)], rap: [.22, e => Math.max(e.kick, .6 * e.voice)], rock: [.22, e => Math.max(e.kick, .8 * e.flash, .5 * e.voice)], club: [.24, e => Math.max(e.kick, .7 * e.low)] };
    const glow = (k, e, o) => {
      const [base, f, pale] = LIGHT[k], c = pale ? mix(e.a, BONE, pale) : e.a, H = Math.min(e.h, e.top + 6 | 0), l = f(e), dark = mix(INK, c, .34), mid = mix(INK, c, .62), hot = mix(c, BONE, .35);
      for (let x = 0; x < e.w; x++) { const v = e.ear ? e.ear.band(e.et, (x >> 2 << 2) / e.w) : .3; e.col[x] += (v - e.col[x]) * (v > e.col[x] ? .5 : .16); const up = H * clamp(base + (.18 + .62 * l) * e.col[x] + .22 * e.lift, .1, .92); for (let y = Math.max(0, H - up | 0); y < H; y++) { const k = 1 - (H - y) / up, b = bay(x, y); if (k * 1.5 * (.55 + .5 * l) > b) { const j = (y * e.w + x) * 4, q = k - .82 + .3 * l > b ? hot : k - .4 > b ? mid : dark; o[j] = q[0]; o[j + 1] = q[1]; o[j + 2] = q[2]; } } }
    };
    // what Orbit hears, drawn into the picture. Which of these stand out follows what leads the song just then (music-ear.js, drive().lead)
    const heard = {
      // struck notes become stars, placed by pitch and joined up in the order they were played
      back(e, o, d) { const put = pen(e, o), k = .35 + .65 * d.lead.notes; for (const n of e.notes || []) if (!n.used) { n.used = 1; e.con.push({ x: e.w * (.06 + .88 * n.n), y: e.h * (.44 - .38 * n.n + .08 * Math.sin(n.n * 40 + e.con.length)), t: e.t, v: n.v }); } e.con = e.con.filter(n => e.t - n.t < 2.6).slice(-9);
        e.con.forEach((n, i) => { const l = (1 - (e.t - n.t) / 2.6) * k, p = e.con[i - 1]; if (p) { const L = Math.max(Math.abs(n.x - p.x), Math.abs(n.y - p.y)); for (let q = 2; q < L - 1; q += 2) if (l * .9 > bay(q, i)) put(p.x + (n.x - p.x) * q / L, p.y + (n.y - p.y) * q / L, mix(INK, BONE, .5)); } if (l < .08) return; put(n.x, n.y, BONE); const r = 1 + Math.round(2 * n.v * l * (e.t - n.t < .25 ? 1.6 : 1)); for (let q = 1; q <= r; q++) for (const [a, b] of [[q, 0], [-q, 0], [0, q], [0, -q]]) put(n.x + a, n.y + b, q === r ? e.a : BONE); }); },
      // the singer's melody is a line of light that streams out of the planet, as high as they sing and as bright as they are loud;
      // a moon runs along the ring once a bar and comes past the front on the first beat
      front(e, o, d) {
        const put = pen(e, o), s = e.sun; if (!s) return; const T = e.et, k = .45 + .55 * d.lead.voice; if (e.mel.length && T < e.mel[0][0]) e.mel = []; if (!e.mel.length || T - e.mel[0][0] > .028) e.mel.unshift([T, d.pitch, d.voice]); if (e.mel.length > 170) e.mel.length = 170;
        let py = null; const x0 = s.x; for (let i = 0; i < e.mel.length; i++) { const [a, p, v] = e.mel[i], dx = (T - a) * 30, y = s.y + (.42 - p) * e.h * .55 * clamp(dx / 26); if (dx < s.r * 1.1) { py = y; continue; } for (const side of [-1, 1]) { const x = x0 + side * dx; if (x < 0 || x >= e.w || v < .1) continue; const l = v * k * (1 - dx / (e.w * .75)) * 1.6, lo = Math.min(y, py ?? y), hi = Math.max(y, py ?? y); for (let q = lo | 0; q <= hi; q++) { if (l > bay(x, q) * .7) put(x, q, l > .75 ? BONE : e.a); if (l > .5 && l - .3 > bay(x, q + 1)) put(x, q + 1, e.a); } } py = y; }
        const B = d.beat && e.ear.beats?.()?.[d.beat.i]; if (B) { const a = ((B[1] - 1 + d.beat.k) / 4) * Math.PI * 2 + Math.PI / 2, r = s.r / 1.15 * 1.72, x = Math.cos(a) * r, y = Math.sin(a) * r * .26, on = d.pulse > .5; if (Math.sin(a) > -.35) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (on || !(i && j)) put(s.x + x * .95 + y * .3 + i, s.y + y * .95 - x * .3 + j, on && B[1] === 1 ? e.a : BONE); }
      },
    };
    const dress = k => ({ make(e) { e.con = []; e.mel = []; e.col = new Float32Array(e.w); },
      back(e, o, dt) { e.now2 = e.ear ? window.OrbitEar.drive(e.et, window.OrbitEar.force()) : null; glow(k, e, o); weather[k].back?.(e, o, dt); if (e.now2) heard.back(e, o, e.now2); },
      front(e, o, dt) { weather[k].front?.(e, o, dt); if (e.now2) heard.front(e, o, e.now2); } });
    const all = Object.fromEntries(Object.keys(weather).map(k => [k, dress(k)])); return { of: k => all[k] || null, tint(e) { e.a = sat(e.A.glow) > 40 ? lift(e.A.glow, 225) : [255, 98, 64]; } };
  };
})();
