// Signal 7.0 page script. Injected at document start into m.youtube.com (main frame only),
// before any YouTube script runs. Three jobs, nothing else:
//   1. Ask YouTube for an ad-free player (isInlinePlaybackNoAd) so the streams carry no
//      ad "backoff" (the 10-15 s wait at 0:00 that YouTube applies when ads are blocked).
//   2. Make sure no ad ever reaches the player (ad keys neutered in player responses).
//   3. Report startup timings to the native diagnostics (window.webkit.messageHandlers.s7).
// Written for Signal 7 from scratch; NouTube (AGPL-3.0) was studied as a reference only.
(function () {
  'use strict'
  if (window.__s7) return
  window.__s7 = 1

  var cfg = function () { return window.__s7cfg || { noAd: true, cold: true } }
  var T0 = performance.timeOrigin || (Date.now() - performance.now())
  var ep = function (t) { return T0 + (t === undefined ? performance.now() : t) }
  var send = function (type, data) {
    data = data || {}
    data.type = type
    if (data.t === undefined) data.t = ep()
    try { window.webkit.messageHandlers.s7.postMessage(data) } catch (e) {}
  }
  var nativeLike = function (fn, name) {
    try {
      Object.defineProperty(fn, 'toString', { value: function () { return 'function ' + name + '() { [native code] }' } })
    } catch (e) {}
    return fn
  }
  function vidOf(href) {
    try {
      var u = new URL(href, location.href)
      if (u.pathname === '/watch') return u.searchParams.get('v') || ''
      var m = u.pathname.match(/^\/shorts\/([\w-]{6,})/)
      return m ? m[1] : ''
    } catch (e) { return '' }
  }
  var isWatchPath = function () { return location.pathname === '/watch' || location.pathname.indexOf('/shorts/') === 0 }

  send('doc', { path: location.pathname, v: vidOf(location.href) })
  send('env', {
    mse: typeof window.MediaSource === 'function',
    mms: typeof window.ManagedMediaSource === 'function',
    rvfc: typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
  })

  // ---------- 1. ad-free player request ----------
  var FLAG = '"isInlinePlaybackNoAd":true'
  var origStringify = JSON.stringify
  function addFlagText(s) {
    if (s.indexOf('"contentPlaybackContext":{') === -1) return s
    s = s.replace('"isInlinePlaybackNoAd":false', FLAG)
    if (s.indexOf(FLAG) !== -1) return s
    s = s.replace('"contentPlaybackContext":{}', '"contentPlaybackContext":{' + FLAG + '}')
    if (s.indexOf(FLAG) !== -1) return s
    return s.replace('"contentPlaybackContext":{', '"contentPlaybackContext":{' + FLAG + ',')
  }
  // YouTube builds the player request body with JSON.stringify; the flag goes in right there,
  // synchronously, whatever transport (fetch, XHR, gzip) carries it afterwards.
  JSON.stringify = nativeLike(function stringify() {
    var s = origStringify.apply(this, arguments)
    if (typeof s === 'string' && s.length > 200 && cfg().noAd && s.indexOf('"contentPlaybackContext"') !== -1) s = addFlagText(s)
    return s
  }, 'stringify')

  // Second line of defence on the player request itself: add the field if the body has no
  // contentPlaybackContext at all. Returns how the flag got there, for the diagnostics.
  function ensureFlagBody(endpoint, s) {
    if (s.indexOf(FLAG) !== -1) return { body: s, flag: 'sent' }
    try {
      var d = JSON.parse(s)
      var pr = endpoint === 'get_watch' ? d.playerRequest : d
      if (!pr || typeof pr !== 'object') return { body: s, flag: 'no-player-request' }
      pr.playbackContext = pr.playbackContext || {}
      pr.playbackContext.contentPlaybackContext = pr.playbackContext.contentPlaybackContext || {}
      pr.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd = true
      return { body: origStringify(d), flag: 'added' }
    } catch (e) { return { body: s, flag: 'unreadable' } }
  }

  // ---------- 2. no ads reach the player ----------
  var AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams']
  var AD_RE = /"(adPlacements|playerAds|adSlots|adBreakHeartbeatParams)"\s*:/g
  // Same-length rename ("adSlots" -> "xdSlots"): the player ignores unknown keys, and it is
  // safe on a response that is still streaming in.
  function neuter(text) {
    var n = 0
    var out = text.replace(AD_RE, function (m, k) { n++; return m.replace('"' + k, '"x' + k.slice(1)) })
    return { text: out, n: n }
  }
  function prune(o) {
    var n = 0
    if (o && typeof o === 'object') {
      for (var i = 0; i < AD_KEYS.length; i++) if (AD_KEYS[i] in o) { delete o[AD_KEYS[i]]; n++ }
    }
    return n
  }
  var PLAY_RE = /"playabilityStatus":\{"status":"([A-Z_]+)"(?:,"reason":"([^"]{0,140}))?/
  function readPlayability(text) {
    var m = text.match(PLAY_RE)
    return m ? { status: m[1], reason: m[2] || '' } : null
  }

  var RE_EP = /^\/youtubei\/v1\/(player|get_watch)$/
  var isYouTube = function (host) { return /(^|\.)youtube\.com$/.test(host) }
  var mediaArmed = false

  var origFetch = window.fetch
  window.fetch = nativeLike(function fetch(input, init) {
    var url
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href) } catch (e) { return origFetch.apply(this, arguments) }
    if (mediaArmed && /googlevideo\.com$/.test(url.hostname)) {
      mediaArmed = false
      send('media', { via: 'fetch' })
      var p = origFetch.apply(this, arguments)
      p.then(function (r) { send('mhead', { status: r.status }) }, function () { send('mhead', { status: 0 }) })
      return p
    }
    var m = url.pathname.match(RE_EP)
    if (!m || !isYouTube(url.hostname)) return origFetch.apply(this, arguments)
    return playerFetch(m[1], input, init)
  }, 'fetch')

  async function gunzipText(buf) {
    var stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
    return new Response(stream).text()
  }

  async function playerFetch(endpoint, input, init) {
    var tReq = ep()
    mediaArmed = true
    var req
    try { req = new Request(input, init) } catch (e) { return origFetch(input, init) }
    var flag = cfg().noAd ? 'unknown' : 'off'
    if (cfg().noAd && req.method === 'POST') {
      try {
        var buf = new Uint8Array(await req.clone().arrayBuffer())
        var gz = buf[0] === 0x1f && buf[1] === 0x8b
        var text = gz ? await gunzipText(buf) : new TextDecoder().decode(buf)
        var r = ensureFlagBody(endpoint, text)
        flag = r.flag
        if (r.flag === 'added' || (gz && r.flag !== 'sent')) {
          var h = new Headers(req.headers)
          h.delete('content-encoding')
          h.delete('content-length')
          req = new Request(req, { body: r.body, headers: h })
        }
      } catch (e) { flag = 'error' }
    }
    send('preq', { ep: endpoint, flag: flag, via: 'fetch', t: tReq })
    var res = await origFetch(req)
    send('phead', { ep: endpoint, status: res.status })
    var type = res.headers.get('content-type') || ''
    if (res.status !== 200 || !res.body || type.indexOf('json') === -1) return res

    var dec = new TextDecoder()
    var enc = new TextEncoder()
    var carry = ''
    var ads = 0
    var bytes = 0
    var seen = false
    var transform = new TransformStream({
      transform: function (chunk, ctl) {
        bytes += chunk.byteLength
        var s = carry + dec.decode(chunk, { stream: true })
        if (!seen) {
          var pl = readPlayability(s)
          if (pl) { seen = true; send('presp', { ep: endpoint, status: pl.status, reason: pl.reason }) }
        }
        var r = neuter(s)
        ads += r.n
        // keep the tail: a key may straddle the next chunk
        var cut = Math.max(0, r.text.length - 40)
        ctl.enqueue(enc.encode(r.text.slice(0, cut)))
        carry = r.text.slice(cut)
      },
      flush: function (ctl) {
        var r = neuter(carry + dec.decode())
        ads += r.n
        if (!seen) {
          var pl = readPlayability(r.text)
          send('presp', { ep: endpoint, status: pl ? pl.status : 'UNSEEN', reason: pl ? pl.reason : '' })
        }
        ctl.enqueue(enc.encode(r.text))
        send('pend', { ep: endpoint, ads: ads, bytes: bytes })
      },
    })
    var headers = new Headers(res.headers)
    headers.delete('content-length')
    headers.delete('content-encoding')
    return new Response(res.body.pipeThrough(transform), { status: res.status, statusText: res.statusText, headers: headers })
  }

  // XHR path (the mobile site normally uses fetch; this keeps ads out if it ever doesn't).
  var XP = XMLHttpRequest.prototype
  var xOpen = XP.open
  var xSend = XP.send
  var respDesc = Object.getOwnPropertyDescriptor(XP, 'response')
  var textDesc = Object.getOwnPropertyDescriptor(XP, 'responseText')
  XP.open = function (method, u) {
    this.__s7 = null
    this.__s7t = undefined
    try {
      var url = new URL(String(u), location.href)
      var m = url.pathname.match(RE_EP)
      if (m && isYouTube(url.hostname)) this.__s7 = m[1]
    } catch (e) {}
    return xOpen.apply(this, arguments)
  }
  XP.send = function (body) {
    var endpoint = this.__s7
    if (endpoint) {
      var flag = 'off'
      if (cfg().noAd) {
        if (typeof body === 'string') { var r = ensureFlagBody(endpoint, body); body = r.body; flag = r.flag } else flag = 'binary'
      }
      mediaArmed = true
      send('preq', { ep: endpoint, flag: flag, via: 'xhr' })
      var x = this
      x.addEventListener('readystatechange', function () { if (x.readyState === 2) send('phead', { ep: endpoint, status: x.status }) })
    }
    return xSend.call(this, body)
  }
  function xhrFiltered(x) {
    if (x.__s7t !== undefined) return x.__s7t
    var raw = textDesc.get.call(x)
    var r = neuter(raw)
    var pl = readPlayability(raw)
    send('presp', { ep: x.__s7, status: pl ? pl.status : 'UNSEEN', reason: pl ? pl.reason : '' })
    send('pend', { ep: x.__s7, ads: r.n, bytes: raw.length })
    x.__s7t = r.text
    return r.text
  }
  var xhrReady = function (x) { return x.__s7 && x.readyState === 4 && x.status === 200 }
  Object.defineProperty(XP, 'responseText', {
    configurable: true,
    enumerable: true,
    get: function () {
      if (!xhrReady(this) || (this.responseType !== '' && this.responseType !== 'text')) return textDesc.get.call(this)
      return xhrFiltered(this)
    },
  })
  Object.defineProperty(XP, 'response', {
    configurable: true,
    enumerable: true,
    get: function () {
      var v = respDesc.get.call(this)
      if (!xhrReady(this)) return v
      if (this.responseType === '' || this.responseType === 'text') return xhrFiltered(this)
      if (this.responseType === 'json' && v && !this.__s7j) {
        this.__s7j = 1
        var n = 0
        if (Array.isArray(v)) v.forEach(function (e) { if (e) n += prune(e.playerResponse) })
        else n = prune(v)
        send('pend', { ep: this.__s7, ads: n, bytes: 0 })
      }
      return v
    },
  })

  // A watch page opened as a whole document carries its first player response inline,
  // made by YouTube's server without our flag. If that response plans ads, its streams carry
  // the backoff: drop it so the player asks for a fresh (flagged) one. Ads are pruned either way.
  var embedded
  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    configurable: true,
    get: function () { return embedded },
    set: function (v) {
      if (v && typeof v === 'object') {
        var n = prune(v)
        var status = v.playabilityStatus && v.playabilityStatus.status
        var drop = n > 0 && cfg().cold && cfg().noAd && status === 'OK' && location.pathname === '/watch'
        send('embedded', { ads: n, status: status || '', dropped: drop })
        embedded = drop ? undefined : v
      } else embedded = v
    },
  })

  // Feed and watch-page ad cards.
  var css = 'ytm-promoted-sparkles-web-renderer,ytm-promoted-video-renderer,ad-slot-renderer,ytm-companion-ad-renderer,' +
    'ytm-display-ad-renderer,ytm-promoted-sparkles-text-search-renderer,ytm-in-feed-ad-layout-renderer,' +
    'ytm-ad-slot-renderer,.ytp-ad-module,.video-ads{display:none!important}'
  var addStyle = function () {
    var st = document.createElement('style')
    st.textContent = css
    ;(document.head || document.documentElement).appendChild(st)
  }
  if (document.documentElement) addStyle()
  else document.addEventListener('DOMContentLoaded', addStyle)

  // ---------- 3. timings ----------
  var lastDown = 0
  document.addEventListener('touchstart', function () { lastDown = ep() }, { capture: true, passive: true })
  document.addEventListener('pointerdown', function () { if (ep() - lastDown > 400) lastDown = ep() }, true)
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null
    if (!a) return
    var v = vidOf(a.href)
    if (!v) return
    var now = ep()
    send('tap', { v: v, t: lastDown && now - lastDown < 1500 ? lastDown : now })
    mediaArmed = true
  }, true)

  var lastPath = location.pathname + location.search
  function checkNav(kind) {
    var p = location.pathname + location.search
    if (p === lastPath) return
    lastPath = p
    var v = vidOf(location.href)
    if (v) mediaArmed = true
    send('nav', { path: location.pathname, v: v, down: lastDown, kind: kind })
  }
  ;['pushState', 'replaceState'].forEach(function (k) {
    var o = history[k]
    history[k] = nativeLike(function () { var r = o.apply(this, arguments); checkNav(k); return r }, k)
  })
  window.addEventListener('popstate', function () { checkNav('pop') })

  try {
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (en) {
        if (en.name.indexOf('googlevideo.com') !== -1 && en.name.indexOf('/videoplayback') !== -1) {
          send('media', { via: 'timing', t: ep(en.startTime) })
        }
      })
    }).observe({ type: 'resource' })
  } catch (e) {}

  var srcKind = function (v) {
    var s = v.currentSrc || v.src || ''
    return s.indexOf('blob:') === 0 ? 'blob (MSE)' : s.indexOf('https:') === 0 ? 'direct' : s ? 'other' : 'none'
  }
  function watchFrames(v) {
    if (v.__s7f || !v.requestVideoFrameCallback) return
    v.__s7f = 1
    v.requestVideoFrameCallback(function (now, md) {
      v.__s7f = 0
      var t = ep(md && md.presentationTime > 0 ? md.presentationTime : now)
      if (v.paused) { send('frame0', { t: t }); return }
      send('frame', { t: t, mt: md ? md.mediaTime : -1, w: md ? md.width : 0, h: md ? md.height : 0 })
    })
  }
  ;['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'waiting', 'error', 'seeked'].forEach(function (n) {
    document.addEventListener(n, function (e) {
      var v = e.target
      if (!(v instanceof HTMLVideoElement) || !isWatchPath()) return
      var d = { e: n, ct: Math.round(v.currentTime * 100) / 100, rs: v.readyState }
      if (n === 'loadstart') d.src = srcKind(v)
      if (n === 'error') d.code = v.error ? v.error.code : 0
      if (n === 'playing') {
        d.muted = v.muted
        if (v.closest && v.closest('.ad-showing,.ad-interrupting')) send('ad', {})
      }
      send('vev', d)
      if (n !== 'waiting' && n !== 'error') watchFrames(v)
    }, true)
  })
  var origPlay = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = nativeLike(function play() {
    var v = this
    var r = origPlay.apply(this, arguments)
    if (v instanceof HTMLVideoElement && isWatchPath()) {
      send('playcall', {})
      if (r && r.catch) r.catch(function (e) { send('playerr', { name: (e && e.name) || 'error' }) })
    }
    return r
  }, 'play')
})()
