'use strict';
// Splashdown: everything the pages ask for. The app itself does the asking (Splashdown.swift, RedditPipe): it holds the
// Reddit sign-in, and this page never sees a cookie. `R` = Reddit, `Out` = videos kept on other sites, `App` = the phone.
const App = (() => {
  const port = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.splash;
  const send = m => port ? port.postMessage(m) : Promise.resolve(null);
  return { send, haptic: style => send({ kind: 'haptic', style }), share: (url, title) => send({ kind: 'share', url, title }), copy: text => send({ kind: 'copy', text }),
    open: url => send({ kind: 'open', url }), page: (url, title) => send({ kind: 'page', url, title }), sound: on => send({ kind: 'sound', on }), save: data => send({ kind: 'save', data }) };
})();

// What is kept on the phone: settings, the posts you opened, drafts. One small file (Splashdown.json).
const Keep = (() => {
  const first = { set: { view: 'card', thumbs: 'default', autoplay: true, muted: false, blur: true, banana: false }, seen: [], recent: [], subs: {}, drafts: [], words: {}, scrolled: 0, me: '' };
  const was = window.splashSaved && typeof window.splashSaved === 'object' ? window.splashSaved : {};
  const d = { ...first, ...was, set: { ...first.set, ...(was.set || {}) } };
  // recent = what you looked for: { q } words, or { sub, icon } a community. Before 1.1 it was words only.
  d.recent = (Array.isArray(d.recent) ? d.recent : []).map(x => typeof x === 'string' ? { q: x } : x).filter(x => x && (x.q || x.sub));
  let t = 0; const write = () => { t = 0; App.save(JSON.stringify(d)); };
  const later = () => { if (!t) t = setTimeout(write, 900); };
  addEventListener('pagehide', () => { if (t) { clearTimeout(t); write(); } });
  const ids = new Set(d.seen.map(p => p.id));
  return { d, later, seen: id => ids.has(id),
    see(p) { ids.add(p.id); d.seen = [{ id: p.id, title: p.title, sub: p.sub, icon: p.icon, thumb: p.adult ? '' : p.thumb, score: p.score, comments: p.comments, at: p.at, link: p.link, when: Date.now() / 1000 }, ...d.seen.filter(x => x.id !== p.id)].slice(0, 600); later(); },
    clear() { d.seen = []; ids.clear(); later(); }, clearAll() { d.seen = []; d.recent = []; d.subs = {}; ids.clear(); later(); },
    asked(x) { const k = y => (y.sub ? `r/${y.sub}` : y.q).toLowerCase(); d.recent = [x, ...d.recent.filter(y => k(y) !== k(x))].slice(0, 200); later(); }, unask(i) { d.recent.splice(i, 1); later(); },
    // communities you came across, with their pictures: suggestions show these before Reddit has answered
    met(l) { for (const s of l) { if (!s.name || /^u_/.test(s.name)) continue; const k = s.name.toLowerCase(), o = d.subs[k] || {}; d.subs[k] = { n: s.name, i: s.icon || o.i || '', m: s.members || o.m || 0, a: s.adult == null ? o.a : s.adult ? 1 : 0, t: Date.now() / 1000 | 0 }; } const all = Object.keys(d.subs); if (all.length > 1500) { const keep = all.sort((a, b) => d.subs[b].t - d.subs[a].t).slice(0, 1200); d.subs = Object.fromEntries(keep.map(k => [k, d.subs[k]])); } later(); },
    // words Reddit's own titles use, so a typing slip in search can be put right
    learn(posts) { this.met([...new Map(posts.map(p => [p.sub, { name: p.sub, icon: p.icon }])).values()]); for (const p of posts) for (const w of new Set(Shape.words(`${p.title} ${p.sub}`))) if (w.length > 3 && w.length < 18 && /^[a-z]+$/.test(w)) d.words[w] = Math.min(999, (d.words[w] || 0) + 1); const all = Object.keys(d.words); if (all.length > 6000) { const keep = all.sort((a, b) => d.words[b] - d.words[a]).slice(0, 4000); d.words = Object.fromEntries(keep.map(w => [w, d.words[w]])); } later(); } };
})();

const R = (() => {
  class Fail extends Error { constructor(why, message, detail = '', status = 0) { super(message); this.why = why; this.detail = detail; this.status = status; } }
  const query = o => Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  let mod = '', me = null, pause = 0; const cache = new Map();
  async function ask(method, path, form, want, again) {
    const a = await App.send({ kind: 'ask', method, path, form: form || '', want: want || '' });
    if (!a) throw new Fail('offline', 'Splashdown can\'t reach Reddit from here.');
    if (a.why === 'offline') throw new Fail('offline', 'No connection. Check your internet and try again.');
    if (a.why === 'signedOut') { signedOut(); throw new Fail('signedOut', 'You\'re signed out of Reddit.'); }
    if (a.status === 429) { const s = Math.max(1, a.wait || 60); pause = Date.now() + s * 1000; if (s <= 6 && method === 'GET' && !again) { await new Promise(r => setTimeout(r, s * 1000)); return ask(method, path, form, want, true); } throw new Fail('slow', `Reddit wants a break after too many requests. Try again in ${s > 90 ? `${Math.ceil(s / 60)} minutes` : `${s} seconds`}.`, a.detail, 429); }
    if (want === 'html') return a;
    let j = null; try { j = JSON.parse(a.body); } catch { /* a page instead of data */ }
    if (a.status === 404) throw new Fail('gone', 'This isn\'t on Reddit any more.', a.detail);
    if (a.status === 403 && j) throw new Fail(j.reason || 'refused', j.reason === 'private' ? 'This community is private.' : j.reason === 'quarantined' ? 'This community is quarantined. Open it on Reddit once to allow it.' : j.message || 'Reddit didn\'t allow that.', a.detail, 403);
    if (a.status < 200 || a.status > 299 || !j) throw new Fail('blocked', a.status === 403 ? 'Reddit blocked the request. Settings › Connection check shows which way still works.' : `Reddit answered with an error (${a.status}).`, a.detail, a.status);
    j.__url = a.url; return j;
  }
  // keep: seconds an answer may be used again
  async function get(path, params, keep = 0) {
    const [p, had] = path.split('?'), full = `${p.endsWith('.json') ? p : `${p.replace(/\/$/, '')}.json`}?${[had, query({ raw_json: 1, ...params })].filter(Boolean).join('&')}`, hit = cache.get(full);
    if (hit && hit.until > Date.now()) return hit.data;
    const data = await ask('GET', full);
    if (keep) { cache.set(full, { data, until: Date.now() + keep * 1000 }); if (cache.size > 60) cache.delete(cache.keys().next().value); }
    return data;
  }
  // ---- lists of posts ----
  // Reddit refuses every community's list and post search as data (seen 26 December 2026), but still shows them as its old
  // pages. So those pages say which posts there are and in what order, and the posts are then asked for by name.
  const byPage = p => /^\/r\//.test(p) || /^\/search/.test(p), closed = new Set();   // closed: lists that turned out to need the page too
  let trouble = '';   // for the connection check: the last list that failed, without its name
  async function names(path, params) {
    try { return await pageNames(path, params); } catch (e) { if (e.why === 'blocked') { const f = await feedNames(path, params).catch(() => null); if (f && f.ids.length) return f; } trouble = `${e.why} ${e.detail || e.status || ''}`.trim(); throw e; }
  }
  async function pageNames(path, params) {
    const { sr_detail, raw_json, ...rest } = params, a = await ask('GET', `${path.replace(/\/$/, '')}/?${query(rest)}`, '', 'html'), at = String(a.url || '');
    const no = (why, text, status) => Object.assign(new Fail(why, text, a.detail, status), { gate: /\/(over18|quarantine)/.test(at) ? at : `https://www.reddit.com${path.replace(/\/(hot|new|top|best|rising|controversial)$/, '')}/` });
    if (/\/over18/.test(at)) throw no('adult', 'Reddit asks if you\'re over 18 before it shows this community. You answer once, on its own page.', 403);
    if (/\/quarantine/.test(at)) throw no('quarantined', 'This community is quarantined. Reddit asks you to confirm once, on its own page.', 403);
    if (a.status === 404) throw no('gone', 'This isn\'t on Reddit any more.', 404);
    if (!a.body) throw no('blocked', a.status === 403 ? 'Reddit blocked the request. Settings › Connection check shows what still works.' : `Reddit answered with an error (${a.status}).`, a.status);
    const doc = new DOMParser().parseFromString(a.body, 'text/html'), note = doc.querySelector('.interstitial');
    if (note) { const t = note.textContent; if (/invited|private/i.test(t)) throw no('private', 'This community is private.', 403); if (/banned/i.test(t)) throw no('gone', 'Reddit has closed this community.', 404); throw no('adult', 'Reddit wants to ask you something before it shows this community.', 403); }
    const found = [...doc.querySelectorAll('[data-fullname]')].filter(e => /^t[13]_\w+$/.test(e.dataset.fullname) && e.dataset.promoted !== 'true' && !e.classList.contains('promoted') && !e.classList.contains('promotedlink'));
    const next = [...doc.querySelectorAll('a[rel~="next"]')].map(l => /[?&]after=(t[13]_\w+)/.exec(l.getAttribute('href') || '')).filter(Boolean).pop();
    return { ids: [...new Set(found.map(e => e.dataset.fullname))], subs: [...new Set(found.map(e => e.dataset.subredditFullname).filter(x => /^t5_\w+$/.test(x || '')))], after: next ? next[1] : '' };
  }
  // The same list as a news feed (RSS): the spare way when the page is refused too
  async function feedNames(path, params) {
    const { sr_detail, raw_json, ...rest } = params, a = await ask('GET', `${path.replace(/\/$/, '')}${/search$/.test(path) ? '' : '/'}.rss?${query(rest)}`, '', 'html'), ids = [...String(a.body || '').matchAll(/<id>(t3_\w+)<\/id>/g)].map(m => m[1]);
    return { ids, subs: [], after: ids.length >= (rest.limit || 25) ? ids[ids.length - 1] : '' };
  }
  async function named(ids) { const out = []; for (let i = 0; i < ids.length; i += 100) out.push(...(((await get('/api/info', { id: ids.slice(i, i + 100).join(','), sr_detail: 1 })).data || {}).children || [])); return out; }
  async function fromPage(path, params) {
    const p = await names(path, params); if (!p.ids.length) return { data: { children: [], after: '' } };
    const got = await named([...p.ids, ...p.subs]), by = new Map(got.map(c => [c.data.name, c]));
    const kids = p.ids.map(id => by.get(id)).filter(Boolean); for (const c of kids) if (!c.data.sr_detail && by.has(c.data.subreddit_id)) c.data.sr_detail = by.get(c.data.subreddit_id).data;
    return { data: { children: kids, after: p.after } };
  }
  // Any list of posts (and comments). keep: seconds it may be used again
  async function things(path, params = {}, keep = 0) {
    const key = `list ${path}?${query(params)}`, hit = cache.get(key); if (hit && hit.until > Date.now()) return hit.data;
    const kind = path.replace(/^\/(r|user)\/[^/]+/, '/$1'), first = byPage(path) || closed.has(kind); let data;
    const count = params.after ? { count: 25 } : {};
    try { data = first ? await fromPage(path, { ...params, ...count }) : await get(path, params); }
    catch (e) { if (e.why !== 'blocked') throw e; const other = first ? () => get(path, params) : () => fromPage(path, { ...params, ...count }); try { data = await other(); if (!first) closed.add(kind); } catch (e2) { throw e2.why === 'blocked' ? e : e2; } }
    if (keep) { cache.set(key, { data, until: Date.now() + keep * 1000 }); if (cache.size > 60) cache.delete(cache.keys().next().value); }
    return data;
  }
  async function who(fresh) {
    if (me && !fresh) return me;
    const a = await get('/api/me', {}); const d = a.data || {}; if (!d.name) { signedOut(); throw new Fail('signedOut', 'You\'re signed out of Reddit.'); }
    mod = d.modhash || mod; me = d; Keep.d.me = d.name; Keep.later(); return d;
  }
  async function post(path, form) {
    if (!mod) await who(true);
    const go = () => ask('POST', path, query({ ...form, uh: mod, api_type: 'json' }), 'write');
    let a; try { a = await go(); } catch (e) { if (e.status !== 403) throw e; await who(true); a = await go(); }   // the key for writing runs out now and then
    const bad = a.json && a.json.errors && a.json.errors[0]; if (bad) throw new Fail(String(bad[0]), String(bad[1] || 'Reddit said no.'));
    cache.clear(); return a.json ? a.json.data || {} : a;
  }
  const list = a => { const kids = ((a && a.data && a.data.children) || []); const posts = kids.filter(c => c.kind === 't3').map(c => Shape.post(c.data)); return { posts, kids, after: (a && a.data && a.data.after) || '' }; };
  let out = () => {}; const signedOut = () => { me = null; mod = ''; cache.clear(); out(); };
  return { get, post, who, list, things, posts: (path, params, keep) => things(path, params, keep).then(list), Fail, get trouble() { return trouble; }, get busy() { return Date.now() < pause; }, clear: () => cache.clear(), get me() { return me; }, forget: () => { me = null; mod = ''; cache.clear(); }, onSignedOut: f => { out = f; } };
})();

// Videos on other sites: their own file, with its sound, to play in the app's player
const Out = (() => {
  const net = async (url, headers) => { const a = await App.send({ kind: 'net', url, headers: headers || {} }); if (!a || a.status !== 200) throw new Error(`${a ? a.status : 'no'} answer`); return JSON.parse(a.body); };
  let pass = '', passAt = 0; const had = new Map();
  async function redgifs(id) {
    for (let i = 0; ; i++) {
      if (!pass || Date.now() - passAt > 36e5) { pass = (await net('https://api.redgifs.com/v2/auth/temporary')).token; passAt = Date.now(); }
      try { const g = (await net(`https://api.redgifs.com/v2/gifs/${id}`, { Authorization: `Bearer ${pass}` })).gif; return { mp4: Shape.https(g.urls.hd || g.urls.sd), low: Shape.https(g.urls.sd), poster: Shape.https(g.urls.poster), silent: g.hasAudio === false, w: g.width, h: g.height, dur: g.duration }; }
      catch (e) { if (i) throw e; pass = ''; }
    }
  }
  const imgurPart = m => { const v = m.type === 'video' || /mp4/.test(m.mime_type || ''); return { u: v ? `https://i.imgur.com/${m.id}h.jpg` : `https://i.imgur.com/${m.id}h.jpg`, full: Shape.https(m.url), mp4: v ? `https://i.imgur.com/${m.id}.mp4` : '', silent: v && m.metadata && m.metadata.has_sound === false, w: m.width || 4, h: m.height || 3, cap: (m.metadata && m.metadata.description) || '' }; };
  async function album(o) {
    const ask = kind => net(`https://api.imgur.com/post/v1/${kind}/${o.id}?client_id=546c25a59c58ad7&include=media`);
    let a; try { a = await ask(o.album ? 'albums' : 'media'); } catch { a = await ask(o.album ? 'media' : 'albums'); }
    return (a.media || []).map(imgurPart);
  }
  async function find(o) {
    if (o.site === 'imgur') return { mp4: `https://i.imgur.com/${o.id}.mp4` };
    if (o.site === 'streamable') { const s = await net(`https://api.streamable.com/videos/${o.id}`), f = s.files && (s.files.mp4 || s.files['mp4-mobile']); return { mp4: Shape.https(f.url), w: f.width, h: f.height, dur: s.duration }; }
    return redgifs(o.id);
  }
  // addresses run out after about half an hour, so an answer is used for twenty minutes
  const once = (key, f) => { const h = had.get(key); if (h && Date.now() - h.at < 12e5) return h.p; const p = f(); had.set(key, { at: Date.now(), p }); p.catch(() => had.delete(key)); return p; };
  return { video: o => once(`${o.site}/${o.id}`, () => find(o)), album: o => once(`album/${o.id}`, () => album(o)), forget: o => had.delete(`${o.site}/${o.id}`) };
})();
