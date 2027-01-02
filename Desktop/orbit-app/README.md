# Orbit app source

This is the editable source for the installed Windows Orbit app. The approved name, app icon, and Browse icon mapping are documented in `../handoff/Orbit_Approved_Branding_and_Browse_Icons/README.md`.

## Run from source

- Install Node.js and Python 3.10.
- Run `npm install` and `npm start` from this directory.
- The music engine uses `yt-dlp[default]` and `ytmusicapi`. The in-app engine update installs these packages.

## MARS, the DJ (2 January 2027)
Home's first tile starts him. He types one line, plays a set of four songs, then comes back with a line and the next set, for as long as you listen. "New set" in the bar starts the next one now; hold it (or right click) to ask for something or to stop him. Two Nexts in a row change the set too, and playing anything else ends it. The normal player stays: he looks over the top of the cover and never covers it or the lyrics.

- `desktop/web/mars-mind.js`: what he picks and when (no page in it; `tests/mars.test.js`). The next set goes into Orbit's own queue while this one plays, so there is no gap and it works minimised.
- `desktop/web/mars-term.js` and `.css`: his tile, his place in the bar, the full player. `STANDS = false` keeps him from standing up at a new set. `desktop/web/mars-art.js` draws him.
- His lines are only true ones (your plays, the month you played it, never played). "Loud" and "slow" go by the look Orbit gave a song when it heard it (vibes-term.js), or the artist's genre at Apple. His own plays are kept in localStorage `orbit.mars`, so they don't count as your favourites for his next picks. Your stats count them as always.

## A look for every song (23 December 2026)

The full player always shows the same land: the queue as ridges, with the song as a record planet that crosses the sky (`ridges` in `album-term.js`, `sky()` in `player-fx.js`). Its shape is never changed. `desktop/web/vibes-term.js` gives each song one of seven looks, and `OrbitDress` draws around the land: weather that suits the look (quiet: snow; acoustic: fireflies; dreamy: twinkling stars; pop: squares that jump on the beat; rap: embers; rock: rain and embers; electronic: streaks of stars), light on the horizon that is the sound's own spectrum, notes as joined-up stars, the singer's melody as a line out of the planet, and a moon that circles the ring once a bar. The look comes from the genre Apple lists for the song (`meta.js`), what the music does (`music-ear.js`) and the words. The button at the top of the picture changes it for one song.

`desktop/web/retro-term.js` is the old computer in the picture. `typist()` types each syllable out behind a cursor as it is sung, in VT323 (SIL Open Font License 1.1), and sets how hard it flares (`--g`) and jumps (`--x`); the glow is in `vibes-term.css`. `readouts()` draws the crosshair, the meters, the log and the waveform over the picture. The log (`watch()`) is never empty: it reacts to play, pause, skip, back, restart, a jump in the song and the volume, counts down to the words, marks the time, choruses and the beat, and lists what is heard. `zone()` gives the words the largest place that is free of the planet and the readouts. Both use `measures()`, so change sizes there. The cover in the side panel (`side-term.js`) has the same lettering, without the readouts.

## Exact lyric timing and the song's score (23 and 24 December 2026)

`desktop/lyric-ear.js` listens to the playing song in a process of its own. It matches the known lyrics to the voice, down to the syllable, and writes the score that the moving picture plays. The models and onnxruntime are not in this repository. Put them in `%APPDATA%\orbit\ear\`; each one that is missing only leaves its own part out:

- `mms-int8.onnx`: Meta's MMS forced aligner, 8-bit (hears letters; CC BY-NC 4.0, for personal use).
- `phones-int8.onnx`: wav2vec2-lv-60-espeak-cv-ft, 8-bit (hears speech sounds; Apache 2.0). From huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX, `onnx/model_int8.onnx`.
- `beat-small.onnx`: Beat This, small (the beat and the bar; MIT). From huggingface.co/jenila-ai/beat-this-small0-onnx, `beat_this_small0.onnx`.
- `kim2.onnx`: Kim Vocal 2 (separates the voice; optional, runs on the graphics chip through DirectML).
- `node_modules\onnxruntime-node` and `node_modules\onnxruntime-common`.
- `desktop/pitch.onnx` (SwiftF0, MIT) is small enough to be in the repository.

How a time is found: `lyric-sounds.js` gives the sounds and syllables of a word (`sounds.gz`, from the CMU dictionary; rules for the rest). `lyric-align.js` finds the path that fits what each listener heard. `lyric-solve.js` puts the two together: where they agree, the time stands; where they don't, the line is done again between words that are sure, and if that doesn't help it is shown by word or by line instead of by syllable (`how`: 2, 1, 0). `lyric-shape.js` measures how loud the voice is. Every syllable also gets the moment its vowel comes and how hard it is sung (0 to 1), which is when and how strongly it lands on screen.

Measured on the first 80 seconds of 24 JamendoLyrics songs with hand-made word times (line times moved by up to 0.3 s at random). On the 9 songs that the numbers were not set on, 5.5 put 69% of words within 0.05 s and 89% within 0.1 s; 5.6 puts 78% and 93%. The set has word times only, so syllables inside a word are not measured.

Before a line has been heard, its words are a guess (`spread()` in `web/lyrics.js`: by syllables, at an ordinary pace), or the word times that came with the lyrics when LRCLIB has them (`timed()` in `core/lyrics.js`; only the spacing inside a line is taken, the lines stay where they are, and a file that squeezes words together or wanders against the lines is refused). Four things make real times come sooner: the listener is opened when a song is asked for; on battery the first three parts of the next song are heard in advance; words are timed before their line is over when the singer is about to reach them (`sofar`); and the long listen (without the music in the way) never starts, or goes on, while a part of the playing song has not been heard at all (`ahead()`, `waits()`). Whether the times run late is told from the first two lines or more (`late()`).

Taking the voice out runs on the graphics chip, which also draws every window: with it Orbit went up to three seconds without a new frame while scrolling, and a tenth of a second without it. So it only runs while Orbit is out of sight and nobody has touched the PC for a minute (`better()`). The rest of the time one listener hears the voice through the music: 81% of words within 0.1 s instead of 89%, brackets sung in turn 70% instead of 85% (18 songs). Two listeners through the music were worse than one (76%).

Words in brackets are backing voices. They are timed together with their line, in the place where they are written, and the path may leave a bracket out (`opt` and `skip` in `lyric-align.js`). One that isn't sung in its turn is looked for at the sides of the singing (left minus right), where backing voices are and the lead is not; that needs the voice taken out, so only when plugged in. On screen a bracket goes by its own time, not by its line's (`backs()` in `web/lyrics.js`).

Measured on 17 JamendoLyrics songs (up to 150 s of each), with what was on screen at the moment each word was sung. Words more than 0.3 s off in the first 8 s of singing, before and after: next in the queue on battery 32% and 7%, picked by hand 36% and 21%; with a source that runs 0.8 s late 61% and 12%, 68% and 40%. Real line endings put in brackets, 18 songs: 51% and 83% within 0.1 s (50% and 78% on 6 songs the numbers were not set on), and 2 to 5% of brackets that nobody sings get a time. Another singer's phrases laid over the lead: 6% and 69% when spread to the sides; in the middle they are not found. In three pop songs with a choir, none of 21 brackets could be read: those go right after the lead's last word, which is within 0.3 s for 72% of line endings (31% before). Tried and dropped: placing them where the voice gets loud again, which was worse.

How the picture uses the music: `music-ear.js`, `drive()`, gives each part of the music one job, whatever the look: the beat carries the movement, kick and bass are weight, the singer is the light the eye follows, a new section opens the scene, the snare is a short accent, notes are small things. At most three lead at a time, calm songs swell instead of hitting, and there are never more than three bright flashes a second. Without the listening process the beat is worked out from the page's own measurements (`beat-grid.js`).

Without the models the lyrics keep their usual timing. What is found is kept in `%APPDATA%\orbit\lyric-times\` and `song-scores\`, one file per recording; the sound itself is never saved.

## Moving artists (2 January 2027)

**Ready-made first** (`desktop/artist-ready.js`). Apple Music's public page of an artist names a looping video for many of them, and album pages name moving covers. Orbit looks the artist up by name, for any artist. Whatever Apple has goes before anything made here; then a clip made here, a photo made here, the turning cover. An artist Apple has nothing for is asked about again after two weeks, and so is one with only a cover. Apple's playlist covers are switched off (`lists` in `createReady`): only their title band moves. A wide video fills the top with the name on its lower edge; a cover is shown whole on the right with the name beside it, since many have lettering of their own.

**There at the click** (2 January 2027). The video has to be there before the page is, so nothing waits for Apple when it can be avoided:

- Apple cuts every video into pieces of 3 to 5 s, in every quality at the same pictures. Each artist gets an *opener*, the first piece in light HEVC 1080p (1 to 2 MB, `<id>.open.mp4`). It is fetched for artists whose name or picture is on the screen (three at a time, newest first), for who the pointer rests on, and from 20 s after the start for everybody in the library (400 at most).
- The sharpest version the screen can show (up to 4K) follows piece by piece while the opener plays, and takes the place of light pieces that aren't on the screen (`pour` in `artist-stage.js`, Media Source). When the line is slow the light pieces come first, so it never waits; when it goes, what is there loops. The sharp one is kept whole for the next time (`<id>.ready.mp4`), and for the 40 most played it is fetched ahead.
- While the pointer rests or presses, the video is put at its first picture out of sight, the page's data is fetched and the name is drawn. The click only puts them in their place, without the slide and the fade.
- Small things go first: a large download stands still while an opener or a lookup is under way, and a page that can't be seen fetches nothing.
- Apple's own still of a video isn't used: it is made when asked for and took 1.0 to 2.3 s, longer than the first pictures of the video. HEVC because light HEVC 1080p (2.8 Mbit/s) was closer to the 4K original than the best H.264 1080p (9.9 Mbit/s): SSIM .984 against .980.
- `%APPDATA%\orbit\artists\` holds 2 GB at most; the sharp versions of artists not opened for the longest go first.

Measured in silent test copies on the laptop, plugged in, 9 to 15 Mbit/s, never visited before, 2.5 s on the screen before the click: moving after 2.4 to 4.3 s in 5.11.2 (6 artists), 0.07 to 0.17 s for 7 of 8 now and 0.74 s for the other. Clicked 0.7 s after an artist first appears: 0.5 to 1.7 s, since Apple's pages take 1 to 3 s. Not measured: battery.

**Made here**, for the rest: their name across the page with the artist cut out in front of it (`desktop/web/artist-stage.js`). Everything is kept in `%APPDATA%\orbit\artists\` (2 GB at most):

- **Order.** What is kept is there at once, before the page's own answer: a clip from one of their music videos, or a photo. Otherwise the cover of their most played song turns there as a record, and their photo takes its place as soon as it is ready. An artist without a face to find (helmets, masks, a whole band) is cut out whole from their own photo. The plain photo never shows, and a picture of them never changes into another while it can be seen: a new clip comes in once the page is behind another one, or next time.
- **Choice.** `artist-rules.js` has the iPhone's rules: the artist's own face, sharp, lit, one whole person, steady. Videos are judged by their key pictures first, and only the best seconds are fetched. A clip under 0.5 loses to a good photo.
- **Work.** `artists.js` keeps the queue. `artist-maker.html` is a hidden page (video decoding and encoding); `artist-eye.js` is a process of its own with the lowest priority and two threads (faces and outlines). Both go one step up while somebody waits for a photo. Both close after two idle minutes. A song that is starting and the lyric listener go first. Clips of opened artists wait in `todo.json` until they are made, also over a restart. They are made on battery too: slowly at the lowest priority while the PC is used, quicker once nobody has touched it for 40 seconds. With Windows' energy saver on (`energy.js`, also while plugged in) only the latter. Photos nobody asked for yet are prepared only while plugged in. `log.txt` says what was made, put aside or refused, and why. None of it uses the graphics chip: decoding, encoding and the models run on the processor.
- **Models** (not in this repository) go in `%APPDATA%\orbit\ear\artist\`, next to the lyric listener's onnxruntime. Without them the page has the name and the turning cover:
  - `face_detection_yunet_2023mar.onnx` (0.2 MB, MIT), huggingface.co/opencv/face_detection_yunet
  - `face_recognition_sface_2021dec.onnx` (38.7 MB, Apache 2.0), huggingface.co/opencv/face_recognition_sface
  - `rvm_mobilenetv3_fp32.onnx` (15.0 MB, GPL 3.0), github.com/PeterL1n/RobustVideoMatting, release v1.0.0

**The name** (`desktop/web/artist-pick.js`, `artist-fonts.js`, `artist-letters.js`). Nobody is listed by name. `artist-pick.js` reads the text about the artist that comes with their page, their kind of music, years and cover colours as traits, and matches those with what each of about 200 fonts and 26 looks feels like; the name decides between near ties, so an artist always gets the same. The looks are sharp (gold, chrome, neon, stone, old screens and printers, record sleeves); big dots only go to names whose traits ask for pixels. `artist-letters.js` draws the name once for each size into a canvas, in two colours of their cover that stand out from the picture behind, with a dark ring round the letters. Only the chosen font is loaded, from the app. The choice is kept in `orbit.desk.artistLooks`, and with the colours in `orbit.desk.artistTops`, so a second visit has the name before the page's answer. Thai, Arabic and Korean names have fonts of their own; Japanese and Chinese share one (DelaJP) in different looks; other alphabets use the system's. To add a font, see the top of `artist-fonts.js`. Notices are in `desktop/web/FONT-LICENSES.txt`.

## iPhone access (21 November 2026)

Settings › iPhone › **Let the Orbit iPhone app use this PC** starts `main/phone-server.js` on port 47800 (all network interfaces; off by default). The iPhone app (`../ios`) pairs with an address and the 10-character code shown there. Every request needs the code; 10 wrong codes from one address lock it out for 10 minutes; **New code** disconnects every phone. The phone may call only the catalogue, Home feed and library functions listed in `CALLS`, and every track it sends is cleaned (`cleanTrack`) before it reaches the database or the resolver. Streams for the phone are AAC (`engine.phoneResolver`, yt-dlp format 140) with their own stream cache (`aac:` keys) and their own loopback proxy; the desktop still plays Opus. Tests: `node --test tests/`.

## Lyrics, Stats, Stage cover, iPhone preview (21 November 2026)

- **Artist photos removed.** The web photo lookup, face checker, bundled photos and photo controls are gone; artist pages, search and the player bar use the catalogue pictures. The engine installs only `yt-dlp[default]` and `ytmusicapi`.
- **Lyrics (karaoke):** the mic button in the player bar (or L) opens `renderer/js/views/lyrics.js`: synced lyrics from LRCLIB (`core/lyrics.js`, cached in the database), current line lit and centred, click a line to jump. Plain lyrics show without timing.
- **Queue panel:** tabs for Queue and Recently played (`renderer/js/queue-panel.js`).
- **Stage cover:** only clicking the player bar's cover enlarges it on the Stage; the Stage button and V open the Stage without it; clicking the enlarged cover hides it and keeps the Stage open (`flyPhoto` in `renderer/js/waves.js`).
- **Stats:** `db.stats` adds sessions, streaks, habits, weekday and hour heatmap, weekly time, a year calendar, on repeat, forgotten favourites, new discoveries and a PC/iPhone split (`history.device`, added in place; phone plays are marked `iphone`). Figures are drawn in `renderer/js/statviz.js`: your top artists in orbit, a listening clock, light-trail wave, waveform, with hover readouts.
- **Phone screens:** `phone/` (index.html, app.js, app.css) is the iPhone app's whole UI, served by the phone server at `/app/` (no code needed for these files; `/app/theme.css` is built from `app.config.js`). The iPhone app shows it in a web view and plays audio natively, so a screen change reaches the phone the next time the app opens, without reinstalling. **Settings › iPhone › Open iPhone preview** shows the same screens at the phone's exact size (iPhone 16 Pro by default) and plays audio in the window; preview plays aren't logged.
- Dev aid: `APP_SHOT_VIEW=stats` with `APP_SHOT` screenshots a given screen. Tests: `node --test tests/` (phone server, lyrics, stats).

## Phone UI revamp (21 November 2026, later)

`phone/app.js` and `phone/app.css` were redesigned in the app's signal style: a time-of-day Home with filter chips, a quick-play grid and a "pick up where you left off" card; Browse tiles (from `app.config.js` via `/app/tiles.json`) and recent chips in Search; a Library with All/Playlists/Artists/Albums chips, sort, grid or list and a Create sheet; artist, album and playlist headers with a blurred artwork backdrop tinted by the cover's colour (`tintOf`, read from a 24 px copy when the image host allows it); animated equalizers on the playing song; a tilted-cover full player with animated signal bars; skeleton loaders; screen slide transitions; a listening dial and weekday bars in Stats. Settings: the sidebar icon is a real cog, and the iPhone model picker shows drawn phone outlines. These are served by the PC, so the phone needs no reinstall for any of it.
