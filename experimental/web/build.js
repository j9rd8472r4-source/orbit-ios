// Signal's pages for Experimental: a copy of Signal/Web with a few lines changed, so Signal itself stays untouched and
// newer Signal pages can be used by running this again.   node experimental/web/build.js <out folder>
// Every change must match exactly once; if Signal's code moved, this stops instead of shipping half a change.
const fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, '../../Signal/Web'), OUT = process.argv[2];
if (!OUT) { console.error('Usage: node build.js <out folder>'); process.exit(2); }

const CHANGES = {
  'local.js': [
    // YouTube's own app plays the video, so Signal never asks YouTube for a stream address (the request that gets refused).
    ['  async function videoStream(id, source, attempt) {',
      "  const layerStream = v => ({ url: `https://youtube-app.invalid/${v.id}`, live: !!v.live, duration: v.duration || null });\n  async function videoStream(id, source, attempt) {\n    if (window.SIGNAL_LAYER) throw new Error('Experimental never looks up streams.');"],
    ["      if (!why) try { s = await videoStream(v.id, how.auto ? 'Autoplay' : 'Play', how.attempt); } catch (e) {",
      "      if (window.SIGNAL_LAYER) s = layerStream(v);\n      else if (!why) try { s = await videoStream(v.id, how.auto ? 'Autoplay' : 'Play', how.attempt); } catch (e) {"],
    ['    async vAutoStream(v) {\n      v = vslim(v);',
      '    async vAutoStream(v) {\n      v = vslim(v);\n      if (window.SIGNAL_LAYER) return { ...layerStream(v), start: v.live ? 0 : resumeAt(watchedOf(v.id)) };'],
    ['    async vOfflineNext(skip = []) {', '    async vOfflineNext(skip = []) {\n      if (window.SIGNAL_LAYER) return null;   // no downloads here'],
    ["  const playerMode = () => (", "  const playerMode = () => window.SIGNAL_LAYER ? 'signal' : ("],
  ],
  'video.js': [
    ["        <button class=\"vlink\" data-vplayer>${icon('video')}<span>Player</span><small class=\"vcount\">${esc(PLAYER_NAMES[S.player] || 'Signal')}</small>${icon('back')}</button>",
      "        <button class=\"vlink\" data-go=\"vexp\">${icon('video')}<span>Player checks<small>Start times and stops</small></span>${icon('back')}</button>\n        <button class=\"vlink\" data-vshowyt>${icon('person')}<span>Show YouTube’s app<small>To sign in or change its settings</small></span>${icon('back')}</button>"],
    ["    $('[data-vplayer]', body).onclick = () => playerPanel(draw);", "    $('[data-vshowyt]', body).onclick = () => send('showYouTube');"],
    ["        ${NATIVE || PREVIEW ? `<button class=\"vlink\" data-vicons>", "        ${false ? `<button class=\"vlink\" data-vicons>"],
    ["const SIGNAL_ICONS = [['AppIcon', 'Header wedge'], ", "const SIGNAL_ICONS = [['AppIcon', 'Radar']]; const OTHER_ICONS = ["],
    ['  if (!embed) return;   // 2.22', "  if (window.SIGNAL_LAYER) return toast(`Skipped ${SEGMENT_NAMES[e.category] || 'sponsor'}`, 'Undo', () => send('videoSeek', { seconds: e.from, undo: true }));\n  if (!embed) return;   // 2.22"],
    ['`Signal ${a.version} (build ${a.build}) installed`', '`Signal Experimental ${a.version} (build ${a.build}) on YouTube ${a.youtube || "?"}`'],
  ],
  'playlists.js': [
    ["[p.offline ? 'Remove download' : 'Download', 'dl'], ", ''],
  ],
  'app.js': [
    ['vdiag: () => VDiagScreen,', 'vdiag: () => VDiagScreen, vexp: () => window.VExpScreen,'],
  ],
  'index.html': [
    ['<script src="local.js"></script>', '<script src="layer.js"></script>\n<script src="local.js"></script>'],
    ['<script src="gestures.js"></script>', '<script src="gestures.js"></script>\n<script src="experimental.js"></script>'],
    ['<link rel="stylesheet" href="app.css">', '<link rel="stylesheet" href="app.css">\n<link rel="stylesheet" href="experimental.css">'],
  ],
};

if (fs.existsSync(OUT)) { console.error(`${OUT} is already there: give a new folder.`); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(SRC)) {
  let data = fs.readFileSync(path.join(SRC, f));
  if (CHANGES[f]) {
    let s = data.toString('utf8');
    for (const [from, to] of CHANGES[f]) {
      const n = s.split(from).length - 1;
      if (n !== 1) { console.error(`${f}: expected once, found ${n}: ${from.slice(0, 90)}`); process.exit(1); }
      s = s.replace(from, () => to);
    }
    data = Buffer.from(s, 'utf8');
  }
  fs.writeFileSync(path.join(OUT, f), data);
}
// the yellow radar icon (icon/make.py) in place of Signal's; the other icons to choose from are left out with their page
for (const f of fs.readdirSync(OUT)) if (/^icon-.*\.png$/.test(f)) fs.unlinkSync(path.join(OUT, f));
for (const f of ['layer.js', 'experimental.js', 'experimental.css', 'icon-AppIcon.png', 'signal-header.svg', 'signal-loader.svg']) fs.copyFileSync(path.join(__dirname, f), path.join(OUT, f));
console.log(`${fs.readdirSync(OUT).length} files in ${OUT}`);
