#!/bin/sh
# Rebuilds Web/monolith.js from monolith/monolith-src.js with three.js r170 bundled (no CDN). Needs node.
# npm i --no-save three@0.170.0 esbuild@0.24 (in any folder), then: NODE_PATH=<that folder>/node_modules sh monolith/build.sh
cd "$(dirname "$0")/.." && npx esbuild monolith/monolith-src.js --bundle --minify --format=iife --target=safari15 --outfile=Web/monolith.js
