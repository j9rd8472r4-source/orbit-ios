# Known issues (Signal 5.0)

| # | Issue | Why / detail | Next step |
| --- | --- | --- | --- |
| K-1 | The ~9 s start delay on some videos is still there | likely YouTube's own start delay for ad-blocked playback; fixing it directly would circumvent a restriction | measure 5.0 vs 4.7 from the diagnostics export; no claims without iPhone data |
| K-2 | Nothing in 5.0 has been seen on an iPhone yet | all checks are unit tests and desktop renders; haptics, the launch animation, Inter in WKWebView and timings need the device | the 30-minute plan in TESTING_AND_DIAGNOSTICS |
| K-3 | Content script +235 KB, +4.2 ms compile on desktop | mostly fxlib verbatim | if iPhone diagnostics show a later `content-injected`, load fxlib from a separate bundle on first use |
| K-4 | The approved original tab bar combines outline, hard offset shadow and big round corners | the owner's general taste avoids that mix; this bar was approved as it was | owner to confirm it stays |
| K-5 | Customisation has no live preview or Slow-mo | the reference's preview needs fxlib in a web view | MIGRATION_CHECKLIST M-01 |
| K-6 | Autoplay, Captions and Fullscreen effects are not wired | defaults are None, so nothing is lost by default | M-02 |
| K-7 | Confirmation toasts are hidden by English wording only | other languages show YouTube's confirmations | M-13 |
| K-8 | React Native text is the system font | variable Inter weights in RN on iOS are untested | M-10 |
| K-9 | YouTube changes its DOM and serves A/B layouts | two watch layouts already seen (compact channel bar vs slim bar); selectors cover both today | run the render harness after any YouTube change; fix selectors in `signal-theme.ts` |
| K-10 | Light theme still selectable | the owner dislikes dark being assumed elsewhere; Signal is Dark by default but Light was not removed | owner decision: remove Light (as 2.34 did) or keep |
| K-11 | Upstream NouTube sends a Safari iPhone user agent from its WKWebView (`lib/useragent.ts`) | inherited from upstream in 4.0; flagged against the no-impersonation rule since 4.0 | owner decision, unchanged in 5.0 |
| K-12 | Signed out, YouTube shows "Sign in" prompts on You / Library | YouTube's behaviour; themed only | none |
| K-13 | The 2.37 two-tone card and 2.42 compact byline are approximations | YouTube's card markup differs | M-03, M-04 |
| K-14 | Mini player, native full-screen gestures, taste-ranked Home, Music/Live chips are gone | incompatible with the rules or the WebKit architecture | see COMPLETE_FEATURE_INVENTORY |
