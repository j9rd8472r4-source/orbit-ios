import AVKit
import UIKit
import WebKit

// Signal's player, with YouTube's engine in it. How it looks and moves is Signal's own (VideoView and the effects, copied
// by views.js; the places, springs and menus below follow Orbit/VideoPlayer.swift). The picture is YouTube's player view,
// held by Signal all the time (Surface.swift, Engine keepPicture); YouTube's own page never shows.
final class VideoPlayer: NSObject {
    struct Info { let id: String, title: String, channel: String; let art: URL?; var generation: Int? }
    struct Replayed { let from: Double; let to: Double; let at: Double; let label: String }
    struct Storyboard { let urls: [URL]; let w: Int; let h: Int; let count: Int; let cols: Int; let rows: Int; let interval: Double }
    struct CaptionTrack { let url: URL; let lang: String; let name: String; let asr: Bool; let translatable: Bool }
    struct CaptionLang { let code: String; let name: String }
    enum Mode: String { case watch, mini, short, hidden }

    let view = VideoView()
    private unowned let host: LayerController
    private let engine = SLEngine.shared
    private var playback: Playback { host.playback }
    private var web: PageView { host.web }
    private(set) var mode = Mode.hidden
    private(set) var info: Info?
    private var active: Bool { info != nil }
    private var rect = CGRect.zero, watchRect = CGRect.zero   // the page's word on where; the last one for its watch page
    private var expandTry = 0
    private let isPad = UIDevice.current.userInterfaceIdiom == .pad
    private var padFull = false
    private(set) var fullController: FullVideoController?
    private var settleAt = 0.0
    private(set) var unavailable: String?
    private var pipOn = false, showing = false, ad = false

    init(_ host: LayerController) {
        self.host = host
        super.init()
        view.isHidden = true
        view.tag = PageView.floatTag
        view.onLoaderDrawn = { [weak self] in self?.report("loaderDrawn") }
        view.onAction = { [weak self] in self?.handle($0) }
        view.miniTarget = { [weak self] in self?.miniRect() ?? .zero }
        UIDevice.current.beginGeneratingDeviceOrientationNotifications()
        NotificationCenter.default.addObserver(forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            // sideways on its watch page = full screen, the way the phone is held (upright again: FullVideoController)
            guard let self, !self.isPad, let side = Self.side(for: UIDevice.current.orientation), self.active, self.mode == .watch,
                  !self.pipOn, self.host.view.window?.isHidden == false else { return }
            self.enterFull(side)
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in self?.cameBack() }
    }

    // Back from another app: the floating window flies into the player's place, so the place shows the video from the start.
    private func cameBack() {
        backAt = CACurrentMediaTime()
        guard pipOn else { return }
        pipOn = false
        report("pip", ["on": false])
        layout(animated: false)
    }

    private func report(_ event: String, _ extra: [String: Any] = [:]) {
        guard let info else { return }
        var e: [String: Any] = ["event": event, "id": info.id]
        if playback.current?.started == true { e["position"] = playback.position; e["duration"] = playback.duration; e["playing"] = playback.playing }
        if let g = info.generation { e["generation"] = g }
        host.bridge.video(e.merging(extra) { _, new in new })
    }

    // MARK: a video

    // Where the picture you tapped is on the page: the player grows out of it.
    struct Origin { let rect: CGRect; let radius: CGFloat }

    // You tapped it: the player is there at once, with its picture, before YouTube has answered.
    func begin(_ new: Info, live: Bool = false, from origin: Origin? = nil) {
        if let info, info.id == new.id, info.generation == new.generation, new.generation != nil, unavailable == nil { view.setLive(live); return }
        // the picture as it is on the glass right now, before anything moves
        let grows = origin != nil && fullController == nil && !padFull && !UIAccessibility.isReduceMotionEnabled
        let picture = grows ? origin.flatMap { web.resizableSnapshotView(from: $0.rect, afterScreenUpdates: false, withCapInsets: .zero) } : nil
        cancelStoryboard()
        info = new
        showing = false; ad = false; scrubbing = false; wished = nil
        seekBase = (0, .distantPast)
        skipped = []; kept = []; lastSkip = nil
        unavailable = nil; view.setUnavailable(nil)
        view.sponsorCountdown(nil, kind: "")
        view.setTitle(new.title, channel: new.channel)
        view.setLive(live)
        view.showPreview(nil)
        view.showStartupPoster(true)
        view.setChapters(chaptersFor.id == new.id ? chaptersFor.list : [])
        view.setMoreArt(upNextFor.id == new.id ? upNextFor.url : nil)
        view.setHeat(heatFor.id == new.id ? heatFor.heat : [], heatFor.id == new.id ? heatFor.marks : [])
        if captions.id != new.id { captions = ("", [], []) }
        captionsOff(remember: false)
        if captions.id == new.id, captionsWanted, let t = defaultTrack() { useTrack(t, translate: nil, announce: false) }
        if mode == .hidden || grows {
            if watchRect.width > 10 { watchRect.size.height = boxHeights[new.id] ?? (watchRect.width * 9 / 16).rounded() }
            mode = .watch; rect = watchRect
        }
        view.surface.aspect = mode == .short ? 9 / 16 : 16 / 9
        engine.place = view.surface.stage
        view.update(position: 0, duration: 0, playing: true, buffering: true)
        view.openQuietly()
        loadArtwork(new.art, for: new.id)
        layout(animated: false)
        if grows, let origin { view.grow(from: origin.rect, radius: origin.radius, cover: picture) { layout(animated: true) } }
    }

    // the number the page knows this start by, when YouTube began it
    func number(_ id: String, _ generation: Int?) { if info?.id == id { info?.generation = generation } }

    // It isn't playing any more.
    func end() {
        guard active else { return }
        cancelStoryboard()
        info = nil; unavailable = nil
        mode = .hidden; pipOn = false; padFull = false
        view.setUnavailable(nil); view.setBuffering(false); view.setPip(false)
        view.sponsorCountdown(nil, kind: "")
        captionsOff(remember: false)
        if fullController != nil { finishFull() }
        layout(animated: false)
        engine.place = nil
    }

    // A video that can't play: the player says why, and still goes small, full screen, and away like any other.
    func showUnavailable(_ new: Info, message: String) {
        playback.drop()
        unavailable = nil
        info = nil
        begin(new)
        unavailable = message
        engine.place = nil
        view.showStartupPoster(false)
        view.setBuffering(false)
        view.setUnavailable(message)
        view.endQuiet(showing: true)
        view.update(position: 0, duration: 0, playing: false, buffering: false)
        view.showControls(true)
    }

    // The first moment there is really something to see: the thumbnail and the loader go.
    private func show() {
        showing = true
        view.showStartupPoster(false)
        view.setBuffering(false)
        if speed != 1 { engine.setSpeed(speed) }
        if quality > 0 { engine.setQuality(quality) }
        askDetails()
    }

    // Ten times a second.
    private var toldAt = 0.0, toldPlaying = false, backAt = 0.0
    func look(_ now: Double) {
        guard active, unavailable == nil else { return }
        let s = playback
        if !showing, let v = s.current, v.id == info?.id, v.there, v.started || s.position > 0 && s.playing, engine.pictureReady || now - s.startedAt > 1.5 && v.started { show() }
        let size = engine.pictureSize
        if showing, size.width > 10, size.height > 10 { view.surface.aspect = min(4, max(0.25, size.width / size.height)); tellShape() }
        // YouTube's own ad has YouTube's own buttons (Skip): they show and work while it plays
        if ad != s.adPlaying {
            ad = s.adPlaying
            engine.showsOwnControls = ad
            view.surface.isUserInteractionEnabled = ad
            if ad { view.showStartupPoster(false); view.showControls(false) }
        }
        let pip = s.pip && now > backAt + 1
        if pip != pipOn {
            pipOn = pip
            report("pip", ["on": pip])
            layout(animated: !pip)
        }
        if let w = wished, now > w.until || w.playing == s.playing { wished = nil }
        if !scrubbing, !ad, now - toldAt > 0.24 || toldPlaying != playing { toldAt = now; toldPlaying = playing; showTime() }
        tickCaptions(s.position)
        skipSegment()
        if now > settleAt, settleAt > 0, !view.dragging { settleAt = 0; view.surface.settle(small: mode == .mini) }
        engine.keepPicture()
    }

    // The page makes the player's box the video's own shape, like YouTube's, and moves what's under it (experimental.js).
    private var told: (id: String, shape: CGFloat) = ("", 0)
    private var boxHeights: [String: CGFloat] = [:]   // how high the box was for each video, for opening it again
    private func tellShape() {
        guard let info, !ad, mode != .short, mode != .hidden else { return }
        let shape = view.surface.aspect
        if told.id == info.id, abs(told.shape - shape) < 0.01 { return }
        told = (info.id, shape)
        host.bridge.shape(info.id, Double(shape))
    }

    // what a tap asked for shows at once, YouTube follows a moment later
    private var wished: (playing: Bool, until: Double)?
    private var playing: Bool { wished?.playing ?? (showing ? playback.playing : true) }
    private func showTime() {
        let s = playback
        view.update(position: showing ? s.position : 0, duration: showing ? s.duration : 0, playing: playing, buffering: !showing || (playing && s.stalled), behindLive: s.current?.live == true ? 0 : nil)
    }

    // MARK: the places

    func setLayout(_ new: Mode, rect: CGRect) {
        if new == .mini, mode == .watch { startMiniBottomRight() }
        if new == .short, mode != .short, !showing { view.surface.aspect = 9 / 16 }
        mode = new
        expandTry += 1   // the page has answered
        if new != .watch { padFull = false; if fullController != nil { finishFull() } }
        if rect.width > 10, rect.height > 10 { self.rect = rect; if new == .watch { watchRect = rect; if let info { boxHeights[info.id] = rect.height } } }
        layout(animated: true)
    }

    // Signal's small player, once you've moved or resized it: its corner and width (kept between launches)
    private var miniPlace: (right: Bool, bottom: Bool, width: CGFloat)? = {
        guard let a = UserDefaults.standard.array(forKey: "SignalExperimental.MiniPlace") as? [Double], a.count == 3 else { return nil }
        return (a[0] > 0, a[1] > 0, CGFloat(a[2]))
    }() { didSet { if let p = miniPlace { UserDefaults.standard.set([p.right ? 1.0 : 0, p.bottom ? 1.0 : 0, Double(p.width)], forKey: "SignalExperimental.MiniPlace") } } }
    private var lastMini = CGRect.zero
    private static let miniLift: CGFloat = 44
    private var stashedRight: Bool?
    private var fling = CGPoint.zero

    private func placedMini() -> CGRect? {
        guard let p = miniPlace else { return nil }
        let b = web.bounds, ins = web.safeAreaInsets
        let w = min(max(p.width, b.width * 0.36), b.width - 16), h = (w * 9 / 16).rounded()
        let top = ins.top + 8, bottom = b.height - ins.bottom - Self.miniLift - h
        return CGRect(x: p.right ? b.width - 8 - w : 8, y: p.bottom ? max(top, bottom) : top, width: w, height: h)
    }
    private func miniRect() -> CGRect {
        if let placed = placedMini() { return placed }
        let b = web.bounds
        if lastMini.width > 0, lastMini.maxX <= b.width + 1, lastMini.maxY <= b.height { return lastMini }
        let w = isPad ? 360 : (b.width * 0.5).rounded(), h = (w * 9 / 16).rounded()
        return CGRect(x: b.width - (isPad ? 16 : 8) - w, y: b.height - web.safeAreaInsets.bottom - Self.miniLift - h, width: w, height: h)
    }
    private func startMiniBottomRight() {
        lastMini = .zero
        if let p = miniPlace, !(p.right && p.bottom) { miniPlace = (true, true, p.width) }
    }
    private func miniMoved(_ r: CGRect) {
        let b = web.bounds, v = view.miniFling
        view.miniFling = .zero
        fling = v
        let fast = hypot(v.x, v.y) > 250
        let c = CGPoint(x: r.midX + (fast ? v.x * 0.15 : 0), y: r.midY + (fast ? v.y * 0.15 : 0))
        // pushed a third of the way past a side, or flicked hard sideways while already there: it tucks away
        let sideways = abs(v.x) > abs(v.y) * 1.5 && abs(v.x) > 1300
        let outRight = r.maxX > b.width + r.width * 0.33 || (sideways && v.x > 0 && r.maxX > b.width - 12)
        let outLeft = r.minX < -r.width * 0.33 || (sideways && v.x < 0 && r.minX < 12)
        PlayerFeel.play(outRight || outLeft ? "rigid" : "soft")
        if outRight || outLeft { stashedRight = outRight }
        else { miniPlace = (c.x > b.midX, c.y > b.midY, min(max(r.width, b.width * 0.36), b.width - 16)) }
        layout(animated: true)
    }

    private lazy var stashTab: UIButton = {
        let b = UIButton(type: .system)
        b.tintColor = VideoView.red
        b.backgroundColor = UIColor(red: 0x13 / 255, green: 0x10 / 255, blue: 0x1E / 255, alpha: 0.94)
        b.layer.borderColor = VideoView.red.withAlphaComponent(0.9).cgColor; b.layer.borderWidth = 1.3
        b.layer.cornerRadius = 10
        b.accessibilityLabel = "Show the video"
        b.tag = PageView.floatTag
        b.addAction(UIAction { [weak self] _ in self?.unstash() }, for: .touchUpInside)
        b.addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(stashPulled(_:))))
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
        PlayerFeel.play("medium")
        layout(animated: true)
    }
    private func placeStashTab(_ card: CGRect?) {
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

    // A Short sits behind the page, which is see-through there; everything else sits on top of the page.
    private func placeBehind(_ behind: Bool) {
        if behind, view.superview !== host.view { host.view.insertSubview(view, belowSubview: web) }
        else if !behind, view.superview !== web { web.addSubview(view) }
    }

    func layout(animated: Bool) {
        settleAt = CACurrentMediaTime() + 0.6
        let b = web.bounds
        // floating outside the app: the box on the watch page stays, with a mark; the small card stays while you leave
        let pipBox = pipOn && mode == .watch, pipAway = pipOn && mode == .mini && UIApplication.shared.applicationState != .active
        view.setPip(pipBox)
        guard active, mode != .hidden, !pipOn || pipBox || pipAway else {
            stashedRight = nil; placeStashTab(nil)
            if fullController == nil { placeBehind(false) }
            view.isHidden = true
            return
        }
        if fullController != nil || mode != .mini { stashedRight = nil; placeStashTab(nil) }
        if mode == .short {
            placeBehind(true)
            view.isHidden = false
            view.style = .short
            let target = web.convert(rect, to: host.view)
            // comments open: it glides up into the space above them (and back)
            if animated, !view.frame.isEmpty, view.frame != target {
                UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.9, initialSpringVelocity: 0, options: [.beginFromCurrentState]) { self.view.frame = target; self.view.layoutIfNeeded() }
            } else { view.transform = .identity; view.frame = target; view.layoutIfNeeded() }
            return
        }
        if let fc = fullController {
            if view.superview !== fc.view { fc.view.addSubview(view) }
            view.isHidden = false
            if view.dragging { return }   // the pull owns where it is
            view.transform = .identity
            view.frame = fc.view.bounds
            view.style = .full
            view.layoutIfNeeded()
            return
        }
        placeBehind(false)
        let style: VideoView.Style, frame: CGRect
        if mode == .watch, padFull { style = .full; frame = b }
        else if mode == .mini {
            style = .mini
            var f = placedMini() ?? CGRect(x: max(0, rect.minX), y: rect.minY, width: min(rect.width, b.width), height: rect.height)
            lastMini = f
            if let right = stashedRight { f.origin.x = right ? b.width + 8 : -f.width - 8 }
            frame = f
        } else {
            style = .inline
            let fits = rect.width > 100 && rect.width <= b.width + 1 && rect.height > rect.width * 9 / 16 - 3 && rect.height < rect.width * 1.25 + 3 && rect.minY < b.height / 2
            let w = b.width >= 1100 ? b.width - 418 : b.width   // the page's video column (app.css --wcol)
            frame = fits ? rect : CGRect(x: 0, y: web.safeAreaInsets.top, width: w, height: (w * 9 / 16).rounded())
        }
        if view.dragging, style == view.style { return }   // the finger owns where it is
        view.isHidden = false
        web.bringSubviewToFront(view)
        placeStashTab(style == .mini ? frame : nil)
        view.baseRotation = 0; view.fullInsets = nil
        let apply = { self.view.transform = .identity; self.view.frame = frame; self.view.style = style; self.view.layoutIfNeeded() }
        let speed = fling; fling = .zero
        if style == view.style, frame == view.frame, view.transform == .identity { view.layoutIfNeeded(); return }   // already there, or on its way
        guard animated, !view.frame.isEmpty, !UIAccessibility.isReduceMotionEnabled else { return UIView.performWithoutAnimation(apply) }
        if view.style != style, view.style == .inline || view.style == .mini, style != .full {
            UIView.animate(withDuration: 0.32, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseOut], animations: apply)
        } else if style == .inline, view.style == .inline, view.frame.minX == frame.minX, view.frame.width == frame.width {
            // only its height changes, with the video's shape: together with the page under it (experimental.css)
            UIView.animate(withDuration: 0.32, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseOut], animations: apply)
        } else if style == .mini, view.style == .mini {
            // from where you let go it carries on at your finger's speed and eases into place, without a bounce
            let from = CGPoint(x: view.frame.midX, y: view.frame.midY), to = CGPoint(x: frame.midX, y: frame.midY), d = hypot(to.x - from.x, to.y - from.y)
            let along = d > 1 ? (speed.x * (to.x - from.x) + speed.y * (to.y - from.y)) / d : 0
            UIView.animate(withDuration: 0.5, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: d > 1 ? min(8, max(0, along / d)) : 0, options: [.beginFromCurrentState, .allowUserInteraction], animations: apply)
        } else {
            UIView.animate(withDuration: 0.42, delay: 0, usingSpringWithDamping: 0.88, initialSpringVelocity: 0.2, options: [.beginFromCurrentState, .allowUserInteraction], animations: apply)
        }
    }

    // MARK: full screen

    private static func side(for o: UIDeviceOrientation) -> UIInterfaceOrientationMask? {
        switch o { case .landscapeLeft: return .landscapeRight; case .landscapeRight: return .landscapeLeft; default: return nil }
    }
    // A landscape screen of its own over the page, so the page underneath stays upright and is never laid out sideways.
    private func enterFull(_ side: UIInterfaceOrientationMask) {
        guard fullController == nil, active else { return }
        let fc = FullVideoController()
        fc.modalPresentationStyle = .fullScreen
        fc.loadViewIfNeeded()
        fc.view.frame = web.bounds
        fc.onLayout = { [weak self, weak fc] in if let self, let fc, self.fullController === fc { self.layout(animated: false) } }
        fc.onTurned = { [weak self, weak fc] size in
            guard let self, let fc, self.fullController === fc, size.width < size.height else { return }
            // turned back sideways before this turn was over: it stays full screen
            if let side = Self.side(for: UIDevice.current.orientation) { self.turn(fc, side) } else { self.finishFull() }
        }
        fullController = fc
        view.quietDuringTurn()
        layout(animated: false)   // the video moves into it
        host.top.present(fc, animated: false) {
            self.engine.landscape = true
            self.turn(fc, side)
        }
    }
    private func turn(_ fc: FullVideoController, _ side: UIInterfaceOrientationMask) {
        fc.setNeedsUpdateOfSupportedInterfaceOrientations()
        fc.view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: side)) { NSLog("Signal: turning failed: \($0.localizedDescription)") }
    }
    // Leaving: the video starts from where it is on the glass and springs into its box as the page turns into place.
    func finishFull() {
        guard let fc = fullController else { return }
        view.quietDuringTurn()
        fullController = nil
        let space = view.window?.screen.fixedCoordinateSpace, vb = view.bounds
        let onGlass: (center: CGPoint, angle: CGFloat, scale: CGFloat)? = space.map { space in
            let c = view.convert(CGPoint(x: vb.midX, y: vb.midY), to: space)
            let a = view.convert(CGPoint(x: vb.minX, y: vb.minY), to: space), b = view.convert(CGPoint(x: vb.maxX, y: vb.minY), to: space)
            return (c, atan2(b.y - a.y, b.x - a.x), hypot(b.x - a.x, b.y - a.y) / max(1, vb.width))
        }
        engine.landscape = false
        fc.presentingViewController?.dismiss(animated: false) { [weak self] in
            guard let self else { return }
            let web = self.web
            self.placeBehind(self.mode == .short)
            guard self.active, self.mode != .short else { self.layout(animated: false); return }
            web.bringSubviewToFront(self.view)
            UIView.performWithoutAnimation {
                self.view.transform = .identity
                if let g = onGlass, let space, web.window != nil, web.bounds.width < web.bounds.height {
                    self.view.bounds = CGRect(origin: .zero, size: vb.size)
                    self.view.center = web.convert(g.center, from: space)
                    self.view.transform = CGAffineTransform(rotationAngle: g.angle).scaledBy(x: g.scale, y: g.scale)
                } else {
                    self.view.frame = web.bounds
                }
                self.view.layoutIfNeeded()
            }
            self.layout(animated: true)
        }
    }
    private func setFullScreen(_ on: Bool) {
        if isPad { padFull = on; layout(animated: true); return }
        if on { enterFull(Self.side(for: UIDevice.current.orientation) ?? .landscapeRight) } else { finishFull() }
    }

    // MARK: the controls

    var autoplay = true { didSet { view.setAutoplay(autoplay) } }
    private var seekBase: (to: Double, at: Date) = (0, .distantPast)
    private var scrubbing = false, scrubWasPlaying = false, holding = false

    private func handle(_ action: VideoView.Action) {
        switch action {
        case .toggle, .minimise, .expand, .seekBy, .close, .goLive, .segmentUndo: PlayerFeel.play("light")
        case .next, .previous, .fullScreen: PlayerFeel.play("medium")
        case .autoplay, .captions, .settings, .segmentSkip, .segmentKeep, .chapters: PlayerFeel.play("select")
        case .hold(let on): if on, showing, playback.playing { PlayerFeel.play("medium") } else if holding { PlayerFeel.play("soft") }
        default: break
        }
        if unavailable != nil {
            switch action {
            case .toggle where mode == .mini: report("expand"); return
            case .toggle, .seekBy, .seekTo, .scrub, .hold, .settings, .captions: view.flashUnavailable(); return
            default: break
            }
        }
        let live = playback.current?.live == true
        switch action {
        case .openYouTube: report("openYouTube")
        case .toggle: toggle()
        case .goLive: seek(max(0, playback.duration - 1)); play(true)
        case .seekBy(let s):
            guard showing else { return }
            // taps in a row add up from where the last one aimed (YouTube may not have got there yet)
            let from = Date().timeIntervalSince(seekBase.at) < 1.5 ? seekBase.to : playback.position
            let to = max(0, min(playback.duration > 0 ? playback.duration - 1 : .infinity, from + s))
            seekBase = (to, Date())
            seek(to)
        case .scrub(let s): scrub(to: s)
        case .seekTo(let s):
            let resume = scrubbing && scrubWasPlaying
            scrubbing = false
            seek(s)
            if resume { play(true) }
            hidePreviewSoon()
        case .hold(let on): hold(on)
        case .dragProgress(let p): report("drag", ["p": p])
        case .previous: if !live, playback.position > 3 { seek(0) } else { report("previous") }
        case .next: report("next")
        case .fullScreen: setFullScreen(!view.isFull)
        case .miniMoved(let r): miniMoved(r)
        case .minimise:
            if view.isFull { setFullScreen(false); return }
            // at once: from wherever it is now it goes straight into its corner; the page follows
            mode = .mini
            startMiniBottomRight()
            rect = miniRect()
            layout(animated: true)
            report("minimise")
        case .expand:
            guard mode == .mini else { report("expand"); return }
            // at once, like minimising: it opens from where it is, the page follows. If the page doesn't, it goes back.
            mode = .watch; rect = watchRect
            layout(animated: true)
            report("expand")
            expandTry += 1
            let mine = expandTry
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self, self.expandTry == mine, self.active, self.mode == .watch else { return }
                self.mode = .mini
                self.rect = self.miniRect()
                self.layout(animated: true)
            }
        case .close:
            if playback.current != nil { playback.close(tellPage: true) } else { report("closed"); end() }
        case .settings: settings()
        case .captions: toggleCaptions()
        case .segmentSkip: skipSegment(now: true)
        case .segmentKeep: keepSegment()
        case .segmentUndo: undoSegment()
        case .autoplay: autoplay.toggle(); report("autoplay", ["on": autoplay])
        case .share: if let id = info?.id { host.bridge.share("https://www.youtube.com/watch?v=\(id)") }
        case .upNext where view.isFull: report("moreVideos")
        case .pick(let id): view.hideMore(); report("pick", ["pick": id])
        case .comments, .save, .rate, .dislike, .upNext, .chapters:
            // the page does these: out of full screen first
            let name: String = { switch action { case .comments: return "comments"; case .save: return "save"; case .rate: return "rate"; case .dislike: return "dislike"; case .chapters: return "chapters"; default: return "upNext" } }()
            let full = view.isFull
            if full { setFullScreen(false) }
            DispatchQueue.main.asyncAfter(deadline: .now() + (full ? 0.5 : 0)) { self.report("action", ["action": name]) }
        }
        if unavailable == nil, !scrubbing { showTime() }
    }

    func toggle() {
        guard showing else { return }
        if !playing, playback.duration > 0, playback.current?.live != true, playback.position >= playback.duration - 0.7 { seek(0); play(true) }
        else { play(!playing) }
    }
    private func play(_ on: Bool) {
        wished = (on, CACurrentMediaTime() + 1.2)
        on ? playback.resume() : playback.pause()
    }
    func seek(_ to: Double) { playback.seek(to) }

    // Holding a video or a Short: twice as fast while your finger is down.
    func hold(_ on: Bool) {
        guard on != holding, !on || playback.playing else { return }
        holding = on
        engine.setSpeed(on ? 2 : speed)
    }

    // Along the bar: YouTube's storyboard frame for that moment, at once; one real jump when you let go.
    private var lastChase = 0.0
    private func scrub(to s: Double) {
        guard showing else { return }
        if !scrubbing { scrubbing = true; scrubWasPlaying = playing; view.setBuffering(false); playback.pause(); wished = nil }
        view.update(position: s, duration: playback.duration, playing: false, buffering: false)
        storyboardPosition = s
        if let frame = storyboardFrame(at: s) { view.showPreview(frame); return }
        if board.id == info?.id, board.sb.count > 0 { return }
        let now = CACurrentMediaTime()
        if now - lastChase > 0.35 { lastChase = now; seek(s) }
    }
    // YouTube's player broke and the video is being opened again: the storyboard frame of that moment covers the gap
    func lost(at s: Double) {
        guard showing, !scrubbing else { return }
        storyboardPosition = s
        if let frame = storyboardFrame(at: s) { view.showPreview(frame) }
        showTime()
    }
    // it plays again: a new player of YouTube's, which knows nothing of your speed and quality
    func found() {
        if speed != 1 { engine.setSpeed(speed) }
        if quality > 0 { engine.setQuality(quality) }
        hidePreviewSoon()
    }
    // the storyboard frame stays until the video itself has got there
    private func hidePreviewSoon(_ tries: Int = 12) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            guard let self, !self.scrubbing, !self.playback.recovering else { return }   // found() comes back here
            if tries > 0, self.playback.stalled { self.hidePreviewSoon(tries - 1) } else { self.view.showPreview(nil) }
        }
    }

    // MARK: sponsor segments

    // 3 s before one a chip counts down (tap: now, ✕: watch it); then it is skipped, with Undo.
    private var segments: (id: String, list: [Playback.Segment]) = ("", [])
    private var skipped = Set<Int>(), kept = Set<Int>()
    private var lastSkip: (index: Int, at: Double)?
    func setSegments(_ id: String, _ list: [Playback.Segment]) {
        if segments.id != id { skipped = []; kept = [] }
        segments = (id, list.sorted { $0.from < $1.from })
    }
    private func skipSegment(now: Bool = false) {
        guard let info, showing, segments.id == info.id, !scrubbing, playback.playing || now else { view.sponsorCountdown(nil, kind: ""); return }
        let t = playback.position, list = segments.list, total = playback.duration
        let open = list.indices.filter { !skipped.contains($0) && !kept.contains($0) }
        if let i = open.first(where: { t >= list[$0].from - (now ? 3.5 : 0) && t < list[$0].to - 0.5 }) {
            let s = list[i]
            skipped.insert(i)
            lastSkip = (i, max(t, s.from))
            view.sponsorCountdown(nil, kind: "")
            seek(min(s.to, max(0, total - 0.5)))
            PlayerFeel.play("soft")
            view.showSkipped(seconds: Int((s.to - max(t, s.from)).rounded()), from: s.from, to: s.to, duration: total)
            report("skipped", ["from": s.from, "to": s.to, "category": s.category])
        } else if let i = open.first(where: { t >= list[$0].from - 3.2 && t < list[$0].from }) {
            view.sponsorCountdown(Int(ceil(list[i].from - t)), kind: list[i].category, span: (list[i].from, list[i].to), duration: total)
        } else { view.sponsorCountdown(nil, kind: "") }
    }
    private func undoSegment() {
        guard let u = lastSkip else { return }
        lastSkip = nil
        kept.insert(u.index)
        seek(max(0, u.at)); play(true)
        report("unskipped", ["at": u.at])
    }
    private func keepSegment() {
        let t = playback.position, list = segments.list
        if let i = list.indices.first(where: { !skipped.contains($0) && !kept.contains($0) && t >= list[$0].from - 3.5 && t < list[$0].to }) { kept.insert(i) }
        view.sponsorCountdown(nil, kind: "")
    }

    // MARK: what the page knows about the video

    private var chaptersFor: (id: String, list: [(String, Double)]) = ("", [])
    private var upNextFor: (id: String, url: URL?) = ("", nil)
    private var heatFor: (id: String, heat: [Double], marks: [Replayed]) = ("", [], [])
    func setChapters(_ id: String, _ list: [(String, Double)]) { chaptersFor = (id, list); if info?.id == id { view.setChapters(list) } }
    func setUpNextArt(_ id: String, _ url: URL?) { upNextFor = (id, url); if info?.id == id { view.setMoreArt(url) } }
    func setHeat(_ id: String, _ heat: [Double], _ marks: [Replayed]) { heatFor = (id, heat, marks); if info?.id == id { view.setHeat(heat, marks) } }

    // The storyboard and caption tracks come with the answer YouTube's app already has: nothing extra is asked for.
    private func askDetails(_ tries: Int = 6) {
        guard let id = info?.id, mode != .short else { return }
        if let extras = engine.videoExtras(), engine.state().videoID == id { host.bridge.extras(id, extras) }
        else if tries > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in if self?.info?.id == id { self?.askDetails(tries - 1) } } }
    }

    private func loadArtwork(_ url: URL?, for id: String, fallback: Bool = true) {
        let usual = URL(string: "https://i.ytimg.com/vi/\(id)/hqdefault.jpg")
        guard let url = url ?? usual, url.scheme == "https" else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, response, _ in
            // a size a video doesn't have comes back as YouTube's grey 120 x 90 "no picture" image
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data, let raw = UIImage(data: data), raw.size.width > 120 else {
                if fallback { DispatchQueue.main.async { self?.loadArtwork(usual, for: id, fallback: false) } }
                return
            }
            let image = raw.preparingForDisplay() ?? raw
            DispatchQueue.main.async { if let self, self.info?.id == id { self.view.setPoster(image) } }
        }.resume()
    }

    private var board: (id: String, sb: Storyboard, sheets: [Int: CGImage]) = ("", Storyboard(urls: [], w: 0, h: 0, count: 0, cols: 0, rows: 0, interval: 0), [:])
    private var storyboardTask: URLSessionDataTask?, requestedSheet: Int?, storyboardPosition = 0.0
    private func cancelStoryboard() { storyboardTask?.cancel(); storyboardTask = nil; requestedSheet = nil }
    func setStoryboard(_ id: String, _ sb: Storyboard) {
        guard board.id != id else { return }
        cancelStoryboard()
        board = (id, sb, [:])
    }
    private func storyboardFrame(at t: Double) -> UIImage? {
        let sb = board.sb, duration = playback.duration
        guard board.id == info?.id, duration > 0, sb.count > 0 else { return nil }
        let i = max(0, min(sb.count - 1, sb.interval > 0 ? Int(t * 1000 / sb.interval) : Int(t / duration * Double(sb.count))))
        let per = sb.cols * sb.rows, k = i % per, index = i / per
        guard let sheet = board.sheets[index] else {
            if requestedSheet != index, sb.urls.indices.contains(index) {
                cancelStoryboard()
                requestedSheet = index
                let id = board.id
                let task = URLSession.shared.dataTask(with: sb.urls[index]) { [weak self] data, _, error in
                    guard (error as? URLError)?.code != .cancelled else { return }
                    let image = data.flatMap { UIImage(data: $0) }.flatMap { ($0.preparingForDisplay() ?? $0).cgImage }
                    DispatchQueue.main.async {
                        guard let self, self.board.id == id, self.requestedSheet == index else { return }
                        self.storyboardTask = nil
                        self.board.sheets[index] = image
                        if self.scrubbing || self.playback.recovering, let frame = self.storyboardFrame(at: self.storyboardPosition) { self.view.showPreview(frame) }
                    }
                }
                storyboardTask = task
                task.resume()
            }
            return nil
        }
        let fw = CGFloat(sheet.width) / CGFloat(sb.cols), fh = CGFloat(sheet.height) / CGFloat(sb.rows)
        return sheet.cropping(to: CGRect(x: CGFloat(k % sb.cols) * fw, y: CGFloat(k / sb.cols) * fh, width: fw, height: fh).integral).map { UIImage(cgImage: $0) }
    }

    // MARK: menus

    private var speed: Float = 1
    private var speedName: String { speed == 1 ? "Normal" : String(format: "%g×", speed) }
    private func settings() {
        var rows: [PlayerMenu.Row] = []
        let qualities = engine.qualities()
        if !qualities.isEmpty {
            rows.append(PlayerMenu.Row(title: "Quality", value: qualityName, submenu: true, icon: "slider.horizontal.3") { [weak self] in self?.qualityMenu() })
        }
        rows.append(PlayerMenu.Row(title: "Speed", value: speedName, submenu: true, icon: "speedometer") { [weak self] in
            guard let self else { return }
            self.menu([], header: SpeedControl(self.speed) { [weak self] s in self?.speed = s; self?.engine.setSpeed(s) }, title: "Speed")
        })
        if !captions.tracks.isEmpty { rows.append(PlayerMenu.Row(title: "Captions", value: captionName, submenu: true, icon: "captions.bubble") { [weak self] in self?.captionMenu() }) }
        rows.append(PlayerMenu.Row(title: "Autoplay", value: autoplay ? "On" : "Off", icon: "play.circle") { [weak self] in
            guard let self else { return }
            self.autoplay.toggle(); self.report("autoplay", ["on": self.autoplay])
        })
        rows.append(PlayerMenu.Row(title: "Lock screen", icon: "lock") { [weak self] in self?.view.setLocked(true) })
        menu(rows)
    }
    private func menu(_ rows: [PlayerMenu.Row], header: UIView? = nil, title: String? = nil) {
        view.showControls(false)
        PlayerMenu.present(rows: rows, header: header, title: title)
    }
    // Auto, or the height you chose; Auto says what it plays right now
    private var quality = 0
    private var qualityName: String { quality > 0 ? "\(quality)p" : autoName }
    private var autoName: String { let h = Int(engine.playingHeight); return h > 0 ? "Auto (\(h)p)" : "Auto" }
    private func qualityMenu() {
        var rows = [PlayerMenu.Row(title: autoName, checked: quality == 0) { [weak self] in self?.quality = 0; self?.engine.setQuality(0) }]
        for h in engine.qualities().map(\.intValue) {
            rows.append(PlayerMenu.Row(title: "\(h)p", checked: quality == h) { [weak self] in self?.quality = h; self?.engine.setQuality(h) })
        }
        menu(rows, title: "Quality")
    }
    func showMore(_ sections: [MoreVideosView.Section]) { view.showMore(sections) }

    // MARK: captions

    private struct Cue { let start: Double; let end: Double; let text: String }
    private var captions: (id: String, tracks: [CaptionTrack], langs: [CaptionLang]) = ("", [], [])
    private var ccTrack: CaptionTrack?, ccTranslate: String?
    private var cues: [Cue] = [], shownCaption = "", cueLoad = 0
    private var captionsWanted: Bool {
        get { UserDefaults.standard.bool(forKey: "SignalExperimental.Captions") }
        set { UserDefaults.standard.set(newValue, forKey: "SignalExperimental.Captions") }
    }
    private var captionName: String {
        guard let t = ccTrack else { return "Off" }
        return ccTranslate.map { code in "\(captions.langs.first { $0.code == code }?.name ?? code) (auto-translated)" } ?? t.name
    }
    func setCaptions(_ id: String, _ tracks: [CaptionTrack], _ langs: [CaptionLang]) {
        guard captions.id != id else { return }
        captions = (id, tracks, langs)
        if info?.id == id, captionsWanted, ccTrack == nil, let t = defaultTrack() { useTrack(t, translate: nil, announce: false) }
        refreshCC()
    }
    // The phone's language first (a real track before an automatic one), then any real track, then the first.
    private func defaultTrack() -> CaptionTrack? {
        let t = captions.tracks
        for code in Locale.preferredLanguages.map({ String($0.prefix(2)).lowercased() }) {
            if let x = t.first(where: { !$0.asr && $0.lang.lowercased().hasPrefix(code) }) ?? t.first(where: { $0.asr && $0.lang.lowercased().hasPrefix(code) }) { return x }
        }
        return t.first { !$0.asr } ?? t.first
    }
    private func refreshCC() { view.setCC(on: ccTrack != nil, available: !captions.tracks.isEmpty) }
    private func toggleCaptions() {
        if ccTrack != nil { captionsOff(remember: true); view.note("Captions off") }
        else if let t = defaultTrack() { useTrack(t, translate: nil, announce: true) }
        else { view.note("No captions for this video") }
    }
    private func captionsOff(remember: Bool) {
        ccTrack = nil; ccTranslate = nil; cues = []; cueLoad += 1
        if remember { captionsWanted = false }
        shownCaption = ""; view.setCaption(nil)
        refreshCC()
    }
    private func useTrack(_ t: CaptionTrack, translate: String?, announce: Bool) {
        ccTrack = t; ccTranslate = translate; cues = []; captionsWanted = true
        shownCaption = ""; view.setCaption(nil)
        refreshCC()
        if announce { view.note(captionName) }
        cueLoad += 1
        let load = cueLoad
        guard let url = URL(string: t.url.absoluteString + "&fmt=json3" + (translate.map { "&tlang=\($0)" } ?? "")) else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, response, _ in
            let parsed = (response as? HTTPURLResponse)?.statusCode == 200 ? Self.parseCues(data) : []
            DispatchQueue.main.async {
                guard let self, self.cueLoad == load else { return }
                self.cues = parsed
                if parsed.isEmpty { self.view.note("Captions didn't load"); self.captionsOff(remember: false) }
            }
        }.resume()
    }
    private static func parseCues(_ data: Data?) -> [Cue] {
        guard let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let events = json["events"] as? [[String: Any]] else { return [] }
        return events.compactMap { e -> Cue? in
            guard let segs = e["segs"] as? [[String: Any]] else { return nil }
            let text = segs.compactMap { $0["utf8"] as? String }.joined().trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else { return nil }
            let start = ((e["tStartMs"] as? NSNumber)?.doubleValue ?? 0) / 1000, length = ((e["dDurationMs"] as? NSNumber)?.doubleValue ?? 0) / 1000
            return Cue(start: start, end: start + max(0.3, length), text: text)
        }.sorted { $0.start < $1.start }
    }
    private func tickCaptions(_ t: Double) {
        guard !cues.isEmpty else { return }
        let now = cues.filter { $0.start <= t && t < $0.end }.suffix(2).map(\.text)
        let lines = now.joined(separator: "\n").components(separatedBy: "\n").suffix(3).joined(separator: "\n")
        guard lines != shownCaption else { return }
        shownCaption = lines
        view.setCaption(lines.isEmpty ? nil : lines)
    }
    private func captionMenu() {
        var rows = [PlayerMenu.Row(title: "Turn off captions", checked: ccTrack == nil) { [weak self] in self?.captionsOff(remember: true) }]
        for t in captions.tracks {
            rows.append(PlayerMenu.Row(title: t.name, checked: ccTrack?.url == t.url && ccTranslate == nil) { [weak self] in self?.useTrack(t, translate: nil, announce: false) })
        }
        if !captions.langs.isEmpty, captions.tracks.contains(where: { $0.translatable }) {
            rows.append(PlayerMenu.Row(title: "Auto-translate", value: ccTranslate.flatMap { code in captions.langs.first { $0.code == code }?.name }, submenu: true) { [weak self] in self?.translateMenu() })
        }
        menu(rows, title: "Captions")
    }
    private func translateMenu() {
        guard let base = (ccTrack?.translatable == true ? ccTrack : nil) ?? captions.tracks.first(where: { $0.translatable && !$0.asr }) ?? captions.tracks.first(where: { $0.translatable }) else { return }
        menu(captions.langs.map { l in
            PlayerMenu.Row(title: l.name, checked: ccTranslate == l.code) { [weak self] in self?.useTrack(base, translate: l.code, announce: false) }
        }, title: "Auto-translate")
    }
}
