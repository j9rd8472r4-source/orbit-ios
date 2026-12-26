import AVFoundation
import MediaPlayer
#if SIDES
import SideKit
#endif
import UIKit
import WidgetKit

// The queue and AVPlayer. Songs stream straight from YouTube Music as AAC (the page's backend finds the address; via the
// PC only as a fallback when one is linked); background audio, the lock screen and headphone buttons come from the OS.
// Plays go to the phone's own history (synced to a linked PC), so stats include them.
//
// Every start of a song is an "attempt" (a number). Anything that arrives late — the address, the item becoming ready
// or failing, a retry timer, the end of the song — only acts if it belongs to the current attempt, so a quick
// A -> B -> A, a pause while loading or a late failure can't start, skip or log the wrong song.
// Per ORBIT_iOS_Playback_Latency_Research (Nov 2026): stall protection stays on, items never move between players.
final class Player: ObservableObject {
    enum Repeat { case off, all, one }

    @Published private(set) var queue: [Track] = [] { didSet { saveQueueSoon() } }
    @Published private(set) var index: Int? = nil { didSet { saveQueueSoon() } }
    @Published private(set) var isPlaying = false
    @Published private(set) var isLoading = false
    @Published private(set) var position: Double = 0 { didSet { lyricTick() } }   // Orbit Lab: the lock screen's lyric line follows it
    @Published private(set) var duration: Double = 0
    @Published private(set) var shuffle = false
    @Published private(set) var repeatMode: Repeat = .off
    @Published private(set) var error: String?

    private let backend: Backend
    private let av = AVPlayer()
    // EXPERIMENT (Orbit 2.0): the sound from a hidden YouTube Music website instead of `av` (HiddenYTM.swift). nil = the
    // normal engine (iOS Settings › Orbit › Hidden YouTube Music off). Queue, history, lock screen stay here either way.
    private let ytm: HiddenYTM? = HiddenYTM.enabled ? HiddenYTM() : nil
    private var ytmWatch: DispatchWorkItem?
    // Orbit 3.0 (audit): the engine is chosen per song. A song kept on the phone plays from its file on `av` even when the
    // hidden site is the engine; liveYTM is the site only while it is the one playing the current song.
    private var ytmActive = false
    private var liveYTM: HiddenYTM? { ytmActive ? ytm : nil }
    // One recovery budget per attempt: at most one full page load, no sign of progress for 10 s = recover (once) or fail,
    // and a hard ceiling of 25 s from the tap. A failure is final once (ytmTerminal), however many errors the page sends.
    private var ytmRecovered = false
    private var ytmTerminal = false
    private var ytmProgressAt = Date()
    private var ytmAttemptStart = Date()
    private var ytmIds: [String: String] = [:]   // song id -> the verified recording id to hand the site (official audio / lyrics video)
    private var pendingSeek: (target: Double, deadline: Date)?
    private var ytmQuietUntil = Date.distantPast   // just after a seek or a start: a stale "ended" from the page is ignored
    private var ytmId = ""   // the id the hidden site is playing for `current`: the song's lyrics video when there is one (Orbit 2.1)
    weak var video: VideoPlayer?   // while a video is open, the lock screen and headphones control it instead
    private var endObserver: NSObjectProtocol?
    private var statusObserver: NSKeyValueObservation?
    private var playingObserver: NSKeyValueObservation?
    private var artwork: MPMediaItemArtwork?
    private var coverImage: UIImage?          // Orbit Lab: the song's cover (for the Lock Screen styles)
    private var artImage: UIImage?            // what the Lock Screen shows now (cover or a style's poster)
    private var lockStyle = "print"
    private var lockArtKey = ""
    private var historyId: Int?
    private var historyPending: Track?   // written once the song's audio actually moves (not at "ready")
    private var listened: Double = 0
    private var lastTick: Double?
    private var loadStarted = Date()
    private var radioSeeds = Set<String>()
    private let live = PlaybackActivity()          // the Lock Screen / Dynamic Island activity (LiveActivity.swift)
    private var coverId = ""                        // the song whose small cover and colour are ready for it
    private var coverTint: UInt32 = 0xff3322
    // Audio analysis is optional and asynchronous. It reads a completed locally
    // cached file independently of the player. No network or playback delay.
    var onVibeReading: (([String: Any]) -> Void)?
    var onSongAudible: ((Track) -> Void)?

    // TARS talking: the music dips under his voice and comes back (a short ramp, never a jump). Both players follow:
    // AVPlayer's volume, and the hidden YouTube Music page's (HiddenYTM.setVolume).
    private var duckTimer: Timer?
    private var duckLevel: Float = 1
    func duck(_ on: Bool) {
        duckTimer?.invalidate()
        let from = duckLevel, to: Float = on ? 0.25 : 1, steps = 12
        var n = 0
        duckTimer = Timer.scheduledTimer(withTimeInterval: (on ? 0.25 : 0.6) / Double(steps), repeats: true) { [weak self] timer in
            guard let self else { return timer.invalidate() }
            n += 1
            self.duckLevel = from + (to - from) * Float(n) / Float(steps)
            self.av.volume = self.duckLevel
            self.ytm?.setVolume(Double(self.duckLevel))
            if n >= steps { timer.invalidate() }
        }
    }
    #if SPUTNIK
    /// Ports.swift: the music to any level over any time (a design's own mixing).
    func fade(to level: Float, over seconds: Double) {
        duckTimer?.invalidate()
        let from = duckLevel, to = min(1, max(0, level)), steps = max(1, Int(seconds / 0.03)); var n = 0
        duckTimer = Timer.scheduledTimer(withTimeInterval: max(0.01, seconds / Double(steps)), repeats: true) { [weak self] timer in
            guard let self else { return timer.invalidate() }
            n += 1; self.duckLevel = from + (to - from) * Float(n) / Float(steps)
            self.av.volume = self.duckLevel; self.ytm?.setVolume(Double(self.duckLevel))
            if n >= steps { timer.invalidate() }
        }
    }
    #endif
    private var vibeCompleted = Set<String>()
    private var vibeInProgress = Set<String>()
    func analyzeCurrentIfCached() {
        guard let track = current else { return }
        let id = track.id
        guard !vibeCompleted.contains(id), !vibeInProgress.contains(id),
              let file = Downloads.shared.file(for: id) else { return }
        vibeInProgress.insert(id)
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let reading = VibeAnalyzer.analyze(file: file, trackId: id)
            DispatchQueue.main.async {
                guard let self else { return }
                self.vibeInProgress.remove(id)
                guard let reading else { return }
                self.vibeCompleted.insert(id)
                // Don't apply analysis from the previous song to the new song.
                if self.current?.id == id { self.onVibeReading?(reading) }
            }
        }
    }


    // Ownership of the current start (see the top of the file).
    private var attempt = 0
    private var endCycle = 0             // repeat-one restarts within one attempt
    private var endedKey = ""            // "attempt.cycle" that has already ended: an end is acted on once
    private var wantPlay = true          // what the listener wants while a song is still being prepared
    private var retryAllowed = true      // one quiet retry per song start
    private var tailChecked = false
    private var exactLength = false   // the length came with the stream (its own audio's length), not from a listing
    private var sampleAt = Date()     // when `position` was measured (the hidden site's own clock for its samples)
    private var ytmStuckSince: Date?  // the hidden site's clock stopped at the very end of the song without saying it ended
    private var queueSession = 0         // a new queue (a list, a radio) starts a new session; late radio answers check it
    private var pendingRadio: (seed: String, session: Int, tracks: [Track])?   // autoplay songs fetched during the last song

    // The next song, opened and partly buffered on a silent second player while this one plays (see warmNext).
    private let warmPlayer: AVPlayer = {
        let p = AVPlayer()
        p.isMuted = true
        p.automaticallyWaitsToMinimizeStalling = false
        return p
    }()
    private var warm: (id: String, item: AVPlayerItem, length: Double?)?
    private var warmStatus: NSKeyValueObservation?
    private var warmTask: DispatchWorkItem?

    // Where the song really is right now, not at the last sample (every ~0.5 s): what the page's lyrics follow.
    var livePosition: Double {
        guard !isLoading else { return position }
        var t = position
        if ytmActive {
            if isPlaying { t += min(1, max(0, Date().timeIntervalSince(sampleAt))) }
        } else if av.currentItem != nil {
            let now = av.currentTime().seconds
            if now.isFinite { t = now }
        }
        return max(0, duration > 0 ? min(t, duration) : t)
    }

    var current: Track? {
        guard let i = index, queue.indices.contains(i) else { return nil }
        return queue[i]
    }
    var upNext: [Track] {
        guard let i = index, i + 1 < queue.count else { return [] }
        return Array(queue[(i + 1)...])
    }

    // A video has the sound (Signal's, or one of Orbit's own): the Lock Screen and headphones are its, and songs don't come back by
    // themselves.
    private var videoHasSound: Bool {
        #if SIDES
        if SideHub.shared.sound == .signal { return true }
        #endif
        return video?.active == true
    }
    // A song is about to sound: whatever another side was playing stops (SideKit/SideHub.swift).
    private func claimSound() {
        #if SIDES
        SideHub.shared.claim(.orbit)
        #endif
    }
    // The Lock Screen's and headphones' buttons while another side has the sound. False: they are for the song.
    private func sentToSide(_ command: VideoPlayer.Command) -> Bool {
        #if SIDES
        let hub = SideHub.shared
        switch hub.sound {
        case .orbit: return false
        case .splashdown:
            // Reddit videos have no controls of their own there: pausing stops them, anything else is for the song
            switch command {
            case .pause, .toggle: hub.silence[.splashdown]?(); return true
            default: return false
            }
        case .signal:
            switch command {
            case .play: hub.videoRemote?(.play)
            case .pause: hub.videoRemote?(.pause)
            case .toggle: hub.videoRemote?(.toggle)
            case .next: hub.videoRemote?(.next)
            case .previous: hub.videoRemote?(.previous)
            case .seek(let s): hub.videoRemote?(.seek(s))
            }
            return true
        }
        #else
        return false
        #endif
    }

    // Every start of Orbit's sound goes through here: the audio session becomes active (taking over from other apps) only now.
    // (Each time: after a call or another app took the sound, the session has to be taken back.)
    private func startAudio() {
        claimSound()
        try? AVAudioSession.sharedInstance().setActive(true)
        if let ytm = liveYTM { return ytm.play() }
        av.play()
    }

    init(backend: Backend) {
        self.backend = backend
        // The category only. Activating the session is what stops other apps' audio, so it waits for Orbit's first sound
        // (startAudio): opening Orbit while a podcast or another app plays leaves it playing.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        #if SIGNAL || VIDEOS
        try? AVAudioSession.sharedInstance().setActive(true)   // the video apps keep their behaviour (unchanged)
        #endif
        timings = Self.loadTimings()
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            self?.tick(time)
        }
        // Headphones unplugged, a call, Siri: AVPlayer pauses on its own; follow it. While a song is being prepared the
        // button shows what you asked for (play or pause), not the empty player.
        playingObserver = av.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
            DispatchQueue.main.async {
                guard let self, !self.ytmActive else { return }
                let status = player.timeControlStatus
                self.isPlaying = self.isLoading ? self.wantPlay : status != .paused
                if status == .playing { self.markPlaying(self.attempt) }
                self.updateNowPlaying()
            }
        }
        // Orbit 4.3: memory pressure drops every picture and clip that isn't on screen (the likeliest crash cause in 4.2)
        NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main) { [weak self] _ in
            self?.trimMemory()
        }
        // After a call or Siri, iOS may allow playback to resume: only if you were listening, and no video took over.
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            if let self, let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt {
                let began = raw == AVAudioSession.InterruptionType.began.rawValue
                // a streamed song's pause arrives as if you had asked for it, so what you wanted is remembered here
                if began { self.cutOff = self.wantPlay && !self.isLoading }
                self.note(!began ? "the other sound ended" : self.ytmActive && self.isLoading ? "the streaming page took the sound (normal as a song starts)" : "another sound took over")
            }
            guard let self,
                  let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .ended,
                  let opts = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt,
                  AVAudioSession.InterruptionOptions(rawValue: opts).contains(.shouldResume),
                  self.wantPlay || self.cutOff, !self.videoHasSound, self.ytmActive || self.av.currentItem != nil else { return }
            self.cutOff = false
            self.wantPlay = true
            self.startAudio()
        }
        registerRemoteCommands()
        // Orbit 5.1: before iOS can put the page to sleep, the next songs are made ready while the app still runs freely
        // (getReadyForBackground below), so the songs after this one start in the background without needing the page.
        // Orbit 6.2: nothing else starts in the moment the screen locks or the app is left, so the sound has the phone to
        // itself while iOS moves Orbit to the background: the next songs come 4 s later, Lock Screen pictures after 2 s.
        NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            self.savePlace()
            self.leftAt = Date()
            if self.ytmActive, self.wantPlay { self.ytm?.leaving() }
            let left = self.leftAt
            DispatchQueue.main.asyncAfter(deadline: .now() + Engine.value(.leaveDelay)) { [weak self] in
                guard let self, self.leftAt == left, UIApplication.shared.applicationState != .active else { return }
                self.setAway(true)
            }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.leftAt = nil
            self?.setAway(false)
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.getReadyForBackground()
        }
        NotificationCenter.default.addObserver(forName: .AVPlayerItemPlaybackStalled, object: nil, queue: .main) { [weak self] _ in
            self?.note("the file ran dry")
        }
        ytm?.onState = { [weak self] s in self?.ytmState(s) }
        #if !SIGNAL && !VIDEOS
        restoreLast()
        #endif
        // Orbit 4.4: play and pause from the Lock Screen come here too (they went to the site's own handlers, which treated a
        // pause like a video closing, so iOS dropped the whole Now Playing card). Now they are Orbit's own pause and play.
        // The site may play another recording's id than the queue's (ytmIds): the page only knows the queue's.
        ytm?.onRemote = { [weak self] r in
            guard let self else { return }
            let commands: [String: VideoPlayer.Command] = ["next": .next, "previous": .previous, "pause": .pause, "stop": .pause, "play": .play, "toggle": .toggle]
            if let c = commands[r], self.sentToSide(c) { return }
            self.tell("Lock Screen or headphones: \(r)")
            switch r {
            case "next": self.next()
            case "previous": self.previous()
            case "pause", "stop": self.pause()
            case "play": self.resume()
            case "toggle": self.toggle()
            default: break
            }
        }
        // The Live Activity's buttons (OrbitActivity.swift); like the page's play button, music starting ends a video.
        OrbitRemote.handler = { [weak self] command in
            guard let self else { return false }
            guard self.current != nil else { return false }   // nothing loaded yet (Orbit was just woken)
            self.tell("Live Activity: \(command)")
            switch command {
            case .toggle:
                if !self.isPlaying, let v = self.video, v.active { v.close() }
                self.toggle()
            case .next: self.next()
            case .previous: self.previous()
            case .play:
                if let v = self.video, v.active { v.close() }
                if !self.isPlaying { self.toggle() }
            case .pause: if self.isPlaying { self.pause() }
            }
            return true
        }
        // Orbit 5.0: the car. CarPlay (or any car stereo) appearing or going away decides the car-only Live Activity.
        NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
            guard let self else { return }
            // Bug fix (5.0): getting out of the car or pulling out headphones paused Orbit's own engine (AVPlayer does
            // that itself) but not the hidden YouTube Music page, which carried on out of the phone's speaker. Now both stop.
            if let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
               AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable,
               self.ytmActive, self.isPlaying || self.wantPlay, !self.videoHasSound {
                self.pause()
            }
            self.syncActivity()
        }
        // ...and iOS Settings › Orbit › Live Activity changing while Orbit runs
        NotificationCenter.default.addObserver(forName: UserDefaults.didChangeNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, PlaybackActivity.mode != self.liveMode else { return }
            self.liveMode = PlaybackActivity.mode
            self.syncActivity()
        }
    }
    private var liveMode = PlaybackActivity.mode

    // MARK: - Leaving the app, and what the sound went through (Orbit 6.2)

    private var leftAt: Date?            // when the app stopped being in front (nil: it is)
    private var away = false             // out of sight for 2 s: only now are Lock Screen pictures made
    private func setAway(_ on: Bool) {
        guard away != on else { return }
        away = on
        motionGate.lock(); motionAway = on; motionGate.unlock()
        if on { bringLockLyrics(); lyricTick(); updateLockArt() }
    }
    // The last 40 things that can interrupt the sound, with where the app was, for Settings › App › Sound log.
    private(set) var soundLog: [String] = []
    private func note(_ what: String) {
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss"
        let place = leftAt.map { String(format: "%.1f s after leaving", Date().timeIntervalSince($0)) } ?? "app open"
        soundLog.append("\(f.string(from: Date())) \(what), \(place), \(ytmActive ? "streamed" : "downloaded"), at \(Int(position)) s")
        if soundLog.count > 40 { soundLog.removeFirst(soundLog.count - 40) }
        #if !SIGNAL && !VIDEOS
        Diary.note("sound", "\(what), \(place), \(ytmActive ? "streamed" : "downloaded"), at \(Int(position)) s")
        #endif
    }

    // Every start, end, pause and failure in the diary, so a silence can be explained afterwards.
    private func whole(_ s: Double) -> Int { s.isFinite ? Int(max(0, min(s, 1e6))) : 0 }
    private func tell(_ what: String) {
        #if !SIGNAL && !VIDEOS
        Diary.note("song", what)
        #endif
    }

    // Between two songs nothing sounds, and without sound iOS may stop Orbit in the background before the next one has
    // started. So a start in the background asks for time, until the sound is there (or 30 s are over).
    private var hold = UIBackgroundTaskIdentifier.invalid
    private func holdAwake() {
        letGo()
        guard inBackground else { return }
        hold = UIApplication.shared.beginBackgroundTask(withName: "orbit.song-start") { [weak self] in
            self?.tell("iOS gave no more time to start a song")
            self?.letGo()
        }
    }
    private func letGo() {
        guard hold != .invalid else { return }
        let h = hold; hold = .invalid
        UIApplication.shared.endBackgroundTask(h)
    }
    private var cutOff = false           // playing when a call or another app took the sound
    private var pageHeard = Date()       // the streaming page's last word: silent for long in the background = asleep

    // MARK: - The last song (Orbit 6.2): it waits in the bottom bar the next time Orbit opens, at the place it stopped.
    // The queue goes to a file when it changes; the place in the song is one small value, saved every few seconds, so it
    // survives Orbit being swiped away or closed by iOS.

    private struct Saved: Codable { var tracks: [Track]; var index: Int; var from: Int }
    private static let savedURL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("last-queue.json")
    private static let saveQ = DispatchQueue(label: "orbit.last-song", qos: .utility)
    private var saveTask: DispatchWorkItem?
    private var placeSavedAt = Date.distantPast
    private var resumeAt: (id: String, position: Double)?   // where the restored song starts when Play is pressed

    private func saveQueueSoon() {
        saveTask?.cancel()
        let task = DispatchWorkItem { [weak self] in self?.saveQueue() }
        saveTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: task)
    }
    private func saveQueue() {
        guard let i = index, queue.indices.contains(i) else { return }   // an emptied player keeps the last song
        let lo = max(0, i - 20), hi = min(queue.count, i + 180)
        let saved = Saved(tracks: Array(queue[lo..<hi]), index: i - lo, from: 1)
        savePlace()
        Player.saveQ.async {
            guard let data = try? JSONEncoder().encode(saved) else { return }
            let url = Player.savedURL
            try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? data.write(to: url, options: .atomic)
        }
    }
    private func savePlace() {
        guard let t = current else { return }
        placeSavedAt = Date()
        UserDefaults.standard.set(["id": t.id, "at": position.isFinite ? position : 0, "when": placeSavedAt, "playing": wantPlay] as [String: Any], forKey: "lastPlace")
    }
    private func restoreLast() {
        guard queue.isEmpty, let data = try? Data(contentsOf: Player.savedURL), let saved = try? JSONDecoder().decode(Saved.self, from: data),
              saved.tracks.indices.contains(saved.index) else { return }
        queue = saved.tracks
        index = saved.index
        let track = saved.tracks[saved.index]
        if let p = UserDefaults.standard.dictionary(forKey: "lastPlace"), let when = p["when"] as? Date {
            let known = saved.tracks.first { $0.id == p["id"] as? String }?.title ?? "a song"
            tell("last time ended with \(known) at \(whole(p["at"] as? Double ?? 0)) s, \(p["playing"] as? Bool == true ? "playing" : "paused"), \(when.formatted(date: .abbreviated, time: .standard)); \(saved.tracks.count - saved.index - 1) more in the queue")
        }
        duration = track.duration ?? 0
        if let place = UserDefaults.standard.dictionary(forKey: "lastPlace"), place["id"] as? String == track.id, let at = place["at"] as? Double, at.isFinite, at > 3,
           duration <= 0 || at < duration - 5 {
            resumeAt = (track.id, at)
            position = at
        }
    }

    // MARK: - Queue

    func play(_ tracks: [Track], at i: Int = 0) {
        guard tracks.indices.contains(i) else { return }
        queue = tracks
        index = i
        queueSession += 1
        pendingRadio = nil
        if shuffle { shuffleUpcoming() }
        live.newSession()
        load()
    }

    func playNext(_ track: Track) {
        guard let i = index else { return play([track]) }
        queue.insert(track, at: i + 1)
        scheduleWarm(after: 0.5)
    }

    func addToQueue(_ track: Track) {
        guard index != nil else { return play([track]) }
        queue.append(track)
        scheduleWarm(after: 0.5)
    }

    func jump(to i: Int) {
        guard queue.indices.contains(i) else { return }
        index = i
        load()
    }

    // Reorders the songs still to come (dragging in the page's queue); the song playing now and those before it stay put.
    func move(from: Int, to: Int) {
        guard let current = index, from > current, to > current, queue.indices.contains(from), queue.indices.contains(to), from != to else { return }
        queue.insert(queue.remove(at: from), at: to)
        prefetchUpcoming()
        shareWidget()
        scheduleWarm(after: 0.5)
    }

    // Removes a song that hasn't played yet (an index after the current one).
    func remove(at i: Int) {
        guard let current = index, i > current, queue.indices.contains(i) else { return }
        queue.remove(at: i)
        scheduleWarm(after: 0.5)
    }

    func stop() {
        attempt += 1   // anything still on its way for the old song is ignored
        finishTiming(outcome: "replaced")
        dropWarm()
        finishHistory()
        historyPending = nil
        wantPlay = false
        ytmWatch?.cancel()
        ytm?.stop()
        av.pause()
        av.replaceCurrentItem(with: nil)
        queue = []
        index = nil
        isLoading = false
        pendingRadio = nil
        updateNowPlaying()
    }

    // A song plus similar songs from YouTube Music: the song starts at once; the similar ones join when they arrive
    // (only if you're still listening to that radio).
    func startRadio(_ seed: Track) {
        play([seed])
        let session = queueSession
        Task { [weak self] in
            guard let self else { return }
            let raw = try? await self.backend.call("radio", [seed.id])
            let more = self.backend.decode(raw, as: [Track].self) ?? []
            await MainActor.run {
                guard self.queueSession == session else { return }
                let known = Set(self.queue.map { $0.id })
                let fresh = more.filter { !known.contains($0.id) }
                guard !fresh.isEmpty else { return }
                self.queue.append(contentsOf: fresh)
                self.prefetchUpcoming()
                self.scheduleWarm(after: 0.5)
            }
        }
    }

    func toggleShuffle() {
        shuffle.toggle()
        if shuffle { shuffleUpcoming() }
        scheduleWarm(after: 0.5)
    }

    func cycleRepeat() {
        switch repeatMode {
        case .off: repeatMode = .all
        case .all: repeatMode = .one
        case .one: repeatMode = .off
        }
        scheduleWarm(after: 0.5)   // "repeat all" makes the first song the next one at the end
    }

    // MARK: - Transport

    // Pause (the page, the lock screen, a video starting): also while a song is still being prepared, it won't start.
    func pause() {
        wantPlay = false
        cutOff = false
        letGo()
        tell("paused at \(whole(position)) s")
        if isLoading { isPlaying = false }
        if let ytm = liveYTM { ytm.pause(); if !isLoading { isPlaying = false } } else { av.pause() }
        updateNowPlaying()
        holdNowPlaying()
        savePlace()
    }
    // Orbit 4.4: a paused song stays on the Lock Screen, like Spotify. The audio session stays active and Orbit's Now
    // Playing info (rate 0, the position where it stopped) is put back a moment after the pause, in case WebKit's media
    // session for the hidden player cleared it.
    private func holdNowPlaying() {
        try? AVAudioSession.sharedInstance().setActive(true)
        for delay in [0.35, 1.5, 4.0] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                guard let self, !self.isPlaying, !self.wantPlay, self.current != nil, !self.videoHasSound else { return }
                self.ytm?.forceMeta()
                self.updateNowPlaying()
            }
        }
    }

    func resume() {
        guard current != nil else { return }
        tell("play asked for at \(whole(position)) s")
        wantPlay = true
        if ytmActive, ytmTerminal, !isLoading { return load() }   // the song failed for good: Play tries it afresh
        if ytmActive {
            isPlaying = true
            startAudio()
            return updateNowPlaying()
        }
        if isLoading {
            isPlaying = true
            if av.currentItem != nil { startAudio() }
            updateNowPlaying()
        } else if av.currentItem == nil {
            load()
        } else {
            startAudio()
        }
    }

    func toggle() {
        guard current != nil else { return }
        if isLoading { return wantPlay ? pause() : resume() }
        if ytmActive { return isPlaying ? pause() : resume() }
        if av.currentItem == nil { return load() }
        if av.timeControlStatus == .paused { resume() } else { pause() }
    }

    func next() { advance(auto: false) }

    func previous() {
        // Past the first few seconds, "previous" restarts the song, like most players.
        guard let i = index, position <= 3, i > 0 else { return seek(0) }
        index = i - 1
        load()
    }

    func seek(_ seconds: Double) {
        guard seconds.isFinite else { return }
        let seconds = max(0, min(seconds, duration > 0 ? max(0, duration - 0.05) : seconds))
        if !ytmActive, av.currentItem == nil, !isLoading, let t = current {   // the restored song, not started yet
            resumeAt = (t.id, seconds); position = seconds
            return savePlace()
        }
        if let ytm = liveYTM {
            pendingSeek = (seconds, Date().addingTimeInterval(8))
            ytmQuietUntil = Date().addingTimeInterval(8)
            ytm.seek(seconds)
        }
        else { av.seek(to: CMTime(seconds: seconds, preferredTimescale: 600)) }
        position = seconds
        lastTick = nil
        updateNowPlaying()
    }

    private func advance(auto: Bool) {
        guard let i = index else { return }
        if i + 1 < queue.count { index = i + 1; load() }
        else if repeatMode == .all, !queue.isEmpty { index = 0; load() }
        else { autoplay() }   // like Spotify: repeat off, the list done (or Next on its last song) -> similar songs
    }

    // The song ended (the stream's end, its trimmed end, or the clock past the catalogue length). Acted on once per
    // attempt and repeat cycle; an end from an older attempt is ignored.
    private func trackEnded(_ my: Int) {
        guard my == attempt else { return }
        let key = "\(attempt).\(endCycle)"
        guard endedKey != key else { return }
        endedKey = key
        tell("ended at \(whole(position)) of \(whole(duration)) s, \(upNext.count) more in the queue")
        if repeatMode == .one, stopAfterSong {   // sleep timer on a repeating song: stop here
            stopAfterSong = false
            pause()
            return
        }
        if repeatMode == .one {
            endCycle += 1
            finishHistory()
            historyPending = current
            loadStarted = Date()
            seek(0)
            if wantPlay { startAudio() }
        } else if stopAfterSong {   // Orbit Lab sleep timer, "end of this song": the next song is ready but doesn't start
            stopAfterSong = false
            advance(auto: true)
            pause()
        } else {
            advance(auto: true)
        }
    }

    // End of the queue: keep going with similar songs, like the desktop's autoplay. Usually already fetched while the
    // last song played (prepareRadio), so the next one starts at once, often from the warm player.
    // Songs it adds are marked (source "autoplay") so the queue can show where your list ended. If this song's radio is
    // only songs already in the list (or was used before), a few other songs of the list seed it instead: it never just
    // stops.
    private func autoplay() {
        guard let seed = current else { return }
        holdAwake()
        let session = queueSession
        let take: ([Track], String) -> Bool = { [weak self] more, from in
            guard let self, self.queueSession == session, self.current?.id == seed.id, let i = self.index else { return true }
            let known = Set(self.queue.map { $0.id })
            let fresh = more.filter { !known.contains($0.id) }
            guard !fresh.isEmpty else { return false }
            self.radioSeeds.insert(from)   // only once it actually worked
            self.pendingRadio = nil
            self.queue.append(contentsOf: fresh.map { var t = $0; t.source = "autoplay"; return t })
            self.index = i + 1
            self.load()
            return true
        }
        if let p = pendingRadio, p.seed == seed.id, p.session == session, take(p.tracks, seed.id) { return }
        let seeds = ([seed] + queue.reversed().filter { $0.id != seed.id }.prefix(4)).filter { !radioSeeds.contains($0.id) }
        // 5.1: each call has a time limit (the page may be asleep in the background), and an empty round tries again a
        // few times, so the music doesn't just stop at the end of the list.
        Task { @MainActor [weak self] in
            for round in 0..<4 {
                guard let self, self.queueSession == session, self.current?.id == seed.id else { return }
                for s in seeds {
                    let more = self.backend.decode(await self.callPage("radio", [s.id], within: 10), as: [Track].self) ?? []
                    if take(more, s.id) { return }
                }
                try? await Task.sleep(nanoseconds: UInt64(4e9 * Double(round + 1)))
            }
            self?.tell("no similar songs found: the music stops here")
            self?.letGo()
        }
    }

    // While the last song of the queue plays: fetch what autoplay will add, without touching the queue yet.
    private func prepareRadio() {
        guard let seed = current, repeatMode == .off, upNext.isEmpty, !radioSeeds.contains(seed.id),
              !(pendingRadio?.seed == seed.id && pendingRadio?.session == queueSession) else { return }
        let session = queueSession
        Task { [weak self] in
            guard let self else { return }
            let more = self.backend.decode(await self.callPage("radio", [seed.id], within: 10), as: [Track].self) ?? []
            await MainActor.run {
                guard self.queueSession == session, self.current?.id == seed.id else { return }
                let known = Set(self.queue.map { $0.id })
                let fresh = more.filter { !known.contains($0.id) }
                guard !fresh.isEmpty else { return }
                self.pendingRadio = (seed.id, session, fresh)
                self.scheduleWarm(after: 0.5)   // its first song can be opened on the warm player too
            }
        }
    }

    private func shuffleUpcoming() {
        guard let i = index, i + 1 < queue.count else { return }
        queue[(i + 1)...].shuffle()
    }

    // MARK: - Loading

    private func load(retry: Bool = false) {
        guard let track = current else { return }
        attempt += 1
        let my = attempt
        endCycle = 0
        retryAllowed = !retry
        tailChecked = false
        exactLength = false
        ytmStuckSince = nil
        finishTiming(outcome: "replaced")
        finishHistory()
        historyPending = nil
        wantPlay = true
        cutOff = false
        holdAwake()
        // The old song leaves the player now: play/pause while this one loads can't bring it back.
        if let old = endObserver { NotificationCenter.default.removeObserver(old); endObserver = nil }
        statusObserver = nil
        av.pause()
        av.replaceCurrentItem(with: nil)
        isLoading = true
        isPlaying = true
        error = nil
        pendingSeek = nil
        let from = resumeAt.flatMap { $0.id == track.id ? $0.position : nil } ?? 0   // only a restored song starts part way
        resumeAt = nil
        position = from
        duration = track.duration ?? 0
        loadStarted = Date()
        loadArtwork(track)
        updateNowPlaying()
        // Kept on the phone (Downloads.swift): plays from the file, with or without internet, whatever the engine
        // (Orbit 3.0 audit: the hidden site used to be asked first, so downloads still needed the internet).
        if let file = Downloads.shared.file(for: track.id) {
            // Orbit 6.2: the hidden page lets go of its own song too, so iOS has no second player to pause when the screen locks
            if ytmActive { ytmWatch?.cancel(); ytm?.release() }
            ytmActive = false
            beginTiming(my, track, via: "offline")
            if warm?.id == track.id { dropWarm() }
            start(AVPlayerItem(url: file), track, my, from: from)
            prefetchUpcoming()
            return
        }
        if ytm != nil { ytmActive = true; return ytmStart(track, my, retry: retry, from: from) }
        ytmActive = false
        // Already opened and buffered on the second player (the song after the last one): no network wait at all.
        if let w = warm, w.id == track.id {
            beginTiming(my, track, via: retry ? "retry" : "warm")
            warm = nil; warmStatus = nil
            warmPlayer.cancelPendingPrerolls()
            warmPlayer.replaceCurrentItem(with: nil)
            // A new item on the already-opened asset: an AVPlayerItem can't move between players (iOS aborts if the old
            // player still holds it), but the asset keeps what it loaded, so it still starts quickly.
            start(AVPlayerItem(asset: w.item.asset), withLength(w.length, track), my)
            prefetchUpcoming()
            return
        }
        beginTiming(my, track, via: retry ? "retry" : "net")
        Task { [weak self] in
            guard let self else { return }
            do {
                let address = try await self.backend.call("prepare", [Backend.json(track)]) as? String
                let (url, length) = Self.split(address ?? "")
                guard let url else { throw BackendError.message("Bad stream address.") }
                await MainActor.run {
                    guard self.attempt == my else { return }
                    self.markTiming(my) { $0.resolveMs = self.msSinceStart() }
                    self.start(AVPlayerItem(url: url), self.withLength(length, track), my)
                }
            } catch {
                await MainActor.run { if self.attempt == my { self.failed(error.localizedDescription, my) } }
            }
        }
        prefetchUpcoming()
    }

    // The page may give the song's real length with its address ("#orbit-duration=150": a music video swapped for the
    // official audio of the same song, local.js streamFor). The address without it, and the length.
    static func split(_ address: String) -> (URL?, Double?) {
        guard let r = address.range(of: "#orbit-duration=") else { return (URL(string: address), nil) }
        let length = Double(address[r.upperBound...]).flatMap { $0.isFinite && $0 > 0 ? $0 : nil }
        return (URL(string: String(address[..<r.lowerBound])), length)
    }
    // That length becomes the song's own (the time shown, the lock screen, and where the song ends).
    private func withLength(_ length: Double?, _ track: Track) -> Track {
        guard let length else { return track }
        exactLength = true
        var t = track
        t.duration = length
        if let i = index, queue.indices.contains(i), queue[i].id == track.id { queue[i].duration = length }
        duration = length
        return t
    }

    private func start(_ item: AVPlayerItem, _ track: Track, _ my: Int, from: Double = 0) {
        if let old = endObserver { NotificationCenter.default.removeObserver(old) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.trackEnded(my)
        }
        statusObserver = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self, self.attempt == my else { return }
                if item.status == .readyToPlay, self.isLoading {
                    self.isLoading = false
                    self.isPlaying = from > 0 ? self.wantPlay : self.av.timeControlStatus != .paused
                    if from > 0 {   // the last song, picked up where it stopped: no sound before it is there
                        self.av.seek(to: CMTime(seconds: from, preferredTimescale: 600)) { [weak self] _ in
                            DispatchQueue.main.async { if let self, self.attempt == my, self.wantPlay { self.startAudio() } }
                        }
                    }
                    self.markTiming(my) { $0.readyMs = self.msSinceStart() }
                    self.historyPending = track   // written when the audio actually moves (tick)
                    self.trimTail(item, track)
                    self.updateNowPlaying()       // the clock starts now: lock screen and Live Activity from 0:00
                    self.scheduleWarm(after: 3)   // once this song has its head start, open the next one
                } else if item.status == .failed {
                    self.failed(item.error?.localizedDescription ?? "This song couldn't play.", my)
                }
            }
        }
        av.replaceCurrentItem(with: item)
        if wantPlay, from <= 0 { startAudio() }
        // Existing cached copy: begin feature extraction only after playback
        // has been handed to the native player. Never stall song start.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            guard let self, self.attempt == my else { return }
            self.analyzeCurrentIfCached()
        }
    }

    private func failed(_ message: String, _ my: Int) {
        guard my == attempt, let t = current else { return }
        let failedIndex = index
        if ytmActive { return ytmFail(message, my) }
        // First failure of a song: try once more after a moment (the network may just have dropped for a moment).
        if retryAllowed {
            finishTiming(outcome: "retried")
            backend.fire("forgetStream", [t.id])   // its address may have expired or belong to another network
            if warm?.id == t.id { dropWarm() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
                guard let self, self.attempt == my, self.index == failedIndex else { return }
                self.load(retry: true)
            }
            return
        }
        finishTiming(outcome: "failed")
        isLoading = false
        isPlaying = false
        error = message
        av.replaceCurrentItem(with: nil)
        // Skip a song that won't play, like the desktop does; stop at the end of the queue.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, self.attempt == my, self.index == failedIndex, let i = self.index, i + 1 < self.queue.count else { return }
            self.index = i + 1
            self.load()
        }
    }

    // A stream that claims to run much longer than the song (a 3:48 song showing 7:36, then silence) ends at the
    // catalogue length: the item itself stops there and reports its end. A normal stream is left alone.
    private func trimTail(_ item: AVPlayerItem, _ track: Track) {
        guard let known = track.duration, known > 0 else { return }
        let d = item.duration.seconds
        guard d.isFinite, d > 0 else { return }
        tailChecked = true
        // A length that came with the stream is exact, so any real overrun is cut; a listing's rounded length gets slack.
        if d > known + (exactLength ? 0.75 : 5) { item.forwardPlaybackEndTime = CMTime(seconds: known + 0.25, preferredTimescale: 600) }
    }

    // The next song (or the first, when the queue repeats, or autoplay's first pick) is opened on a silent second player
    // and its first seconds buffered, so Next, a swipe and the automatic change start without any network wait. Only one
    // song, at most ~12 s of audio, and only after the current song has started (it gets the bandwidth first).
    private func scheduleWarm(after delay: Double) {
        warmTask?.cancel()
        let task = DispatchWorkItem { [weak self] in self?.warmNext() }
        warmTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: task)
    }

    private var nextUp: Track? {
        if let t = upNext.first { return t }
        if repeatMode == .all, queue.count > 1 { return queue.first }
        if let p = pendingRadio, p.session == queueSession, p.seed == current?.id { return p.tracks.first }
        return nil
    }

    private func warmNext() {
        guard current != nil, !isLoading else { return dropWarm() }
        if inBackground, upNext.count < 2 { topUp() }   // 5.1: in the background the queue never runs dry
        guard Engine.on(.nextSong) else { return dropWarm() }
        if upNext.isEmpty, repeatMode == .off { prepareRadio() }
        if ytm != nil {
            // Orbit 3.0 (audit): the site has no second player, so no media is buffered ahead. The next song's verified
            // recording id is found now instead (keyed by song id, so a reordered queue can't play the wrong one), and the
            // next start hands it straight to the site. A song kept on the phone needs nothing.
            // Orbit 5.1: the next three songs, one after another (was only the next one): a song that ends while the
            // page is asleep in the background still has its recording ready.
            resolveAhead(3)
            return
        }
        guard let next = nextUp else { return dropWarm() }
        if warm?.id == next.id { return }
        dropWarm()
        if Downloads.shared.file(for: next.id) != nil { return }   // kept on the phone: starts at once anyway
        let id = next.id
        Task { [weak self] in
            guard let self else { return }
            guard let address = try? await self.backend.call("prepare", [Backend.json(next)]) as? String else { return }
            let (found, length) = Self.split(address)
            guard let url = found else { return }
            await MainActor.run {
                guard self.nextUp?.id == id, self.warm == nil, self.current?.id != id else { return }
                let item = AVPlayerItem(url: url)
                item.preferredForwardBufferDuration = 12
                self.warm = (id, item, length)
                self.warmPlayer.replaceCurrentItem(with: item)
                self.warmStatus = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
                    guard item.status == .readyToPlay else { return }
                    DispatchQueue.main.async {
                        guard let self, self.warm?.item === item, self.warmPlayer.status == .readyToPlay, self.warmPlayer.rate == 0 else { return }
                        self.warmPlayer.preroll(atRate: 1) { _ in }   // fill its buffer now
                    }
                }
            }
        }
    }

    private func dropWarm() {
        warmTask?.cancel()
        warmStatus = nil
        warm = nil
        warmPlayer.cancelPendingPrerolls()
        warmPlayer.replaceCurrentItem(with: nil)
    }

    // MARK: - Ready for the background (Orbit 5.1)
    //
    // In the background iOS may let the page (Orbit's backend, Web/local.js) sleep, and a call to it can then hang until
    // the app is opened again: that was the next song that took ages or never came. So:
    //  - the recordings of the next few songs are found ahead (resolveAhead), never only the next one;
    //  - every call the player makes to the page has a time limit (callPage), so nothing waits forever;
    //  - leaving the app asks iOS for extra time and uses it to find the next five recordings, to top the queue up with
    //    similar songs when it is about to run out (topUp), and to let MARS pick his next songs (the page's
    //    orbitWillBackground);
    //  - in the background the queue is topped up whenever fewer than two songs are left, so it never runs dry.
    private var resolving = false
    private var inBackground: Bool { UIApplication.shared.applicationState == .background }

    // A call to the page that gives up after `seconds` (nil = no answer in time, or an error).
    @MainActor
    private func callPage(_ name: String, _ args: [Any], within seconds: Double) async -> Any? {
        await withTaskGroup(of: Any?.self) { group in
            group.addTask { @MainActor [weak self] in try? await self?.backend.call(name, args) }
            group.addTask { try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9)); return nil }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    private func resolveAhead(_ count: Int, done: (() -> Void)? = nil) {
        guard ytm != nil, !resolving else { done?(); return }
        let want = upNext.prefix(count).filter { ytmIds[$0.id] == nil && Downloads.shared.file(for: $0.id) == nil }
        guard !want.isEmpty else { done?(); return }
        resolving = true
        Task { @MainActor [weak self] in
            for t in want {
                guard let self else { return }
                if let found = await self.callPage("recordingFor", [Backend.json(t)], within: 8) as? String,
                   found.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil {
                    if self.ytmIds.count > 300 { self.ytmIds.removeAll() }
                    self.ytmIds[t.id] = found
                }
            }
            self?.resolving = false
            done?()
        }
    }

    // Fewer than two songs after this one (repeat off): similar songs to the last one are added to the end now, marked
    // as autoplay like the end-of-list ones, instead of waiting for the list to end with the page maybe asleep.
    private var toppingUp = false
    private func topUp(done: (() -> Void)? = nil) {
        guard repeatMode == .off, upNext.count < 2, let seed = queue.last, !toppingUp else { done?(); return }
        toppingUp = true
        let session = queueSession
        Task { @MainActor [weak self] in
            guard let self else { return }
            defer { self.toppingUp = false; done?() }
            for s in [seed] + self.queue.reversed().dropFirst().prefix(3) where !self.radioSeeds.contains(s.id) {
                let more = self.backend.decode(await self.callPage("radio", [s.id], within: 10), as: [Track].self) ?? []
                guard self.queueSession == session else { return }
                let known = Set(self.queue.map { $0.id })
                let fresh = more.filter { !known.contains($0.id) }
                if fresh.isEmpty { continue }
                self.radioSeeds.insert(s.id)
                self.queue.append(contentsOf: fresh.prefix(10).map { var t = $0; t.source = "autoplay"; return t })
                self.scheduleWarm(after: 0.3)
                return
            }
        }
    }

    private func getReadyForBackground() {
        guard current != nil, ytmActive || av.currentItem != nil else { return }   // the restored song, never started: nothing to prepare
        var task = UIBackgroundTaskIdentifier.invalid
        let end = { if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid } }
        task = UIApplication.shared.beginBackgroundTask(withName: "orbit.next-songs") { end() }
        // Orbit 6.2: with music playing this waits 4 s, until the move to the background is over.
        DispatchQueue.main.asyncAfter(deadline: .now() + (isPlaying ? 4 : 0)) { [weak self] in
            guard let self, self.inBackground else { return end() }
            self.onBackground?()   // MARS: the page picks a few more songs for his mix while it still can (Web/mars.js)
            self.topUp { [weak self] in
                guard let self else { return end() }
                self.resolveAhead(5) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { end() } }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) { end() }
    }
    var onBackground: (() -> Void)?

    // The next songs' addresses are found while this one plays, so they start at once.
    private func prefetchUpcoming() {
        if ytm != nil { return }   // no stream addresses needed: the site finds its own
        let next = Array(upNext.prefix(3))
        if !next.isEmpty { backend.fire("prefetch", [next.map(Backend.json)]) }
    }

    private func tick(_ time: CMTime) {
        if ytmActive { return }   // the hidden site's own clock drives position (ytmState)
        let t = time.seconds.isFinite ? time.seconds : 0
        if isPlaying, let last = lastTick, t > last, t - last < 2 { listened += t - last }
        lastTick = t
        position = t
        sampleAt = Date()
        if isPlaying, Date().timeIntervalSince(placeSavedAt) > 5 { savePlace() }
        // History once the audio has really moved (not when the item merely became ready).
        if let pending = historyPending, pending.id == current?.id, !isLoading, isPlaying, t > 0.3 {
            historyPending = nil
            startHistory(pending)
            onSongAudible?(pending)   // TARS speaks over a song's opening, once its sound has really started
        }
        // The audio itself is shorter than the listing (a kept file, or a stream whose length didn't come with it): it
        // ends where the audio ends, so the time shown, the lock screen and the song's end match what you hear.
        if let known = current?.duration, known > 0, !isLoading, let reported = av.currentItem?.duration.seconds,
           reported.isFinite, reported > 1, reported < known - 1 {
            learnLength(reported)
            exactLength = true
        }
        // Otherwise the known length (the stream's own, sent with its address, or the catalogue's) is the truth. The
        // stream's own estimate can run long, so it's only a fallback for songs whose length is unknown.
        if let known = current?.duration, known > 0 {
            duration = known
            if !tailChecked, let item = av.currentItem, let track = current { trimTail(item, track) }
            // Last resort, when the stream never says how long it is (or says far too long): end past the real length.
            let reported = av.currentItem?.duration.seconds ?? .nan
            let unreliable = !reported.isFinite || reported > known + 5
            if isPlaying, unreliable, t > known + 1 { av.pause(); trackEnded(attempt) }
        } else if let d = av.currentItem?.duration.seconds, d.isFinite, d > 0 {
            duration = d
        }
    }

    // MARK: - Hidden YouTube Music (experiment): starting a song and following the site's player

    private func ytmStart(_ track: Track, _ my: Int, retry: Bool, from: Double = 0) {
        guard let ytm else { return }
        beginTiming(my, track, via: "ytm")
        ytmRecovered = false
        ytmTerminal = false
        ytmAttemptStart = Date()
        ytmProgressAt = Date()
        ytmQuietUntil = Date().addingTimeInterval(1.5)
        claimSound()
        try? AVAudioSession.sharedInstance().setActive(true)
        ytmWatchdog(my, track)
        let silent = Date().timeIntervalSince(pageHeard), asleep = inBackground && silent > 5
        if asleep { tell("the streaming page has been asleep for \(Int(silent)) s: opened again") }
        // The verified recording: already known (asked for while the song before played) = no wait at all. Otherwise
        // local.js recordingFor (the official audio for a music video, then its lyrics upload) gets at most 2.5 s.
        if let known = ytmIds[track.id] {
            ytmId = known
            return asleep ? ytm.wake(known, at: from) : ytm.load(known, at: from)
        }
        ytmId = track.id
        Task { @MainActor [weak self] in
            guard let self else { return }
            let found = await self.recording(for: track, wait: 2.5)
            guard self.attempt == my, !self.ytmTerminal else { return }
            if let found { self.ytmIds[track.id] = found }
            self.ytmId = found ?? track.id
            self.ytmProgressAt = Date()
            if asleep { ytm.wake(self.ytmId, at: from) } else { ytm.load(self.ytmId, at: from) }
        }
    }

    // The recording id to play for this song (local.js recordingFor), or nil: none, or no answer within `wait` seconds.
    // A song's catalogue id is already the right recording; a deliberate version choice is the track itself, so kept.
    @MainActor
    private func recording(for track: Track, wait: Double) async -> String? {
        await withTaskGroup(of: String?.self) { group in
            group.addTask { @MainActor [weak self] in
                guard let self, let id = try? await self.backend.call("recordingFor", [Backend.json(track)]) as? String,
                      id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { return nil }
                return id
            }
            group.addTask { try? await Task.sleep(nanoseconds: UInt64(wait * 1e9)); return nil }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    // Checks every 2 s while the song is starting: 10 s without any sign of progress (ready, accepted, metadata,
    // buffering) = the one recovery, or the end. 25 s after the tap = the end, whatever the page says. A pause while
    // loading holds the clock (you asked it to wait).
    private func ytmWatchdog(_ my: Int, _ track: Track) {
        ytmWatch?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self, self.attempt == my, self.isLoading, self.ytmActive, !self.ytmTerminal else { return }
            if !self.wantPlay { self.ytmProgressAt = Date(); self.ytmAttemptStart = self.ytmAttemptStart.addingTimeInterval(2); return self.ytmWatchdog(my, track) }
            if Date().timeIntervalSince(self.ytmAttemptStart) > 25 { return self.ytmFail("YouTube Music didn't start this song.", my) }
            if Date().timeIntervalSince(self.ytmProgressAt) > 10 { return self.ytmFail("YouTube Music didn't start this song.", my) }
            self.ytmWatchdog(my, track)
        }
        ytmWatch = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: w)
    }

    // A failure while the hidden site plays: the attempt's single recovery (a fresh page with the song's own id), then
    // one final failure: the page stops, the error shows, and the queue moves on after 2 s.
    private func ytmFail(_ message: String, _ my: Int) {
        guard my == attempt, !ytmTerminal, let track = current else { return }
        let failedIndex = index
        if !ytmRecovered, Date().timeIntervalSince(ytmAttemptStart) < 20 {
            ytmRecovered = true
            finishTiming(outcome: "retried")
            beginTiming(my, track, via: "ytm-retry")
            ytmIds[track.id] = nil
            ytmId = track.id
            ytmProgressAt = Date()
            ytmQuietUntil = Date().addingTimeInterval(1.5)
            ytm?.reload(track.id)
            return ytmWatchdog(my, track)
        }
        ytmTerminal = true
        ytmWatch?.cancel()
        ytm?.stop()
        finishTiming(outcome: "failed")
        isLoading = false
        isPlaying = false
        error = message
        updateNowPlaying()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, self.attempt == my, self.index == failedIndex, let i = self.index, i + 1 < self.queue.count else { return }
            self.index = i + 1
            self.load()
        }
    }

    // After the first screen (WebShell "shown"): the hidden site's player is made ready, without any sound.
    func prepareEngine() { ytm?.prepare() }

    private func ytmState(_ s: HiddenYTM.State) {
        guard let ytm else { return }
        pageHeard = Date()
        guard ytmActive, let track = current else {
            // the song now plays from a file (or nothing plays): the site must stay silent
            if !s.paused, !s.ad { ytm.pause() }
            return
        }
        let my = attempt
        if s.event == "error" {
            // A refused play() is only the page asking for a tap; a media or page error is a real failure.
            if s.message?.hasPrefix("play:") == true { return }
            if s.id.isEmpty || s.id == ytmId { ytmFail(s.message ?? "YouTube Music couldn't play this song.", my) }
            return
        }
        // signs that the start is moving (the watchdog's progress clock)
        if isLoading, s.event == "accepted" || s.event == "loadedmetadata" || s.event == "waiting" || (s.id == ytmId && s.length > 0) {
            ytmProgressAt = Date()
        }
        if s.event == "accepted" { return }
        guard s.id == ytmId else {
            // The site moved on by itself at the end of the song (its own autoplay loads the next video into the same
            // player, so no "ended" ever came): that is this song's end. Before, Orbit held the site and kept showing
            // the old song as playing, in silence.
            if !isLoading, wantPlay, duration > 0, position >= duration - 6, !quietNow { return trackEnded(my) }
            // The site moved on by itself (its own autoplay): hold it there; Orbit chooses the next song.
            if !s.paused, !s.ad, !isLoading { ytm.pause() }
            return
        }
        if s.ad { return }   // an ad that got through is being skipped (muted) by the page
        if s.length > 0 { duration = s.length; learnLength(s.length) }   // what plays is the length (lists take it too)
        if let pending = pendingSeek {
            if abs(s.time - pending.target) < 1.5 || Date() >= pending.deadline {
                pendingSeek = nil
                ytmQuietUntil = Date().addingTimeInterval(0.5)
                lastTick = nil
            } else { return }
        }
        let quiet = Date() < ytmQuietUntil
        if isLoading {
            if !s.paused, s.time > 0 {
                // The sound is moving: the song has started.
                ytmWatch?.cancel()
                isLoading = false
                isPlaying = true
                markTiming(my) { $0.readyMs = self.msSinceStart() }
                markPlaying(my)
                historyPending = track
                position = s.time
                if !wantPlay { ytm.pause(); isPlaying = false }
                updateNowPlaying()
                scheduleWarm(after: 1.2)   // 5.1: the next songs' recordings are found early (was 3 s, one song)
            } else if s.paused, s.length > 0, !quiet {
                if wantPlay { ytm.play() }   // ready but not started (the site waited): start it
                else { ytmWatch?.cancel(); isLoading = false; isPlaying = false; historyPending = track; updateNowPlaying() }
            }
            return
        }
        if (s.ended || s.event == "ended" || s.playerState == 0), !quiet { return trackEnded(my) }
        // The site's clock stopped at the very end without an "ended" (its stream ran out a moment before the length
        // it announced): after 2 s that is the end, instead of a song that never finishes.
        if !s.paused, !quiet, s.length > 0, s.time >= s.length - 1.5, let last = lastTick, abs(s.time - last) < 0.05 {
            if let since = ytmStuckSince {
                if Date().timeIntervalSince(since) > 2 { ytmStuckSince = nil; return trackEnded(my) }
            } else { ytmStuckSince = Date() }
        } else { ytmStuckSince = nil }
        // Orbit 6.2: iOS pauses the page as the app is left. Nobody asked for that, so it starts again at once.
        if s.event == "pause", !s.ended, wantPlay, let left = leftAt, Date().timeIntervalSince(left) < 6 {
            note("iOS paused the stream")
            return ytm.play()
        }
        if s.event == "waiting" { note("the stream ran dry") }
        // Play/pause from outside Orbit (the lock screen talking to the page, a call): follow it.
        if s.event == "playing" { wantPlay = true } else if s.event == "pause", !s.ended {
            if wantPlay { tell("the stream was paused from outside Orbit at \(Int(s.time)) s") }
            wantPlay = false
        }
        let playing = !s.paused
        let t = s.time
        if isPlaying, let last = lastTick, t > last, t - last < 2 { listened += t - last }
        lastTick = t
        position = t
        sampleAt = s.sampledAt
        if playing, Date().timeIntervalSince(placeSavedAt) > 5 { savePlace() }
        if let pending = historyPending, pending.id == track.id, playing, t > 0.3 {
            historyPending = nil
            startHistory(pending)
            onSongAudible?(pending)
        }
        if isPlaying != playing || s.event != "tick" || Int(t * 2) % 10 == 0 {
            isPlaying = playing
            updateNowPlaying()   // also every ~5 s, so Orbit's lock screen info stays in front of the site's own
        }
    }

    private var quietNow: Bool { Date() < ytmQuietUntil }

    // The length of what really plays, when it differs from the song's listing: the queue, the time shown and the
    // library (likes, playlists, plays: local.js trackLength) take it, so lists stop showing a longer song.
    private func learnLength(_ length: Double) {
        guard length.isFinite, length > 1, let i = index, queue.indices.contains(i) else { return }
        if let known = queue[i].duration, abs(known - length) <= 1.5 { return }
        queue[i].duration = length
        duration = length
        backend.fire("trackLength", [queue[i].id, length])
    }

    // MARK: - History (the phone's own; synced to a linked PC)

    private func startHistory(_ track: Track) {
        Task { @MainActor in BackgroundSync.songChanged() }   // music playing in the background: a chance to sync with the PC
        let ms = Int(Date().timeIntervalSince(loadStarted) * 1000)
        listened = 0
        lastTick = nil
        Task { [weak self] in
            guard let self else { return }
            let raw = try? await self.backend.call("addHistory", [Backend.json(track), ms])
            let id = raw as? NSNumber
            await MainActor.run { self.historyId = id?.intValue }
        }
    }

    private func finishHistory() {
        guard let id = historyId else { return }
        backend.fire("setListened", [id, Int(listened * 1000)])
        historyId = nil
    }

    // MARK: - Start timings (Library › Playback timings): where each start spent its time, measured on the phone

    // One start of a song: ms from your tap (or Next, or the song before ending) to each step.
    struct StartTiming: Codable {
        var at: Double              // when it started (ms since 1970)
        var id: String
        var title: String
        var via: String             // "warm" (opened ahead on the second player), "net" (fetched now), "retry"
        var resolveMs: Int?         // the address arrived from the page's backend (a few ms: it was cached)
        var readyMs: Int?           // AVPlayer's item ready
        var playingMs: Int?         // AVPlayer actually playing: the sound starts
        var outcome: String         // "pending", "playing", "failed", "retried", "replaced" (you moved on first)
    }
    private var timings: [StartTiming] = []
    private var timingAttempt = -1
    private var timingStart = CACurrentMediaTime()
    private static var timingsFile: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.appendingPathComponent("playback-timings.json")
    }
    private static func loadTimings() -> [StartTiming] {
        guard let f = timingsFile, let data = try? Data(contentsOf: f) else { return [] }
        return (try? JSONDecoder().decode([StartTiming].self, from: data)) ?? []
    }
    private func saveTimings() {
        guard let f = Self.timingsFile, let data = try? JSONEncoder().encode(timings) else { return }
        Self.saveQ.async { try? data.write(to: f, options: .atomic) }   // one after the other: a later state never loses to an earlier one
    }
    private func msSinceStart() -> Int { Int((CACurrentMediaTime() - timingStart) * 1000) }
    private func beginTiming(_ my: Int, _ track: Track, via: String) {
        timingAttempt = my
        timingStart = CACurrentMediaTime()
        timings.append(StartTiming(at: Date().timeIntervalSince1970 * 1000, id: track.id, title: track.title, via: via, outcome: "pending"))
        if timings.count > 80 { timings.removeFirst(timings.count - 80) }
        saveTimings()   // also a start that never finished is there after iOS closed Orbit
        tell("\(track.title): starting, \(via)\(inBackground ? ", in the background" : "")")
    }
    private func markTiming(_ my: Int, _ change: (inout StartTiming) -> Void) {
        guard my == timingAttempt, !timings.isEmpty else { return }
        change(&timings[timings.count - 1])
    }
    private func markPlaying(_ my: Int) {
        guard my == timingAttempt, let last = timings.last, last.outcome == "pending" else { return }
        markTiming(my) { $0.playingMs = self.msSinceStart(); $0.outcome = "playing" }
        saveTimings()
        letGo()
        tell("sound after \(msSinceStart()) ms")
    }
    private func finishTiming(outcome: String) {
        guard let last = timings.last, last.outcome == "pending" else { return }
        timings[timings.count - 1].outcome = outcome
        saveTimings()
        tell("\(last.title): \(outcome) after \(msSinceStart()) ms")
    }
    // For the page (Bridge "playbackTimings")
    func timingsJSON() -> String {
        guard let data = try? JSONEncoder().encode(timings), let s = String(data: data, encoding: .utf8) else { return "[]" }
        return s
    }

    // MARK: - Lock screen

    // The sharp cover, or the one YouTube listed if the sharp one doesn't exist (yt.js puts it after "#orig=").
    private func loadArtwork(_ track: Track) {
        // Orbit 4.3: a new generation per song: every late cover, picture, clip and shared file of an older one is dropped
        artGen += 1
        Player.shareGate.lock(); Player.shareGen = artGen
        if let old = NowPlaying.artFile { try? FileManager.default.removeItem(at: old) }   // no stale cover beside a new title (under the lock: audit #11)
        Player.shareGate.unlock()
        artwork = nil; coverImage = nil; artImage = nil; lockArtKey = ""; lockArtLine = .min; stillAssets = nil
        resetMotion(); bringLockLyrics()
        let gen = artGen
        // Orbit 4.5: the cover was fetched while the previous song played (prefetchNextCover), so the Lock Screen has
        // the right picture from the first moment: never the YouTube Music logo and colours for the first seconds.
        if let image = Player.coverCache[track.id] {
            coverImage = image; artImage = image
            artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            shareCover(image, for: track.id, gen: gen)
            DispatchQueue.main.async { [weak self] in self?.updateNowPlaying(); self?.updateLockArt() }
            return
        }
        Player.fetchCover(track) { [weak self] image in
            guard let self, let image, self.current?.id == track.id, self.artGen == gen else { return }
            self.coverImage = image; self.artImage = image
            self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            self.updateNowPlaying()
            self.shareCover(image, for: track.id, gen: gen)
            self.updateLockArt()
        }
    }

    // Orbit 4.5: covers fetched ahead (the next song's, while this one plays). A few at most.
    private static var coverCache: [String: UIImage] = [:]
    private static var coverOrder: [String] = []
    private static func keepCover(_ id: String, _ image: UIImage) {
        coverCache[id] = image; coverOrder.removeAll { $0 == id }; coverOrder.append(id)
        while coverOrder.count > 4 { coverCache[coverOrder.removeFirst()] = nil }
    }
    // The sharp cover (the album's own when the song only has a video frame), else the one YouTube listed. Main queue.
    static func fetchCover(_ track: Track, done: @escaping (UIImage?) -> Void) {
        guard let art = track.art else { return done(nil) }
        let parts = art.components(separatedBy: "#orig=")
        var urls = [parts[0], parts.count > 1 ? (parts[1].removingPercentEncoding ?? "") : ""].compactMap { URL(string: $0) }
        func fetch(_ i: Int) {
            guard i < urls.count else { return DispatchQueue.main.async { done(nil) } }
            URLSession.shared.dataTask(with: urls[i]) { data, response, _ in
                guard let data, let image = UIImage(data: data), image.size.width > 120, (response as? HTTPURLResponse)?.statusCode ?? 200 < 400 else { return fetch(i + 1) }
                let small = image.size.width > 1000 ? UIGraphicsImageRenderer(size: CGSize(width: 1000, height: 1000 * image.size.height / image.size.width)).image { _ in image.draw(in: CGRect(x: 0, y: 0, width: 1000, height: 1000 * image.size.height / image.size.width)) } : image
                DispatchQueue.main.async { keepCover(track.id, small); done(small) }
            }.resume()
        }
        // Orbit Lab: never YouTube's video thumbnail when the album's own cover can be found (iTunes Search)
        if OfficialArt.isThumb(parts[0]) {
            OfficialArt.resolve(title: track.title, artist: track.artistLine) { url in
                DispatchQueue.main.async { if let url { urls.insert(url, at: 0) }; fetch(0) }
            }
        } else { fetch(0) }
    }
    private var coverAheadFor = ""
    private func prefetchNextCover() {
        guard let n = upNext.first, n.id != coverAheadFor, Player.coverCache[n.id] == nil else { return }
        coverAheadFor = n.id
        Player.fetchCover(n) { _ in }
    }

    // MARK: - Home-screen widgets (OrbitWidget): the song, play state, what's next, and the cover

    private var sharedKey = ""
    private func shareWidget() {
        guard let t = current else { return }
        let next = upNext.prefix(3).map { NowPlaying.Song(title: $0.title, artist: $0.artistLine) }
        let key = "\(t.id)|\(isPlaying)|\(next.map { $0.title }.joined())"
        guard key != sharedKey else { return }
        sharedKey = key
        NowPlaying(title: t.title, artist: t.artistLine, album: t.album, playing: isPlaying, upNext: Array(next), at: Date()).save()
        WidgetCenter.shared.reloadAllTimelines()
    }

    private var artGen = 0
    private static let shareQ = DispatchQueue(label: "orbit.sharecover", qos: .utility)
    static let shareGate = NSLock()
    static var shareGen = 0
    private static func shareCurrent(_ gen: Int) -> Bool { shareGate.lock(); defer { shareGate.unlock() }; return shareGen == gen }
    private func shareCover(_ image: UIImage, for id: String, gen: Int) {
        let file = NowPlaying.artFile   // nil when the installer didn't set up the app group: only the widgets need it
        let side: CGFloat = 600, scale = side / max(1, min(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let small = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
            image.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))   // centre square crop
        }
        Player.shareQ.async {
            guard Player.shareCurrent(gen), let jpeg = small.jpegData(compressionQuality: 0.85) else { return }
            // Orbit 4.5 (audit #11): encoded first, then checked and written under the same lock the song change takes,
            // so an older song's picture can never land after the change.
            Player.shareGate.lock()
            let still = Player.shareGen == gen
            if still, let file { try? jpeg.write(to: file, options: .atomic) }
            Player.shareGate.unlock()
            guard still else { return }
            // The Live Activity's copy: small (iOS won't draw large images there), one file per song, older ones removed.
            let tint = PlaybackActivity.tint(of: small)
            if PlaybackActivity.supported, let cover = NowPlaying.cover(for: id), let dir = NowPlaying.container {
                let thumb = UIGraphicsImageRenderer(size: CGSize(width: 160, height: 160)).image { _ in small.draw(in: CGRect(x: 0, y: 0, width: 160, height: 160)) }
                try? thumb.jpegData(compressionQuality: 0.8)?.write(to: cover, options: .atomic)
                for old in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
                where old.lastPathComponent.hasPrefix("cover-") && old.lastPathComponent != cover.lastPathComponent { try? FileManager.default.removeItem(at: old) }
            }
            DispatchQueue.main.async { [weak self] in
                WidgetCenter.shared.reloadAllTimelines()
                guard let self, self.current?.id == id, self.artGen == gen else { return }
                self.coverId = id
                self.coverTint = tint
                self.updateNowPlaying()
                self.updateLockArt()
            }
        }
    }

    // The Live Activity follows what the lock screen shows (called from updateNowPlaying, i.e. only on real changes).
    private func syncActivity() {
        // Orbit 4.2: no Live Activity any more (Nozza: the Lock Screen artwork carries everything). Any old one is ended
        // here and at launch (PlaybackActivity.init).
        // Orbit 5.0: it's back, but only where it earns its place: in the car by default (CarPlay Dashboard on iOS 26),
        // or always (the Apple Watch Smart Stack), from iOS Settings › Orbit › Live Activity. "Off" keeps 4.2's choice.
        guard let t = current, PlaybackActivity.wanted else { return live.show(nil) }
        let playing = (ytmActive ? isPlaying : av.timeControlStatus == .playing) && !isLoading   // a stall pauses its clock instead of letting it run ahead
        let hasCover = coverId == t.id
        live.show(OrbitPlaybackState(title: t.title, artist: t.artistLine, trackId: t.id, playing: playing,
                                     start: playing ? Date(timeIntervalSince1970: (Date().timeIntervalSince1970 - position).rounded()) : .distantPast,
                                     position: playing ? 0 : position.rounded(), duration: duration.rounded(),
                                     cover: hasCover, tint: hasCover ? coverTint : 0xff3322))
    }

    // MARK: - Orbit Lab: sleep timer and lyrics on the Lock Screen

    // Sleep: pause after `minutes`, or at the end of the song playing now. A new call replaces the old one; nil + false cancels.
    // A Timer on the main run loop keeps running while the app plays in the background.
    private var sleepTimer: Timer?
    private(set) var stopAfterSong = false
    func setSleep(minutes: Double?, endOfSong: Bool) {
        sleepTimer?.invalidate(); sleepTimer = nil
        stopAfterSong = endOfSong
        if let m = minutes, m.isFinite, m > 0 {
            sleepTimer = Timer.scheduledTimer(withTimeInterval: m * 60, repeats: false) { [weak self] _ in
                self?.sleepTimer = nil
                self?.pause()
            }
        }
    }

    // Lock Screen lyrics (opt-in in the page's Lab settings): the page hands over the current song's synced lines once; the
    // line being sung replaces the artist line in Now Playing. Updated only when the line changes (a few times a minute),
    // never the Live Activity (its update budget is small).
    private var lockLines: [(t: Double, text: String)] = []
    private var lockLinesFor = ""
    private var lockLine = -1
    func setLockLyrics(_ lines: [(t: Double, text: String)], for id: String, style: String = "print") {
        lockLines = lines.sorted { $0.t < $1.t }
        lockLinesFor = id
        lockLine = -1
        if style != lockStyle {
            // Orbit 4.5 (audit #4): a new style is a new generation, so clips still being made in the old style are
            // dropped instead of published
            lockStyle = style; lockArtLine = .min; lockArtKey = ""; stillAssets = nil
            artGen += 1; Player.shareGate.lock(); Player.shareGen = artGen; Player.shareGate.unlock()
            for (_, v) in motionClips { let u = v.clip.url; motionQ.async { try? FileManager.default.removeItem(at: u) } }
            motionClips.removeAll(); motionPending.removeAll(); motionFor = ""; animKey = ""; animArt = nil
            if let t = current, let img = coverImage { coverId = ""; shareCover(img, for: t.id, gen: artGen) }
        }
        if lines.isEmpty { refreshNowPlayingText(); updateLockArt() } else { lyricTick() }
    }

    // The words of the songs to come. The page is frozen while the phone is locked, so it hands them over beforehand
    // (lockAhead), and for a song it didn't get to, Orbit asks the same free lyrics service itself.
    private var lockKnown: [String: [(t: Double, text: String)]] = [:]
    private var lockAsked = Set<String>()
    func knowLockLyrics(_ lines: [(t: Double, text: String)], for id: String) {
        if lockKnown.count > 60 { lockKnown.removeAll(); lockAsked.removeAll() }
        lockKnown[id] = lines
        if away { bringLockLyrics() }
    }
    private func bringLockLyrics() {
        guard lockStyle != "off", let t = current else { return }
        if lockLinesFor != t.id, let l = lockKnown[t.id] { setLockLyrics(l, for: t.id, style: lockStyle) }
        guard away else { return }
        var want = lockLinesFor == t.id ? [] : [t]
        if let i = index, queue.indices.contains(i + 1) { want.append(queue[i + 1]) }
        for s in want where lockKnown[s.id] == nil && lockAsked.insert(s.id).inserted {
            Task { @MainActor [weak self] in
                if let l = await LockWords.find(s) { self?.knowLockLyrics(l, for: s.id) } else { self?.lockNote("no words found for \(s.title)") }
            }
        }
    }

    // The Lock Screen's still picture (LockMotion.still): the cover printed as far as the song has played, and the line being
    // sung. iOS shows it wherever the moving one doesn't appear. With Orbit on screen only one is made, as the song starts,
    // so it is there the moment the phone locks. Blank lines and gaps keep the last line's picture.
    private let stillQ = DispatchQueue(label: "orbit.lockstill", qos: .userInitiated)
    private var stillAssets: (key: String, a: LockMotion.Still)?
    private var lockArtLine = Int.min          // the line in the picture that is showing
    private func updateLockArt() {
        updateMotion()
        guard let t = current, !videoHasSound else { return }
        guard LockArt.styles.contains(lockStyle), Engine.on(.lockPictures) else {
            if lockArtKey != "" { lockArtKey = ""; lockArtLine = .min; if let c = coverImage { showLockArt(c) } }
            return
        }
        guard let cover = coverImage else { return }
        let song = "\(t.id)|\(artGen)|", ours = lockArtKey.hasPrefix(song)
        if !away && ours { return }
        let sung = lockLyricText(), has = lockLinesFor == t.id && !lockLines.isEmpty
        if sung == nil, has, lockLine >= 0, ours, lockArtLine >= 0 { return }   // a gap: keep what is showing
        let idx = sung == nil ? -1 : lockLine, key = song + (idx < 0 ? "t\(motionPart)" : "\(idx)")
        guard key != lockArtKey else { return }
        lockArtKey = key
        let part = duration > 0 ? max(0, min(1, (idx < 0 ? position : lockLines[idx].t) / duration)) : 0
        let line = sung ?? t.title, gen = artGen, words = lockWords(t), akey = song + "\(has ? lockLines.count : 0)"
        let made = stillAssets?.key == akey ? stillAssets?.a : nil
        stillQ.async {
            let (a, img) = autoreleasepool { () -> (LockMotion.Still, UIImage) in
                let a = made ?? LockMotion.stillAssets(cover: cover, words: words)
                return (a, LockMotion.still(line: line, at: part, a))
            }
            DispatchQueue.main.async { [weak self] in
                guard let self, self.artGen == gen, self.lockArtKey == key else { return }   // a newer line or song: drop it
                self.stillAssets = (akey, a); self.lockArtLine = idx
                self.showLockArt(img)
                if self.away { self.lockNote(idx < 0 ? "picture with the title" : "picture with line \(idx + 1)") }
            }
        }
    }
    // What the cover is written with: the song's own words, or its name.
    private func lockWords(_ t: Track) -> String {
        guard lockLinesFor == t.id, !lockLines.isEmpty else { return "\(t.title) \(t.artistLine) " }
        return lockLines.prefix(80).map(\.text).filter { !$0.isEmpty }.joined(separator: " ") + " "
    }
    private func tintColor() -> UIColor {
        UIColor(red: CGFloat((coverTint >> 16) & 255) / 255, green: CGFloat((coverTint >> 8) & 255) / 255, blue: CGFloat(coverTint & 255) / 255, alpha: 1)
    }

    // MARK: Orbit 4.3: moving Lock Screen artwork (LockMotion.swift, iOS 26)
    // Orbit 6.2: nothing is made while Orbit is on screen (making a clip per line then is what cut the sound out). Once it
    // has been out of sight for 2 s: the song's own picture, the line being sung, and one line ahead.
    // Clips are made only once the song's own cover and colour are ready (no throwaway clips), one at a time off the main thread.
    // What shows never drops back to nothing or to another composition while a replacement is being made: blank lines
    // and gaps keep the clip that is showing. Memory is bounded: the clip showing, the cover loop and the next two lines,
    // with older clips (and their files) removed as the song goes on, and everything but the showing clip on a memory warning.
    private let motionQ = DispatchQueue(label: "orbit.lockmotion", qos: .utility)
    private var motionClips: [String: (line: Int, clip: LockMotion.Clip)] = [:]
    private var motionPending = Set<String>()
    private var motionFor = ""
    private var motionWanted = ""
    private var animArt: Any?
    private var animKey = ""
    private let motionGate = NSLock()
    private var motionLive = (song: "", line: -1, gen: 0)   // read by the clip queue to skip and stop stale jobs
    private var motionAway = false                          // the same, for the app being out of sight
    private var motionSlow = 0                              // clips that took too long or failed: after 2, still pictures only
    private var motionAssets: (key: String, a: LockMotion.Assets)?

    private func motionOK() -> Bool {
        guard Engine.on(.lockMotion) else { return false }
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) { return MPNowPlayingInfoCenter.supportedAnimatedArtworkKeys.contains(MPNowPlayingInfoProperty3x4AnimatedArtwork) }
        #endif
        return false
    }
    // For Settings › App › Sound log: what the Lock Screen was given, the last 12 things
    private(set) var lockLog: [String] = []
    private func lockNote(_ what: String) {
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss"
        lockLog.append("\(f.string(from: Date())) \(what)"); if lockLog.count > 12 { lockLog.removeFirst() }
        #if !SIGNAL && !VIDEOS
        Diary.note("lock", what)
        #endif
    }
    var lockState: String {
        "Lock Screen: \(lockStyle), moving pictures \(motionOK() ? "allowed" : "not supported"), \(NowPlaying.artFile == nil ? "no folder for widgets" : "folder for widgets there"), cover \(coverImage == nil ? "missing" : "there"), \(lockLinesFor == current?.id ? lockLines.count : 0) lines"
    }
    private func motionStyle() -> String {
        let tired = motionSlow >= 2 || ProcessInfo.processInfo.isLowPowerModeEnabled || ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue
        return lockStyle == "log" || tired ? "log" : "print"
    }
    private func clipKey(_ id: String, _ style: String, _ line: Int) -> String { "\(id)_\(style)_\(line < 0 ? "t\(motionPart)" : "\(line)")_g\(artGen)" }
    // How far the cover is printed when no line is being sung: in twentieths of the song
    private var motionPart: Int { duration > 0 ? max(0, min(20, Int(position / duration * 20))) : 0 }
    private var motionPartShown = 0

    // A new song (or a new cover for it): everything moving from the last one is dropped at once.
    private func resetMotion() {
        motionClips.removeAll(); motionPending.removeAll(); motionAssets = nil; motionFor = ""; motionWanted = ""
        motionGate.lock(); motionLive = ("", -1, artGen); motionGate.unlock()
        if !animKey.isEmpty || animArt != nil { animKey = ""; animArt = nil }
    }

    private func updateMotion() {
        guard let t = current, !videoHasSound, lockStyle != "off", lockStyle != "cover", motionOK() else { setAnim(nil, key: ""); return }
        guard away else { return }
        guard coverImage != nil else { return }   // wait for the cover: no clips of a blank backdrop
        if motionFor != t.id {
            motionFor = t.id; motionClips.removeAll(); motionPending.removeAll(); motionAssets = nil
            let keep = t.id.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression)
            motionQ.async { LockMotion.clear(keeping: keep) }
        }
        let style = motionStyle()
        let lyrics = lockLinesFor == t.id && !lockLines.isEmpty
        var line = -1
        if lyrics {
            if lockLyricText() != nil { line = lockLine }
            else if lockLine >= 0, let shown = motionClips.first(where: { $0.key == animKey })?.value.line { line = shown }   // a gap: keep it
        }
        motionGate.lock(); motionLive = (t.id, max(line, lockLine), artGen); motionGate.unlock()
        let key = clipKey(t.id, style, line)
        motionWanted = key
        if let c = motionClips[key] { setAnim(c.clip, key: key) }
        else if animKey.isEmpty, let c = motionClips[clipKey(t.id, style, -1)] { setAnim(c.clip, key: clipKey(t.id, style, -1)) }
        // otherwise: keep what is showing until the new clip is ready
        if line < 0 { makeClip(-1) }
        if line >= 0 { makeClip(line) }
        if lyrics { makeClip(nextSung(after: max(line, lockLine))) }
        trimMotion(current: max(line, lockLine))
    }
    private func nextSung(after i: Int) -> Int {
        var j = i + 1
        while j < lockLines.count, lockLines[j].text.trimmingCharacters(in: .whitespaces).isEmpty { j += 1 }
        return j < lockLines.count ? j : -2
    }
    // Orbit 4.5 (audit #4): an explicit keep set (on screen, wanted, the next sung line, the cover loop) and a cap,
    // whichever way the song was seeked
    private func trimMotion(current: Int, hard: Bool = false) {
        let upcoming = nextSung(after: current)
        var keep = Set([animKey, motionWanted])
        if !hard { for (k, v) in motionClips where v.line == -1 || v.line == upcoming || v.line == current { keep.insert(k) } }
        if keep.count > 5 { keep = Set([animKey, motionWanted]) }
        for (k, v) in motionClips where !keep.contains(k) {
            motionClips[k] = nil
            let url = v.clip.url
            motionQ.async { try? FileManager.default.removeItem(at: url) }
        }
    }
    // Called on a memory warning: only what is on screen stays.
    func trimMemory() {
        trimMotion(current: lockLine, hard: true)
        stillAssets = nil
        URLCache.shared.removeAllCachedResponses()
    }

    private func makeClip(_ line: Int) {
        guard away, let t = current, line == -1 || (line >= 0 && line < lockLines.count) else { return }
        let style = motionStyle(), key = clipKey(t.id, style, line)
        guard motionClips[key] == nil, !motionPending.contains(key) else { return }
        if line >= 0 && (lockLinesFor != t.id || lockLines[line].text.trimmingCharacters(in: .whitespaces).isEmpty) { return }
        guard motionPending.count < 2 else { return }   // a short queue: the next update asks again
        motionPending.insert(key)
        let tint = tintColor()
        let text = line >= 0 ? lockLines[line].text : ""
        let prev = line > 0 ? lockLines[line - 1].text : nil, next = line >= 0 && line + 1 < lockLines.count ? lockLines[line + 1].text : nil
        let seconds = line < 0 ? 6 : (line + 1 < lockLines.count ? lockLines[line + 1].t - lockLines[line].t : 6)
        let began0 = line < 0 ? position : lockLines[line].t, whole = duration > 0 ? duration : .infinity
        let from = max(0, min(1, began0 / whole)), part = from...(line < 0 ? from : max(from, min(1, (began0 + min(12, seconds)) / whole)))
        let words = lockWords(t)
        let input = LockArt.Input(style: line < 0 ? (style == "log" ? "log" : "title") : style, cover: coverImage, line: line < 0 ? t.title : text, prev: prev, next: next, title: t.title, artist: t.artistLine, tint: tint)
        let akey = "\(t.id)|\(artGen)|\(coverTint)|\(lockLinesFor == t.id ? lockLines.count : 0)"
        var assets = motionAssets?.key == akey ? motionAssets?.a : nil
        let id = t.id, gen = artGen
        let stale: () -> Bool = { [weak self] in
            guard let self else { return true }
            self.motionGate.lock(); let live = self.motionLive, out = self.motionAway; self.motionGate.unlock()
            return !out || live.song != id || live.gen != gen || (line >= 0 && line < live.line)
        }
        motionQ.async { [weak self] in
            guard let self else { return }
            if stale() { DispatchQueue.main.async { self.motionPending.remove(key) }; return }
            if assets == nil { assets = autoreleasepool { LockMotion.assets(cover: input.cover, tint: tint, words: words) } }
            let began = Date()
            let clip = LockMotion.make(input, seconds: seconds, part: part, assets: assets!, name: key, stale: stale)
            let took = Date().timeIntervalSince(began), dropped = stale()
            DispatchQueue.main.async {
                self.motionPending.remove(key)
                if style == "print", !dropped, clip == nil || took > Engine.value(.slowClip) {
                    self.motionSlow += 1
                    self.note(clip == nil ? "a Lock Screen clip failed" : String(format: "a Lock Screen clip took %.1f s", took))
                }
                guard self.artGen == gen, self.motionFor == id, let clip else {
                    if let clip { try? FileManager.default.removeItem(at: clip.url) }
                    return
                }
                if self.motionAssets?.key != akey, let a = assets { self.motionAssets = (akey, a) }
                self.motionClips[key] = (line, clip)
                self.lockNote(String(format: "moving picture made in %.1f s", took))
                if self.motionWanted == key || self.animKey.isEmpty { self.setAnim(clip, key: key) }
                self.updateMotion()   // queue the next one
            }
        }
    }

    private func setAnim(_ clip: LockMotion.Clip?, key: String) {
        guard key != animKey else { return }
        animKey = key
        #if compiler(>=6.2)
        if #available(iOS 26.0, *), let clip {
            let img = clip.preview, url = clip.url
            animArt = MPMediaItemAnimatedArtwork(artworkID: key, previewImageRequestHandler: { _, done in done(img) }, videoAssetFileURLRequestHandler: { _, done in done(url) })
        } else { animArt = nil }
        #else
        animArt = nil
        #endif
        updateNowPlaying()
    }

    private func showLockArt(_ img: UIImage) {
        artImage = img
        artwork = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
        updateNowPlaying()
    }
    private func lockLyricText() -> String? {
        guard lockLinesFor == current?.id, lockLine >= 0, lockLine < lockLines.count else { return nil }
        let s = lockLines[lockLine].text.trimmingCharacters(in: .whitespacesAndNewlines)
        return s.isEmpty ? nil : s
    }
    // Under the title: the line being sung, unless the picture above already types it.
    private func lockCredit(_ t: Track) -> String {
        #if SPUTNIK
        return "SPUTNIK  " + (lockSay ?? lockWho(t))   // the Lock Screen also says which app this is
        #else
        return lockWho(t)
        #endif
    }
    #if SPUTNIK
    // Ports.swift: a design's own line there (a DJ announcing a set), until the time is up or the song changes
    private var lockSay: String?, lockSayId = 0
    func sayOnLock(_ text: String?, for seconds: Double) {
        lockSay = text; lockSayId += 1; let id = lockSayId; refreshNowPlayingText()
        if text != nil { DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in if self?.lockSayId == id { self?.sayOnLock(nil, for: 0) } } }
    }
    #endif
    private func lockWho(_ t: Track) -> String {
        if lockStyle == "off" || (lockStyle != "cover" && lockArtLine == lockLine) { return t.artistLine }
        return lockLyricText().map { "♪ \($0)" } ?? t.artistLine
    }
    private func lyricTick() {
        // no words to follow: the print still moves on with the song
        if away, position.isFinite, lockLines.isEmpty || lockLinesFor != current?.id || lockLine < 0, motionPart != motionPartShown { motionPartShown = motionPart; updateLockArt() }
        guard !lockLines.isEmpty, lockLinesFor == current?.id, position.isFinite else { return }
        var lo = 0, hi = lockLines.count
        while lo < hi { let m = (lo + hi) / 2; if lockLines[m].t <= position + 0.2 { lo = m + 1 } else { hi = m } }
        let i = lo - 1
        if i != lockLine { lockLine = i; refreshNowPlayingText(); updateLockArt() }
    }
    private func refreshNowPlayingText() {
        guard !videoHasSound, let track = current, var info = MPNowPlayingInfoCenter.default().nowPlayingInfo else { return }
        info[MPMediaItemPropertyArtist] = lockCredit(track)
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = position
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        ytm?.setMeta(title: track.title, artist: info[MPMediaItemPropertyArtist] as? String ?? track.artistLine, album: track.album ?? "", image: artImage, fallbackArt: Player.artURL(track), playing: isPlaying && !isLoading, position: position, duration: duration)
    }
    // Orbit 4.5: while the hidden YouTube Music page plays, WebKit publishes its own Now Playing (from the page's media
    // session) after Orbit's, and its version has no full-screen artwork. Orbit's own (with the 3:4 moving artwork) is
    // written again just after, so it is the last word.
    private var lastInfo: [String: Any]?
    private var reassertWork: [DispatchWorkItem] = []
    private func reassertNowPlaying() {
        reassertWork.forEach { $0.cancel() }
        reassertWork = [0.45, 1.6].map { delay in
            let w = DispatchWorkItem { [weak self] in
                guard let self, !self.videoHasSound, var info = self.lastInfo, self.current != nil else { return }
                info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = self.position
                info[MPNowPlayingInfoPropertyPlaybackRate] = self.isPlaying && !self.isLoading ? 1.0 : 0.0
                MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: w)
            return w
        }
    }
    // the song's own cover address, for the moment before its picture has downloaded
    static func artURL(_ t: Track) -> String? { t.art.flatMap { $0.components(separatedBy: "#orig=").first }.flatMap { $0.hasPrefix("https://") ? $0 : nil } }

    func updateNowPlaying() {
        if videoHasSound { return }   // the video's info is showing
        guard let track = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            live.show(nil)
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.title,
            MPMediaItemPropertyArtist: lockCredit(track),
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying && !isLoading ? 1.0 : 0.0,
        ]
        if let album = track.album { info[MPMediaItemPropertyAlbumTitle] = album }
        if let artwork { info[MPMediaItemPropertyArtwork] = artwork }
        #if compiler(>=6.2)
        if #available(iOS 26.0, *), let a = animArt as? MPMediaItemAnimatedArtwork { info[MPNowPlayingInfoProperty3x4AnimatedArtwork] = a }
        #endif
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        lastInfo = info
        // Orbit Lab fix: while the hidden YouTube Music page plays, WebKit's media session owns the Lock Screen and
        // showed nothing (or the site's own). The page now shows Orbit's title, artist and picture instead.
        ytm?.setMeta(title: track.title, artist: info[MPMediaItemPropertyArtist] as? String ?? track.artistLine, album: track.album ?? "", image: artImage, fallbackArt: Player.artURL(track), playing: isPlaying && !isLoading, position: position, duration: duration)
        if isPlaying, position > 5 { prefetchNextCover() }
        if ytmActive { reassertNowPlaying() }
        shareWidget()
        syncActivity()
    }

    private func registerRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        // While a video is open the same buttons go to it (VideoPlayer).
        func bind(_ command: MPRemoteCommand, _ forVideo: VideoPlayer.Command, _ action: @escaping (Player) -> Void) {
            command.addTarget { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if self.sentToSide(forVideo) { return }
                    if let v = self.video, v.active { v.remote(forVideo) } else { self.tell("Lock Screen or headphones: \(forVideo)"); action(self) }
                }
                return .success
            }
        }
        // Play and pause go through the same intent as the app's own button (also while a song is being prepared).
        bind(center.playCommand, .play) { $0.resume() }
        bind(center.pauseCommand, .pause) { $0.pause() }
        bind(center.togglePlayPauseCommand, .toggle) { $0.toggle() }
        bind(center.nextTrackCommand, .next) { $0.next() }
        bind(center.previousTrackCommand, .previous) { $0.previous() }
        // Orbit 4.2: previous / next like a song, never ±10 s skip buttons like a video
        center.skipForwardCommand.isEnabled = false
        center.skipBackwardCommand.isEnabled = false
        center.seekForwardCommand.isEnabled = false
        center.seekBackwardCommand.isEnabled = false
        center.nextTrackCommand.isEnabled = true
        center.previousTrackCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            DispatchQueue.main.async {
                guard let self else { return }
                if self.sentToSide(.seek(e.positionTime)) { return }
                if let v = self.video, v.active { v.remote(.seek(e.positionTime)) } else { self.seek(e.positionTime) }
            }
            return .success
        }
    }
}
