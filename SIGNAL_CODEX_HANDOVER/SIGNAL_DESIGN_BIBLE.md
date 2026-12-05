# Signal design bible: Dark Aerospace

Source of truth: original Signal `app.css` (the `html.video-only` Dark Aerospace blocks, 2.34–2.45), `aero.js`,
`signal-header.svg`, `signal-loader.svg` (copies in [ORIGINAL_SIGNAL_DESIGN_SOURCE/](ORIGINAL_SIGNAL_DESIGN_SOURCE/)),
the owner's approved packs (SIGNAL_Dark_Aerospace_Final, Settings design C, card and playback contrast, channel compact
header) and the coordinator's recorded decisions. In 5.0 the tokens live in `content/signal-theme.ts` (`SIGNAL_TOKENS`)
and `components/signal/tokens.ts`; keep both identical.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| header | `#13101E` | aerospace field, toolbar, sheets, toasts, Settings panels, search field |
| feed | `#080808` | page background, launch, status frame |
| brand | `#FFFF00` | signal yellow: cards, chips, icons, Subscribe, tab bar, links |
| brand2 | `#FFF000` | the card's lower half and comment teaser (subtle two-tone) |
| ink | `#101010` | text and icons on yellow |
| text | `#FFFFFF` | primary text on dark |
| meta | `#B8B8B8` | secondary text, values, chevrons in Settings |
| muted | `#7E7990` | placeholders ("Search YouTube"), legends |
| line | `#35303F` | hairlines, panel outlines, dividers (inset 13 pt on the watch page) |
| panel2 | `#1d1930` | pressed rows, pills in the toolbar, skeletons |
| separator | `#0A0812` | thin dark lines between streaks |
| streaks | `#FF2020` `#FFD500` `#00D975` `#00CFFF` | red, yellow, green, cyan, always in that order, left to right |
| byline on yellow | `#5b5b45` | views and age on a card (channel name stays ink, 650) |

## Type

- Inter (variable, OFL; `assets/fonts/Inter.ttf`). Titles 750 17 px / 1.28, letter-spacing −0.01 em. Channel names
  650 14.5 px. Views and dates 400 13.5 px. Chips 700 16 px. Section headings 800 12 px uppercase, +0.04 em, yellow.
- The SIGNAL wordmark is outlined artwork (from Anton) inside `signal-header.svg`, never live text.

## The aerospace field (aero.js)

- **Home geometry:** `s = min(width, 440)`; streak top-left at `w − s·170/712`, bottom-left at `w − s·324/712`, pitch
  `s·53/712`, separator width `s·1.2/360`. The art is pinned to the right edge and never grows past a phone's width.
  In 5.0 YouTube's 48 pt topbar shows the bottom 48 pt of a 140 pt field, so the streak angle stays the approved one
  (about 0.6 across per 1 down) instead of flattening (`lib/signal-aero.ts headerGeometry`).
- **Play / status geometry (360 × 44):** top `w − s·95/360`, bottom `w − s·123/360`, pitch `s·27/360`.
- **Stars:** seeded LCG (`seed 47`, `n = n·1664525 + 1013904223 mod 2³²`), never on the streaks, never under the logo,
  buttons, clock or indicators (keep-outs), a few four-point sparkles, slight warm/cool tints, density falling off downward.
- **Border E:** four equal solid 2 pt segments in streak order, full width: under the header, above the video, above
  History. In 5.0: `.mobile-topbar-header::after` and the sheets' top edge.
- **Icons on a streak** turn ink (aero.js markBands): the header's buttons whose centre falls on the band get
  `.signal-on-band`. Buttons inside the search pill never do.

## Components

| Component | Spec |
| --- | --- |
| Home header | Header tile + SIGNAL wordmark (109 × 34) at left, stars, streaks at right, yellow icons, border E |
| Search field (Search B) | `#13101E`, 1.5 pt yellow inset outline, radius 20, white 17 px text, muted bold placeholder, yellow ✕ and icons |
| Category chips | yellow bold text, no fill; the chosen one a yellow pill with ink text |
| Video card | thumbnail with square top corners, yellow label below with 10 pt bottom corners, 10 pt side margins, 15 pt gap; title ink 750; channel ink 650; views/age `#5b5b45`; ink ⋮ |
| List row (playlist, library) | dark page, white 650 title, grey meta (not a card) |
| Tab bar (approved original) | one yellow pill, 66 pt high, 2.5 pt ink outline, radius 33, 4 pt × 4 pt hard black shadow; the open tab an ink oval with a yellow filled icon |
| Watch page | white title, grey meta, yellow outline action icons, yellow Subscribe (ink label, dark 2.5 pt clearance, 1.3 pt yellow ring, 4 pt offset shadow); Subscribed (State C): `#080808` fill, yellow label with outline check, ring kept |
| Comments card | yellow, radius 14, no outline; the teaser `#FFF000` |
| Page header buttons | Play all, signed-out Subscribe, Sign in: yellow pills with ink 750 labels |
| Page tabs | the open tab and its bar yellow |
| Sheets | `#13101E`, border E along the top, `#35303F` lines between rows, yellow icons |
| Toasts | `#13101E` with a hairline; action yellow; confirmations for your own taps hidden |
| Placeholders | `#1d1930`, pulsing 1.3 s ease-in-out alternate |
| Status strip (app) | play geometry field over the clock: stars, streaks, separators (`SignalStatusStrip`) |
| Toolbar (app) | `#13101E`, yellow icons, pills `#1d1930` with `#35303F` outline |
| Settings (app) | `#080808` page, `#13101E` panels with `#35303F` outline, yellow section headings, `#080808` icon wells |
| Customisation rows | `#13101E`, radius 14, 1 pt `#35303F`, padding 8.5 × 12, yellow 20 pt icon, white 600 15 px name, `#B8B8B8` 700 12 px value, chevron |
| Customisation chips | 3 columns, 29 pt, radius 11, 2 pt yellow border; yellow with ink text, chosen ink with yellow text; ● marks the default |

## Rules of taste

- Yellow carries the chrome; dark carries content. No gradients except the field and border E.
- Outlines on three things only (2.37): the avatar in the comment composer, the channel avatar, Subscribe.
- Avoid outline + hard offset shadow + big round corners together. Exception approved by the owner: the original tab bar.
- Nothing shrinks when pressed except pills, chips, toolbar and header buttons (0.96). Thumbnails and cards never shrink.
- No popups confirming what you just did ("Added to…", "Subscription added"); failures still show.
- The launch starts blank and never makes a sound or takes the audio session.
