# Migration checklist

Status of every migration item. ✓ done in 5.0, ○ open. Open items carry concrete guidance; IDs match the
[COMPLETE_FEATURE_INVENTORY](COMPLETE_FEATURE_INVENTORY.md). After any change: run the unit checks and the render
harness ([TESTING_AND_DIAGNOSTICS](TESTING_AND_DIAGNOSTICS.md)), and keep `tokens.ts` and `SIGNAL_TOKENS` identical.

## Done in 5.0

- ✓ Dark Aerospace theme on Home, search, results, watch, comments teaser, channel, You, playlist, history, sheets,
  toasts, placeholders, tabs, page-header buttons, sign-in promo.
- ✓ Header tile + wordmark, field, streak angle kept, border E, ink icons on the streaks, search pill above the streaks.
- ✓ Hidden "Open App" (vnd.youtube) link on signed-out watch pages.
- ✓ Motion pack on YouTube's buttons; player effects; sponsor countdown; press shading; press-in; like pop; haptics.
- ✓ Shoot from Black; blank black splash; Header Wedge icon; Inter for the page; version 5.0 (500); Dark by default.
- ✓ React Native chrome: status strip, toolbar, Settings surfaces, modals, error page.
- ✓ Settings › Customisation (list + picker), synced to the page, normalised at every boundary.
- ✓ Quiet confirmations, no loupe on long press, thumbnails never shrink.
- ✓ Unit checks in CI, render harness in the repo, handover.

## Open

**M-01 Customisation live preview.** Original pickers showed a live preview stage (fxlib) with Slow-mo.
Guidance: `react-native-webview` is not installed, and a second `NouTubeView` is heavy. Two routes: (a) a local HTML
page in a small, separate `NouTubeView` that loads `fxlib` from the bundle (`assets/scripts`) and runs the reference's
`mountPreview`, or (b) redraw only the four player pills (Skip, 2×, Sponsor, Buffering) with react-native-svg. Never
use the main YouTube view or a spare for previews. Accept: tapping a chip plays the style; the screen still fits without scrolling on an iPhone 13 mini.

**M-02 Autoplay, Captions, Fullscreen effects.** Defaults are None, so nothing is missing for the owner today.
Guidance: hook `pointerdown` on YouTube's autoplay toggle (`.ytm-autonav-toggle-button-container`), captions button
(`.ytmClosedCaptioningButtonButton`) and fullscreen button (`.fullscreen-icon`) in `signal-player-fx.ts onPointerDown`,
call `ctl(kind, style, x, y, size, on)` like Previous/Next. Verify the selectors with the render harness first; they change.

**M-03 Two-tone cards.** Title on #FFFF00, channel/numbers/actions on #FFF000 (2.37). Guidance: in `signal-theme.ts`,
give `.ytContentMetadataViewModelMetadata` / `ytm-badge-and-byline-renderer` a full-width #FFF000 background by making the
metadata block a grid (title row, byline row). Check both card markups; no gaps or lines.

**M-04 Compact lower card section.** One line for views and age, short ages (15m, 2h, 13d), ellipsis on channel names.
Guidance: CSS first (`white-space: nowrap; text-overflow: ellipsis` on the byline rows). Short ages need text rewriting;
do it in the existing MutationObserver path, only on nodes that are new, and only for English strings.

**M-05 Inset divider on the watch page.** One 1 pt #35303F line, 13 pt in from each edge, between meta and the channel row.
Guidance: a `::after` on the slim metadata header.

**M-06 Channel compact header (2.43 option C).** Guidance: hide the banner row's extra padding, ring the avatar
(yellow ring with dark clearance like Subscribe), keep YouTube's layout. Owner review needed: banners are YouTube's.

**M-07 ⋯ menu trimmed.** Remove Autoplay, Save on this phone, Share, Go to channel, Open in YouTube (2.38 marks).
Guidance: match items by icon (`c3-icon` path names) rather than text, so it survives languages. Risky: YouTube reorders.

**M-08 Haptics for pull to refresh.** Guidance: NouTube's pull-to-refresh is in `components/page` (search
`pullToRefresh`); call `NouTubeViewModule.haptic('light')` when the threshold is crossed, once per pull.

**M-09 Statistics.** Watch time, favourite channels, streaks (2.44, 3.2). Guidance: compute from the 4.x diagnostics
events already stored on the phone (`lib/signal-diagnostics*.ts`); no new requests. A new Settings page.

**M-10 Inter in React Native text.** Guidance: set `fontFamily: 'Inter'` in `NouText` and test weights on an iPhone;
variable-font weights may need static instances (Inter-Regular/SemiBold/Bold) bundled instead.

**M-11 Settings design C details.** Outlined back button, yellow title beside it, aerospace bar over Settings.
Guidance: `SettingsTree.tsx` header row; reuse `SignalStatusStrip` geometry as a background for the bar.

**M-12 Alternate app icons.** Track Beacon and Pass-through as choices (2.24, 2.35). Guidance: an Expo config plugin for
`CFBundleAlternateIcons` plus `setAlternateIconName` in the native module; files in the project library
(`signal-icon-options/`).

**M-13 Toast wording in other languages.** `QUIET_TOAST` in `signal-theme.ts` is English only. Add phrases per language
the owner uses; never hide a toast whose text is unknown.
