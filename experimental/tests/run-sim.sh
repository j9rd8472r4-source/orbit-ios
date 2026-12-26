#!/usr/bin/env bash
# The layer over a stand-in for YouTube's app, in an iPhone simulator. Prints each check, and small pictures into the log.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; W="$(mktemp -d)"; ID=app.signal.experimental.test
bash "$HERE/../layer/build.sh" iphonesimulator "$W/out"
APP="$W/Fake.app"; mkdir -p "$APP/Frameworks"
xcrun -sdk iphonesimulator clang -target "$(uname -m)-apple-ios17.0-simulator" -fobjc-arc -ObjC "$HERE/FakeYouTube.m" "$W/out/SignalLayer.dylib" \
  -framework UIKit -framework WebKit -framework Foundation -framework CoreGraphics -framework QuartzCore -rpath @executable_path/Frameworks -o "$APP/YouTube"
cp "$W/out/SignalLayer.dylib" "$APP/Frameworks/"; cp -R "$W/out/SignalLayer.bundle" "$APP/"
cat > "$APP/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$ID</string><key>CFBundleExecutable</key><string>YouTube</string><key>CFBundleName</key><string>Fake</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>CFBundleVersion</key><string>1</string><key>MinimumOSVersion</key><string>17.0</string><key>UILaunchScreen</key><dict/><key>LSRequiresIPhoneOS</key><true/>
<key>UIDeviceFamily</key><array><integer>1</integer></array>
<key>UISupportedInterfaceOrientations</key><array><string>UIInterfaceOrientationPortrait</string><string>UIInterfaceOrientationLandscapeLeft</string><string>UIInterfaceOrientationLandscapeRight</string></array>
<key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/><key>UISceneConfigurations</key><dict><key>UIWindowSceneSessionRoleApplication</key><array><dict>
<key>UISceneConfigurationName</key><string>Default</string><key>UISceneDelegateClassName</key><string>YTSceneDelegate</string></dict></array></dict></dict>
</dict></plist>
P
codesign -f -s - "$APP/Frameworks/SignalLayer.dylib"; codesign -f -s - "$APP"
cat > "$W/pick.py" <<'P'
import json, sys
found = []
for system, phones in json.load(sys.stdin)["devices"].items():
    if "iOS-" not in system: continue
    version = [int(n) for n in system.split("iOS-")[1].split("-")]
    found += [(version, p["name"].endswith("Pro"), p["name"], p["udid"]) for p in phones if p["name"].startswith("iPhone")]
best = max(found)
print(best, file=sys.stderr); print(best[3])
P
DEV="$(xcrun simctl list devices available -j | python3 "$W/pick.py")"
xcrun simctl boot "$DEV" || true
xcrun simctl bootstatus "$DEV" -b >/dev/null
xcrun simctl install "$DEV" "$APP"
PID="$(xcrun simctl launch "$DEV" "$ID" | awk '{print $NF}')"
R="$(xcrun simctl get_app_container "$DEV" "$ID" data)/tmp/result.txt"; seen=" "; stuck=0
for _ in $(seq 1 1200); do
  sleep 0.25
  if [ $stuck -lt 1 ] && [ -f "${R%result.txt}stuck" ]; then stuck=1; sample "$PID" 2 -f "$W/stuck.txt" >/dev/null 2>&1 || true; fi
  [ -f "$R" ] || continue
  for s in $(sed -n 's/^SHOT //p' "$R"); do
    case "$seen" in *" $s "*) ;; *) seen="$seen$s "; sleep 0.4; xcrun simctl io "$DEV" screenshot --type=png "$W/$s.png" >/dev/null 2>&1 || true; touch "$(dirname "$R")/taken-$s";; esac
  done
  if grep -q '^DONE' "$R"; then break; fi
done
echo "---- checks"; cat "$R" || true
if [ -f "$W/stuck.txt" ]; then echo "---- stuck in"; grep -m1 -A60 "Call graph" "$W/stuck.txt" | cut -c1-190; fi
echo "---- what the stand-in saw"; xcrun simctl spawn "$DEV" log show --last 15m --style compact --predicate 'process == "YouTube" AND (eventMessage CONTAINS "FAKE" OR eventMessage CONTAINS "xception" OR eventMessage CONTAINS "Signal:")' | tail -80 || true
for p in "$W"/*.png; do
  [ -f "$p" ] || continue
  n="$(basename "${p%.png}").jpg"
  sips -s format jpeg -s formatOptions 60 --resampleWidth 390 "$p" --out "$W/$n" >/dev/null
  echo "BEGIN $n"; base64 -i "$W/$n" | fold -w 4000; echo; echo END
done
grep -q '^DONE all passed' "$R"
