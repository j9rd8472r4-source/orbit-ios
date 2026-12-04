import { emit } from './utils'
import { isPreviewPlayback } from './player-progress'

const diagnosticsWindow = window as Window & { NouTubeSignalDiagnostics?: boolean }
const enabled = diagnosticsWindow.NouTubeSignalDiagnostics === true && window === window.top
let homeReported = false
let nextHomeCheck = 0

export function signalMetric(kind: string, value?: number) {
  if (enabled) emit('signal-metric', { kind, value })
}

export function isSignalPlaybackRequest(url: URL) {
  return enabled &&
    ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname) &&
    /^\/youtubei\/v1\/(player|get_watch)$/.test(url.pathname)
}

export function checkSignalHomeContent() {
  if (!enabled || homeReported || location.pathname !== '/' || location.host !== 'm.youtube.com') return
  const elapsed = performance.now()
  if (elapsed < nextHomeCheck || elapsed > 30_000) return
  nextHomeCheck = elapsed + 150
  if (document.querySelector('ytm-rich-item-renderer a[href*="watch"], ytm-media-item a[href*="watch"], ytm-compact-video-renderer a[href*="watch"], ytm-video-with-context-renderer a[href*="watch"]')) {
    homeReported = true
    signalMetric('home-content', elapsed)
  }
}

export function observeSignalPlayback() {
  if (!enabled) return
  signalMetric('content-injected')
  const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  if (navigation?.responseStart) signalMetric('web-first-byte', navigation.responseStart)
  if (navigation) {
    if (document.readyState !== 'loading') signalMetric('web-dom-ready', performance.now())
    else document.addEventListener('DOMContentLoaded', () => signalMetric('web-dom-ready', performance.now()), { once: true })
  }
  let media: HTMLMediaElement | undefined
  let attempted: number | undefined
  let stalled: number | undefined
  let playing = false
  let adSeen = false
  let selection: { id: string; at: number } | undefined

  function reset() {
    attempted = undefined
    stalled = undefined
    playing = false
    adSeen = false
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!(target instanceof HTMLAnchorElement) || target.origin !== location.origin) return
    const id = target.pathname === '/watch' ? new URLSearchParams(target.search).get('v') : null
    if (id) selection = { id, at: performance.now() }
  }, { capture: true, passive: true })

  function onMedia(event: Event) {
    const target = event.target
    if (!(target instanceof HTMLMediaElement)) return
    if (event.type === 'emptied' && target === media) {
      if (attempted !== undefined) signalMetric('startup-interrupted', performance.now() - attempted)
      if (stalled !== undefined) signalMetric('stall-interrupted')
      reset()
      return
    }
    const player = target.closest('#movie_player, #shorts-player') as (Element & { getVideoData?: () => { video_id?: string } }) | null
    if (!player || (!location.pathname.startsWith('/shorts/') &&
        isPreviewPlayback(location, player.getVideoData?.()?.video_id))) return
    if (media !== target) {
      if (attempted !== undefined) signalMetric('startup-interrupted', performance.now() - attempted)
      if (stalled !== undefined) signalMetric('stall-interrupted')
      media = target
      reset()
    }
    const now = performance.now()
    switch (event.type) {
      case 'play':
        if (attempted === undefined && !playing) {
          attempted = now
          signalMetric('play-attempt')
        }
        break
      case 'playing':
        if (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')) {
          if (!adSeen) signalMetric('ad-marker')
          adSeen = true
          break
        }
        if (attempted !== undefined) signalMetric('playing', now - attempted)
        else if (stalled !== undefined) signalMetric('stall', now - stalled)
        else if (!playing) signalMetric('playing-unpaired')
        if (selection && now - selection.at < 60_000 && location.pathname === '/watch' &&
            new URLSearchParams(location.search).get('v') === selection.id) {
          signalMetric('selection-playing', now - selection.at)
          selection = undefined
        }
        attempted = undefined
        stalled = undefined
        playing = true
        break
      case 'waiting':
        if (playing && !target.paused && !target.seeking) stalled ??= now
        break
      case 'seeking':
        stalled = undefined
        break
      case 'pause':
      case 'ended':
      case 'error':
        if (attempted !== undefined) signalMetric('startup-interrupted', now - attempted)
        if (stalled !== undefined) signalMetric('stall-interrupted')
        if (event.type === 'error') signalMetric('media-error', target.error?.code)
        else if (playing) signalMetric(event.type)
        reset()
        break
    }
  }

  for (const event of ['play', 'playing', 'waiting', 'seeking', 'pause', 'ended', 'error', 'emptied']) {
    document.addEventListener(event, onMedia, { capture: true, passive: true })
  }
}
