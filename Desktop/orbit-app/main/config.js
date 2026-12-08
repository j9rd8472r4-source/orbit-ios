// Loads app.config.js once, checks it, and freezes it. Everyone reads settings from here.
const path = require('path');

const fs = require('fs');
const REQUIRED = ['id', 'brand.name', 'brand.icon', 'brand.mark', 'theme.accent', 'theme.dark.bg', 'theme.light.bg', 'text.nothingPlaying',
  'search.debounceMs', 'playback.defaultVolume', 'streaming.firstChunkKB', 'matching.lengthToleranceSec', 'window.width'];

const get = (o, p) => p.split('.').reduce((v, k) => (v == null ? v : v[k]), o);

function validate(c) {
  const missing = REQUIRED.filter(p => get(c, p) === undefined);
  if (missing.length) throw new Error(`app.config.js is missing: ${missing.join(', ')}`);
  if (!/^[a-z0-9-]+$/.test(c.id)) throw new Error('app.config.js: id must be lowercase letters, digits or dashes');
  for (const old of c.legacyIds || []) if (!/^[a-z0-9-]+$/.test(old) || old === c.id) throw new Error(`app.config.js: legacyIds entry "${old}" must be a different lowercase id`);
  if (!Array.isArray(c.brand.previousNames || [])) throw new Error('app.config.js: brand.previousNames must be a list of names');
  for (const mode of ['dark', 'light']) for (const [k, v] of Object.entries(c.theme[mode])) {
    if (typeof v !== 'string' || !v.trim()) throw new Error(`app.config.js: theme.${mode}.${k} must be a colour string`);
  }
  return c;
}

function deepFreeze(o) { Object.values(o).forEach(v => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); }

const ROOT = path.join(__dirname, '..');
const config = deepFreeze(validate(require(path.join(ROOT, 'app.config.js'))));
// the icon and the sidebar logo must exist (a typo here would otherwise show a blank icon)
for (const key of ['icon', 'mark']) {
  if (!fs.existsSync(path.join(ROOT, config.brand[key]))) throw new Error(`app.config.js: brand.${key} points to a file that doesn't exist: ${config.brand[key]}`);
}

module.exports = { config, validate };
