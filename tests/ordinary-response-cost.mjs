import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const exactSource = (ref) => ({
  name: 'pinned-lib',
  setup(build) {
    build.onLoad({ filter: /[\\/]lib[\\/](intercept|blocklist|watch-response-stream)\.ts$/ }, ({ path }) => {
      const file = relative(process.cwd(), path).replaceAll('\\', '/')
      if (file.endsWith('watch-response-stream.ts')) return
      return { contents: execFileSync('git', ['show', `${ref}:${file}`], { encoding: 'utf8' }), loader: 'ts' }
    })
  },
})

async function load(ref) {
  const { outputFiles } = await build({
    stdin: {
      contents: "export { transformGetWatchResponse } from './lib/intercept'; export { transformWatchResponseStream } from './lib/watch-response-stream'",
      resolveDir: process.cwd(),
    },
    platform: 'node', format: 'esm', write: false, bundle: true, plugins: [exactSource(ref)],
  })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
}

const inputs = [
  { playerResponse: {
    playabilityStatus: { status: 'OK' },
    videoDetails: { videoId: 'synthetic01', title: 'Fixture' },
    streamingData: { adaptiveFormats: Array.from({ length: 35 }, (_, i) => ({
      itag: i, bitrate: i * 60000, mimeType: 'video/mp4', url: 'https://example.invalid/asset',
    })) },
    adPlacements: [{ adSlotRenderer: {} }],
  } },
  { nextResponse: { contents: Array.from({ length: 300 }, (_, i) => ({
    videoWithContextRenderer: { title: { runs: [{ text: `Synthetic recommendation ${i}` }] },
      thumbnail: { thumbnails: [120, 360, 640].map(width => ({ width, url: 'https://example.invalid/poster' })) } },
  })) } },
]
const body = JSON.stringify(inputs)
const bodyBytes = new TextEncoder().encode(body)
const [pristine, signal50, signal51] = await Promise.all(['d623235', 'a0021e8', 'b479a6d'].map(load))
const enabled = { blockAds: true }
const disabled = { blockAds: false }
function filtered(build, options) {
  return JSON.parse(build.transformGetWatchResponse(body, options))
}
async function streamed(options) {
  const response = new ReadableStream({ start(c) { c.enqueue(bodyBytes); c.close() } })
  const stream = signal51.transformWatchResponseStream(response, (text) =>
    signal51.transformGetWatchResponse(text, options))
  return JSON.parse(await new Response(stream).text())
}
assert.deepEqual(filtered(signal50, enabled), filtered(signal51, enabled))
assert.deepEqual(await streamed(enabled), filtered(signal51, enabled))
assert.deepEqual(await streamed(disabled), filtered(signal51, disabled))
const variants = [
  ['unintercepted JSON parse', () => JSON.parse(body)],
  ['pristine transform, default filtering', () => filtered(pristine, enabled)],
  ['5.0 whole body, default filtering', () => filtered(signal50, enabled)],
  ['5.1 whole body, default filtering', () => filtered(signal51, enabled)],
  ['5.1 streamed, default filtering', () => streamed(enabled)],
  ['5.1 streamed, ad filtering off', () => streamed(disabled)],
]
const samples = variants.map(() => [])
for (let i = 0; i < 120; i++) {
  for (let j = 0; j < variants.length; j++) {
    const index = (j + i) % variants.length
    const start = performance.now()
    await variants[index][1]()
    if (i >= 20) samples[index].push(performance.now() - start)
  }
}
console.log(JSON.stringify({ bytes: bodyBytes.length, trials: 100, stats: variants.map(([label], i) => {
  const measured = samples[i].sort((a, b) => a - b)
  return { label, min: measured[0], median: (measured[49] + measured[50]) / 2,
    p75: measured[74], p90: measured[89], p95: measured[94], max: measured.at(-1) }
}) }, null, 2))
