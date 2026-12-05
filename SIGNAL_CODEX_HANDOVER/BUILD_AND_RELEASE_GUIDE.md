# Build and release guide

The full 4.x guide stays valid: [REPORTS/SIGNAL_4X_HANDOVER/06_BUILD_AND_DEPLOYMENT.md](REPORTS/SIGNAL_4X_HANDOVER/06_BUILD_AND_DEPLOYMENT.md).
This page is the 5.0 version of it.

## Versions

Set both in `app.config.ts`: `signalVersion` (`'5.5'`) and `signalBuild` (`'505'`). The diagnostics test asserts them,
so update `tests/signal-diagnostics.node.mjs` in the same commit. Bundle id `app.signal.noutube` never changes.

## Local checks before pushing

```powershell
node --test tests/signal-5.node.mjs tests/signal-diagnostics.node.mjs tests/signal-preload.node.mjs tests/signal-benchmark.node.mjs tests/no-ad-fetch.node.mjs
```
```powershell
node tests/render/signal-render.mjs --fx
```

There is no Mac locally; the iOS build happens only in CI.

## Cloud build

1. Commit on a work branch (`signal-5.0-work`), then push it to the CI branch:
   ```powershell
   git push origin signal-5.0-work:signal-4.0
   ```
   (retry up to 4 times with backoff on network errors). The push triggers `.github/workflows/signal-ios.yml`
   (`workflow_dispatch` also works).
2. The workflow (macos-26, newest Xcode): Node checks → bun install and `bun bundle:es` (content scripts →
   `assets/scripts/main.bjs`) → checksummed yt-dlp runtime fetch (upstream) → `expo prebuild -p ios --clean` →
   unsigned `xcodebuild` for iPhone → packages `Signal-<version>.ipa`, verifies the bundle id, version and build in
   Info.plist, prints its SHA-256 → uploads artifact `Signal-<version>-ipa`. About 23 minutes.
3. Watch it: `gh run list --branch signal-4.0 --limit 1`, then `gh run watch <id>`.
4. Download: `gh run download <id> -n Signal-5.0-ipa -D <empty folder>`; copy the IPA to
   `Orbit/builds/SIGNALbuilds/Signal-5.0.ipa`.

## Verify the IPA

- `unzip -l` shows `Payload/Signal.app/` with `Info.plist`, `main.jsbundle`, the `assets` folder and `Inter.ttf`.
- `Info.plist`: `CFBundleIdentifier = app.signal.noutube`, `CFBundleShortVersionString = 5.0`,
  `CFBundleVersion = 500`, `UIUserInterfaceStyle = Dark`, `UIAppFonts` contains `Inter.ttf`.
- The SHA-256 printed by CI matches the local file.

## Install

Sideloadly signs the unsigned IPA with the owner's Apple ID at install time (no team id in the project). No signing
material belongs in the repository.

## Roll back

Install the 4.7 IPA (`Orbit/builds/SIGNALbuilds/Signal-4.7.ipa`). To rebuild 4.7: push tag `signal-4.7-rollback`
(`3662c65`) to `signal-4.0`. Settings written by 5.0 load in 4.7 (unknown keys are ignored).

## AGPL

The public `signal-4.0` branch is the corresponding source. Every change from upstream is listed in `SIGNAL.md`; add to
it with every release.
