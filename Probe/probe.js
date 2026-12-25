// The page's side of Orbit's log (Orbit/Diary.swift). Runs before anything else in the page, in normal Orbit and in Sputnik, whatever
// design is open. It only watches: errors, taps and how fast they were answered, stutters, pictures and requests that failed. The
// lines go to the app, which keeps them on the phone. window.orbitProbe.report() is the page's part of "Copy everything for Claude".
(() => {
  if (window.orbitProbe || !window.webkit?.messageHandlers?.orbit) return;
  const post = m => { try { webkit.messageHandlers.orbit.postMessage(m); } catch { /* the page is closing */ } };
  const began = performance.now(), now = () => performance.now(), ms = n => `${Math.round(n)} ms`, short = (s, n = 60) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  let lines = [], timer = 0;
  const flush = () => { clearTimeout(timer); timer = 0; while (lines.length) post({ cmd: 'diary', lines: lines.splice(0, 60) }); };
  const note = (kind, text, soon) => { if (lines.length > 300) return; lines.push([kind, String(text).slice(0, 650)]); if (soon) flush(); else if (!timer) timer = setTimeout(flush, 600); };
  addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  // ---- errors: each different one once, then only counted
  const errors = new Map();
  const wrong = (what, where = '') => { const k = short(what, 300) + (where ? ` at ${short(where, 260)}` : ''), n = (errors.get(k) || 0) + 1; errors.set(k, n); if (errors.size > 60) errors.delete(errors.keys().next().value); if (n === 1 || n === 10 || n === 100) note('error', n > 1 ? `${n} times: ${k}` : k, true); };
  const stack = e => String(e?.stack || '').split('\n').slice(0, 5).map(l => l.replace(/orbit:\/\/app\//g, '').replace('@', ' in ')).join(' < ');   // Safari writes name@file, which the log would take for an email address
  const lost = { img: new Map(), net: new Map() }, count = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const host = u => { try { const x = new URL(u, location.href); return x.protocol === 'orbit:' ? x.pathname.slice(1) : x.host + x.pathname.slice(0, 60); } catch { return short(u, 60); } };
  addEventListener('error', e => {
    const t = e.target;
    if (t && t !== window && t.tagName) { if (t.tagName === 'IMG') { const h = host(t.currentSrc || t.src); count(lost.img, h); if (lost.img.get(h) === 1) note('picture', `didn't load: ${h}`); } else if (t.tagName !== 'SOURCE') wrong(`${t.tagName.toLowerCase()} didn't load: ${host(t.src || t.href || '')}`); return; }
    wrong(e.message, stack(e.error) || `${host(e.filename || '')}:${e.lineno}:${e.colno}`);
  }, true);
  addEventListener('unhandledrejection', e => { const r = e.reason; if (r && r.name === 'AbortError') return; wrong(`promise: ${r?.message || r}`, stack(r)); });
  for (const k of ['error', 'warn']) { const old = console[k]; console[k] = (...a) => { wrong(`console ${k}: ${a.map(x => x?.message || (typeof x === 'object' ? (() => { try { return JSON.stringify(x); } catch { return 'object'; } })() : x)).join(' ')}`); return old.apply(console, a); }; }

  // ---- requests: which service failed, never what was asked
  const raw = window.fetch;
  window.fetch = async function (u, o) {
    const t = now(), s = String(u?.url || u); let name = s;
    try { const q = new URL(s, location.href); if (q.pathname.endsWith('/net')) name = JSON.parse(q.searchParams.get('r')).url; } catch { /* its own address then */ }
    try {
      const r = await raw.apply(this, arguments), took = now() - t;
      if (!r.ok && !(r.status === 404 && /^(orbit:\/\/app\/)?(ear|band|artist)\b/.test(s))) { const h = `${host(name)} answered ${r.status}`; count(lost.net, h); if (lost.net.get(h) <= 2) note('request', `${h} after ${ms(took)}`); }
      else if (took > 6000) note('request', `${host(name)} took ${ms(took)}`);
      return r;
    } catch (e) { if (e?.name !== 'AbortError') { const h = `${host(name)} failed: ${short(e?.message)}`; count(lost.net, h); if (lost.net.get(h) <= 2) note('request', h); } throw e; }
  };

  // ---- where you are, and the page standing still
  const visible = e => !!e && !e.hidden && e.getClientRects().length > 0;
  const place = () => { const p = document.getElementById('player'); if (p && p.classList.contains('open')) return 'player'; const s = [...document.querySelectorAll('.screen')].filter(visible).pop(), h = s && s.querySelector('h1'); return short(h && (h.textContent || h.getAttribute('aria-label')) || (s ? 'a page' : 'nowhere'), 40); };
  let was = '', beat = now(), awake = 0; const stills = [];
  setInterval(() => {
    const t = now(), gap = t - beat - 1000; beat = t; if (document.hidden || t < awake) return;
    if (gap > 400 && gap < 60000) { stills.push(gap); note('slow', `the page stood still for ${ms(gap)} in ${was}`); }
    const at = place(); if (at !== was) { was = at; note('place', at); }
  }, 1000);
  document.addEventListener('visibilitychange', () => { beat = now(); awake = document.hidden ? Infinity : beat + 1500; });   // iOS wakes the page slowly: that isn't the page standing still

  // ---- taps: what was touched, and when the screen first changed after it
  const taps = [], name = e => { const b = e?.closest?.('button,a,[role=button],[role=link],[data-play],[data-go],[data-tab],input') || e; if (!b) return 'nothing'; const d = b.dataset ? Object.keys(b.dataset)[0] : ''; return short(b.getAttribute?.('aria-label') || (b.tagName === 'INPUT' ? 'text field' : b.innerText) || d || b.className?.baseVal || b.className || b.tagName, 40) || b.tagName.toLowerCase(); };
  let watching = 0, late = 0, frames = 0, worst = 0;
  // pictures per second only while something moves: a finger is down, a page scrolls, or the two seconds after
  const watch = () => { const until = now() + 2000; if (watching) { watching = until; return; } watching = until; let last = 0; late = frames = worst = 0;
    const f = t => { if (last && now() > awake) { const d = t - last; frames++; if (d > 50) late++; worst = Math.max(worst, d); } last = t; if (now() < watching && !document.hidden) requestAnimationFrame(f); else { watching = 0; if (worst > 120 || late > 8) note('stutter', `${late} of ${frames} pictures late, the longest ${ms(worst)}, in ${was || place()}`); } }; requestAnimationFrame(f); };
  document.addEventListener('pointerdown', watch, { capture: true, passive: true }); document.addEventListener('scroll', watch, { capture: true, passive: true });
  document.addEventListener('click', e => {
    const at = e.timeStamp || now(), what = name(e.target); requestAnimationFrame(() => setTimeout(() => { const d = now() - at; taps.push(d); if (taps.length > 400) taps.shift(); note(d > 120 ? 'slow tap' : 'tap', `${what}, answered in ${ms(d)}`); }, 0));
  }, { capture: true, passive: true });

  // ---- the page is there and answers: Sputnik closes a design that never says this
  const alive = () => { try { return typeof window.orbitState === 'function' && !!window.orbitLocal && document.body && document.body.innerText.trim().length > 0; } catch { return false; } };
  const wait = setInterval(() => { if (!alive()) return; clearInterval(wait); requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { post({ cmd: 'alive', text: `after ${ms(now() - began)}, ${errors.size} errors` }); }, 300))); }, 200);

  const mid = l => { const s = [...l].sort((a, b) => a - b); return s.length ? `${ms(s[s.length >> 1])} in the middle, ${ms(s[Math.floor(s.length * .95)])} for the slow ones` : 'none yet'; };
  const top = (m, n = 8) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v}x ${k}`).join('\n  ');
  const HIDE = /token|secret|passw|cookie|auth|pairing|orbitLibrary/i;
  async function report() {
    const out = [], add = (k, v) => { if (v !== '' && v != null) out.push(`${k}: ${v}`); }, call = async n => { try { return await window.orbitLocal.call(n); } catch (e) { return { failed: e.message }; } };
    add('open for', `${Math.round((now() - began) / 1000)} s, in ${place()}, ${innerWidth}x${innerHeight}, safe areas ${getComputedStyle(document.documentElement).getPropertyValue('--sat')} ${getComputedStyle(document.documentElement).getPropertyValue('--sab')}`);
    try { const t = current(); add('player', JSON.stringify({ song: t && `${t.title} (${t.id})`, playing: P.playing, loading: P.loading, at: Math.round(P.position), long: Math.round(P.duration), queue: P.queue && P.queue.length, error: P.error || undefined, engine: window.orbitEngine })); } catch { /* another design may not have these */ }
    try { const l = await call('playlists'), k = await call('likes'), o = await call('offlineState'); add('library', `${l.length} playlists, ${l.filter(p => p.cover).length} with their own cover, ${k.length} likes, ${(o.ids || []).length} songs on the phone`); } catch { /* same */ }
    // beat readings: which downloaded songs have none, and since when it tried
    try { add('hears the music', `${OrbitEar.says()}; ${OrbitEar.progress()}`); if (OrbitEar.why) add('not read', OrbitEar.why().slice(0, 12).join('\n  ') || 'nothing'); } catch { /* same */ }
    try { const a = document.querySelector('.screen:not([hidden]) .at'); if (a && a._live) add('artist picture', JSON.stringify(a._live.state())); } catch { /* same */ }
    add('taps', `${taps.length}, ${mid(taps)}`); add('page stood still', `${stills.length} times`); add('memory', performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) + ' MB' : '');
    add('errors', top(errors, 25)); add("pictures that didn't load", top(lost.img)); add('requests that failed', top(lost.net));
    const set = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k) || ''; set.push(HIDE.test(k) ? `${k} (hidden)` : v.length <= 90 ? `${k}=${v}` : `${k} ${(v.length / 1000).toFixed(1)} KB`); }
    add('settings', set.sort().slice(0, 80).join('; ')); flush(); return out.join('\n');
  }
  window.orbitProbe = { report, note, errors, taps, lost, place, flush };
})();
