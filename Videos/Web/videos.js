'use strict';
// "Videos": the simple app (for someone who just wants YouTube as they know it, no account). Layout close to the YouTube
// app: a feed of big video cards, search with suggestions, a watch page with Up next, channels, subscriptions, history.
// Autoplay is always on, so it keeps playing the next suggestion like the YouTube app does.
// Same backend as the Video tab in the main app (../phone/local.js and yt.js, copied in by ios/sync-web.js); videos play in the
// iPhone/iPad app natively (ios/Orbit/VideoPlayer.swift: picture in picture, screen off, lock screen).

const NATIVE = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbit);
const $ = (s, root = document) => root.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : '');
const send = (cmd, data = {}) => { if (NATIVE) window.webkit.messageHandlers.orbit.postMessage({ cmd, ...data }); };
async function call(name, ...args) {
  try { return await window.orbitLocal.call(name, args); } catch (e) {
    throw new Error(/no connection|timed out|failed to fetch|load failed/i.test(e.message) ? 'No internet connection.' : e.message);
  }
}
let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2600); }

// ---------------------------------------------------------------- pieces
const clock = s => { s = Math.floor(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const img = u => (safeImg(u) ? `<img src="${esc(safeImg(u))}" alt="" loading="lazy">` : '');
// A missing sharp frame falls back to the small one (yt.js: "#orig="); YouTube answers a missing frame with a tiny grey picture.
const fallback = im => { const m = /#orig=(.+)$/.exec(im.src); if (!m) return false; im.src = decodeURIComponent(m[1]); return true; };
document.addEventListener('load', e => { const im = e.target; if (im && im.tagName === 'IMG' && im.naturalWidth && im.naturalWidth <= 120 && /maxresdefault/.test(im.src)) fallback(im); }, true);
document.addEventListener('error', e => { if (e.target && e.target.tagName === 'IMG' && !fallback(e.target)) e.target.remove(); }, true);
const avatar = (u, name, cls = '') => `<span class="av ${cls}">${esc((name || '?').trim().charAt(0).toUpperCase())}${img(u)}</span>`;
const badge = v => (v.live ? '<span class="dur live">LIVE</span>' : v.duration ? `<span class="dur">${clock(v.duration)}</span>` : '');
const bar = v => (v.pos && v.dur ? `<i class="prog" style="--p:${Math.min(100, Math.round(v.pos / v.dur * 100))}%"></i>` : '');
const thumb = v => `<div class="thumb">${img(v.art)}${badge(v)}${bar(v)}</div>`;
const lists = new Map(); let seq = 0;
const reg = videos => { const k = `l${++seq}`; lists.set(k, videos); return k; };
const fromRef = ref => { const [k, i] = String(ref).split(':'); const l = lists.get(k); return l ? l[+i] : null; };
const card = (v, ref) => `<article class="card" data-video="${ref}" data-vid="${esc(v.id)}">${thumb(v)}<div class="info">
  ${v.channelId ? `<button class="avbtn" data-channel="${esc(v.channelId)}" aria-label="${esc(v.channel)}">${avatar(v.channelArt, v.channel)}</button>` : ''}
  <div class="txt"><h3>${esc(v.title)}</h3><p>${esc([v.channel, v.views, v.ago].filter(Boolean).join(' · '))}</p></div>
  <button class="dots" data-menu="${ref}" aria-label="More">⋮</button></div></article>`;
const row = (v, ref) => `<article class="row" data-video="${ref}" data-vid="${esc(v.id)}">${thumb(v)}<div class="txt"><h3>${esc(v.title)}</h3><p>${esc(v.channel)}</p><p>${esc([v.views, v.ago].filter(Boolean).join(' · '))}</p></div>
  <button class="dots" data-menu="${ref}" aria-label="More">⋮</button></article>`;
function videos(list, kind = card) {
  if (!list || !list.length) return '';
  call('vPrefetch', list.slice(0, 2).map(v => v.id)).catch(() => {});   // the likeliest taps start at once
  const k = reg(list);
  return list.map((v, i) => kind(v, `${k}:${i}`)).join('');
}
const loading = () => '<div class="skel">' + '<div class="sk-card"><i></i><b></b><b class="short"></b></div>'.repeat(3) + '</div>';
const errBox = msg => `<div class="empty"><p>${esc(msg)}</p><button class="pill" data-retry>Try again</button></div>`;
async function load(body, fn) {
  body.innerHTML = loading();
  try { await fn(); } catch (e) { body.innerHTML = errBox(e.message); $('[data-retry]', body).onclick = () => load(body, fn); }
}

// ---------------------------------------------------------------- navigation: a stack of screens per tab
const stacks = { home: [], subs: [], you: [] };
let tab = 'home';
function show() {
  for (const [k, s] of Object.entries(stacks)) s.forEach((x, i) => { x.el.hidden = !(k === tab && i === s.length - 1); });
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const s = stacks[tab]; document.body.classList.toggle('deep', s.length > 1);
}
function push(screen) {
  const el = document.createElement('section');
  el.className = 'screen';
  if (stacks[tab].length) el.innerHTML = '<button class="back" data-back aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7"/></svg></button>';
  el.insertAdjacentHTML('beforeend', '<div class="body"></div>');
  $('#screens').append(el);
  stacks[tab].push({ el, screen });
  screen($('.body', el));
  show();
}
function back() { const s = stacks[tab]; if (s.length > 1) { s.pop().el.remove(); show(); } }
const ROOTS = { home: HomeScreen, subs: SubsScreen, you: HistoryScreen };
function switchTab(t) {
  if (t === tab && stacks[t].length) {   // tapping the tab you're on: back to its top, and Home refreshes
    while (stacks[t].length > 1) stacks[t].pop().el.remove();
    const top = stacks[t][0]; top.el.scrollTo({ top: 0, behavior: 'smooth' }); if (t === 'home') top.screen($('.body', top.el), true);
  }
  tab = t;
  if (!stacks[t].length) push(ROOTS[t]);
  show();
}

// ---------------------------------------------------------------- playing (natively; autoplay always on)
let VS = null;
async function playVideo(v, replace = false) {
  if (!v || !v.id) return;
  if (replace && stacks[tab].length > 1 && $('.watch', stacks[tab][stacks[tab].length - 1].el)) stacks[tab].pop().el.remove();
  push(WatchScreen(v));
  VS = { v, related: [] };
  if (!NATIVE) return toast('Videos play in the app.');
  try {
    const r = await call('vPlay', v);
    if (VS.v.id === v.id) send('playVideo', { video: { id: v.id, title: v.title, channel: v.channel, art: (v.art || '').split('#')[0] }, url: r.url, start: r.start, live: r.live });
  } catch (e) { toast(e.message); }
}
async function playNext() {
  if (!VS || !VS.related.length) return;
  const done = await call('vResume', VS.related.map(v => v.id)).catch(() => ({}));
  const next = VS.related.find(v => !(done[v.id] >= 0.9));
  if (next) playVideo(next, true);
}
window.orbitVideo = e => {
  if (!e) return;
  if (e.id && e.position != null) call('vProgress', e.id, e.position, e.duration).catch(() => {});
  if (e.event === 'ended' || e.event === 'next') playNext();
  if (e.event === 'error') toast(e.message || "This video couldn't play.");
};

// ---------------------------------------------------------------- screens
function HomeScreen(body, force) {
  const draw = h => {
    const feed = [];   // suggestions and new uploads from subscriptions, mixed like one feed
    const a = h ? h.forYou : [], b = h ? h.latest.slice(0, 20) : [];
    const skip = new Set(h ? h.resume.map(v => v.id) : []), add = v => { if (v && !skip.has(v.id)) { skip.add(v.id); feed.push(v); } };
    for (let i = 0; i < Math.max(a.length, b.length); i++) { add(a[i]); add(b[i]); }
    if (!h || (!feed.length && !h.resume.length)) {
      body.innerHTML = `<div class="empty"><h2>Start watching</h2><p>Search for something you like. Videos you watch make this page fill up with suggestions.</p>
        <button class="pill big" data-open-search>Search</button>
        <div class="chips">${['Music', 'Cooking', 'News', 'Gardening', 'Comedy', 'Travel', 'Documentaries', 'Nature'].map(q => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
      return;
    }
    body.innerHTML = `${h.resume.length ? `<h2 class="sh">Continue watching</h2><div class="shelf">${videos(h.resume, (v, r) => `<article class="small" data-video="${r}" data-vid="${esc(v.id)}">${thumb(v)}<h3>${esc(v.title)}</h3></article>`)}</div>` : ''}
      <div class="grid">${videos(feed)}</div>`;
  };
  (async () => {
    const cached = await call('vHomeCached').catch(() => null);
    if (cached && !force) draw(cached); else body.innerHTML = loading();
    try { draw(await call('vHomeRefresh', !!force)); } catch (e) { if (!cached) { body.innerHTML = errBox(e.message); $('[data-retry]', body).onclick = () => HomeScreen(body, true); } }
  })();
}

function SubsScreen(body) {
  load(body, async () => {
    const [subs, h] = await Promise.all([call('subs'), call('vHomeRefresh', false).catch(() => null)]);
    if (!subs.length) { body.innerHTML = '<div class="empty"><h2>No subscriptions yet</h2><p>Tap Subscribe under a video to see that channel\'s new videos here.</p></div>'; return; }
    body.innerHTML = `<div class="chanrow">${subs.map(s => `<button class="ch" data-channel="${esc(s.id)}">${avatar(s.art, s.name, 'big')}<span>${esc(s.name)}</span></button>`).join('')}</div>
      <div class="grid">${videos(h ? h.latest : []) || '<p class="note">No new videos yet.</p>'}</div>`;
  });
}

function HistoryScreen(body) {
  load(body, async () => {
    const list = await call('vHistory');
    body.innerHTML = `<div class="headrow"><h2 class="sh">History</h2>${list.length ? '<button class="pill" data-clear>Clear all</button>' : ''}</div>
      ${videos(list, row) || '<div class="empty"><p>Videos you watch show up here.</p></div>'}`;
    const c = $('[data-clear]', body);
    if (c) c.onclick = async () => { if (await confirmBox('Clear watch history?', 'Clear')) { await call('vClearHistory'); HistoryScreen(body); } };
  });
}

function WatchScreen(v) {
  return body => {
    const top = `<div class="watch"><div class="main"><button class="player" data-replay>${img(v.art)}<span class="play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span></button>`;
    const fill = async () => {
      body.innerHTML = `${top}<h1>${esc(v.title)}</h1></div></div>${loading()}`;
      let w;
      try { w = await call('vWatch', v.id); } catch (e) { body.innerHTML = `${top}<h1>${esc(v.title)}</h1>${errBox(e.message)}</div></div>`; $('[data-retry]', body).onclick = fill; return; }
      if (VS && VS.v.id === v.id) VS.related = w.related;
      const subbed = (await call('subs')).some(s => s.id === w.channelId);
      body.innerHTML = `${top}<h1>${esc(w.title || v.title)}</h1><p class="meta">${esc([w.views, w.ago || w.date].filter(Boolean).join(' · '))}</p>
        ${w.channelId ? `<div class="owner"><button class="who" data-channel="${esc(w.channelId)}">${avatar(w.channelArt, w.channel)}<span><b>${esc(w.channel)}</b><small>${esc(w.subs)}</small></span></button>
          <button class="pill ${subbed ? 'grey' : 'dark'}" data-sub>${subbed ? 'Subscribed' : 'Subscribe'}</button></div>` : ''}
        ${w.description ? `<button class="desc" data-desc>${esc(w.description)}</button>` : ''}</div>
        <aside class="next"><h2 class="sh">Up next</h2>${videos(w.related, row) || '<p class="note">No suggestions.</p>'}</aside></div>`;
      body.onclick = async e => {
        if (e.target.closest('[data-replay]')) return playVideo({ ...v, ...w, art: v.art }, true);
        if (e.target.closest('[data-desc]')) return e.target.closest('[data-desc]').classList.toggle('open');
        const s = e.target.closest('[data-sub]');
        if (s) await toggleSub({ id: w.channelId, name: w.channel, art: w.channelArt }, s);
        return null;
      };
    };
    fill();
  };
}

function ChannelScreen(id) {
  return body => load(body, async () => {
    const [c, subs] = await Promise.all([call('vChannel', id), call('subs')]);
    const subbed = subs.some(s => s.id === id);
    body.innerHTML = `${safeImg(c.banner) ? `<div class="banner" style="background-image:url('${esc(safeImg(c.banner))}')"></div>` : ''}
      <div class="chead">${avatar(c.art, c.name, 'huge')}<div><h1>${esc(c.name)}</h1><p class="meta">${esc([c.handle, c.subs, c.count].filter(Boolean).join(' · '))}</p>
      <button class="pill ${subbed ? 'grey' : 'dark'}" data-sub>${subbed ? 'Subscribed' : 'Subscribe'}</button></div></div>
      <h2 class="sh">Videos</h2><div class="grid">${videos(c.videos) || '<p class="note">No videos.</p>'}</div>`;
    $('[data-sub]', body).onclick = e => toggleSub({ id, name: c.name, art: c.art }, e.currentTarget);
  });
}

function ResultsScreen(q) {
  return body => load(body, async () => {
    const r = await call('vSearch', q);
    body.innerHTML = `${r.channels.slice(0, 2).map(c => `<button class="chit" data-channel="${esc(c.id)}">${avatar(c.art, c.name, 'big')}<span><b>${esc(c.name)}</b><small>${esc(c.subs)}</small></span></button>`).join('')}
      <div class="grid">${videos(r.videos) || '<p class="note">No videos found.</p>'}</div>`;
  });
}

async function toggleSub(ch, btn) {
  const on = (await call('subs')).some(s => s.id === ch.id);
  if (on && !(await confirmBox(`Unsubscribe from ${ch.name}?`, 'Unsubscribe'))) return;
  await call(on ? 'unsubscribe' : 'subscribe', on ? ch.id : ch);
  if (btn) { btn.textContent = on ? 'Subscribe' : 'Subscribed'; btn.className = `pill ${on ? 'dark' : 'grey'}`; }
  call('vHomeRefresh', true).catch(() => {});
}

// ---------------------------------------------------------------- search (full screen, like the YouTube app)
const searchEl = $('#search'), input = $('input', searchEl), slist = $('.slist', searchEl);
let typing = 0;
async function openSearch() {
  searchEl.hidden = false; input.value = ''; setTimeout(() => input.focus(), 50);
  const recent = await call('vSearches').catch(() => []);
  slist.innerHTML = recent.map(q => `<button class="sug" data-q="${esc(q)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><span>${esc(q)}</span></button>`).join('');
}
const closeSearch = () => { searchEl.hidden = true; input.blur(); };
function search(q) {
  q = String(q || '').trim(); if (!q) return;
  closeSearch(); call('addVSearch', q).catch(() => {});
  push(ResultsScreen(q));
}
$('form', searchEl).onsubmit = e => { e.preventDefault(); search(input.value); };
input.oninput = () => {
  clearTimeout(typing);
  const q = input.value.trim(); if (!q) return openSearch();
  typing = setTimeout(async () => {
    const list = await call('vSuggest', q).catch(() => []);
    if (input.value.trim() === q) slist.innerHTML = list.map(x => `<button class="sug" data-q="${esc(x)}"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><span>${esc(x)}</span></button>`).join('');
  }, 180);
};

// ---------------------------------------------------------------- menus
function sheet(title, items, onPick) {
  const el = $('#sheet');
  el.innerHTML = `<div class="card-sheet">${title ? `<p class="stitle">${esc(title)}</p>` : ''}${items.map(([label, key]) => `<button data-key="${esc(key)}">${esc(label)}</button>`).join('')}<button data-key="" class="cancel">Cancel</button></div>`;
  el.hidden = false;
  el.onclick = e => { const b = e.target.closest('[data-key]'); if (!b && e.target !== el) return; el.hidden = true; onPick(b ? b.dataset.key : ''); };
}
const confirmBox = (title, action) => new Promise(res => sheet(title, [[action, 'yes']], k => res(k === 'yes')));
function videoMenu(ref) {
  const v = fromRef(ref); if (!v) return;
  sheet(v.title, [...(v.channelId ? [['Go to channel', 'channel']] : []), ...(v.at ? [['Remove from history', 'forget']] : [])], async k => {
    if (k === 'channel') push(ChannelScreen(v.channelId));
    if (k === 'forget') { await call('vRemoveHistory', v.id); const el = document.querySelector(`[data-video="${ref}"]`); if (el) el.remove(); }
  });
}

// ---------------------------------------------------------------- taps
document.addEventListener('click', e => {
  const t = e.target;
  const m = t.closest('[data-menu]'); if (m) return videoMenu(m.dataset.menu);
  const ch = t.closest('[data-channel]'); if (ch) { closeSearch(); return push(ChannelScreen(ch.dataset.channel)); }
  const q = t.closest('[data-q]'); if (q) return search(q.dataset.q);
  if (t.closest('[data-open-search]')) return openSearch();
  if (t.closest('[data-close-search]')) return closeSearch();
  if (t.closest('[data-back]')) return back();
  const tb = t.closest('[data-tab]'); if (tb) return switchTab(tb.dataset.tab);
  const v = t.closest('[data-video]'); if (v) { const x = fromRef(v.dataset.video); if (x) playVideo(x); }
  return null;
});
// A finger on a video: start fetching its stream now (it's probably about to be tapped).
document.addEventListener('touchstart', e => { const el = e.target.closest && e.target.closest('[data-vid]'); if (el) call('vPrefetch', [el.dataset.vid]).catch(() => {}); }, { passive: true });
// Swipe from the left edge goes back, like iOS.
let touch = null;
document.addEventListener('touchstart', e => { const p = e.touches[0]; touch = { x: p.clientX, y: p.clientY, edge: p.clientX < 24 }; }, { passive: true });
document.addEventListener('touchend', e => { if (!touch) return; const p = e.changedTouches[0]; if (touch.edge && p.clientX - touch.x > 70 && Math.abs(p.clientY - touch.y) < 60) back(); touch = null; }, { passive: true });

switchTab('home');
if (NATIVE) send('ready');
