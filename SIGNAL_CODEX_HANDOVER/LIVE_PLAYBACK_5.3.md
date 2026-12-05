# Signal 5.3 live playback testing

## Result

The hosted iOS Simulator reached the ordinary public YouTube watch page, sent a real XCUITest tap to its Play control, and recorded a trusted DOM click with active user activation. YouTube then presented a verification requirement in the plain WKWebView arm. The video element stayed paused at `readyState=0`. No ad or content frame was recorded, and the harness stopped after the first restriction. No NouTube or Signal 5.1 playback trial followed it.

This is a confirmed blocker for the hosted unauthenticated playback test. It does not establish whether the verification prompt was triggered by the network, browser environment, logged-out state, or another YouTube condition. It also cannot explain the slow playback seen on an iPhone in earlier releases. The prior experiment lacked proof of a real activation. This run recorded one and showed what happened afterward.

| Environment | Watch attempts | Main page | Trusted play taps | First frames | Result |
| --- | ---: | --- | ---: | ---: | --- |
| Plain WKWebView, normal ads and default client identity | 1 | HTTP 200, document loaded | 1 | 0 | Player presented a verification requirement |
| Pinned pristine NouTube content bundle | 0 | - | - | - | Stopped at the plain control |
| Pinned Signal 5.1 content bundle | 0 | - | - | - | Stopped at the plain control |

Native elapsed time from issuing the control's watch load was 2.84 s to provisional navigation, 3.15 s to main-response headers, 8.22 s to navigation commit, and 10.41 s to native finish. The Play pointer event arrived at 12.68 s and the trusted click at 13.32 s. These timings show that the page loaded and the UI tap reached it. They are not tap-to-first-frame times. There was one exposed media resource entry before the tap, with no readable HTTP status. That entry cannot establish that WebKit received playable bytes or retried.

The automation returned an XCTest skip at the policy stop, with one raw row. The summary intentionally contains no latency percentiles or matched comparisons. The [Mac Actions run](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47497020468) and its [verified raw result](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47497020468/artifacts/15923745088) preserve the trust evidence, stage times, restriction classification and early stop. The tested remote revision is `91248acba1330b339b77872fdc324cc9a4ae27ee`.

## Harness and next viable test environments

The [benchmark runbook](../tests/ios/SignalLivePlayback/README.md) explains the native tap, search-card routes, frame and ad observations, pinned bundles, result schema and reproducible analysis. It keeps selection-only, selection-plus-Play, and already opened watch controls separate. Plain WebKit, pristine NouTube and Signal 5.1 share the default user agent, ephemeral browser data and normal ads. This comparison isolates the tested content bundles from the application shell. It does not change or replace any shipping code.

1. Run the same XCUITest on a local or self-hosted Mac with an iPhone available to Xcode on its normal connection. Test the plain control first. If playback is allowed, the identical real-video selection suite can collect a distribution across the three arms. The project's configured Mac jobs run on GitHub-hosted `macos-26`. A connected, provisioned iPhone is outside that workflow's current access.
2. If the comparison host itself requires authentication, use the service's normal sign-in flow in an authorized app/session. Never put an account or its cookies in CI. For the released Signal app, export its built-in tap-to-frame diagnostics during ordinary use. Those samples can investigate Signal's physical-device slow tail, although by themselves they cannot produce the three-arm benchmark.

No client impersonation, stream extraction, challenge workaround, access retries after verification, synthetic media benchmark, production optimization, or new IPA was used for this assignment.
