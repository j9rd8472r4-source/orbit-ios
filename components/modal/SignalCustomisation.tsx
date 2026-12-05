import { Pressable, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { useValue } from '@legendapp/state/react'
import { settings$ } from '@/states/settings'
import NouTubeViewModule from '@/modules/nou-tube-view'
import {
  SIGNAL_MOTION_CONTROLS,
  SIGNAL_MOTION_DEFAULTS,
  normalizeSignalMotion,
  signalMotionChoice,
  type SignalMotionKey,
} from '@/lib/signal-motion'
import { signal } from '../signal/tokens'
import { NouText } from '../NouText'

// Settings › Look › Customisation (original Signal custom.js, 2.45, Nozza's approved screen): one row per control with
// the style picked, "Reset to defaults" in the BUTTONS header, and a picker per control with the styles as chips in
// three columns (● marks the default). Both screens fit without scrolling. The picked style plays on the real control
// (content/signal-interactions.ts); the reference's live preview stage needed fxlib in a web view and is not here
// (SIGNAL_CODEX_HANDOVER/KNOWN_ISSUES.md).
const buzz = () => (NouTubeViewModule as any).haptic?.('light')

// custom.js icon set (24 x 24, stroke 2.2)
const ICONS: Record<SignalMotionKey, React.ReactNode> = {
  sub: (
    <>
      <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <Circle cx={9} cy={7} r={4} />
      <Path d="M19 8v6M22 11h-6" />
    </>
  ),
  like: (
    <Path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
  ),
  save: <Path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />,
  pn: (
    <>
      <Path d="M19 5 9 12l10 7z" fill="currentColor" />
      <Path d="M5 5v14" />
    </>
  ),
  pp: <Path d="M6 4.5v15l12-7.5z" fill="currentColor" />,
  auto: (
    <>
      <Path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
      <Path d="M18.6 3.4v3.8h-3.8" />
      <Path d="M10 8.6v6.8l5.6-3.4z" fill="currentColor" stroke="none" />
    </>
  ),
  cc: (
    <>
      <Rect x={2} y={5} width={20} height={14} rx={3} />
      <Path d="M10 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6" strokeWidth={1.8} />
    </>
  ),
  fs: <Path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  seek: (
    <>
      <Path d="M20 12a8 8 0 1 1-2.3-5.7" />
      <Path d="M18.5 2.5v4h-4" />
      <Path d="M9.5 9.5l2.5 2.5-2.5 2.5M13 9.5l2.5 2.5-2.5 2.5" strokeWidth={2} />
    </>
  ),
  spd: (
    <>
      <Path d="M3 6l8 6-8 6z" fill="currentColor" />
      <Path d="M12 6l8 6-8 6z" fill="currentColor" />
    </>
  ),
  sb: (
    <>
      <Path d="M4 5v14" />
      <Path d="M8 5l8 7-8 7z" fill="currentColor" />
      <Path d="M19 5v14" />
    </>
  ),
  buf: (
    <>
      <Path d="M12 3a9 9 0 1 1-9 9" />
      <Circle cx={12} cy={12} r={2} fill="currentColor" />
    </>
  ),
}

const Icon = ({ k }: { k: SignalMotionKey }) => (
  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={signal.brand} color={signal.brand} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    {ICONS[k]}
  </Svg>
)

const Chevron = () => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={signal.muted} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M9 6l6 6-6 6" />
  </Svg>
)

const usePrefs = () => normalizeSignalMotion(useValue(settings$.signalMotion))
const setPref = (k: SignalMotionKey, id: string) => settings$.signalMotion.set({ ...normalizeSignalMotion(settings$.signalMotion.peek()), [k]: id })

const SectionHead = ({ label, children }: React.PropsWithChildren<{ label: string }>) => (
  <View className="mb-[7px] mt-3 flex-row items-center justify-between px-1">
    <NouText style={{ color: signal.brand, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 }}>{label}</NouText>
    {children}
  </View>
)

export function SignalCustomisationContent({ onPick }: { onPick: (k: SignalMotionKey) => void }) {
  const prefs = usePrefs()
  return (
    <View>
      {(['BUTTONS', 'PLAYER'] as const).map((sec) => (
        <View key={sec}>
          <SectionHead label={sec}>
            {sec === 'BUTTONS' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  settings$.signalMotion.set({ ...SIGNAL_MOTION_DEFAULTS })
                  buzz()
                }}
                style={{ backgroundColor: signal.brand, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}
              >
                <NouText style={{ color: signal.ink, fontSize: 13, fontWeight: '700' }}>Reset to defaults</NouText>
              </Pressable>
            ) : null}
          </SectionHead>
          <View className="gap-[5px]">
            {SIGNAL_MOTION_CONTROLS.filter((c) => c.sec === sec).map((c) => (
              <Pressable
                key={c.k}
                accessibilityRole="button"
                accessibilityLabel={`${c.name}: ${signalMotionChoice(c.k, prefs[c.k])[1]}`}
                onPress={() => onPick(c.k)}
                className="flex-row items-center"
                style={({ pressed }) => ({
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 8.5,
                  borderRadius: 14,
                  backgroundColor: pressed ? signal.panel2 : signal.header,
                  borderWidth: 1,
                  borderColor: signal.line,
                  transform: [{ scale: pressed ? 0.985 : 1 }],
                })}
              >
                <Icon k={c.k} />
                <NouText className="flex-1" style={{ color: signal.text, fontSize: 15, fontWeight: '600' }}>
                  {c.name}
                </NouText>
                <NouText style={{ color: signal.meta, fontSize: 12, fontWeight: '700' }}>{signalMotionChoice(c.k, prefs[c.k])[1]}</NouText>
                <Chevron />
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}

export function SignalCustomisationPick({ k }: { k: SignalMotionKey }) {
  const prefs = usePrefs()
  const c = SIGNAL_MOTION_CONTROLS.find((x) => x.k === k)!
  const [, name, desc] = signalMotionChoice(k, prefs[k])
  const legend =
    k === 'buf' ? 'plays while the video loads' : k === 'sb' ? '× keeps watching' : k === 'seek' || k === 'spd' ? 'double-tap a side · hold for 2×' : 'plays on the real control'
  return (
    <View>
      <View style={{ backgroundColor: signal.header, borderRadius: 14, borderWidth: 1, borderColor: signal.line, padding: 12 }}>
        <NouText style={{ color: signal.text, fontSize: 14, fontWeight: '700' }}>{name}</NouText>
        <NouText style={{ color: '#8d88a0', fontSize: 12.5, fontWeight: '500', lineHeight: 16, marginTop: 1 }}>{desc}</NouText>
      </View>
      {c.groups.map(([g, list], i) => (
        <View key={g || 'off'}>
          <View className="flex-row items-baseline justify-between" style={{ marginTop: 9, marginBottom: 5 }}>
            <NouText style={{ color: signal.brand, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 }}>{(g || 'Off').toUpperCase()}</NouText>
            {i === 0 ? <NouText style={{ color: '#6f6a80', fontSize: 11, fontWeight: '500' }}>● = default · {legend}</NouText> : null}
          </View>
          <View className="flex-row flex-wrap" style={{ gap: 5 }}>
            {list.map(([id, label]) => {
              const on = prefs[k] === id
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    setPref(k, id)
                    buzz()
                  }}
                  className="flex-row items-center justify-center"
                  style={({ pressed }) => ({
                    width: '32.4%',
                    height: 29,
                    gap: 4,
                    borderRadius: 11,
                    borderWidth: 2,
                    borderColor: signal.brand,
                    backgroundColor: on ? signal.ink : signal.brand,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  })}
                >
                  <NouText numberOfLines={1} style={{ color: on ? signal.brand : signal.ink, fontSize: 13, fontWeight: '700' }}>
                    {label}
                  </NouText>
                  {SIGNAL_MOTION_DEFAULTS[k] === id ? (
                    <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: on ? signal.brand : signal.ink, opacity: 0.7 }} />
                  ) : null}
                </Pressable>
              )
            })}
          </View>
        </View>
      ))}
    </View>
  )
}
