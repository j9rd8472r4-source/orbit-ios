# Signal 5.1 playback investigation

## Released build

[Mac release run 47490654555](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47490654555) compiled commit `d440fee5735d48874b2b7da4582e7e327379f773` and produced [Signal-5.1.ipa](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47490654555/artifacts/15920798360). The unsigned inner IPA is saved as `Orbit/builds/SIGNALbuilds/Signal-5.1.ipa` (43,197,251 bytes). Its SHA-256 is `9698cae349857670538c92634ecb0dc603f3c356c8ac9c298963306db7d6b5ca`.

Verified the GitHub ZIP digest, both ZIP archives, ARM64 executable, `app.signal.noutube` identity, 5.1/501 metadata, iOS 16.4 deployment target, Dark setting, Inter resource and embedded JavaScript bundle. The existing 4.7 and 5.0 archives still match their recorded hashes.

## Baselines and evidence

- Shipped 5.0 (500): `a0021e83b5430b00c8387417915f571ee84ee727`. The Windows checkpoint adds documentation on top. The 4.7 rollback tag/IPA and 5.0 IPA remain the comparison points.
- The 4.7 → 5.0 source comparison found no diff in the iOS preload coordinator, request interception, or preload content module. The 5.0 visual work is a plausible source of added WebKit work, especially with several document contexts, and has no demonstrated nine-second cost. The earlier Edge measurement showed about +4.2 ms compile time. It says nothing about an iPhone's rendering or media path.
- The legacy app used direct player input and AVPlayer. The current app and pristine NouTube rely on YouTube's site handling playback in WebKit. A published 5.0 tail measurement, paired iPhone benchmark and confirmed ads-on/ads-off attribution were not available. The old recordings place about 9.8–10.0 seconds after the spinner appeared. Seeing UI does not establish when WebKit opens a media request. A service-imposed penalty remains a hypothesis.

| Stage | Compared code | What still needs evidence |
| --- | --- | --- |
| Cold shell, bridge and navigation | Native/WebKit setup and script registration in `NouTubeView.swift`; early asset read in `app/index.tsx`; native requests and in-page site navigation from `MainPageContent.tsx` | First browser process, DNS/TLS, document and player readiness timings for a real 5.0/5.1 and pristine-NouTube start |
| Player responses and media selection | Existing fetch/XHR filter and streamed watch-response work; upstream WebKit and the mobile site own media scheduling and buffer/decode | Per-attempt response-to-media timeline, HTTP errors, retries and request contention. An ads-setting comparison would require matched sessions and evidence of which stage changed |
| Selection and promotion | Exact candidate ID, page-role handshake, current token, readiness/buffer check, reused native view and ordinary fallback | Physical-device distributions by cold, mismatch, early partial, ready hit and rapid repeat, with failed attempts in the denominator |
| Frames, continuity and diagnostics | First-frame callback in `signal-video-startup.ts`; promoted frames from `signal-preload.ts`; locally sanitized aggregation in `signal-diagnostics-data.ts` | The inherited fallback trace helper's over-escaped ID validator can omit a fallback startup trace even when the ordinary navigation runs. Keep fallback counts separate from exact frame samples |

## Confirmed application issues and changes

1. **Ghost candidates.** In 5.0 `MainPageContent` rendered the pool but read only the first preparing token when issuing `loadUrl`. Simultaneous offers could leave other mounted views on an empty document until the first changed phase. The page could consume a tap for an uncommitted slot. `SignalPromote?.(...)` silently did nothing on a blank document, so this case had no guaranteed fallback. In 5.1 each admitted token gets a native load once. The router arms on commit or matched player availability; missing promotion handlers trigger ordinary playback. Ready and legitimately partial handover remain supported.
2. **Selected work had insufficient priority.** On a tap that missed the pool, active background page/media work could continue. Now a foreground selection drops unselected preparing views and defers new offers while a start is pending. It retains existing ready choices and never replaces the selected player to free bandwidth. The 30-second priority bound ends scheduling suppression only. Existing rate-limit backoff and memory/PiP behavior remain in the coordinator. A committed partial now spends the remainder of its existing preparation deadline looking for a matched player, rather than starting another 25-second player lookup after promotion.
3. **Capacity adapts.** Cold and lower-confidence connections start one preparation at a time; after a frame, Wi-Fi and Ethernet retain the three-spare capability. This avoids turning the load-loop repair into a burst of concurrent cold requests. All modes keep preloading enabled.
4. **Parked visual work.** Hidden pages keep the correct theme stylesheet and skip recurring theme refresh and motion/haptic initialization. Promotion installs the same interaction layer before calling play. Fonts, artwork, CSS, effects and the launch timeline are unchanged. The large effect factory still shares the content asset. A secondary asset has to be available in the foreground on the very first gesture/buffering cue and must work with WebKit content/CSP rules. This release makes no claim of a split bundle, reduced launch-animation duration, or an eliminated parser cost.

## Verification and interpretation

- Local and release-run Node tests passed 20 of 20, covering preload allocation, uncommitted handover, diagnostics and design geometry. The three-slot regression compares the 5.0 first-token behavior against 5.1's all-admitted-token dispatch. Windows repository-wide TypeScript checks returned the same 660 diagnostics on the baseline and 5.1 with no new entries.
- The Mac workflow includes a small iOS Simulator WKWebView probe. It exercises actual media playback against a loopback server with deliberate delays, including ordinary, ready, partial, and a serialized-transport contention pair. The paired condition contrasts retaining a competing WKWebView against releasing it. The bundled clip is a synthetic colour pattern. The probe measures a single mechanism in WebKit. It does not run both Signal release binaries or contact YouTube.
- No authenticated playback or alternate request identity is used for benchmarking. The inherited user agent, existing content filtering, account path, navigation functionality, PiP and background audio remain unchanged. There is no direct stream resolution or attempt to work around service enforcement.

### Exact-source coordinator comparison

The Windows Node harness ran both versions' coordinator and policy against identical app, network and view mocks. It did not start a media connection. The 5.0 dispatch count reflects its exact first-token rule in MainPageContent. The fixture explicitly marks Wi-Fi and a prior frame for the warm case.

| Operation under identical input | 5.0 (500) | 5.1 (501) |
| --- | ---: | ---: |
| Candidates admitted from one cold Wi-Fi offer | 3 | 1 |
| Warm Wi-Fi candidates admitted | 3 | 3 |
| Native loads dispatched on the first effect for three pending tokens | 1 | 3 |
| Uninitialized candidate route after an eligible tap | Partial handover | Ordinary playback |
| Unfinished candidates yielded on a new selection in the warm case | 0 of 2 | 2 of 2 |

### Bundle and cold-launch checks

Same esbuild configuration, exact 5.0 content source versus 5.1, on Windows. Unminified output was 501,719 bytes versus 502,314 bytes (+595 bytes). The unchanged effect library contributed 125,367 emitted bytes in both. The alternating V8 compile-only run gave medians 5.16 and 5.20 ms over 28 samples per variant after four warmups. These are desktop artifact/compile numbers. No tap-to-play gain follows from them.

The launch overlay mounts alongside the router, uses Reanimated for its visual timeline and is touch-through (`pointerEvents="none"`). It does not gate WebKit mount or consume a tap by design, although the opaque animation can obscure a ready feed while it runs. The 5.1 changes leave the approved animation and timings intact.

### iOS Simulator measurements

[Run 47490654555](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47490654555) built and installed the standalone UIKit probe from release commit `d440fee5735d48874b2b7da4582e7e327379f773`. [Raw probe and request logs](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47490654555/artifacts/15920472743) cover an iPhone Simulator with actual WKWebViews and local H.264 media. The delivery delays were 400 ms ordinary, 1,800 ms slow and 1,000 ms for the competing transfer. The local server serialized simulated media delivery. The numbers below include browser and Simulator behavior under those conditions. They do not measure YouTube or an installed Signal runtime.

| Condition | Frames / attempts | Individual outcomes in ms | Median of successful frames |
| --- | ---: | --- | ---: |
| Ordinary, first after probe launch plus later fresh views | 4/4 | 4213.7, 1077.7, 978.2, 5290.7 | 2645.7 |
| Hidden ready preparation | 0/4 | No ready buffer on all four | — |
| Same-view partial, 240 ms of head start | 4/4 | 977.4, 881.4, 5980.3, 879.1 | 929.4 |
| Slow local media response | 2/4 | 3334.1, 3277.2, no frame, no frame | 3305.7 |
| Competing view retained, 5.0-like policy | 3/4 | 2314.1, 2285.8, no frame, 2086.4 | 2285.8 |
| Competing view released, 5.1-like policy | 2/4 | 1806.4, no frame, no frame, 4515.4 | 3160.9 |

The partial cohort's observed median was lower and its slowest successful sample was worse. The contention pair has two to three valid samples per condition and high spread, including failures. There is no reliable latency improvement estimate from it. Main-process and WebKit/render scheduling added substantial variation even with fixed server delays. On the ready cases, local range responses reached WebKit while none met the parked-buffer threshold, a concrete reason to distinguish bytes served from an actual reusable buffer. Treat this as behavior of the test case, not a broad WebKit limitation or evidence of a YouTube penalty.

The [visibility follow-up](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47491297647/artifacts/15920384600) recorded three hidden and three visible paused views. All six finished the readiness window with `readyState=1` (metadata), `networkState=1` (idle), zero buffered seconds and no media error despite requesting `preload=auto`. Visibility alone did not explain this fixture's unavailable buffer. The follow-up runner stopped before its final contention trial was recorded and did not emit the completion marker. The six readiness readings were present in the uploaded raw log; the incomplete run is excluded from the latency comparison.

The best next source of evidence is matched tap-to-frame stage distributions and restriction counts from actual playback. Collect cold, ordinary, prepared, and consecutive starts independently. Record failures in the denominator. Neither a fixture frame nor a successful build verifies the 95% / one-second or 99% / three-second device targets.
