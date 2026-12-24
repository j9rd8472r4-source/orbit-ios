'use strict';
// The lettering of the words in the full player's picture and the readouts over it (the desktop's, approved 2026-12-24), with places
// and sizes for a tall phone picture. words-term.js decides which words are up and where in them the singer is.
(() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), INK = '#0d0d0c', BONE = '#f3efe6', RED = '#ff6240', still = window.OrbitStill;
  // A syllable types itself out as it is sung, letter by letter behind the cursor, and glows like an old screen: it flares, splits into
  // colours and jumps on its first moment, by how hard it is sung, and the glow fades after it. What is still to come is a row of dashes.
  // st: 0 to come, 1 being sung, 2 sung; p: how far; m: how hard; age: seconds since it began
  function letter(s, st, p, m, age, all) {
    const L = [...s.word], n = st === 0 ? 0 : st === 2 || still.matches ? L.length : Math.min(L.length, Math.ceil(clamp(p * 2.2) * L.length)), key = st ? n : -1;
    if (s.shown !== key) { s.shown = key; s.innerHTML = `<s>${esc(L.slice(0, n).join(''))}</s><u>${esc(L.slice(n).join(''))}</u>`; if (all.at === s) s.firstChild.append(all.cur); }
    if (st === 1 && !still.matches) { const g = (Math.round((m * Math.exp(-age * 5) + .12) * 12) / 12).toFixed(2); if (s.glow !== g) s.style.setProperty('--g', (s.glow = g)); const x = age < .16 && m > .5 ? `${((Math.random() - .5) * .16 * m).toFixed(3)}em` : '0em'; if (s.jog !== x) s.style.setProperty('--x', (s.jog = x)); all.cur.style.transform = `scale(${(1 + (n === L.length ? p * .45 * m : 0)).toFixed(2)},${(1 + .25 * m * clamp(1 - age * 4)).toFixed(2)})`; }
  }
  // the lettering of the words that are up in pop (words-term.js, el)
  function lettering(pop, now, all) {
    const I = pop.querySelectorAll('.pw:not(.out) i'); if (!I.length) return; all.cur ??= Object.assign(document.createElement('b'), { className: 'cur' }); let at = I[0], live = false;
    const state = n => (n.classList.contains('now') ? 1 : n.classList.contains('was') || (n.classList.contains('in') && n.began) ? 2 : 0);
    for (const n of I) { n.word ??= n.textContent; const st = state(n); if (st && !n.began) n.began = now; if (st) { at = n; live = st === 1; } }
    all.at = at; for (const n of I) letter(n, state(n), +n.style.getPropertyValue('--p') || 0, clamp(+n.style.getPropertyValue('--m') || .3, .15), n.began ? (now - n.began) / 1000 : 0, all);
    if (all.cur.parentNode !== at.firstChild) at.firstChild.append(all.cur); if (!live) all.cur.style.transform = ''; all.cur.classList.toggle('idle', !live);
  }

  // ---- where things go. One set of measures for the readouts and the words, so they can't meet: the planet's frame at the top, the
  // meters and the log side by side above the sound wave at the bottom, and the words in between. When the picture is too low for all of
  // that (a small iPhone with the queue showing), the meters and the log step aside and the words get the room.
  const STRIP = 22, PANEL = 66, GAP = 10, ROOM = 58, SIDE = 12;
  function measures(box, heard) {
    const e = box.art, W = box.clientWidth, H = box.clientHeight; if (!e?.sun || !H) return null;
    const x = e.sun.x * e.c, y = e.sun.y * e.c, r = e.sun.r / 1.15 / (1 + (e.ear ? .2 : .1) * (e.kick || 0)) * e.c, under = H * (e.lowAt || .42) + reach(r, 1) + 8, bottom = H - (heard ? STRIP + 8 : 10), full = bottom - PANEL - GAP - under >= ROOM, w = (W - SIDE * 2 - GAP) / 2;
    return { W, H, x, y, r, under, full, bottom, floor: full ? bottom - PANEL - GAP : bottom, bars: full ? [SIDE, bottom - PANEL, w, PANEL] : null, log: full ? [SIDE + w + GAP, bottom - PANEL, w, PANEL] : null };
  }
  const reach = (r, k) => r * (1.5 + .28 * k);
  const hears = () => !still.matches && !!(window.OrbitEar && window.OrbitEar.now && window.OrbitEar.now());
  // [left, right, top, bottom] of the place for the words
  window.OrbitZone = box => { const q = measures(box, hears()); return q ? [14, q.W - 14, Math.min(q.under, q.floor - 40), q.floor] : [14, box.clientWidth - 14, box.clientHeight * .5, box.clientHeight - 10]; };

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
  function hud(g, m, d, s, t, hole, head) {
    const { W, H, x, y, bars, log: list } = m, r = reach(m.r, d.hit), top = Math.max(y - r, head + 2), end = s ? H - STRIP : H; g.clearRect(0, 0, W, H); g.lineWidth = 2; g.strokeStyle = g.fillStyle = RED; g.font = '600 12px Term, monospace'; g.textBaseline = 'middle';
    const line = (a, b, c, e) => { if (c - a < 4 && e - b < 4) return; g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke(); };
    g.globalAlpha = .5; g.setLineDash([3, 6]); line(0, y, x - r, y); line(x + r, y, W, y); if (hole && x > hole[0] && x < hole[2]) { line(x, y + r, x, hole[1]); line(x, hole[3], x, end); } else line(x, y + r, x, end); g.setLineDash([]); g.globalAlpha = 1;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const Y = b < 0 ? top : y + r; g.beginPath(); g.moveTo(x + a * r, Y - b * 10); g.lineTo(x + a * r, Y); g.lineTo(x + a * (r - 10), Y); g.stroke(); }
    const tw = 104, right = x + r + 8 + tw < W, tx = right ? x + r + 8 : x - r - 8 - tw, ty = y + 7; g.fillStyle = PLATE; g.fillRect(tx, ty, tw, 20); g.fillStyle = BONE; g.fillText(`x ${x.toFixed(0).padStart(3, '0')} y ${y.toFixed(0).padStart(3, '0')}`, tx + 5, ty + 10.5); if (t % 1 < .5) { g.fillStyle = RED; g.fillRect(tx + 92, ty + 4, 7, 12); }
    if (!list && log[0]) { g.fillStyle = PLATE; g.fillRect(tx, ty + 20, tw, 17); g.fillStyle = RED; g.fillText(log[0].slice(log[0].indexOf(' ') + 1), tx + 5, ty + 27.5); }   // no room for the log: its last line
    if (bars) {
      g.fillStyle = PLATE; g.fillRect(...bars); const n = Math.max(6, Math.floor((bars[2] - 56) / 9)); [['bass', 'low'], ['kick', 'kick'], ['snare', 'snare'], ['voice', 'voice']].forEach(([k, id], i) => { const v = d[id] ? level(id, d[id]) : 0, Y = bars[1] + 11 + i * 15; g.fillStyle = SUB; g.fillText(k, bars[0] + 7, Y); for (let j = 0; j < n; j++) { g.fillStyle = !s && P.playing && !still.matches ? (j === (performance.now() / 90 + i * 2 | 0) % n ? '#8a5a48' : '#3a332e') : j < v * n ? (j > n * .78 ? BONE : RED) : '#3a332e'; g.fillRect(bars[0] + 50 + j * 9, Y - 5, 7, 10); } });
    }
    if (list) { g.fillStyle = PLATE; g.fillRect(...list); log.forEach((l, i) => { g.fillStyle = i ? SUB : BONE; g.fillText(l, list[0] + 7, list[1] + 56 - i * 15); }); }
    if (!s) return;
    g.fillStyle = INK; g.fillRect(0, H - STRIP, W, STRIP); const n = Math.ceil(W / 7); for (let i = 0; i < n; i++) { const v = s.band(t - (n - 1 - i) * .02, .5 + .4 * Math.sin(i)), hh = Math.max(2, Math.round(v * 6) * 3); g.fillStyle = i > n - 6 ? BONE : RED; g.fillRect(i * 7 + 1, H - 2 - hh, 5, hh); }
  }

  // One for each picture (.fp-sky). step(pop, busy, d): draws the lettering and the readouts for this moment; busy: a finger is on the
  // picture, whose own label has the bottom then; pop: the words, or null
  window.OrbitRetro = box => {
    const cv = document.createElement('canvas'), g = cv.getContext('2d'), all = {}; cv.className = 'fp-hud'; cv.setAttribute('aria-hidden', 'true'); box.append(cv); let w = 0, h = 0, last = 0;
    return { el: cv, box, step(pop, busy, d, head, M) {
      const now = performance.now(); if (pop) lettering(pop, now, all); if (now - last < 15) return; last = now; cv.classList.toggle('hush', busy);
      const k = Math.min(devicePixelRatio || 1, 1.5), W = box.clientWidth, H = box.clientHeight; if (w !== W || h !== H) { w = W; h = H; cv.width = W * k; cv.height = H * k; g.setTransform(k, 0, 0, k, 0, 0); }
      const s = hears() ? window.OrbitEar.song(current().id) : null, m = measures(box, !!s), t = songClock(), now0 = P.playing && s ? levels(s, t, M) : null; look(t, now0); if (!m) return;
      const up = pop && pop.querySelector('.pw:not(.out)'); if (up && !up.hole) { const o = box.getBoundingClientRect(), E = [...up.querySelectorAll('em,small')].map(n => { const c = n.children, a = c[0].getBoundingClientRect(), b = c[c.length - 1].getBoundingClientRect(); return [a.left, a.top, b.right, a.bottom]; }); if (E.length) up.hole = [Math.min(...E.map(r => r[0])) - o.left - 12, Math.min(...E.map(r => r[1])) - o.top - 2, Math.max(...E.map(r => r[2])) - o.left + 30, Math.max(...E.map(r => r[3])) - o.top + 2]; }
      hud(g, m, { ...NONE, ...now0, hit: d ? d.kick : 0 }, s, t + .02, up && up.hole, head);
    } };
  };
  window.OrbitRetro.measures = box => measures(box, hears()); window.OrbitRetro.log = log;
})();
