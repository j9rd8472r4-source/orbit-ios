'use strict';
// Orbit for iPhone, the top of an artist page: the artist cut out in front of their own name in giant letters, with the
// covers of their popular songs circling them. The big button always names and plays the cover in front. Drawn as one WebGL picture.
// The name and the covers are there at once; then the artist comes in: a looping clip from their music video or their photo, cut out
// by the phone itself (ArtistLoop.swift; each picture has its outline under it at half size, white = artist). The plain photo is
// only for artists it can't cut out, so the page never shows one picture and then another.
// The picture stops while the player is open, the page is scrolled past, or the app is off screen.
window.ArtistTop = (() => {
  const $ = (s, e) => e.querySelector(s), NATIVE = () => !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit) || !!window.orbitArtistTest;
  const VS = 'attribute vec2 p;uniform vec4 box;uniform vec2 R;varying vec2 c;varying vec2 q;void main(){q=p;c=box.xy+p*box.zw;gl_Position=vec4(c.x/R.x*2.-1.,1.-c.y/R.y*2.,0,1);}';
  const FS = `precision highp float;varying vec2 c;uniform vec2 R;uniform sampler2D vid,wall;uniform vec4 at;uniform float full,layer,in1,fadeY,beat;uniform vec3 tint;
const vec3 INK=vec3(.051,.051,.047),RED=vec3(1.,.384,.251);
float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);} float b8(vec2 a){return b2(.25*a)*.0625+b2(.5*a)*.25+b2(a);}
vec3 pic(vec2 k){vec2 u=clamp((k-at.xy)/at.zw,.002,.998);return texture2D(vid,vec2(u.x,u.y*full)).rgb;}
float who(vec2 k){vec2 u=(k-at.xy)/at.zw;if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return 0.;
 if(full>.99){vec2 d=(u-vec2(.5,.56))/vec2(.37,.5);return step(b8(floor(c/3.))+.01,clamp((1.-dot(d,d))*2.4,0.,1.));}
 return smoothstep(.3,.8,texture2D(vid,vec2(clamp(u.x,.004,.996)*.5,full+clamp(u.y,.004,.996)*(1.-full))).g);}
void main(){vec2 cell=floor(c/3.),mid=(cell+.5)*3.;float th=b8(cell),gone=clamp((c.y-fadeY)/(R.y-fadeY)*1.7,0.,1.);bool out1=gone>th+.01;
 vec2 k=c;if(in1<1.){float big=mix(26.,4.,in1);vec2 g=floor(c/big);if(b8(g)>in1*1.25-.2)k=(g+.5)*big;}
 if(layer>.5){float a=who(k);if(out1)a=0.;gl_FragColor=vec4(pic(k)*a,a);return;}
 float L=dot(pic(mid),vec3(.3,.59,.11)),v=pow(L,1.15)*(.75+.35*beat);vec3 o=v*.5>th*.95+.04?mix(INK,tint,.66):INK;
 o=mix(o,RED,step(.5,texture2D(wall,c/R).a));if(out1)o=INK;gl_FragColor=vec4(o,1.);}`;
  const FQ = 'precision mediump float;varying vec2 q;uniform sampler2D tex;uniform vec4 col;uniform float dim,px;void main(){vec2 k=px>0.?(floor(q*px)+.5)/px:q;gl_FragColor=col.a>0.?vec4(col.rgb,1.):vec4(texture2D(tex,k).rgb*dim,1.);}';
  // letters pulled to fill a box, whatever the font's own shape
  const stretch = (g, s, x, y, w, h) => { g.save(); g.font = '700 200px Term, DelaJP, -apple-system, sans-serif'; g.textBaseline = 'alphabetic'; const m = g.measureText(s), l = m.actualBoundingBoxLeft, tw = l + m.actualBoundingBoxRight, up = m.actualBoundingBoxAscent, th = up + m.actualBoundingBoxDescent; g.translate(x, y); g.scale(w / Math.max(1, tw), h / Math.max(1, th)); g.fillText(s, l, up); g.restore(); };
  const rowsOf = (s, max, n) => { const o = []; for (const w of String(s).trim().split(/\s+/)) { const l = o[o.length - 1]; if (l && ((l + ' ' + w).length <= max || o.length >= n)) o[o.length - 1] = l + ' ' + w; else o.push(w); } return o; };
  // a cover's strongest colour, lifted so it always shows on black
  const hue = im => { try { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data, sum = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), w = (hi - Math.min(d[i], d[i + 1], d[i + 2])) ** 2 + 1; n += w; for (let k = 0; k < 3; k++) sum[k] += d[i + k] * w; } const a = sum.map(x => x / n), hi = Math.max(...a), lo = Math.min(...a) * .8; return a.map(x => .12 + .88 * (x - lo) / Math.max(1, hi - lo)); } catch { return null; } };
  const FRONT = Math.PI / 2, RY = 36, TILT = .08, BIG = 84, SMALL = 40, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  // o: name, songs [{ art, title }], sat, playing() -> song number or -1, busy(), beat(), onSong(i), onFront(disc, byHand)
  function mount(box, o) {
    const cv = document.createElement('canvas'); cv.className = 'atop-cv'; box.append(cv);
    const gl = cv.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) { cv.remove(); return null; }
    const W = box.clientWidth, H = box.clientHeight, D = Math.min(devicePixelRatio || 1, 2), calm = window.OrbitStill, cy = o.sat + 230, rx = W * .41;   // 2 of the screen's 3 pixels: the same look for under half the work
    cv.width = W * D; cv.height = H * D;
    const prog = (f, u) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); const r = { p }; u.split(' ').forEach(n => { r[n] = gl.getUniformLocation(p, n); }); return r; };
    const A = prog(FS, 'box R vid wall at full layer in1 fadeY beat tint'), Q = prog(FQ, 'box R tex col dim px');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.viewport(0, 0, cv.width, cv.height); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const tex = () => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([13, 13, 12, 0])); return x; };
    const put = (x, src) => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
    const vt = tex(), wt = tex();
    let shot = null, reel = null, seen = true, dead = false, raf = 0, last = 0, began = 0, spin = .5, vel = 0, drag = null, front = -1, tint = [1, .384, .251], goal = null, touched = -1e9, nextAt = 0, want = null, shown = 0;
    // the covers that go round them: popular songs, one per cover
    const discs = o.songs.reduce((l, s, i) => (!s.art || l.some(d => d.art === s.art) ? l : [...l, { art: s.art, i, title: s.title }]), []).slice(0, 7);
    const fetchCover = async (d, k = 0) => {
      const im = await OrbitTerm.load(k % 2 ? smallArt(d.art) : d.art).catch(() => null); if (dead) return;
      if (im) { const c = document.createElement('canvas'), s = Math.min(256, im.naturalWidth), g = c.getContext('2d', { willReadFrequently: true }), m = Math.min(im.naturalWidth, im.naturalHeight); c.width = c.height = s; g.drawImage(im, (im.naturalWidth - m) / 2, (im.naturalHeight - m) / 2, m, m, 0, 0, s, s);
        if (g.getImageData(s >> 1, s >> 1, 1, 1).data[3]) { put(d.tex, c); d.tint = hue(c); d.ok = true; if (goal != null && !drag && !touched0()) goal = null; return once(); } }
      if (k < 5) setTimeout(() => { if (!dead) fetchCover(d, k + 1); }, 400 * 2 ** k);
    };
    const touched0 = () => touched > 0;
    discs.forEach(d => { d.tex = tex(); fetchCover(d); });
    const n = Math.max(1, discs.length), STEP = Math.PI * 2 / n, at = i => spin + i * STEP, near = i => (1 + Math.cos(at(i) - FRONT)) / 2;
    const place = (a, m = 1) => { const x = Math.cos(a) * rx * m, y = Math.sin(a) * RY * m; return { x: W / 2 + x * Math.cos(TILT) - y * Math.sin(TILT), y: cy + x * Math.sin(TILT) + y * Math.cos(TILT), z: Math.sin(a) }; };
    const nearest = () => discs.reduce((b, d, i) => (!!d.ok === !!discs[b].ok ? near(i) > near(b) : d.ok) ? i : b, 0), aim = i => { goal = spin + wrap(FRONT - at(i)); };
    function letters() {
      const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W * 2; c.height = H * 2;
      const r = rowsOf(o.name.toUpperCase(), 8, 3), top = (o.sat + 4) * 2, h = (H - o.sat - 96) * 2, gap = 14, rh = (h - gap * (r.length - 1)) / r.length;
      r.forEach((s, i) => stretch(g, s, i ? 20 : 96, top + i * (rh + gap), c.width - (i ? 40 : 192), rh)); put(wt, c);
    }
    const quad = (x, y, w, h, col, dim) => { gl.uniform4f(Q.box, x, y, w, h); gl.uniform4f(Q.col, ...(col || [0, 0, 0, 0])); gl.uniform1f(Q.dim, dim || 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    function ring(back, beat) {
      gl.useProgram(Q.p); gl.uniform2f(Q.R, W, H); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(Q.tex, 0); gl.uniform1f(Q.px, 0);
      const c3 = tint.map(x => x * (back ? .5 : 1)); for (let l = 0; l < 4; l++) for (let i = 0; i < 90; i++) { if ((i * 7 + l * 5) % 11 < l) continue; const p = place((i + l * .4) / 90 * Math.PI * 2 + spin * .5, .9 + l * .06); if ((p.z < 0) !== back) continue; quad(Math.round(p.x / 3) * 3, Math.round(p.y / 3) * 3, 3, 3, l < 3 && !back ? [.953, .937, .902, 1] : [...c3, 1]); }
      const mine = o.playing(); discs.map((d, i) => ({ d, p: place(at(i)), n: near(i) })).filter(x => x.d.ok && (x.p.z < 0) === back && x.n > .001).sort((a, b) => a.n - b.n).forEach(({ d, p, n }) => {
        const e = n ** 1.6, on = mine === d.i, s = SMALL + (BIG - SMALL) * e + (on ? 4 * beat : 0), x = p.x - s / 2, y = p.y - s / 2, f = on ? 4 : 2; d.hit = { x, y, s, z: n };
        quad(x - f, y - f, s + 2 * f, s + 2 * f, on ? [1, .384, .251, 1] : [.051, .051, .047, 1]); gl.uniform1f(Q.px, n > .86 ? 0 : Math.round(9 + 34 * n * n)); gl.bindTexture(gl.TEXTURE_2D, d.tex); quad(x, y, s, s, null, .45 + .55 * Math.min(1, n * 1.25)); gl.uniform1f(Q.px, 0); });
    }
    // it settles on one cover at a time: on what is playing, else it moves on by itself every few seconds
    function turn(now, dt) {
      if (!discs.length || (drag && drag.moved)) return; const pl = o.playing(), d = discs.findIndex(x => x.i === pl);
      if (pl !== want) { want = pl; if (d >= 0) aim(d); } if (goal == null) aim(nearest());
      if (d < 0 && n > 1 && now > nextAt && now - touched > 9000 && !calm.matches) { if (nextAt) for (let k = 1; k <= n; k++) { const i = ((nearest() + k) % n + n) % n; if (discs[i].ok) { goal = spin - k * STEP + wrap(FRONT - at(nearest())); break; } } nextAt = now + 4200; }
      spin = calm.matches ? goal : spin + (goal - spin) * (1 - Math.exp(-dt * 7));
    }
    function draw(now) {
      if (reel) reel.step(now);
      if (!shot) return; if (!began) { began = now; box.classList.add('on'); }
      // their chin just above the front cover; a head that the photo itself cuts off goes against the top edge
      const f = shot.face, up = f && f[4] > .04, sc = Math.max(W * 1.06 / shot.w, up ? (H - 24) / shot.h : 0), w = shot.w * sc, h = shot.h * sc, y = !f ? (h > H + 24 ? -12 : Math.max(-12, H - h + 12)) : up ? -4 : Math.max(H - h - 24, Math.min(o.sat + 40, cy + RY - BIG / 2 - 6 - (f[1] + f[3]) * h)), inn = calm.matches ? 1 : Math.min(1, (now - began) / 700), beat = o.beat();
      gl.useProgram(A.p); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, wt); gl.activeTexture(gl.TEXTURE0);
      const pass = l => { gl.useProgram(A.p); gl.bindTexture(gl.TEXTURE_2D, vt); gl.uniform4f(A.box, 0, 0, W, H); gl.uniform2f(A.R, W, H); gl.uniform1i(A.vid, 0); gl.uniform1i(A.wall, 1); gl.uniform4f(A.at, f && w > W ? Math.min(0, Math.max(W - w, W / 2 - (f[0] + f[2] / 2) * w)) : (W - w) / 2, y, w, h); gl.uniform1f(A.full, shot.cut ? 2 / 3 : 1); gl.uniform1f(A.layer, l); gl.uniform1f(A.in1, inn); gl.uniform1f(A.fadeY, H - 104); gl.uniform1f(A.beat, beat); gl.uniform3f(A.tint, ...tint); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
      if (front >= 0 && discs[front].tint) tint = tint.map((x, i) => x + (discs[front].tint[i] - x) * .12);
      pass(0); ring(true, beat); pass(1); ring(false, beat);
      const k = discs.length ? nearest() : -1; if (k !== front) { const first = front < 0; front = k; o.onFront(discs[k], !first && !!drag); }
    }
    const moving = () => !!reel || drag || Math.abs(goal - spin) > .002 || performance.now() - began < 800;
    function frame(now) {
      raf = 0; if (dead) return; if (!box.isConnected) return stop(); if (!seen || document.hidden || o.busy()) { if (reel) reel.on = false; return; }
      const slow = window.OrbitPace && window.OrbitPace.fps < 20;
      if (now - last >= 1000 / (slow ? 15 : 24) - 3) { const dt = Math.min(.1, (now - last) / 1000); last = now; turn(now, dt); draw(now); }
      if (!calm.matches || moving()) raf = requestAnimationFrame(frame);
    }
    function once() { if (!raf && !dead) raf = requestAnimationFrame(frame); }
    const go = () => { if (!dead) once(); };
    function stop() { if (dead) return; dead = true; cancelAnimationFrame(raf); io.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', go); drop(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    function drop() { if (reel) reel.end(); reel = null; }
    // a clip: pictures one after the other, forwards and then backwards. The next few are unpacked ahead of time, away from the page.
    function film(p) {
      const N = p.pages.length, turn = i => { const r = i % (2 * N - 2); return r < N ? r : 2 * N - 2 - r; }, have = new Map(); let i = -1, due = 0, over = false;
      const more = () => { for (let k = 1; k <= 4; k++) { const j = i + k; if (have.has(j)) continue; have.set(j, null); createImageBitmap(p.pages[turn(j)]).then(b => { if (over || j <= i) b.close(); else have.set(j, b); }, () => have.delete(j)); } };
      more();
      return { on: false, step(now) { this.on = true; const b = have.get(i + 1); if (now < due - 4 || !b) return; due = Math.max(now, due + 1000 / p.fps) > now + 120 || now - due > 120 ? now + 1000 / p.fps : due + 1000 / p.fps; put(vt, b); b.close(); have.delete(++i); more(); }, end() { over = true; for (const b of have.values()) if (b) b.close(); have.clear(); } };
    }
    const io = new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; go(); }); io.observe(box);
    const mo = new MutationObserver(go); mo.observe(document.getElementById('player'), { attributes: true, attributeFilter: ['class'] }); document.addEventListener('visibilitychange', go);
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); dead = true; box.classList.remove('on'); io.disconnect(); mo.disconnect(); drop(); });
    // thumbs: sideways only, so the page still scrolls
    const hits = (x, y) => discs.map((d, i) => ({ ...d, n: i })).filter(d => d.hit && d.hit.z > .2 && x > d.hit.x - 10 && x < d.hit.x + d.hit.s + 10 && y > d.hit.y - 10 && y < d.hit.y + d.hit.s + 10).sort((a, b) => b.hit.z - a.hit.z)[0];
    box.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const r = box.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, l: e.clientX, at: e.timeStamp, px: e.clientX - r.left, py: e.clientY - r.top, moved: false }; vel = 0; });
    box.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.l; if (!drag.moved && Math.abs(e.clientX - drag.x) > 8) { drag.moved = true; try { box.setPointerCapture(e.pointerId); } catch { /* gone */ } } if (drag.moved) { spin -= dx / rx; vel = Math.max(-7, Math.min(7, -dx / rx / Math.max(.008, (e.timeStamp - drag.at) / 1000))); once(); } drag.l = e.clientX; drag.at = e.timeStamp; });
    const up = e => {
      if (!drag) return; const d = drag; drag = null; if (!discs.length) return; touched = e.timeStamp;
      if (d.moved) { if (e.type === 'pointercancel' || e.timeStamp - d.at > 80) vel = 0; const was = spin; spin += Math.max(-1.6, Math.min(1.6, vel * .22)); const k = nearest(); spin = was; goal = spin + wrap(FRONT - at(k)); drag = null; return once(); }
      if (e.type === 'pointercancel' || Math.abs(e.clientY - d.y) > 10) return; const h = hits(d.px, d.py); if (h) { if (h.n === front) o.onSong(h.i); else aim(h.n); } once();
    };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    letters(); document.fonts.load('700 60px Term').then(() => { if (!dead) { letters(); once(); } });
    return { stop, redraw: once, state: () => ({ spin, front, began, dead, playing: !!reel && reel.on, cut: !!shot && shot.cut, discs: discs.map(d => d.hit) }),
      // a plain picture, or null: the name and the covers alone
      photo(im) { if (dead || shot) return; if (!im) { im = document.createElement('canvas'); im.width = 4; im.height = 6; im.getContext('2d').fillRect(0, 0, 4, 6); shot = { w: 4, h: 4, cut: true }; } else shot = { w: im.naturalWidth || im.width, h: im.naturalHeight || im.height }; put(vt, im); once(); },
      // what the phone made: one picture or a clip
      async pack(p) {
        const b = await createImageBitmap(p.pages[0]).catch(() => null); if (!b || dead || reel) return b && b.close();
        put(vt, b); shot = { w: b.width, h: b.height * 2 / 3, cut: true, face: p.face }; b.close(); began = 0; if (p.pages.length > 2 && !calm.matches) reel = film(p); once();
      },
      plain(im) { if (dead || reel || !im || (shot && shot.face)) return; shot = null; began = 0; this.photo(im); } };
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
    let sel = d.songs.length ? { i: 0 } : null;
    const live = mount(box, { name: d.a.name || '', songs: d.songs, sat, playing: () => (P.playing ? here() : -1), busy: () => document.getElementById('player').classList.contains('open'), beat: () => (P.playing && here() >= 0 && window.OrbitEar ? OrbitEar.force() : .25), onSong: i => tap(i), onFront: (s, byHand) => { if (!s) return; if (byHand) buzz('light'); sel = s; face(); } });
    function tap(i) { const t = d.songs[i]; if (!t) return; if (current() && current().id === t.id) { buzz('medium'); send('toggle'); } else play(d.songs, i); }
    // the big button always says, and plays, the song on the front cover
    function face() { if (!sel) return; const t = d.songs[sel.i], on = P.playing && here() === sel.i; $('b', pb).innerHTML = OrbitTerm.px(on ? 'pause' : 'play', 3); $('i', pb).textContent = t.title; $('small', pb).textContent = [t.year, t.plays && (/[a-z]{3}/i.test(t.plays) ? t.plays : `${t.plays} plays`)].filter(Boolean).join(', ') || t.album || ''; pb.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${t.title}`); }
    let held = null; pb.onpointerdown = () => { held = sel; }; pb.onclick = () => { const s = held || sel; held = null; if (s) tap(s.i); };   // the song under the thumb when it landed, even if the ring moves on
    face(); if (!d.songs.length) $('.ot-bar', el).hidden = true;
    const top = { el, sync: () => { face(); if (live) live.redraw(); } }; tops.add(top); el._live = live; if (!live) return;
    live.photo(null);
    const ask = kind => (NATIVE() && d.a.name ? fetch(`artist?kind=${kind}&id=${encodeURIComponent(d.id)}&name=${encodeURIComponent(d.a.name)}&art=${encodeURIComponent(d.art)}`).then(async r => (r.ok ? unpack(await r.arrayBuffer()) : null)).catch(() => null) : Promise.resolve(null));
    (async () => {
      const kept = await ask('kept'); if (kept) return live.pack(kept);
      const cut = await ask('photo'); if (cut) await live.pack(cut); else live.plain(await OrbitTerm.load(d.art).catch(() => null));
      if (window.OrbitStill.matches || !el.isConnected) return; ask('clip');   // ready the next time you open them: one picture never turns into another while you look
    })();
  }
  // Wi-Fi only, one at a time while the app is open: the artists you follow and play most are ready before you open them
  async function ahead() {
    if (!NATIVE() || window.OrbitStill.matches) return; const st = await call('stats').catch(() => null), l = [...follows(), ...((st && st.topArtists) || [])].filter((x, i, a) => x.id && a.findIndex(y => y.id === x.id) === i).slice(0, 12);
    for (const x of l) {
      while (document.hidden || P.loading) await new Promise(r => setTimeout(r, 5000));
      const a = await call('artist', x.id).catch(() => null); if (!a || !a.name) continue; const q = `id=${encodeURIComponent(x.id)}&name=${encodeURIComponent(a.name)}&art=${encodeURIComponent(bigArt(a.art))}`;
      for (const k of ['photo', 'clip']) await fetch(`artist?kind=${k}&${q}`).then(r => r.arrayBuffer()).catch(() => null); await new Promise(r => setTimeout(r, 8000));
    }
  }
  setTimeout(ahead, 25000);
  const satOf = () => { const s = document.createElement('div'); s.style.cssText = 'position:absolute;visibility:hidden;height:var(--sat)'; document.body.append(s); const h = s.offsetHeight; s.remove(); return h; };
  return { html, wire, sync() { for (const t of tops) if (t.el.isConnected) t.sync(); else tops.delete(t); } };
})();
