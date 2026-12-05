#!/usr/bin/env bash
set -euo pipefail

out="$1"
mode="${2:-local}"
mkdir -p "$out"
device=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
devices=json.load(sys.stdin)["devices"]
print(next(d["udid"] for runtime in reversed(sorted(devices)) if "iOS-" in runtime
           for d in devices[runtime] if d["name"].startswith("iPhone")))
')
app="$out/OrdinaryProbe.app"
mkdir -p "$app"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>OrdinaryProbe</string>
<key>CFBundleIdentifier</key><string>app.signal.ordinary-probe</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>UILaunchScreen</key><dict/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
cp tests/ios/ordinary-playback-page.js "$app/"
if [[ "$mode" == --public-web ]]; then
  cp "$out/"{pristine,signal50,signal51}.js "$app/"
fi
xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-ios16.4-simulator" \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" tests/ios/SignalOrdinaryProbe.swift -o "$app/OrdinaryProbe"
codesign --force --sign - "$app"
python3 tests/ios/signal-playback-server.py tests/ios/signal-probe-clip.mp4 >"$out/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
xcrun simctl boot "$device" || true
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
python3 -u -c 'import subprocess,sys
subprocess.run(["xcrun","simctl","launch","--console",sys.argv[1],"app.signal.ordinary-probe",sys.argv[2]], timeout=220, check=True)' \
  "$device" "$mode" | tee "$out/results.log"
grep -q ORDINARY_PROBE_DONE "$out/results.log"
