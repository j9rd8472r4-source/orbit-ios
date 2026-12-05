// Signal 5.0: original Signal's aerospace geometry (aero.js), pure so the page (content/signal-theme.ts), the app's status
// strip (components/signal/SignalStatusStrip.tsx) and the tests (tests/signal-5.node.mjs) share one copy.

// aero.js lcg: the seeded generator, so the stars never move between renders
export const lcg = (seed: number) => {
  let n = seed >>> 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}

// aero.js GEOMETRY.home: sized from a phone's width at most, pinned to the right edge. Original Signal's Home header ran
// from the top of the screen through the categories (about 140 pt, aero.js's reference height); here the status area and
// the toolbar sit above YouTube's bar, so the bar shows the bottom h pt of that 140 pt field. The streaks keep their
// approved angle (about 0.6 across per 1 down) instead of flattening to fit a 48 pt bar.
export const AERO_REFERENCE_HEIGHT = 140
export const headerGeometry = (w: number, h = AERO_REFERENCE_HEIGHT, s = Math.min(w, 440)) => {
  const top = w - (s * 170) / 712
  const bottom = w - (s * 324) / 712
  const H = Math.max(h, AERO_REFERENCE_HEIGHT)
  const visibleTop = top + ((bottom - top) * (H - h)) / H
  return { top: visibleTop, bottom, pitch: (s * 53) / 712, line: (s * 1.2) / 360 }
}

export type Rect = { x: number; y: number; w: number; h: number }
const inRects = (x: number, y: number, rects: Rect[]) => rects.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)

// aero.js homeStars / playStars, simplified to one seeded field in a 360 x H reference space (H = header height).
export function starField(w: number, h: number, keepouts: Rect[] = []) {
  const rand = lcg(47)
  const g = headerGeometry(w, h)
  const stars: { x: number; y: number; r: number; a: number; tint: string; sparkle: number }[] = []
  for (let i = 0; i < 150; i++) {
    const x = rand() * w
    const y = Math.pow(rand(), 1.4) * h
    const r = 0.25 + Math.pow(rand(), 2) * 1.2
    const a = (0.3 + rand() * 0.7) * (1 - (y / h) * 0.45)
    const tintRoll = rand()
    const sparkle = rand() < 0.09 ? 2.4 : 0
    const left = g.top + ((g.bottom - g.top) * y) / h
    if (x >= left - 1 && x <= left + 4 * g.pitch + 1) continue
    if (x < 2 || x > w - 2 || y < 2 || y > h - 4) continue
    if (inRects(x, y, keepouts)) continue
    stars.push({ x, y, r, a, tint: tintRoll < 0.15 ? '#FFDFB5' : tintRoll < 0.3 ? '#A6CAFF' : '#FFFFFF', sparkle })
  }
  return stars
}


// aero.js GEOMETRY.play: the 360 x 44 status strip over the player and the app
export const playGeometry = (w: number, s = Math.min(w, 440)) => ({
  top: w - (s * 95) / 360,
  bottom: w - (s * 123) / 360,
  pitch: (s * 27) / 360,
  line: (s * 1.2) / 360,
})
