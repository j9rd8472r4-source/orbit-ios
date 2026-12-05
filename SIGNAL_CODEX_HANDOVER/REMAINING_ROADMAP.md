# Remaining roadmap

In order. Each item says why it is where it is. Details and guidance for M-items: [MIGRATION_CHECKLIST](MIGRATION_CHECKLIST.md).

## Now (before more features)

1. **The owner's 30-minute iPhone check** ([TESTING_AND_DIAGNOSTICS](TESTING_AND_DIAGNOSTICS.md) §3). Everything in 5.0
   is unseen on a phone (K-2). Fix whatever it finds first.
2. **Compare 5.0 with 4.7 from the diagnostics export**: tap-to-first-frame median/P90/P95 and `content-injected`. If
   5.0 starts pages later, split fxlib into its own lazily loaded bundle (K-3). No claims about the ~9 s delay (K-1)
   without these numbers.
3. **Owner decisions** that block small cleanups: keep or drop Light theme (K-10), keep the approved tab bar as is (K-4),
   the inherited user agent (K-11).

## Next (design completeness)

4. M-05 inset divider, M-04 compact byline, M-03 two-tone cards: small CSS in `content/signal-theme.ts`; check with the
   render harness on both watch layouts (K-9).
5. M-07 trimmed ⋯ menu and M-06 channel compact header.
6. M-11 Settings design C details, then M-10 Inter in React Native text (needs an iPhone check of weights).
7. M-08 haptics for pull to refresh.

## Later (features)

8. M-01 Customisation live preview with Slow-mo (a small web view running fxlib).
9. M-02 Autoplay, Captions, Fullscreen effects (defaults are None; low value until the owner asks).
10. M-13 toast wording for other languages.
11. M-09 Statistics and M-12 alternate icons.

## Never (rules or architecture)

Independent stream lookups, client impersonation, circumvention, the native mini player and full-screen gestures, the
taste-ranked Home. See [COMPLETE_FEATURE_INVENTORY](COMPLETE_FEATURE_INVENTORY.md) "incompatible".
