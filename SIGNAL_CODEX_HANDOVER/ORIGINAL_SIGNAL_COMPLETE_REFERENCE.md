# Original Signal: complete reference

Original Signal (1.x–3.9, bundle `app.signal.videos`, last build 3.9 / 117) lives in the Orbit repository:

| Path | What it is |
| --- | --- |
| `Orbit/orbit-app/signal/index.html` | the web UI's entry; script order matters (one shared global scope) |
| `Orbit/orbit-app/signal/app.css` | all styles; Dark Aerospace blocks are under `html.video-only` (2.34+), motion overlays 2104–2126, press-in 728–736, press shading 1990–1998, Customisation 2129–2198 |
| `aero.js` | the aerospace field: lcg, GEOMETRY.home / play, homeStars / playStars, markBands, STATUS_KEEPOUT |
| `motion.js` | the button motion pack (DEFAULTS, MS durations, SUB, ICN, makeAnim, styleOf, CHECK) |
| `fxlib.js` | the approved reference library: BTNFX (buttons), PLFX (player controls), SKFX (skip / 2× / sponsor), BUFX (buffering) |
| `custom.js` | Settings › Look › Customisation (12 controls, groups, descriptions, picker with preview, Slow-mo) |
| `player-fx.html` | the see-through stage over the native video that ran fxlib |
| `video.js` | screens: watch page, You, Settings, Diagnostics, press shading, `buzz()` haptics, comments, sponsor UI |
| `app.js` | app shell: screens stack, loader (`hideLoader`), skeletons |
| `local.js`, `yt.js`, `taste.js` | stream lookups, YouTube requests, caching, the taste ranking. **Not to be ported** (extraction / request strategy) |
| `gestures.js`, `stage.js` | gestures and shelves of the old UI |
| `signal-header.svg`, `signal-wordmark.svg`, `signal-loader.svg` | Header tile + wordmark, wordmark alone, "Shoot from Black" |
| `inter.ttf`, `inter-license.txt`, `anton-license.txt` | type (Inter OFL; the wordmark outlined from Anton) |
| `Orbit/ios/` | the Swift shell: WebShell.swift (bridge, haptic), VideoPlayer.swift (native player, mini player, full screen), PlayerFX.swift |
| `Orbit/CHANGELOG.md` | every Signal release with the reasons; Signal entries from line 6 (3.9) down to 1.x |

Design-only copies are in [ORIGINAL_SIGNAL_DESIGN_SOURCE/](ORIGINAL_SIGNAL_DESIGN_SOURCE/). Approved design packs and icon
options are in the owner's project library (for example `signal-icon-options/HeaderWedge-1024.png` and `.svg`).

## How original Signal worked (short)

- A Swift app hosted a local web page (the UI) and a native AVPlayer. The page asked YouTube for stream addresses and
  page data itself, ranked Home on the phone, and told the native player what to play. The player drew its own
  controls (PlayerFX), mini player, full screen and Picture in Picture.
- YouTube's bot checks refused its lookups on some networks (most on the owner's Wi-Fi). 1.47–3.9 are mostly about
  sending fewer requests, backing off, and falling back to YouTube's embedded player.
- The owner's later rules (no independent extraction, no client impersonation, no circumvention) retired that design;
  Signal 4.x is the replacement (see [PROJECT_OVERVIEW](PROJECT_OVERVIEW.md)).

## The design timeline

| Version | Design step |
| --- | --- |
| 1.37 | Beacon icon, O2A wordmark, Redline Scan startup |
| 2.3 | "Afterglow" overhaul |
| 2.24 | Track Beacon icon, tile + wordmark header, Settings screen behind the You cog |
| 2.25 | "Concentric" start screen |
| 2.32–2.33 | "Selective" yellow theme; Inter; the pill tab bar |
| 2.34 | **Dark Aerospace**, the only theme: tokens, aero.js, border E |
| 2.35 | Header Wedge icon |
| 2.36 | "Shoot from Black" start screen |
| 2.37 | card and playback contrast, Settings two-tone panels (option C), header follows the finger |
| 2.38–2.39 | search pages, results, profile, sheets |
| 2.41–2.44 | Settings design C, comments preview, channel compact header, profile, library bars |
| 2.45 | motion pack part 1 (buttons) and Customisation |
| 3.0 | motion pack part 2 (player) |

## Where each original piece went in 5.0

| Original | 5.0 |
| --- | --- |
| app.css Dark Aerospace | `content/signal-theme.ts` (YouTube's DOM) and React Native classes |
| aero.js | `lib/signal-aero.ts`, `content/signal-theme.ts aeroSvg`, `components/signal/SignalStatusStrip.tsx` |
| motion.js | `content/original-signal/motion.ts` (lines 8–139 verbatim; subAnim / iconAnim adapted to overlays) |
| fxlib.js | `content/original-signal/fxlib.ts` (verbatim, Trusted Types wrapped, loaded lazily) |
| player-fx.html | `content/signal-player-fx.ts` (stage logic verbatim, triggers from YouTube's media events) |
| custom.js | `lib/signal-motion.ts` (data) + `components/modal/SignalCustomisation.tsx` (screens) |
| signal-header.svg | `content/signal-assets.ts` |
| signal-loader.svg | `components/signal/ShootFromBlack.tsx`, `shoot-timeline.ts`, `loader-stars.ts` |
| video.js buzz / WebShell haptic | `content/signal-interactions.ts signalHaptic`, `NouTubeView.swift "haptic"` |
| Header Wedge icon | `assets/images/icon.png` |
| inter.ttf | `assets/fonts/Inter.ttf` (+ `Inter-OFL.txt`) |
