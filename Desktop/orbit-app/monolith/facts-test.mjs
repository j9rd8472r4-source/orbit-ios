globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
globalThis.window={};
const UA = 'OrbitMusicPlayer/3.0.1 (personal iPhone music player)';
async function relay(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
let mbLast = 0;
async function mb(path) {
  const wait = mbLast + 1100 - Date.now(); mbLast = Math.max(Date.now(), mbLast + 1100);
  if (wait > 0) await new Promise(res => setTimeout(res, wait));
  const url = 'https://musicbrainz.org/ws/2/' + path + (path.includes('?') ? '&' : '?') + 'fmt=json';
  // MusicBrainz answers 503 when it is busy or the rate is exceeded: wait and ask again, twice at most
  for (let i = 0; ; i++) {
    try { return await relay(url); } catch (e) {
      if (i >= 3 || !/HTTP 503/.test(String(e && e.message))) throw e;
      await new Promise(res => setTimeout(res, 3000 * (i + 1)));
      mbLast = Date.now();
    }
  }
}
const fold = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
function cleanTitle(t) {
  return String(t || '')
    .replace(/\s*[([](official|lyric|lyrics|audio|visuali[sz]er|music video|video|hd|hq|4k|remaster(ed)?( \d{4})?|explicit|clean)[^)\]]*[)\]]/gi, '')
    .replace(/\s*[([]\s*(feat|ft|with)\.?\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+(feat|ft)\.?\s.*$/i, '')
    .replace(/\s*-\s*(official|lyric|lyrics|audio).*$/i, '')
    .trim();
}
const CACHE = 'orbit.mono.back.v2.'   // v2 (3.0.1): v1 cached the songs whose awards were never found, TTL = 30 * 86400e3;
const cacheGet = key => { try { const v = JSON.parse(localStorage.getItem(CACHE + encodeURIComponent(key)) || 'null'); return v && Date.now() - v.at < TTL ? v.data : null; } catch { return null; } };
const cachePut = (key, data) => { try { localStorage.setItem(CACHE + encodeURIComponent(key), JSON.stringify({ at: Date.now(), data })); } catch { /* full */ } };
const pending = new Map();
function facts(track) {
  const S = null, key = S ? S.key(track) : String(track.id);
  const hit = cacheGet(key); if (hit) return Promise.resolve(hit);
  if (pending.has(key)) return pending.get(key);
  const p = lookFacts(track).catch(e => ({ none: true, error: String(e && e.message || e) })).then(d => { if (!d.error) cachePut(key, d); pending.delete(key); return d; });
  pending.set(key, p); return p;
}
async function lookFacts(track) {
  const title = cleanTitle(track.title), artist = ((track.artists || [])[0] || {}).name || '';
  if (!title || !artist) return { none: true };
  const q = `recording:"${title.replace(/"/g, '')}" AND artist:"${artist.replace(/"/g, '')}"`;
  const res = await mb('recording?limit=10&query=' + encodeURIComponent(q));
  const ft = fold(title), fa = fold(artist), dur = +track.duration || 0;
  const ok = (res.recordings || []).filter(r => r.score >= 80 &&   // 3.0.1: a featured artist in the credit scores 84 (Uptown Funk)
    fold(r.title) === ft
    && (r['artist-credit'] || []).some(c => fold(c.name || (c.artist && c.artist.name)) === fa)
    && (!dur || !r.length || Math.abs(r.length / 1000 - dur) <= 6) && !r.video);
  if (!ok.length) { console.log('[monolith] no unambiguous MusicBrainz match for', title, '/', artist); return { none: true, match: { method: 'none', confidence: 0 } }; }
  // the earliest release date among the matches is the song's year; details come from the best-scored match that is
  // tied to a work (the song itself), trying up to three (compilation copies often have no work)
  let best = ok[0], rec = null;
  for (const cand of ok.slice(0, 3)) {
    // (3.0.1: no "labels" here: it isn't an include MusicBrainz takes for a recording, and a refused include fails the
    // whole lookup; a smaller set is the fallback if MusicBrainz refuses this one)
    const r = await mb(`recording/${cand.id}?inc=artist-credits+isrcs+artist-rels+work-rels+work-level-rels+url-rels+releases+release-groups`)
      .catch(() => mb(`recording/${cand.id}?inc=artist-credits+work-rels+url-rels+releases`));
    if (!rec) { rec = r; best = cand; }
    if ((r.relations || []).some(x => x['target-type'] === 'work' && x.work)) { rec = r; best = cand; break; }
  }
  const names = rels => [...new Set(rels.map(r => r.artist && r.artist.name).filter(Boolean))].slice(0, 4).join(', ');
  const relsOf = (o, types) => (o.relations || []).filter(r => r['target-type'] === 'artist' && types.includes(r.type));
  const works = (rec.relations || []).filter(r => r['target-type'] === 'work' && r.work).map(r => r.work);
  const writers = names(works.flatMap(w => relsOf(w, ['composer', 'lyricist', 'writer'])));
  const producers = names(relsOf(rec, ['producer']));
  const dates = ok.map(r => r['first-release-date']).filter(Boolean).sort();
  const year = (rec['first-release-date'] || dates[0] || '').slice(0, 4);
  const rel = (rec.releases || []).slice().sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')))[0];
  const label = rel && rel['label-info'] && rel['label-info'][0] && rel['label-info'][0].label ? rel['label-info'][0].label.name : '';
  const isrc = (rec.isrcs || [])[0] || '';
  // Wikidata: only through MusicBrainz's own identifiers, never a name search (Orbit 3.0.1: 3.0 looked only for a URL
  // link on the recording, which almost no recording has, so no song ever showed awards). In order: a Wikidata link on
  // the recording or its work, then the Wikidata item that records this work's / recording's / single's MusicBrainz id
  // (P435 work, P4404 recording, P436 release group).
  const wdOf = rels => (rels || []).map(r => r.url && r.url.resource).find(u => /wikidata\.org\/wiki\/Q\d+$/.test(u || ''));
  let wdUrl = wdOf(rec.relations) || works.map(w => wdOf(w.relations)).find(Boolean);
  for (const w of works.slice(0, 2)) {
    if (wdUrl) break;
    try { wdUrl = wdOf((await mb(`work/${w.id}?inc=url-rels`)).relations); } catch { /* next */ }
  }
  let qid = wdUrl ? wdUrl.split('/').pop() : '';
  if (!qid) {
    const groups = [...new Map((rec.releases || []).map(r => r['release-group']).filter(Boolean).map(g => [g.id, g])).values()]
      .sort((a, b) => (a['primary-type'] === 'Single' ? 0 : 1) - (b['primary-type'] === 'Single' ? 0 : 1)).slice(0, 2);
    const keys = [...works.slice(0, 2).map(w => `P435=${w.id}`), `P4404=${best.id}`, ...groups.map(g => `P436=${g.id}`)];
    for (const k of keys) {
      try {
        const r = await relay(`https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent('haswbstatement:' + k)}&srlimit=1&format=json`);
        const hit = r.query && r.query.search && r.query.search[0];
        if (hit && /^Q\d+$/.test(hit.title)) { qid = hit.title; break; }
      } catch { /* next */ }
    }
  }
  let awards = [], description = '', usedWd = false;
  if (qid) {
    try {
      const ent = (await relay(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`)).entities[qid];
      usedWd = true;
      const claims = ent.claims || {}, list = [];
      for (const [prop, won] of [['P166', true], ['P1411', false]]) for (const c of claims[prop] || []) {
        const id = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id; if (!id) continue;
        const t = ((c.qualifiers || {}).P585 || [])[0], y = t && t.datavalue ? String(t.datavalue.value.time).slice(1, 5) : '';
        list.push({ id, won, year: y });
      }
      if (list.length) {
        const ids = [...new Set(list.map(a => a.id))].slice(0, 40).join('|');
        const lab = (await relay(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids}&props=labels&languages=en&format=json&origin=*`)).entities || {};
        awards = list.map(a => {
          const name = ((lab[a.id] || {}).labels || {}).en ? lab[a.id].labels.en.value : '';
          const m = /^(.*? Awards?)\s+for\s+(.+)$/i.exec(name);
          return name ? { won: a.won, award: m ? m[1] : name, category: m ? m[2] : '', year: a.year } : null;
        }).filter(Boolean).sort((a, b) => (b.won - a.won) || String(b.year).localeCompare(String(a.year))).slice(0, 3);
      }
      const wiki = ent.sitelinks && ent.sitelinks.enwiki && ent.sitelinks.enwiki.title;
      if (wiki) {
        try { const s = await relay('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(wiki.replace(/ /g, '_')));
          { const m = /^.*?\.(?=\s|$)/.exec(String(s.extract || '')); description = (m ? m[0] : '').slice(0, 160); } } catch { /* optional */ }
      }
    } catch { awards = []; }
  }
  console.log('[monolith] matched', title, '/', artist, '→', best.id, 'score', best.score, 'wikidata', qid || 'none', 'awards', awards.length);
  return { writers, producers, label, year, isrc, awards, description, sources: ['MusicBrainz', ...(usedWd ? ['Wikidata'] : [])], match: { method: 'title+artist', confidence: best.score / 100 } };
}


const songs = [
  { id: 'a', title: 'bad guy', artists: [{ name: 'Billie Eilish' }], duration: 195 },
  { id: 'b', title: 'Rolling in the Deep', artists: [{ name: 'Adele' }], duration: 229 },
  { id: 'c', title: 'Uptown Funk (feat. Bruno Mars)', artists: [{ name: 'Mark Ronson' }, { name: 'Bruno Mars' }], duration: 270 },
];
for (const t of songs) { try { const d = await lookFacts(t); console.log(JSON.stringify({ song: t.title, year: d.year, writers: d.writers, awards: d.awards, desc: (d.description||'').slice(0,60), none: d.none })); } catch (e) { console.log(t.title, 'ERR', e.message); } }
