#!/usr/bin/env bash
# Builds SignalLayer.dylib and SignalLayer.bundle on a Mac.   build.sh <iphoneos|iphonesimulator> <new folder>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."; SDK="$1"; OUT="$2"; WORK="$(mktemp -d)"
mkdir "$OUT"   # must be new, so nothing old gets mixed in
if [ "$SDK" = iphoneos ]; then TARGET=arm64-apple-ios17.0; else TARGET="$(uname -m)-apple-ios17.0-simulator"; fi
VERSION="$(cat "$HERE/../VERSION")"
xcrun -sdk "$SDK" clang -target "$TARGET" -fobjc-arc -O2 -Wall -Wextra -Werror -c "$HERE/Engine.m" -o "$WORK/Engine.o"
xcrun -sdk "$SDK" swiftc -target "$TARGET" -O -swift-version 5 -D SIGNAL -module-name SignalLayer -emit-library \
  -import-objc-header "$HERE/Engine.h" "$HERE"/*.swift "$ROOT/Orbit/GoogleSignIn.swift" "$ROOT/Orbit/Backend.swift" "$ROOT/Orbit/Models.swift" "$WORK/Engine.o" \
  -framework AVKit -Xlinker -install_name -Xlinker @rpath/SignalLayer.dylib -o "$WORK/SignalLayer.dylib"
cp "$WORK/SignalLayer.dylib" "$OUT/"
B="$OUT/SignalLayer.bundle"; mkdir "$B"
node "$HERE/../web/build.js" "$B/Web"
cp "$HERE/../NOTICES.txt" "$B/"
plutil -create xml1 "$B/Info.plist"
for kv in "CFBundleIdentifier app.signal.experimental.layer" "CFBundleName SignalLayer" "CFBundlePackageType BNDL" "CFBundleShortVersionString ${VERSION% *}" "CFBundleVersion ${VERSION#* }"; do
  plutil -insert "${kv%% *}" -string "${kv#* }" "$B/Info.plist"; done
ls -l "$OUT"
