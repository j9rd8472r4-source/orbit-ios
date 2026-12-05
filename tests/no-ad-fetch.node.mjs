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

test('a streamed mobile watch body cannot hold up dispatch', () => {
  const previous = globalThis.location
  globalThis.location = { href: 'https://m.youtube.com/watch?v=abcdefghijk' }
  try {
    const body = new ReadableStream({ start() {} })
    const request = new Request('https://m.youtube.com/youtubei/v1/get_watch', {
      method: 'POST', body, duplex: 'half',
    })
    const args = [request]
    assert.equal(noAdFetchArgs(args), args)
    assert.equal(request.bodyUsed, false)
  } finally {
    globalThis.location = previous
  }
})

test('available request bodies still receive the ad-free player parameter', async () => {
  const previous = globalThis.location
  globalThis.location = { href: 'https://m.youtube.com/' }
  try {
    const [request] = noAdFetchArgs(['https://m.youtube.com/youtubei/v1/get_watch', {
      method: 'POST', body: '{"playerRequest":{"videoId":"abcdefghijk"}}',
    }])
    const result = await request.json()
    assert.equal(result.playerRequest.params, 'oAEBogYBLg')
  } finally {
    globalThis.location = previous
  }
})
