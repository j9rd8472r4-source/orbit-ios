# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner and their family. These are personal apps, sideloaded rather than published. Orbit is mainly for the owner; Signal is shared by the owner and their mum.

## Product Purpose

- **Orbit** (iPhone): a standalone music app. It searches and streams YouTube Music, and keeps likes, playlists, plays and stats on the phone. MARS is its built-in AI DJ.
- **Signal** (iPhone and iPad): a video app built on YouTube, with signed-in browsing and subscriptions.
- **Videos** is legacy. Leave it alone unless asked.

## Positioning

Orbit works anywhere without a PC. Linking Orbit on a PC is optional: it syncs likes, playlists and plays both ways, and streams a song the phone can't get directly.

## Operating Context

- Each app is a full-screen web view inside a native Swift shell. Audio, video, lock-screen controls, widgets and the Live Activity are native.
- Orbit's screens are in `Web/`; Signal's are in `Signal/Web/`. They are separate copies of the screens.
- Pushes to `main` build unsigned apps, which are installed with Sideloadly. Screen changes need a rebuild and reinstall to reach the phone.
- Desktop Orbit has an iPhone preview that runs Orbit's screens at phone size.

## Capabilities and Constraints

- **Source of the screens (recommended default, not confirmed by the owner):** treat the `orbit-app` folder in the desktop project as the source. It is not in this repository. `sync-web.js` deletes and rewrites `Web/`, `Signal/Web/` and `Videos/Web/` from it, so any edit made to those folders here must also be copied back to `orbit-app`, or the next sync removes it. Say so whenever such an edit is made.
- Orbit has no video tab or video playback; that belongs to Signal. Short, muted, looping clips behind artist page headers are the exception.
- MARS plays one endless mix of songs. His lines are text only: he has no voice and never interrupts the music. The person steers him by touching his on-screen screens (tap to switch it up, hold to pick a vibe or stop him), with no typing.
- In the car and on Apple Watch, Orbit appears through the system Now Playing controls, its Live Activity (CarPlay Dashboard on iOS 26, watch Smart Stack) and the Orbit Drive widget. The CarPlay Dashboard view is display only. There is no separate CarPlay or watch app: the free Apple ID used for sideloading doesn't allow one.
- Scrolling must stay smooth: no scroll-driven transforms and no non-passive listeners on scrolling areas.
- Every gesture must also have a button.
- iOS's own media controls (Lock Screen player, Control Center, AirPods) can't be restyled, only given a title, artist, cover and progress.
- In Signal, comments are read-only, Save keeps a local list, and rating and uploading open YouTube.
- Orbit is iPhone only. Both apps are portrait, apart from full-screen video and Signal on iPad.

## Brand Commitments

- Names: Orbit and Signal. Each keeps its own look. Orbit's AI DJ is MARS.
- Signal's icon choices are in `Signal/Assets.xcassets/`; Orbit's icon is in `Orbit/Assets.xcassets/`.

## Product Principles

- Orbit must stay fully useful without a PC.
- Keep Orbit and Signal distinct: music in one, video in the other.
- Gestures are shortcuts, never the only way to do something.
