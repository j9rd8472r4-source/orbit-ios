'use strict';
// Apple's own looping video on top of an artist page: first thing there, the name over its lower part, resting when it can't be seen, and what happens without one.
// SCENE_STILL and SCENE_VIDEO: addresses of a real still and video to look at instead of the made-up ones.
module.exports = { sizes: [[393, 852], [375, 667]], async run({ p, ev, W, ok, shot }) {
  await ev(async ([still, video]) => { window.orbitArtistTest = true; window.log = []; window.found = {}; window.slow = 50;
    if (!video) {
      const k = document.createElement('canvas'); k.width = k.height = 240; const g = k.getContext('2d'), paint = i => { g.fillStyle = '#5b86b0'; g.fillRect(0, 0, 240, 240); g.fillStyle = '#e7c9a9'; g.beginPath(); g.arc(120 + i, 85, 45, 0, 7); g.fill(); g.fillStyle = '#223'; g.fillRect(60 + i, 132, 120, 110); };
      paint(0); still = k.toDataURL('image/jpeg'); const rec = new MediaRecorder(k.captureStream(20), { mimeType: 'video/webm' }), parts = []; rec.ondataavailable = e => parts.push(e.data); rec.start(); for (let i = 0; i < 14; i++) { paint(i); await new Promise(r => setTimeout(r, 50)); } await new Promise(r => { rec.onstop = r; rec.stop(); }); video = URL.createObjectURL(new Blob(parts, { type: 'video/webm' }));
    }
    window.R = { still, video, small: '', list: 'none.m3u8', cover: false };
    const f = window.fetch; window.fetch = async (u, o) => { u = String(u); if (!u.startsWith('artist?')) return f(u, o); const q = new URLSearchParams(u.slice(7)); log.push(q.get('kind')); if (q.get('kind') !== 'ready') return new Response('', { status: 404 }); await new Promise(r => setTimeout(r, slow)); const r = found[q.get('id')]; return r ? new Response(JSON.stringify(r)) : new Response('', { status: 404 }); };
    window.A = demo.T[0].artists[0].id; window.S = () => { const e = [...document.querySelectorAll('.screen:not([hidden]) .at')].pop(), v = e && e.querySelector('.atop-film video'); return { ...(e && e._live && e._live.state()), still: !!(e && e.querySelector('.atop-film img')), v: v ? !v.paused : null, drift: !!(e && e.querySelector('.atop-film.drift')) }; }; }, [process.env.SCENE_STILL, process.env.SCENE_VIDEO]);
  await ev(() => { found[A] = R; go('artist', A); }); await W(2200);
  let s = await ev(() => S()); ok('their video fills the top and plays', s.mode === 3 && s.still && s.film && s.v, s); ok('nothing else is made for them', await ev(() => log.join()) === 'ready', await ev(() => log)); await shot('film');
  const over = await ev(() => { const c = document.querySelector('.screen:not([hidden]) .atop-cv'); return { on: getComputedStyle(c).opacity, font: S().font }; }); ok('the name is over it', +over.on === 1 && !!over.font, over);
  await ev(() => { document.getElementById('player').classList.add('open'); }); await W(300); ok('it rests under the player', (await ev(() => S())).v === false); await ev(() => { document.getElementById('player').classList.remove('open'); }); await W(300); ok('and goes on after it', (await ev(() => S())).v === true);
  await ev(() => back()); await W(500); ok('no video is left running', await ev(() => [...document.querySelectorAll('.atop-film video')].every(v => v.paused)));
  await ev(() => { localStorage.setItem('atop-pose', JSON.stringify({ [A]: 2 })); go('artist', A); }); await W(1500); s = await ev(() => S()); ok('it wins over a pose picked before', s.mode === 3, s); await ev(() => { localStorage.removeItem('atop-pose'); back(); }); await W(300);
  await ev(() => { found[A] = { ...R, video: 'broken.m3u8' }; go('artist', A); }); await W(1800); s = await ev(() => S()); ok('a video that does not play: its still, moving a little', s.mode === 3 && s.still && s.drift && !s.film, s); await ev(() => back()); await W(300);
  await ev(() => { delete found[A]; log.length = 0; go('artist', A); }); await W(1800); s = await ev(() => S()); ok('without one: the old way, a clip or their photo', s.mode !== 3 && !s.still, s); ok('which is asked for at once', (await ev(() => log)).slice(0, 3).join() === 'ready,kept,photo', await ev(() => log)); await ev(() => back()); await W(300);
  await ev(() => { found[A] = R; slow = 3500; ArtistTop.look = 200; ArtistTop.wait = 2800; go('artist', A); }); await W(6500); s = await ev(() => S()); ok('a late answer replaces nothing while you look', s.mode !== 3 && !s.still, s);
} };
