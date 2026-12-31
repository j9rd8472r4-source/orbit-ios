// The song's buttons in the little picture Windows shows when the pointer rests on Orbit in the taskbar (5.8): like, previous, play or
// pause, next. The song's name above it is the window's title (web/desktop.js nowPlaying). Windows only; elsewhere this does nothing.
const G = {
  add: ['...###...', '.##...##.', '.#..#..#.', '#...#...#', '#.#####.#', '#...#...#', '.#..#..#.', '.##...##.', '...###...'],
  liked: ['.........', '.##...##.', '####.####', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....'],
  previous: ['.........', '.#.....#.', '.#...###.', '.#.#####.', '.#######.', '.#.#####.', '.#...###.', '.#.....#.', '.........'],
  next: ['.........', '.#.....#.', '.###...#.', '.#####.#.', '.#######.', '.#####.#.', '.###...#.', '.#.....#.', '.........'],
  play: ['.##......', '.####....', '.######..', '.########', '.########', '.########', '.######..', '.####....', '.##......'],
  pause: ['.........', '.###.###.', '.###.###.', '.###.###.', '.###.###.', '.###.###.', '.###.###.', '.###.###.', '.........'],
};
const SIZE = 32, DOT = 3, OFF = 2;   // 32 points for a screen at 200 %, so 16 on a plain one
// one glyph as raw pixels (blue, green, red, alpha), in one plain colour
function bitmap(name, light) {
  const b = Buffer.alloc(SIZE * SIZE * 4), v = light ? 255 : 26;
  G[name].forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '#') return;
    for (let j = 0; j < DOT; j++) for (let i = 0; i < DOT; i++) { const n = ((OFF + y * DOT + j) * SIZE + OFF + x * DOT + i) * 4; b[n] = b[n + 1] = b[n + 2] = v; b[n + 3] = 255; }
  }));
  return b;
}
function buttonsFor(s) {
  const off = !s || !s.title;
  return [['like', s?.liked ? 'liked' : 'add', s?.liked ? 'Remove from Liked songs' : 'Add to Liked songs'], ['previous', 'previous', 'Previous'], ['toggle', s?.playing ? 'pause' : 'play', s?.playing ? 'Pause' : 'Play'], ['next', 'next', 'Next']]
    .map(([cmd, glyph, tooltip]) => ({ cmd, glyph, tooltip, flags: off ? ['disabled'] : ['enabled'] }));
}
function createTaskbar({ nativeImage, nativeTheme, getWindow, onCommand, platform = process.platform }) {
  let state = null; const icons = new Map();
  // The taskbar has its own light or dark setting in Windows; dark buttons on a light one and the other way round.
  const light = () => nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors;
  const icon = name => { const k = `${name}${light()}`; if (!icons.has(k)) icons.set(k, nativeImage.createFromBitmap(bitmap(name, light()), { width: SIZE, height: SIZE, scaleFactor: 2 })); return icons.get(k); };
  function draw() {
    const w = getWindow(); if (platform !== 'win32' || !w || w.isDestroyed() || !w.isVisible()) return;
    w.setThumbarButtons(buttonsFor(state).map(b => ({ icon: icon(b.glyph), tooltip: b.tooltip, flags: b.flags, click: () => onCommand(b.cmd) })));
  }
  nativeTheme.on('updated', draw);
  return { draw, set(s) { state = { title: String(s?.title || ''), playing: !!s?.playing, liked: !!s?.liked }; draw(); } };
}
module.exports = { createTaskbar, buttonsFor, bitmap, SIZE };
