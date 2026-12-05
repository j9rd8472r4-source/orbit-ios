// The keyframes of original Signal's signal-loader.svg ("Shoot from Black", 2.36) as plain functions of one clock (t, in
// seconds), so ShootFromBlack.tsx can run them as UI-thread worklets and tests/signal-5.node.mjs can check them against
// the SVG's CSS. Every value, time and easing below is the SVG's own; the cycle is 3.2 s.
export const CYCLE = 3.2
export const S_L = 133.53 // the S path's length (--L)
export const TRAIL_L = 160.28 // each streak's length (--L)
export const TRAIL_DELAYS = [0.45, 0.61, 0.77, 0.93]

// CSS cubic-bezier(x1, y1, x2, y2): solve x(u) = p for u (Newton, then bisection), return y(u)
export const bezier = (x1: number, y1: number, x2: number, y2: number) => {
  'worklet'
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  return (p: number) => {
    'worklet'
    if (p <= 0) return 0
    if (p >= 1) return 1
    let u = p
    for (let i = 0; i < 8; i++) {
      const x = ((ax * u + bx) * u + cx) * u - p
      const d = (3 * ax * u + 2 * bx) * u + cx
      if (Math.abs(x) < 1e-6) return ((ay * u + by) * u + cy) * u
      if (Math.abs(d) < 1e-6) break
      u -= x / d
    }
    let lo = 0, hi = 1
    u = p
    for (let i = 0; i < 30; i++) {
      const x = ((ax * u + bx) * u + cx) * u
      if (Math.abs(x - p) < 1e-6) break
      if (x < p) lo = u
      else hi = u
      u = (lo + hi) / 2
    }
    return ((ay * u + by) * u + cy) * u
  }
}
export const easeInOut = bezier(0.42, 0, 0.58, 1)
export const easeOut = bezier(0, 0, 0.58, 1)
export const standard = bezier(0.4, 0, 0.2, 1)
export const linear = (x: number) => {
  'worklet'
  return x
}

// one keyframe segment: v0 until p0, v1 from p1, eased between (p0, p1 are fractions of the cycle)
export const seg = (p: number, p0: number, p1: number, v0: number, v1: number, ease: (x: number) => number) => {
  'worklet'
  if (p <= p0) return v0
  if (p >= p1) return v1
  return v0 + (v1 - v0) * ease((p - p0) / (p1 - p0))
}
// the cycle position of an element with a CSS animation-delay; before the delay it holds keyframe 0% (fill-mode backwards)
export const phase = (t: number, delay = 0) => {
  'worklet'
  return t < delay ? 0 : ((t - delay) % CYCLE) / CYCLE
}

// .tr / @keyframes grow2: the streak draws over the first 20%
export const trailOffset = (t: number, delay: number) => {
  'worklet'
  return seg(phase(t, delay), 0, 0.2, TRAIL_L, 0, standard)
}
// .hd / @keyframes head: a white head runs up the streak, then is gone by 24%
export const headOffset = (t: number, delay: number) => {
  'worklet'
  return seg(phase(t, delay), 0, 0.2, TRAIL_L * 0.08, TRAIL_L * -0.92, standard)
}
export const headOpacity = (t: number, delay: number) => {
  'worklet'
  return seg(phase(t, delay), 0.2, 0.24, 1, 0, standard)
}
// .s / @keyframes draw: the S draws from 22% to 52%
export const sOffset = (t: number) => {
  'worklet'
  return seg(phase(t), 0.22, 0.52, S_L, 0, easeInOut)
}
// .w1 / @keyframes pop and .w2 / @keyframes pop2: the waves
export const wave1Opacity = (t: number) => {
  'worklet'
  return seg(phase(t), 0.52, 0.6, 0, 1, easeOut)
}
export const wave2Opacity = (t: number) => {
  'worklet'
  return seg(phase(t), 0.57, 0.65, 0, 0.7, easeOut)
}
// .fade / @keyframes fade: everything but the stars fades from 86% to 97%
export const fadeOpacity = (t: number) => {
  'worklet'
  return seg(phase(t), 0.86, 0.97, 1, 0, linear)
}
// .sf / @keyframes sf: the stars come in over 10% and leave with the rest
export const starsOpacity = (t: number) => {
  'worklet'
  const p = phase(t)
  return p < 0.1 ? seg(p, 0, 0.1, 0, 1, linear) : seg(p, 0.86, 0.97, 1, 0, linear)
}
