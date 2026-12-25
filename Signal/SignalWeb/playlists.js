'use strict';
// Signal 3.22: your own playlists, kept on this phone (local.js vList* calls, D.vLists). You › Playlists lists them (and,
// signed in, your YouTube playlists behind one row); a playlist page plays, shuffles, downloads, renames, reorders and
// removes; every video's ⋯ menu has Save to playlist (a panel with your playlists ticked, and New playlist).
// Nothing here asks YouTube for anything, except the downloads: one stream lookup per downloaded video, one at a time and
// at least 45 s apart (DL_GAP), only for playlists you switch Download on for. The app keeps the files (VideoDownloads.swift)
// and plays a downloaded video from the phone with no lookup at all.
(() => {
  if (!window.VIDEO_ONLY) return;
  Object.assign(I, {
    dl: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    dlOn: '<circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none"/><path d="M12 7v7.5M8.8 11.8 12 15l3.2-3.2M8 17.5h8" stroke="var(--bg)" stroke-width="2"/>',
    pencil: '<path d="M4 20h4L19.5 8.5l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    grip: '<path d="M5 9h14M5 15h14"/>',
    trash: '<path d="M4.5 7h15M10 7V4.5h4V7M6.5 7l1 13h9l1-13"/>',
    listAdd: '<path d="M4 6h11M4 11h11M4 16h7M18 13v8M14 17h8"/>',
    minus: '<circle cx="12" cy="12" r="9.5" fill="currentColor" stroke="none"/><path d="M8 12h8" stroke="var(--bg)" stroke-width="2.2"/>',
  });

  // ---- downloads: what the app has (window.signalOffline), and fetching the rest one at a time
  let OFF = { ids: [], active: null, progress: 0, bytes: 0 };
  const DL_GAP = 45e3;   // at least this long between two download lookups (Nozza's rule: keep YouTube requests low)
  let lastLookup = 0, pumping = false, pumpTimer = 0, keptKey = '';
  const failures = new Map();   // id -> failed attempts this session (two, then it's left until the next launch)
  const listeners = new Set();
  const onOffline = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  window.signalOffline = state => {
    OFF = { ...OFF, ...state };
    call('vOfflineState', OFF.ids || []).catch(() => {});
    if (state.failed) {
      failures.set(state.failed, (failures.get(state.failed) || 0) + 1);
      call('vLogEvent', 'downloadFailed', { id: state.failed, msg: String(state.error || '').slice(0, 160) }).catch(() => {});
    }
    listeners.forEach(fn => { try { fn(OFF); } catch { /* a screen that went away */ } });
    if (!state.active) pumpSoon(state.failed ? 5e3 : 0);
  };
  function pumpSoon(ms = 0) { clearTimeout(pumpTimer); pumpTimer = setTimeout(pump, ms); }
  async function pump() {
    if (!NATIVE || pumping) return;
    pumping = true;
    try {
      const wanted = await call('vOfflineWanted');
      const key = wanted.map(v => v.id).sort().join(',');
      if (key !== keptKey) { keptKey = key; send('videoDownloadsKeep', { ids: wanted.map(v => v.id) }); }
      if (OFF.active || !wanted.some(v => !(OFF.ids || []).includes(v.id))) return;
      const wait = lastLookup + DL_GAP - Date.now();
      if (wait > 0) return pumpSoon(wait);
      const skip = [...failures].filter(([, n]) => n >= 2).map(([id]) => id);
      lastLookup = Date.now();
      let r;
      try { r = await call('vOfflineNext', skip); } catch (e) {
        const v = wanted.find(x => !(OFF.ids || []).includes(x.id) && !skip.includes(x.id));
        if (v) failures.set(v.id, (failures.get(v.id) || 0) + 1);
        return pumpSoon(DL_GAP);
      }
      if (!r) return;
      if (r.wait) return pumpSoon(r.wait);
      if (r.skip) { failures.set(r.skip, 2); return pumpSoon(0); }
      const cellular = await call('vOfflineCellular').catch(() => false);
      OFF.active = r.v.id; OFF.progress = 0;
      listeners.forEach(fn => { try { fn(OFF); } catch { /* gone */ } });
      send('videoDownload', { id: r.v.id, url: r.url, title: r.v.title || '', cellular });
    } catch { /* tried again on the next change */ } finally { pumping = false; }
  }
  if (NATIVE) setTimeout(() => { send('videoDownloadsState'); pumpSoon(8e3); }, 1500);   // after the launch's own requests
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pumpSoon(2e3); });

  const isOffline = id => (OFF.ids || []).includes(id);
  const mb = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(n / 1e6))} MB`);
  const runtime = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return !s ? '' : h ? `${h} h ${m} min` : `${Math.max(1, m)} min`; };
  // A playlist's state of downloading, in words
  const dlText = p => !p.offline ? '' : !p.count ? 'Download on' : p.saved >= p.count ? 'Downloaded' : `Downloading ${p.saved}/${p.count}`;

  // ---- a name: the app's own dialog (iOS shows no prompt() in a web view)
  function nameBox(title, value, action) {
    return new Promise(resolve => {
      const el = $('#sheet');
      el.innerHTML = `<form class="dialog vpl-dialog"><b>${esc(title)}</b><input value="${esc(value || '')}" maxlength="100" placeholder="Playlist name" autocapitalize="sentences" autocomplete="off" enterkeyhint="done"><div><button type="button" class="btn" data-no>Cancel</button><button class="btn primary">${esc(action)}</button></div></form>`;
      el.hidden = false; el.classList.add('open');
      const input = $('input', el), done = v => { el.classList.remove('open'); el.hidden = true; input.blur(); resolve(v); };
      setTimeout(() => { input.focus(); input.select(); }, 60);
      el.onclick = e => { if (e.target.closest('[data-no]') || e.target === el) done(null); };
      $('form', el).onsubmit = e => { e.preventDefault(); done(input.value.replace(/\s+/g, ' ').trim() || null); };
    });
  }
  async function createPlaylist(v = null) {
    const name = await nameBox('New playlist', '', 'Create');
    if (!name) return null;
    const id = await call('vListCreate', name, v);
    buzz('medium');
    pumpSoon(0);
    return id;
  }

  // A playlist's picture: its first video's, layered like YouTube's playlist thumbnails, with the count on it
  const art = p => `<span class="ch-pl-art vpl-art">${p.firstId ? img(videoArt({ id: p.firstId, art: p.art })) : `<span class="vpl-empty">${icon('queue')}</span>`}<em>${icon('queue')}${p.count}</em></span>`;
  const tile = p => `<button class="ch-playlist vpl-tile" data-go="vmylist" data-arg="${esc(p.id)}">${art(p)}
    <span class="vtext"><b>${esc(p.name)}</b><small>${esc([plural(p.count, 'video'), runtime(p.seconds)].filter(Boolean).join(' · '))}</small>${p.offline ? `<small class="vpl-dlstate ${p.saved >= p.count ? 'done' : ''}">${icon(p.saved >= p.count && p.count ? 'dlOn' : 'dl')}${esc(dlText(p))}</small>` : ''}</span></button>`;

  // ---- You › Playlists
  window.VPlaylistsScreen = (body, setTitle) => {
    setTitle('Playlists');
    aeroTitleBar(body, 'vset-screen vlib-screen vpl-screen');
    let off = () => {};
    const draw = () => load(body, async () => {
      const [lists, acct, cell] = await Promise.all([call('vLists'), call('vProfileAccount').catch(() => null), call('vOfflineCellular').catch(() => false)]);
      body.innerHTML = `<h1 class="big">Playlists</h1>
        <button class="ch-sub vpl-new" data-vpl-new>${icon('plus')} New playlist</button>
        <div class="vpl-list">${lists.map(tile).join('') || `<div class="vpl-none">${icon('listAdd')}<b>No playlists yet</b><p>Make one here, or tap ⋯ on any video and choose Save to playlist.</p></div>`}</div>
        <section class="signal-settings-page vset-group vpl-settings"><h2>Downloads</h2>
          <button class="vlink vswitch ${cell ? 'on' : ''}" data-vpl-cell role="switch" aria-checked="${!!cell}">${icon('wifi')}<span>Download over mobile data<small>Off: downloads wait for Wi-Fi</small></span><i class="vtoggle"></i></button>
          <div class="vlink vpl-space">${icon('dl')}<span>On this phone<small data-vpl-space>${esc(spaceText())}</small></span></div></section>
        ${acct ? `<section class="signal-settings-page vset-group vpl-settings"><h2>On YouTube</h2><button class="vlink" data-vpl-yt>${icon('video')}<span>Your YouTube playlists<small>Loads when you tap it</small></span>${icon('back')}</button></section>` : ''}`;
      $('[data-vpl-new]', body).onclick = async () => { const id = await createPlaylist(); if (id) { draw(); go('vmylist', id); } };
      $('[data-vpl-cell]', body).onclick = async e => {
        const b = e.currentTarget, on = !b.classList.contains('on');
        b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); buzz();
        await call('vSetOfflineCellular', on).catch(() => {});
        toast(on ? 'Downloads use Wi-Fi or mobile data' : 'Downloads wait for Wi-Fi');
      };
      const yt = $('[data-vpl-yt]', body);
      if (yt) yt.onclick = async () => {
        if (yt.disabled) return;
        yt.disabled = true;
        let list;
        try { list = (await call('vSignedPage', 'FEplaylist_aggregation')).playlists || []; }
        catch { if (yt.isConnected) toast('Could not load your YouTube playlists. Tap to retry.'); return; }
        finally { yt.disabled = false; }
        if (!yt.isConnected) return;
        openPanel('Your YouTube playlists', list.map(p => `<button class="vlink" data-go="vplaylist" data-arg="${esc(p.id)}">${icon('video')}<span>${esc(p.title)}</span>${icon('back')}</button>`).join('') || '<p class="hint">No playlists found.</p>');
      };
      off();
      off = onOffline(() => {
        if (!body.isConnected) return off();
        const s = $('[data-vpl-space]', body); if (s) s.textContent = spaceText();
        call('vLists').then(now => { if (!body.isConnected) return; body.querySelectorAll('.vpl-tile').forEach(t => { const p = now.find(x => x.id === t.dataset.arg); if (p) t.outerHTML = tile(p); }); }).catch(() => {});
      });
    });
    window.signalPlaylistsRedraw = () => { if (body.isConnected) draw(); };
    draw();
  };
  function spaceText() {
    const n = (OFF.ids || []).length;
    return `${plural(n, 'video')} · ${mb(OFF.bytes || 0)}${OFF.active ? ` · downloading ${Math.round((OFF.progress || 0) * 100)}%` : ''}`;
  }

  // ---- one of your playlists
  window.VMyListScreen = id => (body, setTitle) => {
    aeroTitleBar(body, 'vset-screen vlib-screen vpl-screen');
    let editing = false, off = () => {};
    const draw = () => load(body, async () => {
      const p = await call('vList', id);
      if (!p) { setTitle('Playlist'); body.innerHTML = '<p class="hint">This playlist was deleted.</p>'; return; }
      setTitle(p.name);
      const list = p.videos, k = reg(list, { myList: id });
      const first = list[0];
      const meta = [plural(p.count, 'video'), runtime(p.seconds)].filter(Boolean).join(' · ');
      const row = (v, i) => editing
        ? `<div class="vrow vpl-edit-row" data-vid="${esc(v.id)}" data-i="${i}"><button class="vpl-del" data-vpl-del="${i}" aria-label="Remove">${icon('minus')}</button><div class="vthumb">${img(videoArt(v))}${badge(v)}</div>
            <span class="vtext"><b>${vtitle(v)}</b>${v.channel ? `<small>${esc(v.channel)}</small>` : ''}</span><span class="vpl-grip" data-vpl-grip aria-label="Drag to reorder">${icon('grip')}</span></div>`
        : vrow(v, `${k}:${i}`).replace('<span class="vtext">', `<span class="vtext">${isOffline(v.id) ? `<i class="vpl-saved" aria-label="Downloaded">${icon('dlOn')}</i>` : ''}`);
      body.innerHTML = `<div class="pl-head vpl-head ${first ? 'ambient' : ''}" ${first ? ambient(videoArt(first)) : ''}>
          ${first ? img(videoArt(first)) : `<div class="vpl-cover-empty">${icon('queue')}</div>`}
          <h1>${esc(p.name)}</h1><p class="hint">${esc(meta || 'No videos yet')}${p.offline ? ` · <span class="vpl-dlstate ${p.saved >= p.count ? 'done' : ''}" data-vpl-dltext>${esc(dlText(p))}</span>` : ''}</p>
          ${editing ? `<button class="ch-sub vpl-done" data-vpl-doneedit>Done</button>` : `<div class="vpl-actions">
            <button class="ch-sub vpl-play" data-vpl-play ${list.length ? '' : 'disabled'}>${icon('play')} Play all</button>
            <button class="vpl-icon" data-vpl-shuffle aria-label="Shuffle" ${list.length ? '' : 'disabled'}>${icon('shuffle')}</button>
            <button class="vpl-icon ${p.offline ? 'on' : ''}" data-vpl-dl aria-label="${p.offline ? 'Downloaded: remove download' : 'Download'}" aria-pressed="${p.offline}">${icon(p.offline ? 'dlOn' : 'dl')}</button>
            <button class="vpl-icon" data-vpl-menu aria-label="Playlist options">${icon('more')}</button></div>`}
        </div>
        ${editing && list.length ? '<p class="hint vpl-edit-hint">Drag ☰ to reorder. Tap ⊖ to remove.</p>' : ''}
        <div class="vfeed vpl-rows">${list.map(row).join('') || `<div class="vpl-none">${icon('listAdd')}<b>Nothing here yet</b><p>Tap ⋯ on any video and choose Save to playlist.</p></div>`}</div>`;
      if (editing) return bindEdit(p);
      const shuffled = () => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      $('[data-vpl-play]', body).onclick = () => { if (list.length) playVideo(list[0], { queue: list.slice(1) }); };
      $('[data-vpl-shuffle]', body).onclick = () => { if (!list.length) return; const a = shuffled(); buzz(); playVideo(a[0], { queue: a.slice(1) }); };
      $('[data-vpl-dl]', body).onclick = () => toggleDownload(p);
      $('[data-vpl-menu]', body).onclick = () => sheet(`<div class="sheet-title">${esc(p.name)}<small>${esc(meta || 'Empty')}</small></div>`,
        [['Rename', 'rename'], ...(list.length ? [['Edit order and videos', 'edit']] : []), [p.offline ? 'Remove download' : 'Download', 'dl'], ['Delete playlist', 'delete', 'danger']], async act => {
          if (act === 'rename') { const name = await nameBox('Rename playlist', p.name, 'Save'); if (name && await call('vListRename', id, name)) draw(); }
          if (act === 'edit') { editing = true; draw(); }
          if (act === 'dl') toggleDownload(p);
          if (act === 'delete' && await confirmBox(`Delete “${p.name}”?`, p.offline ? 'Its downloads are removed from this phone too. The videos stay on YouTube.' : 'The videos stay on YouTube.', 'Delete playlist')) {
            await call('vListDelete', id); pumpSoon(0); toast('Playlist deleted'); if (window.signalPlaylistsRedraw) window.signalPlaylistsRedraw(); back();
          }
        }, 'vmenu');
    });
    async function toggleDownload(p) {
      const on = !p.offline;
      if (!on && p.saved && !await confirmBox('Remove download?', `${plural(p.saved, 'video')} will be removed from this phone (unless another downloaded playlist has them).`, 'Remove')) return;
      await call('vListOffline', id, on); buzz('medium');
      if (on) toast(NATIVE ? (p.count ? `Downloading ${plural(p.count, 'video')}, one at a time` : 'Videos you add will download') : 'Downloads work in the iPhone app');
      pumpSoon(0); draw();
    }
    function bindEdit(p) {
      $('[data-vpl-doneedit]', body).onclick = () => { editing = false; draw(); };
      const rows = $('.vpl-rows', body);
      rows.onclick = async e => {
        const d = e.target.closest('[data-vpl-del]'); if (!d) return;
        const r = d.closest('.vrow'), vid = r.dataset.vid;
        r.classList.add('vpl-gone');
        await call('vListRemove', id, vid); buzz(); pumpSoon(0);
        setTimeout(() => { r.remove(); if (!rows.querySelector('.vrow')) { editing = false; draw(); } }, 180);
      };
      // drag the ☰ to reorder: the row follows the finger, the others make room; the new order is kept on let go
      rows.querySelectorAll('[data-vpl-grip]').forEach(g => {
        g.addEventListener('pointerdown', e => {
          e.preventDefault();
          const row = g.closest('.vrow'), all = [...rows.querySelectorAll('.vrow')], from = all.indexOf(row), h = row.offsetHeight;
          const startY = e.clientY, scroller = body.closest('.screen'), startScroll = scroller ? scroller.scrollTop : 0;
          let to = from;
          row.classList.add('vpl-lift'); buzz();
          g.setPointerCapture(e.pointerId);
          const move = ev => {
            const dy = ev.clientY - startY + ((scroller ? scroller.scrollTop : 0) - startScroll);
            row.style.transform = `translateY(${dy}px)`;
            to = Math.max(0, Math.min(all.length - 1, from + Math.round(dy / h)));
            all.forEach((r, i) => { if (r === row) return; const shift = from < to && i > from && i <= to ? -h : from > to && i < from && i >= to ? h : 0; r.style.transform = shift ? `translateY(${shift}px)` : ''; });
            // near the screen's edges the page scrolls along
            if (scroller) { const y = ev.clientY; if (y < 120) scroller.scrollTop -= 8; else if (y > innerHeight - 140) scroller.scrollTop += 8; }
          };
          const up = async () => {
            g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
            all.forEach(r => { r.style.transform = ''; }); row.classList.remove('vpl-lift');
            if (to === from) return;
            const order = all.map(r => r.dataset.vid); const [m] = order.splice(from, 1); order.splice(to, 0, m);
            buzz();
            await call('vListOrder', id, order);
            draw();
          };
          g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
        });
      });
    }
    off = onOffline(st => {
      if (!body.isConnected) return off();
      if (editing) return;
      // ticks on rows that just finished, and the header's count
      body.querySelectorAll('.vpl-rows .vrow[data-vid]').forEach(r => {
        const has = (st.ids || []).includes(r.dataset.vid), mark = $('.vpl-saved', r);
        if (has && !mark) $('.vtext', r).insertAdjacentHTML('afterbegin', `<i class="vpl-saved" aria-label="Downloaded">${icon('dlOn')}</i>`);
        if (!has && mark) mark.remove();
      });
      call('vList', id).then(p => { const t = $('[data-vpl-dltext]', body); if (p && t) { t.textContent = dlText(p) + (st.active && p.videos.some(v => v.id === st.active) ? ` · ${Math.round((st.progress || 0) * 100)}%` : ''); t.classList.toggle('done', p.saved >= p.count); } }).catch(() => {});
    });
    draw();
  };

  // ---- Save to playlist (a video's ⋯ menu): your playlists, ticked where the video already is; tap to add or remove
  window.signalSaveToPlaylist = async v => {
    if (!v || !v.id) return;
    const [lists, has] = await Promise.all([call('vLists'), call('vListsWith', v.id)]);
    const inSet = new Set(has);
    const row = p => `<button class="vlink vpl-pick ${inSet.has(p.id) ? 'on' : ''}" data-vpl-pick="${esc(p.id)}" data-name="${esc(p.name)}" role="checkbox" aria-checked="${inSet.has(p.id)}">${art(p)}<span>${esc(p.name)}<small>${esc(plural(p.count, 'video'))}${p.offline ? ' · Download on' : ''}</small></span><i class="vpl-tick">${icon('check')}</i></button>`;
    const panel = openPanel('Save to playlist', `<button class="vlink vpl-pick-new" data-vpl-picknew>${icon('plus')}<span>New playlist</span></button>${lists.map(row).join('')}`);
    panel.onclick = async e => {
      if (e.target.closest('[data-vpl-picknew]')) {
        const id = await createPlaylist(v);
        if (id) { const name = (await call('vLists')).find(p => p.id === id)?.name || 'playlist'; closePanel(); toast(`Saved to ${name}`, 'View', () => go('vmylist', id)); }
        return;
      }
      const b = e.target.closest('[data-vpl-pick]'); if (!b) return;
      const id = b.dataset.vplPick, on = !b.classList.contains('on');
      if (on) await call('vListAdd', id, v); else await call('vListRemove', id, v.id);
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); buzz();
      const name = b.dataset.name;
      toast(on ? `Saved to ${name}` : `Removed from ${name}`, on ? 'View' : null, on ? () => { closePanel(); go('vmylist', id); } : null);
      pumpSoon(0);
    };
  };
  // ⋯ › Remove from this playlist, on a playlist's own page: gone at once, with Undo
  window.signalRemoveFromPlaylist = async (id, v, card) => {
    const p = await call('vList', id); if (!p) return;
    const at = p.videos.findIndex(x => x.id === v.id); if (at < 0) return;
    await call('vListRemove', id, v.id); pumpSoon(DL_GAP);
    if (card) card.hidden = true;
    toast(`Removed from ${p.name}`, 'Undo', async () => {
      await call('vListAdd', id, v);
      const now = await call('vList', id), ids = now.videos.map(x => x.id).filter(x => x !== v.id);
      ids.splice(at, 0, v.id); await call('vListOrder', id, ids);
      if (card) card.hidden = false;
      pumpSoon(0);
    });
  };
})();
