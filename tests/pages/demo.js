'use strict';
// Tests only: stands in for the iPhone app around the page (sound, library). Made-up songs and playlists; the covers are drawn by lib.js.
(() => {
  try { localStorage.getItem('x'); } catch { const m = {}; Object.defineProperty(window, 'localStorage', { value: { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } } }); }
  const base = new URL('img/', document.baseURI).href;
  const S = [["Paper Lanterns", "Ola Finch", "Harbour"], ["Midnight Tram", "The Low Tide", "After Rain"], ["Runners (feat. Kit Vale)", "Nadir West", "Gold Static"], ["Louder", "Nadir West", "First Term"], ["The More I Walk the Further", "Tame Harbour", "Drift"], ["Order", "Grey Division", "Known Places"], ["TREMOR", "Theo, The Maker", "ATLAS"], ["Get Going (feat. Ada Lorne & Miles Reed)", "Robot Garden", "Memory Bank"], ["Odd Birds / Staircase", "Radio Hill", "In Colour"], ["PLAIN.", "Kes Lamont", "YES."], ["Daydreams", "Silverwood Mac", "Whispers"], ["Should I Call?", "Polar Apes", "PM"], ["180", "Cleo xo", "LOUD"], ["SLOW MODE", "Tavi Scott", "WORLDWIDE"], ["While the Kettle Softly Sings", "The Ladybirds", "The Ladybirds (The Blue Album)"], ["Something Else Counts", "Ironclad", "Ironclad"], ["FISH OF A SCALE", "Bea Irish", "SOFT AND HARD"], ["カタカナ", "ヨルノネ", "カタカナ"], ["Evergreen", "Adult Bambino", "\"Get Up, Friend!\""], ["Mother Open the Window Pt. 1", "Nadir West", "The Life of Ivo"], ["Amber Light", "Lor", "Comedy"], ["Feel Fine Ltd.", "Gorse", "Angel Nights"], ["Copperhead", "Queen Lizard & The Wizard Gizzard", "Tiny Banana"], ["Shine Off You Quiet Diamond (Pts. 1-5)", "Pale Floyd", "Wish It Were Here"]];
  const names = [...new Set(S.map(s => s[1]))], aid = n => 'UCdemo' + String(names.indexOf(n)).padStart(4, '0');
  const T = S.map(([title, a, al], i) => ({ id: 'demo' + String(i).padStart(7, '0'), title, artists: [{ name: a, id: aid(a) }], album: al, albumId: 'MPREdemo' + i, duration: 164 + (i * 37) % 120, explicit: false, art: base + 'r' + i + '.jpg', kind: 'official', source: 'ytmusic' }));
  const pick = (...n) => n.map(i => T[i]), now = Date.now(), H = 36e5;
  const order = [1, 12, 0, 18, 9, 6, 21, 4, 2, 7, 13, 3, 10, 16, 22, 8, 11, 5, 19, 14, 20, 15, 17, 23];
  const history = []; let id = 100;
  for (let r = 20; r >= 0; r--) [...order].reverse().forEach((n, k) => { if (r && (n * 7 + r * 5) % (3 + (r * 7) % 4) > 1) return; history.push({ id: id++, t: T[n], at: now - r * 23 * H - (24 - k) * .22 * H, startup: 420, listened: 15e4, device: 'iphone' }); });
  const mix = (n, list) => ({ id: 'mix:' + n, title: list[0].artists[0].name + ' mix', subtitle: 'Made for you', art: list[0].art, tracks: list });
  const alb = (i, y = 2026) => ({ id: T[i].albumId, title: T[i].album, subtitle: T[i].artists[0].name, art: T[i].art });
  const story = (title, source, image) => ({ title, source, image: image == null ? '' : base + 'n' + image + '.jpg', link: 'https://example.com/', at: now });
  const feed = { generatedAt: now, taste: names.slice(0, 5), shelves: [
    { id: 'mixes', kind: 'mixes', title: 'Made for you', items: [mix(1, pick(19, 1, 5, 21, 16, 3, 14, 10)), mix(7, pick(12, 9, 18, 8, 2, 22)), mix(5, pick(6, 13, 20, 0, 11, 4))] },
    { id: 'discover', kind: 'tracks', title: 'New to you', items: pick(23, 17, 15, 20, 5, 10, 14, 8, 16, 11) },
    { id: 'newFromArtists', kind: 'albums', title: 'New from artists you listen to', items: [18, 21, 22, 19, 13, 4, 2, 7].map(i => alb(i)) },
    { id: 'newsMine', kind: 'news', title: 'In the news: your artists', items: [story('Sample headline about one of your artists, long enough to run over two lines', 'Sample news', 0), story('Second sample headline, a little shorter', 'Sample news', 1)] },
    { id: 'trending', kind: 'tracks', title: 'Trending in Australia', items: pick(9, 21, 3, 12, 7, 19, 0, 14, 4, 22, 16, 13) },
    { id: 'charts', kind: 'playlists', title: 'Charts', items: [['Top 100 Songs Australia', 10], ['Daily Top Songs', 19], ['Trending 20', 8], ['Top 100 Songs Global', 17]].map(([t, i], k) => ({ id: 'PLdemo' + k, title: t, art: T[i].art })) },
    { id: 'because', kind: 'tracks', title: 'Because you played Midnight Tram', items: pick(5, 21, 13, 18, 16, 10, 23, 11, 6, 14) },
    { id: 'news', kind: 'news', title: 'Music news', items: [story('The all-ages venue is coming back, one community hall at a time', 'Sample news', 2), story('Why the four-minute song refuses to die', 'Sample news', 3), story('Sample headline with no picture', 'Sample news'), story('Inside the pressing plant running three shifts a day', 'Sample news')] },
  ] };
  const pl = (i, name, tr, cover) => ({ id: i, name, tracks: tr, cover: cover || null, at: now, updated: now });
  window.demo = { T, pick, feed, names, aid, alb };
  const library = { v: 1, likes: [12, 1, 0, 18, 9, 21, 4, 6, 2, 13, 3, 7, 16, 11].map((n, k) => ({ t: T[n], at: now - k * H * 9 })), history, searches: ['midnight tram', 'radio hill', 'loud'], searchFx: { picks: {}, wrong: {} }, nextId: 9000, pc: null, base: null,
    playlists: [pl(1, 'Late drive', pick(21, 1, 18, 6, 19, 16, 11, 5, 13)), pl(2, 'Library, headphones on', pick(6, 20, 4, 11, 0, 2)), pl(3, 'Gym', pick(9, 3, 14, 12, 10, 19, 16)), pl(4, 'Sunday reset', pick(22, 8, 0, 7, 13)), pl(5, 'Loud ones', pick(3, 14, 23, 16)), pl(6, 'Road trip', pick(7, 17, 22, 15))],
    cache: { homeFeed: { data: feed, at: now } } };
  library.likes.length; try { localStorage.setItem('orbitLibrary', JSON.stringify(library)); localStorage.removeItem('orbit.route.v1'); } catch { /* the app starts empty */ }
  // the phone's sound, played in silence: a clock that behaves like an <audio>
  window.Audio = class { constructor() { this._t = 0; this._on = false; this.paused = true; this.src = ''; this.duration = 200; setInterval(() => { if (this.paused) return; this._t += .25; if (this._t >= this.duration) { this.paused = true; this.onended && this.onended(); } else this.ontimeupdate && this.ontimeupdate(); }, 250); }
    get currentTime() { return this._t; } set currentTime(v) { this._t = +v || 0; this.ontimeupdate && this.ontimeupdate(); }
    async play() { const t = window.demo.T.find(x => x.id === this.src) || (window.demoNow && window.demoNow()); this.duration = (t && t.duration) || 200; if (this.src !== this._was) { this._was = this.src; this._t = 0; } this.paused = false; this.onplaying && this.onplaying(); }
    pause() { if (this.paused) return; this.paused = true; this.onpause && this.onpause(); } };
  // no network in the tests: every request is refused at once, except files of the page itself
  const f0 = window.fetch.bind(window);
  window.fetch = (u, o) => { const m = /net\?r=(.+)/.exec(String(u)); if (m) { try { const x = JSON.parse(decodeURIComponent(m[1])).url; if (x.startsWith(base)) return f0(x); } catch { /* not a cover */ } } return /(^|\/)net\?r=|^orbit:/.test(String(u)) ? Promise.resolve(new Response('offline test', { status: 599 })) : f0(u, o); };
})();
