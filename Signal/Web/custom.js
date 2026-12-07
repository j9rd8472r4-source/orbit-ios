// Signal 2.45: Settings › Look › Customisation (Nozza's approved screen, design round 2.12.2026). One row per control
// with the style picked (defaults are Nozza's picks; "Reset to defaults" in the BUTTONS header), each opening a picker
// with a live preview at the top: tapping a style picks it and plays it on that control; tap the preview to replay;
// Slow-mo plays it at a quarter speed. Every screen fits without scrolling. The previews run the approved reference code
// (fxlib.js, loaded the first time a picker opens). The real Subscribe/Like/Dislike/Save use motion.js; since 3.0 the
// player draws its styles with the same code (player-fx.html over the video, Orbit/PlayerFX.swift).
(() => {
  const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I = {
    sub: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    like: '<path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
    save: '<path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
    pn: '<path d="M19 5 9 12l10 7z" fill="currentColor"/><path d="M5 5v14"/>',
    pp: '<path d="M6 4.5v15l12-7.5z" fill="currentColor"/>',
    auto: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M18.6 3.4v3.8h-3.8"/><path d="M10 8.6v6.8l5.6-3.4z" fill="currentColor" stroke="none"/>',
    cc: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6" stroke-width="1.8"/>',
    fs: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    seek: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M18.5 2.5v4h-4"/><path d="M9.5 9.5l2.5 2.5-2.5 2.5M13 9.5l2.5 2.5-2.5 2.5" stroke-width="2"/>',
    spd: '<path d="M3 6l8 6-8 6z" fill="currentColor"/><path d="M12 6l8 6-8 6z" fill="currentColor"/>',
    sb: '<path d="M4 5v14"/><path d="M8 5l8 7-8 7z" fill="currentColor"/><path d="M19 5v14"/>',
    buf: '<path d="M12 3a9 9 0 1 1-9 9"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" fill="currentColor" stroke="none"/><path d="M19 15l.7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7z" fill="currentColor" stroke="none"/>'
  };
  // [id, name, one-line description]
  const G = {
    glitch: [['overload', 'Overload', 'Pixel blast, static, ghosts and a kick'], ['shatter', 'Pixel shatter', 'Breaks into flying pixels and sparks'], ['glitch', 'Glitch jump', 'Slices, jitters and flickers across'], ['mosh', 'Datamosh melt', 'Corrupts and drips in stepped frames'], ['static', 'Static storm', 'Floods with live TV static'], ['crt', 'CRT teleport', 'Collapses like an old TV, beams back in']],
    space: [['warp', 'Warp', 'Stretches and jumps to lightspeed'], ['hyper', 'Hyperspace', 'White flash and star streaks'], ['boom', 'Sonic boom', 'Shockwave and recoil'], ['trail', 'Streak burn', 'The header stripes sweep across'], ['sling', 'Slingshot', 'Pulls back, fires, slams in'], ['nova', 'Supernova', 'Implodes then bursts into stardust'], ['beacon', 'Beacon', 'Radar pulses and twinkles'], ['eclipse', 'Eclipse', 'A moon slides across'], ['orbit', 'Orbit', 'A satellite laps the outline'], ['lift', 'Liftoff', 'Shudders and launches up']],
    classic: [['broadcast', 'Broadcast', 'Fades with one ring echo'], ['iris', 'Iris', 'Closes in on your finger'], ['wipe', 'Track wipe', 'Dark sweeps left to right'], ['pinch', 'Pinch', 'Squeezes to a dot'], ['flip', 'Flip', 'Flips over like a split-flap'], ['roll', 'Roll', 'Rolls like an odometer']],
    player: [['overload', 'Overload', 'Pixel blast, static and ghosts'], ['nova', 'Supernova', 'Implodes then bursts'], ['hyper', 'Hyperspace', 'Flash and star streaks'], ['warp', 'Warp trails', 'Lurches with streak trails'], ['mosh', 'Datamosh', 'Smears and tears']]
  };
  const NONE = [['none', 'None', 'Plain icon swap: yellow on, white off']];
  // the skip/2x/sponsor/buffering styles come from the reference modules, so their lists are filled in once fxlib.js is in
  const SK = { seek: ['SEEK', 'Plain pill'], spd: ['SPEED', 'Plain pill'], sb: ['SPON', 'Plain pill'], buf: ['BUF', 'Twin arcs'] };
  const SKNAMES = {
    seek: { overload: 'Overload', chevrons: 'Chevron rush', edge: 'Edge streaks', dial: 'Spin dial', hyper: 'Hyperspace', plain: 'Plain pill' },
    spd: { overload: 'Overload', lines: 'Speed lines', hyper: 'Hyperspace', ribbon: 'Streak ribbon', ff: 'Fast-forward', plain: 'Plain pill' },
    sb: { hyper: 'Hyperspace', ring: 'Countdown ring', timeline: 'Timeline warp', overload: 'Overload', tab: 'Streak tab', plain: 'Plain pill' },
    buf: { streak: 'Streak chase', beacon: 'Beacon', orbit: 'Comet orbit', warp: 'Warp tunnel', pixel: 'Pixel glitch', sdraw: 'S draw', plain: 'Twin arcs' }
  };
  const CTL = [
    { k: 'sub', sec: 'BUTTONS', name: 'Subscribe', ic: 'sub', groups: [['Glitch', G.glitch], ['Space', G.space], ['Classic', G.classic], ['', NONE]] },
    { k: 'like', sec: 'BUTTONS', name: 'Like & Dislike', ic: 'like', groups: [['Glitch', G.glitch], ['Space', G.space], ['', NONE]] },
    { k: 'save', sec: 'BUTTONS', name: 'Save', ic: 'save', groups: [['Glitch', G.glitch], ['Space', G.space], ['', NONE]] },
    { k: 'pn', sec: 'PLAYER', name: 'Previous & Next', ic: 'pn', groups: [['Styles', G.player], ['', NONE]] },
    { k: 'pp', sec: 'PLAYER', name: 'Play & Pause', ic: 'pp', groups: [['Styles', G.player], ['', NONE]] },
    { k: 'auto', sec: 'PLAYER', name: 'Autoplay', ic: 'auto', groups: [['Styles', G.player], ['', NONE]] },
    { k: 'cc', sec: 'PLAYER', name: 'Captions', ic: 'cc', groups: [['Styles', G.player], ['', NONE]] },
    { k: 'fs', sec: 'PLAYER', name: 'Fullscreen', ic: 'fs', groups: [['Styles', G.player], ['', NONE]] },
    { k: 'seek', sec: 'PLAYER', name: 'Skip ±10s', ic: 'seek' },
    { k: 'spd', sec: 'PLAYER', name: 'Hold for 2×', ic: 'spd' },
    { k: 'sb', sec: 'PLAYER', name: 'Sponsor skip', ic: 'sb' },
    { k: 'buf', sec: 'PLAYER', name: 'Buffering', ic: 'buf' }
  ];
  const PCTL = { pn: ['prev', 'next'], pp: ['play'], auto: ['auto'], cc: ['cc'], fs: ['fs'] };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const appearance = {};
  const applyAppearance = () => {
    const root = document.documentElement;
    for (const key of ['toolbar', 'comments']) {
      if (appearance[key]) root.dataset[key] = appearance[key];
      else delete root.dataset[key];
    }
  };
  const appearanceLabels = { toolbar: 'Bottom toolbar', comments: 'Comments preview' };
  const appearanceIcons = {
    toolbar: '<rect x="2" y="7" width="20" height="10" rx="4"/><path d="M7 12h1m3 0h2m3 0h1"/>',
    comments: '<path d="M21 5H3v12h4v3l4-3h10zM7 9h10M7 13h7"/>',
  };
  let appearanceConfig;
  if (window.VIDEO_ONLY) appearanceConfig = Promise.all([window.orbitLocal.signalConfig(), call('vAppearance')]).then(([config, saved]) => {
    Object.assign(appearance, saved);
    applyAppearance();
    return config?.appearance;
  }).catch(() => null);

  const cur = k => SFX.prefs[k] || SFX.DEFAULTS[k];
  function groupsOf(c) {
    if (c.groups) return c.groups;
    const names = SKNAMES[c.k], mod = window.SKFX && (c.k === 'buf' ? window.BUFX.STY : window.SKFX[SK[c.k][0]]);
    const item = id => [id, names[id], mod && mod[id] ? mod[id].desc : ''];
    return [['Styles', Object.keys(names).filter(id => id !== 'plain').map(item)], ['', [item('plain')]]];
  }
  const nameOf = (c, id) => { for (const [, l] of groupsOf(c)) for (const x of l) if (x[0] === id) return x[1]; return id; };
  const changed = () => CTL.filter(c => cur(c.k) !== SFX.DEFAULTS[c.k]).length;
  const saveAll = () => {
    const diff = {}; CTL.forEach(c => { if (cur(c.k) !== SFX.DEFAULTS[c.k]) diff[c.k] = cur(c.k); });
    SFX.set(diff); call('setVFx', diff).catch(() => {});
  };

  let fxReady = null;
  const needFx = () => fxReady || (fxReady = window.BTNFX ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'fxlib.js'; s.onload = res; s.onerror = () => { fxReady = null; rej(new Error('fxlib')); }; document.head.appendChild(s); }));

  window.VCustomScreen = function (body, setTitle) {
    setTitle('Customisation');
    aeroTitleBar(body, 'vset-screen vcust-screen');
    let variants;
    const draw = () => {
      let h = '<h1 class="big">Customisation</h1>', last = '';
      if (variants) {
        h += '<section class="signal-settings-page vset-group"><h2>Appearance</h2>';
        for (const [key, label] of Object.entries(appearanceLabels)) {
          const choices = variants[key];
          const selected = choices.find(([id]) => id === appearance[key]) || choices[0];
          h += `<button class="vlink appearance-link" data-go="vcpick" data-arg="${key}">${ic(appearanceIcons[key])}<span>${label}</span><small class="vcount">${esc(selected[1])}</small>${icon('back')}</button>`;
        }
        h += '</section>';
      }
      CTL.forEach(c => {
        if (c.sec !== last) { if (last) h += '</section>'; h += `<section class="signal-settings-page vset-group"><h2>${c.sec}${last ? '' : '<button class="vcust-reset" data-vcreset>Reset to defaults</button>'}</h2>`; last = c.sec; }
        h += `<button class="vlink" data-go="vcpick" data-arg="${c.k}">${ic(I[c.ic])}<span>${esc(c.name)}</span><small class="vcount">${esc(nameOf(c, cur(c.k)))}</small>${icon('back')}</button>`;
      });
      body.innerHTML = h + '</section>';
      $('[data-vcreset]', body).onclick = e => {
        e.stopPropagation();
        Object.keys(SFX.prefs).forEach(k => { SFX.prefs[k] = SFX.DEFAULTS[k]; });
        saveAll();
        delete appearance.toolbar;
        delete appearance.comments;
        applyAppearance();
        call('setVAppearance').catch(() => {});
        buzz();
        draw();
      };
    };
    draw();
    appearanceConfig?.then(config => { if (body.isConnected && config) { variants = config; draw(); } });
    body.closest('.screen').addEventListener('vcust-changed', draw);
  };

  function AppearancePickScreen(key, body, setTitle) {
    const name = appearanceLabels[key];
    setTitle(name);
    aeroTitleBar(body, 'vset-screen vcust-screen vcust-pick appearance-picker');
    body.innerHTML = '<div class="vcust-pvw"><div class="appearance-stage"></div><div class="pvbar"><span class="cap"></span></div></div><div class="vcust-lst"></div>';
    const stage = $('.appearance-stage', body);
    appearanceConfig?.then(config => {
      if (!body.isConnected || !config?.[key]) return;
      const choices = config[key];
      const toolbar = key === 'toolbar';
      const chosen = () => choices.find(([id]) => id === appearance[key]) || choices[0];
      if (toolbar) {
        const preview = $('#tabs').cloneNode(true);
        preview.removeAttribute('id');
        preview.className = 'appearance-toolbar-preview';
        preview.inert = true;
        preview.setAttribute('aria-hidden', 'true');
        preview.querySelectorAll('button').forEach(b => {
          b.classList.remove('moving-selection');
          b.querySelector('.signal-selection')?.remove();
          b.classList.toggle('on', b.dataset.tab === 'video');
        });
        stage.append(preview);
      } else {
        stage.innerHTML = '<div class="watch appearance-watch-preview" aria-hidden="true"><div class="wcomments wcomments-card"><span><b>Comments</b><small>24</small></span><span class="wcomment-field wcomment-top"><span class="vav">S</span><span class="wtop-comment">Love the detail in this one.</span></span></div></div>';
      }
      $('.vcust-lst', body).innerHTML = `<div class="vcust-ss">STYLES</div><div class="vcust-chips">${choices.map(([id, label]) => `<button class="vcust-chip" data-appearance-choice="${id}">${esc(label)}</button>`).join('')}</div>`;
      const pick = () => {
        const [selected, label] = chosen();
        $('.cap', body).textContent = label;
        body.querySelectorAll('[data-appearance-choice]').forEach(b => {
          const on = b.dataset.appearanceChoice === selected;
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
        });
      };
      pick();
      body.onclick = e => {
        const option = e.target.closest('[data-appearance-choice]');
        if (!option || !choices.some(([id]) => id === option.dataset.appearanceChoice)) return;
        appearance[key] = option.dataset.appearanceChoice;
        applyAppearance();
        pick();
        call('setVAppearance', appearance.toolbar, appearance.comments).catch(err => toast(err.message));
        document.querySelectorAll('.vcust-screen').forEach(el => el.dispatchEvent(new Event('vcust-changed')));
      };
    });
  }

  window.VCustomPickScreen = k => function (body, setTitle) {
    if (Object.hasOwn(appearanceLabels, k)) return AppearancePickScreen(k, body, setTitle);
    const c = CTL.find(x => x.k === k) || CTL[0];
    setTitle(c.name);
    aeroTitleBar(body, 'vset-screen vcust-screen vcust-pick');
    let slow = false, demo = null, kill = null;
    const legend = k === 'buf' ? 'loops · tap to replay' : k === 'sb' ? 'replays every 8 s · × cancels' : k === 'seek' || k === 'spd' ? 'double-tap a side · hold for 2×' : 'tap preview to replay';
    const list = () => groupsOf(c).map(([g, l], i) => `<div class="vcust-ss">${(g || 'Off').toUpperCase()}${i ? '' : `<span>● = default · ${legend}</span>`}</div><div class="vcust-chips">${l.map(([id, n]) => `<button class="vcust-chip${cur(k) === id ? ' on' : ''}" data-vcpick="${id}">${esc(n)}${SFX.DEFAULTS[k] === id ? '<i></i>' : ''}</button>`).join('')}</div>`).join('');
    const cap = () => { let d = ''; groupsOf(c).forEach(([, l]) => l.forEach(([id, , x]) => { if (id === cur(k)) d = x; })); return `<b>${esc(nameOf(c, cur(k)))}</b><small>${esc(d)}</small>`; };
    const isVid = PCTL[k] || k === 'buf', isSk = k === 'seek' || k === 'spd' || k === 'sb';
    body.innerHTML = `<h1 class="big">${esc(c.name)}</h1><div class="vcust-pvw"><div class="pvs${isVid ? ' vid' : ''}${isSk ? ' sk' : ''}" data-ctl="${k}"></div>
      <div class="pvbar"><span class="cap">${cap()}</span><button class="slo" data-slo>Slow-mo</button></div></div><div class="vcust-lst">${list()}</div>`;
    const stage = $('.pvs', body);
    const speed = v => { [window.BTNFX, window.BUFX, window.PLFX, window.SKFX].forEach(m => m && m.setSpeed(v)); };
    // the reference's mountPreview, reading the app's choices
    const mount = autoplay => {
      if (kill) { kill(); kill = null; }
      stage.onclick = null; stage.innerHTML = ''; demo = null;
      const id = still() ? 'none' : cur(k);
      if (k === 'buf') {
        stage.innerHTML = `<div class="bfp"><svg width="26" height="26" viewBox="0 0 24 24"><path d="M19 5 9 12l10 7z" fill="#fff"/><path d="M5 5v14" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg><div class="slot"></div><svg width="26" height="26" viewBox="0 0 24 24" style="transform:scaleX(-1)"><path d="M19 5 9 12l10 7z" fill="#fff"/><path d="M5 5v14" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg></div>`;
        const slot = $('.slot', stage); let k2 = null, to = null;
        const run = () => { if (k2) k2(); clearTimeout(to); k2 = BUFX.cycle(slot, id === 'none' ? 'plain' : id, 2500, () => { to = setTimeout(run, slow ? 6000 : 1600); }); };
        kill = () => { if (k2) k2(); clearTimeout(to); }; demo = run; stage.onclick = e => { e.stopPropagation(); run(); };
      } else if (isSk) {
        const bx = document.createElement('div'); bx.className = 'skbox'; stage.appendChild(bx);
        const ids = { seek: k === 'seek' ? id : cur('seek'), spd: k === 'spd' ? id : cur('spd'), sb: k === 'sb' ? id : cur('sb') };
        Object.keys(ids).forEach(x => { if (ids[x] === 'none') ids[x] = 'plain'; });
        const sk = SKFX.mount(bx, ids);
        demo = k === 'seek' ? () => sk.demoSeek() : k === 'spd' ? () => sk.demoHold(1800) : () => sk.sponsor();
        let iv = k === 'sb' ? setInterval(() => sk.sponsor(), 8000 * (slow ? 4 : 1)) : 0;
        kill = () => { clearInterval(iv); sk.destroy(); };
      } else if (PCTL[k]) {
        const fx = id === 'none' ? null : id, st = { auto: true, playing: false, cc: false, fs: false };
        stage.innerHTML = `<div class="pv">${PCTL[k].map(x => `<button data-k="${x}"><span class="g"></span><span class="fx"></span></button>`).join('')}</div>`;
        const drawIc = b => { $('.g', b).innerHTML = PLFX.ICON[b.dataset.k](st)[0]; };
        stage.querySelectorAll('.pv button').forEach(b => { drawIc(b); b.addEventListener('click', ev => { ev.stopPropagation(); const x = b.dataset.k; let on = true; if (x === 'auto') on = st.auto = !st.auto; if (x === 'play') on = st.playing = !st.playing; if (x === 'cc') on = st.cc = !st.cc; if (x === 'fs') on = st.fs = !st.fs; drawIc(b); if (fx) PLFX.FX[fx].f(b, $('.g', b), $('.fx', b), PLFX.ICON[x](st)[1], on, x); }); });
        demo = () => { const bs = stage.querySelectorAll('.pv button'); bs[0].click(); if (bs[1]) setTimeout(() => bs[1].click(), slow ? 1400 : 450); };
      } else {
        stage.dataset.show = k;
        const r = BTNFX.build(stage, id);
        demo = () => { if (k === 'sub') r.togSub(); else r.togIc(k === 'like' ? 'like' : 'save'); };
      }
      if (autoplay) setTimeout(() => demo && demo(), 150);
    };
    body.onclick = e => {
      const sl = e.target.closest('[data-slo]');
      if (sl) { slow = !slow; speed(slow ? .25 : 1); sl.classList.toggle('on', slow); if (k === 'sb' || k === 'buf') mount(false); return; }
      const p = e.target.closest('[data-vcpick]');
      if (p) {
        SFX.prefs[k] = p.dataset.vcpick; saveAll(); buzz();
        body.querySelectorAll('[data-vcpick]').forEach(b => b.classList.toggle('on', b === p));
        $('.cap', body).innerHTML = cap(); mount(true);
        document.querySelectorAll('.vcust-screen').forEach(s => s.dispatchEvent(new Event('vcust-changed')));
        return;
      }
      if (e.target.closest('.pvs') && demo && !isSk && k !== 'buf' && !PCTL[k] && !e.target.closest('.stagebtn,.icb')) demo();
    };
    speed(1);
    needFx().then(() => { $('.vcust-lst', body).innerHTML = list(); $('.cap', body).innerHTML = cap(); mount(true); }).catch(() => { stage.innerHTML = '<p class="hint">The preview could not load.</p>'; });
    // stop looping previews once this screen is gone
    const scr = body.closest('.screen'), mo = new MutationObserver(() => { if (!scr.isConnected) { if (kill) kill(); mo.disconnect(); } });
    mo.observe(document.getElementById('screens'), { childList: true });
  };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
})();
