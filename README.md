# Orbit for iPhone

A thin native app around **Orbit on your PC**. The PC does the work (search, streams as AAC, Home feed, likes, playlists, history, lyrics, stats) over your Wi-Fi, or from anywhere through Tailscale. iPhones can't run yt-dlp.

## How it's built

- **Native (this repo):** pairing with the PC (address + code, code in the Keychain), a full-screen web view, and audio through AVPlayer (background audio, lock screen and headphone controls, now-playing artwork).
- **Screens (on the PC):** every screen is `orbit-app/phone/` in the desktop project, served by the PC at `/app/`. The app loads them each time it opens, so **screen changes reach the phone without reinstalling**.
- **Laptop preview:** desktop Orbit › Settings › iPhone › **Open iPhone preview** runs the same screens at the phone's exact size (iPhone 16 Pro by default; 16 Pro Max and 16 too) and plays audio in the window. Try changes there before they reach the phone.

Only changes to the Swift code here need a new `.ipa` and a sideload.

## What it does

Home (mixes, new releases from your artists, trending, charts, news), search, artist and album pages, Liked songs, playlists (create, rename, delete, add, remove), Recently played, Stats, a full player (scrubbing, shuffle, repeat, queue, karaoke lyrics), song menus, autoplay of similar songs, background audio and the lock screen. Plays are logged to the PC as iPhone plays.

Needs the PC on, with Orbit open and iPhone access turned on. No offline mode yet.

## Connect the phone

1. PC: Orbit › **Settings › iPhone** › tick **Let the Orbit iPhone app use this PC** (allow Orbit on private networks if Windows asks).
2. Phone: open Orbit, enter one of the addresses shown (e.g. `192.168.1.20:47800`) and the code, tap **Connect**, allow **Local Network**.
3. Away from home: Tailscale on both, then use the `100.x.x.x` address.

The code is the only key; ten wrong codes lock a device out for ten minutes; **New code** disconnects every phone. Wi-Fi traffic isn't encrypted; Tailscale's is.

## Build and install

Every push to `main` builds an unsigned `Orbit.ipa` on a cloud Mac (`.github/workflows/build-ipa.yml`; artifact **Orbit-ipa**). Install with Sideloadly using your Apple ID, then on the phone: Developer Mode on, and trust your Apple ID under VPN & Device Management. Free Apple IDs: reinstall every 7 days, limited installs per week.

## Files

| File | Role |
|---|---|
| `project.yml` | XcodeGen spec (bundle id `app.orbit.test`, iOS 16+, background audio, local network) |
| `Orbit/OrbitApp.swift` | App entry: pairing screen or the web shell |
| `Orbit/PairView.swift` | First-run connection screen |
| `Orbit/WebShell.swift` | Web view + bridge: page commands to the player, player state back to the page, error screen |
| `Orbit/Player.swift` | Queue, AVPlayer, shuffle/repeat, autoplay, history, lock screen |
| `Orbit/Server.swift` | Pairing, Keychain, API calls, stream and screen URLs |
| `Orbit/Models.swift`, `Theme.swift` | Track shape, colours |
