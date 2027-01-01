'use strict';
// The hidden dancer: he comes with his song and goes with it, the words leave him room, and without his drawing (it is not in GitHub)
// the song plays like any other. EGG_PARTS=<egg-parts.js> tests him with the real drawing; otherwise plain boxes stand in for it.
const fs = require('fs');
module.exports = { sizes: [[390, 844], [375, 667]], async run({ p, ev, W, ok, shot }) {
  const parts = process.env.EGG_PARTS ? fs.readFileSync(process.env.EGG_PARTS, 'utf8') : `(() => { const S = { head: [500, 560], 'head-dead': [500, 560], 'head-ooh': [500, 560], body: [714, 600], fist: [114, 130], shoe: [170, 90], arm: [420, 150], 'arm-in': [420, 120], leg: [440, 170], 'leg-in': [440, 140], limp: [212, 200] }; window.OrbitEggParts = Object.fromEntries(Object.entries(S).map(([k, [w, h]]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = k.startsWith('head') ? '#e8bfa6' : '#2a2b2f'; g.fillRect(0, 0, w, h); return [k, c.toDataURL()]; })); })();`;
  const song = () => ev(() => { const t = { ...demo.T[1], title: 'Gangnam Style (강남스타일)', artists: [{ name: 'PSY', id: 'UCx' }] }; play([t, demo.T[2]], 0); openPlayer(); });
  ok('only that song', await ev(() => { const s = (title, ...a) => OrbitEgg.secret({ title, artists: a.map(name => ({ name })) }); return s('Gangnam Style', 'PSY') && s('강남스타일', '싸이') && !s('Gangnam Style (Remix)', 'PSY') && !s('Gentleman', 'PSY') && !s('Gangnam Style', 'Upsy Daisy'); }));
  await p.context().route('**/egg-parts.js', r => r.fulfill({ body: parts, contentType: 'text/javascript' }));
  await song(); await W(3500); await ev(() => stageIdle());
  ok('he is up', await ev(() => !!document.querySelector('.fp-sky > .egg-cv') && OrbitEgg.up(document.querySelector('.fp-sky'))));
  const seen = () => ev(() => { const c = document.querySelector('.egg-cv'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }); ok('he is drawn', await seen() > 4000);
  const beat = await ev(() => OrbitEgg.beat); await W(1000); const then = await ev(() => OrbitEgg.beat); ok('he dances to the song', then - beat > 1.5 && then - beat < 3.5, [beat, then]);
  ok('the words leave him room', await ev(() => { const z = OrbitZone(document.querySelector('.fp-sky')); return z[1] < innerWidth * .6; })); await shot('egg'); const ms = []; for (let i = 0; i < 12; i++) { await W(70); ms.push(await ev(() => OrbitEgg.ms)); } ms.sort((a, b) => a - b); ok('one picture of him is quick', ms[6] < 25, ms);
  await ev(() => send('toggle')); await W(1500); const a = await ev(() => OrbitEgg.beat); await W(400); ok('paused, he lands and stands', await ev(a => OrbitEgg.beat === a && a % 1 === 0, a)); await ev(() => send('toggle'));
  await W(300); await ev(() => send('next')); await W(1500); ok('he goes with his song', await ev(() => !document.querySelector('.egg-cv') && OrbitZone(document.querySelector('.fp-sky'))[1] > innerWidth * .9));
} };
