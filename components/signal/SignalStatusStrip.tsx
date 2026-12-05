import { memo, useMemo } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg'
import { lcg, signal } from './tokens'

// The status area over the app: original Signal's "status strip" (aero.js, the 360 x 44 playback geometry and
// playStars): the dark aerospace field, a seeded starfield and the four streaks with dark separators, drawn once per size.
// The clock (left) and the indicators (right) keep clear of stars, as aero.js STATUS_KEEPOUT did.
const PLAY = { starDensity: 65, starSize: 1.1 }

function sparklePath(x: number, y: number, s: number) {
  const k = s * 0.22
  return `M${x} ${y - s}L${x + k} ${y - k}L${x + s} ${y}L${x + k} ${y + k}L${x} ${y + s}L${x - k} ${y + k}L${x - s} ${y}L${x - k} ${y - k}Z`
}

export const SignalStatusStrip = memo(function SignalStatusStrip({ width, height }: { width: number; height: number }) {
  const art = useMemo(() => {
    if (!width || !height) return null
    const s = Math.min(width, 440)
    // aero.js GEOMETRY.play
    const g = { top: width - (s * 95) / 360, bottom: width - (s * 123) / 360, pitch: (s * 27) / 360, line: (s * 1.2) / 360 }
    const rand = lcg(47)
    const sx = width / 360
    const sy = height / 44
    const keepouts = [
      { x: 18, y: height * 0.22, w: 96, h: height * 0.62 },
      { x: width - 112, y: height * 0.22, w: 100, h: height * 0.62 },
    ]
    const points = Array.from({ length: 160 }, () => ({
      x: rand() * 360,
      y: rand() * 44,
      r: 0.2 + Math.pow(rand(), 2) * 1.15,
      o: 0.25 + rand() * 0.75,
      sparkle: rand() < 0.08,
    }))
    const stars = points
      .slice(0, Math.round(PLAY.starDensity * 1.5))
      .map((p) => ({ ...p, x: p.x * sx, y: p.y * sy }))
      .filter((p) => {
        const left = g.top + ((g.bottom - g.top) * p.y) / height
        if (p.x >= left && p.x <= left + 4 * g.pitch) return false
        return !keepouts.some((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h)
      })
    return { g, stars }
  }, [width, height])

  if (!art) return <View style={{ height, backgroundColor: signal.header }} />
  const { g, stars } = art
  const scale = Math.min(width / 360, 1.15)
  return (
    <View style={{ height, backgroundColor: signal.header }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height}>
        <Rect width={width} height={height} fill={signal.header} />
        {stars.map((p, i) =>
          p.sparkle ? (
            <Path key={i} d={sparklePath(p.x, p.y, 2 * PLAY.starSize * scale)} fill="#FFFFFF" opacity={Math.min(1, p.o + 0.15)} />
          ) : (
            <Circle key={i} cx={p.x} cy={p.y} r={p.r * PLAY.starSize * scale} fill="#FFFFFF" opacity={p.o} />
          ),
        )}
        {signal.streaks.map((c, i) => (
          <Polygon
            key={c}
            points={`${g.top + i * g.pitch},0 ${g.top + (i + 1) * g.pitch},0 ${g.bottom + (i + 1) * g.pitch},${height} ${g.bottom + i * g.pitch},${height}`}
            fill={c}
          />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <Line key={i} x1={g.top + i * g.pitch} y1={-1} x2={g.bottom + i * g.pitch} y2={height + 1} stroke={signal.separator} strokeWidth={g.line} />
        ))}
      </Svg>
    </View>
  )
})
