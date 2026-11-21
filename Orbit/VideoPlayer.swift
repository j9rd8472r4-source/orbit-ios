import AVKit
import MediaPlayer
import UIKit
import WebKit

// Videos (the page's Video tab, Web/video.js): full screen in Apple's own player, so picture in picture, AirPlay, speed
// and scrubbing come with it. The stream is YouTube's HLS address (sound and picture together, no ads in it).
// - Keeps playing with the screen off or the app in the background (audiovisualBackgroundPlaybackPolicy).
// - While a video is open, the lock screen and headphone buttons control it instead of the music (Player routes them here).
// - The page hears back through window.orbitVideo({ event, id, position, duration }): progress (every 5 s, for resume
//   points), ended (autoplay), next (lock-screen next), closed, error.
final class VideoPlayer: NSObject, AVPlayerViewControllerDelegate {
    enum Command { case play, pause, toggle, next, previous, seek(Double) }
    struct Info { let id: String; let title: String; let channel: String; let art: URL? }

    weak var web: WKWebView?
    private(set) var active = false
    private let av = AVPlayer()
    private let music: Player
    private var screen: VideoScreen?   // kept during picture in picture (AVKit takes it off screen then)
    private var info: Info?
    private var pip = false, restoring = false
    private var pendingStart: Double = 0
    private var artwork: MPMediaItemArtwork?
    private var endObserver: NSObjectProtocol?
    private var statusObserver: NSKeyValueObservation?
    private var rateObserver: NSKeyValueObservation?
    private var lastReport = Date.distantPast

    init(music: Player) {
        self.music = music
        super.init()
        music.video = self
        av.audiovisualBackgroundPlaybackPolicy = .continuesIfPossible
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 1, preferredTimescale: 600), queue: .main) { [weak self] _ in
            guard let self, self.active, Date().timeIntervalSince(self.lastReport) >= 5 else { return }
            self.report("progress")
        }
        rateObserver = av.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async { self?.updateNowPlaying() }
        }
    }

    private var position: Double { let s = av.currentTime().seconds; return s.isFinite ? s : 0 }
    private var duration: Double { let s = av.currentItem?.duration.seconds ?? 0; return s.isFinite ? s : 0 }

    // MARK: - From the page

    func play(_ info: Info, url: URL, start: Double, live: Bool) {
        if active, self.info?.id != info.id { report("progress") }   // the one being replaced keeps its resume point
        music.pause()
        active = true
        self.info = info
        artwork = nil
        pendingStart = live ? 0 : start
        let item = AVPlayerItem(url: url)
        if let old = endObserver { NotificationCenter.default.removeObserver(old) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.report("ended")
        }
        statusObserver = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self, self.av.currentItem === item else { return }
                if item.status == .readyToPlay, self.pendingStart > 0 {   // resume where you stopped
                    self.av.seek(to: CMTime(seconds: self.pendingStart, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: CMTime(seconds: 1, preferredTimescale: 600))
                    self.pendingStart = 0
                } else if item.status == .failed {
                    self.failed(item.error?.localizedDescription ?? "This video couldn't play.")
                }
            }
        }
        av.replaceCurrentItem(with: item)
        av.play()
        loadArtwork(info.art, for: info.id)
        updateNowPlaying()
        present()
    }

    // Stops the video for good (closed, or music started): its resume point goes to the page first.
    func close() {
        guard active else { return }
        report("closed")
        active = false
        av.pause()
        av.replaceCurrentItem(with: nil)
        screen?.player = nil   // also ends picture in picture
        if screen?.presentingViewController != nil { screen?.dismiss(animated: true) }
        screen = nil
        info = nil
        pip = false
        OrbitAppDelegate.allowLandscape(false)
        music.updateNowPlaying()
    }

    // The lock screen, Control Center and headphones (routed here by Player while a video is open).
    func remote(_ command: Command) {
        switch command {
        case .play: av.play()
        case .pause: av.pause()
        case .toggle: if av.timeControlStatus == .paused { av.play() } else { av.pause() }
        case .next: report("next")
        case .previous: av.seek(to: .zero)
        case .seek(let s): av.seek(to: CMTime(seconds: s, preferredTimescale: 600))
        }
        updateNowPlaying()
    }

    // MARK: - Screen and picture in picture

    private func present() {
        if pip || screen?.presentingViewController != nil { return }   // already showing (a new video just swaps in)
        let s = VideoScreen()
        s.player = av
        s.delegate = self
        s.allowsPictureInPicturePlayback = true
        s.canStartPictureInPictureAutomaticallyFromInline = true   // swipe home while watching -> picture in picture
        s.updatesNowPlayingInfoCenter = false                         // ours includes the artwork and channel
        s.modalPresentationStyle = .fullScreen
        s.onGone = { [weak self] in self?.screenGone() }
        screen = s
        OrbitAppDelegate.allowLandscape(true)
        presentOnTop(s)
    }

    // The full-screen player went away: closed by you, or by AVKit for picture in picture (then the video goes on).
    private func screenGone() {
        if !pip { close() }
    }

    func playerViewControllerWillStartPictureInPicture(_ c: AVPlayerViewController) { pip = true }

    func playerViewControllerDidStopPictureInPicture(_ c: AVPlayerViewController) {
        pip = false
        if restoring { restoring = false; return }
        // Closed from the small window (AVKit pauses it first). Still playing in the background = the phone was
        // locked or the window hidden: keep the sound going.
        let background = UIApplication.shared.applicationState == .background
        if screen?.presentingViewController == nil, !(background && av.timeControlStatus != .paused) { close() }
    }

    func playerViewController(_ c: AVPlayerViewController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        restoring = true
        guard let s = screen, s.presentingViewController == nil else { return done(true) }
        OrbitAppDelegate.allowLandscape(true)
        presentOnTop(s) { done(true) }
    }

    // MARK: - Reporting to the page, lock screen

    private func report(_ event: String, message: String? = nil) {
        guard let info else { return }
        lastReport = Date()
        var e: [String: Any] = ["event": event, "id": info.id, "position": position, "duration": duration]
        if let message { e["message"] = message }
        guard let data = try? JSONSerialization.data(withJSONObject: e), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.orbitVideo && window.orbitVideo(\(json))", completionHandler: nil)
    }

    private func failed(_ message: String) {
        report("error", message: message)
        let a = UIAlertController(title: "Can't play this video", message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .cancel) { [weak self] _ in self?.close() })
        presentOnTop(a)
    }

    private func updateNowPlaying() {
        guard active, let info else { return }
        var d: [String: Any] = [
            MPMediaItemPropertyTitle: info.title,
            MPMediaItemPropertyArtist: info.channel,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: av.timeControlStatus == .paused ? 0.0 : Double(av.rate),
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.video.rawValue,
        ]
        if duration > 0 { d[MPMediaItemPropertyPlaybackDuration] = duration } else { d[MPNowPlayingInfoPropertyIsLiveStream] = true }
        if let artwork { d[MPMediaItemPropertyArtwork] = artwork }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = d
    }

    private func loadArtwork(_ url: URL?, for id: String) {
        guard let url, url.scheme == "https" else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                guard let self, self.info?.id == id else { return }
                self.artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                self.updateNowPlaying()
            }
        }.resume()
    }
}

// Apple's player, telling us when it leaves the screen (AVPlayerViewController has no delegate call for that).
final class VideoScreen: AVPlayerViewController {
    var onGone: (() -> Void)?
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if presentingViewController == nil { onGone?() }
    }
}

// Shows a screen over whatever is on top (the web view, or a sheet).
func presentOnTop(_ vc: UIViewController, done: (() -> Void)? = nil) {
    let root = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
    var top = root
    while let next = top?.presentedViewController { top = next }
    top?.present(vc, animated: true, completion: done)
}
