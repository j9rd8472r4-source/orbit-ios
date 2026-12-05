# Diagnostics and next-release investigation

## Current instrumentation

- [content/signal-diagnostics.ts](../content/signal-diagnostics.ts) observes general navigation/media timing; [content/signal-video-startup.ts](../content/signal-video-startup.ts) pairs taps with video frames. [content/intercept.ts](../content/intercept.ts) tags watch/search response and filter times and player HTTP checks. [NouTubeView.swift](../modules/nou-tube-view/ios/NouTubeView.swift) supplies navigation, process and coarse connection signals. [content/signal-preload.ts](../content/signal-preload.ts) reports per-candidate stage timings and observable resource counts. Native wrappers merge the events.
- [lib/signal-diagnostics-data.ts](../lib/signal-diagnostics-data.ts) `diagnosticEvent`, `sanitizeVideoStartup`, `sanitizePreload`, `retainedDiagnostics`, `summarizeVideoStartup` and `summarizeSignalPreload` define the event allowlist, privacy boundary and summary. [lib/signal-diagnostics.ts](../lib/signal-diagnostics.ts) `recordSignalDiagnostic`, `flushSignalDiagnostics` and `exportSignalDiagnostics` write locally, tag the producing build and share on demand. Exports are schema 4 as of build 404. Events retain up to 1,600 and 14 days; the process drops beyond 24 events per second and writes in batches. The summary filters to the current build and raw retained events include older ones.
- In **Settings → Export diagnostics**, export one JSON after a labeled test block. It normally excludes video IDs, URLs, cookies, SSIDs, user agents, accounts and tokens. Exports do contain timestamps and behavioral traces, so keep real exports private. A [synthetic schema example](EVIDENCE/diagnostics-schema4.synthetic.json) illustrates the data shape without claiming a device result.

| Metric | How to read it |
| --- | --- |
| `video-startup` | `route` is `document` or `in-page`, `cohort` is `cold`/ `subsequent` based on the browsing session's prior measured frames. It is not a native process-start definition. Per-stage times are from the tap; absent stages are unknown |
| Playback result | Only matching compositor callbacks count as exact first frames. Timeouts, superseded starts, media errors and unsupported callbacks remain visible. A playing proxy can end a promotion watchdog but is not an exact frame |
| `preload-attempt`, `preload-sample`, `preload-selected`, `preload-fallback` | Count attempts, readiness, exact promoted frames, explicit fallbacks and reason codes separately. `preparationRate` is ready / attempts. `observedPromotionRate` is an approximation based on recorded ordinary traces and selected preloads with fallback adjustment. It is not a real all-tap hit rate |
| Requests and bytes | Spare `PerformanceResourceTiming` entries and `transferSize` are observable lower bounds. They can omit media, caches and cross-origin accounting. A zero count does not establish zero traffic. Values on successive events for one candidate may be cumulative; do not sum them blindly |
| Restrictions, RAM and continuity | HTTP/auth markers cover visible conditions only. A login navigation or HTTP 200 alone does not classify a bot challenge. Memory warning is an event, not RSS. Device process memory, CPU/battery and network totals need separate measurement. Continuity is a subsequent half-second of advancing media |

Current exports exclude arbitrary native actions and every YouTube Music/player surface from reliable tap pairing. Document and SPA boundary timestamps can be absent. There is no per-event toggle state or full candidate-miss reason denominator in schema 4. Device experiment blocks should be identifiable separately. Preserve exact timestamp origin normalization across views and count failures independently of latency.

## Architectural review mandate for 4.5

The owner wants a substantially more ambitious playback experiment than 4.4 and expects Claude to independently choose options after reading this package. The objective is dramatically lower **tap-to-first-frame** across cold, warm-unprepared, and rapid recommendations, with an explicit trade-off curve for startup versus costs. Candidate-free playback matters as much as reliable preparation hits. The prior <3 s ordinary and <1 s prepared numbers are engineering targets, not pass claims.

Explore supported preparation broadly. These are candidate directions, not a prioritized implementation list:

- Partition cold launch, browser lifecycle, routing, initial response and media acquisition/decode. Compare the same public clips and account/network conditions across the shipped 4.4, a pinned unmodified NouTube version and mobile YouTube where practical. Verify the window after player chrome is visible before targeting feed rendering.
- Test whether earlier WebKit/view/connection/session warm-up reduces cold ordinary playback, and whether reusing a live router, persistent standby, work-in-place or a rotating player model helps successive taps. Separate creation cost, page initialization, media readiness, promotion and time to continuous playback. A warm shell and prepared video are distinct tiers.
- Compare early intent, visible recommendations, explicit next queue, and alternative supported preparation policies. Evaluate whether aggressively preparing more useful candidates, a staged approach, a larger pool, or promoting partially prepared state actually increases successful hits and reduces tail latency. Keep view ownership, cancel obsolete work, bound concurrency and make ordinary fallback deterministic. Respect permitted site playback, origin policy and account state.
- Quantify network, latency, memory, radio/data and battery costs as a measured curve. Record hits, wrong-target work, readiness at tap, expirations, restarts, total requests/bytes per case (where available), exact versus approximate counts, peak/steady memory, and restrictions. An aggressively tuned lab cohort is an opportunity to find the largest viable gain. Stop affected speculative work when a service restriction occurs and measure how cost and reliability change before wider enabling.
- Keep Auth, filtering, media session, navigation and history correctness in scope for acceptance. Ensure no parked video autoplays audibly, contaminates viewing history, registers system metadata, or leaves two active players. Keep user-tap playback available if a speculative path fails. Add no identity disguises, independent media extraction, or access-control workarounds.

## Short device comparison

Use one **≤30-minute** session, a fixed phone/account/network and ordinary public selections. Start one control block with preloading off, then one experiment block with it on. Repeat each of these a few times, label conditions and export once per identifiable block (or use a session marker when available):

1. Force-close the app, reopen, and tap the first video once the feed is tappable. Repeat cold sessions separately from later taps.
2. Watch long enough for a candidate to be eligible and tap a recommended video.
3. Immediately tap a third selection, then test an intentional off-candidate choice.
4. Verify basic ads/sign-in behavior, no double audio, one background/PiP round-trip if time allows, and that restrictions stop speculation.

Report n, median, worst/p90 when n supports it, >3 s count, no-frame/failed attempts, matched-vs-unmatched, fallback, resource visibility and memory methodology. Preserve the distinction between reported observation, desktop/fixture measurement, and validated iPhone measurement. Historical reliability and parity cases remain in the [original test log](EVIDENCE/CODEX_HANDOVER/TEST_LOG.md).
