'use strict';
// Splashdown's videos and photos.
// - Clips: the videos inside lists. Only the one in view has a <video>, muted until you turn sound on; then it stays on.
// - Player: full screen. Sound is on from the start, for Redgifs, Imgur and Streamable too (their own file is played, not
//   Reddit's silent copy). Swipe up or down for the next video, hold for double speed, double tap for ten seconds.
// - Photos: galleries, with zoom.
const hlsOk = document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
// Every address a video can be played from, best first
async function sources(m) {
  const own = [hlsOk && m.hls, m.mp4].filter(Boolean).map(u => ({ u, silent: m.out ? true : m.silent || (u === m.mp4 && !!m.hls) }));
  if (!m.out) return own;
  try { const f = await Out.video(m.out); return [...(f.mp4 ? [{ u: f.mp4, silent: f.silent === true }] : []), ...(f.low && f.low !== f.mp4 ? [{ u: f.low, silent: f.silent === true }] : []), ...own]; } catch { return own; }
}
// Puts a video on, and tries the next address when one doesn't play
function playFrom(v, m, { at = 0, onSource, onFail } = {}) {
  let list = [], i = -1, dead = false; const next = () => { if (dead) return; if (++i >= list.length) { if (m.out) Out.forget(m.out); return onFail && onFail(); } v.src = list[i].u; if (onSource) onSource(list[i]); if (at) v.addEventListener('loadedmetadata', () => { try { if (at < v.duration - 1) v.currentTime = at; } catch { /* not seekable yet */ } }, { once: true }); v.play().catch(() => {}); };
  const err = () => next(); v.addEventListener('error', err);
  sources(m).then(l => { list = l; next(); });
  return () => { dead = true; v.removeEventListener('error', err); v.pause(); v.removeAttribute('src'); v.load(); };
}

const Clips = (() => {
  let loud = false, live = null, quiet = false, soonT = 0; const boxes = new Map(), ratio = new Map();
  const off = () => { if (!live) return; const l = live; live = null; l.box.dataset.at = l.v.currentTime || 0; l.stop(); l.v.remove(); l.box.classList.remove('playing'); mark(l.box); if (!l.v.muted) App.sound(false); };
  const mark = box => { const b = box.querySelector('.vb span'); if (b) b.innerHTML = loud && live && live.box === box ? Ic.sound : Ic.mute; };
  function on(box) {
    const p = boxes.get(box); if (!p || (live && live.box === box)) return; off();
    const v = document.createElement('video'); v.playsInline = true; v.setAttribute('playsinline', ''); v.loop = true; v.muted = !loud; v.disableRemotePlayback = true;
    v.addEventListener('playing', () => { box.classList.add('playing'); if (!v.muted) App.sound(true); }, { once: true });
    const len = box.querySelector('.len'); if (len) v.addEventListener('timeupdate', () => { if (v.duration) len.textContent = Shape.clock(v.duration - v.currentTime); });
    const pic = box.querySelector('img.main'); if (pic) pic.after(v); else box.prepend(v);
    live = { box, v, stop: playFrom(v, p.media, { at: +box.dataset.at || 0, onFail: () => { if (live && live.v === v) off(); } }) }; mark(box);
  }
  const choose = () => { if (quiet) { clearTimeout(soonT); return off(); } let best = null, r = .55; for (const [b, x] of ratio) if (b.isConnected && x > r && !b.querySelector('.veil')) { r = x; best = b; } clearTimeout(soonT); if (live && live.box === best) return; off(); if (best && Keep.d.set.autoplay) soonT = setTimeout(() => { if (!quiet && best.isConnected && ratio.get(best) > .5) on(best); }, 150); };   // a video that only flies past isn't started
  const eye = new IntersectionObserver(es => { for (const e of es) { if (e.isIntersecting) ratio.set(e.target, e.intersectionRatio); else ratio.delete(e.target); } choose(); }, { threshold: [0, .3, .56, .8, 1] });
  return {
    add(box, post) { boxes.set(box, post); eye.observe(box); }, drop(root) { for (const b of [...boxes.keys()]) if (root.contains(b)) { eye.unobserve(b); boxes.delete(b); ratio.delete(b); if (live && live.box === b) off(); } },
    sound(box) { if (!live || live.box !== box) { loud = true; on(box); } else { loud = live.v.muted; live.v.muted = !loud; if (loud) live.v.play().catch(() => {}); App.sound(loud); } mark(box); },
    at: box => live && live.box === box ? live.v.currentTime : +box.dataset.at || 0, hold(q) { quiet = q; choose(); }, look: () => choose(), hush() { loud = false; if (live) { live.v.muted = true; mark(live.box); } }, get live() { return live; } };
})();

// ---- full screen ----
const Player = (() => {
  let cur = null;
  const speeds = [.5, .75, 1, 1.25, 1.5, 2];
  function open(posts, i, { at = 0, close, menu, grip } = {}) {
    const el = document.createElement('section'); el.className = 'pg vp'; let v = null, stop = null, speed = 1, idle = 0, dead = false, wasLoud = false;
    const post = () => posts[i], q = s => el.querySelector(s);
    const tell = on => { if (on !== wasLoud) { wasLoud = on; App.sound(on); } };
    const bare = on => { el.classList.toggle('bare', on); clearTimeout(idle); if (!on && v && !v.paused) idle = setTimeout(() => bare(true), 3200); };
    function draw() {
      const p = post(), { esc } = Shape; if (stop) stop(); tell(false);
      el.innerHTML = `<div class="stage"><video playsinline loop ${p.media.poster ? `poster="${esc(p.media.poster)}"` : ''}></video></div><div class="skip a">10 s</div><div class="skip b">10 s</div><div class="tip"></div><div class="spin"></div>
<div class="topb chrome"><button class="rd" data-a="close" aria-label="Close">${Ic.x}</button><button class="hit" data-a="sub" data-n="${esc(p.sub)}">${avatar(p.icon, p.sub)}${esc(p.who)}</button><button class="rd" data-a="vmenu" aria-label="More">${Ic.dots}</button></div>
<div class="low chrome"><button class="who hit hidel" data-a="user" data-n="${esc(p.author)}"><b>u/${esc(p.author)}</b><span class="s">· ${Shape.age(p.at)}</span></button><div class="ti hidel" data-a="title">${esc(p.title)}</div>
<div class="ctl"><button data-a="play" aria-label="Pause">${Ic.pause}</button><div class="track"><u></u><i></i><b></b></div><time>00:00</time><button data-a="snd" aria-label="Sound">${Ic.sound}</button><button data-a="full" aria-label="Turn sideways">${Ic.full}</button></div>
<div class="act">${voteBar(p)}<button class="pl" data-a="talk">${Ic.chat}${Shape.num(p.comments)}</button><span class="end"></span><button class="pl sq" data-a="vsave" aria-label="Save">${p.saved ? Ic.saved : Ic.save}</button><button class="pl sq" data-a="vshare" aria-label="Share">${Ic.share}</button></div></div>`;
      el.dataset.id = p.id; v = q('video'); v.muted = Keep.d.set.muted; v.preservesPitch = true;
      const paint = () => { const d = v.duration || p.media.dur || 0, t = el.drag != null ? el.drag * d : v.currentTime, k = d ? Math.min(1, t / d) : 0; q('.track i').style.width = `${k * 100}%`; q('.track b').style.left = `${k * 100}%`; q('time').textContent = `${Shape.clock(t)} / ${Shape.clock(d)}`; let b = 0; for (let n = 0; n < v.buffered.length; n++) if (v.buffered.start(n) <= v.currentTime + .5) b = Math.max(b, v.buffered.end(n)); q('.track u').style.width = `${d ? Math.min(100, b / d * 100) : 0}%`; };
      const spin = on => { const s = q('.spin'); if (s) s.hidden = !on; s && (s.style.display = on ? '' : 'none'); };
      v.addEventListener('timeupdate', paint); v.addEventListener('progress', paint); v.addEventListener('durationchange', paint);
      v.addEventListener('waiting', () => spin(true)); v.addEventListener('playing', () => { spin(false); tell(!v.muted && !el.silent); v.playbackRate = speed; q('[data-a=play]').innerHTML = Ic.pause; bare(false); });
      v.addEventListener('pause', () => { tell(false); if (el.isConnected && q('[data-a=play]')) q('[data-a=play]').innerHTML = Ic.play; el.classList.remove('bare'); clearTimeout(idle); });
      el.silent = !!p.media.silent; stop = playFrom(v, p.media, { at, onSource: s => { el.silent = s.silent; sound(); }, onFail: () => { spin(false); const e = document.createElement('div'); e.className = 'verr'; e.innerHTML = `<b>This video didn't load</b><button class="btn" data-a="retry">Try again</button><button class="btn ghost" data-a="site">Open the original</button>`; el.append(e); } });
      at = 0; sound(); paint(); bare(false); seePost(p);
      const next = posts[i + 1]; if (next && next.media.out) Out.video(next.media.out).catch(() => {});   // its address is ready when you swipe
    }
    const sound = () => { const b = q('[data-a=snd]'); if (!b) return; b.innerHTML = v.muted || el.silent ? Ic.mute : Ic.sound; b.style.opacity = el.silent ? .35 : 1; b.setAttribute('aria-label', el.silent ? 'This video has no sound' : v.muted ? 'Sound on' : 'Sound off'); };
    const jump = s => { const d = v.duration; if (!d) return; v.currentTime = Math.max(0, Math.min(d - .1, v.currentTime + s)); const k = q(s < 0 ? '.skip.a' : '.skip.b'); k.classList.remove('on'); void k.offsetWidth; k.classList.add('on'); App.haptic('light'); };
    const go = (n, from = 0) => { if (n < 0 || n >= posts.length) return false; i = n; draw(); el.querySelector('.stage').animate([{ transform: `translateY(${(el.way > 0 ? innerHeight : -innerHeight) + from}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.32,.72,0,1)' }); return true; };
    const tip = t => { const x = q('.tip'); x.textContent = t || ''; x.classList.toggle('on', !!t); };
    // ---- fingers ----
    let g = null, tap = 0, tapT = 0;
    el.addEventListener('touchstart', e => {
      if (e.touches.length > 1) { g = null; return; } const t = e.touches[0], track = e.target.closest('.track');
      if (track) { const r = track.getBoundingClientRect(); g = { track, r, was: !v.paused, last: 0 }; track.classList.add('drag'); clearTimeout(idle); slide(t.clientX); return; }
      if (e.target.closest('button,.act,.verr')) return; g = { x: t.clientX, y: t.clientY, at: Date.now(), dx: 0, dy: 0 };
      g.hold = setTimeout(() => { if (!g || g.moved) return; g.fast = true; v.playbackRate = 2; tip('2×'); App.haptic('light'); }, 420);
    }, { passive: true });
    function slide(x) { const d = v.duration || 0; el.drag = Math.max(0, Math.min(1, (x - g.r.left) / g.r.width)); tip(Shape.clock(el.drag * d)); const now = Date.now(); if (d && now - g.last > 140) { g.last = now; v.currentTime = Math.min(d - .05, el.drag * d); } v.dispatchEvent(new Event('timeupdate')); }
    el.addEventListener('touchmove', e => { if (!g) return; const t = e.touches[0]; if (g.track) return slide(t.clientX); g.dx = t.clientX - g.x; g.dy = t.clientY - g.y; if (!g.moved && Math.hypot(g.dx, g.dy) > 12) { g.moved = true; clearTimeout(g.hold); } if (g.moved && !g.fast) { q('.stage').style.transform = `translateY(${g.dy}px)`; if (!i && g.dy > 0) grip.move(g.dy); else grip.stop(); } }, { passive: true });
    const lift = () => {
      if (!g) return; const x = g; g = null; clearTimeout(x.hold);
      if (x.track) { const d = v.duration || 0; if (d) v.currentTime = Math.min(d - .05, el.drag * d); el.drag = null; x.track.classList.remove('drag'); tip(''); if (x.was) v.play().catch(() => {}); return bare(false); }
      if (x.fast) { v.playbackRate = speed; return tip(''); }
      if (x.moved) { const st = q('.stage'), home = () => { grip.stop(); st.animate([{ transform: `translateY(${x.dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)' }); }; st.style.transform = ''; if (Math.abs(x.dy) < 70 || Math.abs(x.dy) < Math.abs(x.dx)) return home(); el.way = x.dy < 0 ? 1 : -1; if (x.dy < 0) { if (!go(i + 1, x.dy)) { home(); App.haptic('rigid'); } } else if (!i || !go(i - 1, x.dy)) close(st, x.dy); return; }
      const now = Date.now(), side = x.x / innerWidth; if (now - tap < 300 && (side < .38 || side > .62)) { clearTimeout(tapT); tap = 0; return jump(side < .5 ? -10 : 10); }
      tap = now; clearTimeout(tapT); tapT = setTimeout(() => { if (!dead) bare(!el.classList.contains('bare')); }, side < .38 || side > .62 ? 300 : 0);
    };
    el.addEventListener('touchend', lift); el.addEventListener('touchcancel', () => { if (g && !g.track) { clearTimeout(g.hold); if (g.fast) { v.playbackRate = speed; tip(''); } g = null; q('.stage').style.transform = ''; grip.stop(); } else lift(); });
    const does = { play: () => v.paused ? v.play().catch(() => {}) : v.pause(), snd: () => { if (el.silent) return toast('This video has no sound'); v.muted = !v.muted; Keep.d.set.muted = v.muted; Keep.later(); sound(); tell(!v.muted && !v.paused); bare(false); }, title: b => b.classList.toggle('open'), retry: () => draw(), site: () => App.open(post().media.url || `https://www.reddit.com${post().link}`),
      full: () => { el.wide = !el.wide; App.send({ kind: 'landscape', on: el.wide }); }, vmenu: () => menu(post(), { speed, speeds, set: s => { speed = s; v.playbackRate = s; }, pip: v.webkitSupportsPresentationMode && v.webkitSupportsPresentationMode('picture-in-picture') ? () => v.webkitSetPresentationMode('picture-in-picture') : null }) };
    el.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && does[b.dataset.a]) { e.stopPropagation(); does[b.dataset.a](b); } });
    const me = { el, get post() { return post(); }, get video() { return v; }, pause: () => v && v.pause(), refresh: draw, shut() { dead = true; clearTimeout(idle); if (stop) stop(); tell(false); if (el.wide) App.send({ kind: 'landscape', on: false }); if (cur === me) cur = null; } };
    cur = me; draw(); return me;
  }
  return { open, get now() { return cur; } };
})();

function Photos(post, items, start, close, grip) {
  const { esc } = Shape, el = document.createElement('section'); el.className = 'pg vp'; let i = start;
  el.innerHTML = `<div class="row-x" style="touch-action:pan-x">${items.map(p => `<div>${p.mp4 ? `<video playsinline loop muted src="${esc(p.mp4)}" poster="${esc(p.u)}" style="width:100%;height:100%;object-fit:contain"></video>` : `<div class="ph"><img src="${esc(p.full || p.u)}" data-spare="${esc(p.u)}" alt=""></div>`}</div>`).join('')}</div>
<div class="topb chrome"><button class="rd" data-a="close" aria-label="Close">${Ic.x}</button><button class="hit" data-a="sub" data-n="${esc(post.sub)}">${avatar(post.icon, post.sub)}${esc(post.who)}</button><button class="rd" data-a="pmenu" aria-label="More">${Ic.dots}</button></div>
<div class="low chrome">${items.length > 1 ? `<div class="dotsr">${items.length < 16 ? items.map(() => '<i></i>').join('') : ''}</div>` : ''}<div class="who"><button class="hit" data-a="user" data-n="${esc(post.author)}"><b>u/${esc(post.author)}</b></button><span class="s cn" style="margin-left:auto"></span></div><div class="capt"></div><div class="act">${voteBar(post)}<button class="pl" data-a="talk">${Ic.chat}${Shape.num(post.comments)}</button><button class="pl sq end" data-a="vshare" aria-label="Share">${Ic.share}</button></div></div>`;
  el.dataset.id = post.id; const row = el.querySelector('.row-x');
  const paint = () => { el.querySelectorAll('.dotsr i').forEach((d, n) => d.classList.toggle('on', n === i)); el.querySelector('.cn').textContent = items.length > 1 ? `${i + 1} / ${items.length}` : ''; el.querySelector('.capt').textContent = items[i].cap || post.title; el.querySelectorAll('video').forEach(v => { if (row.children[i].contains(v)) { v.play().catch(() => {}); } else v.pause(); }); };
  row.addEventListener('scroll', () => { const n = Math.round(row.scrollLeft / row.clientWidth); if (n !== i && items[n]) { rest(); i = n; paint(); } }, { passive: true });
  requestAnimationFrame(() => { row.scrollLeft = i * row.clientWidth; paint(); });
  // zoom: two fingers, or a double tap
  let z = 1, x = 0, y = 0, g = null, tap = 0, tapT = 0; const pic = () => row.children[i].querySelector('.ph img');
  const put = () => { const p = pic(); if (!p) return; const W = el.clientWidth, H = el.clientHeight; x = Math.min(0, Math.max(W - W * z, x)); y = Math.min(0, Math.max(H - H * z, y)); p.style.transform = z > 1 ? `translate(${x}px,${y}px) scale(${z})` : ''; row.style.overflowX = z > 1 ? 'hidden' : 'auto'; };
  const rest = () => { z = 1; x = y = 0; const p = pic(); if (p) p.style.transform = ''; row.style.overflowX = 'auto'; };
  const soft = () => { const p = pic(); if (p) { p.style.transition = 'transform .26s cubic-bezier(.32,.72,0,1)'; setTimeout(() => { p.style.transition = ''; }, 280); } };
  const two = t => ({ d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  el.addEventListener('touchstart', e => { if (e.target.closest('button')) return; if (e.touches.length === 2) { const t = two(e.touches); g = { two: t, z, x, y }; } else if (e.touches.length === 1) g = { sx: e.touches[0].clientX, sy: e.touches[0].clientY, x, y, dx: 0, dy: 0 }; }, { passive: true });
  el.addEventListener('touchmove', e => { if (!g) return; if (g.two && e.touches.length === 2) { const t = two(e.touches); z = Math.max(1, Math.min(6, g.z * t.d / g.two.d)); x = t.x - (g.two.x - g.x) * z / g.z; y = t.y - (g.two.y - g.y) * z / g.z; put(); g.moved = true; } else if (!g.two) { g.dx = e.touches[0].clientX - g.sx; g.dy = e.touches[0].clientY - g.sy; if (Math.hypot(g.dx, g.dy) > 10) g.moved = true; if (z > 1) { x = g.x + g.dx; y = g.y + g.dy; put(); } else if (g.moved && Math.abs(g.dy) > Math.abs(g.dx)) { row.style.transform = `translateY(${g.dy}px)`; grip.move(g.dy); } } }, { passive: true });
  el.addEventListener('touchend', e => { if (!g || e.touches.length) return; const k = g; g = null; row.style.transform = ''; if (z <= 1.02) rest(); if (k.two) return; if (k.moved) { if (z === 1 && Math.abs(k.dy) > Math.abs(k.dx)) { if (Math.abs(k.dy) > 90) return close(row, k.dy); row.animate([{ transform: `translateY(${k.dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)' }); } grip.stop(); return; }
    const now = Date.now(); if (now - tap < 300) { clearTimeout(tapT); tap = 0; soft(); if (z > 1) rest(); else { z = 2.6; x = k.sx - k.sx * z; y = k.sy - k.sy * z; put(); } } else { tap = now; tapT = setTimeout(() => el.classList.toggle('bare'), 300); } });
  el.addEventListener('touchcancel', () => { g = null; row.style.transform = ''; grip.stop(); });
  return { el, get item() { return items[i]; }, shut() { el.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); } };
}
