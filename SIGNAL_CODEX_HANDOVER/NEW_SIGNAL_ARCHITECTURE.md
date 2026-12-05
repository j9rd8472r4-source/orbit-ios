# New Signal architecture (5.0)

Playback is the 4.7 architecture, unchanged; read [REPORTS/SIGNAL_4X_HANDOVER/04_PLAYBACK_ARCHITECTURE.md](REPORTS/SIGNAL_4X_HANDOVER/04_PLAYBACK_ARCHITECTURE.md)
for views, spares, preparation and handover. This page covers what 5.0 adds.

## Layers

```
iOS (Swift)            modules/nou-tube-view/ios/NouTubeView.swift      bridge message "haptic" -> UIImpactFeedbackGenerator
                       modules/nou-tube-view/ios/NouTubeViewModule.swift  Function("haptic") for React Native screens
React Native shell     app/_layout.tsx                                   status strip, #080808 frame, light status bar, ShootFromBlack
                       components/signal/                                ShootFromBlack, shoot-timeline, SignalStatusStrip, tokens, loader-stars
                       components/header/NouHeader.tsx                   toolbar #13101E, yellow icons
                       components/modal/SettingsTree.tsx                 Customisation pages, aerospace surfaces
                       components/modal/SignalCustomisation.tsx          the list and the picker
                       states/settings.ts                                signalMotion, theme default 'dark', pre-5.0 migration
Shared, pure           lib/signal-motion.ts                              12 controls, styles, defaults, normalize
                       lib/signal-aero.ts                                lcg, Home/play geometry, starfield
Page (content script)  content/main.ts                                   installs theme + interactions
  bundled by bun to    content/signal-theme.ts                           Dark Aerospace CSS, header decoration, quiet toasts
  assets/scripts/      content/signal-assets.ts                          the Header tile + wordmark SVG (original, verbatim)
  main.bjs             content/signal-interactions.ts                    press shading, press-in, tap haptics, SignalFx handle
                       content/signal-player-fx.ts                       player effects stage, triggers, sponsor countdown
                       content/original-signal/motion.ts                 original motion.js (button effects), adapted to YouTube's DOM
                       content/original-signal/fxlib.ts                  original fxlib.js verbatim, Trusted Types wrapped, lazy
                       content/player.ts                                 SponsorBlock loop calls signalSponsor()
```

## How a setting reaches the page

1. Settings › Customisation writes `settings$.signalMotion` (Legend state, persisted in MMKV, normalised on load).
2. `components/page/MainPageContent.tsx` already syncs the whole settings object to the page (`settingsSyncScript`):
   `window.NouTube.getSettings()`, the `noutube:settings` event and `localStorage['nou:settings']`.
3. `content/signal-interactions.ts` `readSignalMotionPrefs()` reads it through `normalizeSignalMotion` and hands the
   choices to the motion pack (`motion.set`) and the player effects (`setPlayerFxPrefs`). Reduce Motion turns all to None.

## How a haptic happens

- Page: `signalHaptic(style)` → `window.NouTubeI.haptic(style)` → bridge `post('haptic', style)` → Swift
  `UIImpactFeedbackGenerator(.light | .medium)`, only while the view is in a window and the app is active.
  Parked spare views (`window.SignalParked`) and hidden documents never buzz.
- React Native: `NouTubeViewModule.haptic('light')` (Customisation picks and reset).

## Trusted Types

YouTube enforces Trusted Types. Every `innerHTML` / `insertAdjacentHTML` in Signal code goes through
`nouPolicy.createHTML` (`content/utils.ts`). `original-signal/fxlib.ts` had its 26 sites wrapped in `__tt()` by an AST
transform, otherwise verbatim. New code must do the same or the page throws "requires TrustedHTML".

## Spare views

The 4.5–4.7 spare views load the same bundle. Every Signal effect and haptic checks `window.SignalParked` /
`document.hidden`; nothing draws or buzzes in a parked page. The header decoration paints only when a topbar exists.

## The launch

The native splash is plain `#080808` with no image (`app.config.ts` expo-splash-screen). `ShootFromBlack` mounts with the
root layout (cold launch only), plays 3.1 s on the UI thread (reanimated worklets driving react-native-svg props), fades
over 0.25 s and unmounts. A 4 s timer guarantees removal. It plays no sound and takes no audio session.

## Fonts

Inter (variable, OFL) is registered with the app through the expo-font plugin, so the page's CSS
(`Inter, 'Inter Signal', -apple-system…`) can use it in WKWebView. React Native text keeps the system font (see
KNOWN_ISSUES).
