// Sputnik's check-up, the page's half (Sputnik/CheckUp.swift runs it, one step at a time, with a time limit for each). It uses the pages
// the way a finger would, and says what it saw. It never changes the library, and it leaves the player as it was.
// A newer version can arrive online (tools in the list), so a new question about the phone needs no install.
(() => {
  const wait = n => new Promise(r => setTimeout(r, n)), now = () => performance.now(), ms = n => `${Math.round(n)} ms`, N = window.orbitProbe;
  const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const screen = () => [...document.querySelectorAll('.screen')].filter(e => !e.hidden && e.getClientRects().length).pop();
  const until = async (f, most) => { const t = now(); while (now() - t < most) { let v; try { v = f(); } catch { v = 0; } if (v) return now() - t; await wait(50); } return -1; };
  const errors = () => (N ? [...N.errors.values()].reduce((a, b) => a + b, 0) : 0), newest = n => (N ? [...N.errors.keys()].slice(-n).join(' | ') : '');
  const loading = e => !!e.querySelector('.sk-row,.rt-load,.ly-state.loading');
  const wide = e => [...e.querySelectorAll('*')].filter(x => { const r = x.getBoundingClientRect(); return r.width > innerWidth + 1 && r.height > 20 && getComputedStyle(x).position !== 'absolute' && !x.closest('[class*=scroll],[class*=row],.shelf,.at,canvas,svg'); }).length;

  // opens a page and waits until it shows something
  async function page(open, most = 12000) {
    const e0 = errors(), t0 = now(); open(); await paint(); const first = now() - t0, s = screen(); if (!s) return { ok: false, text: 'no page came up' };
    const full = await until(() => !loading(screen()) && screen().innerText.trim().length > 12, most), e = errors() - e0, h = screen().querySelector('h1'), broken = [...screen().querySelectorAll('img')].filter(i => i.complete && !i.naturalWidth && i.currentSrc && i.getClientRects().length).length;
    await wait(700);
    const bad = [full < 0 && `still loading after ${most / 1000} s`, e > 0 && `${e} errors: ${newest(Math.min(3, e))}`, broken > 2 && `${broken} pictures missing`, wide(screen()) > 0 && `${wide(screen())} things wider than the screen`, first > 250 && 'slow to react'].filter(Boolean);
    return { ok: !bad.length, text: [`"${(h && (h.textContent || h.getAttribute('aria-label')) || '').trim().slice(0, 40)}"`, `reacted in ${ms(first)}`, full >= 0 && `full after ${ms(first + full)}`, ...bad].filter(Boolean).join(', ') };
  }
  // pictures a second while something moves
  async function pace(seconds) { let n = 0, late = 0, worst = 0, last = 0; const end = now() + seconds * 1000; await new Promise(r => { const f = t => { if (last) { n++; const d = t - last; if (d > 34) late++; worst = Math.max(worst, d); } last = t; if (now() < end) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); setTimeout(r, seconds * 1000 + 2000); }); return { rate: Math.round(n / seconds), late, worst }; }
  // Low Power Mode (and a hot phone) holds every page at 30: even, and nothing a design can change
  const held = p => p.rate >= 27 && p.rate <= 31 && p.worst < 70, smoothly = (p, least) => held(p) || (p.rate >= least && p.worst < 150);
  const paceText = p => held(p) ? `an even 30 pictures a second, the most iOS allows in Low Power Mode` : `${p.rate} pictures a second, ${p.late} late, the longest ${ms(p.worst)}`;
  // does a canvas change, and is anything on it?
  const look = c => { try { const s = document.createElement('canvas'); s.width = s.height = 24; const g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 24, 24); return [...g.getImageData(0, 0, 24, 24).data]; } catch { return null; } };
  const differ = (a, b) => a && b ? a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length : 0, filled = a => !!a && a.some((v, i) => i % 4 === 3 && v > 8);

  const steps = [];
  const step = (name, run, more = {}) => steps.push({ name, run, limit: 20, picture: true, ...more });
  step('Home', () => page(() => { closePlayer(); switchTab('home'); }));
  step('Scrolling Home', async () => { const s = screen(), top = s.scrollTop; let on = true; const t0 = now(); (function f() { if (!on) return; s.scrollTop = 900 * (1 - Math.cos((now() - t0) / 700)) / 2; requestAnimationFrame(f); })(); const p = await pace(2.8); on = false; s.scrollTop = top; return { ok: smoothly(p, 50), text: paceText(p) }; }, { picture: false });
  step('Search', () => page(() => switchTab('search')));
  step('A search', async () => { const t = now(), r = await call('searchSmart', 'blinding lights', 'all', false).catch(e => ({ failed: e.message })), n = JSON.stringify(r).length; return { ok: !r.failed && n > 400, text: r.failed || `answered in ${ms(now() - t)}` }; }, { picture: false, limit: 25 });
  step('Library', () => page(() => switchTab('library')));
  step('A playlist', async () => { const l = (await call('playlists')).filter(p => p.count).sort((a, b) => b.count - a.count); if (!l.length) return { skip: 'no playlists here yet' }; const r = await page(() => go('playlist', l[0].id)); return { ...r, text: `${l[0].count} songs, ${r.text}` }; });
  for (const [k, n] of [['liked', 'Liked songs'], ['recent', 'Recently played'], ['stats', 'Stats'], ['settings', 'Settings']]) step(n, () => page(() => { switchTab('library'); go(k); }));
  // artist pages: the two you play most, and two that failed or were hard before
  const artist = i => async () => {
    let id; if (i < 2) { const l = await call('libraryArtists').catch(() => []); const a = l[i]; if (!a) return { skip: 'no artists in the library' }; id = a.id || (a.artist && a.artist.id); if (!id && a.name) { const m = JSON.stringify(await call('search', a.name)).match(/UC[\w-]{22}/); id = m && m[0]; } } else id = ['UClYV6hHlupm_S_ObS1W-DYw', 'UCz51ZodJbYUNfkdPHOjJKKw'][i - 2];
    if (!id) return { skip: 'artist not found' };
    const r = await page(() => { switchTab('home'); go('artist', id); }), t = now(), live = () => { const e = screen().querySelector('.at'); return e && e._live && e._live.state(); }, got = await until(() => { const s = live(); return s && s.cut; }, 14000), s = live();
    return { ok: r.ok && got >= 0, text: `${r.text}; ${got >= 0 ? `their picture after ${ms(now() - t)}${s.playing ? ', moving' : ''}` : `NO PICTURE after 14 s (${JSON.stringify(s || 'no top')})`}` };
  };
  for (let i = 0; i < 4; i++) step(i < 2 ? `Artist you play, ${i + 1}` : ['The Weeknd', 'Sabrina Carpenter'][i - 2], artist(i), { limit: 40 });
  step('An album', async () => { const l = await call('libraryAlbums').catch(() => []), a = l.find(x => x.id || x.albumId); if (!a) return { skip: 'no albums in the library' }; return page(() => { switchTab('home'); go('album', a.id || a.albumId); }); });

  const heard = s => { const d = s.drive ? s.drive(songClock()) : {}; return ['kick', 'snare', 'low', 'voice'].map(k => `${k} ${(d[k] || 0).toFixed(2)}`).join(' '); };

  // the player with the song that is in the bar; it plays for some seconds only if it was paused, and is paused again after
  let was = null;
  step('Sound', async () => { const t = current(); if (!t) return { skip: 'no song in the bar: play one first' }; was = P.playing; if (!was) send('toggle'); const t0 = now(), at = P.position, got = await until(() => P.playing && !P.loading && P.position > at + .6, 20000); return { ok: got >= 0 && got < 6000, text: got < 0 ? `no sound after 20 s${P.error ? `: ${P.error}` : ''}` : was ? 'already playing' : `playing after ${ms(now() - t0)}, ${offlineIds.has(t.id) ? 'from the phone' : 'streamed'}` }; }, { picture: false, limit: 25 });
  step('Player', async () => { if (!current()) return { skip: 'no song in the bar' }; const e0 = errors(), t0 = now(); openPlayer(); await paint(); const first = now() - t0; await wait(1800); const c = [...document.querySelectorAll('#player canvas')].filter(x => x.getClientRects().length && x.width > 40), a = c.map(look); await wait(900); const moved = c.filter((x, i) => differ(a[i], look(x)) > .4).length, p = await pace(3), e = errors() - e0; const some = a.filter(filled).length;
    return { ok: some > 0 && (moved > 0 || !P.playing) && !e && smoothly(p, 45), text: `opened in ${ms(first)}, ${some} of ${c.length} pictures drawn, ${moved} moving, ${paceText(p)}${e ? `, ${e} errors: ${newest(2)}` : ''}` }; });
  step('Hears the song', async () => { const t = current(); if (!t || !window.OrbitEar) return { skip: 'no song in the bar' }; const got = await until(() => OrbitEar.now(), 25000), why = OrbitEar.why ? OrbitEar.why().slice(0, 5).join('; ') : ''; const s = OrbitEar.now(); return { ok: got >= 0, text: `${got >= 0 ? `yes, after ${ms(got)}, ${heard(s)}` : `NO: ${OrbitEar.says()}`}; ${OrbitEar.progress()}${why ? `; not read: ${why}` : ''}` }; }, { limit: 32, picture: false });
  step('Lyrics', async () => { const t = current(); if (!t) return { skip: 'no song in the bar' }; const t0 = now(), l = await ensureLyrics(t).catch(e => ({ failed: e.message })), n = l && l.synced ? l.synced.length : 0; document.querySelector('#player [data-pane=lyrics]')?.click(); const shown = n ? await until(() => npView === 'lyrics' && document.querySelector('#player .ly, #player .lyx'), 6000) : 0; await wait(900); return { ok: n > 0 && shown >= 0, text: shown < 0 ? 'the lyrics page stayed empty' : l && l.failed || (n ? `${n} timed lines in ${ms(now() - t0)}` : 'no timed lyrics for this song') }; });
  step('Closing the player', async () => { document.querySelector('#player [data-pane=lyrics][aria-pressed=true]')?.click(); await wait(400); const t0 = now(); closePlayer(); await paint(); const d = now() - t0; if (was === false && P.playing) send('toggle'); await wait(500); switchTab('home'); return { ok: d < 200 && !document.getElementById('player').classList.contains('open'), text: ms(d) }; });
  step('Saved settings', async () => { try { localStorage.setItem('sputnik.try', '1'); const ok = localStorage.getItem('sputnik.try') === '1'; localStorage.removeItem('sputnik.try'); const e = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : {}; return { ok, text: `${localStorage.length} kept${e.usage ? `, ${Math.round(e.usage / 1e6)} MB for the page` : ''}` }; } catch (e) { return { ok: false, text: e.message }; } }, { picture: false });

  window.orbitCheck = { list: () => JSON.stringify(steps.map(s => ({ name: s.name, limit: s.limit, picture: s.picture }))), async run(i) { try { return JSON.stringify(await steps[i].run()); } catch (e) { return JSON.stringify({ ok: false, text: `${e.message} ${(e.stack || '').split('\n').slice(0, 2).join(' ')}` }); } } };
})();
