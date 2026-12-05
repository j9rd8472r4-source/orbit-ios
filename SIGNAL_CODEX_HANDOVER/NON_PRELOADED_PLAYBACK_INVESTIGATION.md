# Signal 5.2 investigation of ordinary playback

## Conclusion

Signal’s current player has to initialize or reuse a mobile YouTube document and its JavaScript player before WebKit can load and decode the selected video. Original Signal handed a media source directly to AVPlayer after resolving it separately. That difference explains why the original had fewer stages on the critical path. The historical evidence cannot quantify the gap between the two on equal conditions.

Across 86 controlled Simulator trials with local video, creating a new WKWebView was costly. The second run isolated that cost from document reload and found almost identical first-frame medians for the two warm-view routes. It also measured a distinct media-response wait once the page selected a source. On a desktop response fixture, the local NouTube transform was roughly one millisecond, with or without its optional ad-response filtering. The public YouTube controls returned no first video frames, including the plain WebKit control. The evidence cannot identify the dominant stage of the slow tail on a physical device, establish a service-imposed pause, or quantify a 5.1-to-5.2 live speedup.

The existing 5.1 release remains the shipping build. The investigation improves phase diagnostics and adds reproducible tests. There is no demonstrated shipping latency improvement that warrants a build 502 IPA. The 5.0 appearance, interactions, background playback, PiP, account environment, always-enabled preparation, reliability safeguards, bundle identifier `app.signal.noutube`, and rollback builds were left intact.

## Evidence and baseline

| Source | What it establishes | Limit |
| --- | --- | --- |
| Two user screen recordings | The first visible video image arrived about 11 seconds after selection in these examples. UI appeared about 1 second after selection. | Neither the typical time nor what happened between the spinner and the frame can be inferred. There are no request, retry or player timestamps. |
| [Original Signal architecture](ORIGINAL_SIGNAL_COMPLETE_REFERENCE.md) and [4.7 comparative audit](REPORTS/AUDIT_4.7_ORIGINAL_SIGNAL.md) | Original Signal used a direct media input to Swift AVPlayer. The 4.7 synthetic desktop in-page route comparison showed 643 ms with the fast response fixture and 4,633 ms with the slow fixture. | Historical behavior and a desktop fixture provide no matched native distribution. |
| [4.4 report](REPORTS/PERFORMANCE_4.4_VS_4.3.md), [4.5 report](REPORTS/PERFORMANCE_4.5.md), [4.6 report](REPORTS/PERFORMANCE_4.6.md) | Ready preparation could shorten playback on controlled fixtures. These versions tried more preparation reuse and different scheduling. | They do not establish the cause of long unprepared starts. |
| [5.1 playback report](PLAYBACK_5.1.md) | 5.1 repaired missing native loads for some admitted spares, stopped blank handovers, and yielded competing unfinished loads. The earlier ordinary Simulator cohort recorded four frames from 978.2 to 5,290.7 ms, median 2,645.7 ms. Releasing a competing view did not show a consistent Simulator benefit in that small run. | Different fixtures and sampling make the earlier four trials unsuitable for a percentage change against this investigation. |
| 5.1 paused visibility follow-up | Six local H.264 views, three hidden and three visible, all stopped at metadata, zero buffered seconds, idle network, and no media error. | Establishes the behavior of that setup. It does not establish a WebKit prohibition on buffered preparation or explain ordinary active playback. |
| User’s desktop Firefox comparison | YouTube can be fast with an ad blocker in the user’s Firefox setup. | Rules out treating ad blocking alone as a sufficient explanation. The site client, browser engine, blocker implementation, device, session and network are all possible differences. |

Code bases were pinned to pristine NouTube `d623235eed0224f0221beec2a31ed722398abe75`, Signal 5.0 `a0021e83b5430b00c8387417915f571ee84ee727` and shipped Signal 5.1 `d440fee5735d48874b2b7da4582e7e327379f773`. The local 5.1 `b479a6d` revision has equivalent response-transform code. No physical device participated in this investigation.

## Selection to first frame in 5.1

```mermaid
flowchart TD
    tap[Video activation] --> route{Selection route}
    route --> page[Existing site document]
    route --> load[Native watch URL load]
    page --> response[Matched player response]
    load --> response
    response --> media[Media request and buffer]
    media --> frame[First presented frame]
```

| Phase | Code and behavior | Ownership and attribution |
| --- | --- | --- |
| Touch and routing | `content/signal-video-startup.ts` captures pointer/click and identifies a watch target. `content/signal-preload.ts` may offer an exact match. A miss leaves the ordinary selection to the site. `components/page/MainPageContent.tsx` routes native URLs such as incoming links through a native `loadUrl`. The fallback in `lib/hooks/useSignalPreload.ts` can use `location.assign` with native loading as backup. | Signal can control its routing and outstanding speculative activity. Ordinary on-page taps often reuse the current document already. A forced navigation can discard its live document while preserving the web view, data store and cookies. |
| WebKit and document | `modules/nou-tube-view/ios/NouTubeView.swift` sets up the WKWebView and registered user scripts. `content/main.ts` starts the injected runtime. `content/watch-nav.ts` observes site history changes. The existing media-origin connection hints live in `content/signal-video-startup.ts`. The separate `lib/watch-load-url.ts` helper applies the existing conditional watch URL policy. | WebKit owns renderer scheduling and navigation. A new document pays for loading and executing its page and registered script. Timing the JavaScript entry does not independently measure parser, render or process time. |
| Player configuration | `content/intercept.ts` observes embedded `ytInitialPlayerResponse` and supported fetch/XHR points in the existing app. `lib/intercept.ts` transforms watched responses. `lib/watch-response-stream.ts` incrementally relays supported framing. `content/no-ad-request.ts` handles the separately gated optional request-body path. | The actual endpoint, retry conditions, initial player script and media selection are largely site-controlled. The time before interception, asynchronous request rewriting and response processing are separate costs. |
| Buffer and display | The site assigns media to its player. WebKit owns media transport, adaptive buffering, decode and presentation. `content/signal-video-startup.ts` observes player and media events and uses `requestVideoFrameCallback`. `playing` and `canplay` do not by themselves guarantee a displayed frame. | Production JavaScript cannot universally inspect cross-origin media status, CDN connection timings or retries. The loopback server logs these for the fixture. UI, a thumbnail, or a spinner is insufficient evidence that media requested or decoded. |
| Timeouts and interference | The startup trace timeout ends observation, the 5.1 priority bound ends scheduling suppression, and the secondary task fallback in `signal-video-startup.ts` releases optional work. `useSignalPreload.ts` cancels unselected unfinished preparations on foreground selection. | A 10-second-looking stall does not match a confirmed media start gate in this code. The site or browser might retry internally, but we did not capture that on a real playback attempt. Resource contention is plausible even with the 5.1 safeguard. |

## iOS Simulator, unprepared local playback

The probe is a standalone UIKit WKWebView app on the remote Mac runner, using a short H.264 pattern and loopback HTTP. No trial assigns a selected video's source until after the probe’s selection timestamp. This timestamp is taken just before UIKit issues the test action, so it excludes actual touchscreen dispatch and React Native. The warmed case reuses an existing document and assigns a new source. The fresh case includes new WKWebView construction and routes through a document load. Browser process, transport and operating-system caches may still be warm. Local server media headers have a deliberately alternating 100 or 400 ms delay. None of this is a YouTube, ad-break, network-latency, or physical cold-launch benchmark.

The first run recorded 32 attempts, with 16 per route. First-frame percentiles use only observed frames with nearest rank for P75/P90/P95, standard median and population SD. Threshold percentages use every eligible attempt, including timeouts. The five-second limit censors any unknown frame latency beyond it.

| Route | Frames / attempts | Min | Median | P75 | P90 | P95 | Max | SD | ≤1 s | ≤2 s | ≤3 s | ≤5 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fresh view and data store, document load | 15/16 | 888.2 | 1,437.3 | 2,077.1 | 2,581.4 | 3,376.6 | 3,376.6 | 695.6 | 12.5% | 68.8% | 87.5% | 93.8% |
| Reused view and document | 14/16 | 262.1 | 582.9 | 797.0 | 914.1 | 1,086.6 | 1,086.6 | 231.4 | 81.2% | 87.5% | 87.5% | 87.5% |

Times are in milliseconds. The median gap was 854.4 ms (59.4%) between routes for successful attempts. The reused route returned two timeouts versus one for the fresh route. The successful-only percentiles are not a reliability guarantee.

| Segment, first run | Fresh median (ms) | Reused document median (ms) |
| --- | ---: | ---: |
| Selection to native navigation start | 657.9 | — |
| Native navigation start to document headers | 63.6 | — |
| Document headers to commit | 5.8 | — |
| Source assignment to server seeing the media request | 72.2 | 90.5 |
| First media request to server sending its headers | 416.8 | 326.3 |
| Server sending media headers to `canplay` | 59.5 | 37.0 |
| `canplay` to frame callback presentation time | 58.0 | 57.0 |

Some segments are observed on different subsets. The medians cannot be added, and timestamps from simulated client and server have small cross-clock rounding differences. The first fresh route’s selection-to-native-start P95 was 2,432 ms, compared with 657.9 ms median. This variability exists even on loopback. The source-to-media interval and quick final presentation in these fixtures demonstrate why it matters to distinguish a late media request, late headers, and a long buffer/decode phase. They do not establish which one dominates for YouTube.

### Follow-up separating view creation from document reload

The follow-up recorded all 54 planned attempts and the completion marker. All groups shared the same ephemeral data store. Two already-loaded views either stayed on the same document or navigated to another local document. A third route created a view at selection. The 100 and 400 ms response conditions were balanced, and route order rotated. A five-second observation window still censors the worst outcomes. The first batch of trials included process startup and multiple timeouts. This runner exhibited substantial scheduling variation.

| Route | Frames / attempts | Min | Median | P75 | P90 | P95 | Max | SD | ≤1 s | ≤2 s | ≤3 s | ≤5 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create view and load document | 9/18 | 1,004.4 | 2,943.8 | 2,997.0 | 4,040.4 | 4,040.4 | 4,040.4 | 870.7 | 0.0% | 5.6% | 38.9% | 50.0% |
| Reuse view, reload document | 16/18 | 358.0 | 837.0 | 1,506.8 | 4,289.1 | 4,351.9 | 4,351.9 | 1,221.0 | 50.0% | 72.2% | 77.8% | 88.9% |
| Reuse view and document | 16/18 | 321.8 | 840.4 | 1,722.2 | 3,514.1 | 4,935.8 | 4,935.8 | 1,208.9 | 50.0% | 72.2% | 77.8% | 88.9% |

Times are in milliseconds. Reused-view reload reduced the successful-attempt median by 2,106.8 ms (71.6%) relative to creating a view, with seven more frames within the observation window. The two warm routes differed by 3.4 ms at the median and had equal threshold attainment. This fixture gives no reliable end-to-end speed advantage for skipping a warm document reload, though the route starts earlier. P95 equals max in these small samples and excludes censored attempts. Read it alongside the success rate, particularly on the fresh route.

| Segment, follow-up median in ms | Fresh view | Warm view, reload | Warm view, same document |
| --- | ---: | ---: | ---: |
| Selection to native navigation start | 1,499.7 | 43.3 | — |
| Native navigation start to document headers | 395.6 | 77.2 | — |
| Document headers to commit | 9.6 | 17.7 | — |
| Selection to media source assignment | 1,865.3 | 148.1 | 12.4 |
| Source assignment to first server media request | 117.3 | 64.6 | 148.6 |
| First media request to server sending its headers | 465.4 | 471.5 | 487.9 |
| Server sending media headers to `canplay` | 135.4 | 101.9 | 132.2 |
| `canplay` to frame callback presentation time | 71.0 | 69.5 | 66.5 |

The median selection-to-native-start gap was 1,456.4 ms. In six of nine fresh timeouts, the probe observed no native navigation callback. Three reached document readiness without reporting playback progress. With identical warm routes, the media response wait after an assigned source is still significant. The local reload is a tiny HTML document and says little about the cost of loading a full YouTube watch page. Some previous fixture playback may also overlap the next selection. The test does not identify a specific CPU, memory or transport limit on an iPhone.

5.1 already mounts the ordinary WKWebView up front. Its `MainPageContent` keeps a stable `nativeRef` and ordinary in-page navigation stays within the same view. Applying a second warm-pool architecture would repeat behavior already on the main path. The follow-up supports retaining this view and measuring WebKit restarts before changing routing. [Follow-up run](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47494310821) · [Verified raw logs](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47494310821/artifacts/15922286218)

## Public YouTube on the Mac runner

The second job loaded the ordinary mobile watch page for two fixed public videos, in opposite order across arms. The Simulator used its default WKWebView identity and ephemeral sessions, with no sign-in, no new identity overrides, no speculative preparation and optional ad response/request changes disabled in the injected arms. This compares pinned content bundles embedded in a lightweight host, not the three complete mobile applications. The probe observed normal page initiation passively. It did not dispatch a trusted play gesture. Although WKWebView permitted media without a gesture, that cannot make the site start a player.

| Arm | Document readiness observed | Frames / attempts | Notes |
| --- | ---: | ---: | --- |
| Plain WebKit | 1/2 | 0/2 | One document was ready about 2.59 s from selection. |
| Pristine NouTube content bundle | 2/2 | 0/2 | Document ready about 2.34–3.63 s. |
| Signal 5.0 content bundle | 2/2 | 0/2 | Document ready about 2.09–5.75 s. |
| Signal 5.1 content bundle | 1/2 | 0/2 | One document was ready about 2.29 s from selection. |

All eight trials recorded timeout at the ten-second observation limit. Six reached document headers, with native navigation-to-headers between about 120 ms and 2.94 s. No qualifying content frame, ad frame, or main-frame 401/403/429 was recorded. Subresource status and an ad that never presented are unobservable with this result. No median or percentile can be estimated. The job uploaded all eight rows but failed its completion-marker check. A desktop autoplay comparison would not remedy the missing trusted-start iOS control. A future automated live fixture needs a trusted click on a visible player and a passing plain-WebKit control before testing filter or route differences.

## NouTube response filtering

Windows Node/V8, a synthetic 86,668-byte response, 100 timed samples per case after 20 warmups, with rotating order. No real network, rendering, JavaScriptCore, or ad watch time is included. The streamed fixture has a single incoming chunk and measures a drained response. Progressive delivery and site reaction are separate.

| Response processing | Median | P75 | P90 | P95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bare JSON parse | 0.216 | 0.217 | 0.226 | 0.239 | 0.506 |
| Pristine NouTube whole body, defaults | 0.573 | 0.590 | 0.808 | 0.894 | 1.084 |
| Signal 5.0 whole body, defaults | 0.564 | 0.576 | 0.718 | 0.759 | 1.278 |
| Signal 5.1 whole body, defaults | 0.562 | 0.585 | 0.752 | 0.809 | 0.963 |
| Signal 5.1 stream, optional ad response filtering on | 1.059 | 1.136 | 1.375 | 1.435 | 1.556 |
| Signal 5.1 stream, optional ad response filtering off | 1.047 | 1.157 | 1.332 | 1.358 | 1.708 |

Times are in milliseconds. The roughly 0.012 ms on/off difference provides evidence against the filter’s local CPU cost as the main explanation in this fixture. It says nothing conclusive about deleted payload fields, unresolved ad slots, content-rule fetch effects, request-body changes, ads that actually play, or service policy. A working live comparison should measure first ad frame, end of ad, and first content frame separately.

## Hypotheses and evidence

| Hypothesis | Supporting evidence | Counterevidence or gap | Status |
| --- | --- | --- | --- |
| Unnecessary document navigation or a cold WebKit view delays the start. | Native loads appear on some entry points. The follow-up isolated a material cost for fresh view creation. Reusing the document assigned the source sooner than reloading the warm view. | The two warm routes had similar frame distributions on the small fixture. 5.1 already reuses its main view. Cloud Simulator timing and synthetic routing cannot quantify savings on YouTube. | Fresh-view mechanism measured. Real watch-page reload cost and frequency remain open. |
| Native touch processing or React Native is blocking playback. | App-issued native URL loads have a bridge boundary. Native scheduling in the fresh-view probe varied substantially even without the bridge. | Normal same-page taps stay in the browser; the fresh-view test bypasses React Native. The spinner timing in the recordings also places most of those two waits after UI appeared. | Timing contribution unknown. No evidence of a dominant React Native stall. |
| NouTube’s local JSON response transform causes the long pause. | It is on the critical path for matching player traffic. Streaming and buffering response forms do extra work versus bare parse. | P95 was 1.44 ms for the default streamed desktop fixture and 1.36 ms with ad filtering off. There is no iPhone measurement of content-rule CPU or response delivery behavior. | Local transform cost is too small on this fixture to explain seconds. Other interception effects remain open. |
| A fixed timeout, fallback, or retry gates ordinary playback. | The videos in the two recordings spent similar time after the spinner. The site can have retry conditions separate from app code. | The timeout fields inspected control observation, optional work, and preparation scheduling. No ordinary foreground wait on those timers or correlated retry was identified. | No confirmed Signal timer. Site and WebKit retry paths unmeasured. |
| The media request arrives late or waits on connection, response, quality choice, or buffering. | Those stages are inherent to the path. Deliberately delaying the fixture media response showed why this wait must be measured independently. | Live harness produced no usable media timeline. A UI spinner cannot distinguish request issuance, server response, rebuffering, or failure. Cross-origin timing detail can be missing. | Plausible. CDN, negotiation, and automatic quality have no measured attribution. |
| Tracking or ad filtering changes site behavior and triggers a delay. | App rules and responses differ from ordinary playback. A player can react differently to missing requests or ad data without local filter CPU rising. | Firefox with the user’s blocker is consistently fast. Optional filtering was off in the live injected arms, and the plain-WebKit control also never reached playback. No ad duration or valid filters-on versus filters-off comparison was obtained. | Unconfirmed. No evidence here of a service-imposed pause. |
| Competing spares or visual work push up the tail. | Multiple WebKit views share finite CPU, memory, and network capacity. 5.1 already cancels unfinished competitors on a miss. | The earlier paired contention test did not produce a consistent speedup. Dedicated fixtures here use no competing preload requests, and a broad physical performance or memory trace was unavailable. | Plausible contributor. No basis for changing the shipped scheduler in this release. |

## Supported architecture options

| Option | What it removes | Feasibility and consequences |
| --- | --- | --- |
| Keep the foreground watch document and use the existing site route for more selections | Potentially avoids document fetching, re-injection and player bootstrap. | Highest-value hypothesis on routes that currently force a reload. Existing browser taps already often take this path. The Android `content/split-view.ts` `navigateWatch` helper provides an example of routing, not proof of reliable iOS handling. Before using it for native links, verify exact target, fallback, account history, PiP ownership, Back behavior and transition on a working live control. |
| Reuse an existing WKWebView but load the next watch document | Avoids allocating another view and may retain connection or session state. | Already possible for native load paths. A reusable view is not a reusable player document. Replacing a playing view can interrupt PiP or background audio, and processes can still restart under pressure. Shared session state does not guarantee CDN connection reuse. |
| Keep NouTube browsing and use a persistent supported YouTube IFrame player | Might remove part of the full watch page UI and associated script work. The same embed can switch videos using documented controls. | Remains a YouTube-controlled web player, including ads, provider rules, embed eligibility and autoplay constraints. The normal account/cookie context, history, background/PiP, playback restrictions and exact existing experience cannot be assumed to carry over. Respect embed client identification. This is a separate architectural prototype rather than a release substitution without measurements. [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) · [Embed requirements](https://developers.google.com/youtube/terms/required-minimum-functionality) |
| Hand the active media source to native AVPlayer | Could remove site watch JavaScript and web presentation from the path for media with a supported direct URL. | Apple supports AVPlayer for authorized direct file and HLS assets. YouTube’s public IFrame API exposes playback controls and events, with no documented transfer of the current video stream to AVPlayer. Treating internal URLs or buffers as a native media API would resurrect extraction and related reliability problems. [Apple AVPlayer](https://developer.apple.com/documentation/AVFoundation/AVPlayer) · [YouTube player options](https://developers.google.com/youtube/player_parameters) |

## Investigation branch changes and verification

- `content/signal-video-startup.ts` repairs a fallback selector whose escaped ID pattern rejected ordinary identifiers, preserves pointer-to-click duration across a document change, and separates navigation/document timings from the first matched watch request. Generic response observation can begin from inline player configuration. Matched network timings keep a single request together and distinguish entry into the interceptor, dispatch, headers and parsed player data. Media readiness remains separate from a matched content presentation callback.
- `content/intercept.ts` records those boundaries on the existing fetch and XHR paths. It makes no new request. Request matching is applied after identifying the selected video from the response. Requests that fail before returning a matching player payload cannot be assigned to that video by this instrumentation alone. Stage timestamps cannot give unobservable connect times for cross-origin media.
- `lib/signal-diagnostics-data.ts` and `lib/signal-diagnostics.ts` add a schema 6 ordinary-start distribution alongside the existing summaries. Cold means no prior observed frame in the browser session, and subsequent means a prior frame. Document and in-page are also reported separately. Superseded selections are counted separately. Other outcomes without a frame remain in threshold denominators. The export includes phase times and bounded statuses, with no media URLs, titles, account identifiers or video IDs. The fallback change restores tracing rather than speeding up playback.
- `tests/ios/SignalOrdinaryProbe.swift`, `ordinary-playback-page.js`, `signal-playback-server.py`, and `run-signal-ordinary-probe.sh` automate the native fixture. `summarize-ordinary-probe.py` generates distribution and stage statistics. `tests/ordinary-response-cost.mjs` runs the pinned desktop comparison. `.github/workflows/signal-ordinary-investigation.yml` runs the two bounded experiment types on the existing Mac infrastructure without changing release configuration.
- The three focused Node suites passed all 21 tests, including cross-document tracing, matched request stages, valid fallback IDs, timeouts in the denominator, preparation regressions and design geometry. The browser content bundle compiled with esbuild. Repository-wide `tsc` still reports 660 errors, matching the previously documented baseline count, with zero diagnostics in the changed runtime files. No production route, account settings, artwork, haptics, media policies or version identifiers were changed.

Reproduction from the project root after installing the project dependencies. The native test requires macOS, Xcode and an installed iPhone Simulator runtime.

```sh
node --test tests/signal-5.node.mjs tests/signal-diagnostics.node.mjs tests/signal-preload.node.mjs
node tests/ordinary-response-cost.mjs
bash tests/ios/run-signal-ordinary-probe.sh /tmp/signal-ordinary --local
python3 tests/ios/summarize-ordinary-probe.py /tmp/signal-ordinary/results.log /tmp/signal-ordinary/server.log
```

The [first Simulator run](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47493804469) has the [local raw timings](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47493804469/artifacts/15921523960) and [public-web raw timings](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47493804469/artifacts/15921274965). The release and archived IPA verification are recorded in [the 5.1 report](PLAYBACK_5.1.md).


## Astra follow-up — 2026-12-06

Live Edge/Chromium on the laptop confirmed that mobile YouTube sends get_watch using a Request object with no init.body. Signal 5.5 skipped its request ad policy on that path. Restored decoding of Request/Blob bodies retains the direct string/byte fast path. A corrected Signal recommendation reached playing approximately 533 ms after selection; the plain control selected a different recommendation, so this is not a paired performance result or an iPhone frame result.

Isolated Playwright WebKit 27.2 Windows tests used two fixed videos, no app preloading, fresh contexts per arm, and the inherited Safari mobile UA. Plain mobile playing occurred at 2123/2120 ms from document start; corrected Signal at 2019/1686 ms; corrected Signal plus the actual native bridge script at 2161/2489 ms. These are not tap-to-frame times. All reported zero decoded video frames, despite advancing media time; Windows WebKit cannot validate video presentation here. Desktop had one playing event at 3202 ms and one unstarted attempt. Do not infer iPhone performance from these observations. Raw bounded events are in builds/playback-tools/webkit-results.jsonl in the outer workspace.

Upstream HEAD cc736250115046b25a38a023e3e83895f30bbd9c was checked. Five changes since d623235 concern download metadata, Android fullscreen, desktop captions, photo permissions and distribution; none addresses this mobile startup path. The live iOS workflow now includes current Signal with its mobile UA, request/response ad policy and extracted native bridge, retaining the historical controls and stopping on verification. Its view remains a test host without the full React Native application. 5.6 is a compatibility correction, not a confirmed elimination of the original stall.
