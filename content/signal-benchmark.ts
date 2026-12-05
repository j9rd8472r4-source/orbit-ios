import { emit } from './utils'

const root = window as typeof window & { SignalBenchmark?: boolean; SignalParked?: boolean;
  SignalBenchmarkResponse?: (id: string, timing: { requested: number; headers?: number }) => void }
const epoch = (time = performance.now()) => performance.timeOrigin + time
type Player = HTMLElement & { getVideoData?: () => { video_id?: string }; getPlayerResponse?: () => {
  videoDetails?: { videoId?: string }; playabilityStatus?: { status?: string }
} }

export function installSignalBenchmark() {
  if (!root.SignalBenchmark || window.top !== window) return
  const url = new URL(location.href)
  const id = url.pathname === '/watch' ? url.searchParams.get('v') : undefined
  if (url.hostname.startsWith('consent.')) { emit('signal-bench', { event: 'restriction' }); return }
  if (!id || !/^[\w-]{11}$/.test(id)) return
  const player = () => document.querySelector<Player>('#movie_player')
  const ad = () => player()?.matches('.ad-showing, .ad-interrupting') === true
  const site = url.hostname === 'm.youtube.com' ? 'mobile' : 'desktop'
  const send = (event: string, at = epoch(), details = {}) => emit('signal-bench', { event, id, at, site, ...details })
  const stages = new Set<string>()
  const mark = (name: string, at = epoch()) => {
    if (stages.has(name)) return
    stages.add(name)
    send(name, at)
  }
  root.SignalBenchmarkResponse = (target, timing) => {
    if (target !== id || !timing) return
    mark('watchRequest', epoch(timing.requested))
    if (timing.headers !== undefined) mark('watchHeaders', epoch(timing.headers))
    mark('watchParsed')
  }
  let frame = false
  let hadAd = false
  let adEnded = false
  let pausedPrompt = false
  let pending: { video: HTMLVideoElement; handle: number } | undefined
  const requestCounts = { watch: 0, media: 0, errors: 0 }
  let resource: PerformanceObserver | undefined
  const inspect = () => {
    const element = player()
    const error = document.querySelector<HTMLElement>('#movie_player .ytp-error, #movie_player .ytp-error-content-wrap, ytm-playability-error-supported-renderers, ytm-player-error-message-renderer')
    const text = error?.getClientRects().length ? error.innerText : !element ? (document.body?.textContent || '').slice(0, 600) : ''
    if (element?.getPlayerResponse?.()?.playabilityStatus?.status === 'LOGIN_REQUIRED' ||
        /sign in|not a bot|verify.*human|unusual traffic|automated requests/i.test(text)) {
      mark('restriction')
      clearInterval(timer)
      return
    }
    if (ad()) { hadAd = true; mark('adStart') }
    else if (hadAd && !adEnded) { adEnded = true; mark('adEnd') }
    const video = element?.querySelector('video')
    const play = element?.querySelector<HTMLElement>('.ytp-large-play-button')
    if (!root.SignalParked && !pausedPrompt && !frame && video?.paused && play?.getClientRects().length) {
      pausedPrompt = true
      mark('playNeeded')
    }
  }
  const timer = setInterval(inspect, 410)
  const readiness = () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav?.responseStart) mark('documentResponse', epoch(nav.responseStart))
    mark('documentReady')
    const surface = document.querySelector('ytd-app') ? 'desktop' : document.querySelector('ytm-app') ? 'mobile' : undefined
    if (surface) send('surface', epoch(), { surface })
    inspect()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', readiness, { once: true })
  else readiness()

  document.addEventListener('click', (event) => {
    if (event.isTrusted && event.composedPath().includes(player() as HTMLElement)) mark('playTap', epoch(event.timeStamp))
  }, { capture: true, passive: true })
  const arm = (video: HTMLVideoElement) => {
    if (frame || pending?.video === video || !video.requestVideoFrameCallback || root.SignalParked) return
    if (pending) pending.video.cancelVideoFrameCallback?.(pending.handle)
    const handle = video.requestVideoFrameCallback((now, metadata) => {
      pending = undefined
      if (!video.isConnected || video.paused || root.SignalParked) return
      const at = epoch(metadata.expectedDisplayTime ?? now)
      if (ad()) {
        hadAd = true
        mark('adStart', at)
        mark('adFirstFrame', at)
        arm(video)
        return
      }
      if (hadAd && !adEnded) { adEnded = true; mark('adEnd', at) }
      const active = player()?.getVideoData?.()?.video_id ?? player()?.getPlayerResponse?.()?.videoDetails?.videoId
      if (active && active !== id) { arm(video); return }
      frame = true
      send('firstFrame', at, { exactId: active === id, ...requestCounts })
      clearInterval(timer)
      resource?.disconnect()
    })
    pending = { video, handle }
  }
  const media = { loadstart: 'mediaLoad', loadedmetadata: 'metadata', canplay: 'canPlay', waiting: 'waiting',
    stalled: 'stalled', loadeddata: '', play: '', playing: 'playing', error: '' }
  for (const [event, stage] of Object.entries(media)) {
    document.addEventListener(event, (e) => {
      const video = e.target
      if (!(video instanceof HTMLVideoElement) || !video.closest('#movie_player') || frame) return
      if (ad()) { hadAd = true; mark('adStart', epoch(e.timeStamp)) }
      else if (stage) mark(stage, epoch(e.timeStamp))
      if (event === 'error') send('mediaError', epoch(e.timeStamp), { code: video.error?.code })
      if (['loadeddata', 'canplay', 'play', 'playing'].includes(event)) arm(video)
    }, true)
  }
  try {
    resource = new PerformanceObserver((list) => {
      for (const record of list.getEntries()) {
        const timing = record as PerformanceResourceTiming & { responseStatus?: number }
        const target = new URL(timing.name)
        const kind = target.hostname.endsWith('.googlevideo.com') ? 'media' :
          /^\/youtubei\/v1\/(player|get_watch)$/.test(target.pathname) && target.origin === url.origin ? 'watch' : undefined
        if (!kind) continue
        ++requestCounts[kind]
        const status = timing.responseStatus ?? 0
        if (status >= 400) ++requestCounts.errors
        if (kind === 'watch' && [401, 403, 429].includes(status)) mark('restriction')
        if (requestCounts.media + requestCounts.watch <= 20) send('resource', epoch(timing.startTime), { kind, failed: status >= 400 })
        mark(kind + 'Request', epoch(timing.startTime))
        if (timing.responseStart) mark(kind + 'Headers', epoch(timing.responseStart))
      }
    })
    resource.observe({ type: 'resource', buffered: true })
  } catch { resource?.disconnect() }
  window.addEventListener('pagehide', () => { clearInterval(timer); resource?.disconnect() }, { once: true })
}
