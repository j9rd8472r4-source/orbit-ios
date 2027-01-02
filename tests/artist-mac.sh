#!/bin/bash
# The artist pictures of the names given ("A, B, C"), made by the app's own code on a Mac (tests/artist-mac.swift).
set -e; T=$(mktemp -d); O=$T/out; mkdir -p "$O"
sed -e 's/^import UIKit/import AppKit/' -e 's/UIApplication\./NSApplication./g' Orbit/ArtistLoop.swift > "$T/ArtistLoop.swift"
xcrun coremlcompiler compile Models/SameFace.mlpackage "$T" >/dev/null
swiftc -O -swift-version 5 -parse-as-library "$T/ArtistLoop.swift" Orbit/ClipCheck.swift Orbit/ClipParts.swift Orbit/FaceMatch.swift Orbit/ArtistPhotos.swift tests/artist-mac.swift -o "$T/artists" 2>&1 | grep -E "error" || true
IFS=, read -ra N <<< "$1"; for i in "${!N[@]}"; do N[$i]=$(echo "${N[$i]}" | sed 's/^ *//;s/ *$//'); done
echo "=== LOG"; "$T/artists" "$O" "${N[@]}"
for f in "$O"/*.jpg; do [ -e "$f" ] || continue; echo "BEGIN $(basename "$f")"; base64 -i "$f" -b 3000; echo "END"; done
