// Made-up answers for Signal's pages, so every page can be opened and timed without YouTube. Runs inside the page, before
// Signal's own scripts. window.NET is how long each answer takes (ms).
(() => {
  window.sent = []; window.round = 0; window.NET = 350; window.SIGNED = true; window.asked = [];
  window.webkit = { messageHandlers: { orbit: { postMessage: m => window.sent.push(m) } } };
  window.APP_INFO = { version: 'test', build: '0', youtube: '0' };
  const id = (p, i) => (p + 'xxxxxxxxxxx').slice(0, 7) + String(i).padStart(4, '0');
  const pic = v => `https://i.ytimg.com/vi/${v}/hqdefault.jpg`;
  const video = (p, i) => ({ id: id(p, i), title: `${p} video ${i} with a title that runs on to a second line like most do`, channel: `Channel ${i % 7}`, channelId: `UC${String(i % 7).padStart(22, '0')}`,
    channelArt: pic(`av${i % 7}`), art: pic(id(p, i)), duration: 60 + i * 37, views: `${i + 1}K views`, ago: `${i % 9 + 1} days ago` });
  const videos = (p, n) => Array.from({ length: n }, (_, i) => video(p, i));
  const subs = Array.from({ length: 24 }, (_, i) => ({ id: `UC${String(i).padStart(22, '0')}`, name: `Channel ${i}`, art: pic(`av${i}`), handle: `@channel${i}`, subs: `${i + 1}K subscribers` }));
  const home = () => ({ generatedAt: Date.now(), forYou: videos(`R${window.round}`, 36), latest: videos('Lat', 24), shorts: videos('Sho', 12), resume: [], subs, more: 'm1' });
  const comments = (p, n) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, author: `@person${i}`, art: pic(`p${i}`), body: `Comment ${i} on this, at 1:2${i % 10}, with a second sentence so it wraps.`, ago: '2 days ago', likes: String(i * 3), replies: i % 3 ? 0 : 4, repliesToken: 'r', replyParams: 'x', act: { like: 'a', unlike: 'b', dislike: 'c', undislike: 'd' } }));
  let page = 0;
  const chat = n => { page++; return Array.from({ length: n }, (_, i) => ({ id: `m${page}-${i}`, authorId: `a${i}`, author: `Person ${i}`, text: `Message ${i} of page ${page}`, art: null, role: i === 2 ? 'mod' : '', ...(i === 4 ? { parts: ['With ', { e: ':wave:', src: pic('emoji') }, ' in it'] } : {}) })); };
  const answers = {
    vHomeRefresh: () => { window.round++; return home(); },
    vHomeMore: () => ({ videos: videos(`Mo${++page}`, 20), more: `m${page + 1}` }),
    vHomeExtras: () => null,
    vWatch: v => ({ id: v, title: 'The title of this video', channel: 'Channel 3', channelId: subs[3].id, channelArt: subs[3].art, handle: '@channel3', subs: '4K', likes: '1.2K', views: '12K views', ago: '3 days ago', commentsCount: '240',
      subscribed: false, description: 'A long description. '.repeat(60), related: videos('Rel', 20), relatedMore: 'rm', chapters: [{ title: 'Start', start: 0, time: '0:00' }], likeStatus: 'INDIFFERENT', ...(String(v).startsWith('Liv') ? { live: true, liveChat: 'chat-token-1' } : {}) }),
    vRelated: () => ({ videos: videos(`Rm${++page}`, 20), more: null }),
    vComments: (v, t) => ({ count: '240 Comments', comments: comments(`${t || 'c'}${++page}-`, 20), more: 'next', sorts: { Top: 't', Newest: 'n' }, createParams: 'cp' }),
    vVotes: () => ({ likes: 1200, dislikes: 14 }), vSegments: () => [],
    vChannel: c => ({ id: c, name: 'Channel 3', handle: '@channel3', subs: '4K subscribers', count: '300 videos', art: subs[3].art, banner: pic('banner'), about: 'About this channel', links: [], videos: videos('Chv', 30), more: 'c', sorts: { Popular: 'p', Oldest: 'o' },
      sorts: { Latest: 'l', Popular: 'p', Oldest: 'o', 'Members only': 'm', Public: 'u' },
      tabs: ['Home', 'Videos', 'Shorts', 'Live', 'Shows', 'Playlists', 'Posts'].map(title => ({ title, params: title })) }),
    vChannelTab: (c, p) => ({ shelves: [1, 2, 3].map(n => ({ title: `Shelf ${n}`, videos: videos(`Sf${n}`, 12), channels: [] })), shortShelves: [], shorts: videos('Chs', 30), videos: videos('Chl', 30), sorts: {}, more: null }),
    vChannelSorted: (c, t) => ({ videos: videos(`So${t}`, 30), more: 'c' }),
    vChannelPlaylists: () => Array.from({ length: 12 }, (_, i) => ({ id: `PL${i}`, title: `Playlist ${i}`, art: pic(`pl${i}`), count: '12 videos' })), vChannelPosts: () => [],
    vSearch: q => ({ videos: videos('Res', 24), shorts: videos('Rss', 10), channels: [subs[1]], playlists: [], watched: [], more: 's' }), vSearchMore: () => ({ videos: videos(`Rs${++page}`, 20), more: 's' }),
    vSearchPanel: q => ({ past: Array.from({ length: 8 }, (_, i) => ({ q: `past search ${i}` })), suggestions: q ? Array.from({ length: 10 }, (_, i) => ({ q: `${q} idea ${i}` })) : [] }),
    vHistory: () => videos('His', 200).map((v, i) => ({ ...v, pos: 30, dur: v.duration, at: Date.now() - i * 36e5 })), vSaved: () => videos('Sav', 60), subs: () => subs,
    vAccount: () => (window.SIGNED ? { name: 'Tester' } : null), vProfileAccount: () => (window.SIGNED ? { name: 'Tester' } : null), vActionAccount: () => (window.SIGNED ? { name: 'Tester' } : null),
    vTasteTopic: n => [1, 2, 3, 4].map(s => ({ title: `${n} ${s}`, videos: videos(`T${n.slice(0, 2)}${s}`, 14) })), vDestination: () => ({ shelves: [{ title: 'More', videos: videos('Des', 14) }] }),
    vSubDots: () => [subs[1].id, subs[4].id], vSignedPage: p => ({ videos: videos('Sig', 40) }), vPlaylist: () => ({ title: 'A playlist', videos: videos('Pls', 60) }),
    vShorts: () => ({ shorts: videos(`Sh${++page}`, 12), more: 'x' }), vRate: () => null, vCommentAction: () => null, subscribe: () => null, unsubscribe: () => null, vAllowedRecommendations: l => l,
    vHomeCached: () => null, vResume: () => ({}), vLiveChat: () => ({ messages: chat(12), waitMs: 6000, more: 'chatchatchat', removed: page > 3 ? [`m${page - 3}-0`] : [], removedBy: [], pinned: { id: 'pin', author: 'Channel 3', text: 'Welcome to the stream' } }),
    vChannelShows: () => [1, 2].map(n => ({ id: `PLshow0000${n}`, params: 'p', title: `Show ${n}`, art: pic(`show${n}`), count: '28 episodes', by: 'Channel 3' })),
    vShow: (s, p) => ({ id: s, title: 'Show 1', about: 'What this show is about. '.repeat(12), stats: '2 seasons', art: pic('show1'), start: { id: id('Ep1', 0), tag: 'S1:E1', title: 'First', length: '46 minutes' },
      seasons: [{ title: 'Season 1', on: p !== 'p2', params: 'p1' }, { title: 'Season 2', on: p === 'p2', params: 'p2' }], episodes: videos(p === 'p2' ? 'Ep2' : 'Ep1', 40).map((v, i) => ({ ...v, channel: '', views: '', ago: '', n: i + 1 })), more: null }),
    vMembersKnown: () => window.MEMBERS || [], vMembersLearn: l => { window.learned = [...(window.learned || []), ...l]; return true; }, vMembersCheck: l => { window.checked = l; return { members: l.filter(v => (window.DOUBT || []).includes(v.id)).map(v => v.id), clear: [] }; }, vMayAutoplay: () => true, vNotInterested: () => null,
  };
  const quick = new Set(['vSaved', 'subs', 'vHomeCached', 'vResume', 'vSubDots', 'vAccount', 'vAllowedRecommendations', 'vMayAutoplay']);   // answered from the phone itself
  const kept = new Map(), keeps = new Set(['vChannelSorted', 'vChannelTab', 'vChannelPlaylists', 'vComments']);   // the real ones are kept a while too: asked once
  let local;
  Object.defineProperty(window, 'orbitLocal', { configurable: true, get: () => local, set: v => {
    const old = v.call;
    v.call = (name, args) => {
      const a = answers[name];
      if (!a) return old.call(v, name, args);
      const key = keeps.has(name) && JSON.stringify([name, args]);
      if (key && kept.has(key)) return kept.get(key);
      window.asked.push(name);
      const answer = new Promise(r => setTimeout(() => r(a(...(args || []))), quick.has(name) ? 2 : window.NET));
      if (key) kept.set(key, answer);
      return answer;
    };
    local = v;
  } });
})();
