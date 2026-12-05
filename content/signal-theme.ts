// Signal 5.0 "Dark Aerospace" on YouTube's mobile site.
//
// Original Signal (2.34–3.9) drew its own screens; Signal 4.x and 5.0 play inside m.youtube.com, so the approved look is
// re-applied to YouTube's own `ytm-*` elements. Values come from original Signal `app.css` (the `html.video-only`
// blocks) and `aero.js`; see SIGNAL_CODEX_HANDOVER/SIGNAL_DESIGN_BIBLE.md for the token table and the screen map.
// Decoration only: no network, no per-frame timers, nothing touches the player or its media requests.
import { isYTMusic, nouPolicy } from './utils'
import { SIGNAL_HEADER_SVG } from './signal-assets'

const css = (strings: TemplateStringsArray, ...values: unknown[]) => String.raw({ raw: strings }, ...values)

export const SIGNAL_TOKENS = {
  header: '#13101E',
  feed: '#080808',
  brand: '#FFFF00',
  brand2: '#FFF000',
  ink: '#101010',
  meta: '#B8B8B8',
  muted: '#7E7990',
  line: '#35303F',
  panel2: '#1d1930',
  streaks: ['#FF2020', '#FFD500', '#00D975', '#00CFFF'],
  separator: '#0A0812',
} as const

const T = SIGNAL_TOKENS
const BORDER_E = `linear-gradient(90deg, ${T.streaks[0]} 0 25%, ${T.streaks[1]} 25% 50%, ${T.streaks[2]} 50% 75%, ${T.streaks[3]} 75% 100%)`
const FONT = `Inter, 'Inter Signal', -apple-system, BlinkMacSystemFont, system-ui, sans-serif`

export const signalThemeCss = css`
  html.signal-aero {
    --signal-header: ${T.header};
    --signal-feed: ${T.feed};
    --signal-brand: ${T.brand};
    --signal-ink: ${T.ink};
    --signal-border-e: ${BORDER_E};
    /* YouTube's own palette variables, pointed at the Signal tokens so every page follows */
    --yt-spec-base-background: ${T.feed};
    --yt-spec-raised-background: ${T.header};
    --yt-spec-menu-background: ${T.header};
    --yt-spec-general-background-a: ${T.feed};
    --yt-spec-general-background-b: ${T.feed};
    --yt-spec-general-background-c: ${T.header};
    --yt-spec-brand-background-solid: ${T.header};
    --yt-spec-brand-background-primary: ${T.header};
    --yt-spec-text-primary: #ffffff;
    --yt-spec-text-secondary: ${T.meta};
    --yt-spec-call-to-action: ${T.brand};
    --yt-spec-themed-blue: ${T.brand};
    --yt-spec-10-percent-layer: ${T.line};
    --yt-spec-outline: ${T.line};
    --yt-spec-badge-chip-background: ${T.panel2};
    --yt-spec-static-brand-red: ${T.brand};
    color-scheme: dark;
    background: ${T.feed} !important;
  }
  html.signal-aero body,
  html.signal-aero ytm-app,
  html.signal-aero #app,
  html.signal-aero .page-container {
    background: ${T.feed} !important;
  }
  html.signal-aero,
  html.signal-aero body,
  html.signal-aero :is(button, input, textarea, select, h1, h2, h3, h4, span, div, a) {
    font-family: ${FONT} !important;
    font-feature-settings: 'cv11', 'ss01';
  }

  /* ---- the header: the dark aerospace field, the Signal tile and wordmark, yellow icons, border E underneath */
  html.signal-aero ytm-mobile-topbar-renderer,
  html.signal-aero .mobile-topbar-header {
    background: ${T.header} !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
  }
  html.signal-aero .mobile-topbar-header {
    position: relative;
    isolation: isolate;
  }
  html.signal-aero .mobile-topbar-header > :not(.signal-aero-deco) {
    position: relative;
    z-index: 1;
  }
  html.signal-aero .mobile-topbar-header::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 2;
    height: 2px;
    background: ${BORDER_E};
    pointer-events: none;
  }
  .signal-aero-deco {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .signal-aero-deco svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  html.signal-aero .mobile-topbar-header :is(button, a, c3-icon, yt-icon) {
    color: ${T.brand} !important;
    fill: currentColor;
  }
  html.signal-aero .mobile-topbar-header .signal-on-band :is(button, a, c3-icon, yt-icon),
  html.signal-aero .mobile-topbar-header :is(button, a).signal-on-band,
  html.signal-aero .mobile-topbar-header .signal-on-band c3-icon {
    color: ${T.ink} !important;
  }
  html.signal-aero ytm-home-logo c3-icon,
  html.signal-aero ytm-home-logo yt-icon {
    display: none !important;
  }
  html.signal-aero ytm-home-logo,
  html.signal-aero ytm-home-logo .mobile-topbar-header-endpoint {
    display: flex !important;
    align-items: center !important;
    height: 48px;
    padding: 0 !important;
    margin: 0 !important;
    overflow: visible !important;
  }
  .signal-wordmark {
    display: block;
    flex: none;
    width: 109px;
    height: 34px;
    margin: 0 0 0 8px;
    position: static !important;
    pointer-events: none;
  }
  /* signed out on a video, YouTube offers "Open App" (a vnd.youtube: link to the official app): never useful inside Signal,
     and it sat over the streaks */
  html.signal-aero .mobile-topbar-header ytm-button-renderer:has(> a[href^='vnd.youtube:']) {
    display: none !important;
  }
  /* sign-in pill: outlined like original Signal's Manage account button (dark, yellow outline) */
  html.signal-aero .mobile-topbar-header :is(button, a).ytSpecButtonShapeNextOutline {
    background: ${T.header} !important;
    color: ${T.brand} !important;
    border: 0 !important;
    box-shadow: inset 0 0 0 1.5px ${T.brand} !important;
  }

  /* ---- search field (Search B): #13101E fill, thin yellow outline, muted bold placeholder, yellow buttons */
  html.signal-aero :is(.ytSearchboxComponentInputBox, .searchbox-input-wrapper, ytm-searchbox, .mobile-topbar-header .search-bar) {
    background: ${T.header} !important;
    border: 0 !important;
    border-radius: 20px !important;
    box-shadow: inset 0 0 0 1.5px ${T.brand} !important;
  }
  html.signal-aero :is(.ytSearchboxComponentInput, .searchbox-input, .search-bar-text) {
    color: #ffffff !important;
    font-size: 17px !important;
  }
  html.signal-aero :is(.ytSearchboxComponentInput, .searchbox-input)::placeholder {
    color: ${T.muted} !important;
    font-weight: 700;
  }
  html.signal-aero :is(.ytSearchboxComponentSearchButton, .ytSearchboxComponentVoiceSearchWrapper button) {
    background: none !important;
    color: ${T.brand} !important;
  }
  /* search suggestions: black page, white text, yellow icons, no panels */
  html.signal-aero :is(.ytSearchboxComponentSuggestionsContainer, ytm-search-suggestions-renderer, .searchbox-dropdown) {
    background: ${T.feed} !important;
    border: 0 !important;
    box-shadow: none !important;
  }
  html.signal-aero :is(.ytSuggestionComponentSuggestion, .ytSuggestionComponentText) {
    color: #ffffff !important;
  }
  html.signal-aero :is(.ytSuggestionComponentSuggestion, .ytSuggestionComponentLeftContainer) :is(c3-icon, yt-icon, svg) {
    color: ${T.brand} !important;
  }

  /* ---- category chips (Home, results, Subscriptions): yellow text, yellow pill with ink text when chosen */
  html.signal-aero :is(ytm-feed-filter-chip-bar-renderer, .chip-bar, ytm-chip-cloud-renderer, .chip-bar-contents) {
    background: ${T.header} !important;
  }
  html.signal-aero :is(ytm-chip-cloud-chip-renderer, yt-chip-cloud-chip-renderer) :is(.chip-container, chip-shape button, button, a) {
    padding: 7px 12px 8px;
    border-radius: 999px !important;
    background: none !important;
    border: 0 !important;
    color: ${T.brand} !important;
    font-weight: 700 !important;
    font-size: 16px !important;
    letter-spacing: -0.01em;
  }
  html.signal-aero :is(ytm-chip-cloud-chip-renderer, yt-chip-cloud-chip-renderer):is([selected], .selected, [aria-selected='true'])
    :is(.chip-container, chip-shape button, button, a),
  html.signal-aero :is(.chip-container, chip-shape button).selected,
  html.signal-aero :is(chip-shape button, .ytChipShapeChip)[aria-selected='true'],
  html.signal-aero .ytChipShapeActive {
    background: ${T.brand} !important;
    color: ${T.ink} !important;
  }

  /* ---- video cards (Home, Subscriptions, results, the watch page's list): a bright yellow label, ink text, square
     top corners and 10 pt bottom corners (2.43/2.44), 10 pt side margins, no outline or accent */
  html.signal-aero :is(ytm-video-with-context-renderer, ytm-compact-radio-renderer, ytm-radio-renderer, ytm-compact-playlist-renderer, ytm-compact-video-renderer, ytm-video-card-renderer) {
    display: block;
    margin: 0 10px 15px !important;
    padding: 0 !important;
    background: ${T.brand} !important;
    border-radius: 0 0 10px 10px !important;
    overflow: hidden;
    color: ${T.ink} !important;
  }
  html.signal-aero ytm-rich-item-renderer {
    margin: 0 !important;
    padding: 0 !important;
  }
  /* the newer lockup markup (Home, Subscriptions): the same card */
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model {
    display: block;
    margin: 0 10px 15px !important;
    background: ${T.brand} !important;
    border-radius: 0 0 10px 10px !important;
    overflow: hidden;
    color: ${T.ink} !important;
  }
  html.signal-aero yt-lockup-view-model :is(yt-thumbnail-view-model, .ytThumbnailViewModelImage, .ytLockupViewModelContentImage, .ytThumbnailViewModelHost, img.ytCoreImageHost) {
    border-radius: 0 !important;
  }
  html.signal-aero yt-lockup-view-model .ytLockupViewModelContentImage {
    margin: 0 !important;
  }
  html.signal-aero yt-lockup-view-model .ytLockupViewModelMetadata {
    padding: 11px 6px 12px 14px !important;
    margin: 0 !important;
  }
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model :is(.ytLockupMetadataViewModelTitle, .ytLockupMetadataViewModelTitle span, h3 span) {
    color: ${T.ink} !important;
    font: 750 17px/1.28 ${FONT} !important;
    letter-spacing: -0.01em;
  }
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model :is(.ytContentMetadataViewModelMetadataText, .ytContentMetadataViewModelDelimiter, .ytContentMetadataViewModelMetadataRow span) {
    color: #5b5b45 !important;
    font-size: 13.5px !important;
  }
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model .ytContentMetadataViewModelMetadataRow:first-child > :first-child,
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model .ytContentMetadataViewModelMetadataRow:first-child > :first-child span {
    color: ${T.ink} !important;
    font-weight: 650 !important;
    font-size: 14.5px !important;
  }
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model :is(.ytLockupMetadataViewModelMenuButton, button-view-model) :is(button, c3-icon) {
    color: ${T.ink} !important;
  }
  html.signal-aero ytm-rich-item-renderer yt-lockup-view-model :is(yt-avatar-shape, .ytSpecAvatarShapeHost, yt-avatar-shape img) {
    background: ${T.ink};
    border-radius: 50% !important;
    overflow: hidden;
  }
  html.signal-aero :is(ytm-video-with-context-renderer, ytm-compact-video-renderer) :is(ytm-thumbnail-cover, .video-thumbnail-container-large, .media-item-thumbnail-container, .video-thumbnail-img) {
    border-radius: 0 !important;
  }
  html.signal-aero ytm-video-with-context-renderer .media-item-thumbnail-container {
    margin: 0 !important;
  }
  html.signal-aero ytm-video-with-context-renderer .media-item-details {
    padding: 11px 6px 12px 14px !important;
    background: ${T.brand};
  }
  html.signal-aero ytm-video-with-context-renderer :is(.media-item-headline, .media-item-headline span) {
    color: ${T.ink} !important;
    font: 750 17px/1.28 ${FONT} !important;
    letter-spacing: -0.01em;
  }
  html.signal-aero ytm-video-with-context-renderer :is(ytm-badge-and-byline-renderer, .ytmBadgeAndBylineRendererHost) {
    color: #5b5b45 !important;
    font: 400 13.5px/1.35 ${FONT} !important;
  }
  html.signal-aero ytm-video-with-context-renderer :is(.ytmBadgeAndBylineRendererItemByline, .ytmBadgeAndBylineRendererSeparator, .ytmBadgeAndBylineRendererItemByline span) {
    color: #5b5b45 !important;
    opacity: 1 !important;
  }
  html.signal-aero ytm-video-with-context-renderer :is(.ytmBadgeAndBylineRendererItemByline:first-child, .ytmBadgeAndBylineRendererItemByline:first-child span) {
    color: ${T.ink} !important;
    font-weight: 650;
    font-size: 14.5px;
  }
  html.signal-aero ytm-video-with-context-renderer :is(ytm-profile-icon, .ytProfileIconHost) {
    background: ${T.ink} !important;
    border-radius: 50%;
  }
  html.signal-aero ytm-video-with-context-renderer :is(.media-item-menu, ytm-bottom-sheet-renderer) :is(button, c3-icon) {
    color: ${T.ink} !important;
  }
  html.signal-aero ytm-video-with-context-renderer badge-shape.ytBadgeShapeThumbnailDefault {
    background: rgba(8, 8, 8, 0.82) !important;
    color: #ffffff !important;
  }
  /* the watched bar on a thumbnail, in the brand yellow */
  html.signal-aero :is(.thumbnail-overlay-resume-playback-progress, .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment) {
    background: ${T.brand} !important;
  }
  /* list headings and shelves */
  html.signal-aero :is(ytm-item-section-header-renderer, .shelf-header-layout-wiz, ytm-shelf-renderer .shelf-title, .ytCarouselTitleViewModelTitle) :is(h2, h3, span) {
    color: ${T.brand} !important;
    font-weight: 800 !important;
  }

  /* ---- the floating toolbar (YouTube's pivot bar): the approved Signal toolbar in brand yellow */
  html.signal-aero ytm-pivot-bar-renderer {
    left: 12px !important;
    right: 12px !important;
    bottom: calc(10px + env(safe-area-inset-bottom, 0px)) !important;
    width: auto !important;
    height: 66px !important;
    padding: 0 6px !important;
    box-sizing: border-box;
    align-items: center;
    background: ${T.brand} !important;
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    border: 2.5px solid ${T.ink} !important;
    border-radius: 33px !important;
    box-shadow: 4px 4px 0 #000 !important;
  }
  html.signal-aero ytm-pivot-bar-renderer::before,
  html.signal-aero ytm-pivot-bar-renderer::after {
    display: none !important;
  }
  html.signal-aero ytm-pivot-bar-item-renderer {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  html.signal-aero .pivot-bar-item-tab {
    display: flex !important;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-width: 66px;
    height: 52px;
    padding: 0 12px !important;
    border-radius: 26px;
    color: ${T.ink} !important;
    transition: background-color 0.15s, color 0.15s;
  }
  html.signal-aero .pivot-bar-item-tab :is(c3-icon, yt-icon, .pivot-bar-item-title, span) {
    color: inherit !important;
  }
  html.signal-aero .pivot-bar-item-title {
    font: 700 11px/1.2 ${FONT} !important;
  }
  html.signal-aero .pivot-bar-item-tab:is([aria-selected='true'], .selected, .pivot-bar-item-tab-selected) {
    background: ${T.ink} !important;
    color: ${T.brand} !important;
  }
  /* room under the last item so the floating bar never covers it */
  html.signal-aero :is(ytm-browse, ytm-search, ytm-single-column-watch-next-results-renderer, .tab-content) {
    padding-bottom: 92px;
  }

  /* ---- watch page: title and actions on #080808, a thin inset #35303F divider, yellow icons */
  html.signal-aero :is(ytm-watch, ytm-single-column-watch-next-results-renderer, ytm-slim-video-metadata-section-renderer) {
    background: ${T.feed} !important;
  }
  html.signal-aero :is(.slim-video-information-title, .ytVideoMetadataViewModelTitle, yt-video-metadata-view-model h2, .slim-video-metadata-header h2) {
    color: #ffffff !important;
    font-weight: 800 !important;
    letter-spacing: -0.01em;
  }
  html.signal-aero :is(yt-video-subtitle-view-model, .ytVideoSubtitleViewModelHost, .slim-video-metadata-subtitle) {
    color: ${T.meta} !important;
  }
  html.signal-aero :is(yt-video-subtitle-view-model, .slim-video-metadata-subtitle) :is(a, b, strong, .yt-core-attributed-string__link) {
    color: ${T.brand} !important;
  }
  html.signal-aero :is(yt-channel-bar-header-view-model, yt-compact-channel-bar-view-model, .slim-owner-icon-and-title) {
    position: relative;
  }
  html.signal-aero yt-compact-channel-bar-view-model::before {
    content: '';
    position: absolute;
    top: -8px;
    left: 13px;
    right: 13px;
    height: 1px;
    background: ${T.line};
    pointer-events: none;
  }
  html.signal-aero :is(yt-compact-channel-bar-view-model, yt-channel-bar-header-view-model) :is(ytm-profile-icon, .ytProfileIconHost, yt-avatar-shape img) {
    border-radius: 50%;
    box-shadow: 0 0 0 2.5px ${T.feed}, 0 0 0 3.8px ${T.brand};
  }
  html.signal-aero :is(yt-compactify-video-action-bar-view-model, ytm-slim-video-action-bar-renderer) :is(button, c3-icon, yt-icon, .yt-spec-button-shape-next__icon),
  html.signal-aero :is(like-button-view-model, dislike-button-view-model, toggle-button-view-model, yt-overflow-menu-button-view-model) :is(button, c3-icon, yt-icon) {
    color: ${T.brand} !important;
    background: transparent !important;
  }
  html.signal-aero :is(like-button-view-model, dislike-button-view-model, yt-compactify-video-action-bar-view-model) animated-icon path:not([fill='none']) {
    fill: ${T.brand} !important;
  }
  html.signal-aero :is(like-button-view-model, dislike-button-view-model, yt-compactify-video-action-bar-view-model) animated-icon path[stroke]:not([stroke='none']) {
    stroke: ${T.brand} !important;
  }
  html.signal-aero :is(like-button-view-model, dislike-button-view-model) .ytSpecButtonShapeNextButtonTextContent {
    color: ${T.brand} !important;
    font-weight: 700 !important;
  }

  /* the wordmark is wider than YouTube's logo: the page title next to it (a channel's name) keeps clear */
  html.signal-aero .mobile-topbar-header:has(.signal-wordmark) .mobile-topbar-header-content {
    padding-left: 10px;
  }
  /* list rows that are not cards (a playlist's videos, the library): white titles on the black page */
  html.signal-aero yt-lockup-metadata-view-model.ytLockupMetadataViewModelCompact .ytLockupMetadataViewModelTitle {
    color: #ffffff !important;
    font-weight: 650 !important;
  }
  /* the main button of a page header (Play all, a channel's Subscribe when signed out) and Sign in: yellow pills */
  html.signal-aero :is(yt-flexible-actions-view-model, ytm-button-renderer.sign-in-link, ytm-sign-in-promo-with-background-renderer)
    .ytSpecButtonShapeNextFilled {
    background: ${T.brand} !important;
    color: ${T.ink} !important;
    font-weight: 750 !important;
  }
  html.signal-aero :is(yt-flexible-actions-view-model, ytm-button-renderer.sign-in-link) .ytSpecButtonShapeNextFilled :is(span, div, c3-icon) {
    color: inherit !important;
  }
  html.signal-aero :is(ytm-sign-in-promo-with-background-renderer, ytm-sign-in-promo-with-background-renderer ytm-promo) {
    background: transparent !important;
  }
  /* page tabs (a channel's Home / Videos / Shorts): the open tab and its bar in yellow */
  html.signal-aero :is(yt-tab-shape[aria-selected='true'], .ytTabShapeTabSelected) {
    color: ${T.brand} !important;
  }
  html.signal-aero :is(.tabGroupShapeSlider, .ytTabShapeTabBarSelected, .tab-bar-slider) {
    background: ${T.brand} !important;
  }

  /* ---- Subscribe (yellow, ink label, one ring with dark clearance) and Subscribed (State C: dark, yellow label) */
  html.signal-aero.signal-aero :is(yt-subscribe-button-view-model, ytm-subscribe-button-renderer) button {
    background: ${T.brand} !important;
    color: ${T.ink} !important;
    border: 0 !important;
    border-radius: 999px !important;
    box-shadow: 0 0 0 2.5px ${T.feed}, 0 0 0 3.8px ${T.brand}, 4px 4px 0 3.8px #000 !important;
    font-weight: 750 !important;
    transform-origin: center;
  }
  html.signal-aero.signal-aero :is(yt-subscribe-button-view-model, ytm-subscribe-button-renderer) button :is(span, div, c3-icon) {
    color: inherit !important;
  }
  html.signal-aero.signal-aero :is(yt-subscribe-button-view-model, ytm-subscribe-button-renderer) button:is(.ytSpecButtonShapeNextTonal, [aria-pressed='true']),
  html.signal-aero.signal-aero ytm-subscribe-button-renderer[subscribed] button {
    background: ${T.feed} !important;
    color: ${T.brand} !important;
  }

  /* ---- comments card: yellow, 14 pt corners, ink text; the top comment on #FFF000 (2.37 two-tone composer row) */
  html.signal-aero :is(yt-video-metadata-carousel-view-model:has(yt-comment-teaser-carousel-item-view-model), ytm-comments-entry-point-header-renderer .comments-entry-point-header) {
    background: ${T.brand} !important;
    color: ${T.ink} !important;
    border-radius: 14px !important;
    border: 0 !important;
    overflow: hidden;
  }
  html.signal-aero yt-video-metadata-carousel-view-model:has(yt-comment-teaser-carousel-item-view-model) :is(span, div, h2, p, button) {
    color: ${T.ink} !important;
  }
  html.signal-aero yt-video-metadata-carousel-view-model:has(yt-comment-teaser-carousel-item-view-model) .ytCarouselTitleViewModelSubtitle {
    color: #5b5b45 !important;
  }
  html.signal-aero yt-video-metadata-carousel-view-model yt-carousel-item-view-model {
    background: transparent !important;
  }
  html.signal-aero comments-entry-point-teaser-view-model {
    background: ${T.brand2} !important;
    border-radius: 10px !important;
  }
  html.signal-aero comments-entry-point-teaser-view-model :is(yt-avatar-shape, .ytSpecAvatarShapeHost) {
    border-radius: 50%;
    box-shadow: 0 0 0 2px ${T.brand2}, 0 0 0 3.4px ${T.ink};
  }
  html.signal-aero :is(ytm-engagement-panel-section-list-renderer, .engagement-panel-section-list-header, ytm-comment-thread-renderer, ytm-comments-header-renderer) {
    background: ${T.header} !important;
  }

  /* ---- sheets, menus and dialogs: the header colour, border E along the top, #35303F row lines */
  html.signal-aero :is(.bottom-sheet-container, bottom-sheet-container, .bottom-sheet-renderer, ytm-menu-popup-renderer, .yt-dialog, .dialog) {
    background: ${T.header} !important;
    color: #ffffff !important;
  }
  html.signal-aero :is(bottom-sheet-container, .bottom-sheet-container):not(:empty) {
    border-top: 0 !important;
    background-image: ${BORDER_E} !important;
    background-repeat: no-repeat !important;
    background-size: 100% 2px !important;
    background-position: top !important;
  }
  html.signal-aero :is(ytm-menu-service-item-renderer, ytm-menu-navigation-item-renderer, .menu-item) + :is(ytm-menu-service-item-renderer, ytm-menu-navigation-item-renderer, .menu-item) {
    border-top: 1px solid ${T.line};
  }
  html.signal-aero :is(ytm-menu-service-item-renderer, ytm-menu-navigation-item-renderer, .menu-item) :is(c3-icon, yt-icon) {
    color: ${T.brand} !important;
  }

  /* ---- toast (snackbar): the header colour with a hairline, its action in yellow */
  html.signal-aero :is(snackbar-container .snackbar, .notification-action-renderer, yt-notification-action-renderer, .ytNotificationMultiActionRendererHost, snackbar-container [role='alert']) {
    background: ${T.header} !important;
    color: #ffffff !important;
    box-shadow: inset 0 0 0 1px #2b2640 !important;
  }
  html.signal-aero snackbar-container :is(button, a) {
    color: ${T.brand} !important;
  }

  /* ---- loading placeholders: the panel colour, pulsing like original Signal's vpulse */
  html.signal-aero :is(.skeleton-bg-color, .rich-thumbnail-skeleton, .ytm-skeleton, [class*='skeleton' i] .ytm-skeleton-bg) {
    background: ${T.panel2} !important;
    animation: signal-pulse 1.3s ease-in-out infinite alternate;
  }
  @keyframes signal-pulse {
    from { opacity: 0.55; }
    to { opacity: 1; }
  }

  /* ---- the player's timeline: played part and scrubber in brand yellow (SponsorBlock segments keep their colours) */
  html.signal-aero :is(.ytProgressBarLineProgressBarPlayed, .ytp-play-progress, .ytProgressBarPlayheadProgressBarPlayheadDot, .ytp-scrubber-button, .ytPlayerProgressBarPlayed, .ytChapteredProgressBarChapteredPlayerBarFill) {
    background: ${T.brand} !important;
  }
  html.signal-aero :is(.ytProgressBarLineProgressBarPlayedRefresh, .ytProgressBarLineProgressBarPlayed) {
    background-image: none !important;
  }

  /* ---- links and focus */
  html.signal-aero :is(.yt-core-attributed-string__link--call-to-action-color, .ytAttributedStringLinkInheritColor.ytAttributedStringLinkCallToAction) {
    color: ${T.brand} !important;
  }
  html.signal-aero ::selection {
    background: ${T.brand};
    color: ${T.ink};
  }

  @media (prefers-reduced-motion: reduce) {
    html.signal-aero * {
      animation-duration: 0.01ms !important;
      transition-duration: 0.01ms !important;
    }
  }
`

// ---- the aerospace header decoration (aero.js, Home geometry: seeded starfield, four streaks, dark separators)

const lcg = (seed: number) => {
  let n = seed >>> 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}
const f = (n: number) => Math.round(n * 100) / 100

// aero.js GEOMETRY.home: sized from a phone's width at most, pinned to the right edge. Original Signal's Home header ran
// from the top of the screen through the categories (about 140 pt, aero.js's reference height); here the status area and
// the toolbar sit above YouTube's bar, so the bar shows the bottom h pt of that 140 pt field. The streaks keep their
// approved angle (about 0.6 across per 1 down) instead of flattening to fit a 48 pt bar.
export const AERO_REFERENCE_HEIGHT = 140
export const headerGeometry = (w: number, h = AERO_REFERENCE_HEIGHT, s = Math.min(w, 440)) => {
  const top = w - (s * 170) / 712
  const bottom = w - (s * 324) / 712
  const H = Math.max(h, AERO_REFERENCE_HEIGHT)
  const visibleTop = top + ((bottom - top) * (H - h)) / H
  return { top: visibleTop, bottom, pitch: (s * 53) / 712, line: (s * 1.2) / 360 }
}

type Rect = { x: number; y: number; w: number; h: number }
const inRects = (x: number, y: number, rects: Rect[]) => rects.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)

// aero.js homeStars / playStars, simplified to one seeded field in a 360 x H reference space (H = header height).
export function starField(w: number, h: number, keepouts: Rect[] = []) {
  const rand = lcg(47)
  const g = headerGeometry(w, h)
  const stars: { x: number; y: number; r: number; a: number; tint: string; sparkle: number }[] = []
  for (let i = 0; i < 150; i++) {
    const x = rand() * w
    const y = Math.pow(rand(), 1.4) * h
    const r = 0.25 + Math.pow(rand(), 2) * 1.2
    const a = (0.3 + rand() * 0.7) * (1 - (y / h) * 0.45)
    const tintRoll = rand()
    const sparkle = rand() < 0.09 ? 2.4 : 0
    const left = g.top + ((g.bottom - g.top) * y) / h
    if (x >= left - 1 && x <= left + 4 * g.pitch + 1) continue
    if (x < 2 || x > w - 2 || y < 2 || y > h - 4) continue
    if (inRects(x, y, keepouts)) continue
    stars.push({ x, y, r, a, tint: tintRoll < 0.15 ? '#FFDFB5' : tintRoll < 0.3 ? '#A6CAFF' : '#FFFFFF', sparkle })
  }
  return stars
}

function sparklePath(x: number, y: number, s: number) {
  const k = s * 0.22
  return `M${f(x)} ${f(y - s)}L${f(x + k)} ${f(y - k)}L${f(x + s)} ${f(y)}L${f(x + k)} ${f(y + k)}L${f(x)} ${f(y + s)}L${f(x - k)} ${f(y + k)}L${f(x - s)} ${f(y)}L${f(x - k)} ${f(y - k)}Z`
}

export function aeroSvg(w: number, h: number, keepouts: Rect[] = []) {
  const g = headerGeometry(w, h)
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" focusable="false" aria-hidden="true"><rect width="${w}" height="${h}" fill="${T.header}"/>`
  for (const s of starField(w, h, keepouts)) {
    svg += `<circle cx="${f(s.x)}" cy="${f(s.y)}" r="${f(s.r * 1.9)}" fill="${s.tint}" opacity="${f(s.a * 0.08)}"/>`
    svg += s.sparkle
      ? `<path d="${sparklePath(s.x, s.y, s.sparkle)}" fill="${s.tint}" opacity="${f(Math.min(1, s.a + 0.15))}"/>`
      : `<circle cx="${f(s.x)}" cy="${f(s.y)}" r="${f(s.r)}" fill="${s.tint}" opacity="${f(s.a)}"/>`
  }
  T.streaks.forEach((c, i) => {
    svg += `<polygon points="${f(g.top + i * g.pitch)},0 ${f(g.top + (i + 1) * g.pitch)},0 ${f(g.bottom + (i + 1) * g.pitch)},${h} ${f(g.bottom + i * g.pitch)},${h}" fill="${c}"/>`
  })
  for (let i = 0; i <= 4; i++) {
    svg += `<line x1="${f(g.top + i * g.pitch)}" y1="-1" x2="${f(g.bottom + i * g.pitch)}" y2="${h + 1}" stroke="${T.separator}" stroke-width="${f(g.line)}"/>`
  }
  return svg + '</svg>'
}

const STYLE_ID = '_signal_theme_css'

function keepoutsOf(header: Element): Rect[] {
  const box = header.getBoundingClientRect()
  const out: Rect[] = []
  header.querySelectorAll('ytm-home-logo, button, a, yt-searchbox').forEach((node) => {
    if (node.closest('.signal-aero-deco')) return
    const r = node.getBoundingClientRect()
    if (!r.width || !r.height || r.width > box.width * 0.8) return
    out.push({ x: r.left - box.left - 4, y: r.top - box.top - 4, w: r.width + 8, h: r.height + 8 })
  })
  return out
}

// Header icons whose centre sits on the bright streaks turn ink, as in original Signal (aero.js markBands).
function markBands(header: Element, w: number, h: number) {
  const g = headerGeometry(w, h)
  const box = header.getBoundingClientRect()
  header.querySelectorAll(':scope > :not(.signal-aero-deco) :is(button, a)').forEach((b) => {
    const r = b.getBoundingClientRect()
    // buttons inside the search pill sit on its navy fill, never on a streak
    if (!r.width || b.closest('.search-bar, ytm-searchbox, .ytSearchboxComponentInputBox')) return b.classList.remove('signal-on-band')
    const x = r.left + r.width / 2 - box.left
    const y = r.top + r.height / 2 - box.top
    const left = g.top + ((g.bottom - g.top) * y) / h
    b.classList.toggle('signal-on-band', x >= left && x <= left + 4 * g.pitch)
  })
}

function decorateLogo(header: Element) {
  const logo = header.querySelector('ytm-home-logo button, ytm-home-logo a, ytm-home-logo')
  if (!logo || logo.querySelector('.signal-wordmark')) return
  logo.insertAdjacentHTML('afterbegin', nouPolicy.createHTML(SIGNAL_HEADER_SVG) as unknown as string)
  logo.setAttribute('aria-label', 'Signal home')
}

function paintHeader(header: HTMLElement) {
  decorateLogo(header)
  let deco = header.querySelector<HTMLElement>(':scope > .signal-aero-deco')
  if (!deco) {
    deco = document.createElement('div')
    deco.className = 'signal-aero-deco'
    deco.setAttribute('aria-hidden', 'true')
    header.prepend(deco)
  }
  const w = Math.round(header.clientWidth)
  const h = Math.round(header.clientHeight)
  if (!w || !h) return
  const key = `${w}x${h}`
  if (deco.dataset.key !== key) {
    deco.dataset.key = key
    deco.innerHTML = nouPolicy.createHTML(aeroSvg(w, h, keepoutsOf(header))) as unknown as string
  }
  markBands(header, w, h)
}

let pending = 0
const resize = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => entries.forEach((e) => paintHeader(e.target as HTMLElement))) : null
const watched = new WeakSet<Element>()

// Cheap: one querySelector per animation frame at most, called from the page's existing MutationObserver.
export function refreshSignalTheme() {
  if (pending || !document.documentElement.classList.contains('signal-aero')) return
  pending = requestAnimationFrame(() => {
    pending = 0
    const header = document.querySelector<HTMLElement>('ytm-mobile-topbar-renderer .mobile-topbar-header, .mobile-topbar-header')
    if (!header) return
    if (!watched.has(header)) {
      watched.add(header)
      resize?.observe(header)
    }
    paintHeader(header)
  })
}

export function installSignalTheme() {
  if (isYTMusic) return
  const root = document.documentElement
  if (!root) return
  root.classList.add('signal-aero')
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = signalThemeCss
    ;(document.head || root).appendChild(style)
  }
  refreshSignalTheme()
}
