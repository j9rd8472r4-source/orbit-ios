// Signal 5.0 render check: bundles content/main.ts, injects it into real m.youtube.com pages in headless Chromium with an
// iPhone user agent and a stand-in for the iOS bridge, then screenshots each page and every player effect.
// This is a desktop simulation: it shows the theme, layout and effect frames; timing and haptics need an iPhone.
//   node tests/render/signal-render.mjs [pages] [--fx]     pages: home,results,watch,channel,you,playlist (default all)
// Screenshots land in tests/render/out/ (git-ignored). Needs network access to m.youtube.com.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, sleep } from './cdp.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const out = join(here, 'out')
mkdirSync(out, { recursive: true })
const bundle = join(out, 'main.js')
const esbuild = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.exe' : 'esbuild')
execFileSync(esbuild, [join(root, 'content', 'main.ts'), '--bundle', '--format=iife', '--log-level=warning', `--outfile=${bundle}`])

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1'
const prelude = `window.NouTubeIOS = true; window.isAndroid = true; window.__haptics = []; window.__errs = [];
addEventListener('error', (e) => __errs.push(String(e.message)));
window.NouTubeI = { onMessage() {}, notify() {}, notifyProgress() {}, haptic: (s) => __haptics.push(s) };`
const urls = {
  home: 'https://m.youtube.com/',
  results: 'https://m.youtube.com/results?search_query=lofi+hip+hop',
  watch: 'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
  channel: 'https://m.youtube.com/@LofiGirl',
  you: 'https://m.youtube.com/feed/you',
  playlist: 'https://m.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
}
const args = process.argv.slice(2)
const pages = (args.find((a) => !a.startsWith('--')) || Object.keys(urls).join(',')).split(',')
const b = await launch({ port: 9351 })
const p = await b.page({ ua: UA, scripts: [prelude, readFileSync(bundle, 'utf8')] })
let failed = 0
for (const k of pages) {
  await p.goto(urls[k])
  await sleep(+process.env.WAIT || 7000)
  const state = await p.evaluate(`JSON.stringify({ aero: document.documentElement.classList.contains('signal-aero'), deco: !!document.querySelector('.signal-aero-deco svg'), errs: __errs })`)
  const s = JSON.parse(state)
  if (!s.aero || !s.deco || s.errs.length) failed++
  console.log(k, state)
  await p.shot(join(out, `${k}.png`))
}

if (args.includes('--fx')) {
  // every player effect and both button overlays, driven through window.SignalFx (content/signal-interactions.ts)
  await p.goto(urls.watch)
  await sleep(8000)
  const clip = { x: 0, y: 0, width: 390, height: 300 }
  const P = 'SignalFx.player'
  const run = async (name, js, at = [120, 260], area = clip) => {
    const r = await p.evaluate(`(() => { try { ${js}; return 'ok' } catch (e) { return 'ERR ' + e.stack } })()`)
    for (const t of at) {
      await sleep(t)
      await p.shot(join(out, `fx-${name}-${t}.png`), area)
    }
    if (r !== 'ok') failed++
    if (r !== 'ok') failed++
    console.log('fx', name, r)
  }
  // the real triggers set the stage up first (signal-player-fx.ts ensureStage); so does the check
  await run('stage', `if (!${P}.ensureStage()) throw new Error('no player')`, [10])
  await run('play', `${P}.ctl('play', 'hyper', 195, 110, 44, true)`)
  await run('next', `${P}.ctl('next', 'warp', 300, 110, 28, false)`)
  await run('seek', `${P}.seek('hyper', 1, 10, true); setTimeout(() => ${P}.seek('hyper', 1, 20, false), 150)`, [200, 380])
  await run('spd', `${P}.spdOn('ff')`, [300])
  await p.evaluate(`${P}.spdOff()`)
  await run('buf', `${P}.bufOn('streak', 195, 110, 44)`, [400, 800])
  await run('bufoff', `${P}.bufOff(true, true)`, [150, 400])
  await run('sponsor', `${P}.sbCount('tab', 3)`, [300])
  await run('skip', `${P}.sbSkip('tab', 64, 0.3, 0.4)`, [150, 700])
  // YouTube serves two watch-page layouts; the motion pack takes either Subscribe (original-signal/motion.ts SUB_SEL)
  await p.waitFor(`!!document.querySelector('yt-subscribe-button-view-model button, ytm-subscribe-button-renderer button')`)
  const bar = JSON.parse(await p.evaluate(`JSON.stringify(document.querySelector('yt-subscribe-button-view-model button, ytm-subscribe-button-renderer button').getBoundingClientRect())`))
  const row = { x: 0, y: Math.max(0, bar.top - 30), width: 390, height: bar.height + 60 }
  await run('subscribe', `SignalFx.motion.subAnim(document.querySelector('yt-subscribe-button-view-model button, ytm-subscribe-button-renderer button'), true, [40, 15])`, [160, 520], row)
  await run('like', `SignalFx.motion.iconAnim(document.querySelector('like-button-view-model button'), true, 'like')`, [160, 300], row)
  console.log('errors', await p.evaluate('JSON.stringify(__errs)'))
}
b.close()
console.log(failed ? `${failed} check(s) failed` : 'all render checks passed', '→', out)
process.exit(failed ? 1 : 0)
