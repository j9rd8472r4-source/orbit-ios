(() => {
  const bridge = window.webkit.messageHandlers.liveProbe
  const clock = (time = performance.now()) => performance.timeOrigin + time
  const stages = {}
  const requests = []
  let reportedFrame = false
  let adFrame = false
  let armed
  let frameHandle
  let pointer
  let lastClick
  const mark = (name, at = clock()) => { stages[name] ??= at }
  const send = payload => bridge.postMessage(payload)
  mark('observerInstalled')
  const visible = element => {
    if (!element) return false
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight &&
      getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none'
  }
  const center = element => {
    const rect = element.getBoundingClientRect()
    return { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2, width: innerWidth, height: innerHeight }
  }
  const selectedID = () => new URL(location.href).searchParams.get('v')
  const player = () => document.querySelector('#movie_player')
  const isAd = () => player()?.matches('.ad-showing, .ad-interrupting')

  function restriction() {
    if (location.hostname === 'consent.youtube.com' || location.hostname === 'consent.google.com') return 'consent'
    if (location.pathname.startsWith('/sorry/')) return 'verification-required'
    const error = document.querySelector('#movie_player .ytp-error, #movie_player .ytp-error-content-wrap, ytm-playability-error-supported-renderers, ytm-player-error-message-renderer')
    const text = visible(error) ? error.innerText : !player() ? (document.body?.textContent || '').slice(0, 600) : ''
    if (/sign in to confirm|not a bot|unusual traffic|automated requests|verify.*human/i.test(text)) return 'verification-required'
    if (visible(error) && /sign in/i.test(text)) return 'sign-in-required'
    if (visible(error) && /unavailable|restricted|removed|private|not available|error occurred/i.test(text)) return 'player-unavailable'
  }

  window.signalLiveSnapshot = (target, queryPage) => {
    const video = player()?.querySelector('video')
    const button = [...document.querySelectorAll('#movie_player .ytp-large-play-button, #movie_player .ytp-play-button, #movie_player button[aria-label*="Play"]')].find(element => {
      if (!visible(element)) return false
      const point = center(element)
      return element.contains(document.elementFromPoint(point.x, point.y))
    })
    const links = queryPage ? [...document.querySelectorAll('a[href*="watch?"]')].filter(a => {
      try { return new URL(a.href).searchParams.get('v') === target && visible(a) } catch { return false }
    }) : []
    const link = links.find(a => {
      const point = center(a)
      const hit = document.elementFromPoint(point.x, point.y)
      return hit && a.contains(hit)
    })
    const nav = performance.getEntriesByType('navigation')[0]
    const measuredStages = { ...stages }
    if (window.signalLiveBundleStart) measuredStages.bundleStart = window.signalLiveBundleStart
    if (window.signalLiveBundleEnd) measuredStages.bundleEnd = window.signalLiveBundleEnd
    return { stages: measuredStages, requests, lastClick, path: location.pathname, watchSelected: selectedID() === target,
      restriction: restriction() || null, play: video?.paused !== false && button ? center(button) : null,
      result: link ? center(link) : null, hasPlayer: !!player(), hasVideo: !!video,
      paused: video?.paused ?? null, readyState: video?.readyState ?? null,
      pageResponse: nav?.responseStart > 0 ? clock(nav.responseStart) : null }
  }

  addEventListener('pointerdown', event => {
    if (event.isTrusted) pointer = clock(event.timeStamp)
  }, { capture: true, passive: true })
  addEventListener('click', event => {
    if (!event.isTrusted) return
    lastClick = clock(event.timeStamp)
    send({ type: 'trusted', at: lastClick, pointer, active: navigator.userActivation?.isActive ?? null })
  }, { capture: true, passive: true })
  addEventListener('DOMContentLoaded', () => mark('domReady'), { once: true })
  addEventListener('yt-navigate-start', () => mark('siteNavigation'))
  addEventListener('yt-navigate-finish', () => mark('siteNavigationFinish'))

  try {
    new PerformanceObserver(list => {
      for (const resource of list.getEntries()) {
        if (requests.length >= 40) return
        const url = new URL(resource.name)
        const kind = url.hostname.endsWith('.googlevideo.com') ? 'media' :
          url.pathname.match(/^\/youtubei\/v1\/(player|get_watch|next)\b/)?.[1]
        if (!kind) continue
        requests.push({ kind, start: clock(resource.startTime), end: clock(resource.responseEnd),
          firstByte: resource.responseStart > 0 ? clock(resource.responseStart) : null,
          status: resource.responseStatus || null })
        if (['player', 'get_watch'].includes(kind) && [401, 403, 429].includes(resource.responseStatus)) {
          send({ type: 'player-restriction', code: resource.responseStatus })
        }
      }
    }).observe({ type: 'resource', buffered: true })
  } catch {}

  const arm = video => {
    if (reportedFrame || armed === video || !video.requestVideoFrameCallback) return
    if (armed) armed.cancelVideoFrameCallback?.(frameHandle)
    armed = video
    frameHandle = video.requestVideoFrameCallback((now, metadata) => {
      if (armed !== video) return
      armed = null
      if (!video.isConnected || !selectedID()) return
      const at = clock(metadata.expectedDisplayTime ?? now)
      if (isAd()) {
        if (!adFrame) { adFrame = true; mark('adFrame', at); send({ type: 'ad-frame', at }) }
        arm(video)
        return
      }
      const activeID = player()?.getVideoData?.()?.video_id
      if (activeID && activeID !== selectedID()) { arm(video); return }
      if (video.paused || video.readyState < 2) return
      reportedFrame = true
      mark('firstFrame', at)
      send({ type: 'frame', at, selected: selectedID(), match: activeID === selectedID(), stages })
    })
  }
  for (const name of ['loadstart', 'loadedmetadata', 'loadeddata', 'waiting', 'stalled', 'canplay', 'play', 'playing', 'error']) {
    document.addEventListener(name, event => {
      const video = event.target
      if (!(video instanceof HTMLVideoElement) || !video.closest('#movie_player')) return
      mark(isAd() ? `ad:${name}` : name, clock(event.timeStamp))
      if (name === 'error') send({ type: 'media-error', code: video.error?.code ?? null })
      if (['loadeddata', 'canplay', 'play', 'playing'].includes(name)) arm(video)
    }, true)
  }
})()
