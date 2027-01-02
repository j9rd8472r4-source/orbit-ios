// The moving artists of the artist page: which pictures are good enough (web/artist-rules.js, the same cases as the iPhone's tests/clip-check.swift),
// and when they are made and kept (desktop/artists.js).
const { createEnergy } = require('../desktop/energy');
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { EventEmitter } = require('events');
const R = require('../desktop/web/artist-rules'), { createArtists } = require('../desktop/artists'), { W, H } = R;
const look = (x, y, w, h, { body = true, quilt = 0, seen = true, bright } = {}) => {   // a head with shoulders under it
  const mask = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const u = (i + .5) / W, v = (j + .5) / H, far = Math.abs(u - x - w / 2), head = far < w * .65 && v > y - h * .25 && v < y + h * 1.05; mask[j * W + i] = head || (v >= y + h * 1.05 && ((body && far < w * 1.3) || far < quilt)) ? 1 : 0; }
  return { mask, face: seen ? { x, y, w, h } : null, bright };
}, each = f => Array.from({ length: 14 }, (_, i) => f(i)), problem = l => { const c = R.clean(l); return c.why || (c.to - c.from < l.length * .85 ? 'only a part' : null); };
test('shots of a video', () => {
  const ok = l => assert.equal(problem(l), null), no = l => assert.notEqual(problem(l), null);
  ok(each(i => look(.4 + .004 * (i % 3), .24, .2, .36))); ok(each(i => look(.4 + .02 * (i % 4), .24 + .01 * (i % 3), .18, .32, { seen: i % 5 !== 0 })));
  no(each(i => look(.4, .24, .2, .36, { body: i % 3 === 0, quilt: i % 3 === 0 ? .5 : 0 }))); no(each(i => look(.4, .24, .2, .3, { quilt: i % 6 === 0 ? .5 : 0 }))); no(each(() => look(.4, .24, .2, .36, { body: false })));
  no(each(i => look(.4, .2 - .022 * i, .2, .36))); no(each(i => look(.4, .24, .2, .36, { seen: i % 3 === 0 }))); no(each(i => look(.4, .24, .2, .36, { bright: 120 - i * 9 })));
});
test('one picture', () => {
  const plain = look(.4, .24, .2, .36), paint = f => { const m = Uint8Array.from(plain.mask); f(m); return { mask: m, face: plain.face }; }; assert.equal(R.flaw(plain), null); assert.equal(R.flaw(look(.3, .1, .4, .72)), null); assert.ok(R.flaw({ ...plain, crowd: true }));
  assert.ok(R.flaw(paint(m => { for (let y = 2; y < 14; y++) m.fill(1, y * W + 2, y * W + 10); }))); assert.ok(R.flaw(paint(m => { for (let y = 12; y < 17; y++) m.fill(0, y * W + 21, y * W + 25); }))); assert.ok(R.flaw(paint(m => { for (let y = 24; y < 36; y++) for (let x = 0; x < W; x++) if (((x >> 1) + (y >> 1)) % 2 === 0) m[y * W + x] = 1; })));
});
test('light and sharpness', () => {
  const shade = (a, b) => Array.from({ length: 5 }, () => Uint8Array.from({ length: 100 }, (_, i) => a + (b - a) * i / 99)); for (const [a, b, good] of [[30, 180, true], [88, 178, true], [9, 86, true], [112, 220, false], [16, 46, false]]) assert.equal(!R.hidden(shade(a, b)), good);
  const wave = k => Uint8Array.from({ length: 10000 }, (_, i) => { const x = i % 100 / k, y = (i / 100 | 0) / k; return 128 + 60 * Math.sin(x * 1.1) * Math.cos(y * .9) + 50 * Math.sin(x * .2); }); assert.ok(R.crispOf(wave(1), 100) > .33 && R.crispOf(wave(3), 100) < .28);
  assert.ok(R.score({ crisp: .36, tall: .5, like: .6, light: 140 }) >= R.GREAT); assert.ok(R.score({ crisp: .275, tall: .38, like: .5, light: 120 }) < R.GREAT); assert.ok(R.score({ crisp: .4, tall: .6, like: .55, light: 200, bright: 40 }) < R.GREAT);
});
test('whose face it is', () => {
  const face = a => [Math.cos(a), Math.sin(a)], k = R.known([], [[face(0)], [face(.3), face(1.8)], [], [face(4)]]); assert.ok(k.length === 2 && R.best(face(.1), k) > .9 && R.best(face(1.8), k) < R.SAME); assert.equal(R.known([face(0)], [[face(.2), face(2)]]).length, 2);
  const c = Math.cos(.3), s = Math.sin(.3), p = R.SPOTS.map(([x, y]) => [200 + 3 * (x * c - y * s), 50 + 3 * (x * s + y * c)]), m = R.fit(p); p.forEach(([x, y], i) => { assert.ok(Math.abs(m.a * x - m.b * y + m.c - R.SPOTS[i][0]) < .001 && Math.abs(m.b * x + m.a * y + m.d - R.SPOTS[i][1]) < .001); });
});
test('the index of a video, and the seconds worth fetching', () => {
  const n = v => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255], str = s => [...s].map(c => c.charCodeAt(0)), box = (k, b) => [...n(b.length + 8), ...str(k), ...b], list = l => l.flatMap(n);
  const avc1 = box('avc1', [...new Array(24).fill(0), 7, 128, 4, 56, ...new Array(50).fill(0), ...box('avcC', [1, 100, 0, 40, 9])]), stbl = box('stbl', [...box('stsd', [...list([0, 1]), ...avc1]), ...box('stts', list([0, 1, 6, 600])), ...box('ctts', list([0, 1, 6, 300])), ...box('stss', list([0, 2, 1, 4])), ...box('stsz', list([0, 100, 6])), ...box('stsc', list([0, 1, 1, 2, 1])), ...box('stco', list([0, 3, 1000, 2000, 3000]))]);
  const trak = box('trak', [...box('edts', box('elst', list([0, 1, 3600, 300, 65536]))), ...box('mdia', [...box('mdhd', list([0, 0, 0, 600, 3600, 0])), ...box('hdlr', [...list([0, 0]), ...str('vide'), ...list([0, 0, 0])]), ...box('minf', stbl)])]), start = [...box('ftyp', list([0, 0])), ...box('moov', trak)], mp4 = Uint8Array.from([...start, ...n(5000), ...str('mdat')]), p = R.parts(mp4);
  assert.equal(R.head(mp4), start.length); assert.equal(p.samples.length, 6); assert.deepEqual(p.keys.map(k => [k.time, k.offset]), [[0, 1000], [3, 2100]]); assert.equal(p.config.codec, 'avc1.640028'); assert.deepEqual([p.config.codedWidth, p.config.codedHeight], [1920, 1080]);
  const s = (a, b) => { const r = p.span(a, b); return [r.from, r.to]; }; assert.deepEqual(s(3.5, 4), [2100, 3100]); assert.deepEqual(s(0, 1), [1000, 1200]); assert.equal(R.parts(mp4.slice(0, start.length - 40)), null); assert.equal(R.parts(Uint8Array.from(str('<html>nothing here</html>'))), null);
  const dark = new Uint8Array(1152), day = new Uint8Array(1152).fill(200), w = R.windows([[0, dark, 0], [2, day, .5], [4, day, .8], [6, day, .2], [12, dark, .4], [12.5, day, .9]].map(([t, small, score]) => ({ t, small, score })), 13); assert.deepEqual(w, [{ score: .8, from: 2, to: 7.5 }]);
});
test('their photos online, and their own videos only', () => {
  const art = u => ({ artwork: { dictionary: { url: `https://is1-ssl.mzstatic.com/${u}/{w}x{h}{c}.{f}` } } }), page = `<script type="application/json" id="serialized-server-data">${JSON.stringify({ data: [{ data: { sections: [{ id: 'a.ArtistDetailHeader-X', items: [art('me')] }, { id: 'a.Albums-X', items: [art('album')] }, { id: 'a.MusicVideos-X', items: [art('video'), art('me')] }, { id: 'a.SimilarArtists-X', items: [art('other')] }] } }] })}</script>`;
  assert.deepEqual(R.applePhotos(page), [{ url: 'https://is1-ssl.mzstatic.com/me/2400x2400bb.jpg', own: true }, { url: 'https://is1-ssl.mzstatic.com/video/1600x1600bb.jpg', own: false }]); assert.deepEqual(R.applePhotos('<html>'), []);
  assert.equal(R.deezerPhoto({ data: [{ name: 'Nova', nb_fan: 3, picture_xl: 'https://x/artist/a/1000x1000-0.jpg' }, { name: 'Nova', nb_fan: 900, picture_xl: 'https://x/artist/b/1000x1000-0.jpg' }, { name: 'Nova Band', nb_fan: 5000, picture_xl: 'https://x/artist/c/1000x1000-0.jpg' }] }, 'nova').url, 'https://x/artist/b/1200x1200-0.jpg'); assert.equal(R.deezerPhoto({ data: [{ name: 'Nova', picture_xl: 'https://x/images/artist//1000x1000.jpg' }] }, 'Nova'), null);
  assert.deepEqual(R.videosOf([{ artistId: 1, artistName: 'Nova', trackName: 'One' }, { artistId: 1, artistName: 'Nova', trackName: 'One (Lyric Video)' }, { artistId: 2, artistName: 'Somebody feat. Nova', trackName: 'Two' }, { artistId: 3, artistName: 'Nova & Friend', trackName: 'Three' }], 1, 'Nova').map(v => v.trackName), ['One', 'Three']);
});

test('made once, kept, and closed again', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')), sent = []; let pages = 0, closed = 0, battery = false; for (const f of ['artist/face_detection_yunet_2023mar.onnx', 'artist/rvm_mobilenetv3_fp32.onnx', 'artist/face_recognition_sface_2021dec.onnx', 'node_modules/onnxruntime-node/x']) { fs.mkdirSync(path.dirname(path.join(dataDir, 'ear', f)), { recursive: true }); fs.writeFileSync(path.join(dataDir, 'ear', f), ''); }
  let page; const openPage = () => { pages++; page = new EventEmitter(); page.isDestroyed = () => false; page.destroy = () => { closed++; }; page.webContents = Object.assign(new EventEmitter(), { send: (ch, m) => sent.push(m), postMessage() {}, getOSProcessId: () => 0 }); return page; };
  const A = createArtists({ dataDir, openPage, fork: () => Object.assign(new EventEmitter(), { postMessage() {}, kill() {} }), channel: () => ({}), saving: async () => battery, look: 5, idle: 600 }), me = { id: 'UCabc', name: 'Nova', art: 'https://x/1.jpg', more: ['https://x/2.jpg', 'file:///c'] }, from = () => ({ sender: page.webContents });
  assert.equal(await A.ask('kept', me), null); assert.equal(pages, 0); assert.equal(await A.ask('photo', { ...me, id: '../x' }), null); battery = true; assert.equal(await A.ask('clip', { ...me, ahead: true }), null); battery = false; assert.equal(pages, 0);
  const a = A.ask('photo', me), b = A.ask('photo', me); assert.equal(pages, 1); A.onReady(from()); await new Promise(r => setImmediate(r)); assert.equal(sent.length, 1); assert.deepEqual(sent[0].more, ['https://x/2.jpg']);
  A.onDone({ sender: {} }, sent[0].n, null, 'nothing'); A.onDone(from(), sent[0].n, { meta: { kind: 'photo', score: .8, w: 10, h: 10 }, webp: Uint8Array.of(1, 2, 3) }); const m = await a; assert.equal(m.src, 'artist/UCabc.photo'); assert.equal(m.video, false); assert.deepEqual(await b, m);
  assert.deepEqual([...fs.readFileSync(A.file('UCabc.photo.webp'))], [1, 2, 3]); assert.equal(A.file('../../secret.webp'), null); assert.equal((await A.ask('kept', me)).score, .8); assert.equal(await A.ask('have', me), false);
  const c = A.ask('clip', me); for (let i = 0; i < 300 && sent.length < 2; i++) await new Promise(r => setTimeout(r, 10)); A.onDone(from(), sent[1].n, null, 'nothing'); assert.equal(await c, null); assert.equal(await A.ask('clip', me), null); assert.equal(sent.length, 2, 'not tried again'); assert.equal(await A.ask('have', me), true); assert.equal((await A.ask('kept', me)).kind, 'photo');
  for (let k = 0; k < 400 && !closed; k++) await new Promise(r => setTimeout(r, 10)); assert.equal(closed, 1); const d = A.ask('photo', { ...me, id: 'UCdef' }); assert.equal(pages, 2); A.stop(); assert.equal(await d, null); fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the artist is found on Apple\'s search page by the name in the link', () => {
  const page = '<a href="https://music.apple.com/au/artist/nova-tribute/7">x</a><a href="https://music.apple.com/au/artist/nova-the-star/12?l=en">y</a>';
  assert.equal(R.artistIn(page, 'Nova, The Star'), 12); assert.equal(R.artistIn(page, 'Nova'), 0);
});

test('a figure without a face: one solid thing that stands on the lower edge', () => {
  const box = (x0, x1, y0, y1) => Uint8Array.from({ length: W * H }, (_, i) => (i % W >= x0 && i % W < x1 && (i / W | 0) >= y0 && (i / W | 0) < y1 ? 1 : 0));
  const f = R.figure(box(12, 36, 9, H)); assert.equal(f.x, .25); assert.equal(f.y, .25); assert.ok(f.good > 0); assert.equal(R.figure(box(12, 36, 5, 25)), null, 'floats'); assert.equal(R.figure(box(0, W, 0, H)), null, 'everything'); assert.equal(R.figure(box(3, 9, 9, H).map((v, i) => v | box(30, 40, 9, H)[i])), null, 'in two');
});
test('energy saver: asked once for a while, unknown is off, battery alone is enough', async () => {
  let n = 0, say = 'On', battery = false; const e = createEnergy({ onBattery: () => battery, ask: async () => { n++; return say; } }); assert.equal(await e.saving(), true); await e.saving(); assert.equal(n, 1);
  say = ''; const f = createEnergy({ onBattery: () => battery, ask: async () => say, every: 0 }); assert.equal(await f.saving(), false); battery = true; assert.equal(await f.saving(), true); battery = false; assert.equal(await createEnergy({ ask: async () => { throw new Error('x'); } }).saving(), false);
});
test('a clip waits for a moment when nobody uses a PC that saves energy, and is not forgotten', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')); for (const f of ['artist/face_detection_yunet_2023mar.onnx', 'artist/rvm_mobilenetv3_fp32.onnx', 'artist/face_recognition_sface_2021dec.onnx', 'node_modules/onnxruntime-node/x']) { fs.mkdirSync(path.dirname(path.join(dataDir, 'ear', f)), { recursive: true }); fs.writeFileSync(path.join(dataDir, 'ear', f), ''); }
  let save = true, busy = false, gone = false, page = null, pages = 0, sent = []; const openPage = () => { pages++; page = Object.assign(new EventEmitter(), { isDestroyed: () => false, destroy() {} }); page.webContents = Object.assign(new EventEmitter(), { send: (c, m) => sent.push(m), postMessage() {}, getOSProcessId: () => 0 }); return page; }, wait = ms => new Promise(r => setTimeout(r, ms));
  const on = () => createArtists({ dataDir, openPage, saving: async () => save, away: () => gone, listening: () => busy, fork: () => Object.assign(new EventEmitter(), { postMessage() {}, kill() {} }), channel: () => ({}), patience: 400, look: 10 }), me = { id: 'UCabc', name: 'Nova' }, from = () => ({ sender: page.webContents });
  let A = on(); A.ask('clip', me); await wait(60); assert.equal(pages, 0, 'somebody is there'); A.stop(); A = on(); A.watch(); busy = gone = true; await wait(60); assert.equal(pages, 0, 'the listener goes first'); busy = false; await wait(60); assert.equal(pages, 1, 'kept over a restart'); A.onReady(from());
  let went = false; gone = false; const w = A.calm(from()).then(() => { went = true; }); await wait(100); assert.equal(went, false); gone = true; await w; assert.equal(A.busy, 1);
  gone = false; await A.calm(from()); assert.equal(A.busy, 0, 'put aside'); gone = true; await wait(60); assert.equal(pages, 2, 'and taken up again'); A.onReady(from());
  const p = A.ask('clip', me); await wait(5); A.onDone(from(), sent[sent.length - 1].n, { meta: { kind: 'clip', score: .8, w: 1, h: 1 }, webp: Uint8Array.of(1), mp4: Uint8Array.of(1) }); assert.equal((await p).video, true); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'artists', 'todo.json'), 'utf8')), []); A.stop(); fs.rmSync(dataDir, { recursive: true, force: true });
});
test('priority: a step up only while somebody waits for a photo', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')); for (const f of ['artist/face_detection_yunet_2023mar.onnx', 'artist/rvm_mobilenetv3_fp32.onnx', 'artist/face_recognition_sface_2021dec.onnx', 'node_modules/onnxruntime-node/x']) { fs.mkdirSync(path.dirname(path.join(dataDir, 'ear', f)), { recursive: true }); fs.writeFileSync(path.join(dataDir, 'ear', f), ''); }
  const P = os.constants.priority, was = os.setPriority, set = []; os.setPriority = (pid, p) => set.push([pid, p]); let n = 0, page;
  try {
    const A = createArtists({ dataDir, openPage: () => { page = Object.assign(new EventEmitter(), { isDestroyed: () => false, destroy() {} }); page.webContents = Object.assign(new EventEmitter(), { send: () => n++, postMessage() {}, getOSProcessId: () => 7 }); return page; }, fork: () => Object.assign(new EventEmitter(), { pid: 8, postMessage() {}, kill() {} }), channel: () => ({}) }), me = { id: 'UCabc', name: 'Nova' }, now = () => set.slice(-2);
    const a = A.ask('photo', { ...me, ahead: true }); await new Promise(r => setTimeout(r, 5)); A.onReady({ sender: page.webContents }); assert.deepEqual(now(), [[8, P.PRIORITY_LOW], [7, P.PRIORITY_LOW]]);
    const b = A.ask('photo', me); await new Promise(r => setTimeout(r, 5)); assert.deepEqual(now(), [[8, P.PRIORITY_ABOVE_NORMAL], [7, P.PRIORITY_ABOVE_NORMAL]]); assert.equal(n, 1, 'the same photo');
    A.onDone({ sender: page.webContents }, 1, null, 'nothing'); await a; await b; assert.deepEqual(now(), [[8, P.PRIORITY_LOW], [7, P.PRIORITY_LOW]]); A.stop();
  } finally { os.setPriority = was; fs.rmSync(dataDir, { recursive: true, force: true }); }
});

// what Apple has ready: pages, playlists and the file (desktop/artist-ready.js)
const ready = require('../desktop/artist-ready'), pageOf = sections => `<script type="application/json" id="serialized-server-data">${JSON.stringify({ data: [{ data: { sections } }] })}</script>`, HOST = 'https://mvod.itunes.apple.com/a/';
const motion = (k, n, host = HOST) => ({ dictionary: { [k]: { previewFrame: { url: `https://is1-ssl.mzstatic.com/${n}/{w}x{h}{c}.{f}` }, video: `${host}${n}.m3u8` } } }), lockup = id => ({ contentDescriptor: { identifiers: { storeAdamID: id } } });
const artistPage = (video, albums = []) => pageOf([{ id: 'x.ArtistDetailHeader-ArtistDetailHeader', items: [{ wideVideoArtwork: video }] }, { id: 'x.Albums-SquareLockupSection', items: albums.map(lockup) }, { id: 'x.MusicVideos-Brick', items: [lockup('99')] }]), albumPage = v => pageOf([{ id: 'album-detail-header-section - 1', items: [{ videoArtwork: v }] }]);
const row = (rate, codec, size, name) => `#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=${rate},CODECS="${codec}",RESOLUTION=${size}\n${name}.m3u8\n`, MASTER = `#EXTM3U\n${row(3e6, 'hvc1.2.4', '1920x1080', 'light')}${row(7e6, 'hvc1.2.4', '1920x1080', 'fine')}${row(9e6, 'avc1.64', '1920x1080', 'old')}${row(4e6, 'avc1.64', '1280x720', 'small')}${row(12e6, 'hvc1.2.4', '2560x1440', 'best')}${row(3e5, 'hvc1.2.4', '1920x1080', 'poor')}`;
const MEDIA = (d = 2) => `#EXTM3U\n#EXT-X-MAP:URI="v.mp4",BYTERANGE="4@0"\n#EXTINF:${d},\n#EXT-X-BYTERANGE:6@4\nv.mp4\n#EXTINF:2,\n#EXT-X-BYTERANGE:5@10\nv.mp4\n#EXT-X-ENDLIST\n`, VIDEO = Buffer.from('HEADfirst!other');
// Apple, with one artist (12) and albums 5 and 6: `say` may answer first
const appleOf = (say = () => undefined, asked = []) => async (u, o) => {
  asked.push(u); let a = say(u, o); if (a === undefined) { const r = /bytes=(\d+)-(\d+)/.exec(o?.headers?.Range || ''); if (r) return new Response(VIDEO.subarray(+r[1], +r[2] + 1), { status: 206 }); a = u.includes('/search?') ? pageOf([{}]) + '<a href="https://music.apple.com/au/artist/nova/12">' : u.endsWith('/artist/nova/12') ? artistPage(motion('motionArtistWide16x9', 'me')) : u.endsWith('/me.m3u8') || u.endsWith('/six.m3u8') ? MASTER : u.endsWith('.m3u8') ? MEDIA() : null; }
  return a instanceof Response ? a : new Response(a, { status: a == null ? 404 : 200 });
};
test('ready-made: their own video, else a moving cover of theirs', async () => {
  assert.equal(ready.ofArtist(artistPage(motion('motionArtistWide16x9', 'me'))), `${HOST}me.m3u8`); assert.equal(ready.ofArtist(artistPage(motion('motionArtistWide16x9', 'me', 'https://elsewhere.example/'))), null); assert.equal(ready.ofArtist('<html>'), null);
  assert.deepEqual(ready.albumsOf(artistPage(null, ['5', '6', '5'])), ['5', '6'].map(x => `https://music.apple.com/au/album/${x}`)); const asked = [];
  assert.deepEqual(await ready.createReady({ fetch: appleOf(undefined, asked) }).look('Nova'), { wide: true, list: `${HOST}me.m3u8` }); assert.ok(asked.includes('https://music.apple.com/au/artist/nova/12'), 'with the name in the address, or there is a detour');
  const covers = u => (u.endsWith('/artist/nova/12') ? artistPage(null, ['5', '6']) : u.endsWith('/album/6') ? albumPage(motion('motionDetailSquare', 'six')) : u.includes('/album/') ? albumPage(null) : undefined); assert.deepEqual(await ready.createReady({ fetch: appleOf(covers) }).look('Nova'), { wide: false, list: `${HOST}six.m3u8` });
  assert.equal(await ready.createReady({ fetch: appleOf() }).look('Somebody Else'), null); await assert.rejects(ready.createReady({ fetch: async () => new Response('', { status: 403 }) }).look('Nova'));
});
test('ready-made: the sharpest that the screen shows, and a light one cut at the same places to open with', async () => {
  const of = (px, hevc) => { const s = ready.streams(MASTER, `${HOST}m.m3u8`, px, hevc); return [s.best, s.light].map(x => /(\w+)\.m3u8$/.exec(x.url)[1]).join(); };
  assert.equal(of(2400, true), 'best,light'); assert.equal(of(1920, true), 'fine,light'); assert.equal(of(2400, false), 'old,old'); assert.equal(of(1200, false), 'small,small'); assert.equal(ready.streams('', HOST, 1000, true).best, null);
  assert.deepEqual(ready.pieces(MEDIA(), `${HOST}b.m3u8`), { url: `${HOST}v.mp4`, head: 4, pieces: [{ a: 4, b: 9, d: 2 }, { a: 10, b: 14, d: 2 }] }); assert.equal(ready.pieces(`#EXT-X-KEY:METHOD=SAMPLE-AES\n${MEDIA()}`, HOST), null); assert.equal(ready.pieces('a.ts\n', HOST), null); assert.equal(ready.pieces(MEDIA().replace('v.mp4\n#EXTINF', 'w.mp4\n#EXTINF'), HOST), null, 'one file');
  const r = ready.createReady({ fetch: appleOf() }), p = await r.plan(`${HOST}me.m3u8`, 2400, true); assert.equal(p.best.w, 2560); assert.equal(p.light.w, 1920); assert.equal(await r.plan('https://elsewhere.example/me.m3u8', 2400, true), null);
  assert.equal((await ready.createReady({ fetch: appleOf(u => (u.endsWith('light.m3u8') ? MEDIA(3) : undefined)) }).plan(`${HOST}me.m3u8`, 2400, true)).light, null, 'cut elsewhere');
  const long = await ready.createReady({ fetch: appleOf(u => (u.endsWith('best.m3u8') ? MEDIA().replace('5@10', '95000000@10') : undefined)) }).plan(`${HOST}me.m3u8`, 2400, true); assert.equal(long.best.w, 1920, 'too large in the best: the next size down'); assert.equal(long.px, 2400);
});
const SCREEN = { px: 2400, side: 1100, hevc: true }, until = async f => { for (let i = 0; i < 200 && !await f(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(await f()); }, whole = async (A, name) => { const p = await A.piece(name), l = p.live || p; while (l.n < l.size) await l.more(); return Buffer.concat([p.head || Buffer.alloc(0), l.got]).toString(); };
test('ready-made: an opener for everybody, all of it for who is opened, and each piece can be played by itself', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')), asked = [], A = createArtists({ dataDir, ready: ready.createReady({ fetch: appleOf(undefined, asked) }) }), me = { id: 'UCabc', name: 'Nova', ...SCREEN }, f = x => path.join(dataDir, 'artists', `UCabc.${x}`);
  const a = await A.ask('ready', { ...me, ahead: true }); assert.equal(a.full, false); assert.equal(a.wide, true); assert.equal(fs.readFileSync(f('open.mp4'), 'utf8'), 'HEADfirst!'); assert.equal(fs.existsSync(f('ready.mp4')), false); const n = asked.length;
  assert.equal(await whole(A, 'UCabc.light.0'), 'HEADfirst!'); assert.equal(asked.length, n, 'from the disk'); assert.equal(await whole(A, 'UCabc.best.1'), 'HEADother'); assert.equal(await A.piece('UCabc.best.2'), null); assert.equal(await A.piece('UCxyz.best.0'), null);
  const [b, c] = await Promise.all([A.ask('ready', me), A.ask('ready', me)]); assert.equal(b.src, c.src); await until(() => fs.existsSync(f('ready.mp4'))); assert.deepEqual(fs.readFileSync(f('ready.mp4')), VIDEO); const k = await A.ask('kept', me); assert.equal(k.full, true); assert.equal(k.unsure, false); assert.equal(await A.ask('have', me), true);
  const m = asked.length; assert.equal(await whole(A, 'UCabc.best.1'), 'HEADother'); assert.equal(await whole(A, 'UCabc.best.0'), 'HEADfirst!'); assert.equal(asked.length, m); fs.rmSync(dataDir, { recursive: true, force: true });
});
test('ready-made: on a metered connection nothing is fetched ahead, only what is opened', async () => {
  for (const [said, is] of [['Fixed', true], ['Variable', true], ['Unrestricted', false], ['', false]]) assert.equal(await createEnergy({ askMeter: async () => said }).metered(), is, said);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')), asked = [], A = createArtists({ dataDir, metered: async () => true, ready: ready.createReady({ fetch: appleOf(undefined, asked) }) }), me = { id: 'UCabc', name: 'Nova', ...SCREEN };
  assert.equal(await A.ask('ready', { ...me, ahead: true }), null); assert.equal(asked.length, 0); assert.equal((await A.ask('ready', me)).wide, true); await until(() => fs.existsSync(path.join(dataDir, 'artists', 'UCabc.ready.mp4'))); fs.rmSync(dataDir, { recursive: true, force: true });
});
test('ready-made: no answer is not remembered, nothing is, an older one is brought up to date, and one that Apple took away is looked up again', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')), dir = path.join(dataDir, 'artists'), me = { id: 'UCabc', name: 'Nova', ...SCREEN }, f = x => path.join(dir, `UCabc.${x}`), asked = []; let mode = 'down';
  const A = createArtists({ dataDir, ready: ready.createReady({ fetch: appleOf((u, o) => (mode === 'down' ? new Response('', { status: 503 }) : mode === 'nobody' && u.includes('/search?') ? pageOf([{}]) : mode === 'gone' && o?.headers?.Range ? new Response('', { status: 404 }) : undefined), asked) }) });
  assert.equal(await A.ask('ready', me), null); assert.equal(fs.existsSync(f('ready.json')), false); mode = 'nobody'; assert.equal(await A.ask('ready', me), null); const n = asked.length; await A.ask('ready', me); assert.equal(asked.length, n, 'nothing there is remembered');
  mode = ''; fs.writeFileSync(f('ready.json'), JSON.stringify({ v: 1, kind: 'ready', wide: true, list: `${HOST}me.m3u8`, at: Date.now() })); fs.writeFileSync(f('ready.mp4'), 'an older, blurred one'); asked.length = 0; assert.equal((await A.ask('kept', me)), null); assert.ok((await A.ask('ready', { ...me, ahead: true })).plan); assert.ok(!asked.some(u => u.includes('/search'))); assert.equal(fs.existsSync(f('ready.mp4')), false);
  mode = 'gone'; await A.ask('ready', me); await until(() => !fs.existsSync(f('ready.json'))); assert.equal(fs.existsSync(f('open.mp4')), false); fs.rmSync(dataDir, { recursive: true, force: true });
});
test('ready-made: a singer with a band', async () => {
  const r = ready.createReady({ fetch: appleOf(u => (u.includes('/search?') ? pageOf([{}]) + (/term=Nova%20Star(&|$)/.test(u) ? '<a href="https://music.apple.com/au/artist/nova-star/12">' : '') : u.endsWith('/artist/nova-star/12') ? artistPage(motion('motionArtistWide16x9', 'me')) : undefined)) }); assert.equal((await r.look('Nova Star & The Comets')).wide, true); assert.equal(await r.look('Nova & The Comets'), null, 'one word could be anybody');
  const LIST = 'https://music.apple.com/au/playlist/nova-essentials/pl.1', own = pageOf([{ id: 'x.ArtistDetailHeader-ArtistDetailHeader', items: [{}] }, { id: 'x.ArtistPlaylists-SquareLockupSection', items: [{ contentDescriptor: { url: LIST.replace('nova', 'nova-video') } }, { contentDescriptor: { url: LIST } }] }]); assert.equal(ready.essentials(own), LIST); assert.equal(ready.essentials('<html>'), '');
  assert.deepEqual(await ready.createReady({ lists: true, fetch: appleOf(u => (u.endsWith('/nova/12') ? own : u === LIST ? pageOf([{ id: 'playlist-detail-header', items: [{ videoArtwork: motion('motionDetailSquare', 'list') }] }]) : undefined)) }).look('Nova'), { wide: false, band: true, list: `${HOST}list.m3u8` });
});
test('ready-made: goes before a clip made here, and an older search is done once more', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-artists-')), dir = path.join(dataDir, 'artists'), put = (k, m) => fs.writeFileSync(path.join(dir, `UCabc.${k}.json`), JSON.stringify({ v: 1, at: Date.now(), ...m })); fs.mkdirSync(dir, { recursive: true });
  let looks = 0; const A = createArtists({ dataDir, ready: { look: async () => { looks++; return null; }, fetch: async () => null } }), me = { id: 'UCabc', name: 'Nova' }; put('clip', { kind: 'clip' }); put('ready', { kind: 'ready', wide: false, plan: {} }); assert.equal((await A.ask('kept', me)).kind, 'ready');
  put('ready', { none: true }); const k = await A.ask('kept', me); assert.equal(k.kind, 'clip'); assert.equal(k.unsure, true); await A.ask('ready', me); await A.ask('ready', me); assert.equal(looks, 1); assert.equal((await A.ask('kept', me)).unsure, false); fs.rmSync(dataDir, { recursive: true, force: true });
});
