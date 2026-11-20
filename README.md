# Orbit for iPhone

The iPhone client for Orbit. It uses **Orbit on your PC** as its engine: search, streams, Home feed, likes, playlists and history all come from the desktop app over your Wi-Fi, or from anywhere through Tailscale. iPhones can't run yt-dlp, so the PC resolves each song and streams it to the phone as AAC.

**What it does:** Home (mixes, new releases from your artists, trending, charts, news), search (artist first, songs, artists, albums), artist and album pages, Liked songs, your playlists (create, rename, delete, add, remove), Recently played, a full player (scrubbing, shuffle, repeat, queue with "Up next"), song menus (play next, add to queue, like, add to playlist, song radio, go to artist or album), autoplay of similar songs at the end of the queue, background audio, and the lock screen with artwork. Plays are logged to the PC, so the desktop's Stats include your phone listening.

**What it needs:** the PC on, with Orbit open and iPhone access turned on. With the PC off, nothing plays (there's no offline mode yet).

## Connect the phone to the PC

1. On the PC: Orbit › **Settings › iPhone** › tick **Let the Orbit iPhone app use this PC**. If Windows asks, allow Orbit on **private networks**.
2. Settings shows one or more addresses (e.g. `192.168.1.20:47800`) and a code (e.g. `ABCDE-FGHJK`).
3. On the iPhone, open Orbit, enter one address and the code, and tap **Connect**. Allow **Local Network** access when iOS asks.

**Away from home:** install [Tailscale](https://tailscale.com) on the PC and the iPhone and sign in to both with the same account. Settings then also lists a `100.x.x.x` address, which works from anywhere. The plain Wi-Fi address only works at home.

**Security:** the code is the only thing that lets a device in. It's stored in the iPhone's Keychain. Ten wrong codes from one device lock it out for ten minutes. **New code** in the desktop Settings disconnects every phone. Traffic on your Wi-Fi isn't encrypted; Tailscale's is. iPhone access is off by default, and the PC answers nothing on the network while it's off.

## Build and install (Windows, no Mac)

Every push to `main` builds an unsigned `Orbit.ipa` on a free GitHub Mac (`.github/workflows/build-ipa.yml`). Download the **Orbit-ipa** artifact from the run on the **Actions** tab, unzip it, and install it with **Sideloadly** using your Apple ID. On the phone: Settings › Privacy & Security › **Developer Mode** on, then Settings › General › VPN & Device Management › your Apple ID › **Trust**. A free Apple ID's install lasts 7 days; reinstall the same file to renew (your library is on the PC, nothing is lost).

## Layout

| File | Role |
|---|---|
| `project.yml` | XcodeGen spec: bundle id `app.orbit.test`, iOS 16+, iPhone only, background audio, local-network permission |
| `Orbit/OrbitApp.swift` | App entry, tabs (Home, Search, Library), bar colours |
| `Orbit/Server.swift` | Pairing, Keychain, `call(name, args)` to the desktop API, stream URLs |
| `Orbit/Player.swift` | Queue, AVPlayer, shuffle/repeat, autoplay, history, lock screen and remote commands |
| `Orbit/Library.swift` | Liked songs and playlists (stored on the PC) |
| `Orbit/Models.swift` | The desktop's JSON shapes |
| `Orbit/Route.swift` | Navigation routes and `navigate` for song menus |
| `Orbit/HomeView.swift`, `SearchView.swift`, `DetailViews.swift`, `LibraryView.swift` | Screens |
| `Orbit/NowPlayingView.swift` | Mini player, full player, queue |
| `Orbit/PairView.swift` | First-run connection screen |
| `Orbit/Components.swift`, `Theme.swift` | Shared views and the Orbit palette |

The desktop side is `orbit-app/main/phone-server.js` (allow-list of calls, pairing code, lockout, AAC stream forwarding).

## Not yet

Offline downloads, the Stage waves, Stats on the phone, artist photos (the phone shows catalogue art), and CarPlay.
