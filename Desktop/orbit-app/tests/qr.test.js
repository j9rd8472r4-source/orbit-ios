// node --test tests/  — core/qr.js, the pairing QR code. (Decoding was checked with OpenCV's QR reader on 2026-12-13 for
// versions 1, 4 and 6; here the structure is checked so a change that breaks it shows up.)
const test = require('node:test');
const assert = require('node:assert');
const { qrMatrix, qrSvg } = require('../core/qr');

test('size grows with the text; finder patterns in three corners', () => {
  assert.strictEqual(qrMatrix('hi').length, 21);
  const m = qrMatrix('http://192.168.0.10:47800/pair?code=ABCDEFGH23');
  assert.strictEqual(m.length, 33);   // version 4
  const n = m.length, finder = (x0, y0) => [0, 1, 2, 3, 4, 5, 6].every(y => [0, 1, 2, 3, 4, 5, 6].every(x => {
    const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
    return m[y0 + y][x0 + x] === (d !== 2);
  }));
  assert.ok(finder(0, 0) && finder(n - 7, 0) && finder(0, n - 7));
  assert.strictEqual(m[n - 8][8], true, 'the dark module');
});

test('too long is refused; the SVG has a quiet zone', () => {
  assert.throws(() => qrMatrix('x'.repeat(200)));
  assert.match(qrSvg('hi'), /viewBox="0 0 29 29"/);
});
