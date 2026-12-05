import '@/lib/i18n'
import './global.css'

import { StatusBar } from 'expo-status-bar'
import { settings$ } from '@/states/settings'
import { AppState, Appearance, View, useWindowDimensions } from 'react-native'
import NouTubeViewModule from '@/modules/nou-tube-view'
import { useObserveEffect, useValue } from '@legendapp/state/react'
import { Slot } from 'expo-router'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useEffect } from 'react'
import { ui$ } from '@/states/ui'
import { nIf } from '@/lib/utils'
import { applyPalette, getDynamicPalette } from '@/lib/dynamic-palette'
import { dynamicPalette$ } from '@/lib/theme'
import { syncFeedNotificationTask } from '@/lib/feed-notifications'
import { ShootFromBlack } from '@/components/signal/ShootFromBlack'
import { SignalStatusStrip } from '@/components/signal/SignalStatusStrip'
import { signal } from '@/components/signal/tokens'

function RootLayoutContent() {
  const feedsEnabled = useValue(settings$.feedsEnabled)
  const feedNotificationsEnabled = useValue(settings$.feedNotificationsEnabled)
  useEffect(() => {
    const reconcile = () => {
      void syncFeedNotificationTask().catch((error) => console.error('Feed background task registration failed:', error))
    }
    reconcile()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reconcile()
    })
    return () => subscription.remove()
  }, [feedsEnabled, feedNotificationsEnabled])

  useObserveEffect(settings$.theme, ({ value }) => {
    // Signal is Dark Aerospace: dark unless Light was picked on purpose
    Appearance.setColorScheme?.(value ?? 'dark')
  })

  const dynamicColor = useValue(settings$.dynamicColor)
  useEffect(() => {
    const update = () => {
      const palette = dynamicColor ? getDynamicPalette() : null
      if (JSON.stringify(palette) !== JSON.stringify(dynamicPalette$.peek())) {
        dynamicPalette$.set(palette)
        applyPalette(palette)
      }
    }
    update()
    // The wallpaper may have changed while the app was in the background.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && update())
    return () => sub.remove()
  }, [dynamicColor])

  useEffect(() => {
    return () => {
      ;(NouTubeViewModule as any).exit?.()
    }
  }, [])

  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const pictureInPicture = useValue(ui$.pictureInPicture)

  return (
    <View
      className="flex-1"
      style={{
        backgroundColor: signal.feed,
        paddingLeft: pictureInPicture ? 0 : insets.left,
        paddingRight: pictureInPicture ? 0 : insets.right,
      }}
    >
      <StatusBar style="light" />
      {nIf(
        !pictureInPicture,
        <View style={{ height: insets.top, zIndex: 10 }}>
          <SignalStatusStrip width={width} height={insets.top} />
        </View>,
      )}
      <Slot />
      {nIf(
        !pictureInPicture,
        <View style={{ height: insets.bottom, backgroundColor: signal.feed }} />,
      )}
      <ShootFromBlack />
    </View>
  )
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <RootLayoutContent />
    </SafeAreaProvider>
  )
}
