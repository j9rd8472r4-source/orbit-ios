// How hard the full player may hit follows the song: quiet, sparse music stays near 0, loud and dense music with hard drums goes near 1.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const w = {}, code = ['beat-grid', 'song-ear', 'music-ear'].map(n => fs.readFileSync(path.join(__dirname, `../desktop/web/${n}.js`), 'utf8')).join('\n;');
vm.runInNewContext(code, { window: w, performance, P: {}, songClock: () => 0, console });
function song(level, hit, every) {
  const n = 1500, b = new Uint8Array(n * 24), m = new Uint8Array(750 * 49);
  for (let i = 0; i < n; i++) for (let k = 0; k < 24; k++) { const e = i % every; b[i * 24 + k] = Math.max(0, Math.min(255, level * 2.4 + (e < 4 ? hit * 2.4 * (1 - e / 4) : 0) + (i * 7 + k * 13) % 5)); }
  const s = new w.OrbitEar.Song(30); s.add(0, n, b, m); return s;
}
test('a quiet song without drums stays calm', () => assert.ok(song(45, 2, 100).power(10) < .2));
test('a loud song with hard drums hits hard', () => assert.ok(song(68, 26, 18).power(10) > .7));
test('nothing known yet gives a number, not NaN', () => assert.equal(new w.OrbitEar.Song(30).power(5), 0));
