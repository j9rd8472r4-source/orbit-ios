import { bufferedAhead, plainWatchId, signalPreloadPolicy } from '../lib/signal-preload-policy'
import { emit } from './utils'
import { signalMetric } from './signal-diagnostics'
import { warmMediaOrigins } from './signal-video-startup'

type Armed = { id: string; until: number }
type Spare = { id: string; token: number }
type Player = HTMLElement & { getVideoData?: () => { video_id?: string }; getPlayerResponse?: () => {
  videoDetails?: { videoId?: string }; playabilityStatus?: { status?: string }
} }
const root = window as typeof window & {
  SignalPreloadEnabled?: boolean
  SignalPrepared?: Armed[]
  SignalSpare?: Spare
  SignalParked?: boolean
  SignalPromote?: (tap: number, partial?: boolean) => Promise<boolean>
  NouTubeI?: Record<string, (...args: any[]) => unknown>
}
const report = (type: string, data: object) => emit(type, data)

export function installSignalPreload() {
  if (window !== window.top || !(window as any).NouTubeIOS) return
  watchPresentation()
  if (root.SignalSpare) return installSpare(root.SignalSpare)
  installPrimary()
}

// Picture-in-Picture and fullscreen transitions, with the app state and which view owns the player.
function watchPresentation() {
  let mode = 'inline'
  document.addEventListener('webkitpresentationmodechanged', (event) => {
    const video = event.target as HTMLVideoElement & { webkitPresentationMode?: string }
    const next = video.webkitPresentationMode
    if (!next || next === mode) return
    const background = window.NouTubeBackground === true
    if (next === 'picture-in-picture') signalMetric(background ? 'pip-enter-background' : 'pip-enter')
    else if (mode === 'picture-in-picture') signalMetric(background ? 'pip-exit-background' : 'pip-exit')
    if (next === 'fullscreen') signalMetric('fullscreen-enter')
    else if (mode === 'fullscreen') signalMetric('fullscreen-exit')
    if (next !== 'inline') signalMetric(root.SignalSpare ? 'player-owner-spare' : 'player-owner-primary')
    mode = next
  }, true)
}

// Taps and candidate offers. A promoted spare installs this too, so it can hand over to the next spare.
function installPrimary() {
  let previous = ''
  let since = 0
  let lastOffered = 0
  // Original Signal warmed the first cards of a list at once; the first offer on a page skips the dwell.
  let firstOffer = true
  let pointer: { id: string; at: number } | undefined
  const tapId = (event: Event) => {
    const link = event.composedPath().find((node) => node instanceof HTMLAnchorElement) as HTMLAnchorElement | undefined
    return link && !link.download && (!link.target || link.target === '_self') ? plainWatchId(link.href, true) : undefined
  }
  document.addEventListener('pointerdown', (event) => {
    if (event.isTrusted && event.isPrimary && tapId(event)) warmMediaOrigins()
  }, { capture: true, passive: true })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', warmMediaOrigins, { once: true })
  else warmMediaOrigins()
  document.addEventListener('pointerup', (event) => {
    if (!root.SignalPrepared?.length || !event.isTrusted || !event.isPrimary || event.button !== 0) return
    const id = tapId(event)
    pointer = id ? { id, at: performance.timeOrigin + event.timeStamp } : undefined
  }, { capture: true, passive: true })
  document.addEventListener('click', (event) => {
    if (!root.SignalPreloadEnabled || !event.isTrusted ||
        event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const id = tapId(event)
    if (!id) return
    if (!(root.SignalPrepared ?? []).some((armed) => armed.id === id && armed.until > Date.now())) {
      report('signal-preload-miss', { id })
      return
    }
    const click = performance.timeOrigin + event.timeStamp
    const tap = pointer?.id === id && click - pointer.at >= 0 && click - pointer.at < 500 ? pointer.at : click
    pointer = undefined
    root.SignalPrepared = []
    event.preventDefault()
    event.stopImmediatePropagation()
    report('signal-preload-tap', { id, tap })
  }, true)

  // The visible thumbnails of Home, search and watch recommendations, nearest the middle first,
  // once the view settles. Leave active starts and rebuffering alone.
  let scan: ReturnType<typeof setTimeout>
  const poll = () => {
    scan = setTimeout(poll, signalPreloadPolicy.pollMs)
    if (!root.SignalPreloadEnabled || window.NouTubeBackground ||
        !['/', '/results', '/watch'].includes(location.pathname)) return
    const current = plainWatchId(location.href, true)
    const player = document.querySelector<HTMLVideoElement>('#movie_player video')
    if (location.pathname === '/watch' && (!player || player.paused || player.readyState < 3 ||
        bufferedAhead(player.buffered, player.currentTime) < signalPreloadPolicy.watchBufferedSeconds)) return
    const ids: string[] = []
    for (const point of [0.45, 0.65, 0.3, 0.82]) {
      const anchor = document.elementFromPoint(innerWidth / 3, innerHeight * point)
        ?.closest<HTMLAnchorElement>('a[href]')
      const id = anchor && plainWatchId(anchor.href, true)
      if (id && id !== current && !ids.includes(id)) ids.push(id)
    }
    const key = ids.join()
    const now = Date.now()
    const armed = root.SignalPrepared ?? []
    if (key !== previous) {
      previous = key
      since = now
    } else if ((ids.length || current) && (!ids.length || ids.some((id) => !armed.some((entry) => entry.id === id))) &&
        (firstOffer || now - since >= signalPreloadPolicy.dwellMs) && now - lastOffered >= signalPreloadPolicy.offerGapMs) {
      firstOffer = false
      lastOffered = now
      report('signal-preload-offer', { ids, watching: Boolean(current) })
    }
  }
  poll()
  window.addEventListener('pagehide', () => clearTimeout(scan))
}

function installSpare({ id, token }: Spare) {
  const start = performance.now()
  const stats = { requests: 0, visibleBytes: 0 }
  const stages: Record<string, number> = {}
  let parked = true
  root.SignalParked = true
  let ready = false
  let networkFailure = 0
  let video: HTMLVideoElement | undefined
  const originalPlay = HTMLMediaElement.prototype.play
  const notify = root.NouTubeI
  if (notify) {
    for (const method of ['notify', 'notifyProgress']) {
      const original = notify[method]
      if (typeof original === 'function') notify[method] = (...args) => { if (!parked) return original.apply(notify, args) }
    }
  }
  HTMLMediaElement.prototype.play = function () {
    if (!parked) return originalPlay.call(this)
    this.preload = 'auto'
    return Promise.reject(new DOMException('Signal is preparing this video without autoplay.', 'NotAllowedError'))
  }
  const mark = (name: string) => { stages[name] ??= Math.max(0, Math.round(performance.now() - start)) }
  document.addEventListener('play', (event) => {
    if (parked && event.target instanceof HTMLMediaElement) event.target.pause()
  }, true)
  for (const event of ['loadstart', 'loadedmetadata', 'canplay', 'stalled']) {
    document.addEventListener(event, (e) => {
      if (!parked || !(e.target instanceof HTMLVideoElement)) return
      // A hidden spare must never be a Picture-in-Picture candidate (see the iOS bridge script).
      e.target.disablePictureInPicture = true
      e.target.removeAttribute('autopictureinpicture')
      if (e.target.closest('#movie_player')) mark(event)
    }, true)
  }

  const collect = (entries: PerformanceEntry[]) => {
    for (const entry of entries) {
      const timing = entry as PerformanceResourceTiming & { responseStatus?: number }
      stats.requests++
      stats.visibleBytes += timing.transferSize || 0
      if (timing.responseStatus === 429 || timing.responseStatus === 403) networkFailure ||= timing.responseStatus
    }
  }
  let observer: PerformanceObserver | undefined
  try {
    observer = new PerformanceObserver((entries) => collect(entries.getEntries()))
    observer.observe({ type: 'resource', buffered: true })
  } catch { observer?.disconnect(); observer = undefined }
  const send = (state: string, extra: object = {}) => {
    if (observer) collect(observer.takeRecords())
    else {
      const entries = performance.getEntriesByType('resource')
      stats.requests = 0
      stats.visibleBytes = 0
      collect(entries)
    }
    report('signal-preload-state', { token, state, elapsedMs: performance.now() - start, ...stats, stages, ...extra })
  }
  const matchingVideo = () => {
    const player = document.querySelector<Player>('#movie_player')
    const response = player?.getPlayerResponse?.()
    if (plainWatchId(location.href, true) !== id || !player || player.classList.contains('ad-showing') ||
        player.classList.contains('ad-interrupting') ||
        (response?.videoDetails?.videoId ?? player.getVideoData?.()?.video_id) !== id) return
    return player.querySelector<HTMLVideoElement>('video') ?? undefined
  }
  const check = () => {
    if (stats.requests >= signalPreloadPolicy.visibleRequestLimit || stats.visibleBytes >= signalPreloadPolicy.visibleByteLimit) {
      clearInterval(timer)
      send('budget')
      return
    }
    const response = document.querySelector<Player>('#movie_player')?.getPlayerResponse?.()
    const restriction = networkFailure || (response?.playabilityStatus?.status === 'LOGIN_REQUIRED' ? 401 : 0)
    if (restriction) {
      clearInterval(timer)
      send('restricted', { status: restriction })
      return
    }
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (navigation?.responseStart) stages.responseHeaders = Math.max(0, Math.round(navigation.responseStart))
    video = matchingVideo()
    if (video?.error) {
      clearInterval(timer)
      send('media-error')
      return
    }
    if (video) {
      // The page and its player exist: from here a handover beats starting over in the original view.
      if (stages.playerReady === undefined) { mark('playerReady'); send('loaded') }
      if (video.preload !== 'auto') video.preload = 'auto'
      if (!ready && video.paused && video.readyState >= 2 &&
          bufferedAhead(video.buffered, video.currentTime) >= signalPreloadPolicy.bufferedSeconds) {
        ready = true
        mark('bufferReady')
        send('ready')
      }
    }
    if (!ready && performance.now() - start >= signalPreloadPolicy.prepareMs - 250) {
      clearInterval(timer)
      send('timeout')
    }
  }
  const timer = setInterval(check, 250)
  window.addEventListener('pagehide', () => { clearInterval(timer); observer?.disconnect() }, { once: true })
  root.SignalPromote = async (tap, partial = false) => {
    clearInterval(timer)
    video = matchingVideo()
    // A buffer WebKit dropped is not a reason to start over elsewhere: this page still has the
    // player, so it continues here like a partial handover.
    partial ||= !ready || !video || bufferedAhead(video.buffered, video.currentTime) < signalPreloadPolicy.bufferedSeconds
    // Handed over before its player existed: the case that could lose to the original view's in-page route.
    const early = stages.playerReady === undefined
    if (video?.error) {
      send('evicted')
      observer?.disconnect()
      return false
    }
    parked = false
    root.SignalParked = false
    HTMLMediaElement.prototype.play = originalPlay
    window.dispatchEvent(new Event('signal-view-promoted'))
    installPrimary()
    const promotedAt = performance.timeOrigin + performance.now()
    // A page still loading may not have its video element yet; the site's own autoplay was refused while parked.
    for (const end = start + signalPreloadPolicy.prepareMs; !video && performance.now() < end;) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      video = matchingVideo()
    }
    if (!video) {
      send('evicted')
      observer?.disconnect()
      return false
    }
    const selected = video
    const frame = selected.requestVideoFrameCallback?.((now, metadata) => {
      if (matchingVideo() !== selected) return
      const display = performance.timeOrigin + (metadata.expectedDisplayTime || now)
      send('frame', { latencyMs: display - tap, promotionMs: promotedAt - tap, partial, early })
      observer?.disconnect()
      const first = selected.currentTime
      const continuous = () => {
        if (selected.paused || selected.seeking || selected.currentTime - first < 0.5) return
        selected.removeEventListener('timeupdate', continuous)
        send('continuous', { latencyMs: performance.timeOrigin + performance.now() - tap, partial })
      }
      selected.addEventListener('timeupdate', continuous)
      setTimeout(() => selected.removeEventListener('timeupdate', continuous), 5_000)
    })
    try {
      await selected.play()
      if (frame === undefined) {
        send('playing-proxy', { latencyMs: performance.timeOrigin + performance.now() - tap, promotionMs: promotedAt - tap, partial })
        observer?.disconnect()
      }
      return true
    } catch {
      if (frame !== undefined) selected.cancelVideoFrameCallback?.(frame)
      send('play-rejected')
      observer?.disconnect()
      return false
    }
  }
  // Confirm the exact watch document has installed its promotion handler.
  // Native navigation commits can arrive for a redirected or replaced view.
  if (plainWatchId(location.href, true) === id) report('signal-preload-document', { token })
}
