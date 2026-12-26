'use strict';
// Splashdown: the pieces the pages are made of (posts, comments, avatars), and Reddit's own text made safe to show.
const { esc, num, age } = Shape;
const Posts = new Map(), Talks = new Map();   // everything on screen, by Reddit's own name for it
const know = l => { for (const p of l) { const old = Posts.get(p.id); if (old) { p.my = old.touched ? old.my : p.my; p.score = old.touched ? old.score : p.score; p.saved = old.touched ? old.saved : p.saved; p.touched = old.touched; p.shown = old.shown; if (!p.icon) p.icon = old.icon; } Posts.set(p.id, p); } return l; };
// Without a picture: a letter, in one of four colours that stays the same for a name
const tone = name => [...String(name)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 4;
const avatar = (src, name = '', z = 0, uid = '') => { const n = String(name).replace(/^u_/, ''), st = z ? ` style="width:${z}px;height:${z}px"` : '', letter = esc((n[0] || '?').toUpperCase()); return src ? `<img class="av" src="${esc(src)}" alt="" decoding="async" data-l="${letter}" data-t="${tone(n)}"${st}>` : `<span class="av ltr t${tone(n)}"${uid ? ` data-f="${esc(uid)}"` : ''}${st}>${letter}</span>`; };
// People's own pictures: Reddit gives them for many people in one request. When it refuses, the letters stay and it isn't asked again.
const Faces = (() => {
  const got = new Map(); let off = false;
  const put = els => { for (const e of els) { const u = got.get(e.dataset.f); if (!u || !e.isConnected) continue; const i = document.createElement('img'); i.className = 'av'; i.alt = ''; i.dataset.l = e.textContent; i.dataset.t = (/t(\d)/.exec(e.className) || [0, 0])[1]; i.style.cssText = e.style.cssText; i.onload = () => e.replaceWith(i); i.src = u; } };
  return { async look(box) {
    const els = [...box.querySelectorAll('.ltr[data-f]')]; put(els); const ids = [...new Set(els.map(e => e.dataset.f))].filter(i => !got.has(i)).slice(0, 200); if (off || R.busy || !ids.length) return; ids.forEach(i => got.set(i, ''));
    try { const a = await R.get('/api/user_data_by_account_ids', { ids: ids.join(',') }); for (const i of ids) if (a[i] && !a[i].profile_over_18) got.set(i, Shape.https(String(a[i].profile_img || '').replace(/&amp;/g, '&'))); put([...box.querySelectorAll('.ltr[data-f]')]); } catch { off = true; } } };
})();
// a picture that isn't there any more gives way to a letter
addEventListener('error', e => { const i = e.target; if (i && i.classList && i.classList.contains('av') && i.tagName === 'IMG') { const s = document.createElement('span'); s.className = `av ltr t${i.dataset.t || 0}`; s.textContent = i.dataset.l || '?'; s.style.cssText = i.style.cssText; i.replaceWith(s); } else if (i && i.dataset && i.dataset.spare) { const u = i.dataset.spare; delete i.dataset.spare; i.src = u; } else if (i && i.tagName === 'IMG') i.style.visibility = 'hidden'; }, true);
document.addEventListener('load', e => { if (e.target.classList && e.target.classList.contains('ld')) e.target.classList.remove('ld'); }, true);   // pictures come in softly (a picture's load never reaches window)
let toastT = 0;
function hush() { clearTimeout(toastT); const d = document.getElementById('toast').firstChild; if (!d || d.going) return; d.going = true; d.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 160, fill: 'both' }).onfinish = () => d.remove(); }
function toast(text, act, f) { const t = document.getElementById('toast'); clearTimeout(toastT); t.innerHTML = `<div role="status">${esc(text)}${act ? `<button>${esc(act)}</button>` : ''}</div>`; t.firstChild.onclick = e => { hush(); if (act && e.target.closest('button')) f(); }; toastT = setTimeout(hush, act ? 5000 : 2800); }
const many = (n, what) => `${num(n)} ${what}${n === 1 ? '' : 's'}`;

// Reddit's HTML, rebuilt from only the tags and addresses on this list
const TAGS = new Set('P,UL,OL,LI,BLOCKQUOTE,PRE,CODE,EM,I,STRONG,B,DEL,S,SUP,SUB,HR,BR,TABLE,THEAD,TBODY,TR,TH,TD,H1,H2,H3,H4,H5,H6'.split(','));
function clean(html) {
  if (!html) return ''; const doc = new DOMParser().parseFromString(html, 'text/html');
  const walk = n => { let o = ''; for (const c of n.childNodes) {
    if (c.nodeType === 3) { o += esc(c.nodeValue); continue; } if (c.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE|SVG|MATH)$/i.test(c.tagName)) continue;
    if (c.tagName === 'A') { const u = Shape.https(new URL(c.getAttribute('href') || '', 'https://www.reddit.com').href), h = Shape.host(u); if (/(^|\.)(redd\.it|redditmedia\.com|giphy\.com)$/.test(h) && /\.(gif|jpe?g|png|webp)(\?|$)/i.test(u)) o += `<img src="${esc(u)}" data-a="zoom" loading="lazy" alt="">`; else o += u ? `<a data-a="link" data-u="${esc(u)}">${walk(c)}</a>` : walk(c); }
    else if (c.tagName === 'IMG') { const u = Shape.https(c.getAttribute('src')); if (/(^|\.)(redd\.it|redditmedia\.com|redditstatic\.com|giphy\.com)$/.test(Shape.host(u))) o += `<img src="${esc(u)}" data-a="zoom" loading="lazy" alt="">`; }
    else if (c.tagName === 'SPAN' && /md-spoiler/.test(c.className)) o += `<span class="spoil" data-a="unveil">${walk(c)}</span>`;
    else if (TAGS.has(c.tagName)) { const t = c.tagName.toLowerCase(); o += /^(br|hr)$/.test(t) ? `<${t}>` : `<${t}>${walk(c)}</${t}>`; } else o += walk(c); } return o; };
  return walk(doc.body);
}

const shownScore = p => p.hideScore && !p.my ? 'Vote' : num(p.score);
const voteCls = p => p.my > 0 ? 'up1' : p.my < 0 ? 'dn1' : '';
const voteBar = p => `<span class="pl vote ${voteCls(p)}"><button data-a="up" aria-label="Upvote"><span class="u${p.pop > 0 ? ' pop' : ''}">${p.my > 0 ? Ic.upOn : Ic.up}</span><span class="n">${shownScore(p)}</span></button><i></i><button data-a="down" aria-label="Downvote"><span class="d${p.pop < 0 ? ' pop' : ''}">${p.my < 0 ? Ic.downOn : Ic.down}</span></button></span>`;
const acts = p => `<div class="act">${voteBar(p)}<button class="pl" data-a="talk">${Ic.chat}${num(p.comments)}</button><button class="pl sq end" data-a="cross" aria-label="Share to a community">${Ic.swap}</button><button class="pl sq" data-a="share" aria-label="Share">${Ic.share}</button></div>`;
const frame = (w, h, lo = .5, hi = 1.28) => `aspect-ratio:${(1 / Math.max(lo, Math.min(hi, (h || 9) / (w || 16)))).toFixed(4)}`;
const veil = p => (p.adult && Keep.d.set.blur || p.spoiler) && !p.shown ? `<span class="veil ${p.adult ? 'nsfw' : ''}" role="button" data-a="reveal">${p.cover ? `<img class="cv" data-src="${esc(p.cover)}" alt="">` : ''}${Ic.eye}${p.adult ? 'NSFW' : 'Spoiler'}: tap to show</span>` : '';
// The picture, video, gallery or link of a post. big: on its own page
function mediaHtml(p, big) {
  const m = p.media, pic = u => `<img class="main" data-src="${esc(u)}" alt="" decoding="async">`;
  if (m.kind === 'video') return `<div class="md clip" data-a="watch" style="${frame(m.w, m.h)}">${m.poster ? pic(m.poster) : ''}${m.dur ? `<span class="len">${Shape.clock(m.dur)}</span>` : ''}<button class="vb" data-a="vsound" aria-label="Sound"><span>${Ic.mute}</span></button>${veil(p)}</div>`;
  if (m.kind === 'youtube') return `<button class="md cov" data-a="yt" style="aspect-ratio:16/9">${m.poster ? pic(m.poster) : ''}<span class="pb">${Ic.play}</span><span class="len">YouTube</span>${veil(p)}</button>`;
  if (m.kind === 'images' && m.items.length === 1) return `<button class="md" data-a="zoompost" data-i="0" style="${frame(m.items[0].w, m.items[0].h, .3, big ? 1.7 : 1.28)}">${pic(m.items[0].u)}${veil(p)}</button>`;
  if (m.kind === 'images') { const tall = Math.max(...m.items.map(i => i.h / i.w)); return `<div class="md" style="${frame(1, tall)}"><div class="row-x gal">${m.items.map((x, i) => `<button data-a="zoompost" data-i="${i}">${x.u ? pic(x.u) : `<video muted playsinline loop autoplay src="${esc(x.mp4)}"></video>`}</button>`).join('')}</div><span class="cnt">1 / ${m.items.length}</span>${veil(p)}</div>`; }
  if (m.kind === 'album') return `<button class="md" data-a="album" style="${frame(m.w, m.h)}">${m.poster ? pic(m.poster) : ''}<span class="len">Imgur</span>${veil(p)}</button>`;
  if (m.kind === 'link') return `<button class="lk" data-a="link" data-u="${esc(m.url)}">${m.poster ? `<img src="${esc(m.poster)}" alt="" loading="lazy">` : ''}<div><b>${esc(m.domain)}</b>${esc(m.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70))}</div></button>`;
  return '';
}
const tags = p => `${p.adult ? '<span class="tag nsfw">NSFW</span>' : ''}${p.spoiler ? '<span class="tag">Spoiler</span>' : ''}${p.flair ? `<span class="tag">${esc(p.flair)}</span>` : ''}${p.locked ? '<span class="tag">Locked</span>' : ''}`;
// where: 'home' names the community, 'sub' and 'user' what is missing there
function card(p, where = 'home') {
  if (Keep.d.set.view === 'compact' && where !== 'user') return slim(p, where);
  const inSub = where === 'sub', t = tags(p);
  return `<article class="card ${Keep.seen(p.id) ? 'seen' : ''}" data-id="${esc(p.id)}"><div class="who"><button class="hit" data-a="${inSub ? 'user' : 'sub'}" data-n="${esc(inSub ? p.author : p.sub)}">${avatar(inSub ? '' : p.icon, inSub ? p.author : p.sub, 0, inSub ? p.uid : '')}<b>${esc(inSub ? `u/${p.author}` : p.who)}</b><span class="s">· ${age(p.at)}</span></button>${p.pinned && where !== 'home' ? `<span class="s" style="display:flex;gap:4px">${Ic.pin}</span>` : ''}<button class="mn" data-a="menu" aria-label="More">${Ic.dots}</button></div>
<div data-a="open"><div class="ti">${esc(p.title)}</div>${t ? `<div>${t}</div>` : ''}${p.from ? `<div class="s" style="font-size:13px;margin-bottom:6px">Crossposted from ${esc(p.from)}</div>` : ''}</div>${mediaHtml(p)}${p.media.kind === 'text' && p.text ? `<div class="bd" data-a="open">${esc(p.text.replace(/\n{2,}/g, '\n').slice(0, 420))}</div>` : ''}${acts(p)}</article>`;
}
function slim(p, where = 'home') {
  const small = Keep.d.set.thumbs !== 'never' && p.thumb && !(p.adult && Keep.d.set.blur) && !p.spoiler;
  return `<article class="slim ${Keep.seen(p.id) ? 'seen' : ''}" data-id="${esc(p.id)}" data-a="open"><div class="tx"><div class="who">${avatar(where === 'sub' ? '' : p.icon, where === 'sub' ? p.author : p.sub)}<b>${esc(where === 'sub' ? `u/${p.author}` : p.who || `r/${p.sub}`)}</b><span class="s">· ${age(p.at)}${p.adult ? ' · <span class="red">NSFW</span>' : ''}</span></div><div class="t">${esc(p.title)}</div><div class="m">${many(p.score, 'upvote')} • ${many(p.comments, 'comment')}</div></div>${small ? `<img src="${esc(p.thumb)}" alt="" decoding="async">${p.media && p.media.kind === 'video' ? `<span class="play">${Ic.play}</span>` : ''}` : ''}</article>`;
}
function tile(p) {
  const m = p.media, h = m.kind === 'images' ? m.items[0] : m, n = m.kind === 'images' ? m.items.length : 0, u = m.kind === 'images' ? m.items[0].u : m.poster;
  return `<button class="tile" data-id="${esc(p.id)}" data-a="open"><span class="im" style="${frame(h.w, h.h, .56, 1.28)}">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : ''}${n > 1 ? `<span class="tag" style="position:absolute;right:2px;top:8px;background:#000b">1/${n}</span>` : m.kind === 'video' ? `<span class="tag" style="position:absolute;right:2px;top:8px;background:#000b">${m.dur ? Shape.clock(m.dur) : 'Video'}</span>` : ''}${veil(p)}</span><span class="who">${avatar(p.icon, p.sub)}<b>${esc(p.who)}</b></span><span class="t ${Keep.seen(p.id) ? 's' : ''}">${esc(p.title)}</span></button>`;
}
// One comment, or the row that loads more of them
function talk(c, list, i) {
  const pad = Math.min(c.depth, 7) * 14, rails = Array.from({ length: Math.min(c.depth, 7) }, (_, n) => `<span class="rail" style="left:${16 + n * 14}px"></span>`).join('');
  if (c.more) return `<button class="cm morec d${c.depth}" data-c="${esc(c.id)}" data-a="moretalk" style="padding-left:${16 + pad}px">${rails}${c.count ? `${num(c.count)} more ${c.count === 1 ? 'reply' : 'replies'}` : 'Continue this thread'}</button>`;
  const n = c.folded ? Shape.under(list, i) : 0;
  return `<div class="cm d${c.depth} ${c.depth ? 'deep' : ''}" data-c="${esc(c.id)}" style="padding-left:${16 + pad}px">${rails}<div class="who" data-a="fold">${avatar('', c.author, 0, c.uid)}<b class="${c.mod ? 'on-t' : ''}">${esc(c.author)}</b>${c.op ? '<span class="opm">OP</span>' : ''}${c.mod ? '<span class="opm">MOD</span>' : ''}<span class="s">· ${age(c.at)}${c.edited ? ' · Edited' : ''}${c.pinned ? ' · Pinned' : ''}</span>${n ? `<span class="s">· ${n} hidden</span>` : ''}</div>${c.folded ? '<div style="height:6px"></div>' : `<div class="html" data-a="foldtext">${clean(c.html)}</div>${talkDo(c)}`}</div>`;
}
const talkDo = c => `<div class="do ${voteCls(c)}"><button data-a="cmenu" aria-label="More">${Ic.dots}</button><button data-a="reply">${Ic.reply}Reply</button><span class="v"><button data-a="cup" aria-label="Upvote"><span class="u${c.pop > 0 ? ' pop' : ''}">${c.my > 0 ? Ic.upOn : Ic.up}</span>${shownScore(c)}</button><button data-a="cdown" aria-label="Downvote"><span class="d${c.pop < 0 ? ' pop' : ''}">${c.my < 0 ? Ic.downOn : Ic.down}</span></button></span></div>`;
const bones = `<div class="sks">${'<div class="sk"><i></i><i style="width:92%"></i><i class="p"></i></div>'.repeat(3)}</div>`;   // the shape of posts while they are on their way
const talkBones = `<div class="sks">${[88, 64, 92, 48, 76].map((w, i) => `<div class="sk tk" style="padding-left:${16 + [0, 14, 28, 0, 14][i]}px"><i></i><i style="width:${w}%"></i>${i % 2 ? '' : '<i style="width:58%"></i>'}</div>`).join('')}</div>`;
const waiting = '<div class="wait"><img class="px" src="mark.png" alt="Loading"></div>';
const problem = e => `<div class="empty"><b>${e.why === 'offline' ? 'No connection' : e.why === 'gone' ? 'Nothing here' : e.why === 'slow' ? 'A short break' : e.why === 'adult' ? 'One question first' : 'That didn\'t work'}</b>${esc(String(e.message || e).replace(/^No connection\. /, ''))}<br>${e.why === 'adult' || e.why === 'quarantined' ? '<button class="btn" data-a="gate">Continue on Reddit</button><br><button class="btn ghost" data-a="again">Try again</button>' : `<button class="btn" data-a="again">Try again</button>${e.why === 'blocked' && e.gate ? '<br><button class="btn ghost" data-a="gate">Open it on Reddit</button>' : ''}`}</div>`;
const row = (icon, title, act, { sub = '', end = '', data = '', on = false } = {}) => `<button class="li ${on ? 'on' : ''}" data-a="${act}" ${data}>${icon}<span>${title}${sub ? `<small>${sub}</small>` : ''}</span>${end ? `<span class="e">${end}</span>` : ''}</button>`;
const toggle = on => `<span class="tog ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}"></span>`;
