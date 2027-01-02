'use strict';
// The top of an artist page, "Poster": the artist cut out and moving, in front of their own name in letters that suit them (artist-letters.js), on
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
  // the window minimised, the player opened over the page, another page on top
  const ears = new Set(), tell = () => { for (const f of [...ears]) f(); }, watch = f => { ears.add(f); return () => ears.delete(f); };
  document.addEventListener('visibilitychange', tell); still.addEventListener?.('change', tell); new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['class'] }); const pl = $('#player'); if (pl) new MutationObserver(tell).observe(pl, { attributes: true, attributeFilter: ['class'] });

  // ---- Orbit's dots in two colours of their cover, thicker round the artist. Drawn once for each size
  async function inks(url) {
    const [, q] = sheet(16, 16), [c] = [q.canvas]; try { q.drawImage(await load(url), 0, 0, 16, 16); } catch { return { two: [[255, 98, 64], [243, 239, 230]], mood: null }; }
    const d = q.getImageData(0, 0, c.width, 16).data, l = []; let v = 0, s = 0; for (let i = 0; i < 256; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], m = Math.max(r, g, b), k = m - Math.min(r, g, b); v += m / 255 / 256; s += k / 255 / 256; l.push([r, g, b, k * 1.4 + m * .25]); } l.sort((a, b) => b[3] - a[3]);
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), up = k => { const m = Math.max(k[0], k[1], k[2], 1), f = Math.min(3.4, 205 / m); return [k[0] * f | 0, k[1] * f | 0, k[2] * f | 0]; }; return { two: [up(l[0]), up(l.slice(0, 120).reduce((a, b) => (far(b, l[0]) > far(a, l[0]) ? b : a)))], mood: [v, s] };
  }
  function dots(cv, two, w, h) {
    const S = 6, K = Math.min(2, devicePixelRatio || 1), g = cv.getContext('2d'); cv.width = w * K; cv.height = h * K; g.scale(K, K);
    for (let y = 0, j = 0; y < h; y += S, j++) for (let x = 0, i = 0; x < w; x += S, i++) { const r = Math.hypot((x - w / 2) / (w * .5), (y - h * .45) / (h * .85)), a = clamp(1.25 - r, .1, 1) * (1 - Math.max(0, y / h - .72) * 2.2); if (a < B(i, j)) continue; g.globalAlpha = .28 + .5 * a; g.fillStyle = `rgb(${y / h * .8 + x / w * .4 > B(i + 1, j + 2) * 1.1 ? two[1] : two[0]})`; g.fillRect(x + 1.5, y + 1.5, 3, 3); }
  }
  // nobody to cut out: their photo as a print in Orbit's own dots, fading out at the edges. null for a photo of one colour
  function printed(im) {
    const w = 132, h = 110, [c, g] = sheet(w, h), iw = im.naturalWidth, ih = im.naturalHeight, k = Math.max(w / iw, h / ih); g.drawImage(im, (w - iw * k) / 2, (h - ih * k) * .3, iw * k, ih * k); const im2 = g.getImageData(0, 0, w, h), d = im2.data, v = []; for (let i = 0; i < w * h; i++) v.push((d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255);
    const s = [...v].sort((a, b) => a - b), a = s[s.length * .04 | 0], z = Math.max(a + .1, s[s.length * .96 | 0]); if (s[s.length - 1] - s[0] < .15) return null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, out = Math.hypot((x - w / 2) / (w / 2), (y - h * .5) / (h * .62)), l = clamp((v[i] - a) / (z - a), 0, 1) ** .85, th = B(x, y), on = l > th; d[i * 4] = on ? 243 : 13; d[i * 4 + 1] = on ? 239 : 13; d[i * 4 + 2] = on ? 230 : 12; d[i * 4 + 3] = Math.min(1, (1 - out) * 3.2) > th * .95 ? 255 : 0; } g.putImageData(im2, 0, 0); return c;
  }

  // ---- their name in a font that suits them: by hand for some, else by the kind of music, their covers and their years. Kept, so it never changes
  async function fontOf(a, mood) {
    let kept = {}; try { kept = JSON.parse(localStorage.getItem('orbit.desk.artistFonts')) || {}; } catch { /* none yet */ } const A = window.ArtistLetters, name = a.name; if (A.F[kept[a.id]]) return A.F[kept[a.id]];
    const byHand = A.HAND[name.toLowerCase()], M = window.OrbitMeta, kind = byHand || !M || !a.songs[0] ? '' : await Promise.race([M.genre(a.songs[0]).catch(() => ''), new Promise(r => setTimeout(r, 1200, ''))]), y = a.years.filter(x => x > 1900).sort((p, q) => p - q), used = {}; for (const k of Object.values(kept)) used[k] = (used[k] || 0) + 1;
    const f = A.pick(name, kind, [...(mood || [.5, .5]), y[y.length >> 1] || 2012], used); if (kind || byHand) { kept[a.id] = f.k; try { localStorage.setItem('orbit.desk.artistFonts', JSON.stringify(kept)); } catch { /* full */ } } return f;
  }
  async function letters(t, w, h) {
    if (!t.font) return; const font = [...t.font], n = (t.turn = (t.turn || 0) + 1); font[2] = 12; const o = { name: t.a.name, font }; await window.ArtistLetters.ready(o); if (n !== t.turn) return; const [c, g] = sheet(w * 2, h * 2);
    window.ArtistLetters.draw(g, { ...o, x: 20, y: 18, w: w - 40, h: Math.round(h * (t.a.name.length > 7 ? .53 : .5)), side: 0 }); t.name.width = c.width; t.name.height = c.height; t.name.getContext('2d').drawImage(c, 0, 0);
  }

  // ---- the page
  const query = a => ({ id: a.id, name: a.name, art: a.art, more: [...new Set(a.songs.map(s => s.art).filter(Boolean))].slice(0, 5) }), ask = (kind, o) => (D?.artist ? D.artist(kind, o).catch(() => null) : Promise.resolve(null));
  function place(t) {
    if (!t.hero.isConnected) return; const w = t.hero.clientWidth, H = t.hero.clientHeight; if (!w || !H) return; t.back.style.height = `${H}px`;
    if (t.w !== w || t.h !== H) { t.w = w; t.h = H; if (t.two) dots(t.dots, t.two, w, H); letters(t, w, H); } const m = t.m; if (!m) return;
    const room = 12, avail = H - room, head = m.face * 1.35; let S = clamp(avail / (1 - m.top), .34 * avail / head, .58 * avail / head); if (m.cut) S = clamp(Math.max(S, H), H, Math.max(H, (H - 12) / m.chin));   // a head that the picture itself cuts off goes against the top edge
    const W = S * m.w / m.h, y = m.cut ? Math.max(H - S, -S * .03) : S * (1 - m.top) > avail ? room - S * m.top : H - S, x = w / 2 - m.cx * W; if (m.image) { const D = Math.min(H * 1.06, w * .62); Object.assign(t.man.style, { left: `${(w - D) / 2}px`, top: `${H * .2}px`, width: `${D}px`, height: `${D}px` }); return; } Object.assign(t.man.style, { left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${S}px` });
    if (m.video) { const cv = $('canvas', t.man), K = Math.min(m.h / S, devicePixelRatio || 1), cw = Math.round(W * K), ch = Math.round(S * K); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; t.film?.redraw(); } if (!t.film && !still.matches) t.film = film(cv, `${m.src}.mp4?${m.at}`, () => t.man.classList.add('live')); }
  }
  async function show(t, m) {
    const man = document.createElement('div'); man.className = `as-man ${m.kind}`; if (m.canvas) { man.classList.add('dots'); man.append(m.canvas); } else if (m.image) man.append(m.image); else { const im = new Image(); im.alt = ''; im.src = `${m.src}.webp?${m.at}`; try { await im.decode(); } catch { return false; } man.append(im); if (m.video) man.append(document.createElement('canvas')); }
    if (!t.hero.isConnected) return true; t.m = m; t.man = man; t.back.append(man); place(t); const rest = () => { if (!man.isConnected) return off(); man.classList.toggle('rest', resting()); }, off = watch(rest); rest(); return true;
  }
  // nobody to cut out: the cover of their most played song as a record, turning
  async function disc(t) { const u = t.a.songs[0]?.art; if (!u) return false; const im = new Image(); im.alt = ''; im.src = u.replace(/=w\d+-h\d+/, '=w544-h544'); try { await im.decode(); } catch { return false; } return show(t, { kind: 'disc', image: im, w: 100, h: 100, top: 0, chin: .5, cx: .5, face: .3, cut: false }); }
  const print = async t => { if (await disc(t)) return; for (const u of [t.a.art, t.a.songs[0]?.art]) { const c = u && await load(u).then(printed).catch(() => null); if (c) return show(t, { kind: 'print', canvas: c, w: c.width, h: c.height, top: .04, chin: .58, cx: .5, face: .42, cut: false }); } };
  /** Their own picture in the place of the record: it fades in over it, and the record goes. */
  async function swap(t, m) {
    const old = t.man, film = t.film; t.film = null; if (!await show(t, m)) { t.film = film; return false; } if (!old || old === t.man) return true; film?.stop(); t.man.classList.add('over'); old.classList.add('gone'); setTimeout(() => old.remove(), 900); return true;
  }
  function build(hero) {
    const a = hero.orbitArtist, body = hero.closest('.body'); if (!a?.name || !body) return; const back = document.createElement('div'); back.className = 'as-back'; back.setAttribute('aria-hidden', 'true'); back.innerHTML = '<canvas class="as-dots"></canvas><canvas class="as-name"></canvas>'; body.prepend(back); hero.classList.add('as-on');
    const t = { a, hero, back, dots: $('.as-dots', back), name: $('.as-name', back) }, size = new ResizeObserver(() => { if (!hero.isConnected) { size.disconnect(); t.film?.stop(); return; } if (t.next && !hero.clientWidth) { const m = t.next; t.next = null; swap(t, m); } cancelAnimationFrame(t.raf); t.raf = requestAnimationFrame(() => place(t)); }); size.observe(hero); hero.orbitStage = t;
    (async () => { const k = await inks(a.songs[0]?.art || a.art); t.two = k.two; if (t.w) dots(t.dots, t.two, t.w, t.h); t.font = await fontOf(a, k.mood); if (t.w) letters(t, t.w, t.h); })();
    t.done = (async () => {
      const q = query(a), kept = await ask('kept', q); if (kept && await show(t, kept)) { if (!kept.video && !still.matches) { const clip = await ask('clip', q); if (clip?.video && hero.isConnected) { if (hero.clientWidth) t.next = clip; else await swap(t, clip); } } return; }
      // never a wait without an end: after nine seconds a cover of theirs turns there. Their picture takes its place the moment it is ready, also when the
      // page is still there behind another one. A picture of them never changes into another while it can be seen: a clip then waits until it can't
      const going = ask('photo', q), m = await Promise.race([going, new Promise(r => setTimeout(r, 9000, null))]); if (!hero.isConnected) return; let theirs = !!m && await show(t, m); if (!theirs) { await print(t); const late = m ? null : await going; if (late && hero.isConnected) theirs = await swap(t, late); }
      if (still.matches || !hero.isConnected) return; const clip = await ask('clip', q); if (!clip?.video || !hero.isConnected) return; if (!theirs || !hero.clientWidth) await swap(t, clip); else t.next = clip;
    })();
  }
  const dress = () => document.querySelectorAll('.ax-hero.pg-done:not(.as-on)').forEach(h => { try { build(h); } catch (e) { console.error('artist', e); } });
  new MutationObserver(dress).observe($('#app') || document.body, { childList: true, subtree: true }); dress();

  // ---- the artists you play most are ready before you open them: everybody's photo first, then the clips. Only plugged in, never while a song is
  // being fetched, and with long rests in between. What is there already is skipped
  async function ahead(rest = 45000) {
    if (!D?.artist || still.matches) return; const wait = ms => new Promise(r => setTimeout(r, ms)), call = (n, ...x) => window.orbitLocal.call(n, x).catch(() => null), power = await navigator.getBattery?.().catch(() => null), song = () => { try { return P.loading; } catch { return false; } }, left = [], know = new Map();
    const st = await call('stats', null), l = [...(st?.topArtists || []), ...(await call('libraryArtists') || [])].filter((x, i, all) => x?.id && all.findIndex(y => y?.id === x.id) === i).slice(0, 24); for (const x of l) if (!await ask('have', { id: x.id })) left.push(x);
    for (const kind of ['photo', 'clip']) for (const x of left) {
      while (song() || (power && !power.charging) || !navigator.onLine) await wait(15000); if (!know.has(x.id)) { const a = await call('artist', x.id); know.set(x.id, a?.name ? query({ id: x.id, name: a.name, art: a.art || '', songs: a.songs || [] }) : null); }
      const q = know.get(x.id); if (!q) continue; await ask(kind, { ...q, ahead: true }); await wait(kind === 'photo' ? Math.min(rest, 6000) : rest);
    }
  }
  setTimeout(() => ahead().catch(() => {}), 60000);
  return { ahead };
})();
