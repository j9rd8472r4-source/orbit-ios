// Shared by publish.mjs and the tests: a design is a folder of web files, a feed is one signed list of designs.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const print = d => createHash('sha256').update(d).digest('hex');
export const NAME = /^[A-Za-z0-9_-]{1,60}\.[a-z0-9]{1,8}$/;   // the same rule as DesignStore.isName
export const newKey = () => { const { privateKey, publicKey } = generateKeyPairSync('ed25519'); return { private: privateKey.export({ type: 'pkcs8', format: 'pem' }), public: raw(publicKey) }; };
const raw = k => k.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
export const publicOf = pem => raw(createPublicKey(createPrivateKey(pem)));
export const signFeed = (feed, pem) => { const payload = Buffer.from(JSON.stringify(feed)); return { payload: payload.toString('base64'), sig: sign(null, payload, createPrivateKey(pem)).toString('base64') }; };
export const openFeed = (signed, pem) => { const payload = Buffer.from(signed.payload, 'base64'); if (!verify(null, payload, createPublicKey(createPrivateKey(pem)), Buffer.from(signed.sig, 'base64'))) throw new Error('The published list is not signed with this key.'); return JSON.parse(payload); };

// Reads a folder of web files into { files: { name: fingerprint }, blobs: Map(fingerprint -> bytes), bytes }.
export function readDesign(dir) {
  const files = {}, blobs = new Map(); let bytes = 0;
  for (const n of fs.readdirSync(dir).sort()) {
    const f = path.join(dir, n); if (!fs.statSync(f).isFile()) throw new Error(`${n} is a folder; a design is flat`);
    if (!NAME.test(n)) throw new Error(`The app refuses the file name ${n}`);
    const d = fs.readFileSync(f), p = print(d); if (d.length > 25e6) throw new Error(`${n} is over 25 MB`);
    files[n] = p; blobs.set(p, d); bytes += d.length;
  }
  if (!files['index.html']) throw new Error('No index.html'); if (bytes > 80e6) throw new Error('Over 80 MB');
  return { files, blobs, bytes };
}
