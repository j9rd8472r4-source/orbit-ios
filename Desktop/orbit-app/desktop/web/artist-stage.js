'use strict';
// The top of an artist page. Most artists have a moving picture ready at Apple Music, their own looping video or a moving album cover: it fills the top,
// with their name over the lower part. For the others, "Poster": the artist cut out and moving, in front of their own name in letters that suit them (artist-letters.js), on
// Orbit's dots in the colours of their cover. The pictures are made on this PC (desktop/artists.js) and kept: a clip from one of their music videos,
// or a photo that sways. The name is there at once. The plain photo never shows, and one picture never turns into another while you look: a clip
// that is made meanwhile is there the next time. It rests when it can't be seen.
window.ArtistStage = (() => {
  const $ = (s, r = document) => r.querySelector(s), root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)'), D = window.orbitDesktop, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const src = u => (/^https:\/\//.test(u) ? `net?r=${encodeURIComponent(JSON.stringify({ url: u.split('#')[0], method: 'GET', headers: {}, timeout: 15 }))}` : u), load = async u => { const im = new Image(); im.src = src(u); await im.decode(); return im; }, sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const B2 = [[0, 2], [3, 1]], B = (x, y) => (4 * B2[y & 1][x & 1] + B2[y >> 1 & 1][x >> 1 & 1] + .5) / 16;
  const resting = () => document.hidden || root.classList.contains('asleep') || $('#player')?.classList.contains('open') || still.matches;

  // ---- a clip: one H.264 file, colours on top and the outline underneath, put together by the graphics chip. New pictures only, 24 a second
  function film(cv, url, first) {
    const gl = cv.getContext('webgl', { premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' }); if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D t;void main(){float a=smoothstep(.06,.94,texture2D(t,vec2(v.x,clamp(v.y*.5+.5,.5015,.9995))).r);gl_FragColor=vec4(texture2D(t,vec2(v.x,min(v.y*.5,.4985))).rgb*a,a);}'));
    gl.linkProgram(p); gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const at = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const v = document.createElement('video'); v.muted = v.loop = v.playsInline = true; let dead = false, seen = true, n = 0;
    const draw = () => { if (dead) return; gl.viewport(0, 0, cv.width, cv.height); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); gl.drawArrays(gl.TRIANGLES, 0, 3); if (!n++) first(); v.requestVideoFrameCallback(draw); };
    const turn = () => { if (dead) return; if (!cv.isConnected) return stop(); if (seen && cv.offsetParent && !resting()) v.play().catch(() => {}); else v.pause(); };
    v.src = url; v.requestVideoFrameCallback(draw);
    const eye = new IntersectionObserver(l => { seen = l[l.length - 1].isIntersecting; turn(); }); eye.observe(cv); cv.addEventListener('webglcontextlost', () => { cv.parentElement?.classList.remove('live'); stop(); }); const off = watch(turn); turn();
    function stop() { if (dead) return; dead = true; eye.disconnect(); off(); v.pause(); v.removeAttribute('src'); v.load(); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    return { stop, turn, redraw() { if (!dead && n && v.readyState > 1) { gl.viewport(0, 0, cv.width, cv.height); gl.drawArrays(gl.TRIANGLES, 0, 3); } }, get playing() { return !dead && !v.paused; } };
  }
  // a video that Apple made: just played, over the still it starts from
  // A file that is still coming in is handed over piece by piece: asked for as a file, the player first wants to see its end.
  // Apple's files start at ten seconds: in sequence they start at nought, or it would wait there for ever
  async function pour(v, url, gone) {
    const ms = new MediaSource(), blob = URL.createObjectURL(ms); v.src = blob; await new Promise(r => ms.addEventListener('sourceopen', r, { once: true })); URL.revokeObjectURL(blob); const r = (await fetch(url)).body.getReader(); let sb = null, held = new Uint8Array(0);
    const put = b => new Promise((ok, no) => { sb.onupdateend = ok; sb.onerror = () => no(new Error('video')); sb.appendBuffer(b); });
    for (;;) {
      const { done, value } = await r.read(); if (gone()) return void r.cancel().catch(() => {}); if (done) break; if (sb) { await put(value); continue; }
      const all = new Uint8Array(held.length + value.length); all.set(held); all.set(value, held.length); held = all; let i = 0; while (i < held.length - 8 && !(held[i] === 97 && held[i + 1] === 118 && held[i + 2] === 99 && held[i + 3] === 67)) i++;   // avcC
      if (i < held.length - 8) { sb = ms.addSourceBuffer(`video/mp4; codecs="avc1.${[5, 6, 7].map(k => held[i + k].toString(16).padStart(2, '0')).join('')}"`); sb.mode = 'sequence'; await put(held); held = null; } else if (held.length > 4e5) { r.cancel().catch(() => {}); throw new Error('another kind of video'); }
    }
    if (sb && ms.readyState === 'open') ms.endOfStream();
  }
  function reel(v, url, first, live) {
    let dead = false, seen = true; v.muted = v.loop = v.playsInline = true; v.disablePictureInPicture = true; if (live && window.MediaSource) pour(v, url, () => dead).catch(() => { if (!dead) { v.src = url; turn(); } }); else v.src = url;
    const turn = () => { if (dead) return; if (!v.isConnected) return stop(); if (seen && v.offsetParent && !resting()) v.play().catch(() => {}); else v.pause(); }, eye = new IntersectionObserver(l => { seen = l[l.length - 1].isIntersecting; turn(); }); eye.observe(v); const off = watch(turn);
    v.requestVideoFrameCallback(() => { if (!dead) first(); }); v.addEventListener('error', () => { if (!dead) { stop(); v.remove(); } }); turn();
    function stop() { if (dead) return; dead = true; eye.disconnect(); off(); v.pause(); v.removeAttribute('src'); v.load(); }
    return { stop, turn, redraw() {}, get playing() { return !dead && !v.paused; } };
  }
  // the window minimised, the player opened over the page, another page on top
  const ears = new Set(), tell = () => { for (const f of [...ears]) f(); }, watch = f => { ears.add(f); return () => ears.delete(f); };
  document.addEventListener('visibilitychange', tell); still.addEventListener?.('change', tell); new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['class'] }); const pl = $('#player'); if (pl) new MutationObserver(tell).observe(pl, { attributes: true, attributeFilter: ['class'] });

  // ---- Orbit's dots in two colours of their cover, thicker round the artist. Drawn once for each size
  async function inks(url) {
    const [, q] = sheet(16, 16), [c] = [q.canvas]; try { q.drawImage(await load(url), 0, 0, 16, 16); } catch { return { two: [[255, 98, 64], [243, 239, 230]], mood: null }; }
    const d = q.getImageData(0, 0, c.width, 16).data, l = []; let v = 0, s = 0; for (let i = 0; i < 256; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], m = Math.max(r, g, b), k = m - Math.min(r, g, b); v += m / 255 / 256; s += k / 255 / 256; const skin = r > g && g > b && k > 25 && k < 140 && (g - b) / k > .15 && (g - b) / k < .7; l.push([r, g, b, (k * 1.4 + m * .25) * (skin ? .45 : 1) /* skin says little about a cover */]); } l.sort((a, b) => b[3] - a[3]);
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), up = k => { const m = Math.max(k[0], k[1], k[2], 1), f = Math.min(3.4, 205 / m); return [k[0] * f | 0, k[1] * f | 0, k[2] * f | 0]; }; return { two: [up(l[0]), up(l.slice(0, 120).reduce((a, b) => (far(b, l[0]) > far(a, l[0]) ? b : a)))], mood: [v, s] };
  }
  function dots(cv, two, w, h) {
    const S = 6, K = Math.min(2, devicePixelRatio || 1), g = cv.getContext('2d'); cv.width = w * K; cv.height = h * K; g.scale(K, K);
    for (let y = 0, j = 0; y < h; y += S, j++) for (let x = 0, i = 0; x < w; x += S, i++) { const r = Math.hypot((x - w / 2) / (w * .5), (y - h * .45) / (h * .85)), a = clamp(1.25 - r, .1, 1) * (1 - Math.max(0, y / h - .72) * 2.2); if (a < B(i, j)) continue; g.globalAlpha = .28 + .5 * a; g.fillStyle = `rgb(${y / h * .8 + x / w * .4 > B(i + 1, j + 2) * 1.1 ? two[1] : two[0]})`; g.fillRect(x + 1.5, y + 1.5, 3, 3); }
  }
  const film16 = (w, h, tall) => Math.min(h - 50, w * (tall ? .64 : .5625));   // how far down a wide video goes: whole, as long as the window isn't very wide
  // over a video: Orbit's dots grow together towards the page below
  function veil(cv, w, h, tall) { const S = 4, V = film16(w, h, tall) / h, from = V * .7, full = V - .01, g = cv.getContext('2d'); cv.width = w; cv.height = h; g.fillStyle = '#0d0d0c'; for (let y = Math.floor(h * from / S) * S, j = 0; y < h; y += S, j++) for (let x = 0, i = 0; x < w; x += S, i++) if ((Math.max(0, y / h - from) / (full - from)) ** 1.3 > B(i, j)) g.fillRect(x, y, S, S); }
  const ground = t => { if (t.scene === 'wide') veil(t.dots, t.w, t.h, t.m?.band); else if (t.two) dots(t.dots, t.two, t.w, t.h); };
  // nobody to cut out: their photo as a print in Orbit's own dots, fading out at the edges. null for a photo of one colour
  function printed(im) {
    const w = 132, h = 110, [c, g] = sheet(w, h), iw = im.naturalWidth, ih = im.naturalHeight, k = Math.max(w / iw, h / ih); g.drawImage(im, (w - iw * k) / 2, (h - ih * k) * .3, iw * k, ih * k); const im2 = g.getImageData(0, 0, w, h), d = im2.data, v = []; for (let i = 0; i < w * h; i++) v.push((d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255);
    const s = [...v].sort((a, b) => a - b), a = s[s.length * .04 | 0], z = Math.max(a + .1, s[s.length * .96 | 0]); if (s[s.length - 1] - s[0] < .15) return null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, out = Math.hypot((x - w / 2) / (w / 2), (y - h * .5) / (h * .62)), l = clamp((v[i] - a) / (z - a), 0, 1) ** .85, th = B(x, y), on = l > th; d[i * 4] = on ? 243 : 13; d[i * 4 + 1] = on ? 239 : 13; d[i * 4 + 2] = on ? 230 : 12; d[i * 4 + 3] = Math.min(1, (1 - out) * 3.2) > th * .95 ? 255 : 0; } g.putImageData(im2, 0, 0); return c;
  }

  // ---- their name in a font and a look that suit them, chosen from the text about them, their kind of music, covers and years. Kept, so it never changes
  const LOOKS = 'orbit.desk.artistLooks'; try { localStorage.removeItem('orbit.desk.artistFonts'); } catch { /* the fonts of 5.11 and before */ }
  async function fontOf(a, mood) {
    let kept = {}; try { kept = JSON.parse(localStorage.getItem(LOOKS)) || {}; } catch { /* none yet */ } const A = window.ArtistLetters, had = A.find(kept[a.id]); if (had) return had;
    const M = window.OrbitMeta, said = window.ArtistPick.said(a.about), kind = said || (M && a.songs[0] ? await Promise.race([M.genre(a.songs[0]).catch(() => ''), new Promise(r => setTimeout(r, 500, ''))]) : ''), y = a.years.filter(x => x > 1900).sort((p, q) => p - q);
    const f = await A.choose({ name: a.name, bio: a.about, genres: kind ? [kind] : [], mood, year: y[y.length >> 1] }); if (kind && mood) { kept[a.id] = A.id(f); try { localStorage.setItem(LOOKS, JSON.stringify(kept)); } catch { /* full */ } } return f;
  }
  const square = (w, h) => Math.min(h, w * .56);   // how large a whole cover stands on the right
  // the colour behind the name on a picture, so that the letters get one that stands out
  function behind(t, b) { const im = $('img', t.man || t.back); if (t.scene !== 'wide' || !im?.naturalWidth) return null; try { const [, q] = sheet(8, 4), k = im.naturalWidth / t.w, up = t.m?.band ? .325 * t.w : 0; q.drawImage(im, b.x * k, (b.y + up) * k, b.w * k * .6, b.h * k, 0, 0, 8, 4); const d = q.getImageData(0, 0, 8, 4).data, c = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) c[i % 4] += d[i] / 32; return c; } catch { return null; } }
  async function letters(t, w, h) {
    if (!t.font || !t.a.name) return; const A = window.ArtistLetters, font = t.font, n = (t.turn = (t.turn || 0) + 1); await A.load(font, t.a.name); if (n !== t.turn) return; const deep = Math.round(h * (t.a.name.length > 7 ? .53 : .5)), low = Math.round(h * .2), S = square(w, h), short = !t.scene && [...t.a.name].length < 4;
    const b = t.scene === 'wide' ? { x: 20, y: h - 56 - low, w: w - 40, h: low } : t.scene === 'cover' ? { x: 20, y: 18, w: Math.max(80, Math.round(w - S - 40)), h: Math.max(90, h - 196) } : short ? { x: 20, y: 18, w: Math.round(w * .34), h: deep } : { x: 20, y: 18, w: w - 40, h: deep };   // a very short name stands beside them, or they would hide it
    const K = Math.min(2, devicePixelRatio || 1, Math.sqrt(2.6e5 / (b.w * b.h)));   // letters this large need no more dots, and it has to be quick
    t.name.width = Math.round(w * K); t.name.height = Math.round(h * K); A.draw(t.name.getContext('2d'), { name: t.a.name, font, ink: A.inks(t.two || [[255, 98, 64], [243, 239, 230]], behind(t, b)), x: b.x * K, y: b.y * K, w: b.w * K, h: b.h * K, dpr: K, align: t.scene || short ? 0 : 1, fill: !t.scene && !short });
  }

  // ---- the page
  const query = a => ({ id: a.id, name: a.name, art: a.art, more: [...new Set(a.songs.map(s => s.art).filter(Boolean))].slice(0, 5) }), ask = (kind, o) => (D?.artist ? D.artist(kind, o).catch(() => null) : Promise.resolve(null));
  function place(t) {
    if (!t.hero.isConnected) return; const w = t.hero.clientWidth, H = t.hero.clientHeight; if (!w || !H) return; t.back.style.height = `${H}px`;
    if (t.w !== w || t.h !== H) { t.w = w; t.h = H; ground(t); letters(t, w, H); } const m = t.m; if (!m) return;
    if (m.kind === 'ready') { const S = square(w, H); Object.assign(t.man.style, t.scene === 'cover' ? { left: `${w - S}px`, top: 0, width: `${S}px`, height: `${S}px` } : m.band ? { left: 0, top: `${-.325 * w}px`, width: `${w}px`, height: `${w}px` } : { left: 0, top: 0, width: `${w}px`, height: `${film16(w, H)}px` }); if (m.video && !t.film && !still.matches) { const v = $('video', t.man) || t.man.appendChild(document.createElement('video')); t.film = reel(v, `${m.src}.mp4?${m.at}`, () => t.man.classList.add('live'), m.live); } return; }
    const room = 12, avail = H - room, head = m.face * 1.35; let S = clamp(avail / (1 - m.top), .34 * avail / head, .58 * avail / head); if (m.cut) S = clamp(Math.max(S, H), H, Math.max(H, (H - 12) / m.chin));   // a head that the picture itself cuts off goes against the top edge
    const W = S * m.w / m.h, y = m.cut ? Math.max(H - S, -S * .03) : S * (1 - m.top) > avail ? room - S * m.top : H - S, x = w / 2 - m.cx * W; if (m.image) { const D = Math.min(H * 1.06, w * .62); Object.assign(t.man.style, { left: `${(w - D) / 2}px`, top: `${H * .2}px`, width: `${D}px`, height: `${D}px` }); return; } Object.assign(t.man.style, { left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${S}px` });
    if (m.video) { const cv = $('canvas', t.man), K = Math.min(m.h / S, devicePixelRatio || 1), cw = Math.round(W * K), ch = Math.round(S * K); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; t.film?.redraw(); } if (!t.film && !still.matches) t.film = film(cv, `${m.src}.mp4?${m.at}`, () => t.man.classList.add('live')); }
  }
  async function show(t, m) {
    const man = document.createElement('div'); man.className = `as-man ${m.kind}`; if (m.canvas) { man.classList.add('dots'); man.append(m.canvas); } else if (m.image) man.append(m.image); else if (m.bare) { const im = new Image(); im.alt = ''; man.append(im); ask('ready', { ...query(t.a), still: true }).then(r => { if (r) im.src = `${r.src}.webp?${r.at}`; }); } else { const im = new Image(); im.alt = ''; im.src = `${m.src}.webp?${m.at}`; try { await im.decode(); } catch { return false; } man.append(im); if (m.video && m.kind !== 'ready') man.append(document.createElement('canvas')); }
    if (!t.hero.isConnected) return true; t.m = m; t.man = man; t.back.append(man); const scene = m.kind !== 'ready' ? '' : m.wide || m.band ? 'wide' : 'cover'; if (scene !== (t.scene || '')) { t.scene = scene; t.back.classList.toggle('scene', !!scene); t.back.classList.toggle('cover', scene === 'cover'); t.hero.classList.toggle('as-scene', scene === 'wide'); t.hero.classList.toggle('as-cover', scene === 'cover'); t.hero.classList.toggle('as-band', !!m.band); if (t.w) { ground(t); letters(t, t.w, t.h); } } place(t); const rest = () => { if (!man.isConnected) return off(); man.classList.toggle('rest', resting()); }, off = watch(rest); rest(); return true;
  }
  // nobody to cut out: the cover of their most played song as a record, turning
  async function disc(t) { const u = t.a.songs[0]?.art; if (!u) return false; const im = new Image(); im.alt = ''; im.src = u.replace(/=w\d+-h\d+/, '=w544-h544'); try { await im.decode(); } catch { return false; } return show(t, { kind: 'disc', image: im, w: 100, h: 100, top: 0, chin: .5, cx: .5, face: .3, cut: false }); }
  const print = async t => { if (await disc(t)) return; for (const u of [t.a.art, t.a.songs[0]?.art]) { const c = u && await load(u).then(printed).catch(() => null); if (c) return show(t, { kind: 'print', canvas: c, w: c.width, h: c.height, top: .04, chin: .58, cx: .5, face: .42, cut: false }); } };
  /** Their own picture in the place of the record: it fades in over it, and the record goes. */
  async function swap(t, m) {
    const old = t.man, film = t.film; t.film = null; if (!await show(t, m)) { t.film = film; return false; } if (!old || old === t.man) return true; film?.stop(); t.man.classList.add('over'); old.classList.add('gone'); setTimeout(() => old.remove(), 900); return true;
  }
  // what the top of a page looked like: name, colours and font, so that it is there before the page's own answer comes
  const TOPS = 'orbit.desk.artistTops', tops = () => { try { return JSON.parse(localStorage.getItem(TOPS)) || {}; } catch { return {}; } };
  const remember = (id, o) => { const all = tops(); delete all[id]; all[id] = o; const k = Object.keys(all); for (const x of k.slice(0, Math.max(0, k.length - 200))) delete all[x]; try { localStorage.setItem(TOPS, JSON.stringify(all)); } catch { /* full */ } };
  function follow(t) {
    t.size?.disconnect(); const size = t.size = new ResizeObserver(() => { if (t.size !== size) return; if (!t.hero.isConnected) { size.disconnect(); t.film?.stop(); return; } if (t.next && !t.hero.clientWidth) { const m = t.next; t.next = null; swap(t, m).then(() => t.play?.()); } cancelAnimationFrame(t.raf); t.raf = requestAnimationFrame(() => place(t)); }); size.observe(t.hero);
  }
  function top(hero, body, a) {
    const back = document.createElement('div'); back.className = 'as-back'; back.setAttribute('aria-hidden', 'true'); back.innerHTML = '<canvas class="as-dots"></canvas><canvas class="as-name"></canvas>'; body.prepend(back); hero.classList.add('as-on');
    const t = { a, hero, back, dots: $('.as-dots', back), name: $('.as-name', back) }; follow(t); hero.orbitStage = t; return t;
  }
  function paint(t, two, font) { t.two = two; t.font = font; if (t.w) { ground(t); letters(t, t.w, t.h); } }
  /** While the page is still being asked for: their picture, and their name when it was here before. The page then takes it over as it is. */
  async function early(body, id) {
    const had = tops()[id], found = await ask('kept', { id }), kept = found?.unsure ? null : found; if (!(kept || had) || !body.isConnected || $('.ax-hero', body)) return; const A = window.ArtistLetters, hero = document.createElement('div');
    hero.className = 'ax-hero pg-done'; body.classList.add('pg', 'pg-artist'); body.prepend(hero); const t = body.orbitEarly = top(hero, body, { id, name: had?.n || kept?.name || '' }); const f = A.find(had?.f); if (f) paint(t, had.two, f); if (kept) t.first = show(t, kept);
  }
  // the pointer rests on an artist, or presses: Apple is asked then already, one at a time. Only the still, the video waits for the page
  const LINK = '[data-artist-id],[data-go="artist"][data-arg]', hinted = new Set(); let rest = 0, hinting = false;
  function hint(el) {
    const d = el.dataset, id = d.artistId || d.arg, name = String(d.pic || (d.artistId ? el : $('b,.ct,.an', el) || {}).textContent || '').trim(); if (!id || !name || hinting || hinted.has(id) || still.matches) return;
    hinting = true; hinted.add(id); ask('ready', { id, name, hint: true }).finally(() => { hinting = false; });
  }
  document.addEventListener('pointerover', e => { clearTimeout(rest); const el = e.target.closest?.(LINK); if (el) rest = setTimeout(hint, 150, el); }, { passive: true }); document.addEventListener('pointerdown', e => { const el = e.target.closest?.(LINK); if (el) hint(el); }, { passive: true, capture: true });
  function build(hero) {
    const a = hero.orbitArtist, body = hero.closest('.body'); if (!a?.name || !body) return; let t = body.orbitEarly; body.orbitEarly = null;
    if (t && t.a.id === a.id) { const same = t.a.name === a.name; t.a = a; t.hero = hero; body.prepend(t.back); hero.classList.add('as-on'); hero.classList.toggle('as-scene', t.scene === 'wide'); hero.classList.toggle('as-cover', t.scene === 'cover'); hero.classList.toggle('as-band', !!t.m?.band); hero.orbitStage = t; follow(t); if (!same) t.font = null; } else t = top(hero, body, a);
    (async () => {
      const had = tops()[a.id], A = window.ArtistLetters, f = A.find(had?.f); if (!t.font && f && had.n === a.name) paint(t, had.two, f); if (t.font) return;
      const k = await inks(a.songs[0]?.art || a.art); t.two = k.two; if (t.w) ground(t); t.font = await fontOf(a, k.mood); if (t.w) letters(t, t.w, t.h); if (k.mood) remember(a.id, { n: a.name, two: k.two, f: A.id(t.font) });
    })();
    t.done = (async () => {
      const q = query(a), clipLater = async () => { if (still.matches) return; const c = await ask('clip', q); if (!c?.video || !hero.isConnected) return; if (!hero.clientWidth || !t.m || t.m.kind === 'disc' || t.m.kind === 'print') await swap(t, c); else t.next = c; };
      const play = async () => { if (still.matches || t.m.video) return; const c = await ask('moving', q); if (c?.video && hero.isConnected && t.m.kind === 'ready') { t.m.video = true; t.m.live = c.live; place(t); } }; t.play = play;
      let kept = t.first && await t.first ? t.m : await ask('kept', q), came = false; if (kept?.kind === 'ready' && (t.m === kept || await show(t, kept))) { play(); return; }
      // what Apple has comes first. Until it answers their name stands there alone, then a kept photo or a cover, turning
      if (!kept || kept.unsure) {
        const look = ask('ready', q).then(m => { came = true; return m; }), now = await Promise.race([look, new Promise(r => setTimeout(r, 2500, null))]); if (!hero.isConnected) return; if (now && await show(t, now)) { play(); return; }
        if (!came) { if (!kept || !await show(t, kept)) await print(t); const late = await look; if (!hero.isConnected) return; if (late) { if (kept && t.m === kept) t.next = late; else if (await swap(t, late)) play(); return; } if (kept && t.m === kept) { if (!kept.video) clipLater(); return; } }
      }
      if (kept && (t.m === kept || await show(t, kept))) { if (!kept.video) clipLater(); return; }
      // a cover of theirs turns there until their picture is ready, which then takes its place, also when the page is still there behind another one.
      // A picture of them never changes into another while it can be seen: a clip then waits until it can't
      const going = ask('photo', q), m = await Promise.race([going, new Promise(r => setTimeout(r, 1500, null))]); if (!hero.isConnected) return;
      if (!(m && await (t.man ? swap(t, m) : show(t, m)))) { if (!t.man) await print(t); const late = m ? null : await going; if (late && hero.isConnected) await swap(t, late); } if (hero.isConnected) clipLater();
    })();
  }
  const dress = () => document.querySelectorAll('.ax-hero.pg-done:not(.as-on)').forEach(h => { try { build(h); } catch (e) { console.error('artist', e); } });
  new MutationObserver(dress).observe($('#app') || document.body, { childList: true, subtree: true }); dress();

  // ---- the artists you play most are ready before you open them. First what Apple has, which is only fetched, so also on battery. Then, for those it
  // has nothing for, everybody's photo when plugged in, and the clips, which wait for a good moment of their own (artists.js), never while a song is
  // being fetched, and with rests in between. What is there already is skipped
  async function ahead(rest = 15000) {
    if (!D?.artist || still.matches) return; const MANY = 40, MADE = 24, wait = ms => new Promise(r => setTimeout(r, ms)), call = (n, ...x) => window.orbitLocal.call(n, x).catch(() => null), power = await navigator.getBattery?.().catch(() => null), song = () => { try { return P.loading; } catch { return false; } }, left = [], know = new Map();
    const st = await call('stats', null), l = [...(st?.topArtists || []), ...(await call('libraryArtists') || [])].filter((x, i, all) => x?.id && all.findIndex(y => y?.id === x.id) === i).slice(0, MANY); for (const x of l) if (x.name) { while (song() || !navigator.onLine) await wait(5000); const had = await ask('kept', { id: x.id }); if (had?.kind === 'ready' && had.video) continue; if (await ask('ready', { id: x.id, name: x.name })) await ask('moving', { id: x.id }); await wait(Math.min(rest, 3000)); }
    for (const x of l.slice(0, MADE)) if ((await ask('kept', { id: x.id }))?.kind !== 'ready') if (!await ask('have', { id: x.id })) left.push(x);
    for (const kind of ['photo', 'clip']) for (const x of kind === 'photo' ? left : left.reverse()) {
      while (song() || !navigator.onLine) await wait(15000); if (kind === 'photo' && power && !power.charging) break; if (!know.has(x.id)) { const a = await call('artist', x.id); know.set(x.id, a?.name ? query({ id: x.id, name: a.name, art: a.art || '', songs: a.songs || [] }) : null); }
      const q = know.get(x.id); if (!q) continue; if (kind === 'photo') await ask(kind, { ...q, ahead: true }); else ask(kind, q); await wait(Math.min(rest, 6000));
    }
  }
  setTimeout(() => ahead().catch(() => {}), 60000);
  return { ahead, early };
})();
