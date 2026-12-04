import { AppState, BackHandler, Button, Text, View } from 'react-native'
import { useEffect, useRef, useState } from 'react'
import { useObserveEffect } from '@legendapp/state/react'
import { ui$ } from '@/states/ui'
import { handleSplitBack } from '@/lib/split-view'
import { openSharedUrl } from '@/lib/page'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { useIncomingShare } from '@/lib/incoming-share'
import { parseSharedUrl } from '@/lib/share-intent'
import * as Linking from 'expo-linking'
import { MainPage } from '@/components/page/MainPage'
import { isAndroid, isIos, nIf } from '@/lib/utils'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { settings$ } from '@/states/settings'
import { syncNativeSettings } from '@/lib/native-settings'
import { sleepTimer$ } from '@/states/sleep-timer'
import { showToast } from '@/lib/toast'
import { flushSignalDiagnostics, markSignalLaunch, recordSignalDiagnostic } from '@/lib/signal-diagnostics'
import { t } from 'i18next'
import { addSleepTimerListener, getNativeSleepTimerRemainingMs, hasSleepTimerNativeSupport } from '@/lib/sleep-timer-native'

// The activity can be recreated while the process (and this JS runtime) stays
// alive on the media service, so the launch intent has to be read on every
// mount. Every read of it that follows the tap we already served returns that
// same link again, so remember the last one and let a re-read pass. A `url`
// event is always a fresh tap -- even of a link already watched -- and is never
// filtered.
let lastHandledDeepLink: string | null = null
let cachedScript: Promise<string> | undefined

function loadContentScript() {
  return cachedScript ??= (async () => {
    const start = performance.now()
    const [{ localUri }] = await Asset.loadAsync(require('../assets/scripts/main.bjs'))
    recordSignalDiagnostic('asset-ready', performance.now() - start)
    if (!localUri) throw new Error('Missing content script')

    // Read the local iOS asset directly, avoiding the React Native fetch bridge.
    let script = ''
    if (isIos && localUri.startsWith('file:')) {
      script = await new File(localUri).text().catch(() => '')
    }
    if (!script) {
      const response = await fetch(localUri)
      if (!response.ok && response.status !== 0) throw new Error('Could not read content script')
      script = await response.text()
    }
    if (!script.trim()) throw new Error('Empty content script')
    recordSignalDiagnostic('script-ready', performance.now() - start)
    return script
  })().catch((error) => {
    cachedScript = undefined
    recordSignalDiagnostic('script-failed')
    throw error
  })
}

if (isIos) {
  markSignalLaunch()
  void loadContentScript().catch(() => {})
}

function openDeepLink(url: string) {
  lastHandledDeepLink = url
  openSharedUrl(url)
}

export default function HomeScreen() {
  const [scriptOnStart, setScriptOnStart] = useState('')
  const [scriptFailed, setScriptFailed] = useState(false)
  const [scriptAttempt, setScriptAttempt] = useState(0)
  const { resolvedSharedPayloads, clearSharedPayloads, isResolving } = useIncomingShare()
  const handledPayloadKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (isResolving) {
      return
    }
    if (resolvedSharedPayloads.length === 0) {
      handledPayloadKeyRef.current = null
      return
    }

    const payload = resolvedSharedPayloads[0]
    const key = `${payload.contentType ?? 'text'}:${payload.contentUri ?? ''}:${payload.value}`
    if (handledPayloadKeyRef.current === key) {
      return
    }
    handledPayloadKeyRef.current = key

    let url: string | null = null
    if (payload.contentType === 'website' && payload.contentUri) {
      url = payload.contentUri
    } else {
      url = parseSharedUrl({ webUrl: payload.contentUri ?? undefined, text: payload.value ?? undefined })
    }

    if (url) {
      openSharedUrl(url)
    }

    clearSharedPayloads()
  }, [resolvedSharedPayloads, isResolving, clearSharedPayloads])

  useEffect(() => {
    let cancelled = false
    void loadContentScript().then((script) => {
      if (!cancelled) setScriptOnStart(script)
    }).catch(() => {
      if (!cancelled) setScriptFailed(true)
    })
    return () => { cancelled = true }
  }, [scriptAttempt])

  useEffect(() => {
    if (!isIos) return
    let frame: number | undefined
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        recordSignalDiagnostic('active')
        const startedAt = performance.now()
        frame = requestAnimationFrame(() => {
          frame = undefined
          recordSignalDiagnostic('foreground-frame', performance.now() - startedAt)
        })
      }
      if (state === 'background') {
        if (frame !== undefined) cancelAnimationFrame(frame)
        frame = undefined
        recordSignalDiagnostic('background')
        void flushSignalDiagnostics()
      }
    })
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      subscription.remove()
    }
  }, [])

  useEffect(() => {
    // @ts-expect-error
    NouTubeViewModule.addListener('log', (evt) => {
      console.log('[kotlin]', evt.msg)
    })

    if (isAndroid || isIos) {
      syncNativeSettings()
    }

    let sleepTimerSubscription: { remove?: () => void } | undefined
    if (isAndroid && hasSleepTimerNativeSupport()) {
      void getNativeSleepTimerRemainingMs()
        .then((remainingMs) => sleepTimer$.setRemainingMs(remainingMs))
        .catch((error) => {
          console.error('getSleepTimerRemainingMs failed', error)
        })

      sleepTimerSubscription = addSleepTimerListener((evt) => {
        sleepTimer$.setRemainingMs(evt.remainingMs ?? null)
        if (evt.reason === 'expired') {
          showToast(t('sleepTimer.expiredToast'))
        }
      })
    } else {
      sleepTimer$.clear()
    }

    const backSubscription = BackHandler.addEventListener('hardwareBackPress', function () {
      // Back out of the split watch view first: it always returns to the
      // browsing webview instead of stepping back through videos.
      if (handleSplitBack()) {
        return true
      }
      const webview = ui$.webview.get()
      webview?.goBack()
      return true
    })

    return () => {
      sleepTimerSubscription?.remove?.()
      backSubscription.remove()
    }
  }, [])

  useEffect(() => {
    // Neither source is enough on its own: a cold start (or a recreated
    // activity) only exposes the link through getInitialURL(), while a link
    // arriving at a live activity only fires the `url` event.
    void Linking.getInitialURL()
      .then((url) => {
        if (url && url !== lastHandledDeepLink) {
          openDeepLink(url)
        }
      })
      .catch((error) => {
        console.error('getInitialURL failed', error)
      })

    const subscription = Linking.addEventListener('url', (e) => {
      openDeepLink(e.url)
    })
    return () => subscription.remove()
  }, [])

  useObserveEffect(ui$.url, () => {
    ui$.queueModalOpen.set(false)
  })

  useObserveEffect(settings$, () => {
    if (isAndroid || isIos) {
      syncNativeSettings()
    }
  })

  if (scriptFailed) {
    return (
      <View className="flex-1 items-center justify-center gap-2">
        <Text className="text-zinc-900 dark:text-white">Signal could not load its player files.</Text>
        <Button title="Retry" onPress={() => {
          setScriptFailed(false)
          setScriptAttempt((attempt) => attempt + 1)
        }} />
      </View>
    )
  }
  return nIf(scriptOnStart, <MainPage contentJs={scriptOnStart} />)
}
