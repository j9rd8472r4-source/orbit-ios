const test = require('node:test');
const assert = require('node:assert');
const S = require('../core/search');
const fx = require('./fixtures/search-research.json');

// The research's synthetic catalogue as YouTube Music would list it: versions in the title's decorations.
const DECO = { live: ' (Live)', remaster: ' (Remastered)', instrumental: ' (Instrumental)', remix: ' (Remix)', clean: ' (Clean)' };
const songs = fx.catalog.map(r => ({ id: r.recording, title: r.title + (DECO[r.version] || ''), artists: [{ name: r.artist }], kind: 'official' }));
// worst case: the service lists the catalogue backwards, so the ranker must do the work
const worst = [...songs].reverse();
const top = (q, ctx = {}, list = worst) => S.rankSongs(q, list, ctx)[0];

// Cases that need data Orbit doesn't have (curated aliases, romanisation tables, phonetic dictionaries, a lyric licence).
const NEEDS_DATA = new Set(['nickname', 'acronym', 'thai-romanized', 'mixed-script', 'phonetic']);

test('research typo cases: the intended song ranks first', () => {
  const missed = [];
  for (const c of fx.typo) {
    if (!c.primary || NEEDS_DATA.has(c.id)) continue;
    const t = top(c.query);
    if (t.id !== c.primary) missed.push(`${c.id}: "${c.query}" -> ${t.id} (${t.title}), wanted ${c.primary}`);
  }
  assert.deepStrictEqual(missed, []);
});

test('research version cases: studio unless a version is asked for; covers and collisions by artist', () => {
  for (const c of fx.recording) {
    if (c.event) continue;
    assert.strictEqual(top(c.query).id, c.top, `${c.id}: ${c.query}`);
  }
  // "Live and Let Rain": "live" is part of the title there, not a request for a live version
  assert.strictEqual(top('live and let rain neon kites').id, 'r08');
});

test('research ranking cases: the score formula and grade-first order', () => {
  for (const c of fx.ranking) {
    for (const cand of c.candidates) {
      if (!cand.x) continue;
      const [T, V, P, G, F, M, W] = cand.x;
      assert.ok(Math.abs(S.scoreS({ T, V, P, G, F, M, W }) - cand.score) < 1e-4, `${c.id}/${cand.id}`);
    }
  }
});

test('feedback: "not this version" is scoped to the query; a pick lifts within the same grade; both decay', () => {
  const now = Date.UTC(2026, 10, 22);
  const q = S.plan('night tram asha vale').key;
  // live version rejected for the plain query: studio stays first, and the live one drops below the instrumental
  const ranked = S.rankSongs('night tram asha vale', worst, { now, wrong: { [q]: { r02: now } } });
  assert.strictEqual(ranked[0].id, 'r01');
  assert.ok(ranked.findIndex(s => s.id === 'r02') > ranked.findIndex(s => s.id === 'r16'));
  // the same rejection does nothing to an explicit live search
  assert.strictEqual(top('night tram asha vale live', { now, wrong: { [q]: { r02: now } } }).id, 'r02');
  // undo = the event removed: back to normal
  assert.strictEqual(top('night tram asha vale', { now, wrong: {} }).id, 'r01');
  // a pick only reorders within a grade: picking the cover for the bare title lifts it above Tessa Bloom's song
  const bare = S.plan('night tram').key;
  const picked = S.rankSongs('night tram', worst, { now, picks: { [bare]: { r03: now } } });
  assert.ok(picked.findIndex(s => s.id === 'r03') < picked.findIndex(s => s.id === 'r05'));
});

test('your habits reorder equal matches but never lift a weak match', () => {
  const liked = new Set(['r19']);
  // "night tram": Night Shift (liked, played a lot) still can't beat an exact title
  const t = top('night tram', { liked, plays: new Map([['r19', { n: 50, last: Date.now() }]]) });
  assert.notStrictEqual(t.id, 'r19');
  // among exact "Night Tram" studio songs by different artists, the liked one goes first
  const t2 = top('night tram', { liked: new Set(['r05']) }, songs);
  assert.strictEqual(t2.id, 'r05');
});

test('words: typos, prefixes, joins, scripts, numbers', () => {
  assert.strictEqual(S.osa('nigth', 'night'), 1);           // adjacent swap = one edit
  assert.strictEqual(S.wordMatch('swfit', 'swift', false), 0.8);
  assert.strictEqual(S.wordMatch('ti', 'tide', true), 0.9);  // the word being typed
  assert.strictEqual(S.wordMatch('ti', 'tide', false), 0);
  assert.strictEqual(S.wordMatch('cat', 'car', false), 0);   // 3 letters: exact only
  assert.strictEqual(S.wordMatch('1999', '1998', false), 0); // numbers are never corrected
  assert.deepStrictEqual(S.words('ＮＩＧＨＴ Café & co.'), ['night', 'cafe', 'and', 'co']);
  assert.strictEqual(S.fold('ใจกลางเมือง'), 'ใจกลางเมือง');   // Thai vowel marks survive
  assert.ok(S.judge(S.plan('radio head creep'), { title: 'Creep', artists: [{ name: 'Radiohead' }] }).grade >= 2);
  assert.ok(top('\" AND - ()')._rank.grade <= 1);          // operators and punctuation: never a confident match
});

test('correct(): one fix from your own words, never for numbers, short words or version words', () => {
  const v = S.vocabularyOf(['Taylor Swift', 'Blinding Lights', 'The Weeknd']);
  assert.strictEqual(S.correct('taylor swfit', v), 'taylor swift');
  assert.strictEqual(S.correct('blidning lights', v), 'blinding lights');
  assert.strictEqual(S.correct('taylor swift', v), null);
  assert.strictEqual(S.correct('2024 live', v), null);
});
