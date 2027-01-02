'use strict';
// Moving pictures that are there already, so that nothing has to be made on this PC: Apple Music's public page of an artist names the looping video
// at its top, and the page of an album its moving cover. Here they are looked up by name, and fetched in
// the pieces Apple cut them into. Nothing else: no sign-in and no key. Not its still of them: that is made when asked for and takes longer than the
// first pictures of the video. artists.js keeps what comes back.
const R = require('./web/artist-rules');
const PAGE = 'https://music.apple.com/au', BIG = 90e6, LOW = 2e6, LOOK = 40, FIRST = 16;
const apple = (u, hosts = /(^|\.)(mzstatic\.com|apple\.com)$/) => { try { const x = new URL(u); return x.protocol === 'https:' && hosts.test(x.hostname); } catch { return false; } };

/** The parts of one of Apple's pages, as it describes them itself. */
function sections(html) {
  const m = /id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/.exec(html || ''); if (!m) return [];
  try { const d = JSON.parse(m[1]), l = (Array.isArray(d) ? d : d.data)?.[0]?.data?.sections; return Array.isArray(l) ? l : []; } catch { return []; }
}
const moving = (art, keys) => { for (const k of keys) { const v = art?.dictionary?.[k]; if (apple(v?.video)) return v.video; } return null; };
/** The video at the top of an artist's page; null when they have none. */
function ofArtist(html) { const i = sections(html).find(s => /ArtistDetailHeader/.test(s?.id))?.items?.[0]; return i ? moving(i.wideVideoArtwork, ['motionArtistWide16x9', 'motionArtistFullscreen16x9']) : null; }
/** Their own albums and then their singles, by address, in the order of the page. */
const albumsOf = html => { const l = sections(html), of = k => l.find(s => String(s?.id).includes(`.${k}-`))?.items || [], at = i => { const d = i?.contentDescriptor, id = d?.identifiers?.storeAdamID; return /^\d+$/.test(id) ? (apple(d.url) ? d.url : `${PAGE}/album/${id}`) : ''; }; return [...new Set([...of('Albums').slice(0, 12), ...of('ArtistSingles'), ...of('CompilationAlbums')].map(at).filter(Boolean))].slice(0, LOOK); };   // the full address saves a detour
/** Apple's own playlist of their best songs: the cover of it is their picture under a band with the title. */
const essentials = html => { const i = (sections(html).find(s => /\.ArtistPlaylists-/.test(s?.id))?.items || []).find(x => /\/playlist\/[^/]*[^/o]-essentials\//.test(x?.contentDescriptor?.url || '')); return i && apple(i.contentDescriptor.url) ? i.contentDescriptor.url : ''; };
const ofList = html => { const s = sections(html).map(x => x?.items?.[0]?.videoArtwork).find(Boolean); return moving(s, ['motionDetailSquare', 'motionSquareVideo1x1']); };
const ofAlbum = html => (!/"motion(Detail|Square)/.test(html || '') ? null : moving(sections(html).find(s => /^album-detail-header/.test(s?.id))?.items?.[0]?.videoArtwork, ['motionDetailSquare', 'motionSquareVideo1x1']));

/** The streams of a playlist for a picture `px` wide: `best` is the sharpest that the screen can show, `light` is what it opens with. HEVC where the PC
 *  plays it: sharper than H.264 at less, and the only kind above 1080 lines. */
function streams(text, base, px, hevc) {
  const l = String(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean), all = [];
  l.forEach((s, i) => {
    if (!s.startsWith('#EXT-X-STREAM-INF:') || !l[i + 1] || l[i + 1][0] === '#') return; const a = {}; for (const m of s.slice(18).matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) a[m[1]] = m[2].replace(/"/g, '');
    const [w, h] = (a.RESOLUTION || '').split('x').map(Number), codec = a.CODECS || '', fine = /^hvc1/.test(codec); if (w && h && (fine ? hevc : /^avc1/.test(codec)) && !/PQ|HLG/.test(a['VIDEO-RANGE'] || '')) all.push({ url: new URL(l[i + 1], base).href, w, h, codec, fine, rate: +(a['AVERAGE-BANDWIDTH'] || a.BANDWIDTH) || 0 });
  });
  const pick = (need, low) => { const ws = all.map(x => x.w).sort((a, b) => a - b), w = ws.find(x => x >= need * .95) || ws[ws.length - 1], l = all.filter(x => x.w === w), k = l.filter(x => x.fine === l.some(y => y.fine)).sort((a, b) => b.rate - a.rate); return (low && k.filter(x => x.rate >= LOW).pop()) || k[0] || null; };
  return { best: pick(px), light: pick(Math.min(px, all.some(x => x.w > x.h) ? 1920 : 1080), true) };
}
/** Where the pieces of a stream are: { url, head, pieces: [{ a, b, d }] } with the first and last byte and the seconds of each, `head` bytes of
 *  description before them. null for a stream that is locked, or isn't one MP4. */
function pieces(text, base) {
  const l = String(text).split(/\r?\n/).map(s => s.trim()), out = []; if (l.some(s => /^#EXT-X-KEY:(?!METHOD=NONE)/.test(s))) return null;
  const map = /URI="([^"]+)",BYTERANGE="(\d+)@0"/.exec(l.find(s => s.startsWith('#EXT-X-MAP:')) || ''); if (!map) return null; const url = new URL(map[1], base).href, head = +map[2]; let d = 0, r = null, next = head;
  for (const s of l) { if (s.startsWith('#EXTINF:')) d = parseFloat(s.slice(8)); else if (s.startsWith('#EXT-X-BYTERANGE:')) r = s.slice(17).split('@').map(Number); else if (s && s[0] !== '#') { const a = r?.[1] ?? next; if (!r || !(d > 0) || a !== next || new URL(s, base).href !== url) return null; out.push({ a, b: a + r[0] - 1, d }); next = a + r[0]; r = null; } }
  return out.length && next < BIG && apple(url) && /\.(mp4|m4s|m4v|cmfv)$/i.test(new URL(url).pathname) ? { url, head, pieces: out } : null;
}

function createReady({ fetch, lists = false }) {   // lists: Apple's playlist covers too. Off: only their title band moves, the picture below it is a still photo
  const get = async (url, wait = 15, o = {}) => { const r = await fetch(url, { ...o, signal: AbortSignal.timeout(wait * 1000) }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${new URL(url).hostname} said ${r.status}`); return r; };
  const page = async url => { if (!url) return ''; const r = await get(url); return r ? r.text() : ''; };
  /** The address of their page: Apple's small search answers sooner, but refuses when it is asked often, so it is left alone
   *  when nobody waits (`calm`); its web page is asked at the same time. */
  async function whose(name, calm) {
    const q = encodeURIComponent(R.listed(name)), me = R.plain(R.listed(name));
    const quick = calm ? Promise.resolve(null) : get(`https://itunes.apple.com/search?term=${q}&entity=musicArtist&limit=10&country=AU`, 6).then(r => r.json()).then(d => { const u = d.results?.find(a => R.plain(a.artistName) === me)?.artistLinkUrl; return apple(u) ? u.split('?')[0] : null; }).catch(() => null);
    const slow = page(`${PAGE}/search?term=${q}`).then(t => { if (!sections(t).length) throw new Error('Apple\'s search said nothing'); const id = R.artistIn(t, name); return id ? new RegExp(`${PAGE}/artist/[^/"?]+/${id}`).exec(t)?.[0] || `${PAGE}/artist/${id}` : null; });   // with the name in it, or Apple sends a detour first
    return new Promise((done, fail) => { let left = 2, bad = null; const end = u => { if (u) done(u); else if (!--left) (bad ? fail(bad) : done(null)); }; quick.then(end); slow.then(end, e => { bad = e; end(null); }); });
  }
  return {
    /** { wide, band, list }: their own video or a moving cover, null when there is nothing for them. Throws when Apple can't be reached. */
    async look(name, calm = false) {
      const both = /^(\S+ \S.*?) (?:&|und|and) /i.exec(name)?.[1], mine = await whose(name, calm) || (both && await whose(both, calm)); if (!mine) return null;   // a singer and their band, when only the singer has a page
      const own = await page(mine); if (!own) return null; let m = ofArtist(own), band = false; if (m) return { wide: true, list: m };
      // the albums are asked for side by side, and the first of them in the order of their page wins
      const through = async l => { for (; l.length; l = l.slice(8)) { const all = l.slice(0, 8).map(u => page(u)); for (const p of all) p.catch(() => {}); for (const p of all) { const x = ofAlbum(await p); if (x) return x; } } return null; }, l = albumsOf(own);
      m = await through(l.slice(0, FIRST)); if (!m && lists && essentials(own)) { m = ofList(await page(essentials(own))); band = !!m; } if (!m) m = await through(l.slice(FIRST)); return m && { wide: false, ...(band ? { band } : {}), list: m };
    },
    /** What to play for a picture `px` wide: { px, best, light }, each { url, codec, w, h, head, pieces }. No light one when it isn't cut at the same places. */
    async plan(list, px, hevc) {
      if (!apple(list)) return null; const text = await page(list), of = async x => { const p = x && apple(x.url) && pieces(await page(x.url), x.url); return p ? { ...p, codec: x.codec, w: x.w, h: x.h } : null; };
      let best = null, light = null; for (const most of [px, ...[2560, 1920, 1280].filter(x => x < px)]) { const s = streams(text, list, most, hevc); [best, light] = await Promise.all([of(s.best), s.light?.url === s.best?.url ? null : of(s.light)]); if (best) break; }   // a long one is too large in 4K: then the next size down
      if (!best) return null;
      return { px, best, light: light?.pieces.length === best.pieces.length && light.pieces.every((p, i) => Math.abs(p.d - best.pieces[i].d) < .02) ? light : null };
    },
    /** Bytes a to b of a video, which can be read while they come in: { size, got, n, failed, more, done } with n bytes of got there so far.
     *  `hold` may keep it waiting on the way, so that something smaller gets the line. */
    part(url, a, b, hold = null) {
      const size = b - a + 1, wake = new Set(), live = { size, got: Buffer.alloc(size), n: 0, failed: false, more: () => new Promise(f => wake.add(f)) }, tell = () => { const l = [...wake]; wake.clear(); for (const f of l) f(); };
      live.done = (async () => {
        try {
          const r = apple(url) && await get(url, 90, { headers: { Range: `bytes=${a}-${b}` }, cache: 'no-store' }); if (!r || r.status !== 206) throw new Error('gone');
          for await (const x of r.body) { if (live.n + x.length > size) throw new Error('longer than it said'); live.got.set(x, live.n); live.n += x.length; tell(); await hold?.(); } if (live.n !== size) throw new Error('cut off'); return live.got;
        } catch (e) { live.failed = true; throw e; } finally { tell(); }
      })(); live.done.catch(() => {}); return live;
    },
  };
}
module.exports = { createReady, essentials, ofArtist, ofAlbum, albumsOf, streams, pieces };
