'use strict';
// Orbit Lab: lyric theatre (Lab › Lyrics style). Eight original typographic treatments (ported from the D4 visual lab)
// over one timing model, shown in Now playing's Lyrics view. "Classic (3.0)" keeps app.js's own list.
//
// The timing model, honestly labelled:
//  - lines come from LRCLIB's synced lyrics (line times). Word times are real only when the file has enhanced word stamps
//    (<mm:ss.xx>); otherwise each line's time is spread over its words by syllables, the last word held longer (labelled "estimated" in Teletype).
//  - text in brackets "(oh, oh)" is treated as a backing vocal: shown under the line, a beat later.
//  - empty lines and long pauses become instrumental gaps with a three-dot countdown to the next line.
//  - the clock is the player's position, interpolated between the app's updates while playing, plus a per-song offset
//    you can nudge in 0.25 s steps (kept per song). Tapping a line seeks the song there (offset included).
// Rendering: one requestAnimationFrame loop while the Lyrics view is open and visible; only the lines near the current
// one are restyled each frame. Every style keeps the words as real text (Projection and Split-flap mirror the line into
// a hidden live region for VoiceOver).
(function () {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const OFFKEY = 'orbit.lab.lyoff.';
  const offOf = id => { try { return +(localStorage.getItem(OFFKEY + id) || 0) || 0; } catch { return 0; } };
  const setOff = (id, v) => { try { if (Math.abs(v) < 0.01) localStorage.removeItem(OFFKEY + id); else localStorage.setItem(OFFKEY + id, v.toFixed(2)); } catch { /* private */ } };
  const fmt = t => { t = Math.max(0, t); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };
  const seamCss = () => getComputedStyle(document.documentElement).getPropertyValue('--seam').trim() || '#ff3b2a';
  function seamHexNow() { const g = document.createElement('canvas').getContext('2d'); g.fillStyle = '#ff3b2a'; g.fillStyle = seamCss(); const v = g.fillStyle; if (v[0] === '#') return v; const m = /(\d+),\s*(\d+),\s*(\d+)/.exec(v); return m ? '#' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('') : '#ff3b2a'; }

  // ---------------------------------------------------------------- the model
  // When each word of a line starts, before anyone has listened: by its syllables, at an ordinary pace, and the last word is held. Set on
  // 40 songs with known word times and checked on 39 others: the usual miss went from .22 to .17 s. Ends with the time the line is over.
  const beats = w => { const s = w.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), cjk = s.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/g); return Math.max(1, cjk ? cjk.length : ((s.length > 3 ? s.replace(/([^aeiouy])e$/, '$1') : s).match(/[aeiouy\u0430\u0435\u0438\u043e\u0443\u044b\u044d\u044e\u044f]+/g) || []).length); };
  function spread(ws, t, next) { const u = ws.map((w, i) => .24 * beats(w) + .03 + .04 * w.length + (i === ws.length - 1 ? .3 : 0)), need = u.reduce((a, b) => a + b, 0), k = Math.min(need, Math.max(.3, (next - t) * .95 - .1)) / need; let at = t; const out = [t]; for (const v of u) out.push(at += v * k); return out; }
  function build(ly, duration) {
    const raw = (ly && ly.synced) || [];
    const lines = [];
    let wordTimed = false;
    for (let i = 0; i < raw.length; i++) {
      const L = raw[i], t = Number(L.t); if (!Number.isFinite(t)) continue;
      let text = String(L.text || '');
      const nextT = (() => { for (let j = i + 1; j < raw.length; j++) if (Number.isFinite(Number(raw[j].t))) return Number(raw[j].t); return duration && duration > t ? Math.min(duration, t + 8) : t + 6; })();
      // enhanced LRC: <mm:ss.xx>word
      const stamps = [...text.matchAll(/<(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)>\s*([^<]*)/g)]; let own = Array.isArray(L.w) ? L.w : null;   // L.w: word times that came with the lyrics
      if (stamps.length) {
        own = [];
        stamps.forEach((m, k) => { const wt = +m[1] * 60 + +m[2], nt = k + 1 < stamps.length ? +stamps[k + 1][1] * 60 + +stamps[k + 1][2] : Math.min(nextT, wt + 1.2); m[3].trim().split(/\s+/).filter(Boolean).forEach((w, q, arr) => own.push(wt + (nt - wt) * q / arr.length)); });
      }
      text = text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
      if (!text) continue;   // an empty line: a gap (the previous line ends at its time)
      // backing vocals: bracketed parts, which keep their place in the line
      let all = []; text.split(/(\([^)]+\))/).forEach(part => { const b = /^\([^)]+\)$/.test(part); (b ? part.slice(1, -1) : part).split(' ').filter(Boolean).forEach(w => all.push({ w, b })); });
      if (!all.some(x => !x.b)) all = text.split(' ').map(w => ({ w, b: false }));
      const g = spread(all.map(x => x.w), t, nextT); if (own && own.length === all.length) { wordTimed = true; own.forEach((v, k) => { g[k] = v; });
        // the sung words end before the next line starts, however late the line was put; words in brackets may go over it
        const z = all.map(q => q.b).lastIndexOf(false), room = nextT - .1 - t, need = g[z] - t; if (need > room && room > .1) all.forEach((q, k) => { if (!q.b) g[k] = t + (g[k] - t) * room / need; }); } g.push(Math.max(g[all.length - 1] + .3, Math.min(g[all.length], nextT)));
      all.forEach((x, k) => { x.t = g[k]; x.d = Math.max(0.06, (g[k + 1] - g[k]) * 0.92); });
      const words = all.filter(x => !x.b), back = all.filter(x => x.b), mainText = words.map(x => x.w).join(' '), lastW = words[words.length - 1], end = lastW.t + lastW.d;
      const bv = back.length ? { text: back.map(x => x.w).join(' '), t: back[0].t, end: back[back.length - 1].t + back[back.length - 1].d, words: back, at: back.map(x => all.slice(0, all.indexOf(x)).filter(y => !y.b).length) } : null;
      lines.push({ i, t, end: Math.max(end, bv ? bv.end : 0), sungEnd: end, text: mainText, words, bv, next: nextT });
    }
    return { lines, wordTimed, dur: duration || (lines.length ? lines[lines.length - 1].next + 4 : 0) };
  }
  // Words in brackets go by their own time, not by their line's: each bracket is shown with whatever is on screen while it is sung, and is
  // carried on to the next words when it is sung over them. cards: [{ i: line, t, e }] in order, e: when its own words are over.
  function backs(M, cards) {
    const G = []; for (const l of M.lines) { let g = null; l.bv?.words.forEach((w, k) => { if (!g || l.bv.at[k] !== l.bv.at[k - 1]) G.push(g = { i: l.i, t: w.t, words: [] }); g.words.push(w); g.end = w.t + w.d; }); }
    for (const g of G) {
      let best = -1, most = 0; cards.forEach((c, j) => { const over = Math.min(g.end, cards[j + 1]?.t ?? 1e9) - Math.max(g.t, c.t); if (over > most) { most = over; best = j; } if (over > .35) (c.back ??= []).push(...g.words); });
      if (best < 0) { best = cards.findIndex(c => M.lines[c.i].i === g.i); if (best < 0) continue; cards[best].t = Math.max(cards[best - 1]?.e ?? 0, Math.min(cards[best].t, g.t)); }   // sung before the first words of all
      const c = cards[best]; if (!c.back?.includes(g.words[0])) (c.back ??= []).push(...g.words);
    }
    cards.forEach((c, j) => { c.bv = c.back ? { words: c.back } : null; if (c.back) c.e = Math.max(c.e, Math.min(cards[j + 1]?.t ?? 1e9, Math.max(...c.back.map(w => w.t + w.d)))); });
    return cards;
  }
  // the words in brackets sung at this moment, which may belong to the line before or after
  const backAt = (M, i, t, pre, post) => { for (const l of [M.lines[i], M.lines[i - 1], M.lines[i + 1]]) if (l && l.bv && t >= l.bv.t - pre && t < l.bv.end + post) return l.bv; return null; };
  function lineAt(M, t) { let lo = 0, hi = M.lines.length; while (lo < hi) { const m = (lo + hi) >>> 1; if (M.lines[m].t <= t) lo = m + 1; else hi = m; } return lo - 1; }
  function gapInfo(M, t) { const i = lineAt(M, t), ln = M.lines[i], nx = M.lines[i + 1] || null; const ended = !ln || t > ln.end + 0.4; const toNext = nx ? nx.t - t : Infinity; return { i, ln, nx, inGap: ended && toNext > 2.2 && toNext !== Infinity, toNext, before: i < 0 && !!nx, over: !nx && ended }; }
  const wp = (w, t) => clamp((t - w.t) / w.d);
  const countdownHTML = () => '<span class="cd"><i></i><i></i><i></i></span>';
  function setCountdown(el, g) { if (!el) return; const k = clamp(1 - (g.toNext - 0.2) / 3); el.querySelectorAll('i').forEach((d, j) => { d.style.opacity = k * 3 > j ? 1 : 0.25; }); }
  function fitText(n, maxW, maxH, min, max) { let lo = min, hi = max; for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2; n.style.fontSize = m + 'px'; if (n.scrollWidth <= maxW && n.scrollHeight <= maxH) lo = m; else hi = m; } n.style.fontSize = lo + 'px'; }
  const wordsHTML = (ws, cls = 'w') => ws.map(w => `<span class="${cls}" style="--p:0">${esc(w.w)} </span>`).join('');

  // ---------------------------------------------------------------- styles
  const ST = {};
  ST.reading = {
    mount(el, M, o) {
      // Orbit 4.4: extras under each line (translation, romanised), furigana over kanji, a Genius mark, right to left
      const x = o.x || {}, X = window.OrbitLyricExtras;
      const en = (l, i) => { const r = X && x.fur ? X.rubyText(l.text, x.fur) : null; return r ? `<span class="w ru" style="--p:0">${r}</span>` : this.skin === 'sung' ? syl(l.words) : wordsHTML(l.words); };
      const syl = ws => ws.map(w => `<span class="w" style="--p:0">${window.OrbitVibe.syl(w).map(q => `<i style="--m:${q.m.toFixed(2)}">${esc(q.x)}</i>`).join('')} </span>`).join('');
      const extra = i => `${x.rom && x.rom[i] ? `<p class="rd-rom">${esc(x.rom[i])}</p>` : ''}${x.tr && x.tr[i] && x.tr[i] !== M.lines[i].text ? `<p class="rd-tr">${esc(x.tr[i])}</p>` : ''}`;
      const gn = i => x.gen && x.gen.notes && x.gen.notes[i] ? `<button class="rd-gn" data-gn="${i}" aria-label="Genius note">G</button>` : '';
      el.innerHTML = `<div class="rd"><div class="rd-in">${M.lines.map((l, i) => `<div class="rd-l" data-i="${i}" dir="auto"><p class="rd-en">${en(l, i)}${gn(i)}</p>${extra(i)}${l.bv ? `<p class="rd-bv">${wordsHTML(l.bv.words)}</p>` : ''}</div>`).join('')}<div class="rd-gap">${countdownHTML()}</div></div></div>`;
      this.L = [...el.querySelectorAll('.rd-l')]; this.W = this.L.map(n => [...n.querySelectorAll('.rd-en .w')]); this.B = this.L.map(n => [...n.querySelectorAll('.rd-bv .w')]);
      this.in = el.querySelector('.rd-in'); this.gap = el.querySelector('.rd-gap'); this.el = el; this.y = null; this.cur = -9;
      // Orbit 4.5 (audit #3): the lyrics can be scrolled by hand. A finger takes over from the follow (with a flick
      // carrying on and slowing down); 2.5 s after letting go the view glides back to the line being sung.
      this.man = 0; this.vel = 0; this.drag = null;
      const rd = el.querySelector('.rd');
      const maxY = () => { const L = this.L[this.L.length - 1]; return L ? L.offsetTop : 0; };
      rd.addEventListener('touchstart', e => { if (e.touches.length !== 1) return; this.drag = { y0: e.touches[0].clientY, s0: this.y || 0, last: e.touches[0].clientY, at: performance.now() }; this.vel = 0; this.man = Infinity; }, { passive: true });
      rd.addEventListener('touchmove', e => {
        const d = this.drag; if (!d) return;
        const y = e.touches[0].clientY, now = performance.now(), dt = Math.max(8, now - d.at);
        this.vel = (d.last - y) / dt; d.last = y; d.at = now;
        const want = d.s0 - (y - d.y0), lo = -this.el.clientHeight * 0.25, hi = maxY();
        this.y = want < lo ? lo - (lo - want) * 0.35 : want > hi ? hi + (want - hi) * 0.35 : want;
        if (Math.abs(y - d.y0) > 6) this.moved = true;
        this.in.style.transform = `translate3d(0,${-this.y.toFixed(1)}px,0)`;
      }, { passive: true });
      const up = () => { if (!this.drag) return; this.drag = null; this.man = performance.now() + 2500; };
      rd.addEventListener('touchend', up, { passive: true });
      rd.addEventListener('touchcancel', up, { passive: true });
    },
    frame(t, M, o) {
      const g = gapInfo(M, t), cur = Math.max(0, g.i), box = this.el.clientHeight;
      if (!box) { this.y = null; return; }   // 4.4: not laid out yet (first open): wait instead of placing lines at 0
      const lo = Math.max(0, cur - 7), hi = Math.min(this.L.length - 1, cur + 7);
      const full = cur !== this.cur; this.cur = cur;
      for (let i = full ? 0 : lo; i <= (full ? this.L.length - 1 : hi); i++) {
        const n = this.L[i], l = M.lines[i], d = i - cur, on = i === g.i && !g.inGap;
        n.classList.toggle('on', on);
        n.style.opacity = on ? 1 : clamp(0.55 - Math.abs(d) * 0.12, 0.12);
        n.style.filter = o.rm || i === cur || Math.abs(d) > 7 ? 'none' : `blur(${Math.min(3, Math.abs(d) * 0.7)}px)`;
        const ws = this.W[i];
        if (ws.length === 1 && ws[0].classList.contains('ru')) { const p = i === g.i ? clamp((t - l.t) / Math.max(0.3, l.sungEnd - l.t)) : i < g.i ? 1 : 0; ws[0].style.setProperty('--p', p.toFixed(3)); ws[0].classList.toggle('s', p > 0); }
        else l.words.forEach((w, j) => { if (!ws[j]) return; const p = i === g.i ? wp(w, t) : i < g.i ? 1 : 0; ws[j].style.setProperty('--p', p.toFixed(3)); ws[j].classList.toggle('s', p > 0); if (on && this.skin === 'sung') window.OrbitVibe.syl(w).forEach((q, k) => { const c = t >= q.t ? (t < q.e ? 'in now' : 'in') : '', e = ws[j].children[k]; if (e && e.className !== c) e.className = c; }); });
        if (l.bv) { const bvEl = n.querySelector('.rd-bv'), show = (t >= l.bv.t - 0.3 && t < l.bv.end + 1.5) || i < g.i; bvEl.classList.toggle('show', show); l.bv.words.forEach((w, j) => this.B[i][j] && this.B[i][j].style.setProperty('--p', wp(w, t).toFixed(3))); }
      }
      const showGap = g.inGap || g.before; this.gap.style.display = showGap ? 'block' : 'none';
      if (showGap) { const ref = this.L[g.before ? 0 : cur]; this.gap.style.top = (g.before ? ref.offsetTop - 44 : ref.offsetTop + ref.offsetHeight + 4) + 'px'; setCountdown(this.gap, g); }
      if (this.drag) return;   // the finger has it
      const nowMs = performance.now();
      if (nowMs < this.man) {   // let go a moment ago: the flick carries on and slows; then back to the sung line
        if (Math.abs(this.vel) > 0.02) { this.y += this.vel * 16; this.vel *= 0.94; const hi = this.L.length ? this.L[this.L.length - 1].offsetTop : 0; this.y = Math.max(-box * 0.25, Math.min(hi, this.y)); this.in.style.transform = `translate3d(0,${-this.y.toFixed(1)}px,0)`; }
        return;
      }
      const tgt = this.L[cur].offsetTop - box * 0.28; if (this.y == null) this.y = tgt; this.y += (tgt - this.y) * (o.rm ? 1 : 0.14); this.in.style.transform = `translate3d(0,${-this.y.toFixed(1)}px,0)`;
    },
    tap(e, M) { const l = e.target.closest('.rd-l'); return l ? M.lines[+l.dataset.i].t : null; },
  };
  // Orbit 4.4: six styles, plain to big and bold. Bold (reading) is the default; Plain, Big, Serif (gold), Neon and
  // Chrome are skins of the same full-screen layout. The older looks stay in the code for saved choices.
  // Lab round 2: word by word (Chroma-style layout: the cover blurred behind, left-aligned lines, the sung line sharp)
  // and eight type treatments on the same layout. Each skin is only CSS (lab.css .sk-*); Split-flap also clacks the
  // line in. All original code.
  const SKINS = ['sung', 'plain', 'big', 'neon', 'inferno', 'hologram', 'chrome', 'blueprint', 'flap', 'frost', 'gold'];
  for (const k of SKINS) ST[k] = Object.assign(Object.create(ST.reading), { skin: k });

  ST.projection = {
    mount(el) { el.innerHTML = `<div class="pj"><canvas></canvas><p class="sr" aria-live="polite"></p></div>`; this.c = el.querySelector('canvas'); this.sr = el.querySelector('.sr'); this.g = this.c.getContext('2d'); this.el = el; this.last = -2; this.seam = seamHexNow(); this.seamAt = 0; },
    frame(t, M, o) {
      const c = this.c, w = this.el.clientWidth, h = this.el.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w || !h) return;
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
      if (performance.now() - this.seamAt > 1000) { this.seamAt = performance.now(); this.seam = seamHexNow(); }
      const g = this.g, seam = this.seam, gi = gapInfo(M, t); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
      { const dk = g.createRadialGradient(w * 0.5, h * 0.46, 10, w * 0.5, h * 0.46, Math.max(w, h) * 0.75); dk.addColorStop(0, 'rgba(4,4,8,.78)'); dk.addColorStop(1, 'rgba(4,4,8,.5)'); g.fillStyle = dk; g.fillRect(0, 0, w, h); }   // Lab round 2: projection light always reads, whatever the background
      if (gi.i !== this.last) { this.last = gi.i; this.sr.textContent = gi.ln ? gi.ln.text : ''; }
      const gr = g.createRadialGradient(w * 0.5, -h * 0.1, 10, w * 0.5, h * 0.4, h * 0.9); gr.addColorStop(0, seam + '30'); gr.addColorStop(1, '#00000000'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.save(); g.translate(w / 2, h * 0.46); g.transform(1, 0, -0.12, 1, 0, 0);
      const draw = (l, alpha, y, scale) => {
        const size = Math.min(w * 0.085, 50) * scale; g.font = `italic ${size}px "Instrument Serif", Georgia, serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
        const rows = [[]], max = w * 0.78; let x = 0; for (const wd of l.words) { const ww = g.measureText(wd.w + ' ').width; if (x + ww > max && rows[rows.length - 1].length) { rows.push([]); x = 0; } rows[rows.length - 1].push([wd, x, ww]); x += ww; }
        rows.forEach((r, ri) => { const rw = r.reduce((a, q) => a + q[2], 0), yy = y + (ri - (rows.length - 1) / 2) * size * 1.1; for (const [wd, x0] of r) { const p = wp(wd, t), heat = l === gi.ln ? (p > 0 ? Math.max(0.25, 1 - (t - wd.t - wd.d) * 0.35) : 0.1) : alpha * 0.25;
          g.shadowColor = seam; g.shadowBlur = 24 * heat * (o.rm ? 0.5 : 1); g.fillStyle = `rgba(255,${200 + 55 * heat | 0},${170 + 85 * heat | 0},${Math.min(1, 0.15 + heat)})`; g.fillText(wd.w, x0 - rw / 2, yy); } });
      };
      const prev = M.lines[gi.i - 1]; if (prev && !gi.inGap) draw(prev, 0.4, -h * 0.22, 0.62);
      if (gi.ln && !gi.inGap) draw(gi.ln, 1, 0, 1);
      const bv = backAt(M, gi.i, t, .2, .6); if (bv) { g.shadowBlur = 18; g.shadowColor = '#7aa8ff'; g.fillStyle = '#bcd2ff'; g.font = `500 ${Math.min(w * 0.045, 24)}px "Space Grotesk"`; g.textAlign = 'center'; g.fillText(bv.text, 0, h * 0.2); }
      if (gi.inGap || gi.before) { g.shadowBlur = 20; g.shadowColor = seam; g.fillStyle = '#fff'; const k = clamp(1 - (gi.toNext - 0.2) / 3); for (let j = 0; j < 3; j++) { g.globalAlpha = k * 3 > j ? 1 : 0.25; g.beginPath(); g.arc((j - 1) * 28, 0, 7, 0, 7); g.fill(); } g.globalAlpha = 1; }
      g.restore();
      if (!o.rm) { g.shadowBlur = 0; g.fillStyle = '#ffffff40'; for (let k = 0; k < 40; k++) { const s = (k * 97.13) % 1, x = (s * 13.7 % 1) * w, y = ((k * 0.0731 + t * 0.01 * (1 + s)) % 1) * h; g.fillRect(x, y, 1.5, 1.5); } }
    },
  };
  ST.depth = {
    mount(el, M) { el.innerHTML = `<div class="dp"><div class="dp-cam">${M.lines.map((l, i) => `<div class="dp-l" data-i="${i}">${l.words.map(w => `<span class="w">${esc(w.w)}</span>`).join(' ')}${l.bv ? `<em>${esc(l.bv.text)}</em>` : ''}</div>`).join('')}</div></div>`; this.L = [...el.querySelectorAll('.dp-l')]; this.W = this.L.map(n => [...n.querySelectorAll('.w')]); this.z = null; },
    frame(t, M, o) {
      const g = gapInfo(M, t), cur = Math.max(0, g.i), f = g.ln ? clamp((t - g.ln.t) / Math.max(0.3, g.ln.end - g.ln.t)) : 0, tgt = cur + (g.inGap ? 0.6 : f * 0.35);
      if (this.z == null) this.z = tgt; this.z += (tgt - this.z) * (o.rm ? 1 : 0.06);
      const lo = Math.max(0, Math.floor(this.z) - 3), hi = Math.min(this.L.length - 1, Math.ceil(this.z) + 6);
      this.L.forEach((n, i) => {
        if (i < lo || i > hi) { if (n.style.opacity !== '0') { n.style.opacity = '0'; n.style.transform = 'translate3d(0,0,-4000px)'; } return; }
        const d = i - this.z; const x = (i % 2 ? 1 : -1) * 6 * Math.min(1, Math.abs(d)), z = -d * 520, y = d > 0 ? -d * 90 : -d * 220;
        n.style.transform = `translate3d(${x.toFixed(2)}%, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateX(${d < 0 ? (-d * 14).toFixed(2) : 0}deg)`;
        n.style.opacity = d < -1 ? 0 : d < 0 ? (1 + d).toFixed(3) : clamp(0.55 - d * 0.2, 0).toFixed(3);
        n.style.filter = d > 0.5 && !o.rm ? `blur(${Math.min(6, d * 2).toFixed(1)}px)` : 'none'; n.classList.toggle('on', i === g.i && !g.inGap);
        M.lines[i].words.forEach((w, j) => this.W[i][j] && this.W[i][j].classList.toggle('sung', i < g.i || (i === g.i && t >= w.t)));
        const em = n.querySelector('em'); if (em) em.classList.toggle('show', t >= M.lines[i].bv.t - 0.2 && (i === g.i || t < M.lines[i].bv.end + 0.6));
      });
    },
    tap(e, M) { const l = e.target.closest('.dp-l'); return l ? M.lines[+l.dataset.i].t : null; },
  };
  ST.giant = {
    mount(el) { el.innerHTML = `<div class="gi"><p class="gi-bv"></p><p class="gi-w"></p><p class="gi-next"></p></div>`; this.el = el; this.w = el.querySelector('.gi-w'); this.bv = el.querySelector('.gi-bv'); this.nx = el.querySelector('.gi-next'); this.last = null; },
    frame(t, M, o) {
      const g = gapInfo(M, t); let cw = null, nw = null; if (g.ln && !g.inGap) { for (const w of g.ln.words) if (t >= w.t) cw = w; const k = g.ln.words.indexOf(cw); nw = g.ln.words[k + 1] || (g.nx && g.nx.words[0]); }
      const txt = cw ? cw.w : (g.inGap || g.before) ? String(Math.max(1, Math.ceil(g.toNext))) : '';
      if (txt !== this.last) { this.last = txt; this.w.textContent = txt; this.w.classList.remove('in'); void this.w.offsetWidth; if (!o.rm) this.w.classList.add('in'); fitText(this.w, this.el.clientWidth * 0.84, this.el.clientHeight * 0.5, 36, 360); }
      this.nx.textContent = nw ? nw.w : ''; this.bv.textContent = (backAt(M, g.i, t, .2, .6) || { text: '' }).text;
    },
  };
  ST.tele = {
    mount(el) { el.innerHTML = `<div class="tt"><div class="tt-diag"></div><div class="tt-log"></div></div>`; this.log = el.querySelector('.tt-log'); this.diag = el.querySelector('.tt-diag'); this.cur = -2; },
    frame(t, M, o) {
      const g = gapInfo(M, t), pulse = window.stagePulse || {};
      this.diag.textContent = `source: LRCLIB synced lyrics · words: ${M.wordTimed ? 'timed in the file' : 'estimated from line times'} · offset ${o.off >= 0 ? '+' : ''}${o.off.toFixed(2)} s · clock ${fmt(t)}.${Math.floor(t * 10 % 10)} · beat: ${pulse.measured ? 'measured tempo' : 'decorative'}`;
      if (g.i !== this.cur) { this.cur = g.i; this.log.innerHTML = M.lines.slice(Math.max(0, g.i - 7), g.i + 1).map((l, k, arr) => `<p class="${k === arr.length - 1 ? 'now' : ''}"><span class="ts">[${fmt(l.t)}.${Math.round(l.t * 10 % 10) % 10}]</span> <span class="tx">${k === arr.length - 1 ? '' : esc(l.text)}</span>${l.bv && k !== arr.length - 1 ? ` <span class="bv">${esc(l.bv.text)}</span>` : ''}</p>`).join('') + (g.i < 0 ? '<p class="now"><span class="ts">[0:00.0]</span> <span class="tx">// intro, no vocals</span></p>' : ''); }
      const now = this.log.querySelector('.now .tx'); if (now && g.ln) { let s = ''; for (const w of g.ln.words) { if (t < w.t) break; const p = wp(w, t); s += w.w.slice(0, Math.ceil(w.w.length * p)) + (p >= 1 ? ' ' : ''); } now.textContent = s; now.classList.add('cur'); if (g.ln.bv && t >= g.ln.bv.t && !now.parentNode.querySelector('.bv')) now.insertAdjacentHTML('afterend', ` <span class="bv">${esc(g.ln.bv.text)}</span>`); }
      if (g.inGap) { const n = this.log.querySelector('.now .tx'); if (n && !n.parentNode.querySelector('.gapnote')) n.insertAdjacentHTML('afterend', `<br><span class="gapnote">// instrumental · next line in </span><span class="gapnote cdn"></span>`); const c = this.log.querySelector('.cdn'); if (c) c.textContent = g.toNext.toFixed(1) + ' s'; }
    },
  };

  // ---------------------------------------------------------------- the mount, the clock and the loop
  window.orbitLyricsLanguage = result => {
    if (!cur || cur.trackId !== result.id || !cur.box.isConnected) return;
    const button = cur.box.querySelector('[data-lyx="extras"]');
    if (button) button.hidden = !result.language || result.language === 'en';
  };
  let cur = null;   // { el, box, S, M, o, trackId }
  let raf = 0;
  function songTime() { return (typeof lyricClock === 'function' ? lyricClock() : (P.position || 0)); }   // the song's clock plus the reading lead
  function loop() {
    raf = 0;
    if (!cur || !cur.el.isConnected || npView !== 'lyrics') { if (npView !== 'lyrics') coverBg(null); return; }
    if (document.hidden || !$('#player').classList.contains('open')) return;
    raf = requestAnimationFrame(loop);
    const L = window.OrbitLab; cur.o.rm = L ? L.motion() === 'still' : false;
    try { cur.S.frame(songTime() + cur.o.off, cur.M, cur.o); } catch (e) { console.warn('[lyrics]', e); }
  }
  const kick = () => { if (!raf && cur) raf = requestAnimationFrame(loop); };
  document.addEventListener('visibilitychange', kick);

  // Orbit 4.4: two round buttons over the bottom corners (the offset buttons are gone): style on the left, extras on the right
  function toolbar(style, list) {
    const X = window.OrbitLyricExtras, on = list && X && X.any();
    return `<div class="lyx-bar">${list ? `<button class="lyx-btn${on ? ' on' : ''}" data-lyx="extras" aria-label="Translate lyrics" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h9M8.5 3v2M6 5c.6 3 2.6 5.6 5 7M11 5c-.7 3.5-3 6.4-6.5 8"/><path d="m12.5 21 4-10 4 10M14 17.5h5"/></svg></button>` : ''}</div>`;
  }
  // the blurred cover behind word-by-word lyrics (the whole player, under the controls); null removes it
  function coverBg(track) {
    const pl = $('#player'); if (!pl) return;
    const art = track && safeImg(track.art);
    pl.classList.toggle('lyr-cover', !!art);
    if (!art) return;
    let bg = pl.querySelector(':scope > .np-lyrbg');
    if (!bg) { bg = document.createElement('div'); bg.className = 'np-lyrbg'; bg.setAttribute('aria-hidden', 'true'); bg.innerHTML = '<img alt=""><img alt="">'; const top = pl.querySelector(':scope > .np-top'); pl.insertBefore(bg, top || pl.firstChild); }
    const ims = bg.querySelectorAll('img'); if (ims[0].getAttribute('src') !== art) { ims[0].src = art; ims[1].src = art; }
  }
  const STYLES = [['reading', 'Bold'], ['plain', 'Plain'], ['big', 'Big'], ['gold', 'Serif'], ['neon', 'Neon'], ['chrome', 'Chrome']];
  // Orbit 4.4: the style sheet: six live samples in a grid (tap one, it applies at once), then the extras as switches.
  function styleSheet(what) {
    const el = $('#sheet'), L = window.OrbitLab, X = window.OrbitLyricExtras, cur = L.get('lyrics');
    const sw = (k, label, sub, on) => `<button class="lx-row" data-x="${k}"><span><b>${label}</b><small>${sub}</small></span><i class="lx-sw${on ? ' on' : ''}"></i></button>`;
    const draw = () => {
      const p = X.prefs();
      el.innerHTML = `<div class="sheet-card lx-card"><i class="sheet-grab" aria-hidden="true"></i>
        ${what === 'extras' ? '' : `<div class="lx-h">Style</div><div class="lx-grid">${STYLES.map(([id, n]) => `<button class="lx-tile lxs-${id}${id === cur ? ' on' : ''}" data-s="${id}"><span class="lx-aa">Aa</span><small>${n}</small></button>`).join('')}</div>`}
        <div class="lx-h">Extras</div>
        ${sw('tr', 'Translate', esc(X.langName(p.lang)), p.tr)}
        ${p.tr ? `<button class="lx-row sub" data-x="lang"><span><b>Language</b></span><em>${esc(X.langName(p.lang))}</em></button>` : ''}
        ${sw('rom', 'Romanised', 'Latin letters under other scripts', p.rom)}
        ${sw('fur', 'Furigana', 'Readings over kanji (approximate)', p.fur)}
        ${sw('gen', 'Genius', X.token() ? 'Tap G on a line for its note' : 'Needs your Genius token', p.gen)}
        <button class="sheet-cancel" data-close>Done</button></div>`;
    };
    draw(); el.hidden = false; buzz('soft'); sheetSeq++; const mine = sheetSeq;
    requestAnimationFrame(() => el.classList.add('open'));
    const close = () => { el.classList.remove('open'); setTimeout(() => { if (sheetSeq === mine) el.hidden = true; }, 200); };
    const refresh = () => { const p = $('#player'); if (p && npView === 'lyrics') window.OrbitPlayer.again(); };
    el.onclick = async e => {
      const s0 = e.target.closest('[data-s]'), x = e.target.closest('[data-x]');
      if (s0) { buzz('selection'); L.set('lyrics', s0.dataset.s); return close(); }
      if (x) {
        const k = x.dataset.x, p = X.prefs(); buzz('selection');
        if (k === 'lang') { close(); return setTimeout(() => sheet('<div class="sheet-title">Translate to</div>', X.LANGS.map(([c, n]) => [n, c, c === p.lang ? 'checked' : '']), c => { if (c) { X.set('lang', c); refresh(); } }, 'float tall'), 220); }
        if (k === 'gen' && !p.gen && !X.token()) {
          close();
          const v = await ask('Genius access token (genius.com/api-clients)', '', { caps: 'none', action: 'Save' });
          if (v) { X.setToken(v); X.set('gen', true); refresh(); toast('Genius notes on'); }
          return;
        }
        X.set(k, !p[k]); draw(); refresh(); return;
      }
      if (e.target.closest('[data-close]') || e.target === el) close();
    };
  }
  const api = { backs,
    offOf, coverBg, styleSheet,
    // true when it took over the lyrics box (app.js then skips its own list)
    mount(box, track, ly) {
      const L = window.OrbitLab, style = 'sung';
      if (!L || style === 'classic' || !ST[style]) { cur = null; return false; }
      const M = window.OrbitVibe.guess(build(ly, track.duration || P.duration));
      if (!M.lines.length) { cur = null; return false; }
      box.classList.add('theatre');
      const o = { off: offOf(track.id), rm: L.motion() === 'still', x: null };
      const S = Object.create(ST[style]), list = style === 'reading' || !!S.skin;
      box.innerHTML = `<div class="lyx lyx-${list ? 'reading' : style}${S.skin ? ' sk-' + S.skin : ''}${o.rm ? ' rm' : ''}"></div>${toolbar(style, list)}`;
      const el = box.querySelector('.lyx');
      window.OrbitCoverTones(safeImg(track.art)).then(c => { if (c) el.style.setProperty('--ly', `rgb(${c[0].map(Math.round)})`); });
      S.mount(el, M, o);
      cur = { el, box, S, M, o, trackId: track.id };
      if (NATIVE && list) send('lyricsLanguage', { id: track.id, text: M.lines.map(l => l.text).join('\n') });
      const X = window.OrbitLyricExtras;
      if (list && X && X.any()) X.forSong(track, M.lines.map(l => l.text), x => {
        if (!cur || cur.el !== el || !el.isConnected) return;
        o.x = x; const keep = S.y; S.mount(el, M, o); S.y = keep;
      });
      box.onclick = e => {
        const b = e.target.closest('[data-lyx]');
        if (b) {
          e.stopPropagation();
          const k = b.dataset.lyx;
          return styleSheet(k);
        }
        const gnb = e.target.closest('[data-gn]');
        if (gnb && o.x && o.x.gen) {
          e.stopPropagation(); const n = o.x.gen.notes[+gnb.dataset.gn]; if (!n) return;
          buzz('light');
          return sheet(`<div class="sheet-title lx-note"><small class="lx-gk">Genius</small>${esc(n.frag)}<small>${esc(n.body.length > 900 ? n.body.slice(0, 900) + '…' : n.body)}</small></div>`, [['Close', '']], () => {}, 'float tall');
        }
        const at = S.tap && S.tap(e, M);
        if (at != null) { e.stopPropagation(); send('seek', { seconds: Math.max(0, at - o.off - 0.05) }); buzz('light'); }
      };
      kick();
      return true;
    },
    active: () => !!(cur && cur.el.isConnected),
    kick,
    model: build,   // exposed for tests
  };
  window.OrbitLyrics = api;
})();
