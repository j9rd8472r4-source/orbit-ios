# Testing and diagnostics

Three kinds of evidence, never mixed: **unit checks** (pure code, Node), **desktop renders** (real m.youtube.com in
headless Chromium with an iPhone user agent — a simulation), **iPhone measurements** (the owner's device, the
diagnostics export).

## 1. Unit checks (CI runs them before every build)

```powershell
node --test tests/signal-5.node.mjs tests/signal-diagnostics.node.mjs tests/signal-preload.node.mjs
```

`tests/signal-5.node.mjs` (new in 5.0):
- Customisation: the approved defaults, twelve controls, every default a valid style, no duplicate styles.
- Stored choices are checked: junk, a style from another group, "none" where the off choice is Plain pill, extra keys.
- aero geometry: the Home streak angle in a 48 pt bar equals the 140 pt reference; pinned right; wide screens capped.
- Starfield: seeded (same twice), off the streaks, out of keep-outs.
- Shoot from Black: the three CSS easings against a brute-force cubic-bezier, every keyframe at its times, each streak's
  delay, and the Reduce Motion still frame.

`tests/signal-diagnostics.node.mjs` now also checks the Expo config: bundle id, 5.0 / 500, Dark interface style.
Result on 5 December 2026: **19 of 19 pass** (Node 26 locally; CI uses Node 22).

The upstream `bun test` suites (`*.test.ts`) need bun, which is not installed on the Windows machine and is not run in
CI; `states/settings.test.ts` was not extended for that reason.

## 2. Desktop render harness

```powershell
node tests/render/signal-render.mjs
```
```powershell
node tests/render/signal-render.mjs watch --fx
```

Bundles `content/main.ts` with esbuild, opens Home, results, watch, a channel, You and a playlist on real
m.youtube.com (needs network), checks the theme is on, the header decoration drew and the page threw no errors, and saves
screenshots to `tests/render/out/` (git-ignored). `--fx` also plays every player effect and both button overlays through
`window.SignalFx` and screenshots their frames. Finds Edge on Windows or `CHROME=<path>` elsewhere.

Result on 5 December 2026: all six pages and all eleven effect steps pass. Screenshots: [SCREENSHOTS/](SCREENSHOTS/).
What it cannot show: iOS timing, haptics, the React Native shell (status strip, toolbar, Settings, launch), Inter
inside WKWebView, PiP, or the signed-in pages.

The desktop preload fixture (`tests/desktop-preload-fixture.mjs`) and selection simulation from 4.5/4.6 are unchanged
and still apply to playback preparation.

## 3. iPhone checks (the owner, under 30 minutes)

Install Signal-5.0.ipa beside 4.7 is not possible (same bundle id); keep the 4.7 IPA to roll back.

| Min | Check | Pass when |
| --- | --- | --- |
| 0–2 | Play music in another app, then cold-launch Signal | music keeps playing; screen starts plain black, then Shoot from Black plays once (about 3 s) and fades into Home |
| 2–4 | Look over Home, search, results | header tile + wordmark, stars, streaks at the approved angle; yellow cards; pill tab bar; Inter text |
| 4–8 | Open a video; tap Like, Save, Subscribe (signed in) | overlays play on touch-down; light taps; unsubscribing gives a medium tap; no "Added to…" popups |
| 8–11 | Double-tap to skip twice; hold for 2×; tap Next; pause/play | +10 / +20 stack, the 2× chip, warp trail, hyperspace pause; video keeps playing smoothly |
| 11–13 | A video with a sponsor segment | "Sponsor in 3" countdown; × keeps watching; "Skipped … UNDO" |
| 13–15 | Settings › Customisation | fits one screen; pick a style, its row updates; Reset to defaults works |
| 15–17 | Turn on Reduce Motion, relaunch | launch is one still frame; effects off |
| 17–20 | Leave the app with a video playing; PiP and lock-screen controls | same as 4.7 |
| 20–28 | Normal use: 8 videos from Home and search, cold and warm | note any start over 5 s |
| 28–30 | Settings › Export diagnostics, share the JSON | file received |

From the export, compare with 4.7's: tap-to-first-frame median and P90/P95 per cohort, `content-injected` timing, and
misses by reason. Report the numbers as iPhone measurements, separate from the desktop figures in
[PERFORMANCE_AND_RELIABILITY](PERFORMANCE_AND_RELIABILITY.md).
