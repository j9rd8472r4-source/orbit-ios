'use strict';
// Orbit's page inside Magneto: the icons row, the banner that melts as you scroll, and resting while another side covers it.
module.exports = { sizes: [[390, 844], [375, 667], [430, 932]], async run({ ev, W, ok, shot, w, h, swipe }) {
  await W(800);
  const at = await ev(() => { const r = s => { const b = document.querySelector('.screen:not([hidden]) ' + s).getBoundingClientRect(); return [b.x, b.y, b.right, b.bottom].map(Math.round); }; return { marks: [...document.querySelectorAll('.side-marks button')].map(b => { const r = b.getBoundingClientRect(); return [b.dataset.side, Math.round(r.x), Math.round(r.y), r.width, r.height, b.getAttribute('aria-pressed')]; }), row: r('.side-marks'), chips: r('.tchips'), gear: r('.th button:last-child') }; });
  ok('three sides, Orbit lit', at.marks.map(m => m[0]).join() === 'orbit,signal,splashdown' && at.marks[0][5] === 'true' && at.marks[0][1] === 12 && at.marks.every(m => m[3] >= 44 && m[4] >= 44), at);
  ok('the row is clear of the chips and the edge', at.row[2] <= at.chips[0] || at.row[3] <= at.chips[1], at);
  const seen = () => ev(() => +getComputedStyle(document.querySelector('.screen:not([hidden]) .home-mhead')).opacity);
  await swipe(w / 2, h * .7, 0, -300, 10); await W(900); ok('scrolling down: the banner is gone', await seen() === 0, await seen()); await shot('sides scrolled');
  await swipe(w / 2, h * .4, 0, 110, 10); await W(900); ok('a swipe up: it is back', await seen() === 1, await seen()); await shot('sides back');
  const rest = await ev(async () => { const wait = ms => new Promise(r => setTimeout(r, ms)); let n = 0, on = true; const f = () => { n++; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); await wait(200); orbitCovered(true); await wait(60); const a = n; await wait(300); const b = n, hid = document.hidden; orbitCovered(false); await wait(300); on = false; return { a, b, c: n, hid, back: document.hidden }; });
  ok('covered, it draws nothing; back again, it goes on', rest.a > 3 && rest.b === rest.a && rest.c > rest.b && rest.hid && !rest.back, rest);
} };
