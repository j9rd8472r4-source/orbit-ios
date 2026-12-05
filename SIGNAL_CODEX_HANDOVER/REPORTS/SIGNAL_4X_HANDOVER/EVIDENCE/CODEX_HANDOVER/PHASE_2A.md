> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Phase 2A local findings

## Startup

- Build 400 waits for the bundled content script before mounting the main React Native page. It starts the asset read after the initial render and fetches the resolved local URI over the React Native fetch bridge. Build 401 starts that work at route-module load, reuses the promise on remount, reads the iOS asset directly with Expo FileSystem and falls back to the previous fetch path. A failed read gives a retry action.
- Build 400 runs JavaScript in the new WebKit page to check whether it is blank, then calls native code again to navigate. Build 401 performs that check and the first load together in native code. The guard preserves navigation already underway and the normal URL loader retains its proxy validation.
- These changes remove work from startup. They do not establish whether bundle loading, network navigation, site rendering or playback dominates elapsed time on the iPhone. Compare the launch, asset-ready, script-ready, shell-mounted, navigation, content-injected and home-content events. The launch event starts at route-module evaluation after some native and React Native boot work. Home content detects a known video row, which is an approximation of feed readiness.

## Playback architecture

- One iOS WKWebView loads YouTube using the inherited request and session behavior. The site's media element owns streaming and buffering. Native Now Playing, audio session handling, PiP and lock-screen commands connect to that web player. yt-dlp serves the separate download path. The split watch view is Android-only.
- The content bundle attaches at document start. It supports page changes without a fresh native navigation and already filters previews from progress reporting. Diagnostics observe media state in the main page and check the existing player request paths for HTTP errors. The changes leave request identity, filtering, retries and playback routing as they were in build 400.
- An access prompt may arrive in an HTTP 200 response or as page UI. HTTP errors alone cannot classify those prompts. An auth-page event records Google account navigation and cannot establish the signed-in state. An ad marker is evidence from a player CSS state. A zero count cannot establish ad-free playback. Media startup, completed stalls, interrupted stalls and sparse advancing progress are separate signals. Link selection timing is available for matching in-page Watch transitions; full document navigations may omit that timing.

## Bundle identity

| Release | Bundle identifier | Build |
| --- | --- | --- |
| Signal 3.9 archived IPA | app.signal.videos | 117 |
| Signal 4.0 archived IPA | app.signal.noutube | 400 |
| Signal 4.1 configured source | app.signal.noutube | 401 |

With the same Apple signing team and Sideloadly bundle settings as 4.0, 4.1 is configured as a 4.0 update. It is a separate app from 3.9, which can remain installed alongside. Inspect the signed identity on a real device if Sideloadly overrides it.

## Export and build status

Use **Settings → Export diagnostics** after normal use. The JSON holds up to 1,600 events from the last 14 days. Writes are batched and requested when the app goes to the background. The log contains timestamps, enumerated markers, bounded durations, coarse network changes and error codes. It contains no URLs, video IDs, titles, account identifiers, SSIDs, cookies or tokens. Nothing is uploaded automatically.

GitHub confirmed that the connected account owns the public orbit-ios repository. After explicit approval, the 4.1 source and tests were published to `signal-4.0` in commit `a56078c433095987f81f02d90e16da791e7a0af0`. The existing Mac workflow compiled the device target with Xcode 26.6 and uploaded the unsigned `Signal-4.1.ipa`. The job log confirms bundle ID `app.signal.noutube`, deployment target iOS 16.4, and packaging version 4.1 read from Info.plist.

- [Successful Mac run 47314256031](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47314256031)
- [Download artifact 15832365637](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47314256031/artifacts/15832365637)
- GitHub artifact archive SHA-256: `ba973693dc27eecddf5e899fa6dc79ad26e667df0406e2fe19bbe6bd715c385b`.

The 4.1 archive is now present on Windows. Its SHA-256 matches the GitHub artifact, both ZIP integrity checks passed, and the extracted Info.plist confirms version 4.1, build 401 and bundle ID `app.signal.noutube`. Device feedback confirms that 4.1 runs but remains slow.

