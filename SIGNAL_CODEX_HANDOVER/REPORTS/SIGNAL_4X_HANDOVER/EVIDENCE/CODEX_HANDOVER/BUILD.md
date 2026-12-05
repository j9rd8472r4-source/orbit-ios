> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Build, package, install, and update

## Existing baseline

The installed baseline came from commit `a2e2cf7a70c6d328555bf0acfca9a8c72d5c29db` on `signal-4.0`. The GitHub-hosted `macos-26` build job succeeded in 22m43s. Its logs record the runner and build steps. The local IPA records `DTXcode=2660`, `DTXcodeBuild=17F113` and `DTSDKName=iphoneos26.5`. The runner selects the newest installed Xcode, so these values describe the baseline and may differ on a future run. No local Mac or SSH build host is configured in this handover.

- [Build run 47303008078](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47303008078)
- [Build job and logs](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47303008078/job/144938962433)
- [Signal-4.0-ipa artifact](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47303008078/artifacts/15827560445)

For Phase 2 measurements use the [4.1 build 401 artifact](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47314256031/artifacts/15832365637). The installed 4.0 baseline can still be used for comparison. Every push to `signal-4.0` triggers the workflow, including docs-only pushes.

## Run the cloud build when a new IPA is needed

On 5 December 2026 the project owner granted standing authorisation for routine Signal development and releases, including publishing Signal source, tests and attribution to the established public `j9rd8472r4-source/orbit-ios` build repository, triggering Mac builds and retrieving artifacts. Keep credentials, private diagnostics, personal information and unrelated files out of public uploads. Follow any mandatory platform approval and ask the owner only when required or when work falls outside this scope.

The source of truth is [signal-ios.yml](../../../.github/workflows/signal-ios.yml). Push the intended build commit to `origin/signal-4.0`, or dispatch the workflow against that branch when available in GitHub Actions. The workflow file lives on this branch. Manual dispatch can be unavailable when the workflow is absent from the repository's default branch. The original branch push is the verified trigger.

```powershell
gh auth status -h github.com
gh workflow run signal-ios.yml -R j9rd8472r4-source/orbit-ios --ref signal-4.0
gh run list -R j9rd8472r4-source/orbit-ios --workflow signal-ios.yml --branch signal-4.0 --limit 5
gh run view RUN_ID -R j9rd8472r4-source/orbit-ios --json headSha,status,conclusion,url
gh run watch RUN_ID -R j9rd8472r4-source/orbit-ios --exit-status
```

Use the run whose `headSha` matches the intended commit. Replace `RUN_ID` with its numeric ID. For build diagnostics, use the job link or `gh run view RUN_ID -R j9rd8472r4-source/orbit-ios --log-failed`. The workflow keeps the final 200 lines of xcodebuild output and fails on a nonzero xcodebuild exit.

## Reproduce on a fresh Mac checkout

| Layer | Baseline dependency or setting |
| --- | --- |
| JavaScript | Node 22 in CI, Bun with the frozen lockfile, Expo SDK 58, React Native 0.88.1 and React 19.3 |
| iOS native build | GitHub-hosted macos-26, Xcode 26.6 for the baseline, CocoaPods via Expo prebuild, Release device target |
| Web content | bun bundle:es builds content/main.ts to assets/scripts/main.bjs before prebuild |
| Download runtime | BeeWare Python 3.13 support b18 plus pinned yt-dlp and certifi, prepared before prebuild and embedded by a build phase |
| Signing | CI creates an unsigned device IPA. Sideloadly signs it at installation. |

Use Bash from the Signal 4.0 repository root, at the commit you want to build. The CI actions provision Node 22 and Bun. A local Mac also needs Xcode and CocoaPods. `bun.lock` and `bunfig.toml` define the JS dependency resolution and hoisted linker. Use the workflow's Xcode selection on the hosted runner, or select the desired installed Xcode on a local Mac.

```bash
set -eo pipefail
xcodebuild -version
bun link
bun install --frozen-lockfile
bun bundle:es
bash scripts/prepare-ios-ytdlp.sh
bun expo prebuild -p ios --clean
xcodebuild -workspace ios/Signal.xcworkspace -scheme Signal -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""
mkdir Payload
cp -R build/Build/Products/Release-iphoneos/Signal.app Payload/
version=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' Payload/Signal.app/Info.plist)
zip -qry "Signal-$version.ipa" Payload
```

Use a fresh packaging directory so an old `Payload` or IPA cannot be reused accidentally. The artifact name is `Signal-<version>-ipa`. The script generates `assets/scripts/main.bjs` from `content/main.ts` and the Expo prebuild generates `ios/` and runs pod install. `scripts/prepare-ios-ytdlp.sh` fetches SHA-256-verified BeeWare Python 3.13 iOS support b18, yt-dlp 2026.10.26 and certifi 2026.10.23 into the ignored native module vendor directory. `scripts/embed-ios-ytdlp.sh` embeds that runtime in the app.

The first cloud compilation succeeded. The existing upstream `plugins/withIosPlugin.ts` raises pod deployment targets to at least iOS 15.1 to prevent Xcode archive errors with older pod targets, removes the push entitlement for local feed notifications, and adds the yt-dlp embed phase. The 4.0 IPA's actual minimum OS is iOS 16.4. The Signal changes removed the upstream Apple team setting and unused package version imports before the build. Neither generate signing assets nor hand-edit `ios/` for this workflow.

## Retrieve and install

The existing file is `C:\Projects\SoftwareProjects\Orbit\builds\SIGNALbuilds\Signal-4.0.ipa`. If it needs to be recovered, download into a fresh staging folder.

```powershell
$signalStage = Join-Path ([System.IO.Path]::GetTempPath()) ("signal-ipa-" + [guid]::NewGuid())
gh run download 47303008078 -R j9rd8472r4-source/orbit-ios -n Signal-4.0-ipa -D $signalStage
Get-FileHash (Join-Path $signalStage 'Signal-4.0.ipa') -Algorithm SHA256
```

Check the archive hash against [STATUS.md](STATUS.md) for the known baseline. Inspect the embedded plist with this command from a folder containing the IPA.

```powershell
python -c "import plistlib,zipfile; z=zipfile.ZipFile('Signal-4.0.ipa'); p=plistlib.loads(z.read('Payload/Signal.app/Info.plist')); print({k:p[k] for k in ('CFBundleDisplayName','CFBundleIdentifier','CFBundleShortVersionString','CFBundleVersion','MinimumOSVersion')})"
```

For a subsequent release, check the intended version, build number and bundle ID before placing the IPA next to the existing builds under `builds\SIGNALbuilds\`. Keep an earlier IPA under its own filename. In Sideloadly, select the iPhone, load the IPA, use the same Apple ID and bundle-ID settings used for the baseline, and start the install. The user enters account credentials directly into Sideloadly. Record any bundle-ID override used by Sideloadly before assuming an install will update the same home-screen app.

## Version, identity, and credentials

- `app.config.ts` is the Expo configuration for this fork. The displayed name is Signal, `ios.version` is `4.0`, `ios.buildNumber` is `400`, and the source bundle ID is `app.signal.noutube`. Use the iOS fields for future Signal versions and increment the build number for every distributed IPA. The top-level package version and Expo slug belong to the upstream workspace.
- The cloud IPA is packaged unsigned with no embedded provisioning profile. Sideloadly handles signing for the phone. With free provisioning, plan for the seven-day signing window. The effective installed identity depends on the signing team and any Sideloadly bundle-ID override.
- GitHub uses the existing `gh` sign-in for `j9rd8472r4-source`. On this session `gh auth status` found an invalid active login. Public repository and run metadata were reachable. For authenticated build operations, restore the login via `gh auth login -h github.com` in the user's session. The iOS workflow references no repository secrets.
- Apple account credentials, signing assets, YouTube sessions, and cookies belong in their original credential stores. Keep them out of source, shell output and shared logs.

## Tests and upstream maintenance

- For the Signal 4.0 checkout, use `bun link`, `bun install --frozen-lockfile`, and `bun test`. The source contains 74 tracked `*.test.ts` files. Bun was unavailable in this Windows session. The upstream test workflow covers pushes to `main` and PRs. The Signal IPA workflow compiles and packages, with no test step.
- [tests/ios/README.md](../../../tests/ios/README.md) has the macOS native proxy test and simulator instructions. It covers proxy behavior. Playback, sign-in, ads and handoffs need the iPhone test matrix.
- To update after Phase 2, run `git fetch upstream` from the Signal checkout, create a disposable integration branch, and merge the selected upstream revision there. Inspect the delta, recheck the iOS config and workflow, then run tests and repeat the physical-device checks before promoting it. Record the upstream revision and changes in [SIGNAL.md](../../../SIGNAL.md) and bump the build number for a new IPA. `upstream` and `pristine` are read-only references for Signal work. Publish corresponding source with any distributed build.
- For rollback, use the archived Signal 4.0 baseline or `Signal-3.9.ipa` through Sideloadly. If reverting source changes later, use a new revert commit and a new build number. The baseline source is `a2e2cf7`. Preserve the 3.9 IPA and source, especially if a future build reuses the 3.x bundle ID.

