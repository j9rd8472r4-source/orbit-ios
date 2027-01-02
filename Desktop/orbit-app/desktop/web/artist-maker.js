'use strict';
// The hidden page that makes the moving pictures for the artist page (desktop/artists.js opens it when there is something to make and closes it
// after). What the iPhone does in Orbit/ArtistLoop.swift, with the same rules (artist-rules.js); faces and outlines come from desktop/artist-eye.js.
// - photo: the best picture of them that can be found, cut out. Their own photo, Apple Music, Deezer, stills of their videos, covers.
// - clip: a second or three from one of their music videos (Apple's free HD previews). The key pictures of a video (1 MB of 20) say which seconds
//   are worth fetching. The clip is one H.264 file, colours on top and the outline underneath, forwards and then backwards, so it has no seam.
// The rules look at a 4:3 picture close round the face, as on the iPhone. What is kept is wider and goes further down, because the page is wide.
(() => {
  const R = window.ArtistRules, M = window.orbitMaker, CW = 960, CH = 720, TALL = 960, sleep = ms => new Promise(r => setTimeout(r, ms));
  class Nothing extends Error {}
  // ---- the eye
  let port = null, n = 0, came; const open = new Promise(r => { came = r; }), waits = new Map();
  window.addEventListener('message', e => { if (e.data !== 'eye' || port) return; port = e.ports[0]; port.onmessage = ({ data: m }) => { const w = waits.get(m.n); waits.delete(m.n); if (w) m.error ? w[1](new Error(m.error)) : w[0](m.ok); }; came(); });
  const ask = async (what, o) => { await open; return new Promise((a, b) => { waits.set(++n, [a, b]); port.postMessage({ n, what, ...o }); }); };
  const get = async (url, wait) => { try { const r = await ask('get', { url, wait }); return r.status === 200 ? r.data : null; } catch { return null; } }, text = d => (d ? new TextDecoder().decode(d) : ''), json = d => { try { return JSON.parse(text(d)); } catch { return null; } };
  let urgent = 0; const turn = async () => { while (urgent) await sleep(120); await M.calm(); };   // a clip rests while a song starts or somebody waits for a photo

  // ---- pictures. A picture is anything that can be drawn, with its size
  const sheet = (w, h) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g]; };
  const [pc, pg] = sheet(CW, CH), [fc, fg] = sheet(640, 640), [qc, qg] = sheet(112, 112), [tc, tg] = sheet(32, 36), [hc, hg] = sheet(480, 360), bytes = (g, w, h) => g.getImageData(0, 0, w, h).data;
  const small = s => { tg.drawImage(s, 0, 0, 32, 36); const d = bytes(tg, 32, 36), o = new Uint8Array(32 * 36); for (let i = 0; i < o.length; i++) o[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114; return o; };
  /** The faces in a picture, largest first: { x, y, w, h, roll, yaw, pts } in its pixels. */
  async function faces(s, w, h, least) {
    const k = 640 / Math.max(w, h); fg.fillStyle = '#000'; fg.fillRect(0, 0, 640, 640); fg.drawImage(s, 0, 0, w * k, h * k); const l = await ask('faces', { rgba: bytes(fg, 640, 640), least });
    return l.map(f => { const p = f.pts.map(q => [q[0] / k, q[1] / k]), [a, b] = [p[0], p[1]].sort((x, y) => x[0] - y[0]), eyes = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, roll = Math.atan2(b[1] - a[1], b[0] - a[0]), side = ((p[2][0] - (a[0] + b[0]) / 2) * Math.cos(roll) + (p[2][1] - (a[1] + b[1]) / 2) * Math.sin(roll)) / eyes;
      // YuNet's box goes from the forehead to the chin; the rules were made for one from the brows down
      const y = f.y + f.h * .1, hh = f.h * .9; return { x: f.x / k, y: y / k, w: f.w / k, h: hh / k, roll, yaw: side, pts: p }; }).sort((a, b) => b.h - a.h);
  }
  async function print(s, f) { const m = R.fit(f.pts); if (!m) return null; qg.setTransform(1, 0, 0, 1, 0, 0); qg.fillStyle = '#000'; qg.fillRect(0, 0, 112, 112); qg.setTransform(m.a, m.b, -m.b, m.a, m.c, m.d); qg.drawImage(s, 0, 0); qg.setTransform(1, 0, 0, 1, 0, 0); return ask('print', { rgba: bytes(qg, 112, 112) }); }
  const prints = async (s, l, most = 3) => { const o = []; for (const f of l.filter(f => f.h >= 36).slice(0, most)) { const p = await print(s, f); if (p) o.push(p); } return o; };
  const coarse = (a, w, h) => { const m = new Uint8Array(R.W * R.H); for (let y = 0; y < R.H; y++) for (let x = 0; x < R.W; x++) m[y * R.W + x] = a[((y * 2 + 1) * h / (R.H * 2) | 0) * w + ((x * 2 + 1) * w / (R.W * 2) | 0)] > 128 ? 1 : 0; return m; };
  const share = m => m.reduce((a, b) => a + b, 0) / m.length, unit = (f, w, h) => ({ x: f.x / w, y: f.y / h, w: f.w / w, h: f.h / h });
  /** The outline of a part of a picture, in the rules' few big squares. */
  // the same part of the same picture is asked for more than once: kept as long as the picture is
  const cuts = new WeakMap(); async function outline(s, c, key) { if (key) return outlined(s, c, key); const l = cuts.get(s) || new Map(), k = [c.x, c.y, c.w, c.h].map(Math.round).join(); cuts.set(s, l); if (!l.has(k)) l.set(k, outlined(s, c)); return l.get(k); }
  async function outlined(s, c, key) { hg.drawImage(s, c.x, c.y, c.w, c.h, 0, 0, 480, 360); return coarse(await ask('cut', { rgba: bytes(hg, 480, 360), w: 480, h: 360, key }), 480, 360); }
  /** The same close look as on the iPhone: the face in a 4:3 part of a picture, cut out. */
  async function look(s, c, known, { own = false, who = true, key } = {}) {
    pg.drawImage(s, c.x, c.y, c.w, c.h, 0, 0, CW, CH); const mask = await outline(s, c, key), l = await faces(pc, CW, CH), big = l[0], out = { mask, face: null, crowd: false, bright: 0 }; if (!big) return out;
    out.crowd = l.slice(1).some(f => f.h > big.h * .4 && mask[R.clamp((f.y + f.h / 2) / CH * R.H | 0, 0, R.H - 1) * R.W + R.clamp((f.x + f.w / 2) / CW * R.W | 0, 0, R.W - 1)]); out.all = l;
    if (Math.abs(big.roll) >= (own ? .7 : .45) || Math.abs(big.yaw) >= .42) return out; out.face = unit(big, CW, CH); return Object.assign(out, await see(big, known, who));
  }
  async function see(f, known, who) {
    const x = Math.max(0, f.x | 0), y = Math.max(0, f.y | 0), w = Math.max(1, Math.min(CW - x, f.w | 0)), h = Math.max(1, Math.min(CH - y, f.h | 0)), d = pg.getImageData(x, y, w, h).data, g = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
    const p = who && known.length ? await print(pc, f) : null; return { greys: g, crisp: R.detail(g, w) < .5 ? 0 : R.crispOf(g, w), light: R.lightOf(g), bright: R.brightOf(g, w), tall: f.h / CH, like: p ? R.best(p, known) : null };
  }
  function verdict(l, known, looks) {
    const s = l.filter(x => x.greys), m = k => R.mid(s.map(x => x[k])), like = known.length ? R.mid(s.map(x => x.like).filter(x => x != null)) : .5, score = R.score({ crisp: m('crisp'), tall: m('tall'), like, light: m('light'), bright: m('bright') }) - (looks < 7 ? .1 : 0);
    return { why: R.hidden(s.map(x => x.greys)) || (like < R.SURELY ? `somebody else (${like.toFixed(2)} alike)` : null), score, bright: m('bright') };
  }

  // ---- what is kept: from above the head to the waist, as wide as the page may need, or the close part when the wide one shows more than them
  const wide = (f, a) => { const y = Math.max(a.y, f.y - f.h * 1.3), h = Math.min(a.y + a.h, f.y + f.h * 4.6) - y, w = Math.min(a.w, h * 16 / 9); return { x: R.clamp(f.x + f.w / 2 - w / 2, a.x, a.x + a.w - w), y, w, h }; };
  /** A few pictures of the wide part: is it still only them, whole and steady? Its outlines together say what can be cut away. */
  async function wideLook(s, c, key) {
    const mask = await outline(s, c, key), k = Math.min(1, CW / c.w), [b, g] = sheet(Math.round(c.w * k), Math.round(c.h * k)); g.drawImage(s, c.x, c.y, c.w, c.h, 0, 0, b.width, b.height); const l = await faces(b, b.width, b.height), big = l[0];
    return { mask, reach: 1.8, face: big && Math.abs(big.yaw) < .5 ? unit(big, b.width, b.height) : null, crowd: !!big && l.slice(1).some(f => f.h > big.h * .4 && mask[R.clamp((f.y + f.h / 2) / b.height * R.H | 0, 0, R.H - 1) * R.W + R.clamp((f.x + f.w / 2) / b.width * R.W | 0, 0, R.W - 1)]) };
  }
  function trimmed(c, masks) {   // without the empty sides and top
    let x0 = R.W, x1 = 0, y0 = R.H; for (const m of masks) for (let i = 0; i < m.length; i++) if (m[i]) { const x = i % R.W, y = i / R.W | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); } if (x1 <= x0) return c;
    x0 = Math.max(0, x0 - 2) / R.W; x1 = Math.min(R.W, x1 + 2) / R.W; y0 = Math.max(0, y0 - 2) / R.H; return { x: c.x + c.w * x0, y: c.y + c.h * y0, w: c.w * (x1 - x0), h: c.h * (1 - y0) };
  }
  const sized = c => { const k = Math.min(1.25, TALL / c.h, 1706 / c.w); return { ...c, W: Math.round(c.w * k / 2) * 2, H: Math.round(c.h * k / 2) * 2 }; };
  /** Cuts out one picture, for good: colours and outline (RGBA). Loose pieces go, a dark face gets light, and sides that the picture itself cuts off fade out. */
  async function cutOut(s, c, { key, face, lift, sides }) {
    const [b, g] = sheet(c.W, c.H); g.drawImage(s, c.x, c.y, c.w, c.h, 0, 0, c.W, c.H); const d = await ask('cut', { rgba: bytes(g, c.W, c.H), w: c.W, h: c.H, small: Math.min(1, 512 / Math.max(c.W, c.H)), key, full: true });
    const S = 8, w = Math.ceil(c.W / S), h = Math.ceil(c.H / S), m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = d[(Math.min(c.H - 1, y * S + 4) * c.W + Math.min(c.W - 1, x * S + 4)) * 4 + 3] > 90 ? 1 : 0;
    const l = R.pieces(m, w, h), at = (((face.y + face.h / 2) * c.H / S) | 0) * w + (((face.x + face.w / 2) * c.W / S) | 0), main = l.find(p => p.includes(at)) || l[0] || [], keep = new Uint8Array(w * h); for (const i of main) { const x = i % w, y = i / w | 0; for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let q = Math.max(0, x - 2); q <= Math.min(w - 1, x + 2); q++) keep[j * w + q] = 1; }
    const fade = c.W * .09, lut = new Uint8Array(256).map((_, i) => 255 * (i / 255) ** lift + .5);
    for (let y = 0, i = 0; y < c.H; y++) for (let x = 0; x < c.W; x++, i += 4) { if (!keep[(y >> 3) * w + (x >> 3)]) { d[i + 3] = 0; continue; } if (lift !== 1) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; } const e = Math.min(sides[0] ? x / fade : 1, sides[1] ? (c.W - 1 - x) / fade : 1); if (e < 1) d[i + 3] *= e * e * (3 - 2 * e); }
    return d;
  }
  const edges = (masks, c) => [0, R.W - 1].map(x => masks.reduce((a, m) => { let k = 0; for (let y = 0; y < R.H; y++) k += m[y * R.W + x]; return a + k; }, 0) / masks.length / R.H > .02), lifted = b => (b && b < 120 ? Math.max(.6, Math.log(128 / 255) / Math.log(Math.max(20, b) / 255)) : 1);
  /** Where the page finds the head: everything from 0 to 1 of what is kept. */
  function measure(d, c, f) {
    const row = y => { let k = 0; for (let x = Math.max(0, (f.x - f.w * .6) * c.W | 0); x < Math.min(c.W, (f.x + f.w * 1.6) * c.W); x++) k += d[(y * c.W + x) * 4 + 3] > 110 ? 1 : 0; return k; }; let y = 0; while (y < f.y * c.H && row(y) < c.W * .008) y++;
    return { w: c.W, h: c.H, top: y / c.H, cut: row(1) > f.w * c.W * .25, cx: f.x + f.w / 2, face: f.h, chin: f.y + f.h };
  }

  // ---- photo
  const picture = async (u, wait = 7) => { const d = /^https:\/\//.test(u || '') ? await get(u, wait) : null; try { return d && await createImageBitmap(new Blob([d]), { resizeQuality: 'high' }); } catch { return null; } };
  // Apple's search refuses now and then; its web page then has the artist's number too
  const near = async (name, wait) => {
    const me = R.plain(R.listed(name)), q = encodeURIComponent(R.listed(name)), r = json(await get(`https://itunes.apple.com/search?term=${q}&entity=musicArtist&limit=10&country=AU`, wait)); if (r) return r.results?.find(a => R.plain(a.artistName) === me)?.artistId || 0;
    const t = text(await get(`https://music.apple.com/au/search?term=${q}`, wait)); return t ? R.artistIn(t, name) : null;
  };
  const again = async (url, wait) => { for (const s of [0, 3, 9, 20]) { if (s) await sleep(s * 1000); const r = json(await get(url, wait)); if (r) return r; } return null; };
  const whos = new Map(), vids = new Map();   // Apple answers about 20 questions a minute: each is asked once
  const once = (m, k, f) => { if (!m.has(k)) { const p = f(); m.set(k, p); p.then(v => { if (v == null) m.delete(k); }, () => m.delete(k)); } return m.get(k); }, who = (name, wait) => once(whos, name, () => near(name, wait));
  /** Their music videos; null when Apple doesn't answer. */
  const asked = (name, wait) => once(vids, name, async () => { const id = await who(name, wait); if (id == null) return null; if (!id) return []; const u = `https://itunes.apple.com/lookup?id=${id}&entity=musicVideo&limit=100&country=AU`, r = wait > 9 ? await again(u, wait) : json(await get(u, wait)); return r && R.videosOf(r.results, id, name); }), videos = async (name, wait) => (await asked(name, wait)) || [];
  async function online(name, wait, ownOnly) {
    const dz = get(`https://api.deezer.com/search/artist?q=${encodeURIComponent(R.listed(name))}&limit=5`, wait), id = await who(name, wait), l = id ? R.applePhotos(text(await get(`https://music.apple.com/au/artist/${id}`, wait))) : [], p = R.deezerPhoto(json(await dz), R.listed(name)); if (p) l.splice(l.filter(x => x.own).length, 0, p); return ownOnly ? l.filter(x => x.own) : l;
  }
  /** How much of the picture is somebody: a quarter of the work of a real outline. */
  async function roughly(im) { const [c, g] = sheet(240, 180); g.drawImage(im, 0, 0, 240, 180); return share(coarse(await ask('cut', { rgba: bytes(g, 240, 180), w: 240, h: 180 }), 240, 180)); }
  /** How good a picture of them this is; null when nobody is in it. */
  async function judge(im, own, theirs) {
    const w = im.width, h = im.height; if (w < 200 || h < 200) return null; const s = small(im), mean = s.reduce((a, b) => a + b, 0) / s.length; if (s.reduce((a, b) => a + Math.abs(b - mean), 0) / s.length < 6) return null;   // one colour
    const l = await faces(im, w, h), b = l[0]; if (!b) return null; const part = await roughly(im); let v = Math.min(1, Math.min(w, h) / 720) + (own ? .4 : 0) + 2 + (Math.abs(b.roll) < .35 ? 1 : Math.abs(b.roll) < .7 ? 0 : -1.2);
    const same = l.filter(f => f.h > b.h * .55), band = theirs && same.length >= 2 && same.length <= 5; if (same.length > 1 && !band) v -= 1.5; v += b.y - b.h * .35 > 0 ? 1 : -.8; v += b.x > w * .01 && b.x + b.w < w * .99 && b.y + b.h < h * .99 ? .4 : -.8; v += b.h > 220 ? .6 : b.h > 120 ? .3 : b.h < 60 ? -1 : 0; if (part < .06) v -= 1.5;
    return { score: v, im, face: b, own: theirs, prints: await prints(im, l), group: band ? same : [] };
  }
  const SOFT = {};   // sharp enough only when shown smaller
  async function photo(f, known) { if (!f.group.length) { const close = await framed(f, known, 1.75, .33); if (close && close !== SOFT) return close; } const m = await framed(f, known, 1.25, .3); return m === SOFT ? null : m; }
  async function framed(f, known, zoom, crisp) {
    const area = { x: 0, y: 0, w: f.im.width, h: f.im.height }, band = f.group.length > 1; let c = R.frame(f.face, area, CH / zoom), who = f.face;
    if (band) { const x = Math.min(...f.group.map(g => g.x)), y = Math.min(...f.group.map(g => g.y)), w = Math.max(...f.group.map(g => g.x + g.w)) - x, h = Math.max(...f.group.map(g => g.y + g.h)) - y, tall = Math.max(...f.group.map(g => g.h)), H = Math.min(area.h, area.w * .75, Math.max(tall / .36, w * .75 / .8, h / .5, CH / zoom)), W = H * 4 / 3; who = { x, y, w, h }; c = { x: R.clamp(x + w / 2 - W / 2, 0, area.w - W), y: R.clamp(y + h / 2 - H * .42, 0, area.h - H), w: W, h: H }; }
    const one = await look(f.im, c, known, { own: f.own }), part = share(one.mask); if (part <= .06 || part >= .96 || !one.face) return null; const seen = [];
    for (const g of band ? one.all.filter(g => g.h > one.all[0].h * .5 && Math.abs(g.roll) < .7) : [one.all[0]]) { const s = await see(g, known, true), why = R.flaw({ mask: one.mask, face: unit(g, CW, CH), crowd: !band && one.crowd }) || R.hidden([s.greys]); if (why && !(band && why === R.BESIDE)) { M.say(`  ${why}`); return null; } seen.push(s); }
    if (band && seen.length < f.group.length) return null; const like = seen[0].like ?? 0; if (known.length && like < (f.own ? R.SAME : R.SURELY)) { M.say('  somebody else'); return null; }
    const least = k => Math.min(...seen.map(s => s[k])), sharp = least('crisp'); if (sharp < crisp) { M.say(`  soft (${sharp.toFixed(2)})`); return SOFT; }
    if (!band) { const m = await outline(f.im, wide(f.face, area)); let k = 0; for (let x = 0; x < R.W; x++) k += m[(R.H - 2) * R.W + x]; if (k < R.W * .06) { M.say('  ends in the air'); return null; } }   // a head without a body, a picture inside a picture
    return { score: R.score({ crisp: sharp, tall: R.mid(seen.map(s => s.tall)), like: known.length ? like : .5, light: least('light'), bright: least('bright') }) + (f.own ? .1 : 0) + (band ? .15 : 0), im: f.im, face: who, area, close: c, bright: least('bright'), band };
  }
  async function finish(p) {
    const body = p.band ? { x: 0, y: Math.max(0, p.face.y - p.face.h), w: p.area.w, h: Math.min(p.area.h, p.face.y + p.face.h * 3.5) - Math.max(0, p.face.y - p.face.h) } : wide(p.face, p.area); let c = body, l = await wideLook(p.im, c); const why = R.flaw(l); if (why && !(p.band && (why === R.BESIDE || l.crowd))) { c = p.close; l = { mask: await outline(p.im, c) }; }
    const t = sized(trimmed(c, [l.mask])), face = { x: (p.face.x - t.x) / t.w, y: (p.face.y - t.y) / t.h, w: p.face.w / t.w, h: p.face.h / t.h }, sides = edges([await outline(p.im, t)], t), d = await cutOut(p.im, t, { face, lift: lifted(p.bright), sides });
    if (!p.band) {   // the rules' few big squares miss a small one
      const ax = (face.x + face.w / 2) * t.W, ay = (face.y + face.h / 2) * t.H, rx = face.w * .4 * t.W, ry = face.h * .42 * t.H; let n = 0, out = 0;
      for (let y = Math.max(0, ay - ry | 0); y < Math.min(t.H, ay + ry); y += 2) for (let x = Math.max(0, ax - rx | 0); x < Math.min(t.W, ax + rx); x += 2) if (((x - ax) / rx) ** 2 + ((y - ay) / ry) ** 2 < 1) { n++; if (d[(y * t.W + x) * 4 + 3] < 150) out++; }
      if (out > n * .03) { M.say('  a hole in the face'); return null; }
    }
    return { meta: { kind: 'photo', score: +p.score.toFixed(2), ...measure(d, t, face) }, files: { webp: await webp(d, t.W, t.H) } };
  }
  /** Somebody without a face to find, whole: the head is taken to be the top of the figure. */
  async function figure({ im, f, area }) {
    const c = sized(trimmed(area, [await outline(im, area)])), k = { x: (f.x + f.w / 2) * area.w - area.h * .12, y: f.y * area.h, w: area.h * .24, h: area.h * .3 * f.h }, face = { x: (k.x - c.x) / c.w, y: (k.y - c.y) / c.h, w: k.w / c.w, h: k.h / c.h };
    const d = await cutOut(im, c, { key: undefined, face: { ...face, y: .5, h: .1 }, lift: 1, sides: edges([await outline(im, c)], c) }); for (let i = 3; i < d.length; i += 4) d[i] = Math.min(255, Math.max(0, d[i] - 12) * 2.6);   // a helmet or a mask is half a person to the model
    let lit = 0, n = 0; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200) { lit += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; n++; } if (!n || lit / n < 52) { M.say('  the whole figure is too dark'); throw new Nothing(); }
    M.say('  no face, the whole figure'); return { meta: { kind: 'photo', score: .5, ...measure(d, c, face) }, files: { webp: await webp(d, c.W, c.H) } };
  }
  const webp = async (d, w, h) => { const [c, g] = sheet(w, h); g.putImageData(new ImageData(new Uint8ClampedArray(d.buffer, d.byteOffset, d.length), w, h), 0, 0); return new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: .9 })).arrayBuffer()); };
  async function makePhoto(j) {
    const found = [], blank = []; let got = 0; const add = async (im, own, theirs) => { if (!im) return; got++; const f = await judge(im, own, theirs); if (f) found.push(f); else if (theirs) blank.push(im); else im.close(); };
    const T = performance.now(), since = () => ((performance.now() - T) / 1000).toFixed(1); const art = picture(j.art), web = online(j.name, 7), vs = videos(j.name, 7); await add(await art, true, true);
    if (found[0]?.score >= 4.6) { const m = await photo(found[0], found[0].prints); if (m && m.score >= R.GREAT) { const r = await finish(m); if (r) return r; } }
    const l = await web, all = [...l.map(p => [p.url, true, p.own]), ...(l.length > 6 ? [] : R.stills(await vs).map(u => [u, true, false])), ...(j.more || []).slice(0, 5).map(u => [u, false, false])], ims = all.map(a => picture(a[0]));
    M.say(`${j.name}: where their pictures are, after ${since()} s`);
    // the ones they chose for themselves first: a great one ends the search
    const mine = l.filter(p => p.own).length; for (let i = 0; i < mine; i++) await add(await ims[i], true, true);
    if (mine) { const own = R.known(found.flatMap(f => f.prints), []); for (const f of [...found].sort((a, b) => b.score - a.score)) { const m = f.score >= 4.6 && await photo(f, own); if (m && m.score >= R.GREAT) { const r = await finish(m); if (r) return r; } } }
    for (let i = mine; i < all.length && !(since() > 8 && found.length >= 6); i++) await add(await ims[i], all[i][1], all[i][2]); if (!got) throw new Error('no pictures came');
    const known = R.known(found.filter(f => f.own).flatMap(f => f.prints), found.filter(f => !f.own).map(f => f.prints)); if (known.length) for (const f of found) if (!f.own && f.prints[0] && R.best(f.prints[0], known) < R.SURELY) f.score -= 4;
    found.sort((a, b) => b.score - a.score); M.say(`${j.name}: ${got} of ${all.length + 1} pictures, ${found.length} with somebody in them, best ${found[0]?.score.toFixed(1) || 'none'}`); const made = [];
    for (const f of found) { if (made.length >= 5) break; if (!f.own && !known.length) continue; const m = await photo(f, known); if (m && m.score >= .55) { made.push(m); if (m.score >= .95 || since() > 12) break; } }   // without a face to go by, a stranger in a video or on a cover can't be told from them
    for (const m of made.sort((a, b) => b.score - a.score)) { const r = await finish(m); if (r) return r; }
    {
      // for helmets and masks, and for a whole band: whoever shows their face in three pictures or more isn't somebody without one
      const shown = known.length ? found.filter(f => f.prints.some(p => R.best(p, known) >= R.SAME)).length : 0; let best = null;
      for (const im of [...(shown < 3 ? blank : []), ...found.filter(f => f.own && (shown < 3 || f.group.length > 1 || f.prints.some(p => R.best(p, known.filter(k => !f.prints.includes(k))) >= R.SAME))).map(f => f.im)]) { if (Math.min(im.width, im.height) < 480) continue; const area = { x: 0, y: 0, w: im.width, h: im.height }, f = R.figure(await outline(im, area)); if (f && f.good > (best?.f.good || 0)) best = { im, f, area }; }
      if (best) return figure(best); if (await who(j.name, 7) == null) throw new Error('Apple did not answer'); throw new Nothing();
    }
  }

  // ---- clip
  class Film {   // a video on Apple's server of which only some parts are here
    constructor(url, p, total, have) { Object.assign(this, { url, p, total, got: have }); this.end = Math.min(40, Math.max(...p.samples.map(s => s.time))); this.w = p.config.codedWidth; this.h = p.config.codedHeight; }
    static async open(url) {
      const a = await ask('get', { url, from: 0, to: 65536 }); if (!a.data || !(a.total > 65536 && a.total < 2e8)) return null; let d = a.data; const n = R.head(d); if (!n || n > 4e6) return null;
      if (n > d.length) { const b = await ask('get', { url, from: d.length, to: n }); if (!b.data) return null; const e = new Uint8Array(n); e.set(d); e.set(b.data, d.length); d = e; } const p = R.parts(d); return p?.config && p.keys.length ? new Film(url, p, a.total, d.length) : null;
    }
    async bytes(samples, hold = 40000) {   // what these pictures are made of, close ones in one go
      const runs = []; for (const s of samples) { const r = runs[runs.length - 1]; if (r && s.offset >= r.from && s.offset - r.to < hold) { r.to = Math.max(r.to, s.offset + s.size); r.l.push(s); } else runs.push({ from: s.offset, to: s.offset + s.size, l: [s] }); }
      const out = new Map(); for (const r of runs) { const b = await ask('get', { url: this.url, from: r.from, to: r.to, wait: 60 }); if (!b.data) throw new Error('no parts'); this.got += b.data.length; for (const s of r.l) out.set(s, b.data.subarray(s.offset - r.from, s.offset - r.from + s.size)); } return out;
    }
    /** Every picture of these samples in the order they are shown; the caller closes them. */
    async *frames(samples, data) {
      const ready = []; let wake = () => {}, bad = null, over = false; const dec = new VideoDecoder({ output: f => { ready.push(f); wake(); }, error: e => { bad = e; wake(); } }); dec.configure({ ...this.p.config, hardwareAcceleration: 'prefer-software', optimizeForLatency: false });   // the graphics chip is for the lyrics and the picture
      const feed = (async () => { for (const s of samples) { while (!bad && !over && (dec.decodeQueueSize > 4 || ready.length > 3)) await sleep(3); if (bad || over) return; dec.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(s.time * 1e6), data: data.get(s) })); } await dec.flush(); })().catch(e => { bad ||= e; }).finally(() => { over = true; wake(); });
      try { for (;;) { if (ready.length) { yield ready.shift(); continue; } if (bad) throw bad; if (over) return; await new Promise(r => { wake = r; }); } } finally { over = true; wake(); await feed; ready.forEach(f => f.close()); if (dec.state !== 'closed') dec.close(); }
    }
  }
  /** Seconds worth a closer look, judged by the key pictures alone. */
  async function scout(v, known) {
    const keys = v.p.keys.slice(0, 60), data = await v.bytes(keys), lit = new Uint8Array(32 * 36), l = []; let i = 0;
    for await (const fr of v.frames(keys, data)) { try { await turn(); const s = small(fr); for (let k = 0; k < s.length; k++) lit[k] = Math.max(lit[k], s[k]); const f = (await faces(fr, v.w, v.h)).filter(f => Math.abs(f.roll) < .4), b = f[0]; l.push({ key: keys[i++], t: fr.timestamp / 1e6, small: s, face: b && b.h > v.h * .08 && b.h < v.h * .85 && f.filter(x => x.h > b.h * .6).length === 1 ? b : null, score: 0 }); } finally { fr.close(); } }
    v.lit = lit; v.area = R.bars(lit, v.w, v.h); const see2 = l.filter(x => x.face && R.frame(x.face, v.area, CH / 1.1).h >= CH / 1.25); let k = 0;
    if (see2.length) for await (const fr of v.frames(see2.map(x => x.key), data)) { try { await turn(); const x = see2[k++], one = await look(fr, R.frame(x.face, v.area, CH / 1.1), known); if (!one.face) { x.score = .3; continue; } x.score = -1; if (R.hidden([one.greys]) || (known.length && one.like < R.SAME)) continue; x.score = R.score({ ...one, like: known.length ? one.like : .5 }) * (R.flaw(one) ? .6 : 1) + .02; } finally { fr.close(); } }
    return R.windows(l, v.end).map(w => ({ ...w, v }));
  }
  /** A closer look at a few seconds: the shots in them that pass. */
  async function closer(w, known, name) {
    const v = w.v, sp = v.p.span(w.from, w.to); if (!sp) return []; const data = await v.bytes(sp.samples, 1e9), looks = []; let due = w.from + .04;
    for await (const fr of v.frames(sp.samples, data)) { try { const t = fr.timestamp / 1e6; if (t < due - .005 || t > w.to - .1) continue; while (due <= t + .005) due += .2; await turn(); looks.push({ t, small: small(fr), faces: await faces(fr, v.w, v.h) }); } finally { fr.close(); } }
    const good = []; for (const s of R.shots(looks, v.area, CH).slice(0, 3)) {
      const l = [], big = [], body = wide(s.face, v.area), key = `${name} ${v.url} ${s.start}`; let at = s.start;
      for await (const fr of v.frames(v.p.span(s.start, s.start + s.length).samples, data)) { try { const t = fr.timestamp / 1e6; if (t < at - .01 || t > s.start + s.length + .02) continue; at += .25; await turn(); l.push({ t, ...await look(fr, s.crop, known, { who: l.length % 2 === 0 }) }); big.push(await wideLook(fr, body)); } finally { fr.close(); } }
      const r = R.clean(l); let why = r.why, q = null; if (!why) { q = verdict(l.slice(r.from, r.to), known, r.to - r.from); why = q.why; } M.say(`${name}: shot at ${s.start.toFixed(1)} s: ${why || `${q.score.toFixed(2)}, ${((r.to - r.from - 1) * .25).toFixed(1)} s`}`); if (why) continue;
      const W = big.slice(r.from, r.to), no = W.map(x => R.flaw(x)).filter(Boolean), ok = no.length <= W.length * .2 && !R.unsteady(W.map(x => x.mask)); if (!ok) M.say(`${name}: kept close, ${no[0] || 'the outline jumps'}`);
      good.push({ score: q.score, v, data, key, from: l[r.from].t, to: l[r.to - 1].t, face: s.face, bright: q.bright, crop: ok ? body : s.crop, masks: (ok ? W : l.slice(r.from, r.to)).map(x => x.mask) });
    }
    return good;
  }
  async function known(j) {
    const own = [], others = [], of = async u => { const im = await picture(u, 20); if (!im) return []; try { return await prints(im, await faces(im, im.width, im.height)); } finally { im.close(); } };
    own.push(...await of(j.art)); for (const p of await online(j.name, 20, true)) own.push(...await of(p.url)); for (const u of [...(j.more || []).slice(0, 5), ...R.stills(await videos(j.name, 20))]) { await turn(); others.push(await of(u)); }
    const l = R.known(own, others); M.say(`${j.name}: ${own.length} faces in their photo, ${l.length} to go by`); return l;
  }
  async function makeClip(j) {
    const faces0 = await known(j), good = [], later = []; let looked = 0, great = false, seen = 0, got = 0; const go = async w => { looked++; const l = await closer(w, faces0, j.name); good.push(...l); if (l.some(g => g.score >= R.GREAT)) great = true; }, films = [];
    if (!faces0.length) throw new Nothing();   // nothing tells them from a stranger in the video
    const list = await asked(j.name, 20); if (!list) throw new Error('Apple did not answer');
    for (const url of R.previews(list)) {
      const v = await Film.open(url).catch(() => null); if (!v) continue; films.push(v); seen++; const l = (await scout(v, faces0)).sort((a, b) => b.score - a.score);
      for (const w of l) if (!great && looked < 6 && w.score >= .75) await go(w); else later.push(w); if (great || (seen >= 8 && good.length)) break;
    }
    for (const w of later.sort((a, b) => b.score - a.score)) if (!great && looked < 8 && w.score >= .04) await go(w); got = films.reduce((a, v) => a + v.got, 0); M.say(`${j.name}: ${seen} videos, ${looked} places looked at, ${(got / 1e6).toFixed(1)} MB`);
    for (const g of good.sort((a, b) => b.score - a.score).slice(0, 4)) { if (j.photo && g.score < R.FAIR) { M.say(`${j.name}: ${g.score.toFixed(2)} at best, the photo is better`); break; } const c = await film(g); if (c) return c; M.say(`${j.name}: shot at ${g.from.toFixed(1)} s didn't hold up`); } throw new Nothing();
  }
  /** The shot cut out picture by picture, and written as one file. */
  async function film(g) {
    const t = sized(trimmed(g.crop, g.masks)), face = { x: (g.face.x - t.x) / t.w, y: (g.face.y - t.y) / t.h, w: g.face.w / t.w, h: g.face.h / t.h }, sides = [Math.abs(t.x - g.crop.x) < 1 && edges(g.masks)[0], Math.abs(t.x + t.w - g.crop.x - g.crop.w) < 1 && edges(g.masks)[1]], lift = lifted(g.bright);
    const sp = g.v.p.span(g.from, g.to).samples, times = sp.map(s => s.time).sort((a, b) => a - b), rate = (times.length - 1) / (times[times.length - 1] - times[0]), skip = rate > 31 ? 2 : 1, fps = rate / skip, pages = [], masks = [], warm = []; let i = 0, meta = null, still = null;
    for await (const fr of g.v.frames(sp, g.data)) {
      try {
        const s = fr.timestamp / 1e6; if (s < g.from - .01 || s > g.to + .02 || i++ % skip || pages.length >= 84) continue; await turn();
        if (!pages.length) for (let k = 0; k < 3; k++) await cutOut(fr, t, { key: g.key, face, lift, sides });   // the outline gets better over the first pictures, so the first one is done a few times
        const d = await cutOut(fr, t, { key: g.key, face, lift, sides }); if (!meta) { meta = measure(d, t, face); still = await webp(d, t.W, t.H); }
        if (pages.length % 6 === 0) { const a = new Uint8Array(t.W * t.H); for (let k = 0; k < a.length; k++) a[k] = d[k * 4 + 3]; masks.push(coarse(a, t.W, t.H)); }
        pages.push(new Blob([yuv(d, t.W, t.H)]));
      } finally { fr.close(); }
    }
    const part = masks.reduce((a, m) => a + share(m), 0) / masks.length; if (pages.length < 16 || part < .06 || R.unsteady(masks)) return null;
    return { meta: { kind: 'clip', score: +g.score.toFixed(2), fps, ...meta }, files: { webp: still, mp4: await write(pages, t.W, t.H * 2, fps) } };
  }
  function yuv(d, w, h) {   // colours on top, outline under them, in the video's own numbers (BT.709)
    const H = h * 2, o = new Uint8Array(w * H * 3 / 2), n = w * H, q = n >> 2; o.fill(128, n);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) { const a = d[p + 3]; if (a < 3) { o[i] = 50; o[n / 2 + i] = 16; continue; } o[i] = 16.5 + .1826 * d[p] + .6142 * d[p + 1] + .062 * d[p + 2]; o[n / 2 + i] = 16.5 + a * .8588; }
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { let r = 0, g = 0, b = 0, k = 0; for (const p of [y * w + x, y * w + x + 1, (y + 1) * w + x, (y + 1) * w + x + 1]) if (d[p * 4 + 3] >= 3) { r += d[p * 4]; g += d[p * 4 + 1]; b += d[p * 4 + 2]; k++; } if (!k) continue; const j = (y >> 1) * (w >> 1) + (x >> 1); o[n + j] = 128.5 + (-.1006 * r - .3386 * g + .4392 * b) / k; o[n + q + j] = 128.5 + (.4392 * r - .3989 * g - .0403 * b) / k; }
    return o;
  }
  // ---- the file
  async function write(pages, w, h, fps) {
    const base = { width: w, height: h, framerate: fps, bitrate: 3.2e6 * Math.max(.35, w * h / 3.3e6), latencyMode: 'quality', avc: { format: 'avc' } }; let conf = null;
    for (const hardwareAcceleration of ['prefer-software', 'no-preference']) for (const codec of ['avc1.640033', 'avc1.4d0033', 'avc1.42e033']) { if (conf) break; const c = { ...base, codec, hardwareAcceleration }; if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) conf = c; } if (!conf) throw new Error('no H.264 here');
    const out = []; let desc = null, bad = null; const enc = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description) desc = new Uint8Array(m.decoderConfig.description.slice ? m.decoderConfig.description.slice(0) : m.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); out.push({ d, key: c.type === 'key' }); }, error: e => { bad = e; } }); enc.configure(conf);
    const order = [...pages.keys(), ...[...pages.keys()].slice(1, -1).reverse()], us = 1e6 / fps;
    for (let i = 0; i < order.length && !bad; i++) { await turn(); while (enc.encodeQueueSize > 2 && !bad) await sleep(5); const f = new VideoFrame(await pages[order[i]].arrayBuffer(), { format: 'I420', codedWidth: w, codedHeight: h, timestamp: Math.round(i * us), duration: Math.round(us), colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } }); enc.encode(f, { keyFrame: i % 48 === 0 }); f.close(); }
    if (!bad) await enc.flush(); if (bad) throw bad; enc.close(); return mp4(out, desc, w, h, fps);
  }
  function mp4(l, avcC, w, h, fps) {
    const T = 90000, D = Math.round(T / fps), all = D * l.length, be = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** (n - 1 - i)) & 255), u4 = (...v) => v.flatMap(x => be(x, 4)), u2 = (...v) => v.flatMap(x => be(x, 2)), str = s => [...s].map(c => c.charCodeAt(0)), box = (k, ...b) => { const c = b.flat(); return [...u4(c.length + 8), ...str(k), ...c]; }, MAT = u4(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);
    const ftyp = box('ftyp', str('isom'), u4(512), str('isomiso2avc1mp41')), total = l.reduce((a, s) => a + s.d.length, 0);
    const avc1 = box('avc1', u4(0), u2(0, 1, 0, 0), u4(0, 0, 0), u2(w, h), u4(0x480000, 0x480000, 0), u2(1), be(0, 32), u2(24, 65535), box('avcC', [...avcC]), box('colr', str('nclx'), u2(1, 1, 1), [0]));
    const moov = at => box('moov', box('mvhd', u4(0, 0, 0, T, all, 65536), u2(256, 0), u4(0, 0), MAT, be(0, 24), u4(2)), box('trak', box('tkhd', u4(3, 0, 0, 1, 0, all, 0, 0), u2(0, 0, 0, 0), MAT, u4(w * 65536, h * 65536)), box('mdia', box('mdhd', u4(0, 0, 0, T, all), u2(0x55c4, 0)), box('hdlr', u4(0, 0), str('vide'), u4(0, 0, 0), str('Orbit'), [0]), box('minf', box('vmhd', u4(1, 0, 0)), box('dinf', box('dref', u4(0, 1), box('url ', u4(1)))),
      box('stbl', box('stsd', u4(0, 1), avc1), box('stts', u4(0, 1, l.length, D)), box('stss', u4(0, l.filter(s => s.key).length), u4(...l.flatMap((s, i) => (s.key ? [i + 1] : [])))), box('stsc', u4(0, 1, 1, l.length, 1)), box('stsz', u4(0, 0, l.length), u4(...l.map(s => s.d.length))), box('stco', u4(0, 1, at))))))); 
    const m = moov(ftyp.length + moov(0).length + 8), o = new Uint8Array(ftyp.length + m.length + 8 + total); o.set(ftyp); o.set(m, ftyp.length); let at = ftyp.length + m.length; o.set([...u4(total + 8), ...str('mdat')], at); at += 8; for (const s of l) { o.set(s.d, at); at += s.d.length; } return o;
  }

  let clips = Promise.resolve();
  M.onJob(j => {
    const run = async () => { const t = performance.now(); try { const r = await (j.kind === 'photo' ? makePhoto(j) : makeClip(j)); r.meta.took = Math.round(performance.now() - t); M.done(j.n, { meta: r.meta, ...r.files }); } catch (e) { M.done(j.n, null, e instanceof Nothing ? 'nothing' : String(e?.stack || e).slice(0, 400)); } };
    if (j.kind === 'photo') { urgent++; run().finally(() => { urgent--; }); } else clips = clips.then(run);
  });
  M.ready();
})();
