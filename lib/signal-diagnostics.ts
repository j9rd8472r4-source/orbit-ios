import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { shareAsync } from 'expo-sharing'
import { diagnosticEvent, retainedDiagnostics, summarizeVideoStartup, summarizeOrdinaryStartup, summarizeSignalPreload, summarizeTapLatency, DIAGNOSTIC_LIMIT, type DiagnosticEvent } from './signal-diagnostics-data'

const key = 'signal:diagnostics:v1'
const enabled = Platform.OS === 'ios'
export const signalVersion: string | undefined = Constants.expoConfig?.extra?.signalVersion
export const signalVideoStartup = Constants.expoConfig?.extra?.signalVideoStartup
const signalBuild: string | undefined = Constants.expoConfig?.extra?.signalBuild
let events: DiagnosticEvent[] = []
let timer: ReturnType<typeof setTimeout> | undefined
let writes = Promise.resolve()
let loaded: Promise<void> | undefined
let firstLaunch = true
let burstSecond = -1
let burstCount = 0
let droppedInProcess = 0
let storageIssue = false

function load() {
  return loaded ??= AsyncStorage.getItem(key).then((raw) => {
    if (raw) {
      const now = Date.now()
      const older = retainedDiagnostics(JSON.parse(raw), now).map((event) => ({ ...event, build: event.build ?? '401' }))
      events = retainedDiagnostics([...older, ...events], now)
    }
  }).catch(() => { storageIssue = true })
}

export function flushSignalDiagnostics() {
  if (!enabled) return Promise.resolve()
  clearTimeout(timer)
  timer = undefined
  writes = writes.then(async () => {
    await load()
    events = retainedDiagnostics(events, Date.now())
    await AsyncStorage.setItem(key, JSON.stringify(events))
  }).catch(() => { storageIssue = true })
  return writes
}

export function recordSignalDiagnostic(kind: unknown, value?: unknown) {
  if (!enabled) return
  const now = Date.now()
  const event = diagnosticEvent(kind, value, now)
  if (!event) return
  if (signalBuild) event.build = signalBuild
  const second = Math.floor(now / 1000)
  if (second !== burstSecond) {
    burstSecond = second
    burstCount = 0
  }
  if (++burstCount > 24) {
    droppedInProcess++
    return
  }
  events.push(event)
  if (events.length > DIAGNOSTIC_LIMIT) events.shift()
  timer ??= setTimeout(() => void flushSignalDiagnostics(), 15_000)
}

export function markSignalLaunch() {
  if (!firstLaunch || !enabled) return
  firstLaunch = false
  recordSignalDiagnostic('launch')
}

export async function exportSignalDiagnostics(blockAds: boolean) {
  await flushSignalDiagnostics()
  const now = Date.now()
  const config = Constants.expoConfig
  const retained = retainedDiagnostics(events, now)
  const report = {
    schema: 6,
    exportedAt: new Date(now).toISOString(),
    version: signalVersion ?? config?.version,
    build: config?.extra?.signalBuild ?? config?.ios?.buildNumber,
    osVersion: String(Platform.Version),
    blockAdsAtExport: blockAds,
    droppedInProcess,
    storageIssue,
    eventLimit: DIAGNOSTIC_LIMIT,
    videoStartup: summarizeVideoStartup(retained.filter((event) => event.build === signalBuild)),
    ordinary: summarizeOrdinaryStartup(retained.filter((event) => event.build === signalBuild)),
    preload: summarizeSignalPreload(retained.filter((event) => event.build === signalBuild)),
    taps: summarizeTapLatency(retained.filter((event) => event.build === signalBuild)),
    events: retained,
  }
  const file = new File(Paths.cache, `Signal-diagnostics-${now}.json`)
  try {
    file.create()
    file.write(JSON.stringify(report, null, 2))
    await shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' })
  } finally {
    if (file.exists) file.delete()
  }
}
