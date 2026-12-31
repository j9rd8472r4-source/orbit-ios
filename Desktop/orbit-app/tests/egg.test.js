const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'desktop', 'web', f), 'utf8');

test('no part of the hidden dancer is drawn on the graphics chip, which halved the frame rate (5.8.1)', () => {
  const made = read('egg-puppet.js').match(/getContext\([^)]*\)/g);
  assert.ok(made.length >= 2);
  for (const c of made) assert.match(c, /willReadFrequently: true/);
});
test('the hidden dancer waits while a page is scrolled', () => assert.match(read('egg-term.js'), /window\.OrbitScrolling\(\)/));
