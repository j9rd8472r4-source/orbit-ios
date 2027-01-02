'use strict';
// Orbit desktop, the Terminal lyrics style: a log of timed lines. The line being sung is large; each word fills with
// red as it is sung, with a thin line under it. A pause shows a bar that fills until the next line. Click a line to jump
// there, or a word in the line being sung to go back or ahead to that word; scroll to read ahead, and it goes back to the song by itself. Used by lyrics.js (as its "term" style) and by the full player.
(() => {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), at = (M, t) => { let i = -1; while (i + 1 < M.lines.length && M.lines[i + 1].t <= t) i++; return i; };
  const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, words = ws => ws.map(w => `<span>${esc(w.w)}</span>`).join(' ');
  window.OrbitTermLyrics = {
    mount(el, M) {
      el.innerHTML = `<div class="tl"><div class="tl-in">${M.lines.map((l, i) => `<button type="button" class="tl-l" data-i="${i}"><time>${mmss(l.t)}</time><p dir="auto">${words(l.words)}${l.bv ? `<small>${words(l.bv.words)}</small>` : ''}</p></button>`).join('')}</div><div class="tl-gap" aria-hidden="true"><i></i><span></span></div></div>`;
      this.box = el.querySelector('.tl'); this.in = el.querySelector('.tl-in'); this.gap = el.querySelector('.tl-gap'); this.L = [...el.querySelectorAll('.tl-l')]; this.W = this.L.map(n => [...n.querySelectorAll('p > span')]); this.B = this.L.map(n => [...n.querySelectorAll('small > span')]); this.y = null; this.i = -9; this.free = 0; this.push = 0;
      this.box.onwheel = e => { e.preventDefault(); this.push = clamp(this.push + e.deltaY, -(this.y || 0), Math.max(0, this.in.offsetHeight - (this.y || 0) - 80)); this.free = performance.now() + 3500; };
      this.box.onfocusin = e => { const l = e.target.closest('.tl-l'); if (l && l.matches(':focus-visible')) { this.push = l.offsetTop - this.box.clientHeight * .36 - (this.y || 0); this.free = performance.now() + 3500; } };
    },
    frame(t, M, o) {
      const i = at(M, t), l = M.lines[i], next = M.lines[i + 1], wait = next ? next.t - t : 0, from = l ? l.end : 0, pause = !!next && t > from + .4 && next.t - from > 3, H = this.box.clientHeight; if (!H) return;
      if (i !== this.i) { this.i = i; this.L.forEach((n, k) => { n.classList.toggle('now', k === i); n.classList.toggle('past', k < i); k === i ? n.setAttribute('aria-current', 'true') : n.removeAttribute('aria-current'); if (k !== i) this.W[k].forEach(w => { w.className = ''; }); }); }
      for (let k = Math.max(0, i - 2); k <= Math.min(i + 2, M.lines.length - 1); k++) { const b = M.lines[k].bv; if (b) this.B[k].forEach((n, z) => n.classList.toggle('on', t >= b.words[z].t && (k === i || t < b.end + .6))); }   // sung over the next line, or before its own
      if (l) { let last = -1; const cut = window.OrbitVibe?.syl;
        // the line being sung is split into its syllables: the one being sung stands up, and a held one keeps growing until it ends
        if (cut && this.cutOf !== `${i}|${M.version || 0}`) { this.cutOf = `${i}|${M.version || 0}`; this.S = this.W[i].map((n, k) => { n.innerHTML = cut(l.words[k]).map(q => `<i>${esc(q.x)}</i>`).join(''); return [...n.children]; }); }
        if (cut) l.words.forEach((w, k) => cut(w).forEach((q, z) => { const n = this.S[k][z], now = t >= q.t && t < q.e, c = now ? (q.e - q.t > .45 ? 'now long' : 'now') : t >= q.t ? 'was' : ''; if (n.className !== c) n.className = c; if (now) n.style.setProperty('--p', clamp((t - q.t) / (q.e - q.t)).toFixed(2)); })); l.words.forEach((w, k) => { if (t >= w.t) last = k; }); this.W[i].forEach((w, k) => { const c = k < last || (k === last && t >= l.words[k].t + l.words[k].d) ? 'on' : k === last ? 'on tip' : ''; if (w.className !== c) w.className = c; if (k === last) w.style.setProperty('--p', window.OrbitLyrics.wp(l.words[k], t).toFixed(2)); }); }
      this.box.classList.toggle('pause', pause); if (pause) { const n = Math.round(clamp((t - from) / (next.t - from)) * 24), s = Math.ceil(wait); this.gap.style.setProperty('--n', n); const q = this.gap.lastChild, x = `${s} s`; if (q.textContent !== x) q.textContent = x; }
      const ref = this.L[Math.max(0, i)], goal = Math.max(-H * .36, ref.offsetTop - H * .36 + (pause && l ? ref.offsetHeight * .5 : 0)); const ms = performance.now(); if (this.y == null || o.rm || ms - this.ms > 1000) this.y = goal; this.ms = ms; this.y += (goal - this.y) * .13; if (performance.now() > this.free) this.push *= o.rm ? 0 : .86; if (Math.abs(this.push) < .5) this.push = 0;
      const y = this.y + this.push; this.in.style.transform = `translate3d(0,${(-y).toFixed(1)}px,0)`; this.gap.style.transform = `translate3d(0,${((l ? ref.offsetTop + ref.offsetHeight + 8 : ref.offsetTop - 34) - y).toFixed(1)}px,0)`;
    },
    tap(e, M) { const l = e.target.closest('.tl-l'); if (!l) return null; const L = M.lines[+l.dataset.i], w = l.matches('.now') && e.target.closest('p > span'), k = w ? [...w.parentNode.children].indexOf(w) : -1; return (L.words[k]?.t ?? L.t) + .06; },
  };
})();
