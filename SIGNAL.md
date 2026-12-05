# Signal 4 (based on NouTube)

Signal is a modified build of [NouTube](https://github.com/nonbili/NouTube) by Nonbili,
licensed under the GNU Affero General Public License v3 (see `LICENSE`). All upstream copyright
notices are kept.

Changes from upstream (branch `signal-4.0`, based on upstream `d623235`):

- `app.config.ts`: app name "Signal", iOS bundle id `app.signal.noutube`, iOS version 4.7 (build 407),
  no Apple team id (the IPA is unsigned and signed at install time).
- `.github/workflows/signal-ios.yml`: builds the unsigned IPA on a cloud Mac.
- `app/index.tsx`, `components/page/MainPageContent.tsx` and the iOS NouTubeView module start the bundled script read earlier, use a direct local asset read and avoid a JavaScript probe before the first navigation.
- `content/signal-diagnostics.ts`, `content/main.ts` and `content/intercept.ts` observe startup and playback through the existing web view and request paths. The iOS view reports navigation, connection type and sparse playback progress.
- `lib/signal-diagnostics*.ts` validates and stores diagnostics locally. The iOS Settings menu exposes JSON sharing and the 4.x version. The tests live in `tests/signal-diagnostics.node.mjs`.
- In 4.2, browsing and player response filters reuse the decoded object and normalize blocklist rules once per payload. Disabled DOM features leave their observers disconnected, and optional dislike lookups have a bounded cache and a per-video retry delay.
- The iOS WebView batches script configuration and sends toolbar scroll events only when the current setting needs them. Startup uses one navigation path, optional feed refresh waits until the first page loads, and closed Library and History views avoid filtering their collections.
- The diagnostics include WebKit first-byte and DOM timings, search/watch response timings, filter CPU time and a foreground React Native frame marker. Retained events carry their build number. `tests/signal-performance.bench.ts` compares 4.1 and 4.2 processing against a deterministic fixture.
- In 4.3, streamed watch responses release filtered player data on demand before processing subsequent entries in the same network chunk. Signal defers lock-screen artwork, optional player UI and SponsorBlock loading until playback is ready or the bounded wait expires.
- A successful player response for the tapped video can prompt one browser preconnect to its existing HTTPS media origin. Diagnostic exports include confirmed tap-to-first-frame timings, route and warm/cold cohorts, plus failures without video identifiers or URLs.
- In 4.5, video preparation is always on for iOS (the settings toggle and its stored value are gone) and works on any known connection. Three views rotate: one plays the selected video while up to two others prepare the next likely ones (visible Home/search/recommendation thumbnails nearest the middle, or the next queue entry). A tap on a candidate that is still loading hands that page over (partial handover) instead of starting the video again. Candidates arm faster (0.5 s scan, 0.6 s dwell, 3 s between new attempts, replenishment right after a selection) and may take 25 s to buffer. The 4.4 restriction backoff, per-view budget and cancellation rules are unchanged. Diagnostics count partial and buffered handovers and replaced candidates separately. `tests/desktop-preload-fixture.mjs` measures handover timing and spare-view memory in desktop Edge against a local stand-in page.
- In 4.6, parked spare players are never Picture-in-Picture candidates (the iOS bridge script and the spare script both keep them disarmed until promotion), and spares are no longer destroyed when the app leaves the foreground: timed clean-up waits for the foreground and only memory pressure releases them. A promoted page whose buffer was dropped continues in place rather than restarting in the original view, a failed promotion keeps the other candidates, there are four views (one playing, three preparing) and a ready candidate lives 180 s. Diagnostics (schema 5) add tap misses by reason, early handovers, Picture-in-Picture and fullscreen transitions with the owning view, and a tap latency distribution (median, P90, P95, within 1/3 s, over 5 s). `tests/selection-simulation.mjs` estimates policy effects under stated assumptions.
- In 4.7, techniques carried over from the original Signal: the media hosts of recent videos are remembered across launches and connections to them open at launch and when a finger lands on a video link (connections only, no media request), and the first candidate offer on each page skips the dwell, like the original warming the first cards of each list.
- This file.

Complete corresponding source: https://github.com/j9rd8472r4-source/orbit-ios/tree/signal-4.0
