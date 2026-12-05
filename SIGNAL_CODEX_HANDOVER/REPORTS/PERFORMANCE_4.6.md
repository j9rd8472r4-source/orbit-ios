# Signal 4.6 (build 406): consistency and Picture-in-Picture report

Source: [commit 71ebf83](https://github.com/j9rd8472r4-source/orbit-ios/commit/71ebf835b790868402f43c3ad50e58846305de7c) on `signal-4.0`, built on top of 4.5 (`86461bc`).

IPA: `Orbit/builds/SIGNALbuilds/Signal-4.6.ipa`, 45.7 MB, SHA-256 `80cbd4457eff9f37f5cbc99d662561c3224367e9938a2ba935e5a9cd4e04b033`, checked as 4.6 / 406 / app.signal.noutube ([run 47470919332](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47470919332)).

**Evidence labels used below:** **[desktop]** = measured in Edge on Windows. **[estimate]** = a simulation using assumptions I chose. **[iPhone]** = measured on your phone. No [iPhone] numbers exist for 4.5 or 4.6 yet.

## 1. Picture-in-Picture

**What the recording shows (7.8 s, read at 4 frames per second):**
- **0.0 to 2.5 s:** the video plays inline.
- **2.75 s:** you swipe home and no PiP window appears.
- **3.75 s:** you come back and the video is still playing.
- **5.0 to 5.75 s:** the player goes fullscreen.
- **6.0 to 6.5 s:** a PiP window appears over the App Library.
- **6.75 s:** the window disappears.

**Cause 1 (an iOS limit, not a Signal bug).** A WKWebView cannot open PiP automatically from an inline video. It can only open automatically from fullscreen, or from the header PiP button. The 2.75 s swipe therefore produced nothing. Apple's forums say the only workaround is a native AVPlayer, and that would mean independent stream extraction, which you have ruled out. Upstream NouTube carries the same comment for iOS 17.

**Cause 2 (the vanishing window, a Signal 4.5 bug, most likely cause).** The iOS bridge marked *every* `/watch` video as a PiP candidate (`autoPictureInPicture`), and 4.5's hidden spare players are `/watch` pages. That gave iOS up to three hidden, paused candidates alongside the real player. On leaving the app, 4.5 also destroyed the unselected spares. Those are exactly the events at 6.0 to 6.75 s. In 4.4 preloading was off by default, so this combination had never run on your phone. The cause is inferred from the code and the timing. It is not confirmed on a device.

**Fix in 4.6:**
- Parked spares are never armed for PiP (`SignalParked` gate in the bridge script, plus `disablePictureInPicture` on spare videos). A spare is armed only after promotion, once it plays.
- Spares are no longer destroyed when the app goes to the background. Timed clean-up waits until you return, and only a memory warning releases spares while you're away. The playing view is never released by these paths.
- New diagnostics record PiP and fullscreen enter and exit, whether each happened in the background, and which view owned the player (`player-owner-spare` or `player-owner-primary`). `pip-exit-background` marks an unexpected close.

**Still uncertain:** native PiP has not been verified anywhere. A desktop browser cannot test it.

## 2. Slow outliers: what the code shows

| Suspect | Found in 4.5? | 4.6 change |
| --- | --- | --- |
| Promotion failure restarts from nothing | **Yes.** A ready promotion with no frame within 2.5 s, or with a dropped buffer, threw everything away and started an ordinary load. That is a guaranteed slow start. | The handover continues in the same page, with no timer. Only a media error or a refused play falls back, and the other prepared candidates are kept. |
| Expired preparation | Yes: a ready candidate lasted 60 s. | Now 180 s. Promotion still rechecks the buffer. |
| Insufficient coverage | 2 prepared candidates out of the 4 sampled points. | 3 prepared candidates plus the playing view. |
| Spares lost in the background | Yes, every time you left the app. | Kept (see section 1). |
| Selected before preparation | Not measurable in 4.5. | Every tap that misses is now counted, with its reason: no candidate, a different candidate, not loaded, or expired. |
| Early handover slower than the site's own in-page route | No **[desktop]**: a handover only 10% loaded still won (table below). | Behaviour kept as in 4.5. Such handovers are flagged `early` so iPhone data can confirm or refute this. |
| Ordinary media wait | Unchanged. This dominates the remaining tail (section 4). | Not addressable without bypassing a restriction (section 6). |
| Contention with spares for bandwidth | Unknown. | Not changed. The exports add the data needed to check. |

## 3. Desktop fixture [desktop]

`tests/desktop-preload-fixture.mjs` runs Edge 158 with the real spare and promotion code against a local stand-in page. Each condition ran 6 trials, with 0 failed starts. "Fast" means a 120 ms page and 450 ms media wait. "Slow" means a 600 ms page and 4,000 ms media wait.

| Tap-to-first-frame, median (max) | Fast | Slow |
| --- | ---: | ---: |
| Ordinary, new document | 669 (679) ms | 4,714 (4,735) ms |
| Ordinary, in-page route | 626 (630) ms | 4,632 (4,636) ms |
| Handover 10% into preparation | 510 (519) ms | 4,064 (4,072) ms |
| Handover 25% into preparation | 513 (520) ms | 3,547 (3,565) ms |
| Handover 75% into preparation | 229 (243) ms | 1,257 (1,300) ms |
| Ready handover | 32 (37) ms | 34 (39) ms |

**Memory [desktop]:** one ready spare view adds 35.1 MiB (range 27.0 to 38.9). Two add 72.0 MiB (66.0 to 77.8). With 4.6's three prepared views, I estimate about 105 MiB.

**Bandwidth:** a correct prediction adds nothing. A wrong one costs a page plus its buffered media, capped at 6 MiB per view. In 4.6 up to 3 views can be preparing at once.

## 4. 4.5 vs 4.6 under identical simulated taps [estimate]

`tests/selection-simulation.mjs` ran 20,000 taps per scenario. Its assumptions (my guesses):
- Loading a page until its player exists takes 1.5 s (median).
- Media wait is 1.5 s for 85% of videos and 9 s for the other 15%. The slow group stands in for your ~10 s starts.
- The in-page route takes 0.4 s.
- 20% of your taps land on videos that are never sampled as candidates.

| Scenario | Version | Median | P90 | P95 | ≤1 s | ≤3 s | >5 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Browsing | 4.5 | 1.36 s | 6.09 s | 9.28 s | 42.7% | 80.2% | 11.6% |
| Browsing | 4.6 | **0.76 s** | **5.13 s** | **8.64 s** | **52.1%** | 81.8% | 10.3% |
| Rapid taps | 4.5 | 2.05 s | 8.00 s | 10.51 s | 19.0% | 70.5% | 16.0% |
| Rapid taps | 4.6 | 2.06 s | 7.90 s | 10.51 s | 23.4% | 69.7% | 16.0% |
| Cold start | 4.5 | 1.85 s | 7.56 s | 10.17 s | 27.0% | 73.6% | 15.1% |
| Cold start | 4.6 | 1.77 s | 7.29 s | 10.07 s | 33.2% | 73.5% | 14.6% |
| Unpredictable | Both | 2.10 s | 8.39 s | 10.64 s | 2.8% | 72.9% | 16.6% |

- **Prediction accuracy [estimate]:** with browsing taps, 75% of taps hit a prepared candidate in 4.6 (46% ready, 29% partial), against 60% in 4.5. The other 25% were never candidates.
- **What's not in the model:** the 2.5 s restart and the background teardown that 4.6 removes. Both only made 4.5 slower, so 4.6's real gain should be larger than shown here.
- **The main finding:** under these assumptions, P95 is set by the slow media wait on taps that were not fully prepared. Better preparation alone cannot reach "95% within 3 s" if about 15% of starts really wait about 9 s. The device check in section 5 is how to find out whether that tail is YouTube's ad-blocker delay.

## 5. 30-minute iPhone test

After each block, use Settings → Export diagnostics. Schema 5 adds a `taps` section (median, P90, P95, within 1 s and 3 s, over 5 s), `preload.misses`, `earlyHandovers` and PiP events.

1. **Normal use (10 min):** use the app the way you normally do, including some quick taps one after another.
2. **Cold start:** force-close the app and tap the first video, 5 times.
3. **PiP:**
   - Start the video with the PiP button, go home, wait 30 s, return. Do this once each with a fully prepared video, a recommendation tapped while it was still loading, and an ordinary video.
   - Then go fullscreen and swipe home, once.
4. **Ad-delay check:** turn Block ads off, repeat step 2 three times, then turn it back on. If the slow tail disappears, the cause is the restriction, not Signal's design.

## 6. Limits

- **Leaving the app from an inline video cannot open PiP in a WKWebView.** This is iOS behaviour. The button and fullscreen-then-home paths are the supported ones.
- **The ordinary media wait comes from YouTube's player.** If it is the ad-blocker delay, the only allowed answer is to prepare earlier and more often.
- **Each spare is a full web view,** about 35 MiB each on desktop.
