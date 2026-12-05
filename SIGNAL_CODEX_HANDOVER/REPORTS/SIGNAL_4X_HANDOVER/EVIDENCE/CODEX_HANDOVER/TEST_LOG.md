> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Signal 4.0 device test log

Record times in local Melbourne time with the offset. The baseline is Signal 4.0 build 400 from `a2e2cf7`. Record the device and iOS version from the phone, account state, connection type, sample size and build for every session. Leave unobserved fields blank. Use a case label or public video ID for fixtures, and keep account names, cookies, tokens, stream URLs and private viewing history out of this file.

| Date | Build and device | Scenario | Result | Evidence |
|---|---|---|---|---|
| 2026-12-04 | Signal 4.0 (400), iPhone 16e | Sideload and initial use | User reports the app works, loading feels slow, and the interface is visually unsatisfactory | User report. No timings, per-video results or session log supplied. |

## Capture each session

When build 401 is available, start with normal use over several days and use **Settings → Export diagnostics** once. The export covers recent startup, playback and connection events without requiring a manual log. Use the cases below for targeted follow-up when the report leaves a gap.

| Start and duration | Case and surface | Wi-Fi or cellular | Signed in or out | Attempts and successful starts | Tap-to-play, stalls, ads, exact error | Evidence reference |
|---|---|---|---|---|---|---|
| | | | | | | |

For cold starts, record icon tap to visible shell, icon tap to usable feed, and the first video tap to first moving frame or audible playback. For background sessions, record playable minutes, interruptions, time to recover, and whether manual action was needed. For mixed outcomes, keep the individual attempts and report the denominator. Distinguish platform ads from sponsorships embedded in the video. For an access prompt, capture only the visible text and stop that attempt without changing client identity or retrying around the prompt.

## Compare with 3.9

If 3.9 is available on the phone, run a small matched sample using the same public videos, phone and network. Record 3.9's Settings > Diagnostics summary if available. Its request counts describe the legacy implementation, while comparable user-facing measures are starts, time to playback, interruptions and access prompts. There is no equivalent Signal-specific counter in 4.0.

## Phase 2 test matrix

| Check | Baseline procedure | Record |
| --- | --- | --- |
| Cold and warm loading | Three cold launches on one network with the same account state and public test video. Repeat for warm resumes and, separately, on the other network. | Individual timings and median for shell, usable feed and first playback. Record failed attempts alongside timings. |
| Playback and ads | Watch at least 30 videos across signed-in and signed-out sessions. Include long videos, YouTube Music and Shorts. | Successful starts, stalls, resume behavior, platform ads and embedded sponsorships. Any observed platform ad leaves the mandatory criterion open. |
| Background playback | Run at least one hour with the screen locked. Try Lock Screen play and pause, PiP, and returning after a long pause. | Playable minutes, interruption, recovery and whether user action was required. |
| Network changes | Switch Wi-Fi to mobile data and back mid-video. Try a fresh playback on each connection. | Buffering, time to recover, refusals, visible 429s and any manual recovery. |
| Account compatibility | Sign in on the phone. Open subscriptions, history and playlists, then relaunch and check that the session persists. | Which surfaces work and the exact visible error for each that fails. Test optional NouTube sync as a separate case if used. |
| Downloads | Download one suitable public test clip, then play it offline. | Format, completion, offline play and any visible failure. |

The exit review needs measured playback, ads, loading, account and network results, with unresolved cases stated. Zero ads in a finite sample supports the observed sample only. A fixed loading or reliability pass threshold has yet to be agreed. Compare observed startup and playback against 3.9 where possible, then review the evidence before moving to redesign.

Classify an issue as a confirmed bug when repeatable evidence traces it to Signal or upstream code. Use platform or service limitation when the evidence points to iOS, WebKit, signing or YouTube behavior. Leave the cause open when the evidence cannot distinguish them.

## Available evidence and diagnostics

- Build 400's compile log and artifact are linked in [BUILD.md](BUILD.md). The runtime evidence at handover is the user's initial iPhone report in the first row. Extended playback logs and instrumented startup timings are pending.
- Use iPhone screen recordings or a stopwatch on Windows. Retain timings and visible error text in this log. Attachment references can point to a private copy with account details removed.
- Use the Bun suite and macOS native proxy harness documented in [BUILD.md](BUILD.md) for their supported checks. Physical playback, account persistence and ads require device evidence.


