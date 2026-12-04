# Signal 4 (based on NouTube)

Signal is a modified build of [NouTube](https://github.com/nonbili/NouTube) by Nonbili,
licensed under the GNU Affero General Public License v3 (see `LICENSE`). All upstream copyright
notices are kept.

Changes from upstream (branch `signal-4.0`, based on upstream `d623235`):

- `app.config.ts`: app name "Signal", iOS bundle id `app.signal.noutube`, iOS version 4.1 (build 401),
  no Apple team id (the IPA is unsigned and signed at install time).
- `.github/workflows/signal-ios.yml`: builds the unsigned IPA on a cloud Mac.
- `app/index.tsx`, `components/page/MainPageContent.tsx` and the iOS NouTubeView module start the bundled script read earlier, use a direct local asset read and avoid a JavaScript probe before the first navigation.
- `content/signal-diagnostics.ts`, `content/main.ts` and `content/intercept.ts` observe startup and playback through the existing web view and request paths. The iOS view reports navigation, connection type and sparse playback progress.
- `lib/signal-diagnostics*.ts` validates and stores diagnostics locally. The iOS Settings menu exposes JSON sharing and the 4.x version. The tests live in `tests/signal-diagnostics.node.mjs`.
- This file.

Complete corresponding source: https://github.com/j9rd8472r4-source/orbit-ios/tree/signal-4.0
