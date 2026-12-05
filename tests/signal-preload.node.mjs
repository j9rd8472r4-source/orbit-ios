import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

const source = readFileSync(new URL('../lib/signal-preload-policy.ts', import.meta.url), 'utf8')
const { plainWatchId, bufferedAhead } = runInNewContext(
  stripTypeScriptTypes(source).replace(/^export /gm, '') + '\n;({ plainWatchId, bufferedAhead })',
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
