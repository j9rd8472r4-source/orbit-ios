'use strict';
// The letters of an artist's name: chosen by rule for anybody, always the same, and every font is there with its notice. The artists are made up.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const WEB = path.join(__dirname, '..', 'desktop', 'web'), read = n => fs.readFileSync(path.join(WEB, n), 'utf8'), box = { atob }; box.window = box; vm.createContext(box);
for (const n of ['artist-fonts.js', 'artist-pick.js']) vm.runInContext(read(n), box);
const F = box.ARTIST_FONTS, P = box.ArtistPick, near = F.filter(f => !f.far);
const choose = a => { const f = P.pick(a, near)[0].f; return { f, look: P.look(a, f) }; }, who = (name, bio, more) => ({ name, bio, genres: [P.said(bio)].filter(Boolean), mood: [.4, .3], year: 2015, ...more });

test('every font is in the app with its notice, and no file is left over', () => {
  const notes = read('FONT-LICENSES.txt'), files = fs.readdirSync(WEB).filter(n => /^F-/.test(n)).sort(), want = F.filter(f => f.d).map(f => `F-${f.d}.woff2`).sort();
  assert.deepEqual(files, [...want]); for (const n of files) { assert.match(n, /^F-\w+\.woff2$/); assert.ok(notes.includes(`(${n})`), n); }
  assert.equal(new Set(F.map(f => f.k)).size, F.length);
});
test('the same artist always gets the same, also with the words in capitals', () => {
  const a = who('Mira Vale', 'A singer and songwriter of hushed, dreamy bedroom pop.'), b = choose(a), c = choose({ ...a }); assert.equal(b.f.k, c.f.k); assert.equal(b.look, c.look);
  assert.equal(choose({ ...a, name: 'MIRA VALE' }).f.k, b.f.k);
});
test('the kind of music is read from the text', () => {
  assert.equal(P.said('Lowcap is a rapper from Leeds who grew up on rock.'), 'Hip-Hop/Rap'); assert.equal(P.said('Ashen Gate are a black metal band.'), 'Metal'); assert.equal(P.said(''), ''); assert.equal(P.said(undefined), '');
});
test('what suits the music wins, and artists of one kind still differ', () => {
  const names = ['Ashen Gate', 'Hollow King', 'Nine Graves', 'Wolfmoor', 'Iron Chapel', 'Veil of Salt', 'Korrden', 'Black Harrow'], metal = names.map(n => choose(who(n, 'A thrash metal band with sinister, gothic songs about demons.'))), sweet = names.map(n => choose(who(n, 'A bubblegum pop girl group, cute and playful, sweet as candy.')));
  for (const x of metal) assert.ok(x.f.notes.some(n => /metal|gothic|horror|medieval|grunge|punk|blackletter/.test(n)), `${x.f.k}: ${x.f.notes}`); for (const x of sweet) assert.ok(!x.f.notes.some(n => /metal|gothic|horror/.test(n)), `${x.f.k}: ${x.f.notes}`);
  assert.ok(new Set(metal.map(x => x.f.k)).size >= 4, metal.map(x => x.f.k).join()); assert.ok(new Set([...metal, ...sweet].map(x => x.look)).size >= 4, [...metal, ...sweet].map(x => x.look).join());
});
test('big dots only for those who ask for pixels', () => {
  const dots = (bio, g) => Array.from({ length: 40 }, (_, i) => choose(who(`Artist ${i}`, bio, g))).filter(x => /^dots|blocks|phosphor|bulbs/.test(x.look)).length;
  const game = dots('A chiptune producer who makes 8-bit video game music.'), folk = dots('A folk singer-songwriter with an acoustic guitar.'); assert.ok(game > folk, `${game} ${folk}`); assert.ok(folk <= 4, String(folk));
});
test('Chinese and Japanese names never get a look that closes their strokes up', () => {
  const f = F.find(x => x.far === 'ja'); for (let i = 0; i < 60; i++) assert.doesNotMatch(P.look(who(`山田${i}`, 'A glitchy techno video game DJ from the eighties.'), f), /dots|scope|tape|plotter|phosphor|bulbs|blocks|lines|neon|bands|glitch|slice/);
});
test('the accents and alphabets a font has are known', () => {
  const sure = c => near.filter(f => f.has(c)).length; for (const c of 'éüøñçœ') assert.ok(sure(c) > 150, c); for (const c of 'Жяλễ') assert.ok(sure(c) >= 8, `${c} ${sure(c)}`);
});
