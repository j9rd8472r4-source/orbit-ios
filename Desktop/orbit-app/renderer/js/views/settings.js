'use strict';
// Settings screen.

VIEWS.settings = async function (_, alive) {
  const [prefs, ver] = [await C('prefs'), await C('engineVersion').catch(e => ({ error: e.message }))];
  if (!alive()) return;
  main.innerHTML = `<h1>Settings</h1><div class="settings">
    <section><h3>Appearance</h3><label>Theme <span><button class="btn" data-theme-set="dark">Dark</button> <button class="btn" data-theme-set="light">Light</button></span></label>
      <label>Waves behind screens <span><button class="btn" data-waves-set="normal">Normal</button> <button class="btn" data-waves-set="faint">Faint</button> <button class="btn" data-waves-set="off">Off</button></span></label>
      <p>Stage (V) always shows the full waves. If anything looks wrong on your screen, try Off.</p></section>
    <section><h3>iPhone</h3>
      <label>Let the Orbit iPhone app use this PC <input type="checkbox" id="s-phone"></label>
      <div id="s-phone-info"></div></section>
    <section><h3>Background</h3>
      <label>Keep Orbit running when I close the window <input type="checkbox" id="s-tray"></label>
      <label>Start Orbit when I sign in to Windows <input type="checkbox" id="s-login"></label>
      <div id="s-bg-info"></div></section>
    <section><h3>Playback</h3>
      <label>Autoplay similar songs when the queue ends <input type="checkbox" id="s-autoplay" ${feature('autoplayRadio') ? 'checked' : ''}></label>
      <label>Show independent artists from Audius in search <input type="checkbox" id="s-audius" ${feature('audius') ? 'checked' : ''}></label></section>
    <section><h3>Home</h3>
      <label>Show music news on Home <input type="checkbox" id="s-news" ${feature('news') ? 'checked' : ''}></label>
      <p id="s-hidden-row">${hiddenCount() ? `You've hidden ${homeHidden.items.size} ${homeHidden.items.size === 1 ? 'item' : 'items'} and ${homeHidden.shelves.size} ${homeHidden.shelves.size === 1 ? 'section' : 'sections'} on Home. <button class="btn small" id="s-unhide">Show them again</button>` : 'Nothing is hidden on Home. Use the ⋯ that appears when you hover over something to hide it.'}</p>
      <p>Home is built from your listening (top artists, likes) plus new releases, trending songs, charts and music news. Which news feeds, how often and how many items: <code>app.config.js</code> › home.</p></section>
    <section><h3>Sources</h3>
      <p>Catalogue and streams: YouTube Music via ytmusicapi + yt-dlp${ver.yt_dlp ? ` (yt-dlp ${esc(ver.yt_dlp)}, Python ${esc(ver.python)})` : ` — <span style="color:var(--bad)">engine not running: ${esc(ver.error)}</span>`}. Secondary: Audius open API.</p>
      <p>Streaming sites change often. If songs stop playing, update the source engine.</p>
      <label>Python executable <input type="text" id="s-python" value="${esc(prefs.python || 'python')}"></label>
      <p><button class="btn primary" id="s-update">Update source engine</button> <span id="s-update-out" class="sub"></span></p></section>
    <section><h3>Your library</h3><p>Playlists, likes, history and recording choices are stored locally in SQLite.</p>
      <p><button class="btn" id="s-export">Export backup…</button> <button class="btn" id="s-import">Import backup…</button> <button class="btn" id="s-folder">Open data folder</button></p></section>
    <section><h3>Diagnostics</h3><p>Ctrl+Shift+D shows the live diagnostics panel: provider, recording, resolve time, click-to-audio time, buffer level, fallbacks and errors.</p></section>
  </div>`;
  main.querySelectorAll('[data-theme-set]').forEach(b => b.onclick = () => { applyTheme(b.dataset.themeSet); C('setPref', 'theme', b.dataset.themeSet); });
  main.querySelectorAll('[data-waves-set]').forEach(b => b.onclick = () => { S.prefs.wavesLevel = b.dataset.wavesSet; C('setPref', 'wavesLevel', b.dataset.wavesSet); Waves.applyLevel(); });
  // iPhone access: the phone app connects to one of these addresses with the pairing code (see main/phone-server.js).
  const drawPhone = p => {
    if (!alive()) return;
    $('#s-phone').checked = p.on;
    $('#s-phone-info').innerHTML = p.error ? `<p style="color:var(--bad)">${esc(p.error)}</p>`
      : !p.on ? '<p>Off: nothing on your network can reach Orbit.</p>'
      : `<p>In the iPhone app, enter one address and the code. The PC must be on with ${esc(CONFIG.brand.name)} open. If Windows asks, allow ${esc(CONFIG.brand.name)} on private networks.</p>
        <p>${p.addresses.map(a => `<code>${esc(a.address)}:${p.port}</code> ${a.tailscale ? '· Tailscale, works anywhere' : '· this Wi-Fi only'}`).join('<br>') || 'No network connection found.'}</p>
        <p>Code: <code>${esc(p.code)}</code> <button class="btn small" id="s-phone-new">New code</button></p>
        <div class="phone-picker" id="s-phone-device" role="radiogroup" aria-label="Phone model">${(p.devices || []).map(d => `<button role="radio" aria-checked="${d.id === p.device}" class="${d.id === p.device ? 'on' : ''}" data-device="${esc(d.id)}">
          <span class="ph-shape" style="--w:${d.w / 12}px;--h:${d.h / 12}px"></span><b>${esc(d.name.replace('iPhone ', ''))}</b><small>${d.w}×${d.h}</small></button>`).join('')}
          <button class="btn primary" id="s-phone-preview">Open preview</button></div>
        <p>The preview is the phone app's own screens at the phone's exact size, so you can try changes here before they reach the phone. The phone app loads its screens from this PC each time it opens: no reinstall needed for screen changes. Preview plays aren't added to your history.</p>`;
    const nc = $('#s-phone-new');
    if (nc) nc.onclick = async () => { const st = await C('newPhoneCode'); drawPhone({ ...p, ...st }); toast('New code: the iPhone must reconnect'); };
    const pv = $('#s-phone-preview');
    let device = p.device;
    document.querySelectorAll('#s-phone-device [data-device]').forEach(b => b.onclick = () => {
      device = b.dataset.device;
      document.querySelectorAll('#s-phone-device [data-device]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    });
    if (pv) pv.onclick = async () => { try { toast(`Opened the ${await C('openPhonePreview', device)} preview`); } catch (e) { toast(e.message); } };
  };
  C('phoneStatus').then(drawPhone);
  // Background: with the tray on, closing the window hides Orbit (the iPhone link stays up); start at login needs the tray.
  const drawBackground = b => {
    if (!alive()) return;
    $('#s-tray').checked = b.trayMode;
    $('#s-login').checked = b.startAtLogin;
    $('#s-login').disabled = !b.trayMode || !b.packaged;
    $('#s-bg-info').innerHTML = !b.packaged ? '<p>Start at login works in the installed app (build.ps1), not when Orbit runs from source.</p>'
      : b.blocked ? '<p style="color:var(--bad)">Windows has Orbit turned off at startup. Turn it on in Task Manager › Startup apps.</p>' : '';
    if (b.trayMode) $('#s-bg-info').insertAdjacentHTML('beforeend', `<p>Closing the window hides Orbit to the tray, by the clock. Right-click its icon › Quit ${esc(CONFIG.brand.name)} to stop everything, including the iPhone link.</p>`);
    else $('#s-bg-info').insertAdjacentHTML('beforeend', `<p>Closing the window quits ${esc(CONFIG.brand.name)}, and the iPhone link stops with it.</p>`);
  };
  C('background').then(drawBackground);
  $('#s-tray').onchange = async e => drawBackground(await C('setBackground', { trayMode: e.target.checked }));
  $('#s-login').onchange = async e => drawBackground(await C('setBackground', { startAtLogin: e.target.checked }));
  $('#s-phone').onchange = async e => drawPhone(await C('setPhoneAccess', e.target.checked));
  $('#s-autoplay').onchange = e => { S.prefs.autoplayRadio = e.target.checked; C('setPref', 'autoplayRadio', e.target.checked); };
  $('#s-audius').onchange = e => { S.prefs.audius = e.target.checked; C('setPref', 'audius', e.target.checked); };
  $('#s-news').onchange = e => { S.prefs.news = e.target.checked; C('setPref', 'news', e.target.checked); };
  const unhide = $('#s-unhide');
  if (unhide) unhide.onclick = () => { restoreHidden(); $('#s-hidden-row').textContent = 'Nothing is hidden on Home.'; toast('Everything is shown again'); };
  $('#s-python').onchange = e => { C('setPref', 'python', e.target.value.trim() || 'python'); toast(`Restart ${CONFIG.brand.name} to use the new Python`); };
  $('#s-update').onclick = async () => { $('#s-update-out').textContent = 'Updating…'; try { $('#s-update-out').textContent = await C('updateEngine'); } catch (e) { $('#s-update-out').textContent = 'Update failed: ' + e.message.slice(0, 200); } };
  $('#s-export').onclick = async () => { const f = await C('exportLibrary'); if (f) toast('Backup saved'); };
  $('#s-import').onclick = async () => { try { if (await C('importLibrary')) { toast('Backup imported'); boot(); } } catch (e) { toast('Import failed: ' + e.message); } };
  $('#s-folder').onclick = () => C('openDataFolder');
};

