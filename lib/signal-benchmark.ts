// Public, fixed corpus. Each video is used once to avoid a preceding trial warming that video.
export const benchmarkVideos = [
  'jNQXAC9IVRw', 'aqz-KE-bpKQ', '4czjS9h4Fpg', 'aircAruvnKk',
  'dQw4w9WgXcQ', 'QH2-TGUlwu4', 'uD4izuDMUQA', '5qap5aO4i9I',
  'M7lc1UVf-VE', 'eI4an8aSsgw', 'TqTUCjkeR1U', 'oHg5SJYRHA0',
  'y6120QOlsfU', '9bZkp7q19f0', 'gGdGFtwCNBE', 'mAKsZ26SabQ',
  'N3AkSS5hXMA', 'kJQP7kiw5Fk', 'C0DPdy98e4c', 'Rr4xpm4rFbc',
  'Zi_XLOBDo_Y', 'hT_nvWreIhg', 'nfs8NYg7yQM', 'tAGnKpE4NCI',
]

export const trialMs = 15_000
export const sessionMs = 9 * 60_000
export const selectionLeadMs = 2_500
const cohorts = [
  { site: 'mobile', preparation: false, filtering: false },
  { site: 'desktop', preparation: false, filtering: false },
  { site: 'mobile', preparation: true, filtering: false },
  { site: 'desktop', preparation: false, filtering: true },
  { site: 'mobile', preparation: false, filtering: true },
  { site: 'mobile', preparation: true, filtering: true },
] as const

export const cohortFor = (index: number) => cohorts[(index + Math.floor(index / cohorts.length)) % cohorts.length]
export const isBenchmarkRestriction = (type: string, data: any) =>
  (type === 'signal-bench' && data?.event === 'restriction') ||
  (type === 'signal-preload-state' && data?.state === 'restricted') ||
  (type === 'signal-metric' && (data?.kind === 'auth-page' ||
    (['player-http', 'navigation-http'].includes(data?.kind) && [401, 403, 429].includes(data?.value))))

const allowedStages = new Set(['navigation-start', 'navigation-commit', 'navigation-finish', 'documentResponse',
  'documentReady', 'watchRequest', 'watchHeaders', 'watchParsed', 'mediaRequest', 'mediaHeaders', 'mediaLoad', 'metadata',
  'canPlay', 'waiting', 'stalled', 'playing', 'playTap', 'adStart', 'adFirstFrame', 'adEnd', 'firstFrame'])

export function benchmarkStage(stages: Record<string, number>, name: unknown, at: unknown, tap: number) {
  if (typeof name !== 'string' || !allowedStages.has(name) || typeof at !== 'number' || !Number.isFinite(at)) return
  const elapsed = Math.round(at - tap)
  if (elapsed >= -100 && elapsed <= trialMs && stages[name] === undefined) stages[name] = Math.max(0, elapsed)
}
