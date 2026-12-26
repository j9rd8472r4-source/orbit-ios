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
  const first = { set: { view: 'card', thumbs: 'default', autoplay: true, muted: false, blur: true, banana: false }, seen: [], recent: [], drafts: [], words: {}, scrolled: 0, me: '' };
  const was = window.splashSaved && typeof window.splashSaved === 'object' ? window.splashSaved : {};
  const d = { ...first, ...was, set: { ...first.set, ...(was.set || {}) } };
  let t = 0; const write = () => { t = 0; App.save(JSON.stringify(d)); };
  const later = () => { if (!t) t = setTimeout(write, 900); };
  addEventListener('pagehide', () => { if (t) { clearTimeout(t); write(); } });
  const ids = new Set(d.seen.map(p => p.id));
  return { d, later, seen: id => ids.has(id),
    see(p) { ids.add(p.id); d.seen = [{ id: p.id, title: p.title, sub: p.sub, icon: p.icon, thumb: p.adult ? '' : p.thumb, score: p.score, comments: p.comments, at: p.at, link: p.link, when: Date.now() / 1000 }, ...d.seen.filter(x => x.id !== p.id)].slice(0, 600); later(); },
    clear() { d.seen = []; d.recent = []; ids.clear(); later(); },
    asked(q) { d.recent = [q, ...d.recent.filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 12); later(); },
    // words Reddit's own titles use, so a typing slip in search can be put right
    learn(posts) { for (const p of posts) for (const w of new Set(Shape.words(`${p.title} ${p.sub}`))) if (w.length > 3 && w.length < 18 && /^[a-z]+$/.test(w)) d.words[w] = Math.min(999, (d.words[w] || 0) + 1); const all = Object.keys(d.words); if (all.length > 6000) { const keep = all.sort((a, b) => d.words[b] - d.words[a]).slice(0, 4000); d.words = Object.fromEntries(keep.map(w => [w, d.words[w]])); } later(); } };
})();

const R = (() => {
  class Fail extends Error { constructor(why, message, detail = '', status = 0) { super(message); this.why = why; this.detail = detail; this.status = status; } }
  const query = o => Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  let mod = '', me = null; const cache = new Map();
  async function ask(method, path, form, want) {
    const a = await App.send({ kind: 'ask', method, path, form: form || '', want: want || '' });
    if (!a) throw new Fail('offline', 'Splashdown can\'t reach Reddit from here.');
    if (a.why === 'offline') throw new Fail('offline', 'No connection. Check your internet and try again.');
    if (a.why === 'signedOut') { signedOut(); throw new Fail('signedOut', 'You\'re signed out of Reddit.'); }
    if (a.status === 429) throw new Fail('slow', 'Reddit says that was too many requests. Wait a minute and try again.', a.detail);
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
  return { get, post, who, list, Fail, clear: () => cache.clear(), get me() { return me; }, forget: () => { me = null; mod = ''; cache.clear(); }, onSignedOut: f => { out = f; } };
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
