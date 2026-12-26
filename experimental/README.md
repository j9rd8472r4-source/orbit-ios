# Signal Experimental

Signal 3.22's pages on top of YouTube's real app, which runs underneath and does the playing. A separate app
(`app.signal.experimental`); Signal itself is not changed by anything in this folder.

| Folder | Does |
|---|---|
| `web/build.js` | copies `Signal/Web` and changes only what must differ; stops if a line it changes is no longer there |
| `web/layer.js`, `experimental.*` | the page's side of the layer, and the "Player checks" page |
| `layer/Engine.m` | talks to YouTube's own classes: open, play, seek, state |
| `layer/Player.swift`, `Surface.swift` | Signal's player with YouTube's picture in it: places, full screen, small player, menus, captions |
| `layer/views.js` | copies the player's looks and effects from `Orbit/VideoPlayer.swift` and `PlayerFX.swift` while building |
| `layer/Layer.swift` | Signal's window over YouTube's app, "Back to Signal" |
| `layer/Playback.swift`, `Bridge.swift` | tells the page what the player does, measures each start; the page's messages and files |
| `assemble.py` | on your own computer: YTKACE's YouTube IPA + the layer = the IPA to install |
| `icon/make.py` | every size of the icon, and the header and start screen, from `Signal-yellow-1024.png` |
| `tests/` | `test_assemble.py`; `pages.js` (icon, Home refresh, small player messages, in a browser); `smooth.js` (opening, the video box's shape, every choice frame by frame, sorts, Shows, members-only, live chat, connected pages); `run-sim.sh` tries the layer over a stand-in app (Mac only) |

**Never put YouTube's app in this repository, in a build or in a log.** The repository is public.

Pushing a change to the layer builds it on a cloud Mac; `SignalLayer.dylib.gz` comes out of the log as base64.
If YouTube's app is updated, the names used in `Engine.m` must be checked against the new version.
