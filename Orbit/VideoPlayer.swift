import AVKit
import MediaPlayer
import UIKit
import WebKit

// Videos (Web/video.js): played natively from YouTube's HLS stream (sound and picture together, no ads in it), in a view
// laid over the page like the YouTube app:
// - "watch": at the top of the watch page; the page (title, description, comments, Up next) scrolls underneath while it
//   plays. Turning the phone sideways, or the full-screen button, fills the screen.
// - "mini": a bar above the bottom tabs while you look around the app; tap it to go back to the video, ✕ to stop.
// The page tells us where (send('videoLayout', { mode, x, y, w, h }) with the page's own rectangle for it). A page that
// never says (the old Videos app) gets the video full screen, closed with the chevron.
// Also: picture in picture (swipe home while watching), keeps playing with the screen off, lock-screen and headphone
// controls (Player routes them here while a video is open), speed and quality.
// The page hears back through window.orbitVideo({ event, id, position, duration }): progress (every 5 s, resume points),
// ended (autoplay), next, minimise, expand, closed, error.
final class VideoPlayer: NSObject, AVPictureInPictureControllerDelegate {
    enum Command { case play, pause, toggle, next, previous, seek(Double) }
    struct Info { let id: String; let title: String; let channel: String; let art: URL? }
    enum Mode: String { case watch, mini, short, hidden }

    weak var web: WKWebView? { didSet { attach() } }
    private(set) var active = false
    private let av = AVPlayer()
    private let music: Player
    private let view = VideoView()
    private var pip: AVPictureInPictureController?
    private var info: Info?
    private var mode: Mode = .hidden
    private var rect: CGRect = .zero
    private var pageKnowsLayout = false
    private var landscapeAllowed = false
    private var pendingStart: Double = 0
    private var speed: Float = 1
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
        view.surface.playerLayer.player = av
        view.isHidden = true
        view.onAction = { [weak self] in self?.handle($0) }
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] _ in
            guard let self, self.active else { return }
            self.view.update(position: self.position, duration: self.duration, playing: self.playing, buffering: self.av.timeControlStatus == .waitingToPlayAtSpecifiedRate)
            if Date().timeIntervalSince(self.lastReport) >= 5 { self.report("progress") }
        }
        rateObserver = av.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.view.update(position: self.position, duration: self.duration, playing: self.playing, buffering: self.av.timeControlStatus == .waitingToPlayAtSpecifiedRate)
                self.updateNowPlaying()
            }
        }
        // Turning the phone: full screen sideways, back to the page upright.
        UIDevice.current.beginGeneratingDeviceOrientationNotifications()
        NotificationCenter.default.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self?.layout(animated: true) }
        }
        if AVPictureInPictureController.isPictureInPictureSupported() {
            pip = AVPictureInPictureController(playerLayer: view.surface.playerLayer)
            pip?.canStartPictureInPictureAutomaticallyFromInline = true   // swipe home while watching -> picture in picture
            pip?.delegate = self
        }
    }

    private var position: Double { let s = av.currentTime().seconds; return s.isFinite ? s : 0 }
    private var duration: Double { let s = av.currentItem?.duration.seconds ?? 0; return s.isFinite ? s : 0 }
    private var playing: Bool { av.timeControlStatus != .paused }

    private func attach() {
        guard let web, view.superview !== web else { return }
        web.addSubview(view)
        layout(animated: false)
    }

    // MARK: - From the page

    func play(_ info: Info, url: URL, start: Double, live: Bool) {
        if active, self.info?.id != info.id { report("progress") }   // the one being replaced keeps its resume point
        music.pause()
        active = true
        self.info = info
        artwork = nil
        pendingStart = live ? 0 : start
        view.setTitle(info.title, channel: info.channel)
        let item = AVPlayerItem(url: url)
        if let old = endObserver { NotificationCenter.default.removeObserver(old) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            guard let self else { return }
            if self.mode == .short { self.av.seek(to: .zero); self.av.play(); return }   // Shorts loop, like YouTube
            self.view.showControls(true)
            self.report("ended")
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
        av.defaultRate = speed
        av.play()
        if mode == .hidden { mode = .watch }
        view.showControls(true)
        loadArtwork(info.art, for: info.id)
        updateNowPlaying()
        layout(animated: false)
    }

    // Where the page wants the video: at the top of the watch page, as the mini bar, or out of sight.
    func setLayout(_ mode: Mode, rect: CGRect) {
        pageKnowsLayout = true
        self.mode = mode
        if rect.width > 10, rect.height > 10 { self.rect = rect }
        layout(animated: true)
    }

    // Stops the video for good (✕ on the mini bar, or music started): its resume point goes to the page first.
    func close() {
        guard active else { return }
        report("closed")
        active = false
        pip?.stopPictureInPicture()
        av.pause()
        av.replaceCurrentItem(with: nil)
        info = nil
        mode = .hidden
        layout(animated: false)
        music.updateNowPlaying()
    }

    // The lock screen, Control Center and headphones (routed here by Player while a video is open).
    func remote(_ command: Command) {
        switch command {
        case .play: av.play()
        case .pause: av.pause()
        case .toggle: if playing { av.pause() } else { av.play() }
        case .next: report("next")
        case .previous: av.seek(to: .zero)
        case .seek(let s): av.seek(to: CMTime(seconds: s, preferredTimescale: 600))
        }
        updateNowPlaying()
    }

    // MARK: - Placement

    private func layout(animated: Bool) {
        guard let web else { return }
        let b = web.bounds, landscape = b.width > b.height
        // Sideways is only for a video on its watch page (or the old full-screen pages).
        allowLandscape(active && (mode == .watch || !pageKnowsLayout))
        guard active, mode != .hidden || !pageKnowsLayout else { placeBehind(web, false); view.isHidden = true; return }
        if mode == .short, pageKnowsLayout {
            placeBehind(web, true)
            view.isHidden = false
            view.frame = web.convert(rect, to: web.superview)
            view.style = .short
            return
        }
        placeBehind(web, false)
        let style: VideoView.Style, frame: CGRect
        if !pageKnowsLayout || (landscape && mode == .watch) {
            style = .full; frame = b
        } else if mode == .mini {
            style = .mini; frame = rect
        } else {
            style = .inline
            frame = rect != .zero ? rect : CGRect(x: 0, y: web.safeAreaInsets.top, width: b.width, height: (b.width * 9 / 16).rounded())
        }
        view.isHidden = false
        web.bringSubviewToFront(view)
        let apply = { self.view.frame = frame; self.view.style = style; self.view.layoutIfNeeded() }
        if animated, !view.frame.isEmpty { UIView.animate(withDuration: 0.25, delay: 0, options: [.curveEaseInOut, .beginFromCurrentState], animations: apply) } else { apply() }
    }

    // A Short sits behind the page, which turns see-through there; everything else sits on top of the page.
    private var pageColor: UIColor?
    private func placeBehind(_ web: WKWebView, _ behind: Bool) {
        if behind, view.superview !== web.superview, let host = web.superview {
            pageColor = pageColor ?? web.backgroundColor
            host.insertSubview(view, belowSubview: web)
            web.backgroundColor = .clear; web.scrollView.backgroundColor = .clear
        } else if !behind, view.superview !== web {
            web.addSubview(view)
            if let pageColor { web.backgroundColor = pageColor; web.scrollView.backgroundColor = pageColor }
        }
    }

    // Tap on a Short (the page tells us): pause / play.
    func toggle() { handle(.toggle) }

    private func allowLandscape(_ on: Bool) {
        guard on != landscapeAllowed else { return }
        landscapeAllowed = on
        OrbitAppDelegate.allowLandscape(on)
    }

    private func setFullScreen(_ on: Bool) {
        guard let scene = web?.window?.windowScene else { return }
        if on { allowLandscape(true) }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: on ? .landscapeRight : .portrait))
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.layout(animated: true) }
    }

    // MARK: - The controls

    private func handle(_ action: VideoView.Action) {
        switch action {
        case .toggle: if playing { av.pause() } else { if duration > 0, position >= duration - 0.5 { av.seek(to: .zero) }; av.play() }
        case .seekBy(let s): av.seek(to: CMTime(seconds: max(0, min(duration > 0 ? duration - 1 : .infinity, position + s)), preferredTimescale: 600))
        case .seekTo(let s): av.seek(to: CMTime(seconds: s, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        case .previous: if position > 3 { av.seek(to: .zero) } else { report("previous") }
        case .next: report("next")
        case .fullScreen: setFullScreen(!view.isFull)
        case .minimise:
            if view.isFull, pageKnowsLayout { setFullScreen(false) }
            else if pageKnowsLayout { report("minimise") }
            else { close() }
        case .expand: report("expand")
        case .close: close()
        case .settings: settings()
        }
        view.update(position: position, duration: duration, playing: playing, buffering: false)
        updateNowPlaying()
    }

    private func settings() {
        let a = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        a.addAction(UIAlertAction(title: "Playback speed: \(speed == 1 ? "Normal" : "\(speed)×")", style: .default) { [weak self] _ in self?.speedMenu() })
        a.addAction(UIAlertAction(title: "Quality: \(qualityName)", style: .default) { [weak self] _ in self?.qualityMenu() })
        if let pip, pip.isPictureInPicturePossible {
            a.addAction(UIAlertAction(title: "Picture in picture", style: .default) { _ in pip.startPictureInPicture() })
        }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        show(a)
    }

    private func speedMenu() {
        let a = UIAlertController(title: "Playback speed", message: nil, preferredStyle: .actionSheet)
        for s: Float in [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] {
            a.addAction(UIAlertAction(title: (s == 1 ? "Normal" : "\(s)×") + (s == speed ? "  ✓" : ""), style: .default) { [weak self] _ in
                guard let self else { return }
                self.speed = s
                self.av.defaultRate = s
                if self.playing { self.av.rate = s }
            })
        }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        show(a)
    }

    // HLS picks the quality itself (Auto); a cap keeps it at or under the one you choose.
    private static let qualities: [(String, CGSize)] = [("Auto", .zero), ("1080p", CGSize(width: 1920, height: 1080)), ("720p", CGSize(width: 1280, height: 720)), ("480p", CGSize(width: 854, height: 480)), ("360p", CGSize(width: 640, height: 360))]
    private var quality = CGSize.zero
    private var qualityName: String { Self.qualities.first { $0.1 == quality }?.0 ?? "Auto" }

    private func qualityMenu() {
        let a = UIAlertController(title: "Quality", message: nil, preferredStyle: .actionSheet)
        for (name, size) in Self.qualities {
            a.addAction(UIAlertAction(title: name + (size == quality ? "  ✓" : ""), style: .default) { [weak self] _ in
                self?.quality = size
                self?.av.currentItem?.preferredMaximumResolution = size
            })
        }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        show(a)
    }

    private func show(_ a: UIAlertController) {
        a.popoverPresentationController?.sourceView = view
        a.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.maxX - 40, y: 10, width: 30, height: 30)
        presentOnTop(a)
    }

    // MARK: - Picture in picture

    func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        report("expand")   // back to its watch page
        done(true)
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
        a.addAction(UIAlertAction(title: "OK", style: .cancel))
        presentOnTop(a)
    }

    private func updateNowPlaying() {
        guard active, let info else { return }
        var d: [String: Any] = [
            MPMediaItemPropertyTitle: info.title,
            MPMediaItemPropertyArtist: info.channel,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? Double(av.rate) : 0.0,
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
                self.view.setPoster(image)
                self.updateNowPlaying()
            }
        }.resume()
    }
}

// The picture.
final class PlayerSurface: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }   // swiftlint:disable:this force_cast
}

// The video and its controls, YouTube-style in Signal's colours:
// tap shows/hides the controls (they hide after 3 s while playing); double-tap a side skips 10 s back or forward;
// middle: previous, play/pause, next; bottom: time, red scrubber, full screen; top: minimise, AirPlay, settings.
// As the mini bar: the picture on the left, title and channel, play/pause and ✕.
final class VideoView: UIView, UIGestureRecognizerDelegate {
    enum Style { case inline, full, mini, short }
    enum Action { case toggle, seekBy(Double), seekTo(Double), previous, next, fullScreen, minimise, expand, close, settings }

    var onAction: ((Action) -> Void)?
    var style: Style = .inline { didSet { if style != oldValue { styleChanged() } } }
    var isFull: Bool { style == .full }

    let surface = PlayerSurface()
    private let poster = UIImageView()
    private let chrome = UIView()               // everything that hides with a tap
    private let dim = UIView()
    private let minimise = VideoView.button("chevron.down", 20)
    private let route = AVRoutePickerView()
    private let gear = VideoView.button("gearshape", 19)
    private let titleLabel = UILabel()
    private let prev = VideoView.button("backward.end.fill", 22, round: true)
    private let playPause = VideoView.button("pause.fill", 34, round: true)
    private let nextButton = VideoView.button("forward.end.fill", 22, round: true)
    private let timeLabel = UILabel()
    private let fullButton = VideoView.button("arrow.up.left.and.arrow.down.right", 17)
    private let scrubber = Scrubber()
    private let line = UIView(), lineFill = UIView()   // the thin red progress line when the controls are hidden
    private let spinner = UIActivityIndicatorView(style: .large)
    private let skipLabel = UILabel()
    private let miniTitle = UILabel(), miniChannel = UILabel()
    private let miniPlay = VideoView.button("pause.fill", 20)
    private let miniClose = VideoView.button("xmark", 18)
    private var hideTimer: Timer?
    private var shown = true
    private var playing = true
    private var progress: Double = 0

    static let red = UIColor(red: 1, green: 0.2, blue: 0.133, alpha: 1)   // Signal red (app.config.js theme accent)

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        clipsToBounds = true
        surface.playerLayer.videoGravity = .resizeAspect
        poster.contentMode = .scaleAspectFit
        addSubview(poster); addSubview(surface)
        dim.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        chrome.addSubview(dim)
        route.tintColor = .white; route.activeTintColor = Self.red; route.prioritizesVideoDevices = true
        titleLabel.textColor = .white; titleLabel.font = .systemFont(ofSize: 17, weight: .bold); titleLabel.lineBreakMode = .byTruncatingTail
        timeLabel.textColor = .white; timeLabel.font = .monospacedDigitSystemFont(ofSize: 12.5, weight: .semibold)
        for v in [minimise, route, gear, titleLabel, prev, playPause, nextButton, timeLabel, fullButton, scrubber] as [UIView] { chrome.addSubview(v) }
        addSubview(chrome)
        line.backgroundColor = UIColor.white.withAlphaComponent(0.3); lineFill.backgroundColor = Self.red
        line.addSubview(lineFill); addSubview(line)
        spinner.color = .white; spinner.hidesWhenStopped = true; addSubview(spinner)
        skipLabel.textColor = .white; skipLabel.font = .systemFont(ofSize: 15, weight: .bold); skipLabel.textAlignment = .center
        skipLabel.backgroundColor = UIColor.black.withAlphaComponent(0.55); skipLabel.layer.cornerRadius = 18; skipLabel.clipsToBounds = true; skipLabel.alpha = 0
        addSubview(skipLabel)
        miniTitle.textColor = .white; miniTitle.font = .systemFont(ofSize: 14, weight: .semibold)
        miniChannel.textColor = UIColor.white.withAlphaComponent(0.65); miniChannel.font = .systemFont(ofSize: 12.5)
        for v in [miniTitle, miniChannel, miniPlay, miniClose] as [UIView] { addSubview(v) }

        minimise.addAction(UIAction { [weak self] _ in self?.onAction?(.minimise) }, for: .touchUpInside)
        gear.addAction(UIAction { [weak self] _ in self?.onAction?(.settings); self?.keepShowing() }, for: .touchUpInside)
        prev.addAction(UIAction { [weak self] _ in self?.onAction?(.previous); self?.keepShowing() }, for: .touchUpInside)
        playPause.addAction(UIAction { [weak self] _ in self?.onAction?(.toggle); self?.keepShowing() }, for: .touchUpInside)
        nextButton.addAction(UIAction { [weak self] _ in self?.onAction?(.next); self?.keepShowing() }, for: .touchUpInside)
        fullButton.addAction(UIAction { [weak self] _ in self?.onAction?(.fullScreen); self?.keepShowing() }, for: .touchUpInside)
        miniPlay.addAction(UIAction { [weak self] _ in self?.onAction?(.toggle) }, for: .touchUpInside)
        miniClose.addAction(UIAction { [weak self] _ in self?.onAction?(.close) }, for: .touchUpInside)
        scrubber.onSeek = { [weak self] s in self?.onAction?(.seekTo(s)); self?.keepShowing() }
        scrubber.onDrag = { [weak self] in self?.keepShowing() }
        minimise.accessibilityLabel = "Minimise"; gear.accessibilityLabel = "Settings"; prev.accessibilityLabel = "Previous"
        playPause.accessibilityLabel = "Play or pause"; nextButton.accessibilityLabel = "Next video"; fullButton.accessibilityLabel = "Full screen"
        miniPlay.accessibilityLabel = "Play or pause"; miniClose.accessibilityLabel = "Close video"

        let double = UITapGestureRecognizer(target: self, action: #selector(doubleTap(_:)))
        double.numberOfTapsRequired = 2; double.delegate = self
        let single = UITapGestureRecognizer(target: self, action: #selector(singleTap(_:)))
        single.require(toFail: double); single.delegate = self
        addGestureRecognizer(double); addGestureRecognizer(single)
        styleChanged()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    func setTitle(_ title: String, channel: String) { titleLabel.text = title; miniTitle.text = title; miniChannel.text = channel; poster.image = nil }
    func setPoster(_ image: UIImage) { poster.image = image }

    func update(position: Double, duration: Double, playing: Bool, buffering: Bool) {
        self.playing = playing
        progress = duration > 0 ? min(1, position / duration) : 0
        timeLabel.text = duration > 0 ? "\(Self.clock(position)) / \(Self.clock(duration))" : "LIVE"
        scrubber.set(position: position, duration: duration)
        let symbol = playing ? "pause.fill" : (duration > 0 && position >= duration - 0.5 ? "arrow.counterclockwise" : "play.fill")
        playPause.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 34, weight: .bold)), for: .normal)
        miniPlay.setImage(UIImage(systemName: playing ? "pause.fill" : "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 20, weight: .bold)), for: .normal)
        if buffering, style != .mini { spinner.startAnimating() } else { spinner.stopAnimating() }
        playPause.isHidden = spinner.isAnimating
        setNeedsLayout()
        if !playing, style == .inline || style == .full, !shown { showControls(true) }   // paused: the controls stay up, like YouTube
    }

    // MARK: showing and hiding

    func showControls(_ on: Bool) {
        shown = on && (style == .inline || style == .full)
        hideTimer?.invalidate()
        UIView.animate(withDuration: 0.2) {
            self.chrome.alpha = self.shown ? 1 : 0
            self.line.alpha = self.style == .mini || !self.shown ? 1 : 0
        }
        chrome.isUserInteractionEnabled = shown
        if shown, playing { hideTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: false) { [weak self] _ in self?.showControls(false) } }
    }
    private func keepShowing() { if shown { showControls(true) } }

    @objc private func singleTap(_ g: UITapGestureRecognizer) {
        if style == .mini { onAction?(.expand); return }
        showControls(!shown)
    }

    @objc private func doubleTap(_ g: UITapGestureRecognizer) {
        guard style != .mini else { return }
        let x = g.location(in: self).x
        if x < bounds.width / 3 { skip(-10) } else if x > bounds.width * 2 / 3 { skip(10) } else { onAction?(.toggle) }
    }

    private func skip(_ s: Double) {
        onAction?(.seekBy(s))
        skipLabel.text = s < 0 ? "‹‹  10 seconds" : "10 seconds  ››"
        let w: CGFloat = 140
        skipLabel.frame = CGRect(x: s < 0 ? bounds.width * 0.17 - w / 2 : bounds.width * 0.83 - w / 2, y: bounds.midY - 18, width: w, height: 36)
        skipLabel.alpha = 1
        UIView.animate(withDuration: 0.3, delay: 0.6, options: []) { self.skipLabel.alpha = 0 }
    }

    // Taps on the buttons and the scrubber are theirs, not "show/hide".
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        !(touch.view is UIControl) && !(touch.view?.isDescendant(of: scrubber) ?? false) && !(touch.view?.isDescendant(of: route) ?? false)
    }

    // MARK: layout

    private func styleChanged() {
        let mini = style == .mini, short = style == .short
        for v in [miniTitle, miniChannel, miniPlay, miniClose] as [UIView] { v.isHidden = !mini }
        chrome.isHidden = mini || short
        line.isHidden = short
        // A Short fills its screen (upright video, no bars) and leaves the touches to the page over it.
        surface.playerLayer.videoGravity = short ? .resizeAspectFill : .resizeAspect
        poster.contentMode = short ? .scaleAspectFill : .scaleAspectFit
        isUserInteractionEnabled = !short
        titleLabel.isHidden = style != .full
        fullButton.setImage(UIImage(systemName: style == .full ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)), for: .normal)
        minimise.setImage(UIImage(systemName: "chevron.down", withConfiguration: UIImage.SymbolConfiguration(pointSize: 20, weight: .semibold)), for: .normal)
        showControls(!mini && !short)
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let b = bounds
        if style == .mini {
            let vw = (b.height * 16 / 9).rounded()
            surface.frame = CGRect(x: 0, y: 0, width: vw, height: b.height - 2)
            poster.frame = surface.frame
            let bx = b.width - 96
            miniTitle.frame = CGRect(x: vw + 12, y: b.height / 2 - 19, width: bx - vw - 12, height: 20)
            miniChannel.frame = CGRect(x: vw + 12, y: b.height / 2 + 1, width: bx - vw - 12, height: 18)
            miniPlay.frame = CGRect(x: bx, y: 0, width: 48, height: b.height)
            miniClose.frame = CGRect(x: bx + 48, y: 0, width: 48, height: b.height)
            line.frame = CGRect(x: 0, y: b.height - 2, width: b.width, height: 2)
        } else {
            surface.frame = b; poster.frame = b
            line.frame = CGRect(x: 0, y: b.height - 2, width: b.width, height: 2)
        }
        lineFill.frame = CGRect(x: 0, y: 0, width: line.bounds.width * progress, height: line.bounds.height)
        chrome.frame = b; dim.frame = b
        spinner.center = CGPoint(x: b.midX, y: b.midY)
        guard style == .inline || style == .full else { return }
        // Full screen keeps clear of the notch and the home bar.
        let inset = style == .full ? safeAreaInsets : .zero
        let side: CGFloat = style == .full ? max(24, inset.left) : 8
        let top = style == .full ? max(12, inset.top) : 4
        minimise.frame = CGRect(x: side - 4, y: top, width: 44, height: 44)
        titleLabel.frame = CGRect(x: side + 44, y: top, width: b.width - side * 2 - 44 - 100, height: 44)
        gear.frame = CGRect(x: b.width - side - 44 + 4, y: top, width: 44, height: 44)
        route.frame = CGRect(x: gear.frame.minX - 44, y: top, width: 44, height: 44)
        let big: CGFloat = style == .full ? 72 : 60, small: CGFloat = style == .full ? 54 : 46, gap: CGFloat = style == .full ? 64 : 34
        playPause.frame = CGRect(x: b.midX - big / 2, y: b.midY - big / 2, width: big, height: big)
        prev.frame = CGRect(x: playPause.frame.minX - gap - small, y: b.midY - small / 2, width: small, height: small)
        nextButton.frame = CGRect(x: playPause.frame.maxX + gap, y: b.midY - small / 2, width: small, height: small)
        for v in [playPause, prev, nextButton] { v.layer.cornerRadius = v.bounds.width / 2 }
        let bottom = style == .full ? b.height - max(20, inset.bottom) : b.height
        scrubber.frame = CGRect(x: style == .full ? side : 0, y: bottom - 22, width: b.width - (style == .full ? side * 2 : 0), height: 30)
        timeLabel.frame = CGRect(x: side + 4, y: scrubber.frame.minY - 30, width: 160, height: 24)
        fullButton.frame = CGRect(x: b.width - side - 44 + 4, y: scrubber.frame.minY - 40, width: 44, height: 44)
    }

    private static func button(_ symbol: String, _ size: CGFloat, round: Bool = false) -> UIButton {
        let b = UIButton(type: .system)
        b.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .bold)), for: .normal)
        b.tintColor = .white
        if round { b.backgroundColor = UIColor.black.withAlphaComponent(0.4) }
        return b
    }

    static func clock(_ s: Double) -> String {
        let n = max(0, s.isFinite ? Int(s) : 0)
        return n >= 3600 ? String(format: "%d:%02d:%02d", n / 3600, n / 60 % 60, n % 60) : String(format: "%d:%02d", n / 60, n % 60)
    }
}

// The red scrubber: a thin track that grows a red dot while you drag, like YouTube's.
final class Scrubber: UIView {
    var onSeek: ((Double) -> Void)?
    var onDrag: (() -> Void)?
    private let track = UIView(), fill = UIView(), dot = UIView()
    private var duration: Double = 0, position: Double = 0, dragging = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        track.backgroundColor = UIColor.white.withAlphaComponent(0.35)
        fill.backgroundColor = VideoView.red
        dot.backgroundColor = VideoView.red
        for v in [track, fill, dot] { addSubview(v); v.isUserInteractionEnabled = false }
        addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(pan(_:))))
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tap(_:))))
        accessibilityTraits = .adjustable; isAccessibilityElement = true; accessibilityLabel = "Position"
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    func set(position: Double, duration: Double) {
        self.duration = duration
        if !dragging { self.position = position; setNeedsLayout() }
        accessibilityValue = VideoView.clock(position)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let h: CGFloat = dragging ? 5 : 3, y = bounds.height - 12
        track.frame = CGRect(x: 0, y: y, width: bounds.width, height: h)
        let p = duration > 0 ? CGFloat(min(1, position / duration)) : 0
        fill.frame = CGRect(x: 0, y: y, width: bounds.width * p, height: h)
        let d: CGFloat = dragging ? 18 : 12
        dot.frame = CGRect(x: bounds.width * p - d / 2, y: y + h / 2 - d / 2, width: d, height: d)
        dot.layer.cornerRadius = d / 2
    }

    private func value(at x: CGFloat) -> Double { duration * Double(max(0, min(1, x / max(1, bounds.width)))) }

    @objc private func pan(_ g: UIPanGestureRecognizer) {
        guard duration > 0 else { return }
        position = value(at: g.location(in: self).x)
        switch g.state {
        case .began, .changed: dragging = true; onDrag?()
        default: dragging = false; onSeek?(position)
        }
        setNeedsLayout()
    }

    @objc private func tap(_ g: UITapGestureRecognizer) {
        guard duration > 0 else { return }
        position = value(at: g.location(in: self).x)
        onSeek?(position)
        setNeedsLayout()
    }

    override func accessibilityIncrement() { onSeek?(min(duration, position + 10)) }
    override func accessibilityDecrement() { onSeek?(max(0, position - 10)) }
}

// Shows a screen over whatever is on top (the web view, or a sheet).
func presentOnTop(_ vc: UIViewController, done: (() -> Void)? = nil) {
    let root = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
    var top = root
    while let next = top?.presentedViewController { top = next }
    top?.present(vc, animated: true, completion: done)
}
