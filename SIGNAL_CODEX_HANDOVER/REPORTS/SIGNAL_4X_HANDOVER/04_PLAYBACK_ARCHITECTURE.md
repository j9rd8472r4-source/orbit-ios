# Signal 4.4 playback architecture

Read the [published 4.4 tree](https://github.com/j9rd8472r4-source/orbit-ios/tree/a4bf7fc3ce7c6e6e9c5a3dfe5d14722f538d87cd) as authoritative. Local relative links identify the files; [build and deployment](06_BUILD_AND_DEPLOYMENT.md) explains three local source divergences.

## Ordinary selection to playback

```mermaid
sequenceDiagram
    participant U as User
    participant A as Signal shell and script
    participant Y as YouTube mobile site
    participant W as WKWebView media
    U->>A: Tap eligible video link
    A->>A: Record pointer time and selection
    A->>Y: Existing web router or native watch navigation
    Y-->>A: Watch and player responses
    A-->>Y: Deliver filtered player data early
    Y->>W: Configure media and begin buffering
    W-->>A: Media stages and first compositor frame
    A->>A: Sanitize and retain trace for export
```

| Stage | Current files and entry points |
| --- | --- |
| App shell and assets | [app/index.tsx](../app/index.tsx) starts the shared bundled-content asset read; [app/_layout.tsx](../app/_layout.tsx) and [MainPage.tsx](../components/page/MainPage.tsx) provide Expo/RN shell and deferred optional feed work. Build creates `assets/scripts/main.bjs` from [content/main.ts](../content/main.ts) |
| Initial or app-driven navigation | [MainPageContent.tsx](../components/page/MainPageContent.tsx) sets the browse view, calls native `loadInitialUrl(watchLoadUrl(initialUrl))` and observes `ui$.url` for later native loads. [states/ui.ts](../states/ui.ts) and [lib/page.ts](../lib/page.ts) distinguish requested and observed page state. [watch-load-url.ts](../lib/watch-load-url.ts) preserves the existing watch-URL handling |
| Web tap and router | [content/main.ts](../content/main.ts) installs spare interception before ordinary tracing, then existing request, history and player integrations. [signal-video-startup.ts](../content/signal-video-startup.ts) `installSignalVideoStartup` records trusted pointer/click time, supports same-origin document handoff through session storage, and follows matching video ID. [content/watch-nav.ts](../content/watch-nav.ts) instruments history changes through `noteSignalWatchNavigation` |
| Requests and response delivery | [content/intercept.ts](../content/intercept.ts) `intercept` wraps fetch and XHR at document start for known endpoints. [lib/intercept.ts](../lib/intercept.ts) applies the existing JSON, blocklist and ad filters. [watch-response-stream.ts](../lib/watch-response-stream.ts) `transformWatchResponseStream` passes each complete transformed line forward on demand. A player entry and later watch-next entry in one chunk are consumed independently |
| Player and optional work | The page owns source selection, quality adaptation, buffering and decode. [content/player.ts](../content/player.ts) `handleMutations`, `handleVideoPlayer` and its state/progress handlers wire app controls, history, artwork and SponsorBlock; `afterSignalStartup` defers secondary work on iOS. The 1.2 s cap is for deferred tasks, not a startup gate |
| First frame and outcome | `noteSignalPlayerResponse` and `installSignalVideoStartup` timestamp matched response and media stages. A matching non-ad video with `requestVideoFrameCallback` records expected display time; advancing media adds the continuity mark. `onNativeMessage` in MainPageContent and [signal-diagnostics.ts](../lib/signal-diagnostics.ts) store the sanitized trace |

## WebKit lifecycle, sessions and cache

- [NouTubeView.swift](../modules/nou-tube-view/ios/NouTubeView.swift) constructs each WKWebView; the Swift bridge in [NouTubeViewModule.swift](../modules/nou-tube-view/ios/NouTubeViewModule.swift) exposes properties and methods. Views use the default `WKWebsiteDataStore` and shared `WKProcessPool`; they retain their own page, media element, native lifecycle and session storage. Sharing a process pool/store is not proof that both views share one WebContent process, a connection, cookies in every account flow, or a prepared media buffer. Normal WebKit HTTP/cache behavior remains in effect.
- `setScriptOnStart`, `setUserScriptsOnStart`, `refreshUserScriptsIfNeeded` and `loadUrl` attach the bridge, app settings and content scripts before navigation. `loadInitialUrl` starts the coarse `NWPathMonitor`; native navigation delegates report commits/errors/finishes/HTTP status/process termination. `loadUrl` applies native proxy validation; existing user-agent resolution is in [lib/useragent.ts](../lib/useragent.ts).
- Ordinary in-page routing reuses the currently mounted page where the site chooses that path. The experimental spare creates a separate watch document with current settings, UA and normal browser storage; the player/buffer are reused only when that exact view is promoted. There is no app-managed media segment cache, independent stream resolver, or player pool in 4.4. History, settings, queue and other app state use the inherited state stores. YouTube auth is website state; optional NouTube account sync is separate.
- [NouNowPlaying.swift](../modules/nou-tube-view/ios/NouNowPlaying.swift) and native media handlers own lock-screen/audio interactions. [lib/split-view.ts](../lib/split-view.ts) `warmPlayerWebview` and `loadIntoPlayer` describe the upstream Android Home-shell standby design. That path is Android-only here. The iOS spare below is a separate experiment. The embedded [yt-dlp build preparation](../scripts/prepare-ios-ytdlp.sh) serves downloads, not the foreground video startup path.

## 4.4 iOS preparation and promotion

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Preparing: Eligible offer
    Preparing --> Ready: Matching paused video buffers
    Preparing --> Idle: Cancel, timeout, budget or restriction
    Ready --> Active: Matching tap promotes spare
    Ready --> Idle: Expiry, cancellation or other native route
    Active --> Idle: Back to feed, native reroute or fallback
```

**Candidate.** [signal-preload.ts](../content/signal-preload.ts) `installSignalPreload` polls every 1.5 s. It samples links at one-third viewport width and 45%, 65% and 82% height on mobile Home/search/watch, rather than ranking all links. The same candidate must dwell for at least 1.5 s; offer messages are limited to one per 5 s. On watch it requires a playing, ready video with ≥4 seconds buffered ahead. [MainPageContent.tsx](../components/page/MainPageContent.tsx) can provide the next explicit queue bookmark on a watch offer. [signal-preload-policy.ts](../lib/signal-preload-policy.ts) `plainWatchId` restricts offers/matches to simple HTTPS mobile `/watch` links and an 11-character ID; playlists, seek offsets, Shorts/Live routes and arbitrary query parameters are excluded. The released web matching path accepts the existing player parameter where needed.

**Preparation.** [useSignalPreload.ts](../lib/hooks/useSignalPreload.ts) `handleBrowse` validates eligibility, creates a token for one candidate and sets phase `preparing`. MainPageContent mounts a second native view at zero opacity, no pointer interaction, and loads its ordinary watch URL. `installSpare` in the injected script sets `SignalParked`, asks the media element for `preload='auto'` and rejects hidden script-driven play while preserving the original method for promotion. Stray `play` is paused. Native notifications, app history, progress and optional player setup are gated until selection. It polls every 250 ms; readiness requires a matching ID and non-ad player, paused element, `readyState >= 2`, and ≥0.75 s in a buffered range covering the playhead. A ready state is evidence of buffered browser media; the ready flag can outlive that buffer, so promotion rechecks it.

**Promotion.** The primary capture listener consumes only a trusted tap on the exact armed ID before expiry, sends the original pointer time, and otherwise leaves the site's ordinary path. `navigate` also checks exact ready matches for native routes. The hook checks it again, pauses active browse media, and sets `active`. MainPageContent exposes the same WKWebView, makes it the active browse bridge, disables further preload offers there, claims media-session ownership and calls `activate`. `SignalPromote` restores real play, rechecks matching media and buffer and registers the compositor callback. The active view can continue normal navigation, but the single slot is occupied until dismissal/native routing/fallback. It is not a rotating pool. A later full navigation in the promoted view receives a normal script role in the shipped commit.

**Fallback.** Missing/expired/mismatched unarmed choices use the ordinary router. A stale intercepted choice, eviction at promotion, rejected play or no first-frame/proxy signal within 2.5 s falls back through the original browse view. `fallback` seeds `SignalBeginFallback` before navigation so the ordinary trace can retain the initial tap. The native `loadUrl` recovery path still plays if JS navigation rejects, but may lose the original JS trace. `close` clears the ready marker/timers and the view is unmounted; cleanup restores the original browse bridge and media owner.

## Limits and cancellation

| Control | Shipped behavior and rationale |
| --- | --- |
| Setting and network | Off by default, iOS only, foreground and reported Wi-Fi only. No preparation while network classification is unknown. The preference is in [states/settings.ts](../states/settings.ts) and [SettingsTree.tsx](../components/modal/SettingsTree.tsx) |
| Capacity and pacing | One candidate; 14 s prepare deadline, 20 s ready expiry, 45 s from accepting an attempt until the next eligible attempt. This intentionally limits waste, and can leave cold/rapid sequences without a candidate |
| Restriction response | Recognized primary auth or relevant 401/403/429 signals trigger in-memory suppression for five minutes and cancel parked work. Parked response inspection also recognizes visible 403/429 and reported LOGIN_REQUIRED; cancellation applies where the signals are surfaced. These checks coexist with the site's own enforcement and normal user-initiated playback |
| Stop conditions | Disable, loss of Wi-Fi, background, memory warning cancel parked attempts. Reported navigation failure, WebContent process end, media error, budget, timeout and expiry release preparation. The cancellation helper leaves an already active playback session alone |
| Cost budget | 100 observable resource entries or 6 MiB of visible transfer data in parked view; checked on the polling loop. Browser accounting omits some requests/bytes and may lag. These are thresholds on available evidence, not a hard wire limit |
| Existing hint | `noteSignalPlayerResponse` issues at most one eligible post-tap preconnect per 20 s after a matching successful response. The hint concerns a media origin only; DNS/TLS and connection reuse are unverified on iPhone |
