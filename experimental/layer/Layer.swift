import UIKit
import WebKit

// Signal's window over YouTube's own app. The pages are Signal's (Web/, from web/build.js); the video is YouTube's player,
// seen through a hole in this window exactly where the page puts its video box. YouTube's window is moved and scaled under
// the hole (watch page, small player, Shorts), and Signal steps aside for YouTube's full screen and menus.
@objc(SignalLayer) final class SignalLayer: NSObject {
    static var window: LayerWindow?
    // Called whenever a screen appears; makes the window once.
    @objc static func boot() {
        if let window { window.controller.screenChanged(); return }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState != .unattached }) else { return }
        let w = LayerWindow(scene: scene)
        window = w
        SLEngine.shared.layerWindow = w
        w.makeKeyAndVisible()
        // YouTube makes its own window visible a moment later and would take the keyboard focus
        for wait in [0.3, 1.0, 2.5] { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { if !w.isHidden, !w.isKeyWindow { w.makeKey() } } }
    }
}

final class LayerWindow: UIWindow {
    let controller = LayerController()
    init(scene: UIWindowScene) {
        super.init(windowScene: scene)
        frame = scene.coordinateSpace.bounds
        windowLevel = .normal + 1
        backgroundColor = .clear
        overrideUserInterfaceStyle = .dark
        rootViewController = controller
    }
    required init?(coder: NSCoder) { fatalError() }
    // Touches in the hole go to YouTube's player underneath.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if controller.letsThrough(point) { controller.touchedPlayer(); return controller.held(point, event) }
        return super.hitTest(point, with: event)
    }
}

final class LayerController: UIViewController, UIGestureRecognizerDelegate {
    enum Mode: String { case hidden, watch, mini, short }

    private let backdrop = UIView(), webHolder = UIView(), spinner = UIActivityIndicatorView(style: .large)
    private let backdropMask = CAShapeLayer(), webMask = CAShapeLayer()
    private let mini = MiniCard()
    private(set) var web: PageView!
    private(set) lazy var bridge = Bridge(self)
    private(set) lazy var playback = Playback(self)
    private let engine = SLEngine.shared
    private var link: CADisplayLink?

    // where the page wants the video, and where it is on its way there
    private(set) var mode = Mode.hidden
    private var box = CGRect.zero, shown = CGRect.zero, from = CGRect.zero, movedAt = 0.0
    // YouTube's player, when YouTube's own window doesn't show it: Signal holds it itself, right behind the page
    private let holder = UIView()
    private(set) var holding = false
    private var unseenFor: Double?, unseenAt = 0.0, tried = false, noted = false, everHeld = false, covered = false, nextTry = 0.0
    private var miniHome = CGRect.zero, miniRight = true, miniBottom = true      // the page's place for it, and the corner you put it in
    private var dragged: CGRect?, dragStart = CGRect.zero, glide: CGPoint?, glideAt = 0.0
    private let tick = UIImpactFeedbackGenerator(style: .light)
    private var hole = CGRect.zero, drawnHole = CGRect.null
    private var touchedAt = 0.0, welcomeAt = 0.0
    private weak var yourSheet: AnyObject?, otherSheet: AnyObject?    // a menu you opened from the player; one that was there by itself
    private var byHand = false          // "Show YouTube's app" was tapped
    private var turningUntil = 0.0      // the phone was turned: YouTube is about to go full screen
    private weak var pannedView: UIView?
    private var back: BackWindow?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        backdrop.backgroundColor = .black
        web = bridge.makeWeb()
        holder.backgroundColor = .black
        holder.clipsToBounds = true
        holder.isHidden = true
        for v in [backdrop, holder, webHolder] {
            v.frame = view.bounds
            v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(v)
        }
        web.frame = webHolder.bounds
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webHolder.addSubview(web)
        spinner.color = .white
        spinner.isUserInteractionEnabled = false
        view.addSubview(spinner)
        mini.isHidden = true
        mini.onExpand = { [weak self] in self?.bridge.video(["event": "expand"]) }
        mini.onToggle = { [weak self] in self?.playback.toggle() }
        mini.onMove = { [weak self] in self?.moveMini($0, $1, $2) }
        mini.onClose = { [weak self] in self?.playback.close(tellPage: true) }
        view.addSubview(mini)
        for m in [backdropMask, webMask] { m.fillRule = .evenOdd; m.fillColor = UIColor.black.cgColor }
        // Always there, even if a page breaks: hold three fingers anywhere to switch to YouTube's app
        let hold = UILongPressGestureRecognizer(target: self, action: #selector(heldThree(_:)))
        hold.numberOfTouchesRequired = 3
        hold.minimumPressDuration = 0.8
        hold.delegate = self
        view.addGestureRecognizer(hold)
        let l = CADisplayLink(target: self, selector: #selector(frame))
        l.add(to: .main, forMode: .common)
        link = l
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        if UIDevice.current.userInterfaceIdiom == .pad { return .all }
        return mode == .watch ? .allButUpsideDown : .portrait
    }

    // MARK: the page says where the video goes

    func layout(_ new: Mode, _ rect: CGRect) {
        let was = mode
        mode = new
        if new != .hidden, rect.width > 1 {
            // moving between the watch page and the small card is animated; the first time it is simply there
            from = (was == .hidden || was == .short || new == .short || shown.isEmpty) ? rect : shown
            if new == .mini {
                if was == .watch { miniRight = true; miniBottom = true }   // from the watch page it always starts bottom right, as in Signal
                miniHome = rect
            }
            box = new == .mini ? miniBox() : rect
            if new != .mini || was != .mini { dragged = nil; glide = nil }
            movedAt = CACurrentMediaTime()
        }
        if new == .hidden { shown = .zero }
        if was != new, #available(iOS 16.0, *) { setNeedsUpdateOfSupportedInterfaceOrientations() }
        frame()
    }

    // MARK: moving the small player

    // It follows the finger exactly, then glides into the corner it was let go nearest, or the one a flick points at.
    private func miniBox() -> CGRect {
        let b = view.bounds, w = miniHome.width, h = miniHome.height, side = max(8, b.width - miniHome.maxX)
        return CGRect(x: miniRight ? b.width - side - w : side, y: miniBottom ? miniHome.minY : view.safeAreaInsets.top + 8, width: w, height: h)
    }
    private func moveMini(_ state: UIGestureRecognizer.State, _ by: CGPoint, _ v: CGPoint) {
        guard mode == .mini else { return }
        switch state {
        case .began, .changed:
            if dragged == nil { dragStart = shown.isEmpty ? box : shown; glide = nil; tick.prepare() }
            dragged = CGRect(origin: CGPoint(x: dragStart.minX + by.x, y: dragStart.minY + by.y), size: box.size)
        default:
            guard let r = dragged else { return }
            dragged = nil
            let fast = hypot(v.x, v.y) > 250
            miniRight = r.midX + (fast ? v.x * 0.15 : 0) > view.bounds.midX
            miniBottom = r.midY + (fast ? v.y * 0.15 : 0) > view.bounds.midY
            box = miniBox()
            glide = v
            glideAt = CACurrentMediaTime()
            tick.impactOccurred()
        }
        frame()
    }
    // One step of the glide: a spring that starts at the finger's speed and doesn't bounce.
    private func glideStep(_ now: Double) {
        guard var v = glide else { return }
        var p = shown.origin, left = min(0.05, now - glideAt)
        glideAt = now
        while left > 0 {
            let dt = CGFloat(min(left, 0.004)); left -= 0.004
            v.x += (-260 * (p.x - box.minX) - 32 * v.x) * dt
            v.y += (-260 * (p.y - box.minY) - 32 * v.y) * dt
            p.x += v.x * dt; p.y += v.y * dt
        }
        let there = hypot(p.x - box.minX, p.y - box.minY) < 0.5 && hypot(v.x, v.y) < 12
        glide = there ? nil : v
        shown = there ? box : CGRect(origin: p, size: box.size)
        from = shown
    }

    func screenChanged() { frame() }
    func touchedPlayer() { touchedAt = CACurrentMediaTime() }
    var playerTouchedAgo: Double { CACurrentMediaTime() - touchedAt }
    func letsThrough(_ p: CGPoint) -> Bool { mode == .watch && !hole.isEmpty && hole.contains(p) && presentedViewController == nil }

    // Every frame: keep YouTube's player under the hole. Cheap when nothing moves (10 times a second).
    @objc private func frame() {
        guard let window = view.window as? LayerWindow, let under = engine.window else { return }
        let now = CACurrentMediaTime()
        if !byHand, now - welcomeAt > 0.5 { welcomeAt = now; engine.closeWelcome() }
        if stepAside(window, under, now) { return }
        var moving = false
        var newHole = CGRect.zero, scale: CGFloat = 1, shift = CGPoint.zero
        let live = playback.showsVideo && mode != .hidden
        if mode != .hidden, let dragged {
            shown = dragged; from = dragged; moving = true
        } else if mode != .hidden, glide != nil {
            glideStep(now); moving = true
        } else if mode != .hidden {
            let t = min(1, max(0, (now - movedAt) / 0.28)), e = CGFloat(1 - pow(1 - t, 3))
            moving = t < 1
            shown = CGRect(x: from.minX + (box.minX - from.minX) * e, y: from.minY + (box.minY - from.minY) * e,
                           width: from.width + (box.width - from.width) * e, height: from.height + (box.height - from.height) * e)
        }
        if live {
            let r = holding ? CGRect.zero : engine.playerRect()
            findPicture(seen: !r.isEmpty, now)
            engine.freshenPicture()
            if holding { newHole = shown }
            else if !r.isEmpty, !shown.isEmpty {
                scale = min(shown.width / r.width, shown.height / r.height)
                if abs(scale - 1) < 0.01 { scale = 1 }
                let c = CGPoint(x: under.bounds.midX, y: under.bounds.midY)
                shift = CGPoint(x: shown.midX - c.x - scale * (r.midX - c.x), y: shown.midY - c.y - scale * (r.midY - c.y))
                let w = r.width * scale, h = r.height * scale
                newHole = CGRect(x: shown.midX - w / 2, y: shown.midY - h / 2, width: w, height: h).intersection(shown)
                if newHole.isNull { newHole = .zero }
            }
        }
        if !live { letGo(); unseenFor = nil; tried = false; noted = false }
        let t = CGAffineTransform(a: scale, b: 0, c: 0, d: scale, tx: abs(shift.x) < 0.5 ? 0 : shift.x, ty: abs(shift.y) < 0.5 ? 0 : shift.y)
        if under.transform != t { under.transform = t; moving = true }
        cut(newHole)
        let waiting = playback.waiting && (mode == .watch || mode == .short) && newHole.isEmpty
        if waiting { spinner.center = CGPoint(x: box.midX, y: box.midY); if !spinner.isAnimating { spinner.startAnimating() } } else if spinner.isAnimating { spinner.stopAnimating() }
        let card = mode == .mini && playback.current != nil
        if mini.isHidden == card { mini.isHidden = !card }
        if card { let r = shown.isEmpty ? box : shown; if mini.frame != r { mini.frame = r }; mini.playing = playback.playing }
        watchPan()
        let fps = moving ? 0 : 10
        if link?.preferredFramesPerSecond != fps { link?.preferredFramesPerSecond = fps }
    }

    private func cut(_ r: CGRect) {
        hole = r
        let bounds = view.bounds
        // Shorts: the page itself is see-through there, only the black behind it needs the hole
        let webHole = mode == .short ? CGRect.zero : r
        guard r != drawnHole || backdropMask.frame != bounds else { return }
        drawnHole = r
        CATransaction.begin(); CATransaction.setDisableActions(true)
        for (layer, part, rect) in [(backdropMask, backdrop, r), (webMask, webHolder, webHole)] {
            if rect.isEmpty { part.layer.mask = nil; continue }
            let path = UIBezierPath(rect: bounds)
            path.append(UIBezierPath(roundedRect: rect, cornerRadius: mode == .mini ? 10 : 0))
            layer.frame = bounds
            layer.path = path.cgPath
            if part.layer.mask !== layer { part.layer.mask = layer }
        }
        CATransaction.commit()
    }

    // MARK: a player YouTube's window doesn't show

    // YouTube can play a video without having its picture on its watch page. First it is put back there, YouTube's own way;
    // if it still can't be seen, Signal takes the player's view and shows it in the box itself.
    private func findPicture(seen: Bool, _ now: Double) {
        if holding {
            guard let v = engine.playerView, v.superview === holder else { holding = false; holder.isHidden = true; unseenFor = nil; return }   // YouTube took it back
            // held because a page was over YouTube's app (also one that opened later): it goes back once that page is gone
            if !engine.pageShows() { covered = true } else if covered { letGo(); return }
            if holder.frame != shown { holder.frame = shown }
            holder.layer.cornerRadius = mode == .mini ? 10 : 0
            if v.frame != holder.bounds { v.frame = holder.bounds }
            return
        }
        if seen {
            if tried || !noted { noted = true; Log.shared.picture(tried ? "put back" : "YouTube's window", nil) }
            unseenFor = nil; tried = false
            return
        }
        // a frozen moment, or time in another app, counts as one frame: YouTube had no chance to show it then either
        guard let before = unseenFor else { unseenFor = 0; unseenAt = now; return }
        let lost = before + min(0.1, now - unseenAt)
        unseenFor = lost; unseenAt = now
        if !tried, lost > (everHeld ? 0.05 : 0.3) {
            tried = true; noted = true
            Log.shared.picture("missing", engine.pictureStory())
            engine.returnPicture()
        } else if tried, lost > (everHeld || !engine.pageShows() ? 0.2 : 0.8), now > nextTry {
            nextTry = now + 1
            holder.frame = shown
            guard engine.holdPicture(holder) else { Log.shared.picture("couldn't be held", nil); return }
            holder.isHidden = false
            holding = true; covered = !engine.pageShows()
            if !covered { everHeld = true }
            Log.shared.picture("held by Signal", nil)
        }
    }
    private func letGo() {
        guard holding else { return }
        holding = false; covered = false; unseenFor = nil; tried = false
        holder.isHidden = true
        engine.releasePicture(holder)
    }
    func held(_ p: CGPoint, _ event: UIEvent?) -> UIView? { holding ? holder.hitTest(holder.convert(p, from: nil), with: event) : nil }

    // MARK: stepping aside for YouTube

    // True while YouTube's app is what you see.
    private func stepAside(_ window: LayerWindow, _ under: UIWindow, _ now: Double) -> Bool {
        let state = engine.state()
        var aside = byHand || (playback.current != nil && state.fullscreen)
        if !aside, now < turningUntil { aside = true }
        // a menu counts only if you opened it from the player; one that was there already, or comes by itself, stays underneath
        if !aside, playback.current != nil, mode == .watch, let sheet = engine.sheet() as AnyObject? {
            if sheet !== yourSheet, sheet !== otherSheet { if now - touchedAt < 2.5 { yourSheet = sheet } else { otherSheet = sheet } }
            aside = sheet === yourSheet
        }
        if aside {
            letGo()
            if !under.transform.isIdentity { under.transform = .identity }
            if !window.isHidden {
                window.isHidden = true
                under.makeKey()
                if #available(iOS 16.0, *) { under.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations() }
            }
            if link?.preferredFramesPerSecond != 10 { link?.preferredFramesPerSecond = 10 }
            return true
        }
        if window.isHidden {
            window.isHidden = false
            window.makeKey()
            if let scene = window.windowScene, window.frame != scene.coordinateSpace.bounds { window.frame = scene.coordinateSpace.bounds }
            drawnHole = .null
        }
        return false
    }

    func showYouTube() {
        guard let scene = view.window?.windowScene, !byHand else { return }
        byHand = true
        let b = BackWindow(scene: scene) { [weak self] in
            self?.byHand = false
            self?.back?.isHidden = true
            self?.back = nil
            self?.frame()
            self?.bridge.run("window.signalAccountChanged && window.signalAccountChanged()")
        }
        back = b
        b.isHidden = false
        frame()
    }
    @objc private func heldThree(_ g: UILongPressGestureRecognizer) { if g.state == .began { showYouTube() } }

    // The phone turned while watching: YouTube goes full screen by itself. Signal gets out of the way first, and comes back
    // if that didn't happen.
    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        guard UIDevice.current.userInterfaceIdiom == .phone, size.width > size.height, mode == .watch, playback.showsVideo else { return }
        turningUntil = CACurrentMediaTime() + 1.2
        DispatchQueue.main.async { self.frame() }
    }

    // MARK: pulling the video down

    // YouTube would shrink into its own small player; here Signal's does. A downward pull on the player is taken before
    // YouTube's own gestures see it; everything else (taps, seeking, pinching) is YouTube's.
    private func watchPan() {
        guard let v = engine.playerView, v !== pannedView else { return }
        pannedView = v
        let pan = UIPanGestureRecognizer(target: self, action: #selector(pulled(_:)))
        pan.name = "signal.pull"
        pan.maximumNumberOfTouches = 1
        pan.delegate = self
        v.addGestureRecognizer(pan)
    }
    @objc private func pulled(_ g: UIPanGestureRecognizer) {
        guard g.state == .changed, g.translation(in: nil).y > 28 else { return }
        g.isEnabled = false; g.isEnabled = true   // once per pull
        bridge.video(["event": "minimise"])
    }
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        guard g.name == "signal.pull", let pan = g as? UIPanGestureRecognizer else { return true }
        guard mode == .watch, view.window?.isHidden == false else { return false }
        let v = pan.velocity(in: nil)
        return v.y > 60 && v.y > abs(v.x) * 1.3
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        g.name == "signal.pull" && other is UIPanGestureRecognizer && mode == .watch && view.window?.isHidden == false
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { g.name != "signal.pull" }

    // The controller on top, for sheets Signal itself shows.
    var top: UIViewController {
        var vc: UIViewController = self
        while let next = vc.presentedViewController, !next.isBeingDismissed { vc = next }
        return vc
    }
}

// The small player: a frame around the hole, with play and close. A tap opens the video again; a finger moves it.
final class MiniCard: UIView {
    var onExpand: (() -> Void)?, onToggle: (() -> Void)?, onClose: (() -> Void)?
    var onMove: ((UIGestureRecognizer.State, CGPoint, CGPoint) -> Void)?
    private let toggle = UIButton(type: .system), close = UIButton(type: .system)
    var playing = false { didSet { if playing != oldValue { draw() } } }

    override init(frame: CGRect) {
        super.init(frame: frame)
        layer.cornerRadius = 10
        layer.borderWidth = 1
        layer.borderColor = UIColor(white: 1, alpha: 0.28).cgColor
        for (b, label, action) in [(toggle, "Play or pause", #selector(tapToggle)), (close, "Close video", #selector(tapClose))] {
            b.tintColor = .white
            b.backgroundColor = UIColor(white: 0, alpha: 0.55)
            b.layer.cornerRadius = 22
            b.accessibilityLabel = label
            b.addTarget(self, action: action, for: .touchUpInside)
            addSubview(b)
        }
        close.setImage(UIImage(systemName: "xmark"), for: .normal)
        draw()
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapCard)))
        let pan = UIPanGestureRecognizer(target: self, action: #selector(pan(_:)))
        pan.maximumNumberOfTouches = 1
        addGestureRecognizer(pan)
        isAccessibilityElement = false
    }
    required init?(coder: NSCoder) { fatalError() }
    private func draw() { toggle.setImage(UIImage(systemName: playing ? "pause.fill" : "play.fill"), for: .normal) }
    override func layoutSubviews() {
        super.layoutSubviews()
        toggle.frame = CGRect(x: 6, y: bounds.height - 50, width: 44, height: 44)
        close.frame = CGRect(x: bounds.width - 50, y: 6, width: 44, height: 44)
    }
    @objc private func pan(_ g: UIPanGestureRecognizer) { onMove?(g.state, g.translation(in: nil), g.velocity(in: nil)) }
    @objc private func tapCard() { onExpand?() }
    @objc private func tapToggle() { onToggle?() }
    @objc private func tapClose() { onClose?() }
}

// "Back to Signal", over YouTube's app while you use it directly.
final class BackWindow: UIWindow {
    private let done: () -> Void
    private let button = UIButton(type: .system)
    init(scene: UIWindowScene, done: @escaping () -> Void) {
        self.done = done
        super.init(windowScene: scene)
        frame = scene.coordinateSpace.bounds
        windowLevel = .normal + 2
        backgroundColor = .clear
        let vc = Holder()
        var look = UIButton.Configuration.filled()
        look.title = "Back to Signal"
        look.baseBackgroundColor = UIColor(red: 1, green: 1, blue: 0, alpha: 1)
        look.baseForegroundColor = .black
        look.cornerStyle = .capsule
        look.contentInsets = NSDirectionalEdgeInsets(top: 13, leading: 20, bottom: 13, trailing: 20)
        button.configuration = look
        button.addAction(UIAction { [weak self] _ in self?.done() }, for: .touchUpInside)
        button.translatesAutoresizingMaskIntoConstraints = false
        rootViewController = vc
        vc.view.addSubview(button)
        NSLayoutConstraint.activate([button.centerXAnchor.constraint(equalTo: vc.view.centerXAnchor),
                                     button.bottomAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.bottomAnchor, constant: -72)])
    }
    required init?(coder: NSCoder) { fatalError() }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let v = super.hitTest(point, with: event)
        return v === button || v?.isDescendant(of: button) == true ? v : nil
    }
    override var canBecomeKey: Bool { false }
    private final class Holder: UIViewController {
        override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .allButUpsideDown }
        override func loadView() { view = UIView(); view.backgroundColor = .clear }
    }
}

// GoogleSignIn.swift (Signal's own) shows its screens through this.
func presentOnTop(_ vc: UIViewController, done: (() -> Void)? = nil) {
    SignalLayer.window?.controller.top.present(vc, animated: true, completion: done)
}
