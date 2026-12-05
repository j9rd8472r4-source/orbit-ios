import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const bundled = await build({
  entryPoints: [fileURLToPath(new URL('../content/no-ad-request.ts', import.meta.url))],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
})
const { noAdFetchArgs } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`)
globalThis.location = { href: 'https://m.youtube.com/' }

test('Blob payloads and Request init overrides keep the player policy and abort signal', async () => {
  const controller = new AbortController()
  const original = new Request('https://m.youtube.com/youtubei/v1/player', {
    method: 'POST', body: '{"videoId":"old"}', signal: controller.signal,
  })
  const [rewritten] = await noAdFetchArgs([original, {
    body: new Blob(['{"videoId":"selected","context":{"client":{"clientName":"MWEB"}}}'], {type: 'application/json'}),
  }])
  const body = await rewritten.json()
  assert.equal(body.videoId, 'selected')
  assert.equal(body.params, 'oAEBogYBLg')
  assert.equal(body.context.client.clientName, 'MWEB')
  controller.abort()
  assert.equal(rewritten.signal.aborted, true)
  assert.equal(original.bodyUsed, false)
})

test('unrecognized bodies and unrelated requests pass through unchanged', async () => {
  for (const [url, body] of [
    ['https://m.youtube.com/youtubei/v1/player', 'not JSON'],
    ['https://m.youtube.com/youtubei/v1/next', '{"params":"keep"}'],
    ['https://example.com/youtubei/v1/player', '{"params":"keep"}'],
  ]) {
    const original = new Request(url, {method: 'POST', body})
    const args = [original]
    assert.equal(await noAdFetchArgs(args), args)
    assert.equal(await original.text(), body)
  }
})

test('Request bodies retain ad rewriting without consuming the original', async () => {
  globalThis.location = { href: 'https://m.youtube.com/' }
  const original = new Request('https://m.youtube.com/youtubei/v1/get_watch', {
    method: 'POST', body: '{"playerRequest":{"videoId":"abcdefghijk"},"nextRequest":{"params":"keep"}}',
    credentials: 'include', headers: { 'x-test': 'keep' },
  })
  const [rewritten] = await noAdFetchArgs([original])
  const result = await rewritten.json()
  assert.equal(result.playerRequest.params, 'oAEBogYBLg')
  assert.equal(result.nextRequest.params, 'keep')
  assert.equal(rewritten.credentials, 'include')
  assert.equal(rewritten.headers.get('x-test'), 'keep')
  assert.equal(original.bodyUsed, false)
  assert.equal((await original.json()).playerRequest.params, undefined)
})

test('available request bodies still receive the ad-free player parameter', async () => {
  const previous = globalThis.location
  globalThis.location = { href: 'https://m.youtube.com/' }
  try {
    const [request] = await noAdFetchArgs(['https://m.youtube.com/youtubei/v1/get_watch', {
      method: 'POST', body: '{"playerRequest":{"videoId":"abcdefghijk"}}',
    }])
    const result = await request.json()
    assert.equal(result.playerRequest.params, 'oAEBogYBLg')
  } finally {
    globalThis.location = previous
  }
})
