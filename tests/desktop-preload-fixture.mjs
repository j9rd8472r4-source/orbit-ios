// Desktop fixture for Signal 4.5 handovers. Runs the real installSpare/SignalPromote from
// content/signal-preload.ts in Edge against a local stand-in for the mobile watch page.
// m.youtube.com is mapped to this machine, so nothing reaches YouTube. Not a WKWebView or iPhone result.
// Usage: node tests/desktop-preload-fixture.mjs [trials]   (needs node_modules for esbuild, Edge, openssl)
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'

const trials = Number(process.argv[2] ?? 6)
const port = 8443
const work = mkdtempSync(join(tmpdir(), 'signal-fixture-'))
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=m.youtube.com', '-days', '1',
  '-keyout', join(work, 'key.pem'), '-out', join(work, 'cert.pem')], { stdio: 'ignore' })

const bundle = (await build({
  stdin: { contents: "import { installSignalPreload } from './content/signal-preload'; installSignalPreload()", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, format: 'iife', target: 'chrome120',
})).outputFiles[0].text

// Profiles: the watch page delay and the media response delay of one start.
// player: the in-page route's player request when the site is already loaded in the view.
const profiles = { fast: { page: 120, media: 450, player: 150 }, slow: { page: 600, media: 4_000, player: 600 } }
let profile = profiles.fast
let clip
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const watchPage = (id, spare) => `<!doctype html><html><head>
<script>window.NouTubeIOS = true; window.__events = []; window.NouTubeI = { onMessage: (m) => __events.push(JSON.parse(m)) };
${spare ? `window.SignalSpare = ${JSON.stringify({ id, token: 1 })};` : ''}</script>
<script>${bundle}</script></head><body>
<div id="movie_player"><video playsinline muted width="480" height="270"></video></div>
<script>
  const player = document.getElementById('movie_player')
  player.getPlayerResponse = () => ({ videoDetails: { videoId: ${JSON.stringify(id)} }, playabilityStatus: { status: 'OK' } })
  const video = player.querySelector('video')
  // Like the site: choose media after the page, then try to autoplay.
  setTimeout(() => { video.src = '/media/${id}.webm?' + Math.random(); video.play().catch(() => {}) }, 50)
  const tap = Number(sessionStorage.tap || 0)
  if (tap) video.requestVideoFrameCallback((now, m) => { window.__ordinary = performance.timeOrigin + (m.expectedDisplayTime || now) - tap })
</script></body></html>`

const server = createServer({ key: readFileSync(join(work, 'key.pem')), cert: readFileSync(join(work, 'cert.pem')) }, async (req, res) => {
  const url = new URL(req.url, 'https://m.youtube.com')
  if (req.method === 'POST' && url.pathname === '/clip') {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    clip = Buffer.concat(chunks)
    res.end('ok')
  } else if (url.pathname === '/watch') {
    await sleep(profile.page)
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
    res.end(watchPage(url.searchParams.get('v'), url.searchParams.get('pp') === 'spare'))
  } else if (url.pathname === '/player') {
    await sleep(profile.player)
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end('{}')
  } else if (url.pathname.startsWith('/media/')) {
    await sleep(profile.media)
    res.writeHead(200, { 'content-type': 'video/webm', 'cache-control': 'no-store', 'content-length': clip.length })
    res.end(clip)
  } else {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<!doctype html><title>blank</title>')
  }
}).listen(port)

const browser = spawn(edge, ['--headless=new', '--remote-debugging-port=9333', '--user-data-dir=' + join(work, 'profile'),
  `--host-resolver-rules=MAP m.youtube.com 127.0.0.1:${port}`, '--ignore-certificate-errors', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'])
let version
for (let i = 0; i < 50 && !version; i++) {
  await sleep(200)
  version = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()).catch(() => undefined)
}
const socket = new WebSocket(version.webSocketDebuggerUrl)
await new Promise((resolve) => socket.addEventListener('open', resolve))
let nextId = 0
const pending = new Map()
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data)
  if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
})
const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++nextId
  pending.set(id, (m) => m.error ? reject(new Error(m.error.message)) : resolve(m.result))
  socket.send(JSON.stringify({ id, method, params, sessionId }))
})
const tab = async (url) => {
  const { targetId } = await call('Target.createTarget', { url, newWindow: true })
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true })
  // A navigation can destroy the context mid-call; polling simply tries again.
  const evaluate = async (expression) => (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId).catch(() => undefined))?.result?.value
  return { evaluate, close: () => call('Target.closeTarget', { targetId }) }
}
const waitFor = async (view, expression, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) {
    const value = await view.evaluate(expression)
    if (value !== undefined && value !== null && value !== false) return value
  }
}

// A 5 s 480x270 VP9 clip, made by the browser itself.
const maker = await tab('https://m.youtube.com/blank')
await waitFor(maker, 'document.readyState === "complete"')
await maker.evaluate(`(async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 270 })
  const ctx = canvas.getContext('2d')
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 400_000 })
  const parts = []
  recorder.ondataavailable = (e) => parts.push(e.data)
  const start = performance.now()
  const draw = () => { const t = performance.now() - start; ctx.fillStyle = 'hsl(' + t / 20 + ',70%,50%)'; ctx.fillRect(0, 0, 480, 270); ctx.fillStyle = '#fff'; ctx.fillText(String(t | 0), 20, 40); if (t < 5000) requestAnimationFrame(draw) }
  recorder.start(); draw()
  await new Promise((r) => setTimeout(r, 5000)); recorder.stop()
  await new Promise((r) => recorder.onstop = r)
  await fetch('/clip', { method: 'POST', body: new Blob(parts) })
})()`)
await maker.close()

const now = 'performance.timeOrigin + performance.now()'
let videoCounter = 0
const newId = () => ('fixture' + String(++videoCounter).padStart(4, '0')).slice(-11).padStart(11, 'x')
// The site's in-page route in a view that already shows a watch page: player request, then media.
async function ordinaryInPage() {
  const view = await tab('https://m.youtube.com/blank')
  await waitFor(view, 'document.readyState === "complete"')
  await view.evaluate(`location.href = '/watch?v=${newId()}'`)
  await waitFor(view, '(() => { const v = document.querySelector("video"); return v && !v.paused && v.readyState >= 3 })()')
  const latency = await view.evaluate(`(async () => {
    const tap = ${now}
    await fetch('/player', { cache: 'no-store' })
    const video = document.querySelector('video')
    video.src = '/media/${newId()}.webm?' + Math.random()
    void video.play().catch(() => {})
    return new Promise((resolve) => video.requestVideoFrameCallback((t, m) => resolve(performance.timeOrigin + (m.expectedDisplayTime || t) - tap)))
  })()`)
  await view.close()
  return latency
}

async function ordinary() {
  const view = await tab('https://m.youtube.com/blank')
  await waitFor(view, 'document.readyState === "complete"')
  await view.evaluate(`sessionStorage.tap = ${now}; location.href = '/watch?v=${newId()}'`)
  const latency = await waitFor(view, 'window.__ordinary')
  await view.close()
  return latency
}
// tapAfter: ms after the spare starts loading; 'ready' waits for the buffered state.
async function promoted(tapAfter) {
  const id = newId()
  const view = await tab('https://m.youtube.com/blank')
  await waitFor(view, 'document.readyState === "complete"')
  const started = Date.now()
  await view.evaluate(`location.href = '/watch?v=${id}&pp=spare'`)
  let partial = true
  if (tapAfter === 'ready') {
    await waitFor(view, 'window.__events?.some((e) => e.data?.state === "ready")')
    partial = false
  } else {
    await sleep(Math.max(0, tapAfter - (Date.now() - started)))
    await waitFor(view, 'typeof window.SignalPromote === "function"', 5_000)
  }
  await view.evaluate(`window.SignalPromote(${now}, ${partial})`)
  const latency = await waitFor(view, 'window.__events.find((e) => e.data?.state === "frame")?.data.latencyMs')
  await view.close()
  return latency
}

const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const results = {}
for (const [name, value] of Object.entries(profiles)) {
  profile = value
  const total = value.page + value.media
  const conditions = {
    'ordinary, new document (no preparation)': () => ordinary(),
    'ordinary, in-page route (no preparation)': () => ordinaryInPage(),
    'tap 10% into preparation (4.5 hands over)': () => promoted(total * 0.1),
    'tap 25% into preparation (partial)': () => promoted(total * 0.25),
    'tap 75% into preparation (partial)': () => promoted(total * 0.75),
    'tap after ready (buffered)': () => promoted('ready'),
  }
  results[name] = {}
  for (let trial = 0; trial < trials; trial++) {
    // Rotate the order so warm-up drifts spread across conditions.
    const names = Object.keys(conditions)
    for (const condition of [...names.slice(trial % names.length), ...names.slice(0, trial % names.length)]) {
      ;(results[name][condition] ??= []).push(await conditions[condition]())
    }
  }
}
// Private committed memory of this Edge instance, in MiB (Windows only).
// The browser lists its own processes (renderers included); Windows reports their private memory.
const edgeMemory = async () => {
  const pids = (await call('SystemInfo.getProcessInfo')).processInfo.map((p) => p.id).join(',')
  return Number(execFileSync('powershell', ['-NoProfile', '-Command',
    `(Get-Process -Id ${pids} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum`]).toString()) / 1048576
}
async function spareMemory(count) {
  const before = await edgeMemory()
  const views = []
  for (let i = 0; i < count; i++) {
    const view = await tab('https://m.youtube.com/blank')
    await waitFor(view, 'document.readyState === "complete"')
    await view.evaluate(`location.href = '/watch?v=${newId()}&pp=spare'`)
    views.push(view)
  }
  for (const view of views) await waitFor(view, 'window.__events?.some((e) => e.data?.state === "ready")')
  await sleep(500)
  const after = await edgeMemory()
  for (const view of views) await view.close()
  await sleep(1_000)
  return after - before
}
profile = profiles.fast
const memory = { one: [], two: [] }
for (let trial = 0; trial < trials; trial++) {
  memory.one.push(await spareMemory(1))
  memory.two.push(await spareMemory(2))
}
const range = (v) => `median ${median(v).toFixed(1)} (${Math.min(...v).toFixed(1)} to ${Math.max(...v).toFixed(1)})`
console.log(`\nready spare views, added private committed MiB: one ${range(memory.one)}, two ${range(memory.two)}`)
results.memoryMiB = memory

for (const [name, conditions] of Object.entries(results)) {
  if (name === 'memoryMiB') continue
  console.log(`\n${name}: page ${profiles[name].page} ms, media ${profiles[name].media} ms, ${trials} trials each`)
  for (const [condition, values] of Object.entries(conditions)) {
    const ok = values.filter((v) => typeof v === 'number')
    console.log(`${condition.padEnd(44)} median ${median(ok).toFixed(1)} ms  max ${Math.max(...ok).toFixed(1)} ms  frames ${ok.length}/${values.length}`)
  }
}
writeFileSync(join(work, 'results.json'), JSON.stringify({ profiles, results }, null, 2))
console.log('\nraw:', join(work, 'results.json'))
socket.close()
browser.kill()
server.close()
