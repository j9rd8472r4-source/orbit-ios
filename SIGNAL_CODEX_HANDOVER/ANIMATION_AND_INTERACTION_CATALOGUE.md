# Animation and interaction catalogue

All values come from original Signal's code (motion.js, fxlib.js, player-fx.html, app.css, video.js, signal-loader.svg)
unless marked **5.0**. Reduce Motion (iOS) turns every style to None: icon swaps, plain pills, the plain spinner, and
the launch becomes one still frame for 0.7 s.

## Launch: "Shoot from Black" (signal-loader.svg 2.36 → `components/signal/ShootFromBlack.tsx`, `shoot-timeline.ts`)

Native splash: plain `#080808`, no image. Then a 90 × 160 field (slice-fitted to the screen), one 3.2 s cycle:

| Element | Keyframes (fraction of 3.2 s) | Easing | Delay |
| --- | --- | --- | --- |
| Stars (71, fixed) | opacity 0 → 1 over 0–10 %, hold, 1 → 0 over 86–97 % | linear | 0 |
| Streaks ×4 (red, yellow, green, cyan; 4.97 wide) | dash offset L → 0 over 0–20 % (L = 160.28) | cubic-bezier(.4,0,.2,1) | 0.45 / 0.61 / 0.77 / 0.93 s |
| Streak heads (white, 3.98 wide, dash .08 L) | offset .08 L → −.92 L over 0–20 %, opacity 1 → 0 over 20–24 % | cubic-bezier(.4,0,.2,1) | same as streak |
| S, four strokes (20.5 #080808, 16 yellow, 10.4 #13101E, 4.8 yellow) | dash offset L → 0 over 22–52 % (L = 133.53) | ease-in-out | 0 |
| Wave 1 | opacity 0 → 1 over 52–60 % | ease-out | 0 |
| Wave 2 | opacity 0 → .7 over 57–65 % | ease-out | 0 |
| Everything but the stars | opacity 1 → 0 over 86–97 % | linear | 0 |

Shown 3.1 s, then the overlay fades over 0.25 s and unmounts; a 4 s timer removes it regardless. Runs on the UI thread
(reanimated worklets), so it never waits on JavaScript or the WebView loading the first page. No sound, no audio session.

## Buttons: the motion pack (motion.js → `content/original-signal/motion.ts`)

Touch-down starts the effect; if the touch turns into a scroll (pointercancel, or pointerup off the button) it plays
back. Turning off plays the lighter "off" duration. State is YouTube's own (Tonal class / `aria-pressed`); the overlay
finishes when YouTube's button changes, or after a 4 s safety. Signed out (`LOGGED_IN === false`): no animation.

| Style | On / off (ms) | Style | On / off (ms) |
| --- | --- | --- | --- |
| overload | 620 / 500 | nova | 520 / 460 |
| shatter | 560 / 440 | beacon | 380 / 380 |
| glitch | 420 / 360 | eclipse | 600 / 500 |
| mosh | 560 / 440 | orbit | 720 / 620 |
| static | 520 / 420 | lift | 620 / 520 |
| crt | 600 / 480 | hyper | 420 / 320 |
| warp | 340 / 280 | boom | 400 / 320 |
| trail | 460 / 360 | sling | 480 / 400 |
| broadcast | 380 / 380 | iris | 460 / 460 |
| wipe | 480 / 480 | pinch | 560 / 560 |
| flip | 560 / 560 | roll | 440 / 440 |

Subscribe takes Glitch, Space, Classic or None; Like/Dislike and Save take Glitch, Space or None. Defaults: Overload ×3.
Unsubscribing is watched for 10 s after the tap (YouTube asks to confirm) and plays the off version when it happens.

## Player effects (player-fx.html + fxlib.js → `content/signal-player-fx.ts`)

The stage is an 844 × 390 reference box scaled to the player (`k = width / 844`), see-through and touch-through, inside
`#player-container-id`. It plays no media and makes no requests.

| Control | Trigger in 5.0 | Default | Notes |
| --- | --- | --- | --- |
| Previous / Next | pointerdown on YouTube's prev/next buttons | Warp trails | glyph 28 pt |
| Play / Pause | play/pause event within 700 ms of a touch | Hyperspace | glyph 44 pt |
| Autoplay, Captions, Fullscreen | — | None | styles kept in Customisation; see MIGRATION_CHECKLIST |
| Skip ±10 s | a 4–16 s seek within 600 ms of a touch | Hyperspace | taps within 900 ms stack (+10, +20…); badge leaves 0.9 s after the last |
| Hold for 2× | playbackRate ≥ 2 while a finger is down | Fast-forward | YouTube's hold starts the rate; off when the rate drops |
| Buffering | `waiting` lasting > 150 ms while playing | Streak chase | YouTube's spinner hidden while a Signal style is on; exit pops into Pause only when controls show |
| Sponsor skip | SponsorBlock segment reached | Streak tab | 3 s countdown; × keeps watching (remembered per segment); tap skips now; "Skipped 1:04 · UNDO" seeks back |

Seek badge exit: 760 ms removal. Sponsor countdown ticks each 1000 ms; the skipped pill stays 2.6 s; its entrance is
260 ms `cubic-bezier(.2,.8,.2,1)`.

## Press feedback (app.css → `content/signal-interactions.ts`)

| Interaction | Timing |
| --- | --- |
| Press-in (tab bar items, chips, header buttons, Subscribe) | scale .96 in 0.06 s; release 0.18 s cubic-bezier(.2,.8,.2,1); colours .15 s |
| Watch-page button shading (2.42) | a 38 pt round patch, currentColor at .16 opacity, grows from .55 in .16 s cubic-bezier(.2,.8,.2,1) (opacity .1 s); released 90 ms after the finger lifts, fading .38 s ease-out |
| Like / Dislike landing pop | scale 1 → 1.18 → 1 over .25 s ease-out when pressed state turns on |
| Cards and thumbnails | never shrink (2.42) |
| Placeholders | opacity .55 ↔ 1, 1.3 s ease-in-out alternate |
| App Settings rows / chips (**5.0**) | rows scale .985 and `#1d1930` while pressed; chips scale .96 |

## Haptics (video.js `buzz`, WebShell.swift "haptic")

| Moment | Style |
| --- | --- |
| Tap on a button, card, chip, tab, suggestion, menu link | light |
| Subscribed → unsubscribing | medium |
| Skip ±10 s, Hold for 2×, sponsor skip, Play/Pause effect | light |
| Customisation pick or reset (**5.0**) | light |

Never from a parked spare view, a hidden page, or while the app is not active.
