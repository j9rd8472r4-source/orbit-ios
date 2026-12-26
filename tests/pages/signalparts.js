'use strict';
// Signal's own parts inside the one app: the bar (Shorts hidden, a song beside it), the icons row, the banner that melts, the old app's library.
module.exports = { side: 'signal', sizes: [[390, 844], [375, 667], [430, 932]], async run({ p, ev, W, ok, shot, w, h, swipe }) {
  const url = p.url(), fresh = async () => { await p.goto(url); await p.waitForFunction(() => document.querySelector('.vsignal-card') && !document.querySelector('#vsplash'), null, { timeout: 9000 }); await ev(() => { window.wait = ms => new Promise(r => setTimeout(r, ms)); }); };
  const box = s => ev(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; }, s);
  // the bar: no upload button; with Shorts hidden two tabs, evenly spaced; the song at the left when there is one
  await fresh(); const tabs = () => ev(() => [...document.querySelectorAll('#tabs button')].filter(b => b.offsetWidth).map(b => ({ t: b.dataset.tab, x: b.getBoundingClientRect().x, w: b.offsetWidth, h: b.offsetHeight })));
  await ev(() => setNoShorts(false)); await W(200); let t = await tabs(); ok('three tabs', t.map(x => x.t).join() === 'video,vshorts,vyou', t);
  await ev(() => setNoShorts(true)); await W(600); t = await tabs(); ok('Shorts hidden: Home and You share the bar', t.length === 2 && Math.abs(t[0].w - w / 2) < 2 && Math.abs(t[1].w - w / 2) < 2, t); ok('the wheel is drawn', await ev(() => !!document.querySelector('#songbar canvas'))); await shot('signal bar');
  await ev(() => signalSong({ title: 'A made-up song', artist: 'Nobody', art: '', playing: true })); await W(600); t = await tabs(); const strip = await box('#songstrip'), play = await box('#songstrip .c');
  ok('a song: its strip sits beside the tabs', strip && strip.r <= t[0].x + 3 && play.w >= 44 && play.h >= 44 && t.every(x => x.w >= 44 && x.h >= 44), { strip, t }); await shot('signal with a song');
  await ev(() => signalSong(null)); await W(300); ok('no song: no strip', await ev(() => getComputedStyle(document.querySelector('#songstrip')).display === 'none'));
  // the icons row, and the banner that melts away
  const marks = await ev(() => [...document.querySelectorAll('.side-marks button')].map(b => { const r = b.getBoundingClientRect(); return [b.dataset.side, Math.round(r.x), Math.round(r.y), r.width, r.height, b.getAttribute('aria-pressed')]; }));
  ok('three sides, Signal lit, from 12 points in', marks.length === 3 && marks.map(m => m[0]).join() === 'orbit,signal,splashdown' && marks.map(m => m[5]).join() === 'false,true,false' && marks[0][1] === 12 && marks[2][1] === 100 && marks.every(m => m[3] >= 44 && m[4] >= 44), marks);
  const head = await ev(() => { const q = s => document.querySelector('.screen:not([hidden]) ' + s).getBoundingClientRect(); return { word: q('.side-marks').right <= q('.signal-home-wordmark').left, bell: q('.signal-home-wordmark').right <= q('.head-btns').left, end: q('.head-btns').right <= innerWidth, art: !!document.querySelector('.vhead .aero-deco img') }; });
  ok('nothing in the banner overlaps', head.word && head.bell && head.end && head.art, head);
  const seen = () => ev(() => +getComputedStyle(document.querySelector('.screen:not([hidden]) .vhead')).opacity);
  await swipe(w / 2, h * .7, 0, -320, 10); await W(900); ok('scrolling down: the banner is gone', await seen() === 0, await seen()); await shot('signal scrolled');
  await swipe(w / 2, h * .4, 0, 120, 10); await W(900); ok('a swipe up: it is back', await seen() === 1, await seen());
  // the old app's "Move to Magneto": what the phone hands over arrives by itself
  const moved = await ev(async () => { const p = await Bring.pack({ savedVideos: [{ id: 'BBBBBBBBBBB', title: 'y' }] }); let signed = 0; const was = signalAccountChanged; window.signalAccountChanged = () => { signed++; }; await signalMoved(p.out.slice(8), true); window.signalAccountChanged = was; return { say: document.querySelector('#toast').innerText, signed }; });
  ok('the old app arrives by itself', /1 saved video\. Signed in to YouTube/.test(moved.say) && moved.signed === 1, moved);
  // the old app's library: out, through text, and in again; twice adds nothing twice
  const r = await ev(async () => { const old = { savedVideos: [{ id: 'AAAAAAAAAAA', title: 'x' }, { id: 'bad' }], vLists: [{ id: 'old1', name: 'Kept', items: [] }], subs: [{ id: 'UCold', name: 'Old channel' }], watched: Array.from({ length: 400 }, (_, i) => ({ v: { id: `old${String(i).padStart(8, '0')}`, title: 'Title '.repeat(8) + i }, at: i, pos: 1, dur: 2 })), vHideShorts: true, junk: 1 };
    const packed = await Bring.pack(old), one = await orbitLocal.call('vBringIn', [await Bring.unpack(packed.out)]), two = await orbitLocal.call('vBringIn', [await Bring.unpack(packed.out)]), back = await orbitLocal.call('vCarryOut'); let no = ''; try { await orbitLocal.call('vBringIn', [null]); } catch (e) { no = e.message; }
    const noise = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(36)).join(''), big = await Bring.pack({ savedVideos: old.savedVideos, watched: Array.from({ length: 500 }, (_, i) => ({ v: { id: 'x', title: noise(700) }, at: i })) });
    return { head: packed.out.slice(0, 8), one, two, saved: back.savedVideos.length, junk: 'junk' in back, no, big: big.out.length, kept: big.kept }; });
  ok('the old library comes across', r.head === 'SIGNAL1:' && r.one.saved === 1 && r.one.lists === 1 && r.one.subs === 1 && r.one.watched === 400, r); ok('bringing it twice adds nothing', !r.two.saved && !r.two.lists && !r.two.subs && !r.two.watched, r); ok('nothing else comes along', !r.junk && !!r.no, r); ok('a huge one drops only the oldest history', r.big <= 199000 && r.kept > 0 && r.kept < 500, r);
} };
