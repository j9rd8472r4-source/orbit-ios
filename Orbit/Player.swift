import AVFoundation
import MediaPlayer

// Plays a queue of tracks with AVPlayer. Background audio, lock-screen controls and Bluetooth/headphone buttons come from the OS
// once the audio session is "playback" and the remote commands below are registered.
final class Player: ObservableObject {
    @Published var queue: [Track] = []
    @Published var index: Int? = nil
    @Published var isPlaying = false
    @Published var position: Double = 0
    @Published var duration: Double = 0

    private let av = AVPlayer()
    private var endObserver: NSObjectProtocol?

    var current: Track? {
        guard let i = index, queue.indices.contains(i) else { return nil }
        return queue[i]
    }

    init() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            self?.tick(time)
        }
        registerRemoteCommands()
    }

    func play(_ tracks: [Track], at i: Int) {
        queue = tracks
        index = i
        load()
    }

    func toggle() {
        if isPlaying { av.pause() } else { av.play() }
        isPlaying.toggle()
        updateNowPlaying()
    }

    func next() {
        guard let i = index, i + 1 < queue.count else { return }
        index = i + 1
        load()
    }

    func previous() {
        // Like most players: past the first few seconds, "previous" restarts the song.
        guard let i = index, position <= 3, i > 0 else { seek(0); return }
        index = i - 1
        load()
    }

    func seek(_ seconds: Double) {
        av.seek(to: CMTime(seconds: seconds, preferredTimescale: 600))
        position = seconds
        updateNowPlaying()
    }

    private func load() {
        guard let track = current else { return }
        let item = AVPlayerItem(url: track.streamURL)
        if let old = endObserver { NotificationCenter.default.removeObserver(old) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.next()
        }
        av.replaceCurrentItem(with: item)
        av.play()
        isPlaying = true
        position = 0
        duration = track.duration
        updateNowPlaying()
    }

    private func tick(_ time: CMTime) {
        position = time.seconds.isFinite ? time.seconds : 0
        if let d = av.currentItem?.duration.seconds, d.isFinite, d > 0 { duration = d }
    }

    private func updateNowPlaying() {
        guard let track = current else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: track.title,
            MPMediaItemPropertyArtist: track.artist,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0,
        ]
    }

    private func registerRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        func bind(_ command: MPRemoteCommand, _ action: @escaping (Player) -> Void) {
            command.addTarget { [weak self] _ in
                DispatchQueue.main.async { if let self { action(self) } }
                return .success
            }
        }
        bind(center.playCommand) { if !$0.isPlaying { $0.toggle() } }
        bind(center.pauseCommand) { if $0.isPlaying { $0.toggle() } }
        bind(center.togglePlayPauseCommand) { $0.toggle() }
        bind(center.nextTrackCommand) { $0.next() }
        bind(center.previousTrackCommand) { $0.previous() }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            DispatchQueue.main.async { self?.seek(e.positionTime) }
            return .success
        }
    }
}
