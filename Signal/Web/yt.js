'use strict';
// YouTube Music straight from the phone, with no PC: search, suggestions, artists, albums, radio, charts and the song's
// audio address. It speaks YouTube Music's own web API (the one music.youtube.com uses), like the PC's Python engine does.
// Works in the phone page and in Node (tests). `net(url, { method, headers, body })` does the HTTP: on the iPhone the app
// itself (no browser CORS limits), in the laptop preview Orbit on the PC (main/phone-server.js /net).
//
// Audio: the "visionOS" client answers with plain AAC (itag 140) links that AVPlayer plays as they are; it needs the visitor
// id YouTube hands out with any answer. Links last about 6 hours. This is the part YouTube changes most often: when it stops
// working, the phone falls back to the PC (if linked) while the PC's engine (yt-dlp) is updated.
(function (root) {
  const WEB = { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'en' };
  const VWEB = { clientName: 'WEB', clientVersion: '2.20251120.01.00', hl: 'en' };
  const VISION = {
    clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471', hl: 'en',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  };
  const FILTER = { songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D', artists: 'EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D', albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D' };
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/, BROWSE_ID = /^[A-Za-z0-9_-]{5,80}$/;

  // ---- reading the answers: they are deeply nested "renderers"; these pull out what Orbit needs, tolerating missing parts
  const all = (o, key, out = []) => { if (o && typeof o === 'object') { if (key in o) out.push(o[key]); for (const v of Object.values(o)) all(v, key, out); } return out; };
  // A channel list's Latest / Popular / Oldest chips: each carries the token for its order. YouTube sends them as
  // chipViewModel (text a string or { content }) or the older chipCloudChipRenderer ({ simpleText } / runs); the chip
  // that's already selected may have no token. Signal 2.21: only chipViewModel was read, so on some answers (the older
  // shape) a channel's Videos tab showed Latest alone.
  // Experimental 0.6: a channel with members-only videos sends Latest / Popular / Oldest folded into one drop-down chip
  // (listItemViewModel rows, each with its own token) beside two filters, "Members only" and "Public". Only the drop-down's
  // own name was read, so those channels showed Latest alone. The filters are kept too, under their names.
  const sortsIn = j => {
    const out = {};
    const keep = (t, node) => {
      const tok = (all(node, 'continuationCommand')[0] || {}).token;
      if (/^(Latest|Popular|Oldest|Members only|Public)$/.test(t) && tok && !out[t]) out[t] = tok;
    };
    const chips = [...all(j, 'chipViewModel'), ...all(j, 'chipCloudChipRenderer')];
    for (const c of chips) for (const row of all(c, 'listItemViewModel')) keep(text(row && row.title).trim(), row);
    for (const c of chips) if (!all(c, 'listItemViewModel').length) keep(text(c.text).trim(), c);
    return out;
  };
  const text = x => {
    if (typeof x === 'string') return x;
    if (!x || typeof x !== 'object') return '';
    if (typeof x.simpleText === 'string') return x.simpleText;
    if (x.simpleText) return text(x.simpleText);
    if (Array.isArray(x.runs)) return x.runs.map(r => text(r.text)).join('');
    return typeof x.content === 'string' ? x.content : '';
  };
  const page = run => { const b = run && run.navigationEndpoint && run.navigationEndpoint.browseEndpoint; return b ? { id: b.browseId, type: ((b.browseEndpointContextSupportedConfigs || {}).browseEndpointContextMusicConfig || {}).pageType || '' } : null; };
  const secs = s => { if (!/^\d+(:\d\d){1,2}$/.test(s || '')) return null; return s.split(':').reduce((n, p) => n * 60 + +p, 0); };
  // A sharp picture: googleusercontent pictures asked for at `size` px; video frames at YouTube's largest (1280x720).
  // Some pictures only exist at the sizes YouTube listed, so the listed one rides along after "#orig=" (never sent to the
  // server): the page falls back to it if the sharp one won't load (app.js).
  const thumb = (o, size = 800) => {
    const list = all(o, 'thumbnails').find(l => Array.isArray(l) && l.length);
    if (!list) return null;
    const url = list[list.length - 1].url || '', vid = /^https:\/\/i\d?\.ytimg\.com\/vi\/([\w-]{11})\//.exec(url);
    const sharp = vid ? `https://i.ytimg.com/vi/${vid[1]}/maxresdefault.jpg` : /googleusercontent/.test(url) ? url.replace(/=(w\d+-h\d+|s\d+).*$/, `=w${size}-h${size}-l90-rj`) : url;
    return sharp === url ? url : `${sharp}#orig=${encodeURIComponent(url)}`;
  };
  const cols = r => (r.flexColumns || []).map(c => (c.musicResponsiveListItemFlexColumnRenderer || {}).text || {});
  const explicit = r => JSON.stringify(r.badges || r.subtitleBadges || []).includes('EXPLICIT');
  const watchOf = r => all(r, 'watchEndpoint').find(w => w && VIDEO_ID.test(w.videoId || '')) || null;
  const kindOf = w => (((w || {}).watchEndpointMusicSupportedConfigs || {}).watchEndpointMusicConfig || {}).musicVideoType === 'MUSIC_VIDEO_TYPE_ATV' || !w ? 'official' : 'video';
  // "Artist • Album • 3:45" (or "Song • Artist • ...") -> artists, album, duration
  function byline(runs, album) {
    const out = { artists: [], album: album ? album.name : null, albumId: album ? album.id : null, duration: null, year: null };
    for (const r of runs || []) {
      const p = page(r), t = (r.text || '').trim();
      if (p && /ARTIST|USER_CHANNEL/.test(p.type)) out.artists.push({ name: t, id: p.id });
      else if (p && /ALBUM/.test(p.type)) { out.album = t; out.albumId = p.id; }
      else if (secs(t) != null) out.duration = secs(t);
      else if (/^\d{4}$/.test(t)) out.year = +t;
    }
    if (!out.artists.length) {   // unlinked artist names: the first plain part that isn't the row type, a count or a separator
      const plain = (runs || []).map(r => (r.text || '').trim()).filter(t => t && t !== '•' && !/^(Song|Video|Single|EP|Album|Episode)$/.test(t) && !/views|plays|monthly|subscribers|^\d/.test(t) && secs(t) == null);
      if (plain[0]) out.artists = [{ name: plain[0], id: null }];
    }
    return out;
  }
  // A song row (search, artist top songs, album and playlist rows). `album`: the album page the row is on.
  function songOf(r, album, art) {
    const w = watchOf(r), id = (r.playlistItemData && r.playlistItemData.videoId) || (w && w.videoId);
    if (!id || !VIDEO_ID.test(id)) return null;
    const c = cols(r), b = byline((c[1] || {}).runs, album);
    if (b.duration == null) b.duration = secs(text(all(r.fixedColumns || [], 'text')[0]));   // album rows keep the length apart
    if (!b.artists.length && album && album.artists) b.artists = album.artists;
    return { id, title: text(c[0]), artists: b.artists, album: b.album, albumId: b.albumId, duration: b.duration, explicit: explicit(r), art: thumb(r.thumbnail) || art || null, kind: kindOf(w), source: 'ytmusic' };
  }
  const rowPage = r => page({ navigationEndpoint: r.navigationEndpoint }) || page(((cols(r)[0] || {}).runs || [])[0]);
  const artistOf = r => { const p = rowPage(r); return p && /ARTIST/.test(p.type) ? { id: p.id, name: text(cols(r)[0]), art: thumb(r.thumbnail, 640) } : null; };
  const albumOf = r => {
    const p = rowPage(r); if (!p || !/ALBUM/.test(p.type)) return null;
    const b = byline((cols(r)[1] || {}).runs);
    return { id: p.id, title: text(cols(r)[0]), artists: b.artists.map(a => a.name), year: b.year, art: thumb(r.thumbnail, 640) };
  };
  const twoRow = r => {
    const p = page({ navigationEndpoint: r.navigationEndpoint }) || page(((r.title || {}).runs || [])[0]);
    const sub = ((r.subtitle || {}).runs || []).map(x => x.text);
    return p && { id: p.id, type: p.type, title: text(r.title), subtitle: sub.join(''), year: +(sub.find(t => /^\d{4}$/.test(t)) || 0) || null, art: thumb(r.thumbnailRenderer, 640) };
  };

  // ---- videos: YouTube's two list shapes (the older "videoRenderer", the newer "lockupViewModel") -> one video shape
  const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
  const frame = (id, image) => {
    const base = `https://i.ytimg.com/vi/${id}/`;
    const listed = all(image || {}, 'thumbnails').concat(all(image || {}, 'sources')).flat()
      .filter(t => t?.width >= 1280 && t.height >= 720 && /^https:\/\/i\d?\.ytimg\.com\//.test(t.url));
    const hd = listed.sort((a, b) => a.width - b.width)[0]?.url || base + 'maxresdefault.jpg';
    return [...new Set([hd, base + 'sddefault.jpg', base + 'hqdefault.jpg', base + 'mqdefault.jpg'])]
      .reduceRight((fallback, url) => fallback ? `${url}#orig=${encodeURIComponent(fallback)}` : url);
  };
  const upgradeVideoThumbnail = (id, art) => VIDEO_ID.test(id) &&
    art?.startsWith(`https://i.ytimg.com/vi/${id}/hqdefault.jpg#orig=`) ? frame(id) : art;
  // the watch page's poster is the only big one on screen
  const frameBig = id => `https://i.ytimg.com/vi/${id}/maxresdefault.jpg#orig=${encodeURIComponent(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`)}`;
  const avatar = o => {
    const l = all(o || {}, 'thumbnails').concat(all(o || {}, 'sources')).find(x => Array.isArray(x) && x.length);
    let u = l ? String(l[l.length - 1].url || '') : '';
    if (u.startsWith('//')) u = `https:${u}`;
    return /^https:\/\//.test(u) ? u.replace(/=s\d+-/, '=s240-') : null;
  };
  const uniq = l => [...new Map(l.filter(Boolean).map(x => [x.id, x])).values()];
  const isShort = o => JSON.stringify(o.navigationEndpoint || {}).includes('reelWatchEndpoint');
  // Members-only videos (Signal 2.21): YouTube marks them with a "Members only" badge (style BADGE_STYLE_TYPE_MEMBERS_ONLY);
  // "Members first" ones are members-only for now too. The card says so before you tap it.
  const MEMBERS = /MEMBERS_ONLY|Members only|Members first/i;
  // 2.25: the badge's style or label anywhere in the item (some lists put it in other places: inline badges, overlays)
  // 3.19: YouTube's newer cards name the badge style BADGE_MEMBERS_ONLY / BADGE_COMMERCE and may label it just "Members"
  const MEMBERS_ANY = /BADGE_STYLE_TYPE_MEMBERS_ONLY|MEMBERS_ONLY|BADGE_MEMBERS|"(?:label|text|content|badgeText|simpleText|accessibilityLabel|title)":"Members(?: only| first)?"|"isMembersOnly":true/i;
  // 3.19: scheduled releases (premieres and upcoming streams). YouTube marks them with an UPCOMING overlay / badge and a
  // "Premieres …" or "Scheduled for …" line; `upcomingEventData` carries the start time. Returns the line to show, or ''.
  const UPCOMING_ANY = /UPCOMING|"upcomingEventData"|"(?:text|content|simpleText|label)":"(?:Premieres|Scheduled for|Upcoming|Waiting for)\b/i;
  const upcomingOf = (o, lines = []) => {
    const json = JSON.stringify(o || {});
    if (!UPCOMING_ANY.test(json)) return '';
    const start = +(all(o, 'upcomingEventData')[0] || {}).startTime;
    const line = lines.find(t => /^(?:Premieres|Scheduled for|Upcoming)\b/i.test(t || ''))
      || (json.match(/"(?:text|content|simpleText)":"((?:Premieres|Scheduled for) [^"]{1,60})"/i) || [])[1];
    if (line) return line;
    if (start > 0) { const d = new Date(start * 1000); return `Scheduled for ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; }
    return 'Upcoming';
  };
  function fromRenderer(v) {
    if (!v || !VIDEO_ID.test(v.videoId || '') || isShort(v)) return null;
    const run = ((v.longBylineText || v.ownerText || v.shortBylineText || {}).runs || [])[0] || {}, ch = ((run.navigationEndpoint || {}).browseEndpoint || {}).browseId;
    const badges = JSON.stringify(v.badges || []) + JSON.stringify(v.thumbnailOverlays || []);
    return { id: v.videoId, title: text(v.title), channel: run.text || '', channelId: CHANNEL_ID.test(ch || '') ? ch : null, channelArt: avatar(v.channelThumbnailSupportedRenderers || v.channelThumbnail),
      art: frame(v.videoId, v.thumbnail), duration: secs(text(v.lengthText)), views: text(v.shortViewCountText) || text(v.viewCountText), ago: text(v.publishedTimeText), live: /LIVE/.test(badges) && !v.lengthText && !/UPCOMING/.test(badges), members: MEMBERS.test(badges) || MEMBERS_ANY.test(JSON.stringify(v)), soon: v.lengthText ? '' : upcomingOf(v, [text(v.publishedTimeText), text(v.viewCountText)]) };
  }
  function fromLockup(l) {
    if (!l || l.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' || !VIDEO_ID.test(l.contentId || '')) return null;
    const m = (l.metadata || {}).lockupMetadataViewModel || {};
    const rows = (all(m, 'metadataRows')[0] || []).map(r => (r.metadataParts || []).map(p => ((p || {}).text || {}).content).filter(Boolean));
    const flat = rows.flat(), ch = all(l, 'browseEndpoint').map(b => b.browseId).find(b => CHANNEL_ID.test(b || ''));
    const badge = all(l.contentImage || {}, 'thumbnailBadgeViewModel').map(b => b.text).filter(Boolean);
    const dur = badge.map(secs).find(x => x != null);
    return { id: l.contentId, title: (m.title || {}).content || '', channel: rows.length > 1 ? rows[0][0] || '' : '', channelId: ch || null, channelArt: avatar(m.image),
      art: frame(l.contentId, l.contentImage), duration: dur ?? null, views: flat.find(t => /views?$|watching|^[\d.,]+[KMB]?$/.test(t)) || '', ago: flat.find(t => /ago$|^Streamed|^Premiered/.test(t)) || '', live: badge.some(b => /LIVE/i.test(b)) && !badge.some(b => /UPCOMING/i.test(b)),
      members: MEMBERS.test(JSON.stringify([all(l, 'badgeViewModel'), all(l, 'thumbnailBadgeViewModel'), all(l, 'metadataBadgeRenderer')])) || MEMBERS_ANY.test(JSON.stringify(l)),
      soon: dur != null ? '' : upcomingOf(l, flat) };
  }
  const channelShelves = contents => {
    const shelves = [];
    const visit = node => {
      if (!node || typeof node !== 'object') return;
      const shelf = node.shelfRenderer || node.richShelfRenderer || node.horizontalListRenderer;
      if (shelf) {
        const title = text(shelf.title) || all(shelf.header, 'title').map(text).find(Boolean) || '';
        const videos = uniq(videosIn(shelf));
        const channels = all(shelf, 'gridChannelRenderer').filter(c => CHANNEL_ID.test(c.channelId || '')).map(c => ({
          id: c.channelId, name: text(c.title), art: avatar(c.thumbnail), subs: text(c.subscriberCountText) || text(c.videoCountText),
        }));
        if (title && (videos.length || channels.length)) {
          shelves.push({ title, videos, channels });
          return;
        }
      }
      for (const child of Object.values(node)) visit(child);
    };
    visit(contents);
    return shelves;
  };

  // Experimental 0.6: YouTube's shows. A show is a playlist opened with its own `params`; the answer then has its seasons
  // (a menu), its episodes in order (some may be Shorts) and where to start ("S1:E1").
  const SHOW_PARAMS = /^[\w%=-]{4,200}$/;
  const wide = o => { const l = all(o || {}, 'thumbnails').find(x => Array.isArray(x) && x.length) || []; const u = (l[l.length - 1] || {}).url || ''; return /^https:\/\//.test(u) ? u : null; };
  const showOf = s => {
    const b = ((s || {}).navigationEndpoint || {}).browseEndpoint || {}, id = String(b.browseId || '').replace(/^VL/, '');
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(id) || !text(s.title)) return null;
    return { id, params: SHOW_PARAMS.test(b.params || '') ? b.params : '', title: text(s.title), art: wide(s.thumbnailRenderer), by: text(s.shortBylineText),
      count: all(s.thumbnailOverlays || [], 'thumbnailOverlayBottomPanelRenderer').map(o => text(o.text)).find(Boolean) || '' };
  };
  const episodesIn = j => uniq(all(j, 'playlistVideoRenderer').map(r => {
    const v = fromRenderer(isShort(r) ? { ...r, navigationEndpoint: undefined } : r);
    if (!v) return null;
    const info = ((r.videoInfo || {}).runs || []).map(x => x.text || '');
    return { ...v, short: isShort(r) || undefined, views: v.views || info.find(t => /views?$/.test(t)) || '', ago: v.ago || info.find(t => /ago$/.test(t)) || '', n: +text(r.index) || 0 };
  }));
  function showPage(id, j) {
    const side = all(j, 'playlistSidebarPrimaryInfoRenderer')[0] || {}, hero = all(side, 'tvfilmShowWatchForwardOverlayRenderer')[0] || {};
    const seasons = all(all(j, 'sortFilterSubMenuRenderer')[0] || {}, 'subMenuItems').flat().map(s => ({ title: text(s.title), on: !!s.selected, params: (all(s, 'browseEndpoint')[0] || {}).params || '' }))
      .filter(s => s.title && SHOW_PARAMS.test(s.params));
    const start = (all(hero.primaryActionButton || {}, 'watchEndpoint')[0] || {}).videoId;
    return { id, title: text(side.title) || text((all(j, 'playlistMetadataRenderer')[0] || {}).title), about: text(side.description).slice(0, 2000), stats: (side.stats || []).map(text).filter(Boolean).join(' · '),
      art: wide(side.thumbnailRenderer), start: VIDEO_ID.test(start || '') ? { id: start, tag: text(hero.header), title: text(hero.title), length: text(hero.subtitle) } : null,
      seasons, episodes: episodesIn(j), more: moreToken(j) };
  }

  const videosIn = j => all(j, 'videoRenderer').concat(all(j, 'playlistVideoRenderer'), all(j, 'gridVideoRenderer'), all(j, 'compactVideoRenderer')).map(fromRenderer).concat(all(j, 'lockupViewModel').map(fromLockup)).filter(Boolean);
  // The "load more" token at the end of a list (Up next, comments): YouTube's continuation.
  const moreToken = j => all(j, 'continuationItemRenderer').map(c => (all(c, 'continuationCommand')[0] || {}).token).filter(Boolean).pop() || null;
  // Comments in YouTube's current format (entity payloads), newest page first.
  // Each comment's own tokens sit in other entities (by key): like / dislike and their undo, reply, and its replies page.
  // Signed out, YouTube sends sign-in prompts instead, so those come back null.
  const cmdAction = o => (all(o || {}, 'performCommentActionEndpoint')[0] || {}).action || null;
  // 3.19: a Super Thanks comment's amount chip, as YouTube colours it ("$5.00" on the tier's colour). The chip rides with
  // the comment (older shape: pdgCommentChipRenderer; newer: a chip in the comment's view model or entity payload).
  const argb = n => { n = +n; if (!Number.isFinite(n) || n <= 0) return null; n >>>= 0; return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${(((n >>> 24) & 255) / 255 || 1).toFixed(2)})`; };
  const superThanksOf = (...nodes) => {
    for (const node of nodes) {
      if (!node) continue;
      const chip = all(node, 'pdgCommentChipRenderer')[0] || all(node, 'pdgCommentChip')[0] || all(node, 'superThanksChip')[0] || all(node, 'paidCommentChip')[0];
      if (!chip || typeof chip !== 'object') continue;
      const c = chip.pdgCommentChipRenderer || chip.chipRenderer || chip;
      const amount = text(c.chipText) || text(c.text) || (c.chipText && c.chipText.content) || (c.text && c.text.content) || '';
      if (!amount) continue;
      const pal = c.chipColorPalette || c.colorPalette || {};
      return { amount: String(amount).slice(0, 24), bg: argb(pal.backgroundColor), fg: argb(pal.foregroundTitleColor) };
    }
    return null;
  };
  function commentsIn(j) {
    const ents = new Map();
    for (const m of all(j, 'mutations').flat()) if (m && m.entityKey && m.payload) ents.set(m.entityKey, m.payload);
    const vms = new Map(all(j, 'commentViewModel').map(x => (x && x.commentViewModel) || x).filter(x => x && x.commentId).map(x => [x.commentId, x]));
    const replyPages = new Map(), threads = new Map();
    for (const th of all(j, 'commentThreadRenderer')) {
      const vm = all(th, 'commentViewModel').map(x => (x && x.commentViewModel) || x).find(x => x && x.commentId);
      const tok = (all(th.replies || {}, 'continuationCommand')[0] || {}).token;
      if (vm && tok) replyPages.set(vm.commentId, tok);
      if (vm) threads.set(vm.commentId, { ...th, replies: undefined });
    }
    return all(j, 'commentEntityPayload').map(p => {
      const pr = p.properties || {}, a = p.author || {}, t = p.toolbar || {}, vm = vms.get(pr.commentId) || {};
      const surf = (ents.get(vm.toolbarSurfaceKey) || {}).engagementToolbarSurfaceEntityPayload || {};
      const state = (ents.get(vm.toolbarStateKey) || {}).engagementToolbarStateEntityPayload || {};
      return { id: pr.commentId || '', author: a.displayName || '', art: /^https:/.test(a.avatarThumbnailUrl || '') ? a.avatarThumbnailUrl : null, body: ((pr.content || {}).content || '').slice(0, 4000),
        ago: pr.publishedTime || '', likes: t.likeCountNotliked || '', replies: +(t.replyCount || 0) || 0, creator: !!a.isCreator, level: +pr.replyLevel || 0,
        liked: state.likeState === 'TOOLBAR_LIKE_STATE_LIKED', disliked: state.likeState === 'TOOLBAR_LIKE_STATE_DISLIKED',
        act: { like: cmdAction(surf.likeCommand), unlike: cmdAction(surf.unlikeCommand), dislike: cmdAction(surf.dislikeCommand), undislike: cmdAction(surf.undislikeCommand) },
        replyParams: all(surf.replyCommand || {}, 'createReplyParams')[0] || null, repliesToken: replyPages.get(pr.commentId) || null,
        thanks: superThanksOf(p, vm, threads.get(pr.commentId)) };
    }).filter(c => c.body);
  }
  // A page of comments (or replies): the header's count, Top / Newest and the "add a comment" params come with the first.
  function commentsPage(j) {
    const h = all(j, 'commentsHeaderRenderer')[0] || {};
    const sorts = Object.fromEntries((all(h, 'subMenuItems')[0] || []).map(m => [m.title, (all(m, 'continuationCommand')[0] || {}).token]).filter(([t, k]) => t && k));
    return { comments: commentsIn(j), count: text(h.countText), more: moreToken(j), sorts, createParams: all(h, 'createCommentParams')[0] || null };
  }
  // The first comments page's token, on a watch page.
  const commentsToken = j => { const sec = all(j, 'itemSectionRenderer').find(x => x.sectionIdentifier === 'comment-item-section'); return sec ? (all(sec, 'continuationCommand')[0] || {}).token || null : null; };
  // Chapters written in a description, YouTube's rule: lines with a time, the first at 0:00, at least three, rising.
  function descChapters(d) {
    const out = [];
    for (const line of String(d || '').split('\n')) {
      const m = /^\s*[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—:|.]?\s*(.+)$/.exec(line) || /^(.+?)\s*[-–—:|]?\s*[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*$/.exec(line);
      if (!m) continue;
      const [t, title] = /\d:\d\d/.test(m[1]) && /^[\d:]+$/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
      const start = t.split(':').reduce((n, p) => n * 60 + +p, 0);
      if (out.length && start <= out[out.length - 1].start) return [];
      out.push({ title: title.trim().slice(0, 100), time: t, start, art: null });
    }
    return out.length >= 3 && out[0].start === 0 ? out.slice(0, 100) : [];
  }
  // Scrub previews, as YouTube shows them: the video's storyboard, sprite sheets of small frames (player answer
  // storyboards.playerStoryboardSpecRenderer.spec = "base|level0|level1|…", each level "w#h#count#cols#rows#ms#name#sigh").
  // The sharpest level is kept: { urls (one per sheet), w, h, count, cols, rows, interval (ms per frame; 0 = spread evenly) }.
  function storyboardOf(j) {
    const spec = (((j || {}).storyboards || {}).playerStoryboardSpecRenderer || {}).spec;
    if (typeof spec !== 'string') return null;
    const parts = spec.split('|'), base = parts[0], lv = parts.length - 1;
    if (lv < 1 || !/^https:\/\/i\.ytimg\.com\//.test(base)) return null;
    const s = parts[lv].split('#');
    const [w, h, count, cols, rows, interval] = s.slice(0, 6).map(Number);
    if (!(w > 0 && h > 0 && count > 0 && cols > 0 && rows > 0)) return null;
    const sheets = Math.min(80, Math.ceil(count / (cols * rows)));
    const urls = Array.from({ length: sheets }, (_, i) => base.replace('$L', String(lv - 1)).replace('$N', s[6] || '').replace('$M', String(i)) + (s[7] ? `&sigh=${encodeURIComponent(s[7])}` : ''));
    return { urls, w, h, count, cols, rows, interval: interval > 0 ? interval : 0 };
  }
  // 2.38: the video's caption tracks, from the same player answer (YouTube's stream carries none, which is why Signal's
  // captions never showed): each track's own timedtext address, asked for as json3 only when you turn that track on.
  function captionsOf(j) {
    const r = (((j || {}).captions || {}).playerCaptionsTracklistRenderer) || {};
    const abs = u => (typeof u === 'string' && u.startsWith('/api/timedtext') ? `https://www.youtube.com${u}` : u);
    const tracks = (r.captionTracks || []).map(t => ({ ...t, baseUrl: abs(t.baseUrl) }))
      .filter(t => /^https:\/\/www\.youtube\.com\/api\/timedtext\?/.test(t.baseUrl || ''))
      .slice(0, 40)
      .map(t => ({ url: t.baseUrl.replace(/&fmt=[^&]*/, ''), lang: String(t.languageCode || ''), name: text(t.name) || String(t.languageCode || 'Captions'), asr: t.kind === 'asr', translatable: !!t.isTranslatable }));
    if (!tracks.length) return null;
    const langs = (r.translationLanguages || []).map(l => ({ code: String(l.languageCode || ''), name: text(l.languageName) }))
      .filter(l => /^[A-Za-z-]{2,12}$/.test(l.code) && l.name).slice(0, 200);
    return { tracks, langs };
  }
  // New uploads, for the dots on Subscriptions (like YouTube's): channels with a recent video (the last 7 days) that you
  // haven't watched (`watched`, a Set of ids) or looked at (`seen`: { channelId: [video ids], from opening the channel }).
  const ageDays = v => {
    if (v && v.at) return (Date.now() - v.at) / 864e5;
    const m = /(\d+)\s*(sec|second|min|minute|hour|hr|h\b|day|week|wk|month|mo\b|year|yr)/i.exec((v && v.ago) || '');
    if (!m) return /\b(just now|yesterday|today)\b/i.test((v && v.ago) || '') ? 1 : Infinity;
    const n = +m[1], u = m[2].toLowerCase();
    return u.startsWith('sec') || u.startsWith('min') ? 0 : u.startsWith('h') ? n / 24 : u.startsWith('d') ? n : u.startsWith('w') ? n * 7 : u.startsWith('mo') ? n * 30 : n * 365;
  };
  function newUploads(videos, seen, watched) {
    const dots = new Set();
    for (const v of videos || []) {
      if (!v || !v.id || !v.channelId || dots.has(v.channelId) || ageDays(v) > 7) continue;
      if ((watched && watched.has(v.id)) || ((seen || {})[v.channelId] || []).includes(v.id)) continue;
      dots.add(v.channelId);
    }
    return { dots: [...dots] };
  }
  // Variety in a feed: at most `per` videos from one channel in any run of `window`; the rest move further down, never out.
  function diversify(videos, per = 2, window = 12) {
    const out = [], waiting = [...(videos || [])];
    const key = v => v.channelId || v.channel || v.id;
    while (waiting.length) {
      const recent = out.slice(-window);
      const i = waiting.findIndex(v => recent.filter(x => key(x) === key(v)).length < per);
      out.push(...waiting.splice(i < 0 ? 0 : i, 1));
    }
    return out;
  }
  // "Most replayed": YouTube's heatmap (frameworkUpdates … macroMarkersListEntity, MARKER_TYPE_HEATMAP), evenly spaced
  // intensities 0..1 across the video, and the moments it labels "Most replayed" ({ from, to, at } in seconds: the
  // label shows while the scrub position is between from and to, pointing at `at`).
  function heatmapOf(j) {
    const list = all(j, 'macroMarkersListEntity').map(e => e && e.markersList).find(m => m && m.markerType === 'MARKER_TYPE_HEATMAP');
    if (!list || !Array.isArray(list.markers)) return { heat: [], replayed: [] };
    const heat = list.markers.slice(0, 400).map(m => Math.max(0, Math.min(1, +m.intensityScoreNormalized || 0)));
    const replayed = ((list.markersDecoration || {}).timedMarkerDecorations || []).map(d => ({
      from: (+d.visibleTimeRangeStartMillis || 0) / 1000, to: (+d.visibleTimeRangeEndMillis || 0) / 1000, at: (+d.decorationTimeMillis || 0) / 1000,
      label: text(d.label) || 'Most replayed',
    })).filter(d => d.to > d.from).slice(0, 10);
    return { heat, replayed };
  }
  // A watch page ("next" answer) -> the watch details. Signed in, it also says whether you like the video or follow the channel.
  function watchPage(id, j) {
    const p = all(j, 'videoPrimaryInfoRenderer')[0] || {}, sec = all(j, 'videoSecondaryInfoRenderer')[0] || {};
    const o = (sec.owner || {}).videoOwnerRenderer || {}, chId = (all(o, 'browseEndpoint')[0] || {}).browseId || null;
    const vc = all(p, 'videoViewCountRenderer')[0] || {}, side = all(j, 'secondaryResults')[0] || {};
    const likes = all(all(j, 'segmentedLikeDislikeButtonViewModel')[0] || {}, 'likeButtonViewModel').map(b => all(b, 'title')[0]).find(t => typeof t === 'string') || '';
    const flag = (k, f) => { const v = all(j, k).map(f).find(x => typeof x === 'boolean'); return v === undefined ? null : v; };
    const sub = flag('subscribeButtonRenderer', x => x && x.subscribed);
    // chapters ("In this video"): YouTube lists each twice; one per start time, in order, with their own frame
    const seen = new Set();
    const chapters = all(j, 'macroMarkersListItemRenderer').map(m => {
      const pic = (all(m.thumbnail || {}, 'thumbnails')[0] || []).slice(-1)[0];
      return { title: text(m.title), time: text(m.timeDescription), start: +(all(m.onTap || {}, 'startTimeSeconds')[0]), art: pic && /^https:/.test(pic.url) ? pic.url : null };
    }).filter(c => c.title && Number.isFinite(c.start) && !seen.has(c.start) && seen.add(c.start)).sort((a, b) => a.start - b.start).slice(0, 100);
    const description = ((sec.attributedDescription || {}).content || '').slice(0, 5000);
    if (!chapters.length) chapters.push(...descChapters(description));
    const { heat, replayed } = heatmapOf(j);
    // 2.31: a live stream's chat (YouTube's "Live chat" under the video); its first page is fetched only when you open it
    const chat = liveChatToken(j);
    return {
      live: !!vc.isLive || !!chat, liveChat: chat,
      id, title: text(p.title), views: text(vc.viewCount) || text(vc.shortViewCount), shortViews: text(vc.shortViewCount), date: text(p.dateText), ago: text(p.relativeDateText),
      channel: text(o.title), channelId: CHANNEL_ID.test(chId || '') ? chId : null, channelArt: avatar(o.thumbnail), subs: text(o.subscriberCountText),
          handle: (String(all(o, 'canonicalBaseUrl')[0] || '').match(/^\/(@[\w.\-]{1,60})$/) || [])[1] || '',
          description, art: frameBig(id), related: uniq(videosIn(side).filter(v => v.id !== id)), relatedMore: moreToken(side), likes,
      commentsCount: text((all(j, 'commentsEntryPointHeaderRenderer')[0] || {}).commentCount), commentsToken: commentsToken(j),
      likeStatus: all(j, 'likeStatusEntity').map(e => e && e.likeStatus).find(Boolean) || 'INDIFFERENT',
      subscribed: sub !== null ? sub : flag('subscriptionStateEntity', x => x && x.subscribed), chapters, heat, replayed,
    };
  }
  // 2.31 live chat: the token in the watch page (the default "Top chat" view), then each page's messages and the next token.
  const liveChatToken = j => {
    const r = all(j, 'liveChatRenderer')[0];
    if (!r || r.isReplay) return null;
    const t = all(r.continuations || [], 'continuation').find(x => typeof x === 'string');
    return t && /^[\w%=-]{10,2000}$/.test(t) ? t : null;
  };
  const chatRuns = m => (m && m.runs ? m.runs.map(r => r.text != null ? r.text : r.emoji ? ((r.emoji.shortcuts || [])[0] && !r.emoji.isCustomEmoji ? (r.emoji.emojiId || r.emoji.shortcuts[0]) : (r.emoji.shortcuts || [''])[0]) : '').join('') : text(m)).slice(0, 500);
  // Experimental 0.6: a channel's own emoji only exist as pictures, so a message that has any also comes in parts:
  // text, or { e: name, src: picture }.
  const chatParts = m => {
    const runs = (m && m.runs) || [];
    if (!runs.some(r => r.emoji && r.emoji.isCustomEmoji)) return null;
    return runs.slice(0, 60).map(r => {
      if (!r.emoji) return String(r.text || '').slice(0, 500);
      const pic = ((r.emoji.image || {}).thumbnails || []).slice(-1)[0], name = (r.emoji.shortcuts || [''])[0];
      return r.emoji.isCustomEmoji && pic && /^https:/.test(pic.url || '') ? { e: name, src: pic.url } : r.emoji.isCustomEmoji ? name : r.emoji.emojiId || name;
    });
  };
  // 3.19: like YouTube's chat: Super Chats and Super Stickers in their tier colour, new members, the author's role
  // (owner, moderator, member); with your account, the chat box's params (or why you can't chat here)
  const chatItem = i => {
    const m = i.liveChatTextMessageRenderer || i.liveChatPaidMessageRenderer || i.liveChatPaidStickerRenderer || i.liveChatMembershipItemRenderer;
    if (!m) return null;
    const pic = ((m.authorPhoto || {}).thumbnails || []).slice(-1)[0];
    const badges = JSON.stringify(m.authorBadges || []);
    const role = /OWNER/.test(badges) ? 'owner' : /MODERATOR/.test(badges) ? 'mod' : /[Mm]ember/.test(badges) ? 'member' : '';
    const paid = i.liveChatPaidMessageRenderer || i.liveChatPaidStickerRenderer ? text(m.purchaseAmountText) : '';
    const member = i.liveChatMembershipItemRenderer ? (text(m.headerSubtext) || text(m.headerPrimaryText) || 'New member') : '';
    const sticker = i.liveChatPaidStickerRenderer ? (((m.sticker || {}).accessibility || {}).accessibilityData || {}).label || 'Super Sticker' : '';
    return { id: String(m.id || ''), author: text(m.authorName), authorId: String(m.authorExternalChannelId || ''), text: chatRuns(m.message) || (sticker ? `(${sticker})` : ''), parts: chatParts(m.message), art: pic && /^https:/.test(pic.url) ? pic.url : null,
      paid, color: paid ? argb(m.bodyBackgroundColor || m.backgroundColor) : null, member, role, at: Math.round(+m.timestampUsec / 1000) || 0 };
  };
  const liveChatOf = j => {
    const c = (j && j.continuationContents && j.continuationContents.liveChatContinuation) || {};
    const actions = (c.actions || []).concat((j && j.actions) || []);
    const messages = actions.map(a => a && a.addChatItemAction && a.addChatItemAction.item).filter(Boolean).map(chatItem)
      .filter(m => m && m.author && (m.text || m.paid || m.member));
    // what the moderators took out, one message or everything by someone, and the message pinned at the top
    const removed = actions.map(a => (a && (a.removeChatItemAction || a.markChatItemAsDeletedAction)) || null).filter(Boolean).map(x => String(x.targetItemId || '')).filter(Boolean);
    const removedBy = actions.map(a => (a && (a.removeChatItemByAuthorAction || a.markChatItemsByAuthorAsDeletedAction)) || null).filter(Boolean).map(x => String(x.externalChannelId || '')).filter(Boolean);
    const banners = actions.map(a => a && a.addBannerToLiveChatCommand).filter(Boolean).map(b => ((b.bannerRenderer || {}).liveChatBannerRenderer || {}).contents).filter(x => x && x.liveChatTextMessageRenderer).map(chatItem);
    const pinned = banners.length ? banners[banners.length - 1] : actions.some(a => a && a.removeBannerForLiveChatCommand) ? null : undefined;
    const next = (c.continuations || []).map(x => x.timedContinuationData || x.invalidationContinuationData || x.reloadContinuationData).find(x => x && x.continuation);
    const send = all(j || {}, 'sendLiveChatMessageEndpoint')[0];
    const restricted = all(j || {}, 'liveChatRestrictedParticipationRenderer')[0];
    return { messages: messages.filter(m => !removed.includes(m.id) && !(m.authorId && removedBy.includes(m.authorId))).slice(-100), removed, removedBy, pinned, more: next && /^[\w%=-]{10,2000}$/.test(next.continuation) ? next.continuation : null, waitMs: next && +next.timeoutMs > 0 ? +next.timeoutMs : 0, ended: !next && !(j && j.actions),
      sendParams: send && /^[\w%=+/-]{8,2000}$/.test(send.params || '') ? send.params : null, restricted: restricted ? text(restricted.message) : '' };
  };
  // A channel's playlist tile and community post.
  const playlistOf = l => {
    if (!l || l.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST' || !/^[A-Za-z0-9_-]{10,80}$/.test(l.contentId || '')) return null;
    const src = (all(l.contentImage || {}, 'sources')[0] || []).slice(-1)[0];
    const m = (l.metadata || {}).lockupMetadataViewModel || {};
    const parts = all(m, 'metadataParts').flat().map(p => ((p || {}).text || {}).content).filter(Boolean);
    return { id: l.contentId, title: (m.title || {}).content || '', count: all(l.contentImage || {}, 'thumbnailBadgeViewModel').map(b => b.text).find(Boolean) || '', art: src && /^https:/.test(src.url) ? src.url : null,
      by: parts.find(t => !/playlist|videos?$|^Updated|^View/i.test(t)) || '' };
  };
  // 3.19: playlists in search results (YouTube's search answer has them; Signal used to keep only videos). Mixes (RD…)
  // are left out: they're made per viewer and don't open as a playlist.
  const playlistsIn = j => uniq(all(j, 'lockupViewModel').map(playlistOf).concat(all(j, 'playlistRenderer').map(p => {
    if (!p || !/^[A-Za-z0-9_-]{10,80}$/.test(p.playlistId || '')) return null;
    const pic = all(p.thumbnails || p.thumbnail || {}, 'thumbnails').flat().filter(t => t && /^https:/.test(t.url || '')).pop();
    return { id: p.playlistId, title: text(p.title), count: text(p.videoCountText) || (p.videoCount ? `${p.videoCount} videos` : ''), art: pic ? pic.url : null, by: text(p.shortBylineText) || text(p.longBylineText) };
  })).filter(p => p && p.title && !/^RD/.test(p.id)));
  const postOf = p => {
    const imgs = all(p.backstageAttachment || {}, 'thumbnails').map(l => (l || []).slice(-1)[0]).filter(x => x && /^https:/.test(x.url)).map(x => x.url);
    const v = all(p.backstageAttachment || {}, 'videoRenderer').map(fromRenderer).find(Boolean) || null;
    // like YouTube's post: every picture (a swipeable row), a poll's choices, the comment count and where its comments live
    const reply = ((((p.actionButtons || {}).commentActionButtonsRenderer || {}).replyButton || {}).buttonRenderer || {}).text;
    const detail = all(p, 'browseEndpoint').find(e => e && e.browseId === 'FEpost_detail');
    const poll = all(p.backstageAttachment || {}, 'pollRenderer')[0];
    return { id: p.postId || '', author: text(p.authorText), art: avatar(p.authorThumbnail), ago: text(p.publishedTimeText), body: text(p.contentText).slice(0, 4000), likes: text(p.voteCount),
      image: v ? null : imgs[0] || null, images: v ? [] : [...new Set(imgs)].slice(0, 10), video: v,
      comments: text(reply), detail: detail && /^[\w%=-]{4,600}$/.test(detail.params || '') ? detail.params : null,
      poll: poll ? { choices: (poll.choices || []).map(c => text(c.text)).filter(Boolean).slice(0, 10), votes: text(poll.totalVotes) } : null };
  };
  // Signed-in browse answers use the same video renderers, plus playlist and guide entries.
  const signedVideos = j => uniq(videosIn(j));
  const signedChannels = j => uniq(all(j, 'guideEntryRenderer').concat(all(j, 'channelRenderer'), all(j, 'gridChannelRenderer')).map(c => {
    const id = ((c.navigationEndpoint || {}).browseEndpoint || {}).browseId || c.channelId;
    return CHANNEL_ID.test(id || '') ? { id, name: text(c.title) || text(c.formattedTitle), art: avatar(c.thumbnail) || avatar(c.icon) } : null;
  }));
  const signedPlaylists = j => uniq(all(j, 'gridPlaylistRenderer').concat(all(j, 'playlistRenderer'), all(j, 'lockupViewModel')).map(p => {
    const id = p.playlistId || ((p.navigationEndpoint || {}).browseEndpoint || {}).browseId || p.contentId;
    const title = text(p.title) || ((p.metadata || {}).lockupMetadataViewModel || {}).title?.content || '';
    return /^VL[A-Za-z0-9_-]{5,80}$/.test(id || '') ? { id, title, art: thumb(p.thumbnail) || thumb(p.thumbnails) } : null;
  }));
  // Shorts: the older "reelItemRenderer" and the current "shortsLockupViewModel". The picture is the upright first frame.
  const shortArt = (id, o) => {
    const listed = all(o || {}, 'thumbnails').flat().filter(t => t && /^https:\/\/i\d?\.ytimg\.com\//.test(t.url));
    return listed.sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || `https://i.ytimg.com/vi/${id}/oar2.jpg`;
  };
  const fromShortLockup = x => {
    const w = all(x, 'reelWatchEndpoint')[0] || {}, id = w.videoId;
    if (!VIDEO_ID.test(id || '')) return null;
    const title = ((all(x, 'primaryText')[0] || {}).content) || String(x.accessibilityText || '').split(',')[0];
    return { id, title, channel: '', art: shortArt(id, w.thumbnail), duration: null, views: ((all(x, 'secondaryText')[0] || {}).content) || '', short: true };
  };
  const shortsIn = j => uniq(all(j, 'reelItemRenderer').map(r => {
    const id = r.videoId || ((r.navigationEndpoint || {}).reelWatchEndpoint || {}).videoId;
    return VIDEO_ID.test(id || '') ? { id, title: text(r.headline) || text(r.title), channel: '', art: shortArt(id, r.thumbnail), duration: null, views: text(r.viewCountText), short: true } : null;
  }).concat(all(j, 'shortsLockupViewModel').map(fromShortLockup)));
  const signedShorts = shortsIn;
  // A channel's Atom feed (untrusted text) -> videos, newest first. Shorts (linked as /shorts/) are left out.
  const unxml = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }[e])).trim();
  const compact = n => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));
  function parseFeed(xml, channelId) {
    const tag = (s, t) => unxml((new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(s) || [])[1]);
    const parts = String(xml).split('<entry>'), name = tag(parts[0], 'title');
    return parts.slice(1).map(e => {
      const id = tag(e, 'yt:videoId'), at = Date.parse(tag(e, 'published'));
      if (!VIDEO_ID.test(id) || /href="[^"]*\/shorts\//.test(e)) return null;
      const views = +((/<media:statistics views="(\d+)"/.exec(e) || [])[1] || 0);
      return { id, title: tag(e, 'title'), channel: tag(e, 'name') || name, channelId, channelArt: null, art: frame(id), duration: null, views: views ? `${compact(views)} views` : '', ago: '', at: isNaN(at) ? 0 : at, live: false };
    }).filter(Boolean);
  }

  function createYT({ net, gl = 'AU', visitorStore = null, splitLookup = false, playerVisitorOnly = false }) {
    // 3.10 (point 2, Nozza 2026-12-06): YouTube's visitor id is kept between launches (visitorStore: the phone's saved
    // data), so Signal looks like the same returning device instead of a brand-new stranger on every launch, and it follows
    // the id YouTube's own player answers hand back (a real app does both). Nothing here is borrowed from another site.
    let visitor = '', loaded = !visitorStore;
    // read on first use (the page's saved data isn't ready yet when this is created)
    const loadVisitor = () => {
      if (loaded) return;
      try { const v = visitorStore.get && visitorStore.get(); loaded = true; if (!visitor && typeof v === 'string' && v.length <= 200) visitor = v; } catch { /* not ready yet */ }
    };
    const keepVisitor = (v, fromPlayer = false) => {
      if (!v || typeof v !== 'string' || v.length > 200 || (v === visitor && !fromPlayer)) return;
      visitor = v;
      try { if (visitorStore && visitorStore.set && (!playerVisitorOnly || fromPlayer)) visitorStore.set(v); } catch { /* not saved: fine for this launch */ }
    };
    async function api(ep, body) {
      loadVisitor();
      const r = await net(`https://music.youtube.com/youtubei/v1/${ep}?prettyPrint=false`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://music.youtube.com', Referer: 'https://music.youtube.com/', ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}) },
        body: JSON.stringify({ context: { client: { ...WEB, gl, ...(visitor ? { visitorData: visitor } : {}) } }, ...body }),
      });
      if (r.status !== 200) throw new Error(`YouTube Music answered ${r.status}`);
      const j = await r.json();
      if ((!visitor || visitorStore) && j.responseContext?.visitorData) keepVisitor(j.responseContext.visitorData);
      return j;
    }
    const rows = j => all(j, 'musicResponsiveListItemRenderer');
    // The visionOS player answer (see the header): AAC links for songs, the HLS address for videos.
    // The visitor id YouTube's player wants comes with any answer. One request for it at a time, shared by everyone
    // waiting (the launch warm-up and the first song used to send one each); a failure isn't remembered.
    let visitorP = null;
    const ensureVisitor = () => (loadVisitor(), visitor ? Promise.resolve() : (visitorP = visitorP || yt.suggest('a').catch(() => {}).finally(() => { visitorP = null; })));
    async function player(id, cant, split = splitLookup, onPhase, scheduling) {
      if (!VIDEO_ID.test(id)) throw new Error('bad id');
      loadVisitor();
      if (!visitor) await ensureVisitor();   // known: no wait at all
      const r = await net('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': VISION.userAgent, 'X-YouTube-Client-Name': '101', 'X-YouTube-Client-Version': VISION.clientVersion, ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}) },
        body: JSON.stringify({ context: { client: { ...VISION, gl, visitorData: visitor } }, videoId: id, contentCheckOk: true, racyCheckOk: true }),
        ...(split ? { route: 'lookup' } : {}),
        ...scheduling,
        onSend: () => onPhase?.('lookupSent'),
      }).catch(err => { err.network = true; throw err; });   // the request itself failed: offline, timeout
      onPhase?.('lookupReturned');
      const route = r.route || '';
      // A 400 can describe this video or the request itself. It does not establish that the visitor id was rejected.
      if (r.status === 429) throw Object.assign(new Error('YouTube is receiving too many requests. Try again later.'), { rateLimited: true, retryAfter: r.retryAfter, route, routeEstimated: r.routeEstimated });
      const j = await r.json().catch(() => ({}));
      if (visitorStore && r.ok !== false && j.responseContext?.visitorData) keepVisitor(j.responseContext.visitorData, true);
      const st = j.playabilityStatus || {};
      if (st.status !== 'OK') {
        // What the answer means (local.js explainStream): e.bot = YouTube's bot check on this connection, the only refusal
        // that holds Signal's player; e.age = an age gate (Open on YouTube). Anything else is YouTube's own answer.
        const reason = st.reason || '', e = new Error(reason || `${cant} (${st.status || r.status}).`);
        e.bot = st.status === 'LOGIN_REQUIRED' && /\bbot\b/i.test(reason);
        e.age = st.status === 'LOGIN_REQUIRED' && !e.bot && /\bage\b/i.test(reason);
        e.route = route;
        e.routeEstimated = r.routeEstimated;
        throw e;
      }
      j.signalRouteEstimated = r.routeEstimated;
      Object.defineProperty(j, 'signalRoute', { value: route, enumerable: false });
      return j;
    }
    // YouTube itself (www.youtube.com, the WEB client): the Video tab's search, watch pages and channels.
    async function vapi(ep, body) {
      loadVisitor();
      const r = await net(`https://www.youtube.com/youtubei/v1/${ep}?prettyPrint=false`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://www.youtube.com', ...(visitor ? { 'X-Goog-Visitor-Id': visitor } : {}) },
        body: JSON.stringify({ context: { client: { ...VWEB, gl, ...(visitor ? { visitorData: visitor } : {}) } }, ...body }),
      });
      if (r.status !== 200) throw new Error(`YouTube answered ${r.status}`);
      const j = await r.json();
      if (visitorStore && j.responseContext?.visitorData) keepVisitor(j.responseContext.visitorData);
      return j;
    }

    const yt = {
      warmup: () => ensureVisitor(),
      // What people usually mean by a half-typed query, most popular first ("kan" -> "kanye west").
      async suggest(q) {
        const j = await api('music/get_search_suggestions', { input: String(q).slice(0, 100) });
        return all(j, 'searchSuggestionRenderer').map(s => text(s.suggestion)).filter(Boolean).slice(0, 5);
      },
      async songs(q) { return rows(await api('search', { query: q, params: FILTER.songs })).map(r => songOf(r)).filter(Boolean); },
      // Unfiltered search: the service's own "Top result" plus artists and albums (the PC's search_all), or one kind only.
      async searchAll(q, kind) {
        if (kind === 'artists' || kind === 'albums') {
          const list = rows(await api('search', { query: q, params: FILTER[kind] })).map(kind === 'artists' ? artistOf : albumOf).filter(Boolean);
          return { top: null, artists: kind === 'artists' ? list : [], albums: kind === 'albums' ? list : [] };
        }
        const j = await api('search', { query: q });
        let top = null;
        const card = all(j, 'musicCardShelfRenderer')[0];
        if (card) {
          const run = ((card.title || {}).runs || [])[0], p = page(run), w = watchOf({ x: run });
          if (p && /ARTIST/.test(p.type)) top = { type: 'artist', id: p.id, name: text(card.title), art: thumb(card.thumbnail, 640) };
          else if (w) {
            const b = byline((card.subtitle || {}).runs);
            const s = { id: w.videoId, title: text(card.title), artists: b.artists, album: b.album, albumId: b.albumId, duration: b.duration, explicit: explicit(card), art: thumb(card.thumbnail), kind: kindOf(w), source: 'ytmusic' };
            top = { type: s.kind === 'video' ? 'video' : 'song', id: w.videoId, title: s.title, artists: b.artists.map(a => a.name), song: s };
          }
        }
        const rs = rows(j);
        const uniq = (l, k) => [...new Map(l.map(x => [x[k], x])).values()];
        return { top, artists: uniq(rs.map(artistOf).filter(Boolean), 'id').slice(0, 6), albums: uniq(rs.map(albumOf).filter(Boolean), 'id').slice(0, 8) };
      },
      async artist(id) {
        if (!BROWSE_ID.test(id)) throw new Error('bad id');
        const j = await api('browse', { browseId: id });
        const h = j.header && (j.header.musicImmersiveHeaderRenderer || j.header.musicVisualHeaderRenderer || j.header.musicHeaderRenderer) || {};
        const shelf = all(j, 'musicShelfRenderer')[0];
        const albums = all(j, 'musicCarouselShelfRenderer').filter(c => /album|single|ep/i.test(text(all(c.header, 'title')[0])))
          .flatMap(c => (c.contents || []).map(x => x.musicTwoRowItemRenderer && twoRow(x.musicTwoRowItemRenderer)))
          .filter(a => a && /ALBUM/.test(a.type)).map(a => ({ id: a.id, title: a.title, year: a.year, art: a.art }));
        return { id, name: text(h.title), art: thumb(h.thumbnail, 1200), songs: shelf ? rows(shelf).map(r => songOf(r)).filter(Boolean) : [], albums };
      },
      async album(id) {
        if (!BROWSE_ID.test(id)) throw new Error('bad id');
        const j = await api('browse', { browseId: id });
        const h = all(j, 'musicResponsiveHeaderRenderer')[0] || all(j, 'musicDetailHeaderRenderer')[0] || {};
        const artistRuns = ((h.straplineTextOne || h.subtitle || {}).runs || []);
        const artists = byline(artistRuns).artists;
        const year = +(((h.subtitle || {}).runs || []).map(r => r.text).find(t => /^\d{4}$/.test(t)) || 0) || null;
        const art = thumb(h.thumbnail || j.background);
        const meta = { id, name: text(h.title), artists };
        const tracks = rows(all(j, 'musicShelfRenderer')[0] || j).map(r => songOf(r, meta, art)).filter(Boolean);
        return { id, title: text(h.title), artists: artists.map(a => a.name), year, art, tracks };
      },
      // A song plus similar songs (YouTube Music's own radio for it).
      async radio(id) {
        if (!VIDEO_ID.test(id)) throw new Error('bad id');
        const j = await api('next', { videoId: id, playlistId: `RDAMVM${id}`, isAudioOnly: true });
        return all(j, 'playlistPanelVideoRenderer').map(v => {
          if (!VIDEO_ID.test(v.videoId || '')) return null;
          const b = byline((v.longBylineText || {}).runs);
          return { id: v.videoId, title: text(v.title), artists: b.artists, album: b.album, albumId: b.albumId, duration: secs(text(v.lengthText)), explicit: explicit(v), art: thumb(v.thumbnail), kind: kindOf(watchOf(v)), source: 'ytmusic' };
        }).filter(Boolean).slice(0, 25);
      },
      async playlist(id, limit = 50) {
        id = String(id).replace(/^VL/, '');
        if (!BROWSE_ID.test(id)) throw new Error('bad id');
        return rows(await api('browse', { browseId: `VL${id}` })).map(r => songOf(r)).filter(Boolean).slice(0, limit);
      },
      // The country's chart playlists, and the songs of the one whose title starts with `trendingChart` (the PC's op_world).
      async world(country, trendingChart = 'Daily Top') {
        const j = await api('browse', { browseId: 'FEmusic_charts', formData: { selectedValues: [country] } });
        const charts = all(j, 'musicTwoRowItemRenderer').map(twoRow).filter(c => c && /PLAYLIST/.test(c.type)).map(c => ({ id: c.id.replace(/^VL/, ''), title: c.title, art: c.art }));
        const pick = charts.find(c => c.title.toLowerCase().startsWith(trendingChart.toLowerCase())) || charts[0];
        return { charts, trending: pick ? await yt.playlist(pick.id, 25).catch(() => []) : [] };
      },
      // The song's AAC audio address (AVPlayer plays it directly) -> { url, expire (s), duration }
      async resolve(id) {
        const j = await player(id, "This song can't play");
        const fmts = (j.streamingData || {}).adaptiveFormats || [];
        const f = fmts.find(x => x.itag === 140 && x.url) || fmts.find(x => /^audio\/mp4/.test(x.mimeType || '') && x.url);
        if (!f) throw new Error('No AAC audio for this song.');
        const expire = +new URL(f.url).searchParams.get('expire') || Math.floor(Date.now() / 1000) + 3600;
        return { url: f.url, expire, duration: Math.round(+f.approxDurationMs / 1000) || null };
      },

      // ---- videos (the Video tab). A video: { id, title, channel, channelId, channelArt, art, duration (s), views, ago, live }
      async vsuggest(q) {
        const r = await net(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(String(q).slice(0, 100))}`);
        const j = await r.json().catch(() => null);
        return Array.isArray(j) && Array.isArray(j[1]) ? j[1].filter(x => typeof x === 'string').slice(0, 6) : [];
      },
      // Videos, channels and the Shorts shelf for a search.
      // params: one of YouTube's search filters (e.g. live now: 'EgJAAQ==')
      async vsearch(q, params) {
        const j = await vapi('search', /^[\w%=-]{2,40}$/.test(params || '') ? { query: String(q).slice(0, 200), params } : { query: String(q).slice(0, 200) });
        const channels = all(j, 'channelRenderer').map(c => ({ id: c.channelId, name: text(c.title), art: avatar(c.thumbnail), subs: text(c.videoCountText) || text(c.subscriberCountText) })).filter(c => CHANNEL_ID.test(c.id || ''));
        return { channels: uniq(channels).slice(0, 4), videos: uniq(videosIn(j)), shorts: shortsIn(j).slice(0, 12), playlists: playlistsIn(j).slice(0, 12), more: moreToken(j) };
      },
      // 3.1: the next page of a search (the token from vsearch, then from the previous page): one request per page
      async vsearchMore(token) {
        if (!/^[\w%=-]{10,3000}$/.test(String(token || ''))) throw new Error('bad token');
        const j = await vapi('search', { continuation: String(token) });
        return { videos: uniq(videosIn(j)), shorts: shortsIn(j), playlists: playlistsIn(j), more: moreToken(j) };
      },
      // The watch page: details, the channel, and what to watch next.
      async vwatch(id) {
        if (!VIDEO_ID.test(id)) throw new Error('bad id');
        return watchPage(id, await vapi("next", { videoId: id }));
      },
      // 2.31: a live stream's chat, one page (the token comes from the watch page, then from the previous page)
      async vlivechat(token) {
        if (!/^[\w%=-]{10,2000}$/.test(String(token || ''))) throw new Error('bad token');
        return liveChatOf(await vapi('live_chat/get_live_chat', { continuation: String(token) }));
      },
      // Shorts for anyone (no account): YouTube's own Shorts results for a topic, then the next page with `token`.
      async vshorts(q, token) {
        const j = await vapi('search', token ? { continuation: String(token) } : { query: String(q).slice(0, 100) });
        return { shorts: shortsIn(j), more: moreToken(j) };
      },
      // More of Up next (YouTube's list is endless): the videos after `token`, and the next token.
      async vrelated(token) {
        const j = await vapi('next', { continuation: String(token) });
        return { videos: uniq(videosIn(j)), more: moreToken(j) };
      },
      // Comments: the first page for a video, or the page after `token`.
      async vcomments(id, token) {
        if (!token) {
          if (!VIDEO_ID.test(id)) throw new Error('bad id');
          token = commentsToken(await vapi('next', { videoId: id }));
          if (!token) return { comments: [], count: '', more: null, off: true, sorts: {} };   // comments turned off
        }
        return commentsPage(await vapi('next', { continuation: String(token) }));
      },
      // A channel: its header and latest videos.
      async vchannel(id) {
        if (!CHANNEL_ID.test(id)) throw new Error('bad id');
        const j = await vapi('browse', { browseId: id, params: 'EgZ2aWRlb3PyBgQKAjoA' });   // the Videos tab
        const h = all(j, 'pageHeaderViewModel')[0] || {};
        const parts = all(h.metadata || {}, 'metadataParts').flat().map(x => ((x || {}).text || {}).content).filter(Boolean);
        const name = ((all(h.title || {}, 'text')[0]) || {}).content || ((all(j, 'channelMetadataRenderer')[0]) || {}).title || '';
        const banner = (all(h.banner || {}, 'sources')[0] || []).slice(-1)[0];
        const videos = uniq(videosIn(j)).map(v => ({ ...v, channel: v.channel || name, channelId: id }));
        // Latest / Popular / Oldest: each chip carries the token for its order
        const sorts = sortsIn(j);
        const about = ((all(h, 'descriptionPreviewViewModel')[0] || {}).description || {}).content || '';
        // every tab the channel has (Home, Videos, Shorts, Live, Playlists, Posts …), each with its own browse params
        const tabs = all(j, 'tabRenderer').map(t => ({ title: t.title, params: decodeURIComponent(((t.endpoint || {}).browseEndpoint || {}).params || '') })).filter(t => t.title && (t.params || t.title === 'Home'));
        // the links line ("Twitch and 3 more links"): its text, and the real addresses behind YouTube's redirects (https only)
        const attr = all(h, 'attributionViewModel')[0];
        const links = attr ? [...new Set(all(attr, 'url').filter(u => typeof u === 'string').map(u => { try { const x = new URL(u, 'https://www.youtube.com'); return x.searchParams.get('q') || x.href; } catch { return ''; } }).filter(u => /^https:\/\//.test(u)))].slice(0, 10) : [];
        return { id, name, art: avatar(h.image), banner: banner && /^https:/.test(banner.url) ? banner.url : null, handle: parts.find(t => t.startsWith('@')) || '', subs: parts.find(t => /subscriber/.test(t)) || '', count: parts.find(t => /videos?$/.test(t)) || '', about: about.slice(0, 1000), videos, sorts,
          tabs, verified: /CHECK_CIRCLE|VERIFIED/.test(JSON.stringify(h.title || {})), more: moreToken(j),
          linksText: attr ? `${((attr.text || {}).content || '').trim()} ${((attr.suffix || {}).content || '').trim()}`.trim() : '', links };
      },
      // Any other channel tab by its params (vchannel's tabs): Home's shelves (videos, Shorts, recommended channels),
      // Shorts, Live (with Latest / Popular / Oldest), … Videos and Shorts come back in the usual shapes.
      async vchannelTab(id, params, home = false) {
        if (!CHANNEL_ID.test(id) || ((!home || params) && !/^[\w%=-]{4,200}$/.test(String(params)))) throw new Error('bad channel tab');
        const j = await vapi('browse', { browseId: id, ...(params ? { params: String(params) } : {}) });
        const sorts = sortsIn(j);
        const active = all(j, 'tabRenderer').find(t => t.selected)?.content || j.contents || j;
        const shelves = channelShelves(active);
        const shortShelves = all(j, 'reelShelfRenderer').map(s => ({ title: text(s.title) || 'Shorts', shorts: shortsIn(s) })).filter(s => s.shorts.length);
        return { videos: uniq(videosIn(j)).map(v => ({ ...v, channelId: v.channelId || id })), shorts: shortsIn(j), shelves, shortShelves, sorts, more: moreToken(j) };
      },
      // A channel's videos in another order (a token from vchannel's sorts), or (3.1) the next page of any order (the
      // `more` token from the page before), so scrolling reaches the channel's very first video.
      async vchannelSorted(id, token) {
        if (!/^[\w%=-]{10,3000}$/.test(String(token || ''))) throw new Error('bad token');
        const j = await vapi('browse', { continuation: String(token) });
        return { videos: uniq(videosIn(j)).map(v => ({ ...v, channelId: id })), more: moreToken(j) };
      },
      async vchannelPlaylists(id) {
        if (!CHANNEL_ID.test(id)) throw new Error('bad id');
        return uniq(all(await vapi('browse', { browseId: id, params: 'EglwbGF5bGlzdHPyBgQKAkIA' }), 'lockupViewModel').map(playlistOf));
      },
      // Experimental 0.6: a channel's Shows tab, then one show: its seasons and episodes, in order.
      async vshows(id, params) {
        if (!CHANNEL_ID.test(id) || !SHOW_PARAMS.test(String(params || ''))) throw new Error('bad channel tab');
        const j = await vapi('browse', { browseId: id, params: String(params) });
        return uniq(all(j, 'gridShowRenderer').map(showOf));
      },
      async vshow(id, params) {
        id = String(id).replace(/^VL/, '');
        if (!/^[A-Za-z0-9_-]{10,80}$/.test(id)) throw new Error('bad id');
        return showPage(id, await vapi('browse', { browseId: `VL${id}`, params: SHOW_PARAMS.test(String(params || '')) ? String(params) : 'kgYCQAE%3D' }));
      },
      async vshowMore(token) {
        if (!/^[\w%=-]{10,3000}$/.test(String(token || ''))) throw new Error('bad token');
        const j = await vapi('browse', { continuation: String(token) });
        return { episodes: episodesIn(j), more: moreToken(j) };
      },
      // The ids of a channel's members-only videos: YouTube keeps them as a list of its own (UUMO + the channel's id).
      // A channel without memberships has no such list (YouTube answers 400 or 404): that is "none", not a failure.
      async vmembers(id) {
        if (!CHANNEL_ID.test(id)) throw new Error('bad id');
        try {
          const j = await vapi('browse', { browseId: `VLUUMO${id.slice(2)}` });
          return { ids: videosIn(j).map(v => v.id), all: !moreToken(j) };
        } catch (e) {
          if (/answered 40[04]/.test(e.message)) return { ids: [], all: true };
          throw e;
        }
      },
      async vchannelPosts(id) {
        if (!CHANNEL_ID.test(id)) throw new Error('bad id');
        return all(await vapi('browse', { browseId: id, params: 'Egljb21tdW5pdHnyBgQKAkoA' }), 'backstagePostRenderer').map(postOf).filter(p => p.body || p.image || p.video || p.poll).slice(0, 30);
      },
      // YouTube's own topic pages (Music, Live, News, Sports, Learning, Fashion: the Home tabs and More), signed out:
      // their shelves ("Live Now", "Today's Biggest Hits" …) with the videos in each.
      async vdestination(id) {
        if (!/^UC[\w-]{22}$/.test(String(id))) throw new Error('bad page');
        const j = await vapi('browse', { browseId: String(id) });
        const shelves = all(j, 'richShelfRenderer').concat(all(j, 'shelfRenderer')).map(s => ({ title: text(s.title), videos: uniq(videosIn(s)) })).filter(s => s.title && s.videos.length);
        const seen = new Set(), videos = [];
        for (const s of shelves) for (const v of s.videos) if (!seen.has(v.id)) { seen.add(v.id); videos.push(v); }
        for (const v of uniq(videosIn(j))) if (!seen.has(v.id)) { seen.add(v.id); videos.push(v); }
        return { shelves: shelves.slice(0, 12), videos: videos.slice(0, 120) };
      },
      // A post's comments, as for videos (commentsPage): the first page through the post's own page (`detail` from
      // postOf), then any continuation token (next page, replies, Top / Newest) through browse.
      async vpostComments(detail, token) {
        if (token) return commentsPage(await vapi('browse', { continuation: String(token) }));
        if (!/^[\w%=-]{4,600}$/.test(String(detail))) throw new Error('bad post');
        const d = await vapi('browse', { browseId: 'FEpost_detail', params: String(detail) });
        const first = (all(d, 'continuationCommand')[0] || {}).token;
        if (!first) return { comments: [], count: '', more: null, off: true, sorts: {} };
        return commentsPage(await vapi('browse', { continuation: first }));
      },
      // A public playlist's videos.
      async vplaylist(id) {
        id = String(id).replace(/^VL/, '');
        if (!/^[A-Za-z0-9_-]{10,80}$/.test(id)) throw new Error('bad id');
        const j = await vapi('browse', { browseId: `VL${id}` });
        const h = all(j, 'pageHeaderViewModel')[0] || {};
        return { id, title: ((all(h.title || {}, 'content')[0]) || '') || text((all(j, 'playlistHeaderRenderer')[0] || {}).title), videos: uniq(videosIn(j)) };
      },
      // A channel's newest uploads from its public feed (cheap: subscriptions are built from these). Shorts left out.
      async vfeed(id) {
        if (!CHANNEL_ID.test(id)) throw new Error('bad id');
        const r = await net(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { timeout: 12 });
        if (r.status !== 200) throw new Error(`YouTube answered ${r.status}`);
        return parseFeed(await r.text(), id);
      },
      // The video's HLS address: sound and picture together in every quality. AVPlayer plays it natively (PiP, background).
      async vstream(id, split, onPhase, scheduling) { return streamOf(await player(id, "This video can't play", split, onPhase, scheduling)); },
    };
    return yt;
  }

  // 3.10 (point 3): YouTube's own watch-report addresses from a player answer (the app sends them with the real position,
  // CellRoute.swift WatchReports). Only YouTube's /api/stats/ addresses are taken.
  function trackingOf(j) {
    const t = (j && j.playbackTracking) || {};
    const ok = u => (typeof u === 'string' && /^https:\/\/(s|www|m)\.youtube\.com\/api\/stats\/[a-z]+/.test(u) ? u : '');
    const playback = ok((t.videostatsPlaybackUrl || {}).baseUrl), watchtime = ok((t.videostatsWatchtimeUrl || {}).baseUrl);
    return playback || watchtime ? { playback, watchtime } : null;
  }
  // A player answer (anonymous or from your account) -> what Signal plays.
  function streamOf(j) {
    const st = (j && j.playabilityStatus) || {};
    if (st.status && st.status !== 'OK') throw new Error(st.reason || "This video can't play.");
    const sd = (j && j.streamingData) || {}, d = (j && j.videoDetails) || {};
    if (!/^https:\/\//.test(sd.hlsManifestUrl || '')) throw Object.assign(new Error('No playable stream for this video.'), { missingFormat: true });
    const expire = +(/\/expire\/(\d+)/.exec(sd.hlsManifestUrl) || [])[1] || Math.floor(Date.now() / 1000) + 3600;
    return { url: sd.hlsManifestUrl, expire, duration: +d.lengthSeconds || null, live: !!d.isLive, storyboard: storyboardOf(j), captions: captionsOf(j), routeEstimated: j.signalRouteEstimated, route: (j && j.signalRoute) || '', tracking: trackingOf(j) };
  }
  const liveChat = liveChatOf;
  const out = { createYT, liveChat, newUploads, diversify, moreToken, streamOf, upgradeVideoThumbnail, watchPage, commentsPage, commentsToken, signedVideos, signedChannels, signedPlaylists, signedShorts, _test: { showOf, showPage, episodesIn, channelShelves, trackingOf, captionsOf, liveChatOf, liveChatToken, sortsIn, descChapters, heatmapOf, storyboardOf, byline, secs, thumb, fromRenderer, fromLockup, parseFeed, commentsIn, playlistOf, playlistsIn, postOf, shortsIn, superThanksOf, upcomingOf } };
  if (typeof module === 'object' && module.exports) module.exports = out; else root.OrbitYT = out;
})(typeof window !== 'undefined' ? window : globalThis);
