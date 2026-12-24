'use strict';
// Measures a downloaded song's sound away from the page, so the page stays smooth (music-ear.js sends it the pieces).
self.window = self; importScripts('ear-measure.js');
const measure = window.OrbitMeasure(r => postMessage(r)); let kept = null;
onmessage = e => { const m = e.data; if (!kept || kept.id !== m.id || !m.t) kept = { id: m.id, dur: m.d, hold: null, t0: 0 }; measure(kept, m.t, m.x); postMessage({ done: m.k }); };
postMessage({ up: true });
