// Puts a design online for Sputnik, or takes one back.
//   node tools/sputnik/publish.mjs <design folder> --out <checkout of the sputnik branch>
//   node tools/sputnik/publish.mjs --out <...> [--pull id.rev] [--drop id] [--engine name=value|name=] [--tool file.js]
// The folder is flat: design.json { id, rev, name, note, needs, js: [], css: [], options: {} } and its files. Files with the name of an
// Orbit file replace it; css goes after Orbit's last stylesheet, js after its last script. Without design.json's js and css it can also
// be a complete index.html. Everything else comes from Web/. A changed design needs a higher rev.
// The key is read from SPUTNIK_KEY (a path), never from the repository. Nothing is pushed: commit and push the checkout yourself.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openFeed, print, readDesign, signFeed } from './lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), args = process.argv.slice(2), opt = {}, many = { pull: [], drop: [], engine: [], tool: [] };
let folder;
for (let i = 0; i < args.length; i++) { const a = args[i]; if (!a.startsWith('--')) folder = a; else if (many[a.slice(2)]) many[a.slice(2)].push(args[++i]); else opt[a.slice(2)] = args[++i]; }
const stop = why => { console.error(why); process.exit(1); };
if (!opt.out) stop('Say where the checkout of the sputnik branch is: --out <folder>');
if (path.resolve(opt.out).startsWith(root + path.sep) || path.resolve(opt.out) === root) stop('--out must be its own checkout, not this one');
const keyFile = process.env.SPUTNIK_KEY || stop('Set SPUTNIK_KEY to the path of the signing key'), pem = fs.readFileSync(keyFile, 'utf8');
const listFile = path.join(opt.out, 'feed.json'), blobs = path.join(opt.out, 'files');
fs.mkdirSync(blobs, { recursive: true });
const feed = fs.existsSync(listFile) ? openFeed(JSON.parse(fs.readFileSync(listFile, 'utf8')), pem) : { v: 1, serial: 0, made: '', designs: [], pulled: [], engine: {}, tools: {} };
const keep = d => { const p = print(d); fs.writeFileSync(path.join(blobs, p), d); return p; }, today = new Date().toISOString().slice(0, 10);

if (folder) {
  const d = JSON.parse(fs.readFileSync(path.join(folder, 'design.json'), 'utf8'));
  if (!/^[a-z0-9-]{1,40}$/.test(d.id || '') || !(Number.isInteger(d.rev) && d.rev > 0) || !d.name) stop('design.json needs an id, a rev and a name');
  const newest = Math.max(0, ...feed.designs.filter(x => x.id === d.id).map(x => x.rev));
  if (d.rev <= newest) stop(`${d.id}.${newest} is already online: raise rev`);
  if (feed.pulled.includes(`${d.id}.${d.rev}`)) stop('That version was taken back: raise rev');
  const all = fs.mkdtempSync(path.join(os.tmpdir(), 'design-')); fs.cpSync(path.join(root, 'Web'), all, { recursive: true });
  for (const n of fs.readdirSync(folder)) if (n !== 'design.json') fs.copyFileSync(path.join(folder, n), path.join(all, n));
  let page = fs.readFileSync(path.join(all, 'index.html'), 'utf8');
  const after = (what, tags) => { if (!tags.length) return; const m = [...page.matchAll(what)].pop() || stop('index.html has no place for the css or js'); page = page.slice(0, m.index + m[0].length) + '\n' + tags.join('\n') + page.slice(m.index + m[0].length); };
  after(/<link[^>]*rel="?stylesheet"?[^>]*>/g, (d.css || []).map(n => `<link rel="stylesheet" href="${n}">`));
  after(/<script[^>]*src=[^>]*><\/script>/g, [...(d.options ? [`<script>window.DESIGN_OPTIONS = ${JSON.stringify(d.options).replace(/</g, '\\u003c')};</script>`] : []), ...(d.js || []).map(n => `<script src="${n}"></script>`)]);
  fs.writeFileSync(path.join(all, 'index.html'), page);
  // what the page asks for is there, and every script can be read
  for (const m of page.matchAll(/(?:src|href)="([^":#?]+\.[a-z0-9]+)"/g)) if (!fs.existsSync(path.join(all, m[1]))) stop(`index.html asks for ${m[1]}, which isn't there`);
  for (const n of fs.readdirSync(folder)) if (n.endsWith('.js')) execFileSync(process.execPath, ['--check', path.join(all, n)], { stdio: ['ignore', 'ignore', 'inherit'] });
  const r = readDesign(all); for (const b of r.blobs.values()) keep(b);
  const manifest = keep(Buffer.from(JSON.stringify({ id: d.id, rev: d.rev, files: r.files, bytes: r.bytes })));
  feed.designs.push({ id: d.id, rev: d.rev, name: d.name, note: d.note || '', made: today, needs: d.needs || 1, manifest });
  // the last three versions of a design stay online, so there is always one to go back to
  const mine = feed.designs.filter(x => x.id === d.id).sort((a, b) => b.rev - a.rev).slice(3); feed.designs = feed.designs.filter(x => !mine.includes(x));
  if (opt.copy) fs.cpSync(all, opt.copy, { recursive: true });
  fs.rmSync(all, { recursive: true }); console.log(`${d.id}.${d.rev}: ${Object.keys(r.files).length} files, ${(r.bytes / 1e6).toFixed(1)} MB`);
}
for (const k of many.pull) { if (!/^[a-z0-9-]+\.\d+$/.test(k)) stop(`--pull wants id.rev, not ${k}`); if (!feed.pulled.includes(k)) feed.pulled.push(k); feed.designs = feed.designs.filter(x => `${x.id}.${x.rev}` !== k); }
for (const id of many.drop) feed.designs = feed.designs.filter(x => x.id !== id);
for (const e of many.engine) { const [k, v] = e.split('='); if (v === '') delete feed.engine[k]; else if (Number.isFinite(+v)) feed.engine[k] = +v; else stop(`--engine wants a number, not ${e}`); }
for (const t of many.tool) feed.tools[path.basename(t)] = keep(fs.readFileSync(t));
feed.serial++; feed.made = new Date().toISOString();

// files nothing in the list needs any more
const used = new Set(Object.values(feed.tools)); for (const d of feed.designs) { used.add(d.manifest); Object.values(JSON.parse(fs.readFileSync(path.join(blobs, d.manifest), 'utf8')).files).forEach(p => used.add(p)); }
for (const f of fs.readdirSync(blobs)) if (!used.has(f)) fs.unlinkSync(path.join(blobs, f));
const signed = signFeed(feed, pem); openFeed(signed, pem); fs.writeFileSync(listFile, JSON.stringify(signed));
console.log(`list ${feed.serial}: ${feed.designs.map(d => `${d.id}.${d.rev}`).join(', ') || 'no designs'}, ${fs.readdirSync(blobs).length} files`);
