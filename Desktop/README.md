# Orbit desktop (Windows)

Source of the Windows Orbit app. The live copy is on Nozza's PC at `C:\Projects\SoftwareProjects\Orbit\orbit-app\`
(installed by `Orbit\build.ps1` into `%LOCALAPPDATA%\Programs\Orbit`). This folder mirrors it so changes are reviewed and kept.

## 4.0 (December 2026)

The window shows the iPhone app's screens: `orbit-app/web/` is a copy of this repo's `Web/` (copy it after every Web change).
`orbit-app/desktop/` plays the part of the iPhone app's native side:

- `shell.js`: the `orbit://app/` scheme (screens, `/net` relay, Spotify = iPhone only), the window, library file
  `%APPDATA%\orbit\desktop-library.json`, IPC.
- `ytm.js` + `preload-ytm.js`: hidden YouTube Music window (port of `Orbit/HiddenYTM.swift`), ad/tracking requests blocked,
  ad fields pruned, Orbit's song in Windows' media flyout, media keys to Orbit's queue.
- `web/desktop.js`: `window.webkit.messageHandlers.orbit` shim, the player (port of `Orbit/Player.swift`, YouTube Music path),
  the link to this PC's own library, the **Pair phone** chip and Settings › Pair your iPhone. `web/desktop.css`: window layout.

Library: the window links to the PC's library (`orbit.db`) through a loopback copy of the phone link
(`127.0.0.1:47801`, same protocol 3 as the phone), so `orbit.db` stays the hub the phone pairs with on port 47800.
Desktop plays are stored with device `desktop` (local.js `window.orbitDevice`), phone plays `iphone`.

Run from source on the PC: `node_modules\electron\dist\electron.exe orbit-app --user-data-dir=<temp copy>`.
`--classic` opens the old desktop screens. Tests: `node --test tests/` (needs `phone/` = a copy of `Web/`).
