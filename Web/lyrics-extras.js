'use strict';
// Orbit 4.4: lyric extras for the karaoke view, shown under each line: a translation into your language, the line
// romanised, furigana over Japanese kanji, right-to-left lines the right way round, and Genius annotations.
//  - Translation and romanisation come from Google Translate's public web endpoint (no key), one request per ~1500
//    characters of lyrics; romanised lines are joined with "｜" so one request covers many lines.
//  - Furigana is approximate: the readings come back romanised (no long-vowel marks) and are turned into hiragana, so
//    とうきょう can show as ときょ. Good for reading along, not a dictionary.
//  - Genius uses the official API (api.genius.com) with your own access token (genius.com/api-clients). Without one,
//    the toggle asks for it. Lines with an annotation get a small mark; tapping it shows the note.
//  - Right to left is automatic (each line is dir="auto").
// Everything is per song, kept in memory for the session (the last 30 songs), and never blocks the lyrics.
(function () {
  const KEY = 'orbit.lyx.v1', TOKEN = 'orbit.genius.token';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private */ } } };
  const sysLang = () => String((navigator.languages && navigator.languages[0]) || navigator.language || 'en').split('-')[0].toLowerCase();
  let prefs = { tr: false, rom: false, fur: true, gen: false, lang: '' };
  try { Object.assign(prefs, JSON.parse(ls.get(KEY) || '{}')); } catch { /* defaults */ }
  const save = () => ls.set(KEY, JSON.stringify(prefs));
  const LANGS = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-CN', 'Chinese'], ['th', 'Thai'], ['vi', 'Vietnamese'], ['id', 'Indonesian'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['he', 'Hebrew'], ['ru', 'Russian'], ['tr', 'Turkish'], ['nl', 'Dutch'], ['pl', 'Polish'], ['sv', 'Swedish']];
  const lang = () => prefs.lang || (LANGS.some(l => l[0] === sysLang()) ? sysLang() : 'en');
  const langName = c => (LANGS.find(l => l[0] === c) || [c, c])[1];

  const fetchJson = async (url, headers) => {
    const f = window.orbitFetch; if (!f) throw new Error('offline');
    const r = await f(url, { headers: headers || {}, timeout: 12 });
    if (!r.ok) throw new Error('status ' + r.status);
    return r.json();
  };
  const gtx = (q, tl, dt) => fetchJson(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}${dt.map(d => '&dt=' + d).join('')}&q=${encodeURIComponent(q)}`);
  // scripts that need romanising (not Latin)
  const NONLATIN = /[Ͱ-ϿЀ-ӿ֐-׿؀-ۿऀ-ॿ฀-๿ᄀ-ᇿ぀-ヿ㐀-鿿가-힯]/;
  const KANJI = /[㐀-鿿]/, KANA = /[぀-ヿ]/;

  async function translate(lines, tl) {
    const out = new Array(lines.length).fill('');
    let src = '';
    const idx = lines.map((l, i) => i).filter(i => lines[i].trim());
    const groups = []; { let cur = [], n = 0; for (const i of idx) { if (cur.length && n + lines[i].length > 1400) { groups.push(cur); cur = []; n = 0; } cur.push(i); n += lines[i].length + 1; } if (cur.length) groups.push(cur); }
    for (const g of groups) {
      const d = await gtx(g.map(i => lines[i]).join('\n'), tl, ['t']);
      src = src || d[2] || '';
      const text = (d[0] || []).map(s => (s && s[0]) || '').join('');
      const parts = text.split('\n');
      if (parts.length >= g.length) g.forEach((i, k) => { out[i] = (parts[k] || '').trim(); });
      else { // the service merged lines: fall back to one line per request for this group
        for (const i of g) { try { const e = await gtx(lines[i], tl, ['t']); out[i] = (e[0] || []).map(s => (s && s[0]) || '').join('').trim(); } catch { /* leave empty */ } }
      }
    }
    const same = src && src.split('-')[0] === tl.split('-')[0];
    return { lines: same ? null : out, src };
  }
  async function romanise(lines) {
    const out = new Array(lines.length).fill('');
    const idx = lines.map((l, i) => i).filter(i => NONLATIN.test(lines[i]));
    if (!idx.length) return null;
    const groups = []; { let cur = [], n = 0; for (const i of idx) { if (cur.length && n + lines[i].length > 700) { groups.push(cur); cur = []; n = 0; } cur.push(i); n += lines[i].length + 3; } if (cur.length) groups.push(cur); }
    for (const g of groups) {
      const d = await gtx(g.map(i => lines[i].replace(/[|｜]/g, ' ')).join(' ｜ '), 'en', ['rm']);
      const seg = (d[0] || []).find(s => s && s[3]) || [];
      const parts = String(seg[3] || '').split(/\s*[|｜]\s*/);
      g.forEach((i, k) => { out[i] = (parts[k] || '').trim(); });
    }
    return out;
  }
  // romaji -> hiragana (Hepburn), for approximate furigana
  const KMAP = (() => {
    const m = {}; const rows = { '': ['a', 'i', 'u', 'e', 'o'], k: 'かきくけこ', g: 'がぎぐげご', s: 'さしすせそ', z: 'ざじずぜぞ', t: 'たちつてと', d: 'だぢづでど', n: 'なにぬねの', h: 'はひふへほ', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ', m: 'まみむめも', r: 'らりるれろ' };
    const V = ['a', 'i', 'u', 'e', 'o'];
    ['あいうえお'].forEach(s => V.forEach((v, i) => { m[v] = s[i]; }));
    for (const [c, s] of Object.entries(rows)) if (c) V.forEach((v, i) => { m[c + v] = s[i]; });
    Object.assign(m, { shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ', ya: 'や', yu: 'ゆ', yo: 'よ', wa: 'わ', wo: 'を', n: 'ん', vu: 'ゔ' });
    const yo = { ky: 'き', gy: 'ぎ', sh: 'し', j: 'じ', ch: 'ち', ny: 'に', hy: 'ひ', by: 'び', py: 'ぴ', my: 'み', ry: 'り' };
    for (const [c, k] of Object.entries(yo)) { m[c + 'a'] = k + 'ゃ'; m[c + 'u'] = k + 'ゅ'; m[c + 'o'] = k + 'ょ'; }
    m.je = 'じぇ'; m.che = 'ちぇ'; m.she = 'しぇ'; m.ti = 'てぃ'; m.di = 'でぃ';
    return m;
  })();
  function toKana(r) {
    r = String(r || '').toLowerCase().replace(/[^a-z']/g, ''); let out = '', i = 0;
    while (i < r.length) {
      if (r[i] === "'") { i++; continue; }
      if (i + 1 < r.length && r[i] === r[i + 1] && !/[aeioun]/.test(r[i])) { out += 'っ'; i++; continue; }
      let hit = false;
      for (const L of [3, 2, 1]) { const s = r.slice(i, i + L); if (KMAP[s] && !(s === 'n' && /[aeiouy]/.test(r[i + 1] || ''))) { out += KMAP[s]; i += L; hit = true; break; } }
      if (!hit) i++;
    }
    return out;
  }
  async function furigana(lines) {
    if (!lines.some(l => KANA.test(l)) || !lines.some(l => KANJI.test(l)) || !window.Intl || !Intl.Segmenter) return null;
    const seg = new Intl.Segmenter('ja', { granularity: 'word' }), words = new Set();
    for (const l of lines) for (const s of seg.segment(l)) if (KANJI.test(s.segment)) words.add(s.segment);
    const list = [...words].slice(0, 400), map = new Map();
    const groups = []; { let cur = [], n = 0; for (const w of list) { if (cur.length && n + w.length > 500) { groups.push(cur); cur = []; n = 0; } cur.push(w); n += w.length + 3; } if (cur.length) groups.push(cur); }
    for (const g of groups) {
      const d = await gtx(g.join(' ｜ '), 'en', ['rm']);
      const s = (d[0] || []).find(x => x && x[3]) || [];
      const parts = String(s[3] || '').split(/\s*[|｜]\s*/);
      g.forEach((w, k) => { const kana = toKana(parts[k]); if (kana) map.set(w, kana); });
    }
    return map;
  }
  // Genius (official API, your token)
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  async function genius(track, lines) {
    const tok = ls.get(TOKEN); if (!tok) return null;
    const H = { Authorization: 'Bearer ' + tok };
    const artist = ((track.artists || [])[0] || {}).name || '';
    const s = await fetchJson(`https://api.genius.com/search?q=${encodeURIComponent(`${track.title} ${artist}`)}`, H);
    const hits = ((s.response || {}).hits || []).map(h => h.result).filter(Boolean);
    const want = norm(artist), title = norm(track.title).split(' ').slice(0, 3).join(' ');
    // 4.5 (audit #10): the title must match too; never another song by the same artist
    const song = hits.find(h => norm(h.primary_artist && h.primary_artist.name).includes(want.split(' ')[0] || '') && norm(h.title).includes(title));
    if (!song) return { url: '', notes: [] };
    const refs = [];
    for (let page = 1; page <= 3; page++) {
      const r = await fetchJson(`https://api.genius.com/referents?song_id=${song.id}&text_format=plain&per_page=50&page=${page}`, H);
      const list = (r.response || {}).referents || []; refs.push(...list); if (list.length < 50) break;
    }
    const notes = new Array(lines.length).fill(null);
    for (const ref of refs) {
      const frag = norm(ref.fragment), ann = (ref.annotations || [])[0]; if (!frag || !ann) continue;
      const body = ((ann.body || {}).plain || '').trim(); if (!body) continue;
      lines.forEach((l, i) => { const n = norm(l); if (n && (frag.includes(n) || (n.length > 12 && n.includes(frag.slice(0, Math.min(frag.length, 40)))))) notes[i] = notes[i] || { frag: ref.fragment, body }; });
    }
    return { url: song.url || '', notes };
  }

  const store = new Map();
  function forSong(track, lines, done) {
    // 4.5 (audit #10): the key carries the lyric text itself (a short hash) and the Genius token, so new lyrics or a
    // newly added token are looked up afresh instead of reusing an older answer
    let hv = 2166136261; for (const c of lines.join('\n') + '|' + (ls.get(TOKEN) || '')) { hv ^= c.charCodeAt(0); hv = Math.imul(hv, 16777619); }
    const key = track.id + '|' + lang() + '|' + [prefs.tr, prefs.rom, prefs.fur, prefs.gen].map(Number).join('') + '|' + (hv >>> 0).toString(36);
    if (store.size > 30) store.delete(store.keys().next().value);
    let x = store.get(key);
    if (!x) {
      x = { tr: null, rom: null, fur: null, gen: null, err: '' };
      store.set(key, x); if (store.size > 30) store.delete(store.keys().next().value);
      const jobs = [];
      if (prefs.tr) jobs.push(translate(lines, lang()).then(r => { x.tr = r.lines; x.src = r.src; }));
      if (prefs.rom) jobs.push(romanise(lines).then(r => { x.rom = r; }));
      if (prefs.fur) jobs.push(furigana(lines).then(r => { x.fur = r; }));
      if (prefs.gen) jobs.push(genius(track, lines).then(r => { x.gen = r; }));
      x.job = Promise.all(jobs.map(j => j.then(() => done(x)).catch(e => { x.err = e.message; })));
    } else if (x.tr || x.rom || x.fur || x.gen) setTimeout(() => done(x), 0);
    else if (x.job) x.job.then(() => done(x));
    return x;
  }
  // HTML for a line's words with furigana: each kanji word becomes <ruby>
  function rubyText(text, fur) {
    if (!fur || !fur.size || !KANJI.test(text) || !Intl.Segmenter) return null;
    const seg = new Intl.Segmenter('ja', { granularity: 'word' });
    return [...seg.segment(text)].map(s => fur.has(s.segment) ? `<ruby>${esc(s.segment)}<rt>${esc(fur.get(s.segment))}</rt></ruby>` : esc(s.segment)).join('');
  }

  window.OrbitLyricExtras = {
    prefs: () => ({ ...prefs, lang: lang() }), LANGS, langName,
    set(k, v) { prefs[k] = v; save(); },
    token: () => ls.get(TOKEN) || '', setToken: v => ls.set(TOKEN, v ? String(v).trim() : null),
    any: () => prefs.tr || prefs.rom || prefs.fur || prefs.gen,
    forSong, rubyText,
  };
})();
