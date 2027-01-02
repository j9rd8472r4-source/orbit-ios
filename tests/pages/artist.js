'use strict';
// The top of an artist page without anything moving: the name above the play bar, no covers in the picture, the buttons, the photo is asked for.
module.exports = { sizes: [[393, 852], [375, 667]], async run({ p, ev, W, ok, shot }) {
  const V = '.screen:not([hidden]) ';
  await ev(() => { window.orbitArtistTest = true; window.asked = 0; const f = window.fetch, c = orbitLocal.call;
    window.fetch = (u, o) => String(u).startsWith('artist?') ? (asked++, Promise.resolve(new Response('', { status: 404 }))) : f(u, o);   // no clip and no photo: the page must do without
    orbitLocal.call = async (a, ...x) => { const r = await c(a, ...x); return a === 'artist' ? { ...r, songs: demo.T.slice(0, 9).map((t, i) => ({ ...t, plays: (900 - i * 70) + 'M plays' })) } : a === 'artistPlays' ? 212 : r; };
    go('artist', demo.T[0].artists[0].id); }); await W(3200);
  const S = () => ev(() => { const e = document.querySelector('.screen:not([hidden]) .at'), l = e._live && e._live.state(); return { ...l, label: e.querySelector('.ot-play i').textContent, cur: current() && current().title, on: P.playing, word: !!e.querySelector('.atop-word'), first: demo.T[0].title, other: demo.T[3].title }; });
  let s = await S(); ok('drawn, with the name', s.began > 0 && s.word, s); ok('a picture of the artist is asked for', await ev(() => asked) > 0); await shot('artist');
  await p.click(`${V}.ot-play`); await W(500); s = await S(); ok('the button plays their most popular song', s.cur === s.first && s.label === s.first && s.on, s); await p.click(`${V}.ot-play`); await W(300); ok('and pauses it', !(await S()).on);
  await ev(() => play(demo.T.slice(0, 9), 3)); await W(500); s = await S(); ok('it follows the song of theirs that is on', s.label === s.other, s);
  await p.click(`${V}[data-ar-follow]`); ok('Follow', await ev(() => /Followed/.test(document.querySelector('.screen:not([hidden]) [data-ar-follow]').textContent)));
  const n = await ev(() => document.querySelectorAll('.screen').length); await p.click(`${V}[data-ax-disco]`); await W(500); ok('all releases open', await ev(() => document.querySelectorAll('.screen').length) > n);
} };
