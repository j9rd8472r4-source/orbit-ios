import 'ts-node/register'

import { ExpoConfig } from 'expo/config'
import { version, versionCode } from './package.json'

const intentFilters = [
  {
    autoVerify: false,
    action: 'VIEW',
    data: ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube.com', 'youtu.be'].map((host) => ({
      scheme: 'https',
      host,
    })),
    category: ['BROWSABLE', 'DEFAULT'],
  },
]

module.exports = ({ config }: { config: ExpoConfig }) => {
  const signalVersion = '5.4'
  const signalBuild = '504'
  return {
    // The NouTube-based iOS builds share an identity separate from Signal 3.x.
    name: 'Signal',
    slug: 'noutube',
    version,
    // Signal 5.0: the approved Header Wedge icon (opaque 1024 px, project library signal-icon-options/HeaderWedge-1024.png)
    icon: './assets/images/icon.png',
    scheme: 'noutube',
    // Dark Aerospace: the window, WebKit (prefers-color-scheme) and the launch are dark; Settings › Appearance can still pick Light
    userInterfaceStyle: 'dark',
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'app.signal.noutube',
      // Unsigned build; Sideloadly signs it with the installer's Apple ID.
      version: signalVersion,
      buildNumber: signalBuild,
      infoPlist: {
        // The player keeps going with the screen off and on the lock screen.
        UIBackgroundModes: ['audio'],
        NSMicrophoneUsageDescription: 'Voice search on YouTube uses the microphone.',
        // Only standard HTTPS, so builds skip the export compliance prompt.
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      versionCode,
      permissions: ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'POST_NOTIFICATIONS', 'WAKE_LOCK'],
      adaptiveIcon: {
        foregroundImage: './assets/images/adaptive-icon.png',
        monochromeImage: './assets/images/monochrome-icon.png',
        backgroundColor: '#ffffff',
      },
      predictiveBackGestureEnabled: false,
      package: 'jp.nonbili.noutube',
      intentFilters,
    },
    web: {
      bundler: 'metro',
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      './plugins/withAndroidPlugin.ts',
      './plugins/withIosPlugin.ts',
      'expo-router',
      'expo-background-task',
      'expo-notifications',
      [
        'expo-splash-screen',
        // "Shoot from Black" starts blank: a plain black launch screen with no image, then the animation
        // (components/signal/ShootFromBlack.tsx) plays over the app as it loads
        {
          backgroundColor: '#080808',
          // no `dark` entry: it makes expo-splash-screen force UIUserInterfaceStyle to Automatic
        },
      ],
      'expo-asset',
      // Inter (OFL, assets/fonts/Inter-OFL.txt), original Signal's typeface; registered with the app so the page's CSS can use it
      ['expo-font', { fonts: ['./assets/fonts/Inter.ttf'] }],
      'expo-status-bar',
      'expo-image',
      [
        'expo-localization',
        {
          supportedLocales: ['en', 'de', 'es', 'fr', 'gl', 'id', 'it', 'ja', 'pl', 'pt', 'pt-BR', 'ru', 'tr', 'uk', 'vi', 'zh-Hans', 'zh-Hant'],
        },
      ],
      [
        'expo-sharing',
        {
          // No ios entry: the share extension needs the app group
          // group.jp.nonbili.noutube registered with the Apple team before it
          // can be signed. Until then lib/incoming-share.ios.ts stands in.
          android: {
            enabled: true,
            singleShareMimeTypes: ['text/*'],
          },
        },
      ],
      'expo-web-browser',
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      ...config.extra, signalVersion, signalBuild,
      signalVideoStartup: { traceTimeoutMs: 30_000, hintIntervalMs: 20_000, secondaryWaitMs: 1200 },
    },
  }
}
