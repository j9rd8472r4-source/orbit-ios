# Signal 5.0: start here (Codex handover)

**Date:** 5 December 2026, Melbourne. **Release:** Signal 5.0, iOS build 500, bundle id `app.signal.noutube`.
**Branch:** `signal-5.0-work`, pushed to `signal-4.0` (the CI branch) of `j9rd8472r4-source/orbit-ios`.
**Rollback point:** tag `signal-4.7-rollback` = commit `3662c65` (Signal 4.7, build 407).

Signal 5.0 restores original Signal's Dark Aerospace look, motion and haptics on top of the NouTube-based 4.x app.
The playback architecture is unchanged from 4.7: YouTube's mobile site in WKWebView, with the 4.1–4.7 startup and
preparation work and the 4.6 Picture-in-Picture fixes.

## Read in this order

| # | Document | What it answers |
| --- | --- | --- |
| 1 | [PROJECT_OVERVIEW](PROJECT_OVERVIEW.md) | What Signal is, the hard rules, how 5.0 fits the history |
| 2 | [DEVELOPMENT_CHECKPOINT](DEVELOPMENT_CHECKPOINT.md) | The resumable log of the 5.0 work, step by step |
| 3 | [NEW_SIGNAL_ARCHITECTURE](NEW_SIGNAL_ARCHITECTURE.md) | Where every 5.0 piece lives and how the page, the app and iOS talk |
| 4 | [SIGNAL_DESIGN_BIBLE](SIGNAL_DESIGN_BIBLE.md) | Tokens, geometry, type, components, the approved decisions |
| 5 | [ANIMATION_AND_INTERACTION_CATALOGUE](ANIMATION_AND_INTERACTION_CATALOGUE.md) | Every animation with timings, easings, triggers and haptics |
| 6 | [COMPLETE_FEATURE_INVENTORY](COMPLETE_FEATURE_INVENTORY.md) | Every original Signal feature: restored, adapted, already present or incompatible |
| 7 | [MIGRATION_CHECKLIST](MIGRATION_CHECKLIST.md) | What is left to migrate, with guidance per item |
| 8 | [ORIGINAL_SIGNAL_COMPLETE_REFERENCE](ORIGINAL_SIGNAL_COMPLETE_REFERENCE.md) | How original Signal was built and where its files are |
| 9 | [PERFORMANCE_AND_RELIABILITY](PERFORMANCE_AND_RELIABILITY.md) | The 4.x performance work kept, 5.0's measured cost, the startup delay |
| 10 | [KNOWN_ISSUES](KNOWN_ISSUES.md) | What is not right yet, and why |
| 11 | [TESTING_AND_DIAGNOSTICS](TESTING_AND_DIAGNOSTICS.md) | Unit checks, render harness, iPhone test plan (under 30 minutes) |
| 12 | [BUILD_AND_RELEASE_GUIDE](BUILD_AND_RELEASE_GUIDE.md) | How to build, verify and ship an IPA |
| 13 | [REMAINING_ROADMAP](REMAINING_ROADMAP.md) | What to do next, in order |

## Supporting folders

- [REPORTS/](REPORTS/) — every earlier report in full: the 4.4–4.6 performance reports, the 4.7 audit of original Signal's
  speed techniques, and the complete 4.x handover (`REPORTS/SIGNAL_4X_HANDOVER/`, with its evidence and the 4.0 Codex notes).
- [ORIGINAL_SIGNAL_DESIGN_SOURCE/](ORIGINAL_SIGNAL_DESIGN_SOURCE/) — reference copies of original Signal's design files
  (app.css, aero.js, motion.js, fxlib.js, custom.js, player-fx.html, the header, loader and wordmark SVGs). Design only:
  original Signal's YouTube request and stream code is deliberately not copied here.
- [SCREENSHOTS/](SCREENSHOTS/) — 5.0 renders of real m.youtube.com pages and every effect, and 4.7 vs 5.0 side by side.
  Desktop simulation (headless Chromium, iPhone user agent), not iPhone captures.

## Hard rules (unchanged, from the owner)

- Keep the NouTube WebKit playback architecture. Do not reintroduce independent stream extraction, client impersonation
  or circumvention of service restrictions.
- Keep the 4.1–4.7 performance work and the 4.6 Picture-in-Picture fixes. Animations must never compete with video startup.
- Opening the app never interrupts other apps' audio.
- Bundle id stays `app.signal.noutube`. No credentials, signing secrets or private account data in the repository.
- Keep desktop tests, simulations and iPhone measurements clearly separate in every report.
- The owner's manual device testing per release stays within 30 minutes.

## Quick commands

```powershell
node --test tests/signal-5.node.mjs tests/signal-diagnostics.node.mjs tests/signal-preload.node.mjs
```
```powershell
node tests/render/signal-render.mjs --fx
```
