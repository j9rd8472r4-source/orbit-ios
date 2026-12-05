> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Design and feature references from Signal 3.x

For roadmap step 3 (Dark Aerospace) and step 4 (restore 3.9 features). All paths are under `C:\Projects\SoftwareProjects\Orbit\`. ChatGPT's design package from the user is the authority on design. These are the implementation sources.

- **Approved Dark Aerospace package:** `design/SIGNAL_Dark_Aerospace_Final.zip`. Start with the archive's `Signal_Dark_Aerospace_Reference/README.md`. Its `implementation/` folder holds final overrides, theme policy and starfield references. Its `references/` folder holds the approved Home border E, Playback and Profile diagrams.
- Implemented tokens: `orbit-app/app.config.js` (`signal` section), with the Dark Aerospace rules and later screen adjustments in `orbit-app/signal/app.css`.
- Header field, streaks and stars: `orbit-app\signal\aero.js`. Logo: `signal-header.svg`. Fonts: `inter.ttf` (Inter licence), plus the Anton font licence file.
- Motion and button effects (approved reference code): `orbit-app\signal\fxlib.js`, `motion.js`, `player-fx.html`. The customisation screens are in `custom.js`.
- App icons: `ios\Signal\Assets.xcassets`, `ios\Signal\make-icons.js`, `ios\Signal\icon-src`.
- Earlier variants: `docs\research\SIGNAL_O2A_Beacon05_RedlineScan04_for_Claude.zip`
- Legacy screen and player behavior: `orbit-app/signal/video.js`, `orbit-app/signal/local.js`, and `ios/Orbit/VideoPlayer.swift`. Consult the version history before porting a feature.
- **3.x feature list:** `AI_HANDOFF.md` section 3 and `CHANGELOG.md`. These are good candidates for step 4, though many may already exist in NouTube:
  - SponsorBlock (NouTube has it)
  - captions and auto-translate
  - Most-replayed heatmap
  - dislike counts (NouTube has them)
  - double-tap and hold gestures
  - pinch zoom
  - minimise to a mini player
  - Shorts handling
  - history search
  - diagnostics screen (You › Player request and refusal counts)
- The 3.x recommendation and Home-ranking work (`SIGNAL_Recommendation_Research.zip`, `taste.js`) may be dropped. The user agreed that the recommendation data can be lost.

