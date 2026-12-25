# Orbit for iPhone

A standalone music app: it works anywhere, with no PC. It searches and streams YouTube Music itself, and keeps your likes, playlists, plays, stats and downloads on the phone. **Linking Orbit on your PC is optional**: it syncs likes, playlists, covers and plays both ways.

The screens are web pages in `Web/`; the sound, the Lock Screen and the files are Swift in `Orbit/`. **[CLAUDE.md](CLAUDE.md) is the map:** what each file does, the rules, and how to test and build.

## Link a PC (optional)

1. PC: Orbit › **Settings › iPhone** › tick **Let the Orbit iPhone app use this PC**.
2. Phone: **Library › Link a PC**, enter an address shown there (e.g. `192.168.1.20:47800`) and the code, allow **Local Network**.
3. Away from home: Tailscale on both and the `100.x.x.x` address, or just let it sync next time you're home.

After the first code it reconnects by itself: the phone remembers all the PC's addresses (home and Tailscale) and syncs on launch, whenever you come back to the app, every 2 minutes and after changes. The PC's plays come over too, so stats match on both. Likes, playlists and their songs merge both ways (adds and removals); phone plays are copied to the PC as iPhone plays. Playlists are matched by name, so renaming one on one side makes a new one on the other.

## Install

Sideloadly signs the unsigned `Orbit-<version>.ipa` with your Apple ID. Then on the phone: Developer Mode on, and trust your Apple ID under VPN & Device Management. With a free Apple ID the app stops opening after 7 days, until it is installed again; installing over the old one keeps everything.

## Limits

Streaming uses YouTube's own APIs, which change from time to time. If songs stop playing on the phone, linking the PC keeps them playing (through the PC's engine, which updates itself) until the app is updated.
