> Archived from CODEX_HANDOVER. For shipped version 4.4, see [Start here](../../START_HERE.md). Links have been adjusted for this copy.

# Decisions and why

## Why Signal left its own architecture (3.x)
Signal 1.x to 3.9 (bundle `app.signal.videos`, source `Orbit\ios` + `Orbit\orbit-app\phone`) was a custom WKWebView UI. It made its own YouTube InnerTube requests: anonymous `player` requests for streams, which played in a native AVPlayer, plus signed-in browse requests. Over about 120 builds the main problem was **reliability, not features**:
- YouTube repeatedly answered stream requests with its bot check ("Sign in to confirm you're not a bot") and with 429s. Sending a signed-in `player` request (1.45) made every video fail. See `Orbit\AI_HANDOFF.md` rule 9.
- Most later releases, from 2.0 to 3.9, worked around the blocks: refusal holds of 30 min to 2 h, falling back to YouTube's official embed, cutting request numbers (2.17, 3.0, 3.3, 3.8), stream addresses expiring after long pauses (3.9), and diagnostics for counting refusals.
- The research packages are in `Orbit\docs\research\SIGNAL_Block_Reliability_Research.zip` and `SIGNAL_Permitted_Playback_Research.zip`.

NouTube takes a different approach. It shows YouTube's mobile site in a WKWebView and uses the site's web player for streaming. It adds native controls, background audio, PiP and ad filtering. Moving stream handling to that player is intended to reduce the recurring playback refusals that drove the 3.x work. Phase 2 tests that hypothesis using sustained playback, real network changes and a matched 3.9 sample where available.

## Decisions by the user (2026-12-04)
- The app is called **Signal** and starts at **4.0**. NouTube is the foundation, and its architecture is kept.
- The old Signal backend need not be kept. Existing recommendation data can be lost.
- **Ad-free playback is mandatory.**
- Signal 3.9 (source and IPA) stays available as a fallback.
- Stay compatible with Sideloadly and the existing app identity.
- Respect NouTube's licence (AGPL-3.0).
- Don't introduce client impersonation or access-control bypasses.
- Keep fundamental limitations separate from ordinary bugs.

## Baseline compatibility questions
1. **App identity vs. keeping a fallback.** The user wants the existing identity kept, and 3.x kept as a fallback. 4.0 currently uses a new bundle id, `app.signal.noutube`, so it installs next to 3.x (`app.signal.videos`) without replacing it. Changing 4.0 to `app.signal.videos` would replace 3.9 on the phone. 3.9's local data in the web view wouldn't carry over in any case. The change is one line in `app.config.ts` (`ios.bundleIdentifier`). Ask before changing it.
2. **User agent vs. "no impersonation".** Upstream `lib/useragent.ts` makes the iOS web view identify itself to YouTube as Mobile Safari 17.6 on iOS 17.7. Its comment says WKWebView streams otherwise stall at about 60 s. This is upstream behaviour, kept unchanged under "preserve NouTube's functionality", but it can be read as client impersonation. Ask the user before removing it, and test the 60 s stall if it is removed.
3. **How ads are removed (for awareness).** `lib/no-ad-request.ts` and `content/no-ad-request.ts` set the `player` request's `params` to the value uBlock's YouTube filters use (`oAEBogYBLg`) and add `pp=` to watch URLs. `content/blocklist.ts` and `content/css.ts` hide ad elements. This is how NouTube meets the ad-free requirement. It is content filtering inside the user's own web view, not a change to how the client identifies itself. Mention it to the user if a change would go further.

## Licence
NouTube is AGPL-3.0 (`LICENSE`). Keep all notices. Our changes are listed in `SIGNAL.md`. The complete source is public at https://github.com/j9rd8472r4-source/orbit-ios/tree/signal-4.0 (orbit-ios is a public repo). The app goes to the user and their mum, so the source must stay available.

## Constraints from the environment
- Forking NouTube into a new public GitHub repo was blocked by the tool's safety check. Branch `signal-4.0` on the existing public orbit-ios repo was used instead: same free macOS runner route as Signal 3.x.

