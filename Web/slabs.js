'use strict';
// Orbit's dynamic 3D slab presets. The original GLBs in the design pack are
// reference models with a fixed Oasis cover; real playback must use live art.
(function () {
  const styles = Object.freeze([
    { id: 'machined_aluminium', name: 'Machined Aluminium', number: '01', accent: '#db892f', depth: 14 },
    { id: 'black_steel', name: 'Black Steel', number: '02', accent: '#ed2b23', depth: 17 },
    { id: 'smoked_acrylic', name: 'Smoked Acrylic', number: '03', accent: '#26e4d0', depth: 19 },
    { id: 'layered_architecture', name: 'Layered Architecture', number: '04', accent: '#eb2a22', depth: 24 },
    { id: 'minidisc_cartridge', name: 'MiniDisc Cartridge', number: '05', accent: '#358e97', depth: 15 },
    { id: 'crt_instrument', name: 'CRT Instrument', number: '06', accent: '#49ef4d', depth: 23 },
    { id: 'flight_case', name: 'Flight Case', number: '07', accent: '#dba441', depth: 21 },
    { id: 'orbit_signature', name: 'Orbit Signature', number: '08', accent: '#f52f20', depth: 19 }
  ]);
  const byId = new Map(styles.map(s => [s.id, s]));
  let cachedSeed = null;
  function seed() {
    if (cachedSeed !== null) return cachedSeed;
    try {
      const stored = localStorage.getItem('orbit.slab.seed.v1');
      if (stored && /^[0-9]+$/.test(stored)) return (cachedSeed = stored);
      let value = Math.floor(Math.random() * 0xFFFFFFFF);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const bytes = new Uint32Array(1);
        crypto.getRandomValues(bytes);
        value = bytes[0];
      }
      cachedSeed = String(value);
      localStorage.setItem('orbit.slab.seed.v1', cachedSeed);
    } catch (_) {
      cachedSeed = String(Math.floor(Math.random() * 0xFFFFFFFF));
    }
    return cachedSeed;
  }
  function hash(input) {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function forTrack(track, features) {
    // Future integration point: mood / true BPM / timbre can select the preset
    // here. For now: unbiased-ish seeded selection, stable for each song.
    // Never use the simulated visualizer's BPM as though it were measured.
    const key = String(track && (track.id || [track.title, track.album].join('|')) || 'unknown');
    const override = features && features.slabStyleId;
    if (override && byId.has(override)) return byId.get(override);
    return styles[hash(seed() + ':' + key) % styles.length];
  }
  // A decorative trace, NOT a frequency analysis of the audio.
  function trace(track) {
    const h = hash(String(track && track.id || 'orbit'));
    const points = [];
    for (let i = 0; i < 37; i++) {
      const noise = Math.sin((i + (h % 21)) * 2.2) * Math.sin((i + 3) * 0.77);
      points.push((i * 3) + ',' + (15 + noise * (3 + ((h >>> 3) % 10)) ).toFixed(1));
    }
    return '<svg class="slab-trace" viewBox="0 0 108 30" aria-hidden="true" preserveAspectRatio="none"><polyline points="' +
      points.join(' ') + '" fill="none" stroke="currentColor" stroke-width="1.3" vector-effect="non-scaling-stroke"/></svg>';
  }
  window.OrbitSlabs = Object.freeze({ styles, byId, forTrack, trace });
})();