import AVKit
import MediaAccessibility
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
    struct Info { let id: String; let title: String; let channel: String; let art: URL?; var generation: Int? = nil }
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
    private let isPad = UIDevice.current.userInterfaceIdiom == .pad
    private var padFull = false
    // iPhone full screen (2.16): a landscape screen of its own presented over the app (FullVideoController, like iOS's own
    // video player), so the status bar, home bar and swipe-home are landscape too. The app and its page underneath stay
    // upright and are never laid out sideways: turning the whole app made the page re-measure in landscape and WebKit
    // re-order its views, and the video came back buried or misplaced (2.4-2.14). 2.15 turned only the video, but iOS's
    // own bars then stayed upright. The Videos app (it turns freely) and the iPad (full screen without turning) keep their way.
    private var rotateVideo: Bool {
        #if VIDEOS
        return false
        #else
        return !isPad
        #endif
    }
    private var phoneFull = false
    private var fullController: FullVideoController?
    // the screen side for a phone held sideways (the screen turns the opposite way to the device)
    private static func side(for o: UIDeviceOrientation) -> UIInterfaceOrientationMask? {
        switch o { case .landscapeLeft: return .landscapeRight; case .landscapeRight: return .landscapeLeft; default: return nil }
    }
    // Signal's mini player, once you've moved or resized it: its corner and width (kept between launches)
    private var miniPlace: (right: Bool, bottom: Bool, width: CGFloat)? = {
        guard let a = UserDefaults.standard.array(forKey: "videoMiniPlace") as? [Double], a.count == 3 else { return nil }
        return (a[0] > 0, a[1] > 0, CGFloat(a[2]))
    }()
    private var lastMini: CGRect = .zero
    // How far the mini player's bottom sits above the safe area's bottom: the tab bar's top edge (2.22; was 92)
    // 2.41 (Nozza, YouTube's height): the bar's top is ~38 pt above the safe area's bottom on a phone; the card now sits
    // just clear of it (6 pt), not 30 pt up (68 was measured for an older, taller bar)
    static let miniLift: CGFloat = 44
    // 2.41, like YouTube's: pushed into the side of the screen, the mini player tucks away there (it keeps playing) and a
    // small tab with a chevron stays on that edge; tap the tab, or pull it out, to bring the video back
    private var stashedRight: Bool?
    private var settleFling: CGPoint = .zero   // 2.43: the let-go speed the next mini layout starts its glide with
    private lazy var stashTab: UIButton = {
        let b = UIButton(type: .system)
        b.setImage(UIImage(systemName: "chevron.left", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .heavy)), for: .normal)
        b.tintColor = VideoView.red
        b.backgroundColor = UIColor(red: 0x13 / 255, green: 0x10 / 255, blue: 0x1E / 255, alpha: 0.94)
        b.layer.borderColor = VideoView.red.withAlphaComponent(0.9).cgColor; b.layer.borderWidth = 1.3
        b.layer.cornerRadius = 10
        b.accessibilityLabel = "Show the video"
        b.addAction(UIAction { [weak self] _ in self?.unstash() }, for: .touchUpInside)
        let pan = UIPanGestureRecognizer(target: self, action: #selector(stashPulled(_:)))
        b.addGestureRecognizer(pan)
        return b
    }()
    @objc private func stashPulled(_ g: UIPanGestureRecognizer) {
        guard let right = stashedRight, g.state == .ended || g.state == .changed else { return }
        let dx = g.translation(in: stashTab).x
        if right ? dx < -24 : dx > 24 { g.isEnabled = false; g.isEnabled = true; unstash() }
    }
    private func unstash() {
        guard stashedRight != nil else { return }
        stashedRight = nil
        tick.impactOccurred()
        layout(animated: true)
    }
    private func placeStashTab(_ card: CGRect?) {
        guard let web else { return }
        guard let card, let right = stashedRight else {
            if stashTab.superview != nil { UIView.animate(withDuration: 0.2, animations: { self.stashTab.alpha = 0 }) { _ in if self.stashedRight == nil { self.stashTab.removeFromSuperview() } } }
            return
        }
        if stashTab.superview !== web { stashTab.alpha = 0; web.addSubview(stashTab) }
        web.bringSubviewToFront(stashTab)
        let w: CGFloat = 26, h: CGFloat = min(64, card.height)
        stashTab.setImage(UIImage(systemName: right ? "chevron.left" : "chevron.right", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .heavy)), for: .normal)
        stashTab.layer.maskedCorners = right ? [.layerMinXMinYCorner, .layerMinXMaxYCorner] : [.layerMaxXMinYCorner, .layerMaxXMaxYCorner]
        stashTab.frame = CGRect(x: right ? web.bounds.width - w + 1 : -1, y: card.midY - h / 2, width: w, height: h)
        UIView.animate(withDuration: 0.25, delay: 0.1) { self.stashTab.alpha = 1 }
    }
    private var pipOn = false, restoring = false

    // The mini player's place: where the page last put it, else where it goes on this screen (above the tab bar).
    private func miniRect() -> CGRect {
        guard let web else { return .zero }
        let b = web.bounds
        if let placed = placedMini(b, web.safeAreaInsets) { return placed }
        if lastMini.width > 0, lastMini.maxX <= b.width + 1, lastMini.maxY <= b.height { return lastMini }
        #if SIGNAL
        // Signal: a floating half-width video card at the bottom right, above the tab bar (app.css #vmini-slot)
        let cw = isPad ? 360 : (b.width * 0.5).rounded(), ch = (cw * 9 / 16).rounded()
        // 2.22: low, just clear of the tab bar's top edge (the user's reference), not a whole bar's height above it
        return CGRect(x: b.width - (isPad ? 16 : 8) - cw, y: b.height - web.safeAreaInsets.bottom - Self.miniLift - ch, width: cw, height: ch)
        #endif
        let w = isPad ? 440 : b.width - 16
        return CGRect(x: isPad ? b.width - 16 - w : 8, y: b.height - web.safeAreaInsets.bottom - 136, width: w, height: 64)
    }
    private var pendingStart: Double = 0
    private var speed: Float = 1
    private var artwork: MPMediaItemArtwork?
    private var endObserver: NSObjectProtocol?
    private var failureObserver: NSObjectProtocol?
    private var failureReported = false
    private var statusObserver: NSKeyValueObservation?
    private var startupBufferObserver: NSKeyValueObservation?
    private var startupBufferEnd: Double = 0
    private var rateObserver: NSKeyValueObservation?
    private var lastReport = Date.distantPast

    init(music: Player) {
        self.music = music
        super.init()
        music.video = self
        watch.onResult = { [weak self] event in
            self?.web?.evaluateJavaScript("window.orbitVideo && window.orbitVideo({ event: '\(event)' })", completionHandler: nil)
        }
        av.audiovisualBackgroundPlaybackPolicy = .continuesIfPossible
        view.surface.playerLayer.player = av
        view.isHidden = true
        view.tag = PageView.floatTag   // the page keeps it on top of itself (WebShell.swift PageView)
        #if SIGNAL
        view.onLoaderDrawn = { [weak self] in self?.report("loaderDrawn") }
        #endif
        view.onAction = { [weak self] in self?.handle($0) }
        view.miniTarget = { [weak self] in self?.miniRect() ?? .zero }
        // 2.38: captions follow the picture closely (a tenth of a second); does nothing while captions are off
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.1, preferredTimescale: 600), queue: .main) { [weak self] t in
            self?.tickCaptions(t.seconds)
        }
        av.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] _ in
            guard let self, self.active else { return }
            self.showTime()
            self.confirmFirstFrame()
            if Date().timeIntervalSince(self.lastReport) >= 5 { self.report("progress") }
            // 3.19: 75 s before the end, autoplay's next video is got ready (the one lookup autoplay makes anyway, earlier),
            // so it's there when the video ends with the app away, and the chain carries on video after video
            if !self.nearEndAsked, self.autoplay, !self.isLive, self.mode != .short, self.unavailable == nil, self.startedReported,
               self.duration > 30, self.duration - self.position < 75, self.nextUp?.forId != self.info?.id {
                self.nearEndAsked = true
                self.askNextReady()
            }
            if !self.seeking && !self.scrubbing && !self.chasing {
                self.watch.tick(position: self.position, duration: self.duration, playing: self.av.timeControlStatus == .playing)
            }
            self.skipSegment()
        }
        rateObserver = av.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.showTime()
                self.updateNowPlaying()
                // the first real playback of this video: the page takes its poster away now (Shorts), not on a timer
                self.confirmFirstFrame()
            }
        }
        // Turning the phone: full screen sideways, back to the page upright.
        UIDevice.current.beginGeneratingDeviceOrientationNotifications()
        NotificationCenter.default.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            guard self.rotateVideo else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self.clearStalePip(); self.layout(animated: true) }
                return
            }
            // iPhone: sideways on its watch page = full screen, the way the phone is held (upright again: FullVideoController)
            guard let side = Self.side(for: UIDevice.current.orientation), self.active, self.mode == .watch, self.pageKnowsLayout, !self.pipOn else { return }
            self.enterFull(side)
        }
        if AVPictureInPictureController.isPictureInPictureSupported() {
            pip = AVPictureInPictureController(playerLayer: view.surface.playerLayer)
            // Swipe home while watching -> picture in picture. It's switched on only as you leave the app (below): left on, iOS
            // also started it inside the app when the video left full screen, invisible, with a black box on the page.
            pip?.canStartPictureInPictureAutomaticallyFromInline = false
            pip?.delegate = self
        }
        // Back in the app: picture in picture ends at once and the video snaps back into its place on the page (the
        // watch page's box, or the mini bar), never full screen. PiP is for while you're outside the app.
        NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            self.pip?.canStartPictureInPictureAutomaticallyFromInline = self.mayAutoPip   // leaving the app: now it may
            self.playingAsLeft = self.active && self.playing && self.unavailable == nil
            self.report("pipLeave", extra: ["possible": self.pip?.isPictureInPicturePossible ?? false, "mode": "\(self.mode)", "stashed": self.stashedRight != nil, "playing": self.playingAsLeft])
            // 2.41: going away (screen off, another app) while a video plays with autoplay on: the page gets the next video
            // ready now, while it can still run (one stream lookup, the same one autoplay makes anyway, then reused)
            if self.active, self.autoplay, !self.isLive, self.mode != .short, self.unavailable == nil, self.playing,
               self.nextUp?.forId != self.info?.id { self.report("away") }
        }
        // 2.41: iOS reads this as the app leaves; set only in willResignActive it sometimes came too late (no PiP). Now it is
        // also on through didEnterBackground, and off again the moment the app is back.
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            if self.mayAutoPip { self.pip?.canStartPictureInPictureAutomaticallyFromInline = true }
            // 3.19: away without picture in picture (screen locked, PiP not started): iOS pauses a video that is still
            // drawing into a picture nobody can see (Apple QA1668), so the sound stopped. Once PiP has had its chance, the
            // picture is unhooked and the sound carries on; it's hooked up again as you come back.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
                guard let self, UIApplication.shared.applicationState == .background, self.active,
                      !self.pipOn, self.pip?.isPictureInPictureActive != true, self.mode != .short else { return }
                self.view.surface.playerLayer.player = nil
                self.detachedAway = true
                if self.playingAsLeft, self.av.timeControlStatus == .paused, self.av.currentItem != nil { self.av.rate = self.speed }
            }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.reattachPicture()
            // 3.20: nothing played while away (the app may have been suspended): the mobile-data handoff's local address
            // is opened afresh before the next video uses it (CellProxy.refresh)
            if let self, !(self.active && self.playing) { CellProxy.shared.refresh() }
        }
        // 3.19: after a call, Siri or an alarm, the video carries on if it was playing and iOS says it may (music already did)
        NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard let self, let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
            if type == .began { self.playingAtInterruption = self.active && (self.playing || self.playingAsLeft); return }
            let opts = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map { AVAudioSession.InterruptionOptions(rawValue: $0) } ?? []
            guard self.playingAtInterruption, opts.contains(.shouldResume), self.active, self.av.currentItem != nil else { return }
            self.playingAtInterruption = false
            try? AVAudioSession.sharedInstance().setActive(true)
            self.av.rate = self.speed
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.reattachPicture()
            self?.updateAutoPip()   // back in the app: only the mini player may go into PiP by itself (3.19)
            self?.clearStalePip()
            guard let self, self.pipOn, let pip = self.pip, pip.isPictureInPictureActive else { return }
            self.returning = true
            pip.stopPictureInPicture()
        }
    }
    private var returning = false
    private var playingAsLeft = false, detachedAway = false, playingAtInterruption = false, nearEndAsked = false
    // 3.19: asks the page to get autoplay's next video ready and waits for its answer. Waiting (callAsyncJavaScript) keeps
    // the page awake while it works, even with the app away, where it used to be asleep, so autoplay stopped after one.
    private func askNextReady(prepare: Bool = true) {
        guard let web, let id = info?.id else { return }
        web.callAsyncJavaScript("return window.orbitPrepareNext ? await window.orbitPrepareNext(id, prepare) : false", arguments: ["id": id, "prepare": prepare], in: nil, in: .page) { _ in }
    }
    private func reattachPicture() {
        guard detachedAway else { return }
        detachedAway = false
        view.surface.playerLayer.player = av
    }
    // picture in picture may start by itself as you leave: a video of the player's own, not a Short, not tucked away
    private var mayAutoPip: Bool { active && mode != .short && unavailable == nil && stashedRight == nil }
    // 3.19: iOS decides whether a swipe home starts PiP from this flag as the gesture begins, which can be before the app
    // hears it's leaving; set only then, the mini player (browsing Home with the video small) often didn't go along.
    // The mini player now keeps it on while you're in the app: it can't go full screen, which is what made iOS start PiP
    // inside the app by itself. On the watch page it stays off in the app, as before.
    private func updateAutoPip() {
        guard UIApplication.shared.applicationState == .active else { return }
        let want = mode == .mini && fullController == nil && mayAutoPip
        if pip?.canStartPictureInPictureAutomaticallyFromInline != want { pip?.canStartPictureInPictureAutomaticallyFromInline = want }
    }
    // "PiP on" with no PiP window: the flag is cleared and the video goes back into its place
    private func clearStalePip() {
        guard pipOn, pip?.isPictureInPictureActive != true, !restoring else { return }
        pipOn = false
        report("pip", extra: ["on": false])
        layout(animated: true)
    }

    private var position: Double { let s = av.currentTime().seconds; return s.isFinite ? s : 0 }
    private var duration: Double { let s = av.currentItem?.duration.seconds ?? 0; return s.isFinite ? s : 0 }
    // 2.31: a live stream, like YouTube's: it starts at the live edge, the bar covers what YouTube keeps (its DVR window, the
    // seekable range), the time says how far behind live you are (-1:14:35), and nothing skips past live.
    private var isLive = false
    private var liveRange: (start: Double, end: Double)? {
        guard isLive, let r = av.currentItem?.seekableTimeRanges.last?.timeRangeValue else { return nil }
        let a = r.start.seconds, e = (r.start + r.duration).seconds
        return a.isFinite && e.isFinite && e > a ? (a, e) : nil
    }
    // what the bar shows: (position, length, where 0 is), and how far behind live (nil: not live)
    private var timeline: (p: Double, d: Double, base: Double, behind: Double?) {
        if isLive {
            guard let r = liveRange else { return (0, 0, 0, 0) }
            return (max(0, position - r.start), r.end - r.start, r.start, max(0, r.end - position))
        }
        return (position, duration, 0, nil)
    }
    private func showTime() {
        let t = timeline
        let starting = active && !startedReported && unavailable == nil
        view.update(position: t.p, duration: t.d, playing: playing || resumeAfterSeek || starting, buffering: waitingForMedia || resumeAfterSeek || starting, behindLive: t.behind)
    }
    private func goLive() { if let r = liveRange { seek(to: CMTime(seconds: r.end, preferredTimescale: 600), resume: true) } }
    private var playing: Bool { av.timeControlStatus != .paused }
    private var resumeAfterSeek = false   // 2.44: a seek that will carry on playing is in progress (shown as loading)
    private var waitingForMedia: Bool {
        active && !scrubbing && !seeking && av.timeControlStatus == .waitingToPlayAtSpecifiedRate
    }

    private func attach() {
        guard let web, view.superview !== web else { return }
        web.addSubview(view)
        layout(animated: false)
    }

    // MARK: - From the page

    private var lookupPreparing = false

    func warmPlayerEffects() { view.warmPlayerEffects() }

    func prepareLookup(_ info: Info) {
        if active { close() }
        lookupPreparing = true
        active = true
        self.info = info
        startedReported = false
        currentURL = nil
        unavailable = nil
        view.setUnavailable(nil)
        view.setTitle(info.title, channel: info.channel)
        view.showStartupPoster(true)
        mode = .watch
        view.showControls(true)
        layout(animated: false)
        view.setBuffering(true)
        loadArtwork(info.art, for: info.id)
    }

    func play(_ info: Info, url: URL, start: Double, live: Bool) {
        let prepared = lookupPreparing && self.info?.generation == info.generation && self.info?.id == info.id
        lookupPreparing = false
        cancelStoryboardRequest()
        view.showStartupPoster(true)
        // 3.10: the page's notes about the stream ride in the address's #fragment (StreamHints); YouTube never sees them.
        // A retry of the same address (no fragment) keeps the notes it had.
        let (url, parsedHints) = StreamHints.split(url)
        let newStream = parsedHints != nil || url != currentURL || self.info?.id != info.id
        let hints = parsedHints ?? (newStream ? nil : currentHints)
        if newStream { watch.begin(hints, start: live ? 0 : start) }
        if self.info?.id != info.id { nearEndAsked = false; startupRebuilt = false }
        currentHints = hints
        mediaRoute?.cancel()
        mediaRoute = nil
        // 2.24: the audio session becomes active (and other apps' sound stops) only now, when a video starts, not at launch
        try? AVAudioSession.sharedInstance().setActive(true)
        if active, self.info?.id != info.id { report("progress") }   // the one being replaced keeps its resume point
        startedReported = false
        failureReported = false
        skipped = []; kept = []   // a new start: its sponsor segments are skipped again
        unavailable = nil; view.setUnavailable(nil)
        music.pause()
        active = true
        seekSequence += 1
        seeking = false; scrubbing = false; chaseTarget = nil
        if !prepared { view.setBuffering(true); artwork = nil }
        self.info = info
        pendingStart = live ? 0 : start
        isLive = live
        view.setLive(live)
        if !prepared { view.setTitle(info.title, channel: info.channel) }
        view.showPreview(nil)
        view.setChapters(chaptersFor.id == info.id ? chaptersFor.list : [])
        view.setMoreArt(upNextFor.id == info.id ? upNextFor.url : nil)
        view.setHeat(heatFor.id == info.id ? heatFor.heat : [], heatFor.id == info.id ? heatFor.marks : [])
        // Faster, sharper starts: a pre-warmed asset for this address if there is one (its stream list is already loaded),
        // and YouTube's list with an HD entry first (it lists 240p first, and iOS starts on the first one). AirPlay gets the
        // plain address (the TV fetches it itself). If the reordered list ever fails, it plays again from the plain one.
        let plain = airPlayActive
        currentURL = url; usedHDFirst = !plain
        urlAt = Date(); needsFresh = false; lastGoodPosition = 0
        let openingHeight = quality == .zero ? CellRoute.shared.openingHeight(cellular: hints?.cell == true) : 720
        let asset: AVURLAsset
        // 3.22: a video downloaded for a playlist plays from the phone (VideoDownloads), whatever address the page sent
        playingOffline = false
        #if SIGNAL
        let downloaded = VideoDownloads.shared.asset(for: info.id)
        #else
        let downloaded: AVURLAsset? = nil
        #endif
        if let local = downloaded {
            asset = local
            playingOffline = true
            usedHDFirst = false
        } else if !plain, hints?.cell == true, CellRoute.shared.split,
           let (proxy, route) = CellProxy.shared.begin(url, openingHeight: openingHeight, onEvent: { [weak self] stage, network, status in
               DispatchQueue.main.async {
                   guard let self, self.info?.id == info.id, self.info?.generation == info.generation else { return }
                   self.report("routeMedia", extra: ["stage": stage, "network": network, "status": status])
               }
           }) {
            mediaRoute = route
            asset = AVURLAsset(url: proxy)
        } else {
            asset = plain ? AVURLAsset(url: url) : ((openingHeight == 720 ? warmAssets.removeValue(forKey: url.absoluteString) : nil) ?? HDFirstLoader.shared.asset(for: url, maxHeight: openingHeight))
        }
        let item = AVPlayerItem(asset: asset)
        if ytCaptions.id != info.id { ytCaptions = ("", [], []) }
        captionsOff(remember: false)
        loadCaptionOptions(item)
        if ytCaptions.id == info.id, captionsWanted, let t = defaultTrack() { useTrack(t, translate: nil, announce: false) }
        if let old = endObserver { NotificationCenter.default.removeObserver(old) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            guard let self else { return }
            if self.mode == .short { self.seek(to: .zero, resume: true); return }   // Shorts loop, like YouTube
            // 2.41: screen off or in another app the page is asleep and can't start the next video, so autoplay stopped
            // there. The page hands over the next video (its stream already looked up) when you leave the app, and the
            // player starts it itself; the page catches up when it wakes ("autoNext").
            if self.autoplay, UIApplication.shared.applicationState != .active, let n = self.nextUp, n.forId == self.info?.id {
                let from = self.info?.id ?? ""
                self.nextUp = nil
                self.play(n.info, url: n.url, start: n.start, live: n.live)
                self.report("autoNext", extra: ["from": from])
                // 3.19: wake the page now so it catches up (its watch page, Up next) while the new video plays; the next
                // one is then got ready 75 s before this one ends (above)
                self.askNextReady(prepare: false)
                return
            }
            self.view.showControls(true)
            self.watch.finish(position: self.position, duration: self.duration)
            self.report("ended")
        }
        if let old = failureObserver { NotificationCenter.default.removeObserver(old) }
        failureObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self, weak item] _ in
            guard let item else { return }
            self?.failed(item)
        }
        startupBufferEnd = 0
        startupBufferObserver = item.observe(\.loadedTimeRanges, options: [.new]) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self, self.av.currentItem === item, !self.startedReported else { return }
                let end = item.loadedTimeRanges.map { CMTimeRangeGetEnd($0.timeRangeValue).seconds }
                    .filter { $0.isFinite }.max() ?? 0
                guard end > self.startupBufferEnd + 0.1 else { return }
                self.startupBufferEnd = end
                self.report("bufferProgress")
            }
        }
        statusObserver = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            DispatchQueue.main.async {
                guard let self, self.av.currentItem === item else { return }
                if item.status == .readyToPlay { self.report("playerReady") }
                if item.status == .readyToPlay, self.pendingStart > 0 {   // resume where you stopped, then play (not from 0 first)
                    let start = self.pendingStart
                    self.pendingStart = 0
                    self.av.seek(to: CMTime(seconds: start, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: CMTime(seconds: 1, preferredTimescale: 600)) { [weak self] _ in
                        DispatchQueue.main.async { if let self, self.av.currentItem === item, self.startWhenReady { self.startWhenReady = false; self.av.rate = self.speed } }
                    }
                } else if item.status == .failed, !self.failureReported {
                    if self.retryNormalStartup(item) { return }
                    if self.usedHDFirst, !self.startedReported, !self.mediaForbidden(item), let url = self.currentURL, let info = self.info {
                        // the reordered stream list failed: once more from YouTube's own address, at the same spot
                        let at = self.position
                        self.airPlayOverride = true
                        self.play(info, url: url, start: at > 1 ? at : self.lastStart, live: self.isLive)
                        self.airPlayOverride = false
                        return
                    }
                    self.failed(item)
                }
            }
        }
        av.replaceCurrentItem(with: item)
        av.defaultRate = speed
        lastStart = pendingStart
        watchStartup()
        // resuming part-way: wait for the seek instead of downloading the opening seconds first
        // A start waits until both the picture and the sound have data (playImmediately started the picture first, and the
        // sound, a separate track in YouTube's streams, stayed silent for seconds until a seek re-synced it)
        if pendingStart > 0 { startWhenReady = true } else { startWhenReady = false; av.rate = speed }
        if mode == .hidden { mode = .watch }
        view.showControls(true)
        if !prepared { loadArtwork(info.art, for: info.id) }
        updateNowPlaying()
        layout(animated: false)
    }

    // ---- speed: pre-warming and the HD-first stream list
    private var startedReported = false
    private var currentHints: StreamHints?
    private var mediaRoute: MediaRoute?
    private let watch = WatchReports()
    private func confirmFirstFrame() {
        guard !lookupPreparing, !startedReported, active, !seeking, !startWhenReady, pendingStart == 0,
              av.currentItem?.status == .readyToPlay, av.timeControlStatus == .playing,
              view.surface.playerLayer.isReadyForDisplay || detachedAway else { return }   // (3.19: away, nothing draws: sound is enough)
        startedReported = true
        startupBufferObserver = nil
        view.showStartupPoster(false)
        view.setBuffering(false)
        mediaRoute?.didDisplayFrame()
        report("started")
        watch.started(position: position, duration: duration)
    }
    private var currentURL: URL?, usedHDFirst = false, startWhenReady = false, lastStart: Double = 0, airPlayOverride = false
    // 3.9: YouTube's stream addresses stop working after about 6 hours. A video paused overnight and played in the morning
    // asked the dead address again, failed, and looked like a block. Now pressing play on an old address asks the page for
    // a fresh one first ("staleResume": one normal lookup, same position). Nothing happens until you press play.
    private var urlAt = Date(), needsFresh = false, playPressedAt = Date.distantPast
    private var playingOffline = false   // 3.22: this video plays from its copy on the phone (never stale)
    private func streamStale() -> Bool {
        if playingOffline { return false }
        if needsFresh { return true }
        if let u = currentURL?.absoluteString,
           let r = u.range(of: #"[?&/]expire[=/](\d{9,11})"#, options: .regularExpression),
           let t = Double(u[r].filter(\.isNumber)) {
            return Date().timeIntervalSince1970 > t - 600   // 10 minutes to spare
        }
        return Date().timeIntervalSince(urlAt) > 5 * 3600
    }
    /// true: play was pressed on an expired address, and the page is fetching a fresh one (the press is handled)
    private func refreshIfStale() -> Bool {
        playPressedAt = Date()
        guard !playing, streamStale() else { return false }
        return askFresh()
    }
    private func askFresh() -> Bool {
        guard active, info != nil, mode != .short, unavailable == nil else { return false }
        pausePlayback()
        view.setBuffering(true)
        report("staleResume", extra: ["position": needsFresh ? lastGoodPosition : position])
        return true
    }
    private var lastGoodPosition: Double = 0
    private var airPlayActive: Bool { airPlayOverride || AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .airPlay } }
    private var warmAssets: [String: AVURLAsset] = [:], warmOrder: [String] = []
    // The page's likeliest next taps (Web/video.js: a finger on a card, the first cards, the previewing one): their stream
    // lists load now, so tapping one skips those round trips. A few at a time; the oldest go.
    func warmUp(_ url: URL) {
        let (url, hints) = StreamHints.split(url)
        if hints?.cell == true, CellRoute.shared.split { return }   // 3.10: its lists will come over mobile data when it plays
        let key = url.absoluteString
        guard warmAssets[key] == nil, currentURL != url, !airPlayActive else { return }
        let asset = HDFirstLoader.shared.asset(for: url)
        asset.loadValuesAsynchronously(forKeys: ["playable", "duration"]) {}
        warmAssets[key] = asset; warmOrder.append(key)
        while warmOrder.count > 4 { warmAssets.removeValue(forKey: warmOrder.removeFirst()) }
    }

    // Where the page wants the video: at the top of the watch page, as the mini bar, or out of sight.
    func setLayout(_ mode: Mode, rect: CGRect) {
        pageKnowsLayout = true
        if mode == .mini, self.mode == .watch { startMiniBottomRight() }
        self.mode = mode
        if mode != .watch { padFull = false; if fullController != nil { finishFull() } }
        if rect.width > 10, rect.height > 10 { self.rect = rect }
        layout(animated: true)
    }

    // Stops the video for good (✕ on the mini bar, or music started): its resume point goes to the page first.
    func close() {
        cancelStoryboardRequest()
        guard active else { return }
        lookupPreparing = false
        view.showStartupPoster(false)
        watch.finish(position: position, duration: duration)
        report("closed")
        mediaRoute?.cancel(); mediaRoute = nil
        active = false
        seekSequence += 1
        seeking = false; scrubbing = false; chaseTarget = nil
        view.setBuffering(false)
        pip?.stopPictureInPicture()
        if let observer = failureObserver { NotificationCenter.default.removeObserver(observer); failureObserver = nil }
        pausePlayback()
        av.replaceCurrentItem(with: nil)
        info = nil
        mode = .hidden
        if fullController != nil { finishFull() }
        layout(animated: false)
        music.updateNowPlaying()
    }

    // 2.25: a video that can't play (members only, YouTube won't play it, an age gate): it takes the player like any other
    // (picture, title, the watch box, the mini player, full screen, the gestures), and the box says why with Open on YouTube.
    // Play only shows that again. Nothing is loaded and no sound is taken.
    private(set) var unavailable: String?
    func showUnavailable(_ info: Info, message: String) {
        lookupPreparing = false
        view.showStartupPoster(false)
        mediaRoute?.cancel(); mediaRoute = nil
        if active, self.info?.id != info.id { report("progress") }
        watch.finish(position: position, duration: duration)
        if let observer = failureObserver { NotificationCenter.default.removeObserver(observer); failureObserver = nil }
        pausePlayback()
        av.replaceCurrentItem(with: nil)
        active = true
        seekSequence += 1
        seeking = false; scrubbing = false; chaseTarget = nil
        startWhenReady = false; pendingStart = 0
        self.info = info
        artwork = nil
        unavailable = message
        view.setBuffering(false)
        view.setTitle(info.title, channel: info.channel)
        view.showPreview(nil)
        view.setChapters([])
        view.setMoreArt(upNextFor.id == info.id ? upNextFor.url : nil)
        view.setHeat([], [])
        view.setUnavailable(message)
        if mode == .hidden { mode = .watch }
        view.showControls(true)
        loadArtwork(info.art, for: info.id)
        layout(animated: false)
    }

    // The lock screen, Control Center and headphones (routed here by Player while a video is open).
    func remote(_ command: Command) {
        switch command {
        case .play: if !refreshIfStale() { av.play() }
        case .pause: pausePlayback()
        case .toggle: if playing { pausePlayback(); startupToken += 1 } else if !refreshIfStale() { av.play() }
        case .next: report("next")
        case .previous: seek(to: .zero)
        case .seek(let s): seek(to: CMTime(seconds: s, preferredTimescale: 600))
        }
        updateNowPlaying()
    }

    // MARK: - Placement

    private func layout(animated: Bool) {
        guard let web else { return }
        defer { updateAutoPip() }
        let b = web.bounds, landscape = b.width > b.height
        // Sideways is only for a video on its watch page (or the old full-screen pages).
        allowLandscape(!rotateVideo && active && (mode == .watch || !pageKnowsLayout))
        // In picture in picture the box on the watch page stays, with a PiP mark (and the small window flies back into it).
        let pipBox = pipOn && mode == .watch && pageKnowsLayout
        view.setPip(pipBox)
        // Signal 2.20: leaving the app from the mini player (Home tab etc.), its video stays where it is while iOS takes it
        // into picture in picture; hiding it right then could end the PiP before it began.
        let pipAway = pipOn && mode == .mini && UIApplication.shared.applicationState != .active
        guard active, mode != .hidden || !pageKnowsLayout, !pipOn || pipBox || pipAway else {
            if !pipAway { stashedRight = nil; placeStashTab(nil) }
            placeBehind(web, false); view.isHidden = true; return
        }
        if fullController != nil || mode != .mini { stashedRight = nil; placeStashTab(nil) }
        if mode == .short, pageKnowsLayout {
            placeBehind(web, true)
            view.isHidden = false
            let target = web.convert(rect, to: web.superview)
            view.style = .short
            // comments open: it glides up into the space above them (and back), like YouTube
            if animated, !view.frame.isEmpty, view.frame != target {
                UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.9, initialSpringVelocity: 0, options: [.beginFromCurrentState]) { self.view.frame = target; self.view.layoutIfNeeded() }
            } else { view.frame = target }
            return
        }
        if let fc = fullController {
            // full screen in its own landscape screen: the video fills it; the page underneath isn't touched
            if view.superview !== fc.view { fc.view.addSubview(view) }
            view.isHidden = false
            // 2.41: while a finger pulls it down, the pull owns where it is. Any relayout during the pull (the controls
            // hiding, the page reporting, the home indicator) used to put it straight back, so it never moved down.
            if view.dragging { return }
            view.transform = .identity
            view.frame = fc.view.bounds
            view.style = .full
            view.layoutIfNeeded()
            return
        }
        placeBehind(web, false)
        let style: VideoView.Style, frame: CGRect
        if !pageKnowsLayout || (mode == .watch && !pipBox && (isPad ? padFull : rotateVideo ? false : landscape)) {
            style = .full; frame = b
        } else if mode == .mini {
            style = .mini
            var f = placedMini(b, web.safeAreaInsets) ?? CGRect(x: max(0, rect.minX), y: rect.minY, width: min(rect.width, b.width), height: rect.height)
            lastMini = f
            if let right = stashedRight { f.origin.x = right ? b.width + 8 : -f.width - 8 }   // tucked away past that edge
            frame = f
        } else {
            // Always the screen's width at 16:9 under the status bar: a size the page measured while the phone was
            // sideways (just before leaving full screen) must never stick.
            style = .inline
            let fits = rect.width > 100 && rect.width <= b.width + 1 && abs(rect.height - rect.width * 9 / 16) < 3 && rect.minY < b.height / 2
            let w = b.width >= 1100 ? b.width - 418 : b.width   // the page's video column (app.css --wcol)
            frame = fits ? rect : CGRect(x: 0, y: web.safeAreaInsets.top, width: w, height: (w * 9 / 16).rounded())
        }
        if view.dragging, view.isFull, style == .full { return }   // 2.41: the pull down owns it (as in its own screen above)
        // 2.43: the same for the mini player: a relayout mid-drag (the page reporting, the controls fading) put it back in
        // its corner under your finger for a frame, so it jumped between there and the finger
        if view.dragging, style == .mini, view.style == .mini { return }
        view.isHidden = false
        web.bringSubviewToFront(view)
        if style != .mini { stashedRight = nil }
        placeStashTab(style == .mini ? frame : nil)
        view.baseRotation = 0; view.fullInsets = nil
        let apply = { self.view.transform = .identity; self.view.frame = frame; self.view.style = style; self.view.layoutIfNeeded() }
        let fling = settleFling; settleFling = .zero
        #if SIGNAL
        // Page and safe-area updates can report the same destination during a spring.
        // UIKit's frame here is the animation's destination, so leave that spring in flight.
        if style == view.style, frame == view.frame, view.transform == .identity {
            view.layoutIfNeeded()
            return
        }
        let changesPlayerMode = (view.style == .inline && style == .mini) || (view.style == .mini && style == .inline)
        if animated, changesPlayerMode, !view.frame.isEmpty {
            if UIAccessibility.isReduceMotionEnabled { apply() }
            else {
                UIView.animate(withDuration: 0.32, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseOut], animations: apply)
            }
            return
        }
        #endif
        if animated, !view.frame.isEmpty, style == .mini, view.style == .mini {
            // 2.43, like YouTube's: from where you let go it carries on at your finger's speed and eases into place,
            // without a bounce (spring velocity is in "whole distances per second")
            let from = CGPoint(x: view.frame.midX, y: view.frame.midY), to = CGPoint(x: frame.midX, y: frame.midY)
            let d = hypot(to.x - from.x, to.y - from.y)
            let along = d > 1 ? (fling.x * (to.x - from.x) + fling.y * (to.y - from.y)) / d : 0
            UIView.animate(withDuration: 0.5, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: d > 1 ? min(8, max(0, along / d)) : 0,
                           options: [.beginFromCurrentState, .allowUserInteraction], animations: apply)
        } else if animated, !view.frame.isEmpty {
            UIView.animate(withDuration: 0.42, delay: 0, usingSpringWithDamping: 0.88, initialSpringVelocity: 0.2, options: [.beginFromCurrentState, .allowUserInteraction], animations: apply)
        } else { apply() }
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

    // iPhone full screen: present its own screen while still upright (the app's page is then off screen), then turn it
    private func enterFull(_ side: UIInterfaceOrientationMask) {
        guard fullController == nil, let web, var host = web.window?.rootViewController else { return }
        while let p = host.presentedViewController { host = p }
        let fc = FullVideoController()
        fc.modalPresentationStyle = .fullScreen
        fc.loadViewIfNeeded()
        fc.view.frame = web.bounds
        fc.onLayout = { [weak self, weak fc] in if let self, let fc, self.fullController === fc { self.layout(animated: false) } }
        fc.onTurned = { [weak self, weak fc] size in
            guard let self, let fc, self.fullController === fc else { return }
            if size.width < size.height { self.finishFull() }   // upright again: back to the page (it never turned)
        }
        fullController = fc
        phoneFull = true
        #if SIGNAL
        view.quietDuringTurn()
        #endif
        layout(animated: false)   // the video moves into it
        host.present(fc, animated: false) {
            OrbitAppDelegate.allowLandscape(true)
            fc.setNeedsUpdateOfSupportedInterfaceOrientations()
            fc.view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: side))
        }
    }
    // Leaving: it turns upright first (on its own screen), then it goes, so the page is only ever shown upright
    // 2.22, like the reference: leaving full screen (the button, or a swipe down) doesn't wait for the full-screen screen
    // to turn upright on its own. It goes at once; iOS turns the app back upright with its own rotation, and the video,
    // starting from the whole screen, springs into its box on the watch page as the page turns into place.
    private func exitFull() {
        guard fullController != nil else { return }
        phoneFull = false
        OrbitAppDelegate.allowLandscape(false)
        finishFull()
    }
    private func finishFull() {
        guard let fc = fullController else { return }
        #if SIGNAL
        view.quietDuringTurn()
        #endif
        fullController = nil
        phoneFull = false
        // 2.40 (Nozza, like YouTube's): where the video is on the glass right now (pulled down and shrunk, sideways), so it
        // can turn and shrink into its box on the watch page from exactly there, in one movement. Before, it jumped to the
        // whole upright screen first and only then sprang into place.
        let space = view.window?.screen.fixedCoordinateSpace
        let vb = view.bounds
        let onGlass: (center: CGPoint, angle: CGFloat, scale: CGFloat)? = space.map { space in
            let c = view.convert(CGPoint(x: vb.midX, y: vb.midY), to: space)
            let a = view.convert(CGPoint(x: vb.minX, y: vb.minY), to: space), b = view.convert(CGPoint(x: vb.maxX, y: vb.minY), to: space)
            return (c, atan2(b.y - a.y, b.x - a.x), hypot(b.x - a.x, b.y - a.y) / max(1, vb.width))
        }
        OrbitAppDelegate.allowLandscape(false)
        fc.dismiss(animated: false) { [weak self] in
            guard let self, let web = self.web else { return }
            self.placeBehind(web, false)
            web.bringSubviewToFront(self.view)
            UIView.performWithoutAnimation {
                self.view.transform = .identity
                if let g = onGlass, let space, web.window != nil, web.bounds.width < web.bounds.height {
                    // upright page: the video as it was on the glass (its size, turn and spot), then the usual spring
                    self.view.bounds = CGRect(origin: .zero, size: vb.size)
                    self.view.center = web.convert(g.center, from: space)
                    self.view.transform = CGAffineTransform(rotationAngle: g.angle).scaledBy(x: g.scale, y: g.scale)
                } else {
                    self.view.frame = web.bounds   // (the page is still turning: from the whole screen, as before)
                }
                self.view.layoutIfNeeded()
            }
            self.layout(animated: true)
        }
    }

    // Signal's mini player where you put it: the corner it was let go nearest, at the width you pinched it to
    private func placedMini(_ b: CGRect, _ ins: UIEdgeInsets) -> CGRect? {
        #if SIGNAL
        guard let p = miniPlace else { return nil }
        let w = min(max(p.width, b.width * 0.36), b.width - 16), h = (w * 9 / 16).rounded()
        let top = ins.top + 8, bottom = b.height - ins.bottom - Self.miniLift - h   // just above the tab bar
        return CGRect(x: p.right ? b.width - 8 - w : 8, y: p.bottom ? max(top, bottom) : top, width: w, height: h)
        #else
        return nil
        #endif
    }
    // Signal 2.20: going down from the watch page, the mini player always starts at the bottom right (at the width you
    // last gave it). Moving it afterwards still works; the next pull-down starts bottom right again.
    private func startMiniBottomRight() {
        #if SIGNAL
        lastMini = .zero
        guard let p = miniPlace, !(p.right && p.bottom) else { return }
        miniPlace = (true, true, p.width)
        UserDefaults.standard.set([1.0, 1.0, Double(p.width)], forKey: "videoMiniPlace")
        #endif
    }
    private func miniMoved(_ r: CGRect) {
        guard let web else { return }
        let b = web.bounds
        let v = view.miniFling; view.miniFling = .zero
        settleFling = v
        // 2.43, like YouTube's: a slow let-go settles in the corner nearest where it is; a real flick decides the
        // corner by where it would coast to (0.15 s of the finger's speed), not by a jump across the screen
        let fast = hypot(v.x, v.y) > 250
        let c = CGPoint(x: r.midX + (fast ? v.x * 0.15 : 0), y: r.midY + (fast ? v.y * 0.15 : 0))
        #if SIGNAL
        // 2.41: pushed a third of the way past a side, it tucks away there. 2.43: a flick only tucks it away when it's
        // already at that side and the flick is hard and mostly sideways
        let sideways = abs(v.x) > abs(v.y) * 1.5 && abs(v.x) > 1300
        let outRight = r.maxX > b.width + r.width * 0.33 || (sideways && v.x > 0 && r.maxX > b.width - 12)
        let outLeft = r.minX < -r.width * 0.33 || (sideways && v.x < 0 && r.minX < 12)
        if outRight || outLeft {
            stashedRight = outRight
            tick.impactOccurred()
            layout(animated: true)
            return
        }
        #endif
        miniPlace = (c.x > b.midX, c.y > b.midY, min(max(r.width, b.width * 0.36), b.width - 16))
        tick.impactOccurred()   // 2.44 (Nozza): a light tap as it snaps into its corner
        if let p = miniPlace { UserDefaults.standard.set([p.right ? 1.0 : 0, p.bottom ? 1.0 : 0, Double(p.width)], forKey: "videoMiniPlace") }
        layout(animated: true)
    }

    private func allowLandscape(_ on: Bool) {
        guard on != landscapeAllowed else { return }
        landscapeAllowed = on
        OrbitAppDelegate.allowLandscape(on)
    }

    private func setFullScreen(_ on: Bool) {
        if isPad { padFull = on; layout(animated: true); return }
        if rotateVideo {
            if on { enterFull(Self.side(for: UIDevice.current.orientation) ?? .landscapeRight) } else { exitFull() }
            return
        }
        guard let scene = web?.window?.windowScene, let web else { return }
        if on {
            allowLandscape(true)
            // first the video fills the screen (black around it), then the phone turns: the page underneath never
            // shows through mid-rotation (it used to: its thumbnail peeked out while the video caught up)
            web.bringSubviewToFront(view)
            UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
                self.view.transform = .identity
                self.view.frame = web.bounds
                self.view.layoutIfNeeded()
            }
        }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: on ? .landscapeRight : .portrait))
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.layout(animated: true) }
    }

    // MARK: - The controls

    private let tick = UIImpactFeedbackGenerator(style: .light)
    private func handle(_ action: VideoView.Action) {
        switch action {
        case .toggle, .next, .previous, .fullScreen, .minimise, .expand, .seekBy, .autoplay: tick.impactOccurred()
        default: break
        }
        if unavailable != nil {
            switch action {
            case .toggle where mode == .mini: report("expand"); return   // the mini player's play: open it, where it says why
            case .toggle, .seekBy, .seekTo, .scrub, .hold, .settings, .captions: view.flashUnavailable(); return
            default: break
            }
        }
        switch action {
        case .openYouTube: report("openYouTube")
        case .toggle: if playing { pausePlayback() } else if !refreshIfStale() { if !isLive, duration > 0, position >= duration - 0.5 { seek(to: .zero, resume: true) } else { av.play() } }
        case .goLive: goLive()
        case .seekBy(let s):
            // Taps in a row add up from where the last one aimed (the player may not have got there yet). Live: never past live.
            let t = timeline
            if isLive, t.d <= 0 { return }
            let from = Date().timeIntervalSince(seekBase.at) < 1.5 ? seekBase.to : t.p
            let to = max(0, min(t.d > 0 ? t.d - (isLive ? 0 : 1) : .infinity, from + s))
            seekBase = (to, Date())
            seek(to: CMTime(seconds: t.base + to, preferredTimescale: 600))
        case .scrub(let s): scrub(to: s)
        case .seekTo(let s):
            // End of a drag (or a tap on the bar): the exact frame, then carry on if it was playing.
            let resume = scrubbing && scrubWasPlaying
            scrubbing = false; chaseTarget = nil
            seek(to: CMTime(seconds: timeline.base + s, preferredTimescale: 600), exact: true, resume: resume)
        case .hold(let on): hold(on)
        case .dragProgress(let p): report("drag", extra: ["p": p])   // the page shows what's underneath as you pull
        case .previous: if !isLive, position > 3 { seek(to: .zero) } else { report("previous") }
        case .next: report("next")
        case .fullScreen: setFullScreen(!view.isFull)
        case .miniMoved(let r): miniMoved(r)
        case .minimise:
            if view.isFull, pageKnowsLayout { setFullScreen(false) }
            else if pageKnowsLayout {
                // Commit at once: from wherever it is now (mid-drag included) it springs straight into the mini player;
                // the page follows. Nothing can pull it back up to the top first.
                mode = .mini
                startMiniBottomRight()
                rect = miniRect()
                layout(animated: true)
                report("minimise")
            }
            else { close() }
        case .expand: report("expand")
        case .close: close()
        case .settings: settings()
        case .captions: toggleCaptions()   // 2.38: the CC button turns captions on or off, like YouTube's (the gear has the menu)
        case .segmentSkip: skipSegment(now: true)
        case .segmentKeep: keepSegment()
        case .segmentUndo: undoSegment()
        case .autoplay:
            autoplay.toggle()
            report("autoplay", extra: ["on": autoplay])
        case .share: share()
        case .upNext where view.isFull && pageKnowsLayout:
            report("moreVideos")   // the page answers with the lists (videoMore -> showMore)
        case .pick(let id):
            view.hideMore()
            report("pick", extra: ["pick": id])
        case .comments, .save, .rate, .dislike, .upNext, .chapters:
            // the page does these (comments panel, Save, rating on YouTube, Up next): out of full screen first
            let name: String = { switch action { case .comments: return "comments"; case .save: return "save"; case .rate: return "rate"; case .dislike: return "dislike"; case .chapters: return "chapters"; default: return "upNext" } }()
            if view.isFull, pageKnowsLayout { setFullScreen(false) }
            DispatchQueue.main.asyncAfter(deadline: .now() + (view.isFull ? 0.5 : 0)) { self.report("action", extra: ["action": name]) }
        }
        let t = timeline
        view.update(position: t.p, duration: t.d, playing: playing || resumeAfterSeek, buffering: resumeAfterSeek, behindLive: t.behind)
        updateNowPlaying()
    }

    // Chapters (from the page's watch data), kept by video so they may arrive before or after the video itself.
    // Sponsor segments (Signal 2.20, from SponsorBlock via the page): each is skipped once as the video reaches it, from
    // the player's own clock, so it also works in picture in picture with the page asleep. The page offers Undo.
    struct Segment { let from: Double; let to: Double; let category: String }
    private var segmentsFor: (id: String, list: [Segment]) = ("", [])
    private var skipped = Set<Int>()
    func setSegments(_ id: String, _ list: [Segment]) {
        if segmentsFor.id != id { skipped = []; kept = [] }
        segmentsFor = (id, list.sorted { $0.from < $1.from })
    }
    private var kept = Set<Int>()   // segments you chose to watch (the countdown's ✕)
    // 2.22, Netflix-style: 3 s before a segment a pill counts down ("Skipping sponsor in 3"; tap it to skip now, ✕ to
    // watch it), then the skip shows like a double-tap skip, its seconds counting up to the total skipped. No message on
    // the page. Seeking into the middle of a segment skips the rest at once (no countdown).
    private func skipSegment(now: Bool = false) {
        guard let info, segmentsFor.id == info.id, !scrubbing, !seeking, av.timeControlStatus == .playing || now else { view.sponsorCountdown(nil, kind: ""); return }
        let t = position, list = segmentsFor.list
        let open = list.indices.filter { !skipped.contains($0) && !kept.contains($0) }
        if let i = open.first(where: { t >= list[$0].from - (now ? 3.5 : 0) && t < list[$0].to - 0.5 }) {
            let s = list[i]
            skipped.insert(i)
            lastSkip = (segmentsFor.id, i, max(t, s.from))
            view.sponsorCountdown(nil, kind: "")
            seek(to: CMTime(seconds: min(s.to, max(0, duration - 0.5)), preferredTimescale: 600), exact: true, resume: true)
            view.showSkipped(seconds: Int((s.to - max(t, s.from)).rounded()), from: s.from, to: s.to, duration: duration)
            report("skipped", extra: ["from": s.from, "to": s.to, "category": s.category])
            return
        }
        if let i = open.first(where: { t >= list[$0].from - 3.2 && t < list[$0].from }) {
            view.sponsorCountdown(Int(ceil(list[i].from - t)), kind: list[i].category, span: (list[i].from, list[i].to), duration: duration)
        } else {
            view.sponsorCountdown(nil, kind: "")
        }
    }
    // 3.0: UNDO on the "Skipped 1:04" chip goes back to where the skip began and lets that part play
    private var lastSkip: (id: String, index: Int, at: Double)?
    private func undoSegment() {
        guard let u = lastSkip, let info, u.id == info.id, segmentsFor.id == info.id else { return }
        lastSkip = nil
        kept.insert(u.index)
        seek(to: CMTime(seconds: max(0, u.at), preferredTimescale: 600), exact: true, resume: true)
        report("unskipped", extra: ["at": u.at])
    }
    private func keepSegment() {
        let t = position, list = segmentsFor.list
        if let i = list.indices.first(where: { !skipped.contains($0) && !kept.contains($0) && t >= list[$0].from - 3.5 && t < list[$0].to }) { kept.insert(i) }
        view.sponsorCountdown(nil, kind: "")
    }
    private var chaptersFor: (id: String, list: [(String, Double)]) = ("", [])
    // "More videos" in full screen shows the next video's picture (2.22; Web/video.js sends it with the watch data)
    private var upNextFor: (id: String, url: URL?) = ("", nil)
    func setUpNextArt(_ id: String, _ url: URL?) { upNextFor = (id, url); if info?.id == id { view.setMoreArt(url) } }
    func setChapters(_ id: String, _ list: [(String, Double)]) {
        chaptersFor = (id, list)
        if info?.id == id { view.setChapters(list) }
    }

    // "Most replayed": the heatmap and its labelled moments, kept by video the same way.
    struct Replayed { let from: Double; let to: Double; let at: Double; let label: String }
    private var heatFor: (id: String, heat: [Double], marks: [Replayed]) = ("", [], [])
    func setHeat(_ id: String, _ heat: [Double], _ marks: [Replayed]) {
        heatFor = (id, heat, marks)
        if info?.id == id { view.setHeat(heat, marks) }
    }

    // Holding a Short or a video: 2x while your finger is down, then back to your speed.
    func hold(_ on: Bool) {
        guard playing else { return }
        av.rate = on ? 2 : speed
    }

    // Dragging along the bar: the video itself shows the frame you're on (not a thumbnail). Seeks chase the finger:
    // one at a time, each aimed at the latest spot, so the picture keeps up without piling up requests.
    private var seekBase: (to: Double, at: Date) = (0, .distantPast)
    private var scrubbing = false, scrubWasPlaying = false, chasing = false
    private var seeking = false, seekSequence = 0
    private var chaseTarget: Double?
    private func seek(to time: CMTime, exact: Bool = false, resume: Bool = false) {
        watch.discontinuity(position: position, duration: duration)
        seekSequence += 1
        let sequence = seekSequence
        seeking = true
        // 2.44 (Nozza): letting go of the bar far away while playing shows the loading spinner (the same one a new video
        // starts with) instead of a Play button that looks like it needs a tap; no extra requests, only what it shows
        resumeAfterSeek = resume
        view.setBuffering(resume)
        // Near enough is instant: landing within half a second (the bar) or 2 s (skips) means no download-and-decode up to an exact
        // frame after a far jump. (Exact frames made far skips buffer; "anywhere" could land 5 s off.)
        let tolerance = CMTime(seconds: exact ? 0.5 : 2, preferredTimescale: 600)
        av.seek(to: time, toleranceBefore: tolerance, toleranceAfter: tolerance) { [weak self] finished in
            DispatchQueue.main.async {
                guard let self, self.seekSequence == sequence else { return }
                self.seeking = false
                self.resumeAfterSeek = false
                self.view.showPreview(nil)
                if finished && resume { self.av.playImmediately(atRate: self.speed) }
                self.view.setBuffering(self.waitingForMedia)
            }
        }
    }

    private func pausePlayback() {
        watch.discontinuity(position: position, duration: duration)
        av.pause()
    }

    private func scrub(to s: Double) {
        if !scrubbing { scrubbing = true; scrubWasPlaying = playing; view.setBuffering(false); pausePlayback() }
        // Like YouTube: the storyboard frame for that moment, over the whole video, at once (no seeking while you drag;
        // one exact seek when you let go). Without a storyboard (yet), the old way: seeks that chase the finger.
        storyboardPosition = s
        if let frame = storyboardFrame(at: s) { view.showPreview(frame); return }
        if board.id == info?.id, board.sb.count > 0 { return }
        chaseTarget = timeline.base + s
        if !chasing { chase() }
    }

    // YouTube's storyboard: fetched as soon as the video starts (a few small sprite sheets), cut into frames on demand.
    struct Storyboard { let urls: [URL]; let w: Int; let h: Int; let count: Int; let cols: Int; let rows: Int; let interval: Double }
    private var board: (id: String, sb: Storyboard, sheets: [Int: CGImage]) = ("", Storyboard(urls: [], w: 0, h: 0, count: 0, cols: 0, rows: 0, interval: 0), [:])
    private var storyboardTask: URLSessionDataTask?
    private var requestedSheet: Int?
    private var storyboardPosition: Double = 0

    private func cancelStoryboardRequest() {
        storyboardTask?.cancel()
        storyboardTask = nil
        requestedSheet = nil
    }

    func setStoryboard(_ id: String, _ sb: Storyboard) {
        guard board.id != id else { return }
        cancelStoryboardRequest()
        board = (id, sb, [:])
    }
    private func storyboardFrame(at t: Double) -> UIImage? {
        let sb = board.sb
        guard board.id == info?.id, duration > 0, sb.count > 0 else { return nil }
        let i = max(0, min(sb.count - 1, sb.interval > 0 ? Int(t * 1000 / sb.interval) : Int(t / duration * Double(sb.count))))
        let per = sb.cols * sb.rows, k = i % per
        let index = i / per
        guard let sheet = board.sheets[index] else {
            if storyboardTask == nil, requestedSheet != index, sb.urls.indices.contains(index) {
                cancelStoryboardRequest()
                requestedSheet = index
                let id = board.id, generation = info?.generation
                let task = URLSession.shared.dataTask(with: sb.urls[index]) { [weak self] data, _, error in
                    guard (error as? URLError)?.code != .cancelled else { return }
                    let image = data.flatMap { UIImage(data: $0)?.cgImage }
                    DispatchQueue.main.async {
                        guard let self, self.info?.generation == generation, self.board.id == id,
                              self.requestedSheet == index else { return }
                        self.storyboardTask = nil
                        self.board.sheets[index] = image
                        if self.scrubbing, let frame = self.storyboardFrame(at: self.storyboardPosition) {
                            self.view.showPreview(frame)
                        }
                    }
                }
                storyboardTask = task
                task.resume()
            }
            return nil
        }
        // the sheet's real size decides each frame's (YouTube scales some sheets)
        let fw = CGFloat(sheet.width) / CGFloat(sb.cols), fh = CGFloat(sheet.height) / CGFloat(sb.rows)
        guard let frame = sheet.cropping(to: CGRect(x: CGFloat(k % sb.cols) * fw, y: CGFloat(k / sb.cols) * fh, width: fw, height: fh).integral) else { return nil }
        return UIImage(cgImage: frame)
    }
    private func chase() {
        guard scrubbing, let t = chaseTarget else { chasing = false; return }
        chasing = true; chaseTarget = nil
        let near = CMTime(seconds: 0.4, preferredTimescale: 600)
        av.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: near, toleranceAfter: near) { [weak self] _ in
            DispatchQueue.main.async { self?.chase() }
        }
    }

    // "More videos" (full screen): the lists from the page.
    func showMore(_ sections: [MoreVideosView.Section]) { view.showMore(sections) }

    // 2.41: the video autoplay goes to next, ready to start without the page (Web/video.js prepareAutoNext)
    private var nextUp: (forId: String, info: Info, url: URL, start: Double, live: Bool)?
    func setNextUp(forId: String, info: Info, url: URL, start: Double, live: Bool) {
        guard active, self.info?.id == forId else { return }
        nextUp = (forId, info, url, start, live)
    }
    // Autoplay (the page's setting; it tells us with each video and when it changes).
    var autoplay = true { didSet { view.setAutoplay(autoplay) } }

    private func share() {
        guard let info, let url = URL(string: "https://www.youtube.com/watch?v=\(info.id)") else { return }
        let a = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        a.popoverPresentationController?.sourceView = view
        presentOnTop(a)
    }

    // MARK: - Menus, laid out like YouTube's: a dark card that rises from the bottom, rows with their value on the right

    var quality = CGSize.zero
    private static let qualities: [(String, CGSize)] = [("Auto", .zero), ("1080p", CGSize(width: 1920, height: 1080)), ("720p", CGSize(width: 1280, height: 720)), ("480p", CGSize(width: 854, height: 480)), ("360p", CGSize(width: 640, height: 360))]
    private var qualityName: String { Self.qualities.first { $0.1 == quality }?.0 ?? "Auto" }

    // The gear (and "More" under the video): Quality, Playback speed, Captions, Autoplay, Picture in picture.
    private func settings() {
        // 2.23: like the reference (an icon per row, the value on the right) but with short labels and no extra lines.
        var rows: [PlayerMenu.Row] = [
            PlayerMenu.Row(title: "Quality", value: qualityValue, submenu: true, icon: "slider.horizontal.3") { [weak self] in self?.qualityMenu() },
            PlayerMenu.Row(title: "Speed", value: speedName, submenu: true, icon: "speedometer") { [weak self] in self?.speedMenu() },
        ]
        if !captionOptions.isEmpty || !ytCaptions.tracks.isEmpty {
            rows.append(PlayerMenu.Row(title: "Captions", value: captionName, submenu: true, icon: "captions.bubble") { [weak self] in self?.captionMenu() })
        }
        if audioOptions.count > 1 {
            rows.append(PlayerMenu.Row(title: "Audio", value: audioName(audioChoice), submenu: true, icon: "waveform") { [weak self] in self?.audioMenu() })
        }
        rows.append(PlayerMenu.Row(title: "Autoplay", value: autoplay ? "On" : "Off", icon: "play.circle") { [weak self] in
            guard let self else { return }
            self.autoplay = !self.autoplay
            self.report("autoplay", extra: ["on": self.autoplay])
        })
        // (No "Picture in picture" row: PiP starts by itself when you leave the app, and ends when you come back.)
        rows.append(PlayerMenu.Row(title: "Lock screen", icon: "lock") { [weak self] in self?.view.setLocked(true) })
        menu(rows)
    }

    // Speed: the value, a slider with − and +, and the usual speeds as chips.
    private func speedMenu() {
        menu([], header: SpeedControl(speed) { [weak self] s in self?.setSpeed(s) }, title: "Speed")
    }

    // 2.23: every sheet goes through here. Like the reference, the controls fade away while a sheet is open, so only
    // the video shows above it (dimmed), and the sheet can carry a small title.
    private func menu(_ rows: [PlayerMenu.Row], header: UIView? = nil, title: String? = nil) {
        view.showControls(false)
        PlayerMenu.present(rows: rows, header: header, title: title)
    }

    private var speedName: String { speed == 1 ? "Normal" : String(format: "%g×", speed) }

    // "Auto (720p)": what Auto is playing right now, in brackets, as in the reference.
    private var qualityValue: String {
        guard quality == .zero else { return qualityName }
        let h = Int(av.currentItem?.presentationSize.height ?? 0)
        return h > 0 ? "Auto (\(h)p)" : "Auto"
    }

    // "English (US) original" → "English (US)"; the tracks' long names stay short here.
    private func audioName(_ o: AVMediaSelectionOption?) -> String {
        guard let o else { return "Original" }
        let n = o.displayName.replacingOccurrences(of: " - original", with: "", options: .caseInsensitive)
        return o.displayName.lowercased().contains("original") ? "\(n) · original" : n
    }

    private func setSpeed(_ s: Float) {
        speed = s
        av.defaultRate = s
        if playing { av.rate = s }
    }

    private func qualityMenu() {
        menu(Self.qualities.map { name, size in
            PlayerMenu.Row(title: size == .zero ? qualityValue : name, checked: size == quality) { [weak self] in
                self?.quality = size
                self?.av.currentItem?.preferredMaximumResolution = size
            }
        }, title: "Quality")
    }

    // Captions: the video's own subtitle tracks (in the HLS stream); Off is first.
    private var captionOptions: [AVMediaSelectionOption] = []
    private var captionChoice: AVMediaSelectionOption?
    private var captionName: String {
        if let t = ccTrack {
            if let code = ccTranslate { return "\(ytCaptions.langs.first { $0.code == code }?.name ?? code) (auto-translated)" }
            return t.name
        }
        return captionChoice?.displayName ?? "Off"
    }

    private func loadCaptionOptions(_ item: AVPlayerItem) {
        captionOptions = []; captionChoice = nil
        audioOptions = []; audioChoice = nil
        // Audio track: the video's languages (original and dubbed), when it has more than one
        item.asset.loadMediaSelectionGroup(for: .audible) { [weak self] group, _ in
            DispatchQueue.main.async {
                guard let self, self.av.currentItem === item, let group else { return }
                self.audioOptions = group.options
                // Always the original language: YouTube names its tracks "English - original", "Deutsch - dubbed" … and
                // marks none as default, so iOS would pick a dub matching the phone's language. (Audio track still switches.)
                // Switching tracks after playback started left the video silent for ~5 s (iOS drops the old audio and
                // waits for the new track to buffer; a skip fixed it). So: only switch when it differs, and then seek to
                // the same spot so the new track's audio starts at once.
                if let original = group.options.first(where: { $0.displayName.lowercased().contains("original") }),
                   item.currentMediaSelection.selectedMediaOption(in: group) != original {
                    item.select(original, in: group)
                    if item.status == .readyToPlay, !self.startWhenReady, !self.seeking {
                        self.av.seek(to: self.av.currentTime(), toleranceBefore: .zero, toleranceAfter: .zero)
                    }
                }
                self.audioChoice = item.currentMediaSelection.selectedMediaOption(in: group)
            }
        }
        item.asset.loadMediaSelectionGroup(for: .legible) { [weak self] group, _ in
            DispatchQueue.main.async {
                guard let self, self.av.currentItem === item else { return }
                self.captionOptions = group?.options ?? []
                self.captionChoice = nil
                self.refreshCC()
            }
        }
    }

    // MARK: - Captions from YouTube (2.38)
    // YouTube's stream carries no subtitles, so the old menu only ever offered "Off". The page now passes the video's caption
    // tracks (the same player answer); a track is fetched (json3) only when it's turned on, and drawn over the video.
    struct CaptionTrack { let url: URL; let lang: String; let name: String; let asr: Bool; let translatable: Bool }
    struct CaptionLang { let code: String; let name: String }
    private struct Cue { let start: Double; let end: Double; let text: String }
    private var ytCaptions: (id: String, tracks: [CaptionTrack], langs: [CaptionLang]) = ("", [], [])
    private var ccTrack: CaptionTrack?, ccTranslate: String?
    private var cues: [Cue] = [], shownCaption = "", cueLoad = 0
    private static let ccKey = "signal.captionsOn"   // on or off carries over to the next video, like YouTube
    private var captionsWanted: Bool {
        get { UserDefaults.standard.bool(forKey: Self.ccKey) }
        set { UserDefaults.standard.set(newValue, forKey: Self.ccKey) }
    }

    func setCaptions(_ id: String, _ tracks: [CaptionTrack], _ langs: [CaptionLang]) {
        guard ytCaptions.id != id else { return }
        ytCaptions = (id, tracks, langs)
        if info?.id == id, captionsWanted, ccTrack == nil, let t = defaultTrack() { useTrack(t, translate: nil, announce: false) }
        refreshCC()
    }

    // The phone's language first (a real track before an automatic one), then any real track, then the first.
    private func defaultTrack() -> CaptionTrack? {
        let t = ytCaptions.tracks
        let mine = Locale.preferredLanguages.map { String($0.prefix(2)).lowercased() }
        for code in mine {
            if let x = t.first(where: { !$0.asr && $0.lang.lowercased().hasPrefix(code) }) { return x }
            if let x = t.first(where: { $0.asr && $0.lang.lowercased().hasPrefix(code) }) { return x }
        }
        return t.first { !$0.asr } ?? t.first
    }

    private func refreshCC() {
        view.setCC(on: ccTrack != nil || captionChoice != nil, available: !ytCaptions.tracks.isEmpty || !captionOptions.isEmpty)
    }

    // The CC button, like YouTube's: one tap turns captions on (the usual track) or off.
    private func toggleCaptions() {
        if ccTrack != nil || captionChoice != nil {
            captionsOff(remember: true)
            view.note("Captions off")
        } else if let t = defaultTrack() {
            useTrack(t, translate: nil, announce: true)
        } else if let option = captionOptions.first, let item = av.currentItem, let group = legibleGroup(item) {
            item.select(option, in: group); captionChoice = option; captionsWanted = true; refreshCC()
            view.note(option.displayName)
        } else {
            view.note("No captions for this video")
        }
    }

    private func captionsOff(remember: Bool) {
        ccTrack = nil; ccTranslate = nil; cues = []; cueLoad += 1
        if let item = av.currentItem, captionChoice != nil, let group = legibleGroup(item) { item.select(nil, in: group) }
        captionChoice = nil
        if remember { captionsWanted = false }
        shownCaption = ""; view.setCaption(nil)
        refreshCC()
    }

    private func useTrack(_ t: CaptionTrack, translate: String?, announce: Bool) {
        if let item = av.currentItem, captionChoice != nil, let group = legibleGroup(item) { item.select(nil, in: group); captionChoice = nil }
        ccTrack = t; ccTranslate = translate; cues = []; captionsWanted = true
        shownCaption = ""; view.setCaption(nil)
        refreshCC()
        if announce { view.note(captionName) }
        cueLoad += 1
        let load = cueLoad, id = info?.id
        var text = t.url.absoluteString + "&fmt=json3"
        if let translate { text += "&tlang=\(translate)" }
        guard let url = URL(string: text) else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, response, _ in
            let ok = ((response as? HTTPURLResponse)?.statusCode ?? 0) == 200
            let parsed = ok ? Self.parseCues(data) : []
            DispatchQueue.main.async {
                guard let self, self.cueLoad == load, self.info?.id == id else { return }
                self.cues = parsed
                if parsed.isEmpty { self.view.note("Captions didn't load"); self.captionsOff(remember: false) }
                else { self.tickCaptions(self.av.currentTime().seconds) }
            }
        }.resume()
    }

    // YouTube's json3: events with a start, a length and pieces of text (automatic captions add line breaks as events of
    // their own, which are skipped).
    private static func parseCues(_ data: Data?) -> [Cue] {
        guard let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let events = json["events"] as? [[String: Any]] else { return [] }
        var out: [Cue] = []
        for e in events {
            guard let segs = e["segs"] as? [[String: Any]] else { continue }
            let text = segs.compactMap { $0["utf8"] as? String }.joined()
            let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !clean.isEmpty else { continue }
            let start = ((e["tStartMs"] as? NSNumber)?.doubleValue ?? 0) / 1000
            let length = ((e["dDurationMs"] as? NSNumber)?.doubleValue ?? 0) / 1000
            out.append(Cue(start: start, end: start + max(0.3, length), text: clean))
        }
        return out.sorted { $0.start < $1.start }
    }

    // What's on screen now: the cues covering this moment, at most the last two lines' worth, like YouTube's.
    private func tickCaptions(_ t: Double) {
        guard !cues.isEmpty, t.isFinite else { return }
        let now = cues.filter { $0.start <= t && t < $0.end }.suffix(2).map(\.text)
        let lines = now.joined(separator: "\n").components(separatedBy: "\n").suffix(3).joined(separator: "\n")
        guard lines != shownCaption else { return }
        shownCaption = lines
        view.setCaption(lines.isEmpty ? nil : lines)
    }

    // 2.38, like YouTube's: Turn off captions, the tracks (a tick on the one showing), Auto-translate.
    private func captionMenu() {
        let off = ccTrack == nil && captionChoice == nil
        var rows = [PlayerMenu.Row(title: "Turn off captions", checked: off) { [weak self] in self?.captionsOff(remember: true) }]
        for t in ytCaptions.tracks {
            rows.append(PlayerMenu.Row(title: t.name, checked: ccTrack?.url == t.url && ccTranslate == nil) { [weak self] in
                self?.useTrack(t, translate: nil, announce: false)
            })
        }
        for option in captionOptions {
            rows.append(PlayerMenu.Row(title: option.displayName, checked: captionChoice == option) { [weak self] in
                guard let self, let item = self.av.currentItem, let group = self.legibleGroup(item) else { return }
                self.captionsOff(remember: false)
                item.select(option, in: group); self.captionChoice = option; self.captionsWanted = true; self.refreshCC()
            })
        }
        if !ytCaptions.langs.isEmpty, ytCaptions.tracks.contains(where: { $0.translatable }) {
            let value = ccTranslate.flatMap { code in ytCaptions.langs.first { $0.code == code }?.name }
            rows.append(PlayerMenu.Row(title: "Auto-translate", value: value, submenu: true) { [weak self] in self?.translateMenu() })
        }
        menu(rows, title: "Captions")
    }

    // Auto-translate: YouTube translates the track that's on (or the usual one) into the language you pick.
    private func translateMenu() {
        let base = (ccTrack?.translatable == true ? ccTrack : nil) ?? ytCaptions.tracks.first { $0.translatable && !$0.asr } ?? ytCaptions.tracks.first { $0.translatable }
        guard let base else { return }
        menu(ytCaptions.langs.map { l in
            PlayerMenu.Row(title: l.name, checked: ccTranslate == l.code) { [weak self] in self?.useTrack(base, translate: l.code, announce: false) }
        }, title: "Auto-translate")
    }

    private var audioOptions: [AVMediaSelectionOption] = []
    private var audioChoice: AVMediaSelectionOption?
    private func audioMenu() {
        menu(audioOptions.map { option in
            PlayerMenu.Row(title: audioName(option), checked: audioChoice == option) { [weak self] in
                guard let self, let item = self.av.currentItem, let group = item.asset.mediaSelectionGroup(forMediaCharacteristic: .audible) else { return }
                item.select(option, in: group); self.audioChoice = option
            }
        }, title: "Audio")
    }

    private func legibleGroup(_ item: AVPlayerItem) -> AVMediaSelectionGroup? {
        item.asset.mediaSelectionGroup(forMediaCharacteristic: .legible)
    }

    // MARK: - Picture in picture

    func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self, UIApplication.shared.applicationState == .active, c.isPictureInPictureActive else { return }
            self.returning = true
            c.stopPictureInPicture()
        }
    }

    func pictureInPictureControllerWillStartPictureInPicture(_ c: AVPictureInPictureController) {
        pipOn = true
        report("pip", extra: ["on": true])   // the page tucks the watch page away
        layout(animated: true)
    }

    // Back from the small window: it flies straight into the video's place on the page (the watch page's box, which
    // stayed put with a PiP mark, or the mini bar). Not full screen.
    func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        restoring = true
        pipOn = false
        if mode == .hidden { mode = .watch; report("expand") }   // the page had nowhere for it: open its watch page
        layout(animated: false)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { done(true) }
    }

    func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) {
        pipOn = false
        report("pip", extra: ["on": false])
        if restoring || returning { restoring = false; returning = false; layout(animated: true); return }
        // Ended while you're in the app: on its watch page the video goes back into its box and keeps playing (iOS can end
        // a PiP by itself, e.g. one that started as the video left full screen; that used to stop the player and leave a
        // black box). Elsewhere it was the small window's ✕: stop, like YouTube. (Locked, the sound carries on.)
        if UIApplication.shared.applicationState == .active, mode != .watch { close() } else { layout(animated: false) }
    }

    // PiP that couldn't start: not "on" (it stayed on and kept the video hidden from its box)
    func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        pipOn = false
        report("pip", extra: ["on": false])
        layout(animated: true)
    }

    // MARK: - Reporting to the page, lock screen

    private func report(_ event: String, message: String? = nil, extra: [String: Any] = [:]) {
        guard let info else { return }
        lastReport = Date()
        var e: [String: Any] = ["event": event, "id": info.id, "position": position, "duration": duration, "playing": playing]
        if let generation = info.generation { e["generation"] = generation }
        if let message { e["message"] = message }
        e.merge(extra) { _, new in new }
        guard let data = try? JSONSerialization.data(withJSONObject: e), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.orbitVideo && window.orbitVideo(\(json))", completionHandler: nil)
    }

    // The page shows the problem with what to do about it (Web/video.js showProblem): Try again, or Open on YouTube.
    private func mediaForbidden(_ item: AVPlayerItem) -> Bool {
        item.errorLog()?.events.last?.errorStatusCode == 403
    }

    // 3.20: a start that doesn't get going is put right by the player itself, with the address it already has (no new
    // lookup): at 6 s a ready video that never began is told to play; one going through the mobile-data handoff that
    // hasn't shown a picture starts again over the normal connection; at 11 s anything still stuck starts again once
    // from the plain address. (It used to sit until the page gave up at 12 s: "This video isn't starting", tap again.)
    private var startupToken = 0, startupRebuilt = false
    private func watchStartup() {
        startupToken += 1
        let token = startupToken
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in self?.checkStartup(token, step: 1) }
    }
    private func checkStartup(_ token: Int, step: Int) {
        guard token == startupToken, active, !startedReported, unavailable == nil, !scrubbing, !lookupPreparing,
              let item = av.currentItem, let url = currentURL, let info else { return }
        if step == 1, item.status == .readyToPlay, av.timeControlStatus == .paused {
            startWhenReady = false; pendingStart = 0
            av.rate = speed
            report("startNudge")
        } else if step == 1, mediaRoute != nil, !startupRebuilt {
            startupRebuilt = true
            report("routeFallback")
            airPlayOverride = true
            play(info, url: url, start: max(lastStart, position), live: isLive)
            airPlayOverride = false
            return
        } else if step == 2, !startupRebuilt {
            startupRebuilt = true
            report("routeFallback")
            airPlayOverride = true
            play(info, url: url, start: max(lastStart, position), live: isLive)
            airPlayOverride = false
            return
        }
        if step == 1 { DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.checkStartup(token, step: 2) } }
    }

    private func retryNormalStartup(_ item: AVPlayerItem) -> Bool {
        guard mediaRoute != nil, !startedReported, !mediaForbidden(item),
              let url = currentURL, let info else { return false }
        report("routeFallback")
        airPlayOverride = true
        play(info, url: url, start: lastStart, live: isLive)
        airPlayOverride = false
        return true
    }

    private func failed(_ item: AVPlayerItem) {
        guard active, av.currentItem === item, !failureReported else { return }
        // 3.9: an address that has expired (or a 403 after a long pause) isn't a block: the next press of play gets a fresh
        // one. If play was just pressed, ask for it now; otherwise wait quietly (nothing is fetched while the phone is locked).
        if startedReported, mode != .short, unavailable == nil, streamStale() || (mediaForbidden(item) && Date().timeIntervalSince(urlAt) > 3600) {
            lastGoodPosition = max(lastGoodPosition, position)
            needsFresh = true
            view.setBuffering(false)
            if Date().timeIntervalSince(playPressedAt) < 15 { _ = askFresh() }
            return
        }
        if !startedReported, streamStale(), askFresh() { return }
        if retryNormalStartup(item) { return }
        failureReported = true
        let denied = mediaForbidden(item)
        let message = denied ? "YouTube declined this video stream." : "This video couldn't play."
        // The AVPlayer log can contain signed URLs and response headers. Only report a boolean.
        report("error", message: message, extra: ["mediaForbidden": denied, "afterStart": startedReported])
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

    private func loadArtwork(_ url: URL?, for id: String, fallback: Bool = true) {
        // no picture sent at all: the standard thumbnail, so the box is never blank while the video loads
        guard let url = url ?? URL(string: "https://i.ytimg.com/vi/\(id)/hqdefault.jpg"), url.scheme == "https" else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, response, _ in
            // 2.44 (Nozza: "don't allow this blank loading page"): a thumbnail size a video doesn't have comes back as
            // YouTube's grey 120 x 90 "no picture" image (with a not-found status). That was the grey box behind the
            // spinner. It's refused, and the standard thumbnail (every video has one) is used instead.
            let status = (response as? HTTPURLResponse)?.statusCode ?? 200
            guard let data, status == 200, let image = UIImage(data: data), image.size.width > 120 else {
                if fallback, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil {
                    DispatchQueue.main.async { self?.loadArtwork(URL(string: "https://i.ytimg.com/vi/\(id)/hqdefault.jpg"), for: id, fallback: false) }
                }
                return
            }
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

// A button with Signal's cut corner (bottom right), on a dark see-through backing: the pills on the video.
final class CutButton: UIButton {
    var cut: CGFloat = 8
    var round = false   // Signal 2.21: a capsule (the player's pills and the Autoplay switch) instead of the cut corner
    override func layoutSubviews() {
        super.layoutSubviews()
        if round { layer.mask = nil; layer.cornerRadius = bounds.height / 2; return }
        let b = bounds, c = min(cut, b.height / 2), p = UIBezierPath()
        p.move(to: .zero); p.addLine(to: CGPoint(x: b.maxX, y: 0)); p.addLine(to: CGPoint(x: b.maxX, y: b.maxY - c))
        p.addLine(to: CGPoint(x: b.maxX - c, y: b.maxY)); p.addLine(to: CGPoint(x: 0, y: b.maxY)); p.close()
        let m = (layer.mask as? CAShapeLayer) ?? CAShapeLayer()
        m.path = p.cgPath
        layer.mask = m
    }
}

// The video and its controls, laid out like YouTube's in Signal's look (ink, bone, signal red, cut corners):
// - top: minimise (chevron); in full screen the title and channel; on the right Autoplay, AirPlay, settings
// - middle: previous, play/pause, next
// - bottom: the time in a pill, full screen; the red scrubber (on the very edge of the inline video)
// - full screen only: Like, Dislike, Comments, Save, Share, More in one bar, and "More videos"
// A tap shows/hides the controls (they hide after 3 s while playing); double-tap a side skips 10 s.
// As the mini bar: the picture on the left, title and channel, play/pause and ✕. As a Short: just the picture.
final class VideoView: UIView, UIGestureRecognizerDelegate {
    enum Style { case inline, full, mini, short }
    enum Action { case toggle, seekBy(Double), seekTo(Double), scrub(Double), hold(Bool), dragProgress(Double), previous, next, fullScreen, minimise, expand, close, settings, autoplay, share, comments, save, rate, dislike, upNext, pick(String), chapters, miniMoved(CGRect), captions, segmentSkip, segmentKeep, segmentUndo, openYouTube, goLive }

    var onAction: ((Action) -> Void)?
    var style: Style = .inline { didSet { if style != oldValue { styleChanged() } } }
    var isFull: Bool { style == .full }
    // Set by VideoPlayer in iPhone full screen: the quarter turn it's drawn at, and its margins in its own (turned) terms
    var baseRotation: CGFloat = 0
    var fullInsets: UIEdgeInsets? { didSet { if fullInsets != oldValue { setNeedsLayout() } } }
    override var safeAreaInsets: UIEdgeInsets { fullInsets ?? super.safeAreaInsets }

    // The bar sits on the inline video's very bottom edge and the page's title starts right under it, so a finger a little
    // low used to open the description. The bar also takes touches this far below the video (more on iPad).
    private var barReach: CGFloat { traitCollection.horizontalSizeClass == .regular ? 22 : 14 }
    private func belowBar(_ p: CGPoint) -> Bool {
        style == .inline && !scrubber.isHidden && scrubber.isUserInteractionEnabled && scrubber.alpha > 0.01
            && p.x >= 0 && p.x <= bounds.width && p.y >= bounds.height && p.y < bounds.height + barReach
    }
    override func point(inside p: CGPoint, with e: UIEvent?) -> Bool { super.point(inside: p, with: e) || belowBar(p) }
    override func hitTest(_ p: CGPoint, with e: UIEvent?) -> UIView? { belowBar(p) ? scrubber : super.hitTest(p, with: e) }

    // the accent (app.config.js): Signal 2.0's yellow, Orbit's red
    #if SIGNAL
    static let red = UIColor(red: 1, green: 1, blue: 0, alpha: 1)   // 2.34: Dark Aerospace brand yellow (#ffff00)
    #else
    static let red = UIColor(red: 1, green: 0.2, blue: 0.133, alpha: 1)
    #endif
    static let bone = UIColor(red: 0.925, green: 0.902, blue: 0.839, alpha: 1)  // Signal bone (the text colour)
    #if SIGNAL
    static func display(_ size: CGFloat) -> UIFont { .systemFont(ofSize: size, weight: .bold) }   // 2.3: the system font, like the page
    #else
    static func display(_ size: CGFloat) -> UIFont { UIFont(name: "AvenirNextCondensed-Bold", size: size) ?? .systemFont(ofSize: size, weight: .heavy) }
    #endif

    let surface = PlayerSurface()
    private let poster = UIImageView()
    private let chrome = UIView()               // everything that hides with a tap
    private let shade = CAGradientLayer()       // darker at the top and bottom, like YouTube, so the controls read
    private let minimise = VideoView.icon("chevron.down", 20)
    private let titleLabel = UILabel(), channelLabel = UILabel()
    private let autoplay = CutButton(type: .system)
    private let route = AVRoutePickerView()
    private let gear = VideoView.icon("gearshape.fill", 18)
    private let cc = VideoView.icon("captions.bubble", 18)   // 2.21: subtitles, beside the gear
    private let knob = UIImageView()                         // 2.21: the Autoplay switch's knob (play on, pause off)
    private let prev = VideoView.icon("backward.end.fill", 20), playPause = VideoView.icon("pause.fill", 30), nextButton = VideoView.icon("forward.end.fill", 20)
    private let timePill = CutButton(type: .custom)
    private let chapterPill = CutButton(type: .system)   // the chapter you're in, like YouTube's "Introduction ›"
    private var chapters: [(String, Double)] = []
    private let unlock = CutButton(type: .system)        // Lock screen: the only thing a touch can do
    private let lockCatcher = UIView()                    // 2.23: locked, a touch anywhere brings the unlock pill back
    private var lockTimer: Timer?
    private var unlockReady = false
    private(set) var locked = false
    private let fullButton = VideoView.icon("arrow.up.left.and.arrow.down.right", 17)
    private let scrubber = Scrubber()
    private let actions = UIView()              // full screen: Like … More
    private let actionButtons: [(UIButton, Action)] = ([("hand.thumbsup", .rate), ("hand.thumbsdown", .dislike), ("text.bubble", .comments), ("bookmark", .save), ("arrowshape.turn.up.right", .share), ("ellipsis", .settings)] as [(String, Action)]).map { (VideoView.icon($0.0, 19), $0.1) }
    private let moreVideos = CutButton(type: .system)
    private let moreArt = UIImageView()   // the next video's picture in "More videos" (2.22)
    func setMoreArt(_ url: URL?) { moreArt.image = nil; ImageLoader.load(url, into: moreArt) }
    private let line = UIView(), lineFill = UIView()   // the mini bar's thin progress line
    private let pipNote = UIStackView()                // in picture in picture: the mark left in the video's box
    private let preview = UIImageView()                // while scrubbing: YouTube's storyboard frame, over the whole video
    private var lastDuration: Double = 0
    // 2.31: live (the time pill says LIVE, or how far behind it you are; a tap on it goes back to live)
    private var live = false, behind: Double = 0
    func setLive(_ on: Bool) { live = on; behind = 0; timePill.isUserInteractionEnabled = on; setNeedsLayout() }
    private func liveTitle(_ behind: Double) -> NSAttributedString {
        let atLive = behind < 8
        let t = NSMutableAttributedString()
        let f = UIFont.monospacedDigitSystemFont(ofSize: 12.5, weight: .bold)
        if !atLive { t.append(NSAttributedString(string: "-\(Self.clock(behind))   ", attributes: [.font: f, .foregroundColor: UIColor.white])) }
        t.append(NSAttributedString(string: "● ", attributes: [.font: UIFont.systemFont(ofSize: 10, weight: .bold), .foregroundColor: atLive ? VideoView.red : UIColor.white.withAlphaComponent(0.6)]))
        t.append(NSAttributedString(string: "LIVE", attributes: [.font: f, .foregroundColor: atLive ? UIColor.white : UIColor.white.withAlphaComponent(0.75)]))
        return t
    }
    private let speedBadge = UILabel()                 // "2×" while you hold the video
    private lazy var holdPress = UILongPressGestureRecognizer(target: self, action: #selector(held(_:)))
    private var skipTotal: Double = 0, skipDir: Double = 0, skipAt = Date.distantPast   // double-tap skips in a row add up
    private var lastDragP: Double = 0, dragCommitted = false
    // Signal's mini player is a video card (about 16:9); Orbit's is a wide bar with the title.
    private var miniCard: Bool { style == .mini && bounds.height > 0 && bounds.width / bounds.height < 2.6 }
    #if SIGNAL
    private var pendingBuffer: DispatchWorkItem?
    #else
    private let spinner = UIActivityIndicatorView(style: .large)
    #endif
    private var buffering = false
    private let skipLabel = UILabel()
    // Sponsor segments (2.22): the countdown before one, and the skip after it (VideoPlayer.skipSegment)
    private let sponsorPill = UIView(), sponsorText = UILabel(), sponsorFill = UIView()
    private let sponsorKeep = VideoView.icon("xmark", 12)
    private var sponsorShown: Int?
    private var holding = false   // 3.0: a 2× hold is on (was read from the badge's alpha)
    #if SIGNAL
    // 3.0: the player's animations over the video (Orbit/PlayerFX.swift), and the state the glyphs follow
    private let fx = PlayerFXView()
    private var ccOn = false, ccAvailable = true, atEnd = false
    private var fxHidden: [ObjectIdentifier: Int] = [:]          // glyphs stepping aside while their copy animates
    var onLoaderDrawn: (() -> Void)?
    private var bufferShown = false, bufferWeb = false, bufferHandoff = 0
    private var speedWeb = false
    private var drawnGlyphs = ""
    private var sponsorEndWork: DispatchWorkItem?
    private var segmentClear = 0
    #endif
    private var skipCount: Timer?
    private let miniTitle = UILabel(), miniChannel = UILabel()
    private let miniPlay = VideoView.icon("pause.fill", 20), miniClose = VideoView.icon("xmark", 18)
    private var hideTimer: Timer?
    private let more = MoreVideosView()
    // 2.38: pulling up in full screen opens "More videos" under your finger (the lists are asked for as the pull starts)
    private var morePulling = false, moreAwaiting = false, moreDeclined = false
    private lazy var dragPan = UIPanGestureRecognizer(target: self, action: #selector(drag(_:)))
    private lazy var pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched(_:)))
    // 2.24: pinch to zoom the video (watch page and full screen), like the reference: a "1.8×" readout while pinching,
    // "Zoomed to fill" when it snaps to fill the screen, "Original" when it goes back. One finger moves it while zoomed.
    private lazy var zoomPinch = UIPinchGestureRecognizer(target: self, action: #selector(zoomPinched(_:)))
    private lazy var zoomPan = UIPanGestureRecognizer(target: self, action: #selector(zoomPanned(_:)))
    private var zoom: CGFloat = 1, zoomShift = CGPoint.zero, zoomStart: CGFloat = 1, shiftStart = CGPoint.zero
    // 2.38, like YouTube's: the picture grows from between your fingers (the spot under them stays under them) and moving
    // the fingers while pinching moves it; past an edge it gives a little and springs back; a flick keeps it gliding.
    private var zoomAnchor = CGPoint.zero   // the picture's point under the fingers when the pinch began, in unzoomed terms
    private let zoomBadge = UILabel()
    // 2.38: captions over the video (VideoPlayer feeds the lines) and YouTube's boxed CC icon, filled while they're on
    private let captionLabel = UILabel()
    private var captionText: String?
    // 2.25: why this video can't play, in the box (VideoPlayer.showUnavailable)
    private let unavailableBox = UIStackView(), unavailableText = UILabel(), unavailableDim = UIView()
    private let unavailableOpen = CutButton(type: .system)
    private var unavailableOn = false
    private var zoomBadgeTimer: Timer?
    private var zoomed: Bool { zoom > 1.001 }

    // How far it must zoom to fill the view (full screen: the black bars go); 1 when the video already fills it.
    private var fillZoom: CGFloat {
        let vr = surface.playerLayer.videoRect, b = bounds
        guard vr.width > 1, vr.height > 1 else { return 1 }
        return max(b.width / vr.width, b.height / vr.height)
    }

    // Past the edge: it follows a third as far, so the edge is felt but nothing jumps.
    private func rubberShift(_ p: CGPoint) -> CGPoint {
        let c = clampShift(p)
        return CGPoint(x: c.x + (p.x - c.x) * 0.3, y: c.y + (p.y - c.y) * 0.3)
    }

    private func clampShift(_ p: CGPoint) -> CGPoint {
        let vr = surface.playerLayer.videoRect, b = bounds
        let w = (vr.width > 1 ? vr.width : b.width) * zoom, h = (vr.height > 1 ? vr.height : b.height) * zoom
        let mx = max(0, (w - b.width) / 2), my = max(0, (h - b.height) / 2)
        return CGPoint(x: min(mx, max(-mx, p.x)), y: min(my, max(-my, p.y)))
    }

    private func applyZoom() {
        let t = CGAffineTransform(translationX: zoomShift.x, y: zoomShift.y).scaledBy(x: zoom, y: zoom)
        surface.transform = t; poster.transform = t   // (the scrub preview stays whole)
        clipsToBounds = style != .inline || zoomed
        zoomPan.isEnabled = zoomed
    }

    func resetZoom(animated: Bool = false) {
        zoom = 1; zoomShift = .zero
        if animated { UIView.animate(withDuration: 0.25) { self.applyZoom() } } else { applyZoom() }
    }

    private func showZoomBadge(_ text: String, hideAfter: TimeInterval?) {
        zoomBadgeTimer?.invalidate()
        zoomBadge.text = text
        setNeedsLayout()
        if zoomBadge.alpha < 1 { UIView.animate(withDuration: 0.15) { self.zoomBadge.alpha = 1 } }
        if let hideAfter {
            zoomBadgeTimer = Timer.scheduledTimer(withTimeInterval: hideAfter, repeats: false) { [weak self] _ in
                UIView.animate(withDuration: 0.3) { self?.zoomBadge.alpha = 0 }
            }
        }
    }

    @objc private func zoomPinched(_ g: UIPinchGestureRecognizer) {
        guard style == .inline || style == .full else { return }
        switch g.state {
        case .began:
            zoomStart = zoom; shiftStart = zoomShift
            let f = g.location(in: self), c = surface.center
            zoomAnchor = CGPoint(x: (f.x - c.x - zoomShift.x) / max(zoom, 0.01), y: (f.y - c.y - zoomShift.y) / max(zoom, 0.01))
            showControls(false)
        case .changed:
            // a little under 1 or over 6 while pinching (it resists more the further you go), then it springs back
            let raw = zoomStart * g.scale
            zoom = raw < 1 ? max(0.8, 1 - (1 - raw) * 0.5) : raw > 6 ? 6 + (raw - 6) * 0.25 : raw
            guard g.numberOfTouches >= 2 else { applyZoom(); return }   // a finger lifted: hold still until the pinch ends
            let f = g.location(in: self), c = surface.center
            let wanted = CGPoint(x: f.x - c.x - zoomAnchor.x * zoom, y: f.y - c.y - zoomAnchor.y * zoom)
            zoomShift = zoom > 1 ? rubberShift(wanted) : .zero
            applyZoom()
            showZoomBadge(String(format: "%.1f×", max(1, zoom)), hideAfter: nil)
        case .ended, .cancelled, .failed:
            let fill = fillZoom
            var note: String?
            zoom = min(6, zoom)
            if zoom < 1.08 {
                if zoomStart > 1.001 || zoom < 1 { note = "Original" }
                zoom = 1; zoomShift = .zero
                if note != nil { PlayerFeel.play("soft") }
            } else if fill > 1.02, abs(zoom - fill) < fill * 0.12 {
                zoom = fill; zoomShift = .zero; note = "Zoomed to fill"; PlayerFeel.play("rigid")
            }
            zoomShift = clampShift(zoomShift)
            UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.88, initialSpringVelocity: 0.2, options: [.allowUserInteraction]) { self.applyZoom() }
            showZoomBadge(note ?? String(format: "%.1f×", zoom), hideAfter: 0.9)
        default: break
        }
    }

    @objc private func zoomPanned(_ g: UIPanGestureRecognizer) {
        guard zoomed else { return }
        let t = g.translation(in: self)
        let pinching = zoomPinch.state == .began || zoomPinch.state == .changed
        switch g.state {
        case .began: shiftStart = zoomShift
        case .changed:
            // while pinching, the pinch moves it (from the fingers); this pan picks up from there afterwards without a jump
            if pinching { shiftStart = CGPoint(x: zoomShift.x - t.x, y: zoomShift.y - t.y); return }
            zoomShift = rubberShift(CGPoint(x: shiftStart.x + t.x, y: shiftStart.y + t.y))
            applyZoom()
        case .ended, .cancelled:
            guard !pinching else { return }
            // a flick glides on and eases to a stop, inside the edges
            let v = g.velocity(in: self)
            zoomShift = clampShift(CGPoint(x: zoomShift.x + v.x * 0.18, y: zoomShift.y + v.y * 0.18))
            UIView.animate(withDuration: 0.45, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: 0, options: [.allowUserInteraction, .beginFromCurrentState]) { self.applyZoom() }
        default: break
        }
    }
    // Signal's mini player: two fingers make it bigger or smaller, like picture in picture
    @objc private func pinched(_ g: UIPinchGestureRecognizer) {
        guard style == .mini, miniCard else { return }
        switch g.state {
        case .changed: transform = CGAffineTransform(scaleX: g.scale, y: g.scale)
        case .ended, .cancelled: onAction?(.miniMoved(frame))   // VideoPlayer keeps the size within bounds and snaps it to a corner
        default: break
        }
    }
    var miniTarget: (() -> CGRect)?   // where the mini player sits (VideoPlayer)
    var dragging: Bool { dragPan.state == .began || dragPan.state == .changed }
    var miniFling: CGPoint = .zero   // the finger's speed as the mini player was let go (2.43)
    private var dragStart: CGRect = .zero
    private var shown = true, playing = true, progress: Double = 0, autoplayOn = true

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        clipsToBounds = true
        surface.playerLayer.videoGravity = .resizeAspect
        poster.contentMode = .scaleAspectFit
        addSubview(poster); addSubview(surface)
        preview.contentMode = .scaleAspectFit; preview.backgroundColor = .black; preview.isHidden = true
        addSubview(preview)
        shade.colors = [UIColor.black.withAlphaComponent(0.6).cgColor, UIColor.black.withAlphaComponent(0.25).cgColor, UIColor.black.withAlphaComponent(0.25).cgColor, UIColor.black.withAlphaComponent(0.7).cgColor]
        shade.locations = [0, 0.3, 0.6, 1]
        chrome.layer.addSublayer(shade)

        // 2.22, the reference's full screen: the title in white at the top left, the channel under it
        titleLabel.textColor = .white; titleLabel.font = .systemFont(ofSize: 17, weight: .semibold); titleLabel.lineBreakMode = .byTruncatingTail
        channelLabel.textColor = UIColor.white.withAlphaComponent(0.72); channelLabel.font = .systemFont(ofSize: 13, weight: .regular)
        // Autoplay: a switch (a capsule with a round knob that carries play when on, pause when off), like YouTube's
        autoplay.backgroundColor = UIColor.white.withAlphaComponent(0.3); autoplay.round = true
        knob.backgroundColor = .white; knob.tintColor = .black; knob.contentMode = .center; knob.isUserInteractionEnabled = false
        knob.clipsToBounds = true
        autoplay.addSubview(knob)
        fullButton.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        route.tintColor = .white; route.activeTintColor = Self.red; route.prioritizesVideoDevices = true
        for b in [prev, playPause, nextButton] { b.backgroundColor = UIColor.black.withAlphaComponent(0.45) }
        #if SIGNAL
        // 3.0 (approved player icons): plain white glyphs, no discs or chips, a 1 pt dark shadow; Autoplay is a 24 pt
        // play-in-a-loop glyph in a 44 pt target instead of the switch
        fullButton.backgroundColor = .clear; autoplay.backgroundColor = .clear; knob.isHidden = true
        for b in [prev, playPause, nextButton] { b.backgroundColor = .clear }
        for v in [minimise, gear, cc, prev, playPause, nextButton, fullButton, autoplay, route] as [UIView] { PlayerGlyph.shadow(v) }
        autoplay.setImage(PlayerGlyph.autoplay(24, on: true), for: .normal)
        fullButton.setImage(PlayerGlyph.fullScreen(24, leave: false), for: .normal)
        #endif
        timePill.backgroundColor = UIColor.black.withAlphaComponent(0.55); timePill.isUserInteractionEnabled = false
        timePill.addAction(UIAction { [weak self] _ in guard let self, self.live else { return }; self.onAction?(.goLive); self.keepShowing() }, for: .touchUpInside)
        timePill.titleLabel?.font = .monospacedDigitSystemFont(ofSize: 12.5, weight: .bold); timePill.setTitleColor(.white, for: .normal)
        timePill.contentEdgeInsets = UIEdgeInsets(top: 0, left: 12, bottom: 0, right: 12); timePill.round = true
        actions.backgroundColor = UIColor.black.withAlphaComponent(0.55)
        for (b, _) in actionButtons { actions.addSubview(b) }
        // 2.22: "More videos" is a capsule with the next video's picture at its right end, like the reference
        moreVideos.backgroundColor = UIColor.black.withAlphaComponent(0.55); moreVideos.tintColor = .white; moreVideos.round = true
        moreVideos.setTitle("More videos", for: .normal); moreVideos.titleLabel?.font = .systemFont(ofSize: 15, weight: .medium)
        moreVideos.setTitleColor(.white, for: .normal)
        moreVideos.contentHorizontalAlignment = .left; moreVideos.contentEdgeInsets = UIEdgeInsets(top: 0, left: 18, bottom: 0, right: 0)
        moreArt.contentMode = .scaleAspectFill; moreArt.clipsToBounds = true; moreArt.layer.cornerRadius = 7
        moreArt.backgroundColor = UIColor.white.withAlphaComponent(0.15); moreArt.isUserInteractionEnabled = false
        moreArt.layer.borderColor = UIColor.white.withAlphaComponent(0.85).cgColor; moreArt.layer.borderWidth = 1.5
        moreVideos.addSubview(moreArt)
        actions.layer.cornerRadius = 23; actions.clipsToBounds = true
        chapterPill.backgroundColor = UIColor.black.withAlphaComponent(0.55); chapterPill.tintColor = .white; chapterPill.isHidden = true
        chapterPill.titleLabel?.font = .systemFont(ofSize: 12.5, weight: .semibold); chapterPill.titleLabel?.lineBreakMode = .byTruncatingTail
        chapterPill.contentEdgeInsets = UIEdgeInsets(top: 0, left: 12, bottom: 0, right: 12); chapterPill.round = true
        unlock.backgroundColor = UIColor.black.withAlphaComponent(0.65); unlock.tintColor = .white; unlock.isHidden = true; unlock.alpha = 0
        unlock.setTitle("  Tap to unlock", for: .normal); unlock.titleLabel?.font = .systemFont(ofSize: 14, weight: .bold)
        unlock.setImage(UIImage(systemName: "lock.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 13, weight: .bold)), for: .normal)
        unlock.contentEdgeInsets = UIEdgeInsets(top: 0, left: 14, bottom: 0, right: 14)
        for v in [minimise, titleLabel, channelLabel, autoplay, route, cc, gear, prev, playPause, nextButton, timePill, chapterPill, fullButton, actions, moreVideos] as [UIView] { chrome.addSubview(v) }
        captionLabel.numberOfLines = 0; captionLabel.textAlignment = .center; captionLabel.isHidden = true
        captionLabel.isUserInteractionEnabled = false
        addSubview(captionLabel)
        #if SIGNAL
        cc.setImage(PlayerGlyph.captions(26, on: false), for: .normal)
        #else
        cc.setImage(Self.ccImage(filled: false), for: .normal)
        #endif
        addSubview(chrome)
        // The bar sits outside the controls: on the watch page it stays as a thin line (chapter gaps and all) when they
        // hide, and you can drag it any time; full screen it hides with them.
        addSubview(scrubber)
        let pipIcon = UIImageView(image: UIImage(systemName: "pip", withConfiguration: UIImage.SymbolConfiguration(pointSize: 34, weight: .semibold)))
        pipIcon.tintColor = Self.bone.withAlphaComponent(0.55)
        let pipText = UILabel(); pipText.text = "PLAYING IN PICTURE IN PICTURE"; pipText.font = .monospacedSystemFont(ofSize: 11, weight: .bold); pipText.textColor = Self.bone.withAlphaComponent(0.5)
        pipNote.axis = .vertical; pipNote.alignment = .center; pipNote.spacing = 8; pipNote.isHidden = true
        pipNote.addArrangedSubview(pipIcon); pipNote.addArrangedSubview(pipText)
        addSubview(pipNote)
        speedBadge.text = "2×  ▸▸"; speedBadge.font = Self.display(16); speedBadge.textColor = .white; speedBadge.textAlignment = .center
        speedBadge.backgroundColor = UIColor.black.withAlphaComponent(0.55); speedBadge.alpha = 0
        Self.badgeStyle(speedBadge)
        addSubview(speedBadge)
        line.backgroundColor = UIColor.white.withAlphaComponent(0.3); lineFill.backgroundColor = Self.red
        line.addSubview(lineFill); addSubview(line)
        #if !SIGNAL
        spinner.color = .white; spinner.hidesWhenStopped = true
        addSubview(spinner)
        #endif
        skipLabel.textColor = .white; skipLabel.font = Self.display(16); skipLabel.textAlignment = .center
        skipLabel.backgroundColor = UIColor.black.withAlphaComponent(0.55); skipLabel.alpha = 0
        Self.badgeStyle(skipLabel)
        addSubview(skipLabel)
        zoomBadge.textColor = .white; zoomBadge.font = .systemFont(ofSize: 13, weight: .semibold); zoomBadge.textAlignment = .center
        zoomBadge.backgroundColor = UIColor.black.withAlphaComponent(0.55); zoomBadge.alpha = 0
        zoomBadge.layer.cornerRadius = 15; zoomBadge.clipsToBounds = true
        addSubview(zoomBadge)
        let mark = UIImageView(image: UIImage(systemName: "lock.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 20, weight: .semibold)))
        mark.tintColor = .white; mark.contentMode = .center
        // 2.31: a card in the app's style (rounded, dark glass, the app's yellow button), centred, nothing behind it
        unavailableText.textColor = .white; unavailableText.font = .systemFont(ofSize: 16, weight: .bold)
        unavailableText.numberOfLines = 3; unavailableText.textAlignment = .center
        unavailableOpen.setTitle("Open on YouTube", for: .normal); unavailableOpen.titleLabel?.font = .systemFont(ofSize: 14, weight: .bold)
        unavailableOpen.tintColor = .black; unavailableOpen.backgroundColor = UIColor(red: 1, green: 0.76, blue: 0.1, alpha: 1); unavailableOpen.round = true
        unavailableBox.backgroundColor = UIColor(white: 0.08, alpha: 0.82); unavailableBox.layer.cornerRadius = 16
        unavailableBox.layer.borderWidth = 1; unavailableBox.layer.borderColor = UIColor.white.withAlphaComponent(0.1).cgColor
        unavailableBox.isLayoutMarginsRelativeArrangement = true; unavailableBox.layoutMargins = UIEdgeInsets(top: 16, left: 18, bottom: 16, right: 18)
        unavailableOpen.contentEdgeInsets = UIEdgeInsets(top: 8, left: 16, bottom: 8, right: 16)
        unavailableOpen.addAction(UIAction { [weak self] _ in self?.onAction?(.openYouTube) }, for: .touchUpInside)
        for v in [mark, unavailableText, unavailableOpen] as [UIView] { unavailableBox.addArrangedSubview(v) }
        unavailableBox.axis = .vertical; unavailableBox.alignment = .center; unavailableBox.spacing = 10
        unavailableBox.isHidden = true
        unavailableDim.backgroundColor = UIColor.black.withAlphaComponent(0.55); unavailableDim.isHidden = true; unavailableDim.isUserInteractionEnabled = false
        insertSubview(unavailableDim, belowSubview: chrome)
        addSubview(unavailableBox)
        sponsorPill.backgroundColor = UIColor.black.withAlphaComponent(0.72); sponsorPill.clipsToBounds = true; sponsorPill.alpha = 0
        sponsorPill.layer.borderColor = UIColor.white.withAlphaComponent(0.55).cgColor; sponsorPill.layer.borderWidth = 1
        sponsorFill.backgroundColor = UIColor.white.withAlphaComponent(0.18)
        sponsorText.textColor = .white; sponsorText.font = .systemFont(ofSize: 13.5, weight: .semibold)
        sponsorKeep.accessibilityLabel = "Watch this part"
        for v in [sponsorFill, sponsorText, sponsorKeep] as [UIView] { sponsorPill.addSubview(v) }
        addSubview(sponsorPill)
        #if SIGNAL
        fx.isUserInteractionEnabled = true
        addSubview(fx)
        fx.onMessage = { [weak self] t in
            guard let self else { return }
            switch t {
            case "keep": self.onAction?(.segmentKeep)
            case "undo": self.onAction?(.segmentUndo)
            case "now": self.onAction?(.segmentSkip)
            case "ready": if self.bufferShown { self.startCustomBuffer() }
            case "bufDrawn": if self.bufferShown { self.onLoaderDrawn?() }
            case "bufDone": self.bufferHandoff = min(0, self.bufferHandoff + 1); self.refreshGlyph(self.playPause)
            default: break
            }
        }
        #endif
        sponsorPill.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(sponsorNow)))
        sponsorKeep.addAction(UIAction { [weak self] _ in self?.onAction?(.segmentKeep) }, for: .touchUpInside)
        miniTitle.textColor = Self.bone; miniTitle.font = .systemFont(ofSize: 14, weight: .semibold)
        miniChannel.textColor = Self.bone.withAlphaComponent(0.65); miniChannel.font = .systemFont(ofSize: 12.5)
        for v in [miniTitle, miniChannel, miniPlay, miniClose] as [UIView] { addSubview(v) }
        more.isHidden = true
        addSubview(more)
        lockCatcher.isHidden = true
        lockCatcher.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(lockedTouch)))
        addSubview(lockCatcher)
        addSubview(unlock)
        unlock.addAction(UIAction { [weak self] _ in
            guard let self, self.locked else { return }
            if self.unlockReady { self.setLocked(false) } else { self.lockedTouch() }   // "Screen locked" first asks again
        }, for: .touchUpInside)
        chapterPill.addAction(UIAction { [weak self] _ in self?.onAction?(.chapters) }, for: .touchUpInside)
        more.onClose = { [weak self] in self?.hideMore() }
        more.onPull = { [weak self] p in self?.liftVideo(p) }
        more.onPullClose = { [weak self] v in self?.hideMore(velocity: v) }
        more.onPick = { [weak self] id in self?.onAction?(.pick(id)) }

        let tap = { (b: UIButton, a: Action, keep: Bool) in b.addAction(UIAction { [weak self] _ in self?.onAction?(a); if keep { self?.keepShowing() } }, for: .touchUpInside) }
        tap(minimise, .minimise, false); tap(gear, .settings, true); tap(prev, .previous, true); tap(playPause, .toggle, true); tap(nextButton, .next, true)
        tap(fullButton, .fullScreen, true); tap(autoplay, .autoplay, true); tap(cc, .captions, true); tap(moreVideos, .upNext, false); tap(miniPlay, .toggle, false); tap(miniClose, .close, false)
        for (b, a) in actionButtons { tap(b, a, true) }
        #if SIGNAL
        // 3.0: each control's animation starts on touch-down (Settings › Look › Customisation)
        let fxTap = { (b: UIButton, key: String, pref: String) in
            b.addAction(UIAction { [weak self] _ in self?.controlFX(b, key, pref) }, for: .touchDown)
        }
        fxTap(prev, "prev", "pn"); fxTap(nextButton, "next", "pn"); fxTap(playPause, "play", "pp")
        fxTap(autoplay, "auto", "auto"); fxTap(cc, "cc", "cc"); fxTap(fullButton, "fs", "fs")
        #endif
        scrubber.onSeek = { [weak self] s in self?.onAction?(.seekTo(s)); self?.keepShowing() }
        scrubber.onScrub = { [weak self] s in
            guard let self else { return }
            self.onAction?(.scrub(s)); self.keepShowing()
            // the time where you're dragging to (the video itself waits for you to let go)
            if self.live, self.lastDuration > 0 { self.timePill.setAttributedTitle(self.liveTitle(self.lastDuration - s), for: .normal); self.setNeedsLayout() }
            else if self.lastDuration > 0 { self.timePill.setTitle("\(Self.clock(s)) / \(Self.clock(self.lastDuration))", for: .normal); self.setNeedsLayout() }
            self.showChapter(at: s)   // the chapter you're dragging through, at once
        }
        for (v, label) in [(minimise, "Minimise"), (gear, "Settings"), (prev, "Previous"), (playPause, "Play or pause"), (nextButton, "Next video"), (fullButton, "Full screen"),
                           (autoplay, "Autoplay"), (cc, "Subtitles"), (moreVideos, "More videos"), (miniPlay, "Play or pause"), (miniClose, "Close video")] as [(UIView, String)] { v.accessibilityLabel = label }
        for ((b, _), label) in zip(actionButtons, ["Like", "Dislike", "Comments", "Save", "Share", "More"]) { b.accessibilityLabel = label }

        let double = UITapGestureRecognizer(target: self, action: #selector(doubleTap(_:)))
        double.numberOfTapsRequired = 2; double.delegate = self
        let single = UITapGestureRecognizer(target: self, action: #selector(singleTap(_:)))
        // No waiting to see if a second tap comes: one tap shows / hides at once. A double tap's two taps cancel out
        // (show, hide) while the double tap skips 10 s.
        single.delegate = self
        addGestureRecognizer(double); addGestureRecognizer(single)
        dragPan.delegate = self
        dragPan.maximumNumberOfTouches = 1   // two fingers are a pinch (the mini player's size)
        addGestureRecognizer(dragPan)
        addGestureRecognizer(pinch)
        zoomPinch.delegate = self; zoomPan.delegate = self
        zoomPan.maximumNumberOfTouches = 2; zoomPan.isEnabled = false
        addGestureRecognizer(zoomPinch); addGestureRecognizer(zoomPan)
        // Hold the video: 2x until you let go (a finger that moves first is a drag instead).
        holdPress.minimumPressDuration = 0.38; holdPress.allowableMovement = 12; holdPress.delegate = self
        addGestureRecognizer(holdPress)
        setAutoplay(true)
        styleChanged()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    func setUnavailable(_ message: String?) {
        unavailableOn = message != nil
        unavailableText.text = message
        playPause.isHidden = unavailableOn
        prev.isHidden = unavailableOn; nextButton.isHidden = unavailableOn   // 2.31: nothing under the card
        timePill.isHidden = unavailableOn
        scrubber.isHidden = unavailableOn || style == .mini || style == .short || inPip   // nothing to scrub
        setNeedsLayout()
    }

    // Play on a video that can't play: the reason pulses (the controls show too)
    func flashUnavailable() {
        guard unavailableOn else { return }
        showControls(true)
        UIView.animate(withDuration: 0.12, animations: { self.unavailableBox.transform = CGAffineTransform(scaleX: 1.06, y: 1.06) }) { _ in
            UIView.animate(withDuration: 0.2) { self.unavailableBox.transform = .identity }
        }
    }

    // a short message in the pill at the top (the zoom readout's): "Captions off", the track's name…
    func note(_ text: String) { showZoomBadge(text, hideAfter: 1.4) }

    func setCC(on: Bool, available: Bool) {
        #if SIGNAL
        ccOn = on; ccAvailable = available
        cc.setImage(PlayerGlyph.captions(26, on: on), for: .normal)
        refreshGlyph(cc)
        #else
        cc.setImage(Self.ccImage(filled: on), for: .normal)
        cc.alpha = available ? 1 : 0.55
        #endif
        cc.accessibilityValue = on ? "On" : "Off"
    }

    // YouTube's CC mark: a rounded box with "CC" in it, outlined (off) or filled with the letters cut out (on)
    static func ccImage(filled: Bool) -> UIImage {
        let size = CGSize(width: 24, height: 18)
        let image = UIGraphicsImageRenderer(size: size).image { ctx in
            let box = CGRect(origin: .zero, size: size).insetBy(dx: 1.2, dy: 1.2)
            let path = UIBezierPath(roundedRect: box, cornerRadius: 3.5)
            UIColor.black.setFill(); UIColor.black.setStroke()
            if filled { path.fill() } else { path.lineWidth = 2; path.stroke() }
            let font = UIFont.systemFont(ofSize: 9.5, weight: .heavy)
            let text = NSAttributedString(string: "CC", attributes: [.font: font, .foregroundColor: UIColor.black, .kern: -0.2])
            let t = text.size()
            if filled { ctx.cgContext.setBlendMode(.clear) }
            text.draw(at: CGPoint(x: (size.width - t.width) / 2, y: (size.height - t.height) / 2))
        }
        return image.withRenderingMode(.alwaysTemplate)
    }

    // The lines showing now (nil: none), white on dark boxes per line like YouTube's, in the phone's caption font and size
    // (Settings › Accessibility › Subtitles & Captioning)
    func setCaption(_ text: String?) {
        captionText = text
        guard let text, !text.isEmpty else { captionLabel.isHidden = true; return }
        let base: CGFloat = style == .full ? 19 : 15
        let size = base * max(0.6, min(2, MACaptionAppearanceGetRelativeCharacterSize(.user, nil)))
        let descriptor = MACaptionAppearanceCopyFontDescriptorForStyle(.user, nil, .default).takeRetainedValue()
        let font: UIFont = CTFontCreateWithFontDescriptor(descriptor, size, nil) as UIFont
        let para = NSMutableParagraphStyle(); para.alignment = .center; para.lineSpacing = 2
        captionLabel.attributedText = NSAttributedString(string: text, attributes: [
            .font: font, .foregroundColor: UIColor.white, .backgroundColor: UIColor.black.withAlphaComponent(0.75), .paragraphStyle: para])
        captionLabel.isHidden = !(style == .inline || style == .full) || inPip
        setNeedsLayout()
    }

    // captions: bottom centre, lifted above the time and the bar while the controls show
    private func layoutCaption() {
        guard captionText != nil else { return }
        let b = bounds, maxW = b.width * (style == .full ? 0.8 : 0.9)
        let fit = captionLabel.sizeThatFits(CGSize(width: maxW, height: .greatestFiniteMagnitude))
        let lift: CGFloat = shown ? (style == .full ? 96 : 58) : (style == .full ? 30 : 14)
        let w = min(maxW, fit.width)
        captionLabel.frame = CGRect(x: b.midX - w / 2, y: b.height - lift - fit.height, width: w, height: fit.height)
    }

    func setTitle(_ title: String, channel: String) { resetZoom(); zoomBadge.alpha = 0; titleLabel.text = title; channelLabel.text = channel; miniTitle.text = title; miniChannel.text = channel; poster.image = nil }
    // The thumbnail stands in until there is really a picture; then the video fades in over it, wherever the player is by then.
    func showStartupPoster(_ visible: Bool) {
        if visible {
            UIView.performWithoutAnimation { surface.alpha = 0 }
            dropCover(animated: false)
            return
        }
        endQuiet(showing: false)
        UIView.animate(withDuration: 0.18, delay: 0, options: [.allowUserInteraction, .curveEaseOut]) { self.surface.alpha = 1 }
        dropCover()
    }

    // Opening a video: only its picture, no buttons flashing by. They come when you tap, or by themselves if nothing has
    // started after a moment (then you may want to go back).
    private(set) var quiet = false
    private var quietTimer: Timer?
    func openQuietly() {
        quiet = true
        showControls(false)
        quietTimer?.invalidate()
        quietTimer = Timer.scheduledTimer(withTimeInterval: 1.2, repeats: false) { [weak self] _ in self?.endQuiet(showing: true) }
    }
    func endQuiet(showing: Bool) {
        guard quiet else { return }
        quiet = false
        quietTimer?.invalidate(); quietTimer = nil
        showControls(showing)
    }

    // The picture you tapped, lifted off the page: it lies over the player while that grows out of the thumbnail's place.
    private var cover: UIView?
    private var growing = false
    func grow(from start: CGRect, radius: CGFloat, cover picture: UIView?, then settle: () -> Void) {
        dropCover(animated: false)
        growing = true
        UIView.performWithoutAnimation {
            transform = .identity
            frame = start
            if let picture { insertSubview(picture, belowSubview: captionLabel); cover = picture }
            layoutIfNeeded()
            layer.cornerRadius = radius
        }
        settle()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { [weak self] in
            guard let self else { return }
            self.growing = false
            self.setNeedsLayout()
        }
    }
    private func dropCover(animated: Bool = true) {
        guard let old = cover else { return }
        cover = nil
        guard animated else { old.removeFromSuperview(); return }
        UIView.animate(withDuration: 0.2, delay: 0, options: [.allowUserInteraction, .curveEaseOut], animations: { old.alpha = 0 }) { _ in old.removeFromSuperview() }
    }
    func warmPlayerEffects() {
        #if SIGNAL
        fx.start()
        #endif
    }

    func setPoster(_ image: UIImage) {
        if cover == nil, surface.alpha < 1 { UIView.transition(with: poster, duration: 0.16, options: [.transitionCrossDissolve, .allowUserInteraction]) { self.poster.image = image } }
        else { poster.image = image; dropCover() }   // the sharp one is there: the lifted copy (with its length badge) fades off it
    }

    // Autoplay on: a red pill, like YouTube's switch.
    func setAutoplay(_ on: Bool) {
        autoplayOn = on
        #if SIGNAL
        autoplay.setImage(PlayerGlyph.autoplay(24, on: on), for: .normal)
        #else
        autoplay.backgroundColor = UIColor.white.withAlphaComponent(on ? 0.42 : 0.24)
        #endif
        knob.image = UIImage(systemName: on ? "play.fill" : "pause.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .black))
        setNeedsLayout()
        autoplay.accessibilityValue = on ? "On" : "Off"
    }

    // The chapter pill: the chapter at `t` (the drag position while scrubbing, else playback).
    private func showChapter(at t: Double) {
        guard let now = chapters.last(where: { $0.1 <= t + 0.5 }) else { return }
        let title = "\(now.0)  ›"
        if chapterPill.title(for: .normal) != title { chapterPill.setTitle(title, for: .normal); setNeedsLayout() }
    }

    // Scrub preview: a storyboard frame filling the video (nil hides it).
    func showPreview(_ image: UIImage?) {
        preview.image = image
        preview.isHidden = image == nil
    }

    func update(position: Double, duration: Double, playing: Bool, buffering: Bool, behindLive: Double? = nil) {
        let wasPlaying = self.playing
        self.playing = playing
        // 3.2 (Nozza): controls shown while paused (or right as play is tapped, before playback reports in) had no hide
        // timer, so they stayed up; once it plays they go after the usual wait
        if playing, !wasPlaying || !(hideTimer?.isValid ?? false), shown, more.isHidden, style == .inline || style == .full, !scrubber.isDragging { showControls(true) }
        lastDuration = duration
        progress = duration > 0 ? min(1, position / duration) : 0
        // while scrubbing it shows the drag target. 2.31: "LIVE" only for a live stream (every video said LIVE while it
        // loaded, before its length was known); a video still loading says 0:00.
        if preview.isHidden {
            // (this runs several times a second: only a text that really changed is set and laid out)
            if live {
                let was = behind
                behind = behindLive ?? 0
                if timePill.attributedTitle(for: .normal) == nil || Int(was) != Int(behind) { timePill.setAttributedTitle(liveTitle(behind), for: .normal); setNeedsLayout() }
            } else {
                let text = duration > 0 ? "\(Self.clock(position)) / \(Self.clock(duration))" : "0:00"
                let wasLive = timePill.attributedTitle(for: .normal) != nil
                if wasLive { timePill.setAttributedTitle(nil, for: .normal) }
                if wasLive || timePill.title(for: .normal) != text { timePill.setTitle(text, for: .normal); setNeedsLayout() }
            }
        }
        scrubber.set(position: position, duration: duration)
        showChapter(at: scrubber.shownPosition)   // the bar's position: your finger while dragging, not the paused video
        let ended = !live && duration > 0 && position >= duration - 0.5
        #if SIGNAL
        atEnd = ended && !playing
        let look = "\(playing)\(atEnd)\(controlScale)"
        if look != drawnGlyphs {
        drawnGlyphs = look
        if atEnd {
            playPause.setImage(UIImage(systemName: "arrow.counterclockwise", withConfiguration: UIImage.SymbolConfiguration(pointSize: 30 * controlScale, weight: .bold)), for: .normal)
        } else {
            playPause.setImage(playing ? PlayerGlyph.pause(44 * controlScale) : PlayerGlyph.play(44 * controlScale), for: .normal)
        }
        miniPlay.setImage(UIImage(systemName: playing ? "pause.fill" : "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 20 * controlScale, weight: .bold)), for: .normal)
        }
        #else
        playPause.setImage(UIImage(systemName: playing ? "pause.fill" : ended ? "arrow.counterclockwise" : "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: (style == .full ? 34 : 28) * controlScale, weight: .bold)), for: .normal)
        miniPlay.setImage(UIImage(systemName: playing ? "pause.fill" : "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 20 * controlScale, weight: .bold)), for: .normal)
        #endif
        setBuffering(buffering && playing)
        lineFill.frame = CGRect(x: 0, y: 0, width: line.bounds.width * progress, height: line.bounds.height)
        if !playing { endQuiet(showing: false) }
        if !playing, style == .inline || style == .full, !shown, more.isHidden { showControls(true) }   // paused: the controls stay up, like YouTube
    }

    func setBuffering(_ waiting: Bool) {
        buffering = waiting
        let eligible = waiting && style != .mini && !inPip
        #if SIGNAL
        if !eligible {
            pendingBuffer?.cancel(); pendingBuffer = nil
            showBuffer(false)
        } else if !bufferShown && pendingBuffer == nil {
            let work = DispatchWorkItem { [weak self] in
                guard let self else { return }
                self.pendingBuffer = nil
                self.showBuffer(true)
            }
            pendingBuffer = work
            DispatchQueue.main.asyncAfter(deadline: .now() + (quiet ? 0.6 : 0.25), execute: work)   // most videos start before that: no loader flashing by
        }
        #else
        if eligible { spinner.startAnimating() } else { spinner.stopAnimating() }
        playPause.isHidden = spinner.isAnimating
        #endif
    }

    #if SIGNAL
    // The selected loader owns the slot. Keep the poster visible if its renderer is still warming up.
    private func startCustomBuffer() {
        let style = PlayerFXPrefs.style("buf")
        guard fx.ready, !fx.isHidden, !bufferWeb, style != "none" else { return }
        bufferWeb = true
        fx.buffer(style: style, at: playPause.center, size: 44 * controlScale)
    }

    private func showBuffer(_ visible: Bool) {
        if visible {
            bufferShown = true
            startCustomBuffer()
            refreshGlyph(playPause)
        } else {
            guard bufferShown else { return }
            bufferShown = false
            if bufferWeb, !fx.isHidden {
                // the icon comes back when the exit has played (bufDone), or after a second whatever happens
                bufferHandoff -= 1
                let mark = bufferHandoff
                fx.bufferEnd(playing: playing, show: shown && !atEnd)
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                    guard let self, self.bufferHandoff == mark else { return }
                    self.bufferHandoff = min(0, self.bufferHandoff + 1); self.refreshGlyph(self.playPause)
                }
            } else if bufferWeb { fx.bufferCancel() }
            bufferWeb = false
            refreshGlyph(playPause)
        }
    }

    // A glyph's visibility: stepping aside for its animated copy, or for the loader in its slot; CC dims when unavailable.
    private func refreshGlyph(_ b: UIButton) {
        var a: CGFloat = 1
        if b === cc, !ccAvailable { a = 0.55 }
        if fxHidden[ObjectIdentifier(b)] != nil { a = 0.02 }   // (still above 0.01: it keeps its taps)
        if b === playPause, bufferShown || bufferHandoff < 0 { a = 0.02 }
        if b.alpha != a { UIView.performWithoutAnimation { b.alpha = a } }
    }

    // 3.19: turning to / from full screen, the controls step out for the turn and fade back in after it (they were
    // carried through the rotation at their old place, hovering over the changing screen)
    func quietDuringTurn() {
        cancelControlFX()
        UIView.performWithoutAnimation { chrome.alpha = 0 }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.42) { [weak self] in
            guard let self else { return }
            UIView.animate(withDuration: 0.18) { self.chrome.alpha = self.shown ? 1 : 0 }
        }
    }

    // 3.19: every running tap effect ends now and the real glyphs come back (full screen, mini, closing, a new video)
    func cancelControlFX() {
        guard !fxHidden.isEmpty else { return }
        fxHidden.removeAll()
        fx.controlKill()
        for b in [prev, playPause, nextButton, autoplay, cc, fullButton] { refreshGlyph(b) }
    }

    // a control's tap animation (touch-down): its new icon animates over it while the native glyph steps aside
    private func controlFX(_ b: UIButton, _ key: String, _ pref: String) {
        let s = PlayerFXPrefs.style(pref)
        // 3.19: Full screen never animates (Nozza's pick): the screen changes under it at once, so any effect was left
        // behind as a ghost where the button had been
        guard key != "fs", s != "none", fx.ready, !fx.isHidden, shown, !b.isHidden else { return }
        if key == "play", atEnd || bufferShown { return }   // the replay arrow and the loader have their own look
        let on: Bool
        switch key {
        case "auto": on = !autoplayOn
        case "play": on = !playing
        case "cc": on = !ccOn
        case "fs": on = style != .full
        default: on = true
        }
        let size: CGFloat = key == "play" ? 44 * controlScale : key == "prev" || key == "next" ? 28 * controlScale : key == "cc" ? 26 : 24
        fx.control(key, style: s, rect: b.convert(b.bounds, to: fx), size: size, on: on)
        let id = ObjectIdentifier(b), token = (fxHidden[id] ?? 0) + 1
        fxHidden[id] = token
        refreshGlyph(b)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.62) { [weak self] in
            guard let self, self.fxHidden[id] == token else { return }
            self.fxHidden[id] = nil
            self.refreshGlyph(b)
        }
    }

    // where the sponsor chip sits: bottom right, just above the timeline (its right edge and middle)
    private func sponsorAnchor() -> (CGFloat, CGFloat) {
        let full = style == .full, inset = full ? safeAreaInsets : .zero
        let right = bounds.width - (full ? max(28, inset.right) : 10)
        let top = full ? scrubber.frame.minY - 92 : bounds.height - 108
        return (right, max(8, top) + 18)
    }
    private var barSpan: (CGFloat, CGFloat) { (scrubber.frame.minX, scrubber.frame.maxX) }
    #endif

    // Chapters: the pill shows the one you're in; tapping it lists them all (on the page).
    func setChapters(_ list: [(String, Double)]) { chapters = list; chapterPill.isHidden = list.isEmpty; scrubber.chapterStarts = list.map { $0.1 }; setNeedsLayout() }
    func setHeat(_ heat: [Double], _ marks: [VideoPlayer.Replayed]) { scrubber.heat = heat; scrubber.replayed = marks }

    // Picture in picture is on and this box stays on the page: black, with the PiP mark, no controls.
    private var inPip = false
    private lazy var pipNoteSize = pipNote.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize)
    func setPip(_ on: Bool) {
        guard on != inPip else { return }
        inPip = on
        if captionText != nil { setCaption(captionText) }
        setBuffering(buffering)
        pipNote.isHidden = !on
        surface.isHidden = on; poster.isHidden = on
        showControls(!on)
        scrubber.isHidden = on || !(style == .inline || style == .full)
    }

    @objc private func held(_ g: UILongPressGestureRecognizer) {
        switch g.state {
        case .began:
            guard playing, style == .inline || style == .full else { return }
            onAction?(.hold(true))
            showControls(false)
            holding = true
            #if SIGNAL
            let s = PlayerFXPrefs.style("spd")
            speedWeb = fx.ready && !fx.isHidden && s != "none" && s != "plain"
            if speedWeb { fx.speed(style: s, on: true); return }
            #endif
            UIView.animate(withDuration: 0.15) { self.speedBadge.alpha = 1 }
        case .ended, .cancelled, .failed:
            guard holding else { return }
            holding = false
            heldUntil = Date()
            onAction?(.hold(false))
            #if SIGNAL
            if speedWeb { speedWeb = false; fx.speed(style: "", on: false); return }
            #endif
            UIView.animate(withDuration: 0.2) { self.speedBadge.alpha = 0 }
        default: break
        }
    }

    // Lock screen (settings): no controls, no taps, no drags, until "Tap to unlock".
    // 2.23, like the reference: "Screen locked" shows for a moment and fades; a touch brings back "Tap to unlock" for a
    // few seconds; tapping it unlocks and says "Unlocked" briefly.
    func setLocked(_ on: Bool) {
        locked = on
        PlayerFeel.play(on ? "rigid" : "medium")
        lockCatcher.isHidden = !on
        showControls(!on)
        lockPill(on ? "Screen locked" : "Unlocked", symbol: on ? "lock.fill" : "lock.open.fill", for: on ? 1.6 : 1.1)
    }

    @objc private func lockedTouch() {
        guard locked else { return }
        lockPill("Tap to unlock", symbol: "lock.fill", for: 3)
    }

    private func lockPill(_ text: String, symbol: String, for seconds: TimeInterval) {
        lockTimer?.invalidate()
        unlockReady = text == "Tap to unlock"
        unlock.setTitle("  " + text, for: .normal)
        unlock.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: 13, weight: .bold)), for: .normal)
        unlock.isHidden = false
        setNeedsLayout(); layoutIfNeeded()
        UIView.animate(withDuration: 0.18) { self.unlock.alpha = 1 }
        lockTimer = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in
            guard let self else { return }
            UIView.animate(withDuration: 0.3, animations: { self.unlock.alpha = 0 }) { _ in
                if self.unlock.alpha < 0.01 { self.unlock.isHidden = true; self.unlockReady = false }
            }
        }
    }

    // "More videos" (full screen only): the controls step aside while it's open; the video keeps playing behind it.
    func showMore(_ sections: [MoreVideosView.Section]) {
        moreAwaiting = false
        if moreDeclined { moreDeclined = false; return }   // the pull up was let go before the lists came
        guard style == .full else { return }
        more.show(sections)
        if morePulling || !more.isHidden { return }   // already under the finger or open: just fill it in
        more.isHidden = false
        showControls(false)
        // 2.40: the same movement as a pull up, played by itself: the panel rises from below as the video lifts
        pullMore(0)
        pullMore(1, settle: true)
    }
    func hideMore(velocity: CGFloat = 0) {
        guard !more.isHidden else { return }
        // 2.40, like YouTube's: the panel slides down out of view as the video settles back, carrying on at the speed your
        // finger let go with (no fade, so it stays solid the whole way)
        let remaining = max(1, moreTravel - more.transform.ty)
        UIView.animate(withDuration: 0.34, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: max(0, velocity / remaining),
                       options: [.beginFromCurrentState, .allowUserInteraction], animations: {
            self.more.transform = CGAffineTransform(translationX: 0, y: self.moreTravel + 40); self.liftVideo(0)
        }) { _ in
            guard self.more.transform.ty >= self.moreTravel else { return }   // reopened meanwhile
            self.more.isHidden = true; self.more.alpha = 0; self.more.transform = .identity
        }
    }

    // 2.40: "More videos" travels this far between hidden and open, and the video lifts with it (a third as far), so the
    // two move as one under your finger, like YouTube's full-screen panel
    private var moreTravel: CGFloat { max(160, bounds.height * 0.62) }
    private func liftVideo(_ p: CGFloat) {
        guard p > 0.001 else { applyZoom(); return }   // back where it was (with any zoom it had)
        let t = CGAffineTransform(translationX: 0, y: -moreTravel * 0.3 * p)
        surface.transform = t; poster.transform = t
    }

    // MARK: showing and hiding

    func showControls(_ on: Bool) {
        shown = on && !quiet && !locked && !inPip && (style == .inline || style == .full)
        hideTimer?.invalidate()
        // Full screen has no faint line when the controls hide; the watch page keeps its thin bar.
        let barVisible = !locked && !quiet && (shown || style == .inline)
        UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseInOut]) {   // 2.22: the reference's gentler fade
            self.chrome.alpha = self.shown ? 1 : 0
            self.line.alpha = self.style == .mini ? 1 : 0
            self.scrubber.alpha = barVisible ? 1 : 0
        }
        chrome.isUserInteractionEnabled = shown
        if captionText != nil { UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) { self.layoutCaption() } }
        scrubber.isUserInteractionEnabled = barVisible
        scrubber.showDot = shown
        if shown, playing { hideTimer = Timer.scheduledTimer(withTimeInterval: 2.5, repeats: false) { [weak self] _ in self?.showControls(false) } }   // 3.2: 2.5 s (was 3)
    }
    private func keepShowing() { if shown { showControls(true) } }

    // Which third of the video a tap is in: -1 left, 1 right, 0 the middle.
    private func side(_ g: UIGestureRecognizer) -> Double {
        let x = g.location(in: self).x
        return x < bounds.width / 3 ? -1 : x > bounds.width * 2 / 3 ? 1 : 0
    }
    // Right after a double-tap skip, each further tap on that side adds another 10 s, like YouTube.
    private var skipping: Bool { Date().timeIntervalSince(skipAt) < 0.8 }

    private var heldUntil = Date.distantPast   // letting go of a 2× hold is not a tap
    @objc private func singleTap(_ g: UITapGestureRecognizer) {
        if style == .mini { onAction?(.expand); return }
        if Date().timeIntervalSince(heldUntil) < 0.3 || holding { return }
        if quiet { endQuiet(showing: true); return }
        if style == .inline || style == .full, skipping {
            // the second tap of the double tap that started this run is the double tap's, not another skip
            if Date().timeIntervalSince(skipAt) > 0.08, side(g) == skipDir { skip(skipDir) }
            return
        }
        showControls(!shown)
    }

    @objc private func doubleTap(_ g: UITapGestureRecognizer) {
        guard style == .inline || style == .full else { return }
        if skipping { return }   // already counted, tap by tap
        let s = side(g)
        if s == 0 { onAction?(.toggle) } else { skip(s) }
    }

    // dir: -1 back, 1 forward. Skips in a row add up on screen: +10, +20, +30 …
    private func skip(_ dir: Double) {
        let stacking = skipping && dir == skipDir
        skipTotal = stacking ? skipTotal + 10 : 10
        skipDir = dir; skipAt = Date()
        onAction?(.seekBy(dir * 10))
        let n = Int(skipTotal)
        #if SIGNAL
        // 3.0: the chosen Skip ±10s animation (stacks +10 per tap, goes 0.9 s after the last); plain: the pill below
        let s = PlayerFXPrefs.style("seek")
        if fx.ready, !fx.isHidden, s != "none", s != "plain" {
            skipLabel.layer.removeAllAnimations(); skipLabel.alpha = 0
            fx.seek(style: s, dir: dir < 0 ? -1 : 1, total: n, first: !stacking)
            return
        }
        #endif
        skipLabel.text = dir < 0 ? "‹‹  −\(n) SECONDS" : "+\(n) SECONDS  ››"
        placeSkipLabel(dir)
        skipLabel.layer.removeAllAnimations()
        skipLabel.alpha = 1
        UIView.animate(withDuration: 0.3, delay: 0.7, options: [.allowUserInteraction]) { self.skipLabel.alpha = 0 }
    }

    // 2.41: the skip badge fits its text (+10, +20 … +120 SECONDS never clip) and is the app's capsule, centred on its side
    private func placeSkipLabel(_ dir: Double) {
        let w = max(150, skipLabel.intrinsicContentSize.width + 32), h: CGFloat = 36
        let cx = dir < 0 ? bounds.width * 0.2 : bounds.width * 0.8
        skipLabel.frame = CGRect(x: min(max(8, cx - w / 2), bounds.width - 8 - w), y: bounds.midY - h / 2, width: w, height: h)
        #if SIGNAL
        skipLabel.layer.cornerRadius = h / 2
        #endif
    }
    // 2.41 (Nozza): the double-tap skip and the 2× hold badges in Signal's look, like its other pills: a dark capsule
    // (#13101E) with a thin yellow outline and yellow bold text
    static func badgeStyle(_ l: UILabel) {
        #if SIGNAL
        l.backgroundColor = UIColor(red: 0x13 / 255, green: 0x10 / 255, blue: 0x1E / 255, alpha: 0.88)
        l.textColor = red
        l.font = .systemFont(ofSize: 15, weight: .heavy)
        l.layer.borderColor = red.cgColor; l.layer.borderWidth = 1.5
        l.layer.cornerRadius = 18; l.clipsToBounds = true
        #endif
    }

    @objc private func sponsorNow() { onAction?(.segmentSkip) }
    #if SIGNAL
    private var sponsorStyle: String { let s = PlayerFXPrefs.style("sb"); return s == "none" ? "plain" : s }
    #endif

    // The countdown pill ("Skipping sponsor in 3"): fades in, its fill runs out with the seconds; nil hides it.
    func sponsorCountdown(_ seconds: Int?, kind: String, span: (Double, Double)? = nil, duration: Double = 0) {
        guard seconds != sponsorShown else { return }
        let was = sponsorShown
        sponsorShown = seconds
        #if SIGNAL
        // 3.0: the chosen Sponsor skip chip, bottom right above the timeline: a 3 s countdown with ×, the part green on
        // the bar; then "Skipped 1:04" with UNDO (showSkipped). Reduce Motion: the plain chip (it still has × and UNDO).
        if fx.ready, !fx.isHidden {
            sponsorPill.alpha = 0
            sponsorEndWork?.cancel(); sponsorEndWork = nil
            guard let n = seconds, style == .inline || style == .full else {
                // the skip itself may follow at once (showSkipped keeps the chip for its result)
                let w = DispatchWorkItem { [weak self] in
                    guard let self else { return }
                    self.sponsorEndWork = nil
                    self.fx.sponsorEnd(); self.scrubber.segment = nil
                }
                sponsorEndWork = w
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05, execute: w)
                return
            }
            if let span, duration > 0 { scrubber.segment = (span.0 / duration, span.1 / duration) }
            let (right, midY) = sponsorAnchor()
            fx.sponsorCount(style: sponsorStyle, n: n, right: right, midY: midY, bar: barSpan)
            return
        }
        #endif
        guard let n = seconds, style == .inline || style == .full else {
            UIView.animate(withDuration: 0.25) { self.sponsorPill.alpha = 0 }
            return
        }
        let name = ["sponsor": "sponsor", "selfpromo": "self-promotion", "interaction": "reminder"][kind] ?? "sponsor"
        sponsorText.text = "Skipping \(name) in \(n)"
        sponsorPill.accessibilityLabel = "Skip \(name) now"
        layoutSponsor()
        if was == nil {
            sponsorPill.transform = CGAffineTransform(translationX: 0, y: 8)
            UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseOut, .allowUserInteraction]) { self.sponsorPill.alpha = 1; self.sponsorPill.transform = .identity }
        }
        let b = sponsorPill.bounds
        sponsorFill.layer.removeAllAnimations()
        sponsorFill.frame = CGRect(x: 0, y: 0, width: b.width * CGFloat(min(3, n)) / 3, height: b.height)
        UIView.animate(withDuration: 1, delay: 0, options: [.curveLinear, .allowUserInteraction]) {
            self.sponsorFill.frame = CGRect(x: 0, y: 0, width: b.width * CGFloat(max(0, n - 1)) / 3, height: b.height)
        }
    }
    private func layoutSponsor() {
        sponsorText.sizeToFit()
        let h: CGFloat = 36, w = sponsorText.bounds.width + 16 + 34
        let full = style == .full, inset = full ? safeAreaInsets : .zero
        let right = bounds.width - (full ? max(28, inset.right) : 10)
        let y = full ? scrubber.frame.minY - 92 : bounds.height - 108
        sponsorPill.frame = CGRect(x: right - w, y: max(8, y), width: w, height: h)
        sponsorPill.layer.cornerRadius = h / 2
        sponsorText.frame = CGRect(x: 16, y: 0, width: sponsorText.bounds.width, height: h)
        sponsorKeep.frame = CGRect(x: w - 34, y: 0, width: 30, height: h)
    }

    // The skip itself, in the double-tap style: "+10 SECONDS ››" counting up in tens to the total skipped.
    func showSkipped(seconds: Int, from: Double = 0, to: Double = 0, duration: Double = 0) {
        guard seconds > 0, style == .inline || style == .full else { return }
        #if SIGNAL
        if fx.ready, !fx.isHidden {
            sponsorEndWork?.cancel(); sponsorEndWork = nil
            let p0 = duration > 0 ? from / duration : 0, p1 = duration > 0 ? to / duration : 0
            if duration > 0 { scrubber.segment = (p0, p1) }
            let (right, midY) = sponsorAnchor()
            fx.sponsorSkip(style: sponsorStyle, seconds: seconds, right: right, midY: midY, bar: barSpan, p0: p0, p1: p1)
            segmentClear += 1
            let mark = segmentClear
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.1) { [weak self] in
                guard let self, self.segmentClear == mark, self.sponsorShown == nil else { return }
                self.scrubber.segment = nil
            }
            return
        }
        #endif
        skipCount?.invalidate()
        var shown = 0
        let step = { [weak self] in
            guard let self else { return }
            shown = min(seconds, shown + 10)
            self.skipLabel.text = "+\(shown) SECONDS  ››"
            self.placeSkipLabel(1)
            self.skipLabel.layer.removeAllAnimations()
            self.skipLabel.alpha = 1
            if shown >= seconds {
                self.skipCount?.invalidate(); self.skipCount = nil
                UIView.animate(withDuration: 0.3, delay: 0.9, options: [.allowUserInteraction]) { self.skipLabel.alpha = 0 }
            }
        }
        step()
        if shown < seconds {
            let interval = min(0.12, 1.2 / Double(max(1, seconds / 10)))   // a long skip still counts up in about a second
            skipCount = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { _ in step() }
        }
    }

    // the zoom's pinch and pan go together (pinch and move at once)
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool {
        (g === zoomPinch && o === zoomPan) || (g === zoomPan && o === zoomPinch)
    }

    // Taps on the buttons and the scrubber are theirs, not "show/hide".
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        if !more.isHidden || locked { return false }   // "More videos" handles its own touches; locked: nothing
        if touch.view?.isDescendant(of: sponsorPill) ?? false { return false }   // the sponsor countdown's own taps
        #if SIGNAL
        if touch.view?.isDescendant(of: fx) ?? false { return false }            // 3.0: the sponsor chip's × and UNDO
        #endif
        if touch.view?.isDescendant(of: unavailableOpen) ?? false { return false }
        if g === dragPan { return !(touch.view?.isDescendant(of: scrubber) ?? false) }
        // the thin bar (controls hidden) lets a tap through to show them; a drag on it is still a scrub
        let onBar = (touch.view?.isDescendant(of: scrubber) ?? false) && (scrubber.showDot || g === holdPress)
        return !(touch.view is UIControl) && !onBar && !(touch.view?.isDescendant(of: route) ?? false) && !(touch.view?.isDescendant(of: actions) ?? false)
    }

    // MARK: dragging, like YouTube: it only matters roughly where and which way
    // On the page: down minimises, up goes full screen. Full screen: down leaves it. The mini bar: up opens the video,
    // sideways or down closes it. The video follows your finger while you drag.
    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        guard g === dragPan else { return super.gestureRecognizerShouldBegin(g) }
        if locked || zoomed { return false }
        let v = dragPan.velocity(in: self)
        switch style {
        case .inline, .full: return abs(v.y) > abs(v.x)
        case .mini: return true
        case .short: return false
        }
    }

    // "More videos" part way up (0 hidden, 1 open), following a pull up; settle: spring the rest of the way
    // 2.40: one for one with the finger (2.38 moved it at half speed and faded it, which felt loose); past the top it
    // gives a little. settle: spring the rest of the way at the speed the finger let go with.
    private func pullMore(_ p: CGFloat, settle: Bool = false, velocity: CGFloat = 0) {
        more.isHidden = false
        let q = p > 1 ? 1 + (p - 1) * 0.15 : max(0, p)
        let apply = {
            self.more.alpha = min(1, q * 5)
            self.more.transform = CGAffineTransform(translationX: 0, y: self.moreTravel * (1 - q))
            self.liftVideo(min(1, q))
        }
        if settle {
            let remaining = max(1, abs(more.transform.ty - moreTravel * (1 - q)))
            UIView.animate(withDuration: 0.42, delay: 0, usingSpringWithDamping: 0.86, initialSpringVelocity: max(0, velocity / remaining),
                           options: [.allowUserInteraction, .beginFromCurrentState], animations: apply)
        } else { apply() }
    }
    // a pull up let go too early: back down, and a late answer from the page won't open it
    private func dropPull(velocity: CGFloat = 0) {
        if moreAwaiting { moreDeclined = true }
        hideMore(velocity: velocity)
    }

    @objc private func drag(_ g: UIPanGestureRecognizer) {
        // turned (iPhone full screen): the finger read in the video's own terms, so "down" is down as you see it
        let unturn = CGAffineTransform(rotationAngle: -baseRotation)
        let t = g.translation(in: superview).applying(unturn), v = g.velocity(in: superview).applying(unturn)
        let spring = { (changes: @escaping () -> Void, done: (() -> Void)?) in
            UIView.animate(withDuration: 0.42, delay: 0, usingSpringWithDamping: 0.86, initialSpringVelocity: 0.3, options: [.beginFromCurrentState, .allowUserInteraction], animations: changes) { _ in done?() }
        }
        let reset = { spring({ self.transform = CGAffineTransform(rotationAngle: self.baseRotation); self.alpha = 1 }, nil) }
        // the video's own part of the mini player (its right end: pulled down, the video always heads bottom right);
        // the bar grows out of it once the page has moved on
        // (Signal's card is all video: the whole card is the target)
        let target: CGRect = {
            let m = miniTarget?() ?? .zero, w = (m.height * 16 / 9).rounded()
            return m.height > 0 && m.width / m.height < 2.6 ? m : CGRect(x: m.maxX - w, y: m.minY, width: w, height: m.height)
        }()
        let progress = { () -> CGFloat in min(1, max(0, t.y / max(80, target.minY - self.dragStart.minY))) }
        // tell the page how far along (it fades the watch page and shows what's underneath), ~1% steps
        let tellPage = { (p: CGFloat) in
            guard abs(Double(p) - self.lastDragP) >= 0.01 || (p == 0 && self.lastDragP != 0) else { return }
            self.lastDragP = Double(p); self.onAction?(.dragProgress(Double(p)))
        }
        // far enough that letting go does it: felt as you cross that line, both ways
        let commit = { (on: Bool) in
            guard on != self.dragCommitted else { return }
            self.dragCommitted = on
            PlayerFeel.play(on ? "light" : "soft")
        }
        switch g.state {
        case .began:
            dragCommitted = false
            endQuiet(showing: false)
            dragStart = frame
            morePulling = false
            if style == .inline { showControls(false) }
        case .changed:
            switch style {
            case .inline:
                if t.y > 0, target.width > 0 {
                    // follows the finger down and shrinks the whole way, heading for the card's corner (like YouTube)
                    let p = progress(), e = 1 - (1 - p) * (1 - p)
                    transform = .identity
                    frame = CGRect(x: dragStart.minX + (target.minX - dragStart.minX) * e, y: dragStart.minY + (target.minY - dragStart.minY) * p,
                                   width: dragStart.width + (target.width - dragStart.width) * e, height: dragStart.height + (target.height - dragStart.height) * e)
                    tellPage(p); commit(p > 0.18)
                } else {
                    // pulling up (towards full screen): the video grows where it is, like YouTube's; sliding it up
                    // used to uncover the page's thumbnail underneath
                    let s = 1 + min(0.08, max(0, -t.y) / 600)
                    transform = CGAffineTransform(scaleX: s, y: s)
                    tellPage(0); commit(t.y < -45)
                }
            case .full:
                if t.y >= 0 || !morePulling && t.y > -8 {
                    // 2.38, like YouTube's: the whole video comes down with your finger, one for one, shrinking as it goes,
                    // before it leaves full screen (2.22 moved it 0.6× and barely shrank it)
                    let d = max(0, t.y), sc = 1 - min(0.16, d / 1500)   // 2.40: YouTube's shrinks only a little
                    transform = CGAffineTransform(rotationAngle: baseRotation).translatedBy(x: 0, y: d).scaledBy(x: sc, y: sc)
                    if morePulling { pullMore(0) }
                    commit(d > 60)
                } else {
                    // 2.38: pulling up is the "More videos" button: the video lifts a little and the lists rise under your finger
                    if !morePulling {
                        morePulling = true; showControls(false)
                        if more.isHidden { moreAwaiting = true; moreDeclined = false; onAction?(.upNext) }
                    }
                    transform = CGAffineTransform(rotationAngle: baseRotation)
                    pullMore(-t.y / moreTravel); commit(-t.y > moreTravel / 3)
                }
            case .mini:
                // Signal's card moves anywhere, like picture in picture; Orbit's bar slides away to close
                if miniCard { transform = CGAffineTransform(translationX: t.x, y: t.y) }
                else { transform = CGAffineTransform(translationX: t.x, y: min(t.y, 50)); alpha = 1 - min(0.7, abs(t.x) / 300) }
            case .short: break
            }
        case .ended:
            switch style {
            case .inline:
                if t.y > 0, target.width > 0, progress() > 0.18 || v.y > 600 {
                    lastDragP = 0
                    onAction?(.minimise)   // the player springs into the card from right here; the page follows
                } else if t.y < -45 || v.y < -700 {
                    tellPage(0); reset(); onAction?(.fullScreen)
                } else {
                    tellPage(0)
                    spring({ self.frame = self.dragStart; self.transform = .identity }, { self.showControls(true) })
                }
            case .full where morePulling:
                morePulling = false
                reset()
                // open if it's a third of the way or flicked up; otherwise back down, both at the finger's speed
                if (t.y < -moreTravel / 3 && v.y < 300) || v.y < -500 { pullMore(1, settle: true, velocity: -v.y) } else { dropPull(velocity: max(0, v.y)) }
            case .full:
                // far enough: straight out of full screen from where it is (no spring back up first); else back up
                if t.y > 60 || v.y > 700 { onAction?(.minimise) } else { reset() }
            case .mini where miniCard:
                // VideoPlayer snaps it to the nearest corner, or (2.41, like YouTube's) tucks it into the side it was pushed or
                // flung into; the ✕ closes it
                // 2.43: where it is now and the finger's speed; VideoPlayer carries it on at that speed (it used to stop
                // dead and then spring from rest, and a small flick threw it to the far corner or into the side)
                miniFling = v
                onAction?(.miniMoved(frame))
            case .mini:
                if t.y < -30 || v.y < -500 { reset(); onAction?(.expand) }
                else if abs(t.x) > 90 || abs(v.x) > 800 || t.y > 40 {
                    UIView.animate(withDuration: 0.18, animations: { self.alpha = 0 }) { _ in self.transform = .identity; self.alpha = 1; self.onAction?(.close) }
                } else { reset() }
            case .short: reset()
            }
        case .cancelled, .failed:
            if morePulling { morePulling = false; dropPull() }
            if style == .inline { tellPage(0); spring({ self.frame = self.dragStart; self.transform = .identity }, nil) } else { reset() }
        default: break
        }
    }

    // MARK: layout

    private var controlScale: CGFloat {
        #if SIGNAL
        let width = min(bounds.width, window?.bounds.width ?? bounds.width)
        return width < 375 ? 0.86 : width < 700 ? 0.90 : 0.94
        #else
        return 1
        #endif
    }
    #if SIGNAL
    private var appliedControlScale: CGFloat = 0
    private func updateControlGlyphs() {
        guard controlScale != appliedControlScale else { return }
        appliedControlScale = controlScale
        let buttons: [(UIButton, CGFloat)] = [(minimise, 20), (gear, 18), (cc, 18), (prev, 20), (nextButton, 20),
                                             (miniClose, 18), (fullButton, 17)]
        for (button, size) in buttons {
            button.setPreferredSymbolConfiguration(.init(pointSize: size * controlScale, weight: .bold), forImageIn: .normal)
        }
        // the full-screen action row: outline icons at a regular weight, like the reference
        for (button, _) in actionButtons { button.setPreferredSymbolConfiguration(.init(pointSize: 20 * controlScale, weight: .regular), forImageIn: .normal) }
        // 3.0: previous and next are the plain 28 pt glyphs
        prev.setImage(PlayerGlyph.previous(28 * controlScale), for: .normal)
        nextButton.setImage(PlayerGlyph.next(28 * controlScale), for: .normal)
    }
    #endif

    private func styleChanged() {
        #if SIGNAL
        cancelControlFX()   // 3.19: a shape change ends running tap effects (they finished where the button had been)
        #endif
        let mini = style == .mini, short = style == .short, full = style == .full
        if !full { more.isHidden = true; more.transform = .identity; liftVideo(0) }
        pinch.isEnabled = mini
        zoomPinch.isEnabled = style == .inline || full
        if mini || short { resetZoom() }
        if captionText != nil { setCaption(captionText) }   // size for this style; hidden in the mini player and Shorts
        for v in [miniTitle, miniChannel, miniPlay, miniClose] as [UIView] { v.isHidden = !mini }
        chrome.isHidden = mini || short
        line.isHidden = !mini
        scrubber.isHidden = mini || short || inPip
        for v in [titleLabel, channelLabel, actions, moreVideos] as [UIView] { v.isHidden = !full }
        // A Short fills its screen (upright video, no bars) and leaves the touches to the page over it.
        surface.playerLayer.videoGravity = short ? .resizeAspectFill : .resizeAspect
        poster.contentMode = short ? .scaleAspectFill : .scaleAspectFit
        isUserInteractionEnabled = !short
        #if SIGNAL
        fullButton.setImage(PlayerGlyph.fullScreen(24, leave: full), for: .normal)
        if !(style == .inline || full) { fx.bufferCancel(); fx.sponsorEnd(); scrubber.segment = nil }
        #else
        fullButton.setImage(UIImage(systemName: full ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .bold)), for: .normal)
        #endif
        showControls(!mini && !short)
        setBuffering(buffering)
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let b = bounds
        // inline, the progress dot sits on the very bottom edge: it may hang over the page below, on top of it, uncut
        clipsToBounds = style != .inline || zoomed || growing
        CATransaction.begin(); CATransaction.setDisableActions(true); shade.frame = b; CATransaction.commit()
        #if SIGNAL
        updateControlGlyphs()
        #endif
        chrome.frame = b
        if more.transform.isIdentity { more.frame = b } else { more.bounds = CGRect(origin: .zero, size: b.size); more.center = CGPoint(x: b.midX, y: b.midY) }
        more.travel = moreTravel
        let uw = unlock.intrinsicContentSize.width
        unlock.frame = CGRect(x: b.midX - uw / 2, y: b.height - 64, width: uw, height: 38)
        lockCatcher.frame = b
        #if SIGNAL
        fx.isHidden = !(style == .inline || style == .full) || inPip || locked
        // a web view: it gets its size once the player is where it's going, not on every frame of a drag
        if !fx.isHidden, !dragging, !growing, fx.frame != b { fx.frame = b }
        if !fx.isHidden { fx.start() }
        #endif
        #if !SIGNAL
        spinner.center = CGPoint(x: b.midX, y: b.midY)
        #endif
        line.frame = CGRect(x: 0, y: b.height - 2, width: b.width, height: 2)
        let ps = pipNoteSize
        pipNote.frame = CGRect(x: b.midX - ps.width / 2, y: b.midY - ps.height / 2, width: ps.width, height: ps.height)
        let sw = speedBadge.intrinsicContentSize.width + 28
        speedBadge.frame = CGRect(x: b.midX - sw / 2, y: style == .full ? max(16, safeAreaInsets.top) : 12, width: sw, height: 32)
        #if SIGNAL
        speedBadge.layer.cornerRadius = 16
        #else
        maskCut(speedBadge, 8)
        #endif
        for v in [surface, poster] as [UIView] { v.transform = .identity }   // frames are set unzoomed
        if miniCard {
            // Signal's card, like YouTube's: all video, pause top left and ✕ top right on it, the progress line along the bottom
            surface.frame = b; poster.frame = b
            for v in [miniTitle, miniChannel] as [UIView] { v.isHidden = true }
            miniPlay.frame = CGRect(x: 4, y: 4, width: 36, height: 36)
            miniClose.frame = CGRect(x: b.width - 40, y: 4, width: 36, height: 36)
            for v in [miniPlay, miniClose] { v.backgroundColor = UIColor.black.withAlphaComponent(0.45); v.layer.cornerRadius = 18 }
            layer.cornerRadius = 10   // (a radius animates with the spring; a mask path would crop it mid-animation)
        } else if style == .mini {
            layer.cornerRadius = 0
            for v in [miniPlay, miniClose] { v.backgroundColor = .clear }
            // the video at the right end (where a pulled-down video lands), title, then play and ✕ beside it
            let vw = (b.height * 16 / 9).rounded(), vx = b.width - vw, bx = vx - 96
            surface.frame = CGRect(x: vx, y: 0, width: vw, height: b.height - 2); poster.frame = surface.frame
            miniTitle.frame = CGRect(x: 14, y: b.height / 2 - 19, width: bx - 18, height: 20)
            miniChannel.frame = CGRect(x: 14, y: b.height / 2 + 1, width: bx - 18, height: 18)
            miniPlay.frame = CGRect(x: bx, y: 0, width: 48, height: b.height)
            miniClose.frame = CGRect(x: bx + 48, y: 0, width: 48, height: b.height)
        } else {
            surface.frame = b; poster.frame = b
            layer.cornerRadius = 0
        }
        preview.frame = surface.frame
        cover?.frame = surface.frame
        applyZoom()
        let showWhy = unavailableOn && (style == .inline || style == .full)
        unavailableBox.isHidden = !showWhy; unavailableDim.isHidden = !showWhy
        if unavailableOn { scrubber.isHidden = true }
        if showWhy {
            unavailableDim.frame = b
            let w = min(b.width - 48, 320)
            unavailableText.preferredMaxLayoutWidth = w - 36
            let s = unavailableBox.systemLayoutSizeFitting(CGSize(width: w, height: UIView.layoutFittingCompressedSize.height), withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel)
            unavailableBox.frame = CGRect(x: b.midX - w / 2, y: b.midY - s.height / 2, width: w, height: s.height)
        }
        let zw = zoomBadge.intrinsicContentSize.width + 24
        zoomBadge.frame = CGRect(x: b.midX - zw / 2, y: style == .full ? max(14, safeAreaInsets.top) : 10, width: zw, height: 30)
        layoutCaption()
        // a Short fills its screen; shrunk above its comments it shows whole (letterboxed), like YouTube
        if style == .short {
            let small = b.height < (window?.bounds.height ?? .infinity) * 0.6
            surface.playerLayer.videoGravity = small ? .resizeAspect : .resizeAspectFill
            poster.contentMode = small ? .scaleAspectFit : .scaleAspectFill
        }
        lineFill.frame = CGRect(x: 0, y: 0, width: line.bounds.width * progress, height: line.bounds.height)
        sponsorPill.isHidden = !(style == .inline || style == .full)
        guard style == .inline || style == .full else { return }
        let full = style == .full
        // Full screen keeps clear of the notch and the home bar.
        let inset = full ? safeAreaInsets : .zero
        let side: CGFloat = full ? max(28, inset.left) : 10, top: CGFloat = full ? max(14, inset.top) : 6
        let right = b.width - (full ? max(28, inset.right) : 10)
        // top row
        minimise.frame = CGRect(x: side - 8, y: top, width: 44, height: 44)
        gear.frame = CGRect(x: right - 40, y: top, width: 44, height: 44)
        cc.frame = CGRect(x: gear.frame.minX - 46, y: top, width: 44, height: 44)
        route.frame = CGRect(x: cc.frame.minX - 46, y: top, width: 44, height: 44)
        #if SIGNAL
        autoplay.frame = CGRect(x: route.frame.minX - 46, y: top, width: 44, height: 44)   // 3.0: the 24 pt loop glyph
        #else
        autoplay.frame = CGRect(x: route.frame.minX - 56, y: top + 9, width: 50, height: 26)
        #endif
        let k = autoplay.bounds.height - 2   // the knob: on the right when on, left when off
        knob.frame = CGRect(x: autoplayOn ? autoplay.bounds.width - k - 1 : 1, y: 1, width: k, height: k)
        knob.layer.cornerRadius = k / 2
        // full screen (the reference): no chevron (a swipe down leaves), the title from the left edge
        minimise.isHidden = full
        let titleX = full ? side : minimise.frame.maxX + 6
        titleLabel.frame = CGRect(x: titleX, y: top + 2, width: autoplay.frame.minX - titleX - 18, height: 24)
        channelLabel.frame = CGRect(x: titleLabel.frame.minX, y: titleLabel.frame.maxY, width: titleLabel.frame.width, height: 18)
        // middle
        let big = max(44, (full ? 68 : 54) * controlScale)
        let small = max(42, (full ? 50 : 42) * controlScale)
        let gap = min(full ? 72.0 : 40.0, max(12, (right - side - big - 2 * small) / 2))
        playPause.frame = CGRect(x: b.midX - big / 2, y: b.midY - big / 2, width: big, height: big)
        prev.frame = CGRect(x: playPause.frame.minX - gap - small, y: b.midY - small / 2, width: small, height: small)
        nextButton.frame = CGRect(x: playPause.frame.maxX + gap, y: b.midY - small / 2, width: small, height: small)
        for v in [playPause, prev, nextButton] { v.layer.cornerRadius = v.bounds.width / 2 }
        fullButton.layer.cornerRadius = fullButton.bounds.width / 2
        // bottom
        if full {
            let barH: CGFloat = 46, bottom = b.height - max(16, inset.bottom)
            let moreWidth = min(176.0, (right - side) * 0.3)
            let actionWidth = min(52.0, (right - side - moreWidth - 20) / CGFloat(actionButtons.count))
            actions.frame = CGRect(x: side, y: bottom - barH, width: CGFloat(actionButtons.count) * actionWidth + 16, height: barH)
            for (i, (bt, _)) in actionButtons.enumerated() { bt.frame = CGRect(x: 8 + CGFloat(i) * actionWidth, y: 0, width: actionWidth, height: barH) }
            actions.layer.mask = nil; actions.layer.cornerRadius = barH / 2
            moreVideos.frame = CGRect(x: right - moreWidth, y: bottom - barH, width: moreWidth, height: barH)
            moreArt.frame = CGRect(x: moreWidth - 6 - 60, y: 6, width: 60, height: barH - 12)
            scrubber.frame = CGRect(x: side, y: actions.frame.minY - 44, width: right - side, height: 40)
            timePill.frame = CGRect(x: side, y: scrubber.frame.minY - 34, width: timePill.intrinsicContentSize.width, height: 28)
            chapterPill.frame = CGRect(x: timePill.frame.maxX + 8, y: timePill.frame.minY, width: min(chapterPill.intrinsicContentSize.width, right - timePill.frame.maxX - 70), height: 28)
            fullButton.frame = CGRect(x: right - 40, y: scrubber.frame.minY - 42, width: 44, height: 44)
        } else {
            scrubber.frame = CGRect(x: 0, y: b.height - 28, width: b.width, height: 28)   // a touch anywhere along it grabs it
            timePill.frame = CGRect(x: side, y: b.height - 60, width: timePill.intrinsicContentSize.width, height: 30)
            chapterPill.frame = CGRect(x: timePill.frame.maxX + 6, y: timePill.frame.minY, width: min(chapterPill.intrinsicContentSize.width, right - timePill.frame.maxX - 60), height: 30)
            fullButton.frame = CGRect(x: right - 38, y: b.height - 66, width: 44, height: 44)
        }
        scrubber.edge = !full
        if sponsorShown != nil { layoutSponsor() }
    }

    private func maskCut(_ v: UIView, _ c: CGFloat) {
        let b = v.bounds, p = UIBezierPath()
        p.move(to: .zero); p.addLine(to: CGPoint(x: b.maxX, y: 0)); p.addLine(to: CGPoint(x: b.maxX, y: b.maxY - c)); p.addLine(to: CGPoint(x: b.maxX - c, y: b.maxY)); p.addLine(to: CGPoint(x: 0, y: b.maxY)); p.close()
        let m = (v.layer.mask as? CAShapeLayer) ?? CAShapeLayer(); m.path = p.cgPath; v.layer.mask = m
    }

    static func icon(_ symbol: String, _ size: CGFloat) -> UIButton {
        let b = UIButton(type: .system)
        b.setImage(UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .bold)), for: .normal)
        b.tintColor = .white
        return b
    }

    static func clock(_ s: Double) -> String {
        let n = max(0, s.isFinite ? Int(s) : 0)
        return n >= 3600 ? String(format: "%d:%02d:%02d", n / 3600, n / 60 % 60, n % 60) : String(format: "%d:%02d", n / 60, n % 60)
    }
}

// The red scrubber: a thin track that grows a red dot while you drag, like YouTube's. On the inline video it sits on the
// very bottom edge (`edge`), in full screen above the action bar.
// Drag only (Signal 2.2): grab the dot or anywhere along the bar and the position moves by how far you drag; a tap never
// jumps it to your finger. The video shows each frame you pass (onScrub), and letting go seeks there (onSeek). Chapters
// split it into segments with small gaps, like YouTube's.
final class Scrubber: UIView {
    var onSeek: ((Double) -> Void)?
    var onScrub: ((Double) -> Void)?
    var edge = true { didSet { setNeedsLayout() } }
    var showDot = true { didSet { if showDot != oldValue { setNeedsLayout() } } }   // hidden: just the thin line
    var chapterStarts: [Double] = [] { didSet { setNeedsLayout() } }
    // "Most replayed": the heatmap rises over the bar while you drag; the label shows over its moment when you're near it
    var heat: [Double] = [] { didSet { setNeedsLayout() } }
    var replayed: [VideoPlayer.Replayed] = [] { didSet { setNeedsLayout() } }
    private let heatLayer = CAShapeLayer()
    private let replayLabel = UILabel()
    private let bar = UIView(), track = UIView(), fill = UIView(), dot = UIView()
    private let gaps = CAShapeLayer()
    private var duration: Double = 0, position: Double = 0, dragging = false
    // 3.0: a sponsor part about to be skipped (or just skipped), green on the bar: fractions of the video
    var segment: (Double, Double)? { didSet { segView.isHidden = segment == nil; setNeedsLayout() } }
    private let segView = UIView()

    override init(frame: CGRect) {
        super.init(frame: frame)
        track.backgroundColor = UIColor.white.withAlphaComponent(0.35)
        fill.backgroundColor = VideoView.red
        dot.backgroundColor = VideoView.red
        bar.addSubview(track); bar.addSubview(fill)
        segView.backgroundColor = UIColor(red: 0, green: 0xD9 / 255, blue: 0x75 / 255, alpha: 1)   // #00D975
        segView.isHidden = true; segView.isUserInteractionEnabled = false
        bar.addSubview(segView)
        for v in [bar, track, fill, dot] { v.isUserInteractionEnabled = false }
        heatLayer.fillColor = UIColor.white.withAlphaComponent(0.3).cgColor
        heatLayer.opacity = 0
        layer.addSublayer(heatLayer)
        replayLabel.font = .systemFont(ofSize: 12, weight: .semibold); replayLabel.textColor = .white; replayLabel.textAlignment = .center
        replayLabel.backgroundColor = UIColor.black.withAlphaComponent(0.6); replayLabel.layer.cornerRadius = 4; replayLabel.clipsToBounds = true
        replayLabel.alpha = 0; replayLabel.isUserInteractionEnabled = false
        addSubview(bar); addSubview(dot); addSubview(replayLabel)
        addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(pan(_:))))
        accessibilityTraits = .adjustable; isAccessibilityElement = true; accessibilityLabel = "Position"
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    // after you let go, the dot stays where you put it until the player gets there (no flick back to the old spot)
    private var heldAt: Double = 0, heldUntil = Date.distantPast
    private func hold(at t: Double) { heldAt = t; heldUntil = Date().addingTimeInterval(1.5) }
    var isDragging: Bool { dragging }
    var shownPosition: Double { position }   // where the dot is: your finger while dragging, held after letting go
    func set(position: Double, duration: Double) {
        self.duration = duration
        if Date() < heldUntil, abs(position - heldAt) > 1 { return }
        if !dragging { self.position = position; setNeedsLayout() }
        accessibilityValue = VideoView.clock(position)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let h: CGFloat = dragging ? 5 : showDot ? 3 : 2, y = edge ? bounds.height - h : bounds.midY - h / 2, w = bounds.width
        bar.frame = CGRect(x: 0, y: y, width: w, height: h)
        track.frame = bar.bounds
        let p = duration > 0 ? CGFloat(min(1, position / duration)) : 0
        fill.frame = CGRect(x: 0, y: 0, width: w * p, height: h)
        if let g = segment { segView.frame = CGRect(x: w * CGFloat(max(0, g.0)), y: 0, width: max(2, w * CGFloat(min(1, g.1) - max(0, g.0))), height: h) }
        // chapter gaps: the bar is drawn only between them
        if duration > 0, chapterStarts.count > 1 {
            let path = UIBezierPath(), gap: CGFloat = 1.5
            var x0: CGFloat = 0
            for s in chapterStarts.dropFirst() where s > 0 && s < duration {
                let x = w * CGFloat(s / duration)
                if x - gap > x0 { path.append(UIBezierPath(rect: CGRect(x: x0, y: 0, width: x - gap - x0, height: h))) }
                x0 = x + gap
            }
            path.append(UIBezierPath(rect: CGRect(x: x0, y: 0, width: max(0, w - x0), height: h)))
            gaps.path = path.cgPath
            bar.layer.mask = gaps
        } else { bar.layer.mask = nil }
        layoutHeat(barTop: y, width: w)
        let d: CGFloat = dragging ? 18 : 12
        dot.isHidden = !(showDot || dragging)
        dot.frame = CGRect(x: max(0, w * p - d / 2), y: (edge ? bounds.height - h / 2 : bounds.midY) - d / 2, width: d, height: d)
        dot.layer.cornerRadius = d / 2
    }

    // The heatmap: a soft hill line over the bar (YouTube scales it between 4 and 40 dp), drawn only while dragging.
    private func layoutHeat(barTop: CGFloat, width w: CGFloat) {
        let on = dragging && heat.count > 1 && duration > 0
        let maxH: CGFloat = edge ? 30 : 38, minH: CGFloat = 3, base = barTop - 2
        if on {
            let p = UIBezierPath(), n = CGFloat(heat.count)
            p.move(to: CGPoint(x: 0, y: base))
            var last = CGPoint(x: 0, y: base - (minH + (maxH - minH) * CGFloat(heat[0])))
            p.addLine(to: last)
            for (i, v) in heat.enumerated() {
                let pt = CGPoint(x: w * (CGFloat(i) + 0.5) / n, y: base - (minH + (maxH - minH) * CGFloat(v)))
                p.addQuadCurve(to: CGPoint(x: (last.x + pt.x) / 2, y: (last.y + pt.y) / 2), controlPoint: last)   // smoothed
                last = pt
            }
            p.addLine(to: CGPoint(x: w, y: last.y)); p.addLine(to: CGPoint(x: w, y: base)); p.close()
            CATransaction.begin(); CATransaction.setDisableActions(true); heatLayer.path = p.cgPath; CATransaction.commit()
        }
        heatLayer.opacity = on ? 1 : 0
        // "Most replayed" over its moment while the drag is inside the range YouTube gives for it
        if on, let m = replayed.first(where: { position >= $0.from && position <= $0.to }) {
            replayLabel.text = m.label
            let lw = replayLabel.intrinsicContentSize.width + 14
            let cx = max(lw / 2, min(w - lw / 2, w * CGFloat(m.at / duration)))
            replayLabel.frame = CGRect(x: cx - lw / 2, y: base - maxH - 26, width: lw, height: 22)
            UIView.animate(withDuration: 0.15) { self.replayLabel.alpha = 1 }
        } else if replayLabel.alpha > 0 {
            UIView.animate(withDuration: 0.15) { self.replayLabel.alpha = 0 }
        }
    }

    // Sideways only: a finger going down near the bottom edge is not a scrub.
    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        if let p = g as? UIPanGestureRecognizer { let v = p.velocity(in: self); return abs(v.x) >= abs(v.y) }
        return super.gestureRecognizerShouldBegin(g)
    }

    // Dragging, like YouTube: from wherever you grab the bar, the position moves by how far you drag (it never jumps
    // to your finger), so a drag anywhere along it nudges from where you are now.
    private var panFrom: Double = 0, scrubChapter = 0
    @objc private func pan(_ g: UIPanGestureRecognizer) {
        guard duration > 0 else { return }
        if g.state == .began { panFrom = position; PlayerFeel.play("select") }
        position = max(0, min(duration, panFrom + Double(g.translation(in: self).x / max(1, bounds.width)) * duration))
        switch g.state {
        case .began, .changed:
            // a tick as you pass from one chapter into the next
            let chapter = chapterStarts.lastIndex { $0 <= position } ?? 0
            if dragging, chapter != scrubChapter { PlayerFeel.play("select") }
            scrubChapter = chapter
            dragging = true; onScrub?(position)
        default: PlayerFeel.play("light"); dragging = false; hold(at: position); onSeek?(position)
        }
        setNeedsLayout()
    }

    override func accessibilityIncrement() { onSeek?(min(duration, position + 10)) }
    override func accessibilityDecrement() { onSeek?(max(0, position - 10)) }
}

// A menu card, like YouTube's: rises from the bottom over a dim backdrop; rows with a check on the left, the value and
// a chevron on the right. Tap outside, or drag it down, to close. Rows that open another menu run after it has closed.
final class PlayerMenu: UIViewController {
    struct Row {
        var title: String
        var value: String? = nil
        var submenu = false
        var checked = false
        var icon: String? = nil      // 2.23: a symbol on the left (the main sheet); sub-sheets keep the check there
        var action: () -> Void
    }

    private let rows: [Row]
    private let header: UIView?
    private let heading: String?
    private let dim = UIView(), card = UIView(), stack = UIStackView()
    private var entered = false, closing = false

    // Shows the card over whatever is on top.
    static func present(rows: [Row], header: UIView? = nil, title: String? = nil) {
        let vc = PlayerMenu(rows: rows, header: header, title: title)
        vc.modalPresentationStyle = .overFullScreen
        vc.modalTransitionStyle = .crossDissolve
        presentOnTop(vc)
    }

    private init(rows: [Row], header: UIView?, title: String?) {
        self.rows = rows
        self.header = header
        self.heading = title
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        dim.frame = view.bounds; dim.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        dim.backgroundColor = UIColor.black.withAlphaComponent(0.5)
        dim.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(close)))
        view.addSubview(dim)

        card.backgroundColor = UIColor(red: 0.11, green: 0.11, blue: 0.105, alpha: 1)
        card.layer.cornerRadius = 16
        card.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
        card.translatesAutoresizingMaskIntoConstraints = false
        card.addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(drag(_:))))
        view.addSubview(card)

        let grab = UIView()
        grab.backgroundColor = UIColor.white.withAlphaComponent(0.3); grab.layer.cornerRadius = 2.5
        grab.translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .vertical
        stack.translatesAutoresizingMaskIntoConstraints = false
        card.addSubview(grab); card.addSubview(stack)
        if let heading {
            let l = UILabel(); l.text = heading; l.textColor = VideoView.bone.withAlphaComponent(0.6)
            l.font = .systemFont(ofSize: 13, weight: .semibold); l.textAlignment = .center
            l.heightAnchor.constraint(equalToConstant: 30).isActive = true
            stack.addArrangedSubview(l)
        }
        if let header { stack.addArrangedSubview(header) }
        for (i, row) in rows.enumerated() { stack.addArrangedSubview(rowView(row, index: i)) }

        // On an iPad the card is a readable width in the middle, not the whole screen
        let cardWidth: NSLayoutConstraint = UIDevice.current.userInterfaceIdiom == .pad
            ? card.widthAnchor.constraint(equalToConstant: 520)
            : card.widthAnchor.constraint(equalTo: view.widthAnchor)
        NSLayoutConstraint.activate([
            card.centerXAnchor.constraint(equalTo: view.centerXAnchor), cardWidth, card.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            grab.topAnchor.constraint(equalTo: card.topAnchor, constant: 8), grab.centerXAnchor.constraint(equalTo: card.centerXAnchor),
            grab.widthAnchor.constraint(equalToConstant: 40), grab.heightAnchor.constraint(equalToConstant: 5),
            stack.topAnchor.constraint(equalTo: grab.bottomAnchor, constant: 10), stack.leadingAnchor.constraint(equalTo: card.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: card.trailingAnchor), stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8),
        ])
    }

    // The card rises once it has its size.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard !entered else { return }
        entered = true
        card.transform = CGAffineTransform(translationX: 0, y: card.bounds.height)
        UIView.animate(withDuration: 0.28, delay: 0, options: [.curveEaseOut]) { self.card.transform = .identity }
    }

    private func rowView(_ row: Row, index: Int) -> UIView {
        let b = UIButton(type: .custom)
        b.tag = index
        b.addTarget(self, action: #selector(tapRow(_:)), for: .touchUpInside)
        b.heightAnchor.constraint(equalToConstant: 54).isActive = true
        let cfg = UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
        let lead = row.icon.flatMap { UIImage(systemName: $0, withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .regular)) }
            ?? (row.checked ? UIImage(systemName: "checkmark", withConfiguration: cfg) : nil)
        let check = UIImageView(image: lead)
        check.tintColor = VideoView.bone; check.contentMode = .center
        check.widthAnchor.constraint(equalToConstant: 26).isActive = true
        let title = UILabel(); title.text = row.title; title.textColor = VideoView.bone; title.font = .systemFont(ofSize: 16, weight: row.icon == nil ? .semibold : .medium)
        let value = UILabel(); value.text = row.value; value.textColor = VideoView.bone.withAlphaComponent(0.6); value.font = .systemFont(ofSize: 15, weight: .medium)
        let chevron = UIImageView(image: row.submenu ? UIImage(systemName: "chevron.right", withConfiguration: cfg) : nil)
        chevron.tintColor = VideoView.bone.withAlphaComponent(0.6)
        let line = UIStackView(arrangedSubviews: [check, title, UIView(), value, chevron])
        line.axis = .horizontal; line.spacing = 12; line.alignment = .center
        line.isUserInteractionEnabled = false
        line.translatesAutoresizingMaskIntoConstraints = false
        b.addSubview(line)
        NSLayoutConstraint.activate([
            line.leadingAnchor.constraint(equalTo: b.leadingAnchor, constant: 20), line.trailingAnchor.constraint(equalTo: b.trailingAnchor, constant: -20),
            line.centerYAnchor.constraint(equalTo: b.centerYAnchor),
        ])
        return b
    }

    @objc private func tapRow(_ b: UIButton) { PlayerFeel.play("select"); dismissMenu(then: rows[b.tag].action) }
    @objc private func close() { dismissMenu(then: nil) }

    private func dismissMenu(then next: (() -> Void)?) {
        guard !closing else { return }
        closing = true
        UIView.animate(withDuration: 0.22, animations: {
            self.card.transform = CGAffineTransform(translationX: 0, y: self.card.bounds.height)
            self.dim.alpha = 0
        }) { _ in
            self.dismiss(animated: false) { next?() }
        }
    }

    @objc private func drag(_ g: UIPanGestureRecognizer) {
        let t = max(0, g.translation(in: view).y)
        switch g.state {
        case .changed: card.transform = CGAffineTransform(translationX: 0, y: t)
        case .ended, .cancelled:
            if t > 90 || g.velocity(in: view).y > 700 { dismissMenu(then: nil) }
            else { UIView.animate(withDuration: 0.2) { self.card.transform = .identity } }
        default: break
        }
    }
}

// The speed sheet's top: the value, a slider with − and +, and the usual speeds as chips (the chosen one is filled).
final class SpeedControl: UIView {
    private static let presets: [(Float, String)] = [(1, "1.0"), (1.25, "1.25"), (1.5, "1.5"), (2, "2.0"), (3, "3.0")]
    private let onChange: (Float) -> Void
    private let value = UILabel(), slider = UISlider()
    private let chips = UIStackView()
    private var current: Float

    init(_ start: Float, onChange: @escaping (Float) -> Void) {
        self.current = start
        self.onChange = onChange
        super.init(frame: .zero)
        value.textColor = VideoView.bone; value.font = .systemFont(ofSize: 30, weight: .bold); value.textAlignment = .center

        slider.minimumValue = 0.25; slider.maximumValue = 3
        slider.minimumTrackTintColor = VideoView.red
        slider.maximumTrackTintColor = UIColor.white.withAlphaComponent(0.25)
        slider.thumbTintColor = .white
        slider.addAction(UIAction { [weak self] _ in self?.set(self?.slider.value ?? 1, fromSlider: true) }, for: .valueChanged)
        let minus = VideoView.icon("minus", 20), plus = VideoView.icon("plus", 20)
        minus.addAction(UIAction { [weak self] _ in self?.set((self?.current ?? 1) - 0.05) }, for: .touchUpInside)
        plus.addAction(UIAction { [weak self] _ in self?.set((self?.current ?? 1) + 0.05) }, for: .touchUpInside)
        let row = UIStackView(arrangedSubviews: [minus, slider, plus])
        row.spacing = 14; row.alignment = .center

        chips.axis = .horizontal; chips.distribution = .fillEqually; chips.spacing = 8
        for (speed, title) in Self.presets {
            let b = UIButton(type: .system)
            b.setTitle(title, for: .normal)
            b.titleLabel?.font = .systemFont(ofSize: 15, weight: .bold)
            b.layer.cornerRadius = 22
            b.heightAnchor.constraint(equalToConstant: 44).isActive = true
            b.addAction(UIAction { [weak self] _ in self?.set(speed) }, for: .touchUpInside)
            chips.addArrangedSubview(b)
        }

        let stack = UIStackView(arrangedSubviews: [value, row, chips])
        stack.axis = .vertical; stack.spacing = 16
        stack.isLayoutMarginsRelativeArrangement = true
        stack.layoutMargins = UIEdgeInsets(top: 8, left: 20, bottom: 14, right: 20)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: topAnchor), stack.bottomAnchor.constraint(equalTo: bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor), stack.trailingAnchor.constraint(equalTo: trailingAnchor),
        ])
        set(start, notify: false)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    private func set(_ v: Float, fromSlider: Bool = false, notify: Bool = true) {
        let s = (min(3, max(0.25, v)) * 20).rounded() / 20   // steps of 0.05
        current = s
        if !fromSlider { slider.value = s }
        value.text = String(format: "%.2f×", s)
        for (i, view) in chips.arrangedSubviews.enumerated() {
            guard let b = view as? UIButton else { continue }
            let on = abs(Self.presets[i].0 - s) < 0.001
            b.backgroundColor = on ? VideoView.bone : UIColor.white.withAlphaComponent(0.12)
            b.setTitleColor(on ? .black : VideoView.bone, for: .normal)
        }
        if notify { onChange(s) }
    }
}

// "More videos" in full screen, like YouTube's: over the video, which keeps playing (the layer is see-through), chips
// to choose a list (All, From <channel>, Related, For you) and a row of cards to swipe through. Tapping one plays it.
// The lists come from the page (Web/video.js sendMoreVideos), already checked in WebShell.
final class MoreVideosView: UIView, UIGestureRecognizerDelegate {
    struct Item { let id, title, channel, meta, duration: String; let art, avatar: URL? }
    struct Section { let title: String; let items: [Item] }

    var onPick: ((String) -> Void)?
    var onClose: (() -> Void)?
    var onPull: ((CGFloat) -> Void)?         // 2.40: how open while pulled down (1 open, 0 gone): the video settles with it
    var onPullClose: ((CGFloat) -> Void)?    // let go far enough: close, carrying on at this speed
    var travel: CGFloat = 400                // how far down counts as all the way (VideoView's moreTravel)
    private var sections: [Section] = []
    private var chosen = 0
    private let shade = CAGradientLayer()
    private let title = UILabel(), close = VideoView.icon("xmark", 20)
    private let chips = UIScrollView(), cards = UIScrollView()
    // 2.38: pulling down anywhere on it closes it, following your finger (sideways still scrolls the cards)
    private lazy var closePan = UIPanGestureRecognizer(target: self, action: #selector(pulled(_:)))

    override init(frame: CGRect) {
        super.init(frame: frame)
        closePan.delegate = self
        addGestureRecognizer(closePan)
        shade.colors = [UIColor.black.withAlphaComponent(0.8).cgColor, UIColor.black.withAlphaComponent(0.45).cgColor, UIColor.black.withAlphaComponent(0.8).cgColor]
        layer.addSublayer(shade)
        title.text = "More videos"; title.textColor = VideoView.bone; title.font = VideoView.display(24)
        #if SIGNAL
        title.textColor = .white; title.font = .systemFont(ofSize: 24, weight: .heavy)
        close.tintColor = VideoView.red   // the yellow ✕, like the search pages
        #endif
        close.accessibilityLabel = "Close"
        close.addAction(UIAction { [weak self] _ in self?.onClose?() }, for: .touchUpInside)
        chips.showsHorizontalScrollIndicator = false
        cards.showsHorizontalScrollIndicator = false
        cards.decelerationRate = .fast
        for v in [title, close, chips, cards] as [UIView] { addSubview(v) }
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        guard g === closePan else { return super.gestureRecognizerShouldBegin(g) }
        let v = closePan.velocity(in: self)
        return v.y > 0 && v.y > abs(v.x)
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool { g === closePan }

    @objc private func pulled(_ g: UIPanGestureRecognizer) {
        let t = g.translation(in: self), v = g.velocity(in: self)
        switch g.state {
        case .began:
            // the cards and chips stop scrolling: this is a pull, not a scroll
            for sv in [cards, chips] { sv.panGestureRecognizer.isEnabled = false; sv.panGestureRecognizer.isEnabled = true }
        case .changed:
            // 2.40: one for one, solid (no fade), with a little give if pushed up past open
            let d = t.y >= 0 ? t.y : t.y * 0.15
            transform = CGAffineTransform(translationX: 0, y: d)
            onPull?(1 - max(0, d) / max(1, travel))
        case .ended where (t.y > travel / 4 && v.y > -300) || v.y > 500:
            onPullClose?(max(0, v.y))   // VideoView.hideMore carries on down from here at the finger's speed
        default:
            UIView.animate(withDuration: 0.38, delay: 0, usingSpringWithDamping: 0.86, initialSpringVelocity: 0, options: [.allowUserInteraction, .beginFromCurrentState]) {
                self.transform = .identity; self.onPull?(1)
            }
        }
    }

    func show(_ list: [Section]) {
        sections = list.filter { !$0.items.isEmpty }
        chosen = 0
        build()
    }

    private func build() {
        chips.subviews.forEach { $0.removeFromSuperview() }
        for (i, s) in sections.enumerated() {
            let b = CutButton(type: .system)
            b.setTitle(s.title, for: .normal)
            b.titleLabel?.font = .systemFont(ofSize: 15, weight: .semibold)
            b.contentEdgeInsets = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 16)
            let on = i == chosen
            #if SIGNAL
            // 2.41 (Nozza): Home's filters: yellow capsule with black text when chosen; the others dark with a thin yellow
            // outline and yellow text (the profile's buttons), so they read over the video
            b.round = true
            b.titleLabel?.font = .systemFont(ofSize: 15, weight: .bold)
            b.backgroundColor = on ? VideoView.red : UIColor(red: 0x13 / 255, green: 0x10 / 255, blue: 0x1E / 255, alpha: 0.85)
            b.setTitleColor(on ? UIColor(white: 0.063, alpha: 1) : VideoView.red, for: .normal)
            b.layer.borderColor = VideoView.red.cgColor; b.layer.borderWidth = on ? 0 : 1.5
            #else
            b.backgroundColor = on ? VideoView.bone : UIColor.white.withAlphaComponent(0.16)
            b.setTitleColor(on ? .black : VideoView.bone, for: .normal)
            #endif
            b.addAction(UIAction { [weak self] _ in self?.chosen = i; self?.build() }, for: .touchUpInside)
            chips.addSubview(b)
        }
        cards.subviews.forEach { $0.removeFromSuperview() }
        if sections.indices.contains(chosen) {
            for item in sections[chosen].items {
                let c = MoreCard(item)
                c.addAction(UIAction { [weak self] _ in self?.onPick?(item.id) }, for: .touchUpInside)
                cards.addSubview(c)
            }
        }
        cards.contentOffset = .zero
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let inset = safeAreaInsets, side = max(28, inset.left), top = max(14, inset.top)
        CATransaction.begin(); CATransaction.setDisableActions(true); shade.frame = bounds; CATransaction.commit()
        title.frame = CGRect(x: side, y: top, width: bounds.width - side * 2 - 50, height: 34)
        close.frame = CGRect(x: bounds.width - max(28, inset.right) - 40, y: top - 5, width: 44, height: 44)
        var x: CGFloat = 0
        for b in chips.subviews {
            let w = (b as? UIButton)?.intrinsicContentSize.width ?? 80
            b.frame = CGRect(x: x, y: 0, width: w, height: 38)
            x += w + 10
        }
        chips.frame = CGRect(x: side, y: title.frame.maxY + 14, width: bounds.width - side, height: 38)
        chips.contentSize = CGSize(width: x, height: 38)
        let w = min(420, (bounds.width - side) * 0.4), h = w * 9 / 16 + 66
        cards.frame = CGRect(x: 0, y: min(chips.frame.maxY + 18, bounds.height - h - max(10, inset.bottom)), width: bounds.width, height: h)
        x = side
        for c in cards.subviews {
            c.frame = CGRect(x: x, y: 0, width: w, height: h)
            x += w + 20
        }
        cards.contentSize = CGSize(width: x + side - 20, height: h)
    }
}

// One card: the picture (with its length), then the channel's picture, the title, and channel · views · when.
final class MoreCard: UIButton {
    private let thumb = UIImageView(), length = UILabel(), avatar = UIImageView(), name = UILabel(), meta = UILabel()

    init(_ item: MoreVideosView.Item) {
        super.init(frame: .zero)
        thumb.contentMode = .scaleAspectFill; thumb.clipsToBounds = true
        thumb.backgroundColor = UIColor.white.withAlphaComponent(0.08)
        length.text = " \(item.duration) "; length.isHidden = item.duration.isEmpty
        length.font = .monospacedDigitSystemFont(ofSize: 12, weight: .bold); length.textColor = .white
        length.backgroundColor = UIColor.black.withAlphaComponent(0.75)
        avatar.contentMode = .scaleAspectFill; avatar.clipsToBounds = true; avatar.backgroundColor = VideoView.red
        name.text = item.title; name.textColor = VideoView.bone; name.font = .systemFont(ofSize: 16, weight: .semibold)
        meta.text = [item.channel, item.meta].filter { !$0.isEmpty }.joined(separator: " · ")
        meta.textColor = VideoView.bone.withAlphaComponent(0.65); meta.font = .systemFont(ofSize: 13)
        for v in [thumb, length, avatar, name, meta] as [UIView] { v.isUserInteractionEnabled = false; addSubview(v) }
        accessibilityLabel = item.title
        ImageLoader.load(item.art, into: thumb)
        ImageLoader.load(item.avatar, into: avatar)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width, th = (w * 9 / 16).rounded()
        thumb.frame = CGRect(x: 0, y: 0, width: w, height: th)
        cutCorner(thumb, 12)
        length.sizeToFit()
        length.frame = CGRect(x: w - length.bounds.width - 8, y: th - 28, width: length.bounds.width, height: 20)
        avatar.frame = CGRect(x: 0, y: th + 14, width: 40, height: 40); avatar.layer.cornerRadius = 20
        name.frame = CGRect(x: 52, y: th + 12, width: w - 52, height: 22)
        meta.frame = CGRect(x: 52, y: th + 36, width: w - 52, height: 18)
    }

    override var isHighlighted: Bool { didSet { alpha = isHighlighted ? 0.6 : 1 } }
}

// Signal's cut corner (bottom right) on any view.
func cutCorner(_ v: UIView, _ c: CGFloat) {
    let b = v.bounds, p = UIBezierPath()
    p.move(to: .zero); p.addLine(to: CGPoint(x: b.maxX, y: 0)); p.addLine(to: CGPoint(x: b.maxX, y: b.maxY - c))
    p.addLine(to: CGPoint(x: b.maxX - c, y: b.maxY)); p.addLine(to: CGPoint(x: 0, y: b.maxY)); p.close()
    let m = (v.layer.mask as? CAShapeLayer) ?? CAShapeLayer()
    m.path = p.cgPath
    v.layer.mask = m
}

// What your finger feels in the player and on the pages: taps and actions only, never the music or the video. The generators
// are kept and warmed up, so it is felt at the touch; two for the same moment (the page's and the player's) are felt once.
enum PlayerFeel {
    private static let impacts: [String: UIImpactFeedbackGenerator] = ["light": .init(style: .light), "medium": .init(style: .medium), "soft": .init(style: .soft), "rigid": .init(style: .rigid)]
    private static let selection = UISelectionFeedbackGenerator(), notice = UINotificationFeedbackGenerator()
    private static var last = 0.0
    static func play(_ name: String) {
        let now = CACurrentMediaTime()
        guard now - last > 0.06 else { return }
        last = now
        switch name {
        case "select": selection.selectionChanged(); selection.prepare()
        case "success": notice.notificationOccurred(.success)
        case "warning": notice.notificationOccurred(.warning)
        case "error": notice.notificationOccurred(.error)
        default:
            guard let g = impacts[name] ?? impacts["light"] else { return }
            g.impactOccurred(); g.prepare()
        }
    }
}

// Pictures for the cards, kept in memory while the app runs.
enum ImageLoader {
    private static let cache = NSCache<NSURL, UIImage>()
    static func load(_ url: URL?, into view: UIImageView) {
        guard let url, url.scheme == "https" else { return }
        if let image = cache.object(forKey: url as NSURL) { view.image = image; return }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            guard let data, let raw = UIImage(data: data) else { return }
            let image = raw.preparingForDisplay() ?? raw   // decoded here, not in the middle of a scroll
            cache.setObject(image, forKey: url as NSURL)
            DispatchQueue.main.async { view.image = image }
        }.resume()
    }
}

// Shows a screen over whatever is on top (the web view, or a sheet).
func presentOnTop(_ vc: UIViewController, done: (() -> Void)? = nil) {
    let root = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
    var top = root
    while let next = top?.presentedViewController { top = next }
    top?.present(vc, animated: true, completion: done)
}


// YouTube's HLS stream list starts with 240p, and iOS starts playing on the first entry, then climbs: videos opened
// blurry. This hands AVPlayer the same list with its best H.264 entry up to 720p moved first (every iPhone decodes H.264
// in hardware), so the first seconds are already HD; iOS still steps down by itself on a slow network. Only the top-level
// list comes through here (once per video): its entries are full https addresses, which AVPlayer loads directly.
final class HDFirstLoader: NSObject, AVAssetResourceLoaderDelegate {
    static let shared = HDFirstLoader()
    static let scheme = "signalhls"
    private let queue = DispatchQueue(label: "signal.hdfirst")

    func asset(for url: URL, maxHeight: Int = 720) -> AVURLAsset {
        guard var c = URLComponents(url: url, resolvingAgainstBaseURL: false), c.scheme == "https" else { return AVURLAsset(url: url) }
        c.scheme = maxHeight == 720 ? Self.scheme : "\(Self.scheme)-\(maxHeight)"
        guard let custom = c.url else { return AVURLAsset(url: url) }
        let asset = AVURLAsset(url: custom)
        asset.resourceLoader.setDelegate(self, queue: queue)
        return asset
    }

    func resourceLoader(_ loader: AVAssetResourceLoader, shouldWaitForLoadingOfRequestedResource request: AVAssetResourceLoadingRequest) -> Bool {
        guard let u = request.request.url, var c = URLComponents(url: u, resolvingAgainstBaseURL: false) else { return false }
        guard let scheme = c.scheme, scheme == Self.scheme || scheme.hasPrefix(Self.scheme + "-") else { return false }
        let maxHeight = Int(scheme.dropFirst(Self.scheme.count + 1)) ?? 720
        c.scheme = "https"
        guard let real = c.url else { return false }
        var req = URLRequest(url: real, timeoutInterval: 15)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: req) { data, response, error in
            guard let data, ((response as? HTTPURLResponse)?.statusCode ?? 0) < 400, let text = String(data: data, encoding: .utf8) else {
                request.finishLoading(with: error ?? URLError(.badServerResponse)); return
            }
            request.dataRequest?.respond(with: Data(Self.hdFirst(text, maxHeight: maxHeight).utf8))
            request.finishLoading()
        }.resume()
        return true
    }

    // The list with its best H.264 entry (height up to maxHeight, then bandwidth) moved to be the first entry; nothing else changes.
    static func hdFirst(_ text: String, maxHeight: Int = 720) -> String {   // 720p: HD, about half 1080p's first download; it climbs from there
        var lines = text.components(separatedBy: "\n")
        let entries = lines.indices.filter { lines[$0].hasPrefix("#EXT-X-STREAM-INF") && $0 + 1 < lines.count && !lines[$0 + 1].hasPrefix("#") }
        guard let first = entries.first else { return text }
        func number(_ line: String, _ pattern: String) -> Int {
            guard let r = line.range(of: pattern, options: .regularExpression) else { return 0 }
            return Int(line[r].split(whereSeparator: { $0 == "x" || $0 == "=" }).last ?? "") ?? 0
        }
        // the shorter side: upright Shorts (720x1280) are "720p" too (comparing heights picked a tiny stream for Shorts)
        let height = { (i: Int) -> Int in
            guard let r = lines[i].range(of: #"RESOLUTION=\d+x\d+"#, options: .regularExpression) else { return 0 }
            let wh = lines[i][r].dropFirst("RESOLUTION=".count).split(separator: "x").compactMap { Int($0) }
            return wh.count == 2 ? min(wh[0], wh[1]) : 0
        }
        let bandwidth = { (i: Int) -> Int in number(lines[i], #"BANDWIDTH=\d+"#) }
        guard let best = entries.filter({ lines[$0].contains("avc1") && height($0) > 0 && height($0) <= maxHeight })
                .max(by: { (height($0), bandwidth($0)) < (height($1), bandwidth($1)) }), best != first else { return text }
        let block = [lines[best], lines[best + 1]]
        lines.removeSubrange(best...(best + 1))
        lines.insert(contentsOf: block, at: first)
        return lines.joined(separator: "\n")
    }
}

// iPhone full screen (VideoPlayer.enterFull): a landscape screen of its own over the app, so iOS's own bars and swipe-home
// are landscape too while the app underneath stays upright. Turning it upright again leaves full screen.
final class FullVideoController: UIViewController {
    var onLayout: (() -> Void)?
    var onTurned: ((CGSize) -> Void)?
    override func loadView() { view = UIView(); view.backgroundColor = .black }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .allButUpsideDown }
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); onLayout?() }
    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.onTurned?(size) }
    }
}
