import UIKit
import WebKit

// Signal's window, which covers YouTube's own app completely. The pages are Signal's (Web/, from web/build.js), and so is the
// player (Player.swift); YouTube's app underneath only does the playing. It is never moved, scaled or shown, except when you
// ask for it with "Show YouTube's app".
@objc(SignalLayer) final class SignalLayer: NSObject {
    static var window: LayerWindow?
    private static let started = Date()
    // Called whenever a screen appears; makes the window once.
    @objc static func boot() {
        if window != nil { return }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first(where: { $0.activationState != .unattached }) else { return }
        open(in: scene)
    }
    // A window of YouTube's app is about to be seen, at the start its own start screen. Signal's goes over it in the same
    // moment, before iOS draws either, so not one picture of YouTube's shows.
    @objc static func covers(_ other: UIWindow) {
        if other === window || other is BackWindow { return }
        guard let w = window else { if let scene = other.windowScene { open(in: scene) }; return }
        // a start screen that lies above everything (iOS's own windows, such as the keyboard and alerts, stay above Signal)
        let name = NSStringFromClass(type(of: other))
        guard Date().timeIntervalSince(started) < 8, !w.isHidden, other.windowScene === w.windowScene, other.windowLevel >= w.windowLevel, name == "UIWindow" || !(name.hasPrefix("UI") || name.hasPrefix("_UI")) else { return }
        w.windowLevel = other.windowLevel + 1
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { w.windowLevel = LayerWindow.level }
    }
    private static func open(in scene: UIWindowScene) {
        let w = LayerWindow(scene: scene)
        window = w
        SLEngine.shared.layerWindow = w
        w.makeKeyAndVisible()
        // YouTube makes its own window visible a moment later and would take the keyboard focus
        for wait in [0.3, 1.0, 2.5] { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { if !w.isHidden, !w.isKeyWindow { w.makeKey() } } }
    }
}

final class LayerWindow: UIWindow {
    static let level = UIWindow.Level.normal + 1
    let controller = LayerController()
    init(scene: UIWindowScene) {
        super.init(windowScene: scene)
        frame = scene.coordinateSpace.bounds
        windowLevel = LayerWindow.level
        backgroundColor = .clear
        overrideUserInterfaceStyle = .dark
        rootViewController = controller
    }
    required init?(coder: NSCoder) { fatalError() }
}

final class LayerController: UIViewController, UIGestureRecognizerDelegate {
    private(set) var web: PageView!
    private(set) lazy var bridge = Bridge(self)
    private(set) lazy var player = VideoPlayer(self)
    private(set) lazy var playback = Playback(self)
    private let engine = SLEngine.shared
    private var back: BackWindow?
    private var tidy: Timer?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        web = bridge.makeWeb()
        web.frame = view.bounds
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(web)
        web.addSubview(player.view)
        _ = playback
        // Always there, even if a page breaks: hold three fingers anywhere to switch to YouTube's app
        let hold = UILongPressGestureRecognizer(target: self, action: #selector(heldThree(_:)))
        hold.numberOfTouchesRequired = 3
        hold.minimumPressDuration = 0.8
        hold.delegate = self
        view.addGestureRecognizer(hold)
        tidy = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in if self?.back == nil { self?.engine.closeWelcome() } }
    }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); if player.fullController == nil { player.layout(animated: false) } }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    // The page stays upright on an iPhone; full screen is a landscape screen of its own (VideoPlayer.enterFull).
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { UIDevice.current.userInterfaceIdiom == .pad ? .all : .portrait }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    // MARK: YouTube's app itself, when you ask for it

    func showYouTube() {
        guard let window = view.window, let scene = window.windowScene, back == nil else { return }
        player.finishFull()
        engine.lendPicture(true)      // its page gets its picture back while you are there
        let b = BackWindow(scene: scene) { [weak self] in self?.hideYouTube() }
        back = b
        b.isHidden = false
        window.isHidden = true
        engine.window?.makeKey()
        engine.window?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
    }
    private func hideYouTube() {
        guard let window = SignalLayer.window else { return }
        // Signal first: from the moment its window is there the screen stays upright, whatever YouTube's page would like
        window.isHidden = false
        window.makeKey()
        back?.isHidden = true
        back = nil
        engine.leaveFullscreen()
        if UIDevice.current.userInterfaceIdiom == .phone { window.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }
        if let scene = window.windowScene, window.frame != scene.coordinateSpace.bounds { window.frame = scene.coordinateSpace.bounds }
        engine.window?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
        setNeedsUpdateOfSupportedInterfaceOrientations()
        engine.lendPicture(false)
        player.layout(animated: false)
    }
    @objc private func heldThree(_ g: UILongPressGestureRecognizer) { if g.state == .began { showYouTube() } }

    // The controller on top, for sheets Signal itself shows.
    var top: UIViewController {
        var vc: UIViewController = self
        while let next = vc.presentedViewController, !next.isBeingDismissed { vc = next }
        return vc
    }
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
