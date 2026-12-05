> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Status (2026-12-04)

## Roadmap
| # | Step | State |
|---|---|---|
| 1 | Foundation: compile and install the NouTube-based IPA | **Provisionally done.** It was built, installed with Sideloadly on the user's iPhone 16e, and it works. |
| 2 | Reliability evaluation: playback reliability, ad-free, load time, account compatibility, network stability | **Phase 2A build packaged.** Build 401 adds startup improvements and automatic diagnostics. Sideloading and iPhone observations are pending. See [PHASE_2A.md](PHASE_2A.md). |
| 3 | Visual redesign: Dark Aerospace | Not started (blocked by step 2) |
| 4 | Restore important Signal 3.9 features where feasible | Not started |
| 5 | Optimisation: load speed, responsiveness, battery, resources | Brought forward ahead of redesign. The user clarified that 4.1 and 4.2 still feel slow after tapping a video. See [4.3 video startup](PERFORMANCE_4.3.md). |
| 6 | Final refinement and a sustainable upstream update process | Not started (an update procedure is sketched in BUILD.md) |

## Done and verified
- Upstream NouTube cloned unchanged at `d623235` ("desktop: 0.3.5"; package.json 0.7.11, upstream iOS 0.7.6).
- The shipped build is upstream plus `a2e2cf7`. Local commit `7a8aaad` adds handover documentation. See `SIGNAL.md` and `HISTORY.md` for the shipped delta.
- Cloud build run 47303008078 succeeded in 22m43s: https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47303008078
- I checked the IPA's Info.plist: display name Signal, bundle id `app.signal.noutube`, version 4.0, build 400, MinimumOSVersion 16.4, UIBackgroundModes audio/fetch/processing. The IPA holds `main.jsbundle`, `Frameworks/Python.framework` and `python/app_packages/yt_dlp`. Size is 44 MB.
- The local `Signal-4.0.ipa` passed ZIP entry CRC validation. SHA-256 is `9d4ce75f12174f57cf07aaf21e007a880d75caa0829b29301a54d76a12fec485`.
- The user installed it with Sideloadly. Reported result: it works, loading is noticeably slow, and the UI looks unsatisfactory (expected: this is the stock NouTube UI).

## Untested or unknown
- Whether playback stays ad-free over many videos, including YouTube Music and Shorts.
- Long sessions: background audio with the screen off, the lock screen, PiP, and network changes between Wi-Fi and mobile data.
- Signing in to a Google/YouTube account inside the web view, and whether subscriptions, history and playlists work signed in.
- Whether bot checks ("Sign in to confirm you're not a bot") or 429s happen at Signal 3.x rates.
- Downloads (yt-dlp on the phone). Upstream's notes say some videos have no compatible MP4.
- NouTube's own account sync (Supabase, `lib/supabase/`). Its server belongs to Nonbili.
- Where the slow loading comes from. `app/index.tsx` waits for the bundled content script to load and be read before mounting `MainPage`. The iOS web view injects its script at document start and loads the site. Its navigation callbacks report page progress, which can precede a usable feed or actual playback. No phase timings are available yet.

## Suggested way to do step 2
1. Keep a test log in `CODEX_HANDOVER/TEST_LOG.md`. Record date, network, signed in or out, video, and the result: plays / ad seen / stalled at N s / error text.
2. Ad-free: watch 30 or more videos, both long ones and ones that normally carry pre-rolls, signed out and signed in. Also try YouTube Music.
3. Reliability: play for an hour or more with the screen locked. Switch Wi-Fi to cellular mid-video. Background the app and return after an hour.
4. Load time: screen-record three cold launches of the installed build with the same network and account. For each run, close Signal in the app switcher, open it from the Home Screen, and play the same public video. Record icon tap to visible app shell, icon tap to tappable feed, and video tap to first moving frame or audible playback. Keep warm launches in separate rows. If the recordings cannot isolate the delay, consider a diagnostic build with local timestamps for script readiness, navigation and playback.
5. Sort each finding into **fundamental limitation** (YouTube's side, iOS, WKWebView, or the sideloading limits) or **bug** (fixable in our code or upstream). The user asked for this distinction.

## Known limitations already
- No Mac locally. Every native build is a roughly 23-minute GitHub Actions run, and on-device debugging tools aren't available.
- With a free Apple ID, Sideloadly installs expire after 7 days, at most 3 sideloaded apps can be installed at once, and new app IDs per week are limited.
- `bun` isn't installed on the Windows laptop, so `bun test` hasn't been run locally. The workflow runs `bun install` but no tests.

