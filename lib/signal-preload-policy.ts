export const signalPreloadPolicy = {
  // 4.5: long enough for a slow ordinary start to finish buffering before the tap.
  prepareMs: 25_000,
  readyMs: 60_000,
  // From accepting one attempt to the next. A newer dwell replaces an unselected candidate.
  cooldownMs: 3_000,
  pollMs: 500,
  dwellMs: 600,
  offerGapMs: 1_500,
  // Buffer the watched video must have ahead before it shares bandwidth with a candidate.
  watchBufferedSeconds: 2,
  restrictionMs: 5 * 60_000,
  // Only for fully buffered promotions; a partial one follows the page like an ordinary start.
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

// Spare views rotate: one plays the selected video while the others prepare the next likely ones.
export const SPARE_VIEWS = 3
export type PreparedSlot = { id: string; token: number; phase: 'preparing' | 'ready' | 'active'; until: number; slot: number; partial?: boolean }
export type Slots = readonly (PreparedSlot | undefined)[]
export const activeSlot = (slots: Slots) => slots.find((value) => value?.phase === 'active')
export const pendingSlots = (slots: Slots) => slots.filter((value): value is PreparedSlot => Boolean(value) && value!.phase !== 'active')

// The view a new candidate takes: a free one, else the oldest unselected candidate that is no longer offered.
export function slotForOffer(slots: Slots, id: string, keep: readonly string[] = []): number | undefined {
  if (slots.some((value) => value?.id === id)) return
  for (let slot = 0; slot < SPARE_VIEWS; slot++) if (!slots[slot]) return slot
  return pendingSlots(slots).filter((value) => !keep.includes(value.id)).sort((a, b) => a.token - b.token)[0]?.slot
}

// 'ready' hands over buffered media; 'partial' hands over a page that is still loading the same video.
export function promotionFor(slots: Slots, id: string, now: number): 'ready' | 'partial' | undefined {
  const pending = pendingSlots(slots).find((value) => value.id === id && value.until > now)
  return pending && (pending.phase === 'ready' ? 'ready' : 'partial')
}
