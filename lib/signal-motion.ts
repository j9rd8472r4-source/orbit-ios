// Settings › Look › Customisation: original Signal custom.js (2.45, Nozza's approved screen), kept as data so the app's
// settings screen (components/modal/SignalCustomisation.tsx) and the page (content/signal-interactions.ts) share it.
// The defaults are Nozza's picks; the descriptions are the reference's own lines (custom.js, fxlib.js).
export type SignalMotionKey = 'sub' | 'like' | 'save' | 'pn' | 'pp' | 'auto' | 'cc' | 'fs' | 'seek' | 'spd' | 'sb' | 'buf'
export type SignalMotionPrefs = Record<SignalMotionKey, string>
type Choice = [id: string, name: string, desc: string]

export const SIGNAL_MOTION_DEFAULTS: SignalMotionPrefs = {
  sub: 'overload',
  like: 'overload',
  save: 'overload',
  pn: 'warp',
  pp: 'hyper',
  auto: 'none',
  cc: 'none',
  fs: 'none',
  seek: 'hyper',
  spd: 'ff',
  sb: 'tab',
  buf: 'streak',
}

const GLITCH: Choice[] = [
  ['overload', 'Overload', 'Pixel blast, static, ghosts and a kick'],
  ['shatter', 'Pixel shatter', 'Breaks into flying pixels and sparks'],
  ['glitch', 'Glitch jump', 'Slices, jitters and flickers across'],
  ['mosh', 'Datamosh melt', 'Corrupts and drips in stepped frames'],
  ['static', 'Static storm', 'Floods with live TV static'],
  ['crt', 'CRT teleport', 'Collapses like an old TV, beams back in'],
]
const SPACE: Choice[] = [
  ['warp', 'Warp', 'Stretches and jumps to lightspeed'],
  ['hyper', 'Hyperspace', 'White flash and star streaks'],
  ['boom', 'Sonic boom', 'Shockwave and recoil'],
  ['trail', 'Streak burn', 'The header stripes sweep across'],
  ['sling', 'Slingshot', 'Pulls back, fires, slams in'],
  ['nova', 'Supernova', 'Implodes then bursts into stardust'],
  ['beacon', 'Beacon', 'Radar pulses and twinkles'],
  ['eclipse', 'Eclipse', 'A moon slides across'],
  ['orbit', 'Orbit', 'A satellite laps the outline'],
  ['lift', 'Liftoff', 'Shudders and launches up'],
]
const CLASSIC: Choice[] = [
  ['broadcast', 'Broadcast', 'Fades with one ring echo'],
  ['iris', 'Iris', 'Closes in on your finger'],
  ['wipe', 'Track wipe', 'Dark sweeps left to right'],
  ['pinch', 'Pinch', 'Squeezes to a dot'],
  ['flip', 'Flip', 'Flips over like a split-flap'],
  ['roll', 'Roll', 'Rolls like an odometer'],
]
const PLAYER: Choice[] = [
  ['overload', 'Overload', 'Pixel blast, static and ghosts'],
  ['nova', 'Supernova', 'Implodes then bursts'],
  ['hyper', 'Hyperspace', 'Flash and star streaks'],
  ['warp', 'Warp trails', 'Lurches with streak trails'],
  ['mosh', 'Datamosh', 'Smears and tears'],
]
const NONE: Choice[] = [['none', 'None', 'Plain icon swap: yellow on, white off']]
const SEEK: Choice[] = [
  ['overload', 'Overload', 'Yellow block glitches, pixels blast out'],
  ['chevrons', 'Chevron rush', 'Three chevrons fire off as streaks'],
  ['edge', 'Edge streaks', 'The header stripes slice in from the edge'],
  ['dial', 'Spin dial', 'A skip dial spins a full turn per tap'],
  ['hyper', 'Hyperspace', 'Stars streak past, half the screen flashes'],
]
const SPD: Choice[] = [
  ['overload', 'Overload', 'Glitches in, ›› keeps racing, micro-glitches'],
  ['lines', 'Speed lines', 'Thin lines race along the edges while held'],
  ['hyper', 'Hyperspace', 'Stars pour from the edges, flash on release'],
  ['ribbon', 'Streak ribbon', 'The header stripes run along the top edge'],
  ['ff', 'Fast-forward', 'A ▶▶ glyph ripples with trailing ghosts'],
]
const SB: Choice[] = [
  ['hyper', 'Hyperspace', 'Countdown drains, then a jump to lightspeed'],
  ['ring', 'Countdown ring', 'A ring ticks down, then bursts into stardust'],
  ['timeline', 'Timeline warp', 'Playhead warps across the sponsor bar'],
  ['overload', 'Overload', 'Glitchy yellow block, the picture tears on skip'],
  ['tab', 'Streak tab', 'Stripes light up as it counts down'],
]
const BUF: Choice[] = [
  ['streak', 'Streak chase', 'Header stripes ripple, then fly off into Pause'],
  ['beacon', 'Beacon', "The icon's waves pulse out from a dot"],
  ['orbit', 'Comet orbit', 'A comet laps the ring, then spirals into Pause'],
  ['warp', 'Warp tunnel', 'Rings zoom past like hyperspace, flash into Pause'],
  ['pixel', 'Pixel glitch', 'A pixel grid flickers, then blasts apart'],
  ['sdraw', 'S draw', "Signal's striped S draws itself on a loop"],
]

export type SignalMotionControl = { k: SignalMotionKey; sec: 'BUTTONS' | 'PLAYER'; name: string; groups: [string, Choice[]][] }
export const SIGNAL_MOTION_CONTROLS: SignalMotionControl[] = [
  { k: 'sub', sec: 'BUTTONS', name: 'Subscribe', groups: [['Glitch', GLITCH], ['Space', SPACE], ['Classic', CLASSIC], ['', NONE]] },
  { k: 'like', sec: 'BUTTONS', name: 'Like & Dislike', groups: [['Glitch', GLITCH], ['Space', SPACE], ['', NONE]] },
  { k: 'save', sec: 'BUTTONS', name: 'Save', groups: [['Glitch', GLITCH], ['Space', SPACE], ['', NONE]] },
  { k: 'pn', sec: 'PLAYER', name: 'Previous & Next', groups: [['Styles', PLAYER], ['', NONE]] },
  { k: 'pp', sec: 'PLAYER', name: 'Play & Pause', groups: [['Styles', PLAYER], ['', NONE]] },
  { k: 'auto', sec: 'PLAYER', name: 'Autoplay', groups: [['Styles', PLAYER], ['', NONE]] },
  { k: 'cc', sec: 'PLAYER', name: 'Captions', groups: [['Styles', PLAYER], ['', NONE]] },
  { k: 'fs', sec: 'PLAYER', name: 'Fullscreen', groups: [['Styles', PLAYER], ['', NONE]] },
  { k: 'seek', sec: 'PLAYER', name: 'Skip ±10s', groups: [['Styles', SEEK], ['', [['plain', 'Plain pill', 'The current pill, no motion']]]] },
  { k: 'spd', sec: 'PLAYER', name: 'Hold for 2×', groups: [['Styles', SPD], ['', [['plain', 'Plain pill', 'The current 2× pill, no motion']]]] },
  { k: 'sb', sec: 'PLAYER', name: 'Sponsor skip', groups: [['Styles', SB], ['', [['plain', 'Plain pill', "Today's pills, moved down"]]]] },
  { k: 'buf', sec: 'PLAYER', name: 'Buffering', groups: [['Styles', BUF], ['', [['plain', 'Twin arcs', "Today's spinner, no exit motion"]]]] },
]

const choicesOf = (k: SignalMotionKey) => SIGNAL_MOTION_CONTROLS.find((c) => c.k === k)!.groups.flatMap(([, l]) => l)
export const signalMotionChoice = (k: SignalMotionKey, id: string) => choicesOf(k).find((c) => c[0] === id) ?? choicesOf(k)[0]

// a stored choice that is not one of the control's styles falls back to its default
export const normalizeSignalMotion = (value: unknown): SignalMotionPrefs => {
  const out = { ...SIGNAL_MOTION_DEFAULTS }
  if (value && typeof value === 'object') {
    for (const k of Object.keys(out) as SignalMotionKey[]) {
      const v = (value as Record<string, unknown>)[k]
      if (typeof v === 'string' && choicesOf(k).some((c) => c[0] === v)) out[k] = v
    }
  }
  return out
}

export const signalMotionChanged = (prefs: SignalMotionPrefs) =>
  (Object.keys(SIGNAL_MOTION_DEFAULTS) as SignalMotionKey[]).filter((k) => prefs[k] !== SIGNAL_MOTION_DEFAULTS[k]).length
