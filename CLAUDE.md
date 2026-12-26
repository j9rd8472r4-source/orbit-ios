# Magneto for iPhone: the map

One app for one person, sideloaded, with three sides: **Orbit** (music), **Signal** (YouTube) and **Splashdown** (Reddit). The icons at the top left of Home turn the app into another side. Each side is web pages plus Swift; Orbit's are `Web/` and `Orbit/`.
`main` is the newest finished version: start every job from it. Keep this file short and true: change it in the same pull request as the code.

## Rules
- **Usage matters.** Decide first, build once. No cloud build without a clear yes. Test only what you changed while working, everything once at the end.
- **This repository is public.** Nothing secret or personal in code, logs, tests or pull requests.
- **Always an update, never a new app:** bundle id `app.orbit.test`, target and product still named `Orbit`. Bump both version lines of the Orbit target in `project.yml` for each IPA. The one exception is Sputnik, below.
- **Never lose data:** likes, playlists, covers, history and downloads survive every change (`Library.json`, key `orbitLibrary`).
- **Sound first.** Nothing may make songs stutter: no Lock Screen clips while the app is open, moving pictures 20 fps (15 when late), no transitions on `text-shadow`.
- Artist names in lists, playlists and the queue are not links; in the player and page headers they are. Touch targets at least 44 points.
- Haptics for taps and actions only, never for the music. Downloads are removed only in Settings > Library > Downloads > Manage.
- **Design work:** read the rules and guide in `/mnt/project-files/design-kit/` first (project sessions). Show ideas before building a new look.

- **One sound at a time:** whoever starts calls `SideHub.shared.claim`; Signal gives it back when its video closes or you leave. Splashdown never touches the Lock Screen.
- **Nothing may hold back a scroll:** touch listeners on a page that scrolls are passive (pull to refresh uses iOS's own bounce), no `content-visibility` on feed cards.
- **Banners** fade by one class when the direction changes (`Web/sides.js`), never moved per scroll frame, and the notch stays clear.
- **One size on all three sides:** banner rows of 46 and 42 points starting at the notch, the bar 65 plus the home line, slots of 43 beside a song or three thirds, 22-point pixel icons, yellow light. Home is always first, Library or You last; Signal's middle slot stays empty while Shorts is hidden. Change it on every side or not at all.

## Test
`node tests/run.js` runs everything (about 3 minutes). `node tests/run.js quick` takes 8 seconds, `node tests/run.js touch words` only those.

| Name | Checks |
|---|---|
| syntax, search, downloads, covers | scripts parse; search ranking; what is kept offline; playlist covers against the desktop app's own server |
| screens | every page opens, fits 390 and 375 wide, no script errors |
| touch | gestures, taps, the player folding away |
| fresh | pages catch up with the library without jumping, Undo, long lists, search without internet |
| words, artist, reading | lyrics never cover the readouts; the ring of covers; readings of downloaded songs |
| sides | Orbit's icons row, the melting banner, resting while covered |
| signal, signalparts, signalcore | every Signal page and pop-up; its bar, banner and old-library copy; its logic (`tests/signal/`) |
| splashdown | every Splashdown page with made-up posts (`tests/splashdown/run.js`, also with `webkit`) |
| webkit | the main pages in Safari's engine; run it before a build (needs a few apt packages, it says which) |

`SHOTS=/tmp/shots node tests/run.js screens` also saves pictures. Page tests use made-up songs (`tests/pages/demo*.js`). New page test: add a file to `tests/pages/`, it is picked up by itself.
Only an iPhone shows: Lock Screen, sound while locked, real speed, streams.

## Build
Pushing never builds. Swift changed: start `build-ipa.yml` by hand, then fetch the file from its log.
```
gh api -X POST repos/j9rd8472r4-source/orbit-ios/actions/workflows/build-ipa.yml/dispatches -f ref=<branch> -f 'inputs[runner]=macos-15'
python3 tools/ipa.py get <run id> <folder>       # fetches and checks it
python3 tools/ipa.py repack <old.ipa> <folder>   # only Web/ changed since that IPA: no cloud Mac
```
Each run builds both apps, Magneto and Sputnik. 3 to 12 minutes; if `macos-15` queues, use `macos-15-intel`. `-f 'inputs[job]=simulator'` (or `both`) with `-f 'inputs[which]=Sputnik'` (or `Orbit`, or `Sides` for the switch between the three) runs an app in an iPhone simulator instead (up to 45 minutes).
Finished files go in `/mnt/project-files/orbit/Magneto-<version>.ipa`.

## Sputnik, the test app
`app.orbit.sputnik` installs beside Orbit: the same app inside a lime frame, with designs that arrive online. A new look or gesture goes there first, without an IPA; new Swift still needs one.
A design is a flat folder: `design.json` (`id, rev, name, note, needs, css, js`) and files; one with an Orbit file's name replaces it. `node tools/sputnik/publish.mjs <folder> --out <checkout of branch sputnik>` adds it to the signed list, then commit and push that branch. Ask before publishing. The key is outside this repository (project sessions: memory note `orbit-dev.md`).

| File | Does |
|---|---|
| `Sputnik/DesignStore.swift`, `Sputnik.swift` | which design may run and going back when it fails; downloads, watchdog, Mark this moment |
| `Sputnik/Skin.swift`, `Panel.swift`, `CheckUp.swift`, `Dev/checkup.js` | the frame and tag; the panel; the self-test |
| `Sputnik/Ports.swift` | what a design can ask of the phone: `sputnik.call(name, values)` |
| `Orbit/EngineSwitches.swift` | engine parts Sputnik can switch off; Orbit always uses the normal values |
| `Orbit/Diary.swift`, `Redact.swift`, `Probe/probe.js` | Copy everything for Claude (both apps) |
| `Orbit/Backup.swift`, `LibraryFile.swift` | backup file, copies before changes, the 7-day reminder (both apps) |

`tests/sputnik/run.sh` tests the store, the log cleaner and the backup file with Swift on Linux.

## The sides
Each side is its own static Swift module, so equal names never clash; they meet only in `SideKit`. Only the Orbit target has the `SIDES` switch (Sputnik is Orbit alone).

| File | Does |
|---|---|
| `SideKit/SideHub.swift` | who has the sound, the song for the other sides' strips, asking for another side |
| `Orbit/Sides.swift` | the views on top of Orbit's page, the spread between them |
| `Web/sides.js`, `sides.css`, `sides-*.png` | icons row, melting banner, the bottom bar's wheel and its pixel icons, resting while covered (Orbit and Signal load them); `sides-orbit.css` is Orbit's part; Splashdown has its own copies in `SplashdownWeb/` |
| `Signal/*.swift` | Signal's page host, video player, Google sign-in; its files are in Application Support/Signal |
| `Signal/SignalWeb/` | its pages: `video.js` screens, `local.js` backend, `sides-signal.js` and `.css` the Trace, the song strip; `bring.js` the old app's library as text |
| `Signal/MoveBox.swift`, `tools/old-signal/` | "Move to Magneto": the old Signal (3.22.1 = its 3.22 commit plus this patch and file) leaves its library and YouTube sign-in in the keychain, Magneto picks them up; build it with `-f 'inputs[job]=old-signal'` |
| `Splashdown/` | Reddit: `SplashdownSide.swift` is what the shell calls, pages in `SplashdownWeb/` |

## Where things are: Web/
Load order is `index.html`; later CSS wins. Plain scripts with globals, no bundler. `*-term` files are the current pixel look.

| File | Does |
|---|---|
| `app.js` | every page and the bottom bar: `HomeScreen`, `SearchScreen`, `LibraryScreen`, `ArtistScreen`, `AlbumScreen`, `PlaylistScreen`, `SettingsScreen`, `StatsScreen`; `go()`, `push()`, `back()`, `play()`, player state `P` |
| | in it: `el._fresh` = how a page catches up when it comes back into view (`freshen`); `longList` + `restRows` = lists over 80 songs |
| `local.js` | the phone's backend (`orbitLocal.call(name, args)`): library, history, Home feed, downloads, PC sync |
| `yt.js` | YouTube Music: search, artists, albums, radio, stream address |
| `core-search.js`, `core-discover.js`, `core-stats.js`, `core-lyrics.js`, `core-news.js`, `core-matcher.js` | pure logic: search ranking, recommendations, stats, LRCLIB lyrics, news, same-recording check |
| `term.js`, `term.css` | the pixel look's drawing tools and the Home and page-header landscapes; `OrbitStill` = calm mode |
| `find-term`, `rest-term`, `album-term` | Search, Browse, Library shelf; Stats, Settings, pop-ups, empty pages; album header |
| `artist-term`, `artist-letters` | top of an artist page (WebGL ring, moving picture); their name in a font that suits them |
| `player-term` | full player, queue, Connect, lyrics view |
| `land-term`, `dress-term`, `retro-term`, `words-term` | the player's picture: ridges; weather and sky; meters, log and sizes; typed words |
| `vibes-term.js`, `word-sounds.js` | a song's look (7 kinds); syllables and stress |
| `music-ear.js`, `song-ear.js`, `beat-grid.js` | what the picture reacts to: readings, hits and notes, beat |
| `gestures.js` | every swipe, hold and drag |
| `lab.js`, `extras.js` | settings and defaults; sleep timer, Nightstand, stats poster |
| `lyrics.js`, `lyrics-extras.js`, `identity.js`, `meta.js`, `slabs.js` | lyric timing; translations and notes; artist colours and logos; Apple covers and facts; song vibe |
| `theme.css`, `app.css`, `riot.css`, `lab.css`, `v45.css`, `fluid.css` | older layers, still loaded under the pixel look |

In the folder but not loaded: `mars.js`, `mars-figure.js`, `mars.css` (the AI DJ, on hold), `monolith.js`, `scenes.js`, `stage.js` (old player).

## Where things are: Swift and the rest
| File | Does |
|---|---|
| `Orbit/WebShell.swift` | the web view, `orbit://` files and network relay, every message between page and app |
| `Orbit/Player.swift`, `HiddenYTM.swift` | queue, playback, Lock Screen controls; the hidden YouTube Music page that streams |
| `Orbit/Downloads.swift`, `SongEar.swift` | songs kept on the phone; reading them for the moving pictures |
| `Orbit/ArtistLoop.swift` | makes the artist's moving picture |
| `Orbit/LockMotion.swift`, `LockArt.swift`, `LockWords.swift` | Lock Screen lyrics ("Print"), older styles, words while the page sleeps |
| `Orbit/BackgroundSync.swift`, `Spotify.swift`, `Siri.swift`, `Tars.swift` | PC sync in the background; Spotify import; Siri; MARS |
| `Orbit/LiveActivity.swift`, `OrbitWidget/`, `Shared/` | Live Activity, widgets, what they share with the app |
| `Orbit/OrbitApp.swift`, `LaunchSplash.swift`, `Backend.swift`, `Models.swift`, `Theme.swift` | app start, launch screen, the player's calls into `local.js`, song shape, colours |
| `Orbit/VibeAnalyzer.swift` | measures a downloaded song's vibe |
| `Orbit/PhoneTest.swift` | simulator run only, never in the installed app |
| `Orbit/VideoPlayer.swift`, `GoogleSignIn.swift` | old copies, used by nothing here (Signal has its own) |

## Other apps and old versions
- **Desktop Orbit (Windows):** `Desktop/` on branch `claude/project-thread-cipxzw`. Its `web/` has gone its own way: never copy `Web/` over it. When that branch changes, update `DESKTOP` in `tests/run.js`.
- **Signal alone:** the old separate app is on `claude/project-thread-zwud1t` (3.22; 3.22.1 only adds Move to Magneto). `Videos/` is an old copy.
- **Before the tidy-up:** branch `old-main-1.9` is the main version from before 6.5. Other branches are history; don't start from them.
- `sync-web.js` is from before Orbit 6 and would overwrite `Web/`: don't run it.
