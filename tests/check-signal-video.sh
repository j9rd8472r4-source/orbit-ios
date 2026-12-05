#!/usr/bin/env bash
set -euo pipefail
app=$1
device=$2
xcrun simctl install "$device" "$app"
test_dir="$(xcrun simctl get_app_container "$device" app.signal.videos data)/Documents"
mkdir -p "$test_dir"
cp tests/signal-render-colors.mp4 "$test_dir/fixture.mp4"
cat > "$test_dir/signal-render-fixture.html" <<'EOF'
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { background: #111; margin: 0; }
  #movie_player { margin: 100px 0 0 86px; width: 720px; height: 405px; }
  video { display: block; width: 100%; height: 100%; }
</style>
<div id="movie_player"><video src="fixture.mp4" playsinline autoplay loop controls></video></div>
EOF
SIMCTL_CHILD_SIGNAL_RENDER_FIXTURE="$test_dir/signal-render-fixture.html" \
  xcrun simctl launch "$device" app.signal.videos
swiftc tests/check-signal-pixels.swift -o "$RUNNER_TEMP/check-signal-pixels"
shot="$RUNNER_TEMP/signal-video.png"
for attempt in $(seq 1 12); do
  xcrun simctl io "$device" screenshot "$shot"
  if "$RUNNER_TEMP/check-signal-pixels" "$shot"; then exit 0; fi
  sleep 2
done
echo "Expected the two visible video colors inside Signal's watch surface."
exit 1
