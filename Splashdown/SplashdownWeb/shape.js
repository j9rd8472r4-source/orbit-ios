'use strict';
// Splashdown: turns what Reddit answers into what the pages draw. No page, no network in here, so node can test it
// (tests/splashdown/shape.test.js). Everything is on the global `Shape`.
(function (root) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 1,234 below ten thousand, then 12.3k and 4.1M, as Reddit writes them
  const num = n => { n = +n || 0; const a = Math.abs(n), cut = (v, u) => `${(Math.floor(v * 10) / 10).toString()}${u}`; return a >= 1e6 ? cut(n / 1e6, 'M') : a >= 1e4 ? cut(n / 1e3, 'k') : a >= 1e3 ? n.toLocaleString('en-US') : String(n); };
  const age = (t, now = Date.now() / 1000) => { const s = Math.max(0, now - (+t || 0)); return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : s < 2592000 ? `${Math.floor(s / 86400)}d` : s < 31536000 ? `${Math.floor(s / 2592000)}mo` : `${Math.floor(s / 31536000)}y`; };
  const clock = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${String(m).padStart(2, '0')}:${x}`; };
  const https = u => { try { const x = new URL(String(u || '')); if (x.protocol === 'http:') x.protocol = 'https:'; return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
  const icon = d => d ? https(String(d.community_icon || '').replace(/&amp;/g, '&')) || https(d.icon_img) || '' : '';

  // The picture of a preview nearest to the size it is drawn at (never the full original in a list)
  const pick = (img, want = 780) => { if (!img || !img.source) return null; const all = [...(img.resolutions || []), img.source].filter(r => r && r.url); return all.find(r => r.width >= want) || all[all.length - 1] || null; };

  const host = u => { try { return new URL(u).hostname.replace(/^(www|m|old|new|i|v|thumbs2?)\./, ''); } catch { return ''; } };
  // Videos kept on other sites, by their address: what to ask them for so the sound plays inside the app
  const outside = url => {
    let u; try { u = new URL(url); } catch { return null; }
    const h = host(url), parts = u.pathname.split('/').filter(Boolean), last = parts[parts.length - 1] || '';
    if (h === 'redgifs.com' || h === 'gfycat.com') { const id = (last.match(/^[A-Za-z]+/) || [''])[0].toLowerCase(); return id && !/^(users|niches|search|browse|explore|gifs)$/.test(id) ? { site: 'redgifs', id } : null; }
    if (h === 'streamable.com') { const id = (last.match(/^[a-z0-9]+$/i) || [''])[0]; return id ? { site: 'streamable', id } : null; }
    if (h === 'imgur.com') {
      const file = last.match(/^([A-Za-z0-9]{5,8})[a-z]?\.(gifv|mp4|gif|jpe?g|png|webp)$/i);
      if (file) return /gifv|mp4|gif$/i.test(file[2]) ? { site: 'imgur', id: file[1], video: true } : { site: 'imgur', id: file[1], image: https(url) };
      const id = (last.match(/([A-Za-z0-9]{5,8})$/) || [])[1]; if (!id || parts[0] === 'r' || parts[0] === 'user') return null;
      return { site: 'imgur', id, album: parts[0] === 'a' || parts[0] === 'gallery' };
    }
    if (h === 'youtube.com' || h === 'youtu.be' || h === 'youtube-nocookie.com') { const id = h === 'youtu.be' ? parts[0] : u.searchParams.get('v') || (/^(shorts|embed|live)$/.test(parts[0]) ? parts[1] : ''); return /^[\w-]{11}$/.test(id || '') ? { site: 'youtube', id, at: parseInt(u.searchParams.get('t') || u.searchParams.get('start') || 0, 10) || 0 } : null; }
    return null;
  };

  const redditVideo = v => v && (v.hls_url || v.fallback_url) ? { kind: 'video', hls: https(v.hls_url), mp4: https(v.fallback_url), w: v.width || 16, h: v.height || 9, dur: v.duration || 0, silent: v.has_audio === false || !!v.is_gif } : null;
  function media(d) {
    const from = d.crosspost_parent_list && d.crosspost_parent_list[0] ? d.crosspost_parent_list[0] : d;
    const img = from.preview && from.preview.images && from.preview.images[0], shown = pick(img), poster = shown ? https(shown.url) : /^https?:/.test(from.thumbnail || '') ? https(from.thumbnail) : '';
    const size = img && img.source ? { w: img.source.width, h: img.source.height } : { w: 16, h: 9 };
    const own = redditVideo((from.secure_media || from.media || {}).reddit_video); if (own) return { ...own, poster };
    const url = https(from.url_overridden_by_dest || from.url), out = outside(url);
    const quiet = redditVideo(from.preview && from.preview.reddit_video_preview);   // Reddit's own copy, which has no sound
    if (out && out.site === 'youtube') return { kind: 'youtube', id: out.id, at: out.at, url, poster, ...size };
    if (out && (out.site === 'redgifs' || out.site === 'streamable' || out.video)) return { kind: 'video', out, url, hls: quiet ? quiet.hls : '', mp4: quiet ? quiet.mp4 : '', w: quiet ? quiet.w : size.w, h: quiet ? quiet.h : size.h, dur: quiet ? quiet.dur : 0, silent: false, poster };
    if (out && out.image) return { kind: 'images', items: [{ u: poster || out.image, full: out.image, ...size }] };
    if (from.gallery_data && from.media_metadata) {
      const items = (from.gallery_data.items || []).map(g => { const m = from.media_metadata[g.media_id]; if (!m || m.status !== 'valid' || !m.s) return null; const big = https(m.s.u || m.s.gif), near = (m.p || []).find(r => r.x >= 780) || (m.p || [])[(m.p || []).length - 1]; return { u: near && !m.s.mp4 ? https(near.u) : big, full: big, mp4: https(m.s.mp4), w: m.s.x || 4, h: m.s.y || 3, cap: g.caption || '' }; }).filter(i => i && (i.u || i.mp4));
      if (items.length) return { kind: 'images', items };
    }
    if (img && img.variants && img.variants.mp4 && /\.gif($|\?)/i.test(url)) { const v = pick(img.variants.mp4); return { kind: 'video', mp4: https(v.url), hls: '', ...size, dur: 0, silent: true, poster }; }
    if (from.post_hint === 'image' || /\.(jpe?g|png|webp|gif)($|\?)/i.test(url)) return { kind: 'images', items: [{ u: poster || url, full: url, ...size }] };
    if (out && out.site === 'imgur') return { kind: 'album', out, url, poster, ...size };
    if (from.is_self || !url) return { kind: 'text' };
    return { kind: 'link', url, domain: host(url) || from.domain, poster };
  }

  // Reddit's own blurred copy of an 18+ or spoiler picture, small enough to stretch without a live blur
  const cover = d => { const from = d.crosspost_parent_list && d.crosspost_parent_list[0] ? d.crosspost_parent_list[0] : d, v = (((from.preview || {}).images || [])[0] || {}).variants || {}, b = v.obfuscated || v.nsfw; return b ? https((pick(b, 200) || {}).url) : ''; };
  const likes = v => v === true ? 1 : v === false ? -1 : 0;
  function post(d) {
    return { id: d.id, name: d.name || `t3_${d.id}`, sub: d.subreddit, who: d.subreddit_name_prefixed || `r/${d.subreddit}`, icon: icon(d.sr_detail), author: d.author, uid: d.author_fullname || '', title: d.title || '', html: d.selftext_html || '', text: d.selftext || '', score: d.score || 0, hideScore: !!d.hide_score, my: likes(d.likes), comments: d.num_comments || 0, at: d.created_utc || 0,
      adult: !!d.over_18, spoiler: !!d.spoiler, saved: !!d.saved, hidden: !!d.hidden, pinned: !!d.stickied, locked: !!d.locked, cover: cover(d), flair: d.link_flair_text || '', link: d.permalink || `/comments/${d.id}/`, media: media(d), from: d.crosspost_parent_list && d.crosspost_parent_list[0] ? d.crosspost_parent_list[0].subreddit_name_prefixed : '', thumb: (d.preview && d.preview.images && d.preview.images[0] ? https((pick(d.preview.images[0], 200) || {}).url) : '') || (/^https?:/.test(d.thumbnail || '') ? https(d.thumbnail) : '') };
  }
  const comment = (d, depth = 0) => ({ id: d.id, name: d.name || `t1_${d.id}`, parent: d.parent_id, author: d.author || '[deleted]', uid: d.author_fullname || '', html: d.body_html || '', text: d.body || '', score: d.score || 0, hideScore: !!d.score_hidden, my: likes(d.likes), at: d.created_utc || 0, edited: !!d.edited, op: !!d.is_submitter, mod: d.distinguished === 'moderator', pinned: !!d.stickied, saved: !!d.saved, depth: d.depth == null ? depth : d.depth, folded: !!d.collapsed, sub: d.subreddit, link: d.permalink || '', on: d.link_title || '', post: d.link_id || '' });
  const more = (d, depth) => ({ more: true, id: d.id, name: d.name, parent: d.parent_id, ids: d.children || [], count: d.count || 0, depth: d.depth == null ? depth : d.depth });
  // Reddit's tree of comments as one list, each with how deep it sits
  function comments(listing, depth = 0, out = []) {
    for (const c of (listing && listing.data && listing.data.children) || []) {
      if (c.kind === 'more') out.push(more(c.data, depth));
      else if (c.kind === 't1') { out.push(comment(c.data, depth)); if (c.data.replies) comments(c.data.replies, (c.data.depth == null ? depth : c.data.depth) + 1, out); }
    }
    return out;
  }
  // The answer to "more replies": the new ones take the place of the row that was tapped
  function fill(list, row, things) {
    const at = list.indexOf(row); if (at < 0) return list;
    const known = new Set(list.map(c => c.name)), depthOf = { [row.parent]: row.depth - 1 };
    const add = (things || []).filter(t => t && t.data && !known.has(t.data.name)).map(t => { const depth = t.data.depth == null ? (depthOf[t.data.parent_id] == null ? row.depth : depthOf[t.data.parent_id] + 1) : t.data.depth; depthOf[t.data.name] = depth; return t.kind === 'more' ? more(t.data, depth) : comment(t.data, depth); });
    return [...list.slice(0, at), ...add, ...list.slice(at + 1)];
  }
  // What one fold hides: everything deeper that follows
  const under = (list, i) => { let n = i + 1; while (n < list.length && list[n].depth > list[i].depth) n++; return n - i - 1; };

  // Where a Reddit address leads inside the app
  function route(u) {
    let x; try { x = new URL(u, 'https://www.reddit.com'); } catch { return null; }
    const h = x.hostname, p = x.pathname.split('/').filter(Boolean);
    if (h === 'redd.it' && p[0]) return { page: 'post', id: p[0] };
    if (!/(^|\.)reddit\.com$/.test(h) || /^(chat|ads|support|redditinc)\./.test(h)) return null;
    if (p[0] === 'comments' && p[1]) return { page: 'post', id: p[1], comment: p[3] };
    if ((p[0] === 'r' || p[0] === 'u' || p[0] === 'user') && p[1]) {
      if (p[2] === 'comments' && p[3]) return { page: 'post', id: p[3], comment: p[5] };
      if (p[2] === 's' && p[3]) return { page: 'short', path: x.pathname };
      if (p[0] === 'r' && (!p[2] || /^(hot|new|top|best|rising|controversial)$/.test(p[2]))) return { page: 'sub', name: p[1] };
      if (p[0] !== 'r' && !p[2]) return { page: 'user', name: p[1] };
    }
    return p.length ? null : { page: 'home' };
  }

  // ---- search: Reddit's results, put in a better order ----
  const words = s => (String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+/gu)) || [];
  const LITTLE = new Set('a an and are at be for from how i in is it my of on or that the this to was what with you your'.split(' '));
  function near(a, b, max = 2) {   // edit distance with swaps, given up on beyond max
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let two = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const row = [i]; let low = i; for (let j = 1; j <= b.length; j++) { let v = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1); row.push(v); if (v < low) low = v; } if (low > max) return max + 1; two = one; one = row; }
    return one[b.length];
  }
  function match(q, title) {   // 0 = nothing in common, 1 = every word that matters is there
    const need = words(q).filter(w => !LITTLE.has(w)), have = words(title); if (!need.length) return 1;
    let got = 0; for (const w of need) got += have.includes(w) ? 1 : have.some(h => h.startsWith(w) || (w.length > 3 && w.startsWith(h) && h.length > 3)) ? .8 : w.length > 4 && have.some(h => near(w, h, 1) <= 1) ? .6 : 0;
    return got / need.length;
  }
  function rank(q, list, now = Date.now() / 1000) {
    const joined = words(q).join(' ');
    return list.map((p, i) => { const m = match(q, `${p.title} ${p.sub} ${p.flair}`), phrase = joined && words(p.title).join(' ').includes(joined) ? 1 : 0, years = Math.max(0, now - p.at) / 31536000;
      return { p, s: m * 5 + phrase * 1.5 + Math.log10(Math.max(1, p.score) + 1) * .45 + Math.log10(p.comments + 1) * .25 - Math.min(1, years * .12) - i * .035 }; }).sort((a, b) => b.s - a.s).map(x => x.p);
  }
  // Communities while you type, without asking anybody: the ones you joined or came across, then well-known ones
  function suggest(q, subs, joined, popular = [], more = [], max = 7) {
    const k = String(q).toLowerCase().replace(/^\/?r\//, '').replace(/[^\w]/g, ''); if (!k) return []; const got = new Map();
    const put = (n, i, m, plus) => { const l = n.toLowerCase(), flat = l.replace(/_/g, ''), s = l === k || flat === k ? 100 : l.startsWith(k) || flat.startsWith(k) ? 60 : k.length > 1 && flat.includes(k) ? 25 : k.length > 4 && near(k, flat.slice(0, k.length), 1) <= 1 ? 12 : 0; if (!s) return; const o = got.get(l) || { n, i: '', m: 0, s: 0 }; got.set(l, { n: o.n, i: i || o.i, m: m || o.m, joined: joined.has(l), s: Math.max(o.s, s + plus + (joined.has(l) ? 30 : 0) + Math.log10((m || o.m || 0) + 1) * 3) }); };
    for (const l in subs) put(subs[l].n, subs[l].i, subs[l].m, 4); popular.forEach((n, i) => put(n, '', 0, 14 - i / 40)); more.forEach((s, i) => put(s.name, s.icon, s.members, 6 - i * .5));
    return [...got.values()].sort((a, b) => b.s - a.s || (a.n < b.n ? -1 : 1)).slice(0, max);
  }
  // A word nobody here has ever used, one or two letters from one they have: probably a slip
  function mend(q, known) {
    let changed = false;
    const out = String(q).split(/(\s+)/).map(w => { const k = w.toLowerCase(); if (k.length < 4 || !/^[a-z]+$/.test(k) || known[k]) return w; const max = k.length > 7 ? 2 : 1; let best = null, bs = 0; for (const c in known) { if (c.length < 4 || Math.abs(c.length - k.length) > max) continue; const d = near(k, c, max); if (d <= max) { const s = known[c] / (d * d * 4) * (c[0] === k[0] ? 2 : 1); if (s > bs) { bs = s; best = c; } } } if (!best) return w; changed = true; return best; }).join('');
    return changed ? out : '';
  }
  root.Shape = { esc, num, age, clock, https, icon, host, outside, media, post, comment, comments, fill, under, route, words, near, match, rank, mend, suggest };
  if (typeof module !== 'undefined') module.exports = root.Shape;
})(typeof window === 'undefined' ? globalThis : window);
