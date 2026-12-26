// Bringing the old, separate Signal's library into Magneto. iOS keeps apps apart, so it travels as text on the clipboard:
// "SIGNAL1:" + z (squeezed) or r (plain) + base64 of the library as JSON. Signal 3.22.1 copies it; Magneto's Signal reads it.
const Bring = (() => {
  const LIMIT = 199000;   // the app copies at most 200,000 characters
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
  const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const text = async data => { const raw = new TextEncoder().encode(JSON.stringify(data)); return window.CompressionStream ? `SIGNAL1:z${b64(await through(raw, new CompressionStream('gzip')))}` : `SIGNAL1:r${b64(raw)}`; };
  // Everything that fits. If it is too long, the oldest history goes first; saved videos, playlists and channels always stay.
  async function pack(data) {
    let out = await text(data), kept = (data.watched || []).length; const all = kept;
    if (out.length > LIMIT) { data = { ...data }; delete data.taste; out = await text(data); }
    while (out.length > LIMIT && kept) { kept = Math.floor(kept * .7); data.watched = data.watched.slice(0, kept); out = await text(data); }
    if (out.length > LIMIT) throw new Error('This library is too big to copy.');
    return { out, kept, all };
  }
  async function unpack(s) {
    s = String(s).replace(/^SIGNAL1:/, ''); const bytes = Uint8Array.from(atob(s.slice(1)), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(s[0] === 'z' ? await through(bytes, new DecompressionStream('gzip')) : bytes));
  }
  return { pack, unpack };
})();
