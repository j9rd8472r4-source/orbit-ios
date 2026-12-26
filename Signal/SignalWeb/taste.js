'use strict';
// Signal's own taste, kept on the phone: what you watch on purpose (not previews, not autoplay) builds a profile of topics
// and creators, and Home and Up next are ranked from it. Pure functions, no network: local.js feeds them and keeps the
// profile in its store (D.taste). Design and weights: SIGNAL_Recommendation_Research (engineering/ranking_formulas.md,
// research/user_profiles_and_sessions.md, research/exploration_diversity_and_cold_start.md).
//
// Topics are the words of a video's title (no topic labels exist for these videos), creators are channels.
//   durable (D): topics that came back on 2+ different days in 14; fades by half every 28 days
//   session (S): this sitting's topics (searches too); gone after 30 min without watching
//   anchor  (A): Up next only, how close a video is to the one playing (title words, and YouTube's own order)
//   creator (C): channels you subscribe to (1) or keep watching (4 qualified plays = 1)
//   quality (Q): where YouTube itself placed it (its order carries what we can't see), unknown = 0.5
//   fresh   (F): halves every 21 days of age, unknown = 0.25
//   seen    (E): cards you actually saw (half on screen for 0.75 s), 0.3 each up to 0.75, for 72 h; finished = 0.85 (14 days)
//   no      (N): videos you disliked (1); a channel you quit within 10 s twice in 14 days (0.25)
// Switching topic: when 2 of your last 3 picks are about something new (and the same new thing), this sitting's older
// topics are halved, so Up next and Home follow you at once.
(function (root) {
  const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const SESSION_GAP = 30 * MIN, DURABLE_HALF = 28 * DAY, LOOKBACK = 14, SEEN_TTL = 72 * HOUR, FINISHED_TTL = 14 * DAY;
  const WEIGHTS = {
    home: { D: .42, S: .18, C: .15, Q: .15, F: .10, E: -.22, N: -.30 },
    watch: { A: .45, S: .23, D: .12, C: .10, Q: .07, F: .03, E: -.18, N: -.35 },
  };
  const STOP = new Set(('the and for with you your this that from are was were what how why who when where will not but all can get got has had have '
    + 'just more most new out our over than them then they into its about after before best ever first full official video videos part ep episode '
    + 'live stream shorts short ft feat vs one two three day days year years time make made makes making every here there these those which while '
    + 'very really much many some any been being does did doing done why him her his she he we us me my mine yours their his via amp quot').split(' '));
  const unit = (x, d = 0) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d);
  const half = (value, elapsed, life) => value * 2 ** (-Math.max(0, elapsed) / life);
  const localDay = at => Math.floor((at - new Date(at).getTimezoneOffset() * MIN) / DAY);

  // A video's topic words: up to 8 distinct words of its title, any language, no numbers or filler.
  function topics(v) {
    const words = String((v && v.title) || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) || [];
    const out = [];
    for (const w0 of words) {
      const w = w0.replace(/['’]s?$/, '');
      if (w.length < 3 && !/[぀-ヿ㐀-鿿가-힯]/.test(w)) continue;   // short words, except CJK
      if (/^\d+$/.test(w) || STOP.has(w) || out.includes(w)) continue;
      out.push(w);
      if (out.length === 8) break;
    }
    return out;
  }
  const creatorOf = v => (v && (v.channelId || v.channel)) || null;

  const newProfile = () => ({ v: 1, lastAt: 0, sessionAt: 0, durable: {}, session: {}, days: {}, creators: {}, seen: {}, disliked: [], counted: [], recent: [], exits: {} });

  // Weights as they stand at `at` (decay is applied when read, so the stored profile never needs a timer).
  function standing(p, at) {
    const out = { durable: {}, session: {} };
    for (const [k, w] of Object.entries(p.durable)) { const x = half(w, at - p.lastAt, DURABLE_HALF); if (x > .01) out.durable[k] = x; }
    if (at - p.sessionAt < SESSION_GAP) for (const [k, w] of Object.entries(p.session)) { const x = half(w, at - p.sessionAt, SESSION_GAP); if (x > .01) out.session[k] = x; }
    return out;
  }
  const trim = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));

  // Something you did on purpose. kind: 'play' (watched enough of it), 'like', 'search' (q = the words), 'short' and 'auto'
  // (this sitting only: a Shorts swipe or an autoplayed video isn't a durable choice). Each play counts once.
  function observe(p, { kind, video, q, at }) {
    if (!Number.isFinite(at) || at < p.lastAt - DAY) return p;   // a clock jump back: ignore
    const id = video && video.id;
    if ((kind === 'play' || kind === 'like') && id && p.counted.includes(`${kind}:${id}`)) return p;
    const now = standing(p, at);
    p.durable = now.durable; p.session = now.session;
    p.lastAt = Math.max(p.lastAt, at); p.sessionAt = at;
    const words = kind === 'search' ? topics({ title: q }) : topics(video);
    if (kind === 'play' || kind === 'like') {
      // the sitting's established topics: at least half as strong as its strongest (a single new pick isn't one yet)
      const max = Math.max(0, ...Object.values(p.session));
      const top = Object.entries(p.session).filter(x => x[1] >= max / 2).sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => x[0]);
      const off = ws => !ws.some(w => top.includes(w));
      if (top.length && off(words) && (p.recent || []).slice(-2).some(ws => off(ws) && ws.some(w => words.includes(w)))) {
        for (const k of Object.keys(p.session)) p.session[k] /= 2;   // a pivot: the new topic leads from now on
      }
      p.recent = [...(p.recent || []), words].slice(-3);
    }
    const add = kind === 'search' || kind === 'short' || kind === 'auto' ? .5 : 1;
    for (const w of words) p.session[w] = Math.min(4, (p.session[w] || 0) + add);
    p.session = trim(p.session, 60);
    if (kind !== 'play' && kind !== 'like') return p;
    p.counted = [...p.counted, `${kind}:${id}`].slice(-512);
    // durable: a topic is promoted once it shows up on 2 different days within 14 (2 credits), then 1 more per day, at most 7
    const day = localDay(at);
    for (const w of words) {
      const days = (p.days[w] || []).filter(d => d > day - LOOKBACK);
      if (days.includes(day)) { p.days[w] = days; continue; }
      days.push(day); p.days[w] = days;
      const had = p.durable[w] || 0;
      if (had > 0 || days.length >= 2 || kind === 'like') p.durable[w] = Math.min(7, had + (had > 0 ? 1 : 2));
    }
    for (const w of Object.keys(p.days)) if (!p.days[w].some(d => d > day - LOOKBACK)) delete p.days[w];
    p.durable = trim(p.durable, 300);
    const c = creatorOf(video);
    if (c) { const o = p.creators[c]; p.creators[c] = { w: Math.min(8, (o ? half(o.w, at - o.at, DURABLE_HALF) : 0) + (kind === 'like' ? 2 : 1)), at }; }
    const cs = Object.entries(p.creators);
    if (cs.length > 300) p.creators = Object.fromEntries(cs.sort((a, b) => b[1].at - a[1].at).slice(0, 300));
    return p;
  }

  // A card you really saw (local.js only calls this for half-visible-for-0.75-s cards, once per Home slate).
  function sawCard(p, id, at) {
    const o = p.seen[id];
    p.seen[id] = [o && at - o[1] < SEEN_TTL ? o[0] + 1 : 1, at];
    const keys = Object.keys(p.seen);
    if (keys.length > 1500) keys.sort((a, b) => p.seen[a][1] - p.seen[b][1]).slice(0, keys.length - 1500).forEach(k => delete p.seen[k]);
    return p;
  }
  // You left a video within 10 s of real playing (not a failed load, not a stall: local.js checks it played). Twice from
  // one channel in 14 days is a weak "not for me" for that channel; it fades out after 14 days.
  function quit(p, video, at) {
    const c = creatorOf(video);
    if (!c) return p;
    p.exits = p.exits || {};
    p.exits[c] = [...(p.exits[c] || []).filter(t => at - t < FINISHED_TTL), at].slice(-5);
    const keys = Object.keys(p.exits);
    if (keys.length > 300) keys.sort((a, b) => p.exits[a][p.exits[a].length - 1] - p.exits[b][p.exits[b].length - 1]).slice(0, keys.length - 300).forEach(k => delete p.exits[k]);
    return p;
  }
  const quitTwice = (p, c, now) => !!c && ((p.exits || {})[c] || []).filter(t => now - t < FINISHED_TTL).length >= 2;
  function dislike(p, id, on) { p.disliked = [...p.disliked.filter(x => x !== id), ...(on ? [id] : [])].slice(-1000); return p; }

  // Cosine between a weight map and a video's words (each word weight 1).
  function cosine(map, words) {
    if (!words.length) return 0;
    let dot = 0, norm = 0;
    for (const w of Object.values(map)) norm += w * w;
    for (const w of words) dot += map[w] || 0;
    return norm ? dot / (Math.sqrt(norm) * Math.sqrt(words.length)) : 0;
  }
  const overlap = (a, b) => { if (!a.length || !b.length) return 0; let n = 0; for (const w of a) if (b.includes(w)) n++; return n / Math.sqrt(a.length * b.length); };
  // "3 days ago", "Streamed 2 weeks ago", or a timestamp -> days old; null when unknown.
  function ageDays(v, now) {
    if (v && Number.isFinite(v.at) && v.at > 0) return Math.max(0, (now - v.at) / DAY);
    const m = /(\d+)\s*(second|minute|hour|day|week|month|year)/i.exec(String((v && v.ago) || ''));
    if (!m) return null;
    return +m[1] * { second: 1 / 86400, minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()];
  }

  // ctx: { now, profile, subs (Set of channel ids/names), finished (Map id -> when), anchor (a video, Up next only) }
  function features(surface, v, i, ctx, aff) {
    const words = topics(v), c = creatorOf(v), p = ctx.profile;
    const rank = Number.isFinite(v.src) ? v.src : i;
    const age = ageDays(v, ctx.now);
    const cr = c && p.creators[c];
    const seen = p.seen[v.id], done = ctx.finished && ctx.finished.get(v.id);
    let E = seen && ctx.now - seen[1] < SEEN_TTL ? Math.min(.75, .3 * seen[0]) : 0;
    if (done && ctx.now - done < FINISHED_TTL) E = Math.max(E, .85);
    const f = {
      D: cosine(aff.durable, words), S: cosine(aff.session, words),
      C: c && ctx.subs && (ctx.subs.has(v.channelId) || ctx.subs.has(v.channel)) ? 1 : cr ? Math.min(1, half(cr.w, ctx.now - cr.at, DURABLE_HALF) / 4) : 0,
      Q: surface === 'home' ? .3 + .5 / (1 + rank / 5) : .5,
      F: age == null ? .25 : 2 ** (-age / 21), E, N: p.disliked.includes(v.id) ? 1 : quitTwice(p, c, ctx.now) ? .25 : 0,
    };
    if (surface === 'watch') f.A = Math.max(ctx.anchor ? overlap(topics(ctx.anchor), words) : 0, .75 / (1 + rank / 4));
    return { f, words, c };
  }
  const score = (surface, f) => Object.entries(WEIGHTS[surface]).reduce((s, [k, w]) => s + w * unit(f[k], k === 'Q' ? .5 : k === 'F' ? .25 : 0), 0);

  // The page: by score, but each pick pays for being like the ones above it (MMR, λ .12 Home / .07 Up next), at most 2
  // from one channel in the first 12 (Home) / 8 (Up next), and on Home one "something new" pick around place 6 (a
  // reasonably good card from a channel you don't know, the same one for the same seed). Nothing is dropped: the
  // whole list comes back, reordered.
  // SEEN_ON_REFRESH (2.17): on a refresh, each time a card was really seen in the last day (ctx.exposed: id -> [times,
  // last], from local.js) costs it .15, at most .45, on top of the research's E; SHOWN_PENALTY still applies to the last
  // top eight. The research's own rule: "manual refresh varies the session seed once and penalises only actual prior
  // exposures". Without it a refresh only re-sorted the cards you had just looked at.
  const SHOWN_PENALTY = .3, SHUFFLE = .08, SEEN_ON_REFRESH = .15, SEEN_ON_REFRESH_MAX = .45;
  function rank(surface, videos, ctx) {
    const list = (videos || []).filter(v => v && v.id);
    if (list.length < 2 || !ctx || !ctx.profile) return list;
    const home = surface === 'home', capWindow = home ? 12 : 8, lambda = home ? .12 : .07;
    const aff = standing(ctx.profile, ctx.now);
    const seenIds = new Set();
    // Home, refreshed: what topped the last feed (ctx.shown) steps back, and a small shuffle (ctx.seed changes with each
    // refresh) lets close cards trade places, so the top isn't the same few videos every time. Clearly better ones stay up.
    const shown = home && ctx.shown instanceof Set ? ctx.shown : null;
    const exposed = home && ctx.shuffle && ctx.exposed && typeof ctx.exposed === 'object' ? ctx.exposed : null;
    const refreshCost = id => { const e = exposed && exposed[id]; return e && ctx.now - e[1] < DAY ? Math.min(SEEN_ON_REFRESH_MAX, SEEN_ON_REFRESH * e[0]) : 0; };
    const jitter = id => { let h = 2166136261 ^ (ctx.seed | 0); for (let k = 0; k < id.length; k++) h = Math.imul(h ^ id.charCodeAt(k), 16777619); return ((h >>> 0) % 1000) / 1000 - .5; };
    const pool = list.filter(v => !seenIds.has(v.id) && seenIds.add(v.id)).map((v, i) => {
      const x = features(surface, v, i, ctx, aff);
      const s = score(surface, x.f) - (shown && shown.has(v.id) ? SHOWN_PENALTY : 0) - refreshCost(v.id) + (home && ctx.shuffle ? SHUFFLE * jitter(v.id) : 0);
      return { v, i, s, f: x.f, words: x.words, c: x.c };
    });
    const out = [], creators = new Map();
    const top = pool.reduce((m, x) => Math.max(m, x.s), -1);
    let discovered = false;
    for (const x of pool) x.sim = 0;   // closest likeness to anything picked so far (kept up to date: O(n²), not O(n³))
    while (pool.length) {
      const capped = x => x.c && out.length < capWindow && (creators.get(x.c) || 0) >= 2;
      const utility = x => x.s - lambda * x.sim;
      let options = pool.filter(x => !capped(x));
      if (!options.length) options = pool;   // only one channel left: the cap gives way
      let best = options[0], bu = utility(best);
      for (const x of options) { const u = utility(x); if (u > bu || (u === bu && x.i < best.i)) { best = x; bu = u; } }
      if (home && !discovered && out.length === 5) {
        discovered = true;
        const fresh = options.filter(x => x.f.C === 0 && x.f.D < .15 && x.f.E === 0 && x.s >= top * .6).slice(0, 4);
        if (fresh.length) best = fresh[((ctx.seed | 0) % fresh.length + fresh.length) % fresh.length];
      }
      pool.splice(pool.indexOf(best), 1);
      out.push(best.v);
      for (const x of pool) x.sim = Math.max(x.sim, overlap(x.words, best.words));
      if (best.c) creators.set(best.c, (creators.get(best.c) || 0) + 1);
    }
    return out;
  }

  // May the first Up next card start by itself when a video ends? Not live, not disliked, not finished lately, and not
  // a long run in a row (AUTOPLAY_RUN) without you touching anything.
  // 2.41: autoplay keeps going like YouTube's for a long run (it stopped after 3 in a row, which read as autoplay not
  // working); after this many videos nobody chose, it waits for you
  const AUTOPLAY_RUN = 12;
  function mayAutoplay(v, ctx, inARow) {
    if (!v || !v.id || v.live || v.short || v.members || v.soon || inARow >= AUTOPLAY_RUN) return false;   // 3.19: never a video that can't be watched (members only, not out yet)
    if (ctx.profile.disliked.includes(v.id) || quitTwice(ctx.profile, creatorOf(v), ctx.now)) return false;
    const done = ctx.finished && ctx.finished.get(v.id);
    return !(done && ctx.now - done < FINISHED_TTL);
  }

  const out = { newProfile, observe, sawCard, dislike, quit, rank, mayAutoplay, topics, interests: standing, _test: { score, features, standing, WEIGHTS, ageDays, localDay, SEEN_ON_REFRESH } };
  if (typeof module === 'object' && module.exports) module.exports = out; else root.OrbitTaste = out;
})(typeof window !== 'undefined' ? window : globalThis);
