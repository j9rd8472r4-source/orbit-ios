'use strict';

(function (root) {
  // Fold Latin accents while keeping meaningful marks in Thai and other scripts.
  const key = value => String(value ?? '').normalize('NFKC').toLowerCase()
    .normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC')
    .replace(/[’']/g, '').replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const words = value => key(value).split(' ').filter(Boolean);
  function distinct(items) {
    const seen = new Set();
    return items.filter(item => {
      if (!item?.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  function edit(a, b) {
    const x = Array.from(a), y = Array.from(b);
    if (Math.abs(x.length - y.length) > 2 || x.length > 36 || y.length > 36) return 3;
    let prev = y.map((_, j) => j + 1);
    prev.unshift(0);
    let older;
    for (let i = 1; i <= x.length; i++) {
      const row = [i];
      for (let j = 1; j <= y.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + Number(x[i - 1] !== y[j - 1]));
        if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) {
          row[j] = Math.min(row[j], older[j - 2] + 1);
        }
      }
      older = prev;
      prev = row;
    }
    return prev[y.length];
  }

  const closeWord = (a, b) => {
    const min = Math.min(a.length, b.length);
    return a === b || (min >= 4 && edit(a, b) <= (min >= 8 ? 2 : 1));
  };
  const variant = /\b(live|remix|edit|cover|karaoke|instrumental|acoustic|demo|sped up|slowed|remaster(?:ed)?|version)\b/g;
  const flags = value => key(value).match(variant) || [];
  const titleKey = value => key(String(value ?? '').replace(/\s*[([](?:official (?:music )?(?:video|audio)|lyrics?|visuali[sz]er)[^\])]*[\])]\s*$/i, ''));
  const artistNames = track => (track.artists || []).map(a => a.name);

  function match(query, track) {
    const title = titleKey(track.title), names = artistNames(track).map(key);
    const exact = query === title || names.some(name => name && (query === name + ' ' + title || query === title + ' ' + name));
    if (exact) return 5;
    const q = words(query), t = words(title), a = words(names.join(' '));
    if (!q.length || q.length > 8) return 0;
    const metadata = new Set([...t, ...a]);
    const titleHits = q.filter(w => t.includes(w)).length;
    if (titleHits && q.every(w => metadata.has(w))) return 3;
    if (q.some(w => t.some(v => closeWord(w, v))) && q.every(w => [...metadata].some(v => closeWord(w, v)))) {
      return 2;
    }
    return 0;
  }

  function rank(query, candidates, savedIds, rejectedIds) {
    const q = key(query), requested = flags(query);
    return distinct(candidates).map((song, i) => {
      const tier = match(q, song);
      const titleFlags = flags(song.title);
      const unwanted = titleFlags.some(flag => !requested.includes(flag));
      const missing = requested.some(flag => !titleFlags.includes(flag) && !words(song.title).includes(flag));
      const penalty = (unwanted ? 0.55 : 0) + (missing ? 0.85 : 0);
      const preference = tier ? (savedIds.has(song.id) ? 0.12 : 0) + (song.kind === 'official' ? 0.05 : 0) - penalty : 0;
      return { song, i, score: tier + preference - (rejectedIds.has(song.id) ? 10 : 0) };
    }).sort((a, b) => b.score - a.score || a.i - b.i).map(row => row.song);
  }

  function correction(query, suggestions) {
    const q = words(query);
    if (!q.length || q.length > 6) return null;
    const requested = flags(query).sort().join(' ');
    return suggestions.find(suggestion => {
      if (flags(suggestion).sort().join(' ') !== requested) return false;
      const s = words(suggestion);
      if (s.length !== q.length || s.join(' ') === q.join(' ')) return false;
      return s.every((word, i) => closeWord(q[i], word));
    }) || null;
  }

  function suggestions(query, tracks, provider, count = 5) {
    const q = key(query);
    if (!q) return [];
    const local = tracks.flatMap(track => [track.title, ...artistNames(track)])
      .filter(value => key(value) !== q && key(value).startsWith(q));
    const seen = new Set([q]);
    return [...local.slice(0, 2), ...provider, ...local].filter(value => {
      const k = key(value);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, count);
  }

  function discover(tracks, heard, max) {
    const byArtist = new Map(), editions = new Map(), selected = [], overflow = [];
    const pool = distinct(tracks);
    const unheard = pool.filter(track => !heard.has(track.id));
    const familiar = pool.filter(track => heard.has(track.id));
    for (const track of [...unheard, ...familiar]) {
      const primary = (track.artists || [])[0];
      const artist = key(primary?.name) || primary?.id || track.id;
      const duration = Number(track.duration);
      const title = titleKey(track.title);
      const edition = title && artist + '/' + title + '/' + flags(track.title).join('/');
      // Missing durations cannot confirm that two lookalike results are interchangeable.
      if (edition && duration > 0 && (editions.get(edition) || []).some(seconds => Math.abs(seconds - duration) <= 3)) continue;
      if (edition && duration > 0) editions.set(edition, [...(editions.get(edition) || []), duration]);
      const n = byArtist.get(artist) || 0;
      if (n >= 2) overflow.push(track);
      else {
        selected.push(track);
        byArtist.set(artist, n + 1);
      }
    }
    return [...selected, ...overflow].slice(0, max);
  }

  root.OrbitDiscovery = { key, match, rank, correction, suggestions, discover, distinct };
})(typeof window === 'undefined' ? globalThis : window);
