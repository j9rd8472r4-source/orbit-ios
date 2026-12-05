// Signal 5.0 interactions: the motion pack on YouTube's buttons (vendor/motion.ts), the player effects
// (signal-player-fx.ts), original Signal's press shading and press-in, and tap haptics. Choices come from
// Settings › Look › Customisation (settings.signalMotion), the same twelve slots and defaults as original Signal.
import { createSignalMotion } from './original-signal/motion'
import * as playerFx from './signal-player-fx'
import { installSignalPlayerFx, setPlayerFxPrefs } from './signal-player-fx'
import { noutubeSettingsEvent } from './noutube'
import { isYTMusic, nouStorage } from './utils'

export const SIGNAL_MOTION_DEFAULTS: Record<string, string> = {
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

// original Signal app.css (2104–2126 the motion overlays, 728–736 press-in and vpop, 1990–1998 press shading)
export const INTERACTION_CSS = `
#signal-sfx-layer { position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483000; pointer-events: none; }
.sfx-sub { position: fixed; left: 0; top: 0; z-index: 2; pointer-events: none; }
.sfx-inner { position: absolute; overflow: hidden; }
.sfx-inner.sfx-p3d { overflow: visible; perspective: 420px; }
.sfx-p3d .sfx-face { backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.sfx-face { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; border-radius: inherit; white-space: nowrap; }
.sfx-yl { background: #FFFF00; color: #101010; }
.sfx-dk { background: #080808; color: #FFFF00; }
.sfx-grp { display: flex; align-items: center; gap: 7px; }
.sfx-ck { display: block; flex: none; width: 15px; height: 11.7px; overflow: visible; }
.sfx-bands { position: absolute; left: 0; display: flex; opacity: 0; z-index: 2; }
.sfx-bands i { flex: 1; }
.sfx-clip { position: absolute; inset: 0; z-index: 2; }
.sfx-frame { position: absolute; }
.sfx-ring { position: absolute; inset: -1.3px; border: 1.3px solid #FFFF00; border-radius: 999px; opacity: 0; }
.sfx-fx { position: absolute; inset: 0; z-index: 3; }
.sfx-pt { position: absolute; border-radius: 50%; opacity: 0; will-change: transform, opacity; }
.sfx-spk { position: absolute; opacity: 0; clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%); }
.sfx-sat { position: absolute; left: 0; top: 0; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%; background: #FFFF00; box-shadow: 0 0 6px #FFFF00; opacity: 0; z-index: 4; offset-rotate: 0deg; offset-anchor: center; }
.sfx-icw { position: absolute; pointer-events: none; z-index: 3; }
.sfx-icw > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; stroke-width: 2.3; stroke-linejoin: round; stroke-linecap: round; }
.sfx-ifx { position: absolute; left: 50%; top: 50%; width: 0; height: 0; z-index: 3; }
.sfx-osat { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px 0 0 -2.5px; border-radius: 50%; background: #FFFF00; box-shadow: 0 0 5px #FFFF00; opacity: 0; }
button.sfx-busy > .ytSpecButtonShapeNextIcon, button.sfx-busy .ytSpecButtonShapeNextIcon :is(animated-icon, c3-icon) { visibility: hidden; }

/* everything you press answers at once (pills, chips, toolbar items, header buttons) */
html.signal-aero :is(button, [role='button'], a) { -webkit-tap-highlight-color: transparent; }
html.signal-aero :is(.pivot-bar-item-tab, ytm-chip-cloud-chip-renderer, .mobile-topbar-header button, yt-subscribe-button-view-model button, ytm-bottom-sheet-renderer button) {
  transition: transform .18s cubic-bezier(.2, .8, .2, 1), background-color .15s, color .15s;
}
html.signal-aero :is(.pivot-bar-item-tab, ytm-chip-cloud-chip-renderer, .mobile-topbar-header button, yt-subscribe-button-view-model button):active {
  transform: scale(.96);
  transition: transform .06s;
}
/* a card never shrinks while pressed or held (2.42), but its thumbnail settles slightly as in 1.x */
html.signal-aero :is(ytm-video-with-context-renderer, yt-lockup-view-model):active :is(ytm-thumbnail-cover, yt-thumbnail-view-model) {
  transform: scale(.985);
  transition: transform .08s;
}
/* the watch page's buttons shade while pressed (2.42, from Nozza's recording of YouTube): a soft round patch grows behind
   the icon, then fades as you let go, even on a quick tap; YouTube's own ripple steps aside */
html.signal-aero :is(ytm-slim-video-action-bar-renderer, yt-compactify-video-action-bar-view-model) button { position: relative; isolation: isolate; }
html.signal-aero :is(ytm-slim-video-action-bar-renderer, yt-compactify-video-action-bar-view-model) button yt-touch-feedback-shape { display: none !important; }
html.signal-aero :is(ytm-slim-video-action-bar-renderer, yt-compactify-video-action-bar-view-model) button:not(:is(yt-subscribe-button-view-model *))::before {
  content: ''; position: absolute; left: 50%; top: 50%; z-index: -1; width: 38px; height: 38px; margin: -19px 0 0 -19px;
  border-radius: 50%; background: currentColor; opacity: 0; transform: scale(.55);
  transition: opacity .38s ease-out, transform .38s ease-out; pointer-events: none;
}
html.signal-aero :is(ytm-slim-video-action-bar-renderer, yt-compactify-video-action-bar-view-model) button.vpress::before {
  opacity: .16; transform: scale(1); transition: opacity .1s, transform .16s cubic-bezier(.2, .8, .2, 1);
}
/* a like / subscribe lands with a little pop */
@keyframes signal-vpop { 40% { transform: scale(1.18); } }
html.signal-aero :is(like-button-view-model, dislike-button-view-model) button[aria-pressed='true'] .ytSpecButtonShapeNextIcon { animation: signal-vpop .25s ease-out; }
@media (prefers-reduced-motion: reduce) {
  html.signal-aero * { transition-duration: .01ms !important; }
}
`

export function readSignalMotionPrefs(): Record<string, string> {
  let stored: unknown = window.NouTube?.getSettings?.()?.signalMotion
  if (!stored) {
    try {
      stored = JSON.parse(nouStorage.getItem('nou:settings') || '{}').signalMotion
    } catch {}
  }
  const out = { ...SIGNAL_MOTION_DEFAULTS }
  if (stored && typeof stored === 'object') {
    for (const k of Object.keys(out)) {
      const v = (stored as Record<string, unknown>)[k]
      if (typeof v === 'string' && v) out[k] = v
    }
  }
  return out
}

// original Signal (video.js buzz / WebShell.swift "haptic"): light, or medium for the bigger moments. Parked spares and
// pages without the iOS bridge stay silent.
export function signalHaptic(style = 'light') {
  if ((window as any).SignalParked || document.hidden) return
  ;(window as any).NouTubeI?.haptic?.(style)
}

const TAP_HAPTIC_SEL = [
  'button',
  '[role="button"]',
  'ytm-video-with-context-renderer a',
  'yt-lockup-view-model a',
  'ytm-chip-cloud-chip-renderer',
  '.pivot-bar-item-tab',
  '.ytSuggestionComponentSuggestion',
  'ytm-compact-link-renderer',
].join(',')

let installed = false
export function installSignalInteractions() {
  if (installed || isYTMusic) return
  installed = true
  const style = document.createElement('style')
  style.id = '_signal_interactions_css'
  style.textContent = INTERACTION_CSS
  ;(document.head || document.documentElement).appendChild(style)

  const motion = createSignalMotion()
  const apply = () => {
    const prefs = readSignalMotionPrefs()
    motion.set(prefs)
    setPlayerFxPrefs(prefs)
  }
  apply()
  window.addEventListener(noutubeSettingsEvent, apply)
  motion.install()
  installSignalPlayerFx({ haptic: signalHaptic })
  // a handle for tests and diagnostics (tests/signal-motion-render.mjs drives every effect through it)
  ;(window as any).SignalFx = { motion, player: playerFx, prefs: readSignalMotionPrefs }

  // press shading on the watch page's buttons (video.js 2591–2599)
  document.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target instanceof Element ? e.target : null
      const b = t?.closest('ytm-slim-video-action-bar-renderer button, yt-compactify-video-action-bar-view-model button')
      if (!b) return
      b.classList.remove('vpress-out')
      b.classList.add('vpress')
      const up = () => {
        removeEventListener('pointerup', up, true)
        removeEventListener('pointercancel', up, true)
        setTimeout(() => {
          b.classList.remove('vpress')
          b.classList.add('vpress-out')
          setTimeout(() => b.classList.remove('vpress-out'), 380)
        }, 90)
      }
      addEventListener('pointerup', up, true)
      addEventListener('pointercancel', up, true)
    },
    true,
  )

  // tap haptics (video.js 2609–2611): a light tap on buttons, cards, chips and suggestions; Subscribe turning off is medium
  document.addEventListener(
    'click',
    (e) => {
      const t = e.target instanceof Element ? e.target : null
      if (!t || !t.closest(TAP_HAPTIC_SEL)) return
      const sub = t.closest('yt-subscribe-button-view-model button, ytm-subscribe-button-renderer button')
      signalHaptic(sub && /ytSpecButtonShapeNextTonal/.test(sub.className) ? 'medium' : 'light')
    },
    true,
  )
}
