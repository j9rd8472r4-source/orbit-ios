'use strict';
// Orbit 4.3: artist and album identity (the Chroma-style "every artist gets their own name" treatment).
// One resolved identity per artist, used by the artist page, the album page and anything else that shows the name:
//   { name, label (accessible name), treatment 0-2 (poster type), logo: { src, w, h, tone } | null, colour }
// Order of trust:
//   1. phone-config.json "artists" overrides (from the PC's app.config.js): { "<name>": { logo: url | false,
//      treatment: 0-2, colour: "#hex" } }. A logo: false turns a bad logo off for good.
//   2. The artist's real logo from TheAudioDB, only after it passes a check: it must be a transparent wordmark (a real
//      share of see-through pixels), with visible ink, not a filled box. It is cropped to its ink, keeps its own colour
//      (no blanket white filter, the reason 4.1's logos were white boxes), and only a near-black logo is lifted to light
//      so it reads over a dark photo.
//   3. Otherwise the poster-type name (app.js axName), its treatment picked per artist.
// Checks are cached (orbit.logo.v1: yes/no per logo address), the cropped picture per session.
(function () {
  const LS = 'orbit.logo.v3';   // 4.5: v3 (boxes inside the picture are keyed out now; old rejections are retried)
  let verdicts = {}; try { verdicts = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch { verdicts = {}; }
  const saveV = () => { try { const k = Object.keys(verdicts); if (k.length > 600) k.slice(0, 200).forEach(x => delete verdicts[x]); localStorage.setItem(LS, JSON.stringify(verdicts)); } catch { /* full */ } };
  const norm = s => (window.OrbitMeta ? window.OrbitMeta.norm(s) : String(s || '').toLowerCase().trim());
  let config = {};
  const configP = fetch('phone-config.json').then(r => r.json()).then(c => { config = (c && c.artists) || {}; }).catch(() => {});
  const override = name => { const n = norm(name); for (const k of Object.keys(config)) if (norm(k) === n) return config[k] || {}; return {}; };

  const crops = new Map();   // logo url -> Promise<{src,w,h,tone}|null>
  function loadImage(url) {
    return fetch(`net?r=${encodeURIComponent(JSON.stringify({ url: url.split('#')[0], method: 'GET', headers: {}, timeout: 15 }))}`)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error('no picture'))))
      .then(b => new Promise((res, rej) => { const u = URL.createObjectURL(b), im = new Image(); im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(u), 1000); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('bad picture')); }; im.src = u; }));
  }
  // The check and the crop. Returns null for anything that isn't a clean transparent wordmark.
  function inspect(im) {
    const W = Math.min(640, im.naturalWidth || 0), H = Math.round((im.naturalHeight || 0) * (W / Math.max(1, im.naturalWidth)));
    if (W < 40 || H < 12) return null;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, W, H);
    const img0 = g.getImageData(0, 0, W, H), d = img0.data;
    // Orbit 4.4: logos that come on a box (a dark or tinted rectangle, opaque or see-through) have it keyed out: the
    // border's colour is taken as the background and flood-filled away from the edges, softly at the boundary.
    {
      const edge = []; const at = (x, y) => (y * W + x) * 4;
      for (let x = 0; x < W; x += 2) edge.push(at(x, 0), at(x, H - 1));
      for (let y = 0; y < H; y += 2) edge.push(at(0, y), at(W - 1, y));
      const solid = edge.filter(i => d[i + 3] >= 24);
      if (solid.length > edge.length * 0.6) {
        const med = k => { const v = solid.map(i => d[i + k]).sort((x, y) => x - y); return v[v.length >> 1]; };
        const bg = [med(0), med(1), med(2), med(3)];
        const dist = i => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) + Math.abs(d[i + 3] - bg[3]) * 0.6;
        const near = solid.filter(i => dist(i) < 60).length;
        if (near > solid.length * 0.7) {
          const seen = new Uint8Array(W * H), stack = [];
          for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
          for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
          while (stack.length) {
            const p = stack.pop(); if (seen[p]) continue; seen[p] = 1;
            const i = p * 4, dd = d[i + 3] < 24 ? 0 : dist(i);
            if (dd >= 90) continue;
            d[i + 3] = dd < 45 ? 0 : Math.round(d[i + 3] * (dd - 45) / 45);
            const x = p % W, y = (p / W) | 0;
            if (x > 0) stack.push(p - 1); if (x < W - 1) stack.push(p + 1); if (y > 0) stack.push(p - W); if (y < H - 1) stack.push(p + W);
          }
          g.putImageData(img0, 0, 0);
        }
      }
    }
    let clear = 0, ink = 0, lum = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;   // (let: the box check below recounts them)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, a = d[i + 3];
      if (a < 24) { clear++; continue; }
      if (a > 120) { ink++; lum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    const n = W * H;
    if (clear / n < 0.18 || ink / n < 0.02 || x1 < 0) return null;       // opaque (a box) or empty
    let bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < W * 0.2 || bh < 8) return null;
    // Orbit 4.5: a box inside the picture (a black or coloured plate with the name on it, inside transparent margins:
    // Justin Bieber's logo) is keyed out too. The ink's own outline is the test: when most of its border is one solid
    // colour, that colour is the plate and is flood-filled away from the border, leaving the lettering.
    if (ink / (bw * bh) > 0.6) {
      const per = [], at = (x, y) => (y * W + x) * 4;
      for (let x = x0; x <= x1; x += 2) per.push(at(x, y0), at(x, y1));
      for (let y = y0; y <= y1; y += 2) per.push(at(x0, y), at(x1, y));
      const sol = per.filter(i => d[i + 3] > 120);
      const med = k => { const v = sol.map(i => d[i + k]).sort((a, b) => a - b); return v[v.length >> 1] || 0; };
      const bg = [med(0), med(1), med(2)];
      const dist = i => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
      if (sol.length > per.length * 0.7 && sol.filter(i => dist(i) < 70).length > sol.length * 0.75) {
        const seen = new Uint8Array(W * H), stack = [];
        for (let x = x0; x <= x1; x++) stack.push(y0 * W + x, y1 * W + x);
        for (let y = y0; y <= y1; y++) stack.push(y * W + x0, y * W + x1);
        while (stack.length) {
          const q = stack.pop(); if (seen[q]) continue; seen[q] = 1;
          const i = q * 4; if (d[i + 3] < 24) continue;
          const dd = dist(i); if (dd >= 110) continue;
          d[i + 3] = dd < 60 ? 0 : Math.round(d[i + 3] * (dd - 60) / 50);
          const x = q % W, y = (q / W) | 0;
          if (x > x0) stack.push(q - 1); if (x < x1) stack.push(q + 1); if (y > y0) stack.push(q - W); if (y < y1) stack.push(q + W);
        }
        g.putImageData(img0, 0, 0);
        ink = 0; lum = 0; x0 = W; y0 = H; x1 = -1; y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4; if (d[i + 3] <= 120) continue;
          ink++; lum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        if (x1 < 0 || ink / n < 0.01) return null;
        bw = x1 - x0 + 1; bh = y1 - y0 + 1;
        if (bw < W * 0.15 || bh < 8) return null;
      }
    }
    if (ink / (bw * bh) > 0.92) return null;                                // still a solid rectangle: not a wordmark
    const out = document.createElement('canvas'); out.width = bw; out.height = bh;
    out.getContext('2d').drawImage(c, x0, y0, bw, bh, 0, 0, bw, bh);
    const mean = lum / Math.max(1, ink);
    return { src: out.toDataURL('image/png'), w: bw, h: bh, tone: mean < 0.22 ? 'dark' : mean > 0.8 ? 'light' : 'colour' };
  }
  // Orbit 4.5 (audit): only a picture that was really looked at and found unsuitable is remembered as "no", and only
  // for two weeks. A failed download (offline, a timeout) is not a verdict: it is retried after a minute. The decoded
  // crops kept in memory are capped.
  const NO_FOR = 14 * 864e5;
  const rejected = url => { const v = verdicts[url]; return typeof v === 'number' && v < 0 && Date.now() + v < NO_FOR; };
  function checkLogo(url) {
    if (!url || rejected(url)) return Promise.resolve(null);
    if (!crops.has(url)) {
      if (crops.size > 40) crops.delete(crops.keys().next().value);
      crops.set(url, loadImage(url).then(im => {
        const v = inspect(im);
        verdicts[url] = v ? 1 : -Date.now(); saveV();
        return v;
      }, () => { setTimeout(() => crops.delete(url), 60e3); return null; }));
    }
    return crops.get(url);
  }
  function treatmentOf(name) {
    let h = 2166136261; for (const c of String(name)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    const words = String(name).trim().split(/\s+/).filter(Boolean);
    return (h >>> 0) % (words.length > 3 ? 3 : 4);   // 4.5: four treatments (3 = script), long names never script
  }
  // Instant part (no network): what to draw right away.
  function base(name) {
    const o = override(name);
    return { name, label: name, treatment: o.treatment != null ? +o.treatment : treatmentOf(name), colour: o.colour || null, logo: null };
  }
  // Full identity: waits for the config and the logo check (TheAudioDB info is passed in when the caller has it).
  async function artist(name, info) {
    await configP;
    const id = base(name), o = override(name);
    if (o.logo === false) return id;
    const url = typeof o.logo === 'string' ? o.logo : info && info.logo;
    if (url) id.logo = await checkLogo(url);
    return id;
  }
  // The logo as an element, in the size the page wants: the width it fills, its height capped.
  function logoHTML(logo, label, maxW = 300, maxH = 110) {
    const k = Math.min(maxW / logo.w, maxH / logo.h, 2.4);
    return `<img class="ax-logo-img tone-${logo.tone}" alt="${String(label).replace(/"/g, '&quot;')}" src="${logo.src}" width="${Math.round(logo.w * k)}" height="${Math.round(logo.h * k)}" decoding="async">`;
  }
  window.OrbitIdentity = { artist, base, logoHTML, checkLogo, treatmentOf, override, ready: configP };
})();
