# Signal live YouTube playback benchmark

This runs real YouTube in iOS Simulator using UIKit, WKWebView and XCUITest. It does not serve local media, resolve streams, sign in, suppress ads, change user agents or prepare a candidate. It uses fresh, ephemeral website data for each trial. The host runs the pinned web content bundles from pristine NouTube and shipped Signal 5.1 under the same conditions as the plain WKWebView control. It does not run either complete application.

## Run

Run from the `signal-5.3-live-playback` experiment branch in `j9rd8472r4-source/orbit-ios`. See `.github/workflows/signal-live-playback.yml` for the exact pinned commits, bundle build commands, XcodeGen project generation, simulator selection, `xcodebuild test`, and artifact export. A Mac with the specified Simulator runtime can run those commands without GitHub. A physical run requires an iPhone available to Xcode, Developer Mode, and development provisioning for the host and UI test runner. For a device run, select the physical destination and configure automatic signing with the developer’s team. The project disables signing by default for Simulator builds.

Download the run's `signal-live-results` artifact and summarize it with Python 3.

```sh
python3 tests/ios/SignalLivePlayback/summarize.py /path/to/signal-live-results
```

An Actions success or XCTest skip only describes the test runner. Inspect the rows to establish whether real video played. A working control produces a content first-frame callback. A valid tap-to-frame trial additionally needs a matching trusted DOM touch/click from XCUITest and a nonnegative latency. Automatic frames verify transport but are ineligible for tap latency.

## Measurement rules

- A direct watch URL is a control for supported live playback. The comparison uses the exact target card on the real YouTube search page. It taps the visible card with iOS UI automation. If the watch page requires a second visible Play tap, report that cohort separately. Search loading before selection is outside the timed path.
- An expected-display timestamp from `requestVideoFrameCallback` is the frame measurement. The harness separates identified ad frames from content frames and checks the active player ID when the player exposes it. XCUITest launch, query and polling time does not contribute to the measurement.
- Main-frame navigation callbacks and browser events observe navigation, response, DOM readiness, media load, metadata, readiness, stalls and presentation. Resource Timing collects exposed player, watch, and media resource timestamps and HTTP statuses. The log excludes URLs, cookies, response bodies, account information, and headers. Native media transport, browser retries, closed ad frames and cross-origin failures may be hidden from the page. Multiple entries are requests observed, not proof of retries.
- Percentiles include only confirmed timed frames. Threshold percentages include all attempts for that route, including failures. Compare the same asset and route across all three arms. UI gestures on the standalone Simulator are no substitute for a physical-device validation of the released application.
- Main-frame or observable player 401/403/429 and visible consent, verification or sign-in interstitials stop the experiment. The harness does not perform automatic retries past a restriction, consent or authentication. The two control titles provide one bounded alternate if the first fails without identifying a restriction.
