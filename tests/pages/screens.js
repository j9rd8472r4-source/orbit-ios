'use strict';
// Every main screen opens, shows something, fits the width, and throws no errors.
module.exports = { sizes: [[390, 844], [375, 667]], async run({ p, ev, W, ok, shot }) {
  const look = async (name, more = () => true) => {
    await W(1100); await shot(name);
    const r = await ev(() => { const s = document.querySelector('.screen:not([hidden])'); return s && { text: s.innerText.trim().length, over: s.scrollWidth - s.clientWidth, odd: (/\[object \w+\]|\bundefined\b|\bNaN\b/.exec(s.innerText) || [])[0] }; });
    ok(`${name} shows something`, r && r.text > 20, r); ok(`${name} fits the width`, r && r.over <= 1, r); ok(`${name} has no broken text`, r && !r.odd, r); ok(`${name} is the right page`, await more());
  };
  await look('home');
  for (const t of ['search', 'library']) { await ev(t => switchTab(t), t); await look(t, () => ev(t => tab === t, t)); }
  await ev(() => { libGrid = true; libraryRedraw(); }); await look('library covers'); await ev(() => { libGrid = false; libraryRedraw(); });
  await ev(() => push(ManageDownloadsScreen)); await look('manage downloads'); await ev(() => back());
  await ev(() => go('playlist', 1)); await look('playlist');
  await ev(() => go('album', demo.T[0].albumId)); await look('album');
  await ev(() => go('artist', demo.T[2].artists[0].id)); await W(900); await look('artist', () => ev(() => !!document.querySelector('.screen:not([hidden]) .at')));
  await ev(() => push(SettingsScreen)); await look('settings');
  await ev(() => push(StatsScreen)); await look('stats');
  await ev(() => { play(demo.T, 0); openPlayer(); }); await W(1800); await shot('player');
  ok('player is open and playing', await ev(() => document.querySelector('#player').classList.contains('open') && P.playing));
  for (const pane of ['queue', 'lyrics']) { const b = p.locator(`#player [data-pane="${pane}"]`).first(); if (await b.count()) { await b.click(); await W(900); await shot(pane); ok(`${pane} opens`, await ev(v => npView === v, pane)); await b.click(); await W(500); } else ok(`${pane} has a button`, false); }
} };
