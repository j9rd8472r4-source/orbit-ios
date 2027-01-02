'use strict';
// Looks at pictures of artists for the top of their page: finds faces (YuNet), tells people apart (SFace) and cuts them out (Robust Video
// Matting). A process of its own, started by desktop/artists.js at the lowest priority (a little above it while somebody waits for a photo), only while there is something to make, and closed again.
// It talks to the hidden maker page (web/artist-maker.js) over a port of their own. Nothing about a face is kept, and nothing leaves the PC.
// The models live in the data folder, ear\artist\ (see README), next to the lyric listener's onnxruntime.
const path = require('path'), os = require('os'), fs = require('fs');
const DIR = process.argv[2], CORES = Math.max(1, Math.min(2, os.cpus().length >> 1));
let ort = null; const nets = new Map(), rec = new Map();
function net(name) {
  if (!nets.has(name)) nets.set(name, (async () => { ort ||= require(path.join(DIR, 'node_modules', 'onnxruntime-node')); return ort.InferenceSession.create(path.join(DIR, 'artist', name), { intraOpNumThreads: CORES, interOpNumThreads: 1, executionProviders: ['cpu'], enableCpuMemArena: false, logSeverityLevel: 3 }); })());
  return nets.get(name);
}
const same = () => ['face-same.onnx', 'face_recognition_sface_2021dec.onnx'].find(f => fs.existsSync(path.join(DIR, 'artist', f))) || 'face_recognition_sface_2021dec.onnx';
const jobs = {
  /** rgba: 640 x 640. Faces in those pixels, the surest first: { x, y, w, h, sure, pts: eyes, nose, corners of the mouth }. */
  async faces({ rgba, least = .7 }) {
    const s = await net('face_detection_yunet_2023mar.onnx'), N = 640, x = new Float32Array(3 * N * N); for (let i = 0, n = N * N; i < n; i++) { x[i] = rgba[i * 4 + 2]; x[n + i] = rgba[i * 4 + 1]; x[2 * n + i] = rgba[i * 4]; }
    const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, N, N]) }), l = [];
    for (const k of [8, 16, 32]) { const w = N / k, c = o[`cls_${k}`].data, b = o[`obj_${k}`].data, r = o[`bbox_${k}`].data, p = o[`kps_${k}`].data;
      for (let i = 0; i < c.length; i++) { const sure = Math.sqrt(Math.min(1, Math.max(0, c[i])) * Math.min(1, Math.max(0, b[i]))); if (sure < least) continue; const cx = i % w, cy = i / w | 0, W = Math.exp(r[i * 4 + 2]) * k, H = Math.exp(r[i * 4 + 3]) * k;
        l.push({ x: (cx + r[i * 4]) * k - W / 2, y: (cy + r[i * 4 + 1]) * k - H / 2, w: W, h: H, sure, pts: [0, 1, 2, 3, 4].map(j => [(p[i * 10 + j * 2] + cx) * k, (p[i * 10 + j * 2 + 1] + cy) * k]) }); } }
    const out = []; for (const f of l.sort((a, b) => b.sure - a.sure)) { if (out.every(g => { const w = Math.min(f.x + f.w, g.x + g.w) - Math.max(f.x, g.x), h = Math.min(f.y + f.h, g.y + g.h) - Math.max(f.y, g.y), i = w > 0 && h > 0 ? w * h : 0; return i / (f.w * f.h + g.w * g.h - i) < .3; })) out.push(f); if (out.length >= 24) break; }
    return out;
  },
  /** rgba: a face turned upright in 112 x 112. 128 numbers of length 1. */
  async print({ rgba }) {
    const s = await net(same()), n = 112 * 112, x = new Float32Array(3 * n); for (let i = 0; i < n; i++) { x[i] = rgba[i * 4]; x[n + i] = rgba[i * 4 + 1]; x[2 * n + i] = rgba[i * 4 + 2]; }
    const v = Object.values(await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, 112, 112]) }))[0].data, l = Math.hypot(...v); return l > 0 ? Float32Array.from(v, a => a / l) : null;
  },
  /** The person in a picture. key: pictures of one shot in a row, which helps the outline; keep: the last ones are remembered. full: with the colours of the person alone, else only the outline. */
  async cut({ rgba, w, h, small, key, full }) {
    const s = await net('rvm_mobilenetv3_fp32.onnx'), n = w * h, x = new Float32Array(3 * n); for (let i = 0; i < n; i++) { x[i] = rgba[i * 4] / 255; x[n + i] = rgba[i * 4 + 1] / 255; x[2 * n + i] = rgba[i * 4 + 2] / 255; }
    const r = (key && rec.get(key)) || Array.from({ length: 4 }, () => new ort.Tensor('float32', new Float32Array(1), [1, 1, 1, 1]));
    const feed = { src: new ort.Tensor('float32', x, [1, 3, h, w]), r1i: r[0], r2i: r[1], r3i: r[2], r4i: r[3], downsample_ratio: new ort.Tensor('float32', [small || 1], [1]) };
    const o = await s.run(feed, full ? undefined : ['pha', 'r1o', 'r2o', 'r3o', 'r4o']); if (key) { if (!rec.has(key)) rec.clear(); rec.set(key, [o.r1o, o.r2o, o.r3o, o.r4o]); }
    const a = o.pha.data; if (!full) { const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = a[i] * 255 + .5; return m; }
    const f = o.fgr.data, out = new Uint8Array(4 * n), b = v => (v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + .5); for (let i = 0; i < n; i++) { out[i * 4] = b(f[i]); out[i * 4 + 1] = b(f[n + i]); out[i * 4 + 2] = b(f[2 * n + i]); out[i * 4 + 3] = b(a[i]); } return out;
  },
  /** Something from the internet, or part of it: { status, total, data }. */
  async get({ url, from, to, wait = 20 }) {
    if (!/^https:\/\//.test(url)) throw new Error('no'); const { net: web } = require('electron');
    const res = await web.fetch(url, { headers: to ? { Range: `bytes=${from}-${to - 1}` } : {}, credentials: 'omit', signal: AbortSignal.timeout(wait * 1000) }); if (to && res.status !== 206) { await res.body?.cancel().catch(() => {}); return { status: res.status }; }
    return { status: res.status, total: +(/\/(\d+)$/.exec(res.headers.get('content-range') || '') || [])[1] || 0, data: new Uint8Array(await res.arrayBuffer()) };
  },
};
process.parentPort.on('message', e => {
  const port = e.ports[0]; if (!port) return; port.start(); let line = Promise.resolve(); for (const f of ['face_detection_yunet_2023mar.onnx', 'rvm_mobilenetv3_fp32.onnx', same()]) net(f).catch(() => {});   // opened while the pictures are still on their way
  const answer = async m => { try { port.postMessage({ n: m.n, ok: await jobs[m.what](m) }); } catch (x) { port.postMessage({ n: m.n, error: String(x?.message || x) }); } };
  port.on('message', ({ data: m }) => { if (!jobs[m.what]) return; if (m.what === 'get') answer(m); else line = line.then(() => answer(m)); });
});
