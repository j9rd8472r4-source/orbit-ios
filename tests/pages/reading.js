'use strict';
// Downloaded songs: what the phone heard in them is used even when iOS reports the wrong length, and the rest are read while nothing plays.
module.exports = { sizes: [[390, 844]], async run({ ev, W, ok }) {
  await ev(() => { window.reads = []; const f = window.fetch, lens = Object.fromEntries(demo.T.map(t => [t.id, t.duration]));
    window.fetch = async (u, o) => { u = String(u); if (u.startsWith('band?')) return new Response('', { status: 404 }); if (!u.startsWith('ear?')) return f(u, o);
      const id = decodeURIComponent(u.slice(7)); reads.push(id); const n = Math.round(lens[id] * 50 / 2) * 2, a = new Uint8Array(16 + n * 24 + n / 2 * 49), v = new DataView(a.buffer);
      v.setUint32(0, 0x4f524245); v.setFloat64(4, lens[id] * 2, true); v.setInt32(12, n, true); for (let i = 16; i < a.length; i++) a[i] = (i * 7) % 90; return new Response(a); };
    OrbitEar.hear = () => {}; const c = orbitLocal.call; orbitLocal.call = async (a, ...x) => a === 'offlineTracks' ? demo.T : c(a, ...x); offlineIds = new Set(demo.T.map(t => t.id)); });
  await W(12000); const n = await ev(() => reads.length); ok('downloads are read while nothing plays', n > 3, n);
  await ev(() => play(demo.T, 0)); await W(5000); ok('the reading is used for the song that plays', await ev(() => !!OrbitEar.now()), await ev(() => OrbitEar.says && OrbitEar.says()));
} };
