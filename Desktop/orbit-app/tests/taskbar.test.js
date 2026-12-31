// The buttons on Orbit's picture in the Windows taskbar (desktop/taskbar.js).
const test = require('node:test');
const assert = require('node:assert');
const { createTaskbar, buttonsFor, bitmap, SIZE } = require('../desktop/taskbar');

test('like, previous, play and next, following the song', () => {
  assert.deepStrictEqual(buttonsFor({ title: 'A', playing: true, liked: true }).map(b => [b.cmd, b.glyph]), [['like', 'liked'], ['previous', 'previous'], ['toggle', 'pause'], ['next', 'next']]);
  assert.strictEqual(buttonsFor({ title: 'A' })[2].tooltip, 'Play');
  assert.ok(buttonsFor(null).every(b => b.flags[0] === 'disabled'));
});

test('a press reaches the page, and the icons suit a light or a dark taskbar', () => {
  let shown = null; const sent = [], theme = { shouldUseDarkColorsForSystemIntegratedUI: false, on() {} };
  const bar = createTaskbar({ platform: 'win32', nativeTheme: theme, nativeImage: { createFromBitmap: b => b }, getWindow: () => ({ isDestroyed: () => false, isVisible: () => true, setThumbarButtons: b => { shown = b; } }), onCommand: c => sent.push(c) });
  bar.set({ title: 'A', playing: false }); shown.forEach(b => b.click());
  assert.deepStrictEqual(sent, ['like', 'previous', 'toggle', 'next']);
  assert.ok(shown[2].icon.equals(bitmap('play', false)) && !shown[2].icon.equals(bitmap('play', true)));
  assert.strictEqual(shown[0].icon.length, SIZE * SIZE * 4);
});
