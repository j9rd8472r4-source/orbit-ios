(function () {
var module = { exports: {} };
// Music news: parse RSS feeds and find the headlines about artists the user listens to.
// Pure functions (no network, no Electron). Feeds are untrusted: only https links/images are kept, markup is stripped.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };

function decode(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
const stripTags = s => decode(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (block, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block); return m ? m[1] : ''; };
const attr = (block, name, a) => { const m = new RegExp(`<${name}\\s[^>]*?\\b${a}="([^"]+)"`, 'i').exec(block); return m ? decode(m[1]) : ''; };
const httpsUrl = u => { try { const x = new URL(String(u).trim()); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
const isImageUrl = u => /\.(jpe?g|png|webp|avif)(\?|$)/i.test(u);

// xml -> [{title, link, image, source, at (ms), summary}], newest order as in the feed
function parseFeed(xml, { source = '', max = 10 } = {}) {
  const out = [];
  for (const m of String(xml).matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const b = m[0];
    const title = stripTags(tag(b, 'title'));
    const link = httpsUrl(stripTags(tag(b, 'link')));
    if (!title || !link) continue;
    const enc = attr(b, 'enclosure', 'url');
    const body = tag(b, 'content:encoded') || tag(b, 'description');
    const image = httpsUrl(attr(b, 'media:thumbnail', 'url') || attr(b, 'media:content', 'url') || (isImageUrl(enc) ? enc : '') || decode((/<img[^>]+src="([^"]+)"/i.exec(body) || [])[1]));
    let summary = stripTags(tag(b, 'description')).slice(0, 220);
    if (/appeared first on/i.test(summary)) summary = ''; // WordPress boilerplate, not a summary
    out.push({ title, link, image, source, at: Date.parse(stripTags(tag(b, 'pubDate'))) || 0, summary });
    if (out.length >= max) break;
  }
  return out;
}

// Headlines that mention any of `names` (whole words; names of 3 letters or fewer must match case exactly,
// so the artist "Ye" doesn't match "yes"). Adds `matched: [names]`.
function matchArtists(items, names) {
  const res = names.filter(n => n && n.length >= 2).map(n => ({
    n, re: new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, n.length <= 3 ? 'u' : 'iu'),
  }));
  return items.map(it => ({ ...it, matched: res.filter(r => r.re.test(`${it.title} ${it.summary}`)).map(r => r.n) })).filter(it => it.matched.length);
}

const newest = items => items.slice().sort((a, b) => b.at - a.at);

// Feeds often hand out a resized thumbnail. These variants usually point at the full-size original of the same picture.
function originalOf(url) {
  try {
    const u = new URL(url);
    for (const k of ['w', 'h', 'width', 'height', 'resize', 'fit', 'quality', 'crop']) u.searchParams.delete(k);   // CDN resize params
    u.pathname = u.pathname.replace(/-\d{2,4}x\d{2,4}(\.\w{3,4})$/, '$1');                                          // WordPress "-300x200.jpg"
    return u.href;
  } catch { return url; }
}

// The article's own preview picture (og:image / twitter:image): normally a large, purpose-made image. https only.
function pagePictures(html, base) {
  const out = [];
  for (const m of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    const tagText = m[0];
    const key = /(?:property|name)\s*=\s*["'](og:image(?::secure_url)?|twitter:image(?::src)?)["']/i.exec(tagText);
    const val = /content\s*=\s*["']([^"']+)["']/i.exec(tagText);
    if (!key || !val) continue;
    try { const u = new URL(decode(val[1]), base); if (u.protocol === 'https:') out.push(u.href); } catch { /* ignore malformed */ }
  }
  return [...new Set(out)];
}

module.exports = { parseFeed, matchArtists, newest, originalOf, pagePictures, decode, stripTags };

;(window.OrbitCore = window.OrbitCore || {}).news = module.exports;
})();
