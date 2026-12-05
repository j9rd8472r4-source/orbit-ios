> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Signal 4.3 video startup

Build 403 targets taps on eligible YouTube video links through the first frame scheduled for display. It keeps the existing WebKit session, page router and player.

The [Mac build](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47449120853) compiled commit `9606963cdeded352361ccced67076a694cb785b2`. The extracted `Signal-4.3.ipa` passed the archive digest, ZIP integrity, plist and iOS arm64 executable checks. Its SHA-256 is `4b27e1ededf08d9073a5f4f8e61302738c628d8ee4201e50e887268c4606fe53`.

## Confirmed work on the startup path

- The old streaming watch handler could transform the player and watch-next entries synchronously when they arrived together. The consumer now receives the filtered player entry before watch-next is transformed. The same-chunk regression test proves this ordering. A synthetic 1.14 MB response gave median player-entry availability of 0.29 ms in 4.2 and 0.18 ms in 4.3 across 20 samples. That isolated local measurement does not predict phone startup latency.
- Preparing a new video also initiated native lock-screen artwork, SponsorBlock and optional player controls. On iOS those tasks wait until the player's readiness signal and the next render opportunity, with a 1.2-second upper delay. The current playback rate and explicitly selected quality still apply before that work. Automatic quality remains under the site's control.
- An eligible successful player response can supply a direct HTTPS media origin for a browser preconnect. This is limited to the tapped video, one hint per 20 seconds per browsing session, and visible foreground playback. It sends no speculative player or media requests, never uses signed URL paths as a hint, and skips capped or unsupported cases. An emitted hint does not establish that WebKit opened or reused a connection. No media is preloaded.

## Measurement and limits

The export reports median and worst measured tap-to-first-frame latency for the first measured playback in the browsing session and later playback. It also groups attempts by whether a connection hint was sent. The stored stages are confirmed tap, document or history navigation where observed, response headers where attributable, matched player response, initial buffering, metadata readiness, media playing, first compositor frame, and a subsequent half-second of advancing playback.

Same-origin document navigation carries one expiring selection in WebKit session storage, and the selection identifier is excluded from exports. Previews, old or mismatched player frames and ad playback are excluded. Missing browser frame support, media errors, superseded taps and timeouts do not count as observed first frames. Navigation events may be unavailable for some SPA transitions. The current instrumentation covers eligible web video-link taps, not native queue actions or all YouTube Music and player button paths.

YouTube still controls its network response, the WebKit media pipeline receives and decodes the actual media, and this checkout cannot measure the user's iPhone. No phone median or worst-case values are available yet. The old 4.2 `selection-playing` event is not a first-frame baseline.

## Device session, 30 minutes maximum

On the same Wi-Fi and phone, choose several normal public videos. If 4.2 is still installed, capture two app-relaunch-to-first-video trials and four later video taps using screen recording, where practical. Install 4.3 over it, repeat the taps and use **Settings → Export diagnostics**. If the baseline is unavailable, collect just the 4.3 session. Count any failed starts and record results above three seconds as well as the median. There is no need to wait several days.

