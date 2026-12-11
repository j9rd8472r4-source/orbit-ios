# Orbit for iPhone

A standalone music app: it works anywhere, with no PC. It searches and streams YouTube Music itself (AAC, played natively), and keeps your likes, playlists, plays and stats on the phone. **Linking Orbit on your PC is optional**: it syncs likes, playlists and plays both ways, and a song YouTube won't give the phone directly streams through the PC instead.

## How it's built

- **Native (this repo):** a full-screen web view, audio through AVPlayer (background audio, lock screen and headphone controls, now-playing artwork), the library file (`Library.json` in the app's storage), and the network relay the page uses (`orbit://app/net`: requests made natively, so the browser's cross-site rules don't apply).
- **Screens and backend (bundled in `Web/`):** copied from `orbit-app/phone/` in the desktop project by `node ios/sync-web.js`. `local.js` is the phone's backend (library, history, Home feed, search, sync); `yt.js` talks to YouTube Music; `core-*.js` are the desktop's own search ranking, stats, news and lyrics code.
- **No video (Orbit 1.0):** the Video tab moved out into Signal, which has its own copy of the screens (`orbit-app/signal/`). The native video code (`VideoPlayer.swift`, `GoogleSignIn.swift`) is still compiled into every target because Signal and Videos share the `Orbit/` folder; Orbit's page never calls it.
- **Offline songs (Orbit 1.0):** `Orbit/Downloads.swift` keeps one file per song id (Application Support/Offline). Every played song is kept (oldest-played removed once `app.config.js` `offline.autoMB` is used); songs of downloaded playlists are always kept. `Player.swift` plays a kept file before asking for a stream; the page (`local.js` offline) decides what to keep.
- **Laptop preview:** desktop Orbit › Settings › iPhone › **Open iPhone preview** runs the same screens and backend at the phone's exact size, so changes can be tried without sideloading.

Screen changes now need a rebuild: `node ios/sync-web.js`, commit, push, then sideload the new `.ipa`. Try them in the laptop preview first.

## MARS (Orbit 4.8.1; TARS in 4.8.0)

4.8.1: **MARS mode**. Start him from the MARS card on Home (or his console). He no longer speaks: each line is played as robot beeps (`Orbit/Tars.swift` Beeper, works locked) and typed out as code on screen (`Web/tars.js`, same 40 ms per character). While he's on air the bottom bar, the player and the Home card turn lime (`Web/mars.css`), the player shows his leg and why he picked the song, **Switch it up** jumps to his next leg, and his console has steering chips that jump to a leg (Familiar, Something new, Deep cuts, Throwback). His body is the slab-and-two-arms design from Nozza's drawing.

TARS is Orbit's broadcast companion: tap the small monolith in the Home header, then **Start a broadcast**. He plans about an hour of your own music in four legs (Familiar, Explore, Deep, Home; `Web/local.js` tarsPlan, each pick with a real reason) and says one short line between legs, over the song's opening with the music ducked. His only settings are **humour** and **honesty**, dragged along the two rows of his display. No microphone and no chat.

- `Web/tars.js` writes his lines from the plan and the two settings (nothing invented: every number comes from your history), and draws his body, display and the caption shown while he talks. `Web/tars.css` is his look: an original stepped graphite monolith (a wide core with the display between two hinged fins), not a copy of the film prop.
- `Orbit/Tars.swift` speaks them with the best installed stock English voice (Settings › Accessibility › Spoken Content › Voices › English: download an Enhanced or Premium voice such as Evan or Nathan for a better one). It holds the lines by song, so a broadcast keeps talking with the phone locked. Playing anything else ends it; the music never stops.
- Like the other screens, `tars.js` and `tars.css` belong in `orbit-app/phone/` too, so `sync-web.js` doesn't drop them.

## Link a PC (optional)

1. PC: Orbit › **Settings › iPhone** › tick **Let the Orbit iPhone app use this PC**.
2. Phone: **Library › Link a PC**, enter an address shown there (e.g. `192.168.1.20:47800`) and the code, allow **Local Network**.
3. Away from home: Tailscale on both and the `100.x.x.x` address, or just let it sync next time you're home.

After the first code it reconnects by itself: the phone remembers all the PC's addresses (home and Tailscale) and syncs on launch, whenever you come back to the app, every 2 minutes and after changes. The PC's plays come over too, so stats match on both. Likes, playlists and their songs merge both ways (adds and removals); phone plays are copied to the PC as iPhone plays. Playlists are matched by name, so renaming one on one side makes a new one on the other.

## The Videos app (second app)

A simple, YouTube-style video app (videos only, iPhone and iPad), built from the same Swift code with the `VIDEOS` switch (`project.yml` target **Videos**, bundle id `app.videos.simple`). Screens: `Videos/Web` (copied from `orbit-app/phone-videos/` plus `signal/yt.js` and `signal/local.js` by `sync-web.js`). Icon: `Videos/make-icon.js`. The cloud build makes **Videos.ipa** (artifact **Videos-ipa**) next to Orbit.ipa.

## The Signal app (third app)

Signal is now the shared app for the user and their mum. Its bottom navigation is Home, Shorts, Create and You, with a Home/Subs/Music/Live/More row in the styled design. Signed-in sections use native requests with WebKit's account cookies; YouTube's private response shape may change. The native player uses Signal controls, and watch progress is stored locally. Comments are read-only, Save keeps a local list, and rating opens YouTube. Create opens the YouTube website for uploading. Test these on the iPhone after building. The Videos target is legacy.

The workflow reads the Signal version from the built app and names its file `Signal-<version>.ipa` and artifact `Signal-<version>-ipa`. Bump the version and build in `project.yml`. Keep the bundle ID `app.signal.videos` for Sideloadly updates.

Current source version is Signal 1.38 (build 43), with the O2A Home wordmark, blue subscription dots, HD-first thumbnails, quicker previews, a preloaded You tab and the native Counter Orbit buffering indicator.

The shared video app in the styled look: its own screens in `orbit-app/signal/` (copied to `Signal/Web` by `sync-web.js`, which adds `mode.js`), target **Signal**, bundle id `app.signal.videos`. The native account handler is built only with the `SIGNAL` switch. Cookies are used for signed-in browsing and subscriptions; streams remain anonymous. Icon: `node Videos/make-icon.js signal`. Artifact **Signal-ipa**.

Signal's icon choices: `node Signal/make-icons.js` draws them (Signal/Assets.xcassets/<Name>.appiconset, previews in Signal/icons); the build includes them as alternate icons and You › App icon switches.

## Build and install

Every push to `main` builds an unsigned `Orbit.ipa` on a cloud Mac (`.github/workflows/build-ipa.yml`; artifact **Orbit-ipa**). Install with Sideloadly using your Apple ID, then on the phone: Developer Mode on, and trust your Apple ID under VPN & Device Management. Free Apple IDs: reinstall every 7 days, limited installs per week.

## Files

| File | Role |
|---|---|
| `project.yml` | XcodeGen spec (bundle id `app.orbit.test`, iOS 16+, background audio, bundles `Web/`) |
| `sync-web.js` | Copies the screens and shared code from `orbit-app` into `Web/` |
| `Orbit/OrbitApp.swift` | App entry |
| `Orbit/WebShell.swift` | Web view, `orbit://` scheme (bundled files + network relay), library file, bridge to the player |
| `Orbit/VideoPlayer.swift` | Videos (Video tab): full-screen AVPlayerViewController on YouTube's HLS stream, picture in picture, background/screen-off play, lock-screen controls, reports progress to the page |
| `Orbit/GoogleSignIn.swift` | TEST: YouTube sign-in with your Google account (Library › YouTube sign-in) and a check of who YouTube sees |
| `Orbit/Backend.swift` | The player's calls into the page's backend (stream address, radio, history) |
| `Orbit/Player.swift` | Queue, AVPlayer, shuffle/repeat, autoplay, history, lock screen, feeds the Live Activity |
| `Orbit/LiveActivity.swift` | Starts, updates and ends the Orbit Live Activity from Player (no state of its own); the cover colour |
| `Shared/OrbitActivity.swift` | The Live Activity's data and its Play/Next/Previous buttons (iOS 17+, run in the app) |
| `OrbitWidget/OrbitLiveActivity.swift` | The Lock Screen banner and Dynamic Island layouts |
| `Orbit/Models.swift`, `Theme.swift` | Track shape, colours |
| `OrbitWidget/OrbitWidget.swift` | Home-screen widgets (small, medium, large); registers the Live Activity |
| `Shared/NowPlaying.swift` | What the app shares with the widgets (app group `group.app.orbit.test`) |
| `Entitlements/` | App group for app and widget (stamped by the build's ad-hoc signing) |

## Gestures and the Live Activity

Gestures live in `orbit-app/phone/gestures.js` (Signal has its own copy in `orbit-app/signal/`). Every gesture also has a button. The Orbit Live Activity (iOS 16.2+; buttons on iOS 17+) sits beside the native Now Playing controls, which iOS keeps for itself: the Lock Screen media player, Control Center and AirPods controls can't be restyled, only fed (title, artist, cover, progress). Turn the activity off in iOS Settings › Orbit › Live Activities. iOS only lets an app start one while it is open, so it appears when you start music in Orbit and then follows it in the background.

## Limits

Streaming uses YouTube's own APIs, which change from time to time. If songs stop playing on the phone, linking the PC keeps them playing (through the PC's engine, which updates itself) until the app is updated.
