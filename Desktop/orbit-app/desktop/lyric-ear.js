// Listens for the words. A process of its own (started by desktop/lyric-times.js) that gets a song's sound piece by
// piece as the hidden YouTube Music page loads it, takes the singing out of the music (Kim Vocal 2), hears which letter is sung in
// each 20 ms (Meta's MMS aligner) and matches the known words to that (lyric-align.js). Nothing is saved here, and nothing leaves
// the PC. The two models and onnxruntime live in the data folder, ear\ (see README).
const fs = require('fs'), path = require('path'), os = require('os');
const { align, LETTERS, STEP } = require('./lyric-align');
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
async function sound(o) {   // back to sound, both channels mixed to one
  const v = new Float32Array(SZ + N), w = new Float32Array(SZ + N);
  for (let t = 0; t < DT; t++) {
    re.fill(0); im.fill(0);
    for (let k = 0; k < DF; k++) { const a = o[k * DT + t], b = o[(DF + k) * DT + t], c = o[(2 * DF + k) * DT + t], d = o[(3 * DF + k) * DT + t]; re[k] = a - d; im[k] = -(b + c); if (k) { re[N - k] = a + d; im[N - k] = -(c - b); } }
    fft(re, im, ro, io); for (let i = 0; i < N; i++) { const j = t * HOP + i; v[j] += (ro[i] - io[i]) / 2 / N * win[i]; w[j] += win[i] ** 2; }
    if (t % 64 === 63) await rest();
  }
  for (let i = 0; i < v.length; i++) if (w[i] > 1e-6) v[i] /= w[i];
  return v.subarray(N / 2 + TRIM, N / 2 + SZ - TRIM);
}

// ---- 44.1 kHz to the 16 kHz the letters model wants, for whole pieces of a song: `get(i)` is a sample of it
const RATE = SR / 16000, REACH = Math.ceil(24 * RATE), TAPS = 2 * REACH + 1, PHASE = 160;   // 441 samples in, 160 out
const sinc = Array.from({ length: PHASE }, (_, i) => { const at = i * 441 / PHASE % 1, w = new Float32Array(TAPS); let k = 0; for (let j = 0; j < TAPS; j++) { const x = (j - REACH - at) / RATE; w[j] = Math.abs(x) >= 24 ? 0 : (x === 0 ? 1 : Math.sin(Math.PI * x * .95) / (Math.PI * x * .95)) * (.5 + .5 * Math.cos(Math.PI * x / 24)); k += w[j]; } return w.map(v => v / k); });
function to16(get, from, n, out) {
  const a = Math.floor(from * 441 / PHASE) - REACH, x = new Float32Array(Math.ceil(n * RATE) + TAPS + 2); for (let i = 0; i < x.length; i++) x[i] = get(a + i);
  for (let i = 0; i < n; i++) { const f = from + i, w = sinc[f % PHASE], b = Math.floor(f * 441 / PHASE) - REACH - a; let v = 0; for (let j = 0; j < TAPS; j++) v += x[b + j] * w[j]; out[i] = v; }
}

// ---- the songs
const CORE = PIECE, SIDE = 1.5 * SR, songs = new Map();   // letters are heard for 5.7 s at a time, with 1.5 s around it
let ort = null, voice = null, ear = null, busy = false, now = { id: '', t: 0 }, plain = false, deaf = !fs.existsSync(path.join(DIR, 'kim2.onnx')); const spent = {};   // ms, for the log
function song(id) {
  let s = songs.get(id); if (s) return s;
  s = { id, d: 0, L: null, R: null, V: null, got: null, sung: new Set(), heard: new Map(), lines: null, sent: '', off: 0 };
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

async function sing(s, k) {   // one piece of the song, only the singing
  const a = k * PIECE, l = new Float32Array(SZ), r = new Float32Array(SZ); for (let i = 0; i < SZ; i++) { const j = a - TRIM + i; if (j >= 0 && j < s.L.length) { l[i] = s.L[j] / 32768; r[i] = s.R[j] / 32768; } }
  const x = await spectrum(l, r), y = (await voice.run({ [voice.inputNames[0]]: new ort.Tensor('float32', x, [1, 4, DF, DT]) }))[voice.outputNames[0]].data, v = await sound(y);
  for (let i = 0; i < PIECE && a + i < s.V.length; i++) s.V[a + i] = Math.max(-32768, Math.min(32767, v[i] * 32768));
  s.sung.add(k);
}
async function hear(s, k, sung) {   // the letters in one part of the song
  const a = k * CORE, from = Math.max(0, a - SIDE), to = Math.min(s.L.length, a + CORE + SIDE), f0 = Math.floor(from / RATE), n = Math.floor((to - from) / RATE), x = new Float32Array(n);
  const get = sung ? j => s.V[j] || 0 : j => ((s.L[j] || 0) + (s.R[j] || 0)) / 2;
  for (let q = 0; q < n; q += 32000) { to16(get, f0 + q, Math.min(32000, n - q), x.subarray(q)); await rest(); }
  let mean = 0, dev = 0; for (const v of x) mean += v; mean /= n; for (const v of x) dev += (v - mean) ** 2; dev = Math.sqrt(dev / n + 1e-7); for (let i = 0; i < n; i++) x[i] = (x[i] - mean) / dev;
  const out = (await ear.run({ [ear.inputNames[0]]: new ort.Tensor('float32', x, [1, n]) }))[ear.outputNames[0]], T = out.dims[1], V = out.dims[2];
  const first = Math.round(a / SR / STEP), last = Math.round((a + CORE) / SR / STEP), base = f0 / 16000 / STEP, E = new Float32Array((last - first) * LETTERS).fill(-8); for (let t = first; t < last; t++) E[(t - first) * LETTERS] = 0;
  for (let t = first; t < last; t++) { const i = Math.round(t - base); if (i < 0 || i >= T) continue; let m = -1e9, z = 0; for (let v = 0; v < V; v++) m = Math.max(m, out.data[i * V + v]); for (let v = 0; v < V; v++) z += Math.exp(out.data[i * V + v] - m); z = Math.log(z) + m; for (let v = 0; v < LETTERS; v++) E[(t - first) * LETTERS + v] = out.data[i * V + v] - z; }
  s.heard.set(k, { E, sung });
}

// ---- matching: every run of parts that has been heard, for the lines that lie inside it
function match(s) {
  if (!s.lines || !s.heard.size) return; const parts = Math.ceil(s.d * SR / CORE), per = CORE / SR, res = {}; let done = 0, sung = true;
  for (let k = 0; k < parts; k++) {
    if (!s.heard.has(k)) continue; let z = k; while (s.heard.has(z + 1)) z++;
    const first = Math.round(k * per / STEP), size = [...Array(z - k + 1)].map((_, i) => s.heard.get(k + i).E.length), E = new Float32Array(size.reduce((a, b) => a + b)); size.reduce((at, n, i) => { E.set(s.heard.get(k + i).E, at); return at + n; }, 0);
    const a = k ? k * per : -9, b = z + 1 >= parts ? 1e9 : (z + 1) * per; if (!s.offSure) offset(s, E, first * STEP, a, b);
    const some = s.lines.filter(l => l.t + s.off - .5 >= a && Math.min(l.next ?? 1e9, l.t + 12) + s.off + .3 <= b); done += some.length;
    if (some.length) align(E, first * STEP, some.map(l => ({ t: l.t + s.off, next: l.next == null ? null : l.next + s.off, words: l.words }))).forEach((r, n) => { res[some[n].i] = r.map(w => w && [+w.t.toFixed(3), +w.end.toFixed(3), +w.p.toFixed(3), w.s.map(([c, t]) => [c, +t.toFixed(3)])]); });
    k = z;
  }
  for (const h of s.heard.values()) sung = sung && h.sung;
  const all = s.heard.size >= parts, key = `${done}:${all}:${s.off}:${[...s.heard.values()].filter(h => h.sung).length}`; if (key === s.sent || !done) return; s.sent = key;
  say({ id: s.id, key: s.key, lines: res, all, sung, off: s.off, spent });
}
// Line times from the internet can be off by a second or more for this recording. When most lines agree on how far, all of them move.
function offset(s, E, from, a, b) {
  const some = s.lines.filter(l => l.t - 4 >= a && l.t + 10 <= b).slice(0, 12); if (some.length < 4) return;
  const r = align(E, from, some, { slack: 3.6 }), d = r.flatMap((l, n) => l[0] && l.reduce((x, w) => x + (w?.p || 0), 0) / l.length > .12 ? [l[0].t - some[n].t] : []).sort((x, y) => x - y); if (d.length < 4) return;
  const mid = d[d.length >> 1], near = d.filter(x => Math.abs(x - mid) < .35).length; if (near < d.length * .6) return;
  s.offSure = some.length >= 8; s.off = Math.abs(mid) > .4 ? +mid.toFixed(2) : 0;
}

// ---- what to do next: the song that is playing, from where it is, then the one lined up after it. Each part is heard twice: at once
// as it is, which takes a second, and then again without the music in the way, which is more exact and takes three.
const better = () => !plain && !deaf, whole = s => s.heard.size >= Math.ceil(s.d * SR / CORE) && (!better() || [...s.heard.values()].every(h => h.sung));
// On battery only the song that is playing is heard, without separating the voice, and only as far ahead as it needs to be.
const AHEAD = 40, silent = (s, a, b) => !s.lines.some(l => l.t + s.off - 4.5 < b && Math.min(l.next ?? 1e9, l.t + 12) + s.off + 4.5 > a);   // seconds; no line anywhere near
function skip(s) { const parts = Math.ceil(s.d * SR / CORE), per = CORE / SR; for (let k = 0; k < parts; k++) if (!s.heard.has(k) && silent(s, k * per, (k + 1) * per)) { const E = new Float32Array((Math.round((k + 1) * per / STEP) - Math.round(k * per / STEP)) * LETTERS).fill(-8); for (let i = 0; i < E.length; i += LETTERS) E[i] = 0; s.heard.set(k, { E, sung: true }); } s.skipped = true; }
let pace = null, job = null; const soon = () => !!job && job.s.id === now.id && !job.sung;
function hurry(on) { if (pace !== on) try { os.setPriority(0, on ? -7 : 0); pace = on; } catch { /* as it is */ } }   // Windows slows a hidden app's helper about ten times on battery, so the playing song asks for more; the rest can wait
function next() {
  const order = [...songs.values()].filter(s => s.lines && s.L && !s.finished).sort((a, b) => (b.id === now.id) - (a.id === now.id));
  for (const s of order) {
    if (plain && s.id !== now.id) continue; if (!s.skipped) skip(s);
    const parts = Math.ceil(s.d * SR / CORE), at = s.id === now.id ? Math.max(0, Math.floor((now.t + 1) * SR / CORE)) : 0;
    for (const sung of better() ? [false, true] : [false]) for (let i = 0; i < parts; i++) { const k = (at + i) % parts, h = s.heard.get(k); if (h && (h.sung || !sung)) continue; const a = k * CORE; if (plain && a > (now.t + AHEAD) * SR) continue; const b = Math.min(a + CORE + SIDE, s.d * SR); if (has(s, a ? a - SIDE : 0, b)) return [s, k, a, b, sung]; }
  }
  return null;
}
async function work() {
  if (busy || !ear) return; busy = true;
  try {
    for (let j; (j = next());) {
      const [s, k, a, b, sung] = j; job = { s, sung }; hurry(soon()); if (sung && !(await open())) continue; let t = performance.now(); const lap = n => { const q = performance.now(); spent[n] = Math.round((spent[n] || 0) + q - t); t = q; };
      if (sung) for (let q = Math.max(0, Math.floor((a - SIDE) / PIECE)); q * PIECE < b; q++) if (!s.sung.has(q)) await sing(s, q); lap('voice');
      await hear(s, k, sung); lap('letters'); match(s); lap('match');
      if (whole(s)) { s.finished = true; s.L = s.R = s.V = s.got = null; }
    }
  } catch (e) { say({ error: String(e && e.stack || e).slice(0, 600) }); }
  busy = false; clearTimeout(rested); rested = setTimeout(quiet, 12000);
}
// The singing model takes 3 GB while it is open, so it is closed when there is nothing to do; the whole process ends a little later.
let rested = 0;
function quiet() {
  if (busy) return; if (voice) { voice.release().catch(() => {}); voice = null; }
  rested = setTimeout(() => { if (!busy) process.exit(0); }, [...songs.values()].some(s => s.lines && s.L && !s.finished) ? 300000 : 30000);
}
async function open() {
  if (voice) return voice; if (os.freemem() < 6e9) { deaf = true; return null; }   // it needs 3 GB
  try { voice = await ort.InferenceSession.create(path.join(DIR, 'kim2.onnx'), { executionProviders: ['dml'], enableCpuMemArena: false, enableMemPattern: false }); } catch { deaf = true; }   // without the graphics chip it is too slow, so the letters are heard through the music
  return voice;
}

port.on('message', ({ data: m }) => {
  if (m.kind === 'sound') put(m);
  else if (m.kind === 'words') { const s = song(m.id); s.lines = m.lines; s.key = m.key; s.sent = ''; s.off = 0; s.offSure = false; if (s.skipped) { s.heard.clear(); s.skipped = false; } match(s); }
  else if (m.kind === 'now') { now = { id: m.id, t: m.t }; plain = !!m.battery; if (busy) hurry(soon()); if (songs.has(m.id)) { const s = songs.get(m.id); songs.delete(m.id); songs.set(m.id, s); } }
  work();
});

(async () => {
  const t0 = performance.now(); hurry(true);
  try {
    ort = require(path.join(DIR, 'node_modules', 'onnxruntime-node'));
    ear = await ort.InferenceSession.create(path.join(DIR, 'mms-int8.onnx'), { intraOpNumThreads: 3, executionProviders: ['cpu'], enableCpuMemArena: false, enableMemPattern: false });
    say({ ready: true, voice: !deaf, ms: Math.round(performance.now() - t0) }); spent.start = Math.round(performance.now() - t0); work();
  } catch (e) { say({ error: String(e && e.stack || e).slice(0, 600), fatal: true }); }
})();
