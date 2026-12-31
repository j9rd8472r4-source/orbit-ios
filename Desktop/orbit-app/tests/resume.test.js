// Orbit opens with the song it was closed on, paused at the same second (desktop/web/desktop.js), and Space or Play carries on from there.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'web', 'desktop.js'), 'utf8');

function open(t, store) {
  const sent = [], states = [], keys = [], timers = new Set(), noop = () => {};
  const el = { classList: { add: noop, remove: noop, toggle: noop } }, wait = f => (ms => { const id = f(ms); timers.add(id); return id; });
  const window = {
    orbitDesktop: { info: () => ({}), library: () => 'null', ytm: (...a) => sent.push(a), onYtmState: noop, onYtmRemote: noop, onPairing: noop, pairing: async () => null },
    orbitLocal: { call: async () => null }, orbitState: s => states.push(s), addEventListener: noop, dispatchEvent: noop, requestAnimationFrame: noop, cancelAnimationFrame: noop,
  };
  const document = { documentElement: el, addEventListener: (n, f) => { if (n === 'keydown') keys.push(f); }, querySelectorAll: () => [], getElementById: () => null, title: '' };
  const localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  vm.runInNewContext(SRC, { window, document, localStorage, performance, console, Event, setTimeout: (f, ms) => wait(m => setTimeout(f, m))(ms), clearTimeout, setInterval: (f, ms) => wait(m => setInterval(f, m))(ms) });
  t.after(() => timers.forEach(id => clearTimeout(id)));
  return { P: window.orbitDesktopPlayer.P, cmd: (cmd, d) => window.webkit.messageHandlers.orbit.postMessage({ cmd, ...d }), space: () => keys.forEach(f => f({ code: 'Space', key: ' ', preventDefault: noop })), loads: () => sent.filter(a => a[0] === 'load'), states };
}
const song = (id, title) => ({ id, title, artists: [{ name: 'X' }], duration: 200 });
const A = song('aaaaaaaaaaa', 'A'), B = song('bbbbbbbbbbb', 'B'), later = ms => new Promise(r => setTimeout(r, ms));

test('the last song comes back paused at its second; Space plays from there', async t => {
  const store = {}, one = open(t, store);
  one.cmd('play', { tracks: [A, B], index: 1 }); Object.assign(one.P, { loading: false, playing: false, position: 83.4 }); one.cmd('repeat'); await later(90);
  const two = open(t, store); two.cmd('ready'); await later(90);
  assert.deepStrictEqual([two.P.index, two.P.position, two.P.playing, two.P.repeat], [1, 83.4, false, 'all']);
  assert.strictEqual(two.loads().length, 0, 'nothing plays by itself'); assert.strictEqual(two.states.at(-1).position, 83.4);
  two.space(); await later(20);
  assert.deepStrictEqual(two.loads(), [['load', B.id, 83.4]]); assert.strictEqual(two.P.playing, true);
});

test('a song that was at its end starts over, and a spot that cannot be read is left alone', t => {
  const spot = at => JSON.stringify({ id: A.id, index: 0, at, duration: 200 });
  assert.strictEqual(open(t, { 'orbit.desk.queue': JSON.stringify([A]), 'orbit.desk.spot': spot(199) }).P.position, 0);
  assert.strictEqual(open(t, { 'orbit.desk.queue': '{', 'orbit.desk.spot': spot(5) }).P.index, -1);
  assert.strictEqual(open(t, {}).P.index, -1);
});
