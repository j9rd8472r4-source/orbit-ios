'use strict';
// Orbit for iPhone, the top of an artist page: a moving picture of the artist from edge to edge, and their name in giant letters that suit
// their music (artist-letters.js) over the lower part, right above the play bar. The bar plays their most popular song, or shows the one that is on.
// Most artists have a looping video at Apple Music, or an album with a moving cover, looked up live (ArtistLoop.swift). The first seconds of it, the
// opener, are kept on the phone and are in the page before its other answers are (early, warm); the sharp stream takes over where the opener ends.
// An album cover has lettering and a face of its own: it stands whole in the middle, the name under it.
// For the others: the name is there at once; then the artist comes in: a looping clip from their music video or their photo, cut out
// by the phone itself (each picture has its outline under it at half size, white = artist), in front of Orbit's dots. A photo moves too: it
// sways a little, nearer parts more, against the background. Nobody to cut out: their cover as a turning disc. The plain photo never
// shows, and one picture never turns into another while you look. Holding the picture brings the next pose, and it is remembered.
// The picture stops while the player is open, the page is scrolled past, or the app is off screen.
window.ArtistTop = (() => {
  const $ = (s, e) => e.querySelector(s), NATIVE = () => !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit) || !!window.orbitArtistTest;
  const VS = 'attribute vec2 p;uniform vec4 box;uniform vec2 R;varying vec2 c;varying vec2 q;void main(){q=p;c=box.xy+p*box.zw;gl_Position=vec4(c.x/R.x*2.-1.,1.-c.y/R.y*2.,0,1);}';
  const FS = `precision highp float;varying vec2 c;uniform vec2 R;uniform sampler2D vid,bg,dep;uniform vec4 at;uniform float mode,ph,full,layer,in1,fadeY,beat;uniform vec3 tint;
const vec3 INK=vec3(.051,.051,.047);
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);} float b8(vec2 a){return b2(.25*a)*.0625+b2(.5*a)*.25+b2(a);}
vec2 sway(vec2 u){float s=1.+.009*(1.-cos(ph)),d=texture2D(dep,clamp(u,0.,1.)).r;return vec2((u.x-.5)/s+.5-sin(ph)*(9.+17.*d)/1280.,(u.y-1.)/s+1.+(sin(2.*ph)*3.+2.5*(1.-cos(ph))*d)/960.);}
vec2 turn(vec2 u){u-=.5;float s=sin(ph),q=cos(ph);return vec2(u.x*q+u.y*s,u.y*q-u.x*s)+.5;}
vec3 back(vec2 k){return texture2D(bg,clamp(mode>1.5?k/R:((k-at.xy)/at.zw-.5)/1.05+.5+vec2(sin(ph)*14./1280.,0.),.004,.996)).rgb;}
vec3 pic(vec2 k){vec2 u=(k-at.xy)/at.zw;if(mode>1.5)return texture2D(vid,turn(u)).rgb;if(mode>.5)u=sway(u);u=clamp(u,.002,.998);return texture2D(vid,vec2(u.x,u.y*full)).rgb;}
float who(vec2 k){vec2 u=(k-at.xy)/at.zw;if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return 0.;
 if(mode>1.5)return 1.-smoothstep(.49,.5,length(u-.5));if(mode>.5)u=sway(u);
 return smoothstep(.3,.8,texture2D(vid,vec2(clamp(u.x,.004,.996)*.5,full+clamp(u.y,.004,.996)*(1.-full))).g);}
void main(){vec2 cell=floor(c/3.),mid=(cell+.5)*3.;float th=b8(cell),gone=clamp((c.y-fadeY)/(R.y-fadeY)*1.7,0.,1.);bool out1=gone>th+.01;
 vec2 k=c;if(in1<1.){float big=mix(26.,4.,in1);vec2 g=floor(c/big);if(b8(g)>in1*1.25-.2)k=(g+.5)*big;}
 if(layer>.5){float a=who(k);if(out1)a=0.;gl_FragColor=vec4(pic(k)*a,a);return;}
 if(mode>2.5){gl_FragColor=out1?vec4(INK,1.):vec4(0.);return;}
 float L=dot(mode>.5?back(mid):pic(mid),vec3(.3,.59,.11)),v=pow(L,1.15)*(.75+.35*beat);vec3 o=v*.5>th*.95+.04?mix(INK,tint,.66):INK;
 if(out1)o=INK;gl_FragColor=vec4(o,1.);}`;
  // soft numbers from an outline (w x h, 0 to 1): how far inside the artist each spot is
  const soft = (a, w, h, r) => { for (let n = 0; n < 6; n++) { const b = new Float32Array(a.length), [dx, dy] = n % 2 ? [0, 1] : [1, 0]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) s += a[Math.min(h - 1, Math.max(0, y + k * dy)) * w + Math.min(w - 1, Math.max(0, x + k * dx))]; b[y * w + x] = s / (2 * r + 1); } a = b; } return a; };
  const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
  // from a cut-out photo: what is near (for the sway), and the background with the artist painted out of it
  function parts(b) {
    const w = 80, h = 60, [mc, mg] = sheet(w, h); mg.drawImage(b, 0, b.height * 2 / 3, b.width / 2, b.height / 3, 0, 0, w, h); const im = mg.getImageData(0, 0, w, h), on = new Float32Array(w * h); for (let i = 0; i < on.length; i++) on[i] = im.data[i * 4 + 1] / 255;
    const deep = soft(on, w, h, 3), near = soft(on, w, h, 1); for (let i = 0; i < on.length; i++) { const v = 255 * Math.max(0, (deep[i] - .35) / .65) ** .6; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } mg.putImageData(im, 0, 0);
    const [hc, hg] = sheet(w, h), hole = hg.createImageData(w, h); for (let i = 0; i < on.length; i++) hole.data[i * 4 + 3] = near[i] > .04 ? 255 : 0; hg.putImageData(hole, 0, 0);
    const [bc, bg] = sheet(240, 180); bg.drawImage(b, 0, 0, b.width, b.height * 2 / 3, 0, 0, 240, 180); bg.globalCompositeOperation = 'destination-out'; bg.drawImage(hc, 0, 0, 240, 180); bg.globalCompositeOperation = 'destination-over';
    for (let k = 2; k <= 128; k *= 2) { const [s, g] = sheet(Math.max(2, 240 / k | 0), Math.max(2, 180 / k | 0)); g.drawImage(bc, 0, 0, s.width, s.height); for (let n = 0; n < 3; n++) bg.drawImage(s, 0, 0, 240, 180); }
    return { near: mc, back: bc };
  }
  // a cover's strongest colour, lifted so it always shows on black
  const hue = im => { try { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data, sum = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), w = (hi - Math.min(d[i], d[i + 1], d[i + 2])) ** 2 + 1; n += w; for (let k = 0; k < 3; k++) sum[k] += d[i + k] * w; } const a = sum.map(x => x / n), hi = Math.max(...a), lo = Math.min(...a) * .8; return a.map(x => .12 + .88 * (x - lo) / Math.max(1, hi - lo)); } catch { return null; } };
  const wait = ms => new Promise(r => setTimeout(r, ms, null)), satOf = () => { const s = document.createElement('div'); s.style.cssText = 'position:absolute;visibility:hidden;height:var(--sat)'; document.body.append(s); const h = s.offsetHeight; s.remove(); return h; };
  // where things are in a top W wide and H high: a whole cover between the two buttons, the name under it; else the name at the foot of the picture
  const coverAt = (W, H, sat) => { const s = Math.min(W - 92, H - sat - 122); return { s, x: (W - s) / 2, y: sat }; };
  const nameAt = (W, H, sat, cover) => { if (!cover) return { x: 14, y: H - 126, w: W - 28, h: 108 }; const c = coverAt(W, H, sat); return { x: 16, y: c.y + c.s + 8, w: W - 32, h: H - c.y - c.s - 26 }; };
  // the colour behind the name on a picture; null when the picture may not be read
  const under = (im, b, W) => { try { const [, q] = sheet(8, 4), k = im.naturalWidth / W; q.drawImage(im, b.x * k, b.y * k, b.w * k, b.h * k, 0, 0, 8, 4); const d = q.getImageData(0, 0, 8, 4).data, c = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) c[i % 4] += d[i] / 32; return c; } catch { return null; } };
  /** Their name on a sheet of its own over the picture, as sharp as the screen. film: what it stands on. */
  async function word(box, name, font, two, film, sat, still = () => true) {
    await ArtistLetters.load(font, name); if (!still() || !box.isConnected) return; const W = box.clientWidth, H = box.clientHeight, b = nameAt(W, H, sat, film && film.cover), K = Math.min(3, devicePixelRatio || 1, Math.sqrt(2.6e5 / (b.w * b.h))), [c, g] = sheet(W * K, H * K);
    ArtistLetters.draw(g, { name, font, ink: ArtistLetters.inks(two, film && !film.cover ? under(film.im, b, W) : null), x: b.x * K, y: b.y * K, w: b.w * K, h: b.h * K, dpr: K, align: 1 });
    c.className = 'atop-word'; const old = $('.atop-word', box); if (old) old.remove(); box.append(c);
  }

  // ---- Apple's video. r: still, video, small, list, cover, and from the phone: pic (its first picture) and clip (its first seconds)
  const videos = (r, cell) => [...new Set([cell ? r.small : r.video, r.list].filter(Boolean))];
  /** In the page, resting, at its first picture. null when that doesn't come. */
  async function film(box, r, sat, cell, still = () => true) {
    const calm = window.OrbitStill.matches, im = r.im && !r.im.parentNode ? r.im : new Image(); if (im !== r.im) { im.alt = ''; im.src = r.pic ? r.at : r.still; } if (!im.complete || !im.naturalWidth) try { await im.decode(); } catch { return null; } if (!still()) return null;
    const b = document.createElement('div'), W = box.clientWidth, H = box.clientHeight, s = { box: b, im, v: null, on: false, over: false, cover: !!r.cover }; b.className = `atop-film${r.cover ? ' cover' : ''}${r.pic ? ' now' : ''}`;
    // what a pull past the top shows for the moment before the picture has stretched: the same picture, upside down
    const [roof, rg] = sheet(60, 60); rg.translate(0, 60); rg.scale(1, -1); rg.drawImage(im, 0, 0, im.naturalWidth, im.naturalHeight, 0, 0, 60, 60); roof.className = 'atop-roof'; if (!r.cover) b.append(roof);
    if (r.cover) { const c = coverAt(W, H, sat), [back, g] = sheet(40, 40); g.drawImage(im, 0, 0, 40, 40); back.className = 'atop-back'; b.append(back); b.style.setProperty('--at', `${c.y}px auto auto ${c.x}px`); b.style.setProperty('--s', `${c.s}px`); }
    b.append(im); box.prepend(b);
    const video = u => { const v = document.createElement('video'); v.muted = v.defaultMuted = v.playsInline = true; for (const a of ['muted', 'playsinline', 'disablepictureinpicture', 'disableremoteplayback']) v.setAttribute(a, ''); v.preload = 'auto'; v.src = u; b.append(v); return v; };
    const gone = v => { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }, drift = () => { b.classList.remove('live'); b.classList.add('drift'); }, seen = v => new Promise(ok => { const go = () => { v.removeEventListener('timeupdate', on); ok(true); }, on = () => { if (v.currentTime > 0) go(); }; if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(go); v.addEventListener('timeupdate', on); });
    const take = async v => { await seen(v); if (s.over) return; v.classList.add('on'); b.classList.remove('drift'); b.classList.add('live'); };
    s.play = on => { if (s.on === on) return; s.on = on; const v = s.v; if (!v) return; if (!on) return v.pause(); const p = v.play(); if (p) p.catch(() => { if (s.v === v && s.on) { s.on = false; drift(); } }); };   // Low Power Mode plays nothing by itself: then the picture moves a little
    s.end = () => { if (s.over) return; s.over = true; for (const v of b.querySelectorAll('video')) gone(v); if (s.url) URL.revokeObjectURL(s.url); b.remove(); };
    if (calm) return s; const from = videos(r, cell);
    const stream = () => { const u = from.shift(); if (s.over) return; if (!u) { s.v = null; return drift(); } const v = s.v = video(u), on = s.on; v.loop = true; v.addEventListener('error', () => { console.warn(`artist video: ${v.error ? v.error.code : ''}`); if (s.v === v) { gone(v); stream(); } }); take(v); s.on = false; s.play(on); };   // the whole list of streams when the one chosen won't play
    if (!r.clip) { stream(); return s; }
    const a = s.v = video(s.url = URL.createObjectURL(r.clip)); a.loop = true; let bad = false; a.addEventListener('error', () => { if (s.v === a) { bad = true; gone(a); stream(); } }); take(a);
    // the sharp one gets ready out of sight, and starts on the picture where the opener ends
    (async () => {
      const until = async (f, ms) => { const t = performance.now(); while (!f()) { if (s.over || bad) return false; if (performance.now() - t > ms) return false; await wait(60); } return true; }, blinks = f => new Promise(ok => { const k = () => (s.over || f() ? ok() : requestAnimationFrame(k)); k(); });
      if (!await until(() => s.on && b.classList.contains('live') && !P.loading, 1e9)) return;   // a page nobody looks at fetches nothing, and a song goes first
      for (const u of from.splice(0)) {
        const v = video(u); let no = false; v.addEventListener('error', () => { no = true; }); v.play().then(() => { if (s.v !== v) v.pause(); }, () => {});   // iOS fetches nothing before it is told to play
        if (!await until(() => no || (v.readyState > 2 && v.paused), 20000) || no) { if (s.over || bad) return; gone(v); continue; }
        const d = a.duration, zero = v.seekable.length ? v.seekable.start(0) : 0, more = Number.isFinite(d) && v.duration > d + .3; v.currentTime = zero + (more ? d : 0);
        if (!await until(() => no || (!v.seeking && v.readyState > 2), 20000) || no) { if (s.over || bad) return; gone(v); continue; }
        if (Number.isFinite(d)) { a.loop = false; await blinks(() => a.ended || a.currentTime > d - .07); } if (s.over) return; await blinks(() => s.on); if (s.over) return;
        try { await v.play(); } catch { a.loop = true; gone(v); if (s.on) a.play().catch(() => {}); return; } await seen(v); if (s.over) return;
        v.loop = true; v.classList.add('on'); s.v = v; s.sharp = true; if (!s.on) v.pause(); v.addEventListener('error', drift); gone(a); URL.revokeObjectURL(s.url); return;
      }
    })();
    return s;
  }

  // ---- who you are about to open: asked for when the finger lands, so it is there when the page is
  const near = new Map(), names = new Map();
  const parcel = async buf => { const n = new DataView(buf).getInt32(0, true), r = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); if (r.first > 0) { r.pic = new Blob([new Uint8Array(buf, 4 + n, r.first)], { type: 'image/jpeg' }); r.clip = new Blob([new Uint8Array(buf, 4 + n + r.first)], { type: 'video/mp4' }); r.at = URL.createObjectURL(r.pic); r.im = new Image(); r.im.alt = ''; r.im.src = r.at; await r.im.decode().catch(() => {}); } return r; };
  /** What Apple has moving for them, with its opener; null: nothing, or no answer. Without a name only what is on the phone already. */
  function warm(id, name = '') {
    if (!NATIVE() || !id) return Promise.resolve(null); let w = near.get(id); if (w && (w.now || (!w.done && (w.name || !name)) || (w.done && Date.now() - w.t < 2000 && (w.name || !name)))) return w.p;
    w = { name, t: Date.now(), now: null, done: false }; near.delete(id); near.set(id, w); for (const [k, o] of near) { if (near.size <= 5) break; near.delete(k); if (o.now && o.now.at) { const u = o.now.at; setTimeout(() => URL.revokeObjectURL(u), 3e4); } }
    w.p = fetch(query('open', id, name, '', [])).then(async r => (r.ok ? parcel(await r.arrayBuffer()) : null)).catch(() => null).then(r => { w.now = r; w.done = true; w.t = Date.now(); return r; }); return w.p;
  }
  /** The top of a page that is still being asked for: their video and, when they were here before, their name. */
  function early(body, id) {
    if (body.childElementCount || !NATIVE()) return; const l = looks()[id] || {}, w = near.get(id), sat = satOf(); body.innerHTML = '<header class="pt at early"><div class="atop"></div></header>'; const box = $('.atop', body), font = l.n && l.f && ArtistLetters.find(l.f), open = () => box.isConnected && !box._wired;
    const put = async r => { if (!r || !r.pic || !open()) return; const s = await film(box, r, sat, net === 'cell', () => open() && !box._film); if (!s) return; if (!open() && !box._wired) return s.end(); box._film = s; s.play(true); if (font) word(box, l.n, font, l.two, s, sat, open); };
    if (w && w.now) put(w.now); else warm(id, l.n || (w && w.name) || names.get(id) || '').then(put); if (font) word(box, l.n, font, l.two, null, sat, () => open() && !box._film);
    setTimeout(() => { if (open() && !box._film && !$('.atop-word', box)) body.insertAdjacentHTML('beforeend', skeleton('artist')); }, 1200);
  }
  /** The rest of the page, round the top that is there already. */
  function fill(body, html) {
    const box = $(':scope > .at.early > .atop', body); if (!box) { body.innerHTML = html; return; } const t = document.createElement('div'), head = box.parentNode; t.innerHTML = html; const fresh = $('.at', t);
    while (head.nextSibling) head.nextSibling.remove(); head.className = fresh.className; for (const x of [...fresh.children]) if (x.classList.contains('atop')) box.append(...x.children); else head.append(x); fresh.remove(); body.append(...t.childNodes);
  }

  // o: name, songs [{ art, title }], sat, busy(), beat(), onHold(), inks, font(mood, inks)
  function mount(box, o) {
    const cv = document.createElement('canvas'); cv.className = 'atop-cv'; box._wired = true;
    const gl = cv.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' }); if (!gl) return null; const ready = $('.atop-word', box); if (ready) ready.before(cv); else box.append(cv);
    const W = box.clientWidth, H = box.clientHeight, D = Math.min(devicePixelRatio || 1, 2), calm = window.OrbitStill, foot = nameAt(W, H, o.sat).y;   // 2 of the screen's 3 pixels: the same look for under half the work
    cv.width = W * D; cv.height = H * D;
    const prog = (f, u) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); const r = { p }; u.split(' ').forEach(n => { r[n] = gl.getUniformLocation(p, n); }); return r; };
    const A = prog(FS, 'box R vid bg dep mode ph at full layer in1 fadeY beat tint');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.viewport(0, 0, cv.width, cv.height); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const tex = () => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([13, 13, 12, 0])); return x; };
    const put = (x, src) => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
    const vt = tex(), bt = tex(), dt0 = tex();
    let shot = null, reel = null, scene = null, seen = true, dead = false, raf = 0, last = 0, began = 0, tint = [1, .384, .251], press = null, hold = 0, stale = true;
    // a few covers of theirs, for the colours of the name and of the dots
    const covers = [...new Set(o.songs.map(s => s.art).filter(Boolean))].slice(0, 5), pics = []; let asked = covers.length;
    covers.forEach(async art => {
      let im = null; for (let k = 0; k < 4 && !im && !dead; k++) { if (k) await wait(400 * 2 ** k); im = await OrbitTerm.load(k % 2 ? smallArt(art) : art).catch(() => null); } asked--; if (dead || !im) return;
      const [c, g] = sheet(64, 64), m = Math.min(im.naturalWidth, im.naturalHeight); g.drawImage(im, (im.naturalWidth - m) / 2, (im.naturalHeight - m) / 2, m, m, 0, 0, 64, 64); if (!g.getImageData(32, 32, 1, 1).data[3]) return; pics.push(c); if (pics.length === 1) { tint = hue(c) || tint; once(); }
    });
    // the name in the font that suits them: chosen once per artist and kept (artist-letters.js)
    let font = null; const letters = () => { const at = scene; if (font) word(box, o.name, font, two(), at, o.sat, () => !dead && at === scene); };
    // two colours of their cover (skin says little about it)
    let inks = o.inks; function two() {
      if (inks) return inks; if (!pics[0]) return [[255, 98, 64], [243, 239, 230]]; const [, q] = sheet(16, 16); q.drawImage(pics[0], 0, 0, 16, 16); const p = q.getImageData(0, 0, 16, 16).data, l = [];
      for (let i = 0; i < 1024; i += 4) { const [r, g, b] = [p[i], p[i + 1], p[i + 2]], m = Math.max(r, g, b), k = m - Math.min(r, g, b), skin = r > g && g > b && k > 25 && k < 140 && (g - b) / k > .15 && (g - b) / k < .7; l.push([r, g, b, (k * 1.4 + m * .25) * (skin ? .45 : 1)]); } l.sort((a, b) => b[3] - a[3]);
      const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), up = k => { const f = Math.min(3.4, 205 / Math.max(k[0], k[1], k[2], 1)); return [k[0] * f | 0, k[1] * f | 0, k[2] * f | 0]; }; return inks = [up(l[0]), up(l.slice(0, 120).reduce((a, b) => (far(b, l[0]) > far(a, l[0]) ? b : a)))];
    }
    // how dark and how colourful their covers are, 0 to 1
    const mood = () => { if (!pics.length) return null; let v = 0, s = 0, n = 0; for (const d of pics) { const [, g] = sheet(12, 12); g.drawImage(d, 0, 0, 12, 12); const p = g.getImageData(0, 0, 12, 12).data; for (let i = 0; i < p.length; i += 4) { const hi = Math.max(p[i], p[i + 1], p[i + 2]), lo = Math.min(p[i], p[i + 1], p[i + 2]); v += hi / 255; s += (hi - lo) / 255; n++; } } return [v / n, s / n]; };
    function draw(now) {
      if (reel) reel.step(now);
      if (scene) gl.clear(gl.COLOR_BUFFER_BIT); if (!shot) return; if (!began) { began = now; box.classList.add('on'); }
      // their chin just above the name; a head that the photo itself cuts off goes against the top edge
      const f = shot.face, up = f && f[4] > .04, sc = Math.max(W * 1.06 / shot.w, up ? (H - 24) / shot.h : 0), w = shot.w * sc, h = shot.h * sc, y = !f ? (h > H + 24 ? -12 : Math.max(-12, H - h + 12)) : up ? -4 : Math.max(H - h - 24, Math.min(o.sat + 40, foot - (f[1] + f[3]) * h)), inn = calm.matches ? 1 : Math.min(1, (now - began) / 700), beat = o.beat();
      gl.useProgram(A.p); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bt); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dt0); gl.activeTexture(gl.TEXTURE0);
      const M = scene ? 3 : shot.mode || 0, R0 = Math.min(W * .32, (foot - o.sat - 14) / 2), rect = M === 2 ? [W / 2 - R0, foot - 4 - 2 * R0, 2 * R0, 2 * R0] : [f && w > W ? Math.min(0, Math.max(W - w, W / 2 - (f[0] + f[2] / 2) * w)) : (W - w) / 2, y, w, h];
      const pass = l => { gl.bindTexture(gl.TEXTURE_2D, vt); gl.uniform4f(A.box, 0, 0, W, H); gl.uniform2f(A.R, W, H); gl.uniform1i(A.vid, 0); gl.uniform1i(A.bg, 2); gl.uniform1i(A.dep, 3); gl.uniform1f(A.mode, M); gl.uniform1f(A.ph, calm.matches || !M || M === 3 ? 0 : (now - began) / (M === 2 ? 8000 : 5000) * Math.PI * 2 % (Math.PI * 2)); gl.uniform4f(A.at, ...rect); gl.uniform1f(A.full, 2 / 3); gl.uniform1f(A.layer, l); gl.uniform1f(A.in1, inn); gl.uniform1f(A.fadeY, scene && scene.cover ? H - 1 : H - 96); gl.uniform1f(A.beat, beat); gl.uniform3f(A.tint, ...tint); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
      pass(0); if (!scene) pass(1);
    }
    function unscene() { if (!scene) return; const s = scene; scene = null; s.end(); letters(); }
    const moving = () => !scene && (!!reel || (shot && shot.mode)) || !began || performance.now() - began < 800;   // over a video the lower edge stands still
    function frame(now) {
      raf = 0; if (dead) return; if (!box.isConnected) return stop(); if (!seen || document.hidden || o.busy()) { if (reel) reel.on = false; if (scene) scene.play(false); return; } if (scene) scene.play(true);
      const slow = window.OrbitPace && window.OrbitPace.fps < 20; if (stale || now - last >= 1000 / (slow ? 15 : 24) - 3) { stale = false; last = now; draw(now); }
      if (!calm.matches ? !scene || moving() : moving()) raf = requestAnimationFrame(frame);
    }
    function once() { stale = true; if (!raf && !dead) raf = requestAnimationFrame(frame); }   // stale: something else is to be seen, draw it whatever the clock says
    const go = () => { if (!dead) once(); };
    function stop() { if (dead) return; dead = true; cancelAnimationFrame(raf); io.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', go); drop(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    function drop() { if (reel) reel.end(); reel = null; unscene(); }
    // a clip: pictures one after the other, forwards and then backwards. The next few are unpacked ahead of time, away from the page.
    function roll(p) {
      const N = p.pages.length, turn = i => { const r = i % (2 * N - 2); return r < N ? r : 2 * N - 2 - r; }, have = new Map(); let i = -1, due = 0, over = false;
      const more = () => { for (let k = 1; k <= 4; k++) { const j = i + k; if (have.has(j)) continue; have.set(j, null); createImageBitmap(p.pages[turn(j)]).then(b => { if (over || j <= i) b.close(); else have.set(j, b); }, () => have.delete(j)); } };
      more();
      return { on: false, step(now) { this.on = true; const b = have.get(i + 1); if (now < due - 4 || !b) return; due = Math.max(now, due + 1000 / p.fps) > now + 120 || now - due > 120 ? now + 1000 / p.fps : due + 1000 / p.fps; put(vt, b); b.close(); have.delete(++i); more(); }, end() { over = true; for (const b of have.values()) if (b) b.close(); have.clear(); } };
    }
    const io = new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; go(); }); io.observe(box);
    const mo = new MutationObserver(go); mo.observe(document.getElementById('player'), { attributes: true, attributeFilter: ['class'] }); document.addEventListener('visibilitychange', go);
    const gone = new MutationObserver(() => { if (!box.isConnected) { gone.disconnect(); stop(); } }); gone.observe(document.getElementById('screens') || document.body, { childList: true });   // the page was closed
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (dead) return; dead = true; box.classList.remove('on'); io.disconnect(); mo.disconnect(); drop(); });
    const let0 = () => { clearTimeout(hold); press = null; };
    box.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; press = { x: e.clientX, y: e.clientY }; clearTimeout(hold); hold = setTimeout(() => { if (press) { press = null; o.onHold(); } }, 520); });
    box.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) let0(); }); box.addEventListener('pointerup', let0); box.addEventListener('pointercancel', let0);
    (async () => { const f = await o.font(async () => { for (let k = 0; k < 24 && !dead && asked && !pics.length; k++) await wait(50); return mood(); }, () => !!pics[0] && two()); if (!dead && f) { font = f; if (!ready || !scene) letters(); } })();
    return { stop, redraw: once, state: () => ({ began, dead, playing: !!reel && reel.on, cut: !!shot && (!!shot.face || shot.mode === 2), mode: scene ? 3 : shot && shot.mode, cover: !!scene && scene.cover, film: !!scene && scene.box.classList.contains('live'), sharp: !!scene && !!scene.sharp, dots: !!shot && !!shot.dots, font: font && ArtistLetters.id(font) }),
      // the name alone, until there is something cut out
      open() { if (dead || shot) return; const [c, g] = sheet(120, 135), l = g.createRadialGradient(60, 52, 4, 60, 56, 46); g.fillRect(0, 0, 120, 135); l.addColorStop(0, '#aaa'); l.addColorStop(1, '#000'); g.fillStyle = l; g.fillRect(0, 0, 120, 90); shot = { w: 4, h: 3 }; put(vt, c); once(); },
      // no outline of them to be had: their photo as a print in Orbit's own dots, fading out at the edges. False for a photo of one colour.
      dots(im) {
        if (dead || !im) return false; const w = 120, h = 90, iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, [, g] = sheet(w, h), cw = Math.min(iw, ih * 4 / 3), ch = cw * 3 / 4, k = Math.max(iw < ih * 1.2 ? h / ih : 0, 0);
        if (k) g.drawImage(im, (w - iw * k) / 2, 0, iw * k, h); else g.drawImage(im, (iw - cw) / 2, (ih - ch) * .3, cw, ch, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data, v = [], half = k ? iw * k / 2 : w / 2; let lo = 1, hi = 0; for (let i = 0; i < w * h; i++) { v[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) / 255; if (d[i * 4 + 3]) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); } }
        if (hi - lo < .15) return false; const inside = v.filter((_, i) => d[i * 4 + 3]).sort((a, b) => a - b), a = inside[inside.length * .04 | 0], z = Math.max(a + .1, inside[inside.length * .96 | 0]);
        const [c, q] = sheet(w * 8, h * 12), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; q.fillStyle = '#000'; q.fillRect(0, 0, w * 8, h * 12);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i * 4 + 3]) continue; const out = Math.hypot((x - w / 2) / half, (y - h * .5) / (h * .62)), l = Math.max(0, Math.min(1, (v[i] - a) / (z - a))) ** .85, th = (B[(y % 4) * 4 + x % 4] + .5) / 16, near = Math.min(1, (1 - out) * 3.2); if (near <= th * .95) continue;
          q.fillStyle = l > th ? '#f3efe6' : '#0d0d0c'; q.fillRect(x * 8, y * 8, 8, 8); q.fillStyle = '#fff'; q.fillRect(x * 4, h * 8 + y * 4, 4, 4); }
        drop(); const [e] = sheet(2, 2); put(bt, e); put(dt0, e); put(vt, c); shot = { w: 4, h: 3, mode: 1, dots: true, face: [.38, .16, .24, .42, 0] }; began = 0; once(); return true;
      },
      // what Apple made. False when its picture doesn't come.
      async film(r, cell, still = () => true) { const s = box._film || await film(box, r, o.sat, cell, () => !dead && still()); box._film = null; if (!s) return dead; if (dead) { s.end(); return true; } const was = !!ready && font; drop(); scene = s; shot = { w: 1, h: 1, mode: 3 }; began = 0; if (was || !ready) letters(); once(); return true; },
      // what the phone made: one picture or a clip
      async pack(p) {
        const b = await createImageBitmap(p.pages[0]).catch(() => null); if (!b || dead) { if (b) b.close(); return !!b; }
        drop(); const still = p.pages.length < 3 || calm.matches; if (still) { const l = parts(b); put(bt, l.back); put(dt0, l.near); }
        put(vt, b); shot = { w: b.width, h: b.height * 2 / 3, face: p.face, mode: still ? 1 : 0 }; b.close(); began = 0; if (!still) reel = roll(p); once(); return true;
      },
      // nobody to cut out: a cover, turning
      disc(im) { if (dead || !im) return; drop(); const n = Math.min(im.naturalWidth || im.width, im.naturalHeight || im.height), [c, g] = sheet(512, 512); g.drawImage(im, 0, 0, n, n, 0, 0, 512, 512); const [a, ag] = sheet(24, 24); ag.drawImage(c, 0, 0, 24, 24); put(bt, a); put(vt, c); shot = { w: 1, h: 1, mode: 2 }; began = 0; once(); } };
  }
  // ArtistLoop.swift says what is in one
  function unpack(buf) {
    const v = new DataView(buf); if (buf.byteLength < 32 || v.getUint32(0) !== 0x4F52424C) return null; const n = v.getInt32(4, true), face = [0, 1, 2, 3, 4].map(i => v.getFloat32(12 + i * 4, true)), pages = []; let at = 32 + n * 4;
    for (let i = 0; i < n; i++) { const l = v.getInt32(32 + i * 4, true); pages.push(new Blob([new Uint8Array(buf, at, l)], { type: 'image/jpeg' })); at += l; } return n ? { fps: v.getFloat32(8, true) || 24, face, pages } : null;
  }

  const icon = (k, a, l) => `<button class="ot-ic" ${a} aria-label="${l}">${OrbitTerm.px(k)}</button>`;
  // d: a (artist), art, key, mine (your plays), followed, songs, esc
  const html = d => `<header class="pt at"><div class="atop"><button class="ot-info" data-ax-info aria-label="About this artist">${OrbitTerm.px('info')}</button></div><h1 class="sr">${d.esc(d.a.name || '')}</h1>
    <div class="ot-bar"><button class="ot-play"><b></b><span><i></i><small></small></span></button>${icon('shuffle', `data-shuffle="${d.key}"`, 'Shuffle')}</div>
    <div class="ot-row"><p class="ot-meta">${d.a.listeners ? `<span>${d.esc(d.a.listeners.replace(/ (listeners|audience)$/i, ''))}</span>` : ''}${d.mine ? `<button data-go="stats">${d.mine.toLocaleString()} ${d.mine === 1 ? 'play' : 'plays'} from you</button>` : ''}</p><button class="ot-fol ${d.followed ? 'on' : ''}" data-ar-follow aria-pressed="${d.followed}"><span>${d.followed ? 'Followed' : 'Follow'}</span></button></div></header>`;
  const tops = new Set();
  function wire(el, d) {
    const box = $('.atop', el), pb = $('.ot-play', el), sat = satOf(), here = () => (current() ? d.songs.findIndex(t => t.id === current().id) : -1);
    let next = null; const list = () => { const i = here(); return i >= 0 ? i : 0; };
    const live = mount(box, { name: d.a.name || '', songs: d.songs, sat, busy: () => document.getElementById('player').classList.contains('open'), beat: () => (P.playing && here() >= 0 && window.OrbitEar ? OrbitEar.force() : .25), inks: (looks()[d.id] || {}).two, font: (mood, inks) => fontOf(d, mood, inks), onHold: () => next && next() });
    function tap(i) { const t = d.songs[i]; if (!t) return; if (current() && current().id === t.id) { buzz('medium'); send('toggle'); } else play(d.songs, i); }
    // the big button always says what it plays: their most popular song, or the one of theirs that is on
    function face() { const k = list(), t = d.songs[k]; if (!t) return; const on = P.playing && here() === k; $('b', pb).innerHTML = OrbitTerm.px(on ? 'pause' : 'play', 3); $('i', pb).textContent = t.title; $('small', pb).textContent = [t.year, t.plays && (/[a-z]{3}/i.test(t.plays) ? t.plays : `${t.plays} plays`)].filter(Boolean).join(', ') || t.album || ''; pb.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${t.title}`); }
    pb.onclick = () => tap(list());
    face(); if (!d.songs.length) $('.ot-bar', el).hidden = true;
    const top = { el, sync: face }; tops.add(top); el._live = live; if (!live) return;
    if (!box._film) live.open(); let pose = poses()[d.id] || 0, busy = true, stand = '';   // stand: what is there instead of a picture the phone made
    const ask = kind => (NATIVE() && d.a.name ? fetch(query(kind, d.id, d.a.name, d.art, d.songs, pose)).then(async r => (r.ok ? unpack(await r.arrayBuffer()) : null)).catch(() => null) : Promise.resolve(null));
    // what Apple has moving for them; null: nothing, or no answer
    const ready = () => warm(d.id, d.a.name || ''), pause = wait;
    const show = async cut => { if (cut && await live.pack(cut).catch(() => false)) return; stand = 'dots'; const own = d.art && await OrbitTerm.load(d.art).catch(() => null); if (own && live.dots(own)) return; stand = 'record'; for (const u of [d.songs[0] && d.songs[0].art, d.art]) { const im = u && await OrbitTerm.load(u).catch(() => null); if (im) return live.disc(im); } };
    (async () => {
      const t0 = performance.now(), look = ready(); let photo = null, film = await Promise.race([look.then(r => r || 0), pause(2500)]);
      if (film === null) { photo = ask('photo'); film = await Promise.race([look, pause(ArtistTop.look || 6000)]); }   // slow net: their photo is made meanwhile
      let open = true; if (film && await Promise.race([live.film(film, net === 'cell', () => open), pause(5000)])) { pose = 0; busy = false; return; }   // it wins over everything the phone made, a pose picked earlier included
      open = false; const kept = !pose && await ask('kept'); if (kept && await live.pack(kept).catch(() => false)) { busy = false; return; }
      // never a wait without an end: after nine seconds their photo in dots, and what the phone is still making is there next time
      photo = photo || ask('photo'); await show(await Promise.race([photo, pause(Math.max(Math.min(1500, ArtistTop.wait || 9000), (ArtistTop.wait || 9000) - (performance.now() - t0)))])); busy = false;
      if (stand === 'record') photo.then(better);   // a record gives way to them as soon as they are ready
      if (!pose && !window.OrbitStill.matches && el.isConnected) ask('clip');   // ready the next time you open them: one picture never turns into another while you look
    })();
    async function better(cut) { if (!stand || busy || !cut || !el.isConnected) return; busy = true; if (await live.pack(cut).catch(() => false)) stand = ''; busy = false; }
    const page = el.closest('.screen') || el; if (!page._fresh) page._fresh = async () => { if (!stand || busy) return; const f = await ready(); if (f && stand && !busy && el.isConnected) { busy = true; if (await live.film(f, net === 'cell')) stand = ''; busy = false; } if (stand) better((!pose && await ask('kept')) || await ask('photo')); };   // back on this page
    next = async () => {
      if (busy || !NATIVE()) return; busy = true; buzz('medium'); const was = pose; pose = (pose + 1) % 5;
      const film = !pose && await ready(), got = !film && ((!pose && await ask('kept')) || await ask('photo')); if (film && await live.film(film, net === 'cell')) { const l = poses(); delete l[d.id]; localStorage.setItem('atop-pose', JSON.stringify(l)); } else if (got) { const l = poses(); l[d.id] = pose; localStorage.setItem('atop-pose', JSON.stringify(l)); await live.pack(got); } else pose = was; busy = false;
    };
  }
  const poses = () => { try { return JSON.parse(localStorage.getItem('atop-pose')) || {}; } catch { return {}; } };
  // where else to look for a picture of them, after their own photo: the covers of their songs
  const query = (kind, id, name, art, songs, pose) => { const e = encodeURIComponent, more = [...new Set((songs || []).map(s => s.art).filter(Boolean))].slice(0, 5); return `artist?kind=${kind}&id=${e(id)}&name=${e(name)}&art=${e(art)}&pose=${pose || 0}&more=${e(more.join('\n'))}`; };
  // The letters for their name: from the text about them, the kind of music, their covers and their years (artist-pick.js). Kept, so they never change.
  const LOOKS = 'atop-looks', looks = () => { try { return JSON.parse(localStorage.getItem(LOOKS)) || {}; } catch { return {}; } };
  async function fontOf(d, mood, inks) {
    const A = ArtistLetters, name = d.a.name || '', was = A.find((looks()[d.id] || {}).f); if (was) { const l = looks(); if (l[d.id].n !== name) { l[d.id].n = name; try { localStorage.setItem(LOOKS, JSON.stringify(l)); } catch { /* full */ } } return was; } if (!name) return null;
    const M = window.OrbitMeta, said = ArtistPick.said(d.a.about), kind = said || (M && d.songs[0] ? await Promise.race([M.genre(d.songs[0]).catch(() => ''), new Promise(r => setTimeout(r, 500, ''))]) : ''), m = await mood();
    const y = [...(d.a.albums || []), ...d.songs].map(x => +String(x.year || '').slice(0, 4)).filter(x => x > 1900).sort((a, b) => a - b), f = await A.choose({ name, bio: d.a.about, genres: kind ? [kind] : [], mood: m, year: y[y.length >> 1] });
    if (kind && m) { const l = looks(); l[d.id] = { n: name, f: A.id(f), two: inks() || undefined }; try { localStorage.setItem(LOOKS, JSON.stringify(l)); } catch { /* full */ } } return f;
  }
  // Wi-Fi only, while the app is open: the artists you follow and play most are ready before you open them.
  // First what Apple has moving for them, with its opener, three at a time; who has that needs no more. Then, for the first 24, the others' photos (a second each, between
  // songs), so a page never waits for one; then the clips, only with nothing playing. Apple answers about 20 questions a minute, hence the pauses. What is there already is skipped.
  const keep = (id, name) => fetch(query('keep', id, name, '', [])).then(r => r.ok).catch(() => false);
  async function ahead() {
    if (!NATIVE() || window.OrbitStill.matches) return; const mine = await call('libraryArtists', 80).catch(() => []), all = [...follows(), ...(mine || [])].filter((x, i, a) => x.id && a.findIndex(y => y.id === x.id) === i).slice(0, 80), know = new Map(), left = [], has = new Set();
    for (const x of all) if (!await fetch(query('have', x.id, x.name || '', '', [])).then(r => r.ok).catch(() => false)) left.push(x);
    const clear = async clip => { while (document.hidden || P.loading || net === 'cell' || [...near.values()].some(w => !w.done) || (clip && P.playing)) await wait(ahead.pause ? 50 : 5000); }, todo = left.filter(x => x.name);
    await Promise.all([0, 1, 2].map(async k => { await wait(k * 700); while (todo.length) { await clear(); const x = todo.shift(); if (!x) return; if (await keep(x.id, x.name)) has.add(x.id); await wait(ahead.pause || 6000); } }));
    for (const k of ['photo', 'clip']) for (const x of left.filter(x => all.indexOf(x) < 24 && !has.has(x.id))) {
      await clear(k === 'clip'); if (!know.has(x.id)) know.set(x.id, await call('artist', x.id).catch(() => null)); const a = know.get(x.id); if (!a || !a.name) continue;
      await fetch(query(k, x.id, a.name, bigArt(a.art), a.songs)).then(r => r.arrayBuffer()).catch(() => null); await wait(ahead.pause || 8000);
    }
  }
  // the artists on the screen right now and the one you hear, also on Wi-Fi only: looked up while you look
  const met = new Set(); let out = 0;
  function around() {
    if (!NATIVE() || document.hidden || P.loading || net !== 'wifi' || window.OrbitStill.matches) return; const l = [...document.querySelectorAll('.screen:not([hidden]) [data-go="artist"][data-name]')].filter(e => !met.has(e.dataset.arg)).slice(0, 40).filter(e => { const r = e.getBoundingClientRect(); return r.width && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0; }).map(e => [e.dataset.arg, e.dataset.name]);
    const t = current(), a = t && (t.artists || []).find(x => x && x.id); if (a && !met.has(a.id)) l.unshift([a.id, a.name]); for (const [id, name] of l) { if (out > 2) return; if (!name || met.has(id)) continue; met.add(id); out++; keep(id, name).then(() => { out--; }); }
  }
  setInterval(around, 1500);
  // the finger lands on an artist: everything their page needs is asked for. On mobile data only what is on the phone, until it is a tap
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest && e.target.closest('[data-go="artist"],[data-cmd="np-artist"]'); if (!b || !NATIVE()) return; const t = current(), a = b.dataset.cmd ? t && (t.artists || []).find(x => x && x.id) : { id: b.dataset.arg, name: b.dataset.name }; if (!a || !a.id) return;
    warm(a.id, net === 'cell' ? '' : a.name || ''); call('artist', a.id).catch(() => {}); const l = looks()[a.id], f = l && ArtistLetters.find(l.f); if (f) ArtistLetters.load(f, l.n || a.name || ''); names.set(a.id, a.name);
  }, { capture: true, passive: true });
  let net = ''; { const f = window.orbitNet; window.orbitNet = e => { net = String((e && e.kind) || ''); if (f) f(e); }; }
  setTimeout(ahead, 15000);
  return { html, wire, ahead, around, early, fill, warm, ready: id => { const w = near.get(id); return !!(w && w.now && w.now.pic); }, sync() { for (const t of tops) if (t.el.isConnected) t.sync(); else tops.delete(t); } };
})();
