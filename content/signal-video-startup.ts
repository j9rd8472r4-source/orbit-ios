import { emit } from './utils'

type Stage = 'activation' | 'navigation' | 'documentResponse' | 'documentReady' | 'watchRequest' | 'watchDispatch' | 'responseHeaders' | 'watchParsed' | 'response' | 'playerReady' | 'buffering' | 'mediaLoad' | 'canPlay' | 'firstStall' | 'playing' | 'firstFrame' | 'continuous'
export type SignalWatchRequestTiming = { requested: number; dispatched?: number; headers?: number }
type Trace = {
  target: string
  started: number
  document: number
  cohort: 'cold' | 'subsequent'
  stages: Partial<Record<Stage, number>>
  hinted: boolean
}
type Player = HTMLElement & {
  getPlayerResponse?: () => { videoDetails?: { videoId?: string } }
  getVideoData?: () => { video_id?: string }
}
type PlayerResponse = {
  playabilityStatus?: { status?: string }
  videoDetails?: { videoId?: string }
  streamingData?: { formats?: { url?: string }[]; adaptiveFormats?: { url?: string; mimeType?: string }[] }
}

const config = (window as Window & {
  NouTubeSignalStartup?: { traceTimeoutMs: number; hintIntervalMs: number; secondaryWaitMs: number }
}).NouTubeSignalStartup
const traceKey = 'signal:pending-video'
const seenKey = 'signal:video-seen'
const hintKey = 'signal:connection-hint'
let selection: Trace | undefined
let pointer: { target: string; time: number } | undefined
let timeout: ReturnType<typeof setTimeout>
let pendingFrame: { video: HTMLVideoElement; handle: number } | undefined
let firstMediaTime = -1
let continuityStart = -1
let sawFrame = false
let frameAttempts = 0
let lastHintAt = 0
const validVideoId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id)

function absoluteTime(time = performance.now()) {
  return performance.timeOrigin + time
}

function getSession(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

function setSession(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch {}
}

function targetId(url: URL) {
  if (!['m.youtube.com', 'www.youtube.com', 'youtube.com'].includes(url.hostname)) return
  const id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:shorts|live)\/([^/]+)$/)?.[1]
  return validVideoId(id) ? id : undefined
}

function currentId() {
  return targetId(new URL(location.href))
}

function cancelFrame() {
  if (pendingFrame) pendingFrame.video.cancelVideoFrameCallback?.(pendingFrame.handle)
  pendingFrame = undefined
}

function finish(result: 'frame' | 'timeout' | 'superseded' | 'unsupported' | 'media-error') {
  if (!selection) return
  clearTimeout(timeout)
  cancelFrame()
  const trace = selection
  selection = undefined
  setSession(traceKey, null)
  emit('signal-metric', { kind: 'video-startup', value: {
    cohort: trace.cohort,
    route: trace.document === performance.timeOrigin ? 'in-page' : 'document',
    result: trace.stages.firstFrame === undefined ? result : 'frame',
    hinted: trace.hinted,
    stages: trace.stages,
  } })
  emit('signal-selection-priority', { tap: trace.started, phase: 'finished' })
}

function startTrace(trace: Trace) {
  selection = trace
  emit('signal-selection-priority', { tap: trace.started, phase: 'start' })
  firstMediaTime = continuityStart = -1
  frameAttempts = 0
  timeout = setTimeout(() => finish('timeout'), Math.max(0, config!.traceTimeoutMs - (absoluteTime() - trace.started)))
}

function stage(name: Stage, at = absoluteTime()) {
  if (!selection || selection.stages[name] !== undefined || at < selection.started) return
  selection.stages[name] = at - selection.started
}

function responseOrigin(data: PlayerResponse) {
  const adaptive = data.streamingData?.adaptiveFormats
  const candidates = [Array.isArray(adaptive) ? adaptive.find((format) =>
    typeof format?.mimeType === 'string' && format.mimeType.startsWith('video/') && format.url)?.url : undefined,
  data.streamingData?.formats?.[0]?.url]
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue
    try {
      const url = new URL(candidate)
      if (url.protocol === 'https:' && url.hostname.endsWith('.googlevideo.com') &&
          !url.username && !url.password && !url.port) return url.origin
    } catch {}
  }
}

// Observe only the successful response NouTube already receives for the
// selected video. This hint opens a connection; it never downloads media.
export function noteSignalPlayerResponse(data: PlayerResponse, timing?: SignalWatchRequestTiming) {
  if (timing && typeof data?.videoDetails?.videoId === 'string') {
    ;(window as any).SignalBenchmarkResponse?.(data.videoDetails.videoId, timing)
  }
  if (data?.playabilityStatus?.status === 'OK') rememberMediaOrigin(responseOrigin(data))
  if (!selection || data?.videoDetails?.videoId !== selection.target) return
  if (timing && absoluteTime(timing.requested) >= selection.started && selection.stages.watchParsed === undefined) {
    stage('watchRequest', absoluteTime(timing.requested))
    if (timing.dispatched !== undefined) stage('watchDispatch', absoluteTime(timing.dispatched))
    if (timing.headers !== undefined) stage('responseHeaders', absoluteTime(timing.headers))
    stage('watchParsed')
  }
  stage('response')
  if (data.playabilityStatus?.status !== 'OK' || selection.hinted ||
      absoluteTime() - Math.max(lastHintAt, Number(getSession(hintKey))) < config!.hintIntervalMs ||
      document.visibilityState !== 'visible' || window.NouTubeBackground ||
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true) return
  try {
    const origin = responseOrigin(data)
    if (!origin || !document.head) return
    const hint = document.createElement('link')
    if (!hint.relList?.supports?.('preconnect')) return
    hint.rel = 'preconnect'
    hint.href = origin
    hint.crossOrigin = 'anonymous'
    document.head.appendChild(hint)
    setTimeout(() => hint.remove(), config!.hintIntervalMs)
    lastHintAt = absoluteTime()
    setSession(hintKey, String(lastHintAt))
    selection.hinted = true
  } catch {}
}

// 4.7, from original Signal's "a finger landing on a card starts work before the tap": the media
// hosts of recent videos are kept across launches, and connections to them open at launch and on
// touch-down on a video link. Connections only; no media is requested, nothing is played.
const originsKey = 'signal:media-origins'
let lastWarmAt = 0
function storedOrigins(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(originsKey) || '[]')
    return Array.isArray(value) ? value.filter((origin) => typeof origin === 'string' &&
      /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.googlevideo\.com$/.test(origin)).slice(0, 3) : []
  } catch { return [] }
}
function rememberMediaOrigin(origin: string | undefined) {
  if (!origin) return
  try { localStorage.setItem(originsKey, JSON.stringify([origin, ...storedOrigins().filter((o) => o !== origin)].slice(0, 3))) } catch {}
}
export function warmMediaOrigins() {
  const now = Date.now()
  if (now - lastWarmAt < 20_000 || !document.head || window.NouTubeBackground ||
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true) return
  lastWarmAt = now
  for (const origin of storedOrigins()) {
    const hint = document.createElement('link')
    if (!hint.relList?.supports?.('preconnect')) return
    hint.rel = 'preconnect'
    hint.href = origin
    hint.crossOrigin = 'anonymous'
    document.head.appendChild(hint)
    setTimeout(() => hint.remove(), 20_000)
  }
}

export function noteSignalWatchNavigation(url: string) {
  if (!selection) return
  try {
    if (targetId(new URL(url, location.href)) === selection.target) stage('navigation')
  } catch {}
}

function anchorId(event: Event) {
  const anchor = event.composedPath().find((node) => node instanceof HTMLAnchorElement) as HTMLAnchorElement | undefined
  if (!anchor || anchor.origin !== location.origin || anchor.target && anchor.target !== '_self' || anchor.download) return
  return targetId(new URL(anchor.href))
}

function matchesVideo(video: HTMLVideoElement) {
  if (!selection || !video.isConnected || window.NouTubeBackground || document.visibilityState !== 'visible' ||
      currentId() !== selection.target) return false
  const player = video.closest<Player>('#movie_player, #shorts-player')
  if (!player || player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')) return false
  const details = player.getPlayerResponse?.()?.videoDetails?.videoId ?? player.getVideoData?.()?.video_id
  return details === selection.target
}

function armFrame(video: HTMLVideoElement) {
  if (!selection || selection.stages.firstFrame !== undefined || !video.requestVideoFrameCallback ||
      frameAttempts >= 4 || pendingFrame?.video === video) return
  cancelFrame()
  const trace = selection
  const handle = video.requestVideoFrameCallback((now, frame) => {
    pendingFrame = undefined
    if (selection !== trace) return
    if (!matchesVideo(video)) {
      frameAttempts++
      armFrame(video)
      return
    }
    sawFrame = true
    setSession(seenKey, '1')
    firstMediaTime = continuityStart = frame.mediaTime
    const frameTime = Number.isFinite(frame.expectedDisplayTime) ? frame.expectedDisplayTime : now
    stage('firstFrame', absoluteTime(frameTime))
    emit('signal-selection-priority', { tap: trace.started, phase: 'frame' })
  })
  pendingFrame = { video, handle }
}

export function installSignalVideoStartup() {
  if (!config || window !== window.top) return
  try {
    const saved = JSON.parse(getSession(traceKey) || 'null') as Trace | null
    const age = saved ? absoluteTime() - saved.started : -1
    if (saved && saved.target === currentId() && saved.document !== performance.timeOrigin &&
        age >= 0 && age < config.traceTimeoutMs) {
      startTrace({ ...saved, stages: { activation: saved.stages?.activation }, hinted: false })
      stage('navigation', performance.timeOrigin)
      const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
      if (navigation?.responseStart) stage('documentResponse', absoluteTime(navigation.responseStart))
      const restored = selection
      const markReady = () => { if (selection === restored) stage('documentReady') }
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markReady, { once: true })
      else if (document.readyState) markReady()
    }
  } catch {}
  setSession(traceKey, null)
  ;(window as any).SignalBeginFallback = (target: string, started: number) => {
    if (!validVideoId(target) || !Number.isFinite(started)) return
    const trace: Trace = { target, started, document: performance.timeOrigin,
      cohort: sawFrame || getSession(seenKey) ? 'subsequent' : 'cold', stages: {}, hinted: false }
    setSession(traceKey, JSON.stringify(trace))
  }

  window.addEventListener('pagehide', () => {
    clearTimeout(timeout)
    cancelFrame()
    selection = undefined
  })

  document.addEventListener('pointerup', (event) => {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0) return
    const target = anchorId(event)
    pointer = target ? { target, time: absoluteTime(event.timeStamp) } : undefined
  }, { capture: true, passive: true })
  document.addEventListener('click', (event) => {
    if (!event.isTrusted || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const target = anchorId(event)
    if (!target || target === currentId()) return
    const clicked = absoluteTime(event.timeStamp)
    const tap = pointer?.target === target && clicked - pointer.time >= 0 && clicked - pointer.time < 500 ?
      pointer.time : clicked
    pointer = undefined
    finish('superseded')
    const trace: Trace = {
      target, started: tap, document: performance.timeOrigin,
      cohort: sawFrame || getSession(seenKey) ? 'subsequent' : 'cold', stages: { activation: clicked - tap }, hinted: false,
    }
    startTrace(trace)
    setSession(traceKey, JSON.stringify(trace))
  }, { capture: true, passive: true })

  function onMedia(event: Event) {
    const video = event.target
    if (!selection || !(video instanceof HTMLVideoElement) || !video.closest('#movie_player, #shorts-player')) return
    if (currentId() !== selection.target) return
    const at = absoluteTime(event.timeStamp)
    if (event.type === 'loadstart' || event.type === 'waiting' || event.type === 'stalled') stage('buffering', at)
    if (event.type === 'loadstart') stage('mediaLoad', at)
    if (event.type === 'stalled') stage('firstStall', at)
    if (event.type === 'canplay') stage('canPlay', at)
    if (event.type === 'loadstart' || event.type === 'loadedmetadata' || event.type === 'loadeddata' ||
        event.type === 'play' || event.type === 'playing') armFrame(video)
    if (!matchesVideo(video)) return
    if (event.type === 'loadedmetadata' || event.type === 'loadeddata' || event.type === 'playing') stage('playerReady', at)
    if (event.type === 'playing') {
      stage('playing', at)
      if (!video.requestVideoFrameCallback) finish('unsupported')
      return
    }
    if (event.type === 'error') finish('media-error')
    if (event.type === 'waiting' || event.type === 'seeking') continuityStart = -1
    if (event.type === 'timeupdate' && firstMediaTime >= 0 && !video.paused && !video.seeking && video.readyState >= 3) {
      if (continuityStart < 0) continuityStart = video.currentTime
      if (video.currentTime - continuityStart >= 0.5) {
        stage('continuous', at)
        finish('frame')
      }
    }
  }
  for (const event of ['loadstart', 'waiting', 'stalled', 'loadedmetadata', 'loadeddata', 'canplay', 'play',
    'playing', 'error', 'seeking', 'timeupdate']) document.addEventListener(event, onMedia, true)
}

// Metadata and playback controls remain ready during buffering. Optional
// work gets a bounded delay so a failed/stalled video cannot starve it.
export function afterSignalStartup(video: HTMLVideoElement | null, task: () => void) {
  if (!config || !video) {
    task()
    return () => {}
  }
  let ready = false
  let frame: number | undefined
  const cancel = () => {
    clearTimeout(fallback)
    if (frame !== undefined) cancelAnimationFrame(frame)
    video.removeEventListener('playing', schedule)
    ready = true
  }
  const run = () => {
    if (ready) return
    cancel()
    task()
  }
  const schedule = () => {
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(run) })
  }
  const fallback = setTimeout(run, config.secondaryWaitMs)
  if (!video.paused && video.readyState >= 3) schedule()
  else video.addEventListener('playing', schedule, { once: true })
  return cancel
}
