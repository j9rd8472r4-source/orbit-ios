import { getEnabledBlocklistValues, normalizeBlocklistValue } from '../lib/blocklist'
import { noutubeBlocklistEvent } from './noutube'

const blockedClass = '_nou_blocked'
const styleId = '_nou_blocklist_css'

const itemSelector = [
  'ytm-media-item',
  'ytm-compact-video-renderer',
  'ytm-video-with-context-renderer',
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-rich-item-renderer',
  'yt-lockup-view-model',
  'yt-lockup-metadata-view-model',
].join(',')

function ensureStyle() {
  if (document.getElementById(styleId)) {
    return
  }

  const style = document.createElement('style')
  style.id = styleId
  style.textContent = `.${blockedClass}{display:none!important;}`
  ;(document.head || document.documentElement).appendChild(style)
}

function getText(el: Element | null | undefined) {
  return el?.textContent?.trim() || ''
}

function getTitleTexts(item: Element) {
  return [
    getText(item.querySelector('h3')),
    getText(item.querySelector('h4')),
    getText(item.querySelector('#video-title')),
    getText(item.querySelector('a#video-title')),
    getText(item.querySelector('.yt-lockup-metadata-view-model-wiz__title')),
    getText(item.querySelector('.yt-core-attributed-string[role="text"]')),
  ].filter(Boolean)
}

function getChannelTexts(item: Element) {
  const channelLinks = Array.from(
    item.querySelectorAll<HTMLAnchorElement>(
      'a[href^="/@"],a[href^="/channel/"],a[href^="/c/"],a[href^="/user/"],a[href*="youtube.com/@"],a[href*="youtube.com/channel/"]',
    ),
  )

  return [
    ...channelLinks.flatMap((link) => [link.textContent?.trim(), link.getAttribute('href') || '', link.href || '']),
    getText(item.querySelector('.yt-lockup-metadata-view-model-wiz__metadata')),
    getText(item.querySelector('ytm-badge-and-byline-renderer')),
    getText(item.querySelector('ytd-channel-name')),
    getText(item.querySelector('#channel-name')),
  ].filter(Boolean)
}

export function installBlocklistFilter() {
  let channels = new Set<string>()
  let keywords: string[] = []
  const apply = (item: Element) => {
    const matchesKeyword = (text: string) => {
      const value = normalizeBlocklistValue(text)
      return Boolean(value && keywords.some((keyword) => value.includes(keyword)))
    }
    const blocked = (keywords.length > 0 &&
      (getTitleTexts(item).some(matchesKeyword) || matchesKeyword(item.getAttribute('aria-label') || ''))) ||
      (channels.size > 0 && getChannelTexts(item).some((text) => channels.has(normalizeBlocklistValue(text || ''))))
    item.classList.toggle(blockedClass, blocked)
  }

  const observer = new MutationObserver((mutations) => {
    const items = new Set<Element>()
    for (const mutation of mutations) {
      const parent = mutation.target instanceof Element ? mutation.target.closest(itemSelector) : null
      if (parent) items.add(parent)
      mutation.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return
        if (node.matches(itemSelector)) items.add(node)
        node.querySelectorAll(itemSelector).forEach((item) => items.add(item))
      })
    }
    for (const item of items) if (item.isConnected) apply(item)
  })
  const update = () => {
    const blocklist = window.NouTube?.getBlocklist?.()
    channels = new Set(getEnabledBlocklistValues(blocklist?.channels ?? []))
    keywords = getEnabledBlocklistValues(blocklist?.keywords ?? [])
    observer.disconnect()
    if (!channels.size && !keywords.length) {
      document.querySelectorAll(`.${blockedClass}`).forEach((item) => item.classList.remove(blockedClass))
      return
    }
    ensureStyle()
    document.querySelectorAll(itemSelector).forEach(apply)
    observer.observe(document.documentElement, { childList: true, subtree: true })
  }

  update()
  window.addEventListener(noutubeBlocklistEvent, update)
}
