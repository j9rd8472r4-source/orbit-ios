// Signal 5.0: checks of the pure parts of the restoration (run in CI before the build, and with `npm run test:signal`).
// The page theme and the effects are checked by rendering real m.youtube.com pages (tests/signal-render.mjs).
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SIGNAL_MOTION_CONTROLS,
  SIGNAL_MOTION_DEFAULTS,
  normalizeSignalMotion,
  signalMotionChanged,
  signalMotionChoice,
} from '../lib/signal-motion.ts'
import { AERO_REFERENCE_HEIGHT, headerGeometry, lcg, playGeometry, starField } from '../lib/signal-aero.ts'
import * as T from '../components/signal/shoot-timeline.ts'

const close = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)

test('Customisation keeps the approved defaults and twelve controls', () => {
  assert.deepEqual(SIGNAL_MOTION_DEFAULTS, {
    sub: 'overload', like: 'overload', save: 'overload', pn: 'warp', pp: 'hyper', auto: 'none',
    cc: 'none', fs: 'none', seek: 'hyper', spd: 'ff', sb: 'tab', buf: 'streak',
  })
  assert.equal(SIGNAL_MOTION_CONTROLS.length, 12)
  for (const c of SIGNAL_MOTION_CONTROLS) {
    const ids = c.groups.flatMap(([, l]) => l.map((x) => x[0]))
    assert.ok(ids.includes(SIGNAL_MOTION_DEFAULTS[c.k]), `${c.k} default is one of its styles`)
    assert.equal(new Set(ids).size, ids.length, `${c.k} has no duplicate styles`)
  }
})

test('stored choices are checked, never trusted', () => {
  assert.deepEqual(normalizeSignalMotion(undefined), SIGNAL_MOTION_DEFAULTS)
  assert.deepEqual(normalizeSignalMotion('x'), SIGNAL_MOTION_DEFAULTS)
  const p = normalizeSignalMotion({ sub: 'crt', like: 'roll', seek: 'none', buf: 'plain', extra: 'x' })
  assert.equal(p.sub, 'crt')
  assert.equal(p.like, 'overload', 'Classic styles are Subscribe only')
  assert.equal(p.seek, 'hyper', "Skip's off choice is Plain pill, not None")
  assert.equal(p.buf, 'plain')
  assert.equal('extra' in p, false)
  assert.equal(signalMotionChanged(p), 2)
  assert.equal(signalMotionChoice('buf', 'plain')[1], 'Twin arcs')
})

test('aero geometry: Home streaks keep the approved angle in a 48 pt bar, pinned to the right', () => {
  const full = headerGeometry(390)
  const bar = headerGeometry(390, 48)
  close(full.bottom, bar.bottom)
  const slope = (g, h) => (g.top - g.bottom) / h
  close(slope(full, AERO_REFERENCE_HEIGHT), slope(bar, 48))
  close(headerGeometry(390).pitch, (390 * 53) / 712)
  // wider than a phone: the art stays phone-sized against the right edge
  const wide = headerGeometry(1024, 48)
  close(1024 - wide.bottom, (440 * 324) / 712)
  const play = playGeometry(390)
  close(play.top, 390 - (390 * 95) / 360)
})

test('the starfield is seeded, stays off the streaks and out of keep-outs', () => {
  const a = starField(390, 48)
  assert.deepEqual(a, starField(390, 48))
  const g = headerGeometry(390, 48)
  for (const s of a) {
    const left = g.top + ((g.bottom - g.top) * s.y) / 48
    assert.ok(s.x < left - 1 || s.x > left + 4 * g.pitch + 1)
  }
  const box = { x: 0, y: 0, w: 130, h: 48 }
  assert.ok(starField(390, 48, [box]).every((s) => s.x > 130))
  const r = lcg(47)
  assert.equal(r(), lcg(47)())
})

test('Shoot from Black follows signal-loader.svg', () => {
  // the CSS easings, against a brute-force cubic-bezier
  const ref = (x1, y1, x2, y2, p) => {
    let best = 0, gap = 9
    for (let i = 0; i <= 20000; i++) {
      const u = i / 20000, x = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3
      if (Math.abs(x - p) < gap) (gap = Math.abs(x - p)), (best = 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3)
    }
    return best
  }
  for (const [ease, c] of [[T.standard, [0.4, 0, 0.2, 1]], [T.easeInOut, [0.42, 0, 0.58, 1]], [T.easeOut, [0, 0, 0.58, 1]]]) {
    for (let p = 0; p <= 1; p += 0.1) close(ease(p), ref(...c, p), 2e-3)
  }
  // the S: undrawn until 22%, fully drawn at 52%
  close(T.sOffset(0.2 * T.CYCLE), T.S_L)
  close(T.sOffset(0.37 * T.CYCLE), T.S_L / 2, 0.5)
  close(T.sOffset(0.6 * T.CYCLE), 0)
  // the streaks wait for their delay (fill-mode backwards), then draw over 20% of the cycle
  close(T.trailOffset(0.3, 0.45), T.TRAIL_L)
  close(T.trailOffset(0.45 + 0.2 * T.CYCLE, 0.45), 0)
  close(T.headOpacity(0.93 + 0.25 * T.CYCLE, 0.93), 0)
  // waves, fade and stars
  close(T.wave1Opacity(0.5 * T.CYCLE), 0)
  close(T.wave1Opacity(0.6 * T.CYCLE), 1)
  close(T.wave2Opacity(0.7 * T.CYCLE), 0.7)
  close(T.fadeOpacity(0.86 * T.CYCLE), 1)
  close(T.fadeOpacity(3.1), 0, 0.05)
  close(T.starsOpacity(0), 0)
  close(T.starsOpacity(0.5 * T.CYCLE), 1)
  // the Reduce Motion still frame (70%): everything drawn, no heads, waves out, nothing faded
  const still = 0.7 * T.CYCLE
  for (const d of T.TRAIL_DELAYS) {
    close(T.trailOffset(still, d), 0)
    close(T.headOpacity(still, d), 0)
  }
  close(T.sOffset(still), 0)
  close(T.fadeOpacity(still), 1)
})
