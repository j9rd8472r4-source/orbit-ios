import AVFoundation
import MediaPlayer
import UIKit
import WidgetKit

// The queue and AVPlayer. Songs stream straight from YouTube Music as AAC (the page's backend finds the address; via the
// PC only as a fallback when one is linked); background audio, the lock screen and headphone buttons come from the OS.
// Plays go to the phone's own history (synced to a linked PC), so stats include them.
final class Player: ObservableObject {
    enum Repeat { case off, all, one }

    @Published private(set) var queue: [Track] = []
    @Published private(set) var index: Int? = nil
    @Published private(set) var isPlaying = false
    @Published private(set) var isLoading = false
    @Published private(set) var position: Double = 0
    @Published private(set) var duration: Double = 0
    @Published private(set) var shuffle = false
    @Published private(set) var repeatMode: Repeat = .off
    @Published private(set) var error: String?

    private let backend: Backend
    private let av = AVPlayer()
    weak var video: VideoPlayer?   // while a video is open, the lock screen and headphones control it instead
    private var endObserver: NSObjectProtocol?
    private var statusObserver: NSKeyValueObservation?
    private var playingObserver: NSKeyValueObservation?
    private var artwork: MPMediaItemArtwork?
    private var historyId: Int?
    private var listened: Double = 0
    private var lastTick: Double?
    private var loadStarted = Date()
    private var radioSeeds = Set<String>()
    private let live = PlaybackActivity()          // the Lock Screen / Dynamic Island activity (LiveActivity.swift)
    private var coverId = ""                        // the song whose small cover and colour are ready for it
    private var coverTint: UInt32 = 0xff3322
    // The next song, opened and partly buffered on a silent second player while this one plays (see warmNext).
    private let warmPlayer: AVPlayer = {
        let p = AVPlayer()
        p.isMuted = true
        p.automaticallyWaitsToMinimizeStalling = false
        return p
    }()
    private var warm: (id: String, item: AVPlayerItem)?
    private var warmStatus: NSKeyValueObservation?
    private var warmTask: DispatchWorkItem?

    var current: Track? {
        guard let i = index, queue.indices.contains(i) else { return nil }
        return queue[i]
    }
    var upNext: [Track] {
        guard let i = index, i + 1 < queue.count else { return [] }
        return Array(queue[(i + 1)...])
    }

    init(backend: Backend) {
        self.backend = backend
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            self?.tick(time)
        }
        // Headphones unplugged, a call, Siri: AVPlayer pauses on its own; follow it.
        playingObserver = av.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.isPlaying = player.timeControlStatus != .paused
                self.updateNowPlaying()
            }
        }
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard let self,
                  let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .ended,
                  let opts = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt,
                  AVAudioSession.InterruptionOptions(rawValue: opts).contains(.shouldResume), self.video?.active != true else { return }
            self.av.play()
        }
        registerRemoteCommands()
        // The Live Activity's buttons (OrbitActivity.swift); like the page's play button, music starting ends a video.
        OrbitRemote.handler = { [weak self] command in
            guard let self else { return }
            switch command {
            case .toggle:
                if !self.isPlaying, let v = self.video, v.active { v.close() }
                self.toggle()
            case .next: self.next()
            case .previous: self.previous()
            }
        }
    }

    // MARK: - Queue

    func play(_ tracks: [Track], at i: Int = 0) {
        guard tracks.indices.contains(i) else { return }
        queue = tracks
        index = i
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
        dropWarm()
        finishHistory()
        av.pause()
        av.replaceCurrentItem(with: nil)
        queue = []
        index = nil
        updateNowPlaying()
    }

    // A song plus similar songs from YouTube Music.
    func startRadio(_ seed: Track) {
        Task { [weak self] in
            guard let self else { return }
            let raw = try? await self.backend.call("radio", [seed.id])
            let more = self.backend.decode(raw, as: [Track].self) ?? []
            await MainActor.run { self.play([seed] + more.filter { $0.id != seed.id }) }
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

    func pause() { av.pause() }   // a video is starting

    func toggle() {
        guard current != nil else { return }
        if av.currentItem == nil { return load() }
        if av.timeControlStatus == .paused { av.play() } else { av.pause() }
    }

    func next() { advance(auto: false) }

    func previous() {
        // Past the first few seconds, "previous" restarts the song, like most players.
        guard let i = index, position <= 3, i > 0 else { return seek(0) }
        index = i - 1
        load()
    }

    func seek(_ seconds: Double) {
        av.seek(to: CMTime(seconds: seconds, preferredTimescale: 600))
        position = seconds
        lastTick = nil
        updateNowPlaying()
    }

    private func advance(auto: Bool) {
        guard let i = index else { return }
        if i + 1 < queue.count { index = i + 1; load() }
        else if repeatMode == .all, !queue.isEmpty { index = 0; load() }
        else if auto { autoplay() }
    }

    private var lastEnded = Date.distantPast
    private func trackEnded() {
        // The end can be reported twice (the stream's own end event and the clock passing the song's length): once only.
        guard Date().timeIntervalSince(lastEnded) > 2 else { return }
        lastEnded = Date()
        if repeatMode == .one {
            finishHistory()
            if let t = current { startHistory(t) }
            seek(0)
            av.play()
        } else {
            advance(auto: true)
        }
    }

    // End of the queue: keep going with similar songs, like the desktop's autoplay.
    private func autoplay() {
        guard let seed = current, !radioSeeds.contains(seed.id) else { return }
        radioSeeds.insert(seed.id)
        Task { [weak self] in
            guard let self else { return }
            let raw = try? await self.backend.call("radio", [seed.id])
            let more = self.backend.decode(raw, as: [Track].self) ?? []
            await MainActor.run {
                let known = Set(self.queue.map { $0.id })
                let fresh = more.filter { !known.contains($0.id) }
                guard !fresh.isEmpty, let i = self.index else { return }
                self.queue.append(contentsOf: fresh)
                self.index = i + 1
                self.load()
            }
        }
    }

    private func shuffleUpcoming() {
        guard let i = index, i + 1 < queue.count else { return }
        queue[(i + 1)...].shuffle()
    }

    // MARK: - Loading

    private func load() {
        guard let track = current else { return }
        finishHistory()
        av.pause()
        isLoading = true
        error = nil
        position = 0
        duration = track.duration ?? 0
        loadStarted = Date()
        loadArtwork(track)
        updateNowPlaying()
        let wanted = track.id
        // Already opened and buffered on the second player (the song after the last one): no network wait at all.
        if let w = warm, w.id == track.id {
            warm = nil; warmStatus = nil
            warmPlayer.cancelPendingPrerolls()
            warmPlayer.replaceCurrentItem(with: nil)
            // A new item on the already-opened asset: an AVPlayerItem can't move between players (iOS aborts if the old
            // player still holds it), but the asset keeps what it loaded, so it still starts quickly.
            start(AVPlayerItem(asset: w.item.asset), track)
            prefetchUpcoming()
            return
        }
        Task { [weak self] in
            guard let self else { return }
            do {
                let address = try await self.backend.call("prepare", [Backend.json(track)]) as? String
                guard let address, let url = URL(string: address) else { throw BackendError.message("Bad stream address.") }
                await MainActor.run { if self.current?.id == wanted { self.start(AVPlayerItem(url: url), track) } }
            } catch {
                await MainActor.run { if self.current?.id == wanted { self.failed(error.localizedDescription) } }
            }
        }
        prefetchUpcoming()
    }

    private func start(_ item: AVPlayerItem, _ track: Track) {
        if let old = endObserver { NotificationCenter.default.removeObserver(old) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.trackEnded()
        }
        statusObserver = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self, self.current?.id == track.id else { return }
                if item.status == .readyToPlay, self.isLoading {
                    self.isLoading = false
                    self.retried.remove(track.id)
                    self.startHistory(track)
                    self.updateNowPlaying()   // the clock starts now: lock screen and Live Activity from 0:00
                    self.scheduleWarm(after: 3)   // once this song has its head start, open the next one
                } else if item.status == .failed {
                    self.failed(item.error?.localizedDescription ?? "This song couldn't play.")
                }
            }
        }
        av.replaceCurrentItem(with: item)
        av.play()
    }

    private var retried = Set<String>()

    private func failed(_ message: String) {
        // First failure of a song: try once more after a moment (the network may just have dropped for a moment).
        if let t = current, !retried.contains(t.id) {
            retried.insert(t.id)
            backend.fire("forgetStream", [t.id])   // its address may have expired or belong to another network
            if warm?.id == t.id { dropWarm() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
                guard let self, self.current?.id == t.id else { return }
                self.load()
            }
            return
        }
        isLoading = false
        error = message
        av.replaceCurrentItem(with: nil)
        // Skip a song that won't play, like the desktop does; stop at the end of the queue.
        let failedIndex = index
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, self.index == failedIndex, let i = self.index, i + 1 < self.queue.count else { return }
            self.index = i + 1
            self.load()
        }
    }

    // The next song (or the first, when the queue repeats) is opened on a silent second player and its first seconds
    // buffered, so Next, a swipe and the automatic change start without any network wait. Only one song, at most ~12 s
    // of audio, and only after the current song has started (it gets the bandwidth first).
    private func scheduleWarm(after delay: Double) {
        warmTask?.cancel()
        let task = DispatchWorkItem { [weak self] in self?.warmNext() }
        warmTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: task)
    }

    private var nextUp: Track? { upNext.first ?? (repeatMode == .all && queue.count > 1 ? queue.first : nil) }

    private func warmNext() {
        guard current != nil, !isLoading, let next = nextUp else { return dropWarm() }
        if warm?.id == next.id { return }
        dropWarm()
        let id = next.id
        Task { [weak self] in
            guard let self else { return }
            guard let address = try? await self.backend.call("prepare", [Backend.json(next)]) as? String, let url = URL(string: address) else { return }
            await MainActor.run {
                guard self.nextUp?.id == id, self.warm == nil, self.current?.id != id else { return }
                let item = AVPlayerItem(url: url)
                item.preferredForwardBufferDuration = 12
                self.warm = (id, item)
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

    // The next songs' addresses are found while this one plays, so they start at once.
    private func prefetchUpcoming() {
        let next = Array(upNext.prefix(3))
        if !next.isEmpty { backend.fire("prefetch", [next.map(Backend.json)]) }
    }

    private func tick(_ time: CMTime) {
        let t = time.seconds.isFinite ? time.seconds : 0
        if isPlaying, let last = lastTick, t > last, t - last < 2 { listened += t - last }
        lastTick = t
        position = t
        // The catalogue's length is the truth. The stream's own estimate can run long (a 3:48 song showed 7:36, with
        // silence after it), so it's only a fallback for songs whose length is unknown.
        if let known = current?.duration, known > 0 {
            duration = known
            // Past the real end, the song is over: the stream's end event never comes when its estimate is too long.
            if isPlaying, t > known + 1 { av.pause(); trackEnded() }   // paused first: no silent tail, and repeat-one restarts it
        } else if let d = av.currentItem?.duration.seconds, d.isFinite, d > 0 {
            duration = d
        }
    }

    // MARK: - History (the phone's own; synced to a linked PC)

    private func startHistory(_ track: Track) {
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

    // MARK: - Lock screen

    // The sharp cover, or the one YouTube listed if the sharp one doesn't exist (yt.js puts it after "#orig=").
    private func loadArtwork(_ track: Track) {
        artwork = nil
        if let old = NowPlaying.artFile { try? FileManager.default.removeItem(at: old) }   // no stale cover beside a new title
        guard let art = track.art else { return }
        let parts = art.components(separatedBy: "#orig=")
        let urls = [parts[0], parts.count > 1 ? (parts[1].removingPercentEncoding ?? "") : ""].compactMap { URL(string: $0) }
        func fetch(_ i: Int) {
            guard i < urls.count else { return }
            URLSession.shared.dataTask(with: urls[i]) { [weak self] data, response, _ in
                guard let data, let image = UIImage(data: data), image.size.width > 120, (response as? HTTPURLResponse)?.statusCode ?? 200 < 400 else { return fetch(i + 1) }
                DispatchQueue.main.async {
                    guard let self, self.current?.id == track.id else { return }
                    self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                    self.updateNowPlaying()
                    self.shareCover(image, for: track.id)
                }
            }.resume()
        }
        fetch(0)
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

    private func shareCover(_ image: UIImage, for id: String) {
        guard let file = NowPlaying.artFile else { return }
        let side: CGFloat = 600, scale = side / max(1, min(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let small = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { _ in
            image.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))   // centre square crop
        }
        DispatchQueue.global(qos: .utility).async {
            try? small.jpegData(compressionQuality: 0.85)?.write(to: file, options: .atomic)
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
                guard let self, self.current?.id == id else { return }
                self.coverId = id
                self.coverTint = tint
                self.updateNowPlaying()
            }
        }
    }

    // The Live Activity follows what the lock screen shows (called from updateNowPlaying, i.e. only on real changes).
    private func syncActivity() {
        guard let t = current else { return live.show(nil) }
        let playing = av.timeControlStatus == .playing && !isLoading   // a stall pauses its clock instead of letting it run ahead
        let hasCover = coverId == t.id
        live.show(OrbitPlaybackState(title: t.title, artist: t.artistLine, trackId: t.id, playing: playing,
                                     start: playing ? Date(timeIntervalSince1970: (Date().timeIntervalSince1970 - position).rounded()) : .distantPast,
                                     position: playing ? 0 : position.rounded(), duration: duration.rounded(),
                                     cover: hasCover, tint: hasCover ? coverTint : 0xff3322))
    }

    func updateNowPlaying() {
        if video?.active == true { return }   // the video's info is showing
        guard let track = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            live.show(nil)
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.title,
            MPMediaItemPropertyArtist: track.artistLine,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
        ]
        if let album = track.album { info[MPMediaItemPropertyAlbumTitle] = album }
        if let artwork { info[MPMediaItemPropertyArtwork] = artwork }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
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
                    if let v = self.video, v.active { v.remote(forVideo) } else { action(self) }
                }
                return .success
            }
        }
        bind(center.playCommand, .play) { $0.av.play() }
        bind(center.pauseCommand, .pause) { $0.av.pause() }
        bind(center.togglePlayPauseCommand, .toggle) { $0.toggle() }
        bind(center.nextTrackCommand, .next) { $0.next() }
        bind(center.previousTrackCommand, .previous) { $0.previous() }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            DispatchQueue.main.async {
                guard let self else { return }
                if let v = self.video, v.active { v.remote(.seek(e.positionTime)) } else { self.seek(e.positionTime) }
            }
            return .success
        }
    }
}
