'use strict';
// Orbit for iPhone, the top of an artist page: the artist cut out in front of their own name in giant letters, with the
// covers of their popular songs circling them, in letters that suit their music (artist-letters.js). The big button always names and plays the cover in front. Drawn as one WebGL picture.
// Most artists have a looping video at Apple Music, or an album with a moving cover: looked up live (ArtistLoop.swift, "ready"), it fills the top,
// with their name over the lower part. An album cover has lettering and a face of its own: it stands whole in the middle, the name under it, no ring.
// For the others:
// The name and the covers are there at once; then the artist comes in: a looping clip from their music video or their photo, cut out
// by the phone itself (ArtistLoop.swift; each picture has its outline under it at half size, white = artist). A photo moves too: it
// sways a little, nearer parts more, against the background. Nobody to cut out: their cover as a turning disc. The plain photo never
// shows, and one picture never turns into another while you look. Holding the picture brings the next pose, and it is remembered.
// The picture stops while the player is open, the page is scrolled past, or the app is off screen.
window.ArtistTop = (() => {
  const $ = (s, e) => e.querySelector(s), NATIVE = () => !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit) || !!window.orbitArtistTest;
  const VS = 'attribute vec2 p;uniform vec4 box;uniform vec2 R;varying vec2 c;varying vec2 q;void main(){q=p;c=box.xy+p*box.zw;gl_Position=vec4(c.x/R.x*2.-1.,1.-c.y/R.y*2.,0,1);}';
  const FS = `precision highp float;varying vec2 c;uniform vec2 R;uniform sampler2D vid,wall,bg,dep;uniform vec4 at;uniform float mode,ph,full,layer,in1,fadeY,beat;uniform vec3 tint;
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
 vec4 n=texture2D(wall,c/R);o=o*(1.-n.a)+n.rgb;if(out1)o=INK;gl_FragColor=vec4(o,1.);}`;
  const FQ = 'precision mediump float;varying vec2 q;uniform sampler2D tex;uniform vec4 col;uniform float dim,px;void main(){vec2 k=px>0.?(floor(q*px)+.5)/px:q;gl_FragColor=col.a>0.?vec4(col.rgb,1.):vec4(texture2D(tex,k).rgb*dim,1.);}';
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
  const FRONT = Math.PI / 2, RY = 36, TILT = .08, BIG = 84, SMALL = 40, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  // o: name, songs [{ art, title }], sat, playing() -> song number or -1, busy(), beat(), onSong(i), onFront(disc, byHand)
  function mount(box, o) {
    const cv = document.createElement('canvas'); cv.className = 'atop-cv'; box.append(cv);
    const gl = cv.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' }); if (!gl) { cv.remove(); return null; }
    const W = box.clientWidth, H = box.clientHeight, D = Math.min(devicePixelRatio || 1, 2), calm = window.OrbitStill, cy = o.sat + 250, rx = W * .41;   // 2 of the screen's 3 pixels: the same look for under half the work
    cv.width = W * D; cv.height = H * D;
    const prog = (f, u) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); const r = { p }; u.split(' ').forEach(n => { r[n] = gl.getUniformLocation(p, n); }); return r; };
    const A = prog(FS, 'box R vid wall bg dep mode ph at full layer in1 fadeY beat tint'), Q = prog(FQ, 'box R tex col dim px');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.viewport(0, 0, cv.width, cv.height); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const tex = () => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([13, 13, 12, 0])); return x; };
    const put = (x, src) => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
    const vt = tex(), wt = tex(), bt = tex(), dt0 = tex();
    let shot = null, reel = null, scene = null, seen = true, dead = false, raf = 0, last = 0, began = 0, spin = .5, vel = 0, drag = null, front = -1, tint = [1, .384, .251], goal = null, touched = -1e9, nextAt = 0, want = null, flung = false;
    // the covers that go round them: popular songs, one per cover
    const discs = o.songs.reduce((l, s, i) => (!s.art || l.some(d => d.art === s.art) ? l : [...l, { art: s.art, i, title: s.title }]), []).slice(0, 7);
    const fetchCover = async (d, k = 0) => {
      const im = await OrbitTerm.load(k % 2 ? smallArt(d.art) : d.art).catch(() => null); if (dead) return;
      if (im) { const c = document.createElement('canvas'), s = Math.min(256, im.naturalWidth), g = c.getContext('2d', { willReadFrequently: true }), m = Math.min(im.naturalWidth, im.naturalHeight); c.width = c.height = s; g.drawImage(im, (im.naturalWidth - m) / 2, (im.naturalHeight - m) / 2, m, m, 0, 0, s, s);
        if (g.getImageData(s >> 1, s >> 1, 1, 1).data[3]) { put(d.tex, c); d.tint = hue(c); d.pic = c; d.ok = true; if (goal != null && !drag && !touched0()) goal = null; return once(); } }
      if (k < 5) setTimeout(() => { if (!dead) fetchCover(d, k + 1); }, 400 * 2 ** k);
    };
    const touched0 = () => touched > 0;
    discs.forEach(d => { d.tex = tex(); fetchCover(d); });
    const n = Math.max(1, discs.length), STEP = Math.PI * 2 / n, at = i => spin + i * STEP, near = i => (1 + Math.cos(at(i) - FRONT)) / 2;
    const place = (a, m = 1) => { const x = Math.cos(a) * rx * m, y = Math.sin(a) * RY * m; return { x: W / 2 + x * Math.cos(TILT) - y * Math.sin(TILT), y: cy + x * Math.sin(TILT) + y * Math.cos(TILT), z: Math.sin(a) }; };
    const nearest = () => discs.reduce((b, d, i) => (!!d.ok === !!discs[b].ok ? near(i) > near(b) : d.ok) ? i : b, 0), aim = i => { goal = spin + wrap(FRONT - at(i)); };
    // the name in the font that suits them: chosen once per artist and kept (artist-letters.js)
    let font = null;
    async function letters() {
      if (!font) return; const at = scene, flat = at && at.cover, side = flat && coverAt(), short = !at && [...o.name].length < 4; await ArtistLetters.load(font, o.name); if (dead || at !== scene) return;
      // over a video on a sheet of its own, as sharp as the screen; else behind the artist, in the picture itself. They stand on the lower edge of their box
      const b = flat ? { x: 16, y: side.y + side.s + 8, w: W - 32, h: H - side.y - side.s - 24 } : at ? { x: 14, y: cy + RY - BIG / 2 - 116, w: W - 28, h: 98 } : short ? { x: 14, y: o.sat + 50, w: W * .3, h: 84 } : { x: 10, y: o.sat + 46, w: W - 20, h: 94 }, K = at ? Math.min(3, devicePixelRatio || 1, Math.sqrt(2.6e5 / (b.w * b.h))) : 2, [c, g] = sheet(W * K, H * K);
      ArtistLetters.draw(g, { name: o.name, font, ink: ArtistLetters.inks(two(), at && !flat ? under(at.im, b) : null), x: b.x * K, y: b.y * K, w: b.w * K, h: b.h * K, dpr: K, align: short ? 0 : 1, fill: !at && !short });
      if (!at) { put(wt, c); return once(); } put(wt, sheet(2, 2)[0]); c.className = 'atop-word'; const old = $('.atop-word', at.box); if (old) old.remove(); at.box.append(c); once();
    }
    // two colours of their cover (skin says little about it)
    let inks = o.inks; function two() {
      if (inks) return inks; const d = discs.find(x => x.pic); if (!d) return [[255, 98, 64], [243, 239, 230]]; const [c, q] = sheet(16, 16); q.drawImage(d.pic, 0, 0, 16, 16); const p = q.getImageData(0, 0, 16, 16).data, l = [];
      for (let i = 0; i < 1024; i += 4) { const [r, g, b] = [p[i], p[i + 1], p[i + 2]], m = Math.max(r, g, b), k = m - Math.min(r, g, b), skin = r > g && g > b && k > 25 && k < 140 && (g - b) / k > .15 && (g - b) / k < .7; l.push([r, g, b, (k * 1.4 + m * .25) * (skin ? .45 : 1)]); } l.sort((a, b) => b[3] - a[3]);
      const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), up = k => { const f = Math.min(3.4, 205 / Math.max(k[0], k[1], k[2], 1)); return [k[0] * f | 0, k[1] * f | 0, k[2] * f | 0]; }; return inks = [up(l[0]), up(l.slice(0, 120).reduce((a, b) => (far(b, l[0]) > far(a, l[0]) ? b : a)))];
    }
    // the colour behind the name on a picture; null when the picture may not be read
    function under(im, b) { try { const [, q] = sheet(8, 4), k = im.naturalWidth / W; q.drawImage(im, b.x * k, b.y * k, b.w * k, b.h * k, 0, 0, 8, 4); const d = q.getImageData(0, 0, 8, 4).data, c = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) c[i % 4] += d[i] / 32; return c; } catch { return null; } }
    // a whole cover: between the two buttons, and as large as leaves room for the name
    const coverAt = () => { const s = Math.min(W - 92, H - o.sat - 112); return { s, x: (W - s) / 2, y: o.sat }; };
    // how dark and how colourful their covers are, 0 to 1
    const mood = () => { const l = discs.filter(d => d.pic); if (!l.length) return null; let v = 0, s = 0, n = 0; for (const d of l) { const [c, g] = sheet(12, 12); g.drawImage(d.pic, 0, 0, 12, 12); const p = g.getImageData(0, 0, 12, 12).data; for (let i = 0; i < p.length; i += 4) { const hi = Math.max(p[i], p[i + 1], p[i + 2]), lo = Math.min(p[i], p[i + 1], p[i + 2]); v += hi / 255; s += (hi - lo) / 255; n++; } } return [v / n, s / n]; };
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
      if (d < 0 && n > 1 && now > nextAt && now - touched > 9000 && !calm.matches && !(scene && scene.cover)) { if (nextAt) for (let k = 1; k <= n; k++) { const i = ((nearest() + k) % n + n) % n; if (discs[i].ok) { goal = spin - k * STEP + wrap(FRONT - at(nearest())); break; } } nextAt = now + 4200; }
      spin = calm.matches ? goal : spin + (goal - spin) * (1 - Math.exp(-dt * (flung ? 3.2 : 7)));
    }
    function draw(now) {
      if (reel) reel.step(now);
      if (scene) gl.clear(gl.COLOR_BUFFER_BIT); if (!shot) return; if (!began) { began = now; box.classList.add('on'); }
      // their chin just above the front cover; a head that the photo itself cuts off goes against the top edge
      const f = shot.face, up = f && f[4] > .04, sc = Math.max(W * 1.06 / shot.w, up ? (H - 24) / shot.h : 0), w = shot.w * sc, h = shot.h * sc, y = !f ? (h > H + 24 ? -12 : Math.max(-12, H - h + 12)) : up ? -4 : Math.max(H - h - 24, Math.min(o.sat + 40, cy + RY - BIG / 2 - 6 - (f[1] + f[3]) * h)), inn = calm.matches ? 1 : Math.min(1, (now - began) / 700), beat = o.beat();
      gl.useProgram(A.p); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, wt); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bt); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, dt0); gl.activeTexture(gl.TEXTURE0);
      const M = scene ? 3 : shot.mode || 0, R0 = Math.min(W * .32, (cy + RY - BIG / 2 - 6 - o.sat - 44) / 2), rect = M === 2 ? [W / 2 - R0, cy + RY - BIG / 2 - 6 - 2 * R0, 2 * R0, 2 * R0] : [f && w > W ? Math.min(0, Math.max(W - w, W / 2 - (f[0] + f[2] / 2) * w)) : (W - w) / 2, y, w, h];
      const pass = l => { gl.useProgram(A.p); gl.bindTexture(gl.TEXTURE_2D, vt); gl.uniform4f(A.box, 0, 0, W, H); gl.uniform2f(A.R, W, H); gl.uniform1i(A.vid, 0); gl.uniform1i(A.wall, 1); gl.uniform1i(A.bg, 2); gl.uniform1i(A.dep, 3); gl.uniform1f(A.mode, M); gl.uniform1f(A.ph, calm.matches || !M || M === 3 ? 0 : (now - began) / (M === 2 ? 8000 : 5000) * Math.PI * 2 % (Math.PI * 2)); gl.uniform4f(A.at, ...rect); gl.uniform1f(A.full, 2 / 3); gl.uniform1f(A.layer, l); gl.uniform1f(A.in1, inn); gl.uniform1f(A.fadeY, scene && scene.cover ? H - 1 : H - 104); gl.uniform1f(A.beat, beat); gl.uniform3f(A.tint, ...tint); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
      if (front >= 0 && discs[front].tint) tint = tint.map((x, i) => x + (discs[front].tint[i] - x) * .12);
      pass(0); if (!scene) { ring(true, beat); pass(1); } if (!(scene && scene.cover)) ring(false, beat); else for (const d of discs) d.hit = null;   // over a video only the covers in front
      const k = discs.length ? nearest() : -1; if (k !== front) { const first = front < 0; front = k; o.onFront(discs[k], !first && !!drag); }
    }
    const moving = () => !!reel || drag || Math.abs(goal - spin) > .002 || performance.now() - began < 800;
    let was = null;
    function roll(on) { const v = scene && scene.v; if (!v || scene.on === on) return; scene.on = on; if (on) { const s = scene, p = v.play(); if (p) p.catch(() => { if (scene === s && s.on) { s.on = false; s.box.classList.add('drift'); } }); } else v.pause(); }   // Low Power Mode plays nothing by itself: then the still moves a little
    function unscene() { if (!scene) return; const { v, box: b } = scene; scene = null; if (v) { v.pause(); v.removeAttribute('src'); v.load(); } b.remove(); letters(); }
    function frame(now) {
      raf = 0; if (dead) return; if (!box.isConnected) return stop(); if (!seen || document.hidden || o.busy()) { if (reel) reel.on = false; roll(false); return; } roll(true);
      const slow = window.OrbitPace && window.OrbitPace.fps < 20;
      const hand = drag || (goal != null && Math.abs(goal - spin) > .01);   // under a finger every picture counts
      if (now - last >= 1000 / (hand ? 60 : slow ? 15 : 24) - 3) { const dt = Math.min(.1, (now - last) / 1000); last = now; turn(now, dt); if (!scene || moving() || o.playing() >= 0 || o.playing() !== was) draw(now); was = o.playing(); }
      if (!calm.matches || moving()) raf = requestAnimationFrame(frame);
    }
    function once() { if (!raf && !dead) raf = requestAnimationFrame(frame); }
    const go = () => { if (!dead) once(); };
    function stop() { if (dead) return; dead = true; cancelAnimationFrame(raf); io.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', go); drop(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
    function drop() { if (reel) reel.end(); reel = null; unscene(); }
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
    let hold = 0;
    box.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const r = box.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, l: e.clientX, at: e.timeStamp, px: e.clientX - r.left, py: e.clientY - r.top, moved: false }; vel = 0; flung = false; clearTimeout(hold); hold = setTimeout(() => { if (drag && !drag.moved) { drag = null; o.onHold(); } }, 520); });
    box.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.l; if (!drag.moved && Math.abs(e.clientX - drag.x) > 5) { if (scene && scene.cover) { clearTimeout(hold); drag = null; return; } drag.moved = true; clearTimeout(hold); try { box.setPointerCapture(e.pointerId); } catch { /* gone */ } } if (drag.moved) { const by = -dx / rx * 1.7; spin += by; vel += (Math.max(-14, Math.min(14, by / Math.max(.008, (e.timeStamp - drag.at) / 1000))) - vel) * .5; once(); } drag.l = e.clientX; drag.at = e.timeStamp; });
    const up = e => {
      clearTimeout(hold);
      if (!drag) return; const d = drag; drag = null; if (!discs.length) return; touched = e.timeStamp;
      if (d.moved) { if (e.type === 'pointercancel' || e.timeStamp - d.at > 80) vel = 0; const was = spin; spin += Math.max(-5.5, Math.min(5.5, vel * .34)); flung = Math.abs(vel) > 2; const k = nearest(); spin = was; goal = spin + wrap(FRONT - at(k)); drag = null; return once(); }
      if (e.type === 'pointercancel' || Math.abs(e.clientY - d.y) > 10) return; const h = hits(d.px, d.py); if (h) { if (h.n === front) o.onSong(h.i); else aim(h.n); } once();
    };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    (async () => { const f = await o.font(async () => { for (let k = 0; k < 24 && !dead && discs.length && !discs[0].pic; k++) await new Promise(r => setTimeout(r, 50)); return mood(); }, () => discs.some(d => d.pic) && two()); if (!dead && f) { font = f; letters(); } })();
    return { stop, redraw: once, state: () => ({ spin, front, began, dead, playing: !!reel && reel.on, cut: !!shot && (!!shot.face || shot.mode === 2), mode: scene ? 3 : shot && shot.mode, cover: !!scene && scene.cover, film: !!scene && scene.box.classList.contains('live'), dots: !!shot && !!shot.dots, font: font && ArtistLetters.id(font), discs: discs.map(d => d.hit) }),
      // the name and the covers alone, until there is something cut out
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
      // what Apple made: the still it starts from, then the video itself on top of it. False when the still doesn't come.
      async film(r, cell, still = () => true) {
        const im = new Image(); im.alt = ''; im.src = r.still; try { await im.decode(); } catch { return false; } if (dead) return true; if (!still()) return false;
        drop(); const b = document.createElement('div'); b.className = `atop-film${r.cover ? ' cover' : ''}`; if (r.cover) { const { s, x, y } = coverAt(), [back, g] = sheet(40, 40); g.drawImage(im, 0, 0, 40, 40); back.className = 'atop-back'; b.append(back); b.style.setProperty('--at', `${y}px auto auto ${x}px`); b.style.setProperty('--s', `${s}px`); } b.append(im); cv.before(b); scene = { box: b, im, v: null, on: false, cover: !!r.cover }; shot = { w: 1, h: 1, mode: 3 }; began = 0; letters();
        if (!calm.matches) {
          const v = scene.v = document.createElement('video'), mine = scene, from = [...new Set([cell ? r.small : r.video, r.list].filter(Boolean))]; v.muted = v.defaultMuted = v.loop = v.playsInline = true; for (const a of ['muted', 'playsinline', 'disablepictureinpicture', 'disableremoteplayback']) v.setAttribute(a, ''); v.preload = 'auto'; b.append(v);
          const next = () => { if (scene !== mine) return; const u = from.shift(); if (!u) { v.remove(); mine.v = null; b.classList.remove('live'); b.classList.add('drift'); return; } mine.on = false; v.src = u; once(); };   // the whole list of streams when the one chosen won't play
          v.addEventListener('error', () => { console.warn(`artist video: ${v.error ? v.error.code : ''}`); next(); }); v.addEventListener('timeupdate', () => { if (v.currentTime > 0) { b.classList.remove('drift'); b.classList.add('live'); } }); next();
        }
        once(); return true;
      },
      // what the phone made: one picture or a clip
      async pack(p) {
        const b = await createImageBitmap(p.pages[0]).catch(() => null); if (!b || dead) { if (b) b.close(); return !!b; }
        drop(); const still = p.pages.length < 3 || calm.matches; if (still) { const l = parts(b); put(bt, l.back); put(dt0, l.near); }
        put(vt, b); shot = { w: b.width, h: b.height * 2 / 3, face: p.face, mode: still ? 1 : 0 }; b.close(); began = 0; if (!still) reel = film(p); once(); return true;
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
    let sel = d.songs.length ? { i: 0 } : null, next = null;
    const live = mount(box, { name: d.a.name || '', songs: d.songs, sat, playing: () => (P.playing ? here() : -1), busy: () => document.getElementById('player').classList.contains('open'), beat: () => (P.playing && here() >= 0 && window.OrbitEar ? OrbitEar.force() : .25), inks: (looks()[d.id] || {}).two, font: (mood, inks) => fontOf(d, mood, inks), onHold: () => next && next(), onSong: i => tap(i), onFront: (s, byHand) => { if (!s) return; if (byHand) buzz('light'); sel = s; face(); } });
    function tap(i) { const t = d.songs[i]; if (!t) return; if (current() && current().id === t.id) { buzz('medium'); send('toggle'); } else play(d.songs, i); }
    // the big button always says, and plays, the song on the front cover
    function face() { if (!sel) return; const t = d.songs[sel.i], on = P.playing && here() === sel.i; $('b', pb).innerHTML = OrbitTerm.px(on ? 'pause' : 'play', 3); $('i', pb).textContent = t.title; $('small', pb).textContent = [t.year, t.plays && (/[a-z]{3}/i.test(t.plays) ? t.plays : `${t.plays} plays`)].filter(Boolean).join(', ') || t.album || ''; pb.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${t.title}`); }
    let held = null; pb.onpointerdown = () => { held = sel; }; pb.onclick = () => { const s = held || sel; held = null; if (s) tap(s.i); };   // the song under the thumb when it landed, even if the ring moves on
    face(); if (!d.songs.length) $('.ot-bar', el).hidden = true;
    const top = { el, sync: () => { face(); if (live) live.redraw(); } }; tops.add(top); el._live = live; if (!live) return;
    live.open(); let pose = poses()[d.id] || 0, busy = true, stand = '';   // stand: what is there instead of a picture the phone made
    const ask = kind => (NATIVE() && d.a.name ? fetch(query(kind, d.id, d.a.name, d.art, d.songs, pose)).then(async r => (r.ok ? unpack(await r.arrayBuffer()) : null)).catch(() => null) : Promise.resolve(null));
    // what Apple has moving for them; null: nothing, or no answer
    const ready = () => (NATIVE() && d.a.name ? fetch(query('ready', d.id, d.a.name, '', [])).then(r => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null)), pause = ms => new Promise(r => setTimeout(r, ms, null));
    const show = async cut => { if (cut && await live.pack(cut).catch(() => false)) return; stand = 'dots'; const own = d.art && await OrbitTerm.load(d.art).catch(() => null); if (own && live.dots(own)) return; stand = 'record'; for (const u of [d.songs[0] && d.songs[0].art, d.art]) { const im = u && await OrbitTerm.load(u).catch(() => null); if (im) return live.disc(im); } };
    (async () => {
      const t0 = performance.now(), look = ready(); let photo = null, film = await Promise.race([look.then(r => r || 0), pause(2500)]);
      if (film === null) { photo = ask('photo'); film = await Promise.race([look, pause(ArtistTop.look || 6000)]); }   // slow net: their photo is made meanwhile
      let wait = true; if (film && await Promise.race([live.film(film, net === 'cell', () => wait), pause(5000)])) { pose = 0; busy = false; return; }   // it wins over everything the phone made, a pose picked earlier included
      wait = false; const kept = !pose && await ask('kept'); if (kept && await live.pack(kept).catch(() => false)) { busy = false; return; }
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
    const A = ArtistLetters, name = d.a.name || '', was = A.find((looks()[d.id] || {}).f); if (was) return was; if (!name) return null;
    const M = window.OrbitMeta, said = ArtistPick.said(d.a.about), kind = said || (M && d.songs[0] ? await Promise.race([M.genre(d.songs[0]).catch(() => ''), new Promise(r => setTimeout(r, 500, ''))]) : ''), m = await mood();
    const y = [...(d.a.albums || []), ...d.songs].map(x => +String(x.year || '').slice(0, 4)).filter(x => x > 1900).sort((a, b) => a - b), f = await A.choose({ name, bio: d.a.about, genres: kind ? [kind] : [], mood: m, year: y[y.length >> 1] });
    if (kind && m) { const l = looks(); l[d.id] = { f: A.id(f), two: inks() || undefined }; try { localStorage.setItem(LOOKS, JSON.stringify(l)); } catch { /* full */ } } return f;
  }
  // Wi-Fi only, one at a time while the app is open: the artists you follow and play most are ready before you open them
  // First what Apple has moving for them, which is only looked up; who has that needs no more. Then the others' photos (a second each, between songs), so a page never waits for one; then the clips, only with nothing playing.
  // Apple answers about 20 questions a minute, hence the pauses. What is there already is skipped.
  async function ahead() {
    if (!NATIVE() || window.OrbitStill.matches) return; const mine = await call('libraryArtists').catch(() => []), l = [...follows(), ...(mine || [])].filter((x, i, a) => x.id && a.findIndex(y => y.id === x.id) === i).slice(0, 24), wait = ms => new Promise(r => setTimeout(r, ms)), know = new Map(), left = [];
    for (const x of l) if (!await fetch(query('have', x.id, x.name || '', '', [])).then(r => r.ok).catch(() => false)) left.push(x);
    const has = new Set();
    for (const k of ['ready', 'photo', 'clip']) for (const x of left) {
      if (has.has(x.id)) continue;
      while (document.hidden || P.loading || net === 'cell' || (k === 'clip' && P.playing)) await wait(5000);
      if (k === 'ready') { const r = x.name && await fetch(query(k, x.id, x.name, '', [])).then(r => (r.ok ? r.json() : null)).catch(() => null); if (r) { has.add(x.id); new Image().src = r.still; } await wait(ahead.pause || 4000); continue; }
      if (!know.has(x.id)) know.set(x.id, await call('artist', x.id).catch(() => null)); const a = know.get(x.id); if (!a || !a.name) continue;
      await fetch(query(k, x.id, a.name, bigArt(a.art), a.songs)).then(r => r.arrayBuffer()).catch(() => null); await wait(ahead.pause || 8000);
    }
  }
  let net = ''; { const f = window.orbitNet; window.orbitNet = e => { net = String((e && e.kind) || ''); if (f) f(e); }; }
  setTimeout(ahead, 25000);
  const satOf = () => { const s = document.createElement('div'); s.style.cssText = 'position:absolute;visibility:hidden;height:var(--sat)'; document.body.append(s); const h = s.offsetHeight; s.remove(); return h; };
  return { html, wire, ahead, sync() { for (const t of tops) if (t.el.isConnected) t.sync(); else tops.delete(t); } };
})();
