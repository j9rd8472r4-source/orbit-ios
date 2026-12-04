# Signal 4 (based on NouTube)

Signal is a modified build of [NouTube](https://github.com/nonbili/NouTube) by Nonbili,
licensed under the GNU Affero General Public License v3 (see `LICENSE`). All upstream copyright
notices are kept.

Changes from upstream (branch `signal-4.0`, based on upstream `d623235`):

- `app.config.ts`: app name "Signal", iOS bundle id `app.signal.noutube`, iOS version 4.3 (build 403),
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
- This file.

Complete corresponding source: https://github.com/j9rd8472r4-source/orbit-ios/tree/signal-4.0
