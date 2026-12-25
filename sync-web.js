// OLD, from before Orbit 6: Web/ is edited directly now. This would replace every screen with the old ones, so it stops itself.
if (!process.argv.includes('--replace-everything')) { console.error('Not run: Web/ is edited directly since Orbit 6, and this would replace it with the old screens.'); process.exit(1); }
// Copies the phone screens (../orbit-app/phone) into Web/, which the iPhone app bundles, so it works without a PC.
// Also writes the files the PC would otherwise make on the fly (theme, Browse tiles, Home settings, shared core code).
// Signal (and the legacy Videos app) have their own copy of the screens since Orbit 1.0: orbit-app/signal (Orbit's phone/ has no video).
// Run after changing orbit-app/phone, orbit-app/signal, orbit-app/phone-videos or app.config.js:  node ios/sync-web.js   (then commit; the cloud build bundles Web/)
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', 'orbit-app');
const OUT = path.join(__dirname, 'Web');
const { phoneFiles } = require(path.join(APP, 'main', 'phone-server.js'));
const config = require(path.join(APP, 'app.config.js'));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const f of fs.readdirSync(path.join(APP, 'phone'))) if (/\.(html|js|css|svg|png|woff2)$/.test(f)) fs.copyFileSync(path.join(APP, 'phone', f), path.join(OUT, f));
// Orbit has no video: Signal's colour block (.video-only) stays out of its theme
for (const [name, body] of Object.entries(phoneFiles(config))) fs.writeFileSync(path.join(OUT, name), name === 'theme.css' ? body.split('\n').filter(l => !l.startsWith('.video-only')).join('\n') : body);
console.log(`Web/:${fs.readdirSync(OUT).length} files`);

// The simple "Videos" app (Videos target): its own screens (../orbit-app/phone-videos) on the same backend (yt.js, local.js).
const VOUT = path.join(__dirname, 'Videos', 'Web');
fs.rmSync(VOUT, { recursive: true, force: true });
fs.mkdirSync(VOUT, { recursive: true });
for (const f of fs.readdirSync(path.join(APP, 'phone-videos'))) if (/\.(html|js|css|svg|png)$/.test(f)) fs.copyFileSync(path.join(APP, 'phone-videos', f), path.join(VOUT, f));
for (const f of ['yt.js', 'local.js']) fs.copyFileSync(path.join(APP, 'signal', f), path.join(VOUT, f));
for (const [name, body] of Object.entries(phoneFiles(config))) if (/^core-|^phone-config/.test(name)) fs.writeFileSync(path.join(VOUT, name), body);
console.log(`Videos/Web/: ${fs.readdirSync(VOUT).length} files`);

// "Signal": the standalone video app in the styled look (Signal target): its own screens (orbit-app/signal), Video tab only.
const SOUT = path.join(__dirname, 'Signal', 'Web');
fs.rmSync(SOUT, { recursive: true, force: true });
fs.mkdirSync(SOUT, { recursive: true });
for (const f of fs.readdirSync(path.join(APP, 'signal'))) if (/\.(html|js|css|svg|png)$/.test(f)) fs.copyFileSync(path.join(APP, 'signal', f), path.join(SOUT, f));
for (const [name, body] of Object.entries(phoneFiles(config))) fs.writeFileSync(path.join(SOUT, name), body);
fs.writeFileSync(path.join(SOUT, 'mode.js'), 'window.VIDEO_ONLY = true;\n');
const shtml = fs.readFileSync(path.join(SOUT, 'index.html'), 'utf8');
fs.writeFileSync(path.join(SOUT, 'index.html'), shtml.replace('<script src="app.js">', '<script src="mode.js"></script>\n<script src="app.js">').replace(/<title>[^<]*<\/title>/, '<title>Signal</title>'));
console.log(`Signal/Web/: ${fs.readdirSync(SOUT).length} files`);
// Signal's icon choices (Signal/make-icons.js), as previews for You › App icon: icon-<Name>.png, the usual one as icon-AppIcon.png.
fs.copyFileSync(path.join(__dirname, 'Signal', 'Assets.xcassets', 'AppIcon.appiconset', 'icon.png'), path.join(SOUT, 'icon-AppIcon.png'));
for (const f of fs.readdirSync(path.join(__dirname, 'Signal', 'icons'))) if (/^[A-Za-z]+\.png$/.test(f)) fs.copyFileSync(path.join(__dirname, 'Signal', 'icons', f), path.join(SOUT, `icon-${f}`));
console.log(`Signal/Web/: ${fs.readdirSync(SOUT).filter(f => f.startsWith('icon-')).length} icon previews`);
