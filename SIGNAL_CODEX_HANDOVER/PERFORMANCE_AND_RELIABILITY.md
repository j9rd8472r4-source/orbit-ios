# Performance and reliability

## Kept from 4.1–4.7 (unchanged in 5.0)

Every playback, preparation and diagnostics change of 4.1–4.7 is untouched: early bundled script start, one navigation
path, response filtering on decoded objects, streamed watch-response release, deferred side work, media-origin
preconnect, four rotating views (one playing, three preparing), partial and buffered handover, 180 s ready life, the
restriction backoff and per-view budget, the 4.6 Picture-in-Picture fixes (parked spares never PiP candidates, spares
kept across backgrounding), the 4.7 remembered media hosts and touch-down preconnect. Details and measurements:
[REPORTS/](REPORTS/) (PERFORMANCE_4.4_VS_4.3, 4.5, 4.6, AUDIT_4.7_ORIGINAL_SIGNAL, SIGNAL_4X_HANDOVER).

5.0 changed none of: `lib/signal-preload-policy.ts`, `lib/hooks/useSignalPreload.ts`, `content/intercept.ts`,
`content/signal-diagnostics.ts`, the spare scripts, or the iOS view's PiP and lifecycle code. The only Swift change is
the new `haptic` message and module function.

## The ~9 second start delay

**Not fixed, and 5.0 does not claim it is.** The owner sees about 9–10 s before some videos start. The working
hypothesis (4.5 onward) is YouTube's own start delay for ad-blocked playback; addressing it directly would mean
circumventing a service restriction, which is ruled out. The 4.6 report's simulation shows P95 is set by the slow
media-wait tail. Measure, don't assume: the iPhone checks in [TESTING_AND_DIAGNOSTICS](TESTING_AND_DIAGNOSTICS.md)
compare tap-to-first-frame in 5.0 with 4.7 from the diagnostics export.

## What 5.0 costs, and how it stays out of video startup

| Item | Measurement | Kind |
| --- | --- | --- |
| Content script size (unminified, as CI ships it) | 4.7: 267 KB → 5.0: 502 KB (+235 KB) | measured, local esbuild bundle |
| Minified + gzip (for scale) | 4.7: 49 KB → 5.0: 100 KB | measured |
| Script compile time, headless Edge, desktop CPU | 4.7: median 5.2 ms → 5.0: 9.4 ms (+4.2 ms; 12 runs each) | desktop measurement |
| Same on an iPhone | unknown; JavaScriptCore on a phone is typically several times slower than desktop V8 | estimate only |

Most of the growth is original fxlib (the effect library), kept verbatim. It sits inside `loadFxlib()` and runs only
when the first player effect is needed, so its cost at page start is parsing, not running.

Design choices that keep effects away from video startup:

- The launch animation runs on the UI thread (reanimated worklets); it never waits on JavaScript or the WebView.
- The page theme is CSS injected once; the header decoration repaints only when the header's size changes, and the
  band check runs at most once per animation frame from the observer that already existed.
- Player effects start only from a touch (or `waiting` > 150 ms while playing); nothing animates before first frame.
- Parked spare views never draw effects or buzz; effects use one stage per page.
- The status strip is drawn once per size (memoised).

## Reliability notes

- Every value crossing a boundary is normalised: `normalizeSignalMotion` on load, on sync and in the page.
- Settings stored before 5.0 (no `signalMotion`) that followed the system become Dark once; an explicit Light stays.
- The launch overlay has a 4 s removal timer, so a missed animation callback can never block the app.
- Trusted Types: every HTML string passes `nouPolicy`; a missed one throws in YouTube's page (the render harness reports page errors).
