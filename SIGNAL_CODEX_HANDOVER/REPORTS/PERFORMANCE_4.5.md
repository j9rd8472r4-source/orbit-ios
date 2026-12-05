# Signal 4.5 (build 405): review and performance report

IPA: `Orbit/builds/SIGNALbuilds/Signal-4.5.ipa`, 45.7 MB, SHA-256 `dce478cd142dc5efac935ff9e6ccfd89536c7332c80ae6a84818c884ae76dcb0`, checked as version 4.5, build 405, bundle id app.signal.noutube. Built by [run 47465430027](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47465430027).

Source: [commit 86461bc](https://github.com/j9rd8472r4-source/orbit-ios/commit/86461bc3d1053e2a63c8adb9b0a118219ef597ae) on `signal-4.0`, built from the shipped 4.4 commit `a4bf7fc`. The dirty Windows `Signal-4.0` tree and `NouTube-upstream` were not touched. The clean checkout is `signal4\Signal-4.5`.

## 1. Review of 4.4

Codex's 4.4 measurements reproduce. In my fixture, ordinary playback took **676 ms** and a ready spare took **33 ms**. Codex reported 665 ms and 45.5 ms. Three design limits explain why 4.4 still felt slow in your use:

| Your observation | Cause in the 4.4 code |
| --- | --- |
| Everything slow | Preloading was **off by default** and ran on Wi-Fi only. Unless the toggle was on, every tap you made took the ordinary path. |
| Cold first tap slow | A candidate needed 1.5 s polling plus 1.5 s dwell before an offer. A tap before the spare was **fully buffered** threw away the half-loaded page and started again from nothing. |
| Fast second, slow third | 4.4 had **one slot**. The promoted video kept that slot, and a 45 s cooldown followed each attempt. The third tap could only take the ordinary path. |
| About 10 s after the spinner | Not explained by Signal's code paths. **Hypothesis:** YouTube's reported start delay for ad-blocking clients. Signal requests ad-free playback (`pp=oAEBogYBLg`). Removing that delay would mean getting around a restriction, which you have ruled out, so 4.5 hides it through preparation instead. Test 3 below checks the hypothesis. |

## 2. What 4.5 changes

- **Always on.** The toggle is removed and the old stored value is ignored, so existing installs are migrated. It works on any known connection. Unknown or offline networks prepare nothing.
- **Three rotating views.** One plays the selected video and up to **two** prepare the next likely ones. Candidates come from the visible thumbnails nearest the middle of Home, search or recommendations, or from the next queue entry. A newer visible candidate replaces the oldest unselected one.
- **Partial handover.** A tap on a candidate that is still loading hands that page over and keeps its progress. 4.4 discarded it.
- **Immediate replenishment.** The promoted view starts offering as soon as it plays. The other prepared candidate stays armed.
- **Faster arming:** 0.5 s scan, 0.6 s dwell, 3 s between new attempts, 25 s to buffer and 60 s ready lifetime.
- **Kept unchanged:** the 5-minute backoff after 401/403/429 or a login wall, the 6 MiB or 100-request budget per view, cancellation on background or memory warning, and the ordinary fallback. There is no impersonation change and no independent stream extraction.

## 3. Desktop fixture results (measured, not iPhone)

These come from `tests/desktop-preload-fixture.mjs`. Edge 158 ran the real `installSpare`/`SignalPromote` code against a local stand-in for m.youtube.com, with a 5 s VP9 480×270 clip. Each condition ran 6 trials, and the order rotated between trials. Every condition produced a frame in all 6 trials (**0 failed starts**).

| Tap-to-first-frame | Fast profile (page 120 ms, media 450 ms) | Slow profile (page 600 ms, media 4,000 ms) |
| --- | ---: | ---: |
| Ordinary, no preparation | 676 ms (max 692) | 4,716 ms (max 4,717) |
| Tap 25% into preparation (partial) | 507 ms (max 521), **−25%** | 3,550 ms (max 3,562), **−25%** |
| Tap 75% into preparation (partial) | 240 ms (max 249), **−65%** | 1,253 ms (max 1,263), **−73%** |
| Tap after ready (buffered) | 33 ms (max 35), **−95%** | 33 ms (max 35), **−99.3%** |

- **Memory, measured in Edge.** One ready spare view added a median **30.8 MiB** of private memory (range 27.2 to 43.0). Two added **71.6 MiB** (range 64.2 to 79.3). These figures cover a whole browser view. Codex's 6.2 MiB covered one extra media element. No iPhone WebKit figure exists yet.
- **Bandwidth, desktop.** A correct prediction adds 0 requests or bytes. Each wrong candidate costs one watch page plus its buffered media: 258 KiB in this fixture, and at most 6 MiB per view by budget. With two candidates, the worst case is 2× that per offer, and a new offer can come at most every 3 s.
- **Rapid third selection (derived, not run as a separate sequence).** In 4.4 this tap takes the ordinary path (row 1). In 4.5 it takes the partial or buffered rows, depending on how long the replacement candidate has been loading.

## 4. Estimates (not measured)

- If the ~10 s wait on your phone is mostly media wait, a buffered hit should land well under 1 s. A tap halfway through preparation should save roughly half of the wait.
- **Data, estimated.** At 2 Mb/s, each wrong candidate costs about 0.2 to 1 MB once buffered. Casual browsing might start 5 to 15 candidates a minute, so roughly 1 to 15 MB a minute. That bound is my guess and has not been measured.
- **Battery:** unmeasured.

## 5. iPhone measurements

**None yet.** The two 4.3 recordings (10.9 s and 11.0 s) remain the only device numbers.

## 6. 30-minute device test

Settings → Export diagnostics after each block. The summary now separates `partialSelected`/`partialMedianMs` from buffered `medianMs`, and reports `replaced`.

1. **Cold:** force-close, reopen, and tap the middle Home video as soon as it shows. Do this 3 times, plus 3 more after waiting 5 s on Home first.
2. **Recommendations:** watch for 20 s, tap a recommendation, then within 3 s tap another. Do this 3 times.
3. **Ad-delay check (measurement only):** turn Block ads off, repeat step 1 three times, then turn it back on. If the ~10 s wait disappears, the hypothesis in section 1 holds.
4. **Sanity checks:** no double audio, no parked video in History, lock-screen controls work, one PiP round-trip.

## 7. Fundamental limits

- **Hits depend on prediction.** An off-candidate tap is still an ordinary start, and in 4.5 that path is unchanged.
- **The media wait sits in the site's player.** Signal cannot shorten it without extraction or bypassing a restriction, both ruled out. Preparation can only start it earlier.
- **Each spare is a full WKWebView,** so memory grows linearly with the number of views (about 30 MiB each on desktop).
- **Restrictions can switch preparation off.** If YouTube answers aggressive preparation with 429s, the 5-minute backoff pauses it and taps return to ordinary speed.
