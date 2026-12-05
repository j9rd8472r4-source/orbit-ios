import { useEffect, useRef, useState, type RefObject } from 'react'
import { AppState } from 'react-native'
import type NouTubeViewModule from '@/modules/nou-tube-view'
import { plainWatchId, signalPreloadPolicy as policy } from '@/lib/signal-preload-policy'
import { recordSignalDiagnostic as metric } from '@/lib/signal-diagnostics'
import { watchLoadUrl } from '@/lib/watch-load-url'

type WebView = typeof NouTubeViewModule
type Candidate = { id: string; token: number; phase: 'preparing' | 'ready' | 'active'; until: number }
const urlFor = (id: string) => 'https://m.youtube.com/watch?v=' + id
const send = (view: WebView | null, script: string) => {
  if (view) void Promise.resolve(view.executeJavaScript(script)).catch(() => {})
}

export function useSignalPreload(enabled: boolean, primary: RefObject<WebView | null>, queueCandidate: () => string | undefined) {
  const [candidate, setCandidate] = useState<Candidate>()
  const current = useRef<Candidate | undefined>(undefined)
  const spare = useRef<WebView>(null)
  const lastTap = useRef(0)
  const network = useRef('')
  const nextAllowed = useRef(0)
  const sequence = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const commit = (value?: Candidate) => {
    current.current = value
    setCandidate(value)
  }
  const close = () => {
    clearTimeout(timer.current)
    send(primary.current, 'window.SignalPrepared = null')
    commit()
  }
  const cancel = (kind: string) => {
    if (!current.current || current.current.phase === 'active') return
    metric(kind)
    close()
  }
  const restrict = () => {
    nextAllowed.current = Math.max(nextAllowed.current, Date.now() + policy.restrictionMs)
    cancel('preload-restricted')
  }
  const fallback = (id: string, tap: number) => {
    metric('preload-fallback')
    close()
    const view = primary.current
    if (!view) return
    const url = watchLoadUrl(urlFor(id))
    const script = `(() => { window.SignalBeginFallback?.(${JSON.stringify(id)}, ${tap}); location.assign(${JSON.stringify(url)}); })()`
    void Promise.resolve(view.executeJavaScript(script)).catch(() => view.loadUrl(url))
  }
  const eligible = () => enabled && AppState.currentState === 'active' && network.current === 'WIFI'

  useEffect(() => {
    send(primary.current, 'window.SignalPreloadEnabled = ' + enabled)
    if (!enabled) cancel('preload-cancelled')
    const activity = AppState.addEventListener('change', (state) => {
      if (state !== 'active') cancel('preload-cancelled')
    })
    const memory = AppState.addEventListener('memoryWarning', () => cancel('preload-memory-warning'))
    return () => { activity.remove(); memory.remove() }
  }, [enabled, primary])
  useEffect(() => () => clearTimeout(timer.current), [])

  const handleBrowse = (type: string, data: any) => {
    if (type === 'signal-metric' && data?.kind === 'network') {
      network.current = data.value
      if (data.value !== 'WIFI') cancel('preload-cancelled')
    }
    if (type === 'signal-metric' &&
        (data?.kind === 'auth-page' || (['player-http', 'navigation-http'].includes(data?.kind) &&
          [401, 403, 429].includes(data?.value)))) restrict()
    if (type === 'signal-preload-offer') {
      const now = Date.now()
      if (!eligible() || current.current || now < nextAllowed.current || typeof data?.id !== 'string') return true
      const explicit = data.watching ? queueCandidate() : undefined
      const id = (explicit ? plainWatchId(explicit) : undefined) || plainWatchId(urlFor(data.id))
      if (!id) return true
      nextAllowed.current = now + policy.cooldownMs
      metric('preload-attempt')
      commit({ id, token: ++sequence.current, phase: 'preparing', until: now + policy.prepareMs })
      timer.current = setTimeout(() => cancel('preload-timeout'), policy.prepareMs)
      return true
    }
    if (type === 'signal-preload-tap') {
      if (typeof data?.id !== 'string' || !plainWatchId(urlFor(data.id))) return true
      const age = Date.now() - Number(data.tap)
      const tap = Number.isFinite(age) && age >= -100 && age <= 3_000 ? Number(data.tap) : Date.now()
      const prepared = current.current
      const view = spare.current
      if (!eligible() || !view || prepared?.id !== data.id || prepared.phase !== 'ready' || prepared.until <= Date.now()) {
        if (prepared?.phase !== 'active') fallback(data.id, tap)
        return true
      }
      metric('preload-selected')
      clearTimeout(timer.current)
      send(primary.current, 'document.querySelectorAll("video,audio").forEach((v) => v.pause())')
      commit({ ...prepared, phase: 'active' })
      return true
    }
    return false
  }

  const activate = (tap: number, id: string) => {
    const view = spare.current
    if (!view) { fallback(id, tap); return }
    timer.current = setTimeout(() => fallback(id, tap), policy.fallbackMs)
    void Promise.resolve(view.executeJavaScript(`window.SignalPromote?.(${tap})`)).catch(() => {
      if (current.current?.phase === 'active' && current.current.id === id) fallback(id, tap)
    })
  }

  const handleSpare = (type: string, data: any) => {
    const value = current.current
    if (!value) return true
    if (type === 'signal-metric') {
      if (value.phase === 'active') {
        metric(data?.kind, data?.value)
      } else if ((data?.kind === 'auth-page' || (['player-http', 'navigation-http'].includes(data?.kind) &&
          [401, 403, 429].includes(data?.value)))) restrict()
      else if (['navigation-error', 'web-process-ended'].includes(data?.kind)) cancel('preload-media-error')
      return true
    }
    if (type !== 'signal-preload-state') return value.phase !== 'active'
    if (data?.token !== value.token) return true
    metric('preload-sample', data)
    switch (data.state) {
      case 'ready': {
        if (value.phase !== 'preparing') break
        if (!eligible()) { close(); break }
        clearTimeout(timer.current)
        const until = Date.now() + policy.readyMs
        commit({ ...value, until, phase: 'ready' })
        send(primary.current, 'window.SignalPrepared = ' + JSON.stringify({ id: value.id, until }))
        timer.current = setTimeout(() => cancel('preload-expired'), policy.readyMs)
        break
      }
      case 'restricted': restrict(); break
      case 'media-error': cancel('preload-media-error'); break
      case 'timeout': cancel('preload-timeout'); break
      case 'budget': cancel('preload-budget'); break
      case 'evicted':
      case 'play-rejected':
        if (value.phase === 'active') fallback(value.id, lastTap.current)
        break
      case 'frame':
      case 'playing-proxy':
        if (value.phase === 'active') clearTimeout(timer.current)
        break
    }
    return true
  }
  return {
    candidate, spare, close,
    navigate(url: string) {
      const id = plainWatchId(url)
      if (!id || current.current?.phase !== 'ready' || current.current.id !== id || !eligible()) return false
      lastTap.current = Date.now()
      handleBrowse('signal-preload-tap', { id, tap: lastTap.current })
      return true
    },
    onBrowse(type: string, data: any) {
      if (type === 'signal-preload-tap' && Number.isFinite(data?.tap) &&
          Math.abs(Date.now() - data.tap) < 3_000) lastTap.current = data.tap
      else if (type === 'signal-preload-tap') lastTap.current = Date.now()
      return handleBrowse(type, data)
    },
    onSpare: handleSpare,
    activate: () => {
      if (current.current?.phase === 'active') activate(lastTap.current, current.current.id)
    },
  }
}
