// Signal's own player controls for the layer: the views in Orbit/VideoPlayer.swift and the effects in Orbit/PlayerFX.swift,
// copied as they are, so the player here looks and moves exactly like Signal's.   node views.js <out folder>
// Only the parts that draw are taken; what drives them (Player.swift here) talks to YouTube's app instead of AVPlayer.
// A line that moved in Signal stops the build instead of shipping half a player.
const fs = require('fs'), path = require('path');
const OUT = process.argv[2], ORBIT = path.join(__dirname, '../../Orbit');
if (!OUT) { console.error('Usage: node views.js <out folder>'); process.exit(2); }
const read = f => fs.readFileSync(path.join(ORBIT, f), 'utf8');
const at = (s, mark, file) => {
  const n = s.split(mark).length - 1;
  if (n !== 1) { console.error(`${file}: expected once, found ${n}: ${mark}`); process.exit(1); }
  return s.indexOf(mark);
};
const player = read('VideoPlayer.swift');
const from = at(player, "// A button with Signal's cut corner (bottom right), on a dark see-through backing", 'VideoPlayer.swift');
const to = at(player, '// Shows a screen over whatever is on top (the web view, or a sheet).', 'VideoPlayer.swift');
const full = at(player, '// iPhone full screen (VideoPlayer.enterFull): a landscape screen of its own', 'VideoPlayer.swift');
fs.writeFileSync(path.join(OUT, 'Views.swift'), `import AVKit\nimport MediaAccessibility\nimport UIKit\nimport WebKit\n\n${player.slice(from, to)}${player.slice(full)}`);

// the effects' page is in the layer's own bundle, not in YouTube's
const fx = read('PlayerFX.swift'), mark = 'let url = Bundle.main.url(';
at(fx, mark, 'PlayerFX.swift');
fs.writeFileSync(path.join(OUT, 'PlayerFX.swift'), fx.replace(mark, 'let url = Bridge.bundle?.url('));
