// Draws an app icon (1024 px PNG): a play triangle on a vertical gradient. Not YouTube's logo.
// Videos (white on blue): node ios/Videos/make-icon.js    Signal (red on black): node ios/Videos/make-icon.js signal
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const N = 1024, SS = 4, px = Buffer.alloc(N * (N * 3 + 1));
const SIGNAL = process.argv[2] === 'signal';
const [top, bottom, fg] = SIGNAL ? [[28, 27, 25], [7, 7, 7], [255, 51, 34]] : [[59, 130, 246], [29, 78, 216], [255, 255, 255]];
const tri = [[400, 300], [400, 724], [760, 512]];       // the play triangle
const inside = (x, y) => { const s = (a, b) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); return s(tri[0], tri[1]) <= 0 && s(tri[1], tri[2]) <= 0 && s(tri[2], tri[0]) <= 0; };
for (let y = 0; y < N; y++) {
  px[y * (N * 3 + 1)] = 0;
  for (let x = 0; x < N; x++) {
    let cover = 0;
    for (let i = 0; i < SS; i++) for (let j = 0; j < SS; j++) cover += inside(x + (i + 0.5) / SS, y + (j + 0.5) / SS);
    cover /= SS * SS;
    const o = y * (N * 3 + 1) + 1 + x * 3;
    for (let c = 0; c < 3; c++) { const bg = top[c] + (bottom[c] - top[c]) * y / N; px[o + c] = Math.round(bg + (fg[c] - bg) * cover); }
  }
}
const chunk = (type, data) => { const b = Buffer.alloc(8 + data.length + 4); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])) >>> 0, 8 + data.length); return b; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 2;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(path.join(__dirname, '..', SIGNAL ? 'Signal' : 'Videos', 'Assets.xcassets', 'AppIcon.appiconset', 'icon.png'), png);
console.log('icon.png', png.length, 'bytes');
