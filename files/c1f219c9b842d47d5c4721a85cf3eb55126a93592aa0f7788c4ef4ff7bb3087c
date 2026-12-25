'use strict';
// Orbit Lab: procedural backgrounds behind Now playing (Lab › Background). Raw WebGL2, one full-screen pass, original
// shaders (ported from the D3 visual lab). Pulsar (stage.js, 2D canvas) stays the default and the fallback: if WebGL2 is
// missing, a shader fails to compile, or the GPU context is lost, stage.js simply draws Pulsar again.
//
// Cost control, independent of playback: drawn only while Now playing is open and the page is visible (stage.js drives
// it from its own frame loop), at about half the screen's pixels, at most 30 frames a second (24 for Liquid metal), and
// a single frame per song when Motion is Still. The audio is never touched.
// Inputs, the same for every scene: time, the beat pulse and energy from stage.js (window.stagePulse: the measured tempo
// when VibeAnalyzer has one, otherwise the decorative pulse), 8 smooth simulated bands (decorative: the phone cannot hear
// the hidden player), three colours and a 128 px blurred copy of the cover, and the seam colour.
(function () {
  const IDS = ['pigment', 'dye', 'caustics', 'haze', 'nebula', 'mercury'];   // Lab round 2: Riot press and Pulsar rings removed (their shaders stay below, unused)
  const PRE = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT, uBeat, uEnergy, uSpeed, uInt, uReact, uCap;
uniform vec4 uB0, uB1; uniform vec3 uC0, uC1, uC2, uSeam; uniform vec2 uPtr, uCtr; uniform vec2 uZone; uniform sampler2D uCover;
out vec4 o;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float v=0., a=.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ v+=a*n2(p); p=m*p; a*=.5; } return v; }
float band(int i){ return i<4 ? uB0[i] : uB1[i-4]; }
float T(){ return uT*uSpeed; }
float R(){ return uReact; }
`;
  const SC = {
    pigment: `vec3 scene(vec2 uv, vec2 p){
    float t=T()*.05; vec2 q=uv-.5; float a=t*.6; q=mat2(cos(a),-sin(a),sin(a),cos(a))*q*(1.15-.1*uEnergy*R());
    vec2 w=vec2(fbm(q*2.+t), fbm(q*2.-t+4.))-.5;
    vec3 c1=texture(uCover, q*.8+.5+w*.35).rgb, c2=texture(uCover, -q*.6+.5+w*.5).rgb;
    vec3 c=mix(c1,c2,.5+.5*sin(t*2.+w.x*4.));
    c=mix(vec3(dot(c,vec3(.33))),c,1.25); return c*(.55+.25*uInt)+uBeat*R()*.04;
  }`,
    dye: `vec3 scene(vec2 uv, vec2 p){
    float t=T()*.08; vec2 q=p*1.4;
    for(int i=0;i<3;i++){ q+=vec2(fbm(q+t+float(i)), fbm(q-t*1.3+float(i)*3.1))*.9-.45; }
    float f=fbm(q*1.3);
    float bt=fract(uT*uSpeed/2.4); float rings=smoothstep(.02,0.,abs(length(p-uCtr)-bt*1.6))*(1.-bt)*R();
    vec3 c=mix(uC0,uC1,smoothstep(.3,.55,f)); c=mix(c,uC2,smoothstep(.55,.75,f)); c=mix(c,uSeam,smoothstep(.72,.8,f)*.8*uInt);
    c+=uSeam*rings*.5; c*= .45+.4*smoothstep(1.4,.2,length(p)); return c;
  }`,
    caustics: `vec2 vor(vec2 x){ vec2 n=floor(x), f=fract(x); float d1=8., d2=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 o=vec2(h21(n+g), h21(n+g+19.)); o=.5+.5*sin(uT*uSpeed*.5+6.2831*o); float d=length(g+o-f); if(d<d1){ d2=d1; d1=d; } else if(d<d2) d2=d; } return vec2(d1,d2); }
  vec3 scene(vec2 uv, vec2 p){
    float t=T()*.2; vec2 q=p*3.2; q+=vec2(fbm(q*.6+t), fbm(q*.6-t+5.))*.8;
    vec2 v1=vor(q), v2=vor(q*1.7+3.);
    float l=pow(smoothstep(.09,0.,v1.y-v1.x),2.)+.5*pow(smoothstep(.06,0.,v2.y-v2.x),2.);
    vec3 floorc=mix(uC0*.22, uC1*.3, uv.y)+.02;
    return floorc*(1.-.3*l) + mix(uSeam,vec3(1),.25)*l*(.45+.55*uInt)*(1.+uBeat*R()*.4);
  }`,
    haze: `vec3 scene(vec2 uv, vec2 p){
    float t=T()*.06; vec2 src=vec2(-.15+uPtr.x*.1,1.2);
    vec2 d=p-src; float ang=atan(d.x,-d.y); float cone=smoothstep(.32,.0,abs(ang+.12))*smoothstep(2.6,.2,length(d));
    float fog=fbm(p*2.2+vec2(t,t*.4))*.7+fbm(p*5.-t)*.3;
    float beam=cone*(.35+fog*.9)*(1.+(uEnergy*.4+uBeat*.35)*R());
    float dust=0.; for(int k=0;k<3;k++){ vec2 g=p*vec2(28.,28.)*(1.+float(k)*.6)+vec2(0.,uT*(.03+.02*float(k))*uSpeed); vec2 id=floor(g); float r=h21(id+float(k)); vec2 f=fract(g)-.5-vec2(r-.5,fract(r*7.)-.5)*.6; dust+=smoothstep(.06,.0,length(f))*step(.82,r)*cone; }
    vec3 c=uC0*.08 + mix(uSeam,vec3(1),.35)*beam*(.6+.6*uInt) + dust*.8; c+=fog*.05*uC1; return c;
  }`,
    nebula: `vec3 scene(vec2 uv, vec2 p){
    float t=T()*.02; vec2 pp=p+uPtr*.06;
    float n=fbm(pp*1.6+vec2(t,-t)); float m=fbm(pp*3.-vec2(t*1.4,0.)+n);
    vec3 c=mix(vec3(.01,.01,.03), uC0*.9+.03, smoothstep(.3,.7,n)); c=mix(c,uC1*1.1,smoothstep(.45,.75,m)*.75); c+=uSeam*pow(smoothstep(.35,.8,m*n*1.6),2.)*(.6+.8*uInt);
    vec2 sp=p+uPtr*.02; float s=0.; for(int k=0;k<2;k++){ vec2 g=sp*(60.+float(k)*50.); vec2 id=floor(g); float r=h21(id+float(k)*7.); float tw=.6+.4*sin(uT*2.*r+r*30.); s+=smoothstep(.08,.0,length(fract(g)-.5))*step(.97,r)*tw; }
    return c+s*(.7+uBeat*R()*.4);
  }`,
    halftone: `vec3 scene(vec2 uv, vec2 p){
    float t=T()*.07; float cell=.03; mat2 r=mat2(.966,-.259,.259,.966);
    vec3 paper=vec3(.96,.93,.86)*(.92+.08*n2(p*400.));
    vec3 ink=paper;
    for(int k=0;k<3;k++){ vec2 off=vec2(float(k)*.006+uBeat*R()*.004, -float(k)*.004); vec2 gg=r*((p+off)/cell); vec2 id=floor(gg)+.5; vec2 cp=(transpose(r)*id)*cell;
      float v=fbm(cp*1.4+vec2(t*(1.+float(k)*.3),-t)+float(k)*2.); v=smoothstep(.35,.75,v)*(.8+.4*uEnergy*R())+uBeat*R()*.08;
      float d=length(fract(gg)-.5); float dt=smoothstep(.02,0.,d-v*.62);
      vec3 cc=k==0? vec3(1.,.18,.53) : k==1 ? vec3(.78,1.,.18) : vec3(.07,.07,.1);
      ink=mix(ink, ink*cc, dt*(k==2?.9:.85)); }
    return mix(paper,ink,uInt*.5+.5)*.9;
  }`,
    mercury: `float sdS(vec3 p, float r){ return length(p)-r; }
    float smin(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
    float map(vec3 p){ float t=T()*.4; float d=1e3; for(int i=0;i<5;i++){ float fi=float(i); vec3 c=vec3(sin(t*(.7+fi*.13)+fi*2.)*.8, .55+cos(t*(.5+fi*.17)+fi)*.45, sin(t*.3+fi)*.5); d=smin(d, sdS(p-c, .42+.12*band(i)*R()+.06*uBeat*R()), .55); } return d; }
    vec3 envc(vec3 r){ float y=r.y*.5+.5; vec3 c=mix(vec3(.06), mix(uC0,vec3(1.),.5), pow(y,1.5)); c+=smoothstep(.96,.99,abs(r.x*.7+r.y*.3))*1.6; c+=uSeam*smoothstep(.9,.99,-r.y)*.8; c+=smoothstep(.985,.995,r.z)*2.; return c; }
    vec3 scene(vec2 uv, vec2 p){
      vec3 ro=vec3(0,0,3.6), rd=normalize(vec3(p*1.1,-1.8)); float t=0.; float hit=0.;
      for(int i=0;i<48;i++){ float d=map(ro+rd*t); if(d<.003){hit=1.;break;} t+=d; if(t>8.) break; }
      vec3 bg=mix(uC0*.08, uC1*.18, uv.y);
      if(hit<.5) return bg;
      vec3 q=ro+rd*t; vec2 e=vec2(.003,0); vec3 n=normalize(vec3(map(q+e.xyy)-map(q-e.xyy), map(q+e.yxy)-map(q-e.yxy), map(q+e.yyx)-map(q-e.yyx)));
      vec3 r=reflect(rd,n); float fr=pow(1.-max(0.,dot(n,-rd)),3.); return envc(r)*(.6+.3*uInt)+fr*.3;
    }`,
    rings: `vec3 scene(vec2 uv, vec2 p){
    vec2 d=p-uCtr; float r=length(d), a=atan(d.y,d.x);
    float w=0.; for(int i=0;i<8;i++){ float fi=float(i); float rr=fract(uT*uSpeed*.08+fi/8.)*1.8; float wob=band(i)*.08*R()*sin(a*(3.+fi)+uT*uSpeed); w+=smoothstep(.012,0.,abs(r-rr-wob))*(1.-rr/1.8); }
    return uC0*.05 + uSeam*w*(.6+.8*uInt) + uSeam*.15*exp(-r*3.)*(1.+uBeat*R());
  }`,
  };
  const MAIN = `
void main(){
  vec2 fc=gl_FragCoord.xy; vec2 uv=fc/uRes; vec2 p=(fc-.5*uRes)/uRes.y;
  vec3 col=scene(uv,p);
  // legibility: inside the controls' band (uZone, from the bottom) the brightness is capped, so text always reads
  float zone=smoothstep(uZone.y+.1,uZone.y,uv.y);
  float l=dot(col,vec3(.2126,.7152,.0722)); col*=mix(1., min(1., uCap/max(l,1e-3)), zone);
  col+=(h21(fc+fract(uT)*91.)-.5)*.02;
  o=vec4(col,1.);
}`;
  const VS = '#version 300 es\nin vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }';
  const UNI = ['uRes', 'uT', 'uBeat', 'uEnergy', 'uSpeed', 'uInt', 'uReact', 'uCap', 'uB0', 'uB1', 'uC0', 'uC1', 'uC2', 'uSeam', 'uPtr', 'uCtr', 'uZone', 'uCover'];

  const player = document.getElementById('player');
  let cv = null, gl = null, buf = null, tex = null, progs = {}, broken = new Set(), lost = false, failed = false;
  let coverFor = '', coverKey = '', pal = { c: [[.2, .2, .25], [.4, .3, .3], [.6, .5, .5]], seam: [1, .23, .16] };
  let t = 0, acc = 0, beat = 0, lastBeatN = -1, drawnKey = '', ms = 0, ptr = [0, 0];
  const lab = () => window.OrbitLab;
  const hashId = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

  // which scene: the Lab choice, per song for Shuffle; null = not a WebGL scene (Pulsar, Still art, Black)
  function want() {
    const L = lab(); if (!L) return null;
    let s = L.get('scene');
    if (s === 'shuffle') { const tr = current(); s = IDS[hashId(tr ? tr.id : 'x') % IDS.length]; }
    return IDS.includes(s) ? s : null;
  }
  function mode() { const L = lab(); const s = L ? L.get('scene') : 'pulsar'; return s === 'still' || s === 'black' ? s : want() && !failed && !lost ? 'gl' : 'pulsar'; }

  function ensure() {
    if (failed) return false;
    if (cv && cv.isConnected && gl) return true;
    if (!cv) {
      cv = document.createElement('canvas'); cv.className = 'np-scene'; cv.setAttribute('aria-hidden', 'true');
      gl = cv.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
      if (!gl) { failed = true; return false; }
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; progs = {}; }, false);
      cv.addEventListener('webglcontextrestored', () => { lost = false; init(); coverKey = ''; coverDone = ''; }, false);
      init();
    }
    player.prepend(cv);
    return true;
  }
  function init() {
    buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 40, 48, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
  }
  function prog(id) {
    if (progs[id]) return progs[id];
    if (broken.has(id)) return null;
    try {
      const mk = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(id + ': ' + gl.getShaderInfoLog(sh)); return sh; };
      const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, PRE + SC[id] + MAIN));
      gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
      const U = {}; UNI.forEach(n => { U[n] = gl.getUniformLocation(p, n); });
      return (progs[id] = { p, U });
    } catch (e) { console.warn('[scenes]', e.message); broken.add(id); return null; }
  }
  function size() {
    const L = lab(), w = innerWidth, h = innerHeight;
    const k = want() === 'mercury' ? 0.42 : 0.55;   // a little over half the pixels (the scenes are soft by design)
    const d = Math.min(2, devicePixelRatio || 1) * k * (L && L.get('motion') === 'still' ? 0.8 : 1);
    const W = Math.max(2, Math.round(w * d)), H = Math.max(2, Math.round(h * d));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; drawnKey = ''; }
  }

  // ---- the cover: a 128 px blurred copy for the texture, and three colours from it
  const rgbHex = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? [m[1] / 255, m[2] / 255, m[3] / 255] : null; };
  function cssColour(str) { const g = document.createElement('canvas').getContext('2d'); g.fillStyle = '#ff3b2a'; g.fillStyle = str; const v = g.fillStyle; if (v[0] === '#') { const n = parseInt(v.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; } return rgbHex(v) || [1, .23, .16]; }
  function bitmapOf(url) {
    if (!url) return Promise.resolve(null);
    const src = /^https:\/\//.test(url) ? `net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 20 }))}` : url;
    return fetch(src).then(r => (r.ok ? r.blob() : null)).then(b => (b && b.size > 200 ? createImageBitmap(b) : null)).catch(() => null);
  }
  function palette(g) {
    // three colours: k-means on 16x16, seeded from dark, mid and light
    const d = g.getImageData(0, 0, 16, 16).data, px = [];
    for (let i = 0; i < d.length; i += 4) px.push([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]);
    const lum = c => c[0] * .2126 + c[1] * .7152 + c[2] * .0722;
    px.sort((a, b) => lum(a) - lum(b));
    let cs = [px[Math.floor(px.length * .15)], px[Math.floor(px.length * .5)], px[Math.floor(px.length * .85)]].map(c => c.slice());
    for (let it = 0; it < 6; it++) {
      const sum = cs.map(() => [0, 0, 0, 0]);
      for (const p of px) { let bi = 0, bd = 9; cs.forEach((c, j) => { const dd = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2; if (dd < bd) { bd = dd; bi = j; } }); const s = sum[bi]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
      cs = cs.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
    }
    // lift very dark covers a little so the scenes never go fully black
    return cs.map(c => { const l = lum(c); return l < .06 ? c.map(v => v + (.06 - l)) : c; });
  }
  // Orbit 4.3: keyed by the song AND its artwork address, so a better cover arriving later (meta.js swaps YouTube's
  // thumbnail for the album's own) re-reads the texture and palette; only marked done once the picture has loaded, so a
  // failed fetch is tried again on the next frame that asks instead of leaving the previous song's colours.
  // Orbit 4.5 (audit #7): a new song never keeps the last song's colours while its own cover loads (a neutral dark
  // look until then), and only one request per cover is ever in flight.
  const preparedCovers = new Map(); // At most twelve 128 px textures and palettes.
  let coverDone = '', coverTry = 0, coverBusy = '', coverSong = '';
  function loadCover(tr) {
    const key = tr ? `${tr.id}|${tr.art || ''}` : '';
    if (key === coverDone || key === coverBusy || (key === coverFor && Date.now() - coverTry < 4000)) return;
    coverKey = key; coverFor = key; coverTry = Date.now();
    pal.seam = cssColour(getComputedStyle(document.documentElement).getPropertyValue('--seam').trim() || '#ff3b2a');
    if (!tr) { coverDone = key; return; }
    const saved = preparedCovers.get(key);
    if (saved && gl) {
      preparedCovers.delete(key); preparedCovers.set(key, saved);
      coverSong = tr.id; coverDone = key; pal.c = saved.colours;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, saved.canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      drawnKey = ''; return;
    }
    if (tr.id !== coverSong && gl) {
      coverSong = tr.id;
      pal.c = [[0.16, 0.16, 0.18], [0.1, 0.1, 0.12], [0.24, 0.24, 0.27], [0.07, 0.07, 0.08]].slice(0, (pal.c && pal.c.length) || 4);
      const n = document.createElement('canvas'); n.width = n.height = 8; const ng = n.getContext('2d'); ng.fillStyle = '#1c1c20'; ng.fillRect(0, 0, 8, 8);
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, n);
      drawnKey = '';
    }
    coverBusy = key;
    bitmapOf(tr.art).then(bm => {
      if (coverBusy === key) coverBusy = '';
      if (!bm) return;
      if (coverFor !== key || !gl) { bm.close?.(); return; }
      coverDone = key;
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      const side = Math.min(bm.width, bm.height);
      g.drawImage(bm, (bm.width - side) / 2, (bm.height - side) / 2, side, side, 0, 0, 16, 16);
      pal.c = palette(g);
      g.filter = 'blur(6px)'; g.drawImage(bm, (bm.width - side) / 2, (bm.height - side) / 2, side, side, -10, -10, 148, 148); g.filter = 'none';
      bm.close && bm.close();
      preparedCovers.set(key, { canvas:c, colours:pal.c });
      if (preparedCovers.size > 12) preparedCovers.delete(preparedCovers.keys().next().value);
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      drawnKey = '';
    });
  }

  // decorative bands, like Pulsar's: smooth drifting, bigger in the middle, a kick in the low ones
  const bands = new Float32Array(8);
  function fillBands(energy, b) {
    for (let i = 0; i < 8; i++) { const u = i / 7, env = Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 1.4), drift = 0.5 + 0.5 * Math.sin(t * (0.8 + u * 1.9) + i * 1.7) * Math.sin(t * 0.43 + i * 0.9); bands[i] = energy * env * (0.25 + 0.55 * drift + 0.5 * b * (1 - u) * (1 - u)); }
  }

  function draw(id, energy) {
    const P0 = prog(id); if (!P0) return false;
    const U = P0.U;
    gl.viewport(0, 0, cv.width, cv.height); gl.useProgram(P0.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const L = lab(), pace = L ? L.pace() : 1;
    gl.uniform2f(U.uRes, cv.width, cv.height); gl.uniform1f(U.uT, t); gl.uniform1f(U.uBeat, beat * (pace ? 1 : 0)); gl.uniform1f(U.uEnergy, energy);
    gl.uniform1f(U.uSpeed, pace || 1); gl.uniform1f(U.uInt, 0.7); gl.uniform1f(U.uReact, pace ? (pace < 1 ? 0.5 : 1) : 0); gl.uniform1f(U.uCap, 0.32);
    gl.uniform4f(U.uB0, bands[0], bands[1], bands[2], bands[3]); gl.uniform4f(U.uB1, bands[4], bands[5], bands[6], bands[7]);
    gl.uniform3fv(U.uC0, pal.c[0]); gl.uniform3fv(U.uC1, pal.c[1]); gl.uniform3fv(U.uC2, pal.c[2]); gl.uniform3fv(U.uSeam, pal.seam);
    gl.uniform2f(U.uPtr, ptr[0], ptr[1]);
    // the slab's centre in the shader's space (y up, units of screen height), for the rings and the dye drops
    const box = window.OrbitMonolith && window.OrbitMonolith.box && window.OrbitMonolith.box();
    const cx = box ? (box.left + box.width / 2) : innerWidth / 2, cy = box ? (box.top + box.height / 2) : innerHeight * 0.38, py = player.getBoundingClientRect().top;
    gl.uniform2f(U.uCtr, (cx - innerWidth / 2) / innerHeight, -((cy - py) - innerHeight / 2) / innerHeight);
    const seek = player.querySelector('.np-seek'), sr = seek && seek.getBoundingClientRect();
    const zoneTop = sr && sr.height ? 1 - ((sr.top - py - 90) / innerHeight) : 0.36;
    gl.uniform2f(U.uZone, 0, Math.max(0.2, Math.min(0.6, zoneTop)));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.uCover, 0);
    const t0 = performance.now(); gl.drawArrays(gl.TRIANGLES, 0, 3); ms = ms * 0.9 + (performance.now() - t0) * 0.1;
    return true;
  }

  // ---- still art (CSS) and black: no canvas, no loop
  let stillEl = null;
  function setStill(on) {
    if (on && (!stillEl || !stillEl.isConnected)) { stillEl = document.createElement('div'); stillEl.className = 'np-still'; stillEl.setAttribute('aria-hidden', 'true'); player.prepend(stillEl); }
    if (stillEl) stillEl.hidden = !on;
  }

  // stage.js calls frame() from its loop; returns true when it drew the background itself (stage then skips Pulsar)
  const api = {
    mode,
    frame(dt) {
      const m = mode();
      player.dataset.scene = m;
      setStill(m === 'still');
      if (cv) cv.hidden = m !== 'gl';
      if (m === 'still' || m === 'black') return true;
      if (m !== 'gl' || !ensure()) return false;
      const id = want();
      const pulse = window.stagePulse || { playing: false, energy: 0, beatN: 0 };
      if (pulse.beatN !== lastBeatN) { lastBeatN = pulse.beatN; if (pulse.playing) beat = 1; }
      beat *= Math.exp(-dt * 5);
      loadCover(current());
      const L = lab(), still = L && L.get('motion') === 'still';
      size();
      if (still) { const k = `${id}|${coverFor}|${cv.width}|${pal.c[0]}`; if (k === drawnKey) return true; drawnKey = k; fillBands(0.4, 0); return draw(id, 0.4) || (failOver(id), false); }
      acc += dt;
      const fps = id === 'mercury' ? 24 : 30;
      if (acc < 1 / fps - 0.003) return true;
      t += acc; acc = 0;
      fillBands(pulse.energy || 0, beat);
      return draw(id, pulse.energy || 0) || (failOver(id), false);
    },
    // Orbit 4.2: compile this song's scene ahead (while Now playing is closed), so opening it doesn't stall
    warm() { try { if (mode() !== 'gl' || !ensure()) return; const id = want(); if (id) prog(id); } catch { /* compiled on open */ } },
    tilt(x, y) { ptr = [x, y]; },
    ms: () => ms,
    // for diagnostics and tests
    supported: () => !failed && !!(cv ? gl : document.createElement('canvas').getContext('webgl2')),
    ids: IDS,
  };
  // a scene that failed to compile falls back to Pulsar for the rest of the session (and says so once)
  let told = false;
  function failOver(id) { if (!told && typeof toast === 'function') { told = true; toast(`That background isn't supported here`); } broken.add(id); }
  if (window.OrbitLab) window.OrbitLab.on(k => { if (k === 'scene' || k === 'motion') { drawnKey = ''; if (stillEl) stillEl.hidden = true; } });
  window.OrbitScenes = api;
})();
