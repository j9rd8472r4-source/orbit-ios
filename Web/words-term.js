'use strict';
// Orbit for iPhone, the words of the song in the full player's picture (the desktop's player-fx.js, pop). A line is shown a few words at
// a time, set as large as it fits. Every syllable is its own piece: as heavy and large as it is sung, "in" from just before its moment,
// "now" while it is sung, "was" after. Backing words come in smaller underneath. In a long break the instruments take over the lettering: the notes as
// they are struck, the drums underneath. A song whose sound this phone can't read (a stream) says it's instrumental.
// How they look is the song's look (vibes-term.js, STYLE) and words-term.css. The lettering itself is retro-term.js.
(() => {
  const V = window.OrbitVibe, still = window.OrbitStill, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const SMALL = new Set("a an and are as at be been but by can cause cuz did do for from get got had has have he her his i i'd i'll i'm im in is it it's its just let like me my no not of oh on or our out she so than that that's the their them then there they this to too up us was we were what when who will with you you're your ya yeah uh de der die das und ich du ist la le les el los las un une ein eine y et en que es".split(' '));
  function sets(l, k) {   // the line in sets of a few words, and which of them carry it
    const have = (l.sets ??= {}); if (have[k]) return have[k]; const st = V.STYLE[k], out = []; let q = [], n = 0;
    const W = l.words.map((w, k) => { const c = w.w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''); return { w: w.w, t: w.t, d: w.d, k, sy: V.syl(w), small: SMALL.has(c) || c.length < 2, n: [...w.w].length }; });
    W.forEach((w, i) => { q.push(w); n += w.n + 1; const left = W.length - i - 1, next = W[i + 1]; if (left && (q.length >= st.most || n + next.n > st.chars || (left > 1 && q.length >= 2 && (/[,.!?;:]$/.test(w.w) || next.t - w.t - w.d > .7)))) { out.push(q); q = []; n = 0; } }); if (q.length) out.push(q);
    const hard = [], sung = w => Math.max(...w.sy.map(q => q.m)); W.map(w => [(w.small ? 0 : 1) * (.5 + Math.min(w.d, 1)) + w.n * .04 + (w.k === W.length - 1 ? .25 : 0) + (sung(w) - .5) * .9, w]).sort((x, y) => y[0] - x[0]).forEach(([v, w]) => { if (v > .55 && hard.every(h => Math.abs(h.t - w.t) > .42)) { hard.push(w); w.hard = true; } }); if (!hard.length && W.length) W[W.length - 1].hard = true;
    return (have[k] = out);
  }
  function rows(ws, w, h, cap, most, k) {   // where to break: the biggest lettering, with a word that carries the line alone in its row when that helps
    const N = ws.length, st = V.STYLE[k], sp = V.wide(k, ' '), wd = ws.map(x => V.wide(k, st.up ? x.w.toUpperCase() : st.low ? x.w.toLowerCase() : x.w)); let best = null;
    for (let m = 0; m < 1 << (N - 1); m++) { const R = [[0]]; for (let i = 1; i < N; i++) if (m >> (i - 1) & 1) R.push([i]); else R[R.length - 1].push(i); if (R.length > most) continue;
      let f = R.map(r => Math.min(cap, w / r.reduce((a, i) => a + wd[i] + sp, -sp))); if (st.even) f = f.fill(Math.min(...f)); const H = f.reduce((a, x) => a + x * st.lh, 0), z = Math.min(1, h / H); let v = 0; R.forEach((r, i) => { const F = f[i] * z; for (const q of r) { const x = ws[q]; v += Math.sqrt(x.n) * F * (st.even ? 1 : x.hard ? 2.3 : x.small ? .35 : 1); } if (r.length === 1 && ws[r[0]].small) v *= .8; }); if (st.even) v *= 1 - .06 * R.length; if (!best || v > best.v) best = { v, R: R.map(r => r.map(i => ws[i])), f: f.map(x => x * z) }; }
    return best;
  }
  // stage: the picture; room(): where words may go in it, [left, right, top, bottom] in px
  window.OrbitWords = (stage, url, room) => {
    const el = document.createElement('div'); el.className = 'pw-pop'; el.setAttribute('aria-hidden', 'true'); stage.append(el); let at = -1, box = null, W = [], B = [], bar = null, turn = 0, kind = '', seq = null, seqOf = null, seqEar = null;
    window.OrbitCoverTones(url).then(c => { if (c) el.style.setProperty('--a', `rgb(${c[0].map(Math.round)})`); });
    const clear = burst => { if (box && burst && !still.matches) { const old = box; old.classList.add('out'); setTimeout(() => old.remove(), 340); } else box?.remove(); bar?.remove(); box = bar = null; W = []; B = []; at = -1; };
    const lay = c => {
      const st = V.STYLE[kind], [x0, x1, y0, y1] = room(), bv = c.bv, w = x1 - x0, h = (y1 - y0) * (bv ? .74 : 1) * .98, best = rows(c.ws, w, h, clamp(h * .92, 26, 92), st.rows + 1, kind); turn = (turn + 1) % 3;
      box = document.createElement('div'); box.className = `pw s${turn}${c.inst ? ' inst' : ''}`; Object.assign(box.style, { left: `${x0}px`, width: `${w}px`, top: `${y0}px`, height: `${y1 - y0}px` });
      box.innerHTML = `<p dir="auto">${best.R.map((r, a) => `<em style="font-size:${best.f[a].toFixed(1)}px">${r.map(x => `<span>${x.sy.map(q => `<i style="--m:${q.m.toFixed(2)}">${esc(q.x)}</i>`).join('')}</span>`).join(' ')}</em>`).join('')}${bv ? `<small>${bv.words.map(q => `<b>${esc(q.w)}</b>`).join(' ')}</small>` : ''}</p>`;
      el.append(box); const N = [...box.querySelectorAll('span')], F = best.R.flat(); W = N.map((n, i) => ({ w: F[i], sy: [...n.children] })); B = [...box.querySelectorAll('small > b')];
      for (const e of box.querySelectorAll('em')) { const q = [...e.children], z = q[q.length - 1], r = (z.offsetLeft + z.offsetWidth - q[0].offsetLeft) / w; if (r > 1) e.style.fontSize = `${parseFloat(e.style.fontSize) / r - .5}px`; }
      void box.offsetWidth;
    };
    const land = (n, m) => { if (still.matches || !P.playing || m < .35) return; const soft = V.STYLE[kind].soft; n.animate([{ scale: 1 }, { scale: 1 + (soft ? .05 : .13) * m, offset: soft ? .4 : .18 }, { scale: 1 }], { duration: soft ? 620 : 240, easing: 'ease-out' }); };
    const wait = (from, next, t) => {
      if (!bar) { const [x0, x1, y0, y1] = room(); bar = document.createElement('div'); bar.className = 'pw-wait'; bar.innerHTML = '<b>instrumental<i class="cur idle"></i></b><s></s>'; Object.assign(bar.style, { left: `${x0}px`, width: `${x1 - x0}px`, top: `${y0}px`, height: `${y1 - y0}px` }); bar.style.setProperty('--h', `${y1 - y0}px`); el.append(bar); }
      bar.style.setProperty('--p', clamp((t - from) / (next - from)).toFixed(3));
    };
    // ---- the instruments, set like words. A note's n runs from 0 (the A two octaves below the tuning A) to 1, four octaves up.
    const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], heard = () => { const s = current() && window.OrbitEar && OrbitEar.song && OrbitEar.song(current().id); return s && s.between && (s.notes?.length || s.kicks?.length) ? s : null; };
    const spell = (ev, end) => { const out = []; let q = []; const flush = () => { if (q.length) out.push(q); q = []; }; ev.forEach(x => { if (q.length && (q.length > 4 || x.t - q[0].t > 2.2 || x.t - q[q.length - 1].t > .8)) flush(); q.push(x); }); flush();
      return out.map(g => g.map((x, i) => { const e = Math.min(g[i + 1]?.t ?? x.t + .7, end), m = clamp(.35 + x.v * .65); return { w: x.w, t: x.t, d: e - x.t, k: i, n: x.w.length, small: false, hard: m > .8, sy: [{ x: x.w, t: x.t, e, m, h: x.t }] }; })); };
    const play = (s, a, b) => {
      if (b - a < 4) return []; a += .5; b -= .9; const drums = [...s.between('kicks', a, b).map(e => ({ t: e.t, v: e.v, w: 'boom' })), ...s.between('snares', a, b).map(e => ({ t: e.t, v: e.v, w: 'clap' }))].sort((x, y) => x.t - y.t).filter((e, i, l) => !i || e.t - l[i - 1].t > .11);
      let last = -9; const notes = s.between('notes', a, b).filter(e => e.v > .25 && e.t - last > .11 && (last = e.t)).map(e => ({ t: e.t, v: e.v, w: KEYS[(45 + Math.round(e.n * 48)) % 12] })), lead = notes.length >= Math.max(3, (b - a) * .3), G = spell(lead ? notes : drums, b);
      return G.map((ws, i) => { const z = ws[ws.length - 1], e = Math.min(z.t + z.d, G[i + 1]?.[0].t ?? b), d = lead ? drums.filter(x => x.t >= ws[0].t && x.t < (G[i + 1]?.[0].t ?? e)).slice(0, 5) : []; return { ws, bv: d.length ? { words: d.map(x => ({ w: x.w, t: x.t })), end: e } : null, t: ws[0].t, e, inst: true }; });
    };
    const line = (M, s) => { const L = sung(M); if (!s) return L; const out = []; let from = 0; for (const c of L) { out.push(...play(s, from, c.t), c); from = Math.max(from, c.e); } out.push(...play(s, from, P.duration || current()?.duration || 0)); return out; };
    const sung = M => { const out = []; (M.lines || []).forEach(l => { const G = sets(l, kind); G.forEach((ws, j) => { const z = ws[ws.length - 1], bv = j === G.length - 1 && l.bv || null; out.push({ ws, bv, t: ws[0].t, e: Math.max(z.t + z.d, bv ? bv.end : 0) }); }); }); return out; };
    let deep = 0; const relay = () => { if (box || bar) clear(false); }; new ResizeObserver(relay).observe(stage); document.fonts?.ready.then(relay);
    return { el, clear, step(M, t) {
      const k = V.of(current(), M); if (k !== kind) { clear(false); kind = k; el.dataset.v = k; seqOf = null; } const ear = heard(); if (seqOf !== M || seqEar !== ear) { clear(false); seq = line(M, ear); seqOf = M; seqEar = ear; } const y1 = room()[3]; if (Math.abs(y1 - deep) > 4) { deep = y1; clear(false); }
      const lead = still.matches ? 0 : V.STYLE[kind].lead; let j = -1; if (at >= 0 && seq[at]?.t - lead <= t) j = at; while (j + 1 < seq.length && seq[j + 1].t - lead <= t) j++;
      // the next words are set out as soon as these have been sung, so they can be read coming
      if (seq[j + 1] && t > (seq[j]?.e ?? 0) + .08 && seq[j + 1].t - t < .7) j++; const c = seq[j], next = seq[j + 1], gap = next ? next.t - (c?.e ?? 0) : 0;
      if (!c || t > c.e + (gap > 3 ? .7 : 1.6)) { if (box) clear(P.playing); if (gap > 3 && next.t - t > .7) wait(c?.e ?? 0, next.t, t); else if (bar) clear(); return; }
      if (j !== at || !box) { const go = at >= 0 && j === at + 1 && P.playing; clear(go); at = j; lay(c); }
      W.forEach(({ w, sy }) => w.sy.forEach((q, i) => { const s = sy[i], now = t >= q.t && t < Math.min(q.e, w.sy[i + 1]?.t ?? q.e), v = `${t >= q.t - lead ? 'in' : ''}${now ? ' now' : t >= q.t ? ' was' : ''}${now && q.e - q.t > .45 ? ' long' : ''}`; if (t >= q.h && !s.landed) { s.landed = true; if (t < q.h + .2) land(s, q.m); } if (s.className !== v) s.className = v; if (now) s.style.setProperty('--p', clamp((t - q.t) / (q.e - q.t)).toFixed(2)); }));
      B.forEach((n, k) => { const v = t >= c.bv.words[k].t ? 'in' : ''; if (n.className !== v) n.className = v; });
    } };
  };
})();
