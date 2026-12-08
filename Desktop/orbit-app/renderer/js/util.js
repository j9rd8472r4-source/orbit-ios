'use strict';
// Helpers used everywhere. C(name, ...args) calls the main process (whitelist in main/api.js).
// CONFIG is app.config.js — read settings from it instead of hard-coding names, colours or numbers.

const CONFIG = window.app.config;
// Every answer's pictures are fetched into the cache straight away (preloadArt, below), so every screen opens with covers in place.
const C = (name, ...args) => window.app.call(name, ...args).then(r => { if (r && typeof r === 'object') preloadAll(r); return r; });
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => { if (!isFinite(s) || s < 0) return '0:00'; s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const artistNames = t => (t.artists || []).map(a => a.name).join(', ');
const safeImg = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';
// No blank covers: pictures are fetched into the browser cache before a screen asks for them, and lazy images start at once.
const artSeen = new Set(); const artQ = [];
function preloadArt(list) {
  for (const u of list || []) { const s = safeImg(u); if (s && !artSeen.has(s) && artQ.length < 300) { artSeen.add(s); artQ.push(s); } }
  while (artPump.n < 6 && artQ.length) { artPump.n++; const im = new Image(); im.onload = im.onerror = () => { artPump.n--; artPump(); }; im.src = artQ.shift(); }
}
function artPump() { preloadArt([]); }
// Every picture URL anywhere inside some data (a feed, a list of songs, artists...).
function preloadAll(data, depth = 0) {
  const out = [], walk = (v, d) => { if (!v || d > 6) return; if (Array.isArray(v)) v.forEach(x => walk(x, d + 1)); else if (typeof v === 'object') for (const k in v) typeof v[k] === 'string' ? /^(art|image|thumb|cover|photo|picture)/i.test(k) && out.push(v[k]) : walk(v[k], d + 1); };
  walk(data, depth); preloadArt(out);
}
artPump.n = 0;
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) (n.tagName === 'IMG' ? [n] : n.querySelectorAll('img[loading=lazy]')).forEach(i => { i.loading = 'eager'; }); })))
  .observe(document, { childList: true, subtree: true });
let audio = $('#audio'); // the ACTIVE playback deck; decks.js swaps it between two elements

// Theme: app.config.js `theme` -> CSS variables (style.css only references them).
function applyTheme(mode) {
  const th = CONFIG.theme, m = mode === 'light' ? 'light' : 'dark', pal = th[m];
  const vars = {
    accent: th.accent, 'accent-hi': th.accentHover, 'on-accent': th.onAccent, ok: th.ok, warn: th.warn, bad: th.bad,
    radius: th.radius, font: th.font, 'font-display': th.fontDisplay, 'font-mono': th.fontMono, cut: th.cut,
    bg: pal.bg, panel: pal.panel, 'panel-2': pal.panel2, hover: pal.hover, line: pal.line, text: pal.text, sub: pal.sub, dim: pal.dim,
  };
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(`--${k}`, v);
  document.documentElement.style.setProperty('--titlebar-h', CONFIG.window.titleBarHeight + 'px');
  document.documentElement.dataset.theme = m;
  C('setWindowTheme', m).catch(() => {});   // window buttons follow the theme
}
applyTheme(CONFIG.theme.default); // before first paint; boot() re-applies the user's saved choice

// The "now playing" equalizer icon (animated by CSS while audio plays, frozen while paused). Shown only on .playing items.
const EQ = '<span class="eq" aria-label="Now playing" role="img"><i></i><i></i><i></i><i></i></span>';
const timeAgo = ms => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (!ms || m < 0) return '';
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

// Ambient backdrop: a blurred, darkened copy of the artwork behind a header (see .ambient in style.css).
// Usage: <div class="hero ambient" ${ambient(track.art)}>. Colour follows the music without reading pixels.
const ambient = url => (safeImg(url) ? `style="--art:${esc(`url("${safeImg(url)}")`)}"` : '');

// A picture that fails to load must not show a broken-image icon (offline, removed): hide it so the placeholder behind shows.
document.addEventListener('error', e => { if (e.target && e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);

// Brand: fill every [data-brand] element and the window title from the config.
document.querySelectorAll('[data-brand]').forEach(el => { el.textContent = CONFIG.brand.name; });
document.querySelectorAll('[data-brand-mark]').forEach(img => { img.src = `../${CONFIG.brand.mark}`; img.alt = `${CONFIG.brand.name} logo`; });   // renderer/ -> project root
document.title = CONFIG.brand.name;
$('#np-title').textContent = CONFIG.text.nothingPlaying;

