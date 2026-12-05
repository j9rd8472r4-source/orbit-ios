import { useEffect, useState } from 'react'
import { StyleSheet, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import Svg, { Circle, G, Path, Rect } from 'react-native-svg'
import { LOADER_STARS } from './loader-stars'
import { signal } from './tokens'

// "Shoot from Black" (original Signal signal-loader.svg, 2.36): the four streaks shoot up, the S draws itself, the
// signal waves pop out, then everything fades. The SVG used CSS keyframes, which react-native-svg cannot play, so each
// keyframe is redone here as a worklet of one clock (t, in seconds) on the UI thread: the JS thread and the WebView
// starting the video underneath are never waited on. Times, values and easings are the SVG's own (3.2 s cycle).
const CYCLE = 3.2
const SHOW_MS = 3100 // shown for 3.1 s, then fades over .25 s and is gone at .4 s (app.js hideLoader)
const FADE_MS = 250
const REDUCED_MS = 700
const SAFETY_MS = 4000 // never stuck on screen

const S_PATH = 'M64.49 31.12A15 15 0 1 0 50 50A15 15 0 1 1 35.51 68.88'
const S_L = 133.53
const TRAIL_L = 160.28
const WAVE1 = 'M65.37 10.41A29 29 0 0 1 78.37 41.03M34.63 89.59A29 29 0 0 1 21.63 58.97'
const WAVE2 = 'M71.22 4.69A37 37 0 0 1 86.64 40.15M28.78 95.31A37 37 0 0 1 13.36 59.85'
const STREAKS = signal.streaks.map((color, i) => ({
  color,
  d: `M${18.95 + 7 * i} 175L${105.35 + 7 * i} 40`,
  delay: 0.45 + 0.16 * i,
}))

const easeInOut = Easing.bezierFn(0.42, 0, 0.58, 1)
const easeOut = Easing.bezierFn(0, 0, 0.58, 1)
const standard = Easing.bezierFn(0.4, 0, 0.2, 1)

// one keyframe segment: v0 until p0, v1 from p1, eased between (p0, p1 are fractions of the cycle)
const seg = (p: number, p0: number, p1: number, v0: number, v1: number, ease: (x: number) => number) => {
  'worklet'
  if (p <= p0) return v0
  if (p >= p1) return v1
  return v0 + (v1 - v0) * ease((p - p0) / (p1 - p0))
}
const linear = (x: number) => {
  'worklet'
  return x
}
// the cycle position of an element with a CSS animation-delay; before the delay it holds keyframe 0% (fill-mode backwards)
const phase = (t: number, delay: number) => {
  'worklet'
  return t < delay ? 0 : ((t - delay) % CYCLE) / CYCLE
}

const APath = Animated.createAnimatedComponent(Path)
const AG = Animated.createAnimatedComponent(G)

function Trail({ d, color, delay, t }: { d: string; color: string; delay: number; t: SharedValue<number> }) {
  const trail = useAnimatedProps(() => ({ strokeDashoffset: seg(phase(t.value, delay), 0, 0.2, TRAIL_L, 0, standard) }))
  const head = useAnimatedProps(() => {
    const p = phase(t.value, delay)
    return {
      strokeDashoffset: seg(p, 0, 0.2, TRAIL_L * 0.08, TRAIL_L * -0.92, standard),
      opacity: seg(p, 0.2, 0.24, 1, 0, standard),
    }
  })
  return (
    <>
      <APath animatedProps={trail} d={d} stroke={color} strokeWidth={4.97} fill="none" strokeDasharray={[TRAIL_L, TRAIL_L]} />
      <APath animatedProps={head} d={d} stroke="#fff" strokeWidth={3.98} fill="none" strokeDasharray={[TRAIL_L * 0.08, TRAIL_L * 2]} />
    </>
  )
}

function SStroke({ color, width, t }: { color: string; width: number; t: SharedValue<number> }) {
  const props = useAnimatedProps(() => ({ strokeDashoffset: seg(phase(t.value, 0), 0.22, 0.52, S_L, 0, easeInOut) }))
  return <APath animatedProps={props} d={S_PATH} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeDasharray={[S_L, S_L]} />
}

export function ShootFromBlack() {
  const reduced = useReducedMotion()
  const { width, height } = useWindowDimensions()
  const [gone, setGone] = useState(false)
  // Reduce Motion holds one still frame (70% of the cycle): trails and S fully drawn, waves out, no heads, as the SVG's reduce rule
  const t = useSharedValue(reduced ? 0.7 * CYCLE : 0)
  const out = useSharedValue(1)

  useEffect(() => {
    const done = (finished?: boolean) => {
      'worklet'
      if (finished) runOnJS(setGone)(true)
    }
    if (!reduced) t.value = withTiming(SHOW_MS / 1000, { duration: SHOW_MS, easing: Easing.linear })
    out.value = withDelay(reduced ? REDUCED_MS : SHOW_MS, withTiming(0, { duration: FADE_MS }, done))
    const safety = setTimeout(() => setGone(true), SAFETY_MS)
    return () => clearTimeout(safety)
  }, [])

  const fadeGroup = useAnimatedProps(() => ({ opacity: seg(phase(t.value, 0), 0.86, 0.97, 1, 0, linear) }))
  const stars = useAnimatedProps(() => {
    const p = phase(t.value, 0)
    return { opacity: p < 0.1 ? seg(p, 0, 0.1, 0, 1, linear) : seg(p, 0.86, 0.97, 1, 0, linear) }
  })
  const wave1 = useAnimatedProps(() => ({ opacity: seg(phase(t.value, 0), 0.52, 0.6, 0, 1, easeOut) }))
  const wave2 = useAnimatedProps(() => ({ opacity: seg(phase(t.value, 0), 0.57, 0.65, 0, 0.7, easeOut) }))
  const overlay = useAnimatedStyle(() => ({ opacity: out.value }))

  if (gone) return null
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { backgroundColor: signal.feed, zIndex: 1000 }, overlay]}
      pointerEvents="none"
      accessibilityLabel="Signal"
      accessibilityRole="image"
    >
      {/* preserveAspectRatio slice, as the SVG: the 90 x 160 field fills the screen */}
      <Svg width={width} height={height} viewBox="0 0 90 160" preserveAspectRatio="xMidYMid slice">
        <Rect width={90} height={160} fill={signal.feed} />
        <AG animatedProps={stars}>
          {LOADER_STARS.map(([cx, cy, r, o], i) => (
            <Circle key={i} cx={cx} cy={cy} r={r} fill="#fff" opacity={o} />
          ))}
        </AG>
        <AG animatedProps={fadeGroup}>
          {STREAKS.map((s) => <Trail key={s.color} {...s} t={t} />)}
          <G transform="translate(45 68) scale(0.5) translate(-50 -50)">
            <SStroke color={signal.feed} width={20.5} t={t} />
            <APath animatedProps={wave1} d={WAVE1} fill="none" stroke={signal.brand} strokeWidth={4.2} strokeLinecap="round" />
            <APath animatedProps={wave2} d={WAVE2} fill="none" stroke={signal.brand} strokeWidth={4.2} strokeLinecap="round" />
            <SStroke color={signal.brand} width={16} t={t} />
            <SStroke color={signal.header} width={10.4} t={t} />
            <SStroke color={signal.brand} width={4.8} t={t} />
          </G>
        </AG>
      </Svg>
    </Animated.View>
  )
}
