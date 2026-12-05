# Signal 4.7 (build 407): what carries over from original Signal

Source: [commit 3662c65](https://github.com/j9rd8472r4-source/orbit-ios/commit/3662c65d0df23d234b698bc97806bc5f35479b5c) on `signal-4.0`, built on top of 4.6.

IPA: `Orbit/builds/SIGNALbuilds/Signal-4.7.ipa`, 45.7 MB, SHA-256 `68ce1a95be9455d42435e9c6abf38e59673af3b38b025411e50de0f9d8c9b007`, checked as 4.7 / 407 / app.signal.noutube ([run 47474768157](https://github.com/j9rd8472r4-source/orbit-ios/actions/runs/47474768157)).

**What I read:**
- `CHANGELOG.md`, which covers Signal 1.x through 3.x and Orbit iPhone.
- `docs/research`: the iOS playback latency research, the permitted playback research and the block reliability research.

**Why original Signal was fast:** it played videos in Apple's native player (AVPlayer) and looked up stream addresses itself, through `yt.js` and `local.js`. 4.x deliberately plays inside YouTube's mobile site, which is how it avoids independent stream extraction. Most of the original's tricks act on the stream address or on AVPlayer, so they do not carry over. Their *intent* largely does.

## Technique by technique

| Original Signal technique (changelog entry) | Status in 4.7 |
| --- | --- |
| Stream address fetched as soon as a finger lands on a card (1.42, Orbit 0.5) | **Carried over in a new form.** Touch-down on a video link now opens connections to recently used media hosts. Starting a whole spare page on touch-down was considered and left out. It would turn every unprepared tap into a handover of a page that has barely started loading, and no iPhone data yet shows whether that beats the site's in-page route. 4.6 exports flag these as `earlyHandovers`. |
| First streams of every list warmed, up to 4 warm-ups (1.11, 1.42) | **Already present** as 4.5/4.6 visible-thumbnail candidates (3 prepared at once). **New in 4.7:** the first offer on each page skips the 0.6 s dwell, so the top of Home starts preparing straight after the feed appears. |
| Second silent AVPlayer buffering the next item about 12 s ahead (Orbit 0.5) | **Already present** as the rotating spare views with ready handover. |
| Next Shorts' players warmed (Shorts) | Not carried over. Shorts routes are excluded from preparation by design (`plainWatchId`). |
| Stream addresses kept across relaunches, last played fetched at launch (Orbit 0.5) | **Carried over in a new form.** Media *hosts*, not addresses, are kept across launches, and connections to them open at launch. Keeping signed stream addresses would mean managing extracted streams, which is ruled out. |
| Connections to picture servers opened early (1.42) | Same idea, applied to media hosts (row above). 4.3's post-response hint is kept. |
| One shared visitor-id fetch, single-flight bootstrap (Orbit 0.9) | Not applicable. The YouTube site handles its own bootstrap in 4.x. |
| The chosen item always goes first, at most 2 background fetches (Orbit 0.9) | **Already present** in part. The watch page offers no new candidates until the selected video plays with 2 s buffered. Parked spares cannot be throttled further without changing YouTube's player. |
| AVPlayer `automaticallyWaitsToMinimizeStalling` off until first audio (Orbit 0.5) | **Not applicable.** The page's player decides this, and Signal does not control it. |
| HD from the first frame (1.42) | Not applicable. Quality is chosen by YouTube's player. |
| Home and account answers cached for 20 min (2.x) | Not a video-start technique. The site manages it, and WebKit's HTTP cache already keeps YouTube's scripts. |
| Quiet start, preview budgets, Retry-After and 5-minute backoff (2.x/3.x block reliability) | **Already present:** restriction backoff, a per-view budget and no preparation while the network is unknown. |
| Native fullscreen player from YouTube's HLS stream, PiP on swipe home (1.0) | **Ruled out.** It needs an extracted stream, and it is the only route to automatic PiP from an inline video (see the 4.6 report). |
| Lookups through a chosen YouTube client, the web-to-native locator relay | **Ruled out.** That is client impersonation and independent extraction. |

## What 4.7 changes

1. **Media hosts across launches.** Each successful player response records its media host. The last three hosts are kept in the page's storage and validated against `*.googlevideo.com` over https only. Signal opens a preconnect to them when the page loads and on touch-down on a video link, at most once every 20 s, and never in the background or with Save Data on. Nothing is downloaded.
2. **Immediate first candidate.** The first offer on each page skips the dwell. This helps the cold-start first tap.

## Results

- **[desktop]** The fixture was rerun on 4.7 with 6 trials per condition and 0 failed starts. Results match 4.6 within noise, so there is no regression:
  - ordinary in-page route: 643 ms fast profile, 4,633 ms slow profile
  - ready handover: 39 and 35 ms
  - partial handover at 75%: 240 and 1,259 ms
  - spare memory: 30.8 MiB for one ready view, 73.1 MiB for two
- **[desktop] Not measurable:** the preconnect gain. The fixture is local, with no DNS lookup or TLS handshake to save.
- **[estimate]** On the first video of a session, when its media host matches a remembered one, a warmed connection could save one DNS lookup and TLS handshake, typically 100 to 300 ms on mobile. When the host differs it saves nothing. The cost is up to three idle connections.
- **[estimate]** The immediate first offer gives the top Home video about 0.6 s more preparation before a cold-start tap.
- **[iPhone]** None yet.

## Honest limit

The ~9 s media-wait tail, the 4.6 hypothesis, is untouched by everything that carries over from original Signal. The original avoided it by fetching streams itself, which 4.x rules out. The Block-ads-off check from the 4.6 test plan is still the deciding measurement.
