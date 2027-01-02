'use strict';
// Moving pictures that are there already, so that nothing has to be made on this PC: Apple Music's public page of an artist names the looping video
// at its top, and the page of an album its moving cover. Here they are looked up by name, and the still they start from and one file of video are
// fetched. Nothing else: no sign-in and no key. artists.js keeps what comes back.
const R = require('./web/artist-rules');
const PAGE = 'https://music.apple.com/au', BIG = 60e6, WIDE = 1920, SQUARE = 1100, LOOK = 16;
const apple = (u, hosts = /(^|\.)(mzstatic\.com|apple\.com)$/) => { try { const x = new URL(u); return x.protocol === 'https:' && hosts.test(x.hostname); } catch { return false; } };

/** The parts of one of Apple's pages, as it describes them itself. */
function sections(html) {
  const m = /id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/.exec(html || ''); if (!m) return [];
  try { const d = JSON.parse(m[1]), l = (Array.isArray(d) ? d : d.data)?.[0]?.data?.sections; return Array.isArray(l) ? l : []; } catch { return []; }
}
const moving = (art, keys) => { for (const k of keys) { const v = art?.dictionary?.[k]; if (apple(v?.video) && apple(v.previewFrame?.url)) return { still: v.previewFrame.url, list: v.video }; } return null; };
/** The video at the top of an artist's page; null when they have none. */
function ofArtist(html) { const i = sections(html).find(s => /ArtistDetailHeader/.test(s?.id))?.items?.[0]; return i ? moving(i.wideVideoArtwork, ['motionArtistWide16x9', 'motionArtistFullscreen16x9']) : null; }
/** Their own albums and then their singles, by number, in the order of the page. */
const albumsOf = html => { const l = sections(html), of = k => l.find(s => String(s?.id).includes(`.${k}-`))?.items || [], id = i => i?.contentDescriptor?.identifiers?.storeAdamID; return [...new Set([...of('Albums').slice(0, 12), ...of('ArtistSingles')].map(id).filter(x => /^\d+$/.test(x)))].slice(0, LOOK); };
const ofAlbum = html => moving(sections(html).find(s => /^album-detail-header/.test(s?.id))?.items?.[0]?.videoArtwork, ['motionDetailSquare', 'motionSquareVideo1x1']);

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

function createReady({ fetch }) {
  const get = async (url, wait = 15) => { const r = await fetch(url, { signal: AbortSignal.timeout(wait * 1000) }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${new URL(url).hostname} said ${r.status}`); return r; };
  const page = async url => { const r = await get(url); return r ? r.text() : ''; }, bytes = async (url, wait) => { const r = await get(url, wait); if (!r) throw new Error('gone'); if (+r.headers.get('content-length') > BIG) throw new Error('too big'); return Buffer.from(await r.arrayBuffer()); };
  const video = async (list, most) => { const s = stream(await page(list), list, most), f = s && files(await page(s.url), s.url); return f ? { files: f, w: s.w, h: s.h } : null; };
  return {
    /** { meta, webp } with the still the video starts from, null when there is nothing for them. Throws when Apple can't be reached. */
    async look(name) {
      const found = await page(`${PAGE}/search?term=${encodeURIComponent(R.listed(name))}`); if (!sections(found).length) throw new Error('Apple\'s search said nothing');
      const id = R.artistIn(found, name); if (!id) return null; const own = await page(`${PAGE}/artist/${id}`); let m = ofArtist(own), wide = !!m;
      if (!m) for (let l = albumsOf(own); l.length && !m; l = l.slice(4)) m = (await Promise.all(l.slice(0, 4).map(a => page(`${PAGE}/album/${a}`)))).map(ofAlbum).find(Boolean) || null;
      if (!m) return null; const [w, h] = wide ? [1600, 900] : [1100, 1100], webp = await bytes(m.still.replace('{w}', w).replace('{h}', h).replace('{c}', wide ? 'sr' : 'bb').replace('{f}', 'webp'));
      if (webp.toString('latin1', 8, 12) !== 'WEBP') throw new Error('no picture'); return { meta: { kind: 'ready', wide, w, h, list: m.list }, webp };
    },
    /** The video itself, as one file. */
    async fetch(list, wide) {
      if (!apple(list)) return null; const v = await video(list, wide ? WIDE : SQUARE); if (!v) return null; const l = []; let all = 0; for (const u of v.files) { const b = await bytes(u, 90); if ((all += b.length) > BIG) throw new Error('too big'); l.push(b); }
      const mp4 = Buffer.concat(l); return mp4.toString('latin1', 4, 8) === 'ftyp' ? mp4 : null;
    },
  };
}
module.exports = { createReady, ofArtist, ofAlbum, albumsOf, stream, files };
