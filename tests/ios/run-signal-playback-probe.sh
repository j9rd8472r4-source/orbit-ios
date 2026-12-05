#!/usr/bin/env bash
set -euo pipefail

out="${1:-/tmp/signal-playback-probe}"
mkdir -p "$out"
device=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
devices=json.load(sys.stdin)["devices"]
print(next(d["udid"] for runtime in reversed(sorted(devices)) if "iOS-" in runtime
           for d in devices[runtime] if d["name"].startswith("iPhone")))
')

app="$out/SignalPlaybackProbe.app"
mkdir -p "$app"
/usr/libexec/PlistBuddy -c 'Add CFBundleExecutable string SignalPlaybackProbe' "$app/Info.plist"
/usr/libexec/PlistBuddy -c 'Add CFBundleIdentifier string app.signal.playback-probe' "$app/Info.plist"
/usr/libexec/PlistBuddy -c 'Add CFBundlePackageType string APPL' "$app/Info.plist"
/usr/libexec/PlistBuddy -c 'Add CFBundleVersion string 1' "$app/Info.plist"
/usr/libexec/PlistBuddy -c 'Add UILaunchScreen dict' "$app/Info.plist"
/usr/libexec/PlistBuddy -c 'Add NSAppTransportSecurity dict' "$app/Info.plist"
/usr/libexec/PlistBuddy -c 'Add NSAppTransportSecurity:NSAllowsLocalNetworking bool true' "$app/Info.plist"
xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-ios16.4-simulator" \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" tests/ios/SignalPlaybackProbe.swift -o "$app/SignalPlaybackProbe"
codesign --force --sign - "$app"
ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=320x180:rate=30 -t 4 -c:v libx264 -movflags +faststart "$out/clip.mp4"
python3 tests/ios/signal-playback-server.py "$out/clip.mp4" >"$out/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
xcrun simctl boot "$device" || true
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
python3 -c 'import subprocess,sys
subprocess.run(["xcrun","simctl","launch","--console",sys.argv[1],"app.signal.playback-probe"], timeout=200, check=True)' \
  "$device" | tee "$out/results.log"
grep -q SIGNAL_PROBE_DONE "$out/results.log"
