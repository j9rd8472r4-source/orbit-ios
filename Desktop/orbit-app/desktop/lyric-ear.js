// Listens to the song. A process of its own (started by desktop/lyric-times.js) that gets a song's sound piece by piece as the
// hidden YouTube Music page loads it, takes the singing out of the music (Kim Vocal 2), hears which letter (Meta's MMS aligner) and
// which speech sound (wav2vec2 espeak) is sung in each 20 ms, and matches the known words to both (lyric-solve.js). It also writes the
// score the moving picture plays: the beat and bar (Beat This), the singer's loudness and pitch (SwiftF0), and drums and notes heard
// without the singer (song-score.js). Nothing is saved here, and nothing leaves the PC. The models and onnxruntime live in the data
// folder, ear\ (see README); each one that is missing only leaves its own part out.
const fs = require('fs'), path = require('path'), os = require('os');
const { LETTERS, STEP, COLS } = require('./lyric-align'), { solve, late } = require('./lyric-solve'), { shape, TICK } = require('./lyric-shape'), score = require('./song-score'), Song = require('./web/song-ear');
const DIR = process.argv[2], SR = 44100, port = process.parentPort, say = m => port.postMessage(m);

// ---- taking the singing out: the spectrum both ways, exactly as the model was trained
function plan(n) {   // a complex FFT for sizes made of 2, 3 and 5 (Stockham: stage by stage between two buffers)
  const f = []; let m = n; for (const p of [4, 2, 3, 5]) while (m % p === 0) { f.push(p); m /= p; }
  const C = new Float64Array(n), S = new Float64Array(n); for (let i = 0; i < n; i++) { C[i] = Math.cos(2 * Math.PI * i / n); S[i] = -Math.sin(2 * Math.PI * i / n); }
  const xr = new Float64Array(n), xi = new Float64Array(n);
  return (re, im, ro, io) => {
    let a = re, b = im, c = f.length % 2 ? ro : xr, d = f.length % 2 ? io : xi, len = n, st = 1;
    for (const p of f) {
      const q = len / p, w = n / len;
      const h = st * q, u = n / p;
      for (let j = 0; j < q; j++) {
        const t = j * w, c1 = C[t], s1 = S[t], c2 = C[2 * t], s2 = S[2 * t], c3 = p > 3 ? C[3 * t] : 0, s3 = p > 3 ? S[3 * t] : 0;
        for (let k = 0, i = st * j, o = st * p * j; k < st; k++, i++, o++) {
          if (p === 4) {
            const r0 = a[i], z0 = b[i], r1 = a[i + h], z1 = b[i + h], r2 = a[i + 2 * h], z2 = b[i + 2 * h], r3 = a[i + 3 * h], z3 = b[i + 3 * h];
            const sr = r0 + r2, si = z0 + z2, dr = r0 - r2, di = z0 - z2, tr = r1 + r3, ti = z1 + z3, ur = z1 - z3, ui = r3 - r1;
            c[o] = sr + tr; d[o] = si + ti; let x = dr + ur, y = di + ui; c[o + st] = x * c1 - y * s1; d[o + st] = x * s1 + y * c1;
            x = sr - tr; y = si - ti; c[o + 2 * st] = x * c2 - y * s2; d[o + 2 * st] = x * s2 + y * c2; x = dr - ur; y = di - ui; c[o + 3 * st] = x * c3 - y * s3; d[o + 3 * st] = x * s3 + y * c3;
          } else if (p === 2) {
            const r0 = a[i], z0 = b[i], r1 = a[i + h], z1 = b[i + h], x = r0 - r1, y = z0 - z1; c[o] = r0 + r1; d[o] = z0 + z1; c[o + st] = x * c1 - y * s1; d[o + st] = x * s1 + y * c1;
          } else for (let r = 0; r < p; r++) {
            let x = a[i], y = b[i]; for (let z = 1; z < p; z++) { const e = z * r % p * u, g = a[i + z * h], v = b[i + z * h]; x += g * C[e] - v * S[e]; y += g * S[e] + v * C[e]; }
            const e = r * t; c[o + r * st] = x * C[e] - y * S[e]; d[o + r * st] = x * S[e] + y * C[e];
          }
        }
      }
      const na = c, nb = d; if (c === ro) { c = xr; d = xi; } else { c = ro; d = io; } a = na; b = nb; len = q; st *= p;
    }
  };
}
const N = 7680, HOP = 1024, DF = 3072, DT = 256, SZ = HOP * (DT - 1), TRIM = N / 2, PIECE = SZ - 2 * TRIM, win = Float64Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N)), fft = plan(N);
const re = new Float64Array(N), im = new Float64Array(N), ro = new Float64Array(N), io = new Float64Array(N), rest = () => new Promise(r => setImmediate(r));
async function spectrum(l, r) {   // both channels at once: left in the real part, right in the imaginary part
  const o = new Float32Array(4 * DF * DT), at = (x, i) => x[i < 0 ? -i : i >= x.length ? 2 * x.length - 2 - i : i];
  for (let t = 0; t < DT; t++) {
    const a = t * HOP - N / 2; for (let i = 0; i < N; i++) { re[i] = at(l, a + i) * win[i]; im[i] = at(r, a + i) * win[i]; } fft(re, im, ro, io);
    for (let k = 3; k < DF; k++) { const m = N - k; o[k * DT + t] = (ro[k] + ro[m]) / 2; o[(DF + k) * DT + t] = (io[k] - io[m]) / 2; o[(2 * DF + k) * DT + t] = (io[k] + io[m]) / 2; o[(3 * DF + k) * DT + t] = (ro[m] - ro[k]) / 2; }
    if (t % 64 === 63) await rest();
  }
  return o;
}
async function sound(o) {   // back to sound: both channels mixed to one, and how they differ (the sides, where backing voices are)
  const v = new Float32Array(SZ + N), w = new Float32Array(SZ + N), e = new Float32Array(SZ + N);
  for (let t = 0; t < DT; t++) {
    re.fill(0); im.fill(0);
    for (let k = 0; k < DF; k++) { const a = o[k * DT + t], b = o[(DF + k) * DT + t], c = o[(2 * DF + k) * DT + t], d = o[(3 * DF + k) * DT + t]; re[k] = a - d; im[k] = -(b + c); if (k) { re[N - k] = a + d; im[N - k] = -(c - b); } }
    fft(re, im, ro, io); for (let i = 0; i < N; i++) { const j = t * HOP + i; v[j] += (ro[i] - io[i]) / 2 / N * win[i]; e[j] += (ro[i] + io[i]) / 2 / N * win[i]; w[j] += win[i] ** 2; }
    if (t % 64 === 63) await rest();
  }
  for (let i = 0; i < v.length; i++) if (w[i] > 1e-6) { v[i] /= w[i]; e[i] /= w[i]; }
  return [v, e].map(q => q.subarray(N / 2 + TRIM, N / 2 + SZ - TRIM));
}

// ---- 44.1 kHz to the 16 kHz the letters model wants, for whole pieces of a song: `get(i)` is a sample of it
const RATE = SR / 16000, REACH = Math.ceil(24 * RATE), TAPS = 2 * REACH + 1, PHASE = 160;   // 441 samples in, 160 out
const sinc = Array.from({ length: PHASE }, (_, i) => { const at = i * 441 / PHASE % 1, w = new Float32Array(TAPS); let k = 0; for (let j = 0; j < TAPS; j++) { const x = (j - REACH - at) / RATE; w[j] = Math.abs(x) >= 24 ? 0 : (x === 0 ? 1 : Math.sin(Math.PI * x * .95) / (Math.PI * x * .95)) * (.5 + .5 * Math.cos(Math.PI * x / 24)); k += w[j]; } return w.map(v => v / k); });
function to16(get, from, n, out) {
  const a = Math.floor(from * 441 / PHASE) - REACH, x = new Float32Array(Math.ceil(n * RATE) + TAPS + 2); for (let i = 0; i < x.length; i++) x[i] = get(a + i);
  for (let i = 0; i < n; i++) { const f = from + i, w = sinc[f % PHASE], b = Math.floor(f * 441 / PHASE) - REACH - a; let v = 0; for (let j = 0; j < TAPS; j++) v += x[b + j] * w[j]; out[i] = v; }
}

// ---- the songs
const CORE = PIECE, SIDE = 1.5 * SR, PER = CORE / SR, songs = new Map();   // the voice is heard for 5.7 s at a time, with 1.5 s around it
let ort = null, voice = null, ear = null, ear2 = null, pitcher = null, beater = null, groups = null, busy = false, now = { id: '', t: 0 }, plain = false, away = false, deaf = !fs.existsSync(path.join(DIR, 'kim2.onnx')); const spent = {};   // ms, for the log
function song(id) {
  let s = songs.get(id); if (s) return s;
  s = { id, d: 0, L: null, R: null, V: null, got: null, sung: new Set(), need: new Set(), heard: new Map(), lines: null, sent: '', cuts: null, beats: new Map(), clean: null, cleaned: new Set(), grid: [], told: '', born: performance.now() };
  songs.set(id, s); while (songs.size > 4) { const old = [...songs.keys()].find(k => k !== now.id && k !== id); songs.delete(old); } return s;
}
function put(m) {
  const s = song(m.id), d = m.d > 1 ? m.d : 600; if (s.finished) return;
  if (!s.L) { s.d = d; const n = Math.ceil((d + 2) * SR); s.L = new Int16Array(n); s.R = new Int16Array(n); s.V = new Int16Array(n); s.got = new Uint8Array(Math.ceil(n / 4410)); }   // which tenths of a second are in
  const pcm = new Int16Array(m.pcm.buffer, m.pcm.byteOffset, m.pcm.byteLength >> 1), a = Math.round(m.t * SR), n = Math.min(pcm.length / 2, s.L.length - a); if (n <= 0) return;
  for (let i = 0; i < n; i++) { s.L[a + i] = pcm[2 * i]; s.R[a + i] = pcm[2 * i + 1]; }
  s.got.fill(1, Math.round(a / 4410), Math.round((a + n) / 4410));
  if (a + n > (s.d - 1) * SR) s.got.fill(1, Math.floor(a / 4410));   // the end of the song
}
const has = (s, a, b) => { for (let i = Math.max(0, Math.floor(a / 4410)); i < Math.min(s.got.length, Math.ceil(b / 4410)); i++) if (!s.got[i]) return false; return true; };
const parts = s => Math.ceil(s.d / PER);

async function sing(s, k) {   // one piece of the song, only the singing
  if (!s.Z && s.lines?.some(l => l.bv)) s.Z = new Int16Array(s.V.length); const a = k * PIECE, l = new Float32Array(SZ), r = new Float32Array(SZ); for (let i = 0; i < SZ; i++) { const j = a - TRIM + i; if (j >= 0 && j < s.L.length) { l[i] = s.L[j] / 32768; r[i] = s.R[j] / 32768; } }
  const x = await spectrum(l, r), y = (await voice.run({ [voice.inputNames[0]]: new ort.Tensor('float32', x, [1, 4, DF, DT]) }))[voice.outputNames[0]].data, [v, e] = await sound(y);
  for (let i = 0; i < PIECE && a + i < s.V.length; i++) { s.V[a + i] = Math.max(-32768, Math.min(32767, v[i] * 32768)); if (s.Z) s.Z[a + i] = Math.max(-32768, Math.min(32767, e[i] * 32768)); }
  s.sung.add(k);
}
async function hear(s, k, sung, side) {   // what is sung in one part of the song; side: only at the sides, kept with what was heard before
  const a = k * CORE, from = Math.max(0, a - SIDE), to = Math.min(s.L.length, a + CORE + SIDE), f0 = Math.floor(from / RATE), n = Math.floor((to - from) / RATE), x = new Float32Array(n), h = { sung };
  const get = side ? j => (s.Z[j] || 0) / 32768 : sung ? j => (s.V[j] || 0) / 32768 : j => ((s.L[j] || 0) + (s.R[j] || 0)) / 65536;
  for (let q = 0; q < n; q += 32000) { to16(get, f0 + q, Math.min(32000, n - q), x.subarray(q)); await rest(); }
  h.t0 = Math.round(a / SR / TICK); if (!side) Object.assign(h, shape(x, f0, h.t0, Math.round((a + CORE) / SR / TICK))); await rest();
  const first = Math.round(a / SR / STEP), last = Math.round((a + CORE) / SR / STEP), base = f0 / 16000 / STEP;
  if (pitcher && sung && !side) {
    const o = await pitcher.run({ audio: new ort.Tensor('float32', x, [1, n]), fmin: new ort.Tensor('float32', [60], []), fmax: new ort.Tensor('float32', [1400], []) }), hz = o.pitch.data, sure = o.confidence.data; h.hz = new Float32Array(last - first); h.sure = new Float32Array(last - first);
    for (let t = first; t < last; t++) { const i = Math.round((t - base) * STEP / .016); if (i >= 0 && i < hz.length) { h.hz[t - first] = hz[i]; h.sure[t - first] = sure[i]; } }
  }
  let mean = 0, dev = 0; for (const v of x) mean += v; mean /= n; for (const v of x) dev += (v - mean) ** 2; dev = Math.sqrt(dev / n + 1e-9); for (let i = 0; i < n; i++) x[i] = (x[i] - mean) / dev;
  const listen = async (net, width, into) => {
    const out = (await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', x, [1, n]) }))[net.outputNames[0]], T = out.dims[1], V = out.dims[2], E = new Float32Array((last - first) * width).fill(-8); for (let t = first; t < last; t++) E[(t - first) * width] = 0;
    for (let t = first; t < last; t++) { const i = Math.round(t - base); if (i < 0 || i >= T) continue; const o = i * V; let m = -1e9, z = 0; for (let v = 0; v < V; v++) m = Math.max(m, out.data[o + v]); for (let v = 0; v < V; v++) z += Math.exp(out.data[o + v] - m); into(E, (t - first) * width, out.data, o, m, z); } return E;
  };
  h.E = await listen(ear, LETTERS, (E, at, d, o, m, z) => { const q = Math.log(z) + m; for (let v = 0; v < LETTERS; v++) E[at + v] = d[o + v] - q; });
  // the 392 speech sounds of the second listener, gathered into the 39 of the dictionary
  if (ear2 && !plain && sung) h.P = await listen(ear2, COLS, (E, at, d, o, m, z) => { for (let c = 0; c < COLS; c++) { let q = 0; for (const v of groups[c]) q += Math.exp(d[o + v] - m); E[at + c] = Math.log(q / z + 1e-9); } });
  if (side) s.heard.get(k).S = { E: h.E, P: h.P }; else s.heard.set(k, h);
}

const SOON = 9;   // seconds
// ---- matching: every run of parts that has been heard, for the lines that lie inside it
const lay = (H, key, Kind = Float32Array) => { const o = new Kind(H.reduce((n, h) => n + h[key].length, 0)); let at = 0; for (const h of H) { o.set(h[key], at); at += h[key].length; } return o; };
const none = (n, w) => { const E = new Float32Array(n * w).fill(-8); for (let i = 0; i < E.length; i += w) E[i] = 0; return E; }, sides = (H, key, w) => lay(H.map(h => ({ x: h.S?.[key] || none(h.E.length / LETTERS, w) })), 'x');
function match(s) {
  if (!s.lines?.length || !s.heard.size) return; const all = parts(s), res = {}, how = {}, bv = {}; let done = 0, sung = true, agree = [], cuts = s.cuts || [];
  for (const h of s.heard.values()) sung = sung && h.sung; const full = s.heard.size >= all;
  const key = `${full}:${[...s.heard].map(([k, h]) => k + (h.sung ? 's' : '') + (h.P ? 'p' : '') + (h.S ? 'z' : '')).join()}:${s.grid.length}`; if (key === s.sent) return;
  const shifted = (t, C = cuts) => { let d = 0; for (const c of C) if (t >= c.t) d = c.d; return t + d; };
  // first everything that was heard, by the letters alone; then again where the second listener has been too, which is better
  const two = [...s.heard.values()].filter(h => h.P).length, turns = !two ? [() => true] : two === s.heard.size ? [h => !!h.P] : [() => true, h => !!h.P];
  for (const use of turns) for (let k = 0; k < all; k++) {
    const ok = i => s.heard.has(i) && use(s.heard.get(i)); if (!ok(k)) continue; let z = k; while (ok(z + 1)) z++; const H = []; for (let i = k; i <= z; i++) H.push(s.heard.get(i));
    const from = Math.round(k * PER / STEP) * STEP, a = k ? k * PER : -9, b = z + 1 >= all ? 1e9 : (z + 1) * PER;
    // what the singer is about to reach can't wait for the end of its line: the words heard so far are timed already
    const soon = s.id === now.id && b < 1e9 && now.t < b && b - now.t < SOON || plain && s.id !== now.id;
    const real = H.filter(h => !h.empty).length; if (!s.cuts && b < 1e9 && real < 6 && s.early && (s.asked >= 3 || s.asked === real)) cuts = s.early; else if (!s.cuts && b < 1e9 && real < 6) { s.asked = real; const c = late({ A: lay(H, 'E'), from, sofar: b, lines: s.lines.filter(l => l.t > a - 7 && l.t < b + 6) }); if (c) cuts = s.early = c; else if (s.early) cuts = s.early; }
    const some = s.lines.filter(l => shifted(l.t) - .5 >= a && (soon ? shifted(l.t) + .8 : shifted(Math.min(l.next ?? 1e9, l.t + 12)) + .3) <= b); k = z; if (!some.length || (use !== turns[0] && !H.some(h => !h.empty))) continue; done += some.length;
    const go = cuts => solve({ A: lay(H, 'E'), B: H.every(h => h.P) ? lay(H, 'P') : null, from, lines: some, shape: { from: H[0].t0, loud: lay(H, 'loud') }, pitch: H.every(h => h.hz) ? { step: STEP, from: Math.round(from / STEP), hz: lay(H, 'hz'), sure: lay(H, 'sure') } : null, beats: s.grid, cuts, whole: full, sofar: soon ? b : 1e9, side: H.some(h => h.S) ? { A: sides(H, 'E', LETTERS), B: sides(H, 'P', COLS) } : null });
    const wait = !full && some.length < Math.max(8, s.ask || 0); let r = go(s.cuts || (wait ? s.early || (s.ask ? [] : null) : null)); if (!s.cuts && !wait && !r.cuts.length && s.early?.[0].d) r = go(s.early);   // what the start of the song said stands until the lines themselves say more
    // "the times are not late" is asked again when there is half as much more to go by: early on it often only means that it can't be told yet
    if (!s.cuts && some.length >= 8 && (full || some.length >= (s.ask || 0))) { if (full || r.cuts.length) s.cuts = r.cuts; else s.ask = some.length * 1.5; } if (!s.cuts && r.cuts.length) cuts = r.cuts; if (r.agree != null) agree.push(r.agree); const word = w => w && [+w.t.toFixed(3), +w.end.toFixed(3), +w.sure.toFixed(2), w.s.map(([c, t, v, e, n]) => [c, +t.toFixed(3), +v.toFixed(3), e ?? .5, ...(n ? [n] : [])])];
    if (H.every(h => h.P)) for (const m of r.missing) for (let q = Math.max(0, Math.floor(m.lo / PER)); q <= Math.min(all - 1, Math.floor(m.hi / PER)); q++) s.need.add(q);   // listened to at the sides, when there is time
    for (const i in r.lines) { res[i] = r.lines[i].map(word); how[i] = r.how[i]; } for (const i in r.bv) bv[i] = r.bv[i].map(word);
  }
  s.sent = key; if (!done) return;
  say({ id: s.id, key: s.key, lines: res, how, bv, all: full, sung, both: !!agree.length, agree: agree.length ? +(agree.reduce((x, y) => x + y) / agree.length).toFixed(3) : null, cuts: s.cuts || cuts, spent });
}

// ---- the score for the picture. The beat is heard over 30 s at a time, 20 s apart; the drums and notes in each part whose singer is out
const WIN = 1500, NEXT = 1000, BORDER = 6, half = Float32Array.from({ length: 31 }, (_, i) => { const x = i - 15; return (x ? Math.sin(Math.PI * x / 2) / (Math.PI * x) : .5) * (.5 + .5 * Math.cos(Math.PI * x / 16)); });
const windows = s => Math.max(1, Math.ceil((s.d * score.FPS - WIN + 2 * BORDER) / NEXT) + 1), wants = (s, w) => [Math.max(0, w * NEXT - BORDER) / score.FPS * SR, Math.min(s.d - .2, (w * NEXT - BORDER + WIN) / score.FPS) * SR];
const low = (get, from, n) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const c = 2 * (from + i); let v = 0; for (let j = 0; j < 31; j++) if (half[j]) v += get(c + j - 15) * half[j]; o[i] = v; } return o; };   // 44.1 to 22.05 kHz
async function beat(s, w) {
  const total = Math.floor(s.d * score.FPS), f0 = w * NEXT - BORDER, a = Math.max(0, f0), b = Math.min(total, f0 + WIN), x0 = Math.max(0, a * score.HOP - 512), x = low(j => ((s.L[j] || 0) + (s.R[j] || 0)) / 65536, x0, (b - a) * score.HOP + 1024), M = new Float32Array(WIN * score.MELS); await rest();
  for (let t = a; t < b; t += 200) { M.set(score.mels(i => x[i - x0] || 0, t, Math.min(200, b - t)), (t - f0) * score.MELS); await rest(); }
  const o = await beater.run({ [beater.inputNames[0]]: new ort.Tensor('float32', M, [1, WIN, score.MELS]) }), B = (o.beat || o[beater.outputNames[0]]).data, D = (o.downbeat || o[beater.outputNames[1]]).data;
  s.beats.set(w, { at: f0, B: Float32Array.from(B), D: Float32Array.from(D) });
  const beat = new Float32Array(total).fill(-99), down = new Float32Array(total).fill(-99); for (const [, h] of [...s.beats].sort((p, q) => q[0] - p[0])) for (let i = BORDER; i < WIN - BORDER; i++) { const t = h.at + i; if (t >= 0 && t < total) { beat[t] = h.B[i]; down[t] = h.D[i]; } } s.grid = score.grid(beat, down);
}
function clean(s, k) {   // the music of one part without its singer, measured the way the page measures the whole
  const fps = score.FPS; s.clean ??= new Song(s.d); let f = Math.ceil(k * PER * fps); if (f % 2) f++; let e = Math.ceil((k + 1) * PER * fps); if (e % 2) e++; e = Math.min(e, Math.floor(s.d * fps) & ~1); if (e - f < 2) { s.cleaned.add(k); return; }
  const x0 = f * score.HOP - 2048, x = low(j => (s.V[j] == null ? 0 : ((s.L[j] || 0) + (s.R[j] || 0)) / 2 - s.V[j]) / 32768, x0, (e - f) * score.HOP + 4096), m = score.measure(i => x[i - x0] || 0, f, e - f); s.clean.add(f, e - f, m.b, m.m); s.cleaned.add(k);
}
const pack = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
function tell(s) {
  const n = Math.ceil(s.d * 25), v = new Uint8Array(n), p = new Uint8Array(n); let sung = 0;
  for (const h of s.heard.values()) { if (!h.sung || !h.loud || h.empty) continue; sung++; for (let i = 0; i < h.loud.length; i += 8) { const j = Math.round((h.t0 + i) * TICK * 25); let m = -100; for (let q = i; q < i + 8 && q < h.loud.length; q++) m = Math.max(m, h.loud[q]); if (j < n) v[j] = Math.max(1, Math.min(255, (m + 72) * 3.5)); if (h.hz && j < n) { const q = Math.min(h.hz.length - 1, Math.round(i * TICK / STEP)); if (h.sure[q] > .5) p[j] = Math.round((69 + 12 * Math.log2(h.hz[q] / 440)) * 2); } } }
  const key = `${s.grid.length}:${sung}:${s.cleaned.size}`; if (key === s.told || (!s.grid.length && !sung)) return; s.told = key; const c = s.clean, r3 = t => +t.toFixed(3), r2 = t => +t.toFixed(2);
  say({ id: s.id, score: { beats: s.grid, all: scored(s), words: worded(s), sung: sung > 0, d: s.d, ...(sung && { rate: 25, voice: pack(v), pitch: pack(p) }), ...(c && { clean: [...s.cleaned].sort((x, y) => x - y).map(k => [r2(k * PER), r2((k + 1) * PER)]), kicks: c.kicks.map(e => [r3(e.t), r2(e.v)]), snares: c.snares.map(e => [r3(e.t), r2(e.v)]), notes: c.notes.map(e => [r3(e.t), r3(e.n), r2(e.v)]) }) } });
}

// ---- what to do next: the song that is playing, from where it is, then the one lined up after it. Each part is heard twice: at once
// as it is, which takes a second, and then again without the music in the way, which is more exact and takes longer.
// Taking the voice out keeps the graphics chip busy for a second at a time, and every window on the PC waits for it (up to three seconds without
// a new frame were measured). So that is only done while Orbit is out of sight and nobody uses the PC; the rest of the time one listener hears
// the voice through the music. The second one is left out then: it made the times worse (76% within a tenth of a second against 81%).
const better = () => away && !plain && !deaf, worded = s => !!s.lines?.length;
const scored = s => (!beater || s.beats.size >= windows(s)) && (!worded(s) || !better() || [...Array(parts(s)).keys()].every(k => s.cleaned.has(k) || !s.sung.has(k)));
const whole = s => scored(s) && (!worded(s) || s.heard.size >= parts(s) && (!better() || [...s.heard.values()].every(h => h.sung)));
// On battery the song that is playing is heard, without separating the voice, and only as far ahead as it needs to be; and the first
// parts of the one lined up after it, so that it doesn't start on a guess.
const FIRST = 3, AHEAD = 40, moved = (s, t) => { let d = 0; for (const c of s.cuts || []) if (t >= c.t) d = c.d; return t + d; }, silent = (s, a, b) => !s.lines.some(l => moved(s, l.t) - 4.5 < b && moved(s, Math.min(l.next ?? 1e9, l.t + 12)) + 4.5 > a);   // seconds; no line anywhere near
function skip(s) {
  for (let k = 0; k < parts(s); k++) if (!s.heard.has(k) && silent(s, k * PER, (k + 1) * PER)) {
    const n = Math.round((k + 1) * PER / STEP) - Math.round(k * PER / STEP), t0 = Math.round(k * PER / TICK), m = Math.round((k + 1) * PER / TICK) - t0;
    s.heard.set(k, { E: none(n, LETTERS), P: none(n, COLS), sung: true, empty: true, t0, loud: new Float32Array(m).fill(-100), hz: new Float32Array(n), sure: new Float32Array(n) });
  } s.skipped = true;
}
// While the second, longer listen runs nothing new is heard. So it waits until the first one is further ahead of
// the song than it will take; without this the words after the first ones were sung before anyone had listened to them.
let long = 12, quick = 1;   // s, as long as the longest of the last ones; the first long one opens the model as well. Measured, because a power
// saver or another program can make the same PC several times slower, plugged in or not
function ahead() { const s = songs.get(now.id); if (!s || !s.L || s.finished || !worded(s) || !ear) return true; let k = Math.max(0, Math.floor(now.t / PER)); while (k < parts(s) && s.heard.has(k)) k++; return k >= parts(s) || k * PER - now.t > long * 1.3 + 4; }
const waits = () => { const j = next(); return !!j && j[4] === 'heard' && j[0].id === now.id; };   // there is something of the playing song that nobody has listened to yet
let pace = null, job = null; const soon = () => !!job && job.s.id === now.id && !job.sung && (plain || job.j[2] / SR < now.t + Math.max(NEAR, quick * 8));   // plugged in, only what is about to be sung goes before the window and the picture; on a slow PC that begins earlier
// Plugged in, the second, longer listen lets everything else on the PC go first.
function hurry(on) { const p = on || plain ? -7 : 10; if (pace !== p) try { os.setPriority(0, p); pace = p; } catch { /* as it is */ } }   // Windows slows a hidden app's helper about ten times on battery. Everything done there is needed soon, so all of it asks for more: the beat, at normal priority, once held up all listening for half a minute
function aside(s, at) { if (!better() || !s.Z || !ahead()) return null; for (const k of [...s.need].sort((x, y) => x - y)) { const h = s.heard.get(k); if (k >= at && h?.sung && h.P && !h.empty && !h.S) return [s, k, k * CORE, Math.min(k * CORE + CORE + SIDE, s.d * SR), 'side']; } return null; }
function next() {
  const order = [...songs.values()].filter(s => s.L && !s.finished).sort((a, b) => (b.id === now.id) - (a.id === now.id));
  for (const s of order) {
    const mine = s.id === now.id; if (plain && !mine && !(worded(s) && ear)) continue;
    if (worded(s) && ear) {
      if (!s.skipped) skip(s); const n = parts(s), at = mine ? Math.max(0, Math.floor((now.t + 1) / PER)) : 0;
      for (const sung of better() ? [false, true] : [false]) {
        if (sung && !ahead()) return null;   // the next sound, or the next word of where the song is, comes back here
        if (sung && mine) for (const q of order) if (q !== s && worded(q)) { if (!q.skipped) skip(q); for (let k = 0; k < Math.min(FIRST, parts(q)); k++) if (!q.heard.has(k) && has(q, k ? k * CORE - SIDE : 0, Math.min(k * CORE + CORE + .3 * SR, q.d * SR))) return [q, k, k * CORE, k * CORE + CORE + SIDE, 'heard']; }   // the start of the song that comes next, before the long listen: a skip may come at any moment
        if (sung && mine) { const e = aside(s, at); if (e) return e; }   // brackets that are about to come go before the rest of the song
        for (let i = 0; i < n; i++) { const k = (at + i) % n, h = s.heard.get(k); if (h && (h.sung || !sung)) continue; const a = k * CORE; if (plain && (mine ? a > (now.t + AHEAD) * SR : k >= FIRST)) continue; const b = Math.min(a + CORE + SIDE, s.d * SR); if (has(s, a ? a - SIDE : 0, sung ? b : Math.min(b, a + CORE + .3 * SR))) return [s, k, a, b, sung ? 'sung' : 'heard']; }   // sound comes ten seconds at a time: the quick listen doesn't wait for the next lot over a moment of it
        if (plain && !mine) break;
        // the beat comes after the first, quick listen
        const w = bar(s, mine); if (w) return w;
      }
    }
    const e = aside(s, 0); if (e) return e;
    if (plain && !mine) continue; const w = bar(s, mine); if (w) return w; if (whole(s) && (worded(s) ? better() || plain || deaf : performance.now() - s.born > 90000)) finish(s);   // one that has been heard only once keeps its sound, for when everybody is away   // its words may still be on their way
  }
  return null;
}
function bar(s, mine) { if (!beater) return null; const n = windows(s), at = mine ? Math.min(n - 1, Math.max(0, Math.floor((now.t + 10) * score.FPS / NEXT))) : 0; for (let i = 0; i < n; i++) { const w = (at + i) % n; if (s.beats.has(w)) continue; const [a, b] = wants(s, w); if (has(s, a, b)) return [s, w, a, b, 'beat']; } return null; }
function finish(s) { match(s); s.finished = true; tell(s); s.L = s.R = s.V = s.Z = s.got = s.clean = null; s.beats.clear(); for (const h of s.heard.values()) if (!worded(s)) h.E = h.P = null; }
// On battery it rests between pieces that are not needed yet, so it never holds several processor cores for long. Nothing is heard
// differently, only later; a jump in the song or a new song ends the rest at once.
const NEAR = 12, idle = ms => new Promise(f => setTimeout(f, ms)), urgent = j => j[0].id === now.id && j[2] / SR < now.t + NEAR && j[3] / SR > now.t;
async function breathe(took) { for (const end = performance.now() + Math.min(4000, took * 2); plain && performance.now() < end;) { const j = next(); if (!j || urgent(j)) return; await idle(Math.min(200, end - performance.now())); } }
async function work() {
  if (busy || !(ear || beater)) return; busy = true;
  try {
    for (let j; (j = next());) {
      const [s, k, a, b, kind] = j, sung = kind === 'sung'; job = { s, j, sung: kind !== 'heard' }; hurry(soon()); if (sung && !(await open())) continue; let t = performance.now(); const began = t; const lap = n => { const q = performance.now(); spent[n] = Math.round((spent[n] || 0) + q - t); t = q; };
      if (kind === 'beat') { await beat(s, k); lap('beat'); match(s); tell(s); await breathe(performance.now() - began); continue; }
      if (kind === 'side') { await hear(s, k, true, true); lap('side'); match(s); lap('match'); continue; }
      if (sung) for (let q = Math.max(0, Math.floor((a - SIDE) / PIECE)); q * PIECE < b; q++) if (!s.sung.has(q)) { await sing(s, q); lap('voice'); clean(s, q); lap('drums'); if (waits() || !better()) break; }
      if (sung && (waits() || !better())) { if (!better()) shut(); continue; }   // what is done of it is kept, and it is taken up again after
      await hear(s, k, sung); lap('listen'); if (!sung) quick = Math.max((performance.now() - began) / 1000, quick * .8); match(s); lap('match'); if (sung) { tell(s); long = Math.max((performance.now() - began) / 1000, long * .8); } await breathe(performance.now() - began);
    }
  } catch (e) { say({ error: String(e && e.stack || e).slice(0, 600) }); }
  busy = false; clearTimeout(rested); rested = setTimeout(quiet, 12000);
}
// The singing model takes 3 GB while it is open, so it is closed when there is nothing to do; the whole process ends a little later.
let rested = 0;
function quiet() {
  if (busy) return; shut();
  rested = setTimeout(() => { if (!busy) process.exit(0); }, [...songs.values()].some(s => s.L && !s.finished) ? 300000 : 30000);
}
function shut() { if (voice) { voice.release().catch(() => {}); voice = null; } }
async function open() {
  if (!ear2) try { groups = require('./phone-groups.json'); ear2 = await load('phones-int8.onnx', 3); } catch { /* one listener, then */ }
  if (voice) return voice; if (os.freemem() < 6e9) { deaf = true; return null; }   // it needs 3 GB
  try { voice = await ort.InferenceSession.create(path.join(DIR, 'kim2.onnx'), { executionProviders: ['dml'], enableCpuMemArena: false, enableMemPattern: false }); } catch { deaf = true; }   // without the graphics chip it is too slow, so the letters are heard through the music
  return voice;
}

const file = n => [path.join(DIR, n), path.join(__dirname, n)].find(f => fs.existsSync(f)), load = async (n, threads) => { const f = file(n); if (!f) return null; try { return await ort.InferenceSession.create(f, { intraOpNumThreads: threads, executionProviders: ['cpu'], enableCpuMemArena: false, enableMemPattern: false }); } catch (e) { say({ error: `${n}: ${e.message}`.slice(0, 600) }); return null; } };
port.on('message', ({ data: m }) => {
  if (m.kind === 'sound') put(m);
  else if (m.kind === 'words') { const s = song(m.id); s.lines = m.lines; s.key = m.key; s.sent = ''; s.cuts = null; s.ask = 0; s.early = null; s.need.clear(); if (s.skipped) { s.heard.clear(); s.skipped = false; } match(s); }
  else if (m.kind === 'back') away = false;
  else if (m.kind === 'now') { now = { id: m.id, t: m.t }; plain = !!m.battery; away = !!m.away; if (!away && !busy) shut(); if (busy) hurry(soon()); if (songs.has(m.id)) { const s = songs.get(m.id); songs.delete(m.id); songs.set(m.id, s); } }
  work();
});

(async () => {
  const t0 = performance.now(); hurry(true);
  try {
    ort = require(path.join(DIR, 'node_modules', 'onnxruntime-node'));
    ear = await load('mms-int8.onnx', 3); pitcher = await load('pitch.onnx', 1); beater = await load('beat-small.onnx', 3); if (!ear && !beater) throw new Error('no models');
    say({ ready: true, voice: !deaf, ms: Math.round(performance.now() - t0) }); spent.start = Math.round(performance.now() - t0); work();
  } catch (e) { say({ error: String(e && e.stack || e).slice(0, 600), fatal: true }); }
})();
