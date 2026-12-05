export const signalPreloadPolicy = {
  prepareMs: 14_000,
  readyMs: 20_000,
  cooldownMs: 45_000,
  restrictionMs: 5 * 60_000,
  fallbackMs: 2_500,
  bufferedSeconds: 0.75,
  visibleByteLimit: 6 * 1024 * 1024,
  visibleRequestLimit: 100,
}

export function plainWatchId(input: string, allowPlayerParameters = false) {
  try {
    const url = new URL(input)
    if (url.origin !== 'https://m.youtube.com' || url.pathname !== '/watch' || url.hash ||
        url.username || url.password || url.searchParams.getAll('v').length !== 1 ||
        [...url.searchParams.keys()].some((key) => !['v', 'si', 'feature', ...(allowPlayerParameters ? ['pp'] : [])].includes(key))) return
    const id = url.searchParams.get('v')
    if (id && /^[\w-]{11}$/.test(id)) return id
  } catch {}
}

export function bufferedAhead(ranges: TimeRanges, at: number) {
  for (let index = 0; index < ranges.length; index++) {
    if (ranges.start(index) <= at + 0.05 && ranges.end(index) > at) return ranges.end(index) - at
  }
  return 0
}
