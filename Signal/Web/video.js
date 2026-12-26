'use strict';
// The Video tab: YouTube without ads, signed out (guest). Search, channels, subscriptions, watch history with resume.
// Videos play natively in the iPhone app (VideoPlayer.swift: full screen, picture in picture, keeps playing with the screen
// off, lock-screen controls). This page sends `playVideo` and hears back through window.orbitVideo(event).
// Data: phone/local.js (v* calls, subscribe) over phone/yt.js. Uses app.js's helpers (loaded before this file).

const vmeta = v => [v.channel, v.views, v.ago].filter(Boolean).join(' · ');
// Original titles, always: YouTube translates titles into the app's language, so every title is drawn marked with its
// video (data-vt) and swapped for the creator's own wording (local.js vTitles: looked up once per video, kept).
const ORIG = new Map();   // id -> original title
// Saved on this phone (Signal 2.20): every Save button of a saved video is filled in and coloured, wherever it's drawn.
const SAVED = new Set();
if (window.VIDEO_ONLY) call('vSaved').then(list => { (list || []).forEach(v => SAVED.add(v.id)); markSaved(); }).catch(() => {});
function markSaved(root = document) {
  root.querySelectorAll('[data-vaction="save"][data-vref]').forEach(b => {
    const v = fromRef(b.dataset.vref)?.track;
    if (v) b.classList.toggle('on', SAVED.has(v.id));
  });
  // 2.42: a liked video's thumbs-up is filled on every card too (the like you gave in Signal, kept in WSTATE)
  root.querySelectorAll('.vsignal-card [data-vaction="rate"][data-vref]').forEach(b => {
    const v = fromRef(b.dataset.vref)?.track;
    if (v) b.classList.toggle('on', (WSTATE.get(v.id) || {}).likeStatus === 'LIKE');
  });
}
function showSaved(id, on) {
  if (on) SAVED.add(id); else SAVED.delete(id);
  markSaved();
}
const vtitle = v => `<span data-vt="${esc(v.id)}">${esc(ORIG.get(v.id) || v.title)}</span>`;
// 3.0 (Nozza): no original-title lookups any more (they were about a sixth of all YouTube requests). Cards show the title
// YouTube gives; titles already kept on the phone from earlier versions are still used.
let vtTimer = 0;
function watchTitles(root = document) {
  for (const e of root.querySelectorAll('[data-vt]:not([data-vt-done])')) {
    e.setAttribute('data-vt-done', '');
    const t = ORIG.get(e.dataset.vt);
    if (t && e.textContent !== t) e.textContent = t;
  }
}
// Only what was added is looked at (it used to be the whole page, every time anything on it changed).
const addedNodes = new Set();
new MutationObserver(changes => {
  for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1 && n.firstElementChild) addedNodes.add(n);
  if (!addedNodes.size || vtTimer) return;
  vtTimer = setTimeout(() => {
    vtTimer = 0;
    const roots = [...addedNodes].filter(n => n.isConnected);
    addedNodes.clear();
    for (const root of roots) { if (roots.some(r => r !== root && r.contains(root))) continue; watchTitles(root); markLoaded(root); markSaved(root); }
  }, 120);
}).observe(document.documentElement, { childList: true, subtree: true });
// A long list in parts: the first screenful at once, the rest over the next frames, so opening one never freezes.
// htmlOf(i) gives one row. finishParts puts in whatever is still missing.
function drawInParts(el, count, htmlOf, first = 10, step = 8) {
  const part = (from, to) => { let html = ''; for (let i = from; i < Math.min(to, count); i++) html += htmlOf(i); return html; };
  el.innerHTML = part(0, first);
  let at = Math.min(first, count);
  const mine = el.signalParts = () => { if (at < count) el.insertAdjacentHTML('beforeend', part(at, count)); at = count; };
  const next = () => {
    if (at >= count || el.signalParts !== mine) return;
    el.insertAdjacentHTML('beforeend', part(at, at + step)); at += step;
    requestAnimationFrame(next);
  };
  if (at < count) requestAnimationFrame(next);
}
const finishParts = el => { if (el && el.signalParts) el.signalParts(); };
// A list of videos drawn that way.
function listInParts(el, videos, kind = vcard, first = 10) {
  const k = reg(videos), own = vrowOwn;
  drawInParts(el, videos.length, i => { const was = vrowOwn; vrowOwn = own; const html = kind(videos[i], `${k}:${i}`, i); vrowOwn = was; return html; }, first);
}
// A card fades in once: not again each time its page is shown.
document.addEventListener('animationend', e => { if (e.animationName === 'vfadein' || e.animationName === 'vsoften') e.target.signalIn = true, e.target.classList.add('fi'); }, true);

// Loading, hidden like YouTube does (placeholder until the redesign): pictures fade in over a softly pulsing box once
// they've loaded, and at launch a wordmark with a red line covers the first load until Home has videos (6 s at most).
const fadeSel = '.vthumb img, .vshort-tile img, .ch-post-img img, .vshort-poster img';
const loaded = img => { img.classList.add('in'); const box = img.parentElement; if (box) box.classList.add('loaded'); };
document.addEventListener('load', e => {
  if (e.target.tagName === 'IMG' && e.target.naturalWidth) pictureSeen(e.target.getAttribute('src'));
  if (e.target.tagName === 'IMG' && e.target.matches(fadeSel) && e.target.complete && e.target.naturalWidth) loaded(e.target);
}, true);
function markLoaded(root = document) { root.querySelectorAll(fadeSel).forEach(img => { if (!img.classList.contains('in') && img.complete && img.naturalWidth) loaded(img); }); }
let splashFinished = Promise.resolve();
let finishSplashTimeline = () => {};
function splashDone() {
  finishSplashTimeline();
  const el = $('#vsplash');
  if (!el || el.classList.contains('out')) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 400);
}
// Startup, 2.36 "Shoot from Black" (Nozza's pick; signal-loader.svg, full screen): pure black, the stars fade in, white
// flares shoot up the four header streaks across the bottom-right corner, the striped S draws and its waves pop, then it
// fades (one 3.2 s run). Its first frame must be blank: the picture is inserted only now and stays hidden until it has
// loaded, so its animation is shown from t=0, never partway through. 3.1 s on its own clock, then Home; it never waits on
// loading. Reduce Motion shows the still mark briefly. It makes no sound (other apps keep playing).
// (2.25-2.35: "Concentric", the Track Beacon S drawing itself.)
if (window.VIDEO_ONLY && !window.signalReloaded) {   // 2.22: not when iOS had stopped the page and the app put it back
  splashFinished = new Promise(resolve => { finishSplashTimeline = resolve; });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const addSplash = () => {
    if ($('#vsplash')) return;
    document.body.insertAdjacentHTML('beforeend', `<div id="vsplash" class="track" aria-hidden="true"><img class="track-draw" alt="" draggable="false"></div>`);
    const pic = $('#vsplash .track-draw');
    let shown = false;
    const show = () => { if (shown) return; shown = true; pic.classList.add('on'); setTimeout(splashDone, still ? 700 : 3100); };
    pic.addEventListener('load', show, { once: true });
    pic.addEventListener('error', () => splashDone(), { once: true });
    pic.src = 'signal-loader.svg';
    setTimeout(() => { if (!shown) splashDone(); }, 4000);   // never stuck on black
  };
  if (document.body) addSplash(); else document.addEventListener('DOMContentLoaded', addSplash, { once: true });
}
// Signal 2.22: no text selection, loupe or callout anywhere but the fields you type in (iOS still began a selection on the
// comments when pressed as the panel opened). Anything that starts one elsewhere is stopped, and a stray one is cleared.
if (window.VIDEO_ONLY) {
  const typing = t => !!(t && t.closest && t.closest('input, textarea, [contenteditable="true"]'));
  document.addEventListener('selectstart', e => { if (!typing(e.target)) e.preventDefault(); }, true);
  document.addEventListener('contextmenu', e => { if (!typing(e.target)) e.preventDefault(); }, true);
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed && !typing(document.activeElement)) sel.removeAllRanges();
  });
}
// Counts as YouTube writes them: 9.7K, 1.2M.
const compact = n => (n == null ? '' : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n));
const vtime = s => (s == null ? '' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : clock(s));
// 2.25: also the ones YouTube refused as members-only when opened (local.js vMembersKnown), wherever the card came from
const membersKnown = new Set();
if (window.VIDEO_ONLY) call('vMembersKnown').then(l => markMembers(l || [])).catch(() => {});
// Experimental 0.6 (Nozza: the mark must always be there before you tap). Three ways to know: YouTube's badge on this card;
// the badge seen on any other list, ever (local.js keeps them); and, for a card that came with neither a badge nor a view
// count (a members-only video never has one), the channel's own members-only list, asked quietly after the cards are up.
const membersMark = () => `<span class="vmembers">${icon('star')}Members only</span>`;
const membersClear = new Set(), membersDoubt = new Map(), membersNew = new Set();
let membersTimer = 0;
const isMembers = v => !!(v && (v.members || membersKnown.has(v.id)));
const inDoubt = v => !!v && !isMembers(v) && !v.views && !!v.ago && !v.live && !v.soon && !v.short && !membersClear.has(v.id);
// HARD RULE (Nozza, 2026-12-26): nothing may start one of these by itself: not Up next, not a queue, not YouTube's app.
const neverAutoplay = v => !v || isMembers(v) || inDoubt(v) || !!v.soon;
function markMembers(ids) {
  for (const id of ids) {
    membersKnown.add(id); membersDoubt.delete(id);
    document.querySelectorAll(`[data-vid="${CSS.escape(id)}"] .vthumb`).forEach(t => { if (!$('.vmembers', t)) t.insertAdjacentHTML('beforeend', membersMark()); });
  }
}
function noteMembers(v) {
  if (!window.VIDEO_ONLY) return;
  if (v.members && !membersKnown.has(v.id)) { membersKnown.add(v.id); membersNew.add(v.id); }
  else if (inDoubt(v) && v.channelId && !membersDoubt.has(v.id)) membersDoubt.set(v.id, { id: v.id, channelId: v.channelId, asked: false });
  else return;
  if (!membersTimer) membersTimer = setTimeout(async () => {
    membersTimer = 0;
    if (membersNew.size) { const ids = [...membersNew]; membersNew.clear(); markMembers(ids); call('vMembersLearn', ids).catch(() => {}); }
    const ask = [...membersDoubt.values()].filter(x => !x.asked);
    if (!ask.length) return;
    ask.forEach(x => { x.asked = true; });
    await pendingVideoPlay;   // a video that's starting goes first
    const r = await call('vMembersCheck', ask).catch(() => null);
    if (!r) return;
    markMembers(r.members);
    r.clear.forEach(id => { membersClear.add(id); membersDoubt.delete(id); });
  }, 350);
}
const badge = v => (noteMembers(v), isMembers(v) ? membersMark() : '')
  + (v.soon ? `<span class="vsoon">${icon('clock')}${esc(v.soon)}</span>` : v.live ? '<span class="vbadge live">LIVE</span>' : v.duration ? `<span class="vbadge">${vtime(v.duration)}</span>` : '');
const bar = v => (v.pos && v.dur ? `<i class="vbar" style="--p:${Math.min(100, Math.round(v.pos / v.dur * 100))}%"></i>` : '');
// The channel's initial under its picture: if the picture can't load (app.js removes it), the initial is still there.
const avatarImg = (u, name) => `<span class="vav">${esc((typeof name === 'string' ? name : '?').trim().charAt(0).toUpperCase())}${safeImg(u) ? `<img src="${esc(safeImg(u))}" alt="" loading="${seenPictures.has(safeImg(u)) ? 'eager" decoding="sync' : 'lazy'}">` : ''}</span>`;
const videoArt = v => window.VIDEO_ONLY ? window.OrbitYT.upgradeVideoThumbnail(v.id, v.art) : v.art;
// Like YouTube's feed: "422K views" -> "422K", "7 years ago" -> "7 yr ago" (short enough to sit beside the avatar).
const shortViews = s => String(s || '').replace(/^([\d.,]+\s*[KMB]?)\s*views?$/i, '$1');
// 2.41 (Nozza): compact, so views and age always fit one line: 15m ago, 2h ago, 13d ago, 3w ago, 5mo ago, 1y ago
const shortAgo = s => String(s || '').replace(/(\d+)\s*(years?|yrs?|y)\b/i, '$1y').replace(/(\d+)\s*(months?|mo)\b/i, '$1mo').replace(/(\d+)\s*(weeks?|wks?|w)\b/i, '$1w')
  .replace(/(\d+)\s*(days?|d)\b/i, '$1d').replace(/(\d+)\s*(hours?|hrs?|h)\b/i, '$1h').replace(/(\d+)\s*(minutes?|mins?|m)\b/i, '$1m').replace(/(\d+)\s*(seconds?|secs?|s)\b/i, '$1s');
const cardStats = v => {
  const parts = [v.views && `▷ ${shortViews(v.views)}`, v.ago && shortAgo(v.ago)].filter(Boolean);
  return parts.length ? `<small>${parts.map(p => `<i>${esc(p)}</i>`).join('')}</small>` : '';
};
// A big card (feeds, search), a compact row (up next, history) and a small card (continue watching shelf).
const vcard = (v, ref, index) => window.VIDEO_ONLY ? `<article class="vcard vsignal-card" role="button" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(videoArt(v), '', index === 0)}${badge(v)}${bar(v)}</div>
  <div class="vsignal-card-info"><b>${vtitle(v)}</b><div class="vsignal-byline">${v.channelId ? `<button data-go="vchannel" data-arg="${esc(v.channelId)}" aria-label="Open ${esc(v.channel)}">${avatarImg(v.channelArt, v.channel)}</button>` : avatarImg(v.channelArt, v.channel)}<span class="vsignal-by"><span>${esc(v.channel || '')}</span>${cardStats(v)}</span><div class="vsignal-card-actions">${vActions(ref, true)}</div></div></div></article>` : `<div class="vcard" role="button" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(v.art)}${badge(v)}${bar(v)}</div>
  <div class="vinfo">${v.channelId ? `<button class="vav-btn" data-go="vchannel" data-arg="${esc(v.channelId)}" aria-label="${esc(v.channel)}">${avatarImg(v.channelArt, v.channel)}</button>` : ''}
  <span class="vtext"><b>${vtitle(v)}</b><small>${esc(vmeta(v))}</small></span><button class="more" data-vmenu="${ref}" aria-label="More">${icon('more')}</button></div></div>`;
let vrowOwn = false;   // on a channel's own page the rows leave out its name, like YouTube
const vrow = (v, ref) => `<div class="vrow" role="button" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(videoArt(v))}${badge(v)}${bar(v)}</div>
  <span class="vtext"><b>${vtitle(v)}</b>${v.channel && !vrowOwn ? `<small>${esc(v.channel)}</small>` : ''}<small>${esc([v.views, v.ago].filter(Boolean).join(' · '))}</small></span><button class="more" data-vmenu="${ref}" aria-label="More">${icon('more')}</button></div>`;
const vsmall = (v, ref) => `<button class="vsmall" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(videoArt(v))}${badge(v)}${bar(v)}</div><span class="ct">${vtitle(v)}</span><span class="cs">${esc(v.channel)}</span></button>`;
// 3.19: a Super Thanks comment, like YouTube's: the bought amount on a pill in the tier's colour, under the name
const RGBA = /^rgba\(\d{1,3},\d{1,3},\d{1,3},[01](?:\.\d+)?\)$/;
const thanksChip = t => t && t.amount ? `<span class="vc-thanks" style="${RGBA.test(t.bg || '') ? `background:${t.bg};` : ''}${RGBA.test(t.fg || '') ? `color:${t.fg};` : ''}">${icon('heart')}<b>${esc(t.amount)}</b></span>` : '';
// Draws a list and warms the first streams, so the likeliest taps start at once.
function vlist(videos, kind = vcard, warmStreams = true) {
  if (!videos || !videos.length) return '';
  const k = reg(videos);
  return videos.map((v, i) => kind(v, `${k}:${i}`, i)).join('');
}
const chanCard = (c, dot) => `<button class="card round vch" data-go="vchannel" data-arg="${esc(c.id)}" data-chdot="${esc(c.id)}">${avatarImg(c.art, c.name)}${dot === true ? '<i class="chdot" aria-label="New videos"></i>' : ''}<span class="ct">${esc(c.name)}</span>${c.subs ? `<span class="cs">${esc(c.subs)}</span>` : ''}</button>`;
const vActions = (ref, compact = false) => (compact ? [['thumbup', 'Like on YouTube', 'rate'], ['comment', 'Comments', 'comments'], ['bookmark', 'Save on this phone', 'save'], ['more', 'More', 'more']] :
  [['thumbup', 'Like on YouTube', 'rate'], ['thumbdown', 'Dislike on YouTube', 'dislike'], ['share', 'Share', 'share'], ['bookmark', 'Save on this phone', 'save'], ['comment', 'Comments', 'comments'], ['more', 'More', 'more']])
  .map(([glyph, label, act]) => `<button data-vaction="${act}" data-vref="${esc(ref)}" aria-label="${label}">${icon(glyph)}${compact ? '' : `<span>${label === 'Like on YouTube' ? 'Like' : label === 'Dislike on YouTube' ? 'Dislike' : label === 'Save on this phone' ? 'Save' : label}</span>`}</button>`).join('');

// ---------------------------------------------------------------- the panel under the video (comments, description)
// Like YouTube: it fills the space below the player, so the video keeps playing above while you read.
// Links open outside; times like 4:20 jump the video there.
const linkify = (s, stamps = true) => !stamps ? esc(s).replace(/https:\/\/[^\s<]+/g, u => `<button class="vlinkout" data-vopen="${u}">${u}</button>`) : esc(s).replace(/https:\/\/[^\s<]+/g, u => `<button class="vlinkout" data-vopen="${u}">${u}</button>`)
  .replace(/(^|[\s(])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=[\s).,]|$)/gm, (m, pre, t) => `${pre}<button class="vstamp" data-vseek="${t.split(':').reduce((n, p) => n * 60 + +p, 0)}">${t}</button>`);
// ---- comments, laid out like YouTube's: avatar, @name · when, the text, then Like (count), Dislike, Reply; "N replies"
// opens the thread (a line down from the avatar, the replies indented). Liking, replying and commenting go through your
// account (Signal, signed in); signed out, YouTube sends no buttons for them, so tapping one asks you to sign in.
const commentStore = new Map();
const commentHtml = (c, reply = false) => {
  commentStore.set(c.id, c);
  return `<div class="vc ${reply ? 'reply' : ''}" data-cid="${esc(c.id)}">${avatarImg(c.art, c.author)}<div class="vc-main">
    <small class="vc-meta">${esc(c.author)}${c.creator ? ' <b class="vcreator">Creator</b>' : ''} · ${esc(c.ago)}</small>${thanksChip(c.thanks)}<p>${linkify(c.body)}</p>
    <div class="vc-acts"><button class="${c.liked ? 'on' : ''}" data-cact="like" aria-label="Like">${icon('thumbup')}<span>${esc(c.likes)}</span></button><button class="${c.disliked ? 'on' : ''}" data-cact="dislike" aria-label="Dislike">${icon('thumbdown')}</button><button data-cact="reply" aria-label="Reply">${icon('comment')}</button></div>
    ${c.replies && c.repliesToken ? `<button class="vc-more" data-creplies>${icon('down')}<span>${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}</span></button>` : ''}<div class="vc-thread"></div></div></div>`;
};
// 2.42: the most liked top-level comment of the first page (YouTube's "1.2K" counts read as numbers; ties keep YouTube's order)
const likeCount = t => { const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i); return m ? +m[1] * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1) : 0; };
function topComment(list) {
  let best = null;
  for (const c of list || []) if (c && !c.level && c.body && (!best || likeCount(c.likes) > likeCount(best.likes))) best = c;
  return best;
}
function signInPrompt(why) {
  sheet(`<div class="sheet-title">${esc(why)}<small>Your YouTube account does this.</small></div>`, [['Sign in to YouTube', 'in']], k => { if (k) send('googleSignIn'); });
}

// Drag a panel or sheet down to close it, like YouTube: from anywhere on its top part, or from its list once that is
// scrolled to the top. Your finger doesn't have to be on a handle; a firm flick is enough.
function dragToClose(el, close, cardSel, listSel) {
  let y0 = null, x0 = 0, dy = 0, lastY = 0, lastAt = 0, velocity = 0, card = null, list = null, dragging = false;
  const atTop = t => !list || !list.contains(t) || list.scrollTop <= 0;
  el.addEventListener('touchstart', e => {
    card = cardSel ? $(cardSel, el) : el; list = listSel ? $(listSel, el) : null;
    const touch = e.touches[0];
    y0 = card && atTop(e.target) && !e.target.closest('input, textarea') ? touch.clientY : null;
    x0 = touch.clientX;
    lastY = touch.clientY;
    lastAt = performance.now();
    dy = velocity = 0;
    dragging = false;
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (y0 == null) return;
    const touch = e.touches[0], now = performance.now();
    const distance = touch.clientY - y0;
    if (!dragging) {
      if (Math.max(Math.abs(distance), Math.abs(touch.clientX - x0)) < 8) return;
      if (distance <= 0 || Math.abs(touch.clientX - x0) >= distance || !atTop(e.target)) { y0 = null; return; }
      dragging = true;
      card.style.transition = 'none';
    }
    velocity = (touch.clientY - lastY) / Math.max(1, now - lastAt);
    lastY = touch.clientY;
    lastAt = now;
    dy = Math.max(0, distance);
    card.style.transform = `translateY(${dy}px)`;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  function settle(cancelled) {
    if (y0 == null) return;
    y0 = null;
    if (!dragging) return;
    dragging = false;
    const fast = velocity > 0.6 && performance.now() - lastAt < 90;
    const dismiss = !cancelled && (dy > 110 || (fast && dy > 40));
    // Commit the position already under the finger before releasing the inline transform.
    card.style.transition = '';
    void card.offsetHeight;
    if (dismiss) close();
    card.style.transform = '';
  }
  el.addEventListener('touchend', () => settle(false), { passive: true });
  el.addEventListener('touchcancel', () => settle(true), { passive: true });
}
dragToClose($('#sheet'), () => $('#sheet').dispatchEvent(new MouseEvent('click', { bubbles: true })), '.sheet-card, .dialog');

function openPanel(title, html, foot = '') {
  let el = $('#vpanel');
  if (!el) { el = document.createElement('section'); el.id = 'vpanel'; document.body.append(el); dragToClose(el, closePanel, null, '.vpanel-body'); }
  el.innerHTML = `<i class="vpanel-grab"></i><div class="vpanel-head"><b>${title}</b><button data-vpanel-close aria-label="Close">×</button></div><div class="vpanel-body">${html}</div>${foot ? `<div class="vpanel-foot">${foot}</div>` : ''}`;
  const openingFromHidden = el.hidden || !el.panelInitialised;
  el.panelInitialised = true;
  el.panelMotion = (el.panelMotion || 0) + 1;
  el.panelOpening = true;
  el.inert = false;
  el.hidden = false;
  if (openingFromHidden && !stillMotion()) void el.offsetHeight;
  el.classList.add('open');
  // on a Short, like YouTube: the video shrinks into the space above the panel instead of hiding behind it
  if (VS && VS.short) { document.documentElement.classList.add('shorts-panel'); videoLayout(); }
  el.onclick = e => {
    if (e.target.closest('[data-vpanel-close]')) return closePanel();
    if (e.target.closest('[data-go]')) closePanel();   // opening a page from the panel (the page itself opens via app.js)
    const o = e.target.closest('[data-vopen]'); if (o) return send('open', { url: o.dataset.vopen });
    const t = e.target.closest('[data-vseek]'); if (t) return send('videoSeek', { seconds: +t.dataset.vseek });
    return null;
  };
  return $('.vpanel-body', el);
}
function closePanel() {
  if (document.documentElement.classList.contains('shorts-panel')) { document.documentElement.classList.remove('shorts-panel'); videoLayout(); }
  const el = $('#vpanel');
  if (el) {
    if (!el.panelOpening) return;
    el.panelOpening = false;
    const closing = ++el.panelMotion;
    el.inert = true;
    el.classList.remove('open');
    const hide = () => { if (el.panelMotion === closing) el.hidden = true; };
    if (stillMotion()) hide();
    else requestAnimationFrame(() => {
      if (el.panelMotion !== closing) return;
      Promise.allSettled((el.getAnimations?.() || []).map(animation => animation.finished)).then(hide);
    });
  }
}

// 2.31 live chat, like YouTube's "Live chat" under a stream: newest at the bottom, following along unless you scroll up.
// 3.19: it asks YouTube in batches, as often as YouTube's own answer says (6–30 s), and only while this panel is open,
// Signal is on screen and the video is playing; each batch drips in over the wait, like YouTube's. A failed batch waits
// longer each time (15 s, 30 s, 1 min, 2 min), then stops with Try again. Followed signed out, from the same connection
// and visitor id as the rest of Signal; chatting goes through your account (one request when you start typing for the
// chat box, then one per message), and signed out the box asks you to sign in, like YouTube.
// Experimental 0.6: the first page is asked once, when the live card is drawn (chatPeek), so the panel opens with the chat
// already in it; closing keeps the last messages, so opening it again picks up where it was. New lines glide in and are
// followed smoothly; scrolled up, nothing moves under you and "New messages" takes you back down. A channel's own emoji are
// pictures, the pinned message stays on top, and what the moderators remove disappears.
const chatRole = m => m.role === 'owner' ? '<i class="vlc-role owner">Owner</i>' : m.role === 'mod' ? '<i class="vlc-role mod">Mod</i>' : m.role === 'member' ? `<i class="vlc-role member">${icon('star')}</i>` : '';
const chatText = m => m.parts ? m.parts.map(p => typeof p === 'string' ? esc(p) : `<img class="vlc-emoji" src="${esc(safeImg(p.src))}" alt="${esc(p.e)}">`).join('') : esc(m.text);
const chatKey = m => m.id || `${m.author}${m.text}`;
function chatPeek(w) {
  if (w.chat || !w.liveChat) return w.chat ? w.chat.first : Promise.resolve(null);
  const chat = w.chat = { token: w.liveChat, messages: [], pinned: null, dueAt: 0, ended: false };
  chat.first = call('vLiveChat', w.liveChat).then(r => { chatTake(chat, r); return r; }, () => { w.chat = null; return null; });
  return chat.first;
}
// what the panel shows is kept with the video: the last 100 messages, the next token and when it's due
function chatTake(chat, r) {
  const have = new Set(chat.messages.map(chatKey));
  const fresh = (r.messages || []).filter(m => { const k = chatKey(m); return !have.has(k) && have.add(k); });
  const gone = new Set(r.removed || []), by = new Set(r.removedBy || []);
  chat.messages = [...chat.messages, ...fresh].filter(m => !gone.has(m.id) && !(m.authorId && by.has(m.authorId))).slice(-100);
  if (r.pinned !== undefined) chat.pinned = r.pinned;
  chat.token = r.more; chat.ended = !r.more || !!r.ended;
  chat.wait = Math.min(30000, Math.max(5000, r.waitMs || 0));
  chat.dueAt = Date.now() + chat.wait;
  return fresh;
}
function showLiveChat(w) {
  let timer = 0, stop = false, busy = false, fails = 0, drip = [], dripTimer = 0, boxAsked = null;
  let follow = true, touching = false, glide = 0, unread = 0;
  const openedAt = performance.now(), peeked = !!(w.chat && w.chat.messages.length);
  // 3.21: the placeholder sits in its own box, removed by the first answer (3.18–3.20 looked for classes the comments
  // placeholder doesn't have, so it stayed and every message went in below it, out of sight)
  const body = openPanel('Live chat', `<div class="vlive-chat"><div class="vlc-list">${peeked ? '' : `<div class="vlc-loading">${skeleton('comments')}</div>`}</div></div>`,
    `<button class="vlc-down" type="button" hidden>${icon('down')}<span>New messages</span></button><form class="vc-compose vlc-compose" autocomplete="off"><input placeholder="Chat…" maxlength="200" enterkeyhint="send"><button>Send</button></form>`);
  const panel = $('#vpanel'), list = $('.vlc-list', body), wrap = $('.vlive-chat', body), input = $('.vlc-compose input', panel), form = $('.vlc-compose', panel), down = $('.vlc-down', panel);
  const open = () => !stop && panel && panel.classList.contains('open') && !panel.hidden && body.isConnected;
  const playingThis = () => !VS || VS.v.id !== w.id || VS.playing !== false;
  const line = (m, fresh) => `<div class="vlc-msg${fresh ? ' fresh' : ''}${m.paid ? ' paid' : ''}${m.member ? ' member' : ''}" data-mid="${esc(m.id)}" data-by="${esc(m.authorId || '')}"${m.paid && RGBA.test(m.color || '') ? ` style="background:${m.color}"` : ''}>${avatarImg(m.art, m.author)}<p><b>${esc(m.author)}</b>${chatRole(m)}${m.paid ? `<em>${esc(m.paid)}</em>` : ''}${m.member ? `<em>${esc(m.member)}</em>` : ''} ${chatText(m)}</p></div>`;
  const atEnd = () => body.scrollTop + body.clientHeight >= body.scrollHeight - 48;
  const loading = () => !!list.querySelector('.vlc-loading');
  const unload = () => { const l = list.querySelector('.vlc-loading'); if (l) l.remove(); list.querySelectorAll('.vlc-wait').forEach(x => x.remove()); };
  const toEnd = () => { cancelAnimationFrame(glide); glide = 0; body.scrollTop = body.scrollHeight; };
  // follows the end a little every frame, so a burst of messages is one movement instead of a row of jumps
  const glideToEnd = () => {
    if (stillMotion() || document.hidden) return toEnd();
    if (glide) return;
    const step = () => {
      const left = body.scrollHeight - body.clientHeight - body.scrollTop;
      if (!open() || touching || left < 1) { glide = 0; return; }
      body.scrollTop += Math.max(1, Math.ceil(left * 0.2));
      glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  };
  const showDown = () => { down.hidden = follow || !unread; if (!down.hidden) $('span', down).textContent = unread > 99 ? '99+ new messages' : `${plural(unread, 'new message')}`; };
  body.addEventListener('touchstart', () => { touching = true; cancelAnimationFrame(glide); glide = 0; }, { passive: true });
  const lifted = e => { if (e.touches.length) return; touching = false; follow = atEnd(); if (follow) { unread = 0; } showDown(); };
  body.addEventListener('touchend', lifted, { passive: true });
  body.addEventListener('touchcancel', lifted, { passive: true });
  body.addEventListener('scroll', () => { if (glide) return; const was = follow; follow = atEnd(); if (follow !== was) { if (follow) unread = 0; showDown(); } }, { passive: true });
  down.onclick = () => { follow = true; unread = 0; showDown(); if (body.scrollHeight - body.scrollTop > body.clientHeight * 3) body.scrollTop = body.scrollHeight - body.clientHeight * 2; glideToEnd(); };
  const trim = max => {
    const extra = list.children.length - max;
    if (extra <= 0) return;
    const before = body.scrollHeight;
    for (let i = 0; i < extra; i++) list.firstElementChild.remove();
    body.scrollTop -= before - body.scrollHeight;   // what you're reading stays where it is
  };
  const add = (msgs, fresh = true) => {
    if (!msgs.length) return;
    unload(); list.querySelectorAll('.hint:not(.vlc-retry)').forEach(x => x.remove());
    list.insertAdjacentHTML('beforeend', msgs.map(m => line(m, fresh)).join(''));
    if (follow && !touching) { trim(150); if (fresh) glideToEnd(); else toEnd(); }
    else { trim(400); unread += msgs.length; showDown(); }
  };
  const pin = m => {
    let el = $('.vlc-pin', panel);
    if (!m) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'vlc-pin'; body.before(el); }
    el.innerHTML = `${icon('bookmark')}<p><b>${esc(m.author)}</b> ${chatText(m)}</p>`;
    el.onclick = () => el.classList.toggle('open');
  };
  // one batch, spread over the wait before the next (at most 4 lines at a time, at least 120 ms apart)
  const dripOver = (msgs, ms) => {
    drip.push(...msgs);
    clearTimeout(dripTimer);
    const step = Math.max(120, Math.min(1200, ms / Math.max(1, drip.length)));
    const per = Math.min(4, Math.max(1, Math.ceil(drip.length * step / Math.max(1, ms))));
    const next = () => { if (!open()) { drip = []; return; } add(drip.splice(0, per)); if (drip.length) dripTimer = setTimeout(next, step); };
    next();
  };
  const ended = () => { list.insertAdjacentHTML('beforeend', '<p class="hint">The chat has ended.</p>'); form.hidden = true; };
  const schedule = ms => { clearTimeout(timer); timer = setTimeout(tick, ms); };
  const tick = async () => {
    if (!open()) { stop = true; return; }
    const chat = w.chat, first = !chat || !chat.dueAt;
    if (!w.liveChat) { unload(); list.insertAdjacentHTML('beforeend', '<p class="hint">This stream has no chat to show.</p>'); call('vLogEvent', 'chatFail', { id: w.id, msg: 'no chat token' }).catch(() => {}); return; }
    // after the first page, nothing is asked while Signal is away or the video is paused: checked again shortly (no
    // request). The first page is always asked, so opening the chat on a paused stream still shows it.
    if (!first && (document.hidden || !playingThis())) return schedule(2000);
    if (busy) return;
    busy = true;
    try {
      let r, fresh;
      if (first) {
        r = await chatPeek(w);
        if (!r) throw new Error('no answer');
        fresh = w.chat.messages;
        call('vLogEvent', 'chatFirst', { id: w.id, n: fresh.length, ms: Math.round(performance.now() - openedAt), wait: r.waitMs || 0, ended: !!r.ended, next: !!r.more }).catch(() => {});
      } else { r = await call('vLiveChat', chat.token); fresh = chatTake(chat, r); }
      if (!open()) { stop = true; return; }
      fails = 0;
      for (const id of r.removed || []) list.querySelector(`[data-mid="${CSS.escape(id)}"]`)?.remove();
      for (const by of r.removedBy || []) list.querySelectorAll(`[data-by="${CSS.escape(by)}"]`).forEach(x => x.remove());
      drip = drip.filter(m => !(r.removed || []).includes(m.id) && !(m.authorId && (r.removedBy || []).includes(m.authorId)));
      if (r.pinned !== undefined || first) pin(w.chat.pinned);
      if (loading()) { unload(); add(fresh, false); }
      else dripOver(fresh, w.chat.wait);
      unload();
      if (!list.children.length) list.innerHTML = '<p class="hint">No messages yet.</p>';
      if (w.chat.ended) return ended();
      schedule(w.chat.wait);
    } catch (e) {
      fails++;
      call('vLogEvent', 'chatFail', { id: w.id, msg: String((e && e.message) || e).slice(0, 160), fails }).catch(() => {});
      // the first page failing: say so now, instead of a placeholder that never ends (asked again on its own)
      if (loading()) { unload(); list.insertAdjacentHTML('beforeend', `<p class="hint vlc-wait">Couldn't load the chat yet (${esc((e && e.message) || 'no answer')}). Trying again…</p>`); }
      if (fails > 4) {
        list.querySelectorAll('.vlc-wait').forEach(x => x.remove());
        list.insertAdjacentHTML('beforeend', `<p class="hint vlc-retry">${esc(e.message || "Couldn't load the chat.")} <button data-vlcretry>Try again</button></p>`);
        const b = $('[data-vlcretry]', list); if (b) b.onclick = () => { b.parentElement.remove(); fails = 0; tick(); };
      } else schedule([15e3, 30e3, 60e3, 120e3][fails - 1]);
    } finally { busy = false; }
  };
  // the chat box: signed out, it asks you to sign in; signed in, YouTube's own chat box params (asked once)
  const chatBox = () => boxAsked || (boxAsked = call('vLiveChatBox', (w.chat && w.chat.token) || w.liveChat).then(b => b, e => { boxAsked = null; throw e; }));
  input.addEventListener('focus', () => { chatBox().then(b => {
    if (!b.signedIn) { input.blur(); signInPrompt('Sign in to chat'); }
    else if (!b.sendParams) { input.blur(); toast(b.restricted || "You can't chat in this stream."); }
  }).catch(e => toast(e.message)); });
  form.onsubmit = async e => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    let b;
    try { b = await chatBox(); } catch (err) { return toast(err.message); }
    if (!b.signedIn) return signInPrompt('Sign in to chat');
    if (!b.sendParams) return toast(b.restricted || "You can't chat in this stream.");
    input.value = ''; buzz('medium');
    const mine = { id: `mine-${Date.now()}`, author: 'You', text, art: null };
    follow = true; unread = 0; add([mine]); showDown();
    const row = list.querySelector(`[data-mid="${mine.id}"]`);
    try {
      const r = await call('vLiveChatSend', b.sendParams, text);
      // YouTube's copy arrives in a batch later: known already, so it isn't shown twice
      if (w.chat) w.chat.messages = [...w.chat.messages, ...(r.messages || [])].slice(-100);
    } catch (err) {
      if (row) row.classList.add('failed');
      buzz('error'); toast(err.message || "Your message wasn't sent.");
    }
  };
  const watch = new MutationObserver(() => { if (!open()) { stop = true; clearTimeout(timer); clearTimeout(dripTimer); cancelAnimationFrame(glide); watch.disconnect(); } });
  watch.observe(panel, { attributes: true, attributeFilter: ['class', 'hidden'] });
  if (wrap) wrap.dataset.on = '1';
  if (!peeked) return void tick();
  pin(w.chat.pinned); add(w.chat.messages, false);
  if (w.chat.ended) return void ended();
  call('vLogEvent', 'chatFirst', { id: w.id, n: w.chat.messages.length, ms: 0, wait: w.chat.wait, ended: false, next: true }).catch(() => {});
  schedule(Math.max(0, w.chat.dueAt - Date.now()));
}

// opts (a channel post's comments): { fetch: token => page, title } — the same panel, threads and sorts as a video's
async function showVideoComments(v, opts = {}) {
  const fetchC = opts.fetch || (tok => call('vComments', v.id, tok));
  // the panel opens with the tap; whether you're signed in is known a moment later (it used to wait for that)
  let signedIn = false;
  const account = call('vActionAccount').then(a => { signedIn = !!a; if (input.isConnected && !replyTo) input.placeholder = signedIn ? 'Add a comment…' : 'Sign in to comment'; }).catch(() => {});
  const body = openPanel(esc(opts.title || 'Comments'), `<div class="vc-sorts"><button class="on" data-csort="Top">Top</button>${opts.fetch ? '' : '<button data-csort="Timed">Timed</button>'}<button data-csort="Newest">Newest</button></div><div class="vc-list">${skeleton('comments')}</div>`,
    `<div class="vc-replying" hidden><span></span><button data-cnoreply aria-label="Cancel reply">×</button></div>
     <form class="vc-compose" autocomplete="off"><input placeholder="Add a comment…" maxlength="10000" enterkeyhint="send"><button>Post</button></form>`);
  const panel = $('#vpanel'), list = $('.vc-list', body), input = $('.vc-compose input', panel), replying = $('.vc-replying', panel);
  let more = null, start = null, busy = false, sorts = {}, createParams = null, replyTo = null, timed = false;
  let turn = 0, dim = 0, wanted = null;   // which order the answers are for: a late one of an order you left is dropped
  const settled = () => { clearTimeout(dim); list.classList.remove('waiting'); };
  const seenComments = [];   // everything loaded so far, for Timed
  const stampOf = c => { const m = /(?:^|[\s(])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=[\s).,]|$)/m.exec(c.body); return m ? m[1].split(':').reduce((n, p) => n * 60 + +p, 0) : null; };
  const drawTimed = () => {
    const list = seenComments.filter(c => stampOf(c) != null).sort((a, b) => stampOf(a) - stampOf(b));
    settled();
    $('.vc-list', body).innerHTML = list.map(c => commentHtml(c)).join('') || '<p class="hint">No comments point at a moment in this video yet.</p>';
  };
  const page = async () => {
    busy = true;
    const first = !more, mine = turn;
    try {
      const r = await fetchC(more || start);
      if (mine !== turn) return;
      if (first) {
        $('.vpanel-head b', panel).innerHTML = `${esc(opts.title || 'Comments')} <small>${esc((r.count || '').replace(/\s*Comments?$/i, ''))}</small>`;
        sorts = r.sorts || sorts; createParams = r.createParams || createParams;
        if (wanted && sorts[wanted]) { start = sorts[wanted]; wanted = null; return page(); }   // tapped before the first ones were in
        settled(); list.innerHTML = '';
      }
      seenComments.push(...r.comments);
      if (timed) drawTimed();
      else list.insertAdjacentHTML('beforeend', r.comments.map(c => commentHtml(c)).join('') || (r.off ? '<p class="hint">Comments are turned off.</p>' : first ? '<p class="hint">No comments yet.</p>' : ''));
      more = r.more;
      // (2.27) a thread's replies load when you open it (they used to load for up to 10 threads per page, in the background)
    } catch (e) { if (mine !== turn) return; if (first) { settled(); list.innerHTML = `<p class="hint">${esc(e.message)}</p>`; } }
    busy = false;
  };
  body.onscroll = () => { if (more && !busy && body.scrollTop + body.clientHeight > body.scrollHeight - 600) page(); };   // more as you scroll
  const setReply = c => {
    replyTo = c;
    replying.hidden = !c;
    if (c) { $('span', replying).textContent = `Replying to ${c.author}`; input.placeholder = 'Add a reply…'; input.focus(); }
    else input.placeholder = signedIn ? 'Add a comment…' : 'Sign in to comment';
  };
  // One tap handler at a time: the panel is reused, and stacked handlers made a single tap like and then unlike.
  if (panel._comments) panel.removeEventListener('click', panel._comments);
  let lastTap = { el: null, at: 0 };
  panel._comments = async e => {
    // double tap a comment (not its buttons or links): like it, like YouTube (a double tap never unlikes)
    const tapped = e.isTrusted && !e.target.closest('button') && e.target.closest('.vc');
    if (tapped) {
      if (lastTap.el === tapped && Date.now() - lastTap.at < 320) {
        lastTap = { el: null, at: 0 };
        likeBurst(tapped, e.clientX, e.clientY);
        const c = commentStore.get(tapped.dataset.cid), b = $('[data-cact="like"]', tapped);
        if (c && !c.liked && b) b.click();
        return null;
      }
      lastTap = { el: tapped, at: Date.now() };
    }
    const sort = e.target.closest('[data-csort]');
    if (sort && sort.dataset.csort === 'Timed') {
      selectSignalTab(sort, '[data-csort]'); wanted = null;
      timed = true; body.scrollTop = 0; drawTimed();
      for (let i = 0; i < 3 && more; i++) await page();   // a few more pages, for more moments
      return null;
    }
    if (sort) timed = false;
    if (sort && sorts[sort.dataset.csort]) {
      if (sort.classList.contains('on')) { body.scrollTo({ top: 0, behavior: stillMotion() ? 'auto' : 'smooth' }); return null; }
      selectSignalTab(sort, '[data-csort]');
      // the comments you see stay until the others are in, and dim if that takes a moment
      turn++; start = sorts[sort.dataset.csort]; more = null; body.scrollTop = 0;
      clearTimeout(dim); dim = setTimeout(() => list.classList.add('waiting'), 90);
      return page();
    }
    if (sort) { selectSignalTab(sort, '[data-csort]'); wanted = sort.dataset.csort; return null; }
    if (e.target.closest('[data-cnoreply]')) return setReply(null);
    const el = e.target.closest('[data-cid]'); if (!el) return null;
    const c = commentStore.get(el.dataset.cid); if (!c) return null;
    // the thread: open / close; the first time, its replies load (then "Show more replies")
    const rep = e.target.closest('[data-creplies], [data-cmore]');
    if (rep) {
      const thread = $('.vc-thread', el);
      if (rep.dataset.creplies !== undefined && thread.querySelector('.vc')) { thread.hidden = !thread.hidden; rep.classList.toggle('open', !thread.hidden); return null; }
      if (rep.disabled) return null;
      // open at once: a loading row shows until the replies are in (usually they already are: see preload below)
      rep.disabled = true; rep.classList.add('open'); thread.hidden = false;
      const wait = document.createElement('div'); wait.className = 'vc-loading'; wait.innerHTML = '<i></i><i></i><i></i>';
      if (rep.dataset.cmore) rep.replaceWith(wait); else thread.append(wait);
      try {
        const r = await fetchC(rep.dataset.cmore || c.repliesToken);
        wait.insertAdjacentHTML('beforebegin', r.comments.map(x => commentHtml(x, true)).join('') + (r.more ? `<button class="vc-more" data-cmore="${esc(r.more)}">${icon('down')}<span>Show more replies</span></button>` : ''));
      } catch (err) { toast(err.message); if (!rep.dataset.cmore) rep.classList.remove('open'); }
      wait.remove();
      rep.disabled = false;
      return null;
    }
    const act = e.target.closest('[data-cact]'); if (!act) return null;
    await account;
    if (act.dataset.cact === 'reply') return c.replyParams ? setReply(c) : signedIn ? toast('Replies are unavailable for this comment.') : signInPrompt('Sign in to reply');
    const like = act.dataset.cact === 'like', on = like ? c.liked : c.disliked;
    const token = like ? (on ? c.act.unlike : c.act.like) : (on ? c.act.undislike : c.act.dislike);
    if (!token && signedIn) return toast('Rating is unavailable for this comment.');
    if (!token) return signInPrompt(`Sign in to ${like ? 'like' : 'dislike'} comments`);
    const before = [c.liked, c.disliked];
    if (c.firstLiked === undefined) c.firstLiked = c.liked;
    const paint = () => {
      const likeBtn = $('[data-cact="like"]', el);
      likeBtn.classList.toggle('on', c.liked); $('[data-cact="dislike"]', el).classList.toggle('on', c.disliked);
      // an exact count ("402") moves with your like; a rounded one ("2.7K") stays as YouTube shows it
      if (/^\d+$/.test(c.likes || '0')) $('span', likeBtn).textContent = String((+c.likes || 0) + (c.liked ? 1 : 0) - (c.firstLiked ? 1 : 0) || '');
    };
    if (like) { c.liked = !on; if (c.liked) c.disliked = false; } else { c.disliked = !on; if (c.disliked) c.liked = false; }
    paint(); buzz();   // at once; YouTube confirms in the background
    try { await call('vCommentAction', token); } catch (err) { [c.liked, c.disliked] = before; paint(); toast(err.message); }
    return null;
  };
  panel.addEventListener('click', panel._comments);
  input.onfocus = async () => { await account; if (!signedIn) { input.blur(); signInPrompt('Sign in to comment'); } };
  $('.vc-compose', panel).onsubmit = async e => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    await account;
    if (!signedIn) return signInPrompt('Sign in to comment');
    const mine = { id: `mine-${Date.now()}`, author: 'You', art: null, body: text, ago: 'just now', likes: '', replies: 0, act: {}, liked: false, disliked: false };
    const target = replyTo;
    if (!target && !createParams) return toast("YouTube didn't offer a comment box for this video.");
    // at once: it's on screen and the box is clear; YouTube confirms behind it
    let row = null;
    if (target) {
      const thread = $(`[data-cid="${CSS.escape(target.id)}"] .vc-thread`, list);
      if (thread) { thread.hidden = false; thread.insertAdjacentHTML('afterbegin', commentHtml(mine, true)); row = thread.firstElementChild; }
    } else {
      list.insertAdjacentHTML('afterbegin', commentHtml(mine)); row = list.firstElementChild; body.scrollTop = 0;
    }
    input.value = ''; setReply(null); input.blur(); buzz('medium');
    try {
      await call(target ? 'vReply' : 'vComment', target ? target.replyParams : createParams, text);
      toast(target ? 'Reply posted' : 'Comment posted');
      buzz('success');
    } catch (err) { if (row) row.remove(); input.value = text; buzz('error'); toast(err.message); }
  };
  page();
}
function showChapters(v) {
  const w = WSTATE.get(v.id) || {}, list = w.chapters || [];
  openPanel('In this video', list.length ? list.map(c => `<button class="vchap" data-vseek="${c.start}">${c.art ? `<span class="vchap-art">${img(c.art)}</span>` : ''}<span><b>${esc(c.title)}</b><small>${esc(c.time)}</small></span></button>`).join('') : '<p class="hint">This video has no chapters.</p>');
}
function showDescription(v, w) {
  openPanel('Description', `<h2 class="vdesc-title">${esc(w.title || v.title)}</h2>
    <div class="vdesc-stats">${w.likes ? `<span><b>${esc(w.likes)}</b>Likes</span>` : ''}<span><b>${esc((w.views || '').replace(/\s*views?$/i, ''))}</b>Views</span><span><b>${esc(w.date || w.ago || '')}</b>${w.date ? 'Posted' : ''}</span></div>
    <p class="vdesc-text">${linkify(w.description || 'No description.')}</p>
    ${w.channelId ? `<button class="vdesc-channel" data-go="vchannel" data-arg="${esc(w.channelId)}">${avatarImg(w.channelArt, w.channel)}<span><b>${esc(w.channel)}</b><small>${esc(w.subs)}</small></span></button>` : ''}`);
}

// A tap you can feel. One per touch: when a tap has several reasons, the strongest one is felt, not all of them.
// select: moving between tabs, topics and sorts; light: buttons and cards; medium: something you did (a like, a hold);
// success / error: how it went. For your own actions only, never for the video or for scrolling.
const FELT = { select: 1, light: 2, soft: 2, rigid: 3, medium: 3, warning: 4, success: 5, error: 5 };
let feltTimer = 0, feltNext = null, feltAt = 0;
const buzz = (style = 'light') => {
  if (!NATIVE) return;
  if (!feltNext || (FELT[style] || 0) > (FELT[feltNext] || 0)) feltNext = style;
  if (feltTimer) return;
  feltTimer = 1;
  queueMicrotask(() => setTimeout(() => {
    const s = feltNext, now = performance.now();
    feltTimer = 0; feltNext = null;
    if (now - feltAt < 60 && (FELT[s] || 0) < 4) return;
    feltAt = now; send('haptic', { style: s });
  }, 0));
};
// Double tap to like (Shorts, comments): a thumb pops where you tapped and floats off.
function likeBurst(host, x, y) {
  const r = host.getBoundingClientRect(), b = document.createElement('i');
  b.className = 'vburst'; b.innerHTML = icon('thumbup');
  b.style.left = `${x - r.left}px`; b.style.top = `${y - r.top}px`;
  host.append(b); setTimeout(() => b.remove(), 800);
  buzz('medium');
}

// Signal 2.37: the like and dislike counts under the thumbs on the watch page. Likes are YouTube's own (as shown); dislikes
// come from Return YouTube Dislike (the one lookup the page already made). Nothing is invented: unknown is a dash, and
// while it loads the space stays empty. Your own like or dislike moves an exact count by one.
function paintVotes(id) {
  const w = WSTATE.get(id), vt = w && w.votes;
  if (!vt) return;
  const st = w.likeStatus || 'INDIFFERENT';
  const adj = (n, mine) => Math.max(0, n + (st === mine ? 1 : 0) - (vt.was === mine ? 1 : 0));
  const like = vt.likeN != null ? compact(adj(vt.likeN, 'LIKE')) : vt.likeText;
  const dis = vt.disN != null ? compact(adj(vt.disN, 'DISLIKE')) : vt.disText;
  document.querySelectorAll(`.watch[data-vid="${CSS.escape(id)}"]`).forEach(page => {
    for (const [act, text, label] of [['like', like, 'Like'], ['dislike', dis, 'Dislike']]) {
      const c = $(`[data-wcount="${act}"]`, page);
      if (!c) continue;
      c.textContent = text;
      c.closest('button').setAttribute('aria-label', text && text !== '–' ? `${label}, ${text}` : label);
    }
  });
}

// Like / dislike a video with your account (tap again to undo). The watch page shows which you chose.
const WSTATE = new Map();   // video id -> its watch details (likeStatus is kept up to date here)
async function rateVideo(v, kind) {
  let w = WSTATE.get(v.id);
  if (!w) WSTATE.set(v.id, w = {});   // a Short (no watch page): its like is remembered here
  const cur = w.likeStatus || 'INDIFFERENT';
  const rating = kind === 'like' ? (cur === 'LIKE' ? 'removelike' : 'like') : (cur === 'DISLIKE' ? 'removelike' : 'dislike');
  const now = rating === 'like' ? 'LIKE' : rating === 'dislike' ? 'DISLIKE' : 'INDIFFERENT';
  const show = st => {
    w.likeStatus = st;
    const id = CSS.escape(v.id);
    document.querySelectorAll(`.watch[data-vid="${id}"] [data-vaction="like"], .vshort-page[data-vid="${id}"] [data-vaction="rate"], .vsignal-card[data-vid="${id}"] [data-vaction="rate"]`).forEach(b => b.classList.toggle('on', st === 'LIKE'));
    document.querySelectorAll(`.watch[data-vid="${id}"] [data-vaction="dislike"], .vshort-page[data-vid="${id}"] [data-vaction="dislike"]`).forEach(b => b.classList.toggle('on', st === 'DISLIKE'));
    paintVotes(v.id);
  };
  show(now); buzz(rating === 'like' ? 'medium' : 'light');   // with the tap; your account and YouTube are asked behind it
  try { if (!await call('vActionAccount')) { show(cur); return signInPrompt(`Sign in to ${kind} videos`); } } catch (e) { show(cur); return toast(e.message); }
  if (w.likeStatus !== now) return null;   // tapped again meanwhile: that tap sends its own
  try { await call('vRate', v.id, rating); } catch (e) { if (w.likeStatus === now) show(cur); buzz('error'); return toast(`Couldn't save that: ${e.message}`); }
  return null;   // 2.42 (Nozza): no "Added to Liked videos" popup: the filled thumb says it
}

const pendingSaves = new Set();
async function videoAction(button) {
  const v = fromRef(button.dataset.vref)?.track || VS?.v;
  if (!v) return;
  switch (button.dataset.vaction) {
  case 'comments': return showVideoComments(v);
  case 'share': return send('share', { videoId: v.id });
  case 'save': {
    if (pendingSaves.has(v.id)) return;
    pendingSaves.add(v.id);
    // Signal 2.20: the bookmark fills in at once (every Save button for this video), like YouTube's
    buzz(); showSaved(v.id, !SAVED.has(v.id));
    const on = await call('vToggleSaved', v).catch(() => !SAVED.has(v.id)).finally(() => pendingSaves.delete(v.id));
    showSaved(v.id, on);
    return null;   // 2.42: no popup; the filled bookmark says it
  }
  case 'rate': case 'like': return rateVideo(v, 'like');
  case 'dislike': return rateVideo(v, 'dislike');
  case 'more': return videoMenu(button.dataset.vref);
  }
}

// ---------------------------------------------------------------- playing (native player; the preview can't play HLS)
// VS: what's playing: { v, related (Up next), queue (rest of a playlist), back (what played before) }
let VS = null;
let nextVideoGeneration = 0;
let vAutoOn = true;
call('vSettings').then(s => { vAutoOn = s.autoplay; }).catch(() => {});
let tappedCard = null;
document.addEventListener('click', e => { const c = e.target.closest && e.target.closest('[data-vid]'); tappedCard = c && c.isConnected ? { el: c, at: performance.now() } : null; }, true);
function tappedPicture(id) {
  const t = tappedCard;
  tappedCard = null;
  if (!NATIVE || !t || t.el.dataset.vid !== id || performance.now() - t.at > 200 || !$('#sheet').hidden) return null;
  const pic = $('.vthumb', t.el);
  if (!pic) return null;
  const r = pic.getBoundingClientRect(), screen = t.el.closest('.screen'), head = screen && ($('.vhead', screen) || $('.topbar', screen));
  const top = head ? Math.max(0, head.getBoundingClientRect().bottom) : 0, end = $('#tabs').getBoundingClientRect().top || innerHeight;
  // mostly under the header or the tab bar: no picture to grow from
  if (r.width < 40 || Math.min(end, r.bottom) - Math.max(top, r.top) < r.height * 0.6 || r.left < -r.width * 0.4 || r.right > innerWidth + r.width * 0.4) return null;
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(parseFloat(getComputedStyle(pic).borderRadius) || 0) };
}
async function playVideo(v, { replace = false, queue = null, fromBack = false, auto = false, retried = false, preparedEmbed = null, adopted = null } = {}) {
  if (!v || !v.id) return;
  if (auto && neverAutoplay(v) && !adopted) return;   // the hard rule once more, whoever asks
  stopPreview();
  closePanel();
  // the picture you tapped: the player grows out of it (the app draws that, over the page)
  const from = !replace && !auto ? tappedPicture(v.id) : null;
  const onWatch = $('.screen:not([hidden]) .watch');
  const previous = VS;
  const back = previous ? (fromBack ? previous.back.slice(0, -1) : [...previous.back, previous.v].slice(-30)) : [];
  const place = replace && previous ? previous.queue.findIndex(x => x.id === v.id) : -1;
  const remaining = queue || (place >= 0 ? previous.queue.slice(place + 1) : []);
  // inARow: videos started by autoplay since you last chose one (2.41: it stops after 12, taste.js AUTOPLAY_RUN)
  // adopted (2.41): the app already started this one itself (autoplay while the page slept), with the number given then
  const playback = VS = { v, generation: adopted ? adopted.generation : ++nextVideoGeneration, related: [], queue: remaining, back, inARow: auto ? (previous?.inARow || 0) + 1 : 0 };
  playback.tapped = performance.now();
  playback.retried = retried;
  playback.loading = true;
  if (window.VIDEO_ONLY && !adopted) document.documentElement.classList.remove('vnative-on');
  if (NATIVE && window.VIDEO_ONLY && !preparedEmbed && !adopted && !(auto && !onWatch)) {
    send('videoPreparing', { video: { id: v.id, title: v.title, channel: v.channel, art: (v.art || '').split('#')[0], live: !!v.live }, generation: playback.generation, ...(from ? { from } : {}) });
  }
  call('vLogEvent', 'playTap', { id: v.id, attempt: playback.generation }).catch(() => {});
  const lookup = NATIVE && !preparedEmbed
    ? prioritisePlay(call('vPlay', v, { auto, continued: retried, attempt: playback.generation }))
    : null;
  // 2.41: autoplay while the video is small (the mini player, or the app away): it stays small, like YouTube's, and its
  // Up next list loads quietly (the same request its watch page makes) so autoplay can carry on after it
  const stayMini = auto && !onWatch;
  if (stayMini) {
    call('vWatch', v.id).then(w => {
      if (VS !== playback || !w) return;
      const seen = new Set([v.id]);
      playback.related = (w.related || []).filter(item => !seen.has(item.id) && seen.add(item.id));
      WSTATE.set(v.id, { ...w, related: playback.related });
      if ((playback.related || [])[0]) send('videoUpNext', { id: v.id, art: safeImg(videoArt(playback.related[0])) || '' });
    }).catch(() => {});
  } else if (!replace || !onWatch) {
    // one watch page at a time, like YouTube: an older one in the stack goes, so minimising lands where you came from
    const s = stacks[tab];
    for (let i = s.length - 1; i > 0; i--) if ($('.watch', s[i].el)) { s[i].el.remove(); s.splice(i, 1); }
    go('watch', v);
  }
  else {
    // the next video on the same page: it changes in place, nothing slides
    const s = stacks[tab], old = s.pop().el;
    push(WatchScreen(v));
    s[s.length - 1].el.classList.add('entered', 'watch-swap');
    document.querySelectorAll('.under-enter').forEach(x => x.classList.remove('under-enter'));
    old.remove();
  }
  videoLayout();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (VS === playback) call('vLogEvent', 'playFeedback', { id: v.id, attempt: playback.generation, ms: Math.round(performance.now() - playback.tapped) }).catch(() => {});
  }));
  if (!NATIVE) return toast('Videos play in the iPhone app.');
  loadSegments(playback);
  try {
    let deadline;
    const r = preparedEmbed || await Promise.race([lookup, new Promise((_, reject) => {
      deadline = setTimeout(() => reject(new Error("The video lookup timed out. Try again.")), 30e3);
    })]).finally(() => clearTimeout(deadline));
    if (VS !== playback) return;
    playback.loading = false;
    document.querySelectorAll('.watch-screen').forEach(screen => screen.classList.remove('lookup-pending'));
    refreshHomeSubDots();
    playback.lastStartupProgress = performance.now();
    setTimeout(() => stuck(playback), 12e3);
    if (r.embed) return openEmbed(playback, r);
    if (r.wifiBack) toast('Wi-Fi works again for Signal');
    if (!adopted) send('playVideo', { video: { id: v.id, title: ORIG.get(v.id) || v.title, channel: v.channel, art: (v.art || '').split('#')[0] }, generation: playback.generation, url: r.url, start: r.start, live: r.live, autoplay: vAutoOn });
      // the app's player owns the video box now (it shows its own poster): the page's thumbnail behind it goes, so
      // nothing peeks out when the video moves (pulling it up, turning full screen)
      if (!window.VIDEO_ONLY && VS && VS.v.id === v.id) document.documentElement.classList.add('vnative-on');
      // scrub previews (YouTube's storyboard frames): the app fetches the sheets now, so dragging shows frames at once
      if (VS && VS.v.id === v.id && r.storyboard) send('videoStoryboard', { id: v.id, ...r.storyboard });
      // 2.38: YouTube's caption tracks for the CC button and the Captions menu (the app fetches one only when it's turned on)
      if (VS && VS.v.id === v.id && r.captions) send('videoCaptions', { id: v.id, ...r.captions });
  } catch (e) {
    if (VS !== playback || adopted) return;   // (adopted: it's already playing in the app)
    if (e.members) { v.members = true; markMembers([v.id]); }
    playback.loading = false;
    document.querySelectorAll('.watch-screen').forEach(screen => screen.classList.remove('lookup-pending'));
    playback.failed = true;
    showUnplayable(playback, e.members ? 'Members only' : e.message, e.diag || null, e.kind);
  }
}
// 2.25: a video that can't play (members only, YouTube won't play it, an age gate) behaves like any other: Signal's player
// takes it with its picture and title, so it minimises, goes full screen and takes the usual gestures; the video box says
// why, with Open on YouTube. (Until 2.24 the page kept a bare picture, a pull down closed it and a message stayed up.)
function showUnplayable(playback, message, diag = null, kind = '', detail = '') {
  const v = playback.v;
  playback.unplayable = true;
  // 2.29: what happened, under the video (and in Settings › Diagnostics): built here when the app's player said it
  playback.diag = diag;
  if (!diag) call('vDiagFor', v.id, { kind: kind || 'player', message, raw: detail && `${message} (${detail})` }).then(d => { if (VS === playback) { playback.diag = d; placeDiag(playback); } }).catch(() => {});
  call('vLogEvent', 'failed', { id: v.id, kind: kind || (diag && diag.kind) || 'player', msg: String(message || '').slice(0, 200) }).catch(() => {});
  placeDiag(playback);
  if (!NATIVE || playback.short) return showProblem(message, 'youtube', v.id);
  send('videoUnavailable', { video: { id: v.id, title: ORIG.get(v.id) || v.title, channel: v.channel, art: (v.art || '').split('#')[0] }, generation: playback.generation, message: String(message || "This video can't play.").slice(0, 200) });
  document.documentElement.classList.add('vnative-on');
  videoLayout();
}
// ---- 2.29 diagnostics. On a video that fails: a box under it says what happened in plain words, with Try again, Details
// (everything Signal knows about that failure) and Copy (for Claude). Settings › Diagnostics has the whole picture.
const DIAG_KIND = {
  refused: 'YouTube requested sign-in.', held: "Signal is waiting before asking YouTube again on this connection.",
  members: 'Members only.', rateLimited: 'YouTube said too many requests.', missingFormat: "YouTube didn't send a playable version.", age: 'Age-restricted.',
  unavailable: "YouTube says this video isn't available.", network: "Couldn't reach YouTube.", player: "The video didn't start in Signal's player.",
};
const netName = n => (n === 'wifi' ? 'Wi-Fi' : n === 'cell' ? 'Mobile data' : n || 'Unknown');
const whenText = t => (t ? new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'never');
function diagRows(d) {
  const rows = [
    ['What happened', DIAG_KIND[d.kind] || d.kind || 'Unknown'], ['YouTube said', d.raw || '(nothing)'], ['Connection', netName(d.net)],
    ['Player setting', PLAYER_NAMES[d.mode] || d.mode], ['Waiting until', d.heldUntil ? whenText(d.heldUntil) : 'not waiting'],
    ['Refusals in a row here', d.refusalsInRow || 0], ['Last played on this connection', whenText(d.lastOkHere)], ['Last refused on this connection', whenText(d.lastRefusedHere)],
    ['Today', `${d.today.lookups} video lookups, ${d.today.refused} refused, ${d.today.previews} previews, ${d.today.pages} page loads`],
    ['Video', d.id], ['Time', new Date(d.at).toLocaleString()], ['App', d.app ? `${d.app.version} (${d.app.build})${d.app.os ? `, iOS ${d.app.os}` : ''}${d.app.device ? `, ${d.app.device}` : ''}` : 'preview'],
  ];
  return rows.map(([k, val]) => `<div class="vdiag-row"><span>${esc(k)}</span><b>${esc(String(val))}</b></div>`).join('');
}
const diagText = d => `Signal failed video\n${diagRows(d).replace(/<\/span><b>/g, ': ').replace(/<[^>]+>/g, '\n').replace(/\n+/g, '\n').trim()}\nkind=${d.kind} net=${d.net} mode=${d.mode}`;
function copyText(text) { if (NATIVE) send('copyText', { text }); else try { navigator.clipboard.writeText(text); } catch { /* preview */ } toast('Copied'); }
function diagPanel(d) {
  const panel = openPanel('What happened', `<div class="vdiag-rows">${diagRows(d)}</div>`, `<button class="vbtn" data-diag-copy>Copy details</button><button class="vbtn ghost" data-go="vdiag">All diagnostics</button>`);
  $('[data-diag-copy]', panel).onclick = () => copyText(diagText(d));
  $('[data-go="vdiag"]', panel).addEventListener('click', () => closePanel());
}
function placeDiag(playback) {
  const d = playback && playback.diag, el = playback && $(`.screen:not([hidden]) .watch[data-vid="${CSS.escape(playback.v.id)}"]`);
  if (!el) return;
  const old = $('.vdiag', el); if (old) old.remove();
  if (!d || VS !== playback) return;
  // 2.31: members-only videos say so plainly (no Try again: it can't work), with a way to join on YouTube
  const members = d.kind === 'members' || /members-only|members only|join this channel/i.test(`${d.raw || ''} ${d.message || ''}`);
  const paused = d.heldUntil > Date.now();
  const offerYouTube = members || ['refused', 'held', 'age'].includes(d.kind);
  const tip = members ? 'Join the channel on YouTube to watch it.'
    : paused ? `Try again after ${new Date(d.heldUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
    : d.kind === 'network' ? 'Check your connection, then try again.' : d.kind === 'age' || d.kind === 'unavailable' ? 'Open it on YouTube instead.' : 'Try again.';
  const box = `<div class="vdiag${members ? ' members' : ''}"><b>${esc(members ? 'Members only' : d.message || DIAG_KIND[d.kind] || "This video can't play.")}</b><p>${esc(tip)}</p>
    <div class="vdiag-actions">${offerYouTube ? '<button data-diag-yt>Open on YouTube</button>' : '<button data-diag-retry>Try again</button>'}<button data-diag-more>Details</button><button data-diag-copy>Copy</button></div></div>`;
  const head = $('.whead', el);
  if (head) head.insertAdjacentHTML('afterend', box); else el.insertAdjacentHTML('afterbegin', box);
  const b = $('.vdiag', el);
  $('[data-diag-more]', b).onclick = () => diagPanel(d);
  $('[data-diag-copy]', b).onclick = () => copyText(diagText(d));
  const yt = $('[data-diag-yt]', b);
  if (yt) yt.onclick = () => send('open', { url: `https://www.youtube.com/watch?v=${encodeURIComponent(playback.v.id)}` });
  const retry = $('[data-diag-retry]', b);
  if (retry) retry.onclick = () => { if (Date.now() < d.heldUntil) return toast(tip); playVideo(playback.v, { replace: true, queue: playback.queue, retried: true }); };
}
// Report an idle startup without discarding the signed address. Native handles evidence of expiry.
function stuck(playback) {
  if (VS !== playback || playback.started || playback.failed || (playback.embed && (playback.embed.said || playback.embed.blocked))) return;
  const idleFor = performance.now() - playback.lastStartupProgress;
  if (idleFor < 12e3) return setTimeout(() => stuck(playback), 12e3 - idleFor);
  call('vCount', 'slowStart').catch(() => {});
  call('vLogEvent', 'slowStart', { id: playback.v.id, retried: !!playback.retried, youtube: !!playback.embed }).catch(() => {});
  const v = playback.v;
  if (!playback.retried && playback.embed) {
    // 2.18: YouTube's player stayed black: it is loaded once more (Signal's player isn't asked again: after a refusal that
    // was just another refused request)
    playback.retried = true; playback.started = false;
    openEmbed(playback, { why: playback.embed.why, start: playback.embed.start });
    return setTimeout(() => stuck(playback), 12e3);
  }
  showProblem("This video isn't starting.", playback.embed ? 'youtube' : 'retry', v.id);
  send('videoClose');   // no black box left covering the page
}
// YouTube's own embedded player (WebShell.swift videoEmbed) in the watch page's video box: when you chose it (You > Player),
// or YouTube refused Signal's player on this network. Nothing is said until it really plays (its IFrame API reports back
// through window.orbitVideo: event 'embed', state ready | playing | paused | ended | blocked | error).
const openOnYouTube = id => { call('vCount', 'opened').catch(() => {}); send('open', { url: `https://www.youtube.com/watch?v=${id}` }); };
// A video that won't play, with the one thing to do about it: Try again (a fresh request: the address may have expired or
// belong to another network) or Open on YouTube (an age gate, or YouTube says it isn't available). Bot-check refusals never
// get here: they go to YouTube's player (openEmbed).
const PROBLEM_ACTION = { age: 'youtube', unavailable: 'youtube', network: 'retry', refused: 'youtube' };
// 3.9: play pressed on a video whose stream address has expired (paused for hours; YouTube's addresses last about 6):
// one normal lookup for a fresh address, and the app's player carries on from the same spot. Not shown as a problem. A
// wait after a block still applies (vPlay says so, like any play).
async function refreshStaleStream(e) {
  const playback = VS;
  if (!playback || playback.v.id !== e.id || playback.embed || playback.short || playback.refreshing) return;
  playback.refreshing = true;
  const v = playback.v, at = Math.max(0, +e.position || 0);
  call('vLogEvent', 'staleResume', { id: v.id, at: Math.round(at) }).catch(() => {});
  try {
    await call('forgetStream', v.id).catch(() => {});
    const r = await prioritisePlay(call('vPlay', v, { continued: true }));
    if (VS !== playback) return;
    if (r.embed) return openEmbed(playback, r);
    send('playVideo', { video: { id: v.id, title: ORIG.get(v.id) || v.title, channel: v.channel, art: (v.art || '').split('#')[0] }, generation: playback.generation, url: r.url, start: r.live ? 0 : at, live: r.live, autoplay: vAutoOn });
  } catch (err) {
    if (VS !== playback) return;
    playback.failed = true;
    showUnplayable(playback, err.message, err.diag || null, err.kind);
  } finally { playback.refreshing = false; }
}
function showProblem(message, action, id) {
  const v = VS && id && VS.v.id === id ? VS.v : null;
  if (action === 'retry' && v) { const queue = VS.queue; return toast(message, 'Try again', () => playVideo(v, { replace: true, queue })); }
  if (id) return toast(message, 'Open on YouTube', () => openOnYouTube(id));
  return toast(message);
}
// Sponsor segments (Signal 2.20, SponsorBlock via local.js vSegments): asked once per video you open, in parallel with its
// start; the player skips them itself (VideoPlayer.swift skipSegment, or in YouTube's player's page) and says so here.
function loadSegments(playback) {
  call('vSegments', playback.v.id).then(list => {
    if (VS !== playback || !list || !list.length) return;
    playback.segments = list;
    send('videoSegments', { id: playback.v.id, segments: list });
  }).catch(() => {});
}
const SEGMENT_NAMES = { sponsor: 'sponsor', selfpromo: 'self-promotion', interaction: 'subscribe reminder' };
function segmentSkipped(e) {
  if (!VS || VS.v.id !== e.id || !(e.to > e.from)) return;
  call('vSkipped').catch(() => {});
  const embed = !!VS.embed;
  if (!embed) return;   // 2.22: Signal's player shows its own countdown and skip (VideoPlayer.swift); no message here
  toast(`Skipped ${SEGMENT_NAMES[e.category] || 'sponsor'}`, 'Undo', () => send('videoSeek', { seconds: e.from, embed }));
}
function openEmbed(playback, r) {
  playback.embed = { why: r.why, said: false, start: r.start || 0 };
  document.documentElement.classList.remove('vnative-on');
  send('videoEmbed', { id: playback.v.id, start: r.start || 0, generation: playback.generation });
  videoLayout();
}
// YouTube's error codes (IFrame API onError); 2 and 5 stay generic
const EMBED_ERRORS = {
  100: 'This video is private or was removed.',
  101: "The video's owner doesn't allow it to play outside YouTube.",
  150: "The video's owner doesn't allow it to play outside YouTube.",
  153: "YouTube's player couldn't confirm it's in Signal.",
  // 2.28: the app's own checks (WebShell.swift videoEmbed): how far YouTube's player got
  [-1]: "YouTube's player page couldn't load.",
  [-2]: "YouTube's player script didn't load.",
  [-3]: "YouTube's player loaded but never started.",
  [-4]: "YouTube's player was created but never got ready.",
};
function embedEvent(e) {
  const p = VS;
  if (!p || !p.embed || p.v.id !== e.id) return;
  if (e.state === 'playing' && !p.embed.said) {
    p.embed.said = true;
    call('vCount', 'youtube').catch(() => {});
    // 2.18: no message when a refusal moved it to YouTube's player: it just plays (You › Player has the counts)
  }
  if (e.state === 'ended' && vAutoOn) playNextVideo(true);   // the same autoplay rules as Signal's player (taste.js guard)
  if (e.state === 'ready' && p.segments) send('videoSegments', { id: p.v.id, segments: p.segments });   // its page is new: tell it again
  if (e.state === 'skipped') segmentSkipped(e);
  if (e.state === 'blocked') { p.embed.blocked = true; toast('Tap the video to start it'); }
  if (e.state === 'error') {
    call('vCount', 'youtubeFailed').catch(() => {});
    call('vLogEvent', 'youtubePlayerError', { id: p.v.id, code: e.code }).catch(() => {});
    // the player itself failed (not this video): YouTube's player is loaded once more (2.18; until 2.17 Signal's player
    // was asked again, which after a refusal only made another refused request)
    if (!p.retried && ![100, 101, 150].includes(e.code)) { p.retried = true; return openEmbed(p, { why: p.embed.why, start: p.embed.start }); }
    // 2.25: YouTube's player is closed and Signal's player shows the video with the reason, like any other video
    p.embed = null; p.failed = true;
    document.documentElement.classList.remove('vembed-on');
    showUnplayable(p, EMBED_ERRORS[e.code] || "YouTube's player couldn't play this video.");
  }
}
// Next: the playlist's next video, else the first Up next suggestion you haven't finished.
async function playNextVideo(automatic = false) {
  const current = VS;
  if (!current || current.short) return;
  // by itself, a queue steps over what may not start by itself; Next (your tap) plays what's next
  if (automatic) while (current.queue.length && neverAutoplay(current.queue[0])) current.queue.shift();
  if (current.queue.length) return playVideo(current.queue[0], { replace: true });
  if (automatic && current.autoNext && !neverAutoplay(current.autoNext.v)) return playVideo(current.autoNext.v, { replace: true, auto: true });   // already chosen (and its stream saved)
  const candidates = current.related.filter(v => v.id !== current.v.id);
  const [resume, allowed] = await Promise.all([
    call('vResume', candidates.map(v => v.id)).catch(() => ({})),
    window.VIDEO_ONLY ? call('vAllowedRecommendations', candidates).catch(() => []) : candidates,
  ]);
  if (VS !== current) return;
  const unfinished = allowed.filter(v => !(resume[v.id] >= 0.9));
  // by itself: the first Up next card taste.js allows (not live, not disliked, not finished lately). 2.41: it used to
  // look at the first card only and stop there if that one wasn't allowed, so autoplay often did nothing at all
  const next = automatic ? await firstAutoplayable(unfinished, current.inARow) : unfinished[0];
  if (!next || VS !== current) return;
  playVideo(next, { replace: true, auto: automatic });
}
async function firstAutoplayable(list, inARow) {
  // 3.19: members-only and scheduled videos are skipped (they can't be watched; their lookup would only be refused)
  for (const v of list.filter(v => !neverAutoplay(v)).slice(0, 8)) if (await call('vMayAutoplay', v, inARow).catch(() => false)) return v;
  return null;
}
// 2.41: leaving the app (screen off, another app) while a video plays: the page will be asleep when it ends, so the next
// video is chosen now and its stream looked up (once: autoplay reuses it later if you come back first), and the app
// starts it by itself at the end
async function prepareAutoNext() {
  const current = VS;
  if (!current || current.short || current.embed || !vAutoOn || current.autoNext) return;
  let next = current.queue.find(v => !neverAutoplay(v)) || null;
  if (!next) {
    const candidates = current.related.filter(v => v.id !== current.v.id);
    const [resume, allowed] = await Promise.all([
      call('vResume', candidates.map(v => v.id)).catch(() => ({})),
      window.VIDEO_ONLY ? call('vAllowedRecommendations', candidates).catch(() => []) : candidates,
    ]);
    next = await firstAutoplayable(allowed.filter(v => !(resume[v.id] >= 0.9)), (current.inARow || 0) + 1);
  }
  if (!next || VS !== current) return;
  const r = await call('vAutoStream', next).catch(() => null);
  if (!r || !r.url || VS !== current) return;
  const generation = ++nextVideoGeneration;
  current.autoNext = { v: next, generation };
  send('videoNextUp', { forId: current.v.id, video: { id: next.id, title: ORIG.get(next.id) || next.title, channel: next.channel, art: (next.art || '').split('#')[0] }, generation, url: r.url, start: r.start, live: r.live });
}
// 3.19: the app asks (75 s before the end, and right after it started the next video by itself with the app away) and
// waits for the answer, which keeps this page awake while it works. prepare = false: only catch up (watch page, Up next).
window.orbitPrepareNext = async (id, prepare = true) => {
  const until = Date.now() + 20e3;
  while (Date.now() < until && !(VS && VS.v.id === id && (VS.queue.length || (VS.related && VS.related.length)))) await new Promise(r => setTimeout(r, 400));
  if (!prepare || !VS || VS.v.id !== id) return false;
  await prepareAutoNext().catch(() => {});
  return !!(VS && VS.autoNext);
};
// From the app: progress | ended | next | previous | minimise | expand | closed | error
window.orbitVideo = e => {
  if (!e) return;
  if (e.event === 'closed' && e.generation != null && VS?.generation !== e.generation) return;
  if (e.event === 'routeFallback') { if (VS?.generation === e.generation) VS.lastStartupProgress = performance.now(); call('vLogEvent', 'routeFallback', { id: e.id }).catch(() => {}); return; }
  if (e.event === 'routeMedia') {
    if (VS?.generation === e.generation && (e.stage === 'bytes' || (e.status >= 200 && e.status < 300))) VS.lastStartupProgress = performance.now();
    if (e.stage !== 'bytes') call('vLogEvent', 'routeMedia', { id: e.id, attempt: e.generation, stage: e.stage, route: e.network, status: e.status }).catch(() => {});
    return;
  }
  if (e.event === 'loaderDrawn' && VS?.generation === e.generation && !VS.loaderDrawn) {
    VS.loaderDrawn = true;
    call('vLogEvent', 'loaderDrawn', { id: e.id, attempt: e.generation, ms: Math.round(performance.now() - VS.tapped) }).catch(() => {});
    return;
  }
  if (e.id && e.position != null) call('vProgress', e.id, e.position, e.duration).catch(() => {});
  if (VS && VS.v.id === e.id && typeof e.playing === 'boolean') VS.playing = e.playing;   // 3.19: live chat follows only while it plays
  // the player stopped: always heard, even from an older start of this video (else its box stays black, "playing").
  // 2.28: except while YouTube's player has the video: opening it closes Signal's player first (a retry after Signal's
  // player failed or was refused, same video), and that close used to drop the new YouTube player, leaving a black box.
  if (e.event === 'closed' && VS && VS.v.id === e.id && !VS.short && !VS.embed) { document.documentElement.classList.remove('shorts-live', 'pip-on'); VS = null; closePanel(); videoLayout(); refreshBars(); return; }
  // 2.41: the app started the next video by itself while the page slept: the page catches up (its watch page, history,
  // Up next) without asking for the stream again
  if (e.event === 'autoNext') {
    const p = VS;
    if (p && p.v.id === e.from && p.autoNext && p.autoNext.v.id === e.id && p.autoNext.generation === e.generation) {
      playVideo(p.autoNext.v, { replace: true, auto: true, adopted: p.autoNext });
    }
    return;
  }
  if (e.event === 'away' && VS && VS.v.id === e.id) { prepareAutoNext().catch(() => {}); return; }
  // 3.19: leaving the app: whether picture in picture could start (Diagnostics), to find out why it sometimes doesn't
  if (e.event === 'pipLeave') { call('vLogEvent', 'pipLeave', { id: e.id, possible: !!e.possible, mode: String(e.mode || ''), stashed: !!e.stashed, playing: !!e.playing }).catch(() => {}); return; }
  // 3.10: the app sent one of YouTube's watch reports (counted per video in Diagnostics), or fell back to mobile data for a whole video
  if (['reqReports', 'reportsAccepted', 'reportsFailed', 'cellAll'].includes(e.event)) { call('vNativeCount', e.event).catch(() => {}); return; }
  if (e.generation != null && VS?.generation !== e.generation) return;
  if (VS && VS.v.id === e.id && ['playerReady', 'bufferProgress', 'startNudge'].includes(e.event)) {
    if (e.event === 'startNudge') call('vLogEvent', 'startNudge', { id: e.id, attempt: e.generation }).catch(() => {});
    VS.lastStartupProgress = performance.now();
    if (e.event === 'playerReady') call('vLogEvent', 'playerReady', { id: e.id, attempt: e.generation }).catch(() => {});
  }
  if (e.event === 'ended' && vAutoOn && VS?.v.id === e.id) playNextVideo(true);
  if (e.event === 'next' && VS?.v.id === e.id) { if (VS.short) { const n = VS.short.nextElementSibling; if (n) n.scrollIntoView({ behavior: 'smooth' }); } else playNextVideo(); }
  if (e.event === 'previous' && VS && VS.back.length) playVideo(VS.back[VS.back.length - 1], { replace: true, fromBack: true });
  // a video that failed in Signal's player: going down closes it (a mini player with nothing in it helps no one)
  if (e.event === 'minimise') { closePanel(); if (VS && VS.failed && !VS.unplayable && !VS.short) closeWatch(); else leaveWatch(); }
  if (e.event === 'openYouTube' && VS && VS.v.id === e.id) openOnYouTube(e.id);
  // picture in picture (you left the app): the watch page stays, its video box shows a PiP mark; coming back, the app
  // ends PiP and the video snaps straight back into that box
  if (e.event === 'pip') { document.documentElement.classList.toggle('pip-on', !!e.on); if (e.on) closePanel(); }
  if (e.event === 'expand' || e.event === 'closed') document.documentElement.classList.remove('pip-on');
  if (e.event === 'drag') peekUnder(e.p || 0);
  if (e.event === 'started' && VS && VS.short && VS.v.id === e.id) VS.short.classList.add('started');
  if (e.event === 'expand' && VS) {
    document.querySelectorAll('.watch-return-exit').forEach(el => el.remove());
    const top = stacks[tab][stacks[tab].length - 1];
    if (!(top && $(`.watch[data-vid="${VS.v.id}"]`, top.el))) {
      go('watch', VS.v);
      // like YouTube: the page fades up into place while the card grows back to the top (no sideways slide)
      const t = stacks[tab][stacks[tab].length - 1];
      if (t) { t.el.classList.remove('enter'); t.el.classList.add('rise'); }
    }
  }
  // (Home isn't redrawn here any more: the feed reshuffled under you every time a video closed)
  if (e.event === 'closed' && (!VS || (VS.v.id === e.id && !VS.embed))) { document.documentElement.classList.remove('shorts-live'); VS = null; closePanel(); videoLayout(); refreshBars(); }
  if (e.event === 'staleResume') refreshStaleStream(e);
  if (e.event === 'error') {
    if (!VS || VS.v.id !== e.id || VS.embed || VS.failed) return;
    VS.failed = true;
    if (e.id) call('forgetStream', e.id).catch(() => {});   // its address may be the problem: the next try asks again
    call('vCount', (e.afterStart ?? VS.started) ? 'nativeInterrupted' : 'nativeStartFailed').catch(() => {});
    call('vLogEvent', 'playerError', { id: e.id, afterStart: !!(e.afterStart ?? VS.started), forbidden: !!e.mediaForbidden, msg: `${e.message || ''}${e.detail ? ` (${e.detail})` : ''}`.slice(0, 400) }).catch(() => {});
    if (e.mediaForbidden) call('vCount', 'mediaForbidden').catch(() => {});
    // 2.25: it stays in Signal's player, saying why (it can still go small, full screen, etc.); Try again where that may help
    showUnplayable(VS, e.message || "This video couldn't play.", null, '', e.detail || '');
    if (!e.mediaForbidden) showProblem(e.message || "This video couldn't play.", 'retry', e.id);
  }
  if (e.event === 'started' && VS && !VS.short && VS.v.id === e.id && !VS.timingRecorded && VS.tapped != null) {
    document.documentElement.classList.add('vnative-on');
    VS.started = true;
    VS.timingRecorded = true;
    call('vTiming', Math.round(performance.now() - VS.tapped)).catch(() => {});
    call('vLogEvent', 'started', { id: VS.v.id, attempt: e.generation, ms: Math.round(performance.now() - VS.tapped) }).catch(() => {});
  }
  if (e.event === 'embed') embedEvent(e);
  if (e.event === 'skipped') segmentSkipped(e);
  // The player's own Autoplay switch, and the full-screen buttons the page carries out.
  if (e.event === 'autoplay') {
    vAutoOn = !!e.on;
    call('setVAutoplay', vAutoOn).catch(() => {});
    document.querySelectorAll('[data-vauto]').forEach(b => { b.classList.toggle('on', vAutoOn); const t = $('span', b); if (t) t.textContent = `Autoplay ${vAutoOn ? 'on' : 'off'}`; });
  }
  if (e.event === 'moreVideos' && VS) sendMoreVideos().catch(err => toast(err.message));
  if (e.event === 'pick' && VS === morePlayback) {
    const v = moreSeen.get(e.pick), playback = VS;
    if (v) call('vAllowedRecommendations', [v]).then(allowed => {
      if (VS === playback && allowed.length) playVideo(v, { replace: true });
    }).catch(() => {});
  }
  if (e.event === 'action' && VS) {
    const v = VS.v;
    if (e.action === 'comments') { const w = WSTATE.get(v.id); if (w && w.live && w.liveChat) showLiveChat(w); else showVideoComments(v); }
    if (e.action === 'chapters') showChapters(v);
    if (e.action === 'save') call('vToggleSaved', v).then(on => { showSaved(v.id, on); }).catch(err => toast(err.message));
    if (e.action === 'rate') rateVideo(v, 'like');
    if (e.action === 'dislike') rateVideo(v, 'dislike');
    if (e.action === 'upNext') { const n = $('.screen:not([hidden]) .wnext'); if (n) n.scrollIntoView({ behavior: 'smooth' }); }
  }
};

// "More videos" in full screen (the app shows them over the playing video): All, From <channel>, Related (Up next) and
// For you (Home's suggestions); a pick plays here.
const moreSeen = new Map();   // id -> video, for the pick
let morePlayback = null;
async function sendMoreVideos() {
  const playback = VS, v = playback.v, w = WSTATE.get(v.id) || {};
  const [chan, home] = await Promise.all([w.channelId ? optionalLoad(() => VS === playback, () => call('vChannel', w.channelId)).catch(() => null) : null, call('vHomeCached').catch(() => null)]);
  if (VS !== playback) return;
  const keep = l => (l || []).filter(x => x && x.id && x.id !== v.id && !x.short);
  const groups = [keep(playback.related), keep(chan && chan.videos), keep(home && home.forYou)];
  const allowed = window.VIDEO_ONLY ? new Set((await call('vAllowedRecommendations', groups.flat())).map(x => x.id)) : null;
  if (VS !== playback) return;
  const [related, from, forYou] = groups.map(g => allowed ? g.filter(x => allowed.has(x.id)) : g);
  moreSeen.clear();
  morePlayback = playback;
  const all = [], seen = new Set();
  for (let i = 0; i < 20; i++) for (const l of [related, from, forYou]) { const x = l[i]; if (x && !seen.has(x.id)) { seen.add(x.id); all.push(x); } }
  const pack = x => {
    moreSeen.set(x.id, x);
    const art = safeImg(x.channelArt) || (chan && x.channelId === chan.id ? safeImg(chan.art) : '');
    return { id: x.id, title: x.title, channel: x.channel || (chan && x.channelId === chan.id ? chan.name : ''), meta: [x.views, x.ago].filter(Boolean).join(' · '),
      duration: x.live ? 'LIVE' : x.duration ? vtime(x.duration) : '', art: `https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`, avatar: art || '' };
  };
  send('videoMore', { sections: [
    { title: 'All', videos: all.slice(0, 30).map(pack) },
    ...(from.length ? [{ title: `From ${w.channel || (chan && chan.name) || 'this channel'}`, videos: from.slice(0, 30).map(pack) }] : []),
    { title: 'Related', videos: related.slice(0, 30).map(pack) },
    ...(forYou.length ? [{ title: 'For you', videos: forYou.slice(0, 30).map(pack) }] : []),
  ] });
}

// Leaving the watch page (minimise, picture in picture): it slides down and fades while the video drops into its corner,
// instead of vanishing.
// 2.21: the page's own way down from a watch page Signal's player isn't on (YouTube's player, a blocked or members-only
// video, one that failed): the chevron (and a pull down on the picture) leaves the watch page. YouTube's player can't
// go small (it stops when it leaves its page, and it isn't allowed smaller than 200 px), so it stops here.
function closeWatch() {
  const top = stacks[tab][stacks[tab].length - 1];
  if (!top || !$('.watch', top.el)) return;
  const nativeOn = document.documentElement.classList.contains('vnative-on') && VS && !VS.embed && (!VS.failed || VS.unplayable);
  if (nativeOn) return leaveWatch();   // Signal's player is playing: it minimises as usual
  if (VS && !VS.short) { call('vAbandonPlay', VS.v.id).catch(() => {}); VS = null; send('videoClose'); document.documentElement.classList.remove('vnative-on', 'vembed-on', 'pip-on'); }
  closePanel();
  leaveWatch();
}
document.addEventListener('click', e => {
  if (!e.target.closest || !e.target.closest('[data-wdown]')) return;
  e.stopPropagation(); e.preventDefault(); closeWatch();
}, true);
{
  // pull the picture (or the bar above YouTube's player) down: the same as the chevron
  let from = null;
  document.addEventListener('touchstart', e => { const t = e.target.closest && e.target.closest('.wposter, .wdown'); from = t ? { y: e.touches[0].clientY, x: e.touches[0].clientX } : null; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!from) return;
    const t = e.changedTouches[0], dy = t.clientY - from.y, dx = Math.abs(t.clientX - from.x);
    from = null;
    if (dy > 70 && dx < dy * 0.6) closeWatch();
  }, { passive: true });
}
function leaveWatch() {
  const top = stacks[tab][stacks[tab].length - 1];
  if (!top || !$('.watch', top.el) || top.el.classList.contains('leaving')) return;
  if (peek && peek.top === top) { endPeek(); back(); return; }   // dragged down: the page is already gone, Home already showing
  if (!window.VIDEO_ONLY || stillMotion() || !top.el.animate) { back(); return; }
  const stack = stacks[tab];
  if (stack.length <= 1) return;
  // Reveal the real destination and commit its native layout before animating the old page chrome.
  stack.pop();
  top.el.inert = true;
  top.el.setAttribute('aria-hidden', 'true');
  top.el.classList.add('entered', 'watch-return-exit');
  top.el.dataset.departing = '';
  show();
  if (window.signalMoves) signalMoves.settle(stack[stack.length - 1].el);
  top.el.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 180, easing: 'ease-out', fill: 'forwards',
  }).finished.catch(() => {}).finally(() => top.el.remove());
}

// Dragging the video down (the app sends drag progress p, 0..1, as it follows your finger), like YouTube: the screen
// underneath shows through at once, the watch page fades out within the first fifth of the drag, and a dim over the
// screen underneath lifts as the video shrinks toward its card. p = 0 (let go short) puts everything back.
let peek = null;
let lastVideoLayout = '', layoutFrame = 0;
function postVideoLayout(mode, rect) {
  const box = rect ? { x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) } : {};
  const key = JSON.stringify([mode, box]);
  if (key === lastVideoLayout) return;
  lastVideoLayout = key;
  send('videoLayout', { mode, ...box });
}
function scheduleVideoLayout() {
  if (!layoutFrame) layoutFrame = requestAnimationFrame(() => { layoutFrame = 0; videoLayout(); });
}
function peekUnder(p) {
  const s = stacks[tab], top = s[s.length - 1], under = s[s.length - 2];
  if (p <= 0 || !top || !under || !$('.watch', top.el)) return endPeek();
  let scrim = $('#vscrim');
  if (!scrim) { scrim = document.createElement('div'); scrim.id = 'vscrim'; document.body.append(scrim); }
  if (!peek) {
    peek = { top, under };
    under.el.classList.add('vpeek-under'); top.el.classList.add('vpeek-top');
    document.documentElement.classList.add('vpeek');
    closePanel();
  }
  scrim.style.transition = 'none';
  top.el.style.opacity = String(Math.max(0, 1 - p * 5));
  scrim.style.opacity = String((0.6 * (1 - p)).toFixed(3));
}
function endPeek() {
  if (!peek) return;
  const scrim = $('#vscrim');
  peek.top.el.style.opacity = ''; peek.top.el.classList.remove('vpeek-top'); peek.under.el.classList.remove('vpeek-under');
  peek = null;
  if (scrim) { scrim.style.transition = 'opacity .25s'; scrim.style.opacity = '0'; }
  setTimeout(() => { if (!peek) document.documentElement.classList.remove('vpeek'); }, 260);
}

// Where the native player goes: on its own watch page, at the top; anywhere else, as the floating card above the tabs.
// Both places are fixed boxes in the page (#vwatch-slot, #vmini-slot); their rectangles go to the app (VideoPlayer.swift).
function videoLayout() {
  let ws = $('#vwatch-slot'), ms = $('#vmini-slot');
  if (!ws) {
    document.body.insertAdjacentHTML('beforeend', '<div id="vwatch-slot" aria-hidden="true"></div><div id="vmini-slot"><span></span></div>');
    ws = $('#vwatch-slot'); ms = $('#vmini-slot');
    ms.onclick = () => window.orbitVideo({ event: 'expand' });   // the preview's stand-in (the app draws its own bar here)
    if (NATIVE) ms.style.visibility = 'hidden';   // the app's card is the mini player, and you can move it elsewhere
  }
  const top = stacks[tab] && stacks[tab][stacks[tab].length - 1];
  const html = document.documentElement;
  // A Short plays behind the Shorts feed; leaving Shorts stops it (Shorts don't minimise).
  if (VS && VS.short) {
    if (top && top.el.contains(VS.short)) {
      if (NATIVE) html.classList.add('shorts-live');   // the preview has no player behind the page: keep the pictures
      html.classList.remove('vmini-on', 'watching');
      let r = VS.short.parentElement.getBoundingClientRect();
      if (html.classList.contains('shorts-panel')) r = { left: 0, top: 0, width: innerWidth, height: Math.round(innerHeight * 0.34) };   // above the comments (app.css)
      if (NATIVE) postVideoLayout('short', r);
      return;
    }
    VS = null;
    if (NATIVE) send('videoClose');
  }
  html.classList.remove('shorts-live');
  if (!VS) html.classList.remove('vnative-on');
  const onWatch = !!(VS && top && $(`.watch[data-vid="${VS.v.id}"]`, top.el));
  html.classList.toggle('watching', !!(top && $('.watch', top.el)));
  // 2.21: YouTube's player on the watch page: a bar above it carries the way down (nothing may cover YouTube's player)
  html.classList.toggle('vembed-on', !!(VS && VS.embed && onWatch));
  html.classList.toggle('vmini-on', !!VS && !onWatch);
  try { if (html.classList.contains('vmini-on')) stopPreview(); else if (!VS) schedulePreview(); } catch {}   // previews only with no mini player
  if (VS) $('span', ms).textContent = VS.v.title;
  const tabs = $('#tabs').getBoundingClientRect();
  ms.style.top = `${Math.round((tabs.height ? tabs.top : innerHeight) - (window.VIDEO_ONLY ? ms.offsetHeight + 4 : 72)   /* 2.22: low, just clear of the tab bar (VideoPlayer.swift miniLift) */)}px`;
  if (!NATIVE) return;
  if (!VS) return postVideoLayout('hidden');
  const r = (onWatch ? ws : ms).getBoundingClientRect();
  postVideoLayout(onWatch ? 'watch' : 'mini', r);
}
// Every screen change (and turning the phone) re-places it.
// at once (a frame callback alone can be skipped, leaving the page stuck as "watching": no tab bar, video over Home), and again next frame
show = (shown => function () { shown(); videoLayout(); stopPreview(); schedulePreview(); })(show);
window.addEventListener('resize', scheduleVideoLayout);
if (window.visualViewport) {
  let viewportFrame = 0;
  const syncComposer = () => {
    if (viewportFrame) return;
    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = 0;
      const panel = $('#vpanel');
      if (!panel) return;
      const viewport = window.visualViewport;
      const composing = panel.contains(document.activeElement) && document.activeElement.matches('.vc-compose input');
      const inset = composing && viewport.scale === 1 ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
      if (inset > 1) panel.style.setProperty('--composer-inset', `${Math.round(inset)}px`);
      else panel.style.removeProperty('--composer-inset');
    });
  };
  window.visualViewport.addEventListener('resize', syncComposer);
  window.visualViewport.addEventListener('scroll', syncComposer);
  document.addEventListener('focusin', syncComposer);
  document.addEventListener('focusout', syncComposer);
}
// Progress bars on what's on screen, after watching.
async function refreshBars() {
  const els = [...document.querySelectorAll('[data-vid]')], ids = [...new Set(els.map(el => el.dataset.vid))];
  if (!ids.length) return;
  const r = await call('vResume', ids).catch(() => ({}));
  els.forEach(el => { const p = r[el.dataset.vid], th = $('.vthumb', el); if (p == null || !th) return; let b = $('.vbar', th); if (!b) { b = document.createElement('i'); b.className = 'vbar'; th.append(b); } b.style.setProperty('--p', `${Math.round(p * 100)}%`); });
}

// ---------------------------------------------------------------- the search page (Signal), like YouTube's
// A full screen over the app: the field at the top (the keyboard comes up at once), and under it your past searches (empty
// field) or the past searches that match plus YouTube's suggestions as you type. A row searches; ↖ puts its words in the
// field to keep typing; holding a past search offers to remove it. Pictures: the first result Signal saw for that search.
const FILL_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 17 7 7M7 15V7h8"/></svg>';
function openSearch(initial = '') {
  stopPreview();
  let el = $('#vsearchpage');
  if (!el) { el = document.createElement('section'); el.id = 'vsearchpage'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Search'); document.body.append(el); }
  // 2.38 (Nozza's combined follow-up): the aerospace field over the status bar, border E under the bar, the outlined back
  // button, and the shared search field (no icon inside; a yellow ✕ on the right while there's text)
  // 2.39 (Nozza): one aerospace header from the top of the screen through the bar (stars and streaks all the way), ending
  // at border E, like Home's
  el.innerHTML = `${window.VIDEO_ONLY ? '<div class="vsp-head aero-head" data-aero="home">' : ''}<form class="vsp-top" autocomplete="off"><button type="button" class="vsp-back" aria-label="Back">${icon('back')}</button><span class="vsp-field"><input type="search" placeholder="Search YouTube" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Search YouTube"><button type="button" class="vsp-clear" aria-label="Clear" hidden>${icon('close')}</button></span></form>${window.VIDEO_ONLY ? '</div>' : ''}<div class="vsp-list" role="listbox"></div>`;
  el.hidden = false;
  const input = $('input', el), list = $('.vsp-list', el), clear = $('.vsp-clear', el);
  input.value = initial;
  clear.hidden = !initial;
  if (window.signalAero && $('.vsp-head', el)) requestAnimationFrame(() => window.signalAero.attach($('.vsp-head', el)));
  input.focus();   // in the tap itself, so iOS brings the keyboard up
  requestAnimationFrame(() => el.classList.add('open'));
  const close = () => { input.blur(); el.classList.remove('open'); setTimeout(() => { if (!el.classList.contains('open')) el.hidden = true; }, 200); };
  const run = q => {
    q = q.trim(); if (!q) return;
    close(); call('addVSearch', q).catch(() => {});
    if (tab !== 'video') switchTab('video');
    go('vresults', q);
  };
  // selectively bold, like YouTube's: what you've typed stays regular and the rest of the suggestion is bold
  const words = (text, typed) => {
    const t = typed.trim();
    if (!t) return esc(text);
    return text.toLowerCase().startsWith(t.toLowerCase()) ? `${esc(text.slice(0, t.length))}<b>${esc(text.slice(t.length))}</b>` : `<b>${esc(text)}</b>`;
  };
  const row = (r, past, typed = '') => `<div class="vsp-row" role="option" data-spq="${esc(r.q)}" ${past ? 'data-past' : ''}><span class="vsp-ic">${icon(past ? 'clock' : 'search')}</span><span class="vsp-q">${words(r.q, typed)}</span>${r.art ? `<img class="vsp-art" src="${esc(r.art)}" alt="" loading="lazy">` : ''}<button type="button" class="vsp-fill" data-fill="${esc(r.q)}" aria-label="Edit “${esc(r.q)}”">${FILL_ARROW}</button></div>`;
  let asked = 0;
  const show = async () => {
    const q = input.value, mine = ++asked;
    const r = await call('vSearchPanel', q).catch(() => ({ past: [], suggestions: [] }));
    if (mine !== asked || !el.classList.contains('open') && el.hidden) return;
    list.innerHTML = [...r.past.map(x => row(x, true, q)), ...r.suggestions.map(x => row(x, false, q))].join('')
      || (q.trim() ? '' : '<p class="hint vsp-empty">Your searches will appear here.</p>');
  };
  let typing = 0;
  input.oninput = () => { clear.hidden = !input.value; clearTimeout(typing); typing = setTimeout(show, input.value.trim() ? 110 : 0); };
  clear.onclick = () => { input.value = ''; clear.hidden = true; input.focus(); show(); };
  $('form', el).onsubmit = e => { e.preventDefault(); run(input.value); };
  $('.vsp-back', el).onclick = close;
  let pressTimer = 0, pressed = false;
  list.onpointerdown = e => {
    const r = e.target.closest('[data-past]'); pressed = false; clearTimeout(pressTimer);
    if (!r || e.target.closest('[data-fill]')) return;
    pressTimer = setTimeout(async () => {
      pressed = true; buzz();
      if (await confirmBox('Remove from search history?', r.dataset.spq, 'Remove')) { await call('removeVSearch', r.dataset.spq).catch(() => {}); show(); }
    }, 550);
  };
  list.onpointerup = list.onpointercancel = list.onpointerleave = () => clearTimeout(pressTimer);
  list.onscroll = () => clearTimeout(pressTimer);
  list.onclick = e => {
    if (pressed) { pressed = false; return; }
    const f = e.target.closest('[data-fill]');
    if (f) { input.value = `${f.dataset.fill} `; clear.hidden = false; input.focus(); show(); return; }
    const r = e.target.closest('[data-spq]'); if (r) run(r.dataset.spq);
  };
  show();
}

// Signal 2.3: a screen's top glows with the colours of its first video (like YouTube's ambient mode): the small thumbnail,
// blurred far past recognition behind the page (app.css .vglow). Nothing to download beyond a 320 px picture.
function setGlow(screenEl, id) {
  if (!window.VIDEO_ONLY || !screenEl) return;
  if (!id || !/^[\w-]{11}$/.test(id)) { screenEl.classList.remove('vglow'); return; }
  screenEl.style.setProperty('--vglow', `url("https://i.ytimg.com/vi/${id}/mqdefault.jpg")`);
  screenEl.classList.add('vglow');
}

// ---------------------------------------------------------------- screens
function VideoScreen(body) {
  const header = window.VIDEO_ONLY
    ? `<div class="vtop"><img class="signal-home-wordmark"><span class="head-btns"><button data-go="vnotifications" aria-label="Notifications">${icon('bell')}</button><button data-vsearch aria-label="Search">${icon('search')}</button></span></div>`
    : `<div class="head"><div><small class="kicker">From YouTube</small><h1 class="big">Video</h1></div>
      <div class="head-btns"><button class="icon-btn" data-go="vhistory" aria-label="History">${icon('clock')}</button><button class="icon-btn" data-vrefresh aria-label="Refresh">${icon('refresh')}</button></div></div>`;
  body.innerHTML = `${window.VIDEO_ONLY ? '<div class="vhead aero-head" data-aero="home">' : ''}${header}
    <form class="searchbox" autocomplete="off" ${window.VIDEO_ONLY ? 'hidden' : ''}>${icon('search')}<input type="search" placeholder="Search YouTube" enterkeyhint="search" autocorrect="off" autocapitalize="off" spellcheck="false"></form>
    <div class="sugg chips wrap"></div>
    ${window.VIDEO_ONLY ? `<div class="vtopics">${['Home', 'Subs', 'Music', 'Live', 'More'].map((f, i) => `<button class="${i ? '' : 'on'}" data-vfilter="${f}">${f}</button>`).join('')}</div></div>` : ''}
    <div class="vfeed"></div>`;
  const input = $('input', body), sugg = $('.sugg', body), out = $('.vfeed', body);
  if (window.VIDEO_ONLY) window.orbitLocal.signalConfig().then(config => {
    const wordmark = $('.signal-home-wordmark', body);
    if (wordmark && config) { wordmark.src = config.wordmark; wordmark.alt = config.name; }
  });
  let typing = 0, homeFilter = 'Home', lastHome = null, lastSearches = [], refreshGeneration = 0;
  let observeCards = () => {};
  const search = q => { q = q.trim(); if (!q) return; input.value = ''; sugg.innerHTML = ''; input.blur(); call('addVSearch', q).catch(() => {}); go('vresults', q); };
  $('form', body).onsubmit = e => { e.preventDefault(); search(input.value); };
  input.oninput = () => {
    clearTimeout(typing);
    const q = input.value.trim();
    if (!q) { sugg.innerHTML = ''; return; }
    typing = setTimeout(async () => {
      const list = await call('vSuggest', q).catch(() => []);
      if (input.value.trim() === q) sugg.innerHTML = list.map(x => `<button class="chip sg" data-q="${esc(x)}">${icon('search')}${esc(x)}</button>`).join('');
    }, 110);
  };
  body.addEventListener('click', e => {
    if (e.target.closest('[data-vsearch]')) { if (window.VIDEO_ONLY) return openSearch(); $('form', body).hidden = false; input.focus(); return; }
    const x = e.target.closest('[data-xq]'); if (x) { call('removeVSearch', x.dataset.xq).catch(() => {}); x.closest('.rc').remove(); return; }
    const q = e.target.closest('[data-q]'); if (q) search(q.dataset.q);
    const filter = e.target.closest('[data-vfilter]');
    if (filter) {
      const screen = body.closest('.screen');
      if (filter.dataset.vfilter === homeFilter) { if (screen) glideToTop(screen); return; }   // the one you're on: back to its top
      stopPreview();
      keepTopic(screen);
      const side = window.signalMoves ? signalMoves.side(filter, '[data-vfilter]') : 0;
      homeFilter = filter.dataset.vfilter; selectSignalTab(filter, '[data-vfilter]');
      if (!putTopic(screen)) { draw(lastHome, lastSearches); if (screen) jumpTo(screen, 0); }
      if (window.signalMoves) signalMoves.content(out, side);
      observeCards();
      schedulePreview();
      // 3.8: right after launch Home leaves your subscriptions for later; opening Subs fetches them now
      if (homeFilter === 'Subs' && lastHome && lastHome.partial) {
        const before = lastHome;
        call('vHomeExtras').then(h => { if (h && lastHome === before && body.isConnected) { draw(h, lastSearches); observeCards(); } }).catch(() => {});
      }
    }
    if (e.target.closest('[data-vrefresh]')) refresh(true);
  });
  // Each topic keeps its page and its place while you look at another one, so going back is instant (it used to be built
  // again from nothing every time). Home and Subs as long as they're the same feed; Music and Live for 20 minutes.
  const topics = new Map();
  const keepTopic = screen => {
    out.signalTopic = null;
    if (!screen || $('.sk', out) || !out.firstElementChild) return;
    const page = document.createDocumentFragment(), y = screen.scrollTop;
    finishParts(out);
    while (out.firstChild) page.append(out.firstChild);
    topics.set(homeFilter, { page, y, home: lastHome, shorts: vNoShorts, at: Date.now() });
  };
  const putTopic = screen => {
    const t = topics.get(homeFilter);
    topics.delete(homeFilter);
    const live = homeFilter === 'Music' || homeFilter === 'Live';
    if (!t || !screen || t.shorts !== vNoShorts || (live ? Date.now() - t.at > 20 * 60e3 : homeFilter !== 'More' && t.home !== lastHome)) return false;
    out.replaceChildren(t.page);
    jumpTo(screen, t.y);
    refreshBars();
    return true;
  };
  const draw = (h, searches, target = out) => {
    lastHome = h; lastSearches = searches; if (h) vLastHome = h;
    if (window.VIDEO_ONLY) {
      const latest = h?.latest || [], suggested = h?.forYou || [], shorts = h?.shorts || [];
      const all = [...new Map([...suggested, ...latest].map(v => [v.id, v])).values()];
      const pattern = homeFilter === 'Music' ? /music|song|album|official/i : homeFilter === 'Gaming' ? /game|gaming|playthrough|stream/i : /podcast|interview|episode/i;
      const videos = homeFilter === 'Subs' || homeFilter === 'Latest' ? latest : homeFilter === 'Home' ? all :
        all.filter(v => homeFilter === 'Live' ? v.live : pattern.test(`${v.title} ${v.channel}`));
      const rail = homeFilter === 'Home' && !vNoShorts ? shortsRail(shorts, 'vhome-rail') : '';
      if (homeFilter === 'Subs') { subsTab(out, h); return; }
      // Music and Live are YouTube's own pages (their shelves), More is YouTube's list of the rest
      if (homeFilter === 'Music' || homeFilter === 'Live') { topicInto(out, homeFilter); return; }
      if (homeFilter === 'More') { out.innerHTML = moreList(); return; }
      setGlow(body.closest('.screen'), videos[0] && videos[0].id);
      out.signalTopic = null;
      target.innerHTML = `${vlist(videos.slice(0, 2))}${rail}${vlist(videos.slice(2))}
        ${!videos.length && !rail ? `<div class="vempty"><b>${homeFilter === 'Home' ? 'Find something to watch' : `No ${esc(homeFilter)} videos yet`}</b><p class="hint">${homeFilter === 'Home' ? 'Search or watch a video to start your feed.' : 'Try another category.'}</p><div class="chips wrap">${['Music videos', 'Podcasts', 'Gaming', 'News'].map(q => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>` : ''}`;
      if (target === out) drawnAs(out);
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
  // How each card was drawn, so a refresh can tell which ones are really the same (loaded pictures and filled buttons
  // change a card's markup, which used to make every one of them look new and be drawn again).
  const plain = node => node.outerHTML.replace(/ (?:data-(?:video|vref|vshort)|loading|decoding)="[^"]*"/g, '').replace(/ class="(?:in)?"/g, '');
  const drawnAs = root => { for (const node of root.children) if (!node.signalPlain) node.signalPlain = plain(node); };
  // 3.19: the new cards' first pictures are fetched and decoded before the feed changes (at most 0.8 s), so a refresh
  // swaps finished cards in place instead of flashing grey boxes that fill in one by one. Same pictures, fetched sooner.
  const warmPictures = (root, have) => {
    const urls = [...root.querySelectorAll('.vcard[data-vid]')].filter(c => !have.has(c.dataset.vid)).slice(0, 4)
      .map(c => c.querySelector('.vthumb img')?.getAttribute('src')).filter(Boolean);
    if (!urls.length) return Promise.resolve();
    const one = u => new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => (pictureSeen(u), im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(res); im.onerror = res; im.src = u; });
    return Promise.race([Promise.all(urls.map(one)), new Promise(res => setTimeout(res, 800))]);
  };
  // INTENTIONAL (Nozza, 2026-12-26), not a bug: refreshing Home ends at the top of the page. You pull down to refresh, so
  // the new videos are up there. 3.14 "fixed" it to keep the card you were on in place; don't bring that back for a refresh
  // you asked for. Only the quiet swap at launch keeps your place, and only if you had scrolled already.
  const refreshFeed = async (home, searches, toTop) => {
    const scroller = body.closest('.screen');
    let draft = null;
    if (window.VIDEO_ONLY && !toTop && ['Music', 'Live', 'More'].includes(homeFilter)) { lastHome = home; vLastHome = home; return; }   // not about Home: its next visit draws it
    if (window.VIDEO_ONLY && homeFilter === 'Home') {
      draft = document.createElement('template');
      // Build in an inert tree, so WebKit only sees the final DOM changes.
      draw(home, searches, draft);
      await warmPictures(draft.content, new Set([...out.querySelectorAll('.vcard[data-vid]')].map(c => c.dataset.vid)));
      if (!body.isConnected || homeFilter !== 'Home') return;
    }
    const cards = [...out.querySelectorAll('.vcard[data-vid]')];
    const top = scroller?.getBoundingClientRect().top ?? 0;
    const anchor = cards.find(card => card.getBoundingClientRect().bottom > top);
    const offset = anchor?.getBoundingClientRect().top;
    stopPreview();
    if (draft) {
      const prior = new Map(cards.map(card => [card.dataset.vid, card]));
      const refSelector = '[data-video], [data-vref], [data-vshort]';
      const refs = node => [...node.querySelectorAll(refSelector)].flatMap(el =>
        [el.dataset.video, el.dataset.vref, el.dataset.vshort].filter(Boolean).map(ref => ref.split(':')[0]));
      const priorRefs = new Set(refs(out));
      drawnAs(draft.content);
      // finished cards take the old ones' place in one soft step, not each out of black with its picture after it
      for (const node of draft.content.children) node.classList.add('fi');
      draft.content.querySelectorAll('.vthumb img').forEach(im => {
        if (!seenPictures.has(im.getAttribute('src'))) return;
        im.loading = 'eager'; im.decoding = 'sync'; loaded(im);
      });
      let cursor = out.firstElementChild, changed = false;
      for (const fresh of [...draft.content.children]) {
        const kept = fresh.dataset.vid && prior.get(fresh.dataset.vid);
        const node = kept && kept.signalPlain && kept.signalPlain === fresh.signalPlain ? kept : fresh;
        if (node === kept) {
          kept.dataset.video = fresh.dataset.video;
          const freshActions = fresh.querySelectorAll('[data-vref]');
          kept.querySelectorAll('[data-vref]').forEach((el, i) => { el.dataset.vref = freshActions[i].dataset.vref; });
        }
        if (node !== kept) changed = true;
        if (node !== cursor) out.insertBefore(node, cursor);
        cursor = node.nextElementSibling;
      }
      while (cursor) { const next = cursor.nextElementSibling; cursor.remove(); cursor = next; }
      if (changed && !stillMotion() && out.animate) out.animate([{ opacity: .6 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      const currentRefs = new Set(refs(out));
      for (const key of priorRefs) if (!currentRefs.has(key)) lists.delete(key);
    } else {
      draw(home, searches);
    }
    if (scroller && (toTop || scroller.scrollTop < 40)) { jumpTo(scroller, 0); return; }
    if (anchor && scroller) {
      const current = out.querySelector(`.vcard[data-vid="${CSS.escape(anchor.dataset.vid)}"]`);
      if (current) scroller.scrollTop += current.getBoundingClientRect().top - offset;
    }
  };
  // quiet: keep what's on screen until the new feed is in (pull to refresh, coming back to the app)
  const refresh = async (force, quiet = false) => {
    const generation = ++refreshGeneration;
    call('vLogEvent', 'homeRefresh', { force: !!force }).catch(() => {});
    const current = () => generation === refreshGeneration && body.isConnected;
    const searches = await call('vSearches').catch(() => []);
    const cached = quiet ? null : await call('vHomeCached').catch(() => null);
    if (!current()) return;
    const homePainted = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!current()) return;
      splashDone();
      call('vLogEvent', 'homeDrawn', { ms: Math.round(performance.now()) }).catch(() => {});
      send('videoHomeDrawn');
    }));
    if (cached) { draw(cached, searches); observeCards(); schedulePreview(); homePainted(); }
    else if (!quiet) out.innerHTML = skeleton();
    if (!force && cached) await splashFinished;
    if (!current()) return;
    try {
      const h = await call('vHomeRefresh', !!force);
      if (current()) {
        if (quiet || cached) await refreshFeed(h, searches, force); else draw(h, searches);
        if (!current()) return;
        observeCards(); schedulePreview();
        homePainted();
      }
    } catch (e) {
      if (!current()) return;
      if (quiet) toast(e.message);
      else if (!cached) { splashDone(); out.innerHTML = errBox(e.message); $('[data-retry]', out).onclick = () => refresh(true); }
    }
  };
  // The feed kept on the phone at launch when it's under 20 minutes old (2.27: every launch used to ask YouTube again);
  // a fresh one on pull down, and after the app was away a while.
  refresh(false);
  videoHomeRedraw = () => refresh(false);
  if (window.VIDEO_ONLY) {
    const screen = body.closest('.screen');
    screen.classList.add('vhome-screen');
    observeCards = observeRecommendationCards(screen, out, () => homeFilter === 'Home' ? lastHome : null);
    let sampleAt = 0;
    screen.addEventListener('scroll', () => {
      const now = performance.now();
      if (now - sampleAt < 5000) return;
      sampleAt = now;
      let last, frames = 0, longest = 0;
      function sample(t) {
        if (!screen.isConnected || document.hidden) return;
        if (last != null) longest = Math.max(longest, t - last);
        last = t;
        if (++frames < 10) requestAnimationFrame(sample);
        else if (longest > 33) call('vLogEvent', 'homeFrameGap', { ms: Math.round(longest) }).catch(() => {});
      }
      requestAnimationFrame(sample);
    }, { passive: true });
    pullToRefresh(screen, out, () => refresh(true, true));
    // like YouTube's Home, it never runs out: near the end, the next page of your recommendations (signed in)
    let loadingMore = false;
    screen.addEventListener('scroll', async () => {
      const h = lastHome;
      if (loadingMore || homeFilter !== 'Home' || !h || !h.more || screen.scrollTop + screen.clientHeight < screen.scrollHeight - 1600) return;
      loadingMore = true;
      try {
        const r = await call('vHomeMore', h.more);
        if (!body.isConnected || lastHome !== h) return;
        const have = new Set([...out.querySelectorAll('[data-vid]')].map(el => el.dataset.vid));
        const fresh = window.OrbitYT.diversify((r.videos || []).filter(v => !have.has(v.id)));
        h.more = r.more === h.more ? null : r.more;
        if (fresh.length && homeFilter === 'Home') { out.insertAdjacentHTML('beforeend', vlist(fresh)); drawnAs(out); observeCards(); }
      } catch { h.more = null; } finally { loadingMore = false; }
    }, { passive: true });
    hideHeaderOnScroll(screen, $('.vhead', body));
    let awayAt = 0;
    document.addEventListener('visibilitychange', () => {
      observeCards();
      if (document.hidden) { awayAt = Date.now(); return; }
      if (awayAt && Date.now() - awayAt > HOME_STALE_MS) refresh(true, true);
    });
  }
}
function observeRecommendationCards(screen, feed, slate) {
  if (typeof IntersectionObserver !== 'function') return () => {};
  const seen = new Set(), pending = new Map();
  let revision = null, epoch;
  const observer = new IntersectionObserver(entries => {
    const activeSlate = slate();
    for (const { target, intersectionRatio } of entries) {
      if (intersectionRatio < 0.5 || document.hidden || screen.hidden) {
        clearTimeout(pending.get(target)); pending.delete(target);
        continue;
      }
      const id = target.dataset.vid;
      if (!activeSlate || seen.has(id) || pending.has(target)) continue;
      pending.set(target, setTimeout(async () => {
        pending.delete(target);
        if (document.hidden || screen.hidden || !target.isConnected || target.hidden || slate() !== activeSlate || seen.has(id)) return;
        if (document.documentElement.classList.contains('watching') || !$('#sheet').hidden || $('#vpanel')?.classList.contains('open')) return;
        const card = target.getBoundingClientRect(), viewport = screen.getBoundingClientRect();
        const top = Math.max(viewport.top, $('.vhead', screen)?.getBoundingClientRect().bottom || 0);
        const bottom = Math.min(viewport.bottom, $('#tabs').getBoundingClientRect().top);
        if (Math.min(bottom, card.bottom) - Math.max(top, card.top) < card.height / 2) return;
        seen.add(id);
        call('vHomeImpression', id, await epoch).catch(() => {});
      }, 750));
    }
  }, { root: screen, threshold: 0.5 });
  return () => {
    observer.disconnect();
    for (const timeout of pending.values()) clearTimeout(timeout);
    pending.clear();
    const activeSlate = slate();
    if (!activeSlate || !screen.isConnected || document.hidden) return;
    if (revision !== activeSlate.generatedAt) { seen.clear(); revision = activeSlate.generatedAt; }
    epoch = call('vRecommendationEpoch').catch(() => null);
    feed.querySelectorAll('.vcard[data-vid]').forEach(card => observer.observe(card));
  };
}
const HOME_STALE_MS = 20 * 60e3;   // away longer than this: Home is rebuilt when you come back

// Pull down at the top of Home: only the feed moves (the title, buttons and categories stay put), by at most MAX px,
// with the refresh mark in the gap. Let go past AT to refresh; a half pull eased back off does nothing.
function pullToRefresh(screen, area, onRefresh) {
  const MAX = 74, AT = 58;
  const mark = document.createElement('div');
  mark.className = 'vpull'; mark.innerHTML = `<i>${icon('refresh')}</i>`;
  area.before(mark);
  let y0 = null, d = 0, busy = false;
  const set = (px, anim) => {
    area.style.transition = mark.style.transition = anim ? '' : 'none';
    area.style.transform = px ? `translateY(${px}px)` : '';
    mark.style.setProperty('--p', Math.min(1, px / AT).toFixed(3));
    mark.classList.toggle('ready', px >= AT);
  };
  // 2.40 (Nozza: "it hits a wall at the top"): like YouTube's, a pull can start mid-gesture. Scrolling up to the top and
  // carrying on down with the same finger turns into the pull from wherever the top was reached; no letting go first.
  const canPull = () => !busy && screen.scrollTop <= 0 && !document.documentElement.classList.contains('watching');
  let lastY = null, fingers = 0;
  screen.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { cancelPull(); return; }
    fingers = e.touches.length;
    lastY = e.touches[0].clientY;
    y0 = canPull() ? lastY : null; d = 0;
  }, { passive: true });
  screen.addEventListener('touchmove', e => {
    if (e.touches.length !== 1) { cancelPull(); return; }
    const y = e.touches[0].clientY, down = lastY != null && y > lastY;
    lastY = y;
    if (y0 == null) {
      if (fingers === 1 && down && canPull()) { y0 = y; d = 0; }   // reached the top while still dragging: pull from here
      return;
    }
    const dy = y - y0;
    if (!d && dy < -4) { y0 = null; return; }   // scrolling the feed, not pulling
    if (!d && dy <= 0) return;                    // finger jitter before it goes anywhere
    if (e.cancelable) e.preventDefault();         // no rubber band: the header stays where it is
    const was = d;
    d = Math.min(MAX, Math.max(0, dy) * 0.42);
    if (was < AT && d >= AT) buzz();
    set(d, false);
  }, { passive: false });
  // A fling that reaches the top lands softly instead of stopping dead: the feed dips by a little (more for a faster
  // fling, at most 36 px) and springs back, like iOS's own bounce. Only with no finger down and nothing pulling.
  let lastTop = screen.scrollTop, lastAt = performance.now(), speed = 0, landing = 0;
  screen.addEventListener('scroll', () => {
    const now = performance.now(), top = screen.scrollTop, dt = Math.max(1, now - lastAt);
    speed = (lastTop - top) / dt;   // px per ms, upward positive
    const hit = top <= 0 && lastTop > 0;
    lastTop = top; lastAt = now;
    if (!hit || y0 != null || busy || fingers > 0 || speed < 0.6 || landing) return;
    const dip = Math.round(Math.min(36, speed * 14));
    area.style.transition = 'transform .14s cubic-bezier(.2,.7,.3,1)';
    area.style.transform = `translateY(${dip}px)`;
    landing = setTimeout(() => {
      if (y0 != null || busy) { landing = 0; return; }   // a pull took over: it owns the feed's position now
      area.style.transition = 'transform .38s cubic-bezier(.2,.8,.2,1)'; area.style.transform = '';
      setTimeout(() => { landing = 0; if (y0 == null && !busy) area.style.transition = ''; }, 400);
    }, 140);
  }, { passive: true });
  const end = async () => {
    if (y0 == null) return;
    y0 = null;
    if (d < AT) { set(0, true); return; }
    busy = true; mark.classList.add('busy'); set(AT, true);
    try { await onRefresh(); } finally { busy = false; mark.classList.remove('busy'); set(0, true); }
  };
  const cancelPull = () => { fingers = 0; lastY = y0 = null; d = 0; if (!busy) set(0, true); };
  const lift = e => { fingers = e.touches.length; if (!fingers) { lastY = null; end().catch(e => toast(e.message)); } };
  screen.addEventListener('touchend', lift, { passive: true });
  screen.addEventListener('touchcancel', cancelPull, { passive: true });
}

// Home › Subs, laid out like YouTube's: your channels in a row (a dot on those with uploads you haven't seen) and All,
// then "Most relevant" (the newest from channels with something new first) as a row of big cards, then the feed.
let vLastHome = null;   // the Home feed last drawn (All subscriptions reuses its latest uploads)
const uploadDot = '<i class="chdot" role="img" aria-label="New videos"></i>';
function matchSubscriptionChannels(videos, channels) {
  const byName = new Map();
  for (const c of channels) {
    const key = String(c.name || '').trim().toLowerCase();
    if (key) byName.set(key, byName.has(key) ? null : c.id);
  }
  return videos.map(v => v.channelId ? v : { ...v, channelId: byName.get(String(v.channel || '').trim().toLowerCase()) || null });
}
let refreshHomeSubDots = () => {};
function subsTab(out, h) {
  const chans = (h && h.subs) || [], vids = (h && h.latest) || [];
  if (!chans.length && !vids.length) {
    out.innerHTML = '<div class="vempty"><b>No subscriptions yet</b><p class="hint">Subscribe to channels and their new videos show up here.</p></div>';
    return;
  }
  out.innerHTML = `${chans.length ? `<div class="vsubs-row">${chans.slice(0, 30).map(c => `<button class="vsub-av" data-go="vchannel" data-arg="${esc(c.id)}" data-chdot="${esc(c.id)}">${avatarImg(c.art, c.name)}<span>${esc(c.name)}</span></button>`).join('')}<button class="vsub-all" data-go="vsuball">All</button></div>` : ''}
    <div class="vsub-rel"></div>${vlist(vids)}`;
  const related = $('.vsub-rel', out), withIds = matchSubscriptionChannels(vids, chans);
  refreshHomeSubDots = async () => {
    if (!related.isConnected) return;
    const dots = new Set(await call('vSubDots', withIds).catch(() => []));
    if (!related.isConnected) return;
    out.querySelectorAll('.vsubs-row [data-chdot]').forEach(b => {
      const dot = $('.chdot', b);
      if (dots.has(b.dataset.chdot)) { if (!dot) b.insertAdjacentHTML('beforeend', uploadDot); }
      else if (dot) dot.remove();
    });
    const rel = [...withIds.filter(v => dots.has(v.channelId)), ...withIds.filter(v => !dots.has(v.channelId))].slice(0, 10);
    if (!related.hasChildNodes() && rel.length) related.innerHTML = `<h2 class="sh">Most relevant</h2><div class="row-scroll">${vlist(rel, vsmall)}</div>`;
  };
  refreshHomeSubDots();
}

// ---- Music, Live and the More pages: YouTube's own topic pages (their shelves), or a search where YouTube has none
// signed out. The first shelf is big cards, the rest are rows you swipe.
const TOPICS = {
  Music: { id: 'UC-9-kyTW8ZkZNDHQJ6FgpwQ', extra: 'new music videos', icon: 'music' },
  Live: { id: 'UC4R8DWoMoI7CAwX8_LjQHig', icon: 'live' },
  Gaming: { query: 'gaming', icon: 'gamepad' },
  Podcasts: { query: 'podcast full episode', icon: 'podcast' },
  News: { id: 'UCYfdidRxbB8Qhf0Nx7ioOYw', icon: 'news' },
  Sports: { id: 'UCEgdi0XIXXZ-qJOFPf4JSKw', icon: 'trophy' },
  Learning: { id: 'UCtFRv9O2AHqOZjjynzrv-xg', icon: 'bulb' },
  'Fashion & Beauty': { id: 'UCrpQ4p1Ql_hG8rKXIKM1MOQ', icon: 'hanger' },
};
let optionalTail = Promise.resolve(), pendingVideoPlay = Promise.resolve();
function optionalLoad(current, load) {
  const work = optionalTail.then(async () => {
    let prior;
    do { prior = pendingVideoPlay; await prior; } while (prior !== pendingVideoPlay);
    if (current()) return load();
    return null;
  });
  optionalTail = work.catch(() => {});
  return work;
}
function prioritisePlay(request) {
  const prior = pendingVideoPlay;
  pendingVideoPlay = Promise.allSettled([prior, request]);
  return request;
}
async function topicShelves(name, current) {
  const t = TOPICS[name];
  // Music and Live: yours first (from what you watch), then YouTube's own page as a little discovery at the end
  const mine = name === 'Music' || name === 'Live' ? await optionalLoad(current, () => call('vTasteTopic', name)).catch(() => null) : null;
  if (mine && mine.length) {
    const page = t.id ? await optionalLoad(current, () => call('vDestination', t.id)).catch(() => null) : null;
    const ids = new Set(mine.flatMap(s => s.videos.map(v => v.id)));
    return [...mine, ...((page && page.shelves) || []).slice(0, 2).map(s => ({ ...s, videos: s.videos.filter(v => !ids.has(v.id)) }))].filter(s => s.videos.length);
  }
  const [page, extra] = await Promise.all([t.id ? optionalLoad(current, () => call('vDestination', t.id)) : null, t.query || t.extra ? optionalLoad(current, () => call('vSearch', t.query || t.extra)).then(r => r?.videos || []).catch(() => []) : []]);
  const shelves = (page && page.shelves) || [];
  if (extra.length) shelves.push({ title: t.query ? name : 'More music videos', videos: extra });
  return shelves.filter(s => s.videos.length);
}
async function topicInto(el, name) {
  // refreshing a topic keeps what's there until the new page is in
  const mine = {}, refreshing = el.signalTopicName === name && el.signalTopic !== null && !$('.sk', el) && el.firstElementChild;
  el.signalTopic = mine; el.signalTopicName = name;
  if (!refreshing) el.innerHTML = skeleton();
  try {
    const current = () => el.isConnected && !el.closest('[hidden]') && el.signalTopic === mine;
    const shelves = await topicShelves(name, current);
    if (!current()) return;
    el.innerHTML = shelves.map((s, i) => (i === 0 ? `<h2 class="sh">${esc(s.title)}</h2>${vlist(s.videos.slice(0, 8))}` : `<section class="ch-shelf"><h2 class="sh">${esc(s.title)}</h2><div class="row-scroll">${vlist(s.videos.slice(0, 12), vsmall)}</div></section>`)).join('')
      || `<p class="hint">Nothing in ${esc(name)} right now.</p>`;
    schedulePreview();
  } catch (e) { if (el.signalTopic === mine) { if (refreshing) toast(e.message); else el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; } }
}
// More, like YouTube's: its topic pages
const moreList = () => `<div class="vmore">${['Gaming', 'Podcasts', 'News', 'Sports', 'Learning', 'Fashion & Beauty'].map(n => `<button class="vlink" data-go="vtopic" data-arg="${esc(n)}">${icon(TOPICS[n].icon)}<span>${esc(n)}</span></button>`).join('')}
</div>`;
document.addEventListener('click', e => { const o = e.target.closest && e.target.closest('.vmore [data-vopen]'); if (o) send('open', { url: o.dataset.vopen }); });
function VTopicScreen(name) {
  return (body, setTitle) => { setTitle(name); body.innerHTML = `<h1 class="big">${esc(name)}</h1><div class="vfeed"></div>`; topicInto($('.vfeed', body), name); };
}

// All subscriptions (Home › Subs › All): every channel, its handle, a dot if it has something new; sorted like YouTube's
// (Most relevant = your account's order, New activity = channels with something new first, A-Z).
function VSubAllScreen(body, setTitle) {
  setTitle('All subscriptions');
  load(body, async () => {
    const [chans, home] = await Promise.all([call('subs').catch(() => []), vLastHome ? Promise.resolve(vLastHome) : call('vHomeRefresh', false).catch(() => null)]);
    const latest = matchSubscriptionChannels(home?.latest || [], chans);
    const dots = new Set(await call('vSubDots', latest).catch(() => []));
    const firstAt = id => { const i = latest.findIndex(v => v.channelId === id); return i < 0 ? 1e9 : i; };
    const orders = {
      'Most relevant': l => l,
      'New activity': l => [...l].sort((a, b) => (dots.has(b.id) - dots.has(a.id)) || (firstAt(a.id) - firstAt(b.id))),
      'A-Z': l => [...l].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' })),
    };
    let order = 'Most relevant';
    const draw = () => {
      body.innerHTML = `<h1 class="big">All subscriptions</h1><button class="vsort" data-vsort>${esc(order)} ${icon('down')}</button>
        ${orders[order](chans).map(c => `<button class="vsub-line" data-go="vchannel" data-arg="${esc(c.id)}" data-chdot="${esc(c.id)}">${avatarImg(c.art, c.name)}${dots.has(c.id) ? '<i class="chdot" aria-label="New videos"></i>' : ''}<span><b>${esc(c.name)}</b>${c.handle || c.subs ? `<small>${esc(c.handle || c.subs)}</small>` : ''}</span></button>`).join('') || '<p class="hint">No subscriptions yet.</p>'}`;
      $('[data-vsort]', body).onclick = () => sheet('<div class="sheet-title">Sort</div>', Object.keys(orders).map(k => [k === order ? `✓  ${k}` : k, k]), k => { if (k) { order = k; draw(); } }, 'vmenu');
    };
    draw();
  });
}

// A Short's full-size upright frame (oar2), falling back to its small first frame.
const shortPoster = v => `https://i.ytimg.com/vi/${v.id}/oar2.jpg#orig=${encodeURIComponent(String(v.art || '').split('#')[0] || `https://i.ytimg.com/vi/${v.id}/frame0.jpg`)}`;

// The Shorts shelf (Home, search results). Tapping one opens the Shorts feed there (or just that Short: Hide Shorts).
const shortsRail = (list, cls = '') => (list && list.length ? `<section class="vshorts-rail ${cls}"><div class="vshorts-head"><b>${icon('shorts')} Shorts</b>${cls === 'vhome-rail' ? `<button data-tab="vshorts">See all ${icon('back')}</button>` : ''}</div><div class="vshorts-scroll">${vlist(list.slice(0, 12), (v, ref) => `<button class="vshort-tile" data-vshort="${ref}" data-vid="${esc(v.id)}">${img(v.art)}<span>${vtitle(v)}</span></button>`)}</div></section>` : '');

// Hide Shorts (You › Settings): no Shorts tab, no Shorts on Home. Shorts still show in search, but one opened from
// there plays alone: no swiping on to the next.
let vNoShorts = false;
function setNoShorts(on) {
  vNoShorts = !!on;
  document.documentElement.classList.toggle('no-shorts', vNoShorts);
  if (vNoShorts && stacks.vshorts.length && tab !== 'vshorts') { for (const s of stacks.vshorts) s.el.remove(); stacks.vshorts = []; }
}
call('vSettings').then(s => setNoShorts(s.hideShorts)).catch(() => {});
let videoHomeRedraw = null;

// Signal's account-backed navigation. Guest playback and local resume points remain available.
function VSubsScreen(body) {
  const draw = () => load(body, async () => {
    const acct = await call('vAccount');
    if (!acct) { body.innerHTML = '<div class="vtop"><b>Subscriptions</b></div><p class="hint">Sign in from You to see your YouTube subscriptions.</p>'; return; }
    const [channels, feed] = await Promise.all([call('subs').catch(() => []), call('vSignedPage', 'FEsubscriptions', fresh).catch(() => ({ videos: [] }))]);
    fresh = false;
    // like YouTube: a blue dot on a channel whose latest uploads include one you haven't seen yet
    const dots = new Set(await call('vSubDots', feed.videos || []).catch(() => []));
    body.innerHTML = `<div class="vtop"><b>Subscriptions</b><button data-vrefresh aria-label="Refresh">${icon('refresh')}</button></div>
      ${channels.length ? `<div class="row-scroll">${channels.map(c => chanCard(c, dots.has(c.id))).join('')}</div>` : ''}
      <div class="vfeed">${vlist(feed.videos) || '<p class="hint">No recent uploads found.</p>'}</div>`;
    $('[data-vrefresh]', body).onclick = () => { fresh = true; draw(); };
  });
  let fresh = false;
  draw();
}

// Shorts, like YouTube's: one upright video per screen; swipe up for the next. The one you land on plays at once
// (the app's player sits behind the page there, so the caption and buttons stay on top), loops, and a tap pauses it.
// Works without an account (local.js vShorts); more load as you go.
let shortsStart = null;   // a Shorts tile tapped on Home: start the feed there
let shortsLock = false, shortsFrom = 'video';   // Hide Shorts: one Short alone, no swiping on; Back returns to shortsFrom
function openShorts(list, i) {
  shortsLock = vNoShorts;
  shortsStart = shortsLock ? [list[i]] : list.slice(i);
  shortsFrom = tab === 'vshorts' ? shortsFrom : tab;
  for (const s of stacks.vshorts) s.el.remove();
  stacks.vshorts = [];
  switchTab('vshorts');
}
// Leaving a lone Short (Hide Shorts) drops it, so the Shorts feed can't be reached from it later.
switchTab = (sw => t => {
  const s = stacks.vshorts[0];
  if (tab === 'vshorts' && t !== 'vshorts' && s && s.el.classList.contains('shorts-locked')) { for (const x of stacks.vshorts) x.el.remove(); stacks.vshorts = []; }
  sw(t);
})(switchTab);
// The Shorts feed ends exactly where the tab bar begins, on every screen size (the bar floats; on small phones it covered
// the channel row and title). Re-fitted when the screen turns or resizes.
function fitShorts(view) {
  const fit = () => {
    if (!view.isConnected) return removeEventListener('resize', fit);
    const tabs = $('#tabs').getBoundingClientRect(), top = view.getBoundingClientRect().top;
    if (!(tabs.height && tabs.top > top + 200)) return;
    const h = Math.round(tabs.top - top);
    if (view.style.height === `${h}px` && view.signalWide === innerWidth) return;   // nothing moved: no late jump
    view.signalWide = innerWidth;
    view.style.height = `${h}px`;
    // a wide screen (iPad, sideways): an upright 9:16 column in the middle, like YouTube, not a cropped full-width video
    const wide = innerWidth > h * 0.75;
    view.style.width = wide ? `${Math.round(h * 9 / 16)}px` : '';
    view.style.margin = wide ? '0 auto' : '';
  };
  fit(); requestAnimationFrame(fit); setTimeout(fit, 400); addEventListener('resize', fit);   // again once the page has settled
}
function VShortsScreen(body) {
  const screen = body.closest('.screen'), locked = shortsLock;
  screen.classList.add('shorts-screen');
  screen.classList.toggle('shorts-locked', locked);
  const all = [];
  let more = null, busy = false, view = null, tagShown = false;
  // The "Shorts" mark shows once, on the first one, with a quick skewed wipe, then fades out of the way.
  const top = () => (locked ? `<button class="vshort-back" data-vshort-back aria-label="Back">${icon('back')}</button>` : tagShown ? '<span></span>' : (tagShown = true, '<b class="vshort-tag">Shorts</b>'));
  // Laid out like YouTube's: the mark, search and ⋯ at the top; Like, Dislike, Comments (with counts), Save, Share down
  // the side; the channel (avatar, name, Subscribe) and the title at the bottom. The poster is the full-size upright frame.
  const sideBtn = (act, glyph, label, ref) => `<button data-vaction="${act}" data-vref="${esc(ref)}" aria-label="${label}">${icon(glyph)}<span>${label}</span></button>`;
  const page = (v, ref) => `<article class="vshort-page" data-vid="${esc(v.id)}" data-sref="${ref}">
    <div class="vshort-poster">${img(shortPoster(v), '', true)}</div><span class="vshort-paused">${icon('play')}</span>
    <div class="vshort-overlay"><div class="vshort-top">${top()}<span class="vshort-top-btns">${locked ? '' : `<button data-vshort-search aria-label="Search">${icon('search')}</button>`}<button data-vaction="more" data-vref="${esc(ref)}" aria-label="More">${icon('more')}</button></span></div>
      <div class="vshort-side">${sideBtn('rate', 'thumbup', 'Like', ref)}${sideBtn('dislike', 'thumbdown', 'Dislike', ref)}${sideBtn('comments', 'comment', 'Comments', ref)}${sideBtn('save', 'bookmark', 'Save', ref)}${sideBtn('share', 'share', 'Share', ref)}</div>
      <div class="vshort-caption"><div class="vshort-chan"></div><p>${vtitle(v)}</p></div></div></article>`;
  // its channel and comment count (from its watch page), for the one you stay on (2.27: was this one and the next, at once)
  const fillMeta = pg => {
    if (!pg || pg.dataset.meta) return;
    pg.dataset.meta = '1';
    call('vWatch', pg.dataset.vid).then(w => {
      const row = $('.vshort-chan', pg);
      if (row && w.channel) {
        const who = `${avatarImg(w.channelArt, w.channel)}<b>${esc(w.channel)}</b>`;
        row.innerHTML = `${w.channelId ? `<button class="vshort-who" data-go="vchannel" data-arg="${esc(w.channelId)}">${who}</button><button class="vshort-sub ${w.subscribed ? 'on' : ''}" data-vshortsub="${esc(w.channelId)}">${w.subscribed ? 'Subscribed' : 'Subscribe'}</button>` : `<span class="vshort-who">${who}</span>`}`;
        row.dataset.name = w.channel; row.dataset.art = w.channelArt || '';
      }
      const n = String(w.commentsCount || '').replace(/\s*Comments?$/i, ''), c = $('[data-vaction="comments"] span', pg);
      if (c && n) c.textContent = n;
    }).catch(() => { pg.dataset.meta = ''; });
  };
  // The page most on screen is the one playing.
  const seen = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting && e.intersectionRatio >= 0.6) land(e.target); }), { threshold: [0.6] });
  const add = list => {
    const fresh = list.filter(s => !all.some(x => x.id === s.id));
    all.push(...fresh);
    const k = reg(fresh);
    view.insertAdjacentHTML('beforeend', fresh.map((v, i) => page(v, `${k}:${i}`)).join(''));
    view.querySelectorAll('.vshort-page:not([data-seen])').forEach(p => { p.dataset.seen = '1'; seen.observe(p); });
  };
  const land = el => {
    if (el.classList.contains('live')) return;
    if (view.querySelector('.vshort-page.live')) buzz('select');   // the next one snapped into place
    view.querySelectorAll('.vshort-page.live').forEach(p => p.classList.remove('live', 'paused'));
    el.classList.add('live');
    const r = fromRef(el.dataset.sref);
    if (r && r.track) playShort(r.track, el);
    // like and dislike counts on the side buttons (Return YouTube Dislike), once per Short
    if (!el.dataset.votes) {
      el.dataset.votes = '1';
      call('vVotes', el.dataset.vid).then(n => {
        if (!n) return;
        const put = (act, val) => { const b = $(`[data-vaction="${act}"] span`, el); if (b && val > 0) b.textContent = compact(val); };
        put('rate', n.likes); put('dislike', n.dislikes);
      }).catch(() => {});
    }
    setTimeout(() => { if (el.classList.contains('live')) fillMeta(el); }, 1000);   // swiping past costs nothing
    if (more && !busy && [...view.children].indexOf(el) >= all.length - 4) {   // near the end: the next page of Shorts
      busy = true;
      call('vShorts', more).then(x => { more = x.more; add(x.shorts); }).catch(() => { more = null; }).finally(() => { busy = false; });
    }
  };
  const draw = () => load(body, async () => {
    const start = shortsStart; shortsStart = null;
    if (locked) { body.innerHTML = '<div class="vshorts-view"></div>'; view = $('.vshorts-view', body); add(start || []); return; }
    const r = await call('vShorts');
    more = r.more;
    if (!(start || []).length && !r.shorts.length) {
      body.innerHTML = `<div class="vtop"><b>Shorts</b><button data-vrefresh aria-label="Refresh">${icon('refresh')}</button></div><p class="hint">No Shorts came back from YouTube. Try refreshing.</p>`;
      $('[data-vrefresh]', body).onclick = draw;
      return;
    }
    body.innerHTML = '<div class="vshorts-view"></div>';
    view = $('.vshorts-view', body);
    fitShorts(view);
    add([...(start || []), ...r.shorts]);
  });
  // hold anywhere on the playing Short: 2x while your finger is down, like YouTube. The feed can't scroll while held.
  let holdTimer = 0, held = false, holdAt = null;
  const holdEnd = () => {
    clearTimeout(holdTimer); holdAt = null;
    if (held) { send('videoHold', { on: false }); body.querySelectorAll('.vshort-page.fast').forEach(p => p.classList.remove('fast')); if (view) view.classList.remove('holding'); }
  };
  body.addEventListener('touchstart', e => {
    const page = e.target.closest('.vshort-page.live');
    if (!page || e.target.closest('button')) return;
    held = false; holdAt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    holdTimer = setTimeout(() => { held = true; page.classList.add('fast'); view.classList.add('holding'); send('videoHold', { on: true }); buzz(); }, 380);
  }, { passive: true });
  body.addEventListener('touchmove', e => {
    if (held) { if (e.cancelable) e.preventDefault(); return; }   // hard stop: no swiping to the next Short at 2x
    if (holdAt && Math.hypot(e.touches[0].clientX - holdAt.x, e.touches[0].clientY - holdAt.y) > 10) clearTimeout(holdTimer);
  }, { passive: false });
  body.addEventListener('touchend', holdEnd, { passive: true });
  body.addEventListener('touchcancel', holdEnd, { passive: true });
  // One tap pauses (a moment later, in case it's a double tap); a double tap likes, with a burst where you tapped.
  let lastTap = 0, tapTimer = 0;
  body.onclick = e => {
    if (held) { held = false; return; }
    if (e.target.closest('[data-vshort-back]')) { switchTab(shortsFrom); return; }
    const sub = e.target.closest('[data-vshortsub]');
    if (sub) { const row = sub.closest('.vshort-chan'); toggleSub({ id: sub.dataset.vshortsub, name: row.dataset.name, art: row.dataset.art || null }, sub).then(() => sub.classList.toggle('on', sub.textContent === 'Subscribed')).catch(err => toast(err.message)); return; }
    if (e.target.closest('[data-vshort-search]') && window.VIDEO_ONLY) return openSearch();
    if (e.target.closest('[data-vshort-search]')) { switchTab('video'); const form = $('.searchbox', stacks.video[0].el); if (form) { form.hidden = false; $('input', form).focus(); } return; }
    if (e.target.closest('button')) return;
    const p = e.target.closest('.vshort-page.live');
    if (!p) return;
    clearTimeout(tapTimer);
    if (Date.now() - lastTap < 260) { lastTap = 0; likeBurst(p, e.clientX, e.clientY); const r = fromRef(p.dataset.sref); if (r && r.track && (WSTATE.get(r.track.id) || {}).likeStatus !== 'LIKE') rateVideo(r.track, 'like'); return; }
    lastTap = Date.now();
    tapTimer = setTimeout(() => { p.classList.toggle('paused'); send('videoToggle'); }, 230);
  };
  draw();
}
async function playShort(v, el) {
  const playback = VS = { v, generation: ++nextVideoGeneration, short: el, related: [], queue: [], back: [] };
  videoLayout();
  if (!NATIVE) return;
  try {
    const r = await prioritisePlay(call('vPlay', v, { short: true }));
    if (VS !== playback) return;
    refreshHomeSubDots();
    // Shorts swipe in Signal's player only; in YouTube's player a Short opens on its own watch page
    // refused (or held): the Short opens on its own watch page in YouTube's player straight away (2.18; was a message)
    if (r.embed && r.why !== 'chosen') return playVideo(v, { preparedEmbed: r });
    if (r.embed) return toast("Shorts swipe in Signal's player. Watch this one in YouTube's player?", 'Watch', () => playVideo(v, { preparedEmbed: r }));
    send('playVideo', { video: { id: v.id, title: ORIG.get(v.id) || v.title, channel: v.channel || 'Shorts', art: `https://i.ytimg.com/vi/${v.id}/oar2.jpg` }, generation: playback.generation, url: r.url, start: 0, live: false });
    // the poster goes once the video is really playing (the app says so); 3 s at most if that word never comes
    setTimeout(() => { if (el.isConnected) el.classList.add('started'); }, 3000);
  } catch (e) { if (VS === playback) { if (e.diag) toast(e.message, 'Details', () => diagPanel(e.diag)); else showProblem(e.message, PROBLEM_ACTION[e.kind] || 'youtube', v.id); } }
}

function VSignedListScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const title = id === 'VLWL' ? 'Watch later' : id === 'VLLL' ? 'Liked videos' : id === 'FEnotifications' ? 'Notifications' : 'Playlist';
    setTitle(title);
    // 2.44 (Nozza): Liked videos and Watch later get Settings' aerospace bar (yellow title beside the outlined back button)
    if (id === 'VLLL' || id === 'VLWL') aeroTitleBar(body, 'vset-screen vlib-screen');
    const page = await call('vSignedPage', id), list = page.videos || [];
    // like YouTube's playlist page: its first picture behind the title, the count, and Play all
    body.innerHTML = `<div class="pl-head ${list[0] ? 'ambient' : ''}" ${list[0] ? ambient(list[0].art) : ''}>${list[0] ? img(list[0].art) : ''}<h1>${esc(title)}</h1><p class="hint">${list.length} videos</p>
      ${list.length ? `<button class="ch-sub" data-plplay>${icon('play')} Play all</button>` : ''}</div>
      <div class="vfeed">${list.length ? '' : '<p class="hint">Nothing here yet.</p>'}</div>`;
    if (list.length) listInParts($('.vfeed', body), list, vrow);
    const play = $('[data-plplay]', body);
    if (play) play.onclick = () => playVideo(list[0], { queue: list.slice(1) });
  });
}

function VSavedScreen(body, setTitle) {
  setTitle('Saved');
  aeroTitleBar(body, 'vset-screen vlib-screen');   // 2.44: the same bar as Settings
  load(body, async () => {
    const saved = await call('vSaved');
    body.innerHTML = `<h1 class="big">Saved on this phone</h1><div class="vfeed">${saved.length ? '' : '<p class="hint">Use Save on a video to keep it here.</p>'}</div>`;
    if (saved.length) listInParts($('.vfeed', body), saved, vcard, 4);
  });
}

// The home-screen icons Signal can switch to (ios/Signal/make-icons.js; previews are icon-<Name>.png).
const SIGNAL_ICONS = [['AppIcon', 'Header wedge'], ['TrackBeacon', 'Track beacon'], ['PassThrough', 'Pass through'], ['Afterglow', 'Afterglow'], ['Volt', 'Signal 2'], ['Classic', 'Beacon 05'], ['Beacon', 'Beacon'], ['Bars', 'Bars'], ['Wave', 'Wave'], ['CutPlay', 'Cut play'], ['Tower', 'Tower'], ['Eye', 'Eye'], ['Pulse', 'Pulse'], ['Blocks', 'Blocks'], ['Static', 'Static']];
// iOS answers after it asks you to confirm the change.
window.signalIconSet = async (name, ok) => {
  if (!ok) return toast("Couldn't change the icon.");
  await call('setVIcon', name);
  document.querySelectorAll('[data-vicon]').forEach(b => b.classList.toggle('on', b.dataset.vicon === name));
  document.querySelectorAll('.vicon-now').forEach(i => { i.src = `icon-${name}.png`; });
};
// The build on this phone, from the app itself (WebShell.swift sets window.APP_INFO): the same numbers as the
// SIGNALbuilds/Signal-<version>.ipa file name, so you can tell whether you're up to date.
const installedVersion = () => {
  const a = window.APP_INFO;
  return a && a.version ? `Signal ${a.version} (build ${a.build}) installed` : 'Signal preview (not the installed app)';
};
// 2.29: simpler words; "Signal only" is gone (it's the same as Signal now)
const PLAYER_NAMES = { signal: 'Signal', youtubeWifi: "YouTube's player on Wi-Fi", youtube: "YouTube's player" };
const PLAYER_ABOUT = {
  signal: 'No ads. Picture in picture and background play. If YouTube blocks a connection, Signal waits 30 minutes before asking again (longer if it keeps blocking).',
  youtubeWifi: "YouTube's own player on Wi-Fi, with its ads. Signal on mobile data.",
  youtube: "YouTube's own player everywhere, with its ads. No picture in picture or background play.",
};
async function playerPanel(redraw) {
  const [S, st, sponsors] = await Promise.all([call('vSettings').catch(() => ({})), call('vPlaybackStats').catch(() => null), call('vSponsorsOn').catch(() => true)]);
  const time = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const avg = st && st.started ? ` Started in ${(st.startMs / st.started / 1000).toFixed(1)} s on average (${st.started} plays).` : '';
  const problems = st ? [st.missingFormat && `${st.missingFormat} missing Signal's video format`, st.rateLimited && `${st.rateLimited} rate limited`, st.nativeStartFailed && `${st.nativeStartFailed} failed to start in Signal`, st.nativeInterrupted && `${st.nativeInterrupted} stopped during playback`, st.mediaForbidden && `${st.mediaForbidden} media requests were denied (403)`, st.signalFailed && `${st.signalFailed} earlier native failures`, st.slowStart && `${st.slowStart} exceeded the start check`, st.age && `${st.age} age-restricted`, st.unavailable && `${st.unavailable} unavailable`, st.network && `${st.network} couldn't reach YouTube`, st.youtubeFailed && `${st.youtubeFailed} didn't play in YouTube's player`].filter(Boolean) : [];
  const counts = st ? `Last 7 days: ${st.videoOpens} videos opened, ${st.refused} blocked by YouTube${st.refused ? ` (${st.refusedWifi} on Wi-Fi)` : ''}, ${st.heldOpens} opened while Signal was waiting.${avg}${problems.length ? ` Also: ${problems.join('; ')}.` : ''} More in Settings › Diagnostics.` : '';
  const sent = '';
  const held = st && st.heldUntil ? `<p class="hint vplayer-held">Signal paused stream requests until ${time(st.heldUntil)}.</p>` : '';
  const panel = openPanel('Player', `<div class="vplayer-choices" role="radiogroup">${Object.keys(PLAYER_NAMES).map(k => `<button role="radio" aria-checked="${k === S.player}" class="${k === S.player ? 'on' : ''}" data-vpmode="${k}"><b>${PLAYER_NAMES[k]}${k === 'signal' ? ' <em>default</em>' : ''}</b><small>${PLAYER_ABOUT[k]}</small></button>`).join('')}</div>${held}<button class="vlink vswitch ${sponsors ? 'on' : ''}" data-vsponsors role="switch" aria-checked="${!!sponsors}">${icon('next')}<span>Skip sponsor segments<small>Sponsor reads, self-promotion and subscribe reminders other viewers marked (SponsorBlock). One lookup per video you open.${st && st.reqSegments ? ` ${st.reqSegments} lookups, ${st.sponsorSkips || 0} skips in the last 7 days.` : ''}</small></span><i class="vtoggle"></i></button><p class="hint">${counts}</p>${sent ? `<p class="hint">${sent}</p>` : ''}`);
  $('[data-vsponsors]', panel).onclick = e => {
    const b = e.currentTarget, on = !b.classList.contains('on');
    b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); buzz();
    call('setVSponsors', on).catch(err => toast(err.message));
    if (NATIVE && VS) { if (on) loadSegments(VS); else send('videoSegments', { id: VS.v.id, segments: [] }); }
  };
  panel.querySelectorAll('[data-vpmode]').forEach(b => { b.onclick = async () => {
    const mode = await call('setVPlayer', b.dataset.vpmode).catch(() => S.player);
    panel.querySelectorAll('[data-vpmode]').forEach(x => { const on = x.dataset.vpmode === mode; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
    buzz(); redraw();
  }; });

}
// 2.24: Settings, behind the cog on the You tab (it used to sit at the bottom of the page). Only Signal's own settings:
// playback, Home, the app icon, and about (version, the YouTube note and its terms).
// 2.29: Settings › Diagnostics. Everything Signal knows about how videos have been going on this phone, in plain words,
// with Copy all (a readable summary plus the raw data, for Claude) and Clear log.
const LOG_TEXT = {
  launch: e => `App opened${e.version ? ` (${e.version})` : ''}`, net: e => (e.split != null ? (e.split ? 'Wi-Fi and mobile data both on: lookups and opening seconds use mobile data' : 'Lookups use the current connection') : `Connection: ${netName(e.from)} → ${netName(e.to)}`),
  cellAll: () => 'A Wi-Fi part was refused: playing this video fully over mobile data',
  download: () => 'Playlist download: looked up one video (1 request)', downloadFailed: e => `Playlist download failed${e.msg ? `: ${e.msg}` : ''}`,
  routeFallback: () => 'Video startup failed through the network handoff. Retrying on the normal connection.',
  lookupOther: e => `Refused on ${netName(e.from)}: asked again over ${netName(e.to)} (no wait)`,
  startNudge: () => 'Ready but not playing: started it',
  chatFirst: e => `Live chat: first page in ${(e.ms / 1000).toFixed(1)} s, ${e.n} messages${e.ended ? ', ended' : ''}${e.next ? '' : ', no next page'}`,
  chatFail: e => `Live chat failed${e.fails ? ` (${e.fails}×)` : ''}: ${e.msg}`,
  pipLeave: e => `Left the app: picture in picture ${e.possible ? 'possible' : 'not possible'} (${e.mode}${e.stashed ? ', tucked away' : ''}${e.playing ? ', playing' : ''})`,
  homeRefresh: () => 'Home refresh started', homeDrawn: () => 'Home feed drawn',
  loaderDrawn: e => `Custom loader drawn after ${e.ms} ms`,
  playFeedback: e => `Play feedback after ${e.ms} ms`, homeFrameGap: e => `Home scroll frame gap of ${e.ms} ms`,
  webRecovered: () => 'Web process terminated and Home reloaded', webCreated: () => 'Web view created',
  playTap: () => 'Playback requested',
  lookupSent: () => 'Stream lookup sent',
  lookupReturned: () => 'Stream lookup returned',
  playerReady: () => 'Player item ready',
  routeMedia: e => `${e.stage === 'playlist' ? 'Playlist' : 'Media'} over ${netName(e.route)}: ${e.status ? `HTTP ${e.status}` : 'connection failed'}`,
  lookup: e => (e.ok ? `Stream lookup OK${e.route === 'cell' ? ' over mobile data' : ''}${e.ms ? ` in ${e.ms} ms` : ''}${e.source ? ' (' + e.source + ')' : e.quiet ? ' (background)' : ''}` : `Stream lookup failed${e.route === 'cell' ? ' over mobile data' : ''}${e.source ? ' (' + e.source + ')' : e.quiet ? ' (background)' : ''}: ${DIAG_KIND[e.kind] || e.kind}${e.msg ? ` "${e.msg}"` : ''}`),
  staleResume: e => `Stream address expired after a long pause: fresh one asked for, from ${Math.floor((e.at || 0) / 60)}:${String((e.at || 0) % 60).padStart(2, '0')}`,
  settle: e => `First stream lookup waits ${(e.ms / 1000).toFixed(1)} s for startup requests to finish`,
  hold: e => `Waiting ${e.minutes} min before asking again${e.net ? ` on ${netName(e.net)}` : ''} (refusal ${e.n} in a row)`, play: e => (e.ok ? (e.player === 'offline' ? 'Played the copy on this phone (no request)' : `Played in ${e.player === 'youtube' ? "YouTube's player" : 'Signal'}`) : `Couldn't play: ${DIAG_KIND[e.kind] || e.kind}`),
  failed: e => `Shown as failed: ${e.msg || e.kind}`, wifiBack: () => 'Wi-Fi works again', wifiCheck: e => `Checked Wi-Fi with ${e.id}`, started: e => `First picture after ${(e.ms / 1000).toFixed(1)} s`,
  slowStart: e => `Nothing playing after 12 s${e.retried ? ' (second try)' : ''}`, playerError: e => `Signal's player stopped${e.afterStart ? ' during playback' : ' before starting'}${e.forbidden ? ' (403)' : ''}${e.msg ? `: ${e.msg}` : ''}`,
  youtubePlayerError: e => `YouTube's player error ${e.code}`,
};
const DAY_COLS = [['videoOpens', 'Opened'], ['videoLookups', 'Lookups'], ['refused', 'Blocked'], ['refusedWifi', 'on Wi-Fi'], ['heldOpens', 'While waiting'], ['reqPreviews', 'Previews'], ['reqPages', 'Pages'], ['reqTitles', 'Titles'], ['nativeStartFailed', "Didn't start"], ['slowStart', 'Slow'], ['unavailable', 'Unavailable'], ['network', 'No connection']];
// 2.41: how many requests Signal sends YouTube, averaged, at the top of Diagnostics: per video you open (the unit that
// says whether the request cuts work), per day over the last 7 days, and today, with a bar for each of those days.
// YouTube requests = stream lookups + pages + titles + feeds + live chat (SponsorBlock isn't YouTube and isn't counted).
const YT_REQ = ['reqStreams', 'reqPages', 'reqTitles', 'reqFeeds', 'reqChat', 'reqReports'];
// 2.44: watch time as people say it: 45s, 38m, 2h 14m, 31h
const watchTime = sec => { sec = Math.round(+sec || 0); if (sec < 60) return `${sec}s`; const m = Math.round(sec / 60); if (m < 60) return `${m}m`; const h = Math.floor(m / 60); return h >= 24 ? `${h}h` : `${h}h ${m % 60}m`; };
const hourName = h => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
// 3.1: a day on the phone's own calendar, n days ago (matches local.js dayKey; was UTC)
const vDayKey = (n = 0) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// 3.2 (Nozza): Diagnostics by build, not by day (several builds ship a day). Everything here was counted on this phone,
// per build: YouTube requests (playback = stream lookups; the rest = pages, titles, feeds, live chat), videos opened, watch
// time, answers reused (cache), failed requests, duplicates and retries. Builds from before 3.2 have no numbers.
const BUILD_CATS = [['reqStreams', 'Stream lookups', 'playback'], ['reqPages', 'Pages'], ['reqTitles', 'Titles'], ['reqFeeds', 'Feeds'], ['reqChat', 'Live chat'], ['reqReports', 'Watch reports']];   // 3.10: watch reports
function buildFigures(c) {
  c = c || {};
  const total = YT_REQ.reduce((n, k) => n + (+c[k] || 0), 0), playback = +c.reqStreams || 0, opens = +c.videoOpens || 0, hours = (+c.watchSec || 0) / 3600;
  const hits = +c.cacheHit || 0, misses = +c.cacheMiss || 0;
  return { total, playback, other: total - playback, opens, hours, perVideo: opens ? total / opens : null, perHour: hours >= 0.05 ? total / hours : null,
    playPerHour: hours >= 0.05 ? playback / hours : null, hitRate: hits + misses ? hits / (hits + misses) : null, hits, misses,
    failed: +c.reqFailed || 0, dup: +c.reqDup || 0, retry: +c.reqRetry || 0, previews: +c.reqPreviews || 0, segments: +c.reqSegments || 0, refused: +c.refused || 0 };
}
const fig = n => (n == null ? '–' : n >= 10 || Number.isInteger(n) ? String(Math.round(n)) : n.toFixed(1));
const buildName = x => (x.key === 'preview' ? 'Preview' : (x.v || x.key.split('+')[0]));
// the change from the build before, as a percentage; fewer requests is better (green), more is worse (red)
function vsPrev(cur, prev, lowerBetter = true) {
  if (cur == null || prev == null || !prev) return '<small class="vb-vs">no earlier build to compare</small>';
  const pct = (cur - prev) / prev * 100, good = lowerBetter ? pct <= 0 : pct >= 0;
  return `<small class="vb-vs ${Math.abs(pct) < 0.5 ? '' : good ? 'good' : 'bad'}">${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}% vs ${esc(fig(prev))}</small>`;
}
const sampleText = f => `${f.opens} video${f.opens === 1 ? '' : 's'} · ${watchTime(f.hours * 3600)} watched · ${f.total} requests${f.opens < 5 || f.hours < 0.25 ? ' · <b class="vb-small">small sample</b>' : ''}`;
function buildRate(d, selKey) {
  const builds = (d.builds || []).filter(x => Object.keys(x.c || {}).length);
  if (!builds.length) return `<section class="vrate vbuild"><h2 class="vstats-title">By build</h2><p>Nothing counted yet for this build (${esc(buildName({ key: d.build || 'preview' }))}). Numbers appear as you use Signal; builds before 3.2 weren’t counted per build.</p></section>`;
  const i = Math.max(0, builds.findIndex(x => x.key === selKey) >= 0 ? builds.findIndex(x => x.key === selKey) : builds.length - 1);
  const cur = builds[i], prev = builds[i - 1], f = buildFigures(cur.c), p = prev ? buildFigures(prev.c) : null;
  const measuresOverlap = Number(cur.b) >= 112 || Object.prototype.hasOwnProperty.call(cur.c, 'reqOverlap');
  const chips = builds.slice().reverse().map(x => `<button class="${x.key === cur.key ? 'on' : ''}" data-vbuild="${esc(x.key)}">${esc(buildName(x))}${x.key === d.build ? ' · this' : ''}</button>`).join('');
  const recent = builds.slice(Math.max(0, i - 7), i + 1).map(x => ({ x, f: buildFigures(x.c) }));
  const graph = (title, val, target) => {
    const vals = recent.map(r => val(r.f)), max = Math.max(1, target || 0, ...vals.filter(v => v != null));
    return `<div class="vb-graph"><h3>${title}</h3><div class="vb-bars">${target ? `<hr style="--h:${(target / max).toFixed(3)}" title="aim ${target}">` : ''}${recent.map((r, k) => `<i class="${r.x.key === cur.key ? 'on' : ''}" style="--h:${((vals[k] || 0) / max).toFixed(3)}"><em>${vals[k] == null ? '–' : esc(fig(vals[k]))}</em><u>${esc(buildName(r.x))}</u></i>`).join('')}</div></div>`;
  };
  const cats = BUILD_CATS.map(([k, n]) => [n, +cur.c[k] || 0]), maxCat = Math.max(1, ...cats.map(c => c[1]));
  const s = d.session, sf = s ? buildFigures(s.c) : null;
  return `<section class="vrate vbuild" aria-label="Requests by build">
    <h2 class="vstats-title">By build</h2>
    <div class="vb-chips" role="tablist">${chips}</div>
    <p class="vb-when">${esc(buildName(cur))}: first used ${esc(whenText(cur.first))}, last ${esc(whenText(cur.last))}</p>
    <div class="vrate-main"><b>${fig(f.perVideo)}</b><span>YouTube requests per video you open${vsPrev(f.perVideo, p && p.perVideo)}</span></div>
    <div class="vrate-main vrate-hour"><b class="${f.perHour != null && f.perHour <= 50 ? '' : 'over'}">${fig(f.perHour)}</b><span>requests per hour of watching<small>aim for about 50 · playback alone ${fig(f.playPerHour)}/hour</small>${vsPrev(f.perHour, p && p.perHour)}</span></div>
    <p class="vb-sample">Sample: ${sampleText(f)}</p>
    <div class="vrate-tiles"><div><b>${f.total}</b><span>YouTube requests${vsPrev(f.total, p && p.total)}</span></div><div><b>${f.opens}</b><span>videos opened</span></div><div><b>${watchTime(f.hours * 3600)}</b><span>watched</span></div></div>
    <div class="vrate-tiles"><div><b>${f.playback}</b><span>playback (stream lookups${f.previews ? `, ${f.previews} previews` : ''})</span></div><div><b>${f.other}</b><span>everything else</span></div><div><b>${f.hitRate == null ? '–' : `${Math.round(f.hitRate * 100)}%`}</b><span>cache hits (${f.hits} of ${f.hits + f.misses})</span></div></div>
    <div class="vrate-tiles"><div><b>${f.failed}</b><span>failed${f.total ? ` (${Math.round(f.failed / f.total * 100)}%)` : ''}</span></div><div><b>${f.dup}</b><span>${esc(measuresOverlap ? d.labels.duplicates : d.labels.legacyDuplicates)}</span></div><div><b>${f.retry}</b><span>retries after a failure</span></div></div>
    <p>${esc(d.labels.overlap)}: ${measuresOverlap ? (+cur.c.reqOverlap || 0) : esc(d.labels.unmeasured)}</p>
    <div class="vb-cats">${cats.map(([n, v]) => `<div><span>${esc(n)}</span><i style="--w:${(v / maxCat).toFixed(3)}"></i><b>${v}</b></div>`).join('')}</div>
    <p>Also: SponsorBlock ${f.segments} (not YouTube) · blocked by YouTube ${f.refused}${cur.c.videoLookups ? ` (${fig(100 * f.refused / cur.c.videoLookups)} per 100 stream lookups)` : ''}</p>
    ${cur.pages ? '<div class="vb-cats">' + Object.entries(cur.pages).sort((a,b) => b[1] - a[1]).map(([label, count]) => `<div><span>${esc(label)}</span><i></i><b>${esc(String(count))}</b></div>`).join('') + '</div>' : ''}
    ${graph('Requests per video, by build', r => r.perVideo)}
    ${graph('Requests per watch hour, by build', r => r.perHour, 50)}
  </section>
  <section class="vrate vbuild vsession" aria-label="Measurement session">
    <h2 class="vstats-title">This measurement</h2>
    ${s ? `<p class="vb-when">Since ${esc(whenText(s.at))}${s.build ? ` (started on ${esc(buildName({ key: s.build }))})` : ''}</p>
    <div class="vrate-tiles"><div><b>${fig(sf.perVideo)}</b><span>requests per video</span></div><div><b class="${sf.perHour != null && sf.perHour <= 50 ? '' : 'over'}">${fig(sf.perHour)}</b><span>per watch hour (aim 50)</span></div><div><b>${sf.total}</b><span>requests</span></div></div>
    <p class="vb-sample">Sample: ${sampleText(sf)}</p>` : '<p>No measurement yet.</p>'}
    <button class="vbtn ghost" data-vsess-reset>Start a new measurement</button>
    <p>Starts counting again from now. Builds and earlier measurements stay (${(d.sessions || []).length} kept).</p>
  </section>`;
}
// 2.44 (Nozza: "cool for humans"): what you've watched in Signal, from this phone only (no requests)
function watchStats(d) {
  const w = d.watch || { total: 0, top: [], hours: [] }, days = d.days || [];
  const today = vDayKey(), since = vDayKey(6);
  const sec = day => +((days.find(x => x.day === day) || {}).watchSec) || 0;
  const week = days.filter(x => x.day >= since).reduce((n, x) => n + (+x.watchSec || 0), 0);
  let streak = 0; for (let i = 0; i < 14 && sec(vDayKey(i)) >= 60; i++) streak++;
  const skips = days.filter(x => x.day >= since).reduce((n, x) => n + (+x.sponsorSkips || 0), 0);
  const fav = w.top[0], maxTop = Math.max(1, ...w.top.map(t => t.sec));
  const hours = w.hours || [], maxH = Math.max(1, ...hours), peak = hours.some(Boolean) ? hours.indexOf(Math.max(...hours)) : -1;
  return `<section class="vrate vstats" aria-label="Your watching">
    <h2 class="vstats-title">Your watching</h2>
    <div class="vrate-tiles"><div><b>${watchTime(sec(today))}</b><span>today</span></div><div><b>${watchTime(week)}</b><span>last 7 days</span></div><div><b>${watchTime(w.total)}</b><span>all time</span></div></div>
    ${fav ? `<div class="vstats-fav">${avatarImg(fav.art, fav.name)}<span><small>Favourite YouTuber</small><b>${esc(fav.name)}</b><small>${watchTime(fav.sec)} watched</small></span></div>
    <div class="vstats-top">${w.top.slice(1).map((t, i) => `<div><span><em>${i + 2}</em>${esc(t.name)}</span><i style="--w:${(t.sec / maxTop).toFixed(3)}"></i><b>${watchTime(t.sec)}</b></div>`).join('')}</div>` : '<p>Your favourite YouTuber shows up once you’ve watched a few videos.</p>'}
    <div class="vstats-hours" aria-label="When you watch">${hours.map((n, h) => `<i class="${h === peak ? 'peak' : ''}" style="--h:${(n / maxH).toFixed(3)}"></i>`).join('')}</div>
    <div class="vstats-axis"><u>12 am</u><u>6 am</u><u>12 pm</u><u>6 pm</u><u>11 pm</u></div>
    <div class="vrate-tiles vstats-facts"><div><b>${peak >= 0 ? hourName(peak) : '–'}</b><span>peak hour</span></div><div><b>${streak}</b><span>day streak</span></div><div><b>${skips}</b><span>sponsors skipped (7 days)</span></div></div>
    <p>${w.videos || 0} videos in your history${w.since ? ` · counting since ${esc(new Date(w.since).toLocaleDateString([], { day: 'numeric', month: 'short' }))}` : ''}</p>
  </section>`;
}
// 3.2 (Nozza): Statistics, from Profile: what you've watched (moved out of Diagnostics). Read from the phone, no requests.
function VStatsScreen(body, setTitle) {
  setTitle('Statistics');
  aeroTitleBar(body);
  return load(body, async () => {
    const d = await call('vDiagnostics');
    body.innerHTML = `<h1 class="big">Statistics</h1>${watchStats(d)}`;
  });
}
function VDiagScreen(body, setTitle) {
  setTitle('Diagnostics');
  aeroTitleBar(body);   // 2.42 (Nozza): the title lives in a full aerospace banner, not under it
  let pulled = false, selBuild = null;
  const draw = () => load(body, async () => {
    const d = await call('vDiagnostics');
    const row = (k, val) => `<div class="vdiag-row"><span>${esc(k)}</span><b>${esc(String(val))}</b></div>`;
    const conn = n => { const x = (d.networks || {})[n] || {}; return `played ${whenText(x.ok)}, blocked ${whenText(x.refused)}`; };
    const hold = d.hold && d.hold.active ? `until ${whenText(d.hold.until)}` : 'not waiting';
    const a = d.app || {};
    const log = d.log.slice(0, 120).map(e => `<div class="vdiag-log"><time>${esc(new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }))}</time><span>${esc((LOG_TEXT[e.ev] || (() => e.ev))(e))}</span><small>${esc(netName(e.route || e.net) + (e.routeEstimated ? ' (estimated)' : ''))}${e.id ? ` · ${esc(e.id)}` : ''}</small></div>`).join('');
    const days = (d.builds || []).slice().reverse().map(x => `<tr><th>${esc(buildName(x))}</th>${DAY_COLS.map(([k]) => `<td>${+x.c[k] || 0}</td>`).join('')}<td>${x.c.started ? (x.c.startMs / x.c.started / 1000).toFixed(1) : '–'}</td></tr>`).join('');
    body.innerHTML = `<h1 class="big">Diagnostics</h1>
      <div data-vbuilds>${buildRate(d, selBuild)}</div>
      <div class="vdiag-top"><button class="vbtn" data-diag-all>Copy all</button><button class="vbtn ghost" data-diag-clear>Clear log</button></div>
      <section class="signal-settings-page"><h2>Right now</h2><div class="vdiag-rows">
        ${row('Connection', netName(d.net))}${row('Player setting', PLAYER_NAMES[d.mode] || d.mode)}${row('Waiting before asking YouTube', hold)}
        ${row('Wi-Fi', conn('wifi'))}${row('Mobile data', conn('cell'))}
        ${row('Watch reports (last 7 days)', `${d.watchReports.reqReports} attempted, ${d.watchReports.reportsAccepted} accepted, ${d.watchReports.reportsFailed} failed`)}
        ${row('Previews', 'Cached streams only')}${row('Wi-Fi recovery', 'Checked on the next play')}
        ${[1, 5, 60].map((minutes, i) => row(`Requests in the last ${minutes} min`, d.recentRequests[i])).join('')}</div></section>
      <section class="signal-settings-page"><h2>Per build</h2><div class="vdiag-table"><table><tr><th>Build</th>${DAY_COLS.map(([, n]) => `<th>${esc(n)}</th>`).join('')}<th>Start s</th></tr>${days || '<tr><td>No builds counted yet</td></tr>'}</table></div></section>
      <section class="signal-settings-page"><h2>What happened (newest first)</h2>${log || '<p class="hint">Nothing logged yet.</p>'}</section>
      <section class="signal-settings-page"><h2>App and phone</h2><div class="vdiag-rows">
        ${row('Signal', a.version ? `${a.version} (build ${a.build})` : 'preview')}${row('iOS', a.os || '?')}${row('Phone', a.device || '?')}${row('Time zone', d.tz || '?')}
        ${row('Running since', new Date(d.startedAt).toLocaleString())}${row('YouTube account', d.account ? (d.account.signedIn ? `signed in (checked ${whenText(d.account.checkedAt)})` : 'signed out') : 'not checked yet')}
        ${row('Settings', `autoplay ${d.settings.autoplay ? 'on' : 'off'}, skip sponsors ${d.settings.sponsors ? 'on' : 'off'}, hide Shorts ${d.settings.hideShorts ? 'on' : 'off'}, learn ${d.settings.learn ? 'on' : 'off'}`)}
        ${row('Saved on the phone', `${d.caches.kept} answers, ${d.caches.streams} stream addresses, ${d.caches.titles} titles, Home from ${whenText(d.caches.home)}`)}
        ${row('Title lookups (10 min)', `${d.caches.titleLookups10m} of 20`)}${row('Library', `${d.library.watched} watched, ${d.library.saved} saved, ${d.library.subs} subscriptions`)}</div></section>`;
    $('[data-diag-all]', body).onclick = () => {
      const text = [`Signal diagnostics ${new Date(d.now).toISOString()}`, ...[...body.querySelectorAll('.vdiag-row')].map(r => `${r.children[0].textContent}: ${r.children[1].textContent}`),
        '', 'Log (newest first):', ...d.log.slice(0, 200).map(e => `${new Date(e.t).toISOString()} ${netName(e.route || e.net)}${e.routeEstimated ? ' (estimated)' : ''} ${(LOG_TEXT[e.ev] || (() => e.ev))(e)}${e.id ? ` ${e.id}` : ''}`),
        '', 'Raw:', JSON.stringify(d)].join('\n');
      copyText(text);
    };
    $('[data-diag-clear]', body).onclick = async () => { await call('vClearLog').catch(() => {}); draw(); };
    // 3.2: the version picker redraws the build card only (no reload), and a new measurement keeps everything else
    const wire = () => {
      const box = $('[data-vbuilds]', body); if (!box) return;
      box.querySelectorAll('[data-vbuild]').forEach(b => { b.onclick = () => { selBuild = b.dataset.vbuild; box.innerHTML = buildRate(d, selBuild); wire(); }; });
      const rs = $('[data-vsess-reset]', box);
      if (rs) rs.onclick = async () => { rs.disabled = true; await call('vResetSession').catch(() => {}); draw(); };
    };
    wire();
  });
  draw();
  // 2.42: one of the pages that may be pulled down at the top: it reads the numbers again (nothing is asked of YouTube)
  const screen = body.closest('.screen');
  if (screen && !pulled) { pulled = true; screen.classList.add('vpull-ok'); pullToRefresh(screen, body, () => draw()); }
}
// 2.41/2.42: a pushed page whose bar is the aerospace header (stars and streaks the whole way, border E under it) with
// its yellow title beside the outlined back button: Settings and Diagnostics
function aeroTitleBar(body, cls = 'vset-screen') {
  const scr = body.closest('.screen'), bar = scr && $('.topbar', scr);
  if (!window.VIDEO_ONLY || !bar) return;
  scr.classList.add(...cls.split(' ')); bar.classList.add('aero-head'); bar.dataset.aero = 'home';
  if (window.signalAero) requestAnimationFrame(() => window.signalAero.attach(bar));
}
// 2.45: how many Customisation styles differ from the defaults (Nozza's picks)
const fxCount = () => { if (!window.SFX) return 'Defaults'; const n = Object.keys(SFX.DEFAULTS).filter(k => SFX.prefs[k] !== SFX.DEFAULTS[k]).length; return n ? `${n} changed` : 'Defaults'; };
function VSettingsScreen(body, setTitle) {
  setTitle('Settings');
  // 2.41 (Nozza's approved design C): the page's own bar is the aerospace header (stars and streaks the whole way,
  // border E under it) with the yellow Settings title beside the outlined back button
  aeroTitleBar(body);
  const draw = () => load(body, async () => {
    const [S, sponsors] = await Promise.all([call('vSettings').catch(() => ({})), call('vSponsorsOn').catch(() => true)]);
    const sw = (key, on, ic, label, sub = '') => `<button class="vlink vswitch ${on ? 'on' : ''}" ${key} role="switch" aria-checked="${!!on}">${icon(ic)}<span>${label}${sub ? `<small>${sub}</small>` : ''}</span><i class="vtoggle"></i></button>`;
    body.innerHTML = `<h1 class="big">Settings</h1>
      <section class="signal-settings-page vset-group"><h2>Playback</h2>
        <button class="vlink" data-vplayer>${icon('video')}<span>Player</span><small class="vcount">${esc(PLAYER_NAMES[S.player] || 'Signal')}</small>${icon('back')}</button>
        ${sw('data-vsetauto', S.autoplay !== false, 'next', 'Autoplay')}
        ${sw('data-vsponsors', sponsors, 'shuffle', 'Skip sponsors', 'SponsorBlock')}
        <button class="vlink" data-go="vdiag">${icon('info')}<span>Diagnostics</span>${icon('back')}</button></section>
      <section class="signal-settings-page vset-group"><h2>Home</h2>
        ${sw('data-vhideshorts', S.hideShorts, 'shorts', 'Hide Shorts')}
        ${sw('data-vsetlearn', S.learn !== false, 'bulb', 'Learn from what I watch')}</section>
      <section class="signal-settings-page vset-group"><h2>Look</h2>
        ${NATIVE || PREVIEW ? `<button class="vlink" data-vicons>${icon('grid')}<span>App icon</span><img class="vicon-now" src="icon-${esc(S.icon || 'AppIcon')}.png" alt="">${icon('back')}</button>` : ''}
        <button class="vlink" data-go="vcustom"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" fill="currentColor"/><path d="M19 15l.7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7z" fill="currentColor"/></svg><span>Customisation</span><small class="vcount">${fxCount()}</small>${icon('back')}</button></section>`;   // 2.45: the motion pack's styles (custom.js)   // 2.42 (Nozza): About is gone (the version is at the foot of Profile), so the page fits without scrolling
    body.querySelectorAll('[data-ext]').forEach(b => { b.onclick = () => send('open', { url: b.dataset.ext }); });
    const flip = b => { const on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); buzz(); return on; };
    $('[data-vplayer]', body).onclick = () => playerPanel(draw);
    $('[data-vsetauto]', body).onclick = e => {
      vAutoOn = flip(e.currentTarget);
      call('setVAutoplay', vAutoOn).catch(() => {});
      if (NATIVE) send('videoAutoplay', { on: vAutoOn });
      document.querySelectorAll('[data-vauto]').forEach(b => { b.classList.toggle('on', vAutoOn); const t = $('span', b); if (t) t.textContent = `Autoplay ${vAutoOn ? 'on' : 'off'}`; });
    };
    $('[data-vsponsors]', body).onclick = e => {
      const on = flip(e.currentTarget);
      call('setVSponsors', on).catch(err => toast(err.message));
      if (NATIVE && VS) { if (on) loadSegments(VS); else send('videoSegments', { id: VS.v.id, segments: [] }); }
    };
    $('[data-vhideshorts]', body).onclick = e => {
      const on = flip(e.currentTarget);
      setNoShorts(on);
      call('setVHideShorts', on).catch(err => toast(err.message));
      if (videoHomeRedraw) videoHomeRedraw();
    };
    $('[data-vsetlearn]', body).onclick = e => { call('setVLearn', flip(e.currentTarget)).catch(err => toast(err.message)); };
    const icons = $('[data-vicons]', body);
    if (icons) icons.onclick = async () => {
      const cur = (await call('vSettings').catch(() => ({}))).icon || 'AppIcon';
      const panel = openPanel('App icon', `<div class="signal-icon-grid">${SIGNAL_ICONS.map(([k, label]) => `<button class="${k === cur ? 'on' : ''}" data-vicon="${k}"><img src="icon-${k}.png" alt=""><span>${label}</span></button>`).join('')}</div>`);
      panel.querySelectorAll('[data-vicon]').forEach(b => { b.onclick = () => { if (NATIVE) send('setIcon', { name: b.dataset.vicon }); else window.signalIconSet(b.dataset.vicon, true); }; });
    };
  });
  draw();
}

let refreshVideoProfile = () => {};
function VYouScreen(body) {
  const screen = body.closest('.screen');
  screen.classList.add('vyou-screen');
  // Account refreshes can replace the header, so bind scrolling once to the screen.
  hideHeaderOnScroll(screen, screen);
  const draw = () => load(body, async () => {
    const acct = await call('vProfileAccount');
    // 3.8: built hidden at launch, so only the history kept on the phone; YouTube's copy when you open You (switchTab)
    const historyRequest = call('vHistory', tab !== 'vyou').catch(() => []);
    const [S, history] = await Promise.all([call('vSettings').catch(() => ({})), call('vHistory', true).catch(() => [])]);
    // 3.22: Playlists is always here (your own, kept on this phone; your YouTube ones inside it when signed in)
    const myLists = (await call('vLists').catch(() => [])).length;
    const historyContent = list => list.length ? `<div class="row-scroll">${vlist(list.slice(0, 12), vsmall, false)}</div>` : '<p class="hint">Videos you watch will appear here.</p>';
    body.innerHTML = `<div class="aero-ext" data-aero="profile"><div class="vhead"><div class="vtop signal-you-top"><button data-vaccount>${acct ? 'Accounts' : 'Sign in'} ${icon('back')}</button><span class="head-btns"><button data-go="vnotifications" aria-label="Notifications">${icon('bell')}</button><button data-vsearch aria-label="Search">${icon('search')}</button><button data-go="vsettings" aria-label="Settings">${icon('cog')}</button></span></div></div>
      <div class="signal-you-profile">${avatarImg(null, acct?.name || 'You')}<div><h1>${esc(acct?.name || 'You')}</h1><small>${acct ? 'YouTube account' : 'Watch as a guest'}</small></div></div>
      <div class="signal-you-links"><button class="btn" data-vaccount>${acct ? 'Manage account' : 'Sign in to YouTube'}</button></div></div>
      <section class="signal-you-history"><div class="signal-section-title"><button data-go="vhistory">History ${icon('back')}</button></div><div data-profile-history>${historyContent(history)}</div></section>
      <section class="signal-you-library"><h2>Library</h2>
        <button class="vlink" data-go="vsaved">${icon('bookmark')}<span>Saved</span>${icon('back')}</button>
        <button class="vlink" data-go="vstats">${icon('stats')}<span>Statistics</span>${icon('back')}</button>
        <button class="vlink" data-go="vplaylists">${icon('queue')}<span>Playlists</span><small class="vcount">${myLists || ''}</small>${icon('back')}</button>
        ${acct ? `<button class="vlink" data-go="vplaylist" data-arg="VLLL">${icon('heart')}<span>Liked videos</span>${icon('back')}</button>
          <button class="vlink" data-go="vplaylist" data-arg="VLWL">${icon('clock')}<span>Watch later</span>${icon('back')}</button>` : ''}</section>
      <p class="vyou-version">${esc(window.APP_INFO && window.APP_INFO.version ? `Signal ${window.APP_INFO.version}` : 'Signal preview')}</p>
`;
    let checkingAccount = false;
    body.querySelectorAll('[data-vaccount]').forEach(b => { b.onclick = async () => {
      if (checkingAccount) return;
      checkingAccount = true;
      try {
        if (!acct && await call('vProfileAccount', true)) {
          if (body.isConnected) draw();
        } else if (body.isConnected) send('googleSignIn');
      } finally { checkingAccount = false; }
    }; });
    const historyElement = $('[data-profile-history]', body);
    let shownHistory = JSON.stringify(history.slice(0, 12).map(v => v.id)), refresh = 0;
    const updateHistory = async promise => {
      const request = ++refresh, list = await promise;
      if (request !== refresh || !historyElement.isConnected) return;
      const key = JSON.stringify(list.slice(0, 12).map(v => v.id));
      if (key !== shownHistory) { shownHistory = key; historyElement.innerHTML = historyContent(list); }
    };
    refreshVideoProfile = () => updateHistory(call('vHistory').catch(() => []));
    updateHistory(historyRequest);
    $('[data-vsearch]', body).onclick = () => { if (window.VIDEO_ONLY) return openSearch(); switchTab('video'); const form = $('.searchbox', stacks.video[0].el); if (form) { form.hidden = false; $('input', form).focus(); } };
  });
  draw();
}

window.signalAccountChanged = () => {
  if (window.orbitLocal.forgetAccount) window.orbitLocal.forgetAccount();
  moreSeen.clear();
  WSTATE.clear();
  if (VS) VS.related = [];
  for (const key of ['video', 'vshorts', 'vsubs', 'vyou']) {
    for (const s of stacks[key]) s.el.remove();
    stacks[key] = [];
  }
  switchTab(tab);
  if (tab !== 'vyou') push(ROOTS.vyou, 'vyou');
};

window.signalCreate = () => sheet('<div class="sheet-title">Create</div>', [
  ['Upload video', 'upload'], ['Create a Short', 'short'], ['Go live', 'live']],
  act => { if (act) send('open', { url: act === 'live' ? 'https://www.youtube.com/live_dashboard' : 'https://www.youtube.com/upload' }); });

function VResultsScreen(q) {
  return (body, setTitle) => {
    // 2.31, like YouTube's results: the search bar stays at the top (back, the query, ✕ to start again) with chips to
    // narrow the results. The chips only filter what came back: no extra requests.
    const screen = body.closest('.screen'), bar = screen && $('.topbar', screen);
    if (window.VIDEO_ONLY && bar && !$('.vsr-field', bar)) {
      bar.classList.add('vsr-bar');
      const t = $('.topbar-title', bar); if (t) t.remove();
      // 2.38: the same field as the search page: no icon inside, the query, and the yellow ✕ inside on the right
      bar.insertAdjacentHTML('beforeend', `<div class="vsr-field" role="button" tabindex="0" aria-label="Search"><span>${esc(q)}</span><button class="vsr-clear" aria-label="New search">${icon('close')}</button></div>`);
      $('.vsr-field', bar).onclick = e => openSearch(e.target.closest('.vsr-clear') ? '' : q);
    }
    // 2.42 (Nozza): Results is one of the pages you can pull down at the top: it searches again (one request, yours)
    let pulled = false, stopPager = null;
    const draw = (fresh = false) => load(body, async () => {
      setTitle(q);
      if (stopPager) { stopPager(); stopPager = null; }
      const r0 = await call(fresh ? 'vSearchAgain' : 'vSearch', q);
      const r = { ...r0, videos: [...r0.videos], shorts: [...r0.shorts], playlists: [...(r0.playlists || [])] };   // pages added below don't touch the kept copy
      // 3.19: playlists, like YouTube's results (they came with the same answer; opening one is its one page load)
      const plTile = p => `<button class="ch-playlist" data-go="vplist" data-arg="${esc(p.id)}"><span class="ch-pl-art">${img(p.art)}<em>${icon('queue')}${esc((p.count || '').replace(/\s*videos?$/i, ''))}</em></span>
          <span class="vtext"><b>${esc(p.title)}</b><small>${esc([p.by, 'Playlist'].filter(Boolean).join(' · '))}</small></span></button>`;
      const plList = list => list.length ? `<div class="vsr-playlists">${list.map(plTile).join('')}</div>` : '';
      let chipNow = 'all';
      const watched = new Set(r.watched || []);
      const hits = r.channels.length ? `<div class="vchan-hits">${r.channels.map(c => `<button class="vchan-hit" data-go="vchannel" data-arg="${esc(c.id)}">${avatarImg(c.art, c.name)}<span><b>${esc(c.name)}</b><small>${esc(c.subs)}</small></span>${icon('back')}</button>`).join('')}</div>` : '';
      // 2.38: All, Videos, Shorts, Unwatched always (Shorts even when none came back); Live only when something is live
      const CHIPS = [['all', 'All'], ['videos', 'Videos'], ['shorts', 'Shorts'], ...(r.playlists.length ? [['playlists', 'Playlists']] : []), ['unwatched', 'Unwatched'], ...(r.videos.some(v => v.live) ? [['live', 'Live']] : [])];
      const feed = chip => {
        if (chip === 'shorts') return r.shorts.length ? `<div class="vshorts-grid">${shortsRail(r.shorts, 'vsearch-rail vsearch-all-shorts')}</div>` : '<p class="hint">No Shorts for this search.</p>';
        if (chip === 'videos') return vlist(r.videos.filter(v => !v.live)) || '<p class="hint">No videos found.</p>';
        if (chip === 'unwatched') return vlist(r.videos.filter(v => !watched.has(v.id))) || '<p class="hint">You\'ve watched all of these.</p>';
        if (chip === 'live') return vlist(r.videos.filter(v => v.live)) || '<p class="hint">Nothing live.</p>';
        if (chip === 'playlists') return plList(r.playlists) || '<p class="hint">No playlists for this search.</p>';
        // All: like YouTube's, the first playlists sit among the top results (after the third video), the rest further down
        return `${hits}${vlist(r.videos.slice(0, 3))}${plList(r.playlists.slice(0, 2))}${shortsRail(r.shorts, 'vsearch-rail')}${vlist(r.videos.slice(3, 10))}${plList(r.playlists.slice(2))}${vlist(r.videos.slice(10)) || (r.videos.length ? '' : '<p class="hint">No videos found.</p>')}`;
      };
      body.innerHTML = `<h1 class="title left vq">${esc(q)}</h1>
        ${window.VIDEO_ONLY ? `<div class="vtopics vsr-chips">${CHIPS.map(([k, n], i) => `<button class="${i ? '' : 'on'}" data-vsr="${k}">${n}</button>`).join('')}</div>` : ''}
        <div class="vfeed">${feed('all')}</div>`;
      // 2.39 (Nozza): the filters join the bar, so the header (status bar, field, filters) is one aerospace header like
      // Home's: stars and streaks all the way down to border E, labels over the streaks in black
      const chipRow = $('.vsr-chips', body);
      if (window.VIDEO_ONLY && bar && chipRow) {
        bar.querySelectorAll('.vsr-chips').forEach(x => x.remove());
        bar.append(chipRow);
        bar.classList.add('aero-head'); bar.dataset.aero = 'home';
        if (window.signalAero) requestAnimationFrame(() => window.signalAero.attach(bar));
      }
      const chipButtons = () => (chipRow || body).querySelectorAll('[data-vsr]');
      chipButtons().forEach(b => { b.onclick = () => {
        const side = window.signalMoves ? signalMoves.side(b, '[data-vsr]') : 0;
        selectSignalTab(b, '[data-vsr]');
        chipNow = b.dataset.vsr;
        $('.vfeed', body).innerHTML = feed(b.dataset.vsr);
        if (screen) screen.scrollTop = 0;
        if (window.signalMoves) signalMoves.content($('.vfeed', body), side);
      }; });
      const vq = $('.vq', body);
      if (window.VIDEO_ONLY && vq) { vq.setAttribute('role', 'button'); vq.onclick = () => openSearch(q); }
      // 3.1 (Nozza): more results as you near the end, one page per request (a failed page stops it)
      let more = r0.more;
      const seen = new Set(r.videos.map(v => v.id)), seenS = new Set(r.shorts.map(v => v.id)), seenP = new Set(r.playlists.map(p => p.id));
      const keep = { all: () => true, videos: v => !v.live, unwatched: v => !watched.has(v.id), live: v => v.live };
      if (more && screen) stopPager = scrollPager(screen, 900, async () => {
        const feedEl = $('.vfeed', body);
        if (!more || !feedEl || chipNow === 'shorts' || chipNow === 'playlists') return;
        const p = await call('vSearchMore', more).catch(() => null);
        more = p ? p.more : null;
        if (!p || !feedEl.isConnected) return;
        const fresh = p.videos.filter(v => v && !seen.has(v.id) && seen.add(v.id));
        r.videos.push(...fresh);
        r.shorts.push(...(p.shorts || []).filter(v => v && !seenS.has(v.id) && seenS.add(v.id)));
        const freshP = (p.playlists || []).filter(x => x && !seenP.has(x.id) && seenP.add(x.id));
        r.playlists.push(...freshP);
        feedEl.insertAdjacentHTML('beforeend', vlist(fresh.filter(keep[chipNow] || keep.all)) + (chipNow === 'all' ? plList(freshP) : ''));
      });
    });
    const done = draw();
    if (screen && !pulled) { pulled = true; screen.classList.add('vpull-ok'); pullToRefresh(screen, body, () => draw(true)); }
    return done;
  };
}

// The watch page, laid out like YouTube's: the player fixed at the top (the app's native view sits over .wposter), and
// underneath, scrolling: title, views and "...more" (the description panel), the channel with Subscribe, the action pills,
// the comments card (the comments panel) and Up next, which keeps loading as you scroll.
function WatchScreen(v) {
  return (body, setTitle) => {
    setTitle(v.channel || '');
    const screen = body.closest('.screen');
    const playback = VS;
    const isCurrent = () => body.isConnected && VS === playback;
    screen.classList.add('watch-screen');
    screen.classList.toggle('lookup-pending', !!playback?.loading);
    setGlow(screen, v.id);
    const poster = `<div class="wtopbar aero-play" data-aero="play"></div><button class="wposter" data-vreplay aria-label="Play"><span class="wpip">${icon('pip')}<small>Playing in picture in picture</small></span></button><button class="wdown" data-wdown aria-label="Close the video">${icon('down')}</button>`;
    const updateDetails = html => {
      const watch = $('.watch', body);
      if (!watch) return;
      // the title you're already reading stays put when it's the same; the rest fades in under it
      const old = watch.querySelector('.whead'), draft = document.createElement('template');
      draft.innerHTML = html;
      const fresh = draft.content.querySelector('.whead');
      while (old && old.nextElementSibling) old.nextElementSibling.remove();
      if (old && fresh && $('.wtitle', old).textContent === fresh.querySelector('.wtitle').textContent) {
        const meta = $('.wmeta', old), now = fresh.querySelector('.wmeta');
        if (meta.innerHTML !== now.innerHTML) { meta.innerHTML = now.innerHTML; meta.classList.add('wfresh'); }
        fresh.remove();
      } else if (old) old.remove();
      for (const n of draft.content.children) if (!n.matches('.whead, .wnext')) n.classList.add('wfresh');
      watch.append(draft.content);
    };
    const head = (t, meta) => `<button class="whead" data-wdesc><h1 class="wtitle" data-vt="${esc(v.id)}">${esc(ORIG.get(v.id) || t)}</h1><span class="wmeta">${esc(meta)} <b>...more</b></span></button>`;
    // What the tapped card already knows shows at once; the rest fills in.
    const fill = async () => {
      body.innerHTML = `<div class="watch" data-vid="${esc(v.id)}">${poster}${head(v.title, [v.views, v.ago].filter(Boolean).join('  '))}${skeleton(window.VIDEO_ONLY ? 'watch' : undefined, v.channelId && safeImg(v.channelArt) ? `<button class="wrow-ch" data-go="vchannel" data-arg="${esc(v.channelId)}" aria-label="${esc(v.channel)}">${avatarImg(v.channelArt, v.channel)}</button>` : '')}</div>`;
      let w;
      try { w = await call('vWatch', v.id); } catch (e) { if (isCurrent()) { body.innerHTML = `<div class="watch" data-vid="${esc(v.id)}">${poster}${head(v.title, '')}${errBox(e.message)}</div>`; $('[data-retry]', body).onclick = fill; } return; }
      if (!isCurrent()) return;
      if (playback?.v.id === v.id) {
        const seen = new Set([v.id]);
        w = { ...w, related: w.related.filter(item => !seen.has(item.id) && seen.add(item.id)) };
        playback.related = w.related;
      }
      WSTATE.set(v.id, w);
      const isLive = !!(w.live || v.live);
      // The visible comment card below loads the first page once.   // warm: the first page is ready when you open the comments (a live stream shows its chat instead)
      if (NATIVE && (w.chapters || []).length) send('videoChapters', { id: v.id, chapters: w.chapters.map(c => ({ title: c.title, start: c.start })) });
      if (NATIVE && (w.related || [])[0]) send('videoUpNext', { id: v.id, art: safeImg(videoArt(w.related[0])) || '' });   // 2.22: "More videos" picture
      if (NATIVE && (w.heat || []).length) send('videoHeat', { id: v.id, heat: w.heat, replayed: w.replayed || [] });
      const subbed = w.subscribed != null ? w.subscribed : (await call('subs').catch(() => [])).some(s => s.id === w.channelId);
      if (!isCurrent()) return;
      const me = { ...v, ...w, art: v.art }, watchRef = `${reg([me])}:0`;
      const pill = (act, glyph, label) => `<button data-vaction="${act}" data-vref="${watchRef}">${icon(glyph)}<span>${label}</span></button>`;
      if (window.VIDEO_ONLY) {
        // Signal 2.21, the layout from the user's screenshots: the title; the channel's handle, likes, views and age on one
        // line; the channel's picture and Subscribe on the left of one row with the actions as icons on the right; the
        // comments card with a "Comment…" field.
        const likesOn = w.likeStatus === 'LIKE', dislikesOn = w.likeStatus === 'DISLIKE';
        const ib = (act, glyph, label, on = false, count = false) => `<button class="${on ? 'on' : ''}${count ? ' wcounted' : ''}" data-vaction="${act}" data-vref="${watchRef}" aria-label="${label}">${icon(glyph)}${count ? `<span class="wcount" data-wcount="${act}" aria-hidden="true"></span>` : ''}</button>`;
        const metaLine = [w.handle || w.channel, w.likes && /\d/.test(w.likes) ? `${w.likes} likes` : '', (w.shortViews || w.views || '').replace(/(\d)\s*K\b/, '$1k'), isLive ? '' : w.ago || w.date].filter(Boolean).join('  ');
        updateDetails(`${head(w.title || v.title, metaLine)}
        <div class="wrow">${w.channelId ? `<button class="wrow-ch" data-go="vchannel" data-arg="${esc(w.channelId)}" aria-label="${esc(w.channel)}">${avatarImg(w.channelArt, w.channel)}</button>
          <button class="wsub ${subbed ? 'on' : ''}" data-vsub>${subbed ? 'Subscribed' : 'Subscribe'}</button>` : ''}
          <span class="wicons">${ib('like', 'likeO', 'Like', likesOn, true)}${ib('dislike', 'dislikeO', 'Dislike', dislikesOn, true)}${ib('share', 'shareO', 'Share')}${ib('save', 'bookmarkO', 'Save')}${ib('more', 'more', 'More')}</span></div>
        ${isLive && w.liveChat ? `<button class="wcomments wcomments-card wlive-chat" data-wlivechat><span><b>Live chat</b><small>${icon('live')}Live</small></span>
          <span class="wcomment-field wcomment-top"><span class="wtop-comment">Tap to follow the chat</span></span></button>` : `<button class="wcomments wcomments-card" data-vaction="comments" data-vref="${watchRef}"><span><b>Comments</b><small>${esc((w.commentsCount || '').replace(/\s*Comments?$/i, ''))}</small></span>
          <span class="wcomment-field"><span class="vav wme">?</span><span>Comment…</span></span></button>`}
        <div class="wnext">${w.related.length ? '' : '<p class="hint">Nothing suggested.</p>'}</div>`);
        if (w.related.length) listInParts($('.wnext', body), w.related, vcard, 3);
        if (isLive) { const h = $('.whead', body); if (h) h.insertAdjacentHTML('afterbegin', '<span class="wlive-badge"><i></i>LIVE</span>'); }
        const lc = $('[data-wlivechat]', body);
        if (lc) {
          lc.onclick = () => showLiveChat(w);
          // the chat's first page now: the card shows the latest message, and the panel opens full
          chatPeek(w).then(() => {
            const m = w.chat && w.chat.messages[w.chat.messages.length - 1], field = $('.wcomment-field', lc);
            if (m && field) field.innerHTML = `${avatarImg(m.art, m.author)}<span class="wtop-comment"><b>${esc(m.author)}</b> ${chatText(m)}</span>`;
          });
        }
        call('vAccount').then(a => { if (window.SFX) SFX.signedIn = !!a; const me = $('.wme', body); if (me && a && a.name) me.textContent = a.name.trim().charAt(0).toUpperCase(); else if (me) me.textContent = ''; }).catch(() => {});
        markSaved(body);
        w.votes = { was: w.likeStatus || 'INDIFFERENT', likeText: w.likes && /\d/.test(w.likes) ? w.likes : '', likeN: /^\d+$/.test(w.likes || '') ? +w.likes : null, disText: '', disN: null };
        paintVotes(v.id);
      } else
      body.innerHTML = `<div class="watch" data-vid="${esc(v.id)}">${poster}
        ${head(w.title || v.title, [w.shortViews || w.views, w.ago || w.date].filter(Boolean).join('  '))}
        ${w.channelId ? `<div class="wchannel"><button class="wchannel-main" data-go="vchannel" data-arg="${esc(w.channelId)}">${avatarImg(w.channelArt, w.channel)}<b>${esc(w.channel)}</b><small>${esc((w.subs || '').replace(/\s*subscribers?$/i, ''))}</small></button>
          <button class="wsub ${subbed ? 'on' : ''}" data-vsub>${subbed ? 'Subscribed' : 'Subscribe'}</button></div>` : ''}
        <div class="wactions"><span class="wlike"><button class="${w.likeStatus === 'LIKE' ? 'on' : ''}" data-vaction="like" data-vref="${watchRef}">${icon('thumbup')}<span>${esc(w.likes || 'Like')}</span></button><i></i><button class="${w.likeStatus === 'DISLIKE' ? 'on' : ''}" data-vaction="dislike" data-vref="${watchRef}" aria-label="Dislike">${icon('thumbdown')}<span class="wdis"></span></button></span>
          ${pill('share', 'share', 'Share')}${pill('save', 'bookmark', 'Save')}<button class="wauto ${vAutoOn ? 'on' : ''}" data-vauto>${icon('play')}<span>Autoplay ${vAutoOn ? 'on' : 'off'}</span></button>${pill('more', 'more', 'More')}</div>
        <button class="wcomments" data-vaction="comments" data-vref="${watchRef}"><span><b>Comments</b><small>${esc((w.commentsCount || '').replace(/\s*Comments?$/i, ''))}</small></span><span class="wcomment-first">Tap to read the comments</span></button>
        <div class="wnext">${vlist(w.related) || '<p class="hint">Nothing suggested.</p>'}</div></div>`;
      if (playback?.v.id === v.id && playback.diag) placeDiag(playback);   // 2.29: the failure box survives the page filling in
      // The first comment on the card, like YouTube.
      // dislikes, like the browser extensions (Return YouTube Dislike)
      call('vVotes', v.id).then(r => {
        const el = $('.wdis', body); if (el && r && r.dislikes != null) el.textContent = compact(r.dislikes);
        const vt = w.votes;
        if (!vt) return;
        if (r && r.dislikes != null) vt.disN = r.dislikes; else vt.disText = '–';
        if (!vt.likeText && vt.likeN == null) { if (r && r.likes != null) vt.likeN = r.likes; else vt.likeText = '–'; }
        paintVotes(v.id);
      }).catch(() => { const vt = w.votes; if (!vt) return; if (vt.disN == null) vt.disText = '–'; if (!vt.likeText && vt.likeN == null) vt.likeText = '–'; paintVotes(v.id); });
      if (!isLive) call('vComments', v.id).then(r => {
        const c = r.comments[0], el = $('.wcomment-first', body); if (c && el) el.innerHTML = `${avatarImg(c.art, c.author)}<span>${esc(c.body)}</span>`; else if (el && r.off) el.textContent = 'Comments are turned off.';
        // 2.42 (Nozza, like YouTube's): the comments card previews the most liked top-level comment (its author's picture
        // and up to two lines), in place of the "Comment…" field; the card and what tapping it does are unchanged
        const field = $('.wcomments-card .wcomment-field', body), top = topComment(r.comments);
        if (field && top) { field.classList.add('wcomment-top'); field.innerHTML = `${avatarImg(top.art, String(top.author || '').replace(/^@/, ''))}<span class="wtop-comment">${esc(top.body)}</span>`; }
        else if (field && r.off) { field.classList.add('wcomment-top'); field.innerHTML = '<span class="wtop-comment">Comments are turned off.</span>'; }
      }).catch(() => {});
      // 3.0 (Nozza): Up next loads more only when you tap More (it used to load as you scrolled near the end)
      let more = w.relatedMore;
      screen.onscroll = null;
      const wn = $('.wnext', body);
      if (more && wn) {
        wn.insertAdjacentHTML('afterend', '<button class="vbtn wmore" data-wmore>More</button>');
        const mb = $('[data-wmore]', body);
        mb.onclick = async e => {
          e.stopPropagation();
          if (mb.disabled) return;
          mb.disabled = true; mb.textContent = 'Loading…';
          try {
            const r = await call('vRelated', more); more = r.more;
            if (!isCurrent()) return;
            const seen = new Set([v.id, ...playback.related.map(y => y.id)]);
            const fresh = r.videos.filter(x => !seen.has(x.id) && seen.add(x.id));
            playback.related.push(...fresh);
            finishParts(wn);
            wn.insertAdjacentHTML('beforeend', vlist(fresh));
          } catch { more = null; }
          if (more) { mb.disabled = false; mb.textContent = 'More'; } else mb.remove();
        };
      }
      body.onclick = async e => {
        if (e.target.closest('[data-vreplay]')) return playVideo(me, { replace: true });
        if (e.target.closest('[data-wdesc]')) return showDescription(v, w);
        if (e.target.closest('[data-vauto]')) {
          vAutoOn = !vAutoOn;
          const b = e.target.closest('[data-vauto]'); b.classList.toggle('on', vAutoOn); $('span', b).textContent = `Autoplay ${vAutoOn ? 'on' : 'off'}`;
          call('setVAutoplay', vAutoOn).catch(() => {});
          return toast(vAutoOn ? 'Autoplay is on' : 'Autoplay is off');
        }
        const s = e.target.closest('[data-vsub]');
        if (s) { await toggleSub({ id: w.channelId, name: w.channel, art: w.channelArt }, s); s.classList.toggle('on', s.textContent === 'Subscribed'); }
        return null;
      };
    };
    fill();
  };
}

const subscriptionJobs = new Map();
function toggleSub(ch, btn) {
  if (subscriptionJobs.has(ch.id)) return subscriptionJobs.get(ch.id);
  const job = performToggleSub(ch, btn);
  subscriptionJobs.set(ch.id, job);
  const clear = () => { if (subscriptionJobs.get(ch.id) === job) subscriptionJobs.delete(ch.id); };
  job.then(clear, clear);
  return job;
}
async function performToggleSub(ch, btn) {
  // what the button shows is the truth (signed in it comes from YouTube); a failure says why instead of doing nothing
  const on = btn ? /Subscribed/.test(btn.textContent) : (await call('subs')).some(s => s.id === ch.id);
  if (on && !(await confirmBox(`Unsubscribe from ${ch.name}?`, 'Their new videos stop showing in your feed.', 'Unsubscribe'))) return;
  const paint = sub => { if (btn) { if (window.SFX) SFX.subChanged(btn, sub); btn.textContent = sub ? 'Subscribed' : 'Subscribe'; btn.classList.toggle('on', sub); btn.classList.toggle('primary', !sub); } };   // 2.45: SFX plays the change (motion.js)
  paint(!on); buzz(on ? 'light' : 'success');   // at once; YouTube confirms in the background
  try { await call(on ? 'unsubscribe' : 'subscribe', on ? ch.id : ch); } catch (e) { paint(on); buzz('error'); toast(`Couldn't ${on ? 'unsubscribe' : 'subscribe'}: ${e.message}`); return; }
  if (btn) { btn.textContent = on ? 'Subscribe' : 'Subscribed'; btn.classList.toggle('primary', on); }
  // 3.0 (Nozza): Home isn't reloaded after a subscribe or unsubscribe (one request each); it picks the change up on its next refresh
}

// A channel, laid out like YouTube's: banner, avatar and name (✓ when verified), handle, subscribers · videos, the about
// line and the links line (both open About with the links), Subscribe, then the tabs the channel really has (Home,
// Videos, Shorts, Live, Playlists, Posts; Shorts hidden with Hide Shorts). It opens on Home: the channel's own shelves.
function VChannelScreen(id) {
  return (body, setTitle) => {
  // 2.43 (Nozza's channel design C, thinner): a compact aerospace strip through the outlined back button only, border E,
  // then the channel's own artwork; no title row in the bar
  aeroTitleBar(body, 'vch-screen');
  return load(body, async () => {
    const [c, subs] = await Promise.all([call('vChannel', id), call('subs').catch(() => [])]);
    setTitle(c.name);
    if (!window.VIDEO_ONLY) {
      call('vSeenChannel', id, (c.videos || []).map(v => v.id)).catch(() => {});
      document.querySelectorAll(`[data-chdot="${CSS.escape(id)}"] .chdot`).forEach(d => d.remove());
    }
    const subbed = subs.some(s => s.id === id);
    const known = ['Home', 'Videos', 'Shorts', 'Live', 'Shows', 'Playlists', 'Posts'];
    const tabs = ((c.tabs || []).length ? c.tabs.map(t => t.title) : ['Videos', 'Playlists', 'Posts']).filter((t, i, l) => known.includes(t) && l.indexOf(t) === i && !(t === 'Shorts' && vNoShorts));
    if (!tabs.includes('Home')) tabs.unshift('Home');
    if (!tabs.includes('Videos')) tabs.splice(tabs.includes('Home') ? 1 : 0, 0, 'Videos');
    const paramsOf = t => ((c.tabs || []).find(x => x.title === t) || {}).params;
    const first = tabs.includes('Home') ? 'Home' : 'Videos';
    body.innerHTML = `<div class="ch">${safeImg(c.banner) ? `<div class="ch-banner" style="background-image:url('${esc(safeImg(c.banner))}')"></div>` : ''}
      <div class="ch-head">${avatarImg(c.art, c.name)}<div><h1>${esc(c.name)}${c.verified ? `<span class="ch-ok" aria-label="Verified">${icon('check')}</span>` : ''}</h1><p>${esc(c.handle)}</p><p>${esc([c.subs, c.count].filter(Boolean).join(' · '))}</p></div></div>
      ${c.about ? `<button class="ch-about" data-chabout>${esc(c.about.split('\n')[0])} <b>...more</b></button>` : ''}
      ${c.linksText ? `<button class="ch-links" data-chabout>${icon('link')}<b>${esc(c.linksText)}</b></button>` : ''}
      <button class="ch-sub ${subbed ? 'on' : ''}" data-vsub>${subbed ? 'Subscribed' : 'Subscribe'}</button>
      <div class="ch-tabs">${tabs.map(t => `<button class="${t === first ? 'on' : ''}" data-chtab="${t}">${t}</button>`).join('')}</div>
      <div class="ch-body"></div></div>`;
    let out = $('.ch-body', body);
    let posts = [];
    // a list with Latest / Popular / Oldest (Videos, Live): the first order comes with the tab, the others by token
    let sortCtx = null, stopPager = null;
    const scroller = body.closest('.screen') || body;
    const listTab = async (latest, sorts, order = 'Latest', what = 'videos', latestMore = null, target = out) => {
      const again = sortCtx && sortCtx.target === target && $('.ch-sorts', target);
      const mine = sortCtx = { latest, sorts, what, latestMore, target, busy: true };
      let dim = 0;
      if (stopPager) { stopPager(); stopPager = null; }
      // another order: its chip is on with the tap; the list you see stays until the new one is in, and dims if that takes a moment
      if (again) {
        const chip = $(`[data-chsort="${order}"]`, target), old = $('.ch-list', target);
        selectSignalTab(chip, '[data-chsort]');
        chip.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: stillMotion() ? 'auto' : 'smooth' });
        finishParts(old); old.classList.add('fi');
        dim = setTimeout(() => { if (sortCtx === mine) old.classList.add('waiting'); }, 90);
      }
      // Experimental 0.6: also YouTube's two filters on a channel with members-only videos
      else target.innerHTML = `<div class="ch-sorts">${['Latest', 'Popular', 'Oldest', 'Members only', 'Public'].filter(s => s === 'Latest' || sorts[s]).map(s => `<button class="${s === order ? 'on' : ''}" data-chsort="${s}">${s}</button>`).join('')}</div><div class="ch-list">${skeleton(window.VIDEO_ONLY ? 'vrows' : undefined)}</div>`;
      const box = $('.ch-list', target);
      try {
        let list = latest, more = latestMore;
        if (order !== 'Latest') { const r = await call('vChannelSorted', id, sorts[order]); list = r.videos; more = r.more; }
        if (order === 'Members only') list = list.map(v => ({ ...v, members: true }));
        clearTimeout(dim);
        if (!box.isConnected || target !== out || sortCtx !== mine) return;   // you've moved on: only the last tap counts
        const dimmed = box.classList.contains('waiting');
        box.classList.remove('waiting');
        vrowOwn = true;
        if (list.length) listInParts(box, list, vrow); else box.innerHTML = `<p class="hint">No ${what}.</p>`;
        vrowOwn = false;
        mine.busy = false;
        if (again && !dimmed && !stillMotion() && box.animate) box.animate([{ opacity: .6 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' });
        if (order === 'Latest') sortsAhead(mine);
        // 3.1: Latest, Popular and Oldest keep going as you scroll, a page per request (a failed page stops it)
        const seen = new Set(list.map(v => v.id));
        mine.page = () => { if (more) stopPager = scrollPager(scroller, 900, async () => {
          if (!more || !box.isConnected) return;
          const r = await call('vChannelSorted', id, more).catch(() => null);
          more = r ? r.more : null;
          if (!r || !box.isConnected) return;
          const fresh = r.videos.filter(v => v && !seen.has(v.id) && seen.add(v.id));
          if (order === 'Members only') fresh.forEach(v => { v.members = true; });
          finishParts(box);
          vrowOwn = true; box.insertAdjacentHTML('beforeend', vlist(fresh, vrow)); vrowOwn = false;
        }); };
        mine.page();
      } catch (e) { clearTimeout(dim); if (box.isConnected && sortCtx === mine) { box.classList.remove('waiting'); box.innerHTML = `<p class="hint">${esc(e.message)}</p>`; } }
    };
    // Popular and Oldest are what you tap next on a channel: fetched one after the other once its videos are in, while you're
    // still on them. The rest starts when your finger lands on it. (These are Signal's own requests, which YouTube can
    // refuse: at most these two ahead per channel, each kept half an hour, and none after a refusal.)
    const sortsAhead = ctx => setTimeout(async () => {
      for (const name of ['Popular', 'Oldest']) {
        if (!window.VIDEO_ONLY || !ctx.sorts[name] || sortCtx !== ctx || !body.isConnected || scroller.hidden) return;
        try { await call('vChannelSorted', id, ctx.sorts[name]); } catch { return; }
      }
    }, 500);
    const tabAhead = t => (t === 'Playlists' ? call('vChannelPlaylists', id) : t === 'Posts' ? call('vChannelPosts', id) : t === 'Shows' ? call('vChannelShows', id, paramsOf(t)) : ['Shorts', 'Live'].includes(t) ? call('vChannelTab', id, paramsOf(t)) : null);
    if (window.VIDEO_ONLY) body.ontouchstart = e => {
      const s = e.target.closest('[data-chsort]:not(.on)'), t = e.target.closest('.ch-tabs [data-chtab]:not(.on)');
      const token = s && sortCtx && sortCtx.sorts[s.dataset.chsort];
      const early = token ? call('vChannelSorted', id, token) : t && !pages.has(t.dataset.chtab) ? tabAhead(t.dataset.chtab) : null;
      if (early) early.catch(() => {});   // the tap itself says what went wrong
    };
    const shelfRow = (title, html) => `<section class="ch-shelf"><h2 class="sh">${esc(title)}</h2><div class="row-scroll">${html}</div></section>`;
    const render = {
      Home: async target => {
        const r = await call('vChannelTab', id, paramsOf('Home'), true);
        const shelves = [...r.shelves];
        if (!shelves.some(s => /^videos$/i.test(s.title)) && c.videos?.length) {
          shelves.push({ title: 'Videos', videos: c.videos, channels: [] });
        }
        const channelTile = (v, ref) => `<button class="vsmall" data-video="${ref}" data-vid="${esc(v.id)}"><div class="vthumb">${img(videoArt(v))}${badge(v)}${bar(v)}</div><span class="ct">${vtitle(v)}</span><span class="cs">${esc([v.views, v.ago].filter(Boolean).join(' · '))}</span></button>`;
        const parts = shelves.map(s => {
          const videos = s.videos.map(v => ({ ...v, channel: v.channel || c.name, channelId: v.channelId || id }));
          if (/^videos$/i.test(s.title) && videos.length) {
            vrowOwn = true;
            const rows = vlist(videos.slice(0, 6), vrow);
            vrowOwn = false;
            return `<section class="ch-shelf ch-upload-list"><h2 class="sh"><button data-chtab="Videos">${esc(s.title)}<span aria-hidden="true">›</span></button></h2>${rows}</section>`;
          }
          return shelfRow(s.title, videos.length ? vlist(videos.slice(0, 12), channelTile) : s.channels.map(chanCard).join(''));
        });
        if (!vNoShorts) r.shortShelves.forEach(s => parts.splice(Math.min(1, parts.length), 0, shortsRail(s.shorts, 'ch-rail')));
        target.innerHTML = parts.join('') || '<p class="hint">Nothing on this channel’s Home yet.</p>';
      },
      // 2.21: no Popular / Oldest chips came with the channel (an answer without them): the Videos tab is asked once
      // more on its own before showing Latest alone
      Videos: async target => {
        let sorts = c.sorts || {};
        if (!sorts.Popular && !sorts.Oldest && !c.sortsAsked && (c.videos || []).length >= 2) {
          c.sortsAsked = true;
          out.innerHTML = `<div class="ch-list">${skeleton(window.VIDEO_ONLY ? 'vrows' : undefined)}</div>`;
          const r = await call('vChannelTab', id, paramsOf('Videos') || 'EgZ2aWRlb3PyBgQKAjoA').catch(() => null);
          if (r && r.sorts && (r.sorts.Popular || r.sorts.Oldest)) c.sorts = sorts = r.sorts;
          if (r && r.videos && r.videos.length > (c.videos || []).length) { c.videos = r.videos; c.more = r.more; }
          if (target !== out) return;   // another tab was opened meanwhile
        }
        return listTab(c.videos, sorts, 'Latest', 'videos', c.more, target);
      },
      Shorts: async target => {
        const r = await call('vChannelTab', id, paramsOf('Shorts'));
        target.innerHTML = r.shorts.length ? `<div class="ch-shorts">${vlist(r.shorts, (v, ref) => `<button class="vshort-tile" data-vshort="${ref}" data-vid="${esc(v.id)}">${img(v.art)}<span>${vtitle(v)}</span>${v.views ? `<em>${esc(v.views)}</em>` : ''}</button>`)}</div>` : '<p class="hint">No Shorts.</p>';
      },
      Live: async target => { const r = await call('vChannelTab', id, paramsOf('Live')); if (target === out) return listTab(r.videos, r.sorts, 'Latest', 'streams', r.more, target); },
      Shows: async target => {
        const list = await call('vChannelShows', id, paramsOf('Shows'));
        list.forEach(s => SHOWS.set(s.id, { ...s, by: s.by || c.name, channelId: id }));
        target.innerHTML = list.length ? `<div class="show-grid">${list.map(s => `<button class="show-tile" data-go="vshow" data-arg="${esc(s.id)}"><span class="vthumb">${img(s.art)}${s.count ? `<span class="vbadge">${esc(s.count)}</span>` : ''}</span><b>${esc(s.title)}</b></button>`).join('')}</div>` : '<p class="hint">No shows.</p>';
      },
      Playlists: async target => {
        const list = await call('vChannelPlaylists', id);
        target.innerHTML = list.length ? list.map(p => `<button class="ch-playlist" data-go="vplist" data-arg="${esc(p.id)}"><span class="ch-pl-art">${img(p.art)}<em>${icon('queue')}${esc((p.count || '').replace(/\s*videos?$/i, ''))}</em></span>
          <span class="vtext"><b>${esc(p.title)}</b><small>${esc(c.name)} · Playlist</small></span></button>`).join('') : '<p class="hint">No playlists.</p>';
      },
      Posts: async target => {
        const list = await call('vChannelPosts', id);
        if (target !== out) return;
        posts = list;
        const vids = list.filter(p => p.video).map(p => p.video), k = reg(vids);
        // like YouTube's posts: ⋮ (Share, Report), the text (times of day stay text), every picture in a swipeable row,
        // polls, a video; then likes, Share and the comment count, which opens the post's comments
        out.innerHTML = list.length ? list.map((p, i) => `<article class="ch-post" data-post="${i}"><div class="ch-post-head">${avatarImg(p.art || c.art, p.author || c.name)}<span><b>${esc(p.author || c.name)}</b><small>${esc(p.ago)}</small></span><button class="ch-post-more" data-postmore aria-label="More">${icon('more')}</button></div>
          ${p.body ? `<p>${linkify(p.body, false)}</p>` : ''}
          ${(p.images || []).length > 1 ? `<div class="ch-post-imgs">${p.images.map(u => `<div class="ch-post-img">${img(u)}</div>`).join('')}</div>` : p.image ? `<div class="ch-post-img">${img(p.image)}</div>` : ''}
          ${p.poll ? `<div class="ch-poll">${p.poll.choices.map(t => `<div class="ch-poll-row">${esc(t)}</div>`).join('')}${p.poll.votes ? `<small>${esc(p.poll.votes)}</small>` : ''}</div>` : ''}
          ${p.video ? vrow(p.video, `${k}:${vids.indexOf(p.video)}`) : ''}
          <div class="ch-post-acts"><span>${icon('thumbup')}${esc(p.likes)}</span><span>${icon('thumbdown')}</span><i></i><button data-postshare aria-label="Share">${icon('share')}</button>${p.detail ? `<button data-postcomments aria-label="Comments">${icon('comment')}<b>${esc(p.comments)}</b></button>` : ''}</div></article>`).join('') : '<p class="hint">No posts.</p>';
      },
    };
    // A tab you've been on is kept as you left it: coming back to it is instant.
    const pages = new Map();
    let shown = null;
    const showTab = async t => {
      if (stopPager) { stopPager(); stopPager = null; }
      const ctx = sortCtx && sortCtx.target === out ? sortCtx : null;
      if (shown && !out.failed && !out.classList.contains('pending') && !$('.sk', out) && !(ctx && ctx.busy)) {
        finishParts($('.ch-list', out));
        out.classList.remove('content-ready');
        pages.set(shown, { el: out, ctx });
      }
      shown = t; sortCtx = null;
      const kept = pages.get(t);
      if (kept) {
        out.replaceWith(kept.el);
        out = kept.el; sortCtx = kept.ctx;
        if (sortCtx) sortCtx.page();
        refreshBars();
        return;
      }
      const target = document.createElement('div');
      target.className = 'ch-body pending';
      target.innerHTML = skeleton();
      out.replaceWith(target);
      out = target;
      try { await render[t](target); } catch (err) { target.failed = true; target.innerHTML = `<p class="hint">${esc(err.message)}</p>`; }
      if (target === out) { target.classList.remove('pending'); target.classList.add('content-ready'); }
    };
    body.onclick = async e => {
      const pe = e.target.closest('[data-post]'), post = pe && posts[+pe.dataset.post];
      if (post && e.target.closest('[data-postcomments]')) return showVideoComments({ id: '' }, { title: 'Post comments', fetch: tok => call('vPostComments', post.detail, tok) });
      if (post && e.target.closest('[data-postshare]')) return send('share', { postId: post.id });
      if (post && e.target.closest('[data-postmore]')) {
        return sheet(`<div class="sheet-title">${esc(post.author || c.name)}<small>${esc(post.ago)}</small></div>`, [['Share', 'share'], ['Open on YouTube', 'open'], ['Report', 'report']], act => {
          if (act === 'share') send('share', { postId: post.id });
          if (act === 'open' || act === 'report') send('open', { url: `https://www.youtube.com/post/${post.id}` });   // reporting is done on YouTube
        });
      }
      const t = e.target.closest('[data-chtab]');
      if (t) {
        const selected = $('.ch-tabs [data-chtab="' + t.dataset.chtab + '"]', body);
        if (selected?.classList.contains('on')) return;
        const side = window.signalMoves ? signalMoves.side(selected, '[data-chtab]') : 0;
        selectSignalTab(selected, '.ch-tabs button');
        selected?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: stillMotion() ? 'auto' : 'smooth' });
        const drawn = showTab(t.dataset.chtab);
        if (window.signalMoves) signalMoves.content(out, side);
        return drawn;
      }
      const s = e.target.closest('[data-chsort]'); if (s && s.classList.contains('on')) return null; if (s && sortCtx) return listTab(sortCtx.latest, sortCtx.sorts, s.dataset.chsort, sortCtx.what, sortCtx.latestMore, sortCtx.target);
      // 2.44 (Nozza): the bio opens in place, all of it, pushing the page down by as many lines as it needs; its links
      // (and the channel's link list) open as usual. "Show less" folds it back.
      if (e.target.closest('[data-chabout]') && (c.about || (c.links || []).length)) {
        const at = $('.ch-about', body) || $('.ch-links', body);
        const chLink = t => esc(t).replace(/\b(https?:\/\/[^\s<]+|www\.[^\s<]+)/g, u => `<button class="vlinkout" data-vopen="${/^http/.test(u) ? u : `https://${u}`}">${u}</button>`);
        const open = document.createElement('div');
        open.className = 'ch-about-open';
        open.innerHTML = `${c.about ? `<p class="vdesc-text">${chLink(c.about)}</p>` : ''}
          ${(c.links || []).map(u => `<button class="vlink ch-link" data-vopen="${esc(u)}">${icon('link')}<span>${esc(u.replace(/^https?:\/\/(www\.)?/, ''))}</span></button>`).join('')}
          <button class="ch-less" data-chless>Show less</button>`;
        at.before(open);
        body.querySelectorAll('.ch-about, .ch-links').forEach(x => { x.style.display = 'none'; });
        return null;
      }
      if (e.target.closest('[data-chless]')) {
        $('.ch-about-open', body)?.remove();
        body.querySelectorAll('.ch-about, .ch-links').forEach(x => { x.style.removeProperty('display'); });
        return null;
      }
      if (e.target.closest('[data-chabout]')) {
        openPanel(esc(c.name), `${c.about ? `<p class="vdesc-text">${linkify(c.about)}</p>` : ''}
          ${(c.links || []).length ? `<h3 class="sh">Links</h3>${c.links.map(u => `<button class="vlink" data-vopen="${esc(u)}">${icon('link')}<span>${esc(u.replace(/^https:\/\/(www\.)?/, ''))}</span></button>`).join('')}` : ''}
          <p class="hint">${esc([c.handle, c.subs, c.count].filter(Boolean).join(' · '))}</p>`);
        return null;
      }
      const sub = e.target.closest('[data-vsub]');
      if (sub) { await toggleSub({ id, name: c.name, art: c.art }, sub); sub.classList.toggle('on', sub.textContent === 'Subscribed'); }
      const o = e.target.closest('[data-vopen]'); if (o) send('open', { url: o.dataset.vopen });
      return null;
    };
    showTab(first);
  });
  };
}

// Experimental 0.6: a show, like YouTube's own page for one: its picture, what it is, Play (carrying on where you were),
// the season picker and the episodes, which play on in order.
const SHOWS = new Map();   // id -> the tile it was opened from
function VShowScreen(ref) {
  return (body, setTitle) => (aeroTitleBar(body, 'vch-screen'), load(body, async () => {
    const tile = SHOWS.get(ref) || { id: ref, params: '', title: '' };
    setTitle(tile.title);
    const screen = body.closest('.screen');
    screen.classList.add('vshow-screen');
    const season = async (params, s) => {
      const s0 = s || await call('vShow', tile.id, params);
      if (!body.isConnected) return;
      const now = s0.seasons.find(x => x.on) || s0.seasons[0], numbered = !now || /^season/i.test(now.title);
      const whole = e => ({ ...e, short: undefined, channel: e.channel || tile.by || '', channelId: e.channelId || tile.channelId || null });
      const eps = s0.episodes.map(whole), k = reg(eps, { series: true });
      const row = (v, i) => `<div class="vrow" role="button" data-video="${k}:${i}" data-vid="${esc(v.id)}"><div class="vthumb">${img(videoArt(v))}${badge(v)}${bar(v)}</div>
        <span class="vtext"><b>${vtitle(v)}</b><small>${esc([numbered ? `Episode ${v.n || i + 1}` : '', v.views, v.ago].filter(Boolean).join(' · '))}</small></span><button class="more" data-vmenu="${k}:${i}" aria-label="More">${icon('more')}</button></div>`;
      const art = s0.art || tile.art || (eps[0] && eps[0].art);
      const facts = [tile.by, s0.stats, !s0.more && eps.length ? plural(eps.length, 'episode') : tile.count].filter(Boolean).join(' · ');
      if (!$('.show-list', body)) {
        body.innerHTML = `<div class="pl-head show-head">${img(art)}<h1>${esc(s0.title || tile.title)}</h1><p class="hint">${esc(facts)}</p>${s0.about ? `<p class="show-about">${esc(s0.about)}</p>` : ''}
          ${eps.length ? `<button class="ch-sub" data-showplay>${icon('play')}<span>Play</span></button>` : ''}</div><div class="show-bar"></div><div class="show-list"></div>`;
        if (s0.title) setTitle(s0.title);
        const about = $('.show-about', body); if (about) about.onclick = () => about.classList.toggle('open');
      }
      $('.show-bar', body).innerHTML = s0.seasons.length > 1 ? `<button class="vsort" data-seasons>${esc(now.title)} ${icon('down')}</button>` : now ? `<h2 class="sh">${esc(now.title)}</h2>` : '';
      const list = $('.show-list', body);
      list.classList.remove('waiting');
      if (eps.length) drawInParts(list, eps.length, i => row(eps[i], i)); else list.innerHTML = '<p class="hint">No episodes here.</p>';
      // where you are in it: the last one you started, or the one after it once you finished that
      const seen = await call('vResume', eps.map(v => v.id)).catch(() => ({}));
      if (!body.isConnected || $('.show-list', body) !== list) return;
      let at = eps.reduce((last, v, i) => (seen[v.id] != null ? i : last), -1);
      const started = at >= 0 && (seen[eps[at].id] < 0.9 || at + 1 < eps.length);
      if (at >= 0 && seen[eps[at].id] >= 0.9) at = at + 1 < eps.length ? at + 1 : 0;
      if (at < 0) at = Math.max(0, s0.start ? eps.findIndex(v => v.id === s0.start.id) : 0);
      const play = $('[data-showplay]', body);
      if (play) {
        $('span', play).textContent = `${started ? 'Continue' : 'Play'}${numbered && eps[at] ? ` episode ${eps[at].n || at + 1}` : ''}`;
        play.onclick = () => { buzz(); playVideo(eps[at], { queue: eps.slice(at + 1) }); };
      }
      refreshBars();
      const pick = $('[data-seasons]', body);
      if (pick) pick.onclick = () => sheet('<div class="sheet-title">Seasons</div>', s0.seasons.map((x, i) => [x === now ? `✓  ${x.title}` : x.title, String(i)]), async i => {
        const next = s0.seasons[+i];
        if (i === '' || !next || next === now) return;
        buzz('select'); list.classList.add('waiting');
        try { await season(next.params); } catch (e) { list.classList.remove('waiting'); buzz('error'); toast(e.message); }
      }, 'vmenu');
      if (screen.stopShow) screen.stopShow();
      let more = s0.more;
      screen.stopShow = more ? scrollPager(screen, 900, async () => {
        if (!more) return;
        const r = await call('vShowMore', more).catch(() => null);
        more = r ? r.more : null;
        if (!r || !list.isConnected || $('[data-video]', list)?.dataset.video.split(':')[0] !== k) return;
        const have = new Set(eps.map(v => v.id)), fresh = r.episodes.filter(v => !have.has(v.id)).map(whole), from = eps.length;
        if (!fresh.length) more = null;
        finishParts(list);
        eps.push(...fresh);
        list.insertAdjacentHTML('beforeend', fresh.map((v, i) => row(v, from + i)).join(''));
      }) : null;
    };
    await season(tile.params);
  }));
}

// 3.1 (Nozza): a list that keeps loading as you scroll, one page (one request) at a time and only near its end, so a
// channel's videos go all the way back to its first upload and search results don't run out. Returns a stop function.
function scrollPager(scroller, near, loadMore) {
  let busy = false, stopped = false, frame = 0;
  const h = async () => {
    frame = 0;
    if (busy || stopped || !scroller.isConnected || scroller.hidden || scroller.closest('[hidden]') || scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - near) return;
    busy = true;
    try { await loadMore(); } catch { stop(); } finally { busy = false; }
  };
  const schedule = () => { if (!stopped && !busy && !frame) frame = requestAnimationFrame(h); };
  const stop = () => { stopped = true; cancelAnimationFrame(frame); frame = 0; scroller.removeEventListener('scroll', schedule); };
  scroller.addEventListener('scroll', schedule, { passive: true });
  return stop;
}

// A public playlist (from a channel): its videos, Play all plays them in order.
function VPlaylistScreen(id) {
  return (body, setTitle) => load(body, async () => {
    const p = await call('vPlaylist', id);
    setTitle(p.title);
    body.innerHTML = `<div class="pl-head">${p.videos[0] ? img(p.videos[0].art) : ''}<h1>${esc(p.title)}</h1><p class="hint">${p.videos.length} videos</p>
      ${p.videos.length ? `<button class="ch-sub" data-plplay>${icon('play')} Play all</button>` : ''}</div>
      <div class="vfeed">${p.videos.length ? '' : '<p class="hint">This playlist is empty.</p>'}</div>`;
    if (p.videos.length) listInParts($('.vfeed', body), p.videos, vrow);
    const play = $('[data-plplay]', body);
    if (play) play.onclick = () => playVideo(p.videos[0], { queue: p.videos.slice(1) });
  });
}

function VHistoryScreen(body, setTitle) {
  setTitle('History');
  const draw = () => load(body, async () => {
    const [list, acct, S] = await Promise.all([call('vHistory'), call('vAccount'), call('vSettings').catch(() => ({}))]);
    // Pause: what you watch from now on doesn't change your suggestions (history and resume points still kept)
    const learnLabel = on => (on ? 'Pause learning' : 'Resume learning');
    body.innerHTML = `<div class="head"><h1 class="big">History</h1><span class="head-btns"><button class="btn" data-vlearn aria-pressed="${S.learn === false}">${learnLabel(S.learn !== false)}</button>${list.length && !acct ? `<button class="btn" data-vclear>Clear</button>` : ''}</span></div>
      ${list.length ? `<form class="searchbox vh-search" autocomplete="off">${icon('search')}<input type="search" placeholder="Search watch history" autocorrect="off" spellcheck="false"></form>
      <div class="chips vh-kinds">${['All', 'Videos', 'Shorts'].map((k, i) => `<button class="chip ${i ? '' : 'on'}" data-vhkind="${k}">${k}</button>`).join('')}</div>` : ''}
      <div class="vh-list">${list.length ? '' : '<p class="hint">Videos you watch show up here, and pick up where you left off.</p>'}</div>`;
    // like YouTube: search it, Videos / Shorts, and grouped by day
    let kind = 'All', q = '';
    const isShort = v => v.short || (v.duration && v.duration <= 60);
    const when = v => { if (!v.at) return 'Earlier'; const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(v.at).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? 'This week' : 'Earlier'; };
    const drawList = () => {
      const shown = list.filter(v => (kind === 'All' || (kind === 'Shorts') === !!isShort(v)) && (!q || `${ORIG.get(v.id) || v.title} ${v.channel}`.toLowerCase().includes(q)));
      const groups = new Map(); shown.forEach(v => { const g = when(v); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(v); });
      const box = $('.vh-list', body), rows = [];
      for (const [g, vs] of groups) { const k = reg(vs); rows.push(() => `<h2 class="sh">${g}</h2>`, ...vs.map((v, i) => () => vrow(v, `${k}:${i}`))); }
      if (rows.length) drawInParts(box, rows.length, i => rows[i]()); else box.innerHTML = '<p class="hint">Nothing matches.</p>';
    };
    if (list.length) {
      drawList();
      $('.vh-search input', body).oninput = e => { q = e.target.value.trim().toLowerCase(); drawList(); };
      $('.vh-search', body).onsubmit = e => { e.preventDefault(); $('input', e.target).blur(); };
      body.querySelectorAll('[data-vhkind]').forEach(b => { b.onclick = () => { kind = b.dataset.vhkind; const side = window.signalMoves ? signalMoves.side(b, '[data-vhkind]') : 0; selectSignalTab(b, '[data-vhkind]'); drawList(); if (window.signalMoves) signalMoves.content($('.vh-list', body), side); }; });
    }
    $('[data-vlearn]', body).onclick = async e => {
      const btn = e.currentTarget, on = btn.getAttribute('aria-pressed') === 'true';   // pressed = paused; clicking resumes
      buzz();
      try { await call('setVLearn', on); } catch (err) { return toast(err.message); }
      btn.setAttribute('aria-pressed', String(!on)); btn.textContent = learnLabel(on);
      toast(on ? 'Signal learns from what you watch again' : "Paused: what you watch now won't change your suggestions");
    };
    const b = $('[data-vclear]', body);
    if (b) b.onclick = async () => { if (await confirmBox('Clear watch history?', 'Resume points and For you suggestions start over.', 'Clear')) { await call('vClearHistory'); draw(); call('vHomeRefresh', true).catch(() => {}); } };
  });
  draw();
}

// A video's menu (⋯, or hold its picture), like YouTube's: queue it, save, share, tell Home what you don't want, report.
function videoMenu(ref) {
  const r = fromRef(ref); if (!r || !r.track) return;
  const v = r.track;
  // 2.38 (Nozza): no title, Autoplay, Save on this phone, Share, Go to channel or Open in YouTube here any more (each is
  // on the card, the watch page or the player already); the menu is drawn in the aerospace theme (app.css)
  // 3.22: Save to playlist (your own playlists on this phone); in one of them, Remove from this playlist
  const inList = r.ctx && r.ctx.myList;
  const items = [['Play next in queue', 'next'], ['Play last in queue', 'last'], ['Save to playlist', 'playlist'],
    ...(inList ? [['Remove from this playlist', 'unlist', 'danger']] : []),
    ...(window.VIDEO_ONLY ? [] : [['Save on this phone', 'save'], ['Share', 'share'], ...(v.channelId ? [['Go to channel', 'channel']] : [])]),
    ['Not interested', 'nope'], ...(v.channelId ? [["Don't recommend channel", 'nochannel']] : []),
    ...(v.pos != null || v.at ? [['Remove from history', 'forget', 'danger']] : []),
    ...(window.VIDEO_ONLY ? [] : [['Open in YouTube', 'yt']]), ['Report', 'report']];
  buzz('medium');
  sheet(window.VIDEO_ONLY ? '<span class="vmenu-grab" aria-hidden="true"></span>' : `<div class="sheet-title">${vtitle(v)}${v.channel ? `<small>${esc(v.channel)}</small>` : ''}</div>`, items, async act => {
    const card = document.querySelector(`[data-video="${ref}"], [data-vshort="${ref}"]`);
    // nothing playing: "play next / last" just plays it
    if ((act === 'next' || act === 'last') && !(VS && !VS.short)) return playVideo(v);
    if (act === 'next') { VS.queue.unshift(v); }   // 2.42: no "added to…" popups
    if (act === 'last') { VS.queue.push(v); }
    if (act === 'save') { const on = await call('vToggleSaved', v); showSaved(v.id, on); }
    if (act === 'playlist' && window.signalSaveToPlaylist) window.signalSaveToPlaylist(v);
    if (act === 'unlist' && inList && window.signalRemoveFromPlaylist) window.signalRemoveFromPlaylist(inList, v, card);
    if (act === 'share') send('share', { videoId: v.id });
    if (act === 'autoplay') { window.orbitVideo({ event: 'autoplay', on: !vAutoOn }); if (NATIVE) send('videoAutoplay', { on: vAutoOn }); toast(vAutoOn ? 'Autoplay is on' : 'Autoplay is off'); }
    if (act === 'channel') go('vchannel', v.channelId);
    if (act === 'nope' || act === 'nochannel') {
      const ch = act === 'nochannel' ? v.channelId : null;
      await call('vNotInterested', v.id, ch).catch(() => {});
      // gone from the feed at once (all of the channel's cards for "Don't recommend channel"), with Undo
      const gone = ch ? [...document.querySelectorAll('[data-video], [data-vshort]')].filter(el => { const x = fromRef(el.dataset.video || el.dataset.vshort); return x && x.track && x.track.channelId === ch; }) : (card ? [card] : []);
      gone.forEach(el => { el.hidden = true; });
      toast(ch ? "We won't recommend this channel" : 'Video removed', 'Undo', () => { gone.forEach(el => { el.hidden = false; }); call('vUndoNotInterested', v.id, ch).catch(() => {}); });
    }
    if (act === 'forget') { if (card) card.remove(); call('vRemoveHistory', v.id).catch(() => {}); call('vHomeRefresh', true).catch(() => {}); }
    if (act === 'yt' || act === 'report') send('open', { url: `https://www.youtube.com/watch?v=${v.id}` });   // reporting is done on YouTube
    return null;
  }, 'vmenu');
}

// Hold a video's picture (feeds, rows, Shorts tiles): its menu pops up, like YouTube. The tap that ends the hold is eaten.
let pressTimer = 0, pressAt = null, pressed = 0, liftedAt = 0;   // pressed: a menu opened from a hold; liftedAt: when its finger came up
document.addEventListener('touchstart', e => {
  const el = e.target.closest && e.target.closest('[data-video], [data-vshort]');
  pressed = 0; liftedAt = 0;
  if (!el || e.target.closest('button:not([data-video]):not([data-vshort])') || el.closest('.vshorts-view')) return;
  pressAt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => { pressed = 1; videoMenu(el.dataset.video || el.dataset.vshort); }, 480);
}, { passive: true });
document.addEventListener('touchmove', e => { if (pressAt && Math.hypot(e.touches[0].clientX - pressAt.x, e.touches[0].clientY - pressAt.y) > 10) clearTimeout(pressTimer); }, { passive: true });
document.addEventListener('touchend', () => { clearTimeout(pressTimer); pressAt = null; if (pressed) liftedAt = Date.now(); }, { passive: true });
// Only the click that lifting the finger makes is swallowed, and only within a moment of the menu opening. Anything later
// (the next tap on the dimmed page, a tap on the menu) goes straight through.
document.addEventListener('click', e => {
  if (!pressed) return;
  const release = liftedAt && Date.now() - liftedAt < 400;   // the click lifting the finger makes comes right after
  pressed = 0;
  if (release) { e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('[data-video], [data-vshort]')) e.preventDefault(); });

// ---------------------------------------------------------------- feed previews
// Like YouTube's Home: when a feed comes to rest with a video card near the middle, after a moment its picture becomes
// the video playing muted (WKWebView plays YouTube's HLS itself), with a sound button, the time left and a thin red line.
// Scrolling on, opening anything, or leaving the screen stops it. Only in the app (the desktop preview can't play HLS).
let pv = null, pvFrame = 0, previewVisibleFraction = 0.35, pvDwell = null, pvTimer = 0;
const PREVIEW_DWELL = 1500;   // a card must stay in view this long before its preview loads (a fling past it costs nothing)
const pvWarm = new Map();
if (window.VIDEO_ONLY) window.orbitLocal.signalConfig().then(config => {
  if (config) previewVisibleFraction = config.previewVisibleFraction;
  schedulePreview();
});
function stopPreview() {
  if (!pv) return;
  const { video, box, card } = pv;
  pv = null;
  video.pause(); video.removeAttribute('src'); video.load();
  box.remove(); card.classList.remove('previewing');
}
let previewSettle = 0;
let previewRoot = null, previewObserver = null;
const nearbyPreviews = new Set();
function schedulePreview() {
  if (!(NATIVE && window.VIDEO_ONLY)) return;
  clearTimeout(previewSettle);
  previewSettle = setTimeout(() => {
    if (pvFrame) return;
    pvFrame = requestAnimationFrame(() => { pvFrame = 0; pickPreview(); });
  }, 120);
}
function previewThumbs(root) {
  const thumbs = [...root.querySelectorAll('.vcard .vthumb')];
  if (typeof IntersectionObserver !== 'function') return thumbs;
  if (previewRoot !== root || thumbs.some(thumb => !previewObserved.has(thumb))) {
    previewRoot = root;
    previewObserver?.disconnect();
    nearbyPreviews.clear();
    previewObserved = new WeakSet(thumbs);
    previewObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) nearbyPreviews.add(entry.target); else nearbyPreviews.delete(entry.target);
      }
      schedulePreview();
    });
    thumbs.forEach(thumb => previewObserver.observe(thumb));
  }
  return [...nearbyPreviews].filter(thumb => thumb.isConnected && root.contains(thumb));
}
let previewObserved = new WeakSet();
function pickPreview() {
  const html = document.documentElement;
  const top = stacks[tab] && stacks[tab][stacks[tab].length - 1];
  // not while a video is open on its page or in the mini player (Signal 2.20: a second, muted video on Home kept iOS from
  // taking the mini player into picture in picture as you left the app), a Short is playing, a panel or menu is up, or
  // the app is in the background
  if (!top || html.classList.contains('watching') || html.classList.contains('vmini-on') || html.classList.contains('shorts-live') || document.hidden || ($('#vpanel') && $('#vpanel').classList.contains('open')) || !$('#sheet').hidden) return stopPreview();
  // the card whose picture is most on screen, its middle in the middle of the screen (most of it need only be visible)
  const header = $('.vhead', top.el);
  const topEdge = Math.max(0, header?.getBoundingClientRect().bottom || 0);
  const tabs = $('#tabs'), bottom = tabs.offsetHeight ? tabs.getBoundingClientRect().top : innerHeight;
  const mid = (topEdge + bottom) * 0.5, candidates = [];
  previewThumbs(top.el).forEach(th => {
    const r = th.getBoundingClientRect();
    if (r.height < 60 || r.bottom < topEdge - r.height || r.top > bottom + r.height || $('.vbadge.live', th)) return;
    const card = th.closest('.vcard'), shown = Math.min(r.bottom, bottom) - Math.max(r.top, topEdge);
    candidates.push({ th, card, id: card.dataset.vid, distance: Math.abs((r.top + r.bottom) / 2 - mid), visible: shown / r.height });
  });
  candidates.sort((a, b) => a.distance - b.distance);
  const now = Date.now();
  const winner = candidates.find(c => c.id && c.visible >= previewVisibleFraction && (pvWarm.get(c.id)?.retryAt || 0) <= now);
  if (!winner) { pvDwell = null; return stopPreview(); }
  const { card, th: best } = winner;
  if (pv && pv.card === card) return;
  // the same video on a redrawn card (Home refreshed under it): keep it playing, just move it over
  if (pv && pv.id === card.dataset.vid && pv.box) {
    pv.card = card;
    if (pv.box.isConnected || pv.video.src) best.append(pv.box);
    card.classList.toggle('previewing', pv.box.classList.contains('on'));
    return;
  }
  if (!pvDwell || pvDwell.id !== card.dataset.vid) pvDwell = { id: card.dataset.vid, at: now };
  const left = PREVIEW_DWELL - (now - pvDwell.at);
  if (left > 0) { clearTimeout(pvTimer); pvTimer = setTimeout(schedulePreview, left); return; }
  return startPreview(card);
}
async function startPreview(card) {
  stopPreview();
  const id = card.dataset.vid, box = document.createElement('div');
  box.className = 'vpreview';
  box.innerHTML = `<video muted playsinline webkit-playsinline preload="auto"></video><button class="vpv-sound" data-vpvsound aria-label="Sound">${icon('muted')}</button><span class="vpv-left"></span><div class="vpv-seek"><i class="vpv-bar"></i></div>`;
  const video = $('video', box), left = $('.vpv-left', box), bar = $('.vpv-bar', box), seek = $('.vpv-seek', box);
  const preview = { card, video, box, id };
  pv = preview;
  // Seek by dragging the bar (the thin red line, with a bigger finger area along the bottom of the preview): the picture
  // follows your finger, and letting go leaves it there. A drag or a tap on the bar doesn't open the video.
  let drag = null, dragEnded = 0;
  const seekTo = clientX => {
    const d = isFinite(video.duration) && video.duration > 0 ? video.duration : (pv && pv.dur) || 0;
    const r = seek.getBoundingClientRect();
    if (!d || !r.width) return;
    const t = Math.max(0, Math.min(d - 0.3, (clientX - r.left) / r.width * d));
    video.currentTime = t;
    bar.style.width = `${t / d * 100}%`;
  };
  seek.addEventListener('touchstart', e => { drag = { x: e.touches[0].clientX, moved: false }; seekTo(drag.x); }, { passive: true });
  seek.addEventListener('touchmove', e => { if (!drag) return; drag.moved = true; seekTo(e.touches[0].clientX); if (e.cancelable) e.preventDefault(); }, { passive: false });
  const seekEnd = () => { if (drag && drag.moved) dragEnded = Date.now(); drag = null; };
  seek.addEventListener('touchend', seekEnd, { passive: true });
  seek.addEventListener('touchcancel', seekEnd, { passive: true });
  // the taps and drags on the preview never reach the card (which would open the video), except a plain tap on the picture
  box.addEventListener('click', e => { if (e.target.closest('[data-vpvsound]')) return; if (e.target.closest('.vpv-seek') || Date.now() - dragEnded < 400) { e.stopPropagation(); e.preventDefault(); } }, true);
  const r = await call('vPreview', id).catch(() => null);
  if (pv !== preview) return;
  if (!r || !preview.card.isConnected) {
    if (!r) pvWarm.set(id, { retryAt: Date.now() + 30000 });   // 2.26: no preview yet (just started, or the budget): wait, don't ask every 5 s
    stopPreview();
    return;
  }
  pv.dur = r.duration || 0;
  $('.vthumb', preview.card).append(box);
  video.src = r.url;
  video.addEventListener('playing', () => { box.classList.add('on'); preview.card.classList.add('previewing'); }, { once: true });
  video.ontimeupdate = () => {
    const d = isFinite(video.duration) && video.duration > 0 ? video.duration : r.duration || 0;
    left.textContent = d ? vtime(Math.max(0, d - video.currentTime)) : '';
    bar.style.width = d ? `${Math.min(100, video.currentTime / d * 100)}%` : '0';
  };
  video.onended = stopPreview;
  video.play().catch(() => { if (pv === preview) stopPreview(); });
}
// the sound button: unmute / mute this preview (and nothing else: the tap doesn't open the video)
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-vpvsound]');
  if (!b || !pv) return;
  e.stopPropagation(); e.preventDefault();
  pv.video.muted = !pv.video.muted;
  b.innerHTML = icon(pv.video.muted ? 'muted' : 'sound');
}, true);
// any scroll: stop and look again once it settles; going away from the app stops it
document.addEventListener('scroll', e => {
  if (!e.target.classList || !e.target.classList.contains('screen')) return;
  if (pv && pv.card.isConnected) { const r = pv.box.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight - 90) stopPreview(); }
  schedulePreview();
}, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPreview(); else schedulePreview(); });

// ---------------------------------------------------------------- taps
// 2.42 (Nozza's recording of YouTube): the buttons under a card's title (and the watch page's) shade while pressed: a soft
// round patch grows behind the icon, then fades as you let go, even on a quick tap
document.addEventListener('pointerdown', e => {
  const b = e.target.closest && e.target.closest('.vsignal-card-actions button, .wicons button');
  if (!b) return;
  b.classList.remove('vpress-out'); b.classList.add('vpress');
  const up = () => {
    removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    setTimeout(() => { b.classList.remove('vpress'); b.classList.add('vpress-out'); setTimeout(() => b.classList.remove('vpress-out'), 380); }, 90);
  };
  addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}, true);
document.addEventListener('click', e => {
  const action = e.target.closest('[data-vaction]');
  if (action) { e.stopPropagation(); videoAction(action).catch(err => toast(err.message)); return; }
  if (e.target.closest('[data-go], [data-vmenu]')) { const m = e.target.closest('[data-vmenu]'); if (m) { e.stopPropagation(); videoMenu(m.dataset.vmenu); } return; }
  const sh = e.target.closest('[data-vshort]'); if (sh) { const [k, i] = sh.dataset.vshort.split(':'); const l = lists.get(k); if (l) openShorts(l.tracks, +i); return; }
  const el = e.target.closest('[data-video]'); if (!el) return;
  const r = fromRef(el.dataset.video); if (r && r.track) playVideo(r.track, r.ctx && r.ctx.series ? { queue: r.tracks.slice(r.i + 1) } : {});   // a show plays on
});
// What each kind of tap feels like (see buzz). The ones left to their own code say how it went, not just that you tapped.
const OWN_FEEL = '[data-vaction="rate"], [data-vaction="like"], [data-vaction="dislike"], [data-vaction="save"], [data-cact], [data-vsub], [data-vshortsub]';
const SELECT_FEEL = '[data-tab], [data-vfilter], [data-chtab], [data-chsort], [data-vsr], [data-csort], [data-vhkind]';
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button, .vcard, .vrow, .vsmall, .vshort-tile, .vchan-hit, .chit, .sug, .chip, .card, .vsp-row');
  if (!t || t.matches(OWN_FEEL)) return;
  if (t.matches(SELECT_FEEL)) return buzz(t.classList.contains('on') ? 'light' : 'select');
  buzz('light');
}, true);
// A finger on a video: start fetching its stream now (it's probably about to be tapped).
document.addEventListener('touchstart', e => {
  const el = e.target.closest && e.target.closest('[data-vid]');
}, { passive: true });
