import assert from 'node:assert/strict'
import test from 'node:test'
import { benchmarkStage, benchmarkVideos, cohortFor, isBenchmarkRestriction, selectionLeadMs, sessionMs, trialMs } from '../lib/signal-benchmark.ts'

test('24 unique targets balance site, preparation and filtering within the session cap', () => {
  assert.equal(benchmarkVideos.length, 24)
  assert.equal(new Set(benchmarkVideos).size, 24)
  const counts = new Map()
  for (const [index, video] of benchmarkVideos.entries()) {
    assert.match(video, /^[\w-]{11}$/)
    const cohort = cohortFor(index)
    if (cohort.site === 'desktop') assert.equal(cohort.preparation, false)
    const key = JSON.stringify(cohort)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  assert.deepEqual([...counts.values()], [4, 4, 4, 4, 4, 4])
  assert.ok(benchmarkVideos.length * (trialMs + selectionLeadMs) < sessionMs && sessionMs < 600_000)
})

test('stage recording ignores stale, expired, duplicate and unsupported signals', () => {
  const stages = {}
  benchmarkStage(stages, 'playing', 20_000, 200)
  benchmarkStage(stages, 'firstFrame', 500, 950)
  benchmarkStage(stages, 'canPlay', 900, 950)
  benchmarkStage(stages, 'canPlay', 1050, 950)
  benchmarkStage(stages, 'firstFrame', 1200, 950)
  benchmarkStage(stages, 'title', 1200, 950)
  assert.deepEqual(stages, { canPlay: 0, firstFrame: 250 })
})

test('a restriction on either view is terminal while a temporary service failure is not', () => {
  assert.equal(isBenchmarkRestriction('signal-bench', { event: 'restriction' }), true)
  assert.equal(isBenchmarkRestriction('signal-preload-state', { state: 'restricted' }), true)
  assert.equal(isBenchmarkRestriction('signal-metric', { kind: 'player-http', value: 429 }), true)
  assert.equal(isBenchmarkRestriction('signal-metric', { kind: 'navigation-http', value: 503 }), false)
})
