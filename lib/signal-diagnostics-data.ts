const markers = [
  'launch', 'script-failed', 'content-injected', 'navigation-start', 'navigation-commit',
  'navigation-finish', 'web-process-ended', 'active', 'background', 'play-attempt',
  'pause', 'ended', 'ad-marker', 'auth-page', 'playing-unpaired', 'stall-interrupted',
  'playback-progress', 'shell-mounted',
] as const

const timings = [
  'asset-ready', 'script-ready', 'home-content', 'playing', 'stall', 'startup-interrupted', 'selection-playing',
  'web-first-byte', 'web-dom-ready', 'search-response', 'watch-response', 'browse-filter', 'search-filter', 'watch-filter',
  'foreground-frame',
] as const
const statuses = ['WIFI', 'CELLULAR', 'WIRED', 'OFFLINE', 'OTHER'] as const
const errors = ['navigation-error', 'navigation-http', 'media-error', 'player-http'] as const

const startupStages = ['navigation', 'responseHeaders', 'response', 'playerReady', 'buffering', 'playing', 'firstFrame', 'continuous'] as const
const startupResults = ['frame', 'timeout', 'superseded', 'unsupported', 'media-error'] as const
type VideoStartup = {
  cohort: 'cold' | 'subsequent'
  route: 'document' | 'in-page'
  result: typeof startupResults[number]
  hinted: boolean
  stages: Partial<Record<typeof startupStages[number], number>>
}
type DiagnosticKind = typeof markers[number] | typeof timings[number] | typeof errors[number] | 'network' | 'video-startup'
export type DiagnosticEvent = { at: number; kind: DiagnosticKind; value?: number | string | VideoStartup; build?: string }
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

export function summarizeVideoStartup(events: DiagnosticEvent[]) {
  const samples = events.flatMap((event) =>
    event.kind === 'video-startup' && event.value && typeof event.value === 'object' ? [event.value] : [])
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
