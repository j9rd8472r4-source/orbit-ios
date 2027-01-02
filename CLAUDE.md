# Orbit for iPhone: the map

Music app for one person, sideloaded. The screens are web pages in `Web/`; the sound, Lock Screen and files are Swift in `Orbit/`.
`main` is the newest finished version: start every job from it. Keep this file short and true: change it in the same pull request as the code.

## Rules
- **Usage matters.** Decide first, build once. No cloud build without a clear yes. Test only what you changed while working, everything once at the end.
- **This repository is public.** Nothing secret or personal in code, logs, tests or pull requests.
- **Always an update, never a new app:** bundle id `app.orbit.test`. Bump both version lines of the Orbit target in `project.yml` for each IPA. The one exception is Sputnik, below.
- **Never lose data:** likes, playlists, covers, history and downloads survive every change (`Library.json`, key `orbitLibrary`).
- **Sound first.** Nothing may make songs stutter: no Lock Screen clips while the app is open, moving pictures 20 fps (15 when late), no transitions on `text-shadow`.
- Artist names in lists, playlists and the queue are not links; in the player and page headers they are. Touch targets at least 44 points.
- Haptics for taps and actions only, never for the music. Downloads are removed only in Settings > Library > Downloads > Manage.
- **Design work:** read the rules and guide in `/mnt/project-files/design-kit/` first (project sessions). Show ideas before building a new look.

## Test
`node tests/run.js` runs everything (about 90 seconds). `node tests/run.js quick` takes 8 seconds, `node tests/run.js touch words` only those.

| Name | Checks |
|---|---|
| syntax, search, downloads, letters, lyrics, covers | scripts parse; search ranking; what is kept offline; which lettering an artist gets; which lyrics a song gets and when its words come; playlist covers against the desktop app's own server |
| screens | every page opens, fits 390 and 375 wide, no script errors |
| touch | gestures, taps, the player folding away |
| player | the picture is there for every song, whatever its cover does; folding lays it out once |
| artist-film | Apple's own looping video on top of an artist page: the piece kept on the phone moves at once, the sharp stream takes over, rests when unseen, what happens without one |
| pull | pulling a screen past its top never shows an empty strip |
| artist-load | the top of an artist page: a ready video shows at once, nothing else comes before it or replaces it; artists prepared ahead |
| fresh | pages catch up with the library without jumping, Undo, long lists, search without internet |
| egg | the hidden dancer comes and goes with his song (`EGG_PARTS=<egg-parts.js>` for the real drawing) |
| dj, mars | what MARS picks, skips, a locked phone, going on after closing; his tile, line, head and button on three screen sizes |
| words, artist, reading | lyrics never cover the readouts; the top of an artist page; readings of downloaded songs |
| webkit | the main pages in Safari's engine; run it before a build (needs a few apt packages, it says which) |

`SHOTS=/tmp/shots node tests/run.js screens` also saves pictures. Page tests use made-up songs (`tests/pages/demo*.js`). New page test: add a file to `tests/pages/`, it is picked up by itself.
Only an iPhone shows: Lock Screen, sound while locked, real speed, streams.

## Build
Pushing never builds. Swift changed: start `build-ipa.yml` by hand, then fetch the file from its log.
```
gh api -X POST repos/j9rd8472r4-source/orbit-ios/actions/workflows/build-ipa.yml/dispatches -f ref=<branch> -f 'inputs[runner]=macos-15'
python3 tools/ipa.py get <run id> <folder>       # fetches and checks it
python3 tools/ipa.py add <that file> <folder>    # the private pages; always, before sending it
python3 tools/ipa.py repack <old.ipa> <folder>   # only Web/ changed since that IPA: no cloud Mac
```
Each run builds both apps, Orbit and Sputnik. 3 to 12 minutes; if `macos-15` queues, use `macos-15-intel`. `-f 'inputs[job]=simulator'` (or `both`) with `-f 'inputs[which]=Sputnik'` runs an app in an iPhone simulator instead (up to 45 minutes). `-f 'inputs[job]=artists' -f 'inputs[names]=A, B'` makes those artists' pictures with the app's own code on a Mac (`tests/artist-mac.sh`): use it after a change to the artist pictures, the simulator can't cut people out.
Finished files go in `/mnt/project-files/orbit/Orbit-<version>.ipa`.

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
| `Orbit/Backup.swift`, `LibraryFile.swift` | backup file, copies before changes, the 7-day reminder (both apps); `Leftovers` hands out copies of what Magneto's Signal and Splashdown kept in Application Support. Never delete those folders |

`tests/sputnik/run.sh` tests the store, the log cleaner and the backup file with Swift on Linux.

## Where things are: Web/
Load order is `index.html`; later CSS wins. Plain scripts with globals, no bundler. `*-term` files are the current pixel look.

| File | Does |
|---|---|
| `app.js` | every page and the bottom bar: `HomeScreen`, `SearchScreen`, `LibraryScreen`, `ArtistScreen`, `AlbumScreen`, `PlaylistScreen`, `SettingsScreen`, `StatsScreen`; `go()`, `push()`, `back()`, `play()`, player state `P` |
| | in it: `el._fresh` = how a page catches up when it comes back into view (`freshen`); `longList` + `restRows` = lists over 80 songs; `stretchy` = what shows when a screen is pulled past its top |
| `local.js` | the phone's backend (`orbitLocal.call(name, args)`): library, history, Home feed, downloads, PC sync |
| `yt.js` | YouTube Music: search, artists, albums, radio, stream address |
| `core-search.js`, `core-discover.js`, `core-stats.js`, `core-lyrics.js`, `core-news.js`, `core-matcher.js` | pure logic: search ranking, recommendations, stats, LRCLIB lyrics and word times (`fit`), news, same-recording check |
| `term.js`, `term.css` | the pixel look's drawing tools and the Home and page-header landscapes; `OrbitStill` = calm mode |
| `find-term`, `rest-term`, `album-term` | Search, Browse, Library shelf; Stats, Settings, pop-ups, empty pages; album header |
| `artist-term` | top of an artist page: Apple's video, a moving cover, or the WebGL cut-out; the name at its foot. `warm` gets the first piece ready on touch-down, `ahead` and `around` beforehand |
| `artist-pick.js`, `artist-fonts.js`, `artist-letters.js` | the artist's name: which font and look suit them (from their description, genre, era); the list of fonts (`F-*.woff2`, licences in `FONT-LICENSES.txt`); drawing it. The same files are on the desktop |
| `player-term` | full player, queue, Connect, lyrics view |
| `land-term`, `dress-term`, `retro-term`, `words-term` | the player's picture: ridges; weather and sky; meters, log and sizes; typed words |
| `egg.js`, `egg-puppet.js`, `egg-motion.js` | the hidden dancer of Gangnam Style, from the desktop app. His drawing, `egg-parts.js`, is private: it lives in `/mnt/project-files/orbit/private-web/` and only `tools/ipa.py add` or `repack` puts it in the file |
| `mars-mind.js`, `mars-art.js`, `mars-term.js` | MARS the DJ: what he plays and when (no page in it; the same file is on the desktop); how he is drawn; his tile, his place in the bar and the player. Sets wait in Orbit's own queue, three ahead, so a locked phone plays on. `STANDS = false` keeps him from standing up at a new set. His own plays are in localStorage `orbit.mars` |
| `vibes-term.js`, `word-sounds.js` | a song's look (7 kinds); syllables and stress |
| `music-ear.js`, `song-ear.js`, `beat-grid.js` | what the picture reacts to: readings, hits and notes, beat |
| `gestures.js` | every swipe, hold and drag |
| `lab.js`, `extras.js` | settings and defaults; sleep timer, Nightstand, stats poster |
| `lyrics.js`, `lyrics-extras.js`, `identity.js`, `meta.js`, `slabs.js` | lyric timing (`spread`: the guess; `backs`: words in brackets); translations and notes; artist colours and logos; Apple covers and facts; song vibe |
| `theme.css`, `app.css`, `riot.css`, `lab.css`, `v45.css`, `fluid.css` | older layers, still loaded under the pixel look |

In the folder but not loaded: `monolith.js`, `scenes.js`, `stage.js` (old player).

## Where things are: Swift and the rest
| File | Does |
|---|---|
| `Orbit/WebShell.swift` | the web view, `orbit://` files and network relay, every message between page and app |
| `Orbit/Player.swift`, `HiddenYTM.swift` | queue, playback, Lock Screen controls; the hidden YouTube Music page that streams |
| `Orbit/Downloads.swift`, `SongEar.swift` | songs kept on the phone; reading them for the moving pictures |
| `Orbit/ClipParts.swift`, `ArtistPhotos.swift` | looks up Apple's own looping artist video or a moving album cover for any artist, live (`scene`; streamed, never made) and which first piece of it to keep (`opener`; `ArtistLoop.keep` stores it, checked with `tests/opener.mp4`); reads only the useful seconds of a music video (key pictures first); good photos from Apple Music and Deezer when no video will do |
| `Orbit/ArtistLoop.swift`, `ClipCheck.swift`, `FaceMatch.swift` | makes the artist's moving picture; which shots make sense; is it the artist or somebody else (`swiftc -parse-as-library Orbit/ClipCheck.swift Orbit/FaceMatch.swift Orbit/ClipParts.swift Orbit/ArtistPhotos.swift tests/clip-check.swift`, runs on Linux) |
| `Models/SameFace.mlpackage` | the face comparison, made by `tools/same-face.py` (OpenCV's SFace, Apache-2.0). Without it nothing is refused |
| `Orbit/LockMotion.swift`, `LockArt.swift`, `LockWords.swift` | Lock Screen lyrics ("Print"), older styles, words while the page sleeps |
| `Orbit/BackgroundSync.swift`, `Spotify.swift`, `Siri.swift`, `Tars.swift` | PC sync in the background; Spotify import; Siri; MARS |
| `Orbit/LiveActivity.swift`, `OrbitWidget/`, `Shared/` | Live Activity, widgets, what they share with the app |
| `Orbit/OrbitApp.swift`, `LaunchSplash.swift`, `Backend.swift`, `Models.swift`, `Theme.swift` | app start, launch screen, the player's calls into `local.js`, song shape, colours |
| `Orbit/VibeAnalyzer.swift` | measures a downloaded song's vibe |
| `Orbit/PhoneTest.swift` | simulator run only, never in the installed app |
| `Orbit/VideoPlayer.swift`, `GoogleSignIn.swift` | used by Signal, not by Orbit |

## Other apps and old versions
- **Desktop Orbit (Windows):** `Desktop/` on branch `claude/project-thread-cipxzw`. Its `web/` has gone its own way: never copy `Web/` over it. When that branch changes, update `DESKTOP` in `tests/run.js`.
- **Magneto** (Orbit, Signal and Splashdown in one app): shelved 1 January 2027, kept on `claude/project-thread-d7km5z`. Version 1.0.0 (build 125) has the same bundle id, so every Orbit build number stays above 125.
- **Signal:** newest on `claude/project-thread-zwud1t`. The `Signal/` and `Videos/` folders here are old copies.
- **Before the tidy-up:** branch `old-main-1.9` is the main version from before 6.5. Other branches are history; don't start from them.
- `sync-web.js` is from before Orbit 6 and would overwrite `Web/`: don't run it.
