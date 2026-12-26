// How Experimental's pages behave under a finger, with made-up answers (made-up.js): node experimental/tests/smooth.js [folder for pictures]
// What only the app itself does (the video, haptics you feel) is checked by the messages it is sent.
const { chromium } = require('playwright'), { execFileSync } = require('child_process');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const web = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'exp-')), 'web'), shots = process.argv[2];
execFileSync('node', [path.join(__dirname, '../web/build.js'), web]);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => {
  const f = path.join(web, path.basename(q.url.split('?')[0]) || 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f));
});
let failed = 0;
const check = (what, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(more)}`}`); if (!ok) failed++; };

// ---- reading YouTube's answers, on made-up ones of the shapes it really sends
const yt = require('../../Signal/Web/yt.js')._test;
const go = token => ({ innertubeCommand: { commandExecutorCommand: { commands: [{ continuationCommand: { token } }] } } });
const row = (t, on) => ({ listItemViewModel: { title: { content: t }, isSelected: on, rendererContext: { commandContext: { onTap: go(`token-${t}`) } } } });
const chip = (text, token) => ({ chipViewModel: { text, tapCommand: { innertubeCommand: { continuationCommand: { token } } } } });
const folded = yt.sortsIn({ chips: [{ chipViewModel: { text: 'Latest', displayType: 'CHIP_VIEW_MODEL_DISPLAY_TYPE_DROP_DOWN', tapCommand: { innertubeCommand: { showSheetCommand: { panelLoadingStrategy: { inlineContent: { sheetViewModel: { content: { listViewModel: { listItems: [row('Latest', true), row('Popular'), row('Oldest')] } } } } } } } } } },
  chip('Members only', 'token-members'), chip('Public', 'token-public')] });
check('sorts folded into one chip are all found, each with its own token', folded.Latest === 'token-Latest' && folded.Popular === 'token-Popular' && folded.Oldest === 'token-Oldest' && folded['Members only'] === 'token-members' && folded.Public === 'token-public', folded);
const plain = yt.sortsIn({ chips: ['Latest', 'Popular', 'Oldest'].map(t => chip(t, `token-${t}`)) });
check('sorts as three chips are still found', Object.keys(plain).join() === 'Latest,Popular,Oldest', plain);
const show = yt.showPage('PLaaaaaaaaaaaa', { menu: { sortFilterSubMenuRenderer: { subMenuItems: [{ title: 'Season 1', selected: true, navigationEndpoint: { browseEndpoint: { params: 'aaaa' } } }, { title: 'Season 2', navigationEndpoint: { browseEndpoint: { params: 'bbbb' } } }] } },
  side: { playlistSidebarPrimaryInfoRenderer: { title: { simpleText: 'A show' }, stats: [{ simpleText: '2 seasons' }], description: { simpleText: 'About it' } } },
  list: [{ playlistVideoRenderer: { videoId: 'aaaaaaaaaa1', title: { runs: [{ text: 'One' }] }, index: { simpleText: '1' }, lengthText: { simpleText: '46:15' }, navigationEndpoint: { watchEndpoint: { videoId: 'aaaaaaaaaa1' } } } },
    { playlistVideoRenderer: { videoId: 'aaaaaaaaaa2', title: { runs: [{ text: 'Two' }] }, index: { simpleText: '2' }, lengthText: { simpleText: '0:30' }, navigationEndpoint: { reelWatchEndpoint: { videoId: 'aaaaaaaaaa2' } } } }] });
check('a show has its seasons and every episode, upright ones too', show.title === 'A show' && show.seasons.length === 2 && show.seasons[0].on && show.episodes.map(e => e.n).join() === '1,2' && show.episodes[0].duration === 2775, show);
const chat = yt.liveChatOf({ continuationContents: { liveChatContinuation: { continuations: [{ invalidationContinuationData: { continuation: 'next-token-1', timeoutMs: 10000 } }], actions: [
  { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'one', authorName: { simpleText: 'A' }, message: { runs: [{ text: 'Hi ' }, { emoji: { isCustomEmoji: true, shortcuts: [':wave:'], image: { thumbnails: [{ url: 'https://yt3.ggpht.com/x' }] } } }] } } } } },
  { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'two', authorName: { simpleText: 'B' }, message: { runs: [{ text: 'Bad' }] } } } } }, { removeChatItemAction: { targetItemId: 'two' } }] } } });
check("chat: a channel's own emoji are pictures, removed messages are gone", chat.messages.length === 1 && chat.messages[0].parts[1].src === 'https://yt3.ggpht.com/x' && chat.removed[0] === 'two', chat);

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const grey = fs.existsSync(process.env.PICTURE || '') ? fs.readFileSync(process.env.PICTURE) : null;
  await page.route(/ytimg\.com|ggpht/, r => (grey ? r.fulfill({ body: grey, contentType: 'image/jpeg' }) : r.abort()));
  await page.addInitScript({ path: path.join(__dirname, 'made-up.js') });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  const wait = ms => page.waitForTimeout(ms), run = (f, a) => page.evaluate(f, a);
  const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${n}.png`) }); } };
  await page.waitForSelector('#vsplash', { state: 'detached', timeout: 9000 }); await page.waitForSelector('.vcard'); await wait(500);
  await run(() => { window.NET = 40; });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipe = async (to, lift = true, hold = 0) => { await touch('touchStart', 6, 400); for (let x = 20; x <= to; x += 14) { await touch('touchMove', x, 402); await wait(8); } await wait(hold); if (lift) await touch('touchEnd'); };
  const depth = () => run(() => stacks[tab].length), topY = () => run(() => stacks[tab][stacks[tab].length - 1].el.scrollTop);
  const felt = () => run(() => { const l = window.sent.filter(m => m.cmd === 'haptic').map(m => m.style); window.sent = window.sent.filter(m => m.cmd !== 'haptic'); return l; });
  const tap = async sel => { await page.locator(`.screen:not([hidden]) ${sel}`).first().click(); };

  // pages connect: the picture you tapped travels along and back, and nothing is left behind, however fast you are
  const left = () => run(() => document.querySelectorAll('.flight, .under-enter, .over-enter, [data-departing], .vav[style*="opacity: 0"], .screen:not([hidden]) ~ .leaving').length);
  await tap('.vcard [data-go="vchannel"]'); await wait(90);
  check('the picture you tapped is on its way to the new page', await run(() => document.querySelectorAll('.flight').length === 1)); await wait(600);
  check('it has landed', await left() === 0 && await depth() === 2);
  await run(() => back(true)); await wait(60);
  check('and it goes back into its row', await run(() => document.querySelectorAll('.flight').length === 1)); await wait(500);
  check('home again', await left() === 0 && await depth() === 1);
  await run(() => { document.querySelector('.vcard [data-go="vchannel"]').click(); back(true); document.querySelectorAll('.vcard [data-go="vchannel"]')[1].click(); switchTab('vyou'); switchTab('video'); back(true); }); await wait(900);
  check('all of that at once leaves nothing behind', await left() === 0 && await depth() === 1 && await run(() => { const s = stacks.video[0].el; return !s.hidden && getComputedStyle(s).opacity === '1' && getComputedStyle(s).transform === 'none'; }), await left());

  // back, under the finger
  await run(() => go('vsettings')); await wait(400);
  await swipe(160, false, 100);
  const mid = await run(() => { const s = stacks[tab], t = s[s.length - 1].el; return { x: new DOMMatrix(getComputedStyle(t).transform).m41, under: !s[s.length - 2].el.hidden }; });
  check('back: the page follows the finger with the one before under it', mid.x > 100 && mid.under, mid); await shot('back-halfway');
  await touch('touchMove', 40, 402); await wait(120); await touch('touchEnd'); await wait(500);
  check('back, let go early: the page stays', await depth() === 2 && await run(() => stacks[tab][0].el.hidden && !stacks[tab][1].el.style.transform));
  await felt(); await swipe(300); await wait(600);
  check('back, all the way: one page back, felt once', await depth() === 1 && (await felt()).join() === 'light');
  await run(() => openSearch('')); await wait(300); await swipe(200); await wait(400);
  check('back on the search page closes only that', await run(() => document.querySelector('#vsearchpage').hidden) && await depth() === 1);

  // topics keep their place
  await run(() => { document.querySelector('.vhome-screen').scrollTop = 1200; }); await wait(300);
  await run(() => { window.card = document.querySelectorAll('.vhome-screen .vcard')[3]; document.querySelector('[data-vfilter="Subs"]').click(); }); await wait(300);
  check('another topic starts at its top', await topY() === 0);
  await run(() => document.querySelector('[data-vfilter="Home"]').click()); await wait(100);
  check('back to Home: same cards, same place, at once', await topY() === 1200 && await run(() => document.querySelectorAll('.vhome-screen .vcard')[3] === window.card), await topY());
  await run(() => document.querySelector('[data-vfilter="Home"]').click()); await wait(900);
  check('tapping the topic you are on goes to its top', await topY() === 0);

  // a refresh keeps the cards that didn't change
  await run(() => { window.round--; window.card = document.querySelectorAll('.vhome-screen .vcard')[1]; document.querySelector('.vhome-screen').scrollTop = 0; }); await wait(100);
  await touch('touchStart', 200, 250); for (let y = 270; y <= 480; y += 15) { await touch('touchMove', 200, y); await wait(12); } await touch('touchEnd'); await wait(2000);
  check('a refresh with the same videos keeps the same cards', await run(() => window.card.isConnected));
  await run(() => { document.querySelector('.vhome-screen').scrollTop = 0; }); await wait(300);

  // opening a video
  await felt(); await run(() => { window.sent = []; window.NET = 1500; });
  await page.locator('.vhome-screen .vcard .vthumb').first().click();
  const opened = await run(() => ({ prep: window.sent.find(m => m.cmd === 'videoPreparing'), play: document.querySelectorAll('.vplay').length, poster: document.querySelector('.wposter').querySelectorAll('img').length, under: getComputedStyle(stacks.video[0].el).display }));
  check('opening: the app gets the place of the picture you tapped', opened.prep && opened.prep.from && opened.prep.from.w > 300 && opened.prep.from.h > 150, opened.prep);
  check('opening: no yellow play circle and no second picture, ever', !opened.play && !opened.poster, opened);
  check('opening: Home stays in sight under it while it arrives', opened.under === 'block', opened.under);
  await wait(60); await shot('video-opening'); await wait(500);
  check('opened: Home is out of the way', await run(() => getComputedStyle(stacks.video[0].el).display) === 'none');

  // while its details are on their way: whose video it is and the page's own shape, never an empty page
  await shot('video-waiting');
  await run(() => { window.under = (s, sel) => { const r = s.querySelector(sel)?.getBoundingClientRect(); return r && [r.top - s.querySelector('.whead').getBoundingClientRect().bottom, r.height]; }; });
  const early = await run(() => { const s = document.querySelector('.screen:not([hidden])'), sk = s.querySelector('.sk-watch'); return { face: !!s.querySelector('.sk-watch .wrow-ch img'), icons: s.querySelectorAll('.wsoon svg').length, seen: sk && +getComputedStyle(sk).opacity, row: under(s, '.sk-wrow') }; });
  check('opening: the channel and the buttons are there before the answer is', early.face && early.icons === 5 && early.seen === 1, early);
  await run(() => { window.NET = 40; }); await wait(1200); await shot('video');
  const late = await run(() => under(document.querySelector('.screen:not([hidden])'), '.wrow'));
  check('and nothing jumps when it comes', late.every((n, i) => Math.abs(n - early.row[i]) < 1.5), [early.row, late]);

  // the box takes the video's shape and the page follows it
  const box = async (shape, open) => { await run(s => signalShape({ id: VS.v.id, shape: s }), shape); if (open) await run(() => openPanel('Comments', 'x')); await wait(500);
    const r = await run(() => ({ slot: document.querySelector('#vwatch-slot').getBoundingClientRect().height, poster: document.querySelector('.screen:not([hidden]) .wposter').getBoundingClientRect().height, gap: document.querySelector('.screen:not([hidden]) .whead').getBoundingClientRect().top - document.querySelector('#vwatch-slot').getBoundingClientRect().bottom, panel: document.querySelector('#vpanel.open')?.getBoundingClientRect().top, told: window.sent.filter(m => m.cmd === 'videoLayout').pop() }));
    if (open) { await run(() => closePanel()); await wait(400); } return r; };
  const near = (a, b) => Math.abs(a - b) < 1.5;
  for (const [name, shape, height] of [['4:3', 4 / 3, 292.5], ['square', 1, 390], ['upright, 4:5 at most', 9 / 16, 487.5], ['very wide, 16:9 at least', 2.4, 219.4]]) {
    const r = await box(shape); await shot(`shape-${name.slice(0, 3).replace(':', '')}`);
    check(`a video that is ${name}: its box, the page under it, and the app told`, near(r.slot, height) && near(r.poster, height) && near(r.told.h, height) && r.gap >= 0 && r.gap < 30, r);
  }
  const read = await box(9 / 16, true);
  check('with the comments open an upright one leaves room to read', near(read.slot, 292.5) && near(read.panel, 292.5), read);
  await box(16 / 9);

  // like and comments answer the tap, whatever the network does
  await run(() => { window.NET = 1500; }); await felt();
  await tap('.wicons [data-vaction="like"]');
  check('like: filled with the tap', await run(() => document.querySelector('.wicons [data-vaction="like"]').classList.contains('on')));
  await tap('.wcomments-card'); await wait(20);
  check('comments: the panel opens with the tap', await run(() => document.querySelector('#vpanel').classList.contains('open')));
  await run(() => { window.NET = 40; }); await wait(1700);
  check('like: felt', (await felt()).includes('medium'));
  await run(() => { window.NET = 300; });
  const comments = await run(() => new Promise(done => { const l = document.querySelector('.vc-list'), b = document.querySelector('[data-csort="Newest"]'), was = l.querySelector('.vc').dataset.cid; b.click();
    requestAnimationFrame(() => { const now = { on: b.classList.contains('on'), stays: l.querySelector('.vc')?.dataset.cid === was }; setTimeout(() => done({ ...now, dim: l.classList.contains('waiting') }), 150); }); }));
  await wait(500);
  check('comments in another order: the button at once, the old ones stay until the new ones are in', comments.on && comments.stays && comments.dim && await run(() => document.querySelector('.vc-list .vc').dataset.cid.startsWith('n') && !document.querySelector('.vc-list').classList.contains('waiting')), comments);
  await run(() => { document.querySelector('[data-csort="Top"]').click(); document.querySelector('[data-csort="Newest"]').click(); }); await wait(500);
  check('quick taps between orders: the last one counts', await run(() => document.querySelector('.vc-list .vc').dataset.cid.startsWith('n') && document.querySelectorAll('.vc-list .vc').length === 20 && document.querySelectorAll('[data-csort].on').length === 1));
  await run(() => { window.NET = 40; });
  await swipe(200); await wait(400);
  check('back with the comments open closes only them', await run(() => document.querySelector('#vpanel').hidden && !!document.querySelector('.screen:not([hidden]) .watch')));

  // signed out: the like goes back and says why
  await run(() => { window.SIGNED = false; }); await tap('.wicons [data-vaction="dislike"]'); await wait(300);
  check('signed out: the dislike goes back and asks to sign in', await run(() => !document.querySelector('.wicons [data-vaction="dislike"]').classList.contains('on') && !document.querySelector('#sheet').hidden));
  await run(() => { window.SIGNED = true; document.querySelector('#sheet').click(); }); await wait(500);

  // the next video changes in place
  await run(() => playNextVideo()); await wait(30);
  check('the next video changes in place, nothing slides', await run(() => { const e = document.querySelector('.screen:not([hidden])'); return e.classList.contains('entered') && getComputedStyle(e).transform === 'none' && document.querySelectorAll('.watch').length === 1; }));
  await wait(400);

  // members only: never by itself
  const next = await run(async () => {
    const v = (id, more) => ({ id, title: id, channel: 'C', channelId: 'UC0000000000000000000000', art: null, duration: 100, views: '1K views', ago: '1 day ago', ...more });
    window.MEMBERS = []; markMembers(['knownmember']);
    VS.queue = []; VS.autoNext = null;
    VS.related = [v('membersonly', { members: true }), v('knownmember'), v('nocountseen', { views: '' }), v('ordinaryone')];
    await playNextVideo(true); const first = VS.v.id;
    VS.queue = [v('membersonly', { members: true }), v('nocountseen', { views: '' }), v('ordinarytwo'), v('ordinary003')];
    await playNextVideo(true); const second = VS.v.id, left = VS.queue.map(x => x.id);
    await playVideo(v('membersonly', { members: true }), { auto: true, replace: true });
    return { first, second, left, third: VS.v.id };
  });
  check('autoplay steps over every members-only video, in Up next and in a queue', next.first === 'ordinaryone' && next.second === 'ordinarytwo' && next.left.join() === 'ordinary003' && next.third === 'ordinarytwo', next);
  const adopted = await run(async () => { VS.related = [{ id: 'ordinary004', title: 'x', views: '1 view', duration: 9 }]; VS.queue = []; const g = signalAdopt({ id: 'knownmember', title: 'x' }); await new Promise(r => setTimeout(r, 300)); return { g, now: VS.v.id }; });
  check("YouTube's app going to one by itself is not followed", adopted.g === 0 && adopted.now === 'ordinary004', adopted);
  await run(() => { window.orbitVideo({ event: 'minimise' }); }); await wait(300);
  const marked = await run(async () => {
    window.DOUBT = ['nocountseen'];
    document.querySelector('.vhome-screen .vfeed').insertAdjacentHTML('afterbegin', vlist([{ id: 'nocountseen', title: 'No count', channel: 'C', channelId: 'UC0000000000000000000000', duration: 60, views: '', ago: '2 days ago' }, { id: 'badgehere01', title: 'Badge', channel: 'C', duration: 60, members: true }]));
    await new Promise(r => setTimeout(r, 700));
    return { mark: !!document.querySelector('[data-vid="nocountseen"] .vmembers'), learned: window.learned };
  });
  check("a card YouTube sent without the mark gets it from the channel's own list", marked.mark && (marked.learned || []).includes('badgehere01'), marked);

  // a channel: every sort, and its shows
  await run(() => { window.orbitVideo({ event: 'closed', id: VS.v.id }); go('vchannel', 'UC0000000000000000000003'); }); await wait(400);
  await tap('[data-chtab="Videos"]'); await wait(400);
  check('Videos: every sort is there', await run(() => [...document.querySelectorAll('.screen:not([hidden]) [data-chsort]')].map(b => b.textContent).join()) === 'Latest,Popular,Oldest,Members only,Public');
  await shot('channel-videos');
  // every choice shows with the tap: what the very next picture on the screen looks like, and every one after it
  const film = (sel, watch, ms = 450) => run(([sel, watch, ms]) => new Promise(done => {
    const b = [...document.querySelectorAll(sel)].find(x => x.offsetWidth), root = document.querySelector(watch.root || '.screen:not([hidden])'), frames = [], t0 = performance.now();
    const seen = el => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
    b.click();
    const look = () => {
      const c = getComputedStyle(b), row = root.querySelector(watch.row);
      frames.push({ on: b.classList.contains('on'), bg: c.backgroundColor, color: c.color, others: [...b.parentElement.children].filter(x => x !== b && x.classList.contains('on')).length, row: row ? +seen(row).toFixed(2) : 0, text: row ? row.dataset.vid || row.dataset.cid || 'x' : '' });
      if (performance.now() - t0 < ms) requestAnimationFrame(look); else done(frames);
    };
    requestAnimationFrame(look);
  }), [sel, watch, ms]);
  const instant = f => f[0].on && !f[0].others && f.every(x => x.on && x.bg === f[f.length - 1].bg && x.color === f[f.length - 1].color);
  const never = (f, least) => f.every(x => x.row >= least), low = f => Math.min(...f.map(x => x.row));
  await wait(1200);   // Popular and Oldest are fetched ahead, one after the other
  check('Popular and Oldest are ready before you ask, nothing else is', await run(() => window.asked.filter(n => n === 'vChannelSorted').length) === 2, await run(() => window.asked.slice(-8)));
  await run(() => { window.NET = 900; }); await felt();
  const quick = await film('.screen:not([hidden]) [data-chsort="Popular"]', { row: '.ch-list .vrow' });
  check('a sort that is ready: its button and its list change with the tap', instant(quick) && quick[1].text.startsWith('Sop') && never(quick, .55), { ...quick[0], low: low(quick) });
  check('a sort feels like a choice', (await felt()).join() === 'select');
  const slow = await film('.screen:not([hidden]) [data-chsort="Public"]', { row: '.ch-list .vrow' }, 1300);
  check('one that has to be fetched: its button changes with the tap, the list stays until then and never goes dark', instant(slow) && slow[3].text.startsWith('Sop') && slow[slow.length - 1].text.startsWith('Sou') && never(slow, .3), { ...slow[0], low: low(slow) });
  await run(() => { for (const s of ['Oldest', 'Members only', 'Popular', 'Latest', 'Oldest']) document.querySelector(`.screen:not([hidden]) [data-chsort="${s}"]`).click(); }); await wait(1300);
  check('five quick taps: the last one counts, once', await run(() => { const s = document.querySelector('.screen:not([hidden])'), l = s.querySelector('.ch-list'); return l.querySelectorAll('.vrow').length === 30 && l.querySelector('.vrow').dataset.vid.startsWith('Soo') && s.querySelectorAll('[data-chsort].on').length === 1 && !l.classList.contains('waiting') && !s.querySelector('.signal-selection'); }));
  await run(() => { window.row = document.querySelector('.screen:not([hidden]) .ch-list .vrow'); }); await tap('[data-chtab="Home"]'); await wait(300); await shot('channel-tab');
  const tabBack = await film('.screen:not([hidden]) .ch-tabs [data-chtab="Videos"]', { row: '.ch-list .vrow' });
  check('back on a tab: as you left it, at once', instant(tabBack) && tabBack[0].row >= .45 && await run(() => window.row.isConnected && document.querySelector('.screen:not([hidden]) [data-chsort].on').textContent === 'Oldest'), tabBack[0]);
  await run(() => { window.NET = 40; }); await tap('[data-chtab="Shows"]'); await wait(400); await shot('channel-shows');
  await tap('.show-tile'); await wait(700); await shot('show');
  check('a show opens with its first season', await run(() => document.querySelectorAll('.show-list .vrow').length === 40 && document.querySelector('[data-seasons]').textContent.includes('Season 1')));
  await tap('[data-seasons]'); await wait(400); await shot('show-seasons');
  await page.locator('#sheet .sheet-item').nth(1).click(); await wait(600);
  check('another season', await run(() => document.querySelector('[data-seasons]').textContent.includes('Season 2') && document.querySelector('.show-list .vrow').dataset.vid.startsWith('Ep2')));
  await page.locator('.show-list .vrow').nth(2).click(); await wait(300);
  check('an episode plays, and the ones after it follow', await run(() => VS.v.id.startsWith('Ep2') && VS.queue.length === 37 && VS.queue[0].id.endsWith('3')));
  await run(() => { window.orbitVideo({ event: 'closed', id: VS.v.id }); }); await wait(200);

  // long lists come in whole
  await run(() => go('vhistory')); await wait(1500);
  check('History has all 200', await run(() => document.querySelectorAll('.vh-list .vrow').length) === 200);
  await run(() => { switchTab('video'); switchTab('video'); }); await wait(400);

  // the live chat
  await run(() => playVideo({ id: 'Livxxxx0001', title: 'Live now', channel: 'Channel 3', live: true, art: null })); await wait(500);
  check('live: the card already shows the chat', /Message 11/.test(await run(() => document.querySelector('.wlive-chat').textContent)));
  await tap('.wlive-chat'); await wait(30);
  const full = await run(() => { const b = document.querySelector('.vpanel-body'); return { n: b.querySelectorAll('.vlc-msg').length, left: b.scrollHeight - b.scrollTop - b.clientHeight, waiting: !!document.querySelector('.vlc-loading'), pin: (document.querySelector('.vlc-pin') || {}).textContent }; });
  check('live chat opens full, at its end', full.n === 12 && full.left < 3 && !full.waiting && /Welcome/.test(full.pin), full);
  await wait(400); await shot('live-chat');
  await wait(7500);
  const flow = await run(() => { const b = document.querySelector('.vpanel-body'); return { n: b.querySelectorAll('.vlc-msg').length, end: b.scrollHeight - b.scrollTop - b.clientHeight, emoji: b.querySelectorAll('.vlc-emoji').length }; });
  check('new messages come in and are followed', flow.n > 14 && flow.end < 30 && flow.emoji > 0, flow);
  await touch('touchStart', 200, 500); for (let y = 510; y <= 760; y += 25) { await touch('touchMove', 200, y); await wait(12); } await touch('touchEnd'); await wait(2500);
  const away = await run(() => ({ at: document.querySelector('.vpanel-body').scrollTop, down: !document.querySelector('.vlc-down').hidden })); await shot('live-chat-scrolled'); await wait(1300);
  check('scrolled up, the chat stays put and offers the way down', away.down && await run(() => document.querySelector('.vpanel-body').scrollTop) === away.at, away);
  await page.locator('.vlc-down').click(); await wait(900);
  check('and it goes back down', await run(() => { const b = document.querySelector('.vpanel-body'); return b.scrollHeight - b.scrollTop - b.clientHeight < 40 && document.querySelector('.vlc-down').hidden; }));

  // a sheet asked for a name goes away the way it came
  await run(() => { closePanel(); window.said = undefined; ask('Name', 'x').then(v => { window.said = v; }); }); await wait(400);
  await page.locator('#sheet [data-no]').click(); await wait(700);
  check('a name box closes and answers', await run(() => window.said === null && document.querySelector('#sheet').hidden));
  check('no script errors', !errors.length, errors);
  await browser.close(); server.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
