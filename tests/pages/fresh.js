'use strict';
// Pages keep up with the library without jumping: what changed elsewhere shows when a page comes back, downloads don't redraw a
// playlist, Undo puts things back where they were, long lists fill in, and search works on the phone's own songs without internet.
const V = '.screen:not([hidden]) ';
module.exports = { sizes: [[390, 844]], async run({ ok }) {
  const { open } = require('./lib'), page = async f => { const o = await open(); try { await f(o); ok('no script errors', !o.errors.length, o.errors); } finally { await o.done(); } };
  const home = page(async ({ ev, W }) => {
    const n = () => ev(() => document.querySelectorAll('.tm-home .trow').length), all = await n();
    await ev(() => document.querySelector('.tm-home .trow [data-menu]').click()); await W(500); await ev(() => document.querySelector('#sheet [data-key=hide]').click()); await W(600); const less = await n();
    await ev(() => document.querySelector('.toast-act').click()); await W(1200); ok('hide a song from Home, then Undo: it is back', less < all && await n() === all, { all, less });
    await ev(async () => { document.querySelector('.tm-home').closest('.screen').scrollTop = 400; switchTab('library'); await call('addHistory', demo.T[23], 100); switchTab('home'); }); await W(1200);
    const r = await ev(() => ({ first: document.querySelector('[data-recents] .trow').dataset.id === demo.T[23].id, y: document.querySelector('.tm-home').closest('.screen').scrollTop }));
    ok('a song played elsewhere is first on Home, which stays where it was', r.first && r.y === 400, r);
    await ev(() => go('artist', demo.T[2].artists[0].id)); await W(900); await ev(() => push(DiscographyScreen({ name: 'x', albums: [] }))); await W(500); await ev(() => back()); await W(500);
    ok('going back leaves the right page to reopen', await ev(() => JSON.parse(localStorage['orbit.route.v1']).routes[tab].length === stacks[tab].length - 1));
  });
  const list = page(async ({ ev, W }) => {
    await ev(() => go('playlist', 1)); await W(1100); const names = () => ev(V => [...document.querySelectorAll(V + '.trow .t')].map(x => x.textContent).join('|'), V), was = await names();
    const kept = await ev(async V => { const r = document.querySelector(V + '.trow'); for (let i = 0; i < 5; i++) { dispatchEvent(new Event('orbit-offline')); await new Promise(r => setTimeout(r, 150)); } return r.isConnected; }, V); ok('songs arriving on the phone don\'t redraw the playlist', kept);
    await ev(V => document.querySelectorAll(V + '.trow [data-menu]')[2].click(), V); await W(500); await ev(() => document.querySelector('#sheet [data-key=remove]').click()); await W(900); const less = await names();
    await ev(() => document.querySelector('.toast-act').click()); await W(1000); ok('remove a song, then Undo: back in its place', less !== was && await names() === was);
  });
  const long = page(async ({ ev, W }) => {
    await ev(async () => { const id = await call('createPlaylist', 'Everything'); for (let i = 0; i < 200; i++) await call('addToPlaylist', id, { ...demo.T[i % 24], id: 'big' + String(i).padStart(8, '0'), title: 'Song ' + i }); await refreshLibrary(); window.bigId = id; go('playlist', id); }); await W(1500);
    const q = () => ev(V => { const s = document.querySelector(V.trim()), r = [...s.querySelectorAll('.trow')]; return { rows: r.length, order: r.every((x, i) => i < 3 ? x.querySelector('.t').textContent === 'Song ' + i : true) && r.every((x, i) => +x.querySelector('.ln').textContent === i + 1), y: Math.round(s.scrollTop), gap: !!s.querySelector('i.rest') }; }, V);
    let r = await q(); ok('a long playlist fills in completely, in order', r.rows === 200 && r.order && !r.gap, r);
    await ev(async V => { const s = document.querySelector(V.trim()), mine = tab; s.scrollTop = 6000; switchTab(mine === 'search' ? 'home' : 'search'); await call('removeFromPlaylist', bigId, 'big00000100'); switchTab(mine); }, V); await W(1500);
    r = await q(); ok('changed elsewhere: up to date, and still at the same place', r.rows === 199 && r.order && !r.gap && Math.abs(r.y - 6000) < 60, r);
  });
  const search = page(async ({ ev, W }) => {
    await ev(() => { switchTab('search'); const c = window.orbitLocal.call; window.orbitLocal.call = (n, a) => (n === 'searchSmart' ? Promise.reject(new Error('No connection')) : c(n, a)); const i = document.querySelector('.searchbox input'); i.value = demo.T[0].title.slice(0, 3); i.oninput(); }); await W(1300);
    ok('no internet: your own songs are still found', await ev(() => document.querySelectorAll('.results .trow').length > 0));
  });
  await Promise.all([home, list, long, search]);
} };
