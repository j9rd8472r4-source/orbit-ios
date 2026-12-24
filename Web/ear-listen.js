'use strict';
// Runs inside the hidden YouTube Music page (HiddenYTM.swift, before the site's own scripts), together with ear-measure.js. It reads
// the pieces of a song as the site hands them to the player, a while before they are heard, and posts what it measures in them.
// Safari gets songs as MP4 (AAC) or WebM (Opus); an iPhone has ManagedMediaSource where a Mac has MediaSource. When none of this
// is there the site plays as always and Orbit just doesn't know the beats.
(() => {
  return;   // 6.1.3: switched off. It worked on the sound in the same page that plays it, and songs paused on a real iPhone.
  if (window.__orbitEar) return;
  const post = m => { try { webkit.messageHandlers.orbitYTM.postMessage(m); } catch (e) { /* ignore */ } };
  const owner = (name, f) => { for (const c of name) { let p = window[c] && window[c].prototype; while (p && !Object.prototype.hasOwnProperty.call(p, f)) p = Object.getPrototypeOf(p); if (p) return p; } return null; };
  const MSP = owner(['ManagedMediaSource', 'MediaSource', 'WebKitMediaSource'], 'addSourceBuffer'), SBP = owner(['ManagedSourceBuffer', 'SourceBuffer'], 'appendBuffer');
  if (!MSP || !SBP || !window.OfflineAudioContext) { post({ event: 'ear', how: 'none' }); return; }
  window.__orbitEar = true;
  const SR = 22050, measure = window.OrbitMeasure(post), audio = new WeakMap(), jobs = [];
  let buf = new Uint8Array(0), song = null, busy = false, told = '';
  const tell = how => { if (how !== told) { told = how; post({ event: 'ear', how }); } };

  const add = MSP.addSourceBuffer;
  MSP.addSourceBuffer = function (type) { const b = add.apply(this, arguments), k = /^audio\/(webm|mp4)/.exec(type); if (k) audio.set(b, k[1]); return b; };
  const append = SBP.appendBuffer;
  SBP.appendBuffer = function (d) {
    const k = audio.get(this);
    if (k) try { const x = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength); if (k === 'mp4') takeMp4(x); else takeWebm(x); } catch (e) { buf = new Uint8Array(0); }
    return append.apply(this, arguments);
  };
  const push = (s, t, data, len) => { if (s.done.has(t)) return; s.done.add(t); jobs.push({ song: s, t, data, len }); next(); };

  // --- WebM: a head (EBML, Info, Tracks), then clusters of about ten seconds, each with its own time
  const join = parts => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
  const HEAD = 0x1A45DFA3, SEGMENT = 0x18538067, INFO = 0x1549A966, TRACKS = 0x1654AE6B, CLUSTER = 0x1F43B675;
  function element(b, at) {   // { id, from, size } of the element at `at`, or null when more bytes are needed
    if (at + 1 > b.length) return null;
    const il = Math.clz32(b[at]) - 23; if (il > 4) throw new Error('not webm');
    if (at + il + 1 > b.length) return null;
    let id = 0; for (let i = 0; i < il; i++) id = id * 256 + b[at + i];
    const sl = Math.clz32(b[at + il]) - 23; if (sl > 8) throw new Error('not webm');
    if (at + il + sl > b.length) return null;
    let size = b[at + il] & (255 >> sl), all = size === (255 >> sl); for (let i = 1; i < sl; i++) { const x = b[at + il + i]; size = size * 256 + x; all = all && x === 255; }
    return { id, from: at + il + sl, size: all ? Infinity : size };
  }
  const uint = (b, e) => { let v = 0; for (let i = 0; i < e.size; i++) v = v * 256 + b[e.from + i]; return v; };
  function children(b, from, to, f) { while (from < to) { const e = element(b, from); if (!e || f(e) === false) return; from = e.from + e.size; } }
  const videoId = () => { try { return document.getElementById('movie_player').getVideoData().video_id || ''; } catch (e) { return ''; } };

  function takeWebm(d) {
    const first = d.length > 3 ? ((d[0] << 24 | d[1] << 16 | d[2] << 8 | d[3]) >>> 0) : 0;
    buf = first === HEAD || first === CLUSTER ? d.slice() : join([buf, d]);   // a skip starts again at a cluster
    let at = 0;
    for (;;) {
      const e = element(buf, at); if (!e) break;
      if (e.id === SEGMENT) { at = e.from; continue; }
      if (e.size === Infinity) throw new Error('open element');
      const end = e.from + e.size; if (end > buf.length) break;
      const raw = () => buf.slice(at, end);
      if (e.id === HEAD) song = { id: videoId(), head: [raw(), new Uint8Array([0x18, 0x53, 0x80, 0x67, 1, 255, 255, 255, 255, 255, 255, 255])], scale: 1e6, dur: 0, done: new Set(), hold: null, t0: 0 };
      else if (song && e.id === INFO) {
        song.head.push(raw()); let ticks = 0;
        children(buf, e.from, end, c => { if (c.id === 0x2AD7B1) song.scale = uint(buf, c); if (c.id === 0x4489) { const v = new DataView(buf.buffer, buf.byteOffset + c.from, c.size); ticks = c.size === 8 ? v.getFloat64(0) : v.getFloat32(0); } });
        song.dur = ticks * song.scale / 1e9;
      } else if (song && e.id === TRACKS) song.head.push(raw());
      else if (song && e.id === CLUSTER) {
        let t = 0; children(buf, e.from, end, c => { if (c.id === 0xE7) { t = uint(buf, c) * song.scale / 1e9; return false; } });
        push(song, t, join([...song.head, raw()]), 0);
      }
      at = end;
    }
    buf = buf.slice(at);
  }

  // --- MP4: ftyp and moov (what kind of sound), then fragments: moof (sizes and time) and mdat (the sound). Each fragment is
  // handed on as plain AAC frames with their own small heads (ADTS), which every Safari can decode by itself.
  const word = (b, i) => (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0, long = (b, i) => word(b, i) * 4294967296 + word(b, i + 4), name = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  function boxes(b, from, to, f) { while (from + 8 <= to) { let n = word(b, from), h = 8; if (n === 1) { n = long(b, from + 8); h = 16; } else if (!n) n = to - from; if (n < h || from + n > to) return; f(name(b, from + 4), from + h, from + n); from += n; } }
  const INSIDE = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'mvex', 'moof', 'traf']);
  function every(b, from, to, f) { boxes(b, from, to, (k, p, q) => { if (INSIDE.has(k)) every(b, p, q, f); else f(k, p, q); }); }
  function config(b, p, q) {   // esds: the AudioSpecificConfig is what follows tag 5
    for (let i = p + 4; i < q - 2; i++) { if (b[i] !== 5) continue; let j = i + 1, n = 0; do { n = n * 128 + (b[j] & 127); } while (b[j++] & 128); if (n < 2 || n > 64 || j + n > q) continue; const x = b[j] << 8 | b[j + 1], kind = x >> 11, rate = x >> 7 & 15, ch = x >> 3 & 15; if (rate < 13 && ch > 0 && ch < 8 && kind) return { rate, ch }; }
    return null;
  }
  function head(b, p, q) {
    const s = { id: videoId(), dur: 0, done: new Set(), hold: null, t0: 0, scale: 44100, size: 0, aac: null };
    every(b, p, q, (k, a, z) => {
      if (k === 'mvhd' || k === 'mdhd') { const v = b[a], o = a + 4 + (v ? 16 : 8), sc = word(b, o), d = v ? long(b, o + 4) : word(b, o + 4); if (k === 'mdhd') s.scale = sc; if (d && d < 4e9 && sc) s.dur = s.dur || d / sc; if (k === 'mvhd') s.main = sc; }
      if (k === 'mehd') { const d = b[a] ? long(b, a + 4) : word(b, a + 4); if (d && s.main) s.dur = s.dur || d / s.main; }
      if (k === 'trex') s.size = word(b, a + 16);
      if (k === 'stsd') boxes(b, a + 8, z, (kind, x, y) => { if (kind === 'mp4a') boxes(b, x + 28, y, (e, u, v) => { if (e === 'esds') s.aac = config(b, u, v); }); });
    });
    return s;
  }
  let frag = null;
  function takeMp4(d) {
    const first = d.length > 7 ? name(d, 4) : '';
    buf = /^(ftyp|styp|sidx|moof)$/.test(first) ? d.slice() : join([buf, d]);   // a skip starts again at a fragment
    let at = 0;
    while (at + 8 <= buf.length) {
      const n = word(buf, at), k = name(buf, at + 4); if (n < 8) throw new Error('not mp4'); if (at + n > buf.length) break;
      if (k === 'moov') { song = head(buf, at, at + n); frag = null; }
      else if (k === 'sidx' && song && !song.dur) { const v = buf[at + 8], sc = word(buf, at + 16); let o = at + 20 + (v ? 16 : 8) + 2, c = buf[o] << 8 | buf[o + 1], sum = 0; o += 2; for (; c--; o += 12) sum += word(buf, o + 4); song.dur = sum / sc; }
      else if (k === 'moof' && song) {
        const f = { t: 0, sizes: [] }; let usual = song.size;
        every(buf, at, at + n, (b, p) => {
          const flags = word(buf, p) & 0xffffff;
          if (b === 'tfhd') { let o = p + 8; if (flags & 1) o += 8; if (flags & 2) o += 4; if (flags & 8) o += 4; if (flags & 16) usual = word(buf, o); }
          if (b === 'tfdt') f.t = (buf[p] ? long(buf, p + 4) : word(buf, p + 4)) / song.scale;
          if (b === 'trun') { const c = word(buf, p + 4); let o = p + 8; if (flags & 1) o += 4; if (flags & 4) o += 4; for (let i = 0; i < c; i++) { if (flags & 0x100) o += 4; f.sizes.push(flags & 0x200 ? word(buf, o) : usual); if (flags & 0x200) o += 4; if (flags & 0x400) o += 4; if (flags & 0x800) o += 4; } }
        });
        frag = f;
      } else if (k === 'mdat' && song && frag && song.aac) {
        const { rate, ch } = song.aac, all = frag.sizes.reduce((s, v) => s + v + 7, 0), o = new Uint8Array(all); let p = at + 8, w = 0;
        for (const v of frag.sizes) { const len = v + 7; if (p + v > at + n) break; o.set([0xff, 0xf1, 0x40 | rate << 2 | ch >> 2, (ch & 3) << 6 | len >> 11, len >> 3 & 255, (len & 7) << 5 | 0x1f, 0xfc], w); o.set(buf.subarray(p, p + v), w + 7); w += len; p += v; }
        push(song, frag.t, o.slice(0, w), frag.sizes.length * 1024 / RATES[rate]); frag = null;
      }
      at += n;
    }
    buf = buf.slice(at);
  }
  const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

  const decode = data => new Promise((yes, no) => { const p = new OfflineAudioContext(1, 1, SR).decodeAudioData(data, yes, no); if (p && p.catch) p.then(yes, no); });
  async function next() {
    if (busy) return; busy = true;
    while (jobs.length) {
      const j = jobs.shift(), s = j.song; s.id = s.id || videoId();
      try {
        const a = await decode(j.data.buffer), x = a.getChannelData(0).slice();
        for (let c = 1; c < a.numberOfChannels; c++) { const y = a.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += y[i]; }
        if (a.numberOfChannels > 1) for (let i = 0; i < x.length; i++) x[i] /= a.numberOfChannels;
        const short = j.len ? j.len - x.length / SR : 0;   // a decoder that drops its warm-up drops it at the front
        measure(s, j.t + (short > 0 && short < .2 ? short : 0), x); tell(j.len ? 'mp4' : 'webm');
      } catch (e) { tell('deaf ' + (j.len ? 'mp4' : 'webm')); }
      await new Promise(r => setTimeout(r, 30));
    }
    busy = false;
  }
})();
