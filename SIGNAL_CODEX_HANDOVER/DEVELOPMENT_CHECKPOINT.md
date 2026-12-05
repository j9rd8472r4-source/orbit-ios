# Signal 5.0 development checkpoint

Resumable log for the Signal 5.0 design restoration. Newest entry at the bottom. Anyone resuming (Claude or Codex)
reads this first, then `START_HERE.md`.

## Fixed facts

- Repository: `Orbit/signal4/Signal-4.5` (clone of public `j9rd8472r4-source/orbit-ios`, CI branch `signal-4.0`).
- Work branch: `signal-5.0-work`. Rollback point: tag `signal-4.7-rollback` = commit `3662c65` (Signal 4.7, build 407).
- Target: Signal 5.0, build 500, bundle id `app.signal.noutube`, unsigned IPA from `.github/workflows/signal-ios.yml`,
  saved as `Orbit/builds/SIGNALbuilds/Signal-5.0.ipa`.
- Source of truth for the look: original Signal `Orbit/orbit-app/signal/*` (app.css `html.video-only` Dark Aerospace
  blocks, aero.js, motion.js, fxlib.js, custom.js, player-fx.html, signal-header.svg, signal-loader.svg).
- Hard rules: keep the NouTube WebKit playback path; no stream extraction, no client impersonation, no circumvention.
  Keep all 4.1–4.7 performance work and the 4.6 Picture-in-Picture fixes. No secrets in the handover.

## Log

### 1. Survey (done)
- Read original Signal app.css (all), aero.js, motion.js, custom.js, player-fx.html, fxlib.js (first 192 lines),
  CHANGELOG Signal entries 1.x–3.9, motion HANDOFF.md, approved icon/launch/motion files in the project library.
- Rendered real m.youtube.com in Edge with iPhone emulation to map the `ytm-*` DOM that Signal 5.0 has to restyle
  (home, results, watch). Harness: CDP over headless Edge (see TESTING_AND_DIAGNOSTICS.md).
- Decision: the visible 4.x UI is YouTube's mobile web DOM + the NouTube React Native toolbar and Settings. The
  restoration is therefore (a) an injected Signal theme + motion layer in `content/`, (b) React Native chrome colours,
  splash, icon and font, (c) a Signal section in Settings.

### 2. Page theme (done, d48539d and earlier)
- `content/signal-theme.ts`: Dark Aerospace for YouTube's mobile DOM (tokens, header tile + wordmark, aerospace field
  with stars and streaks, yellow cards, pill tab bar, search, results, watch, channel, You, playlists, sheets).

### 3. Motion and haptics (done, d48539d, c691f9d)
- Original motion.js and fxlib.js in `content/original-signal/`, player stage in `content/signal-player-fx.ts`,
  interactions and haptics in `content/signal-interactions.ts`, Swift `haptic` function.

### 4. App shell (done, 691ed11)
- Shoot from Black launch, status strip, Dark chrome colours across React Native, Settings › Customisation, Header
  Wedge icon, Inter, 5.0 build 500, pre-5.0 settings migrate to Dark once.

### 5. Shared geometry, tests, harness (done, 748a91d)
- `lib/signal-aero.ts`, `components/signal/shoot-timeline.ts`, `tests/signal-5.node.mjs` (in CI), `tests/render/`.

### 6. Polish from the renders (done, 638757e)
- Quiet confirmation toasts, no loupe on long press, thumbnails stay still on press; fixes to results search,
  channel title, playlist rows, buttons and tabs, Open App hidden.

### 7. Handover documents (done)
- This folder: all documents, reports, design sources, screenshots. Secrets grep clean.

### 8. Build (done)
- First build (ab6de12) had `UIUserInterfaceStyle = Automatic`: expo-splash-screen forces that when the splash config has a
  `dark` entry. Removed the entry (both colours were #080808); `tests/signal-diagnostics.node.mjs` now guards it.
- Shipped build: commit a0021e8, CI run 47486955176. `Orbit/builds/SIGNALbuilds/Signal-5.0.ipa`, 43,196,349 bytes,
  SHA-256 `9d834a6d04e6d09e35a034faf5dc0e7d1e6a0587f673426450bc365bf92c5cf9` (matches the CI log). Info.plist:
  `app.signal.noutube`, 5.0, 500, Dark, UIAppFonts Inter.ttf; `unzip -t` clean.

### 9. Next
- The owner's iPhone check, then REMAINING_ROADMAP from the top.
