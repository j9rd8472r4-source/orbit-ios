# Orbit Nova update 3.0.3 (43)

This IPA updates Orbit 3.0.2 in place when signed under the same Apple ID and effective bundle identifiers as the existing install. It uses Orbit's original app ID app.orbit.test, widget ID app.orbit.test.widget, shared group, keychain service, background task ID and widget kind. Install over the current app without deleting it. The Home Screen display name becomes Orbit Nova. Phone installation and data retention were not tested on a device.

The source and build remain on experiment/orbit-nova. The earlier standalone IPA and existing releases are unchanged.

# Orbit Nova 0.1.0

Experimental iPhone sibling pinned to Orbit 3.0.2 build 42. App ID app.orbit.nova, widget app.orbit.nova.widget, and separate iOS sandbox, app group, keychain service and background task. Pairing with the same Orbit PC is optional and can deliberately sync the selected library.

- Ultraviolet, Ion Glass, Ember, Graphite and Riot Classic finishes.
- Eclipse, Aurora, Observatory, artwork wash, Pulse landscape and static listening spaces. Automatic selection follows the track ID. Use the radio-wave icon in Now Playing to cycle spaces.
- Monolith or a lightweight print sleeve. Theatre, Print and Plain lyrics, keyboard lyric seeking and a ±1-second display delay. Word shading is estimated from line timing.
- Floating, Console or opaque dock with reorderable destinations, compact collection rows, a scene motion switch and a reset in Settings / Nova Studio.
- Nova-specific launch art, icon and branch-only IPA workflow.

The source engine, audio routes, transport and library are inherited. New scenes animate only during foreground playback while the player artwork is visible. The existing Pulse landscape is decorative. The slab falls back to static artwork without WebGL. Providers, native lifecycle, power, and system controls need physical-device verification.

Run node --test tests/nova.test.cjs for local tests. The Nova workflow packages Orbit-Nova-0.1.0.ipa as an Actions artifact. It is ad-hoc stamped and requires signing with the same sideload process used by Orbit.

