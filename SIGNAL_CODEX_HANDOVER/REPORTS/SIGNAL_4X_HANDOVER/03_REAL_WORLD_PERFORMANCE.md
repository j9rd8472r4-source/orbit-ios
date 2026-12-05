# Real-world performance

## Owner observations

The owner reports that Signal 4.4 remains extremely slow overall. The first video after opening the app cold is particularly slow. A recommended video can start considerably faster after the current video has played for a while. A quick third selection goes back to being very slow. There are no stopwatch values, comparable unchanged URLs, route markers, preload outcomes or verified setting state supplied for these latest 4.4 observations. Treat them as three separate cohorts to reproduce.

The earlier recordings were reported during the 4.3 investigation and predate the 4.4 release. The build number is attributed by conversation context. The following are the owner's estimates from the videos, with subtractions calculated from the reported marks. The footage was not independently re-timed during this handover.

| Recording | Tap | Player and spinner visible | First visible video image | Tap → first image | Spinner → first image |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 4.1 s | 5.3 s | 15.1 s | 11.0 s | 9.8 s |
| 2 | 3.9 s | 4.8 s | 14.8 s | 10.9 s | 10.0 s |

Two-clip median: **10.95 s** from tap, **9.9 s** from visible spinner, approximately **90%** after the player appeared. The title, comments, recommendations and controls were visible before the media image, according to the report. This is two observations rather than a distribution or an iPhone 4.4 result. See [recording provenance and access](EVIDENCE/RECORDINGS.md).

## Architectural significance and falsifiable hypotheses

| Observation | Relevant code or possible explanation | What would distinguish it |
| --- | --- | --- |
| Cold first selection slow | 4.4 waits for React/native view, content script, foreground network classification, candidate dwell and actual buffering. An early tap may beat all preparation. Normal cold-route rendering, browser session state and connections also differ from a warm route | Time from app open to feed, tap, offer, spare mount, network classification, response, media load, can-play, first frame. Split launch-cold, media-cold and known preload miss |
| Delayed second recommendation faster | Could be an actual ready match, warm in-page navigation or browser reuse without a preload, a different media rendition, or ordinary network variability. The current watch offer requires ongoing buffered playback | Capture exact promotion versus ordinary route and readiness age at tap. Test same routes and repeat with preparation off |
| Quick third selection slow | There is one slot and a 45 s interval from acceptance. A successful promotion normally continues to occupy the slot; the promoted view is not a rotating primary with another spare. An early tap or mismatched video also takes the ordinary path. These are code facts, and the third-tap observation has no supplied trace tying it to a specific one | Record the active owner, candidate state, offer rejection reason, same-route/history behavior and critical timings during immediate sequential taps |
| Roughly 10 s after spinner on two clips | DOM and player chrome can render before source/media choices and browser decode. Late media issuance, response/rendition delay, retry, unfavorable routing, WebKit scheduling, buffering, quality changes and a Signal/site integration issue all remain plausible | Prioritize cuts at player response, actual first media request where observable, `loadstart`, metadata, `canplay`, first stall, first frame and continuous play. Compare existing fork, a pinned unmodified NouTube build and ordinary mobile playback when feasible on the same phone |

The 4.3 trace timeout is 30 s and observes startup. The 4.3 optional work delay is bounded at 1.2 s. The 4.4 promotion fallback is 2.5 s after a prepared tap, with a 14 s preparation window and a 45 s cooldown. None is a verified explanation for the ordinary ten-second player wait.

[Desktop benchmark](EVIDENCE/PERFORMANCE_4.4_VS_4.3.md) shows that the same prepared media element can remove most of the controlled post-tap wait when it is already ready. It supplies no estimate of 4.4 YouTube/iPhone hit probability or ordinary playback latency. Keep the user's report visible even if new isolated benchmarks improve.
