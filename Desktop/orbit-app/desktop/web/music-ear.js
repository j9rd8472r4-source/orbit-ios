'use strict';
// Orbit desktop, what is happening in the music. The hidden YouTube Music page measures each song as it loads, well before it is
// heard (preload-ytm.js, listen): 24 bands 50 times a second and 49 notes 25 times a second. This finds the beats in that:
// kick and snare hits, notes that are struck (piano, plucked strings, riffs), how full the music is, and the moments it opens up
// (a drop, a chorus coming in). window.OrbitEar.now() is the song that is playing, or null when nothing is known about it.
// Everything stays in memory, for the last few songs.
(() => {
  const B = 24, N = 49, KEEP = 12, songs = new Map(), clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), codes = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const DB = 2.4;   // steps per decibel

  class Song {
    constructor(d) { this.d = d; this.b = new Uint8Array(0); this.m = new Uint8Array(0); this.has = new Uint8Array(0); this.kicks = []; this.snares = []; this.notes = []; this.drops = []; this.hist = Array.from({ length: B }, () => new Uint32Array(256)); this.lo = new Float32Array(B); this.hi = new Float32Array(B).fill(255); this.version = 0; }
    add(f, n, b, m) {
      const end = f + n, grow = (a, k) => { if (a.length >= k) return a; const o = new Uint8Array(Math.ceil(k * 1.5)); o.set(a); return o; };
      this.b = grow(this.b, end * B); this.m = grow(this.m, (end / 2 | 0) * N + N); this.has = grow(this.has, end); this.b.set(b, f * B); this.m.set(m, (f / 2) * N);
      for (let i = 0; i < n; i++) { if (!this.has[f + i]) for (let k = 0; k < B; k++) this.hist[k][b[i * B + k]]++; this.has[f + i] = 1; }
      for (let k = 0; k < B; k++) { const h = this.hist[k]; let all = 0; for (const v of h) all += v; let c = 0, lo = -1; for (let v = 0; v < 256; v++) { c += h[v]; if (lo < 0 && c > all * .3) lo = v; if (c > all * .97) { this.hi[k] = Math.max(v, lo + 14 * DB); break; } } this.lo[k] = lo; }
      this.top = Math.max(...this.hi);
      this.find(Math.max(0, f - 60), end); this.fullness(); this.version++;
    }
    at(i, k) { return this.b[i * B + k]; }
    // hits: the band jumps up from where it was a moment ago, more than it usually does around then
    find(from, to) {
      const n = to - from, low = new Float32Array(n), wide = new Float32Array(n), loud = new Float32Array(n);
      for (let i = 0; i < n; i++) { const g = from + i; let l = 0, w = 0, up = 0, s = 0, deep = 0, body = 0; for (let k = 0; k < B; k++) { const v = this.at(g, k), was = g >= 2 && this.has[g - 2] ? Math.max(this.at(g - 2, k), this.at(g - 1, k) * .5 + this.at(g - 2, k) * .5) : v, d = Math.max(0, v - was) * clamp((v - this.lo[k]) / Math.max(1, this.hi[k] - this.lo[k]) + .25); if (k < 4) { l += d; deep = Math.max(deep, v); } else if (k === 6 || k === 7) body = Math.max(body, v); else if (k > 8 && v > this.top - 38 * DB) { w += Math.min(d, 40); if (d > 3 * DB) up++; } if (k < 4) s = Math.max(s, (v - this.lo[k]) / (this.hi[k] - this.lo[k])); } low[i] = s > .35 && deep > this.top - 24 * DB && deep > body - 5 * DB ? l / 4 : 0; wide[i] = up >= 8 ? w / 15 : 0; loud[i] = s; }
      const pick = (a, min, gap) => { const out = []; for (let i = 1; i < n - 2; i++) { const v = a[i]; if (v < min || v < a[i - 1] || v < a[i + 1] || v < (a[i + 2] || 0)) continue; let s = 0, c = 0; for (let j = Math.max(0, i - 40); j < Math.min(n, i + 40); j++) { s += a[j]; c++; } if (v < s / c * 2.2) continue; const last = out[out.length - 1]; if (last && i - last[0] < gap) { if (v > last[1]) out[out.length - 1] = [i, v]; continue; } out.push([i, v]); } return out; };
      const put = (list, found, scale) => { const a = (from + 25) / 50, z = to / 50, keep = list.filter(e => e.t < a || e.t >= z); for (const [i, v] of found) { const t = (from + i) / 50; if (t >= a || from === 0) keep.push({ t, v: clamp(v / scale, .3) }); } return keep.sort((x, y) => x.t - y.t); };
      this.kicks = put(this.kicks, pick(low, 4 * DB, 7), 14 * DB); this.snares = put(this.snares, pick(wide, 3.2 * DB, 7), 9 * DB);
      // struck notes: one note stands out from its neighbours and has just jumped up
      const list = this.notes.filter(e => e.t < (from + 25) / 50 || e.t >= to / 50), h0 = from >> 1, h1 = to >> 1, last = new Int32Array(N).fill(-99);
      for (let g = Math.max(h0, 2); g < h1; g++) { const o = g * N; let top = 0; for (let k = 0; k < N; k++) top = Math.max(top, this.m[o + k]); const c = []; if (top < this.top - 45 * DB) continue; for (let k = 1; k < N - 1; k++) { const v = this.m[o + k]; if (v < top - 13 * DB || v < 40 * DB || v < this.m[o + k - 1] || v < this.m[o + k + 1]) continue; const side = Math.min(this.m[o + Math.max(0, k - 3)], this.m[o + Math.min(N - 1, k + 3)]), rise = v - this.m[o - 2 * N + k]; if (v - side < 9 * DB || rise < 11 * DB || g - last[k] < 3) continue; c.push([rise + (v - top), k]); } c.sort((x, y) => y[0] - x[0]); const got = []; for (const [r, k] of c) { if (got.length > 2) break; if ([12, 19, 24, 28, 31].some(o => c.some(q => q[1] === k - o) || g - (last[k - o] ?? -99) < 3)) continue; got.push(k); last[k] = g; const t = g * 2 / 50 + .02; if (t >= (from + 25) / 50 || from === 0) list.push({ t, n: k / (N - 1), v: clamp(r / (20 * DB), .3) }); } }
      this.notes = list.sort((x, y) => x.t - y.t);
    }
    // how full the music is, in half seconds, against the rest of what is known of this song; and where it opens up
    fullness() {
      const H = Math.ceil(this.has.length / 25), a = new Float32Array(H).fill(-1); for (let j = 0; j < H; j++) { let s = 0, c = 0; for (let i = j * 25; i < j * 25 + 25; i++) if (this.has[i]) { for (let k = 0; k < B; k++) s += this.b[i * B + k]; c++; } if (c > 5) a[j] = s / c / B / DB; }
      const mean = (p, q) => { let s = 0, c = 0; for (let j = Math.max(0, p); j < Math.min(H, q); j++) if (a[j] >= 0) { s += a[j]; c++; } return c ? s / c : null; }, S = a.map((v, j) => (v < 0 ? -1 : mean(j - 2, j + 3))), known = [...S].filter(v => v >= 0).sort((x, y) => x - y); if (!known.length) return; const p = q => known[Math.min(known.length - 1, known.length * q | 0)], mid = p(.45), top = Math.max(mid + 3, p(.92));
      this.full = S.map(v => (v < 0 ? 0 : clamp((v - mid) / (top - mid)))); const jumps = [];
      for (let j = 4; j < H - 4; j++) { if (a[j - 4] < 0 || a[j + 4] < 0) continue; const was = mean(j - 6, j), is = mean(j, j + 6); if (is - was > 3 && is >= p(.55) - .5) jumps.push([is - was, j]); }
      jumps.sort((x, y) => y[0] - x[0]); const out = []; for (const [v, j] of jumps) { if (out.some(e => Math.abs(e.t - j / 2) < 10)) continue; let q = j; for (let i = j - 1; i < j + 3; i++) if (a[i] - a[i - 1] > a[q] - a[q - 1]) q = i; let t = q / 2; const hit = [...this.kicks, ...this.snares].filter(e => Math.abs(e.t - t) < .6).sort((x, y) => y.v - x.v)[0]; if (hit) t = hit.t; out.push({ t, v: clamp(v / 9, .4) }); } this.drops = out.sort((x, y) => x.t - y.t);
    }
    // How much force the music has, 0 to 1: how loud and dense it is, how sharply it moves, and how hard the drums work. Half of it
    // is the whole song, half the eight seconds around t, so a slow sad song stays calm and still grows where it opens up.
    // The scales were set on well-known songs: ballads come out under .25, pop around .5, hard rap, rock and dubstep over .75.
    force() {
      if (this.forceOf === this.version) return; this.forceOf = this.version;
      const H = Math.ceil(this.has.length / 25), n = new Float64Array(H + 1), l = new Float64Array(H + 1), f = new Float64Array(H + 1), d = new Float64Array(H + 1);
      for (let j = 0; j < H; j++) { let c = 0, a = 0, u = 0; for (let i = Math.max(2, j * 25); i < j * 25 + 25; i++) if (this.has[i] && this.has[i - 2]) { c++; for (let k = 0; k < B; k++) { const v = this.at(i, k); a += v; u += Math.max(0, v - this.at(i - 2, k)); } } n[j + 1] = n[j] + c; l[j + 1] = l[j] + a / B / DB; f[j + 1] = f[j] + u / B / DB; }
      for (const e of [...this.kicks, ...this.snares]) { const j = e.t * 2 | 0; if (j < H) d[j + 1] += e.v; } for (let j = 0; j < H; j++) d[j + 1] += d[j];
      const of = (p, q) => { p = Math.max(0, p); q = Math.min(H, q); const c = n[q] - n[p]; if (c < 25) return -1; return .45 * clamp(((l[q] - l[p]) / c - 57) / 14) + .25 * clamp(((f[q] - f[p]) / c - 1.7) / 1.6) + .3 * clamp(((d[q] - d[p]) / c * 50 - .9) / 3.1); };
      const all = Math.max(0, of(0, H)); this.whole = all; this.pow = Float32Array.from({ length: H }, (_, j) => { const x = of(j - 8, j + 9); return x < 0 ? all : (all + x) / 2; });
    }
    power(t) { this.force(); return this.pow[clamp(t * 2 | 0, 0, this.pow.length - 1)] ?? 0; }
    knows(t) { return !!this.has[Math.round(t * 50)]; }
    band(t, u) { const i = Math.max(0, Math.round(t * 50)), x = clamp(u) * (B - 1), k = Math.min(B - 2, x | 0), g = q => (this.has[i] ? clamp((this.at(i, q) - this.lo[q]) / (this.hi[q] - this.lo[q])) : 0); return g(k) * (1 - x + k) + g(k + 1) * (x - k); }
    bass(t) { return (this.band(t, .02) + this.band(t, .09) + this.band(t, .15)) / 3; }
    lift(t) { const f = this.full; if (!f) return 0; const x = clamp(t * 2 - .5, 0, f.length - 1), i = x | 0; return f[i] + ((f[i + 1] ?? f[i]) - f[i]) * (x - i); }
    // everything that happens after a and up to b
    between(kind, a, b) { const L = this[kind]; let lo = 0, hi = L.length; while (lo < hi) { const m = lo + hi >> 1; if (L[m].t <= a) lo = m + 1; else hi = m; } const out = []; while (lo < L.length && L[lo].t <= b) out.push(L[lo++]); return out; }
  }

  const ear = window.OrbitEar = {
    live: null, Song,
    // how hard the picture may hit right now, gliding from one value to the next; in between when the song hasn't been heard
    force() { const s = ear.now(), t = performance.now(), dt = Math.min(1, (t - (ear.fAt || t)) / 1000), to = s ? s.power(songClock()) : .35; if (ear.fId !== ear.live) { ear.fId = ear.live; ear.f = to; } ear.fAt = t; ear.f += (to - ear.f) * Math.min(1, dt / 1.5); return ear.f; },
    hear(m) { let s = songs.get(m.id); if (!s) s = new Song(m.d); songs.delete(m.id); songs.set(m.id, s); while (songs.size > KEEP) songs.delete(songs.keys().next().value); s.add(m.f, m.n, codes(m.b), codes(m.m)); },
    song: id => songs.get(id) || null,
    now() { if (window.OrbitLab?.raw('soundMotion') === 'off') return null; const s = songs.get(ear.live); return s && (!s.d || !P.duration || Math.abs(s.d - P.duration) < 3) ? s : null; },
  };
  window.orbitDesktop?.onMusic?.(m => { try { ear.hear(m); } catch (e) { console.error(e); } });
  window.orbitDesktop?.onYtmState?.(s => { if (s?.id && !s.ad) ear.live = s.id; });
})();
