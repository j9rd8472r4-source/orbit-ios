// Home feed: personal + world data assembled into shelves for the Home screen.
//   personal  : your top artists (from history + likes) -> mixes, new releases from them, news that mentions them
//   world     : trending songs and chart playlists for your country
//   news      : music-news RSS feeds (headline + HD picture + link; opens in the browser)
// Every part is optional: if one source fails its shelf is left out, or kept from the last good feed. The last feed is cached
// so Home shows instantly and refreshes in the background. Settings: app.config.js `home` and `text.shelfTitles`.
const { parseFeed, matchArtists, newest, originalOf, pagePictures } = require('../core/news');
const { imageSize } = require('../core/imagesize');

const CACHE_KEY = 'homeFeed';
const IMAGE_CACHE_KEY = 'newsImages';
const FEED_VERSION = 3;   // bump when the feed's shape or sources change, so an old cached feed isn't shown
const ORDER = ['mixes', 'newFromArtists', 'newsMine', 'trending', 'charts', 'because', 'news'];   // shelf order on Home

// Run `tasks` (functions returning promises) at most `n` at a time; failed tasks yield null.
async function limited(n, tasks) {
  const out = new Array(tasks.length).fill(null);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) { const k = i++; try { out[k] = await tasks[k](); } catch { out[k] = null; } }
  }));
  return out;
}
const uniqueBy = (list, key) => { const seen = new Set(); return list.filter(x => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };

// fetchText(url) -> string (feeds); fetchBytes(url, maxBytes, { range }) -> Buffer (article pages and picture headers).
function createHome({ worker, db, config, fetchText, fetchBytes, now = () => Date.now() }) {
  const cfg = config.home, titles = config.text.shelfTitles;
  const links = new Set();   // news links the UI may open externally
  let inflight = null;

  const rememberLinks = feed => { links.clear(); for (const s of feed.shelves) if (s.kind === 'news') s.items.forEach(i => links.add(i.link)); };

  // A picture for a story that is really high resolution (>= cfg.news.minImageWidth wide), or null.
  // Tries the feed's picture and its full-size original, then the article page's own preview picture (og:image).
  // The size is read from the file's header, so a small picture is rejected without downloading it.
  async function hdImage(item, cache) {
    const min = cfg.news.minImageWidth, hit = cache[item.link];
    if (hit && (hit.url || now() - hit.at < 6 * 3600e3)) return hit.url ? hit : null;
    let errored = false;   // a network error says nothing about the picture: don't remember it as "no HD picture"
    const check = async url => {
      try {
        const s = imageSize(await fetchBytes(url, 98304, { range: true }));
        return s && s.w >= min && s.h >= min * 0.5 ? { url, w: s.w, h: s.h, at: now() } : null;
      } catch { errored = true; return null; }
    };
    let found = null;
    for (const url of uniqueBy([item.image && originalOf(item.image), item.image].filter(Boolean), u => u)) { if ((found = await check(url))) break; }
    if (!found) {
      try {
        const html = (await fetchBytes(item.link, 400000)).toString('utf8');
        for (const url of pagePictures(html, item.link)) { if ((found = await check(url))) break; }
      } catch { errored = true; }
    }
    if (found || !errored) cache[item.link] = found || { url: '', at: now() };
    return found;
  }

  // Headlines from every feed, newest first, one per story, each with an HD picture (or none: the UI then shows a text card).
  async function loadNews(names) {
    if (db.prefs().news === false || !cfg.news.feeds.length) return { all: [], mine: [], ok: true, enabled: false };
    const lists = await Promise.all(cfg.news.feeds.map(f => fetchText(f.url).then(x => parseFeed(x, { source: f.name, max: cfg.news.perFeed })).catch(() => [])));
    const ok = lists.some(l => l.length > 0);
    // one headline per story: feeds often cover the same news with near-identical titles
    const items = uniqueBy(newest(lists.flat()), i => i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 40)).slice(0, cfg.news.max);
    const cache = (db.getCache(IMAGE_CACHE_KEY) || { data: {} }).data;
    const withImages = (await limited(5, items.map(it => async () => {
      const best = await hdImage(it, cache);
      return { ...it, image: best ? best.url : '', imageW: best ? best.w : 0 };
    }))).map((r, i) => r || { ...items[i], image: '', imageW: 0 });
    const keep = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 300);   // bounded cache
    db.setCache(IMAGE_CACHE_KEY, Object.fromEntries(keep));
    return { all: withImages, mine: matchArtists(withImages, names).slice(0, 8), ok, enabled: true };
  }

  async function build() {
    const taste = db.tasteArtists(cfg.tasteArtists);
    const names = taste.map(t => t.name);
    const minYear = new Date(now()).getMonth() < 2 ? new Date(now()).getFullYear() - 1 : new Date(now()).getFullYear();
    const recent = db.recent(1)[0];
    const artistsToCheck = taste.filter(a => a.id && /^UC/.test(a.id));
    const mixSeeds = taste.filter(a => a.track && a.track.source !== 'audius').slice(0, cfg.mixes);
    const becauseSeed = recent && recent.source !== 'audius' ? recent : null;
    const [world, news, newFrom, mixes, because] = await Promise.all([
      worker.call('world', { country: cfg.chartCountry, trending_chart: cfg.trendingChart }, 40000).catch(() => null),
      loadNews(names).catch(() => ({ all: [], mine: [], ok: false, enabled: true })),
      limited(4, artistsToCheck.map(a => () => worker.call('artist', { id: a.id }, 20000).then(r => ({ a, r })))),
      limited(3, mixSeeds.map(a => () => worker.call('radio', { id: a.track.id }, 25000).then(r => ({ a, r })))),
      becauseSeed ? worker.call('radio', { id: becauseSeed.id }, 25000).then(r => ({ seed: becauseSeed, r })).catch(() => null) : null,
    ]);

    // Nothing at all came back (offline): report it and leave the saved feed untouched.
    const anyFresh = !!world || (news.enabled && news.ok) || mixes.some(Boolean) || newFrom.some(Boolean) || !!because;
    if (!anyFresh) throw Object.assign(new Error('offline'), { code: 'offline' });

    const shelves = [];
    const add = (id, group, kind, items, extra = {}) => { if (items && items.length) shelves.push({ id, group, kind, title: titles[id] || id, items, ...extra }); };

    add('mixes', 'you', 'mixes', mixes.filter(Boolean).map(({ a, r }) => ({
      id: `mix:${a.id || a.name}`, title: `${a.name} mix`, subtitle: 'Made for you', art: a.track.art,
      tracks: uniqueBy([a.track, ...r.filter(t => t.id !== a.track.id)], t => t.id).slice(0, 25),
    })).filter(m => m.tracks.length > 1));

    // New releases from artists you listen to: albums/singles dated this year (the catalogue only gives a year).
    const fresh = newFrom.filter(Boolean).flatMap(({ a, r }) => r.albums.filter(x => x.id && +x.year >= minYear).map(x => ({ id: x.id, title: x.title, subtitle: `${a.name} · ${x.year}`, art: x.art, weight: a.weight, year: +x.year })));
    add('newFromArtists', 'new', 'albums', uniqueBy(fresh.sort((x, y) => y.year - x.year || y.weight - x.weight), x => x.id).slice(0, cfg.newFromArtistsMax));

    add('newsMine', 'news', 'news', news.mine.map(i => ({ ...i, subtitle: `About ${i.matched.slice(0, 2).join(', ')}` })));
    if (world) {
      add('trending', 'new', 'tracks', world.trending.slice(0, cfg.trendingMax), { title: (titles.trending || 'Trending').replace('{country}', cfg.chartCountryName || cfg.chartCountry) });
      add('charts', 'new', 'playlists', world.charts);
    }
    if (because) add('because', 'you', 'tracks', uniqueBy(because.r.filter(t => t.id !== because.seed.id), t => t.id).slice(0, 14), { title: `Because you played ${because.seed.title}` });
    add('news', 'news', 'news', news.all);

    // A source that failed this time keeps its shelf from the last good feed (marked stale) instead of vanishing.
    const prev = (db.getCache(CACHE_KEY) || {}).data;
    if (prev && prev.version === FEED_VERSION) {
      const failed = {
        mixes: mixSeeds.length && !mixes.some(Boolean), newFromArtists: artistsToCheck.length && !newFrom.some(Boolean),
        trending: !world, charts: !world, because: becauseSeed && !because, news: news.enabled && !news.ok, newsMine: news.enabled && !news.ok,
      };
      for (const id of ORDER) {
        const old = prev.shelves.find(s => s.id === id);
        if (failed[id] && old && !shelves.some(s => s.id === id)) shelves.push({ ...old, stale: true });
      }
    }
    shelves.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));

    const feed = { version: FEED_VERSION, generatedAt: now(), taste: names, shelves };
    db.setCache(CACHE_KEY, feed);
    rememberLinks(feed);
    return feed;
  }

  return {
    // Last feed, even if old: lets Home draw instantly (and offline).
    cached() {
      const c = db.getCache(CACHE_KEY);
      if (!c || c.data.version !== FEED_VERSION) return null;
      rememberLinks(c.data);
      return c.data;
    },
    // Fresh feed. Skipped (cached feed returned) if younger than cfg.refreshMinutes, unless force.
    // Rejects with Error('offline') when no source answered; the saved feed is then left as it was.
    async refresh(force = false) {
      const c = db.getCache(CACHE_KEY);
      if (!force && c && c.data.version === FEED_VERSION && now() - c.at < cfg.refreshMinutes * 60000) { rememberLinks(c.data); return c.data; }
      if (!inflight) inflight = build().finally(() => { inflight = null; });
      return inflight;
    },
    // Only links that came from a news feed we fetched may be opened in the browser.
    isKnownLink: url => links.has(String(url)),
  };
}

module.exports = { createHome, limited };
