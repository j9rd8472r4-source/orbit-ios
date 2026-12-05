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
