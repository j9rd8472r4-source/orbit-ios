import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { diagnosticEvent, DIAGNOSTIC_LIMIT, DIAGNOSTIC_RETENTION, retainedDiagnostics, summarizeVideoStartup, summarizeOrdinaryStartup } from '../lib/signal-diagnostics-data.ts'

const now = Date.UTC(2026, 11, 4)

test('diagnostics allow only named markers, constrained codes and timings', () => {
  const privateData = { url: 'https://youtube.com/watch?v=PRIVATE', cookie: 'secret' }
  assert.deepEqual(diagnosticEvent('launch', privateData, now), { at: now, kind: 'launch' })
  assert.deepEqual(diagnosticEvent('playing', 91.6, now), { at: now, kind: 'playing', value: 92 })
  assert.deepEqual(diagnosticEvent('player-http', 429, now), { at: now, kind: 'player-http', value: 429 })
  assert.deepEqual(diagnosticEvent('network', 'CELLULAR', now), { at: now, kind: 'network', value: 'CELLULAR' })
  for (const [kind, value] of [['unknown', privateData], ['network', 'private-ssid'], ['playing', Infinity],
    ['playing', -10], ['player-http', '429'], ['media-error', 12], ['navigation-error', 2.5]]) {
    assert.equal(diagnosticEvent(kind, value, now), undefined)
  }
})

test('retention bounds history and sanitises stored entries again before export', () => {
  const current = { at: now, kind: 'active', url: 'private' }
  const stale = { at: now - DIAGNOSTIC_RETENTION - 1, kind: 'launch' }
  const future = { at: now + 1, kind: 'launch' }
  assert.deepEqual(retainedDiagnostics([null, stale, future, current], now), [{ at: now, kind: 'active' }])
  const records = Array.from({ length: DIAGNOSTIC_LIMIT + 12 }, (_, index) => ({
    at: now - index, kind: 'play-attempt',
  }))
  assert.equal(retainedDiagnostics(records, now).length, DIAGNOSTIC_LIMIT)
  assert.equal(retainedDiagnostics(records, now)[0].at, now - 12)
})

function playbackFixture() {
  const events = []
  const handlers = new Map()
  let clock = 0
  const location = new URL('https://m.youtube.com/watch?v=test')
  const window = { NouTubeSignalDiagnostics: true }
  window.top = window
  const javascript = stripTypeScriptTypes(readFileSync(new URL('../content/signal-diagnostics.ts', import.meta.url), 'utf8'))
    .replace(/^import .*\r?\n/gm, '')
    .replace(/^export /gm, '')
  const vm = {
    window, location, URLSearchParams, performance: { now: () => clock },
    document: { addEventListener: (type, handler) => handlers.set(type, handler) },
    emit: (_, data) => events.push(data),
    isPreviewPlayback: () => false,
  }
  class MockMedia {
    paused = false
    seeking = false
    ad = false
    closest() {
      return { classList: { contains: () => this.ad } }
    }
  }
  vm.HTMLMediaElement = MockMedia
  runInNewContext(javascript + '\nobserveSignalPlayback()', vm)
  const media = new MockMedia()
  return { events, media, fire(type, at) { clock = at; handlers.get(type)({ type, target: media }) } }
}

test('playback distinguishes startup, buffering, seeking and interruptions', () => {
  const { events, fire } = playbackFixture()
  fire('play', 100)
  fire('waiting', 120)
  fire('playing', 600)
  fire('waiting', 900)
  fire('playing', 1200)
  fire('waiting', 1500)
  fire('seeking', 1600)
  fire('playing', 1750)
  fire('pause', 1900)
  fire('play', 2000)
  fire('emptied', 2100)
  assert.deepEqual(events.map(({ kind, value }) => [kind, value]), [
    ['content-injected', undefined], ['play-attempt', undefined], ['playing', 500],
    ['stall', 300], ['pause', undefined], ['play-attempt', undefined], ['startup-interrupted', 100],
  ])
})

test('an ad marker on repeated playing events stays separate from content start', () => {
  const { events, fire, media } = playbackFixture()
  fire('play', 0)
  media.ad = true
  fire('playing', 100)
  fire('playing', 200)
  media.ad = false
  fire('playing', 1200)
  assert.deepEqual(events.map(({ kind, value }) => [kind, value]), [
    ['content-injected', undefined], ['play-attempt', undefined], ['ad-marker', undefined], ['playing', 1200],
  ])
})

test('the Expo config retains the Signal identity and exports 5.5 build 505 consistently', () => {
  const source = readFileSync(new URL('../app.config.ts', import.meta.url), 'utf8')
  const javascript = stripTypeScriptTypes(source).replace(/^import .*\r?\n/gm, '')
  const vm = { module: {}, version: '0.7.11', versionCode: 91 }
  runInNewContext(javascript, vm)
  const config = vm.module.exports({ config: { extra: { upstream: true } } })
  assert.equal(config.ios.bundleIdentifier, 'app.signal.noutube')
  assert.equal(config.ios.version, '5.5')
  assert.equal(config.ios.buildNumber, '505')
  assert.equal(config.userInterfaceStyle, 'dark')
  // a splash `dark` entry makes expo-splash-screen write UIUserInterfaceStyle = Automatic over this
  const splash = config.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen')
  assert.equal(splash[1].dark, undefined)
  assert.equal(config.extra.signalVersion, config.ios.version)
  assert.equal(config.extra.signalBuild, config.ios.buildNumber)
  assert.equal(config.extra.upstream, true)
})

test('startup summaries keep exact frames and never count fallback playback or failures as frames', () => {
  const cold = { cohort: 'cold', route: 'in-page', result: 'frame', stages: { firstFrame: 1100 } }
  const samples = [
    cold, { ...cold, stages: { firstFrame: 2100, privateUrl: 'secret' }, target: 'private', hinted: true },
    { ...cold, result: 'unsupported', stages: { playing: 900 } },
    { ...cold, cohort: 'subsequent', stages: { firstFrame: 950 } },
  ].map((sample) => diagnosticEvent('video-startup', sample, now))
  assert.equal(JSON.stringify(samples).includes('private'), false)
  assert.deepEqual(summarizeVideoStartup(samples), {
    cold: { attempts: 3, measuredFrames: 2, medianMs: 1600, worstMs: 2100 },
    subsequent: { attempts: 1, measuredFrames: 1, medianMs: 950, worstMs: 950 },
    connectionHintSent: { attempts: 1, measuredFrames: 1, medianMs: 2100, worstMs: 2100 },
    noConnectionHint: { attempts: 3, measuredFrames: 2, medianMs: 1025, worstMs: 1100 },
  })
})

test('a video tap survives a document navigation and counts the matching compositor frame', () => {
  const javascript = stripTypeScriptTypes(readFileSync(new URL('../content/signal-video-startup.ts', import.meta.url), 'utf8'))
    .replace(/^import .*\r?\n/gm, '')
    .replace(/^export /gm, '')
  const events = []
  const session = new Map()
  const target = 'abc123XYZ_0'
  class Anchor {
    href = `https://m.youtube.com/watch?v=${target}`
    origin = 'https://m.youtube.com'
  }
  function documentFixture(url, timeOrigin, startTime = 0) {
    const location = new URL(url)
    const handlers = new Map()
    let time = startTime
    let frame
    let activeVideoId = 'old123XYZ_0'
    let ended = false
    class Video {
      isConnected = true
      paused = false
      seeking = false
      readyState = 4
      currentTime = 0
      closest() {
        return { getPlayerResponse: () => ({ videoDetails: { videoId: activeVideoId } }), classList: { contains: () => false } }
      }
      requestVideoFrameCallback(callback) { frame = callback; return 1 }
      cancelVideoFrameCallback() { frame = undefined }
    }
    const window = {
      NouTubeSignalStartup: { traceTimeoutMs: 30000, hintIntervalMs: 20000, secondaryWaitMs: 1200 },
      addEventListener: (name, fn) => { if (name === 'pagehide') handlers.set(name, fn) },
    }
    window.top = window
    const observeResponse = runInNewContext(javascript + '\ninstallSignalVideoStartup(); noteSignalPlayerResponse', {
      window, location, URL, HTMLAnchorElement: Anchor, HTMLVideoElement: Video,
      performance: { timeOrigin, now: () => time },
      document: { visibilityState: 'visible', addEventListener: (name, fn) => handlers.set(name, fn) },
      sessionStorage: {
        getItem: (key) => session.get(key) ?? null, setItem: (key, value) => session.set(key, value),
        removeItem: (key) => session.delete(key),
      },
      emit: (type, data) => { if (type === 'signal-metric') events.push(data) },
      setTimeout: () => 1, clearTimeout: () => {},
    })
    const video = new Video()
    return {
      fallback: window.SignalBeginFallback,
      response(t, id, timing) {
        time = t
        observeResponse({ videoDetails: { videoId: id } }, timing)
      },
      fire(name, t, data = {}) {
        time = t
        if (name === 'pagehide') ended = true
        handlers.get(name)?.({ type: name, target: video, timeStamp: t, ...data })
      },
      setId(id) { activeVideoId = id },
      frame(t, metadata) { time = t; assert.equal(ended, false); frame(t, metadata) },
      video,
    }
  }
  const home = documentFixture('https://m.youtube.com/', 10000)
  const tap = { isTrusted: true, isPrimary: true, button: 0, composedPath: () => [new Anchor()] }
  home.fire('pointerup', 100, tap)
  home.fire('click', 130, tap)
  assert.equal(JSON.parse(session.get('signal:pending-video')).started, 10100)
  home.fire('pagehide', 140)
  const watch = documentFixture(`https://m.youtube.com/watch?v=${target}`, 10200, 5)
  watch.response(190, 'different01', { requested: 10, dispatched: 20, headers: 40 })
  watch.fire('loadstart', 200)
  watch.frame(300, { expectedDisplayTime: 305, mediaTime: 20 })
  assert.equal(events.length, 0)
  watch.setId(target)
  watch.response(340, target)
  watch.response(350, target, { requested: 120, dispatched: 140, headers: 330 })
  watch.response(360, target, { requested: 310, dispatched: 320, headers: 350 })
  watch.fire('loadedmetadata', 400)
  watch.fire('playing', 440)
  watch.frame(490, { expectedDisplayTime: 500, mediaTime: 0 })
  watch.video.currentTime = 0.55
  watch.fire('timeupdate', 1100)
  assert.equal(events.length, 1)
  assert.equal(events[0].kind, 'video-startup')
  const report = diagnosticEvent('video-startup', events[0].value, now)
  assert.deepEqual(report.value, {
    route: 'document', cohort: 'cold', result: 'frame', hinted: false,
    stages: { activation: 30, navigation: 100, watchRequest: 220, watchDispatch: 240, responseHeaders: 430,
      watchParsed: 450, response: 440, buffering: 300, mediaLoad: 300, playerReady: 500, playing: 540, firstFrame: 600, continuous: 1200 },
  })
  home.fallback(target, 10150)
  assert.equal(JSON.parse(session.get('signal:pending-video')).started, 10150)
  home.fallback('invalid', 10180)
  assert.equal(JSON.parse(session.get('signal:pending-video')).started, 10150)
})

test('ordinary latency thresholds include completed attempts without a frame', () => {
  const cold = { cohort: 'cold', route: 'document', hinted: false }
  const entries = [
    { ...cold, result: 'frame', stages: { firstFrame: 950, watchDispatch: 50 } },
    { ...cold, result: 'frame', stages: { firstFrame: 3500 } },
    { ...cold, result: 'timeout', stages: {} },
    { ...cold, result: 'superseded', stages: {} },
    { ...cold, cohort: 'subsequent', route: 'in-page', result: 'frame', stages: { firstFrame: 390 } },
  ].map(value => diagnosticEvent('video-startup', value, now))
  const result = summarizeOrdinaryStartup(entries)
  assert.equal(result.superseded, 1)
  assert.equal(result.cold.attempts, 3)
  assert.equal(result.cold.noFrame, 1)
  assert.equal(result.cold.within1s, 1 / 3)
  assert.equal(result.cold.within5s, 2 / 3)
  assert.equal(result.cold.p75Ms, 3500)
  assert.deepEqual(result.cold.stages.watchDispatch, { count: 1, medianMs: 50, p95Ms: 50 })
  assert.equal(result.inPage.medianMs, 390)
})
