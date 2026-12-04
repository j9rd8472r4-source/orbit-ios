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

type DiagnosticKind = typeof markers[number] | typeof timings[number] | typeof errors[number] | 'network'
export type DiagnosticEvent = { at: number; kind: DiagnosticKind; value?: number | string; build?: string }
export const DIAGNOSTIC_LIMIT = 1600
export const DIAGNOSTIC_RETENTION = 14 * 86400_000

function inList(list: readonly string[], entry: unknown): entry is typeof list[number] {
  return typeof entry === 'string' && list.includes(entry)
}

export function diagnosticEvent(kind: unknown, value: unknown, at: number): DiagnosticEvent | undefined {
  if (!Number.isSafeInteger(at) || at <= 0) return
  if (inList(markers, kind)) return { at, kind: kind as DiagnosticKind }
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
