const markers = [
  'preload-yield-to-selection',
  'launch', 'script-failed', 'content-injected', 'navigation-start', 'navigation-commit',
  'navigation-finish', 'web-process-ended', 'active', 'background', 'play-attempt',
  'pause', 'ended', 'ad-marker', 'auth-page', 'playing-unpaired', 'stall-interrupted',
  'playback-progress', 'shell-mounted', 'preload-attempt', 'preload-selected', 'preload-fallback',
  'preload-timeout', 'preload-cancelled', 'preload-restricted', 'preload-media-error', 'preload-expired', 'preload-memory-warning', 'preload-budget',
  'preload-selected-partial', 'preload-replaced',
  'preload-miss-none', 'preload-miss-other', 'preload-miss-early', 'preload-miss-expired',
  'pip-enter', 'pip-enter-background', 'pip-exit', 'pip-exit-background', 'fullscreen-enter', 'fullscreen-exit',
  'player-owner-spare', 'player-owner-primary',
] as const

const timings = [
  'asset-ready', 'script-ready', 'home-content', 'playing', 'stall', 'startup-interrupted', 'selection-playing',
  'web-first-byte', 'web-dom-ready', 'search-response', 'watch-response', 'browse-filter', 'search-filter', 'watch-filter',
  'foreground-frame',
] as const
const statuses = ['WIFI', 'CELLULAR', 'WIRED', 'OFFLINE', 'OTHER'] as const
const errors = ['navigation-error', 'navigation-http', 'media-error', 'player-http'] as const

const startupStages = ['activation', 'navigation', 'documentResponse', 'documentReady', 'watchRequest', 'watchDispatch', 'responseHeaders', 'watchParsed', 'response', 'playerReady', 'buffering', 'mediaLoad', 'canPlay', 'firstStall', 'playing', 'firstFrame', 'continuous'] as const
const startupResults = ['frame', 'timeout', 'superseded', 'unsupported', 'media-error'] as const
type VideoStartup = {
  cohort: 'cold' | 'subsequent'
  route: 'document' | 'in-page'
  result: typeof startupResults[number]
  hinted: boolean
  stages: Partial<Record<typeof startupStages[number], number>>
}
const preloadStates = ['loaded', 'ready', 'restricted', 'timeout', 'budget', 'media-error', 'evicted', 'play-rejected', 'frame', 'playing-proxy', 'continuous'] as const
const preloadStages = ['responseHeaders', 'loadstart', 'loadedmetadata', 'canplay', 'stalled', 'playerReady', 'bufferReady'] as const
type PreloadSample = {
  state: typeof preloadStates[number]
  elapsedMs?: number
  latencyMs?: number
  promotionMs?: number
  requests?: number
  visibleBytes?: number
  status?: number
  partial?: boolean
  early?: boolean
  stages: Partial<Record<typeof preloadStages[number], number>>
}
type DiagnosticKind = typeof markers[number] | typeof timings[number] | typeof errors[number] | 'network' | 'video-startup' | 'preload-sample'
export type DiagnosticEvent = { at: number; kind: DiagnosticKind; value?: number | string | VideoStartup | PreloadSample; build?: string }
export const DIAGNOSTIC_LIMIT = 1600
export const DIAGNOSTIC_RETENTION = 14 * 86400_000

function inList(list: readonly string[], entry: unknown): entry is typeof list[number] {
  return typeof entry === 'string' && list.includes(entry)
}

export function diagnosticEvent(kind: unknown, value: unknown, at: number): DiagnosticEvent | undefined {
  if (!Number.isSafeInteger(at) || at <= 0) return
  if (inList(markers, kind)) return { at, kind: kind as DiagnosticKind }
  if (kind === 'video-startup') {
    const sample = sanitizeVideoStartup(value)
    if (sample) return { at, kind, value: sample }
    return
  }
  if (kind === 'preload-sample') {
    const sample = sanitizePreload(value)
    if (sample) return { at, kind, value: sample }
    return
  }
  if (kind === 'network' && inList(statuses, value)) return { at, kind, value }
  if (typeof value !== 'number' || !Number.isFinite(value)) return
  if (inList(timings, kind) && value >= 0 && value <= 3600_000) {
    return { at, kind: kind as DiagnosticKind, value: Math.round(value) }
  }
  if (!Number.isInteger(value)) return
  if (kind === 'media-error' && value >= 1 && value <= 4) return { at, kind, value }
  if ((kind === 'navigation-http' || kind === 'player-http') && value >= 400 && value <= 599) return { at, kind, value }
  if (kind === 'navigation-error' && Math.abs(value) <= 100_000) return { at, kind, value }
}

function sanitizeVideoStartup(value: unknown): VideoStartup | undefined {
  if (!value || typeof value !== 'object') return
  const sample = value as Partial<VideoStartup>
  const { cohort, route, result } = sample
  if ((cohort !== 'cold' && cohort !== 'subsequent') || (route !== 'document' && route !== 'in-page') ||
      !result || !startupResults.includes(result)) return
  const stages: VideoStartup['stages'] = {}
  for (const name of startupStages) {
    const ms = sample.stages?.[name]
    if (typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && ms <= 60_000) stages[name] = Math.round(ms)
  }
  if ((result === 'frame') !== (stages.firstFrame !== undefined)) return
  return { cohort, route, result, hinted: sample.hinted === true, stages }
}

function sanitizePreload(value: unknown): PreloadSample | undefined {
  if (!value || typeof value !== 'object') return
  const sample = value as Partial<PreloadSample>
  if (!sample.state || !preloadStates.includes(sample.state)) return
  const safe: PreloadSample = { state: sample.state, stages: {} }
  const bounded = (n: unknown, max: number) =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : undefined
  safe.elapsedMs = bounded(sample.elapsedMs, 60_000)
  safe.requests = bounded(sample.requests, 20_000)
  safe.visibleBytes = bounded(sample.visibleBytes, 2_000_000_000)
  if (sample.state === 'frame' || sample.state === 'playing-proxy' || sample.state === 'continuous') {
    safe.latencyMs = bounded(sample.latencyMs, 30_000)
    safe.promotionMs = bounded(sample.promotionMs, 30_000)
    if (safe.latencyMs === undefined) return
    if (sample.partial === true) safe.partial = true
    if (sample.early === true) safe.early = true
  }
  if (sample.state === 'restricted' && [401, 403, 429].includes(sample.status ?? 0)) safe.status = sample.status
  for (const name of preloadStages) safe.stages[name] = bounded(sample.stages?.[name], 60_000)
  return safe
}

export function summarizeSignalPreload(events: DiagnosticEvent[]) {
  const count = (kind: DiagnosticKind) => events.filter((event) => event.kind === kind).length
  const samples = events.flatMap(({ kind, value }) =>
    kind === 'preload-sample' && value && typeof value === 'object' && 'state' in value ? [value] : [])
  const frameTimes = (partial: boolean) => samples.flatMap((sample) =>
    sample.state === 'frame' && sample.latencyMs !== undefined && (sample.partial === true) === partial ? [sample.latencyMs] : [])
    .sort((a, b) => a - b)
  const median = (values: number[]) => !values.length ? null : values.length % 2 ?
    values[Math.floor(values.length / 2)] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2
  const frames = frameTimes(false)
  const partialFrames = frameTimes(true)
  const attempts = count('preload-attempt')
  const partialSelected = count('preload-selected-partial')
  const selected = count('preload-selected') + partialSelected
  const ordinaryTraces = count('video-startup')
  const fallbacks = count('preload-fallback')
  const ready = samples.filter((sample) => sample.state === 'ready').length
  const measuredSelections = ordinaryTraces + selected - Math.min(fallbacks, ordinaryTraces, selected)
  return {
    attempts, ready, selected, ordinaryTraces, fallbacks,
    preparationRate: attempts ? ready / attempts : null,
    observedPromotionRate: measuredSelections ? selected / measuredSelections : null,
    exactFrames: frames.length, medianMs: median(frames),
    worstMs: frames.at(-1) ?? null,
    partialSelected, partialFrames: partialFrames.length, partialMedianMs: median(partialFrames),
    partialWorstMs: partialFrames.at(-1) ?? null,
    earlyHandovers: samples.filter((sample) => sample.state === 'frame' && sample.early === true).length, replaced: count('preload-replaced'),
    misses: {
      noCandidate: count('preload-miss-none'), otherCandidates: count('preload-miss-other'),
      notLoadedYet: count('preload-miss-early'), expired: count('preload-miss-expired'),
    },
    networkRestrictions: count('preload-restricted'), memoryWarnings: count('preload-memory-warning'),
    resourceCoverage: 'WebKit Resource Timing only. Requests and visible transfer bytes are lower bounds.',
  }
}

export function summarizeVideoStartup(events: DiagnosticEvent[]) {
  const samples = events.flatMap((event) =>
    event.kind === 'video-startup' && event.value && typeof event.value === 'object' && 'cohort' in event.value ? [event.value] : [])
  const group = (entries: VideoStartup[]) => {
    const values = entries.flatMap((sample) => sample.stages.firstFrame === undefined ? [] : [sample.stages.firstFrame])
      .sort((a, b) => a - b)
    const middle = Math.floor(values.length / 2)
    const median = !values.length ? null : values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2
    return { attempts: entries.length, measuredFrames: values.length, medianMs: median, worstMs: values.at(-1) ?? null }
  }
  return {
    cold: group(samples.filter((sample) => sample.cohort === 'cold')),
    subsequent: group(samples.filter((sample) => sample.cohort === 'subsequent')),
    connectionHintSent: group(samples.filter((sample) => sample.hinted)),
    noConnectionHint: group(samples.filter((sample) => !sample.hinted)),
  }
}

export function summarizeOrdinaryStartup(events: DiagnosticEvent[]) {
  const samples = events.flatMap(({ kind, value }) =>
    kind === 'video-startup' && value && typeof value === 'object' && 'cohort' in value ? [value] : [])
  const distribution = (entries: VideoStartup[]) => {
    const measured = (stage: typeof startupStages[number]) => entries.flatMap(({ stages }) =>
      stages[stage] === undefined ? [] : [stages[stage]]).sort((a, b) => a - b)
    const frames = measured('firstFrame')
    const quantile = (values: number[], q: number) => values[Math.ceil(values.length * q) - 1] ?? null
    const median = (values: number[]) => values.length
      ? (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2 : null
    const share = (threshold: number) => entries.length
      ? frames.filter((value) => value <= threshold).length / entries.length : null
    return {
      attempts: entries.length, frames: frames.length, noFrame: entries.length - frames.length,
      minMs: frames[0] ?? null, medianMs: median(frames), p75Ms: quantile(frames, 0.75),
      p90Ms: quantile(frames, 0.9), p95Ms: quantile(frames, 0.95), maxMs: frames.at(-1) ?? null,
      within1s: share(1000), within2s: share(2000), within3s: share(3000), within5s: share(5000),
      stages: Object.fromEntries(startupStages.map((stage) => {
        const values = measured(stage)
        return [stage, { count: values.length, medianMs: median(values), p95Ms: quantile(values, 0.95) }]
      })),
    }
  }
  const eligible = samples.filter(({ result }) => result !== 'superseded')
  return {
    superseded: samples.length - eligible.length,
    cold: distribution(eligible.filter(({ cohort }) => cohort === 'cold')),
    subsequent: distribution(eligible.filter(({ cohort }) => cohort === 'subsequent')),
    document: distribution(eligible.filter(({ route }) => route === 'document')),
    inPage: distribution(eligible.filter(({ route }) => route === 'in-page')),
  }
}

export function retainedDiagnostics(input: unknown, now: number): DiagnosticEvent[] {
  if (!Array.isArray(input)) return []
  const oldest = now - DIAGNOSTIC_RETENTION
  return input.slice(-DIAGNOSTIC_LIMIT).flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object' || candidate.at < oldest || candidate.at > now) return []
    const event = diagnosticEvent(candidate.kind, candidate.value, candidate.at)
    if (!event) return []
    const build = typeof candidate.build === 'string' && /^[0-9]{1,8}$/.test(candidate.build) ? candidate.build : undefined
    return [build ? { ...event, build } : event]
  })
}

// Every measured tap, prepared or not: the distribution the user feels.
export function summarizeTapLatency(events: DiagnosticEvent[]) {
  const values = events.flatMap(({ kind, value }) => {
    if (!value || typeof value !== 'object') return []
    if (kind === 'video-startup' && 'cohort' in value && value.stages.firstFrame !== undefined) return [value.stages.firstFrame]
    if (kind === 'preload-sample' && 'state' in value && value.state === 'frame' && value.latencyMs !== undefined) return [value.latencyMs]
    return []
  }).sort((a, b) => a - b)
  const at = (q: number) => values.length ? values[Math.min(values.length - 1, Math.ceil(q * values.length) - 1)] : null
  const share = (test: (ms: number) => boolean) => values.length ? values.filter(test).length / values.length : null
  return {
    taps: values.length, medianMs: at(0.5), p90Ms: at(0.9), p95Ms: at(0.95), worstMs: values.at(-1) ?? null,
    within1s: share((ms) => ms <= 1_000), within3s: share((ms) => ms <= 3_000), over5s: share((ms) => ms > 5_000),
  }
}
