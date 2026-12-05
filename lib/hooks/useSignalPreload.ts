import { createRef, useEffect, useRef, useState, type RefObject } from 'react'
import { AppState } from 'react-native'
import type NouTubeViewModule from '@/modules/nou-tube-view'
import {
  activeSlot, armedSlots, pendingSlots, plainWatchId, preparationCapacity, promotionFor, slotForOffer, SPARE_VIEWS, signalPreloadPolicy as policy,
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
// Any known connection. Unknown or offline networks prepare nothing.
const online = (value: string) => ['WIFI', 'WIRED', 'CELLULAR', 'OTHER'].includes(value)
const empty = (): Slots => Array(SPARE_VIEWS).fill(undefined)

export function useSignalPreload(enabled: boolean, primary: RefObject<WebView | null>, queueCandidate: () => string | undefined,
  urlPolicy = watchLoadUrl) {
  const [slots, setSlots] = useState<Slots>(empty)
  const current = useRef<Slots>(empty())
  const spares = useRef(Array.from({ length: SPARE_VIEWS }, () => createRef<WebView>())).current
  const lastTap = useRef(0)
  const network = useRef('')
  const nextAllowed = useRef(0)
  const sequence = useRef(0)
  const timers = useRef<(ReturnType<typeof setTimeout> | undefined)[]>([])
  const selectedAt = useRef(0)
  const hadPlayback = useRef(false)
  const put = (slot: number, value?: PreparedSlot) => {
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
  // Tell the page which choices it may hand over, ready or still loading.
  const arm = () => send(front(), 'window.SignalPrepared = ' +
    JSON.stringify(armedSlots(current.current).map(({ id, until }) => ({ id, until }))))
  const release = (slot: number) => {
    clearTimeout(timers.current[slot])
    const wasPending = current.current[slot]?.phase !== 'active'
    put(slot, undefined)
    if (wasPending) arm()
  }
  const close = () => {
    for (const timer of timers.current) clearTimeout(timer)
    current.current = empty()
    setSlots(current.current)
    send(primary.current, 'window.SignalPrepared = []')
    selectedAt.current = 0
  }
  // One candidate by token, or every unselected one.
  const cancel = (kind: string, token?: number) => {
    for (const value of pendingSlots(current.current)) {
      if (token !== undefined && value.token !== token) continue
      metric(kind)
      release(value.slot)
    }
  }
  const prioritize = (tap: number, selectedToken?: number) => {
    if (selectedAt.current === tap) return
    selectedAt.current = tap
    for (const value of pendingSlots(current.current)) {
      if (value.phase === 'preparing' && value.token !== selectedToken) {
        metric('preload-yield-to-selection')
        release(value.slot)
      }
    }
  }
  const finishSelection = (tap: number, played: boolean) => {
    if (played) hadPlayback.current = true
    if (selectedAt.current === tap) selectedAt.current = 0
  }
  // Timed clean-up waits for the foreground, so no web view is destroyed under Picture-in-Picture.
  const deferred = useRef<(() => void)[]>([])
  const whenActive = (task: () => void) => {
    if (AppState.currentState === 'active') task()
    else deferred.current.push(task)
  }
  const restrict = () => {
    nextAllowed.current = Math.max(nextAllowed.current, Date.now() + policy.restrictionMs)
    cancel('preload-restricted')
  }
  const navigateIn = (view: WebView | null, id: string, tap: number) => {
    if (!view) return
    const url = urlPolicy(urlFor(id))
    const script = `(() => { window.SignalBeginFallback?.(${JSON.stringify(id)}, ${tap}); location.assign(${JSON.stringify(url)}); })()`
    void Promise.resolve(view.executeJavaScript(script)).catch(() => view.loadUrl(url))
  }
  // A promotion that failed: that view goes and the original view plays it the ordinary way.
  // The other prepared candidates stay.
  const fallback = (slot: number, id: string, tap: number) => {
    metric('preload-fallback')
    release(slot)
    arm()
    navigateIn(primary.current, id, tap)
  }
  const eligible = () => enabled && AppState.currentState === 'active' && online(network.current)

  useEffect(() => {
    send(front(), 'window.SignalPreloadEnabled = ' + enabled)
    if (!enabled) cancel('preload-cancelled')
    // 4.6: leaving the app no longer tears spares down. Destroying web views while iOS opens
    // Picture-in-Picture is exactly when the system is choosing which player to pin, and a
    // parked spare does no work in the background. Memory pressure still releases them.
    const memory = AppState.addEventListener('memoryWarning', () => cancel('preload-memory-warning'))
    const activity = AppState.addEventListener('change', (state) => {
      if (state === 'active') for (const task of deferred.current.splice(0)) task()
    })
    return () => { memory.remove(); activity.remove() }
  }, [enabled, primary])
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer) }, [])

  const offer = (ids: string[]) => {
    const now = Date.now()
    let started = false
    for (const id of ids) {
      const capacity = preparationCapacity(network.current, hadPlayback.current)
      if (pendingSlots(current.current).filter((value) => value.phase === 'preparing').length >= capacity) break
      if (!hadPlayback.current && pendingSlots(current.current).length) break
      const slot = slotForOffer(current.current, id, ids)
      if (slot === undefined) continue
      if (current.current[slot]) { metric('preload-replaced'); release(slot) }
      metric('preload-attempt')
      const value: PreparedSlot = { id, token: ++sequence.current, phase: 'preparing', until: now + policy.prepareMs, slot }
      put(slot, value)
      timers.current[slot] = setTimeout(() => whenActive(() => cancel('preload-timeout', value.token)), policy.prepareMs)
      started = true
    }
    if (!started) return false
    nextAllowed.current = now + policy.cooldownMs
    // A spare is armed only after its own document commits or its player appears.
    arm()
    return true
  }

  const handleBrowse = (type: string, data: any) => {
    if (type === 'signal-metric' && data?.kind === 'network') {
      network.current = data.value
      if (!online(data.value)) cancel('preload-cancelled')
    }
    if (type === 'signal-metric' && restriction(data)) restrict()
    if (type === 'signal-selection-priority') {
      if (typeof data?.tap === 'number' && Number.isFinite(data.tap)) {
        if (data.phase === 'start') prioritize(data.tap)
        else finishSelection(data.tap, data.phase === 'frame')
      }
      return true
    }
    if (type === 'signal-preload-offer') {
      const now = Date.now()
      if (!eligible() || now < nextAllowed.current ||
          (selectedAt.current && now - selectedAt.current < policy.selectionPriorityMs)) return true
      const offered: unknown[] = Array.isArray(data?.ids) ? data.ids : []
      const explicit = data?.watching ? queueCandidate() : undefined
      const ids = [explicit && plainWatchId(explicit), ...offered.map((id) => typeof id === 'string' ? plainWatchId(urlFor(id)) : undefined)]
        .filter((id, index, all): id is string => Boolean(id) && all.indexOf(id) === index)
        .slice(0, SPARE_VIEWS - 1)
      if (ids.length) offer(ids)
      return true
    }
    if (type === 'signal-preload-miss') {
      // A tap the site routes itself. Why nothing prepared could take it is the number to improve.
      const pending = pendingSlots(current.current).find((value) => value.id === data?.id)
      if (pending) {
        metric(pending.phase === 'ready' ? 'preload-miss-expired' : 'preload-miss-early')
        release(pending.slot)
      } else metric(pendingSlots(current.current).length ? 'preload-miss-other' : 'preload-miss-none')
      return true
    }
    if (type === 'signal-preload-tap') {
      if (typeof data?.id !== 'string' || !plainWatchId(urlFor(data.id))) return true
      const age = Date.now() - Number(data.tap)
      const tap = Number.isFinite(age) && age >= -100 && age <= 3_000 ? Number(data.tap) : Date.now()
      const kind = eligible() ? promotionFor(current.current, data.id, Date.now()) : undefined
      const pending = pendingSlots(current.current).find((value) => value.id === data.id)
      if (!kind || !pending || !spares[pending.slot].current) {
        if (activeSlot(current.current)?.id === data.id) return true
        // The script stopped the site's own navigation, so it has to happen here.
        if (pending) { metric('preload-fallback'); release(pending.slot) }
        prioritize(tap)
        navigateIn(front(), data.id, tap)
        return true
      }
      metric(kind === 'ready' ? 'preload-selected' : 'preload-selected-partial')
      prioritize(tap, pending.token)
      clearTimeout(timers.current[pending.slot])
      send(front(), 'document.querySelectorAll("video,audio").forEach((v) => v.pause())')
      const previous = activeSlot(current.current)
      if (previous) release(previous.slot)
      put(pending.slot, { ...pending, phase: 'active', partial: kind === 'partial' })
      // The other candidates stay prepared and are re-armed in the new front view by activate().
      // Replenishment starts as soon as the promoted page offers, without waiting for the cooldown.
      nextAllowed.current = 0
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
      if (now?.phase === 'active' && now.token === value.token) fallback(value.slot, value.id, tap)
    }
    if (!view) { failed(); return }
    // No time limit: restarting in another view is never faster than a page that already has the player.
    void Promise.resolve(view.executeJavaScript(
      `(() => { if (!window.SignalPromote) throw Error('Spare document is unavailable'); void window.SignalPromote(${tap}, ${value.partial === true}); })()`,
    )).catch(failed)
    arm()
  }

  const handleSpare = (slot: number, type: string, data: any) => {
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
    if (type === 'signal-preload-document') {
      if (data?.token === value.token && value.phase === 'preparing' && !value.committed) {
        put(slot, { ...value, committed: true })
        arm()
      }
      return true
    }
    if (type !== 'signal-preload-state' || data?.token !== value.token) return true
    metric('preload-sample', data)
    switch (data.state) {
      case 'loaded':
        if (value.phase === 'preparing' && !value.loaded) { put(slot, { ...value, loaded: true }); arm() }
        break
      case 'ready': {
        if (value.phase !== 'preparing') break
        if (!eligible()) { release(slot); break }
        clearTimeout(timers.current[slot])
        put(slot, { ...value, until: Date.now() + policy.readyMs, phase: 'ready', loaded: true })
        arm()
        timers.current[slot] = setTimeout(() => whenActive(() => cancel('preload-expired', value.token)), policy.readyMs)
        break
      }
      case 'restricted': restrict(); break
      case 'media-error': whenActive(() => cancel('preload-media-error', value.token)); break
      case 'timeout': whenActive(() => cancel('preload-timeout', value.token)); break
      case 'budget': whenActive(() => cancel('preload-budget', value.token)); break
      case 'evicted':
      case 'play-rejected':
        if (value.phase === 'active') fallback(slot, value.id, lastTap.current)
        break
      case 'frame':
      case 'playing-proxy':
        if (value.phase === 'active') finishSelection(lastTap.current, true)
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
    ownsSlot: (slot: number, token: number) => current.current[slot]?.token === token,
    loadFailed: (token: number) => cancel('preload-media-error', token),
    prepareBenchmark(id: string) {
      return eligible() && Date.now() >= nextAllowed.current && Boolean(offer([id]))
    },
    navigate(url: string, tap = Date.now()) {
      const id = plainWatchId(url)
      if (!id || !eligible() || !promotionFor(current.current, id, Date.now())) return false
      lastTap.current = tap
      handleBrowse('signal-preload-tap', { id, tap: lastTap.current })
      return true
    },
    onBrowse,
    onSpare: handleSpare,
    activate,
  }
}
