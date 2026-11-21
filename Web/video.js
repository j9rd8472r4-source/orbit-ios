'use strict';
// The Video tab: YouTube without ads, signed out (guest). Search, channels, subscriptions, watch history with resume.
// Videos play natively in the iPhone app (VideoPlayer.swift: full screen, picture in picture, keeps playing with the screen
// off, lock-screen controls). This page sends `playVideo` and hears back through window.orbitVideo(event).
// Data: phone/local.js (v* calls, subscribe) over phone/yt.js. Uses app.js's helpers (loaded before this file).

const vmeta = v => [v.channel, v.views, v.ago].filter(Boolean).join(' · ');
const vtime = s => (s == null ? '' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : clock(s));
const badge = v => (v.live ? '<span class="vbadge live">LIVE</span>' : v.duration ? `<span class="vbadge">${vtime(v.duration)}</span>` : '');
const bar = v => (v.pos && v.dur ? `<i class="vbar" style="--p:${Math.min(100, Math.round(v.pos / v.dur * 100))}%"></i>` : '');
// The channel's initial under its picture: if the picture can't load (app.js removes it), the initial is still there.
const avatarImg = (u, name) => `<span class="vav">${esc((typeof name === 'string' ? name : '?').trim().charAt(0).toUpperCase())}${safeImg(u) ? `<img src="${esc(safeImg(u))}" alt="" loading="lazy">` : ''}</span>`;
// A big card (feeds, search), a compact row (up next, history) and a small card (continue watching shelf).
const vcard = (v, ref) => `<div class="vcard" role="button" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(v.art)}${badge(v)}${bar(v)}</div>
  <div class="vinfo">${v.channelId ? `<button class="vav-btn" data-go="vchannel" data-arg="${esc(v.channelId)}" aria-label="${esc(v.channel)}">${avatarImg(v.channelArt, v.channel)}</button>` : ''}
  <span class="vtext"><b>${esc(v.title)}</b><small>${esc(vmeta(v))}</small></span><button class="more" data-vmenu="${ref}" aria-label="More">${icon('more')}</button></div></div>`;
const vrow = (v, ref) => `<div class="vrow" role="button" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(v.art)}${badge(v)}${bar(v)}</div>
  <span class="vtext"><b>${esc(v.title)}</b><small>${esc([v.channel, v.views].filter(Boolean).join(' · '))}</small></span><button class="more" data-vmenu="${ref}" aria-label="More">${icon('more')}</button></div>`;
const vsmall = (v, ref) => `<button class="vsmall" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(v.art)}${badge(v)}${bar(v)}</div><span class="ct">${esc(v.title)}</span><span class="cs">${esc(v.channel)}</span></button>`;
// Draws a list and warms the first streams, so the likeliest taps start at once.
function vlist(videos, kind = vcard) {
  if (!videos || !videos.length) return '';
  call('vPrefetch', videos.slice(0, 2).map(v => v.id)).catch(() => {});
  const k = reg(videos);
  return videos.map((v, i) => kind(v, `${k}:${i}`)).join('');
}
const chanCard = c => `<button class="card round vch" data-go="vchannel" data-arg="${esc(c.id)}">${avatarImg(c.art, c.name)}<span class="ct">${esc(c.name)}</span>${c.subs ? `<span class="cs">${esc(c.subs)}</span>` : ''}</button>`;

// ---------------------------------------------------------------- playing (native player; the preview can't play HLS)
let VS = null;   // what's playing: { v, related }
let vAutoOn = true;
call('vSettings').then(s => { vAutoOn = s.autoplay; }).catch(() => {});
async function playVideo(v, { replace = false } = {}) {
  if (!v || !v.id) return;
  if (!replace || !$('.screen:not([hidden]) .watch')) go('watch', v);
  else { const s = stacks[tab]; s.pop().el.remove(); push(WatchScreen(v)); }
  VS = { v, related: [] };
  if (!NATIVE) return toast('Videos play in the iPhone app.');
  try {
    const r = await call('vPlay', v);
    if (VS.v.id === v.id) send('playVideo', { video: { id: v.id, title: v.title, channel: v.channel, art: (v.art || '').split('#')[0] }, url: r.url, start: r.start, live: r.live });
  } catch (e) { toast(e.message); }
}
// Up next: the first suggestion you haven't finished.
async function playNextVideo() {
  if (!VS) return;
  const resume = await call('vResume', VS.related.map(v => v.id)).catch(() => ({}));
  const next = VS.related.find(v => !(resume[v.id] >= 0.9));
  if (next) playVideo(next, { replace: true });
}
// From the app: progress | ended | next | closed | error
window.orbitVideo = e => {
  if (!e) return;
  if (e.id && e.position != null) call('vProgress', e.id, e.position, e.duration).catch(() => {});
  if (e.event === 'ended' && vAutoOn) playNextVideo();
  if (e.event === 'next') playNextVideo();
  if (e.event === 'closed') { refreshBars(); if (videoHomeRedraw) videoHomeRedraw(); }
  if (e.event === 'error') toast(e.message || "This video couldn't play.");
};
// Progress bars on what's on screen, after watching.
async function refreshBars() {
  const els = [...document.querySelectorAll('[data-vid]')], ids = [...new Set(els.map(el => el.dataset.vid))];
  if (!ids.length) return;
  const r = await call('vResume', ids).catch(() => ({}));
  els.forEach(el => { const p = r[el.dataset.vid], th = $('.vthumb', el); if (p == null || !th) return; let b = $('.vbar', th); if (!b) { b = document.createElement('i'); b.className = 'vbar'; th.append(b); } b.style.setProperty('--p', `${Math.round(p * 100)}%`); });
}

// ---------------------------------------------------------------- screens
function VideoScreen(body) {
  const header = window.VIDEO_ONLY
    ? `<div class="vtop"><b>Signal</b><span class="head-btns"><button data-go="vnotifications" aria-label="Notifications">${icon('bell')}</button><button data-vsearch aria-label="Search">${icon('search')}</button><button data-tab="vyou" aria-label="You">${icon('person')}</button></span></div>`
    : `<div class="head"><div><small class="kicker">No ads · PiP · background</small><h1 class="big">Video</h1></div>
      <div class="head-btns"><button class="icon-btn" data-go="vhistory" aria-label="History">${icon('clock')}</button><button class="icon-btn" data-vrefresh aria-label="Refresh">${icon('refresh')}</button></div></div>`;
  body.innerHTML = `${header}
    <form class="searchbox" autocomplete="off" ${window.VIDEO_ONLY ? 'hidden' : ''}>${icon('search')}<input type="search" placeholder="Search YouTube" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"></form>
    <div class="sugg chips wrap"></div>
    ${window.VIDEO_ONLY ? `<div class="vtopics chips">${['All', 'Music', 'Live', 'Gaming', 'Podcasts', 'Latest'].map((f, i) => `<button class="chip ${i ? '' : 'on'}" data-vfilter="${f}">${f}</button>`).join('')}</div>` : ''}
    <div class="vfeed"></div>`;
  const input = $('input', body), sugg = $('.sugg', body), out = $('.vfeed', body);
  let typing = 0, homeFilter = 'All', lastHome = null, lastSearches = [];
  const search = q => { q = q.trim(); if (!q) return; input.value = ''; sugg.innerHTML = ''; input.blur(); call('addVSearch', q).catch(() => {}); go('vresults', q); };
  $('form', body).onsubmit = e => { e.preventDefault(); search(input.value); };
  input.oninput = () => {
    clearTimeout(typing);
    const q = input.value.trim();
    if (!q) { sugg.innerHTML = ''; return; }
    typing = setTimeout(async () => {
      const list = await call('vSuggest', q).catch(() => []);
      if (input.value.trim() === q) sugg.innerHTML = list.map(x => `<button class="chip sg" data-q="${esc(x)}">${icon('search')}${esc(x)}</button>`).join('');
    }, 200);
  };
  body.addEventListener('click', e => {
    if (e.target.closest('[data-vsearch]')) { $('form', body).hidden = false; input.focus(); return; }
    const x = e.target.closest('[data-xq]'); if (x) { call('removeVSearch', x.dataset.xq).catch(() => {}); x.closest('.rc').remove(); return; }
    const q = e.target.closest('[data-q]'); if (q) search(q.dataset.q);
    const filter = e.target.closest('[data-vfilter]');
    if (filter) { homeFilter = filter.dataset.vfilter; body.querySelectorAll('[data-vfilter]').forEach(b => b.classList.toggle('on', b === filter)); draw(lastHome, lastSearches); }
    if (e.target.closest('[data-vrefresh]')) refresh(true);
  });
  const draw = (h, searches) => {
    lastHome = h; lastSearches = searches;
    if (window.VIDEO_ONLY) {
      const resume = h?.resume || [], latest = h?.latest || [], suggested = h?.forYou || [], shorts = h?.shorts || [];
      const all = [...new Map([...suggested, ...latest].map(v => [v.id, v])).values()];
      const pattern = homeFilter === 'Music' ? /music|song|album|official/i : homeFilter === 'Gaming' ? /game|gaming|playthrough|stream/i : /podcast|interview|episode/i;
      const videos = homeFilter === 'Latest' ? latest : homeFilter === 'All' ? all :
        all.filter(v => homeFilter === 'Live' ? v.live : pattern.test(`${v.title} ${v.channel}`));
      const rail = shorts.length && homeFilter === 'All' ? `<section class="vshorts-rail"><div class="vshorts-head"><b>${icon('video')} Shorts</b><button data-tab="vshorts">See all ${icon('back')}</button></div><div class="vshorts-scroll">${vlist(shorts.slice(0, 12), (v, ref) => `<button class="vshort-tile" data-video="${ref}" data-vid="${esc(v.id)}">${img(v.art)}<span>${esc(v.title)}</span></button>`)}</div></section>` : '';
      out.innerHTML = `${homeFilter === 'All' && resume.length ? shelf('Continue watching', vlist(resume, vsmall)) : ''}
        ${vlist(videos.slice(0, 2))}${rail}${vlist(videos.slice(2))}
        ${!videos.length && !rail ? `<div class="vempty"><b>${homeFilter === 'All' ? 'Find something to watch' : `No ${esc(homeFilter)} videos yet`}</b><p class="hint">${homeFilter === 'All' ? 'Search or watch a video to start your feed.' : 'Try another category.'}</p><div class="chips wrap">${['Music videos', 'Podcasts', 'Gaming', 'News'].map(q => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>` : ''}`;
      return;
    }
    const empty = !h || (!h.resume.length && !h.latest.length && !h.forYou.length);
    out.innerHTML = `${searches.length ? `<div class="chips">${searches.map(q => `<span class="chip rc"><button data-q="${esc(q)}">${icon('clock')}${esc(q)}</button><button class="rx" data-xq="${esc(q)}" aria-label="Remove ${esc(q)}">×</button></span>`).join('')}</div>` : ''}
      ${empty ? `<div class="vempty"><b>Your feed builds itself</b><p class="hint">Search for something, subscribe to channels you like, and watch a few videos. New uploads and suggestions show up here.</p>
        <div class="chips wrap">${['Music videos', 'Live music', 'Podcasts', 'Gaming', 'Science', 'Tech reviews', 'Comedy', 'News'].map(q => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>` : ''}
      ${h && h.resume.length ? shelf('Continue watching', vlist(h.resume, vsmall)) : ''}
      ${h && h.subs.length ? shelf('Subscriptions', h.subs.map(chanCard).join('')) : ''}
      ${h && h.latest.length ? `<h2 class="sh">Latest from subscriptions</h2>${vlist(h.latest.slice(0, 20))}` : ''}
      ${h && h.forYou.length ? `<h2 class="sh">For you</h2>${vlist(h.forYou)}` : ''}`;
  };
  const refresh = async force => {
    const searches = await call('vSearches').catch(() => []);
    const cached = await call('vHomeCached').catch(() => null);
    if (cached) draw(cached, searches); else out.innerHTML = skeleton();
    try { draw(await call('vHomeRefresh', !!force), searches); } catch (e) { if (!cached) { out.innerHTML = errBox(e.message); $('[data-retry]', out).onclick = () => refresh(true); } }
  };
  refresh(false);
  videoHomeRedraw = () => refresh(false);
}
let videoHomeRedraw = null;

// Signal's account-backed navigation. Guest playback and local resume points remain available.
function VSubsScreen(body) {
  const draw = () => load(body, async () => {
    const acct = await call('vAccount');
    if (!acct) { body.innerHTML = '<div class="vtop"><b>Subscriptions</b></div><p class="hint">Sign in from You to see your YouTube subscriptions.</p>'; return; }
    const [channels, feed] = await Promise.all([call('subs').catch(() => []), call('vSignedPage', 'FEsubscriptions').catch(() => ({ videos: [] }))]);
    body.innerHTML = `<div class="vtop"><b>Subscriptions</b><button data-vrefresh aria-label="Refresh">${icon('refresh')}</button></div>
      ${channels.length ? `<div class="row-scroll">${channels.map(chanCard).join('')}</div>` : ''}
      ${vlist(feed.videos) || '<p class="hint">No recent uploads found.</p>'}`;
    $('[data-vrefresh]', body).onclick = draw;
  });
  draw();
}

function VShortsScreen(body) {
  const draw = () => load(body, async () => {
    const acct = await call('vAccount');
    const page = acct ? await call('vSignedPage', 'FEshorts').catch(() => ({ shorts: [] })) : null;
    body.innerHTML = `<div class="vtop"><b>Shorts</b><button data-vrefresh aria-label="Refresh">${icon('refresh')}</button></div>
      ${page ? vlist(page.shorts.slice(0, 30), (v, ref) => `<div class="vshort">${vcard(v, ref)}</div>`) || '<p class="hint">No Shorts available right now. Try refreshing.</p>' : '<p class="hint">Sign in to see Shorts.</p>'}`;
    $('[data-vrefresh]', body).onclick = draw;
  });
  draw();
}

function VSignedListScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const title = id === 'VLWL' ? 'Watch later' : id === 'VLLL' ? 'Liked videos' : id === 'FEnotifications' ? 'Notifications' : 'Playlist';
    setTitle(title);
    const page = await call('vSignedPage', id);
    body.innerHTML = `<h1 class="big">${esc(title)}</h1>${vlist(page.videos) || '<p class="hint">Nothing here yet.</p>'}`;
  });
}

function VYouScreen(body) {
  const draw = () => load(body, async () => {
    const acct = await call('vAccount');
    const playlists = acct ? (await call('vSignedPage', 'FEplaylist_aggregation').catch(() => ({ playlists: [] }))).playlists : [];
    body.innerHTML = `<div class="vtop"><b>You</b><button data-vsearch aria-label="Search">${icon('search')}</button></div>
      <div class="vsection"><h2>${esc(acct ? acct.name : 'Your account')}</h2><button class="btn" data-vaccount>${acct ? 'Account / Sign out' : 'Sign in to YouTube'}</button></div>
      <div class="vsection"><h2>History</h2></div><button class="vlink" data-go="vhistory">${icon('clock')}<span>Watch history</span>${icon('back')}</button>
      ${acct ? `<button class="vlink" data-go="vnotifications">${icon('clock')}<span>Notifications</span>${icon('back')}</button>` : ''}
      ${acct ? `<div class="vsection"><h2>Playlists</h2></div><button class="vlink" data-go="vplaylist" data-arg="VLWL">${icon('clock')}<span>Watch later</span>${icon('back')}</button>
        <button class="vlink" data-go="vplaylist" data-arg="VLLL">${icon('heart')}<span>Liked videos</span>${icon('back')}</button>
        ${playlists.map(p => `<button class="vlink" data-go="vplaylist" data-arg="${esc(p.id)}">${icon('video')}<span>${esc(p.title)}</span>${icon('back')}</button>`).join('')}` : '<p class="hint">Sign in to see your YouTube playlists and subscriptions.</p>'}`;
    $('[data-vaccount]', body).onclick = () => send('googleSignIn');
    $('[data-vsearch]', body).onclick = () => { switchTab('video'); const form = $('.searchbox', stacks.video[0].el); if (form) { form.hidden = false; $('input', form).focus(); } };
  });
  draw();
}

window.signalAccountChanged = () => {
  for (const key of ['video', 'vshorts', 'vsubs', 'vyou']) {
    for (const s of stacks[key]) s.el.remove();
    stacks[key] = [];
  }
  switchTab(tab);
};

window.signalCreate = () => sheet('<div class="sheet-title">Create</div>', [
  ['Upload video', 'upload'], ['Create a Short', 'short'], ['Go live', 'live']],
  act => { if (act) send('open', { url: act === 'live' ? 'https://www.youtube.com/live_dashboard' : 'https://www.youtube.com/upload' }); });

function VResultsScreen(q) {
  return (body, setTitle) => load(body, async () => {
    setTitle(q);
    const r = await call('vSearch', q);
    body.innerHTML = `<h1 class="title left vq">${esc(q)}</h1>
      ${r.channels.length ? `<div class="vchan-hits">${r.channels.map(c => `<button class="vchan-hit" data-go="vchannel" data-arg="${esc(c.id)}">${avatarImg(c.art, c.name)}<span><b>${esc(c.name)}</b><small>${esc(c.subs)}</small></span>${icon('back')}</button>`).join('')}</div>` : ''}
      ${vlist(r.videos) || '<p class="hint">No videos found.</p>'}`;
  });
}

function WatchScreen(v) {
  return (body, setTitle) => {
    setTitle(v.channel || '');
    const top = `<div class="watch"><button class="vhero" data-vreplay>${img(v.art)}<span class="vplay">${icon('play')}</span></button>`;
    // What the tapped card already knows shows at once; the rest fills in.
    const first = `${top}<h1 class="vtitle">${esc(v.title)}</h1><p class="vsub">${esc([v.views, v.ago].filter(Boolean).join(' · '))}</p></div>`;
    const fill = async () => {
      body.innerHTML = first + skeleton();
      let w;
      try { w = await call('vWatch', v.id); } catch (e) { body.innerHTML = first + errBox(e.message); $('[data-retry]', body).onclick = fill; return; }
      if (VS && VS.v.id === v.id) VS.related = w.related;
      const subbed = (await call('subs').catch(() => [])).some(s => s.id === w.channelId);
      body.innerHTML = `${top}<h1 class="vtitle">${esc(w.title || v.title)}</h1><p class="vsub">${esc([w.views, w.ago || w.date].filter(Boolean).join(' · '))}</p>
        ${w.channelId ? `<div class="vowner"><button class="vowner-main" data-go="vchannel" data-arg="${esc(w.channelId)}">${avatarImg(w.channelArt, w.channel)}<span><b>${esc(w.channel)}</b><small>${esc(w.subs)}</small></span></button>
          <button class="btn ${subbed ? '' : 'primary'}" data-vsub>${subbed ? 'Subscribed' : 'Subscribe'}</button></div>` : ''}
        ${w.description ? `<button class="vdesc" data-vdesc>${esc(w.description)}</button>` : ''}
        <div class="vnext-head"><h2 class="sh">Up next</h2><button class="chip ${vAutoOn ? 'on' : ''}" data-vauto>Autoplay ${vAutoOn ? 'on' : 'off'}</button></div>
        ${vlist(w.related, vrow) || '<p class="hint">Nothing suggested.</p>'}</div>`;
      tintEl(body, w.channelArt);
      body.onclick = async e => {
        if (e.target.closest('[data-vreplay]')) return playVideo({ ...v, ...w, art: v.art }, { replace: true });
        if (e.target.closest('[data-vdesc]')) return e.target.closest('[data-vdesc]').classList.toggle('open');
        if (e.target.closest('[data-vauto]')) { vAutoOn = await call('setVAutoplay', !vAutoOn); const b = e.target.closest('[data-vauto]'); b.classList.toggle('on', vAutoOn); b.textContent = `Autoplay ${vAutoOn ? 'on' : 'off'}`; return null; }
        const s = e.target.closest('[data-vsub]');
        if (s) { await toggleSub({ id: w.channelId, name: w.channel, art: w.channelArt }, s); }
        return null;
      };
    };
    fill();
  };
}

async function toggleSub(ch, btn) {
  const on = (await call('subs')).some(s => s.id === ch.id);
  if (on && !(await confirmBox(`Unsubscribe from ${ch.name}?`, 'Their new videos stop showing in your feed.', 'Unsubscribe'))) return;
  await call(on ? 'unsubscribe' : 'subscribe', on ? ch.id : ch);
  if (btn) { btn.textContent = on ? 'Subscribe' : 'Subscribed'; btn.classList.toggle('primary', on); }
  toast(on ? `Unsubscribed from ${ch.name}` : `Subscribed to ${ch.name}`);
  call('vHomeRefresh', true).then(() => videoHomeRedraw && videoHomeRedraw()).catch(() => {});
}

function VChannelScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const [c, subs] = await Promise.all([call('vChannel', id), call('subs').catch(() => [])]);
    setTitle(c.name);
    const subbed = subs.some(s => s.id === id);
    body.innerHTML = `<div class="vchan-top">${safeImg(c.banner) ? `<div class="vbanner" style="background-image:url('${esc(safeImg(c.banner))}')"></div>` : '<div class="vbanner none"></div>'}
        ${avatarImg(c.art, c.name)}<h1 class="title">${esc(c.name)}</h1><p class="hint">${esc([c.handle, c.subs, c.count].filter(Boolean).join(' · '))}</p>
        <div class="actions"><button class="btn ${subbed ? '' : 'primary'}" data-vsub>${subbed ? 'Subscribed' : 'Subscribe'}</button></div></div>
      <h2 class="sh">Videos</h2>${vlist(c.videos) || '<p class="hint">No videos.</p>'}`;
    $('[data-vsub]', body).onclick = e => toggleSub({ id, name: c.name, art: c.art }, e.currentTarget);
  }, 'hero');
}

function VHistoryScreen(body, setTitle) {
  setTitle('History');
  const draw = () => load(body, async () => {
    const [list, acct] = await Promise.all([call('vHistory'), call('vAccount')]);
    body.innerHTML = `<div class="head"><h1 class="big">History</h1>${list.length && !acct ? `<button class="btn" data-vclear>Clear</button>` : ''}</div>
      ${vlist(list, vrow) || '<p class="hint">Videos you watch show up here, and pick up where you left off.</p>'}`;
    const b = $('[data-vclear]', body);
    if (b) b.onclick = async () => { if (await confirmBox('Clear watch history?', 'Resume points and For you suggestions start over.', 'Clear')) { await call('vClearHistory'); draw(); call('vHomeRefresh', true).catch(() => {}); } };
  });
  draw();
}

function videoMenu(ref) {
  const r = fromRef(ref); if (!r || !r.track) return;
  const v = r.track;
  const items = [...(v.channelId ? [['Go to channel', 'channel']] : []), ['Open in YouTube', 'yt'], ...(v.pos != null || v.at ? [['Remove from history', 'forget', 'danger']] : [])];
  sheet(`<div class="sheet-head">${img(v.art)}<span><b>${esc(v.title)}</b><small>${esc(v.channel)}</small></span></div>`, items, async act => {
    if (act === 'channel') go('vchannel', v.channelId);
    if (act === 'yt') send('open', { url: `https://www.youtube.com/watch?v=${v.id}` });
    if (act === 'forget') { await call('vRemoveHistory', v.id); const el = document.querySelector(`[data-video="${ref}"]`); if (el) el.remove(); call('vHomeRefresh', true).catch(() => {}); }
  });
}

// ---------------------------------------------------------------- taps
document.addEventListener('click', e => {
  if (e.target.closest('[data-go], [data-vmenu]')) { const m = e.target.closest('[data-vmenu]'); if (m) { e.stopPropagation(); videoMenu(m.dataset.vmenu); } return; }
  const el = e.target.closest('[data-video]'); if (!el) return;
  const r = fromRef(el.dataset.video); if (r && r.track) playVideo(r.track);
});
// A finger on a video: start fetching its stream now (it's probably about to be tapped).
document.addEventListener('touchstart', e => { const el = e.target.closest && e.target.closest('[data-vid]'); if (el) call('vPrefetch', [el.dataset.vid]).catch(() => {}); }, { passive: true });
