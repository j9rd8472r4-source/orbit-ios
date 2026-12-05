# Project background

## Signal 1.x–3.9

Signal originally used a custom UI hosted in WKWebView and an independent streaming path. It fetched browse and account data and separately resolved playable media. The native AVPlayer began playback directly after a usable media URL was available. The custom UI gave Signal control of navigation, caching, queueing, recommendations, and when it did playback work. The owner remembers the original build as substantially quicker to start videos. There is no matched numeric comparison against 4.4 on the same phone, network and clips in this handover.

Recurring streaming restrictions outweighed that speed. Historical reports describe repeated sign-in/bot prompts, HTTP 429s, playback availability varying by network, expiring stream links, and a history of request reductions, backoffs, and fallback to the official embed. Signed-in streaming in a historical experiment made starts fail across tested videos. For provenance use the archived [original decisions](EVIDENCE/CODEX_HANDOVER/DECISIONS.md) and the local read-only [legacy AI handoff](../../../AI_HANDOFF.md). Signal 3.9 build 117 (`app.signal.videos`) and its source remain a fallback. Keep the legacy source and archive unchanged.

## Why NouTube

Claude built the 4.0 foundation from upstream NouTube (`d623235eed0224f0221beec2a31ed722398abe75`). NouTube loads the real mobile YouTube site and lets its existing web player choose and buffer streams inside WKWebView. This retains the website's session/account behavior and upstream integration for filtering, background audio, Now Playing and PiP, with fewer app-owned playback components. Using the site's ordinary playback path was chosen to improve reliability. The historical experience with 3.x and the architectural change motivate the choice. Long-run comparative reliability in 4.x still needs device evidence. Codex implemented 4.1 through 4.4.

## Roadmap and state

| Original phase | Current position |
| --- | --- |
| 1. Compile and install a NouTube foundation | 4.0 compiled, archived and installed on the owner's iPhone |
| 2. Reliability, ads, speed, accounts, network stability | Instrumented in 4.1 and expanded through 4.4. Device validation and substantive performance goals remain open |
| 3. Visual redesign using the approved Dark Aerospace design | Deferred pending the playback work |
| 4. Restore useful 3.9 features | Pending; inventory the NouTube equivalents first |
| 5. Optimize responsiveness, battery, loading and resources | Playback performance moved ahead of UI work. 4.2 improved response-processing work. 4.3 instrumented first frame. 4.4 adds an optional one-candidate preparation experiment |
| 6. Refinement and repeatable upstream update process | Initial build and rollback procedure exists; integration maintenance and acceptance remain open |

## Product decisions and design references

- Keep the name **Signal**, the NouTube foundation, current web-player playback and **ad-free playback** as a release acceptance criterion. Keep account use, playback controls, queue behavior, PiP, background/lock-screen playback and Sideloadly compatibility intact. The old backend and its recommendation data do not need to be preserved.
- Signal 4 uses `app.signal.noutube`. Signal 3.9 uses `app.signal.videos`. Keep the existing 4.x identity and separate 3.9 rollback. Preserve NouTube's [AGPL-3.0 license](../LICENSE), attribution and complete corresponding public source. See [SIGNAL.md](../SIGNAL.md).
- Preserve the current request behavior. The existing upstream iOS user-agent configuration in [lib/useragent.ts](../lib/useragent.ts) is a compatibility choice already inherited from NouTube. Its historical workaround claim is documented in the original decisions. The requirements exclude new client impersonation, direct stream extraction and work around access checks. Preserve site-supported playback, honor rate limits and auth restrictions, and keep ordinary playback available.
- Approved design lives in [SIGNAL_Dark_Aerospace_Final.zip](../../../design/SIGNAL_Dark_Aerospace_Final.zip). Core tokens include signal yellow `#FFFF00`, header `#13101E`, background `#080808`, integrated navigation pills, the stripe/starfield header, and compact profile and playback treatments. [Original design reference index](EVIDENCE/CODEX_HANDOVER/DESIGN_REFERENCES.md) records the implementation references for the deferred design phase.
- Legacy source anchors for later parity review include [Orbit legacy iOS](../../../ios), [custom UI](../../../orbit-app/signal), and the [legacy changelog](../../../CHANGELOG.md). Dark Aerospace applies after playback review; the 4.5 design scope is playback performance.
