'use strict';
// Streamed songs: does ear-listen.js read the pieces YouTube hands to the player (MP4 and WebM), and does music-ear.js find the beats
// in the right place? Needs ffmpeg. The site's side is acted out here; ffmpeg stands in for Safari's decoder.
//   node tests/ear.test.js
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { execFileSync } = require('child_process');
const W = f => fs.readFileSync(path.join(__dirname, '../Web', f), 'utf8'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ear-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
let bad = 0; const ok = (n, v, more = '') => { console.log(v ? 'ok  ' : 'FAIL', n, more); if (!v) bad++; };

// 30 seconds with a thump every half second from 0.5, over quiet noise
const SR = 44100, LEN = 30, pcm = Buffer.alloc(SR * LEN * 2);
for (let i = 0; i < SR * LEN; i++) { const t = i / SR, b = t % .5; let v = (Math.random() - .5) * .01; if (t >= .5) v += .8 * Math.exp(-b * 18) * Math.sin(2 * Math.PI * 62 * b); pcm.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767, i * 2); }
const raw = path.join(dir, 'in.raw'); fs.writeFileSync(raw, pcm); const src = ['-f', 's16le', '-ar', SR, '-ac', 1, '-i', raw];
const mp4 = path.join(dir, 'a.mp4'), webm = path.join(dir, 'a.webm');
ff(...src, '-ac', 2, '-c:a', 'aac', '-b:a', '128k', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-frag_duration', 10e6, mp4);
ff(...src, '-ac', 2, '-c:a', 'libopus', '-b:a', '128k', '-cluster_time_limit', 10000, webm);

async function hear(type, file, cut) {
  const posts = []; let busy = 0, n = 0;
  class MediaSource { addSourceBuffer() { return new ManagedSourceBuffer(); } } class ManagedMediaSource extends MediaSource {}
  class SourceBuffer { appendBuffer() {} } class ManagedSourceBuffer extends SourceBuffer {}
  class OfflineAudioContext { decodeAudioData(d, yes, no) { busy++; const f = path.join(dir, `p${n++}`); fs.writeFileSync(f, Buffer.from(d)); let x; try { x = ff('-i', f, '-f', 'f32le', '-ar', 22050, '-ac', 1, '-'); } catch (e) { busy--; no(e); return; } const s = new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length)); setTimeout(() => { busy--; yes({ numberOfChannels: 1, getChannelData: () => s }); }, 1); } }
  const g = { console, setTimeout, ManagedMediaSource, ManagedSourceBuffer, OfflineAudioContext, webkit: { messageHandlers: { orbitYTM: { postMessage: m => posts.push(m) } } }, document: { getElementById: () => ({ getVideoData: () => ({ video_id: 'abcdefghijk' }) }) } }; g.window = g;
  vm.createContext(g); vm.runInContext(W('ear-measure.js'), g); vm.runInContext(W('ear-listen.js'), g);
  const b = new g.ManagedMediaSource().addSourceBuffer(type), all = fs.readFileSync(file);
  for (let at = 0; at < all.length; at += cut) { const p = all.subarray(at, at + cut); b.appendBuffer(new Uint8Array(p)); }
  for (let i = 0; i < 240; i++) { await new Promise(r => setTimeout(r, 25)); if (!busy && posts.filter(m => m.event === 'music').length >= 3 && i > 20) break; }
  return posts;
}
function page(posts) {
  const g = { console, performance, atob, setInterval: () => {}, P: { duration: LEN, playing: true }, current: () => ({ id: 'abcdefghijk' }), songClock: () => 10, send() {} }; g.window = g;
  vm.createContext(g); vm.runInContext(W('ear-measure.js'), g); vm.runInContext(W('song-ear.js'), g); vm.runInContext(W('beat-grid.js'), g); vm.runInContext(W('music-ear.js'), g); for (const m of posts) g.orbitMusic(JSON.parse(JSON.stringify(m))); return g;
}
const beats = s => { const k = s.between('kicks', 1, LEN - 1), off = k.map(e => Math.abs(e.t * 2 - Math.round(e.t * 2)) / 2); return [k.length, off.length ? Math.max(...off) : 9]; };
(async () => {
  for (const [name, type, file, cut] of [['MP4 in one go', 'audio/mp4; codecs="mp4a.40.2"', mp4, 1e9], ['MP4 in bits', 'audio/mp4; codecs="mp4a.40.2"', mp4, 7001], ['WebM', 'audio/webm; codecs="opus"', webm, 1e9]]) {
    const posts = await hear(type, file, cut), how = posts.filter(m => m.event === 'ear').map(m => m.how).join(), g = page(posts), s = g.OrbitEar.now();
    ok(name + ': heard', !!s, how); if (!s) continue; const [n, off] = beats(s);
    ok(name + ': every thump', n >= 54 && n <= 58, n + ' of 56'); ok(name + ': on time', off <= .045, 'worst ' + off.toFixed(3) + ' s'); ok(name + ': whole song', s.knows(1) && s.knows(LEN - 1));
  }
  const g = page([]), half = ff(...src, '-ar', 22050, '-f', 's16le', '-');   // a kept song, 2.5 seconds at a time
  for (let i = 0, k = 22050 * 2.5 * 2 / 2 | 0; i * k * 2 < half.length; i++) g.orbitSound({ id: 'abcdefghijk', d: LEN, t: i * k / 22050, pcm: half.subarray(i * k * 2, (i + 1) * k * 2).toString('base64') });
  const s = g.OrbitEar.now(), [n, off] = s ? beats(s) : [0, 9]; ok('kept song: every thump', n >= 54 && n <= 58, n + ' of 56'); ok('kept song: on time', off <= .03, 'worst ' + off.toFixed(3) + ' s');
  fs.rmSync(dir, { recursive: true }); process.exit(bad ? 1 : 0);
})();
