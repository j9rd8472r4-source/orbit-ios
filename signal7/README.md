# Signal 7.0: iPhone-first playback experiment

A barebones app whose only goal is visible video within 3 s of a tap, on a real iPhone, with no preloading.

**What it is:** UIKit + one `WKWebView` on `m.youtube.com`, created once at launch and kept. One page script
(`Signal7/signal7.js`, ~350 lines) injected at document start. No React Native, Expo, CocoaPods, Python/yt-dlp,
proxy, spare views, preloading, desktop mode or external servers. Bundle id `app.signal.seven` (installs next to
every older Signal). Version 7.0, build 700.

**Why 4.x-6.x stalled at 0:00 (main hypothesis):** NouTube removes ads from the player *response*
(`adPlacements`, `playerAds`, ...). Since mid-2025 YouTube's streams for a response that planned ads carry a
*backoff* on the first media request of about 80% of the ad length. With the ad removed, nothing plays during that
wait, so the video sits at 0:00 for roughly 10-15 s, while the page, comments and recommendations are already up.
Desktop mode and plain Safari don't show it (different player path, or the ad plays during the wait).
Signal 5.6's `params` rewrite did not ask for an ad-free player in the way the backoff respects.

**What 7.0 does about it:** every player request (`/youtubei/v1/player` and mobile `get_watch`) carries
`playbackContext.contentPlaybackContext.isInlinePlaybackNoAd = true`, so YouTube serves a player with no ads and
no backoff. Ad keys are still neutered in every player response (same-length rename, works while the response
streams), and ad cards are hidden, so playback stays ad-free even if YouTube ignores the flag. A watch page opened
as a whole document carries a server-made response without the flag; if it planned ads, 7.0 drops it so the player
asks again with the flag.

**Diagnostics:** bottom bar shows the last tap-to-frame time. Diagnostics › Copy all gives every trial with
marks in ms after the touch (URL change, player request/response, play() call, first media request/answer,
first frame while paused/playing), ads removed, playability (YouTube refusals counted apart from app delay),
network (Wi-Fi/cellular), and the longest wait with a likely cause. Two switches allow an A/B on the phone:
the no-ad request flag, and the fresh request for whole watch pages. Ads are removed in both arms.

**Build:** `.github/workflows/signal7.yml` (push to the branch or Run workflow) makes artifact `Signal-7.0-ipa`.
`node --test tests/page-script.test.mjs` checks the page script.

Written from scratch for Signal; NouTube (AGPL-3.0, read-only in `signal4/`) was studied as a reference.
