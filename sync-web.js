// Copies the phone screens (../orbit-app/phone) into Web/, which the iPhone app bundles, so it works without a PC.
// Also writes the files the PC would otherwise make on the fly (theme, Browse tiles, Home settings, shared core code).
// Run after changing orbit-app/phone or app.config.js:  node ios/sync-web.js   (then commit; the cloud build bundles Web/)
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', 'orbit-app');
const OUT = path.join(__dirname, 'Web');
const { phoneFiles } = require(path.join(APP, 'main', 'phone-server.js'));
const config = require(path.join(APP, 'app.config.js'));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const f of fs.readdirSync(path.join(APP, 'phone'))) if (/\.(html|js|css|svg|png)$/.test(f)) fs.copyFileSync(path.join(APP, 'phone', f), path.join(OUT, f));
for (const [name, body] of Object.entries(phoneFiles(config))) fs.writeFileSync(path.join(OUT, name), body);
console.log(`Web/: ${fs.readdirSync(OUT).length} files`);
