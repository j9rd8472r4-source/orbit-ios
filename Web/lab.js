'use strict';
// Orbit Lab (4.0 experimental): one registry for every experimental option, its choices and its default, plus looks
// (profiles that set several at once), safe mode and the Customise sheets. Loaded before app.js; the sheets use app.js's
// helpers (sheet, icon, toast, buzz) at run time only.
//
// Preferences are versioned (orbit.lab.v1) and kept apart from the library. Unknown or outdated values fall back to
// the default, so a later build can drop a choice without breaking an older saved set.
// Safe mode: every launch counts up a boot counter that is cleared after 25 s of running. If the page is reloaded twice
// before that (WebKit killed it for memory, or a crash in a renderer), the next launch starts with the GPU effects off
// (scene, extra lights, tilt) and says so, with a button to turn them back on. Nothing else is touched.
(function () {
  const KEY = 'orbit.lab.v3', BOOT = 'orbit.lab.boot';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private */ } } };

  // [id, label, sub]. Orbit 4.4: short names and one-line descriptions; the experimental options are gone (tilt light,
  // performance meter, looks) and the rest are grouped the way Settings shows them.
  const OPTIONS = {
    look: { group: '', label: 'Look', choices: [] },   // kept for saved values only; not shown
    scene: { group: 'Now playing', label: 'Background', def: 'auto', choices: [
      ['auto', 'Auto', 'Matched to each song'],
      ['pigment', 'Pigment', 'The cover, softly stirred'],
      ['dye', 'Ink', 'Marbled cover colours'],
      ['caustics', 'Water', 'Light through a pool'],
      ['haze', 'Haze', 'A beam through smoke'],
      ['nebula', 'Nebula', 'Clouds in the cover colours'],
      ['mercury', 'Metal', 'Liquid chrome (uses more battery)'],
      ['shuffle', 'Shuffle', 'A different one per song'],
    ] },
    object: { group: 'Now playing', label: 'Cover', def: 'flat', choices: [
      ['flat', 'Artwork', 'The cover, big and clean'],
      ['monolith', 'Monolith', 'A 3D slab you can turn'],
      ['jewel', 'Jewel case', 'A clear CD case'],
    ] },
    lyrics: { group: 'Now playing', label: 'Lyrics', def: 'reading', choices: [
      ['reading', 'Bold', ''], ['plain', 'Plain', ''], ['big', 'Big', ''], ['gold', 'Serif', ''], ['neon', 'Neon', ''], ['chrome', 'Chrome', ''],
    ] },
    lockStyle: { group: 'Now playing', label: 'Lock Screen', def: 'prompt', choices: [
      ['prompt', 'Prompt', 'Each line types itself out'],
      ['log', 'Log', 'Still lines, the last one above'],
      ['cover', 'Cover', 'The cover, lyrics under the title'],
      ['off', 'Off', 'Cover and artist only'],
    ] },
    tilt: { group: '', label: 'Tilt light', def: 'off', choices: [['off', 'Off', '']] },
    albumHero: { group: 'Pages', label: 'Album header', def: 'cover', choices: [['cover', 'Cover', 'Full-bleed artwork'], ['cd', 'CD', 'The disc slides out and spins']] },
    coverMotion: { group: 'Pages', label: 'Moving headers', def: 'on', choices: [['on', 'On', 'Headers drift slowly'], ['off', 'Off', 'Still pictures']] },
    homeTint: { group: 'Pages', label: 'Home colour', def: 'song', choices: [['song', 'Song colour', 'Glows in the playing song\'s colour'], ['off', 'Plain', '']] },
    dockHide: { group: 'Pages', label: 'Tab bar', def: 'hide', choices: [['hide', 'Hide on scroll', 'Back when you scroll up'], ['stay', 'Always show', '']] },
    nightstand: { group: 'Pages', label: 'Nightstand', def: 'off', choices: [['off', 'Manual', 'From the ⋯ menu'], ['auto', 'Automatic', 'After 5 minutes untouched']] },
    hud: { group: '', label: 'Performance meter', def: 'off', choices: [['off', 'Off', '']] },
  };
  // Looks: one tap for a whole direction. Each is only a set of the options above.
  const LOOKS = [
    ['riot', 'Orbit (default)', 'Everything fits each song', { scene: 'auto', object: 'flat', lyrics: 'reading', lockStyle: 'prompt' }],
    ['studio', 'Studio', 'Pigment field, Chrome lyrics', { scene: 'pigment', object: 'monolith', lyrics: 'chrome' }],
    ['theatre', 'Theatre', 'Beam in haze, Projection lyrics', { scene: 'haze', object: 'monolith', lyrics: 'gold' }],
    ['neon', 'Neon', 'Liquid dye, Neon sign lyrics', { scene: 'dye', object: 'monolith', lyrics: 'neon' }],
    ['deep', 'Deep space', 'Palette nebula, Hologram lyrics', { scene: 'nebula', object: 'monolith', lyrics: 'reading' }],
    ['gold', 'Gold', 'Liquid metal, the jewel case, Liquid gold lyrics', { scene: 'mercury', object: 'jewel', lyrics: 'gold' }],
    ['fire', 'Fire', 'Pool caustics, Inferno lyrics', { scene: 'caustics', object: 'monolith', lyrics: 'big' }],
  ];
  OPTIONS.look.choices = LOOKS.map(([id, label, sub]) => [id, label, sub]);
  const GPU = ['scene', 'tilt'];

  const defaults = () => Object.fromEntries(Object.entries(OPTIONS).filter(([k]) => k !== 'look').map(([k, o]) => [k, o.def]));
  let prefs = defaults();
  try { const saved = JSON.parse(ls.get(KEY) || 'null'); if (saved && saved.v === 3) for (const k in prefs) if (OPTIONS[k].choices.some(c => c[0] === saved.p[k])) prefs[k] = saved.p[k]; if (saved && saved.look) prefs.look = saved.look; } catch { /* defaults */ }
  // Orbit 4.5: the Monolith was the default before 4.4, so many phones still had it saved as their choice and kept
  // seeing the floating slab. Once, it becomes the Artwork cover (anyone who wants the Monolith picks it again).
  if (ls.get('orbit.obj.m45') !== '1') { ls.set('orbit.obj.m45', '1'); if (prefs.object === 'monolith') { prefs.object = 'flat'; try { const sv = JSON.parse(ls.get(KEY) || 'null'); if (sv && sv.p) { sv.p.object = 'flat'; ls.set(KEY, JSON.stringify(sv)); } } catch { /* fine */ } } }
  // Orbit 6.2: the Lock Screen lyrics were off because they made the sound stutter. They are new and only drawn while the
  // phone is locked, so they come back on once; Off chosen after this stays off.
  if (ls.get('orbit.lock.m62') !== '1') { ls.set('orbit.lock.m62', '1'); if (prefs.lockStyle !== 'prompt') { prefs.lockStyle = 'prompt'; try { const sv = JSON.parse(ls.get(KEY) || 'null'); if (sv && sv.p) { sv.p.lockStyle = 'prompt'; ls.set(KEY, JSON.stringify(sv)); } } catch { /* fine */ } } }
  if (!prefs.look) prefs.look = 'riot';
  const save = () => { const { look, ...p } = prefs; ls.set(KEY, JSON.stringify({ v: 3, p, look })); };

  // safe mode
  const boots = +(ls.get(BOOT) || 0);
  let safe = boots >= 2;
  ls.set(BOOT, String(boots + 1));
  setTimeout(() => ls.set(BOOT, '0'), 25000);

  // ---- Orbit 4.2: "Fits the song". Background, lyrics style and Lock Screen style chosen together from the song's
  // measured sound (VibeAnalyzer: energy, bass, punch, brightness, tempo, mood tags) and its cover colour, so they suit
  // each other and the song. Decided once per song and kept (orbit.fit.v1), so a song always looks the same; a song
  // first decided without a sound reading is decided again once one exists.
  const FIT_KEYS = ['scene'];   // 4.4: lyrics are a plain choice now (Bold by default)
  const FIT_LS = 'orbit.fit.v2';   // 4.4: v2 (Pulsar removed, so every song's choice is made again)
  let fits = {}; try { fits = JSON.parse(ls.get(FIT_LS) || '{}') || {}; } catch { fits = {}; }
  const hues = new Map();
  const hash = x => { let h = 2166136261; for (const c of String(x)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const hsl = c => {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); if (!m) return null;
    const [r, g, b] = [m[1], m[2], m[3]].map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
  };
  function decide(t) {
    const S = window.OrbitSlabs, r = S && S.record ? S.record(t) : null, m = (r && r.measured) || {};
    const tags = ((r && r.tags) || []).filter(x => x.probability >= 0.6).map(x => String(x.id).toLowerCase());
    const c = hues.get(t.id) || { h: hash(t.id) % 360, s: 0.5, l: 0.45 };
    const known = typeof m.energy === 'number';
    const e = known ? m.energy : 0.5, bass = m.bass || 0, punch = m.punch || 0, bright = m.brightness || 0.5;
    const bpm = (m.tempoConfidence || 0) >= 0.4 ? m.tempoBpm : 0;
    const warm = c.h < 50 || c.h >= 330, cool = c.h >= 170 && c.h < 290, dark = c.l < 0.28, vivid = c.s > 0.55;
    const has = (...k) => k.some(x => tags.some(tg => tg.includes(x)));
    const pick = (a, b) => (hash(t.id) % 2 ? a : b);
    let f;
    if (has('aggress', 'angry', 'hype') || (e >= 0.72 && (bass >= 0.6 || punch >= 0.65)) || bpm >= 138)
      f = { scene: warm ? 'caustics' : 'dye', lyrics: warm ? 'inferno' : pick('neon', 'hologram'), lockStyle: pick('stickers', 'poster') };
    else if (has('dark', 'tense', 'sinister') || dark)
      f = { scene: 'haze', lyrics: pick('projection', 'depth'), lockStyle: 'neon' };
    else if (has('dream', 'ambient', 'calm', 'chill') || (known && e <= 0.38) || (cool && !vivid))
      f = { scene: cool ? 'nebula' : 'pigment', lyrics: cool ? pick('frost', 'hologram') : 'reading', lockStyle: pick('vinyl', 'polaroid') };
    else if (has('sad', 'melanchol', 'nostalg') || (warm && e <= 0.5 && !vivid))
      f = { scene: 'pigment', lyrics: pick('gold', 'reading'), lockStyle: pick('vinyl', 'messages') };
    else if (has('happy', 'party', 'dance') || (vivid && (e >= 0.55 || bright >= 0.62)))
      f = { scene: pick('dye', 'caustics'), lyrics: pick('chrome', 'neon'), lockStyle: 'poster' };
    else f = { scene: pick('pigment', 'dye'), lyrics: pick('reading', 'blueprint'), lockStyle: pick('plain', 'messages') };
    f.k = known ? 1 : 0;
    return f;
  }
  // What this song got when it started, kept while the app runs (no change mid-song). Orbit 4.3: the first few seconds
  // are an exception: when the cover colour (or a sound reading) arrives within 6 s of the song's first look, the choice
  // is refined once and the page restyles before anyone has settled on it (4.2 kept a colourless first guess forever).
  const sess = {};
  function fit(t) {
    if (!t || !t.id) return { scene: 'pigment', lyrics: 'reading', lockStyle: 'vinyl' };
    if (sess[t.id]) return sess[t.id].f;
    sess[t.id] = { f: fitNow(t, true), at: Date.now() };
    const ids = Object.keys(sess); if (ids.length > 300) delete sess[ids[0]];
    return sess[t.id].f;
  }
  function refine(t) {
    const S = sess[t.id]; if (!S || Date.now() - S.at > 6000) return;
    const f = fitNow(t, false), was = S.f;
    if (FIT_KEYS.every(k => f[k] === was[k])) return;
    S.f = f;
    FIT_KEYS.forEach(k => { if (prefs[k] === 'auto' && f[k] !== was[k]) listeners.forEach(fn => fn(k, 'auto')); });
  }
  function fitNow(t, ask) {
    const old = fits[t.id];
    if (old && (old.k || !(window.OrbitSlabs && window.OrbitSlabs.record && (window.OrbitSlabs.record(t) || {}).measured))) return old;
    // the cover colour (async, once): refines this song's choice if it arrives early, and every later look uses it
    if (ask && !hues.has(t.id) && typeof tintOf === 'function') tintOf(t.art).then(c => { const v = hsl(c); if (v) { hues.set(t.id, v); refine(t); } }).catch(() => {});
    const f = decide(t);
    if (hues.has(t.id) || f.k) { fits[t.id] = f; const ids = Object.keys(fits); if (ids.length > 600) delete fits[ids[0]]; ls.set(FIT_LS, JSON.stringify(fits)); }
    return f;
  }
  // the next song's choice, worked out ahead (app.js prefetchNext): its colour is read before it starts
  function prepare(t) { if (t && t.id && !hues.has(t.id) && typeof tintOf === 'function') tintOf(t.art).then(c => { const v = hsl(c); if (v) hues.set(t.id, v); }).catch(() => {}); }

  const listeners = new Set();
  const rm = matchMedia('(prefers-reduced-motion: reduce)');
  function apply() {
    const h = document.documentElement;
    h.dataset.motion = api.motion();
    h.dataset.dock = 'glass';
    h.dataset.dockhide = prefs.dockHide;
    h.dataset.hometint = prefs.homeTint;
    h.classList.add('lab');
  }
  const api = {
    OPTIONS, LOOKS,
    get: k => {
      if (safe && GPU.includes(k)) return k === 'scene' ? 'plain' : 'off';
      const v = prefs[k];
      return v === 'auto' && FIT_KEYS.includes(k) ? fit(typeof current === 'function' ? current() : null)[k] : v;
    },
    fit: t => fit(t),
    prepare: t => prepare(t),
    raw: k => prefs[k],
    set(k, v) {
      if (k === 'look') return api.look(v);
      if (!OPTIONS[k] || !OPTIONS[k].choices.some(c => c[0] === v)) return;
      if (prefs[k] === v) return;
      prefs[k] = v; prefs.look = 'custom'; save(); apply(); listeners.forEach(f => f(k, v));
    },
    look(id) {
      const L = LOOKS.find(x => x[0] === id); if (!L) return;
      const changed = [];
      for (const [k, v] of Object.entries(L[3])) if (prefs[k] !== v) { prefs[k] = v; changed.push(k); }
      prefs.look = id; save(); apply(); changed.forEach(k => listeners.forEach(f => f(k, prefs[k])));
    },
    lookName: () => (LOOKS.find(x => x[0] === prefs.look) || [0, 'Custom'])[1],
    on: f => listeners.add(f),
    motion: () => 'full',   // Lab round 2: motion is always full (Nozza)
    // the speed factor for anything that moves by itself
    pace: () => ({ full: 1, gentle: 0.5, still: 0 })[api.motion()],
    get safe() { return safe; },
    leaveSafe() { safe = false; ls.set(BOOT, '0'); apply(); GPU.forEach(k => listeners.forEach(f => f(k, prefs[k]))); },
    reset() { prefs = defaults(); prefs.look = 'riot'; save(); apply(); Object.keys(prefs).forEach(k => listeners.forEach(f => f(k, prefs[k]))); },
    labelOf: k => {
      if (k === 'look') return api.lookName();
      const c = OPTIONS[k] && OPTIONS[k].choices.find(x => x[0] === api.get(k));
      return prefs[k] === 'auto' && FIT_KEYS.includes(k) ? 'Auto' : c ? c[1] : '';
    },
    // ---- the Customise sheets (Settings › Lab and Now playing's ⋯ › Customise)
    pick(k, after) {
      const o = OPTIONS[k]; if (!o) return;
      if (k === 'lyrics' && window.OrbitLyrics && window.OrbitLyrics.styleSheet) return window.OrbitLyrics.styleSheet('style');
      const cur = prefs[k];
      sheet(`<div class="sheet-title">${esc(o.label)}</div>`,
        o.choices.map(([id, label, sub]) => [sub ? `${label}\n${sub}` : label, id, id === cur ? 'checked' : '']), v => {
          if (v) { api.set(k, v); buzz('selection'); }
          if (after) after(v);
        }, 'float tall opts');
    },
    // Now playing's ⋯ › Appearance
    customise() {
      const keys = ['lockStyle'];   // the background and the cover are the landscape now
      sheet('<div class="sheet-title">Appearance</div>',
        [...keys.map(k => [`${OPTIONS[k].label}\n${api.labelOf(k)}`, k]), ['', '', 'sep'], ['More in Settings', '*']], k => {
          if (k === '*') { closePlayer(); switchTab('library'); go('settings'); return; }
          if (k) api.pick(k, () => api.customise());
        }, 'float tall opts');
    },
    // Settings: one card per group; each row shows its value on the right
    settingsHtml(groupName) {
      const ks = Object.keys(OPTIONS).filter(k => OPTIONS[k].group === groupName);
      return ks.map(k => `<button class="set-row val" data-lab="${k}"><span><b>${esc(OPTIONS[k].label)}</b></span><em>${esc(api.labelOf(k))}</em><i class="chev">${icon('back')}</i></button>`).join('');
    },
    safeHtml: () => safe ? `<div class="set-note"><span>Effects were paused after two quick restarts.</span><button data-lab-safe>Turn back on</button></div>` : '',
    bindSettings(body, redraw) {
      body.querySelectorAll('[data-lab]').forEach(b => { b.onclick = () => api.pick(b.dataset.lab, v => { if (v) redraw(); }); });
      const s = body.querySelector('[data-lab-safe]'); if (s) s.onclick = () => { api.leaveSafe(); toast('Effects back on'); redraw(); };
      const r = body.querySelector('[data-lab-reset]'); if (r) r.onclick = async () => { if (await confirmBox('Reset appearance?', 'Every appearance setting goes back to its default. Your library is not touched.', 'Reset')) { api.reset(); toast('Appearance reset'); redraw(); } };
    },
  };
  window.OrbitLab = api;
  apply();
  if (safe) setTimeout(() => { if (typeof toast === 'function') toast('Effects paused after a restart', 'Turn on', () => api.leaveSafe()); }, 2500);
})();
