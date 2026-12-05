# Signal 4.4 versus 4.3 — full performance benchmark report

The complete report delivered after benchmarking follows. Its original scope and distinction between measured, estimated, and unknown results are retained. Replicate observations and methodology notes are appended.

---

**Signal 4.4 cut median tap-to-first-frame latency from 631 ms to 45.5 ms when the preload hit in a controlled desktop test.** That’s **586 ms faster, a 92.8% reduction**. The iPhone speedup is still unknown.

## Measured desktop benchmark

I ran a real video through Edge on Windows, using the spare-player code from the published 4.4 build. The local server imposed 120 ms of watch-page delay and 450 ms of media-response delay. I compared six completed trials per condition. The 4.3 column models its load-on-tap behavior. This test used the same clip throughout and did not run the iOS apps or contact YouTube.

| Metric | 4.3 load-on-tap | 4.4 preloading off | 4.4 prepared hit | 4.4 wrong video prepared |
|---|---:|---:|---:|---:|
| Median tap → first frame | 631.0 ms | 665.3 ms **(+34.3 ms, +5.4%)** | 45.5 ms **(−585.5 ms, −92.8%)** | 635.8 ms **(+4.8 ms, +0.8%)** |
| Slowest of six starts | 663.6 ms | 676.6 ms **(+13.0 ms, +2.0%)** | 50.8 ms **(−612.8 ms, −92.3%)** | 651.5 ms **(−12.1 ms, −1.8%)** |
| Watch-page + media requests | 2 | 2 **(+0, 0%)** | 2 **(+0, 0%)**, both before tap | 4 **(+2, +100%)** |
| Media payload transferred | 258 KiB | 258 KiB **(+0, 0%)** | 258 KiB **(+0, 0%)** | 515 KiB **(+258 KiB, +100%)** |

The two preload-off paths had the same request timing in the fixture, so their small latency difference provides a measure of test variability. **12 of 12** candidates buffered successfully, and **6 of 6** deliberately selected prepared videos produced a frame. The test waited for readiness before tapping, so those figures establish that promotion works under the test conditions. The real-world hit rate remains unknown.

**Memory measured on Windows.** A ready spare player added a median **6.2 MiB of private committed browser memory**, up **2.7%** in paired measurements. Physical working-set readings varied too much to give a reliable RAM delta. The iPhone’s WebKit memory cost still needs measuring.

## iPhone results and estimates

- **Playback latency.** Your two reported 4.3 recordings showed **10.9 s and 11.0 s** from tap to first image, a median of **10.95 s**. I found no comparable 4.4 iPhone measurements, so the absolute and percentage improvement on your phone are unknown.
- **Estimated data cost.** At an illustrative **2 Mb/s**, 0.75 seconds of buffered media represents about **188 kB**. That excludes the watch page and any extra media fetched in complete segments. The desktop test measured **258 KiB of wasted media per miss** for its specific clip. Real YouTube data cost and additional request counts remain unmeasured.

The desktop result shows that a ready preload can remove most of the post-tap wait. The two numbers that determine how much faster 4.4 feels on your iPhone are **how often your tap hits a ready preload** and **how long ordinary playback takes when it misses**.

---

## Appendix · Exact benchmark inputs and replicate values

- Release source: [commit a4bf7fc](https://github.com/j9rd8472r4-source/orbit-ios/tree/a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd). The fixture used the published `installSpare`/promotion script and matching preload policy, with real Chromium media and a simulated matching site response. It used Edge 158 on Windows and an artificial 5 s VP9 WebM at 480×270 and 30 fps, **263,730 bytes**. Real decoding/compositing ran locally. The supplied web player/response, HTTP delays, tap, misses and preparation opportunity were controlled. It did not benchmark RN, WKWebView or YouTube's player. A 4.3 build was not executed.
- Tests rotated condition order. The six balanced completed trials per condition are reported below. Later extra trials were incomplete and excluded from all conditions. Maximum is the biggest observed value of six, not a population worst case. Percentages are relative to unrounded 4.3 fixture summaries. Displayed KiB are independently rounded, so subtracting displayed values can differ by 1 KiB.
- Median parked ready time was approximately **501 ms** in the spare document in the exact-release condition. This omits watch-document delivery and pre-offer dwell. The request count includes the fixture watch and media requests; media bytes exclude mock markup. Observable reported iPhone bytes are resource timing lower bounds.
- Windows memory used a before/pre-tap pair per prepared hit, summed private committed process memory, not physical resident RAM. Six differences spanned **5.25–6.63 MiB**. The paired percentage median was **2.69%**. Independent resident working-set readings were inconsistent across samples; no RAM saving or iPhone memory cost was inferred.

| Trial | 4.3 model ms | 4.4 off ms | 4.4 hit ms | 4.4 miss ms |
| --- | ---: | ---: | ---: | ---: |
| 1 | 609.5 | 675.3 | 49.1 | 610.9 |
| 2 | 625.2 | 666.8 | 43.8 | 643.8 |
| 3 | 632.3 | 642.1 | 47.2 | 627.8 |
| 4 | 637.7 | 676.6 | 39.7 | 651.5 |
| 5 | 629.7 | 635.8 | 50.8 | 614.2 |
| 6 | 663.6 | 663.8 | 40.6 | 646.4 |

See [on-device observations](../03_REAL_WORLD_PERFORMANCE.md), [4.2 benchmarks](CODEX_HANDOVER/PERFORMANCE_4.2.md), and [4.3 benchmarks](CODEX_HANDOVER/PERFORMANCE_4.3.md) for the other evidence.
