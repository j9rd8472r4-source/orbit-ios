
'use strict';

(() => {
  const KEY = 'orbit.nova.studio.v1';
  const THEMES = { ultraviolet: 'Ultraviolet', ion: 'Ion glass', ember: 'Ember', graphite: 'Graphite', classic: 'Riot classic' };
  const SCENES = { eclipse: 'Eclipse', aurora: 'Aurora', observatory: 'Observatory', pigment: 'Artwork wash', pulsar: 'Pulse landscape', off: 'Still', shuffle: 'Change with each song' };
  const DOCKS = { float: 'Floating', console: 'Console', solid: 'Opaque' };
  const LYRICS = { theatre: 'Theatre', print: 'Print', plain: 'Plain' };
  const ARTWORK = { slab: 'Monolith', sleeve: 'Sleeve' };
  const DENSITIES = { gallery: 'Gallery', compact: 'Compact' };
  const TABS = ['home', 'search', 'library'];
  const TABS_LABELS = { home: 'Home', search: 'Search', library: 'Library' };
  const ROTATIONS = ['eclipse', 'aurora', 'observatory', 'pigment'];
  const choices = { theme: THEMES, scene: SCENES, dock: DOCKS, lyrics: LYRICS, artwork: ARTWORK, density: DENSITIES };
  const defaults = Object.freeze({
    theme: 'ultraviolet', scene: 'eclipse', dock: 'float', lyrics: 'theatre', artwork: 'slab', density: 'gallery',
    motion: true, offset: 0, order: Object.freeze(TABS.slice())
  });

  function normalize(input) {
    const source = input && typeof input === 'object' ? input : {};
    const output = { ...defaults };
    for (const [key, allowed] of Object.entries(choices)) {
      if (typeof source[key] === 'string' && Object.hasOwn(allowed, source[key])) output[key] = source[key];
    }
    if (typeof source.motion === 'boolean') output.motion = source.motion;
    if (Number.isFinite(source.offset)) output.offset = Math.round(Math.max(-1000, Math.min(1000, source.offset)) / 50) * 50;
    output.order = [...new Set((Array.isArray(source.order) ? source.order : []).filter(key => TABS.includes(key)).concat(TABS))];
    return output;
  }

  function sceneFor(scene, track) {
    if (scene !== 'shuffle') return Object.hasOwn(SCENES, scene) ? scene : defaults.scene;
    if (!track) return defaults.scene;
    let hash = 2166136261;
    for (const char of String(track)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    return ROTATIONS[(hash >>> 0) % ROTATIONS.length];
  }

  // A positive offset delays the displayed cues; tapping a delayed cue seeks by the inverse mapping.
  const lyricClock = (position, offset) => (Number(position) || 0) - offset / 1000;
  const seekTime = (cue, offset, length) => Math.max(0, Math.min(length > 0 ? length : Infinity, lyricClock(cue, -offset)));
  const nextOrder = (order, key, direction) => {
    const next = normalize({ order }).order;
    const from = next.indexOf(key), to = from + direction;
    if (from >= 0 && to >= 0 && to < next.length) [next[from], next[to]] = [next[to], next[from]];
    return next;
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = { defaults, normalize, sceneFor, lyricClock, seekTime, nextOrder };
    return;
  }

  let prefs = normalize(null), track = '', playing = false;
  let storageAvailable = true;
  try { prefs = normalize(JSON.parse(localStorage.getItem(KEY))); } catch {}
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  function updateScene() {
    const scene = sceneFor(prefs.scene, track);
    if (root.dataset.novaScene !== scene) root.dataset.novaScene = scene;
    root.classList.toggle('nova-animate', prefs.motion && !reduce.matches && playing && !document.hidden);
  }
  function apply() {
    for (const key of ['theme','dock','lyrics','artwork','density']) root.dataset['nova' + key[0].toUpperCase() + key.slice(1)] = prefs[key];
    root.classList.toggle('nova-no-motion', !prefs.motion || reduce.matches);
    const nav = document.getElementById('tabs');
    if (nav) {
      for (const [index, name] of prefs.order.entries()) {
        const tab = nav.querySelector('[data-tab="' + name + '"]');
        if (tab && nav.children[index] !== tab) nav.insertBefore(tab, nav.children[index] || null);
      }
    }
    updateScene();
    if (window.stageSync) window.stageSync();
  }
  function update(change) {
    const old = prefs;
    prefs = normalize({ ...prefs, ...change });
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); storageAvailable = true; } catch { storageAvailable = false; }
    apply();
    if (old.artwork !== prefs.artwork) {
      const player = document.getElementById('player');
      if (player) player.dataset.track = '';
      if (typeof drawPlayer === 'function') drawPlayer();
    }
    if (old.offset !== prefs.offset && typeof lightLyric === 'function') lightLyric(undefined, true);
  }
  const select = (key, label, values) => '<label class="nova-option"><span>' + label + '</span><select data-nova-key="' + key + '">' +
    Object.entries(values).map(([value, name]) => '<option value="' + value + '"' + (prefs[key] === value ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></label>';
  function orderMarkup() {
    return prefs.order.map((name, index) => '<div class="nova-order-row"><span>' + TABS_LABELS[name] + '</span><button type="button" data-nova-move="-1" data-tab-key="' + name + '" aria-label="Move ' + TABS_LABELS[name] + ' earlier"' + (index === 0 ? ' disabled' : '') + '>Earlier</button><button type="button" data-nova-move="1" data-tab-key="' + name + '" aria-label="Move ' + TABS_LABELS[name] + ' later"' + (index === TABS.length - 1 ? ' disabled' : '') + '>Later</button></div>').join('');
  }
  const offsetLabel = () => (prefs.offset > 0 ? '+' : '') + prefs.offset + ' ms';
  function markup() {
    return '<div class="nova-studio" id="nova-studio"><div class="nova-sample" aria-hidden="true"><i></i><b>Nova</b></div>' +
      select('theme','Finish',THEMES) + select('scene','Listening space',SCENES) + select('artwork','Artwork surface',ARTWORK) +
      select('lyrics','Lyric typography',LYRICS) + select('dock','Dock',DOCKS) + select('density','Collection density',DENSITIES) +
      '<label class="nova-option"><span>Scene motion</span><input type="checkbox" data-nova-key="motion"' + (prefs.motion ? ' checked' : '') + '></label>' +
      '<label class="nova-offset"><span>Lyrics delay <output>' + offsetLabel() + '</output></span><input type="range" min="-1000" max="1000" step="50" value="' + prefs.offset + '" data-nova-key="offset"></label>' +
      '<details><summary>Dock order</summary><div class="nova-order">' + orderMarkup() + '</div></details>' +
      '<button type="button" class="nova-reset" data-nova-reset>Reset appearance</button><p class="nova-save-note" role="status"' + (storageAvailable ? ' hidden' : '') + '>Appearance changes are temporary in this session.</p></div>';
  }
  function bind(container) {
    const studio = container.querySelector('.nova-studio');
    if (!studio) return;
    studio.addEventListener('input', event => {
      const input = event.target;
      if (input.dataset.novaKey === 'offset') studio.querySelector('output').textContent = (input.valueAsNumber > 0 ? '+' : '') + input.value + ' ms';
    });
    function report() { studio.querySelector('.nova-save-note').hidden = storageAvailable; }
    studio.addEventListener('change', event => {
      const input = event.target, key = input.dataset.novaKey;
      if (!key) return;
      update({ [key]: key === 'motion' ? input.checked : key === 'offset' ? input.valueAsNumber : input.value });
      report();
    });
    studio.addEventListener('click', event => {
      const button = event.target.closest('[data-nova-move], [data-nova-reset]');
      if (!button) return;
      if (button.hasAttribute('data-nova-reset')) {
        const parent = studio.parentElement;
        update(defaults);
        studio.outerHTML = markup();
        bind(parent);
        parent.querySelector('[data-nova-key="theme"]').focus();
        return;
      }
      const key = button.dataset.tabKey, step = Number(button.dataset.novaMove);
      update({ order: nextOrder(prefs.order, key, step) });
      studio.querySelector('.nova-order').innerHTML = orderMarkup();
      const next = studio.querySelector('[data-tab-key="' + key + '"][data-nova-move="' + step + '"]:not([disabled])')
        || studio.querySelector('[data-tab-key="' + key + '"]:not([disabled])');
      if (next) next.focus();
      report();
    });
  }
  const events = () => { document.addEventListener('visibilitychange', updateScene); if (reduce.addEventListener) reduce.addEventListener('change', apply); };
  events();
  apply();
  window.OrbitNova = Object.freeze({
    apply, markup, bind,
    flatArtwork: () => prefs.artwork === 'sleeve',
    drawPulsar: () => root.dataset.novaScene === 'pulsar' && prefs.motion && !reduce.matches,
    allowsMotion: () => prefs.motion && !reduce.matches,
    position: value => lyricClock(value, prefs.offset),
    seek: (cue, length) => seekTime(cue, prefs.offset, length),
    sync(nextTrack, nextPlaying) {
      if (track === nextTrack && playing === nextPlaying) return;
      track = nextTrack;
      playing = nextPlaying;
      updateScene();
    },
    advanceScene() {
      const list = Object.keys(SCENES), key = list[(list.indexOf(prefs.scene) + 1) % list.length];
      update({ scene: key });
      return SCENES[key];
    }
  });
})();
