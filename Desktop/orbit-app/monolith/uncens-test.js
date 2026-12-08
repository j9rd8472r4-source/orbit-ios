
globalThis.window = {}; globalThis.module = { exports: {} };
const fs = require('fs'), path = require('path'), ph = 'C:/Projects/SoftwareProjects/Orbit/orbit-app/phone/';
const mem = {}; globalThis.localStorage = { getItem: k => mem[k] || null, setItem: (k, v) => { mem[k] = v; } };
const Search = require('C:/Projects/SoftwareProjects/Orbit/orbit-app/core/search.js');
const YT = require(ph + 'yt.js');
const net = async (url, o = {}) => fetch(url, { method: o.method || 'GET', headers: o.headers, body: o.body });
const yt = YT.createYT({ net });
const slim = t => ({ id: String(t.id), title: String(t.title || ''), artists: (t.artists || []).map(a => ({ name: a.name, id: a.id || null })), duration: t.duration ?? null, explicit: !!t.explicit, kind: t.kind });
const provider = { songs: q => yt.songs(q) };
  const LKEY = 'orbitLyricVideos';
  let lyricVids = {};
  try { lyricVids = JSON.parse(localStorage.getItem(LKEY) || '{}') || {}; } catch { lyricVids = {}; }
  const lyricLookups = new Map();
  const VARIANT = /\b(live|cover|remix|sped ?up|slowed|reverb|nightcore|8d|karaoke|instrumental|acoustic|bass ?boost(ed)?|1 ?hour|loop|mashup|edit|version|clean|extended|tiktok)\b/i;
  // Orbit 3.0.1: uncensored first. needExplicit (the song has an explicit version): only a lyrics upload that says it's
  // explicit/uncensored/dirty counts (most lyrics uploads are the radio edit without saying so); none = the explicit
  // audio itself plays. Cached under its own key.
  const UNCENSORED = /\b(explicit|uncensored|dirty)\b/i, CENSORED = /\b(clean|censored|radio edit|radio version|kidz? bop)\b/i;
  async function lyricVideoOf(t, needExplicit = false) {
    if (!t || !t.id) return null;
    const id = String(t.id) + (needExplicit ? ':x' : '');
    if (Object.prototype.hasOwnProperty.call(lyricVids, id)) return lyricVids[id].v || null;
    if (lyricLookups.has(id)) return lyricLookups.get(id);
    const p = (async () => {
      const names = (t.artists || []).map(a => a && a.name).filter(Boolean);
      const title = String(t.title || '').replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/ig, '').trim();
      if (!title) return null;
      const list = await yt.videos(`${title} ${names[0] || ''} ${needExplicit ? 'explicit ' : ''}lyrics`.trim());
      const ft = Search.fold(title), fa = names.map(n => Search.fold(n)).filter(Boolean), own = VARIANT.test(t.title || '');
      const pick = list.find(v => {
        const vt = Search.fold(v.title), va = Search.fold((v.artists || []).map(a => a && a.name).join(' '));
        if (!/\blyric/i.test(v.title) || !vt.includes(ft)) return false;
        if (fa.length && !fa.some(a => vt.includes(a) || va.includes(a))) return false;
        if (!own && VARIANT.test(v.title.replace(/lyrics?( video)?/ig, '').replace(/\b(explicit|uncensored|dirty)( version)?\b/ig, ''))) return false;
        if (CENSORED.test(v.title)) return false;
        if (needExplicit && !(v.explicit || UNCENSORED.test(v.title))) return false;
        if (t.duration > 0 && v.duration > 0 && Math.abs(v.duration - t.duration) > 12) return false;
        return v.id !== String(t.id);
      });
      return pick ? pick.id : null;
    })();
    lyricLookups.set(id, p);
    try {
      const v = await p;
      lyricVids[id] = { v, at: Date.now() };
      const keys = Object.keys(lyricVids);
      if (keys.length > 500) keys.sort((a, b) => lyricVids[a].at - lyricVids[b].at).slice(0, keys.length - 500).forEach(k => delete lyricVids[k]);
      try { localStorage.setItem(LKEY, JSON.stringify(lyricVids)); } catch { /* full or private */ }
      return v;
    } catch { return null; }   // offline or a refused search: asked again next time, the song's own id plays now
    finally { lyricLookups.delete(id); }
  }
  // Orbit 3.0.1: the explicit (uncensored) release of a song when YouTube Music has one: the same title and artist,
  // within 8 s, marked explicit. The song itself when it already is, null when there's none (a clean-only song).
  // Kept on the phone (600 songs), looked up once each.
  const XKEY = 'orbitUncensored';
  let uncens = {};
  try { uncens = JSON.parse(localStorage.getItem(XKEY) || '{}') || {}; } catch { uncens = {}; }
  const uncensLookups = new Map();
  async function uncensoredOf(t) {
    if (!t || !t.id) return null;
    if (t.explicit) return t;
    const id = String(t.id);
    if (Object.prototype.hasOwnProperty.call(uncens, id)) return uncens[id].x || null;
    if (uncensLookups.has(id)) return uncensLookups.get(id);
    const p = (async () => {
      const names = (t.artists || []).map(a => a && a.name).filter(Boolean);
      const bare = x => Search.fold(String(x || '').replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/ig, '').replace(/\s*[([](explicit|clean|uncensored)[^)\]]*[)\]]/ig, ''));
      const ft = bare(t.title), fa = names.map(n => Search.fold(n)).filter(Boolean);
      if (!ft) return null;
      const list = await provider.songs(`${String(t.title || '')} ${names[0] || ''}`.trim());
      const hit = list.find(v => v && v.explicit && v.id && bare(v.title) === ft
        && (!fa.length || fa.some(a => (v.artists || []).some(x => Search.fold(x && x.name) === a)))
        && !(t.duration > 0 && v.duration > 0 && Math.abs(v.duration - t.duration) > 8));
      return hit ? slim(hit) : null;
    })();
    uncensLookups.set(id, p);
    try {
      const x = await p;
      uncens[id] = { x, at: Date.now() };
      const keys = Object.keys(uncens);
      if (keys.length > 600) keys.sort((a, b) => uncens[a].at - uncens[b].at).slice(0, keys.length - 600).forEach(k => delete uncens[k]);
      try { localStorage.setItem(XKEY, JSON.stringify(uncens)); } catch { /* full or private */ }
      return x;
    } catch { return null; }   // offline: asked again next time
    finally { uncensLookups.delete(id); }
  }

(async () => {
  for (const q of process.argv.slice(2)) {
    const songs = await yt.songs(q); const t = songs[0];
    console.log('\n== ' + q + ' -> top: ' + t.title + ' / ' + t.artists.map(a=>a.name).join(', ') + ' explicit=' + t.explicit + ' ' + t.duration + 's ' + t.id);
    console.log('   explicit versions in search:', songs.filter(s => s.explicit).map(s => s.title + ' ' + s.id).slice(0,3).join(' | ') || 'none');
    // the same song but its clean version, if listed
    const clean = songs.find(s => !s.explicit && Search.fold(s.title) === Search.fold(t.title)) || t;
    for (const start of [t, clean]) {
      const x = await uncensoredOf(start), base = x || start, lv = await lyricVideoOf(base, !!x);
      console.log('   from ' + start.id + ' (explicit=' + start.explicit + '): uncensored=' + (x ? x.id : 'none') + ' lyrics=' + (lv || 'none') + ' -> plays ' + (lv || base.id));
    }
  }
})().catch(e => console.log('ERR', e.stack));

