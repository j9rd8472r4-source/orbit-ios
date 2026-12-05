> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Signal 4.2 performance

## Findings and changes

| Area | Finding | 4.2 change |
| --- | --- | --- |
| Cold startup and WebKit | Native launch could rebuild the same WebKit user-script list as each React Native prop arrived. Initial URL setup and observation could both request the first page. Optional NouTube feed refresh could use network and JS time while YouTube loaded. | Batch script registration before navigation. Use a single initial iOS navigation path. Defer the optional feed refresh until shortly after the first page finishes, with a bounded fallback. Opening the feed still refreshes it directly. |
| Warm resume and navigation | WebKit already keeps the browsing view, cookies and cache alive. Closed Library and History surfaces still filtered their collections on navigation. The iOS shell also attempted an unsupported automatic yt-dlp update. | Preserve the existing WebView and normal request cache. Skip closed collection filtering and the unsupported update attempt. Clean up the app auth listener on unmount. |
| Home, search and playback | The page response filter allocated replacement arrays while walking every level, recomputed the same blocklist for each array item and converted WebKit's decoded JSON back to text and back again. | Filter decoded XHR data directly, normalize rules once per response, compact arrays in place and skip response preparation for unrelated fetches. Keep streaming get_watch and early ad filtering. |
| Scroll and DOM updates | Swift sent a scroll message every frame even with both scroll toolbar options off. Optional DOM observers stayed active when disabled. Player media was rechecked on unrelated DOM updates. | Emit only needed scroll transitions or deltas. Disconnect disabled observers, batch enabled dislike rendering, avoid redundant checks, and bound the optional dislike cache and retry rate. |
| Measurement | 4.1 could show media waits but gave limited visibility into browser/network and app filtering costs. | Add document first-byte/readiness, search/watch fetch, response filtering and foreground-frame measurements. Persist the producing build on each event to compare across upgrades. |

4.2 leaves the existing YouTube website, WebKit session, request identity, ad-free path and playback engine in place. Signal 3.9 remains a separate fallback.

## Measured

The Windows Bun benchmark uses 400 synthetic feed cards, compares equivalent output and takes 30 timed trials per version after five warmups. The 4.1 reference uses the identical upstream response-filter code at `d623235`.

| Test | 4.1 median | 4.2 median |
| --- | ---: | ---: |
| Home response with default filters | 9.82 ms | 7.09 ms |
| Home response with 21 blocklist rules | 83.64 ms | 7.39 ms |
| Home decoded XHR with 21 rules | 85.67 ms | 2.33 ms |
| Search response with default filters | 9.73 ms | 6.80 ms |
| Watch decoded XHR | 3.89 ms | 0.02 ms |

Run `bun tests/signal-performance.bench.ts` from the Signal checkout. These are filter CPU measurements and do not include the network, page rendering, UI startup or video buffering. The iPhone's absolute speed, memory use and remaining slowest stage are unmeasured.

The focused response, ad filtering, player, gesture, playlist, routing and feed notification suites passed 87 tests. All five diagnostic tests and all 121 Orbit tests passed. Local transpilation checked the content bundle and the changed React Native routes. The combined Bun run had 493 passes, 16 skips and three failures involving the browser-global test environment. The routing and feed notification suites passed when run separately.

The authorised 4.2 source was published as `41d7c18413cd1161cf376070cc1efbfd1bf03c45`. The [Mac build](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47433067534) compiled and packaged build 402. The extracted `builds/SIGNALbuilds/Signal-4.2.ipa` passed the artifact digest, ZIP integrity, Info.plist and iOS arm64 checks. Its SHA-256 is `a10630bc50817c04d59286b174b19516e0d7798f786a7104d224e95dd51caa41`.

## Remaining limit and short device check

The embedded YouTube page still owns its response time, JavaScript, layout, stream startup and buffering. WebKit still pays process startup and routing costs. The new timing separates first-byte delays from later processing rather than treating the entire wait as app overhead. Larger gains depend on which stage dominates on the iPhone. Switching players or extracting streams would change the agreed architecture.

Use one session of up to 30 minutes. On the same connection and account, make two or three cold launches, resume once from the background, perform one search, scroll Home, and play several usual videos. Try a return to playback after briefly locking the phone. If there is time, switch Wi-Fi to cellular once during playback. Then use **Settings → Export diagnostics**. Same-device 4.1 events retained across a normal 4.2 update appear as build 401 where available. No multi-day run or manual stopwatch is needed.

