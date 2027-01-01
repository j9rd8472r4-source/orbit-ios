// The drawing as a puppet (from the desktop app, 5.8.2). Puppet.load(parts) then Puppet.draw(ctx, beat): the floor is y = 0, about 1300 units tall.
// The parts are cut from the drawing by tools/cut.py, the movement (MOTION) is traced from the video by tools/perform.py.
const Puppet = (() => {
  const { hypot, atan2, sin, cos, abs, max, min, PI } = Math
  let img = {}, INK = '#030303', SUIT = '#1f2023', SEAT = '#232428', SKIN = '#e8bfa6', faces = {}
  const load = parts => Promise.all(['head', 'body', 'fist', 'shoe', 'arm', 'arm-in', 'leg', 'leg-in', 'limp', 'head-dead', 'head-ooh'].map(k => new Promise((ok, no) => { const i = img[k] = new Image(); i.onload = ok; i.onerror = () => no(Error('missing ' + k)); i.src = parts[k] })))
  const len = MOTION.rows.length, SC = MOTION.keys.map(k => MOTION.thousandths.includes(k) ? .001 : 1), D = {}
  function read(beat) { let f = beat / MOTION.beats * len; f = ((f % len) + len) % len; const a = MOTION.rows[f | 0], b = MOTION.rows[((f | 0) + 1) % len], t = f % 1; MOTION.keys.forEach((k, i) => D[k] = (a[i] + (b[i] - a[i]) * t) * SC[i]) }
  let push = 1                                         // energy: how far the body drops and the knees come up
  // two bones that never change length. side picks which way the joint points; a foot or fist out of reach is pulled in
  function bones(S, W, l1, l2, side) {
    let dx = W[0] - S[0], dy = W[1] - S[1], d = hypot(dx, dy) || 1; const r = max(abs(l1 - l2) + 30, min(d, (l1 + l2) * .998))
    dx /= d; dy /= d; const a = (l1 * l1 - l2 * l2 + r * r) / (2 * r), h = Math.sqrt(max(0, l1 * l1 - a * a)) * side
    return { j: [S[0] + dx * a + dy * h, S[1] + dy * a - dx * h], w: [S[0] + dx * r, S[1] + dy * r] }
  }

  // a limb: the straightened sleeve or trouser leg, bent again along shoulder, elbow, wrist
  function limb(g, k, S, E, W, flip, thin = 1) {
    const a = hypot(E[0] - S[0], E[1] - S[1]) || 1, b = hypot(W[0] - E[0], W[1] - E[1]) || 1, c = min(a, b, 150) * (k === 'leg' ? .34 : .3)
    const p = [E[0] + (S[0] - E[0]) * c / a, E[1] + (S[1] - E[1]) * c / a], q = [E[0] + (W[0] - E[0]) * c / b, E[1] + (W[1] - E[1]) * c / b]
    const N = 44, pts = [], pa = (a - c) / (a + b), pb = 1 - (b - c) / (a + b)
    for (let i = 0; i <= N; i++) { const t = i / N
      if (t < pa) { const u = t / pa; pts.push([S[0] + (p[0] - S[0]) * u, S[1] + (p[1] - S[1]) * u]) }
      else if (t < pb) { const u = (t - pa) / (pb - pa), m = 1 - u; pts.push([m * m * p[0] + 2 * m * u * E[0] + u * u * q[0], m * m * p[1] + 2 * m * u * E[1] + u * u * q[1]]) }
      else { const u = (t - pb) / (1 - pb || 1); pts.push([q[0] + (W[0] - q[0]) * u, q[1] + (W[1] - q[1]) * u]) } }
    for (const part of [k, k + '-in']) { const im = img[part], w = im.width / N, h = im.height
      for (let i = 0; i < N; i++) { const A = pts[i], B = pts[i + 1], dx = B[0] - A[0], dy = B[1] - A[1], L = hypot(dx, dy)
        const P = pts[max(0, i - 1)], Q = pts[min(N, i + 2)]
        const th = atan2(Q[1] - P[1], Q[0] - P[0]), O = pts[max(0, i - 2)], M = pts[min(N, i + 3)]
        let turn = abs(atan2(M[1] - B[1], M[0] - B[0]) - atan2(A[1] - O[1], A[0] - O[0])) || 0; if (turn > PI) turn = 2 * PI - turn
        const more = 2 + min(26, turn * h * .13)        // on a bend the outside edge is longer: overlap enough to close it
        g.save(); g.translate(A[0], A[1]); g.rotate(th); if (flip) g.scale(1, -1); g.scale(1, thin)
        g.drawImage(im, i * w, 0, w, h, -more, -h / 2, L + 2 * more, h); g.restore() } }
  }
  function cap(g, S, r) { g.fillStyle = INK; g.beginPath(); g.arc(S[0], S[1], r, 0, 7); g.fill(); g.fillStyle = SUIT; g.beginPath(); g.arc(S[0], S[1], r - 13, 0, 7); g.fill() }
  function sprite(g, k, x, y, rot, sx, sy, px, py) { g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx, sy); g.drawImage(img[k], -px, -py); g.restore() }
  function fist(g, E, W, m, gun, late = 0) {
    if (gun > 0) { g.save(); g.translate(W[0], W[1]); g.rotate(atan2(W[1] - E[1], W[0] - E[0]) + PI / 2 + late); g.scale(m, 1); g.fillStyle = SKIN; g.lineWidth = 12; g.strokeStyle = INK
      for (const [x, y, w, h] of [[-50, -100 - 58 * gun, 30, 110], [-22, -100 - 66 * gun, 30, 110], [10, -66, 40 + 52 * gun, 30]]) { g.beginPath(); g.roundRect(x, y, w, h, 15); g.stroke(); g.fill() } g.restore() }
    sprite(g, 'fist', W[0], W[1], atan2(W[1] - E[1], W[0] - E[0]) + PI / 2 + late, m, 1, 57, 92) }

  function limp(g, a) { g.save(); g.translate(a.w[0], a.w[1]); if (!a.i) g.scale(-1, 1); g.rotate((55 - a.limp) * PI / 180); g.scale(1.12, 1.12); g.drawImage(img.limp, -106, -62); g.restore() }   // hangs from the wrist

  // the face slides round when the head turns or nods; each one is drawn once and kept
  const FACE = ['head-dead', 'head-ooh', 'head']
  function warp(im, w, h, k, reach, from, to, across) {   // moves the middle by k and leaves the edges where they are
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }), mid = (from + to) / 2, R = (to - from) / 2, at = x => { const u = (x - mid) / R; return x + k * reach * max(0, 1 - u * u) }
    let x = 0; for (let d = 0; d < (across ? w : h); d++) { while (x < (across ? w : h) - 1 && at(x) < d) x += .25; across ? g.drawImage(im, x, 0, 1, h, d, 0, 1, h) : g.drawImage(im, 0, x, w, 1, 0, d, w, 1) }
    return c
  }
  function face(which, yaw, pitch) {
    const y = Math.round(max(-1, min(1, yaw)) * 8), p = Math.round(max(-1.1, min(1, pitch)) * 8), id = which + ',' + y + ',' + p; if (faces[id]) return faces[id]
    const im = img[FACE[which]]; return faces[id] = warp(warp(im, im.width, im.height, y / 8, 58, 14, 462, true), im.width, im.height, p / 8, 62, 30, 512, false)
  }

  // Every canvas he is put together from is kept out of the graphics chip: the finished picture is read back on each drawing, and one part on the chip makes that wait (5.8.1)
  let cloth
  function torso(bend) {                               // whole rows on their own canvas, so no seams show
    const im = img.body; cloth ||= Object.assign(document.createElement('canvas'), { width: im.width + 80, height: im.height }); const c = cloth.getContext('2d', { willReadFrequently: true }); c.clearRect(0, 0, cloth.width, cloth.height)
    for (let y = 0; y < im.height; y += 6) { const h = min(6, im.height - y), t = min(1, max(0, (y - 87) / 388)); c.drawImage(im, 0, y, im.width, h, 40 - bend * 4 * t * (1 - t), y, im.width, h) }
    return cloth
  }

  function draw(g, beat) {
    read(beat)
    const MID = -470, hy = MID + (D.hy - MID) * push, H = [D.hx, hy], lean = D.lean, hw = 78 * max(.5, D.half / 138), sq = min(1, D.half / 138)
    const body = (x, y) => [H[0] + x * cos(lean) - y * sin(lean), H[1] + x * sin(lean) + y * cos(lean)]
    // legs
    const L = [[-hw, D.lx, D.ly, D.lt, D.kl, D.dl], [hw, D.rx, D.ry, D.rt, D.kr, D.dr]].map(([o, x, y, t, k, d], i) => { const h = body(o, 6), up = -100 - y, q = bones(h, [x, -100 - up * push], 205, 232, k); return { h, q, t, d: d < 0 ? -1 : 1, i, up } })
    const order = L[0].up > L[1].up ? [L[1], L[0]] : [L[0], L[1]]
    const seat = (r, fill) => { g.save(); g.translate(...body(0, 34)); g.rotate(lean); g.fillStyle = fill; g.beginPath(); g.ellipse(0, 0, hw + r, 62 + r, 0, 0, 7); g.fill(); g.restore() }
    seat(13, INK)
    for (const l of order) { const [x, y] = l.q.w; g.save(); g.translate(x, y); g.rotate((l.i ? 1 : -1) * 0 + l.d * l.t * .75); g.scale(-l.d, 1); g.rotate(.52); g.drawImage(img.shoe, -83, -42); g.restore(); limb(g, 'leg', l.h, l.q.j, l.q.w, l.i === 0) }
    seat(0, SEAT)
    // arms: hands are placed from the middle of the shoulders
    const up = -388 * D.st, M = body(0, up + 14), c = cos(lean), s = sin(lean)
    const A = [[-1, D.ax, D.ay, D.ea, D.fa], [1, D.bx, D.by, D.eb, D.fb]].map(([d, x, y, e, r], i) => {
      const S = [M[0] + d * D.half * c - d * D.tl * .5 * s, M[1] + d * D.half * s + d * D.tl], W = [M[0] + x, M[1] + y], dx = W[0] - S[0], dy = W[1] - S[1], n = hypot(dx, dy) || 1
      const out = Math.tanh((-dy * d * 1 + dx * .75 * 1) / n * 4)          // elbows hang down and out, never into the body
      const near = .62 + .38 * min(1, n / 330)                             // folded arms point at us, so they look a little shorter
      const q = bones(S, W, 215 * near, 205 * near, -out * min(1, .45 + abs(e))); const ex = i ? D.ebx : D.eax, ey = i ? D.eby : D.eay, k = D.xw
      return { s: S, e: [q.j[0] + (M[0] + ex - q.j[0]) * k, q.j[1] + (M[1] + ey - q.j[1]) * k], w: [q.w[0] + (W[0] - q.w[0]) * k, q.w[1] + (W[1] - q.w[1]) * k], i, r, limp: i ? D.lb : D.la } })
    const arm = a => { cap(g, a.s, 76); limb(g, 'arm', a.s, a.e, a.w, a.i === 0, .88); (D.lim > .5 && (a.i || D.xw > .75)) ? limp(g, a) : fist(g, a.e, a.w, a.i ? -1 : 1, a.i ? D.gun : 0, a.r) }
    const turned = sq < .55
    if (turned) arm(A[1])
    // the jacket hangs from the shoulders, so its hem swings late
    g.save(); g.translate(...body(0, up)); g.rotate(lean - .044 + D.hem); g.scale(.76 + .24 * sq, D.st)
    g.drawImage(torso(D.bend), -357, -87); g.restore()
    const neck = body(0, up - 40)
    g.save(); g.translate(neck[0] + D.hdx, neck[1] + D.hdy); g.rotate(lean * .45 + D.hdr); g.drawImage(face(Math.round(D.face), D.yaw, D.pit), -250, -508); g.restore()
    if (turned) arm(A[0]); else (D.lim > .5 ? [A[1], A[0]] : A[0].w[1] < A[1].w[1] ? [A[1], A[0]] : [A[0], A[1]]).forEach(arm)
    return { x: H[0], up: max(0, min(L[0].up, L[1].up)) }
  }
  return { load, draw, get parts() { return img }, dress(d) { img = d.img; INK = d.ink; SUIT = SEAT = d.suit; SKIN = d.skin; faces = d.faces ||= {} }, set push(v) { push = v }, get push() { return push } }
})()
