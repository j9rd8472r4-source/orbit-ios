(() => {
  const live = location.hostname === 'm.youtube.com'
  const sent = new WeakSet()
  let run = { stages: {}, adObserved: false }
  let armed
  const stamp = () => performance.timeOrigin + performance.now()
  const mark = name => { run.stages[name] ??= stamp() }
  mark('observer')
  document.addEventListener('DOMContentLoaded', () => {
    mark('domReady')
    const nav = performance.getEntriesByType('navigation')[0]
    if (nav) run.document = Object.fromEntries(
      ['domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart'].map(key => [key, nav[key]])
    )
    report('progress')
  }, { once: true })
  const ad = video => {
    const player = video.closest('#movie_player')
    return player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting')
  }
  const relevant = video => video instanceof HTMLVideoElement &&
    (!live || video.closest('#movie_player'))
  const report = (status, detail = {}) => {
    window.webkit.messageHandlers.ordinary.postMessage({ status, ...run, ...detail })
  }
  const observeFrame = video => {
    if (sent.has(video) || armed === video || !video.requestVideoFrameCallback) return
    const current = run
    armed = video
    video.requestVideoFrameCallback((now, metadata) => {
      if (run !== current || armed !== video) return
      armed = undefined
      if (ad(video)) {
        run.adObserved = true
        run.adFirstMs ??= stamp()
        observeFrame(video)
        return
      }
      sent.add(video)
      run.stages.firstFrame = performance.timeOrigin + (metadata.expectedDisplayTime ?? now)
      if (typeof window.ordinaryBundleEnd === 'number') run.stages.bundleEnd = window.ordinaryBundleEnd
      if (run.adFirstMs !== undefined) run.adUntilContentMs = run.stages.firstFrame - run.adFirstMs
      report('frame')
    })
  }
  for (const name of ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'waiting', 'stalled', 'error']) {
    document.addEventListener(name, event => {
      const video = event.target
      if (!relevant(video)) return
      if (ad(video)) run.adObserved = true
      else mark(name)
      if (name === 'loadedmetadata' || name === 'playing') report('progress')
      if (name === 'playing' || name === 'loadeddata') observeFrame(video)
      if (name === 'error') report('media-error', { code: video.error?.code ?? 0 })
    }, true)
  }
  window.ordinarySnapshot = () => JSON.stringify(run)
  if (live) return
  window.ordinarySelect = (query, navigation) => {
    if (!navigation) {
      armed = undefined
      run = { stages: {}, adObserved: false }
      history.pushState({}, '', '/ordinary' + query)
    }
    mark('route')
    document.querySelector('video')?.remove()
    const video = document.createElement('video')
    video.playsInline = true
    video.muted = true
    video.width = 320
    document.body.append(video)
    mark('source')
    video.src = '/media' + query
    video.play().catch(error => report('play-rejected', { name: error.name }))
  }
  document.addEventListener('DOMContentLoaded', () => {
    if (location.pathname === '/ordinary') window.ordinarySelect(location.search, true)
    document.body.dataset.ready = 'true'
  }, { once: true })
})()
