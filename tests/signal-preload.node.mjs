import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { diagnosticEvent, summarizeSignalPreload, summarizeTapLatency } from '../lib/signal-diagnostics-data.ts'

const source = readFileSync(new URL('../lib/signal-preload-policy.ts', import.meta.url), 'utf8')
const { plainWatchId, bufferedAhead, slotForOffer, promotionFor, preparationLoads, preparationCapacity } = runInNewContext(
  stripTypeScriptTypes(source).replace(/^export /gm, '') + '\n;({ plainWatchId, bufferedAhead, slotForOffer, promotionFor, preparationLoads, preparationCapacity })',
  { URL },
)
const watch = 'https://m.youtube.com/watch?v=0123456789A'
test('only unambiguous mobile watch choices can be prepared', () => {
  assert.equal(plainWatchId(watch), '0123456789A')
  assert.equal(plainWatchId(watch + '&si=share'), '0123456789A')
  assert.equal(plainWatchId(watch + '&pp=existing', true), '0123456789A')
  for (const url of [watch + '&list=playlist', watch + '&t=60', watch + '&v=abcdefghijk',
    watch + '#t=60', watch + '&pp=existing', watch.replace('m.youtube.com', 'music.youtube.com')]) {
    assert.equal(plainWatchId(url), undefined, url)
  }
})

test('prepared data must cover the start position, and cannot bridge a gap', () => {
  const ranges = { length: 2, start: (i) => [0, 3][i], end: (i) => [1, 4][i] }
  assert.equal(bufferedAhead(ranges, 0), 1)
  assert.equal(bufferedAhead(ranges, 0.9) < 0.75, true)
  assert.equal(bufferedAhead(ranges, 1.5), 0)
  assert.equal(bufferedAhead(ranges, 3.2) >= 0.75, true)
})

test('preload reporting strips identifiers and excludes playback proxies from exact frames', () => {
  const at = 1_780_000_000_000
  const event = (kind, value) => diagnosticEvent(kind, value, at)
  const sample = (state, payload = {}) => event('preload-sample', { state, ...payload })
  const frame = sample('frame', { latencyMs: 400.6, id: 'private-video-id', stages: { bufferReady: 900, url: 'private-url' } })
  assert.equal(frame.value.latencyMs, 401)
  assert.equal(frame.value.stages.bufferReady, 900)
  assert.equal(frame.value.id, undefined)
  assert.equal(frame.value.stages.url, undefined)
  const stats = summarizeSignalPreload([
    event('preload-attempt'), event('preload-selected'), sample('ready'), frame,
    sample('playing-proxy', { latencyMs: 10 }), sample('continuous', { latencyMs: 920 }),
  ])
  assert.equal(stats.attempts, 1)
  assert.equal(stats.ready, 1)
  assert.equal(stats.exactFrames, 1)
  assert.equal(stats.medianMs, 401)
})

test('four views rotate: a candidate never takes the playing view, and a newer offer replaces the oldest unselected one', () => {
  const at = (id, phase, slot, token = slot) => ({ id, token, phase, until: 1_000, slot, loaded: true })
  assert.equal(slotForOffer([undefined, undefined, undefined, undefined], 'A'), 0)
  assert.equal(slotForOffer([at('A', 'active', 0), undefined, undefined, undefined], 'B'), 1)
  assert.equal(slotForOffer([at('A', 'active', 0), at('B', 'ready', 1), at('C', 'ready', 2), undefined], 'D'), 3)
  const full = [at('A', 'active', 0), at('B', 'ready', 1, 5), at('C', 'preparing', 2, 3), at('D', 'ready', 3, 4)]
  assert.equal(slotForOffer(full, 'E'), 2)
  // C is still on screen, so the next oldest goes instead.
  assert.equal(slotForOffer(full, 'E', ['E', 'C']), 3)
  assert.equal(slotForOffer(full, 'B'), undefined)
  assert.equal(slotForOffer(full, 'A'), undefined)
})

test('a tap hands over ready or initialized views and leaves uncommitted selections to the site', () => {
  const slots = (phase, loaded, until = 1_000) => [{ id: 'A', token: 1, phase, until, slot: 0, loaded }]
  assert.equal(promotionFor(slots('ready', true), 'A', 500), 'ready')
  assert.equal(promotionFor(slots('preparing', true), 'A', 500), 'partial')
  assert.equal(promotionFor(slots('preparing', false), 'A', 500), undefined)
  assert.equal(promotionFor([{ ...slots('preparing', false)[0], committed: true }], 'A', 500), 'partial')
  assert.equal(promotionFor(slots('ready', true), 'C', 500), undefined)
  assert.equal(promotionFor(slots('ready', true), 'A', 1_000), undefined)
  assert.equal(promotionFor(slots('active', true), 'A', 500), undefined)
})

test('all pending loads are started once, with adaptive cold and connection capacity', () => {
  const slots = ['A', 'B', 'C'].map((id, slot) => ({ id, slot, token: slot + 1, phase: 'preparing' }))
  assert.equal(preparationLoads(slots, new Set()).map(({ id }) => id).join(''), 'ABC')
  assert.equal(preparationLoads(slots, new Set([1, 3])).map(({ id }) => id).join(''), 'B')
  assert.equal(preparationCapacity('WIFI', false), 1)
  assert.equal(preparationCapacity('WIFI', true), 3)
  assert.equal(preparationCapacity('CELLULAR', true), 1)
})

test('every measured tap feeds one latency distribution with P90, P95 and slow-start shares', () => {
  const at = 1_780_000_000_000
  const ordinary = (firstFrame) => diagnosticEvent('video-startup', { cohort: 'subsequent', route: 'in-page', result: 'frame', stages: { firstFrame } }, at)
  const prepared = (latencyMs) => diagnosticEvent('preload-sample', { state: 'frame', latencyMs }, at)
  const events = [...[100, 200, 300, 400, 500, 600, 700, 800].map(prepared), ordinary(2_500), ordinary(9_000)]
  const taps = summarizeTapLatency(events)
  assert.equal(taps.taps, 10)
  assert.equal(taps.medianMs, 500)
  assert.equal(taps.p90Ms, 2_500)
  assert.equal(taps.p95Ms, 9_000)
  assert.equal(taps.within1s, 0.8)
  assert.equal(taps.within3s, 0.9)
  assert.equal(taps.over5s, 0.1)
  const misses = summarizeSignalPreload([diagnosticEvent('preload-miss-early', undefined, at), diagnosticEvent('preload-miss-none', undefined, at)]).misses
  assert.deepEqual(misses, { noCandidate: 1, otherCandidates: 0, notLoadedYet: 1, expired: 0 })
})

test('partial handovers are summarised apart from buffered ones', () => {
  const at = 1_780_000_000_000
  const sample = (state, payload = {}) => diagnosticEvent('preload-sample', { state, ...payload }, at)
  const stats = summarizeSignalPreload([
    diagnosticEvent('preload-attempt', undefined, at), diagnosticEvent('preload-replaced', undefined, at),
    diagnosticEvent('preload-selected-partial', undefined, at), sample('frame', { latencyMs: 2_400, partial: true, early: true }),
    diagnosticEvent('preload-selected', undefined, at), sample('frame', { latencyMs: 60 }),
  ])
  assert.equal(stats.selected, 2)
  assert.equal(stats.partialSelected, 1)
  assert.equal(stats.medianMs, 60)
  assert.equal(stats.partialMedianMs, 2_400)
  assert.equal(stats.replaced, 1)
  assert.equal(stats.earlyHandovers, 1)
})
