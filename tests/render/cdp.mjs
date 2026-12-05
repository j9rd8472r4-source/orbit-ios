// Minimal Edge + CDP helper (headless). Used for frame grabs and m.youtube.com render checks.
import { spawn } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function launch({ port = 9344, args = [] } = {}) {
  // any Chromium: CHROME=..., else Edge on Windows, else the usual Chrome / Chromium paths
  const edge = [process.env.CHROME, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome', '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p))
  if (!edge) throw new Error('No Chromium found: set CHROME to a Chrome, Edge or Chromium binary')
  const work = mkdtempSync(join(tmpdir(), 'sig-cdp-'))
  const proc = spawn(edge, ['--headless=new', `--remote-debugging-port=${port}`, '--user-data-dir=' + join(work, 'p'),
    '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--allow-file-access-from-files', ...args, 'about:blank'])
  let version
  for (let i = 0; i < 80 && !version; i++) { await sleep(200); version = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => undefined) }
  const socket = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((r) => socket.addEventListener('open', r))
  let nextId = 0
  const pending = new Map()
  const listeners = []
  socket.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } else listeners.forEach((l) => l(m))
  })
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result)))
    socket.send(JSON.stringify({ id, method, params, sessionId }))
  })
  async function page({ width = 390, height = 844, mobile = true, ua, scripts = [] } = {}) {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true })
    const s = (m, p) => call(m, p, sessionId)
    await s('Page.enable'); await s('Runtime.enable'); await s('Page.bringToFront').catch(() => {})
    await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile })
    if (mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    if (ua) await s('Emulation.setUserAgentOverride', { userAgent: ua, platform: 'iPhone' })
    for (const src of scripts) await s('Page.addScriptToEvaluateOnNewDocument', { source: src })
    const evaluate = async (expression) => { const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).catch((e) => ({ result: { value: 'ERR ' + e.message } })); return r?.exceptionDetails ? 'ERR ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : r?.result?.value }
    const goto = async (url) => { await s('Page.navigate', { url }) }
    const shot = async (file, clip) => {
      const { data } = await s('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
      const { writeFileSync } = await import('node:fs'); writeFileSync(file, Buffer.from(data, 'base64'))
    }
    const waitFor = async (expr, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = await evaluate(expr); if (v && !(typeof v === 'string' && v.startsWith('ERR'))) return v } }
    const tap = async (x, y) => {
      await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await sleep(60)
      await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    return { s, evaluate, goto, shot, waitFor, tap, close: () => call('Target.closeTarget', { targetId }) }
  }
  return { call, page, close: () => { try { proc.kill() } catch {} } }
}
