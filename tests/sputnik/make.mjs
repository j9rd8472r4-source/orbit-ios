// Makes the signed lists and files store.swift reads: node make.mjs <dir>; prints the public key.
import fs from 'node:fs'; import path from 'node:path'; import { newKey, print, signFeed } from '../../tools/sputnik/lib.mjs';
const out = process.argv[2], site = path.join(out, 'site/files'), k = newKey(), other = newKey(); fs.mkdirSync(site, { recursive: true });
const put = d => { const p = print(d); fs.writeFileSync(path.join(site, p), d); return p; };
const design = (id, rev, files, needs = 1) => { const m = { id, rev, files: Object.fromEntries(Object.entries(files).map(([n, d]) => [n, put(Buffer.from(d))])), bytes: 10 }; return { id, rev, name: id, note: '', made: '2026-12-25', needs, manifest: put(Buffer.from(JSON.stringify(m))) }; };
const a1 = design('a', 1, { 'index.html': 'design a1', 'x.js': 'x', 'same.js': 'shared' }), a2 = design('a', 2, { 'index.html': 'design a2' }), b1 = design('b', 1, { 'index.html': 'design b1' }), f = design('future', 1, { 'index.html': 'f' }, 9);
const feed = (serial, designs, more = {}) => ({ v: 1, serial, made: '2026-12-25', designs, ...more }), write = (n, o) => fs.writeFileSync(path.join(out, n), JSON.stringify(o));
write('feed1.json', signFeed(feed(1, [a1]), k.private)); write('feed2.json', signFeed(feed(2, [a1, a2, b1, f], { engine: { lockMotion: 0 }, tools: { 'probe.js': print(Buffer.from('nope')) } }), k.private)); write('feed3.json', signFeed(feed(3, [a1, b1], { pulled: ['b.1'] }), k.private));
write('feed-stranger.json', signFeed(feed(9, [a1]), other.private)); const c = signFeed(feed(1, [a1]), k.private); c.payload = Buffer.from(JSON.stringify(feed(1, []))).toString('base64'); write('feed-changed.json', c); console.log(k.public);
