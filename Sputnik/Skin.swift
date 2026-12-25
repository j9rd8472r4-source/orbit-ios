#if SPUTNIK
import CoreText
import SwiftUI
import UIKit

extension Color { static let sputnik = Color(hex: 0xc8ff2e), sputnikInk = Color(hex: 0x0d0d0c) }

// What always tells you this is Sputnik: a lime frame round the whole screen and a tag at the top with the design that is open.
// They live in a window of their own above the page, so no design, song page, video or pop-up can cover them.
// Tap the tag: the panel. Hold it: Mark this moment.
final class Skin {
    static let shared = Skin()
    static let lime = UIColor(red: 200 / 255, green: 1, blue: 46 / 255, alpha: 1), ink = UIColor(red: 13 / 255, green: 13 / 255, blue: 12 / 255, alpha: 1)
    private static let registered: Void = { if let u = Bundle.main.url(forResource: "VT323", withExtension: "ttf", subdirectory: "Web") { CTFontManagerRegisterFontsForURL(u as CFURL, .process, nil) } }()
    static func font(_ size: CGFloat) -> UIFont { _ = registered; return UIFont(name: "VT323-Regular", size: size) ?? .monospacedSystemFont(ofSize: size * 0.72, weight: .bold) }

    private var window: SkinWindow?
    private let host = SkinController()

    func show(tries: Int = 40) {
        guard window == nil else { return }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            if tries > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.show(tries: tries - 1) } }
            return
        }
        let w = SkinWindow(windowScene: scene); w.windowLevel = UIWindow.Level(rawValue: 10); w.backgroundColor = .clear
        w.rootViewController = host; w.isHidden = false; window = w; update()
        // Sputnik opened for the first time: what it is, and the way to bring the library across
        if !UserDefaults.standard.bool(forKey: "sputnik.met") { UserDefaults.standard.set(true, forKey: "sputnik.met"); DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { self.openPanel() } }
    }
    func update() { DispatchQueue.main.async { self.host.update() } }
    func flash() { host.flash() }
    var working: String? { didSet { update() } }          // the check-up is running: the tag says how far, a tap stops it
    /// A share sheet over the panel, or over the page when the panel is closed.
    func present(_ v: UIViewController) { if let p = host.presentedViewController { p.present(v, animated: true) } else { presentOnTop(v) } }
    var panelClosed: Bool { host.presentedViewController == nil }
    /// Every window, the lowest first: what a screenshot has to show.
    var windows: [UIWindow] { (window?.windowScene?.windows ?? []).filter { !$0.isHidden }.sorted { $0.windowLevel < $1.windowLevel } }
    func openPanel() {
        guard panelClosed, host.view.window != nil else { return }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        let c = UIHostingController(rootView: Panel().environment(\.colorScheme, .dark)); c.view.backgroundColor = Self.ink
        c.modalPresentationStyle = .pageSheet
        if let s = c.sheetPresentationController { s.detents = [.large()]; s.prefersGrabberVisible = true; s.preferredCornerRadius = 0 }
        c.presentationController?.delegate = host; host.present(c, animated: true)
    }
    func closePanel(then: @escaping () -> Void = {}) { if panelClosed { then() } else { host.dismiss(animated: true) { self.giveBack(); then() } } }
    fileprivate func giveBack() { if window?.isKeyWindow == true { windows.first { $0 !== window }?.makeKey() } }
}

/// Touches go through to the page, except on the tag and while the panel is open.
private final class SkinWindow: UIWindow {
    // the page keeps the keyboard and everything that is presented; only the open panel may take them
    override var canBecomeKey: Bool { rootViewController?.presentedViewController != nil }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if rootViewController?.presentedViewController != nil { return super.hitTest(point, with: event) }
        guard let c = rootViewController as? SkinController, c.takes(point) else { return nil }
        return c.tagView
    }
}

/// A button also counts the finger as "inside" when it lifts, so it has to know the larger area as well.
private final class TagButton: UIButton {
    var takes: ((CGPoint) -> Bool)?
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool { takes?(convert(point, to: superview)) ?? super.point(inside: point, with: event) }
}

private final class SkinController: UIViewController, UIAdaptivePresentationControllerDelegate {
    func presentationControllerDidDismiss(_ p: UIPresentationController) { Skin.shared.giveBack() }
    let tagView = TagButton(type: .custom)
    private let line = CAShapeLayer(), glow = UIView()
    /// Where a finger counts as on the tag. The tag is small and close to the island (1.0.0: "hard to click on"), so the whole strip beside
    /// the island counts too: no page has a button there. Below the tag only a little, because the pages' own buttons start there.
    func takes(_ p: CGPoint) -> Bool {
        let t = tagView.frame
        if view.bounds.width > view.bounds.height { return t.insetBy(dx: -24, dy: 0).union(CGRect(x: t.minX, y: 0, width: t.width, height: 40)).contains(p) }
        return p.y < max(t.minY, view.safeAreaInsets.top - 6) || CGRect(x: t.minX - 30, y: 0, width: t.width + 60, height: t.maxY + 8).contains(p)
    }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        glow.backgroundColor = Skin.lime; glow.alpha = 0; glow.isUserInteractionEnabled = false; view.addSubview(glow)
        line.fillColor = nil; line.strokeColor = Skin.lime.cgColor; line.lineWidth = 4; view.layer.addSublayer(line)
        tagView.backgroundColor = Skin.lime; tagView.setTitleColor(Skin.ink, for: .normal); tagView.titleLabel?.font = Skin.font(18)
        tagView.titleLabel?.lineBreakMode = .byTruncatingTail
        tagView.addTarget(self, action: #selector(tapped), for: .touchUpInside)
        let hold = UILongPressGestureRecognizer(target: self, action: #selector(held(_:))); hold.minimumPressDuration = 0.45; tagView.addGestureRecognizer(hold)
        tagView.takes = { [weak self] in self?.takes($0) ?? false }; view.addSubview(tagView)
    }
    @objc private func tapped() { if Skin.shared.working != nil { Task { @MainActor in CheckUp.shared.cancel() } } else { Skin.shared.openPanel() } }
    @objc private func held(_ g: UILongPressGestureRecognizer) { if g.state == .began { Sputnik.shared.mark() } }

    func update() {
        let s = Sputnik.shared, news = !s.store.fresh.isEmpty, waits = s.store.state.waiting != nil
        let design = s.store.state.current == DesignStore.builtIn ? "SPUTNIK" : "SPUTNIK \(s.store.name.uppercased())"
        tagView.setTitle(Skin.shared.working ?? design + (waits ? " ..." : news ? " +" : ""), for: .normal)
        tagView.accessibilityLabel = "Sputnik, \(s.store.name) design"; tagView.accessibilityHint = "Opens the test panel. Hold to mark this moment."
        view.setNeedsLayout()
    }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let b = view.bounds, top = view.safeAreaInsets.top, wide = b.width > b.height
        glow.frame = b
        // round phones: the frame follows the glass; phones with a home button: straight corners
        let round: CGFloat = max(view.safeAreaInsets.bottom, view.safeAreaInsets.left) > 0 ? 50 : 0
        line.frame = b; line.path = UIBezierPath(roundedRect: b.insetBy(dx: 1, dy: 1), cornerRadius: round).cgPath
        let w = min(b.width * 0.62, ceil(tagView.titleLabel?.sizeThatFits(CGSize(width: 1000, height: 20)).width ?? 60) + 14)
        // right under the island, the notch or the clock, where no page has anything
        tagView.frame = CGRect(x: ((b.width - w) / 2).rounded(), y: wide ? 0 : top > 50 ? top - 11 : top > 24 ? top - 14 : top, width: w, height: 19)
    }
    func flash() { glow.alpha = 0.55; UIView.animate(withDuration: 0.45) { self.glow.alpha = 0 } }
}
#endif
