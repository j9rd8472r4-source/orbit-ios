// Search: the song people mean goes first. Offline: small made-up answers in the shape YouTube Music gives.
//   node tests/search.test.js
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const win = {};
vm.runInThisContext(`(function(window){${fs.readFileSync(path.join(__dirname, '..', 'Web', 'core-search.js'), 'utf8')}\n})`)(win);
const S = win.OrbitCore.search;

let n = 0;
const song = (title, artist, plays, more = {}) => ({ id: `id${++n}`, title, artists: [{ name: artist, id: null }], plays, kind: 'official', ...more });
const world = ({ songs, top = null, suggest = [], lyrics = {}, more = {}, original }) => ({
  songs: async q => more[q] || songs,
  all: async () => ({ top: top && { type: top.kind === 'video' ? 'video' : 'song', id: top.id, title: top.title, song: top }, songs: [], artists: [], albums: [] }),
  suggest: async () => suggest,
  lyrics: async s => lyrics[s.id] || [],
  ...(original ? { original } : {}),
});
const first = async (q, w, opts = {}) => (await S.smartSearch(q, world(w), opts)).songs[0];

(async () => {
  const oasis = song('Wonderwall', 'Oasis', '1.8B'), nobody = song('Today Is Gonna Be the Day', 'Maine Road', '36K'), cover = song('Wonderwall', 'Garage Four', '185K');
  const words = { [oasis.id]: ["Today is gonna be the day that they're gonna throw it back to you"], [nobody.id]: ['Something else entirely here'] };

  assert.equal((await first('wonderwall', { songs: [cover, oasis] })).id, oasis.id, 'the famous one of two equal titles');
  assert.equal((await first('womderwall', { songs: [cover, oasis] })).id, oasis.id, 'a thumb typo');
  const sung = await first('today is going to be the day', { songs: [nobody, oasis], lyrics: words });
  assert.equal(sung.id, oasis.id, 'a lyric beats a song nobody plays that is called that');
  assert.match(sung.sung, /gonna be the day/, 'and says which line it was');
  assert.equal((await first('today is gonna be the day', { songs: [oasis, nobody] }, { typing: true })).id, oasis.id, 'also while typing, without reading lyrics');
  assert.equal((await first('today is gonna be the day maine road', { songs: [oasis, nobody], lyrics: words })).id, nobody.id, 'an artist you typed is kept');

  const key = 'wonderwall';
  assert.equal((await first(key, { songs: [oasis, cover], suggest: ['wonderwall oasis'] }, { ctx: { picks: { [key]: { [cover.id]: Date.now() } } } })).id, cover.id, 'your own pick wins');
  assert.equal((await first(key, { songs: [oasis, cover], suggest: ['wonderwall oasis'] }, { ctx: { wrong: { [key]: { [oasis.id]: Date.now() } } } })).id, cover.id, '"Not this version" stays down');

  const small = song('One Dance', 'Earl', '53K'), drake = song('One Dance', 'Drake', null);
  assert.equal((await first('one dance', { songs: [small], suggest: ['one dance', 'one dance drake'], original: async () => drake })).id, drake.id, 'missing from the song list: from its album');

  const hugo = song('99 Problems', 'Hugo', '44M'), jay = song('99 Problems', 'Jay-Z', '57M');
  assert.equal((await first('i got 99 problems', { songs: [jay, hugo], lyrics: { [jay.id]: ["I got ninety-nine problems but a dog ain't one"], [hugo.id]: ["I got 99 problems"] } })).id, jay.id, 'numbers are read as they are sung');
  const kc = song('Californication', 'Red Hot Chili Peppers', '1.9B');
  assert.equal((await first('californicatiom', { songs: [kc], suggest: ['california love'], more: { 'california love': [song('California Love', '2Pac', '1B')] } })).id, kc.id, 'a slip the service understood is not corrected away');

  const slow = Date.now();
  assert.equal((await S.smartSearch('today is gonna be the day', { ...world({ songs: [oasis, nobody] }), lyrics: () => new Promise(() => {}) }, { lyricWait: 200 })).songs[0].id, oasis.id, 'no answer from the lyrics service');
  assert(Date.now() - slow < 1500);
  console.log('search: all passed');
})().catch(e => { console.error(e.message); process.exit(1); });
