import { useEffect, useRef, useState } from 'react'
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { File, Paths } from 'expo-file-system'
import { shareAsync } from 'expo-sharing'
import NouTubeViewModule, { NouTubeView, type OnMessageEventPayload } from '@/modules/nou-tube-view'
import { useSignalPreload } from '@/lib/hooks/useSignalPreload'
import { activeSlot, preparationLoads } from '@/lib/signal-preload-policy'
import { benchmarkStage, benchmarkVideos, cohortFor, isBenchmarkRestriction, selectionLeadMs, sessionMs, trialMs } from '@/lib/signal-benchmark'

type Route = 'ordinary' | 'offered-not-promoted' | 'partial' | 'prepared' | 'fallback-after-preparation'
type Outcome = 'frame' | 'timeout' | 'unavailable' | 'navigation-error' | 'restricted' | 'stopped'
type Trial = { index: number; tap: number; role: Route; offered: boolean; leadMs?: number; site: 'mobile' | 'desktop';
  actualSite?: 'mobile' | 'desktop'; surface?: 'mobile' | 'desktop'; preparation: boolean;
  filtering: boolean; outcome?: Outcome; stages: Record<string, number>; navigationStarts: number;
  watchRequests: number; mediaRequests: number; requestErrors: number; exactId?: boolean; mediaErrors: number[];
  adDurationMs?: number; adObservedMs?: number; elapsedMs?: number; network?: string;
  preparationState?: string; preparationElapsedMs?: number }
const urlFor = (id: string, site: 'mobile' | 'desktop' = 'mobile') => `https://${site === 'desktop' ? 'www' : 'm'}.youtube.com/watch?v=${id}`
const unchangedUrl = (url: string) => url
const noQueue = () => undefined
const pause = (view: typeof NouTubeViewModule | null) => {
  if (view) void Promise.resolve(view.executeJavaScript('document.querySelectorAll("video,audio").forEach(v=>v.pause())')).catch(() => {})
}

export function SignalBenchmarkModal({ contentJs, onClose }: { contentJs: string; onClose: () => void }) {
  const [phase, show] = useState<'intro' | 'ready' | 'playing' | 'done'>('intro')
  const [index, setIndex] = useState(0)
  const [remaining, setRemaining] = useState(0)
  const [playingSeconds, setPlayingSeconds] = useState(0)
  const [playPrompt, setPlayPrompt] = useState(false)
  const [selectionReady, setSelectionReady] = useState(false)
  const [reason, setReason] = useState('')
  const [exportError, setExportError] = useState(false)
  const [exporting, setExporting] = useState(false)
  const primary = useRef<typeof NouTubeViewModule>(null)
  const rows = useRef<Trial[]>([])
  const current = useRef<Trial | undefined>(undefined)
  const offeredAt = useRef<number | undefined>(undefined)
  const preparationEvidence = useRef<{ preparationState?: string; preparationElapsedMs?: number }>({})
  const network = useRef<string | undefined>(undefined)
  const deadline = useRef(0)
  const stopped = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const completedAt = useRef(0)
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const cohort = cohortFor(index)
  const id = benchmarkVideos[index]
  const preload = useSignalPreload((phase === 'ready' || phase === 'playing') && cohort.preparation, primary, noQueue, unchangedUrl)
  const active = activeSlot(preload.slots)
  // Both conditions use the iPhone's actual WKWebView identity.
  const userAgent = ''
  const started = useRef(new Set<number>())
  const live = phase === 'ready' || phase === 'playing'
  // Apply the response filter per document. The benchmark sends standard watch requests in both arms.
  const source = `window.isAndroid = true; window.SignalBenchmark = true; window.NouTubeSignalDiagnostics = true; window.NouTubeNoAdRequests = false;` +
    `window.SignalPreloadEnabled = false; window.NouTubeInitialSettings = ${JSON.stringify({ blockAds: cohort.filtering, sponsorBlock: false })};`

  const quiet = () => {
    pause(primary.current)
    for (const spare of preload.spares) pause(spare.current)
    preload.close()
  }
  const finishTrial = (outcome: Outcome, at = Date.now()) => {
    const trial = current.current
    if (!trial) return
    current.current = undefined
    clearTimeout(timer.current)
    trial.outcome = outcome
    const elapsed = Math.max(0, Math.min(trialMs, at - trial.tap))
    trial.elapsedMs = Math.round(elapsed)
    const start = trial.stages.adFirstFrame
    const end = trial.stages.adEnd
    if (start !== undefined && end !== undefined && end >= start) trial.adDurationMs = end - start
    else if (start !== undefined) trial.adObservedMs = Math.round(Math.max(0, elapsed - start))
    // Keep the tap timestamp in memory only. Phases and elapsed times are relative.
    rows.current.push({ ...trial, tap: 0 })
  }
  const stop = (message: string, outcome: Outcome = 'stopped') => {
    if (stopped.current) return
    stopped.current = true
    completedAt.current = Date.now()
    finishTrial(outcome)
    quiet()
    setReason(message)
    show('done')
  }
  const advance = (outcome: Outcome, at?: number) => {
    if (stopped.current || !current.current) return
    finishTrial(outcome, at)
    quiet()
    if (index + 1 >= benchmarkVideos.length) { stop('All test videos are complete.'); return }
    if (Date.now() >= deadline.current) { stop('The session reached its time limit.'); return }
    offeredAt.current = undefined
    preparationEvidence.current = {}
    setSelectionReady(false)
    setIndex(index + 1)
    show('ready')
  }
  const stopRef = useRef(stop)
  stopRef.current = stop

  useEffect(() => {
    const ticker = setInterval(() => {
      if (!deadline.current || stopped.current) return
      const left = Math.max(0, deadline.current - Date.now())
      setRemaining(Math.ceil(left / 1000))
      if (current.current) setPlayingSeconds(Math.ceil(Math.max(0, trialMs - (Date.now() - current.current.tap)) / 1000))
      if (!left) stopRef.current('The session reached its time limit.')
    }, 500)
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'background' && ['ready', 'playing'].includes(phaseRef.current)) stopRef.current('Signal left the foreground. Export the partial results.')
    })
    return () => { clearInterval(ticker); clearTimeout(timer.current); app.remove() }
  }, [])

  useEffect(() => {
    if (phase !== 'ready') return
    // This starts NWPathMonitor once. No remote page is used for preparation setup.
    if (index === 0) (primary.current as any)?.loadInitialUrl?.('about:blank')?.catch?.(() => {})
    const offer = () => {
      if (cohort.preparation && offeredAt.current === undefined && !stopped.current &&
          phaseRef.current === 'ready' && preload.prepareBenchmark(id)) offeredAt.current = Date.now()
    }
    const attempt = setTimeout(offer, 500)
    // A late network update or an existing cooldown can defer admission. This repeats only the admission check.
    const check = setTimeout(offer, 1_100)
    // Equal pacing for both cohorts, with a real opportunity for the spare to begin.
    const ready = setTimeout(() => setSelectionReady(true), selectionLeadMs)
    return () => { clearTimeout(attempt); clearTimeout(check); clearTimeout(ready) }
  }, [phase, index])

  useEffect(() => {
    for (const token of started.current) if (!preload.slots.some((slot) => slot?.token === token)) started.current.delete(token)
    for (const candidate of preparationLoads(preload.slots, started.current)) {
      const view = preload.spares[candidate.slot].current
      if (!view) continue
      started.current.add(candidate.token)
      void Promise.resolve(view.loadUrl(urlFor(candidate.id))).catch(() => preload.loadFailed(candidate.token))
    }
  }, [preload.slots])

  useEffect(() => {
    if (active) {
      if (current.current) current.current.role = active.partial ? 'partial' : 'prepared'
      preload.activate()
    }
  }, [active?.token])

  const startTrial = () => {
    if (!selectionReady || current.current || stopped.current || !primary.current || Date.now() >= deadline.current) return
    const tap = Date.now()
    const offered = offeredAt.current !== undefined
    const trial: Trial = { index: index + 1, tap, role: offered ? 'offered-not-promoted' : 'ordinary', offered,
      leadMs: offeredAt.current === undefined ? undefined : tap - offeredAt.current, ...cohort, stages: {},
      navigationStarts: 0, watchRequests: 0, mediaRequests: 0, requestErrors: 0, mediaErrors: [],
      network: network.current, ...preparationEvidence.current }
    current.current = trial
    setPlayPrompt(false)
    setPlayingSeconds(trialMs / 1000)
    show('playing')
    timer.current = setTimeout(() => advance('timeout'), trialMs)
    if (!cohort.preparation || !preload.navigate(urlFor(id), tap)) {
      preload.close()
      void Promise.resolve(primary.current.loadUrl(urlFor(id, cohort.site))).catch(() => advance('navigation-error'))
    }
  }

  const message = (slot?: number, token?: number) => ({ nativeEvent }: { nativeEvent: OnMessageEventPayload }) => {
    if (stopped.current || (slot !== undefined && !preload.ownsSlot(slot, token!))) return
    let type: string, data: any
    try { ({ type, data } = typeof nativeEvent.payload === 'string' ? JSON.parse(nativeEvent.payload) : nativeEvent.payload) } catch { return }
    if (isBenchmarkRestriction(type, data)) {
      stop('YouTube requested verification or restricted playback. Testing stopped. Export the results below.', 'restricted')
      return
    }
    const trial = current.current
    const isFront = slot === undefined ? !active : active?.slot === slot
    if (type === 'signal-metric' && data?.kind === 'network' && ['WIFI', 'CELLULAR', 'WIRED', 'OFFLINE', 'OTHER'].includes(data?.value)) {
      network.current = data.value
    }
    if (slot !== undefined && type === 'signal-preload-state' && data?.token === token &&
        ['loaded', 'ready', 'media-error', 'budget', 'timeout'].includes(data.state) &&
        Number.isFinite(data.elapsedMs) && data.elapsedMs >= 0 && data.elapsedMs <= 60_000) {
      preparationEvidence.current = { preparationState: data.state, preparationElapsedMs: Math.round(data.elapsedMs) }
      if (trial) Object.assign(trial, preparationEvidence.current)
    }
    if (trial && type === 'signal-bench' && data?.id === id && isFront) {
      if (['mobile', 'desktop'].includes(data.site)) trial.actualSite = data.site
      if (['mobile', 'desktop'].includes(data.surface)) trial.surface = data.surface
      benchmarkStage(trial.stages, data.event, data.at, trial.tap)
      if (data.event === 'playNeeded' && data.at >= trial.tap) setPlayPrompt(true)
      if (data.event === 'mediaError' && data.at >= trial.tap && trial.mediaErrors.length < 8 && [1, 2, 3, 4].includes(data.code)) trial.mediaErrors.push(data.code)
      if (data.event === 'resource' && data.at >= trial.tap) {
        if (data.kind === 'watch') ++trial.watchRequests
        if (data.kind === 'media') ++trial.mediaRequests
        if (data.failed === true) ++trial.requestErrors
      }
      if (data.event === 'firstFrame' && trial.stages.firstFrame !== undefined) {
        if (active && trial.role !== 'fallback-after-preparation') trial.role = active.partial ? 'partial' : 'prepared'
        trial.exactId = data.exactId === true
        advance('frame', data.at)
        return
      }
    }
    if (trial && type === 'signal-metric' && isFront) {
      if (data?.kind === 'navigation-start') ++trial.navigationStarts
      benchmarkStage(trial.stages, data?.kind, Date.now(), trial.tap)
      if (data?.kind === 'web-process-ended' || data?.kind === 'navigation-error') { advance('navigation-error'); return }
    }
    if (slot !== undefined && type === 'signal-preload-state' && trial && isFront) {
      trial.role = data.partial || active?.partial ? 'partial' : 'prepared'
      if (['evicted', 'play-rejected'].includes(data.state)) trial.role = 'fallback-after-preparation'
      if (data.state === 'frame') {
        benchmarkStage(trial.stages, 'firstFrame', trial.tap + Number(data.latencyMs), trial.tap)
        if (trial.stages.firstFrame !== undefined) {
          trial.exactId = true
          advance('frame', trial.tap + Number(data.latencyMs))
          return
        }
      }
    }
    if (slot !== undefined) preload.onSpare(slot, type, data)
    else if (type === 'signal-metric') preload.onBrowse(type, data)
  }

  const exportResults = async () => {
    setExportError(false)
    setExporting(true)
    const file = new File(Paths.cache, `Signal-5.5-playback-${completedAt.current}.json`)
    try {
      if (!file.exists) file.create()
      const trials = rows.current.map(({ tap, ...trial }) => trial)
      file.write(JSON.stringify({ schema: 2, build: 505, reason, planned: benchmarkVideos.length, timeoutMs: trialMs,
        route: 'native-selection', sitePolicy: 'WebKit preferred content mode', filtering: 'existing response filter only', trials }, null, 2))
      await shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' })
    } catch { setExportError(true) }
    finally { setExporting(false) }
  }
  const close = () => live ? stop('You stopped the test. Export the partial results.') : onClose()
  const estimate = Math.min(remaining, (benchmarkVideos.length - index) * Math.ceil((trialMs + selectionLeadMs) / 1000))
  const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <SafeAreaProvider><SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>Playback test</Text>
          <Pressable accessibilityRole="button" onPress={close} hitSlop={12}><Text style={styles.link}>{live ? 'Stop' : 'Close'}</Text></Pressable>
        </View>
        {live && <View style={styles.player} pointerEvents={phase === 'playing' ? 'auto' : 'none'}>
          <NouTubeView ref={primary} style={StyleSheet.absoluteFill} useragent={userAgent} pullToRefreshEnabled={false}
            preferredContentMode={cohort.site} scriptOnStart={source + contentJs} onMessage={message()} />
          {preload.slots.map((candidate, slot) => candidate && <View key={candidate.token} pointerEvents={candidate.phase === 'active' ? 'auto' : 'none'}
            accessibilityElementsHidden={candidate.phase !== 'active'} style={[StyleSheet.absoluteFill, { opacity: candidate.phase === 'active' ? 1 : 0 }]}>
            <NouTubeView ref={preload.spares[slot]} style={StyleSheet.absoluteFill} useragent={userAgent} pullToRefreshEnabled={false}
              preferredContentMode="mobile"
              scriptOnStart={source + `window.SignalSpare = ${JSON.stringify({ id: candidate.id, token: candidate.token })};` + contentJs}
              onMessage={message(slot, candidate.token)} />
          </View>)}
        </View>}
        <View style={[styles.card, phase === 'playing' ? styles.bottom : styles.center]} accessibilityLiveRegion="polite">
          {phase === 'intro' && <>
            <Text style={styles.heading}>Measure video starts on this iPhone</Text>
            <Text style={styles.body}>Tap each test video when prompted. If YouTube shows a Play button, tap it. Signal moves on at the first content frame or after 15 seconds. Some tests may show ads.</Text>
            <Text style={styles.body}>Up to 24 videos and 9 minutes. Signal compares mobile and desktop playback. The test stops if YouTube asks for verification.</Text>
            <Action label="Start test" onPress={() => { deadline.current = Date.now() + sessionMs; setRemaining(sessionMs / 1000); show('ready') }} />
          </>}
          {live && <Text style={styles.progress}>Video {index + 1} of {benchmarkVideos.length} · up to {clock(estimate)} left</Text>}
          {phase === 'ready' && <>
            <Text style={styles.heading}>{selectionReady ? 'Ready for the next video' : 'Getting the next test ready…'}</Text>
            <Text style={styles.body}>{selectionReady ? 'Tap below. Signal records the timing automatically.' : 'The Play button will be available in a moment.'}</Text>
            <Action label={`Play test video ${index + 1}`} onPress={startTrial} disabled={!selectionReady} />
          </>}
          {phase === 'playing' && <Text style={styles.body}>{playPrompt ? 'If the video shows Play, tap it once.' : 'Wait for the video. If Play appears, tap it once.'} · {playingSeconds}s</Text>}
          {phase === 'done' && <>
            <Text style={styles.heading}>Test ended</Text><Text style={styles.body}>{reason}</Text>
            <Text style={styles.body}>{rows.current.length} attempts · {rows.current.filter((row) => row.outcome === 'frame').length} first frames</Text>
            {exportError && <Text style={styles.body}>Export failed. Tap again to retry.</Text>}
            <Action label={exporting ? 'Opening export…' : 'Export results'} onPress={() => { if (!exporting) void exportResults() }} />
          </>}
        </View>
      </SafeAreaView></SafeAreaProvider>
    </Modal>
  )
}

function Action({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress} disabled={disabled}
    style={[styles.action, disabled && styles.disabled]}><Text style={styles.actionText}>{label}</Text></Pressable>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#080808' },
  header: { paddingHorizontal: 20, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#13101e' },
  title: { color: '#ffff00', fontWeight: '700', fontSize: 19 }, link: { color: '#ffff00', fontSize: 16 },
  player: { flex: 1 }, card: { padding: 19, gap: 10, backgroundColor: '#13101e' },
  center: { position: 'absolute', left: 16, right: 16, top: '27%', borderRadius: 14 }, bottom: { minHeight: 95 },
  heading: { color: '#fff', fontSize: 20, fontWeight: '700' }, body: { color: '#e4e0ed', fontSize: 15, lineHeight: 21 },
  progress: { color: '#ffff00', fontSize: 14, fontWeight: '600' },
  action: { minHeight: 46, marginTop: 4, backgroundColor: '#ffff00', borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  actionText: { color: '#080808', fontWeight: '700', fontSize: 16 },
})
