'use strict';
// Which picture of an artist is good enough for the top of their page: the iPhone's rules (Orbit/ClipCheck.swift, ClipParts.swift, FaceMatch.swift
// and ArtistPhotos.swift), word for word where possible. One person, all of the face, sharp, lit, cut out the same way all along, and really them.
// Only numbers in here; used by the hidden maker page (artist-maker.js) and tested in tests/artists.test.js.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.ArtistRules = make(); })(typeof self !== 'undefined' ? self : this, () => {
  const W = 48, H = 36, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mid = l => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : 0), BESIDE = 'something beside them';
  // a mask is W x H of 0 and 1, a face { x, y, w, h } from 0 to 1, both from the top left
  function covered(m, x, y, w, h) {
    const x0 = clamp(Math.trunc(x * W), 0, W - 1), x1 = clamp(Math.trunc((x + w) * W), x0, W - 1), y0 = clamp(Math.trunc(y * H), 0, H - 1), y1 = clamp(Math.trunc((y + h) * H), y0, H - 1);
    let on = 0, n = 0; for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { n++; on += m[j * W + i]; } return on / n;
  }
  function pieces(m, w, h) {   // the pieces of an outline, each a list of places, largest first
    const left = Uint8Array.from(m), out = [];
    for (let s = 0; s < left.length; s++) { if (!left[s]) continue; const todo = [s], p = []; left[s] = 0; while (todo.length) { const i = todo.pop(), x = i % w; p.push(i); for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < w - 1], [i - w, i >= w], [i + w, i + w < w * h]]) if (ok && left[j]) { left[j] = 0; todo.push(j); } } out.push(p); }
    return out.sort((a, b) => b.length - a.length);
  }
  const whole = m => { const l = pieces(m, W, H), all = l.reduce((a, p) => a + p.length, 0); return all ? l[0].length / all : 0; };
  function ragged(m) { let e = 0, n = 0; for (let i = 0; i < m.length; i++) { n += m[i]; if (i % W < W - 1 && m[i] !== m[i + 1]) e++; if (i + W < m.length && m[i] !== m[i + W]) e++; } return e / Math.sqrt(Math.max(1, n)); }
  /** What is wrong with one picture, cut out: { mask, face, crowd, bright }. null: one person, all of the face, in one piece. */
  function flaw(l) {
    if (l.crowd) return 'somebody beside them';
    const f = l.face; if (f) {
      if (f.y < f.h * .04 || f.y + f.h > .97 || f.x < 0 || f.x + f.w > 1) return 'the face leaves the picture';
      if (covered(l.mask, f.x + f.w * .12, f.y + f.h * .08, f.w * .76, f.h * .84) < .95) return 'holes in the face';
      let far = 0; for (let x = 0; x < W; x++) if (l.mask[W + x] && Math.abs((x + .5) / W - f.x - f.w / 2) > f.w * (l.reach || 1.2)) far++;
      if (f.y > .12 && far >= 2) return BESIDE;
      if (f.y + f.h * 1.1 < .9 && covered(l.mask, f.x + f.w * .15, f.y + f.h * 1.1, f.w * .7, f.h * .4) < .6) return 'nothing under the head';
    }
    if (whole(l.mask) < .93) return 'loose pieces';
    return ragged(l.mask) > 7.5 ? 'a ragged outline' : null;
  }
  /** A picture of their own without a face that can be found (helmets, masks, a drawing): is what was cut out one solid figure that stands on the lower edge? */
  function figure(m) {
    const part = m.reduce((a, b) => a + b, 0) / m.length, foot = m.slice((H - 2) * W, (H - 1) * W).reduce((a, b) => a + b, 0) / W, one = whole(m), rough = ragged(m); if (part < .1 || part > .75 || foot < .12 || one < .9 || rough > 7.5) return null;
    let x0 = W, x1 = 0, y0 = H; for (let i = 0; i < m.length; i++) if (m[i]) { const x = i % W, y = i / W | 0; y0 = Math.min(y0, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); } return { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: 1 - y0 / H, good: one - rough / 30 };
  }
  function alike(a, b) { let both = 0, any = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { na += a[i]; nb += b[i]; both += a[i] & b[i]; any += a[i] | b[i]; } return { same: any ? both / any : 0, jump: Math.abs(na - nb) / a.length, any }; }
  const steady = (a, b) => { const r = alike(a, b); return r.any > 0 && r.same >= .5 && r.jump <= .12; };
  function unsteady(l) {
    if (l.length < 2) return null; let sum = 0, least = 1, jump = 0;
    for (let i = 1; i < l.length; i++) { const r = alike(l[i - 1], l[i]); sum += r.same; least = Math.min(least, r.same); jump = Math.max(jump, r.jump); }
    return sum / (l.length - 1) < .72 || least < .45 || jump > .14 ? 'the outline jumps' : null;
  }
  const LEAST = 5;   // looks in a row, a quarter of a second apart
  /** The longest part of a shot with nothing wrong in it: { from, to, why } (to is not included). */
  function clean(looks) {
    const usual = mid(looks.map(l => l.bright || 0).filter(b => b > 0)), wrong = looks.map(l => flaw(l) || (l.bright > 0 && (l.bright < usual * .72 || l.bright > usual * 1.4) ? 'the light fades' : null));
    const fine = i => !wrong[i] && (!!looks[i].face || (i > 0 && i + 1 < looks.length && !!looks[i - 1].face && !!looks[i + 1].face)); let best = [0, 0], from = 0;
    for (let i = 0; i <= looks.length; i++) {
      const goes = i < looks.length && fine(i); if (goes && i > from && steady(looks[i - 1].mask, looks[i].mask)) continue;
      if (i > from) { let a = from, b = i; while (a < b && !looks[a].face) a++; while (b > a && !looks[b - 1].face) b--; if (b - a > best[1] - best[0]) best = [a, b]; }
      from = goes ? i : i + 1;
    }
    const r = { from: best[0], to: best[1], why: null }; if (r.to - r.from >= LEAST) { r.why = unsteady(looks.slice(r.from, r.to).map(l => l.mask)); return r; }
    const n = {}; looks.forEach((l, i) => { const w = wrong[i] || (l.face ? null : 'no upright face'); if (w) n[w] = (n[w] || 0) + 1; }); const most = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    r.why = `${most ? `${most[0]} (${most[1]} of ${looks.length})` : 'the outline jumps'}, ${r.to - r.from} good in a row`; return r;
  }
  const apart = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / Math.max(1, a.length) / 255; };
  /** Key pictures { t, small, score } (0: nobody to be seen, -1: no good) to seconds worth fetching, at most 5.5 s round the best picture of a scene. */
  function windows(l, end) {
    const out = [];
    for (let i = 0; i < l.length;) {
      let j = i; while (j + 1 < l.length && apart(l[j].small, l[j + 1].small) < .13) j++;
      const run = l.slice(i, j + 1), best = run.reduce((a, b) => (b.score > a.score ? b : a)); let from = l[i].t, to = j + 1 < l.length ? l[j + 1].t : end;
      if (to - from > 5) { const p = run.filter(x => x.t <= best.t - 1.2).pop(); from = p ? p.t : from; to = Math.min(to, from + 5.5); }
      if (best.score > 0 && to - from > 1.3) out.push({ score: best.score, from, to }); else if (best.score === 0 && to - from > 2.5) out.push({ score: .05, from, to });
      i = j + 1;
    }
    return out;
  }
  const GREAT = .7, FAIR = .5, part = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
  /** How good a shot is that passed, 0 to 1. From GREAT on there is no need to look further; below FAIR a good photo is better. */
  const score = ({ crisp, tall, like, light, bright = 128 }) => .35 * part(crisp, .27, .34) + .2 * part(tall, .2, .5) + .3 * part(like, .36, .6) + .15 * part(light, 60, 140) - (bright < 45 ? .5 : bright < 60 ? .3 : 0);
  // a face in greys, w wide
  const brightOf = (g, w) => { const h = w > 0 ? Math.trunc(g.length / w) : 0; if (w <= 8 || h <= 8) return 128; const l = []; for (let y = Math.trunc(h * 15 / 100); y < Math.trunc(h * 85 / 100); y++) for (let x = Math.trunc(w / 5); x < Math.trunc(w * 4 / 5); x++) l.push(g[y * w + x]); l.sort((a, b) => a - b); return l[Math.trunc(l.length * 3 / 4)]; };
  const ends = g => { const s = Uint8Array.from(g).sort(); return [s[Math.trunc(s.length / 20)], s[Math.trunc(s.length * 19 / 20)]]; };
  const lightOf = g => { if (g.length < 20) return 0; const [a, b] = ends(g); return b - a; };
  function crispOf(g, w) {
    const h = w > 0 ? Math.trunc(g.length / w) : 0; if (w <= 8 || h <= 8) return 0;
    const step = k => { let a = 0, b = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w - k; x++) a += Math.abs(g[y * w + x + k] - g[y * w + x]); for (let y = 0; y < h - k; y++) for (let x = 0; x < w; x++) b += Math.abs(g[(y + k) * w + x] - g[y * w + x]); return a / (h * (w - k)) + b / ((h - k) * w); };
    return step(1) / Math.max(.1, step(4));
  }
  /** Blurred on purpose, with grain over it: sharp pixel by pixel, but nothing to see in a face 120 rows high. About 1 to 3 for a face with eyes in it, .35 for a smear. */
  function detail(g, w) {
    const h = w > 0 ? Math.trunc(g.length / w) : 0, s = Math.max(1, h / 120), W = Math.floor(w / s), H = Math.floor(h / s); if (W < 12 || H < 12) return 9; const o = new Float32Array(W * H), l = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0, n = 0; for (let j = y * s | 0; j < ((y + 1) * s | 0); j++) for (let i = x * s | 0; i < ((x + 1) * s | 0); i++) { a += g[j * w + i]; n++; } o[y * W + x] = a / Math.max(1, n); }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; l.push(Math.abs(o[i] * 4 - o[i - 1] - o[i + 1] - o[i - W] - o[i + W])); } l.sort((a, b) => a - b);
    const m = o.reduce((a, b) => a + b, 0) / o.length, sd = Math.sqrt(o.reduce((a, b) => a + (b - m) ** 2, 0) / o.length); return l[l.length * .98 | 0] / Math.max(1, sd);
  }
  function hidden(faces) {
    const l = faces.filter(f => f.length >= 20).map(ends); if (!l.length) return null; const low = mid(l.map(x => x[0])), high = mid(l.map(x => x[1]));
    return high < 70 ? 'too dark to see them' : low > 100 && high - low < 120 ? 'a haze over the face' : null;
  }

  // ---- whose face: a face is 128 numbers of length 1 that point the same way for the same person
  const SAME = .36, SURELY = .42, dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }, best = (a, known) => known.reduce((m, k) => Math.max(m, dot(a, k)), 0);
  /** What the artist looks like: the faces in their own photo and every face like one of them; without one, the face that comes back most. */
  function known(own, others) {
    let seed = own; if (!seed.length) { let most = 0; others.forEach((l, i) => l.forEach(f => { const n = others.filter((o, j) => j !== i && best(f, o) > SAME).length; if (n > most) { most = n; seed = [f]; } })); }
    return [...own, ...others.flat().filter(f => best(f, seed) > SAME)];
  }
  const SPOTS = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];   // eyes, nose, corners of the mouth in the 112 x 112 picture the network knows
  /** Turn, size and place (x' = a x - b y + c, y' = b x + a y + d) that bring the points nearest to SPOTS. */
  function fit(p) {
    const n = p.length, avg = (l, k) => l.reduce((a, q) => a + q[k], 0) / n, mx = avg(p, 0), my = avg(p, 1), tx = avg(SPOTS, 0), ty = avg(SPOTS, 1); let s = 0, u = 0, v = 0; if (n !== SPOTS.length) return null;
    p.forEach((q, i) => { const x = q[0] - mx, y = q[1] - my, X = SPOTS[i][0] - tx, Y = SPOTS[i][1] - ty; s += x * x + y * y; u += x * X + y * Y; v += x * Y - y * X; }); if (s < 1e-6) return null;
    const a = u / s, b = v / s; return { a, b, c: tx - a * mx + b * my, d: ty - b * mx - a * my };
  }

  // ---- where things are inside an mp4 on a server, from its first kilobytes
  function parts(d) {   // d: Uint8Array
    const int = (at, n = 4) => { if (at < 0 || at + n > d.length) return 0; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + d[at + i]; return v; }, sint = at => int(at) | 0;
    const box = (at, limit) => { if (at + 8 > d.length || at + 8 > limit) return null; let size = int(at), from = at + 8; if (size === 1) { size = int(at + 8, 8); from = at + 16; } return size < from - at || size > 2 ** 40 ? null : { kind: String.fromCharCode(...d.subarray(at + 4, at + 8)), from, end: at + size }; };
    const inside = (from, end, path) => { if (!path.length) return { from, end }; for (let at = from, x; (x = box(at, end)); at = x.end) if (x.kind === path[0]) return inside(x.from, Math.min(x.end, end), path.slice(1)); return null; };
    const video = (from, end) => {
      for (let at = from, t; (t = box(at, end)); at = t.end) {
        if (t.kind !== 'trak') continue; const media = inside(t.from, t.end, ['mdia']), h = media && inside(media.from, media.end, ['hdlr']); if (!h || int(h.from + 8) !== 0x76696465) continue;
        const md = inside(media.from, media.end, ['mdhd']), table = inside(media.from, media.end, ['minf', 'stbl']); if (!md || !table) continue;
        const scale = Math.max(1, int(md.from + (d[md.from] === 1 ? 20 : 12))), p = k => inside(table.from, table.end, [k]), sz = p('stsz'), sc = p('stsc'), tt = p('stts'), co = p('stco') || p('co64'), cd = p('stsd'); if (!sz || !sc || !tt || !co) return null;
        const wide = p('stco') ? 4 : 8, count = int(sz.from + 8), same = int(sz.from + 4); if (!count || count > 200000 || (!same && sz.from + 12 + count * 4 > sz.end)) return null;
        const runs = x => { const l = []; if (x) for (let i = 0, n = Math.min(int(x.from + 4), (x.end - x.from - 8) / 8 | 0); i < n; i++) { const v = sint(x.from + 12 + i * 8); for (let k = Math.min(int(x.from + 8 + i * 8), count - l.length); k > 0; k--) l.push(v); } return l; };
        const long = runs(tt), later = runs(p('ctts')); if (long.length !== count) return null; const ss = p('stss'), keys = ss && new Set(Array.from({ length: Math.min(int(ss.from + 4), (ss.end - ss.from - 8) / 4 | 0) }, (_, i) => int(ss.from + 8 + i * 4) - 1));
        let shift = 0; const e = inside(t.from, t.end, ['edts', 'elst']); if (e && int(e.from + 4) >= 1) { const m = d[e.from] === 1 ? int(e.from + 16, 8) : sint(e.from + 12); if (m > 0 && m < 2 ** 50) shift = m; }
        const l = [], rows = Math.min(int(sc.from + 4), (sc.end - sc.from - 8) / 12 | 0), chunks = Math.min(int(co.from + 4), (co.end - co.from - 8) / wide | 0); if (rows <= 0) return null;
        for (let c = 0, row = 0, clock = 0; c < chunks && l.length < count; c++) { while (row + 1 < rows && int(sc.from + 8 + (row + 1) * 12) <= c + 1) row++; let offset = int(co.from + 8 + c * wide, wide); for (let n = int(sc.from + 12 + row * 12); n > 0 && l.length < count; n--) { const i = l.length, size = same || int(sz.from + 12 + i * 4); l.push({ time: (clock + (later[i] || 0) - shift) / scale, offset, size, key: keys ? keys.has(i) : true }); clock += long[i]; offset += size; } }
        if (l.length !== count) return null;
        // how to unpack it: the first description (avc1) and its avcC box
        let config = null; if (cd) { const f = box(cd.from + 8, cd.end); if (f && /^avc[13]$/.test(f.kind)) { const a = inside(f.from + 78, Math.min(f.end, d.length), ['avcC']); if (a) { const x = d.slice(a.from, a.end); config = { codec: `${f.kind}.${[1, 2, 3].map(i => x[i].toString(16).padStart(2, '0')).join('')}`, description: x, codedWidth: int(f.from + 24, 2), codedHeight: int(f.from + 26, 2) }; } } }
        return { samples: l, config };
      }
      return null;
    };
    for (let at = 0, x; (x = box(at, d.length)); at = x.end) if (x.kind === 'moov' && x.end <= d.length) { const v = video(x.from, x.end); if (!v) return null; const samples = v.samples;
      return { ...v, keys: samples.filter(s => s.key),
        /** The samples needed to play from `from` to `to`: from the key picture before it, and a little more at the end. */
        span(from, to) { let a = -1, b = -1; samples.forEach((s, i) => { if (s.key && s.time <= from + .01) a = i; }); if (a < 0) a = samples.findIndex(s => s.key); if (a < 0) return null; samples.forEach((s, i) => { if (i >= a && s.time <= to + .3) b = i; }); const l = samples.slice(a, Math.max(a, b) + 1); return { samples: l, from: Math.min(...l.map(s => s.offset)), to: Math.max(...l.map(s => s.offset + s.size)) }; } }; }
    return null;
  }
  /** How many bytes from the start hold the whole index; 0: it isn't at the start. */
  function head(d) { const int = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + d[at + i]; return v; }; for (let at = 0; at + 16 <= d.length;) { let n = int(at, 4); const k = String.fromCharCode(...d.subarray(at + 4, at + 8)); if (n === 1) n = int(at + 8, 8); if (n < 8) return 0; if (k === 'moov') return at + n; if (k === 'mdat') return 0; at += n; } return 0; }

  // ---- where good pictures of them are online
  const plain = s => String(s || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), listed = n => (String(n).toLowerCase() === 'ye' ? 'Kanye West' : n);   // Apple keeps his videos under the old name
  /** Apple Music's own page of an artist: their photo first, then large stills of their videos and playlists about them. */
  function applePhotos(html) {
    const m = /id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/.exec(html); let all; try { all = JSON.parse(m[1]); } catch { return []; } const own = [], rest = [];
    for (const s of all?.data?.[0]?.data?.sections || []) { const id = String(s.id || ''), theirs = id.includes('DetailHeader'); if (!theirs && !['MusicVideos', 'ArtistPlaylists', 'MoreToSee'].some(k => id.includes(`.${k}-`))) continue;
      for (const i of s.items || []) { const u = (i.artwork?.dictionary || i.artwork)?.url; if (typeof u !== 'string' || !u.startsWith('https://') || !u.includes('/{w}')) continue; const b = u.slice(0, u.indexOf('/{w}')); if (!own.includes(b) && !rest.includes(b)) (theirs ? own : rest).push(b); } }
    return [...own.slice(0, 1).map(u => ({ url: `${u}/2400x2400bb.jpg`, own: true })), ...rest.slice(0, 16).map(u => ({ url: `${u}/1600x1600bb.jpg`, own: false }))];
  }
  function deezerPhoto(json, name) { const me = plain(name), l = (json?.data || []).filter(a => plain(a.name) === me).sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0)), u = l[0]?.picture_xl; return u && u.startsWith('https://') && !u.includes('/artist//') ? { url: u.replace('/1000x1000-', '/1200x1200-'), own: true } : null; }
  /** Their music videos in Apple's answer: named first on them, and with an artist in the picture. */
  function videosOf(results, who, name) {
    const me = plain(listed(name)), seen = new Set();
    return (results || []).filter(h => { const t = String(h.trackName || '').toLowerCase(); if (!h.artistName || !t || !(h.artistId === who || plain(h.artistName).startsWith(me)) || /lyric|visuali|audio|karaoke|animated|behind the/.test(t)) return false; const k = plain(t); return !seen.has(k) && !!seen.add(k); });
  }
  const previews = l => l.map(h => h.previewUrl).filter(u => typeof u === 'string' && u.startsWith('https://') && +(/(\d{3,4})w/.exec(u) || [])[1] >= 1280).slice(0, 14);
  const stills = l => l.map(h => h.artworkUrl100).filter(Boolean).slice(0, 6).map(u => u.replace(/\/\d+x\d+bb/, '/1280x1280bb'));

  /** 4:3 with the face about a third of the height and a little above the middle, inside `area` (pixels). */
  function frame(f, area, least) {
    const most = Math.min(area.h, area.w * .75); if (!f) return { x: area.x + area.w / 2 - most * 2 / 3, y: area.y, w: most * 4 / 3, h: most };
    const h = Math.min(most, Math.max(f.h / .36, least)), w = h * 4 / 3; return { x: clamp(f.x + f.w / 2 - w / 2, area.x, area.x + area.w - w), y: clamp(f.y + f.h / 2 - h * .42, area.y, area.y + area.h - h), w, h };
  }
  /** The picture without black bars, from the brightest each part of it (32 x 36) ever gets. */
  function bars(lit, w, h) {
    const gw = 32, gh = 36, on = i => lit[i] > 26, row = y => { for (let x = 0; x < gw; x++) if (on(y * gw + x)) return true; return false; }, col = x => { for (let y = 0; y < gh; y++) if (on(y * gw + x)) return true; return false; }; let t = 0, b = gh, l = 0, r = gw;
    while (t < gh / 3 && !row(t)) t++; while (b > gh * 2 / 3 && !row(b - 1)) b--; while (l < gw / 3 && !col(l)) l++; while (r > gw * 2 / 3 && !col(r - 1)) r--;
    const x0 = (l > 0 ? l + 1 : 0) / gw, x1 = (r < gw ? r - 1 : gw) / gw, y0 = (t > 0 ? t + 1 : 0) / gh, y1 = (b < gh ? b - 1 : gh) / gh; return { x: x0 * w, y: y0 * h, w: (x1 - x0) * w, h: (y1 - y0) * h };
  }
  /** Looks { t, small, faces: [{x,y,w,h,roll}] in pixels } 0.2 s apart to the best stretches without a cut, best first, at most six. */
  function shots(l, area, rows) {
    const step = .2, all = [], of = k => { const f = k.faces.filter(f => Math.abs(f.roll) < .35).sort((a, b) => b.h - a.h); return f.filter(x => x.h > f[0].h * .6).length > 1 ? null : f[0] || null; };
    for (let i = 0; i < l.length;) {
      let j = i; while (j + 1 < l.length && apart(l[j].small, l[j + 1].small) < .13) j++; const run = l.slice(i, j + 1); i = j + 1; const most = Math.min(run.length, 18), least = 7; if (run.length < least) continue;
      for (let a = 0; a <= run.length - most; a += 2) {
        const p = run.slice(a, a + most), f = p.map(of).filter(Boolean); if (f.length < p.length * .55) continue; const avg = k => f.reduce((s, x) => s + k(x), 0) / f.length, w = avg(x => x.w), h = avg(x => x.h), cx = avg(x => x.x + x.w / 2), cy = avg(x => x.y + x.h / 2);
        const range = k => Math.max(...f.map(k)) - Math.min(...f.map(k)), roam = range(x => x.x + x.w / 2) / (area.w || 1) + range(x => x.y + x.h / 2) / (area.h || 1), tall = h / area.h; if (tall <= .1 || tall >= .85) continue;
        const face = { x: cx - w / 2, y: cy - h / 2, w, h }, c = frame(face, area, rows / 1.1); if (c.h < rows / 1.25) continue; const middle = 1 - Math.min(1, Math.abs(cx - (c.x + c.w / 2)) / c.w * 2.5);
        all.push({ score: Math.min(tall, .4) * 2 + middle - roam * 2 + f.length / p.length + Math.min(3.4, p.length * step) * .1, start: p[0].t, length: p[p.length - 1].t - p[0].t, crop: c, face });
      }
    }
    const out = []; for (const s of all.sort((a, b) => b.score - a.score)) if (out.length < 6 && !out.some(o => Math.abs(o.start - s.start) < 1.5)) out.push(s); return out;
  }
  /** The artist's number on Apple's search page, by the name in the link; 0 when they aren't there. */
  const artistIn = (html, name) => { const me = plain(listed(name)).replace(/ /g, ''); for (const m of html.matchAll(/music\.apple\.com\/[a-z]{2}\/artist\/([^/"?]+)\/(\d+)/g)) { let s = m[1]; try { s = decodeURIComponent(s); } catch { /* as it is */ } if (plain(s.replace(/-/g, ' ')).replace(/ /g, '') === me) return +m[2]; } return 0; };
  return { artistIn, figure, detail, W, H, BESIDE, GREAT, FAIR, SAME, SURELY, SPOTS, clamp, mid, flaw, clean, unsteady, pieces, windows, apart, score, brightOf, lightOf, crispOf, hidden, dot, best, known, fit, parts, head, plain, listed, applePhotos, deezerPhoto, videosOf, previews, stills, frame, bars, shots };
});
