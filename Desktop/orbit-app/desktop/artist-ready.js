'use strict';
// Moving pictures that are there already, so that nothing has to be made on this PC: Apple Music's public page of an artist names the looping video
// at its top, and the page of an album its moving cover. Here they are looked up by name, and the still they start from and one file of video are
// fetched. Nothing else: no sign-in and no key. artists.js keeps what comes back.
const R = require('./web/artist-rules');
const PAGE = 'https://music.apple.com/au', BIG = 60e6, WIDE = 1920, SQUARE = 1100, LOOK = 40, FIRST = 16;
const apple = (u, hosts = /(^|\.)(mzstatic\.com|apple\.com)$/) => { try { const x = new URL(u); return x.protocol === 'https:' && hosts.test(x.hostname); } catch { return false; } };

/** The parts of one of Apple's pages, as it describes them itself. */
function sections(html) {
  const m = /id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/.exec(html || ''); if (!m) return [];
  try { const d = JSON.parse(m[1]), l = (Array.isArray(d) ? d : d.data)?.[0]?.data?.sections; return Array.isArray(l) ? l : []; } catch { return []; }
}
const moving = (art, keys) => { for (const k of keys) { const v = art?.dictionary?.[k]; if (apple(v?.video) && apple(v.previewFrame?.url)) return { still: v.previewFrame.url, list: v.video }; } return null; };
/** The video at the top of an artist's page; null when they have none. */
function ofArtist(html) { const i = sections(html).find(s => /ArtistDetailHeader/.test(s?.id))?.items?.[0]; return i ? moving(i.wideVideoArtwork, ['motionArtistWide16x9', 'motionArtistFullscreen16x9']) : null; }
/** Their own albums and then their singles, by address, in the order of the page. */
const albumsOf = html => { const l = sections(html), of = k => l.find(s => String(s?.id).includes(`.${k}-`))?.items || [], at = i => { const d = i?.contentDescriptor, id = d?.identifiers?.storeAdamID; return /^\d+$/.test(id) ? (apple(d.url) ? d.url : `${PAGE}/album/${id}`) : ''; }; return [...new Set([...of('Albums').slice(0, 12), ...of('ArtistSingles'), ...of('CompilationAlbums')].map(at).filter(Boolean))].slice(0, LOOK); };   // the full address saves a detour
/** Apple's own playlist of their best songs: the cover of it is their picture under a band with the title. */
const essentials = html => { const i = (sections(html).find(s => /\.ArtistPlaylists-/.test(s?.id))?.items || []).find(x => /\/playlist\/[^/]*[^/o]-essentials\//.test(x?.contentDescriptor?.url || '')); return i && apple(i.contentDescriptor.url) ? i.contentDescriptor.url : ''; };
const ofList = html => { const s = sections(html).map(x => x?.items?.[0]?.videoArtwork).find(Boolean); return moving(s, ['motionDetailSquare', 'motionSquareVideo1x1']); };
const ofAlbum = html => (!/"motion(Detail|Square)/.test(html || '') ? null : moving(sections(html).find(s => /^album-detail-header/.test(s?.id))?.items?.[0]?.videoArtwork, ['motionDetailSquare', 'motionSquareVideo1x1']));

/** The sharpest stream of a playlist no wider than `most`. H.264 first, since not every PC can show the other kind. */
function stream(text, base, most) {
  const l = String(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean), all = [];
  l.forEach((s, i) => {
    if (!s.startsWith('#EXT-X-STREAM-INF:') || !l[i + 1] || l[i + 1][0] === '#') return; const a = {}; for (const m of s.slice(18).matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) a[m[1]] = m[2].replace(/"/g, '');
    const [w, h] = (a.RESOLUTION || '').split('x').map(Number); if (w && h && w <= most) all.push({ url: new URL(l[i + 1], base).href, w, h, rate: +(a['AVERAGE-BANDWIDTH'] || a.BANDWIDTH) || 0, plain: /avc1/.test(a.CODECS || '') });
  });
  return all.sort((a, b) => b.plain - a.plain || b.w * b.h - a.w * a.h || a.rate - b.rate)[0] || null;
}
/** The files a stream consists of, in order. Mostly one: its pieces are then parts of that file. null for a stream that is locked or no MP4. */
function files(text, base) {
  const out = []; for (const s of String(text).split(/\r?\n/).map(x => x.trim())) { if (/^#EXT-X-KEY:(?!METHOD=NONE)/.test(s)) return null; const u = s.startsWith('#EXT-X-MAP:') ? /URI="([^"]+)"/.exec(s)?.[1] : s && s[0] !== '#' ? s : ''; if (u) { const x = new URL(u, base).href; if (!out.includes(x)) out.push(x); } }
  return out.length && out.length < 80 && out.every(u => apple(u) && /\.(mp4|m4s|m4v|cmfv)$/i.test(new URL(u).pathname)) ? out : null;
}

function createReady({ fetch, lists = false }) {   // lists: Apple's playlist covers too. Off: only their title band moves, the picture below it is a still photo
  const get = async (url, wait = 15) => { const r = await fetch(url, { signal: AbortSignal.timeout(wait * 1000) }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${new URL(url).hostname} said ${r.status}`); return r; };
  const page = async url => { if (!url) return ''; const r = await get(url); return r ? r.text() : ''; }, bytes = async (url, wait) => { const r = await get(url, wait); if (!r) throw new Error('gone'); if (+r.headers.get('content-length') > BIG) throw new Error('too big'); return Buffer.from(await r.arrayBuffer()); };
  const video = async (list, most) => { const s = stream(await page(list), list, most), f = s && files(await page(s.url), s.url); return f ? { files: f, w: s.w, h: s.h } : null; };
  const isMp4 = b => b.toString('latin1', 4, 8) === 'ftyp';
  /** The address of their page: Apple's small search answers sooner, but refuses now and then; its web page is asked at the same time. */
  async function whose(name) {
    const q = encodeURIComponent(R.listed(name)), me = R.plain(R.listed(name));
    const quick = get(`https://itunes.apple.com/search?term=${q}&entity=musicArtist&limit=10&country=AU`, 6).then(r => r.json()).then(d => { const u = d.results?.find(a => R.plain(a.artistName) === me)?.artistLinkUrl; return apple(u) ? u.split('?')[0] : null; }).catch(() => null);
    const slow = page(`${PAGE}/search?term=${q}`).then(t => { if (!sections(t).length) throw new Error('Apple\'s search said nothing'); const id = R.artistIn(t, name); return id ? `${PAGE}/artist/${id}` : null; });
    return new Promise((done, fail) => { let left = 2, bad = null; const end = u => { if (u) done(u); else if (!--left) (bad ? fail(bad) : done(null)); }; quick.then(end); slow.then(end, e => { bad = e; end(null); }); });
  }
  return {
    /** { meta, webp } with the still the video starts from, null when there is nothing for them. Throws when Apple can't be reached. `found` is told
     *  first, so that the video can be on its way while the still is. */
    async look(name, found = () => {}) {
      const both = /^(\S+ \S.*?) (?:&|und|and) /i.exec(name)?.[1], own = await page(await whose(name) || (both && await whose(both))); if (!own) return null; let m = ofArtist(own), band = false; const wide = !!m;   // a singer and their band, when only the singer has a page
      // the albums are asked for side by side, and the first of them in the order of their page wins
      const through = async l => { for (; l.length; l = l.slice(8)) { const all = l.slice(0, 8).map(u => page(u)); for (const p of all) p.catch(() => {}); for (const p of all) { const x = ofAlbum(await p); if (x) return x; } } return null; }, l = m ? [] : albumsOf(own);
      if (!m) m = await through(l.slice(0, FIRST)); if (!m && lists && essentials(own)) { m = ofList(await page(essentials(own))); band = !!m; } if (!m) m = await through(l.slice(FIRST));
      if (!m) return null; const [w, h] = wide ? [1600, 900] : [1100, 1100], meta = { kind: 'ready', wide, ...(band ? { band } : {}), w, h, list: m.list }; found(meta);
      const webp = await bytes(m.still.replace('{w}', w).replace('{h}', h).replace('{c}', wide ? 'sr' : 'bb').replace('{f}', 'webp')); if (webp.toString('latin1', 8, 12) !== 'WEBP') throw new Error('no picture'); return { meta, webp };
    },
    /** The video itself, as one file. `begun` gets it while it is still coming in: { size, got, n, more } with n bytes of got there so far. */
    async fetch(list, wide, begun = () => {}) {
      if (!apple(list)) return null; const v = await video(list, wide ? WIDE : SQUARE); if (!v) return null;
      if (v.files.length > 1) { const l = []; let all = 0; for (const u of v.files) { const b = await bytes(u, 90); if ((all += b.length) > BIG) throw new Error('too big'); l.push(b); } const mp4 = Buffer.concat(l); return isMp4(mp4) ? mp4 : null; }
      const r = await get(v.files[0], 90), size = +r?.headers.get('content-length'); if (!r) throw new Error('gone'); if (size > BIG) throw new Error('too big'); if (!size || !r.body || r.headers.get('content-encoding')) { const b = Buffer.from(await r.arrayBuffer()); return isMp4(b) ? b : null; }
      const live = { size, got: Buffer.alloc(size), n: 0, failed: false, wake: new Set(), more() { return new Promise(f => this.wake.add(f)); } }, tell = () => { const l = [...live.wake]; live.wake.clear(); for (const f of l) f(); }; let told = false;
      try {
        for await (const b of r.body) { if (live.n + b.length > size) throw new Error('longer than it said'); live.got.set(b, live.n); live.n += b.length; if (!told && live.n >= Math.min(size, 65536)) { if (!isMp4(live.got)) { live.failed = true; return null; } told = true; begun(live); } tell(); }
        if (live.n !== size) throw new Error('cut off'); return live.got;
      } catch (e) { live.failed = true; throw e; } finally { tell(); }
    },
  };
}
module.exports = { createReady, essentials, ofArtist, ofAlbum, albumsOf, stream, files };
