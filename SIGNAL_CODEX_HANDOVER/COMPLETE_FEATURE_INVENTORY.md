# Complete feature inventory: original Signal → Signal 5.0

Every user-facing feature and QoL change in original Signal's changelog (1.x–3.9, `Orbit/CHANGELOG.md`), classified:

- **Restored** — the original behaviour or code, as it was.
- **Adapted** — the same result reached another way, because 5.0 shows YouTube's page rather than Signal's own screens.
- **Present** — already in Signal 4.x, NouTube or YouTube's mobile site; nothing to add.
- **Deferred** — compatible, not done in 5.0; guidance in [MIGRATION_CHECKLIST](MIGRATION_CHECKLIST.md) (ID in brackets).
- **Incompatible** — cannot be done under the rules (no extraction, no impersonation, no circumvention) or the
  architecture (a WKWebView showing YouTube's site); the reason is given.

## Identity and look

| Feature (version) | Status | Where / why |
| --- | --- | --- |
| Dark Aerospace, the only theme (2.34) | Restored | `content/signal-theme.ts`; app `userInterfaceStyle: 'dark'`, theme default Dark, pre-5.0 "System" migrated to Dark. Light stays selectable in Settings › Appearance |
| Tokens (2.34) | Restored | Design bible; `SIGNAL_TOKENS`, `components/signal/tokens.ts` |
| aero.js field: stars, streaks, separators (2.34) | Restored | `lib/signal-aero.ts`, header decoration, status strip |
| Border E (2.34) | Restored | under the header; along sheets |
| Header tile + SIGNAL wordmark (1.40, 2.24, 2.34) | Restored | `content/signal-assets.ts` (original SVG verbatim) |
| Header Wedge app icon (2.35) | Restored | `assets/images/icon.png` (opaque 1024) |
| Track Beacon / Pass-through alternative icons (2.24, 2.35) | Deferred [M-12] | needs iOS alternate icons |
| "Shoot from Black" launch (2.36) | Adapted | reanimated + react-native-svg port, identical keyframes; blank native splash |
| Inter typeface (2.33) | Restored (page) / Deferred (RN text) [M-10] | expo-font registration |
| Yellow video cards, square tops, 10 pt bottoms (2.34, 2.43, 2.44) | Restored | theme CSS for both YouTube card markups |
| Subtle two-tone cards #FFFF00 / #FFF000 (2.37) | Adapted | title area and label share #FFFF00; the teaser uses #FFF000. YouTube's card has no separate lower block to tint [M-03] |
| Compact lower card section, short ages (2.42) | Deferred [M-04] | text rewrite of YouTube's byline |
| Chips: yellow text, chosen yellow pill (2.34, 2.38) | Restored | |
| Pill tab bar with ink outline and offset shadow (2.33, 2.34) | Restored | approved original; taste exception noted |
| Search field Search B (2.38, 2.39) | Restored | both YouTube search markups |
| Search suggestions: yellow icons, selective bold (2.38, 2.39) | Present / Restored | YouTube bolds the completion; icons and page recoloured |
| Watch page: white title, grey meta, yellow outline icons (2.34, 2.37) | Restored | lottie icons included |
| Subscribe yellow with ring and offset shadow; Subscribed State C (2.37, 2.45) | Restored | both YouTube subscribe markups |
| Comments card yellow, radius 14 (2.34, 2.37) | Restored | |
| Most-liked comment preview (2.42) | Present | YouTube's teaser shows a top comment |
| Like / dislike counts (2.37) | Present | NouTube's Return YouTube Dislike support |
| Thin inset divider on the watch page (2.37) | Deferred [M-05] | |
| Channel compact header, ringed avatar (2.43) | Adapted | Subscribe, tabs and buttons themed; YouTube's banner layout kept [M-06] |
| Profile / You page aerospace header (2.34, 2.44) | Adapted | You page themed; sign-in promo cleaned; YouTube's layout kept |
| Settings design C (2.37, 2.41) | Adapted | RN Settings: #080808 page, #13101E panels, yellow headings. The yellow #FFF000 grouped panels of 2.41 were superseded by the two-tone dark panels the owner approved in 2.37's option C [M-11] |
| Aerospace sheets and toasts (2.34, 2.38) | Restored | |
| Shape-matched loading placeholders (2.21) | Adapted | YouTube's own skeletons, recoloured and pulsing |
| Status strip under the clock (2.34) | Restored | `SignalStatusStrip` (play geometry) |
| Toolbar / pushed-page bar (2.44) | Adapted | NouTube toolbar recoloured #13101E with yellow icons |
| iPad: streaks keep the phone's angle and width (2.44) | Restored | geometry capped at 440 pt |

## Motion and haptics

| Feature (version) | Status | Where / why |
| --- | --- | --- |
| Subscribe / Like / Dislike / Save animations, 22 styles (2.45) | Restored | `original-signal/motion.ts` |
| Customisation screen, 12 slots, Reset (2.45) | Adapted | RN screen; live preview stage not ported [M-01] |
| Previous/Next, Play/Pause player effects (3.0) | Restored | `signal-player-fx.ts` + original fxlib |
| Autoplay, Captions, Fullscreen effects (3.0) | Deferred [M-02] | defaults are None; YouTube's buttons differ |
| Skip ±10 s stack, Hold for 2×, Buffering (3.0) | Restored | |
| Sponsor countdown 3 s, ×, tap to skip, UNDO (2.22, 3.0) | Restored | |
| Press shading on watch buttons (2.42) | Restored | |
| Press-in on pills and chips | Restored | |
| Like pop | Restored | |
| Haptics: light taps, medium unsubscribe (video.js) | Restored | iOS bridge `haptic` |
| Haptic on mini player snap, pull-to-refresh threshold (2.40, 2.44) | Incompatible / Deferred [M-08] | no Signal mini player (YouTube's page); pull to refresh is NouTube's |
| Header follows the finger on scroll (2.37) | Present | NouTube's hiding toolbar; YouTube's topbar |
| Smooth header without layout thrash (2.44) | Restored | band marking runs once per frame at most, from the existing observer |
| Reduce Motion turns everything off (2.45) | Restored | |

## Browsing, search and library

| Feature (version) | Status | Where / why |
| --- | --- | --- |
| Home, Subscriptions, Library, History, playlists | Present | YouTube's pages, themed |
| Home ranked on the phone from your taste (1.45–1.52, 2.17) | Incompatible | needs Signal's own feed harvesting and many extra YouTube requests; YouTube's account Home is used |
| Music and Live chips built from lookups (1.34, 1.43) | Incompatible | extra lookups; YouTube's own chips are shown |
| Hide Shorts (2.24) | Present | Settings (NouTube `hideShorts`, on by default) |
| Endless channel videos and search results (3.1) | Present | YouTube's page loads more as you scroll |
| Search filters All / Videos / Shorts / Unwatched / Live (2.31) | Present | YouTube's filters |
| Search history | Present | YouTube's site |
| Channel bio opens in place (2.44) | Present | YouTube's "more" |
| Channel sorts Latest / Popular / Oldest (2.21) | Present | YouTube's chips |
| Members-only marks (2.21, 2.25) | Present | YouTube's badge |
| Pull to refresh only on Home and results (2.42) | Present | NouTube setting; disabled on watch pages |
| No rubber band on pushed pages (2.38) | Present | the page scrolls natively |
| No "Added to…" / subscribe popups (2.42, 2.44) | Adapted | YouTube's confirmations hidden by wording (English) |
| No selection / loupe on long press (2.22) | Restored | except fields you type in |
| Thumbnails never shrink when pressed (2.42) | Restored | |
| ⋯ menu trimmed to the owner's marks (2.38) | Deferred [M-07] | YouTube's sheet themed; items not removed |
| Statistics and Diagnostics pages (2.29–3.2) | Adapted | 4.x Export diagnostics (schema 5); a Signal statistics page is not rebuilt [M-09] |

## Playback

| Feature (version) | Status | Where / why |
| --- | --- | --- |
| Native AVPlayer from looked-up streams, HD from the first frame (1.0, 1.42) | Incompatible | independent extraction |
| Stream address refresh after a long pause (3.9) | Incompatible / Present | no stream addresses in 4.x; YouTube's player refreshes itself |
| Fallback to YouTube's embedded player on blocks (1.54, 2.18) | Incompatible | 4.x always plays in YouTube's site |
| Wi-Fi block waits, Retry-After backoff, quiet start (2.26–3.8) | Adapted (4.x) | restriction backoff and per-view budget for preparation (4.4–4.6) |
| Background play, lock screen, headphones | Present | NouTube |
| Picture in Picture | Present (4.6 fixes kept) | automatic PiP from an inline video is an iOS limit for WKWebView |
| Mini player, tuck-away tab, corner snapping (2.16–2.43) | Incompatible | needs the native player; YouTube's mobile site has no mini player in a WKWebView |
| Full-screen layout, pull-down exit, pull-up More videos (2.22, 2.38, 2.40, 2.41) | Incompatible | native player gestures; 4.x uses YouTube's / iOS full screen |
| Pinch to zoom up to 6–8× (2.24, 2.38) | Present (adapted) | NouTube `pinchToZoom` |
| Player sheets: quality, speed, captions, audio; lock screen (2.23) | Present | YouTube's settings sheet; NouTube speed/quality controls |
| Captions from YouTube's tracks (2.38) | Present | YouTube's player |
| Lives: DVR window, jump to live, live chat read-only (2.31) | Present | YouTube's player and chat |
| Autoplay with the first allowed card, 12 in a row (2.41) | Present (adapted) | YouTube's autoplay; NouTube "disable autoplay" setting |
| Autoplay with the screen off (2.41) | Present | YouTube's queue continues in background where iOS allows |
| SponsorBlock skipping (2.20) | Present + Restored | NouTube SponsorBlock + Signal countdown UI |
| Sleep timer | Present | NouTube |
| Audio session only when a video starts (2.24) | Present | 4.x (1.7.0 Orbit); 5.0's launch takes none |
| Touch-down warm-up, first-list warm-ups, spare player (1.11, 1.42, Orbit 0.5) | Adapted (4.5–4.7) | see `REPORTS/AUDIT_4.7_ORIGINAL_SIGNAL.md` |
| Shorts with warmed next players | Present / Incompatible | YouTube's Shorts; preparation excludes Shorts by design |
| Comments panel, replies, placeholders (2.20, 2.27) | Present | YouTube's comments, themed |
| Sign-in with Google | Present | NouTube login notice; YouTube's sign-in |
