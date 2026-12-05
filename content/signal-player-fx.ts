// @ts-nocheck
// Signal 5.0 player motion: original Signal's player-fx.html layer (orbit-app/signal/player-fx.html, Signal 3.0) moved
// from a see-through page over AVPlayer into an overlay inside YouTube's own player. The drawing is fxlib.js (PLFX,
// SKFX, BUFX, verbatim in ./vendor/fxlib.ts); this file is the original PFX controller plus the triggers, which now read
// YouTube's <video> events instead of native callbacks:
//   play/pause (pp)  a play or pause within 700 ms of a tap on the player
//   prev/next (pn)   touch-down on YouTube's previous/next buttons
//   skip ±10 (seek)  a 4–16 s jump within 600 ms of a tap on the player (YouTube's double tap); taps stack, out 0.9 s
//   hold 2× (spd)    the rate turning 2 while a finger is down on the player
//   buffering (buf)  'waiting' on the playing video for more than 150 ms; the exit pops into the Pause icon
//   sponsor (sb)     SponsorBlock: the 3 s countdown chip, ×, skip, "Skipped" with UNDO (signalSponsor below)
// Nothing here touches the media request path; spare players (SignalParked) never draw anything.
import { loadFxlib } from './original-signal/fxlib'
import { nouPolicy } from './utils'

const tt = (s: string) => nouPolicy.createHTML(s) as unknown as string
const W = 844
const H = 390

export const PLAYER_FX_CSS = `
#signal-pfx { position: absolute; inset: 0; z-index: 60; overflow: hidden; pointer-events: none; }
#signal-pfx.skv { background: none; cursor: default; touch-action: auto; }
#signal-pfx .scene { display: none; }
#signal-pfx .sbc { pointer-events: auto; }
#signal-pfx .pt { position: absolute; border-radius: 50%; opacity: 0; }
#signal-pfx .spk { position: absolute; opacity: 0; clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%); }
#signal-pfx-ctl { position: absolute; inset: 0; pointer-events: none; }
#signal-pfx-ctl .cb { position: absolute; display: flex; align-items: center; justify-content: center; pointer-events: none; }
#signal-pfx-ctl .cb svg { display: block; overflow: visible; }
#signal-pfx-ctl .cb .g { display: flex; align-items: center; justify-content: center; filter: drop-shadow(0 1px 2px #000a); }
#signal-pfx-ctl .cb .fx { position: absolute; left: 50%; top: 50%; width: 0; height: 0; pointer-events: none; z-index: 3; }
#signal-pfx-ctl .slot { position: absolute; width: 64px; height: 64px; margin: -32px; pointer-events: none; }
#signal-pfx-ctl .pt { position: absolute; border-radius: 50%; opacity: 0; }
#signal-pfx-ctl .spk { position: absolute; opacity: 0; clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%); }
/* YouTube's own versions step aside while Signal's play (the buffering spinner, the double-tap seek bubble) */
html.signal-fx-buf #movie_player :is(.spinner, .ytp-spinner, .player-spinner) { opacity: 0 !important; }
html.signal-fx-seek :is(ytw-player-seek-overlay, .ytwPlayerSeekOverlayHost, .ytp-doubletap-ui-legacy, .player-controls-doubletap-ui) { opacity: 0 !important; }
`

type Prefs = Record<string, string>
let prefs: Prefs = {}
const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
const styleOf = (k: string) => (still.matches ? 'none' : prefs[k] || 'none')

export function setPlayerFxPrefs(p: Prefs) {
  prefs = { ...p }
  document.documentElement.classList.toggle('signal-fx-buf', styleOf('buf') !== 'none')
  document.documentElement.classList.toggle('signal-fx-seek', styleOf('seek') !== 'none')
}

const parked = () => Boolean((window as any).SignalParked)

// ---- the stage (player-fx.html, verbatim logic) ----
let stage: HTMLElement | null = null
let ov: HTMLElement | null = null
let inn: HTMLElement | null = null
let ctlL: HTMLElement | null = null
let k = 1, oy = 0, vw = 390, vh = 219

function host(): HTMLElement | null {
  return document.querySelector('#player-container-id') || document.querySelector('#movie_player')
}

export function ensureStage(): boolean {
  const h = host()
  if (!h) return false
  loadFxlib()
  if (!stage || !stage.isConnected || stage.parentElement !== h) {
    stage?.remove()
    ctlL?.remove()
    stage = document.createElement('div')
    stage.id = 'signal-pfx'
    stage.className = 'skv'
    stage.setAttribute('aria-hidden', 'true')
    stage.innerHTML = tt('<div class="sk-in"><div class="ov"></div></div>')
    inn = stage.querySelector('.sk-in')
    ov = stage.querySelector('.ov')
    ctlL = document.createElement('div')
    ctlL.id = 'signal-pfx-ctl'
    if (getComputedStyle(h).position === 'static') h.style.position = 'relative'
    h.appendChild(stage)
    h.appendChild(ctlL)
  }
  const r = h.getBoundingClientRect()
  if (r.width && (r.width !== vw || r.height !== vh)) size(r.width, r.height)
  return true
}

// the reference stage (844 × 390) spans the video's width, centred top to bottom
function size(w: number, h: number) {
  vw = w
  vh = h
  k = w / W
  oy = (h - H * k) / 2
  if (inn) inn.style.transform = `translate(0px,${oy}px) scale(${k})`
}

// ---- player controls (PLFX): the new icon over YouTube's while it animates ----
export function ctl(key: string, style: string, x: number, y: number, sz: number, on: boolean) {
  const P = (window as any).PLFX
  const F = P?.FX[style]
  const I = P?.ICON[key]
  if (!F || !I || !ctlL) return
  const st = { auto: on, playing: on, cc: on, fs: on }
  const b = document.createElement('div')
  b.className = 'cb'
  const box = sz + 16
  b.style.cssText = `left:${x - box / 2}px;top:${y - box / 2}px;width:${box}px;height:${box}px`
  b.innerHTML = tt(`<span class="g">${I(st)[0]}</span><span class="fx"></span>`)
  const s = b.querySelector('svg')
  s?.setAttribute('width', String(sz))
  s?.setAttribute('height', String(sz))
  ctlL.appendChild(b)
  F.f(b, b.querySelector('.g'), b.querySelector('.fx'), sz, on, key)
  setTimeout(() => b.remove(), 760)
}

// ---- skip ±10 s (SKFX.SEEK): stacks per tap, out 0.9 s after the last ----
let cur: any = null
function seekOut(o: any) {
  if (cur === o) cur = null
  clearTimeout(o.timer)
  const a = o.st.out(o.el, o.dir)
  const rm = () => o.el.remove()
  if (a) a.onfinish = rm
  else setTimeout(rm, 300)
}
export function seek(style: string, d: number, total: number, first: boolean) {
  const S = (window as any).SKFX
  if (!S || !ov) return
  const st = S.SEEK[style] || S.SEEK.plain
  if (cur && (first || cur.dir !== d || cur.st !== st)) seekOut(cur)
  let isFirst = false
  if (!cur) {
    isFirst = true
    cur = { dir: d, el: st.make(ov, d), st }
  }
  cur.st.hit(cur.el, d, total, isFirst, ov)
  clearTimeout(cur.timer)
  const me = cur
  cur.timer = setTimeout(() => seekOut(me), 900)
}

// ---- hold for 2× (SKFX.SPEED) ----
let hs: any = null
export function spdOn(style: string) {
  const S = (window as any).SKFX
  if (hs || !S || !ov) return
  const st = S.SPEED[style] || S.SPEED.plain
  hs = { st, s: st.on(ov) }
}
export function spdOff() {
  if (!hs) return
  hs.st.off(hs.s)
  hs = null
}

// ---- sponsor skip (SKFX.SPON) ----
let sp: any = null
let spHandlers: { keep: () => void; now: () => void; undo: () => void } | null = null
function placeChip(e: HTMLElement) {
  // bottom-right, just above the timeline: the reference position (SBX/SBY) already is, in stage units
  e.style.top = `${H - 74}px`
}
function chip(style: string) {
  const S = (window as any).SKFX
  const st = S.SPON[style] || S.SPON.plain
  if (sp && sp.st === st) return sp
  if (sp) sbEnd(true)
  const e = st.make(ov)
  placeChip(e)
  const me = (sp = { st, e, n: 0, done: false })
  e.addEventListener(
    'pointerdown',
    (ev: Event) => {
      ev.stopPropagation()
      ev.preventDefault()
      const t = (ev.target as Element).closest('.sbx,.sbu')
      if (t && t.classList.contains('sbx')) {
        spHandlers?.keep()
        sbEnd()
      } else if (t) {
        spHandlers?.undo()
        sbEnd()
      } else if (!me.done) spHandlers?.now()
    },
    true,
  )
  return me
}
export function sbCount(style: string, n: number) {
  if (!ensureStage()) return
  const c = chip(style)
  if (c.done || c.n === n) return
  c.st.tick(c.e, n, !c.n, ov)
  c.n = n
}
export function sbSkip(style: string, secs: number, p0: number, p1: number) {
  if (!ensureStage()) return
  const S = (window as any).SKFX
  let c = sp && !sp.done ? sp : null
  if (!c) {
    c = chip(style)
    c.st.tick(c.e, 1, true, ov)
  }
  c.done = true
  const x0 = 24 * (W / vw), x1 = W - 24 * (W / vw)
  const bx = (p: number) => x0 + p * (x1 - x0)
  c.st.skip(c.e, ov, { p0, p1, bx })
  clearTimeout(c.t)
  c.t = setTimeout(
    () => {
      if (sp !== c) return
      c.st.result(c.e, secs)
      c.t = setTimeout(() => {
        if (sp === c) sbEnd()
      }, 2600)
    },
    c.st === S.SPON.plain ? 0 : 300,
  )
}
export function sbEnd(now?: boolean) {
  const c = sp
  if (!c) return
  sp = null
  clearTimeout(c.t)
  if (now) {
    c.e.remove()
    return
  }
  const a = c.st.out(c.e)
  if (a) a.onfinish = () => c.e.remove()
  else c.e.remove()
}

// ---- buffering (BUFX) in the play/pause slot; its exit hands over into the icon popping in ----
let bf: any = null
function bufKill() {
  if (!bf) return
  if (bf.s && bf.s.iv) clearInterval(bf.s.iv)
  bf.slot.remove()
  bf = null
}
export function bufOn(style: string, x: number, y: number, sz: number) {
  const B = (window as any).BUFX
  if (!B || !ctlL) return
  if (bf && bf.style === style && !bf.stopping) return
  bufKill()
  const st = B.STY[style] || B.STY.plain
  const slot = document.createElement('div')
  slot.className = 'slot'
  slot.style.left = x + 'px'
  slot.style.top = y + 'px'
  slot.style.transform = `scale(${sz / 44})`
  ctlL.appendChild(slot)
  bf = { style, st, slot, s: st.start(slot) }
}
export function bufOff(playing: boolean, show: boolean) {
  const b = bf
  const B = (window as any).BUFX
  if (!b || b.stopping) return
  b.stopping = true
  if (b.s && b.s.iv) clearInterval(b.s.iv)
  b.st.stop(b.s, b.slot, (anim: boolean) => {
    if (bf !== b) return
    if (!show) {
      setTimeout(() => {
        if (bf === b) bufKill()
      }, 420)
      return
    }
    const icon = playing ? B.pause : (window as any).PLFX.ICON.play({ playing: false })[0]
    const p = document.createElement('div')
    p.style.cssText = 'position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px;filter:drop-shadow(0 1px 2px #000a)'
    p.innerHTML = tt(icon)
    b.slot.appendChild(p)
    const fin = () =>
      setTimeout(() => {
        if (bf === b) bufKill()
      }, 60)
    if (anim)
      p.animate(
        [
          { transform: 'scale(.3)', opacity: 0 },
          { transform: 'scale(1.15)', opacity: 1, offset: 0.6 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
      ).onfinish = fin
    else fin()
  })
}

// ---- triggers ----
const PROGRESS_SEL = '.ytPlayerProgressBarHost, .ytChapteredProgressBarHost, .ytp-progress-bar, .progress-bar, [role="slider"]'
let lastTouchAt = 0
let touchDown = false
let lastTime = 0
let seekRun = { dir: 0, total: 0, at: 0 }
let bufTimer = 0
let haptic: (style?: string) => void = () => {}

const mainVideo = (v: EventTarget | null): v is HTMLVideoElement =>
  v instanceof HTMLVideoElement && Boolean(v.closest('#movie_player, #player-container-id')) && !parked()

function centre() {
  const r = host()?.getBoundingClientRect()
  return r ? { x: r.width / 2, y: r.height / 2 } : { x: 195, y: 110 }
}

function onPointerDown(ev: PointerEvent) {
  const t = ev.target instanceof Element ? ev.target : null
  if (!t || parked()) return
  const h = host()
  if (!h || !h.contains(t)) return
  if (t.closest('#signal-pfx .sbc')) return
  touchDown = true
  if (!t.closest(PROGRESS_SEL)) lastTouchAt = Date.now()
  const b = t.closest('button')
  const label = (b?.getAttribute('aria-label') || '') + ' ' + (b?.className || '')
  const pn = /next/i.test(label) ? 'next' : /previous|prev/i.test(label) ? 'prev' : ''
  if (b && pn && styleOf('pn') !== 'none' && ensureStage()) {
    const r = b.getBoundingClientRect(), hr = h.getBoundingClientRect()
    ctl(pn, styleOf('pn'), r.left - hr.left + r.width / 2, r.top - hr.top + r.height / 2, 28, false)
  }
}
function onPointerUp() {
  touchDown = false
  spdOff()
}

function onPlayPause(ev: Event) {
  const v = ev.target
  if (!mainVideo(v)) return
  if (Date.now() - lastTouchAt > 700) return
  if (styleOf('pp') === 'none' || !ensureStage()) return
  const c = centre()
  ctl('play', styleOf('pp'), c.x, c.y, 44, ev.type === 'play')
}

function onTime(ev: Event) {
  const v = ev.target
  if (!mainVideo(v) || v.seeking) return
  lastTime = v.currentTime
}

function onSeeking(ev: Event) {
  const v = ev.target
  if (!mainVideo(v)) return
  const now = Date.now()
  const delta = v.currentTime - lastTime
  lastTime = v.currentTime
  if (now - lastTouchAt > 600 || Math.abs(delta) < 4 || Math.abs(delta) > 16) return
  if (styleOf('seek') === 'none' || !ensureStage()) return
  const dir = delta > 0 ? 1 : -1
  const first = !(seekRun.dir === dir && now - seekRun.at < 900)
  seekRun = { dir, total: (first ? 0 : seekRun.total) + Math.round(Math.abs(delta)), at: now }
  seek(styleOf('seek'), dir, seekRun.total, first)
  haptic()
}

function onRate(ev: Event) {
  const v = ev.target
  if (!mainVideo(v)) return
  if (v.playbackRate >= 2 && touchDown && styleOf('spd') !== 'none' && ensureStage()) {
    spdOn(styleOf('spd'))
    haptic()
  } else if (v.playbackRate < 2) spdOff()
}

function onWaiting(ev: Event) {
  const v = ev.target
  if (!mainVideo(v) || v.paused || styleOf('buf') === 'none') return
  clearTimeout(bufTimer)
  bufTimer = window.setTimeout(() => {
    if (!v.paused && v.readyState < 3 && ensureStage()) {
      const c = centre()
      bufOn(styleOf('buf'), c.x, c.y, 44)
    }
  }, 150)
}
function onPlaying(ev: Event) {
  const v = ev.target
  if (!mainVideo(v)) return
  clearTimeout(bufTimer)
  // the exit pops into Pause only when YouTube's controls are showing; otherwise it just leaves
  bufOff(true, Boolean(document.querySelector('#player-control-overlay.fadein')))
}

let installed = false
export function installSignalPlayerFx(opts: { haptic: (style?: string) => void }) {
  if (installed) return
  installed = true
  haptic = opts.haptic
  const style = document.createElement('style')
  style.id = '_signal_player_fx_css'
  style.textContent = PLAYER_FX_CSS
  ;(document.head || document.documentElement).appendChild(style)
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('pointerup', onPointerUp, true)
  document.addEventListener('pointercancel', onPointerUp, true)
  // media events do not bubble: listen on the way down, like the iOS bridge does
  document.addEventListener('play', onPlayPause, true)
  document.addEventListener('pause', onPlayPause, true)
  document.addEventListener('timeupdate', onTime, true)
  document.addEventListener('seeking', onSeeking, true)
  document.addEventListener('ratechange', onRate, true)
  document.addEventListener('waiting', onWaiting, true)
  document.addEventListener('playing', onPlaying, true)
}

// ---- SponsorBlock with original Signal's countdown (3 s, × keeps watching, tap skips now, UNDO goes back) ----
type Seg = { segment: [number, number] }
const kept = new Set<string>()
let active: { key: string; timer: number; started: number } | null = null

export function signalSponsor(videoId: string, seg: Seg, now: number, duration: number, seekTo: (t: number) => void): boolean {
  const style = styleOf('sb')
  const [start, end] = seg.segment
  const key = `${videoId}:${start}:${end}`
  if (style === 'none') {
    seekTo(end)
    return true
  }
  if (kept.has(key)) return true
  if (active?.key === key) return true
  if (active) clearInterval(active.timer)
  const skip = () => {
    if (!active || active.key !== key) return
    clearInterval(active.timer)
    active = null
    seekTo(end)
    sbSkip(style, Math.round(end - start), duration ? start / duration : 0, duration ? end / duration : 0)
    haptic()
  }
  spHandlers = {
    keep: () => {
      kept.add(key)
      if (active?.key === key) clearInterval(active.timer)
      active = null
    },
    now: skip,
    undo: () => {
      kept.add(key)
      seekTo(start)
    },
  }
  let n = 3
  sbCount(style, n)
  active = {
    key,
    started: now,
    timer: window.setInterval(() => {
      n -= 1
      if (n > 0) sbCount(style, n)
      else skip()
    }, 1000),
  }
  return true
}

// The video left the segment by itself (or the user seeked away): drop the countdown.
export function signalSponsorLeft() {
  if (!active) return
  clearInterval(active.timer)
  active = null
  sbEnd()
}
