# Build and deployment

## Verified Windows paths

| Purpose | Location |
| --- | --- |
| Signal 4 checkout and this handover | `C:\Projects\SoftwareProjects\Orbit\signal4\Signal-4.0` |
| Read-only pristine upstream | [NouTube-upstream](../../NouTube-upstream), at the pinned base `d623235` |
| Local archived builds | [builds/SIGNALbuilds](../../../builds/SIGNALbuilds) |
| Preserved legacy fallback | [Signal-3.9.ipa](../../../builds/SIGNALbuilds/Signal-3.9.ipa), legacy source in [ios](../../../ios) and [orbit-app](../../../orbit-app) |

The checked Windows worktree was on local head `7a8aaad` with many staged-independent working changes and an older cached `origin/signal-4.0` at 4.2. Three important files had different Git blob hashes from the released 4.4 commit. Do not reset, overwrite or push this tree blindly.

| File | Local blob prefix | Released 4.4 blob prefix | Why the release matters |
| --- | --- | --- | --- |
| [components/page/MainPageContent.tsx](../components/page/MainPageContent.tsx) | `def409d` | `6eeeeeef` | Exact release claims/restores media ownership, controls spare injection after promotion and ignores a redundant spare onload event |
| [lib/hooks/useSignalPreload.ts](../lib/hooks/useSignalPreload.ts) | `735d5d9` | `de92d15` | Release is the checked source for candidate/queue choice |
| [content/signal-preload.ts](../content/signal-preload.ts) | `baf2e75` | `70108e0` | Release accepts eligible player params, supports a watch/queue offer without a visible card, and rechecks the selected video at frame time |

Use a new checkout path that does not exist yet, or a clean worktree after fetching from the GitHub origin. Retain this handover and existing Windows changes. Before development, inspect any unpublished changes you explicitly want to migrate. The release branch may have advanced after this package was verified; compare the tip and use the intended baseline.

```powershell
git clone --branch signal-4.0 --single-branch https://github.com/j9rd8472r4-source/orbit-ios.git Signal-4.5-review
Set-Location Signal-4.5-review
git status --short
git rev-parse HEAD
git switch -c review/signal-4.5 a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd
```

## Version, workflow and tests

- Repository [j9rd8472r4-source/orbit-ios](https://github.com/j9rd8472r4-source/orbit-ios), established build branch `signal-4.0`. Use the [published workflow at 4.4](https://github.com/j9rd8472r4-source/orbit-ios/blob/a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd/.github/workflows/signal-ios.yml). Every push to that branch starts a hosted Mac build. Manual workflow dispatch is configured but can depend on default-branch visibility; the branch push is verified. Avoid using the branch for exploratory pushes, and match the resulting run's `headSha` to the intended release commit.
- The build uses `macos-26`, highest installed Xcode, Node 22, Bun with `bun.lock`, Expo SDK 58, CocoaPods prebuild, and generic iPhone Release. 4.4 passed 10 Node tests. Local [tests/signal-diagnostics.node.mjs](../tests/signal-diagnostics.node.mjs) asserts 4.4 / 404; update its release expectation when intentionally setting 4.5 / 405 in [app.config.ts](../app.config.ts). Keep `app.signal.noutube`, app/workspace/scheme Signal, and version metadata consistent. Update [SIGNAL.md](../SIGNAL.md) with the corresponding fork changes and retain [LICENSE](../LICENSE).
- Dependency preparation fetches pinned and SHA-256-checked BeeWare Python 3.13, yt-dlp and certifi for the separate download feature; the embed build phase is set up by [plugins/withIosPlugin.ts](../plugins/withIosPlugin.ts). `ios/` inside the Signal 4 checkout is generated. The separate legacy Orbit `ios/` directory is not part of this build.
- Focused tests are `node --disable-warning=ExperimentalWarning --test tests/signal-diagnostics.node.mjs tests/signal-preload.node.mjs`. Run `bun test` where practical and targeted files such as [lib/intercept.test.ts](../lib/intercept.test.ts) and [lib/watch-response-stream.test.ts](../lib/watch-response-stream.test.ts). The [native proxy harness](../tests/ios/README.md) covers proxy behavior, not device playback timing.

## Reproduce on Mac

From a clean Signal 4 build checkout with Xcode and CocoaPods, in Bash:

```bash
set -euo pipefail
node --disable-warning=ExperimentalWarning --test tests/signal-diagnostics.node.mjs tests/signal-preload.node.mjs
bun link
bun install --frozen-lockfile
bun bundle:es
bash scripts/prepare-ios-ytdlp.sh
bun expo prebuild -p ios --clean
xcodebuild -workspace ios/Signal.xcworkspace -scheme Signal -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""
stage=$(mktemp -d)
mkdir "$stage/Payload"
cp -R build/Build/Products/Release-iphoneos/Signal.app "$stage/Payload/"
cd "$stage"
plist=Payload/Signal.app/Info.plist
V=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")
B=$(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' "$plist")
ID=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")
test "$V" = 4.5 && test "$B" = 405 && test "$ID" = app.signal.noutube
file Payload/Signal.app/Signal | grep arm64
zip -qry "Signal-$V.ipa" Payload
unzip -tq "Signal-$V.ipa"
shasum -a 256 "Signal-$V.ipa"
```

For a 4.4 reproduction keep its source metadata, its tests and expected values 4.4 / 404. Use GitHub Actions [run log](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47457351643/job/145474061679) to inspect baseline build steps. The workflow has generic packaging checks; review the exact 4.5 version/build values in the output when shipping.

## Retrieve, validate and sideload

Use `gh run view RUN_ID --repo j9rd8472r4-source/orbit-ios --json headSha,status,conclusion,url` and match the release SHA. Find the named artifact, download to a fresh staging folder using `gh run download RUN_ID --repo j9rd8472r4-source/orbit-ios --name Signal-4.5-ipa --dir STAGING`, or use the artifact link in the run. The Actions download wraps the IPA in an outer ZIP. The inner IPA has its own SHA-256, distinct from the artifact digest.

For all prior release locations and hashes see [artifact manifest](EVIDENCE/ARTIFACTS.md). Validate ZIP CRC, `Payload/Signal.app/Info.plist` version/build/bundle identifier, ARM64 main executable and recorded SHA-256. Preserve 4.4 and 3.9 as rollback artifacts. After checking the unsigned inner IPA, open it in Sideloadly, select the intended iPhone and use the same Apple signing account and any same bundle settings as the current 4.x install. Leave bundle ID overrides unchanged unless the owner wants a separate install. Enter credentials only into the existing signing workflow. The effective installed app identity depends on that signing team/settings. With free provisioning, the earlier handover records that re-signing is needed on a short recurring window.

## Authorization and publication

The project owner granted standing authorization in this conversation for routine Signal development, creating branches/commits/releases, publishing intended Signal source, tests and attribution to the established public repo, running GitHub Actions and retrieving builds. This applies to future Signal releases including 4.5. Verify the connected account and branch before writing, use the existing credential stores, follow mandatory approvals/security controls, and keep private diagnostics, recordings, unrelated Orbit files, credentials and signing material out of public uploads. This handover itself is local and contains no authorizing token or signing secret.
