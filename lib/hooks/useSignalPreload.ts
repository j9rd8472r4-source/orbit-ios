import { useEffect, useRef, useState, type RefObject } from 'react'
import { AppState } from 'react-native'
import type NouTubeViewModule from '@/modules/nou-tube-view'
import {
  activeSlot, pendingSlot, plainWatchId, promotionFor, slotForOffer, signalPreloadPolicy as policy,
  type PreparedSlot, type Slots,
} from '@/lib/signal-preload-policy'
import { recordSignalDiagnostic as metric } from '@/lib/signal-diagnostics'
import { watchLoadUrl } from '@/lib/watch-load-url'

type WebView = typeof NouTubeViewModule
const urlFor = (id: string) => 'https://m.youtube.com/watch?v=' + id
const send = (view: WebView | null, script: string) => {
  if (view) void Promise.resolve(view.executeJavaScript(script)).catch(() => {})
}
const restriction = (data: any) => data?.kind === 'auth-page' ||
  (['player-http', 'navigation-http'].includes(data?.kind) && [401, 403, 429].includes(data?.value))

export function useSignalPreload(enabled: boolean, primary: RefObject<WebView | null>, queueCandidate: () => string | undefined) {
  const [slots, setSlots] = useState<Slots>([undefined, undefined])
  const current = useRef<Slots>([undefined, undefined])
  const spareA = useRef<WebView>(null)
  const spareB = useRef<WebView>(null)
  const spares = [spareA, spareB] as const
  const lastTap = useRef(0)
  const network = useRef('')
  const nextAllowed = useRef(0)
  const sequence = useRef(0)
  const timers = useRef<(ReturnType<typeof setTimeout> | undefined)[]>([])
  const put = (slot: 0 | 1, value?: PreparedSlot) => {
    const next = [...current.current]
    next[slot] = value
    current.current = next
    setSlots(next)
  }
  // The view the user is looking at: the promoted spare, or the original browse view.
  const front = () => {
    const active = activeSlot(current.current)
    return active ? spares[active.slot].current : primary.current
  }
  const arm = (value?: PreparedSlot) =>
    send(front(), 'window.SignalPrepared = ' + JSON.stringify(value ? { id: value.id, until: value.until } : null))
  const release = (slot: 0 | 1) => {
    clearTimeout(timers.current[slot])
    const wasPending = current.current[slot]?.phase !== 'active'
    put(slot, undefined)
    if (wasPending) arm()
  }
  const close = () => {
    for (const slot of [0, 1] as const) clearTimeout(timers.current[slot])
    current.current = [undefined, undefined]
    setSlots(current.current)
    send(primary.current, 'window.SignalPrepared = null')
  }
  const cancel = (kind: string, token?: number) => {
    const pending = pendingSlot(current.current)
    if (!pending || (token !== undefined && pending.token !== token)) return
    metric(kind)
    release(pending.slot)
  }
  const restrict = () => {
    nextAllowed.current = Math.max(nextAllowed.current, Date.now() + policy.restrictionMs)
    cancel('preload-restricted')
  }
  const navigateIn = (view: WebView | null, id: string, tap: number) => {
    if (!view) return
    const url = watchLoadUrl(urlFor(id))
    const script = `(() => { window.SignalBeginFallback?.(${JSON.stringify(id)}, ${tap}); location.assign(${JSON.stringify(url)}); })()`
    void Promise.resolve(view.executeJavaScript(script)).catch(() => view.loadUrl(url))
  }
  // A promotion that failed: every spare goes and the original view plays it the ordinary way.
  const fallback = (id: string, tap: number) => {
    metric('preload-fallback')
    close()
    navigateIn(primary.current, id, tap)
  }
  const eligible = () => enabled && AppState.currentState === 'active' && network.current === 'WIFI'

  useEffect(() => {
    send(front(), 'window.SignalPreloadEnabled = ' + enabled)
    if (!enabled) cancel('preload-cancelled')
    const activity = AppState.addEventListener('change', (state) => {
      if (state !== 'active') cancel('preload-cancelled')
    })
    const memory = AppState.addEventListener('memoryWarning', () => cancel('preload-memory-warning'))
    return () => { activity.remove(); memory.remove() }
  }, [enabled, primary])
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer) }, [])

  const handleBrowse = (type: string, data: any) => {
    if (type === 'signal-metric' && data?.kind === 'network') {
      network.current = data.value
      if (data.value !== 'WIFI') cancel('preload-cancelled')
    }
    if (type === 'signal-metric' && restriction(data)) restrict()
    if (type === 'signal-preload-offer') {
      const now = Date.now()
      if (!eligible() || now < nextAllowed.current || typeof data?.id !== 'string') return true
      const explicit = data.watching ? queueCandidate() : undefined
      const id = (explicit ? plainWatchId(explicit) : undefined) || plainWatchId(urlFor(data.id))
      const slot = id ? slotForOffer(current.current, id) : undefined
      if (!id || slot === undefined) return true
      const replaced = pendingSlot(current.current)
      if (replaced) { metric('preload-replaced'); release(replaced.slot) }
      nextAllowed.current = now + policy.cooldownMs
      metric('preload-attempt')
      const value: PreparedSlot = { id, token: ++sequence.current, phase: 'preparing', until: now + policy.prepareMs, slot }
      put(slot, value)
      // Armed while it loads: a tap now still hands over the page that is already on its way.
      arm(value)
      timers.current[slot] = setTimeout(() => cancel('preload-timeout', value.token), policy.prepareMs)
      return true
    }
    if (type === 'signal-preload-tap') {
      if (typeof data?.id !== 'string' || !plainWatchId(urlFor(data.id))) return true
      const age = Date.now() - Number(data.tap)
      const tap = Number.isFinite(age) && age >= -100 && age <= 3_000 ? Number(data.tap) : Date.now()
      const pending = pendingSlot(current.current)
      const kind = eligible() ? promotionFor(current.current, data.id, Date.now()) : undefined
      if (!kind || !pending || !spares[pending.slot].current) {
        if (activeSlot(current.current)?.id === data.id) return true
        // The script stopped the site's own navigation, so it has to happen here.
        if (pending) { metric('preload-fallback'); release(pending.slot) }
        navigateIn(front(), data.id, tap)
        return true
      }
      metric(kind === 'ready' ? 'preload-selected' : 'preload-selected-partial')
      clearTimeout(timers.current[pending.slot])
      send(front(), 'document.querySelectorAll("video,audio").forEach((v) => v.pause())')
      const previous = activeSlot(current.current)
      if (previous) release(previous.slot)
      put(pending.slot, { ...pending, phase: 'active', partial: kind === 'partial' })
      return true
    }
    return false
  }

  const activate = () => {
    const value = activeSlot(current.current)
    if (!value) return
    const view = spares[value.slot].current
    const tap = lastTap.current
    const failed = () => {
      const now = current.current[value.slot]
      if (now?.phase === 'active' && now.token === value.token) fallback(value.id, tap)
    }
    if (!view) { failed(); return }
    if (!value.partial) timers.current[value.slot] = setTimeout(failed, policy.fallbackMs)
    void Promise.resolve(view.executeJavaScript(`window.SignalPromote?.(${tap}, ${value.partial === true})`)).catch(failed)
  }

  const handleSpare = (slot: 0 | 1, type: string, data: any) => {
    const value = current.current[slot]
    if (!value) return true
    if (value.phase === 'active' && type !== 'signal-preload-state') {
      // The promoted spare is the browse view now: its taps, offers and metrics count as browsing.
      if (type === 'signal-preload-tap') return onBrowse(type, data)
      if (handleBrowse(type, data)) return true
      if (type === 'signal-metric') { metric(data?.kind, data?.value); return true }
      return false
    }
    if (type === 'signal-metric') {
      if (restriction(data)) restrict()
      else if (['navigation-error', 'web-process-ended'].includes(data?.kind)) cancel('preload-media-error', value.token)
      return true
    }
    if (type !== 'signal-preload-state' || data?.token !== value.token) return true
    metric('preload-sample', data)
    switch (data.state) {
      case 'ready': {
        if (value.phase !== 'preparing') break
        if (!eligible()) { release(slot); break }
        clearTimeout(timers.current[slot])
        const ready: PreparedSlot = { ...value, until: Date.now() + policy.readyMs, phase: 'ready' }
        put(slot, ready)
        arm(ready)
        timers.current[slot] = setTimeout(() => cancel('preload-expired', value.token), policy.readyMs)
        break
      }
      case 'restricted': restrict(); break
      case 'media-error': cancel('preload-media-error', value.token); break
      case 'timeout': cancel('preload-timeout', value.token); break
      case 'budget': cancel('preload-budget', value.token); break
      case 'evicted':
      case 'play-rejected':
        if (value.phase === 'active') fallback(value.id, lastTap.current)
        break
      case 'frame':
      case 'playing-proxy':
        if (value.phase === 'active') clearTimeout(timers.current[slot])
        break
    }
    return true
  }
  function onBrowse(type: string, data: any) {
    if (type === 'signal-preload-tap' && Number.isFinite(data?.tap) &&
        Math.abs(Date.now() - data.tap) < 3_000) lastTap.current = data.tap
    else if (type === 'signal-preload-tap') lastTap.current = Date.now()
    return handleBrowse(type, data)
  }
  return {
    slots, spares, close,
    navigate(url: string) {
      const id = plainWatchId(url)
      if (!id || !eligible() || !promotionFor(current.current, id, Date.now())) return false
      lastTap.current = Date.now()
      handleBrowse('signal-preload-tap', { id, tap: lastTap.current })
      return true
    },
    onBrowse,
    onSpare: handleSpare,
    activate,
  }
}
