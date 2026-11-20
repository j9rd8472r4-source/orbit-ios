# Orbit for iPhone: simplified test build

A small SwiftUI app to prove the iPhone route end to end and to build on later. It searches Audius (a free, public catalogue of artist-uploaded music) and plays it, with background audio and lock-screen controls. It needs no server. It is **not** the YouTube Music catalogue yet; that needs the "home server" step below.

What works: search, tap to play, play/pause, previous/next, a progress bar, auto-advance, Orbit colours and the approved app icon, playback with the screen locked, lock-screen and headphone controls.
What doesn't exist yet: likes, playlists, history, the Home feed, queue editing, shuffle/repeat, YouTube Music results.

## Get it onto your phone (Windows, no Mac needed)

An iPhone app can only be built on a Mac, so GitHub builds it for you on a free cloud Mac, and Sideloadly installs it.

**1. Put this folder on GitHub** (one-off). Create an empty repository, then from inside the `ios` folder:

```bash
git init -b main
git add .
git commit -m "Orbit iOS test build"
git remote add origin https://github.com/<you>/orbit-ios.git
git push -u origin main
```

Use a **public** repository for free cloud-Mac minutes. Private repositories get a small monthly allowance, and Mac minutes count ten times. The folder holds no secrets (no keys, no personal data).

**2. Build the .ipa.** On the repository's **Actions** tab, pick **Build Orbit.ipa**, then **Run workflow** (it also runs on every push). After a few minutes, open the finished run and download the **Orbit-ipa** artifact. Unzip it to get `Orbit.ipa`. The file is unsigned on purpose.

**3. Install with Sideloadly.** Install iTunes and iCloud from apple.com (not the Microsoft Store versions) and Sideloadly. Connect the iPhone, drag `Orbit.ipa` into Sideloadly, enter your Apple ID and press **Start**. A free Apple ID works.

**4. Trust it on the phone.** Settings › Privacy & Security › turn on **Developer Mode** (restart), then Settings › General › VPN & Device Management › your Apple ID › **Trust**.

A free Apple ID's apps expire after **7 days**: repeat step 3 with the same file to renew. Your data isn't affected. (A paid developer account removes that.)

## Layout

| File | Role |
|---|---|
| `project.yml` | XcodeGen spec: bundle id `app.orbit.test`, iOS 16+, iPhone only, background audio |
| `Orbit/OrbitApp.swift` | App entry; creates the shared `Player` |
| `Orbit/ContentView.swift` | Search screen, results list, mini player |
| `Orbit/Player.swift` | AVPlayer queue, now-playing info, lock-screen commands |
| `Orbit/Audius.swift` | Audius search and stream URL |
| `Orbit/Theme.swift` | Colours copied from `app.config.js` |
| `Orbit/Assets.xcassets` | The approved "Skewed Cut" icon (`assets/brand/ios/Orbit-AppIcon-1024.png`) |
| `.github/workflows/build-ipa.yml` | The cloud build |

## Next steps (in order)

1. **Home server provider.** The desktop app's resolver (yt-dlp + YouTube Music) can't run on an iPhone. Expose it from the PC over HTTP (reachable via Tailscale), then add a second source beside `Audius.swift` that calls it. See "Future iPhone version" in `../docs/ARCHITECTURE.md`.
2. Likes and playlists, synced with the desktop database or kept on the phone.
3. Artwork on the lock screen, interruption handling (calls), shuffle and repeat.
4. Port the Home feed and the Stage waves.

## Not verified

This was written on Windows and has not been compiled: the first cloud build may reveal a Swift or project error. If the Actions run fails, open the failed step's log and send it to Claude.
