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
  const KEY = 'orbit.lab.v1', BOOT = 'orbit.lab.boot';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private */ } } };

  // [id, label, sub]
  const OPTIONS = {
    look: { group: 'Look', label: 'Look', sub: 'Sets the scene, slab, light and lyrics together. Change any part after.', choices: [] },   // filled from LOOKS
    scene: { group: 'Now playing', label: 'Background', def: 'pulsar', choices: [
      ['pulsar', 'Pulsar waves', 'The ridges you kept from 3.0, on the beat'],
      ['pigment', 'Pigment field', 'The cover, blurred and slowly stirred'],
      ['dye', 'Liquid dye', 'Marbled ink in the cover colours; a ring drops on each bar'],
      ['caustics', 'Pool caustics', 'Light through water on the floor, in the seam colour'],
      ['haze', 'Beam in haze', 'One light through smoke; the beat breathes it'],
      ['nebula', 'Palette nebula', 'Gas clouds in the cover colours over stars'],
      ['halftone', 'Riot press', 'A screen-printed poster pumped by the kick'],
      ['mercury', 'Liquid metal', 'Chrome blobs reflecting a studio (heaviest)'],
      ['rings', 'Pulsar rings', 'Rings of light leave the slab, bent by the bands'],
      ['still', 'Still art', 'The cover, blurred. No animation at all'],
      ['black', 'Black', 'Pure black. Least power'],
      ['shuffle', 'Shuffle per song', 'Each song keeps its own background'],
    ] },
    object: { group: 'Now playing', label: 'Object', def: 'monolith', choices: [
      ['monolith', 'Monolith', 'The lit slab with liner notes on the back'],
      ['cassette', 'Cassette', 'Tape winds from spool to spool as the song plays'],
      ['jewel', 'Jewel case', 'Clear hinged case with the booklet inside'],
      ['flat', 'Flat cover', 'No 3D. Lightest'],
    ] },
    finishes: { group: 'Now playing', label: 'Metals', def: 'extended', choices: [
      ['classic', 'Classic three', 'Titanium, black anodised, polished silver'],
      ['extended', 'Workshop seven', 'Adds milled aluminium, glazed ceramic, bronze patina, forged carbon'],
    ] },
    rig: { group: 'Now playing', label: 'Light', def: 'studio', choices: [
      ['studio', 'Softbox studio', 'Big soft key from above, warm and cool strips'],
      ['gallery', 'Gallery spots', 'A row of small spots: crisp highlights'],
      ['window', 'North window', 'Daylight from the side'],
      ['dusk', 'Dusk', 'Orange and violet sky behind'],
      ['neon', 'Neon from cover', 'Coloured tubes in the cover\'s own colours'],
      ['room', 'Plain room (3.0)', 'The 3.0 lighting'],
    ] },
    tilt: { group: 'Now playing', label: 'Tilt light', def: 'off', choices: [['off', 'Off', ''], ['on', 'On', 'Tilting the phone moves the light across the slab (never the slab)']] },
    lyrics: { group: 'Lyrics', label: 'Lyrics style', def: 'reading', choices: [
      ['reading', 'Reading', 'Calm: word fill, distance fade, backing vocals, gap countdown'],
      ['foil', 'Foil plate', 'One line, huge italic serif, a sheen sweeps each word'],
      ['projection', 'Projection', 'Words thrown as light onto haze'],
      ['depth', 'Depth corridor', 'Lines hang in depth; you move through them'],
      ['riot', 'Ransom collage', 'Cut-out words stamped in on time'],
      ['flap', 'Split-flap board', 'A departures board; the sung word lights amber'],
      ['giant', 'One giant word', 'Only the word being sung, as big as it fits'],
      ['tele', 'Teletype log', 'Typed as sung, with timestamps and timing details'],
      ['classic', 'Classic (3.0)', 'The 3.0 lyrics list'],
    ] },
    lyricFont: { group: 'Lyrics', label: 'Lyrics typeface', def: 'auto', choices: [
      ['auto', 'Style default', ''], ['grotesk', 'Space Grotesk', ''], ['serif', 'Instrument Serif', ''], ['archivo', 'Archivo Black', ''], ['mono', 'JetBrains Mono', ''], ['marker', 'Permanent Marker', ''],
    ] },
    lockLyrics: { group: 'Lyrics', label: 'Lyrics on the Lock Screen', def: 'on', choices: [['on', 'On', 'The line being sung shows under the title on the Lock Screen'], ['off', 'Off', '']] },
    motion: { group: 'Feel', label: 'Motion', def: 'full', choices: [
      ['full', 'Full', 'Everything as designed'],
      ['gentle', 'Gentle', 'Slower, smaller movement; backgrounds at half speed'],
      ['still', 'Still', 'Nothing moves by itself (also follows Reduce Motion)'],
    ] },
    beatHaptics: { group: 'Feel', label: 'Beat haptics', def: 'off', choices: [['off', 'Off', ''], ['on', 'On', 'A soft tap on each bar while Now playing is open. Only when the tempo was measured']] },
    dock: { group: 'Interface', label: 'Dock', def: 'pill', choices: [['pill', 'Riot pill', 'The 3.0 dock'], ['glass', 'Glass lens', 'Frosted glass; a lens of light sits under the tab you are on']] },
    dockHide: { group: 'Interface', label: 'Dock on scroll', def: 'stay', choices: [['stay', 'Always shown', ''], ['shrink', 'Shrinks while you scroll down', '']] },
    homeTint: { group: 'Interface', label: 'Home colour', def: 'song', choices: [['song', 'Follows the song', 'Home\'s top glows in the playing song\'s colour'], ['off', 'Plain', '']] },
    nightstand: { group: 'Interface', label: 'Nightstand', def: 'off', choices: [['off', 'Only when I open it', ''], ['auto', 'After 5 minutes untouched', 'Now playing turns into a dim clock while a song plays']] },
    hud: { group: 'Diagnostics', label: 'Performance meter', def: 'off', choices: [['off', 'Off', ''], ['on', 'On', 'Frame rate and frame time in the corner']] },
  };
  // Looks: one tap for a whole direction. Each is only a set of the options above.
  const LOOKS = [
    ['riot', 'Riot (Lab default)', 'Pulsar, the Monolith in a softbox studio, Reading lyrics', { scene: 'pulsar', object: 'monolith', finishes: 'extended', rig: 'studio', lyrics: 'reading', lyricFont: 'auto', motion: 'full', dock: 'pill' }],
    ['studio', 'Studio', 'Pigment field, gallery spots, Foil plate lyrics', { scene: 'pigment', object: 'monolith', finishes: 'extended', rig: 'gallery', lyrics: 'foil', lyricFont: 'auto', motion: 'full', dock: 'glass' }],
    ['theatre', 'Theatre', 'Beam in haze, dusk light, Projection lyrics', { scene: 'haze', object: 'monolith', rig: 'dusk', lyrics: 'projection', lyricFont: 'auto', motion: 'full' }],
    ['press', 'Press', 'Riot press, a cassette, Ransom collage lyrics', { scene: 'halftone', object: 'cassette', rig: 'studio', lyrics: 'riot', lyricFont: 'auto', motion: 'full', dock: 'pill' }],
    ['deep', 'Deep space', 'Palette nebula, neon light, Depth corridor lyrics', { scene: 'nebula', object: 'monolith', rig: 'neon', lyrics: 'depth', motion: 'full', dock: 'glass' }],
    ['quiet', 'Quiet', 'Still art, plain room, Reading lyrics, gentle motion', { scene: 'still', object: 'monolith', finishes: 'classic', rig: 'room', lyrics: 'reading', motion: 'gentle', beatHaptics: 'off' }],
    ['night', 'Night', 'Black, Reading lyrics, nightstand after 5 minutes', { scene: 'black', object: 'monolith', rig: 'room', lyrics: 'reading', motion: 'gentle', nightstand: 'auto' }],
    ['classic', 'Orbit 3.0', 'Everything as in the stable app', { scene: 'pulsar', object: 'monolith', finishes: 'classic', rig: 'room', lyrics: 'classic', lyricFont: 'auto', motion: 'full', dock: 'pill', dockHide: 'stay', homeTint: 'off', tilt: 'off' }],
  ];
  OPTIONS.look.choices = LOOKS.map(([id, label, sub]) => [id, label, sub]);
  const GPU = ['scene', 'rig', 'tilt'];

  const defaults = () => Object.fromEntries(Object.entries(OPTIONS).filter(([k]) => k !== 'look').map(([k, o]) => [k, o.def]));
  let prefs = defaults();
  try { const saved = JSON.parse(ls.get(KEY) || 'null'); if (saved && saved.v === 1) for (const k in prefs) if (OPTIONS[k].choices.some(c => c[0] === saved.p[k])) prefs[k] = saved.p[k]; if (saved && saved.look) prefs.look = saved.look; } catch { /* defaults */ }
  if (!prefs.look) prefs.look = 'riot';
  const save = () => { const { look, ...p } = prefs; ls.set(KEY, JSON.stringify({ v: 1, p, look })); };

  // safe mode
  const boots = +(ls.get(BOOT) || 0);
  let safe = boots >= 2;
  ls.set(BOOT, String(boots + 1));
  setTimeout(() => ls.set(BOOT, '0'), 25000);

  const listeners = new Set();
  const rm = matchMedia('(prefers-reduced-motion: reduce)');
  function apply() {
    const h = document.documentElement;
    h.dataset.motion = api.motion();
    h.dataset.dock = prefs.dock;
    h.dataset.dockhide = prefs.dockHide;
    h.dataset.hometint = prefs.homeTint;
    h.dataset.lyfont = prefs.lyricFont;
    h.classList.add('lab');
  }
  const api = {
    OPTIONS, LOOKS,
    get: k => (safe && GPU.includes(k) ? (k === 'scene' ? 'still' : k === 'rig' ? 'room' : 'off') : prefs[k]),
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
    motion: () => (rm.matches ? 'still' : prefs.motion),
    // the speed factor for anything that moves by itself
    pace: () => ({ full: 1, gentle: 0.5, still: 0 })[api.motion()],
    get safe() { return safe; },
    leaveSafe() { safe = false; ls.set(BOOT, '0'); apply(); GPU.forEach(k => listeners.forEach(f => f(k, prefs[k]))); },
    reset() { prefs = defaults(); prefs.look = 'riot'; save(); apply(); Object.keys(prefs).forEach(k => listeners.forEach(f => f(k, prefs[k]))); },
    labelOf: k => { const c = OPTIONS[k] && (k === 'look' ? null : OPTIONS[k].choices.find(x => x[0] === api.get(k))); return k === 'look' ? api.lookName() : c ? c[1] : ''; },
    // ---- the Customise sheets (Settings › Lab and Now playing's ⋯ › Customise)
    pick(k, after) {
      const o = OPTIONS[k]; if (!o) return;
      const cur = k === 'look' ? prefs.look : prefs[k];
      sheet(`<div class="sheet-title">${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</div>`,
        o.choices.map(([id, label, sub]) => [sub ? `${label} · ${sub}` : label, id, id === cur ? 'checked' : '']), v => {
          if (v) { api.set(k, v); buzz('selection'); }
          if (after) after(v);
        }, 'float tall');
    },
    customise() {
      const keys = ['look', 'scene', 'object', 'finishes', 'rig', 'lyrics', 'lyricFont', 'motion'];
      sheet(`<div class="sheet-title">Customise<small>Orbit Lab: every choice applies at once and is kept. ${safe ? 'Safe mode is on: GPU effects paused.' : ''}</small></div>`,
        [...keys.map(k => [`${OPTIONS[k].label}: ${api.labelOf(k)}`, k]), ['', '', 'sep'], ['More in Settings › Lab', '*']], k => {
          if (k === '*') { closePlayer(); switchTab('library'); go('settings'); return; }
          if (k) api.pick(k, () => api.customise());
        }, 'float tall');
    },
    // Settings › Lab: rows grouped like OPTIONS
    settingsHtml() {
      const groups = {};
      for (const [k, o] of Object.entries(OPTIONS)) (groups[o.group] = groups[o.group] || []).push(k);
      const row = k => `<button class="set-row" data-lab="${k}"><span><b>${esc(OPTIONS[k].label)}</b><small>${esc(api.labelOf(k))}</small></span><i class="chev">${icon('back')}</i></button>`;
      return `${safe ? `<div class="lab-safe"><b>Safe mode</b><span>Orbit Lab restarted twice quickly, so the GPU effects are paused.</span><button data-lab-safe>Turn effects back on</button></div>` : ''}`
        + Object.entries(groups).map(([g, ks]) => `<section class="set-sec"><h2 class="grp">${g === 'Look' ? 'Lab' : esc(g)}</h2><div class="set-card">${ks.map(row).join('')}${g === 'Diagnostics' ? '<button class="set-row" data-lab-reset><span><b>Reset Lab settings</b><small>Back to the Riot look. Your library is not touched</small></span></button>' : ''}</div></section>`).join('');
    },
    bindSettings(body, redraw) {
      body.querySelectorAll('[data-lab]').forEach(b => { b.onclick = () => api.pick(b.dataset.lab, v => { if (v) redraw(); }); });
      const s = body.querySelector('[data-lab-safe]'); if (s) s.onclick = () => { api.leaveSafe(); toast('Effects back on'); redraw(); };
      const r = body.querySelector('[data-lab-reset]'); if (r) r.onclick = async () => { if (await confirmBox('Reset Lab settings?', 'Every Lab option goes back to its default.', 'Reset')) { api.reset(); toast('Lab settings reset'); redraw(); } };
    },
  };
  rm.addEventListener && rm.addEventListener('change', () => { apply(); listeners.forEach(f => f('motion', prefs.motion)); });
  window.OrbitLab = api;
  apply();
  if (safe) setTimeout(() => { if (typeof toast === 'function') toast('Lab effects paused after a restart', 'Turn on', () => api.leaveSafe()); }, 2500);
})();
