#!/bin/bash
# DesignStore.swift against lists signed by tools/sputnik. Needs Swift and, on Linux, a copy of github.com/apple/swift-crypto in $CRYPTO.
set -e; here=$(cd "$(dirname "$0")" && pwd); w=${W:-$(mktemp -d)}; mkdir -p "$w/Sources/t" "$w/data"
cp "$here/../../Sputnik/DesignStore.swift" "$w/Sources/t/"; cp "$here/store.swift" "$w/Sources/t/main.swift"
[ -e "$w/Package.swift" ] || cat > "$w/Package.swift" <<P
// swift-tools-version:5.8
import PackageDescription
let package = Package(name: "t", dependencies: [.package(path: "$CRYPTO")], targets: [.executableTarget(name: "t", dependencies: [.product(name: "Crypto", package: "swift-crypto")])])
P
key=$(node "$here/make.mjs" "$w/data"); cd "$w"; swift build 2>&1 | grep -E "error|warning: var|Compiling t|Complete" || true; "$(swift build --show-bin-path)/t" "$w/data" "$key"
