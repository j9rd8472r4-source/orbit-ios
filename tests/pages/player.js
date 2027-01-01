'use strict';
// The full player's picture: it is there for every song, whatever its cover does, and folding the buttons away lays it out only once.
module.exports = { sizes: [[390, 844]], async run({ p, ev, W, ok, w, h, shot }) {
  const at = () => ev(() => { const s = document.querySelector('#player .fp-sky'), i = document.querySelector('#player .fp-info').getBoundingClientRect(); return { sky: s ? s.clientHeight : 0, drawn: !!(s && s.art), top: Math.round(i.top), bottom: Math.round(i.bottom) }; });
  // a cover that can't be read, as with uploads whose sharp picture doesn't exist
  await ev(() => { const t = { ...demo.T[2], id: 'nocover0001', art: 'https://i.ytimg.com/vi/nocover0001/maxresdefault.jpg' }; play([t, ...demo.T.slice(3, 9)], 0); openPlayer(); }); await W(1800);
  let s = await at(); ok('a song without a readable cover keeps its picture', s.sky > 300 && s.drawn && s.top > 400, s); await shot('no-cover');
  const near = await ev(async () => { const good = demo.T[4].art, a = await OrbitPix.load(`https://i.ytimg.com/vi/x/maxresdefault.jpg#orig=${encodeURIComponent(good)}`); return !!a && a === await OrbitPix.load(good); });
  ok('a missing sharp cover falls back to the listed one', near);
  await ev(() => play(demo.T, 1)); await W(1500);
  await ev(() => { const b = document.querySelector('#player .fp-sky'), was = b.lay; window.lays = 0; b.lay = () => { window.lays++; was(); }; });
  const before = await at(); await p.touchscreen.tap(w / 2, h * .3); await W(60);
  const mid = await at(); ok('folding starts from where things were', mid.top >= before.top - 2 && mid.top < h - 60, { before, mid }); await shot('folding');
  await W(500); s = await at(); const n = await ev(() => window.lays); ok('folding lays the picture out once', n === 1, n); ok('and the title ends up low', s.bottom > h - 60 && s.sky > before.sky + 100, s);
  await p.touchscreen.tap(w / 2, h * .3); await W(90); await shot('unfolding'); await p.touchscreen.tap(w / 2, h * .3); await W(40); await p.touchscreen.tap(w / 2, h * .3); await W(600);
  ok('a list is only called downloaded when every song is on the phone', await ev(() => { offlineIds = new Set(['a', 'b']); offlineFailed = { c: 'x' }; const s = (...l) => downloadState(l.map(id => ({ id }))).say; return s('a', 'b') === 'Downloaded' && s('a', 'd') === 'Downloading 1 of 2' && /^2 of 3 .* 1 couldn't/.test(s('a', 'b', 'c')); }));
  s = await at(); ok('taps halfway end in the right place', s.top === before.top && s.sky === before.sky, { s, before });
} };
