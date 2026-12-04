import assert from 'node:assert/strict'
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { normalizeBlocklist } from '../lib/blocklist'
import { filterBrowseResponse, filterGetWatchResponse, transformBrowseResponse, transformSearchResponse } from '../lib/intercept'

// 4.1 shipped the same lib/intercept.ts and lib/blocklist.ts as this upstream
// revision. Load the reference implementations directly from Git.
const baseline = process.argv[2] || 'd623235'
const dir = mkdtempSync(join(tmpdir(), 'signal-response-bench-'))
try {
  for (const name of ['intercept', 'blocklist']) {
    const source = Bun.spawnSync(['git', 'show', `${baseline}:lib/${name}.ts`])
    if (source.exitCode !== 0) throw new Error(source.stderr.toString())
    writeFileSync(join(dir, `${name}.ts`), source.stdout)
  }
  const before = await import(pathToFileURL(join(dir, 'intercept.ts')).href)
  const options = { hideShorts: true, blockAds: true }
  const blocklist = normalizeBlocklist({
    channels: Array.from({ length: 20 }, (_, index) => ({
      value: `channel ${index + 300}`, id: String(index), enabled: true, createdAt: 0,
    })),
    keywords: [{ value: 'fixture blocked title', id: 'keyword', enabled: true, createdAt: 0 }],
  })
  const items = Array.from({ length: 400 }, (_, index) => {
    if (index % 47 === 0) return { richItemRenderer: { content: { adSlotRenderer: {} } } }
    if (index % 23 === 0) return { richItemRenderer: { content: { shortsLockupViewModel: {} } } }
    return {
      richItemRenderer: { content: { videoWithContextRenderer: {
        videoId: `fixture-${index}`,
        title: { runs: [{ text: `Video ${index}` }] },
        shortBylineText: { runs: [{ text: `Channel ${index}`, navigationEndpoint: {
          browseEndpoint: { browseId: `TEST${index}`, canonicalBaseUrl: `/@fixture-${index}` },
        } }] },
        thumbnail: { thumbnails: [120, 360, 640].map((width) => ({
          width, height: width / 2, url: `https://example.invalid/thumb-${index}-${width}.jpg`,
        })) },
        menu: { items: [{ menuServiceItemRenderer: { text: { simpleText: 'Save' } } }] },
      } } },
    }
  })
  const home = JSON.stringify({ contents: { richGridRenderer: { contents: items } } })
  const search = JSON.stringify({ contents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: items } }] } } })
  const watch = JSON.stringify([{ playerResponse: {
    videoDetails: { title: 'Fixture video', videoId: 'fixture' },
    streamingData: { adaptiveFormats: Array.from({ length: 80 }, (_, index) => ({
      itag: index, mimeType: 'video/mp4', url: `https://example.invalid/content-${index}`, bitrate: index * 123456,
    })) },
    adPlacements: [{ adSlotRenderer: {} }],
  } }, { nextResponse: JSON.parse(home) }])
  const median = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)]
  function benchmark(name: string, input: () => any, variants: ((input: any) => unknown)[]) {
    assert.deepEqual(variants[0](input()), variants[1](input()))
    const samples = [[], []] as number[][]
    for (let round = 0; round < 35; round++) {
      for (const index of round % 2 ? [1, 0] : [0, 1]) {
        const fixture = input()
        const started = performance.now()
        variants[index](fixture)
        if (round >= 5) samples[index].push(performance.now() - started)
      }
    }
    const [oldTime, newTime] = samples.map(median)
    console.log(`${name.padEnd(25)} ${oldTime.toFixed(2)} ms → ${newTime.toFixed(2)} ms (${((1 - newTime / oldTime) * 100).toFixed(0)}% less)`)
  }
  for (const [name, rules] of [['Home, default', undefined], ['Home, 21 blocklist rules', blocklist]] as const) {
    benchmark(name, () => home, [
      (input) => JSON.parse(before.transformBrowseResponse(input, rules, options)),
      (input) => JSON.parse(transformBrowseResponse(input, rules, options)),
    ])
  }
  benchmark('Home, decoded XHR', () => JSON.parse(home), [
    (input) => JSON.parse(before.transformBrowseResponse(JSON.stringify(input), blocklist, options)),
    (input) => filterBrowseResponse(input, blocklist, options),
  ])
  benchmark('Search, default', () => search, [
    (input) => JSON.parse(before.transformSearchResponse(input, undefined, options)),
    (input) => JSON.parse(transformSearchResponse(input, undefined, options)),
  ])
  benchmark('Watch, decoded XHR', () => JSON.parse(watch), [
    (input) => JSON.parse(before.transformGetWatchResponse(JSON.stringify(input), options)),
    (input) => filterGetWatchResponse(input, options),
  ])
} finally {
  for (const name of ['intercept.ts', 'blocklist.ts']) rmSync(join(dir, name), { force: true })
  rmdirSync(dir)
}
