# Project overview

## What Signal is

Signal is the owner's personal iPhone YouTube app. It has had two lives:

1. **Original Signal (1.x–3.9, bundle `app.signal.videos`)** — a native Swift shell (the Orbit iPhone app) around a
   bundled web UI (`Orbit/orbit-app/signal/`). It looked up YouTube streams itself and played them in AVPlayer, with its
   own Home, recommendations, mini player, full-screen player, comments and Settings. It reached a polished
   "Dark Aerospace" design (2.34–2.45) and a motion pack (2.45/3.0). Its stream lookups kept running into YouTube's bot
   checks, and the owner's rules later ruled out independent extraction and client impersonation.
2. **Signal 4.x (bundle `app.signal.noutube`)** — a modified build of [NouTube](https://github.com/nonbili/NouTube)
   (AGPL-3.0, Expo / React Native). The visible UI is YouTube's own mobile site (`m.youtube.com`) in a WKWebView, plus
   NouTube's React Native toolbar and Settings. 4.1–4.7 made startup and video start faster without changing who plays
   the video (see [PERFORMANCE_AND_RELIABILITY](PERFORMANCE_AND_RELIABILITY.md) and [REPORTS/](REPORTS/)).

## What 5.0 does

5.0 brings original Signal's identity to 4.x without touching its playback route:

- **Look:** the Dark Aerospace theme injected into YouTube's page (header field with stars and streaks, the Header
  tile and SIGNAL wordmark, border E, yellow cards, chips, pill tab bar, watch page, comments card, sheets, toasts,
  placeholders), and the same tokens on the React Native chrome (status strip, toolbar, Settings, modals).
- **Motion:** original Signal's motion pack (Subscribe, Like/Dislike, Save) on YouTube's real buttons, the player
  effects (Previous/Next, Play/Pause, Skip ±10 s, Hold for 2×, Buffering) over the video, the sponsor countdown, press
  shading and press-in, all with the original timings, and the original haptics.
- **Launch and identity:** the "Shoot from Black" launch (blank black start, then the animation), the Header Wedge
  icon, Inter, version 5.0 build 500, Dark by default.
- **Settings › Customisation:** the twelve motion slots with the approved defaults and a reset.

## Decisions the owner approved (recorded by the coordinator)

- Header Wedge icon; Header tile + wordmark; "Shoot from Black", starting blank; app launch never cuts other audio.
- Motion defaults `{sub:'overload', like:'overload', save:'overload', pn:'warp', pp:'hyper', auto:'none', cc:'none',
  fs:'none', seek:'hyper', spd:'ff', sb:'tab', buf:'streak'}`.
- Settings › Look › Customisation fits one page with no scrolling.
- Signal's identity is Dark Aerospace (the owner dislikes dark being assumed elsewhere, but it is this app's identity).
- Taste note: avoid outline + hard offset shadow + big round corners together. The approved original bottom tab bar has
  all three and was restored as approved (see [KNOWN_ISSUES](KNOWN_ISSUES.md)).

## Repository facts

| Item | Value |
| --- | --- |
| Local clone | `Orbit/signal4/Signal-4.5` |
| Remote | `origin` = `github.com/j9rd8472r4-source/orbit-ios` (public; doubles as AGPL source availability) |
| CI branch | `signal-4.0` (push triggers `.github/workflows/signal-ios.yml`, ~23 min on `macos-26`) |
| Work branch | `signal-5.0-work` |
| Rollback | tag `signal-4.7-rollback` (`3662c65`) |
| IPA output | artifact `Signal-5.0-ipa` → saved as `Orbit/builds/SIGNALbuilds/Signal-5.0.ipa` |
| Upstream | `Orbit/signal4/NouTube-upstream` (pristine, never edited) |
| Change list for AGPL | `SIGNAL.md` |
