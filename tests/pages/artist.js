'use strict';
// The top of an artist page: the ring of covers turns, rests and plays the one in front; the buttons work; the photo is asked for.
module.exports = { sizes: [[393, 852], [375, 667]], async run({ p, ev, W, ok, shot }) {
  const V = '.screen:not([hidden]) ';
  await ev(() => { window.orbitArtistTest = true; window.asked = 0; const f = window.fetch, c = orbitLocal.call;
    window.fetch = (u, o) => String(u).startsWith('artist?') ? (asked++, Promise.resolve(new Response('', { status: 404 }))) : f(u, o);   // no clip and no photo: the page must do without
    orbitLocal.call = async (a, ...x) => { const r = await c(a, ...x); return a === 'artist' ? { ...r, songs: demo.T.slice(0, 9).map((t, i) => ({ ...t, plays: (900 - i * 70) + 'M plays' })) } : a === 'artistPlays' ? 212 : r; };
    go('artist', demo.T[0].artists[0].id); }); await W(3200);
  const S = () => ev(() => { const e = document.querySelector('.screen:not([hidden]) .at'), l = e._live && e._live.state(); return { ...l, label: e.querySelector('.ot-play i').textContent, cur: current() && current().title, on: P.playing }; });
  let s = await S(); ok('drawn', s.began > 0, s); ok('a picture of the artist is asked for', await ev(() => asked) > 0); await shot('artist');
  const b = await p.locator(`${V}.atop`).boundingBox(), y = b.y + b.height * .8, was = s.front;
  await p.mouse.move(b.x + 200, y); await p.mouse.down(); for (let i = 1; i <= 6; i++) { await p.mouse.move(b.x + 200 - 15 * i, y); await W(16); } await p.mouse.up(); await W(1300);
  s = await S(); ok('a drag turns the ring', s.front !== was); ok('it rests with one cover square in front', s.discs[s.front].z > .995);
  await p.click(`${V}.ot-play`); await W(500); let t = await S(); ok('the button plays the cover in front', t.cur === s.label && t.on, t.cur); await p.click(`${V}.ot-play`); await W(300); ok('and pauses it', !(await S()).on);
  s = await S(); const c = s.discs.map((d, i) => ({ ...d, i })).filter(d => d.i !== s.front).sort((a, b) => b.z - a.z)[0]; await p.mouse.click(b.x + c.x + c.s / 2, b.y + c.y + c.s / 2); await W(1300);
  t = await S(); ok('a tap on a side cover brings it forward without playing', t.front === c.i && !t.on);
  await p.click(`${V}[data-ar-follow]`); ok('Follow', await ev(() => /Followed/.test(document.querySelector('.screen:not([hidden]) [data-ar-follow]').textContent)));
  const n = await ev(() => document.querySelectorAll('.screen').length); await p.click(`${V}[data-ax-disco]`); await W(500); ok('all releases open', await ev(() => document.querySelectorAll('.screen').length) > n);
} };
