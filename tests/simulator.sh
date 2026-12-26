#!/bin/bash
# Runs Orbit in an iPhone simulator on a cloud Mac (Orbit/PhoneTest.swift does the steps) and prints what it wrote and the pictures,
# as text between BEGIN and END lines, because the log is all that can be read from outside.
N=${1:-Orbit}; T=1; [ "$N" = Sides ] && N=Orbit && T=sides   # Sides: Magneto's switch between Orbit, Signal and Splashdown
[ "$N" = Sputnik ] && ID=app.orbit.sputnik || ID=app.orbit.test; APP=build/Build/Products/Debug-iphonesimulator/$N.app
xcrun simctl list runtimes | grep iOS
DEV=$(xcrun simctl list devices available | grep -E "iPhone (17|16) Pro \(" | tail -1 | grep -oE "[0-9A-F-]{36}")
xcrun simctl boot "$DEV"; xcrun simctl bootstatus "$DEV" -b >/dev/null
xcrun simctl install "$DEV" "$APP" || exit 1
D=$(xcrun simctl get_app_container "$DEV" $ID data)/Documents; mkdir -p "$D/want" /tmp/shots; cp /tmp/ear-test.wav "$D/"
SIMCTL_CHILD_ORBIT_TEST=$T xcrun simctl launch "$DEV" $ID
for i in $(seq 1 1800); do
  for f in "$D"/want/*; do
    [ -e "$f" ] || continue; n=$(basename "$f")
    if [ "$n" = BACK ]; then xcrun simctl launch "$DEV" $ID; else xcrun simctl io "$DEV" screenshot "/tmp/shots/$n.png" >/dev/null 2>&1; fi
    unlink "$f"
  done
  grep -q " DONE" "$D/test/log.txt" 2>/dev/null && break
  if [ $((i % 40)) = 0 ] && ! xcrun simctl spawn "$DEV" launchctl list | grep -q "$ID"; then echo "THE APP IS GONE"; ls ~/Library/Logs/DiagnosticReports | tail; head -c 6000 ~/Library/Logs/DiagnosticReports/$N*.ips; break; fi
  sleep 0.5
done
echo "=== LOG"; cat "$D/test/log.txt"
[ "$N$T" = Orbit1 ] && node tests/ear-native.js check /tmp/ear-test "$D/test/ear.bin"
for f in /tmp/shots/*.png; do sips -Z 900 -s format jpeg -s formatOptions 60 "$f" --out "${f%.png}.jpg" >/dev/null; done
for f in /tmp/shots/*.jpg "$D"/test/*.jpg; do [ -e "$f" ] || continue; echo "BEGIN $(basename "$f")"; base64 -i "$f" -b 3000; echo "END"; done
