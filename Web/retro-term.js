'use strict';
// The readouts over the full player's picture (the desktop's, approved 2026-12-24), with places and sizes for a tall phone picture, and
// the place they leave for the words (words-term.js).
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), INK = '#0d0d0c', BONE = '#f3efe6', RED = '#ff6240', still = window.OrbitStill;
  // ---- where things go. One set of measures for the readouts and the words, so they can't meet: the planet's frame at the top, the
  // meters and the log side by side above the sound wave at the bottom, and the words in between. When the picture is too low for all of
  // that (a small iPhone with the queue showing), the meters and the log step aside and the words get the room.
  const STRIP = 22, PANEL = 66, GAP = 10, ROOM = 58, SIDE = 12;
  function measures(box, heard) {
    const e = box.art, W = box.clientWidth, H = box.clientHeight; if (!e?.sun || !H) return null;
    const x = e.sun.x * e.c, y = e.sun.y * e.c, r = e.sun.still * e.c, under = H * (e.lowAt || .42) + reach(r, 1) + 8, bottom = H - (heard ? STRIP + 8 : 10), full = bottom - PANEL - GAP - under >= ROOM, w = (W - SIDE * 2 - GAP) / 2;
    const dj = window.OrbitDJ?.room(box) || 0;
    return { W, H, x, y, r, under, full, bottom, dj, floor: full ? bottom - PANEL - GAP : Math.min(bottom, H - dj), bars: full ? [SIDE, bottom - PANEL, w, PANEL] : null, log: full ? [SIDE + w + GAP, bottom - PANEL, w, PANEL] : null };
  }
  const reach = (r, k) => r * (1.5 + .28 * k);
  const hears = () => !still.matches && !!(window.OrbitEar && window.OrbitEar.now && window.OrbitEar.now());
  // [left, right, top, bottom] of the place for the words
  window.OrbitZone = box => { const q = measures(box, hears()); return q ? [14, window.OrbitEgg?.up(box) ? q.W * .56 : q.W - 14, Math.min(q.under, q.floor - 40), q.floor] : [14, box.clientWidth - 14, box.clientHeight * .5, box.clientHeight - 10]; };

  const mmss = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`, SUB = '#b5b0a5', PLATE = '#0d0d0cf2', NONE = { low: 0, kick: 0, snare: 0, voice: 0 };
  // The log: what is heard, and everything you do to the song. Every song starts a new one, whose first lines say how you
  // got there, so it is never empty. look() is asked for all the time; after a while away (the player was closed) it doesn't guess at jumps.
  const log = [], seen = { id: null, index: -1, on: false, t: 0, at: 0, mark: 0, hit: {}, top: {} };
  const note = (t, what) => { log.unshift(`${mmss(Math.max(0, t))} ${what}`); log.length = Math.min(4, log.length); };
  function look(t, d) {
    const now = performance.now(), c = current(), away = now - seen.at > 1500, on = !!P.playing; if (!c) return; const len = P.duration || c.duration || 0;
    if (c.id !== seen.id || P.index !== seen.index) {
      const by = P.index - seen.index, ended = seen.len && seen.t > seen.len - 4, came = seen.id && !away; log.length = 0; if (came) note(t, ended ? 'next song' : by < 0 ? 'went back' : 'skipped'); note(t, on || P.loading ? 'start' : 'ready'); Object.assign(seen, { id: c.id, index: P.index, mark: Math.floor(t / 15), hit: {}, top: {} });
    } else if (!away) {
      const moved = t - (seen.t + (seen.on ? (now - seen.at) / 1000 : 0)); if (Math.abs(moved) > 1.5) { note(t, t < 1.5 && moved < 0 ? 'restart' : `jump ${moved > 0 ? '+' : '-'}${Math.round(Math.abs(moved))} s`); seen.mark = Math.floor(t / 15); }
      if (on !== seen.on) note(t, on ? 'play' : 'pause');
    }
    const m = Math.floor(t / 15); if (m > seen.mark && on) { note(t, len ? `${Math.round(t / len * 100)}% in` : `${m * 15} s in`); } seen.mark = m; Object.assign(seen, { on, t, at: now, len });
    // a hit counts by how loud that part has been in this song, so a soft song fills the log too
    if (d && on) for (const n of ['kick', 'snare', 'voice']) { const v = level(n, d[n]); if (v > .6 && !(seen.hit[n] > .6)) note(t, `${n.padEnd(5)} ${d[n].toFixed(2)}`); seen.hit[n] = v; }
  }
  // The meters read the sound itself: how high each part stands in this song, so a soft song moves them too. (drive() is for the
  // picture, and holds parts back on purpose.) The singer: as loud as the middle of the sound while a word is being sung.
  const levels = (s, t, M) => { let voice = s.singer(t).loud; if (!s.sung) { const l = M && M.lines.filter(l => l.t <= t).pop(), w = l && l.words && l.words.filter(w => w.t <= t).pop(); voice = w && t < w.t + Math.max(.15, w.d || 0) ? .25 + .75 * (s.band(t, .4) + s.band(t, .55)) / 2 : 0; } return { low: s.bass(t), kick: s.peak('kicks', t, .04, .14), snare: s.peak('snares', t, .04, .14), voice }; };
  const level = (n, v) => { const k = (seen.top[n] = Math.max(.12, v, (seen.top[n] || .12) * .9995)); return v / k; };

  // the readouts: what Orbit hears, over everything else. The lines of the crosshair stop at the words (hole)
  function hud(g, m, d, s, t, hole, head, alone) {
    const { W, H, x, y, bars, log: list } = m, r = reach(m.r, d.hit), top = Math.max(y - r, head + 2), end = s ? H - STRIP : H; g.clearRect(0, 0, W, H); g.lineWidth = 2; g.strokeStyle = g.fillStyle = RED; g.font = '600 12px Term, monospace'; g.textBaseline = 'middle';
    const line = (a, b, c, e) => { if (c - a < 4 && e - b < 4) return; g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke(); };
    const tw = 104, right = x + r + 8 + tw < W, tx = right ? x + r + 8 : Math.max(3, x - r - 8 - tw), ty = y + 7;
    if (!alone) { g.globalAlpha = .5; g.setLineDash([3, 6]); line(0, y, x - r, y); line(x + r, y, W, y); if (hole && x > hole[0] && x < hole[2]) { line(x, y + r, x, hole[1]); line(x, hole[3], x, end); } else line(x, y + r, x, end); g.setLineDash([]); g.globalAlpha = 1;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const Y = b < 0 ? top : y + r, X = clamp(x + a * r, 3, W - 3); g.beginPath(); g.moveTo(X, Y - b * 10); g.lineTo(X, Y); g.lineTo(X - a * 10, Y); g.stroke(); }
    g.fillStyle = PLATE; g.fillRect(tx, ty, tw, 20); g.fillStyle = BONE; g.fillText(`x ${x.toFixed(0).padStart(3, '0')} y ${y.toFixed(0).padStart(3, '0')}`, tx + 5, ty + 10.5); if (t % 1 < .5) { g.fillStyle = RED; g.fillRect(tx + 92, ty + 4, 7, 12); }
    }
    if (!list && log[0] && !alone) { g.fillStyle = PLATE; g.fillRect(tx, ty + 20, tw, 17); g.fillStyle = RED; g.fillText(log[0].slice(log[0].indexOf(' ') + 1), tx + 5, ty + 27.5); }   // no room for the log: its last line
    if (bars && !m.dj) {   // (MARS looks over the cover right there)
      g.fillStyle = PLATE; g.fillRect(...bars); const n = Math.max(6, Math.floor((bars[2] - 56) / 9)); [['bass', 'low'], ['kick', 'kick'], ['snare', 'snare'], ['voice', 'voice']].forEach(([k, id], i) => { const v = d[id] ? level(id, d[id]) : 0, Y = bars[1] + 11 + i * 15; g.fillStyle = SUB; g.fillText(k, bars[0] + 7, Y); for (let j = 0; j < n; j++) { g.fillStyle = !s && P.playing && !still.matches ? (j === (performance.now() / 90 + i * 2 | 0) % n ? '#8a5a48' : '#3a332e') : j < v * n ? (j > n * .78 ? BONE : RED) : '#3a332e'; g.fillRect(bars[0] + 50 + j * 9, Y - 5, 7, 10); } });
    }
    if (list) { g.fillStyle = PLATE; g.fillRect(...list); log.forEach((l, i) => { g.fillStyle = i ? SUB : BONE; g.fillText(l, list[0] + 7, list[1] + 56 - i * 15); }); }
    if (!s) return;
    g.fillStyle = INK; g.fillRect(0, H - STRIP, W, STRIP); const n = Math.ceil(W / 7); for (let i = 0; i < n; i++) { const v = s.band(t - (n - 1 - i) * .02, .5 + .4 * Math.sin(i)), hh = Math.max(2, Math.round(v * 6) * 3); g.fillStyle = i > n - 6 ? BONE : RED; g.fillRect(i * 7 + 1, H - 2 - hh, 5, hh); }
  }

  // One for each picture (.fp-sky). step(hole, busy, d): draws the readouts for this moment; busy: a finger is on the picture, whose own
  // label has the bottom then; hole: where the words are, or null
  window.OrbitRetro = box => {
    const cv = document.createElement('canvas'), g = cv.getContext('2d');  cv.className = 'fp-hud'; cv.setAttribute('aria-hidden', 'true'); box.append(cv); let w = 0, h = 0, last = 0;
    return { el: cv, box, step(hole, busy, d, head, M) {
      const now = performance.now(); if (now - last < 15) return; last = now; cv.classList.toggle('hush', busy);
      const k = Math.min(devicePixelRatio || 1, 1.5), W = box.clientWidth, H = box.clientHeight; if (w !== W || h !== H) { w = W; h = H; cv.width = W * k; cv.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); }
      const s = hears() ? window.OrbitEar.song(current().id) : null, m = measures(box, !!s), t = songClock(), now0 = P.playing && s ? levels(s, t, M) : null; look(t, now0); if (!m) return;
      hud(g, m, { ...NONE, ...now0, hit: d ? d.kick : 0 }, s, t + .02, hole, head, !!(box.art && box.art.pause && t < box.art.pause.t1 && t >= box.art.pause.c0));
    } };
  };
  window.OrbitRetro.measures = box => measures(box, hears()); window.OrbitRetro.log = log;
})();
