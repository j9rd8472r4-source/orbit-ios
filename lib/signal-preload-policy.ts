export const signalPreloadPolicy = {
  // 4.5: long enough for a slow ordinary start to finish buffering before the tap.
  prepareMs: 25_000,
  // 4.6: a ready candidate stays useful while the user scrolls back to it; promotion rechecks the buffer anyway.
  readyMs: 180_000,
  // From accepting one attempt to the next. A newer dwell replaces an unselected candidate.
  cooldownMs: 3_000,
  pollMs: 500,
  dwellMs: 600,
  offerGapMs: 1_500,
  // Buffer the watched video must have ahead before it shares bandwidth with a candidate.
  watchBufferedSeconds: 2,
  restrictionMs: 5 * 60_000,
  bufferedSeconds: 0.75,
  visibleByteLimit: 6 * 1024 * 1024,
  visibleRequestLimit: 100,
  selectionPriorityMs: 30_000,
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
// 4.6: one playing view and up to three prepared ones.
export const SPARE_VIEWS = 4
export type PreparedSlot = { id: string; token: number; phase: 'preparing' | 'ready' | 'active'; until: number; slot: number; partial?: boolean; loaded?: boolean; committed?: boolean }
export type Slots = readonly (PreparedSlot | undefined)[]
export const activeSlot = (slots: Slots) => slots.find((value) => value?.phase === 'active')
export const pendingSlots = (slots: Slots) => slots.filter((value): value is PreparedSlot => Boolean(value) && value!.phase !== 'active')

// The view a new candidate takes: a free one, else the oldest unselected candidate that is no longer offered.
export function slotForOffer(slots: Slots, id: string, keep: readonly string[] = []): number | undefined {
  if (slots.some((value) => value?.id === id)) return
  for (let slot = 0; slot < SPARE_VIEWS; slot++) if (!slots[slot]) return slot
  return pendingSlots(slots).filter((value) => !keep.includes(value.id)).sort((a, b) => a.token - b.token)[0]?.slot
}

// Every prepared choice can take a tap. In the desktop fixture even a page 10% into loading beat
// the in-page route; exports flag such early handovers so the iPhone can confirm or refute that.
export const armedSlots = (slots: Slots) => pendingSlots(slots).filter((value) =>
  value.phase === 'ready' || value.loaded || value.committed)

// Reserve the first connection for the likely selection; keep the larger
// pool available on a warm Wi-Fi/wired session. Cellular stays single-flight.
export function preparationCapacity(network: string, hasPlayed: boolean) {
  return hasPlayed && (network === 'WIFI' || network === 'WIRED') ? SPARE_VIEWS - 1 : 1
}

export function preparationLoads(slots: Slots, started: ReadonlySet<number>) {
  return pendingSlots(slots).filter((value) => value.phase === 'preparing' && !started.has(value.token))
}

// 'ready' hands over buffered media; 'partial' hands over a page that is still loading the same video.
export function promotionFor(slots: Slots, id: string, now: number): 'ready' | 'partial' | undefined {
  const pending = armedSlots(slots).find((value) => value.id === id && value.until > now)
  return pending && (pending.phase === 'ready' ? 'ready' : 'partial')
}
