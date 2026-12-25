'use strict';
// Fingers: every gesture of the bottom bar, the player, the menus and the back swipe, and what a tap on a row or a picture does.
module.exports = { sizes: [[390, 844]], async run({ p, ev, W, ok, swipe, hold, w, h, shot }) {
  const sheet = () => ev(() => !document.querySelector('#sheet').hidden), full = () => ev(() => document.getElementById('player').classList.contains('open')), title = () => ev(() => current() && current().title);
  const pullSheet = async () => { const y = await ev(() => document.querySelector('#sheet').getBoundingClientRect().top + 80); await swipe(195, Math.max(200, y > 300 ? y : 520), 0, 330, 10); await W(800); };
  const V = '.screen:not([hidden]) ', quiet = () => ev(() => document.querySelector('#player').classList.contains('quiet')), playing = () => ev(() => P.playing + '|' + current().title);
  // a tap on an artist's name in a list plays the song (rule: names in lists are not links)
  const tapName = async (where, sel) => {
    const r = p.locator(sel).first(); if (!await r.count()) return ok(`${where} has a row with a name`, false);
    await r.evaluate(e => e.scrollIntoView({ block: 'center' })); await W(500); const b = await r.boundingBox(), n = await ev(() => document.querySelectorAll('.screen').length), was = await title();
    await p.touchscreen.tap(b.x + 18, b.y + b.height / 2); await W(700); const now = await title();
    ok(`${where}: a tap on the name plays the song`, await ev(() => document.querySelectorAll('.screen').length) === n && now && now !== was, { was, now });
  };
  await tapName('home', `${V}.trow .meta .s, ${V}[data-ref] .meta .s`);
  await ev(() => go('playlist', 1)); await W(900); await tapName('playlist', `${V}.trow:nth-child(4) .meta .s`); await ev(() => back()); await W(500);
  await ev(() => play(demo.T, 1)); await W(900);
  const bar = h - 69;
  await hold(110, bar); await W(500); ok('hold the bottom bar: song menu', await sheet());
  await pullSheet(); ok('pull the menu down: closes', !(await sheet()));
  let t = await title(); await swipe(150, bar, -110, 0); await W(900); ok('swipe the bottom bar: next song', t !== await title());
  await swipe(110, bar, 0, -420, 12); await W(800); ok('drag the bottom bar up: player', await full());
  await hold(250, 550); await W(500); ok('hold the title: song menu', await sheet()); await pullSheet(); ok('and it closes', !(await sheet()));
  t = await title(); await swipe(330, 560, -180, 0); await W(900); ok('swipe the title: next song', t !== await title());
  // the picture: one tap folds the buttons away, one tap brings them back and does nothing else
  if (await quiet()) { await p.touchscreen.tap(w / 2, h * .3); await W(500); }
  await p.touchscreen.tap(w / 2, h * .3); await W(700); ok('tap the picture: buttons fold away', await quiet()); await shot('folded');
  const a = await playing(); await p.touchscreen.tap(w / 2, h * .93); await W(700); ok('tap low down: only brings them back', !(await quiet()) && await playing() === a);
  await W(8000); ok('left alone: they fold away', await quiet()); await ev(() => webPlayer('next')); await W(850); ok('and stay away on the next song', await quiet());
  await p.touchscreen.tap(w / 2, h * .6); await W(500); const play = await p.locator('.fp-play').boundingBox(); await p.touchscreen.tap(play.x + 30, play.y + 30); await W(400); ok('pause works', !(await quiet()) && /^false/.test(await playing()));
  await W(7500); ok('paused: the buttons stay', !(await quiet()));
  ok('no button in the player is under 44 points', !(await ev(() => [...document.querySelectorAll('#player.open button')].filter(x => x.offsetParent && (x.offsetWidth < 44 || x.offsetHeight < 44)).map(x => `${x.className} ${x.getAttribute('aria-label')} ${x.offsetWidth}x${x.offsetHeight}`).join())));
  await p.click('[data-pane="queue"]'); await W(700); ok('no names to hit in the queue', await ev(() => !document.querySelector('.fp-stage .al'))); await p.click('[data-pane="queue"]'); await W(700);
  await p.locator('.fp-by .al').first().tap(); await W(1000); ok('the name in the player opens the artist', await ev(() => !!document.querySelector('.screen:not([hidden]) .at')));
  await ev(() => openPlayer()); await W(900); await swipe(195, 330, 0, 380, 12); await W(800); ok('pull down: the player closes', !(await full()));
  const deep = () => ev(() => stacks[tab].length), d = await deep(); await swipe(6, 560, 270, 0, 10); await W(900); ok('swipe from the left edge: back', await deep() < d);
} };
