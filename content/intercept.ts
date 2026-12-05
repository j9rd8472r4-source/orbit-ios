import {
  RE_INTERCEPT,
  filterListResponse,
  filterPlayerResponse,
  filterBrowseResponse,
  filterGetWatchResponse,
  filterReelResponse,
  filterSearchResponse,
  transformBrowseResponse,
  transformGetWatchResponse,
  transformReelResponse,
  transformSearchResponse,
} from '@/lib/intercept'
import { transformWatchResponseStream } from '@/lib/watch-response-stream'
import { noAdFetchArgs, noAdRequestBody } from './no-ad-request'
import { isSignalPlaybackRequest, signalMetric } from './signal-diagnostics'
import { noteSignalPlayerResponse, type SignalWatchRequestTiming } from './signal-video-startup'

const observedPlayerFilter: typeof filterBrowseResponse = (data, _, options) => {
  noteSignalPlayerResponse(data)
  return filterPlayerResponse(data, options)
}
const playerTextFilter: typeof transformBrowseResponse = (text, _, options) =>
  JSON.stringify(observedPlayerFilter(JSON.parse(text), undefined, options))

const textFilters: Record<string, typeof transformBrowseResponse> = {
  browse: transformBrowseResponse,
  get_watch: (text, _, options) => transformGetWatchResponse(text, options, noteSignalPlayerResponse),
  next: transformBrowseResponse,
  reel: transformReelResponse,
  search: transformSearchResponse,
}

const jsonFilters: Record<string, typeof filterBrowseResponse> = {
  browse: filterBrowseResponse,
  get_watch: (data, _, options) => filterGetWatchResponse(data, options, noteSignalPlayerResponse),
  next: filterBrowseResponse,
  reel: filterReelResponse,
  search: filterSearchResponse,
}

const adsBlocked = () => window.NouTube?.getSettings?.()?.blockAds !== false

// The embedded player response gets the same treatment as a fetched one below.
const playerOptions = () => ({
  showOriginalVideoTitle: Boolean(window.NouTube?.getSettings?.()?.showOriginalVideoTitle),
  blockAds: adsBlocked(),
})

function responseOptions() {
  const settings = window.NouTube?.getSettings?.()
  return {
    showOriginalVideoTitle: Boolean(settings?.showOriginalVideoTitle),
    blockAds: settings?.blockAds !== false,
    hideShorts: window.NouTube?.shortsHidden,
  }
}

function instrumentedFilter<T>(endpoint: string, filter: () => T): T {
  const kind = endpoint === 'browse' ? 'browse-filter' : endpoint === 'search' ? 'search-filter' :
    endpoint === 'player' || endpoint === 'get_watch' ? 'watch-filter' : undefined
  if (!kind) return filter()
  const start = performance.now()
  try {
    return filter()
  } finally {
    const elapsed = performance.now() - start
    if (elapsed >= 2) signalMetric(kind, elapsed)
  }
}

export function intercept() {
  // Intercept initial page data (server-rendered in script tags)
  let initialData = (window as any).ytInitialData
  Object.defineProperty(window, 'ytInitialData', {
    get() {
      return initialData
    },
    set(value) {
      try {
        const blocklist = window.NouTube?.getBlocklist?.()
        instrumentedFilter('browse', () => filterListResponse(value, blocklist, responseOptions()))
      } catch (error) {
        console.error('NouScript initialData:', error)
      }
      initialData = value
    },
    configurable: true,
  })

  // The watch page embeds its first player response as well. Left alone, its ad
  // placements reach the player, which then goes after ads the native side
  // blocks. Filtered on the way in, and once more in case this script landed
  // after the page had already set it.
  const filterInitialPlayerResponse = (value: any) => {
    try {
      if (value && typeof value === 'object') {
        instrumentedFilter('player', () => {
          noteSignalPlayerResponse(value)
          return filterPlayerResponse(value, playerOptions())
        })
      }
    } catch (error) {
      console.error('NouScript initialPlayerResponse:', error)
    }
    return value
  }
  let initialPlayerResponse = filterInitialPlayerResponse((window as any).ytInitialPlayerResponse)
  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    get() {
      return initialPlayerResponse
    },
    set(value) {
      initialPlayerResponse = filterInitialPlayerResponse(value)
    },
    configurable: true,
  })

  // The first batch of the Shorts feed is server-rendered too, as a JSON string
  // the page parses itself.
  let initialReelSequence = (window as any).ytInitialReelWatchSequenceResponse
  Object.defineProperty(window, 'ytInitialReelWatchSequenceResponse', {
    get() {
      return initialReelSequence
    },
    set(value) {
      try {
        const blocklist = window.NouTube?.getBlocklist?.()
        const options = { blockAds: adsBlocked() }
        if (typeof value === 'string') {
          value = transformReelResponse(value, blocklist, options)
        } else {
          filterListResponse(value, blocklist, options)
        }
      } catch (error) {
        console.error('NouScript initialReelSequence:', error)
      }
      initialReelSequence = value
    },
    configurable: true,
  })

  const winFetch = fetch
  // ts-ignore rather than ts-expect-error: react-native's global fetch typing
  // makes this assignment an error in the app's program but not in the
  // extension's, where an unused expect-error would itself fail the build.
  // @ts-ignore
  window.fetch = async (...args) => {
    const request = args[0]
    const url = request instanceof Request ? request.url : request.toString()
    const parsed = new URL(url, location.href)
    const match = parsed.pathname.match(RE_INTERCEPT)
    const watchRequest = isSignalPlaybackRequest(parsed)
    const needsRequestFilter = (window as any).NouTubeNoAdRequests && adsBlocked() &&
      (match?.[1] === 'player' || match?.[1] === 'get_watch')
    if (!match) return winFetch(...args)
    const start = performance.now()
    const requestArgs = needsRequestFilter ? await noAdFetchArgs(args) : args
    const timing = watchRequest ? { requested: start, dispatched: performance.now(), headers: 0 } : undefined
    const res = await winFetch(...requestArgs)
    if (timing) timing.headers = performance.now()
    if (match[1] === 'search') signalMetric('search-response', performance.now() - start)
    else if (watchRequest) signalMetric('watch-response', performance.now() - start)
    // Relative to the page, as fetch itself resolves it: without a base a relative
    // url throws here and turns a response that arrived fine into a rejection.
    if (res.status >= 400 && watchRequest) signalMetric('player-http', res.status)
    if (res.status !== 200) return res
    const blocklist = window.NouTube?.getBlocklist?.()
    const options = responseOptions()

    if (match[1] === 'get_watch' && res.body) {
      const headers = new Headers(res.headers)
      // The body is decoded by fetch and may change length during filtering.
      headers.delete('content-length')
      headers.delete('content-encoding')
      return new Response(
        transformWatchResponseStream(res.body, (text) =>
          instrumentedFilter('get_watch', () =>
            transformGetWatchResponse(text, options, (player) => noteSignalPlayerResponse(player, timing)))),
        { status: res.status, statusText: res.statusText, headers },
      )
    }

    const text = await res.text()
    const headers = new Headers(res.headers)
    headers.delete('content-length')
    headers.delete('content-encoding')
    const responseInit = { status: res.status, statusText: res.statusText, headers }
    try {
      if (watchRequest && match[1] === 'player') {
        const data = JSON.parse(text)
        noteSignalPlayerResponse(data, timing)
        return new Response(instrumentedFilter('player', () => JSON.stringify(filterPlayerResponse(data, options))), responseInit)
      }
      const filter = textFilters[match[1]] ?? playerTextFilter
      return new Response(instrumentedFilter(match[1], () => timing && match[1] === 'get_watch'
        ? transformGetWatchResponse(text, options, (player) => noteSignalPlayerResponse(player, timing))
        : filter(text, blocklist, options)), responseInit)
    } catch (error) {
      console.error('NouScript:', error)
    }
    return new Response(text, responseInit)
  }

  // Filter on first read, not in a ready-state listener: the site's listener
  // may have been registered before open(), and JSON XHRs have no responseText.
  const responseGetter = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response')!.get!
  const textGetter = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText')!.get!
  const xhrOpen = XMLHttpRequest.prototype.open
  const xhrSend = XMLHttpRequest.prototype.send
  const playerEndpoints = new WeakMap<XMLHttpRequest, string>()
  const xhrTimings = new WeakMap<XMLHttpRequest, SignalWatchRequestTiming>()
  function observeWatchHeaders(this: XMLHttpRequest) {
    const timing = xhrTimings.get(this)
    if (timing && this.readyState === 2) timing.headers = performance.now()
  }
  XMLHttpRequest.prototype.send = function (body) {
    const endpoint = playerEndpoints.get(this)
    const timing = endpoint ? { requested: performance.now(), dispatched: 0 } : undefined
    if (timing) xhrTimings.set(this, timing)
    const rewritten = (window as any).NouTubeNoAdRequests && adsBlocked() && endpoint ? noAdRequestBody(endpoint, body) : null
    if (timing) timing.dispatched = performance.now()
    return xhrSend.call(this, (rewritten ?? body) as XMLHttpRequestBodyInit)
  }
  XMLHttpRequest.prototype.open = function (...args: any[]) {
    const url = args[1].toString()
    const parsed = new URL(url, location.origin)
    const endpoint = parsed.pathname.match(/^\/youtubei\/v1\/(player|get_watch)$/)?.[1]
    playerEndpoints.delete(this)
    xhrTimings.delete(this)
    this.removeEventListener('readystatechange', observeWatchHeaders)
    if (args[0].toUpperCase() === 'POST' && endpoint &&
        ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(parsed.hostname)) {
      playerEndpoints.set(this, endpoint)
    }
    const match = parsed.pathname.match(RE_INTERCEPT)
    let cached = false
    let filteredText: string
    let filteredJson: any
    const read = (asText: boolean) => {
      const original = () => (asText ? textGetter : responseGetter).call(this)
      if (!match || this.readyState !== 4 || this.status !== 200 ||
          (this.responseType !== '' && this.responseType !== 'text' && this.responseType !== 'json')) {
        return original()
      }
      // Preserve the native InvalidStateError for responseText on JSON XHRs.
      if (asText && this.responseType === 'json') return original()
      if (cached) return this.responseType === 'json' ? filteredJson : filteredText
      const blocklist = window.NouTube?.getBlocklist?.()
      const options = responseOptions()
      const timing = xhrTimings.get(this)
      const observe = (player: any) => noteSignalPlayerResponse(player, timing)
      try {
        if (this.responseType === 'json') {
          const data = responseGetter.call(this)
          const filter = jsonFilters[match[1]] ?? observedPlayerFilter
          filteredJson = data == null ? data : instrumentedFilter(match[1], () => {
            if (timing && match[1] === 'get_watch') return filterGetWatchResponse(data, options, observe)
            if (timing && match[1] === 'player') { observe(data); return filterPlayerResponse(data, options) }
            return filter(data, blocklist, options)
          })
        } else {
          const filter = textFilters[match[1]] ?? playerTextFilter
          const raw = textGetter.call(this)
          filteredText = instrumentedFilter(match[1], () => {
            if (timing && match[1] === 'get_watch') return transformGetWatchResponse(raw, options, observe)
            if (timing && match[1] === 'player') {
              const data = JSON.parse(raw)
              observe(data)
              return JSON.stringify(filterPlayerResponse(data, options))
            }
            return filter(raw, blocklist, options)
          })
        }
        cached = true
        return this.responseType === 'json' ? filteredJson : filteredText
      } catch (error) {
        console.error('NouScript:', error)
        // A malformed/changed payload should pass through once, not be parsed
        // and logged again on every property read.
        if (this.responseType === 'json') filteredJson = responseGetter.call(this)
        else filteredText = textGetter.call(this)
        cached = true
      }
      return this.responseType === 'json' ? filteredJson : filteredText
    }
    Object.defineProperties(this, {
      response: { configurable: true, get: () => read(false) },
      responseText: { configurable: true, get: () => read(true) },
    })
    // Preserve async and optional authentication arguments, including sync XHR.
    const result = xhrOpen.apply(this, args as Parameters<typeof xhrOpen>)
    this.removeEventListener('loadend', observePlayerHttp)
    if (isSignalPlaybackRequest(parsed)) {
      this.addEventListener('readystatechange', observeWatchHeaders)
      this.addEventListener('loadend', observePlayerHttp, { once: true })
    }
    return result
  }
}

function observePlayerHttp(this: XMLHttpRequest) {
  if (this.status >= 400) signalMetric('player-http', this.status)
}
