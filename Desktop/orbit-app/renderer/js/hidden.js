'use strict';
// "Hide" on Home: single items (a song, album, mix, chart or story) and whole sections you don't want to see.
// Stored in prefs.hidden; Settings › Home can show everything again. Every hide comes with an Undo.

const homeHidden = { items: new Set(), shelves: new Set() };
function loadHidden() {
  const h = S.prefs.hidden || {};
  homeHidden.items = new Set(h.items || []);
  homeHidden.shelves = new Set(h.shelves || []);
}
function saveHidden() {
  S.prefs.hidden = { items: [...homeHidden.items], shelves: [...homeHidden.shelves] };
  C('setPref', 'hidden', S.prefs.hidden);
}
const hiddenCount = () => homeHidden.items.size + homeHidden.shelves.size;

// What identifies an item on Home, by shelf kind. A song hidden in one shelf is hidden everywhere on Home.
function homeKey(kind, x) {
  return kind === 'tracks' ? `t:${x.id}` : kind === 'albums' ? `a:${x.id}` : kind === 'mixes' ? `m:${x.id}` : kind === 'playlists' ? `p:${x.id}` : `n:${x.link}`;
}
const isHidden = (kind, x) => homeHidden.items.has(homeKey(kind, x));

const redrawHome = () => { if (S.homeRedraw && S.view && S.view.name === 'home') S.homeRedraw(); };
function hideOnHome(set, key, label) {            // set: 'items' | 'shelves'
  homeHidden[set].add(key); saveHidden(); redrawHome();
  toast(`Hidden: ${label}`, 6000, { action: { label: 'Undo', run: () => { homeHidden[set].delete(key); saveHidden(); redrawHome(); } } });
}
function restoreHidden() { homeHidden.items.clear(); homeHidden.shelves.clear(); saveHidden(); redrawHome(); }
