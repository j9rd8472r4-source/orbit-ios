// The sounds of a word and where its syllables start (desktop/lyric-sounds.js).
const test = require('node:test'), assert = require('node:assert'), { sounds } = require('../desktop/lyric-sounds');
const cut = w => { const c = sounds(w).cuts, L = [...w]; return c.map((a, i) => L.slice(a, c[i + 1]).join('')).join('-'); };
test('syllables follow how a word is said, not only how it is written', () => {
  for (const [w, s] of [['someone', 'some-one'], ['fighting', 'fight-ing'], ['bleeding', 'bleed-ing'], ['loved', 'loved'], ['around', 'a-round']]) assert.equal(cut(w).split('-').length, s.split('-').length, `${w}: ${cut(w)}`);
});
test('every syllable has a vowel to land on, after its first sound', () => { for (const w of ['strength', 'beautiful', 'tonight', 'gonna', '24', 'ooh']) { const x = sounds(w); assert.ok(x.cuts.length && x.vowel.length === x.cuts.length, w); x.vowel.forEach((v, i) => assert.ok(v >= x.first[i], w)); } });
test('words that are not in the dictionary, and other alphabets, still have sounds', () => { for (const w of ['skrrt', 'Zyloria', '사랑해', 'ありがとう', 'любовь', 'αγάπη']) assert.ok(sounds(w).sounds.length, w); });
