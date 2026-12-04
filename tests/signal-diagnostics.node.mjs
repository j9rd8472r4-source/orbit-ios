import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { diagnosticEvent, DIAGNOSTIC_LIMIT, DIAGNOSTIC_RETENTION, retainedDiagnostics } from '../lib/signal-diagnostics-data.ts'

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

test('the Expo config retains the 4.x identity and exports build 401 consistently', () => {
  const source = readFileSync(new URL('../app.config.ts', import.meta.url), 'utf8')
  const javascript = stripTypeScriptTypes(source).replace(/^import .*\r?\n/gm, '')
  const vm = { module: {}, version: '0.7.11', versionCode: 91 }
  runInNewContext(javascript, vm)
  const config = vm.module.exports({ config: { extra: { upstream: true } } })
  assert.equal(config.ios.bundleIdentifier, 'app.signal.noutube')
  assert.equal(config.ios.version, '4.1')
  assert.equal(config.ios.buildNumber, '401')
  assert.equal(config.extra.signalVersion, config.ios.version)
  assert.equal(config.extra.signalBuild, config.ios.buildNumber)
  assert.equal(config.extra.upstream, true)
})
