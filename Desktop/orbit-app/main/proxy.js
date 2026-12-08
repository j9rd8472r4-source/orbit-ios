// Loopback streaming proxy: <audio src="http://127.0.0.1:PORT/s/SECRET/ID">.
// - Converts the player's Range header into small upstream chunks (fast first audio, no throttling)
// - Re-resolves and resumes transparently when an upstream URL expires or returns 403 mid-song
// - Keeps the first chunk of queued tracks in memory so the next song starts instantly
const http = require('http');
const crypto = require('crypto');

// Tuning lives in app.config.js (streaming.*); these are only fallbacks for tests.
const DEFAULTS = { firstChunkKB: 192, chunkKB: 1024, maxRetries: 3, headCacheTracks: 8 };

function parseRange(header, total) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m) return { start: 0, end: total ? total - 1 : null, partial: false };
  let start = m[1] === '' ? null : +m[1], end = m[2] === '' ? null : +m[2];
  if (start === null && end !== null && total) { start = Math.max(0, total - end); end = total - 1; } // suffix range
  if (start === null) start = 0;
  if (total) end = Math.min(end === null ? total - 1 : end, total - 1);
  if (total && start >= total) return { invalid: true };
  return { start, end, partial: true };
}

// hosts: RegExp[] declared by the providers (core/providers/*.js `hosts`)
function checkUrl(u, hosts) {
  const url = new URL(u);
  if (url.protocol !== 'https:' || !hosts.some(r => r.test(url.hostname))) throw new Error(`blocked upstream host ${url.hostname}`);
  return url;
}

function createProxy({ resolver, hosts, tuning = {}, emit = () => {} }) {
  const t = { ...DEFAULTS, ...tuning };
  const FIRST_CHUNK = t.firstChunkKB * 1024, CHUNK = t.chunkKB * 1024, MAX_RETRIES = t.maxRetries;
  const secret = crypto.randomBytes(12).toString('hex');
  const heads = new Map(); // id -> Buffer (first chunk)
  const check = u => checkUrl(u, hosts);

  async function fetchRange(stream, start, end, signal) {
    check(stream.url);
    const wait = (stream.availableAt || 0) * 1000 + 250 - Date.now(); // honour the site's "valid from" time
    if (wait > 0) await new Promise(ok => { const t = setTimeout(ok, wait); signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
    return fetch(`${stream.url}&range=${start}-${end}`, { headers: stream.headers, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  }

  async function prefetchHead(id) {
    if (heads.has(id)) return;
    const s = await resolver.get(id);
    if (s.mode !== 'chunked' || !s.size) return;
    const r = await fetchRange(s, 0, Math.min(FIRST_CHUNK, s.size) - 1, new AbortController().signal);
    if (r.ok) {
      heads.set(id, Buffer.from(await r.arrayBuffer()));
      if (heads.size > t.headCacheTracks) heads.delete(heads.keys().next().value);
    }
  }

  async function passthrough(req, res, id, stream, ac) {
    check(stream.url);
    const headers = { ...stream.headers };
    if (req.headers.range) headers.Range = req.headers.range;
    const r = await fetch(stream.url, { headers, signal: ac.signal, redirect: 'follow' });
    check(r.url); // redirect target must also be an allowed host
    const out = { 'Content-Type': stream.mime, 'Accept-Ranges': 'bytes' };
    for (const h of ['content-length', 'content-range']) if (r.headers.get(h)) out[h] = r.headers.get(h);
    res.writeHead(r.status, out);
    for await (const piece of r.body) if (!res.write(piece)) await new Promise(ok => res.once('drain', ok));
    res.end();
  }

  async function serve(req, res, id) {
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    const t0 = Date.now();
    let stream = await resolver.get(id);
    if (stream.mode === 'passthrough' || !stream.size) return passthrough(req, res, id, stream, ac);

    const total = stream.size;
    const range = parseRange(req.headers.range, total);
    if (range.invalid) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }); return res.end(); }
    const { start, end } = range;
    res.writeHead(range.partial ? 206 : 200, {
      'Content-Type': stream.mime, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
      ...(range.partial ? { 'Content-Range': `bytes ${start}-${end}/${total}` } : {}),
    });

    let pos = start, retries = 0, first = true;
    const head = heads.get(id);
    if (head && pos < head.length) {
      res.write(head.subarray(pos, Math.min(head.length, end + 1)));
      pos = Math.min(head.length, end + 1);
      emit('stream', { id, event: 'head-hit', ms: Date.now() - t0 });
      first = false;
    }
    while (pos <= end && !ac.signal.aborted) {
      const chunkEnd = Math.min(end, pos + (first ? FIRST_CHUNK : CHUNK) - 1);
      try {
        const r = await fetchRange(stream, pos, chunkEnd, ac.signal);
        if (r.status === 403 || r.status === 410 || r.status >= 500) throw Object.assign(new Error(`upstream ${r.status}`), { status: r.status });
        if (!r.ok) throw new Error(`upstream ${r.status}`);
        for await (const piece of r.body) {
          if (first) { emit('stream', { id, event: 'first-byte', ms: Date.now() - t0 }); first = false; }
          pos += piece.length;
          if (!res.write(piece)) await new Promise(ok => { res.once('drain', ok); ac.signal.addEventListener('abort', ok, { once: true }); });
          if (ac.signal.aborted) break;
        }
        retries = 0;
      } catch (e) {
        if (ac.signal.aborted) break;
        if (++retries > MAX_RETRIES) { emit('stream', { id, event: 'gave-up', error: e.message, pos }); res.destroy(e); return; }
        emit('stream', { id, event: 'retry', error: e.message, pos, retries });
        // Expired / forbidden URL: get a fresh one and resume at the same byte (same recording, same size).
        if (e.status === 403 || e.status === 410) {
          const fresh = await resolver.refresh(id).catch(() => null);
          if (fresh && fresh.size === total) stream = fresh;
        } else await new Promise(ok => setTimeout(ok, 300 * retries));
      }
    }
    res.end();
  }

  const server = http.createServer((req, res) => {
    const m = /^\/s\/([0-9a-f]+)\/([A-Za-z0-9_:-]{1,64})$/.exec(req.url);
    if (!m || m[1] !== secret || req.method !== 'GET') { res.writeHead(404); return res.end(); }
    res.setHeader('Access-Control-Allow-Origin', '*'); // lets the UI's audio analyser read the samples (the secret in the URL is the access control)
    serve(req, res, m[2]).catch(e => {
      emit('stream', { id: m[2], event: 'error', error: e.message, code: e.code });
      if (!res.headersSent) { res.writeHead(e.code === 'unavailable' ? 404 : 502); }
      res.end();
    });
  });

  return {
    listen: () => new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server.address().port))),
    urlFor: (port, id) => `http://127.0.0.1:${port}/s/${secret}/${encodeURIComponent(id)}`,
    prefetchHead, dropHead: id => heads.delete(id),
    close: () => server.close(),
  };
}

module.exports = { createProxy, parseRange, checkUrl };
