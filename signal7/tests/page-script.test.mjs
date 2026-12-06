// Runs signal7.js in a minimal fake page and checks the two things playback depends on:
// the player request carries isInlinePlaybackNoAd, and no ad key reaches the player.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { gzipSync } from 'node:zlib'

const source = readFileSync(new URL('../Signal7/signal7.js', import.meta.url), 'utf8')

function page(path = '/', fetchImpl) {
  const messages = []
  class XHR {}
  Object.defineProperty(XHR.prototype, 'response', { configurable: true, get() { return this._response } })
  Object.defineProperty(XHR.prototype, 'responseText', { configurable: true, get() { return this._text } })
  XHR.prototype.open = function () {}
  XHR.prototype.send = function (body) { this._sent = body }
  XHR.prototype.addEventListener = function () {}
  class HTMLMediaElement { play() { return Promise.resolve() } }
  class HTMLVideoElement extends HTMLMediaElement {}
  const location = new URL('https://m.youtube.com' + path)
  const listeners = {}
  const win = {
    webkit: { messageHandlers: { s7: { postMessage: (m) => messages.push(m) } } },
    location, URL, Request, Response, Headers, TransformStream, TextDecoder, TextEncoder, Blob,
    DecompressionStream, Uint8Array, Promise, JSON: { parse: JSON.parse, stringify: JSON.stringify },
    performance: { timeOrigin: 1000, now: () => 5 },
    XMLHttpRequest: XHR, HTMLMediaElement, HTMLVideoElement,
    PerformanceObserver: class { observe() {} },
    history: { pushState() {}, replaceState() {} },
    addEventListener() {},
    document: {
      documentElement: { appendChild() {} }, head: { appendChild() {} },
      createElement: () => ({}), addEventListener: (n, f) => { listeners[n] = f },
    },
    fetch: fetchImpl,
  }
  win.window = win
  vm.createContext(win)
  vm.runInContext(source, win)
  return { win, messages }
}

const playerResponse = '{"responseContext":{},"playabilityStatus":{"status":"OK"},"adPlacements":[{"x":1}],"playerAds":[],' +
  '"streamingData":{"formats":[]},"adSlots":[]}'

test('JSON.stringify adds the no-ad flag to player request bodies', () => {
  const { win } = page()
  const body = { context: { client: { clientName: 'MWEB', padding: 'x'.repeat(200) } }, playbackContext: { contentPlaybackContext: { vis: 0 } } }
  const out = JSON.parse(win.JSON.stringify(body))
  assert.equal(out.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true)
  assert.equal(out.playbackContext.contentPlaybackContext.vis, 0)
  const empty = JSON.parse(win.JSON.stringify({ pad: 'x'.repeat(200), playbackContext: { contentPlaybackContext: {} } }))
  assert.equal(empty.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true)
  const off = JSON.parse(win.JSON.stringify({ pad: 'x'.repeat(200), playbackContext: { contentPlaybackContext: { isInlinePlaybackNoAd: false } } }))
  assert.equal(off.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true)
  assert.equal(win.JSON.stringify.toString(), 'function stringify() { [native code] }')
})

test('get_watch via a Request object gets the flag and an ad-free streamed response', async () => {
  let sent
  const { win, messages } = page('/', async (req) => {
    sent = await req.text()
    const enc = new TextEncoder()
    const parts = ['[{"playerResponse":' + playerResponse.slice(0, 70), playerResponse.slice(70) + '},{"watchNextResponse":{}}]']
    const stream = new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close() } })
    return new Response(stream, { status: 200, headers: { 'content-type': 'application/json; charset=UTF-8' } })
  })
  const req = new Request('https://m.youtube.com/youtubei/v1/get_watch?prettyPrint=false', {
    method: 'POST', body: JSON.stringify({ playerRequest: { videoId: 'abcdefghijk' }, watchNextRequest: {} }),
  })
  const res = await win.fetch(req)
  assert.equal(JSON.parse(sent).playerRequest.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true)
  const data = JSON.parse(await res.text())
  const pr = data[0].playerResponse
  assert.equal(pr.adPlacements, undefined)
  assert.equal(pr.playerAds, undefined)
  assert.equal(pr.adSlots, undefined)
  assert.equal(pr.playabilityStatus.status, 'OK')
  assert.deepEqual(pr.streamingData, { formats: [] })
  const end = messages.find((m) => m.type === 'pend')
  assert.equal(end.ads, 3)
  assert.equal(messages.find((m) => m.type === 'preq').flag, 'added')
  assert.equal(messages.find((m) => m.type === 'presp').status, 'OK')
})

test('gzipped player body is rewritten uncompressed with the flag', async () => {
  let sent, encoding
  const { win } = page('/', async (req) => {
    sent = await req.text(); encoding = req.headers.get('content-encoding')
    return new Response(playerResponse, { status: 200, headers: { 'content-type': 'application/json' } })
  })
  await win.fetch('https://m.youtube.com/youtubei/v1/player', {
    method: 'POST', headers: { 'content-encoding': 'gzip' }, body: gzipSync(JSON.stringify({ videoId: 'abcdefghijk' })),
  })
  assert.equal(encoding, null)
  assert.equal(JSON.parse(sent).playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true)
})

test('refusals are reported with their reason', async () => {
  const { win, messages } = page('/', async () => new Response(
    '{"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"Sign in to confirm you’re not a bot"}}',
    { status: 200, headers: { 'content-type': 'application/json' } }))
  const res = await win.fetch('https://m.youtube.com/youtubei/v1/player', { method: 'POST', body: '{}' })
  await res.text()
  const p = messages.find((m) => m.type === 'presp')
  assert.equal(p.status, 'LOGIN_REQUIRED')
  assert.match(p.reason, /not a bot/)
})

test('other requests pass straight through', async () => {
  let seen
  const { win } = page('/', async (input) => { seen = input; return new Response('ok') })
  await win.fetch('https://m.youtube.com/youtubei/v1/browse', { method: 'POST', body: '{}' })
  assert.equal(seen, 'https://m.youtube.com/youtubei/v1/browse')
})

test('inline watch-page response with ads is dropped so the player asks again', () => {
  const { win, messages } = page('/watch?v=abcdefghijk')
  win.ytInitialPlayerResponse = JSON.parse(playerResponse)
  assert.equal(win.ytInitialPlayerResponse, undefined)
  assert.equal(messages.find((m) => m.type === 'embedded').dropped, true)
  const clean = JSON.parse(playerResponse); delete clean.adPlacements; delete clean.playerAds; delete clean.adSlots
  win.ytInitialPlayerResponse = clean
  assert.equal(win.ytInitialPlayerResponse, clean)
})

test('XHR player responses are neutered too', () => {
  const { win } = page()
  const x = new win.XMLHttpRequest()
  x.open('POST', '/youtubei/v1/player')
  x.send('{"videoId":"abcdefghijk"}')
  assert.equal(JSON.parse(x._sent).playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true)
  Object.assign(x, { readyState: 4, status: 200, responseType: '', _text: playerResponse })
  const out = JSON.parse(x.responseText)
  assert.equal(out.adPlacements, undefined)
  assert.equal(out.playabilityStatus.status, 'OK')
})
