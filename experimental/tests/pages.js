// Experimental's pages in a browser, with made-up videos: node experimental/tests/pages.js [folder for pictures]
// Checks the icon, Home going back to the top after a pull, and the messages the layer needs for the small player.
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
const check = (what, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.sent = []; window.round = 0;
    window.webkit = { messageHandlers: { orbit: { postMessage: m => window.sent.push(m) } } };
    window.APP_INFO = { version: 'test', build: '0', youtube: '0' };
    const videos = () => Array.from({ length: 30 }, (_, i) => ({ id: `r${window.round}v${String(i).padStart(8, '0')}`, title: `Round ${window.round} video ${i}`, channel: 'Channel', duration: 60, views: '1K views', ago: '1 day ago' }));
    const home = () => ({ forYou: videos(), latest: [], shorts: [], resume: [], subs: [] });
    let local;
    Object.defineProperty(window, 'orbitLocal', { configurable: true, get: () => local, set: v => {
      const old = v.call;
      v.call = (name, args) => name === 'vHomeCached' ? Promise.resolve(null) : name === 'vHomeRefresh' ? new Promise(r => setTimeout(() => { window.round++; r(home()); }, 400)) : old.call(v, name, args);
      local = v;
    } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  await page.waitForTimeout(1200); await shot('start-1');
  await page.waitForTimeout(1100); await shot('start-2');
  await page.waitForSelector('#vsplash', { state: 'detached', timeout: 9000 });
  await page.waitForSelector('.vcard'); await page.waitForTimeout(400); await shot('home');
  check('the header shows the radar icon', await page.evaluate(async () => { const i = document.querySelector('.signal-home-wordmark'); return i.naturalWidth > 0 && (await (await fetch(i.src)).text()).includes('crispEdges'); }));

  // refresh while down the page: the feed changes and the page is at its top
  const down = () => page.evaluate(() => { const s = document.querySelector('.vhome-screen'); s.scrollTop = 1500; return s.scrollTop; });
  const top = () => page.evaluate(() => ({ at: document.querySelector('.vhome-screen').scrollTop, first: document.querySelector('.vcard b').textContent }));
  const cdp = await page.context().newCDPSession(page), touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y }] });
  await page.evaluate(() => { document.querySelector('.vhome-screen').scrollTop = 0; });
  await touch('touchStart', 250); for (let y = 270; y <= 480; y += 15) { await touch('touchMove', y); await page.waitForTimeout(16); } await touch('touchEnd');
  await page.waitForTimeout(150);
  const was = await down();   // scrolled on while the new videos were still loading
  await page.waitForTimeout(2500);
  const now = await top();
  check(`pulling to refresh ends at the top (was ${was}, now ${now.at}, ${now.first})`, was > 1000 && now.at === 0 && now.first.startsWith('Round 2'));

  // the small player, three times over: each time the page must tell the layer at once
  await page.evaluate(() => { playVideo({ id: 'aaaaaaaaaaa', title: 'First', channel: 'Channel', art: null, duration: 60 }, { queue: [] }); });
  await page.waitForTimeout(1200);
  const mode = () => page.evaluate(() => (window.sent.filter(m => m.cmd === 'videoLayout').pop() || {}).mode);
  check('a video opens on its page', await mode() === 'watch');
  for (let i = 1; i <= 3; i++) {
    await page.evaluate(() => orbitVideo({ event: 'minimise' })); check(`small player ${i}`, await mode() === 'mini');
    await page.waitForTimeout(400);
    await page.evaluate(() => orbitVideo({ event: 'expand' })); await page.waitForTimeout(500); check(`opened again ${i}`, await mode() === 'watch');
  }
  // and before the page has settled
  await page.evaluate(() => { orbitVideo({ event: 'minimise' }); orbitVideo({ event: 'expand' }); orbitVideo({ event: 'minimise' }); });
  check('small player, in a hurry', await mode() === 'mini');
  check(`no script errors ${errors.join(' | ')}`, !errors.length);
  await browser.close(); server.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
