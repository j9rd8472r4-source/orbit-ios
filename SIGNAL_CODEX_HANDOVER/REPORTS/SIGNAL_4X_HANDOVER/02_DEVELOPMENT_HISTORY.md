# Development history and release provenance

Each build below is tied to the exact successful Mac run and artifact. The release branch is `signal-4.0` across all 4.x versions.

| Release | Released commit | Mac run | IPA artifact |
| --- | --- | --- | --- |
| 4.0 (400) | [a2e2cf7](https://github.com/j9rd8472r4-source/orbit-ios/commit/a2e2cf7a70c6d328555bf0acfca9a8c72d5c29db) | [47303008078](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47303008078) | [15827560445](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47303008078/artifacts/15827560445) |
| 4.1 (401) | [a56078c](https://github.com/j9rd8472r4-source/orbit-ios/commit/a56078c433095987f81f02d90e16da791e7a0af0) | [47314256031](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47314256031) | [15832365637](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47314256031/artifacts/15832365637) |
| 4.2 (402) | [41d7c18](https://github.com/j9rd8472r4-source/orbit-ios/commit/41d7c18413cd1161cf376070cc1efbfd1bf03c45) | [47433067534](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47433067534) | [15896480734](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47433067534/artifacts/15896480734) |
| 4.3 (403) | [9606963](https://github.com/j9rd8472r4-source/orbit-ios/commit/9606963cdeded352361ccced67076a694cb785b2) | [47449120853](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47449120853) | [15903155257](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47449120853/artifacts/15903155257) |
| 4.4 (404) | [a4bf7fc](https://github.com/j9rd8472r4-source/orbit-ios/commit/a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd) | [47457351643](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47457351643) | [15906742390](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47457351643/artifacts/15906742390) |

## 4.0 · Foundation · Claude

- Rebrand upstream rather than port the legacy playback engine. [app.config.ts](../app.config.ts) set the Signal display name and distinct iOS bundle ID, removed upstream Apple team configuration and set build 400. [.github/workflows/signal-ios.yml](../.github/workflows/signal-ios.yml) added unsigned Mac packaging. [SIGNAL.md](../SIGNAL.md) recorded attribution.
- Upstream web playback, account session, native media integration and filtering were retained. The Mac run built in 22m43s. The IPA passed packaging and metadata checks, and the user installed and played it via Sideloadly. The user reported slow loading and dissatisfaction with the stock design. No formal startup or sustained-playback benchmark existed.
- Comparing 3.9 reliability, testing signed-in behavior, PiP, network transitions and ad behavior were deferred to Phase 2. No speculation or separate iOS playback pool was added. [Foundation inventory](EVIDENCE/CODEX_HANDOVER/HISTORY.md) and [baseline status](EVIDENCE/CODEX_HANDOVER/STATUS.md).

## 4.1 · Phase 2A · Codex

- [app/index.tsx](../app/index.tsx) starts and shares the content asset read at route module load and uses Expo FileSystem on iOS with a fallback. The iOS shell and [NouTubeView.swift](../modules/nou-tube-view/ios/NouTubeView.swift) combine first URL checking/loading in native code. Added iOS launch, navigation, media, coarse network, progress and error diagnostics with local export and a bounded buffer.
- Playback architecture and requests remained the existing single iOS view and website player. Source and bundle were verified and the user reported the app still felt slow. Measured device-stage comparison was unavailable. Launch instrumentation starts at JS route evaluation after some native boot.
- Native queue/preload experiments, matched 3.9 device measurements, and comprehensive reliability/ad validation remained pending. [Full Phase 2A findings](EVIDENCE/CODEX_HANDOVER/PHASE_2A.md).

## 4.2 · Response and shell work · Codex

- Batched WebKit user-script setup, avoided duplicate initial navigation, and deferred optional feed refresh. Removed work from closed collections, scroll callbacks, disabled DOM observers and repeated dislike work. [content/intercept.ts](../content/intercept.ts) and [lib/intercept.ts](../lib/intercept.ts) filtered decoded XHR data directly, reused normalized rules and compacted arrays in place. Added build-tagged WebKit/response/foreground timings.
- Synthetic 400-card medians include default Home **9.82 → 7.09 ms**, Home with 21 rules **83.64 → 7.39 ms**, decoded Home XHR with 21 rules **85.67 → 2.33 ms**, search **9.73 → 6.80 ms**, and decoded Watch XHR **3.89 → 0.02 ms**. These measure local filtering. The user reported the video tap delay remained very slow.
- Focused suites passed 87 tests, diagnostics 5, Orbit 121. Combined Bun run was 493 pass, 16 skip, 3 browser-global failures; relevant routing/feed suites passed separately. No actual video preload or alternative playback engine was deployed. [Full 4.2 performance report](EVIDENCE/CODEX_HANDOVER/PERFORMANCE_4.2.md).

## 4.3 · Tap-to-first-frame isolation · Codex

- [lib/watch-response-stream.ts](../lib/watch-response-stream.ts) let the consumer receive the filtered player entry before transforming subsequent watch-next entries in the same response chunk. [content/player.ts](../content/player.ts) deferred native artwork, optional controls and SponsorBlock with a bounded wait. [content/signal-video-startup.ts](../content/signal-video-startup.ts) added the trace and one rate-limited connection hint derived from a matching successful response.
- Synthetic 1.14 MB fixture, 20 samples, median player entry availability **0.29 ms → 0.18 ms** vs 4.2. Same-chunk order is covered by a regression test. Phone first-frame improvement and real connection reuse remained unverified.
- Actual before-tap video preparation was **considered and not attempted**. This was a conservative choice around speculative network work. There was no failed implementation or demonstrated WebKit impossibility. NouTube's existing Android spare-view Home warm-up was inspected. A post-tap preconnect is not video buffering. [Full 4.3 performance report](EVIDENCE/CODEX_HANDOVER/PERFORMANCE_4.3.md).

## 4.4 · Optional actual preparation · Codex

- Added a one-candidate iOS WKWebView experiment via [useSignalPreload.ts](../lib/hooks/useSignalPreload.ts), [signal-preload.ts](../content/signal-preload.ts), [signal-preload-policy.ts](../lib/signal-preload-policy.ts), and [MainPageContent.tsx](../components/page/MainPageContent.tsx). It loads a specific standard mobile watch page before selection, checks an actual buffer, promotes the same native view, and falls back to ordinary playback. Added stages `mediaLoad`, `canPlay` and `firstStall`, plus preload results, resource counts and visible transfer bytes.
- Internal commits [e8630aa](https://github.com/j9rd8472r4-source/orbit-ios/commit/e8630aaf6957db3e671d2b2bd5d1bdd2604af15a) introduced the feature, [3f529c4](https://github.com/j9rd8472r4-source/orbit-ios/commit/3f529c4b8af34502cd796590096210cf738150f6) fixed the stale media-load test expectation and bounded resource timing, and [a4bf7fc](https://github.com/j9rd8472r4-source/orbit-ios/commit/a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd) kept parked starts out of history and delayed side work until selection.
- Source inspection found no fixed ten-second hold on the audited foreground path. A cleaned Edge fixture exercised the shipped spare handler with a real local video and artificial delays. Median **631.0 → 45.5 ms** for a controlled prepared hit. Wrong-video preparation doubled that fixture's watch/media requests and added one 258 KiB clip. See the [full benchmark](EVIDENCE/PERFORMANCE_4.4_VS_4.3.md) for all modes, worst cases, samples and memory observations.
- Mac workflow passed 10 tests and compiled/verified the release. Simulated tests exercised buffering, eviction, restriction, unknown cadence and tap handling. The user's latest device feedback remains slow on cold and rapid selections, with occasional faster subsequent recommendations. No comparative 4.4 iPhone trace, phone memory profile, live unmodified NouTube comparison or byte/request audit is available here.
- Persistent multi-view rotation, safe early/partial promotion, cross-view cache reuse measurement, ordinary-latency diagnosis under real WebKit media, broader candidate prediction and adaptive preparation remained unexplored or unverified. These are independent investigation areas, not accepted findings.
