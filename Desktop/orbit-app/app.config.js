// ============================================================================================
//  APP SETTINGS — the one place to customise the app. Change a value, restart the app
//  (or re-run build.ps1 for the installed copy). No other file needs editing for anything here.
//  `npm test` checks this file is valid and that the app name isn't hard-coded anywhere else.
// ============================================================================================
module.exports = {
  // Internal id: names the data folder (%APPDATA%\<id>), the library database and the engine folder. Lowercase letters/digits/dashes.
  // Changing it would start an empty library, so when you rename the app: put the old id in `legacyIds` and the app moves the
  // old data folder and database to the new id on first start (main/migrate.js). Nothing is lost.
  id: 'orbit',
  legacyIds: ['cadence'],

  brand: {
    name: 'Orbit',                         // shown in the window, sidebar, shortcuts and Orbit.exe → <name>.exe
    previousNames: ['Cadence'],            // build.ps1 removes the old install and shortcuts under these names
    description: 'Personal music player',  // shortcut tooltip
    icon: 'assets/Orbit-5.0.ico',               // window/taskbar/shortcut icon: "Record planet" (5.0). A new icon needs a new file name: Windows keeps the old picture otherwise
    mark: 'assets/Orbit-5.0-64.png',          // the small logo in the sidebar
  },

  signal: {
    appearance: {
      toolbar: [['inverted', 'Inverted'], ['broadcast', 'Broadcast console'], ['split', 'Split modules']],
      comments: [['broadcastTerminal', 'Broadcast terminal'], ['accentRail', 'Accent rail'], ['yellowMasthead', 'Yellow masthead']],
    },
    name: 'Signal',
    wordmark: 'signal-header.svg',   // 2.24: "Tile + wordmark" (a small Track Beacon tile, then SIGNAL)
    unreadDot: '#5ea4f5',
    // Signal 2.34 "Dark Aerospace", the only theme (no light mode, no following the phone): brand yellow #FFFF00 on the
    // #080808 feed, #13101E aerospace header, white and #B8B8B8 text. app.css ("Dark Aerospace") holds the rest of the
    // tokens (streak colours, border E). Signal only; Orbit keeps theme.accent.
    // (2.32-2.33 "Selective" #ffc21a; 2.3-2.31 "Afterglow"; 2.0 flat yellow; 1.x signal red.)
    accent: '#ffff00', accentDeep: '#8a8a00', accentSoft: '#ffff00', accentHot: '#ffff00', onAccent: '#101010',
    palette: { bg: '#080808', panel: '#13101e', panel2: '#1d1930', line: '#2b2640', text: '#ffffff', sub: '#b8b8b8', dim: '#8a8a8a' },
    rateLimitFallbackMinutes: 5,
    routeTimeoutSeconds: 5,
    routeQualityFloorKbps: 320,
    routeQualityMaxAgeSeconds: 90,
    slowOpeningKbps: 1400,
    slowOpeningHeight: 360,
    diagnosticLabels: {
      overlap: 'Overlapping requests',
      unmeasured: 'not recorded',
      duplicates: 'repeats after success',
      legacyDuplicates: 'duplicates (includes overlapping requests)',
    },
    previewVisibleFraction: 0.20,
  },

  theme: {
    default: 'dark',                       // 'dark' | 'light' (users can switch in Settings)
    // Bahnschrift ships with Windows 10+ (an industrial DIN-style face with condensed cuts); the rest are fallbacks.
    font: '"Bahnschrift SemiCondensed", "Bahnschrift", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    fontDisplay: '"Bahnschrift Condensed", "Bahnschrift", "Arial Narrow", Impact, sans-serif',   // headings, big type
    fontMono: '"Cascadia Mono", Consolas, "Courier New", monospace',                               // labels, numbers, readouts
    accent: '#ff3322', accentHover: '#ff5a47', onAccent: '#0a0a0a',   // signal red (the icon's bar), its hover, text drawn on it
    ok: '#4fd18b', warn: '#f2c14e', bad: '#ff5d6c',
    radius: '0px',                         // sharp edges on purpose
    cut: '12px',                           // size of the skewed corner cuts (echoes the icon's cut-out)
    dark:  { bg: '#070707', panel: '#0d0d0c', panel2: '#151514', hover: '#1d1d1b', line: '#2b2a27', text: '#ece6d6', sub: '#a29c8c', dim: '#6c685e' },
    light: { bg: '#e8e2d2', panel: '#efe9da', panel2: '#e1dac8', hover: '#d6cfbb', line: '#bdb59f', text: '#0c0c0b', sub: '#4d493f', dim: '#80796a' },
  },

  // The live waves (renderer/js/waves.js): real FFT + waveform of whatever is playing, drawn as light-painted ribbons.
  waves: {
    ambientOpacity: 0.34,                  // how visible the waves are behind the normal screens (Stage view is always full)
    stageKey: 'v',                         // opens the full-screen Stage view
    defaultScene: 'ribbons',               // first scene: 'ribbons' | 'gargantua' | 'pulsar' | 'warp' (the choice is then remembered)
    sceneKey: 'b',                         // cycles to the next scene, anywhere (1-5 pick one directly in Stage)
    fftSize: 2048, smoothing: 0.6,         // analyser resolution / smoothing
    bands: 96,                             // spectrum bands shaping the wave envelope (bass in the middle, treble at the edges)
    passes: 4,                             // strands drawn per ribbon (more = thicker light trail, slower)
    mouseRadius: 0.14,                     // how wide the cursor's pull is, as a fraction of the width
    artWeight: 0.45,                       // 0..1: how much the album artwork's colour steers the palette (the rest follows the sound)
    // Colour follows how bright the song sounds (dark/heavy -> bright/airy). Stops are hues in degrees, blended around the wheel.
    hueStops: [352, 28, 330, 262, 215, 186],
    hueGap: 165,                           // second colour = first hue + this (the blue/yellow pairing)
    traceBars: 240,                        // bars in the player's listened-so-far trace
  },

  text: {
    searchPlaceholder: 'What do you want to listen to?',
    searchHint: 'Search by song, artist or album.',
    homeEmpty: 'Search for any song to start listening.',
    greeting: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' },
    nothingPlaying: 'Nothing playing',
    slowStartHint: 'first play of a song takes a few seconds',
    homeChipAll: 'All',
    // Titles of the Home shelves (keys are fixed; the wording is yours).
    shelfTitles: {
      mixes: 'Made for you', discover: 'New to you', newFromArtists: 'New from artists you listen to', newsMine: 'In the news: your artists',
      trending: 'Trending in {country}', charts: 'Charts', news: 'Music news',
    },
    // Coloured tiles on the empty search screen: each runs `query` when clicked. Edit freely.
    browseTiles: [
      { label: 'Indie', query: 'indie', color: '#6D3E32', icon: 'indie', rotate: -8 },
      { label: 'Hip-hop', query: 'hip hop', color: '#3F5A77', icon: 'hip-hop', rotate: -3 },
      { label: 'Electronic', query: 'electronic', color: '#473175', icon: 'electronic', rotate: 6 },
      { label: 'Jazz', query: 'jazz', color: '#4A785D', icon: 'jazz', rotate: -7 },
      { label: 'Classic rock', query: 'classic rock', color: '#756A38', icon: 'classic-rock', rotate: 3 },
      { label: 'R&B', query: 'r&b', color: '#6D3359', icon: 'r-and-b', rotate: 0 },
      { label: 'Ambient', query: 'ambient', color: '#3A4D76', icon: 'ambient', rotate: 3 },
      { label: 'Lo-fi', query: 'lofi', color: '#5A5B34', icon: 'lo-fi', rotate: 5 },
    ],
  },

  // The Home feed: what it fetches and how often. Personal parts come from your listening history and likes.
  home: {
    refreshMinutes: 20,          // reuse the last feed if it is younger than this (the Refresh button always fetches)
    tasteArtists: 8,             // how many of your top artists drive mixes, new releases and news
    mixes: 3,                    // "Made for you" mixes (one per top artist)
    newFromArtistsMax: 12, trendingMax: 14,
    // The big banner at the top of Home: ONE news story (no slideshow), changed every `hoursPerStory` hours. It is picked from
    // the stories that have an HD picture, ones about your artists first. If there is no story (offline, or news switched off)
    // it falls back to "pick up where you left off".
    spotlight: { hoursPerStory: 6 },
    chartCountry: 'AU',          // country for charts and trending: 'AU', 'US', 'GB'... or 'ZZ' for global
    chartCountryName: 'Australia', // shown in the "Trending in {country}" title
    // Which chart feeds "Trending". Matched against the start of the chart's name. 'Daily Top' = Daily Top Music Videos
    // (a broad mix); 'Trending 20' = YouTube's Trending 20 (in Australia that skews heavily to Indian music).
    trendingChart: 'Daily Top',
    news: {
      perFeed: 8, max: 14,       // headlines taken from each feed, and shown overall
      // News pictures must be at least this many pixels wide (and half that tall). Feed thumbnails that are smaller are
      // swapped for the full-size original or the article's own preview picture; if none is big enough the story gets a
      // text card (never a blurry photo), and the banner skips it.
      minImageWidth: 1200,
      // Add or remove feeds freely: any RSS feed over https works. Headlines open in the browser.
      feeds: [
        { name: 'Pitchfork', url: 'https://pitchfork.com/feed/feed-news/rss' },
        { name: 'Stereogum', url: 'https://www.stereogum.com/feed/' },
        { name: 'Consequence', url: 'https://consequence.net/feed/' },
        { name: 'Billboard', url: 'https://www.billboard.com/feed/' },
        { name: 'NME', url: 'https://www.nme.com/news/music/feed' },
      ],
    },
  },

  features: {
    news: true,                // default for "Show music news on Home"
    audius: true,              // default for "Show independent artists from Audius in search"
    autoplayRadio: true,       // default for "Autoplay similar songs when the queue ends"
    diagnosticsButton: true,   // pulse button in the player bar (Ctrl+Shift+D works regardless)
    wrongRecordingButton: true,// flag button: "wrong or altered recording"
  },

  search: {
    debounceMs: 280,           // wait after typing stops before searching
    prefetchTopResults: 10,     // pre-load this many top results (hides start-up delay; more = more requests)
    prefetchListRows: 3,       // pre-load this many songs from the top of any other list (album, artist, playlist, liked; 0 = off)
    prefetchEarly: 2,          // ...but only this many at once, straight away (the user may still be typing)
    prefetchDelayMs: 100,      // ...this long after results appear (0 = immediately)
    prefetchRestDelayMs: 500,  // the rest of them this long after results appear, if no newer search has started
    hoverPrefetchMs: 120,      // pre-load a row hovered this long
    artistTopSongs: 5,         // when the search is an artist's name: show this many of their popular songs first
    audiusResults: 5,
  },

  playback: {
    prefetchQueueAhead: 2,     // pre-load this many upcoming queue songs
    crossfadeSec: 3,           // blend into the next song this many seconds before a song ends (0 = gapless cut)
    skipFadeMs: 450,           // quick fade when you skip or pick another song (0 = hard cut)
    preloadNextAfterSec: 4,    // start buffering the next song this long after the current one starts
    defaultVolume: 80,         // 0–100, first launch only
    restartThresholdSec: 3,    // "previous" restarts the song if past this point
    sessionSaveMs: 5000,       // how often the queue/position is saved for next launch
  },

  // iPhone Now Playing slabs (the eight designs; slabs.js). The song's analysed sound picks one when it fits clearly,
  // otherwise Orbit Signature. A slab you choose for a song (pinch/RIP) always wins.
  slabs: {
    auto: true,                // let the analysed sound pick the design (false = Orbit Signature unless you choose)
    minScore: 0.80,            // how closely a song must match a design's profile (0-1) to be picked
    minMargin: 0.045,          // ...and by how much it must beat the runner-up, or it stays Orbit Signature
    glow: 1,                   // edge-light strength (0 = off, 1 = as designed)
  },

  // iPhone: Library › Create › Import from Spotify. Spotify needs your own (free) Spotify app's Client ID: at
  // developer.spotify.com/dashboard, Create app, Redirect URI orbit-spotify://callback, Web API. Put it here, or paste it
  // in the app when it asks (kept on the phone). Not a secret: sign-in uses PKCE.
  spotify: {
    clientId: 'e9abb2cd27fd4cd9956f738e05c1494d',   // Orbit's Spotify app (Basic Information); public, PKCE: no secret
  },

  // iPhone: songs kept on the phone to play without internet. Every song you play is kept (the longest-unplayed go first
  // once autoMB is used); songs in playlists you download are always kept, whatever their size.
  offline: {
    autoMB: 2000,              // space for automatically kept songs (about 500 songs)
    parallel: 2,               // songs downloading at the same time
  },

  // Deleted playlists: this PC keeps a copy for a while, whichever device deleted them (Settings > Library > Deleted playlists).
  deletedPlaylists: {
    keepDays: 30,              // until you pick another in Settings
    choices: [7, 30, 90],      // what Settings offers
  },

  streaming: {
    firstChunkKB: 192,         // first piece of audio fetched (smaller = faster start, more requests)
    chunkKB: 1024,
    maxRetries: 3,             // network retries per chunk before giving up
    headCacheTracks: 32,       // songs whose first chunk is kept in memory for instant start
    prefetchConcurrency: 5,    // background pre-loads at once
    prefetchQueue: 12,         // pre-loads waiting their turn (oldest are dropped when full)
    warmTracks: 40,            // songs resolved in the background per launch (Home: your mixes, new from your artists, trending; plus the playing artist's top songs). 0 = off
    warmConcurrency: 2,        // ...this many at a time, and only while nothing you asked for is loading
  },

  matching: {
    lengthToleranceSec: 5,     // a stream may differ from the catalogue length by this much
    confident: 0.8,            // score at which a substitute upload is shown as verified
    acceptable: 0.6,           // minimum score for a substitute upload at all
    maxAlternatives: 3,        // substitute uploads tried before giving up
  },

  // titleBarHeight: height of the strip at the top where the window buttons float and the window can be dragged.
  // Orbit desktop (desktop/, web/): the iPhone app's screens on Windows. Shown in Settings › About.
  desktopVersion: '5.11.1', desktopBuild: '130',
  window: { width: 1280, height: 820, minWidth: 900, minHeight: 600, titleBarHeight: 32 },
};
